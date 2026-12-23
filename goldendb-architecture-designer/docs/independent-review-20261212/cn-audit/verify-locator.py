"""Check R53 synthetic host-loss diagnostics against the paginated DOM and XLSX."""
import json
import sys
from pathlib import Path
from openpyxl import load_workbook
from audit_r18 import DEVICE, OBS, COVERAGE, BUDGET, WINDOW, read_audit_sheets, verify_devices, verify_windows

page = json.loads(Path(sys.argv[1]).read_text())
book = load_workbook(sys.argv[2])
assert book.sheetnames == list(page)
for name, expected in page.items():
    actual = [['' if c.value is None else str(c.value) for c in row] for row in book[name].iter_rows(min_row=2)]
    assert actual == expected, name
    assert all(c.data_type != 'f' for row in book[name] for c in row)
sheets = read_audit_sheets(book)
inventory = {r[1]: (r[0], {f'T{i}': 1 for i in range(1, 5)} if r[2] else {}) for r in sheets[BUDGET]}
verify_devices(sheets[DEVICE], sheets[OBS], sheets[COVERAGE], inventory)
verify_windows(sheets, inventory)
issues = [r for r in sheets[DEVICE] if r[10] != '下界满足']
assert len(issues) == 6
assert all(r[4] == r[8] == r[9] == '—' and r[1] == 'H1' and 'T1、T2、T3、T4' in r[11] for r in issues)
locations = [(r[0], r[3], r[5], r[6], r[7], r[10]) for r in issues if r[2] == 'H2']
assert locations == [
    ('漏采接收', '网卡', 300, 600, 'RX Gbps', '缺少记录'),
    ('整盘峰值不符', '整盘', 0, 300, 'IOPS', '汇总不符'),
    ('网卡超阈值', '网卡', 0, 300, 'RX Gbps', '超过阈值'),
    ('网卡超阈值', '网卡', 300, 600, 'RX Gbps', '超过阈值'),
    ('整盘边界错位', '整盘', 0, 300, '—', '区间不符')]
assert all('0 / 10' in r[11] for r in issues if r[2] == 'H2')
assert sum(r[10] == '下界满足' for r in sheets[DEVICE]) == 100
print(json.dumps(dict(matchingRows={name:len(rows)-1 for name,rows in page.items()},
                      issues=len(issues), locations=locations, canDeploy=False), ensure_ascii=False))
