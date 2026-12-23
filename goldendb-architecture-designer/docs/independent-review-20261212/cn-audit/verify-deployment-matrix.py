"""Read final XLSX files independently of the browser's sheet serializer."""
from pathlib import Path
from openpyxl import load_workbook
import json
import sys

base = Path(sys.argv[1])
expected = {r['id']:r for r in json.loads((base / 'expected.json').read_text())}
snapshots = []
for name in ['brief', 'full']:
    book = load_workbook(base / (name + '.xlsx'))
    overview = book['组网架构图']
    actual = [[v or '' for v in row] for row in list(overview.values)[2:]]
    assert actual == json.loads((base/'displayed.json').read_text())
    assert [r[0] for r in actual[1:] if r[0]] == ['管理层','计算层','存储层']
    assert all(c.alignment.wrap_text for row in list(overview.rows)[2:] for c in row if c.value)
    assert overview.freeze_panes == 'B4'
    assert not any(c.data_type in ('e','f') for row in overview for c in row)
    assert len([v for v in actual[0][1:] if v]) == 2
    assert overview.max_column == 13
    found_map = []
    for col in range(2,overview.max_column,2):
        for row in range(4,overview.max_row+1):
            label = overview.cell(row,col).value
            if label and '机柜' in label:
                rack = label
            elif label and '\nIP：' in label:
                host,ip = label.splitlines()
                assert ip=='IP：待规划' and expected[host]['rack']==rack
                assert expected[host]['az']==(col-2)//6
            component = overview.cell(row,col+1)
            if component.value:
                assert component.value in expected[host]['values']
                assert component.value.endswith(' · 主副本') == (component.fill.fgColor.value=='FFE2F0D9')
                found_map.append((host,component.value))
    assert sorted(found_map) == sorted((h,v) for h,t in expected.items() for v in t['values'])
    snapshots.append((list(overview.values), sorted(map(str,overview.merged_cells.ranges)),
                      [[c.style_id for c in row] for row in overview.rows],
                      [r.height for r in overview.row_dimensions.values()],
                      [c.width for c in overview.column_dimensions.values()]))
    sheet = book['组网规划']
    assert sheet.freeze_panes == 'B7'
    ranges = list(sheet.merged_cells.ranges)
    snapshots.append((list(sheet.values), sorted(map(str, ranges)),
                      [[c.style_id for c in row] for row in sheet.rows],
                      [r.height for r in sheet.row_dimensions.values()],
                      [c.width for c in sheet.column_dimensions.values()]))
    assert '共享 GTM 服务于核心账务、支付清算、客户信息' in sheet['B3'].value
    found = set()
    instances = []
    masters = 0
    for area in ranges:
        i, j = area.min_row, area.min_col
        value = str(sheet.cell(i, j).value)
        if '\nIP：' not in value:
            continue
        host, ip, spec = value.splitlines()
        assert host not in found and ip == 'IP：待规划' and spec
        found.add(host)
        target = expected[host]
        az = (j - 2) // 6
        assert az == target['az'] and j == area.max_col and j % 2 == 0
        assert sheet.cell(i-1, 2 + az*6).value == target['rack']
        layer = next(sheet.cell(r, 1).value for r in range(i, 6, -1) if sheet.cell(r, 1).value)
        assert layer == target['layer']
        values = []
        for r in range(i, area.max_row + 1):
            c = sheet.cell(r, j+1)
            if not c.value:
                continue
            assert c.alignment.wrap_text and ' · ' in c.value
            primary = c.value.endswith(' · 主副本')
            assert primary == (c.fill.fgColor.value == 'FFE2F0D9')
            if primary:
                assert '-M · ' in c.value
                masters += 1
            values.append(c.value)
            instances.append((host, c.value))
        assert values == target['values'], host
    assert found == set(expected)
    if name == 'full':
        assert sorted(instances) == sorted((r[0],r[6]) for r in list(book['组件实例'].values)[2:])
    book.close()
assert snapshots[:2] == snapshots[2:]
print(json.dumps(dict(hosts=len(found),instances=len(instances),masters=masters,
                      matchingValuesStylesDimensionsAndMerges=True)))
