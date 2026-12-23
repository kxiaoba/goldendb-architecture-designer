"""Reopen actual full and concise downloads after switching sites in one session."""
from collections import Counter
from pathlib import Path
import json
import sys
from openpyxl import load_workbook

base = Path(sys.argv[1])
states = json.loads((base/'handoff.json').read_text())
pairs = []
for state in states:
    if not state['exportPair']:
        continue
    name, labels = state['name'], state['labels']
    metro = name != 'remote'
    assert len(labels) == (2 if metro else 3)
    expected = state['expected']
    counts = Counter(row[1] for row in expected)
    snapshots = []
    for kind in ('brief','full'):
        book = load_workbook(base/f'{name}-{kind}.xlsx')
        summary = book['规划概览' if kind=='brief' else '方案摘要']
        fields = {r[0]:r[1] for r in list(summary.values)[2:]}
        assert fields['组网范围'] == ('同城双中心' if metro else '两地三中心'), fields['组网范围']
        hosts = list(book['服务器清单'].values)[2:]
        assert sorted([r[0],r[1],r[3],sum(r[7:11])] for r in hosts) == sorted(expected)
        planned = Counter()
        for row in list(book['规划主机清单'].values)[2:]:
            planned[row[0]] += row[3]
        assert counts==planned and len(counts)==len(labels)
        sheet = book['组网架构图']
        assert [v for v in list(sheet.values)[2][1:] if v] == labels
        assert [row[0] for row in list(sheet.values)[3:] if row[0]] == ['管理层','计算层','存储层']
        assert all(c.data_type not in ('e','f') for row in sheet for c in row)
        snapshots.append((list(sheet.values),sorted(map(str,sheet.merged_cells.ranges))))
        book.close()
    assert snapshots[0] == snapshots[1]
    pairs.append(dict(scenario=name,hosts=len(expected),sites=dict(counts)))
assert [p['scenario'] for p in pairs]==['first','remote','returned']
assert pairs[0]['sites']==pairs[-1]['sites']
print(json.dumps(dict(states=len(states),pairs=pairs),ensure_ascii=False))
