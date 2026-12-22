"""Read two unedited planning exports for the same scenario. Requires openpyxl 3.1.
Checks internal agreement only. This does not approve a deployment or verify a signature.
"""
import argparse
import json
import re
from pathlib import Path
from zipfile import ZipFile
from openpyxl import load_workbook

FIELDS = ('交付状态', '交付阶段', '组网范围', '生产设计门禁', '部署方式', '设计模块',
          '红线结论', '实际服务器', 'GTM 实例', 'CN 总实例', 'DN Group 总数', 'DN 副本实例')


def check(ok, message):
    if not ok:
        raise ValueError(message)


def summary(sheet):
    check(sheet.freeze_panes == 'A3' and sheet.auto_filter.ref == f'A2:C{sheet.max_row}',
          f'{sheet.title} 冻结行或筛选范围不符')
    fields = {}
    for row in sheet.iter_rows(min_row=3):
        key = row[0].value
        if key not in FIELDS and key != '组网专项':
            continue
        check(key not in fields, f'{sheet.title} 重复字段 {key}')
        fields[key] = (row[1].value, row[2].value)
        if key in ('组网专项', '红线结论', '组网范围'):
            height = sheet.row_dimensions[row[0].row].height or 0
            check(row[2].alignment.wrap_text and height >= (44 if key == '组网专项' else 28),
                  f'{sheet.title} 的 {key} 换行或行高异常')
    for key in FIELDS:
        check(key in fields, f'{sheet.title} 缺少 {key}')
    return fields


def site_counts(book, fields):
    network = book['组网规划']
    names = [cell.value.split(' · ')[0] for cell in network[4][1::6]]
    check(names and len(names) == len(set(names)), '中心名称缺失或重复')
    hosts = list(book['服务器清单'].values)[2:]
    tenants = book['租户资源']
    check(tenants['X2'].value == '各中心有效落位 / 目标（按实例身份核对）', '缺少第十七轮逐中心落位明细')
    check(tenants.auto_filter.ref == f'A2:X{tenants.max_row}' and tenants.freeze_panes == 'A3', '租户表筛选或冻结异常')
    check(all(h[1] in names for h in hosts), '服务器所属中心无效')
    # Keep raw counts from the inventory separate from validated counts by tenant.
    totals = {name: [0] * 6 for name in names}
    ids = set()
    groups = 0
    for row in tenants.iter_rows(min_row=3):
        values = [cell.value for cell in row]
        tenant = values[20]
        check(tenant and tenant not in ids, '租户 ID 缺失或重复')
        ids.add(tenant)
        groups += values[10]
        lines = values[23].splitlines()
        check(len(lines) == len(names), f'{tenant} 中心不全')
        check(row[23].alignment.wrap_text and (tenants.row_dimensions[row[0].row].height or 0) >= 18 * len(names),
              f'{tenant} 各中心明细换行或行高不足')
        cn_targets, dn_target = [], 0
        for name, line in zip(names, lines):
            match = re.fullmatch(re.escape(name) + r'  CN (\d+)/(\d+) · DN 副本 (\d+)/(\d+) · Group (\d+)/(\d+)', line)
            check(match, f'{tenant} {name} 落位明细格式不符')
            counts = list(map(int, match.groups()))
            cn, tc, dn, td, covered, planned = counts
            check(cn <= tc and dn <= td and covered <= min(dn, planned) and planned <= min(td, values[10])
                  and planned - covered <= td - dn, f'{tenant} {name} 有效落位数量不符')
            cn_targets.append(f'{name}:{tc}')
            dn_target += td
            totals[name] = [a + b for a, b in zip(totals[name], counts)]
        check(' / '.join(cn_targets) == values[8] and sum(int(t.split(':')[-1]) for t in cn_targets) == values[9],
              f'{tenant} 各中心 CN 与租户目标不符')
        check(dn_target == values[14] == values[10] * values[13], f'{tenant} DN 目标不符')
    check(groups == fields['DN Group 总数'][0] and sum(v[1] for v in totals.values()) == fields['CN 总实例'][0]
          and sum(v[3] for v in totals.values()) == fields['DN 副本实例'][0], '摘要与租户目标不符')
    result = []
    for i, name in enumerate(names):
        cn, tc, dn, td, covered, planned = totals[name]
        records = [h for h in hosts if h[1] == name]
        raw_cn, raw_dn = (sum(h[k] for h in records) for k in (7, 8))
        cell = network.cell(5, 2 + 6*i)
        lines = cell.value.splitlines()
        check(cell.alignment.wrap_text and (network.row_dimensions[5].height or 0) >= 18 * len(lines),
              f'{name} 中心摘要行高不足')
        check(lines[0].startswith(f'规划主机 {len(records)} 台') and cn <= raw_cn and dn <= raw_dn
              and lines[1] == f'落位 / 目标：CN {raw_cn}/{tc} · DN {raw_dn}/{td}', f'{name} 服务器与组网数量不符')
        gaps = [f'有效落位缺口：CN {tc-cn} · DN 副本 {td-dn} · Group {planned-covered}']
        if groups > planned:
            gaps.append(f'本中心未安排副本：{groups-planned} 个 Group')
        check(lines[5:] == gaps, f'{name} 缺口与逐租户汇总不符')
        result.append(dict(site=name, hosts=len(records), cnGap=tc-cn, dnGap=td-dn, groupGap=planned-covered,
                           unplannedGroups=groups-planned))
    return result


def compare(full, brief):
    fields = summary(full['方案摘要'])
    check(fields == summary(brief['规划概览']), '两版摘要不同')
    has_map = '组网架构图' in full.sheetnames
    check(('组网架构图' in brief.sheetnames) == has_map, '两版架构图缺失不一致')
    check(len(brief.sheetnames) == (8 if has_map else 7), '请提供精简版规划工作簿')
    if has_map:
        check(list(full['组网架构图'].values) == list(brief['组网架构图'].values), '两版架构图不同')
    for name in ['组网规划', '服务器清单', '规划主机清单', '租户资源']:
        check(list(full[name].values) == list(brief[name].values), f'{name} 数据不同')
    check(fields['实际服务器'][0] == brief['服务器清单'].max_row - 2, '服务器总数不符')
    if fields['组网范围'][0] == '三地五中心':
        note = fields.get('组网专项', ('', ''))[1] or ''
        check('三地五中心' in note and '仲裁位置' in note and '现场验收' in note, '专项说明缺失')
    else:
        check('组网专项' not in fields, '普通组网残留专项说明')
    risks = [r[3] for r in list(full['风险水位'].values)[2:] if r[:2] == ('架构红线', '高风险')]
    actions = list(brief['问题与待办'].values)[2:]
    hard = [r[3] for r in actions if r[1] in ('架构红线', '风险水位 / 架构红线')]
    check(sorted(set(risks)) == sorted(hard), '红线明细重复或遗漏')
    check(fields['红线结论'][0] == (f'未通过（{len(risks)} 项）' if risks else '通过'), '红线数量不符')
    if risks or fields['生产设计门禁'][0] == '阻断':
        check(fields['交付阶段'][0] == '阻断', '专项提示覆盖了阻断状态')
    pending = [r[1] for r in brief['规划概览'].values if r[0] == '待办条目']
    check(pending == [sum(r[0] != '待独立核验' for r in actions)], '待办数量不符')
    sites = site_counts(brief, fields)
    check(sites == site_counts(full, fields), '两版各中心数量不符')
    return dict(sites=sites, mode=fields['组网范围'][0], stage=fields['交付阶段'][0], hosts=fields['实际服务器'][0],
                redlines=len(risks), tasks=pending[0])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('full', type=Path)
    parser.add_argument('concise', type=Path)
    args = parser.parse_args()
    for path in [args.full, args.concise]:
        with ZipFile(path) as book:
            check(book.testzip() is None, f'{path.name} 文件损坏')
    print(json.dumps(compare(load_workbook(args.full), load_workbook(args.concise)), ensure_ascii=False))
