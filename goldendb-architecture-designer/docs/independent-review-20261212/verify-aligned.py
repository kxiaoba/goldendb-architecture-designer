"""Read back the synthetic R24 workbook produced by tests/cn-host-loss.cjs."""
import json
from pathlib import Path
import sys

from openpyxl import load_workbook


def check(condition, message):
    if not condition:
        raise ValueError(message)


def verify(path):
    book = load_workbook(path)
    check(book.sheetnames == ['多资源同窗核对', '受控对照证据'], '专项工作表缺失或顺序错误')
    windows, controls = book.worksheets
    for sheet, width, count in ((windows, 17, 8), (controls, 11, 4)):
        check(sheet.max_column == width and sheet.max_row == count, sheet.title+' 行列不符')
        check(all(c.data_type not in ('f', 'e') for row in sheet for c in row), sheet.title+' 含公式或错误')
        check(all(sheet.row_dimensions[i].height >= 26 for i in range(3, count+1)), sheet.title+' 行高缺失')
    rows = list(windows.values)[2:]
    first, second, missing, following, valid, issue = rows
    check([r[0] for r in rows] == ['case']*2+['partial']*2+['shifted']*2, '情景混用')
    check(first[1:6] == ('g','S','R','wire a → b / d','0–1000') and first[13] == 'path-use', '对象或区间不符')
    check(first[11] == '80 至 120' and '40 / 40 IOPS' in first[7] and '40 / 40 %' in first[6], '资源或积压不符')
    check(first[14] == '6' and first[15] == 'be 2 包，采样最大占用 4096 B；priority 4 包，采样最大占用 8192 B',
          '首段未按发送端连续子区间核对')
    check(second[5] == '1000–2000' and second[14] == '3' and 'be 1 包，采样最大占用 0 B' in second[15]
          and second[12] == '总积压减少', '第二段误用前段读数')
    check(missing[15].startswith('be 待补；priority 4 包') and following[15].startswith('be 待补；priority 2 包'),
          '漏采队列被填充或影响其他队列')
    check(valid[5] == '1000–2000' and '0–1000 ms' in issue[12] and '误差超出' in issue[12]
          and not any(issue[1:12]+issue[13:]), '错位区间仍有值或相邻区间丢失')
    check('A/B/A 2/2' in first[16] and not any(r[16] for r in rows[1:]), '对照跨区间或跨情景')
    runs = set()
    for row in list(controls.values)[2:]:
        check(row[0] == first[0] and row[10] == 'g / R / d / path-use / wire a → b / 0–1000 ms', '对照对象不符')
        check(row[7:9] == ('20.00','25.00'), '对照比例不符')
        runs.update(row[3].split(' / '))
    check(len(runs) == 6, '两轮对照复用了运行编号')
    return dict(windows=len(rows)-1, shifted=1, controlRounds=2, distinctRuns=len(runs), synthetic=True, canDeploy=False)


if __name__ == '__main__':
    print(json.dumps(verify(Path(sys.argv[1])), indent=2))
