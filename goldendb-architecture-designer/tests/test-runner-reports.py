"""Drive the CLI with reports from isolated synthetic child processes."""
import json
from pathlib import Path
import subprocess
import shutil
import sys
import tempfile

runner = Path(__file__).with_name('run-regressions.py')
cases = {
    'checks-pass': ({'checks': [{'pass': True}]}, 'passed'),
    'one-fails': ([{'pass': True}, {'pass': False}], 'failed'),
    'browser-error': ({'results': [{'pass': True}], 'errors': ['page error']}, 'failed'),
    'empty': ([], 'failed'),
    'empty-browser-error': ({'results': [], 'errors': ['page error']}, 'failed'),
    'invalid-row': ({'checks': [{'pass': 'false'}]}, 'failed'),
    'scalar': (7, 'failed'),
    'numeric-checks': ({'checks': 2}, 'failed'),
    'json-null': (None, 'failed'),
    'exit-code-only': (None, 'passed'),
}
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    folder = root/'tests'
    folder.mkdir()
    shutil.copy2(runner, folder/runner.name)
    inventory = []
    for name,(report,_) in cases.items():
        file = name+'.cjs'
        inventory.append(dict(file=file,kind='core',cwd='project',scope='required'))
        source = '' if name=='exit-code-only' else (
            "require('node:fs').writeFileSync(process.env.REMEDIATION_TEST_OUTPUT+'/results.json',"
            +json.dumps(json.dumps(report))+');')
        (folder/file).write_text(source)
    (folder/'regression-inventory.json').write_text(json.dumps(inventory))
    output = root/'out'
    run = subprocess.run([sys.executable,str(folder/runner.name),'--output',str(output)],capture_output=True,text=True)
    result = {Path(r['file']).stem:r['status'] for r in json.loads((output/'results.json').read_text())}
    assert result == {k:v[1] for k,v in cases.items()}, result
    assert run.returncode == 1, run.stderr
    print(f'{len(result)} CLI report cases passed')
