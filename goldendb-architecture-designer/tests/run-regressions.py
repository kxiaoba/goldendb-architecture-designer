"""Run the recorded GoldenDB suites one by one, retaining partial failures."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import os
import sys
from pathlib import Path
import re
import shutil
import signal
import subprocess
import time

parser = argparse.ArgumentParser()
parser.add_argument('--project', type=Path, default=Path(__file__).resolve().parents[1])
parser.add_argument('--output', required=True, type=Path)
parser.add_argument('--scope', choices=['required', 'all'], default='required')
parser.add_argument('--suite', action='append', default=[])
parser.add_argument('--fixtures', type=Path, help='Archived workbook and DRSP input samples')
parser.add_argument('--workers', type=int, default=3, choices=range(1, 9))
parser.add_argument('--timeout', type=int, default=180)
args = parser.parse_args()
if args.timeout < 1:
    parser.error('--timeout must be positive')
project, output = args.project.resolve(), args.output.resolve()
inventory = json.loads(Path(__file__).with_name('regression-inventory.json').read_text())
paths = {p.name for p in (project/'tests').iterdir() if p.suffix in {'.cjs', '.mjs'}}
registered = {row['file'] for row in inventory}
if paths != registered or len(registered) != len(inventory):
    parser.error(f'Update regression inventory. Added: {sorted(paths-registered)}. Removed: {sorted(registered-paths)}')
runnable = [row for row in inventory if row['kind'] in {'core', 'browser'}]
if args.suite:
    cases = [row for row in runnable if row['file'] in args.suite]
    if len(cases) != len(set(args.suite)):
        parser.error('Specify known executable filenames with --suite')
else:
    cases = [row for row in runnable if args.scope == 'all' or row['scope'] == 'required']
metro_browser = 'rd-14f-scenario-ui.mjs'
metro_core = 'rd-14f-scenario-constraints.cjs'
if any(row['file']==metro_browser for row in cases) and not any(row['file']==metro_core for row in cases):
    cases.append(next(row for row in runnable if row['file']==metro_core))
if project.name != 'goldendb-architecture-designer' and any(row['cwd']=='parent' for row in cases):
    parser.error('Keep the project directory named goldendb-architecture-designer for legacy path-based suites')
if output.exists():
    parser.error(f'Output must be a new directory: {output}')
if args.fixtures is not None and not args.fixtures.is_dir():
    parser.error(f'Fixture directory does not exist: {args.fixtures}')
output.mkdir(parents=True)
if args.fixtures is not None:
    shutil.copytree(args.fixtures, output/'fixtures')


def summary_for(folder):
    for name in ('results.json', 'browser-results.json'):
        file = folder/name
        if not file.exists():
            continue
        try:
            report = json.loads(file.read_text())
        except ValueError:
            return None, None, 'invalid result JSON'
        if isinstance(report, list):
            rows, errors = report, []
        elif isinstance(report, dict):
            rows = report.get('results', report.get('checks'))
            errors = report.get('errors', [])
        else:
            return None, None, 'invalid result structure'
        if not isinstance(rows, list):
            return None, None, 'missing or invalid check list'
        if not rows:
            return 0, 0, 'page errors; no checks' if errors else 'no checks'
        if not all(isinstance(row, dict) and isinstance(row.get('pass'), bool) for row in rows):
            return None, None, 'invalid check row'
        return len(rows), sum(row['pass'] for row in rows), 'page errors' if errors else None
    return None, None, None


def classify(status, log):
    if status == 'passed':
        return None
    if status == 'timeout':
        return 'runner-timeout'
    # Only infer execution stage from logs. Test failures still need root-cause review.
    if 'browserType.launch:' in log and '<process did exit:' in log and 'signal=SIGABRT' in log:
        return 'browser-launch-aborted'
    if any(s in log for s in ('Executable doesn\'t exist', 'Cannot find package \'playwright\'',
                              'net::ERR_FILE_NOT_FOUND', 'not a git repository', 'ENOENT')):
        return 'environment-or-fixture-path'
    if re.search(r'did not download|waitForEvent:.*(?:Timeout|closed)|waiting for event ["\']download', log):
        return 'download-did-not-complete'
    if re.search(r'(?:waitForFunction|locator\.[a-zA-Z]+): Timeout', log):
        return 'browser-wait-or-fixture'
    if re.search(r'AssertionError|TypeError|plan-blocked|page\.evaluate:', log):
        return 'assertion-or-test-execution'
    return 'unclassified'


def run_case(case):
    source = project/'tests'/case['file']
    folder = output/source.stem if case['kind']=='browser' else output/'core'/source.stem
    folder.mkdir(parents=True)
    cwd = project.parent if case['cwd'] == 'parent' else project
    env = {**os.environ, 'REMEDIATION_TEST_OUTPUT': str(folder)}
    required = case.get('fixtureFiles', [])
    missing = [name for name in required if not (output/'fixtures'/name).is_file()]
    for key in case.get('requiredFileEnv', []):
        path = Path(env.get(key, ''))
        if not (cwd/path).is_file():
            missing.append(key)
    if missing:
        (folder/'run.log').write_text(
            'Missing historical inputs: ' + ', '.join(missing) +
            '\nSupply the archived files with --fixtures and the listed environment variable(s).\n')
        return {**case, 'exitCode': None, 'status': 'blocked', 'durationSeconds': 0,
                'checks': None, 'passedChecks': None, 'classification': 'missing-historical-inputs',
                'missingInputs': missing, 'resultError': None,
                'log': (folder/'run.log').relative_to(output).as_posix()}
    timeout = max(args.timeout, 900) if source.name == 'cn-recovery-ui.mjs' else args.timeout
    started = time.monotonic()
    with (folder/'run.log').open('w') as log:
        proc = subprocess.Popen(['node', str(source)], cwd=cwd, env=env, stdout=log,
                                stderr=subprocess.STDOUT, start_new_session=True)
        try:
            code = proc.wait(timeout=timeout)
            status = 'passed' if code == 0 else 'failed'
        except subprocess.TimeoutExpired:
            # Chrome has descendants. Kill only the group started for this suite.
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.wait()
            log.write(f'\nRunner timeout after {timeout} seconds\n')
            code, status = 124, 'timeout'
    total, passed, error = summary_for(folder)
    if status == 'passed' and (error or (total is not None and passed != total)):
        status = 'failed'
    log = (folder/'run.log').read_text(errors='replace')
    return {**case, 'exitCode': code, 'status': status, 'durationSeconds': round(time.monotonic()-started, 2),
            'checks': total, 'passedChecks': passed, 'classification': classify(status,log),
            'resultError': error, 'log': (folder/'run.log').relative_to(output).as_posix()}


results = []


def record(result):
    results.append(result)
    results.sort(key=lambda row: row['file'])
    temp = output/'results.tmp'
    temp.write_text(json.dumps(results, indent=2, ensure_ascii=False)+'\n')
    temp.replace(output/'results.json')
    print(result['status'], result['file'], flush=True)


# This pure case emits the exact fixture consumed by the matching browser case.
first = next((row for row in cases if row['file']==metro_core), None)
if first:
    record(run_case(first))
with ThreadPoolExecutor(args.workers) as pool:
    jobs = [pool.submit(run_case, row) for row in cases if row is not first]
    for job in as_completed(jobs):
        record(job.result())
print(dict(Counter(r['status'] for r in results)), flush=True)
sys.exit(1 if any(x['status']!='passed' for x in results) else 0)
