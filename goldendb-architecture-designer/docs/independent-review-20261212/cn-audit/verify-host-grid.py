"""Cross-check the T11 synthetic four-tenant cases against both actual XLSX sheets."""
from collections import defaultdict
from pathlib import Path
import json
import sys

from openpyxl import load_workbook


def verify(base):
    data = json.loads((base / 'cn-host-grid.json').read_text(encoding='utf-8'))
    book = load_workbook(base / 'cn-host-grid.xlsx', read_only=True)
    try:
        for title, key in [('共享资源去重', 'rows'), ('资源关联明细', 'links')]:
            sheet = book[title]
            actual = []
            for cells in sheet.iter_rows(min_row=3):
                assert all(c.data_type not in ('f', 'e') for c in cells), title
                actual.append(['' if c.value is None else c.value for c in cells])
            assert actual == data[key], title + ' 与页面数据不符'
    finally:
        book.close()

    # Independently reconstruct each unique direction, disk and queue from the raw rows.
    expected = defaultdict(set)
    readings = {}
    for case in data['cases']:
        for row in case['resourceReport']['bottleneckReport']['rows']:
            slot = (case['id'], row['startMs'], row['endMs'])
            wire = (row['cableId'], row['fromPortId'], row['toPortId'])
            link = (row['group'], row['serviceInstanceId'], row['replicaInstanceId'],
                    row['pathUseId'], row.get('pathId',''), row['owner']['tenantId'])
            signals = {s['domain']: s['value'] for s in row['signals']}
            port = row['egress']
            observations = [
                (('线缆方向', *wire, ''), (signals['network'], port['txDiscards'])),
                (('本地整盘', row['diskAssetId'], '', '', ''), (signals['storage'], '')),
            ]
            for q in port['queues']:
                observations.append((('出口队列', *wire, q['id']), (q['droppedPkts'], q['samplePeakBytes'])))
            for asset, values in observations:
                key = slot + asset
                expected[key].add(link)
                assert readings.setdefault(key, values) == values, key

    state = {'同窗': '已核对', '第四租户错位': '区间重叠', '整体错位': '主机区间',
             '漏掉一个副本区间': '关联缺段', '运行不同': '运行编号',
             '幸存主机缺失': '缺失', '主机分段不一致': '主机区间'}
    if len(data['cases']) != 7:
        state.update({'第四租户归属变化':'租户归属待核 · P4 第 2 段',
                      '第四租户路径变化':'物理路径待核 · P4 第 2 段',
                      '第四租户路径缺失':'物理路径待核 · P4 第 2 段'})
    if len(data['cases']) == 13:
        state.update({'四租户共用一路径':'已核对', '同一引用指向两条路径':'物理路径待核',
                      '同一副本跨路径归属冲突':'租户归属待核'})
    totals = {7: (64,220), 10: (88,316), 13: (112,420)}
    assert set(state) == {c['id'] for c in data['cases']}
    assert len(data['rows']) == len(expected) == totals[len(state)][0]
    actual_links = defaultdict(set)
    for r in data['links']:
        actual_links[tuple(r[:8])].add(tuple(r[8:14]))
        assert r[14] == (4 if state[r[0]] == '已核对' else ''), r
        assert state[r[0]] in r[15], r
    assert actual_links == expected and len(data['links']) == sum(map(len, expected.values())) == totals[len(state)][1]
    seen = set()
    for r in data['rows']:
        key = tuple(r[:8])
        assert key not in seen and key in expected, key
        seen.add(key)
        assert r[8] == len({(a[0], a[2]) for a in expected[key]}), key
        assert r[9] == len({a[3] for a in expected[key]}), key
        assert (r[11], r[13]) == readings[key] and state[r[0]] in r[14], r
    return dict(scenarios=len(state), resources=len(seen), associations=len(data['links']),
                matched=sum(r[14] == '已核对' for r in data['rows']), pending=sum('待核' in r[14] for r in data['rows']))


if __name__ == '__main__':
    print(json.dumps(verify(Path(sys.argv[1])), ensure_ascii=False))
