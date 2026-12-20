"""Rebuild the current offline planner, verify its bytes and run focused checks in an extracted copy."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SUITES = ['design-workspace.cjs', 'design-workspace-flow.cjs', 'planning-review.cjs',
          'rd-16b-wizard.cjs', 'rd-e2b1-mapping.cjs', 'rd-e2c1-apply.cjs', 'rd-b2-builds.cjs', 'rd-b3-physical-calibration.cjs',
          'tenant-sizing-review.cjs', 'cn-host-loss.cjs', 'cn-physical-windows.cjs', 'cn-network-mapping.cjs', 'cn-shared-link-observations.cjs',
          'cn-shared-queue-observations.cjs', 'cn-short-peak-observations.cjs',
          'cn-bottleneck-review.cjs', 'cn-controlled-comparison.cjs', 'dn-reserve-review.cjs',
          'frozen-alignment.cjs', 'rd-18-implementation-review.cjs', 'rd-20-pilot-recovery.cjs',
          'rd-21-frozen-delivery.cjs', 'rd-27-workbook-compare.cjs', 'isolated-rebuild.cjs']


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def run(command, cwd=ROOT, env=None):
    p = subprocess.run(command, cwd=cwd, env=env, capture_output=True, text=True)
    check(p.returncode == 0, ' '.join(map(str, command)) + '\n' + p.stdout[-1600:] + p.stderr[-1600:])
    return p.stdout


def verify(work, archive):
    builds = [work / name for name in ('first.zip', 'second.zip')]
    for output in builds:
        run([sys.executable, 'tools/build-release.py', str(output)])
    check(builds[0].read_bytes() == builds[1].read_bytes(), 'The two clean builds differ')
    if archive:
        check(archive.read_bytes() == builds[0].read_bytes(), 'Archive differs from current files. Review the changes before testing the new version.')
    release = work / 'unpacked'
    names = (ROOT / 'tools/release-files.txt').read_text(encoding='utf-8').splitlines()
    with ZipFile(builds[0]) as package:
        check(package.namelist() == names + ['SHA256SUMS.txt'], 'Unexpected entries')
        hashes = ''.join(digest(ROOT / name) + '  ' + name + '\n' for name in names)
        check(package.read('SHA256SUMS.txt').decode() == hashes, 'Hash manifest differs from sources')
        package.extractall(release)
    for name in names:
        check(digest(release / name) == digest(ROOT / name), 'Unpacked file differs: ' + name)

    # One static test expects the build-time manifest. Reconstruct it from the verified archive in scratch.
    (release / 'tools').mkdir(exist_ok=True)
    (release / 'tools/release-files.txt').write_text(''.join(name + '\n' for name in names), encoding='utf-8')
    tests = release / 'tests'
    tests.mkdir()
    for name in SUITES + ['rd-e2b1-mapping-fixture.cjs', 'remediation-host-rebuild.mjs',
            'capability-fixture.cjs',
            'cn-envelope-fixture.cjs',
            'cn-environment-fixture.cjs',
            'cn-failover-fixture.cjs',
            'cn-joint-fixture.cjs',
            'cn-resource-fixture.cjs', 'cn-replica-fixture.cjs', 'cn-network-fixture.cjs', 'cn-storage-fixture.cjs',
            'cn-shared-link-fixture.cjs', 'cn-shared-queue-fixture.cjs', 'cn-short-peak-fixture.cjs',
            'cn-window-fixture.cjs', 'cn-bottleneck-fixture.cjs', 'cn-controlled-comparison-fixture.cjs',
            'connectivity-fixture.cjs',
            'dn-local-fixture.cjs',
            'dn-matching-fixture.cjs',
            'fabric-fixture.cjs',
            'listener-fixture.cjs',
            'mtu-fixture.cjs',
            'physical-fixture.cjs',
            'routing-fixture.cjs']:
        shutil.copyfile(ROOT / 'tests' / name, tests / name)
    for name in SUITES:
        out = work / 'test-output' / name
        out.mkdir(parents=True)
        run(['node', 'tests/' + name], cwd=release, env=dict(os.environ, REMEDIATION_TEST_OUTPUT=str(out)))

    # Use the unpacked scripts and this build's own templates. This is not a browser test.
    replay = json.loads(run(['node', str(HERE / 'replay-dn-reserve.cjs'), str(release),
                             str(work / 'test-output' / 'dn-reserve-review.cjs')]))
    check(replay['reset'] and replay['qualified']['gaps'] == 0 and replay['invalid']['gaps'] == 4,
          'Check DN reserve qualification and reset')

    # Resolve recheck.cjs relative to the unpacked copy. No script is added to the distributable archive.
    runner = release / 'docs' / HERE.name / 'recheck.cjs'
    runner.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(HERE / runner.name, runner)
    obs = json.loads(run(['node', str(runner)], cwd=release))
    check(obs == json.loads(run(['node', str(HERE / runner.name)])), 'Project and extracted observations differ')
    check(obs['inputInventory']['default'] == ['purpose', 'scene', 'failureScope', 'siteInventory'], 'Initial controls changed')
    check(len(obs['observations']) == 7 and not any(obs['observations'].values()), 'Review a prior risk')
    cross = obs['crossCheck']
    check(cross['count'] == cross['fullHandoffChecks'] == 80 and not cross['deployable'], 'Review handoff matrix')
    check(obs['networkDecisions']['count'] == 64, 'Review site matrix')
    check(obs['customSiteDecisions']['count'] == 96, 'Review custom site matrix')
    check(obs['cityDecisions']['count'] == 128, 'Review remote city and cluster matrix')
    check(obs['specialDecisions']['count'] == 64, 'Review special topology selection matrix')
    check(obs['reviewSummaries']['count'] == 32, 'Review professional summary matrix')
    check(obs['manualSites']['count'] == 30, 'Review per-site manual adjustment and restoration')
    check(obs['missingEvidenceControl']['canDeploy'] is False, 'Missing evidence must not authorize deployment')
    return dict(sha256=digest(builds[0]), runtimeFiles=len(names), identicalBuilds=True,
                matchesSuppliedPackage=bool(archive), verifiedUnpackedFiles=len(names), unpackedSuites=SUITES,
                recheckMatches=True, reserveReplay=replay, initialInputs=4, handoffs=80, siteChecks=64, customSiteChecks=96, cityChecks=128, specialChecks=64, summaryChecks=32, manualSiteChecks=30,
                reproducedRisks=0, browserTestedByThisScript=False, canDeploy=False)


def verify_checkpoint():
    """Check the saved continuation pointers against the current working tree, without editing it."""
    cp = json.loads((HERE / 'checkpoint.json').read_text(encoding='utf-8'))
    for field in ('archive', 'results', 'observations', 'current', 'previous'):
        name = HERE / cp[field]
        check(digest(name) == cp[field + 'Sha256'], 'Changed checkpoint file: ' + str(name))
    for name, expected in cp['sourceSha256'].items():
        check(digest(ROOT / name) == expected, 'Changed since checkpoint: ' + name)
    for pointer in cp['changes'] + cp['resume']:
        name = pointer['file']
        lines = (ROOT / name).read_text(encoding='utf-8').splitlines()
        n = pointer['line']
        check(1 <= n <= len(lines) and pointer['anchor'] in lines[n - 1],
              'Review saved position: ' + name + ' / ' + pointer['anchor'])
    recorded = json.loads((HERE / cp['results']).read_text(encoding='utf-8'))
    check(recorded['offline']['sha256'] == cp['archiveSha256'], 'Test report refers to a different ZIP')
    return HERE / cp['archive']


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    choice = parser.add_mutually_exclusive_group()
    choice.add_argument('--archive', type=Path, help='An earlier archive to compare against the current build')
    choice.add_argument('--checkpoint', action='store_true', help='Check saved locations and hashes, then retest that archive')
    args = parser.parse_args()
    archive = verify_checkpoint() if args.checkpoint else args.archive
    with TemporaryDirectory(prefix='goldendb-dual-') as scratch:
        report = verify(Path(scratch), archive)
        if args.checkpoint:
            report['checkpointMatches'] = True
        print(json.dumps(report, indent=2))
