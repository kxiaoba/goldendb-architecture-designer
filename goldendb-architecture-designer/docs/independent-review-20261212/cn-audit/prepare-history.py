"""Generate synthetic R17 history in a new directory with the archived R17 planner."""
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile
from openpyxl import load_workbook

review = Path(__file__).resolve().parents[1]
checkpoint = json.loads((review / 'checkpoint-round17.json').read_text(encoding='utf-8'))
archive = review / checkpoint['archive']
if sha256(archive.read_bytes()).hexdigest() != checkpoint['archiveSha256']:
    raise ValueError('第十七轮归档与检查点不一致')
destination = Path(sys.argv[1]).resolve()
destination.mkdir()
with TemporaryDirectory() as scratch:
    with ZipFile(archive) as package:
        package.extractall(scratch)
    tests = Path(scratch) / 'tests'
    tests.mkdir()
    fixture = 'rd-21-frozen-delivery.cjs'
    (tests / fixture).write_bytes((review.parents[1] / 'tests' / fixture).read_bytes())
    subprocess.run(['node', 'tests/' + fixture], cwd=scratch, check=True,
                   env=dict(os.environ, REMEDIATION_TEST_OUTPUT=str(destination)))
book = load_workbook(destination / 'synthetic-full.xlsx')
sheet = book['风险水位']
if sheet['B3'].value != '仅测试':
    raise ValueError('历史样例的目标单元格不符')
sheet['B3'] = '已编辑副本'
edited = destination / 'edited-full.xlsx'
book.save(edited)
if load_workbook(edited)['风险水位']['B3'].value != '已编辑副本':
    raise ValueError('副本重读不符')
