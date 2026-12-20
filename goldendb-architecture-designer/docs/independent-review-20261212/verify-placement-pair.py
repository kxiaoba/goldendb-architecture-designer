"""Independently verify the synthetic project ZIPs produced by tests/frozen-alignment.cjs."""
from collections import Counter
from hashlib import sha256
from io import BytesIO
import json
import re
from pathlib import Path
import sys
from xml.etree import ElementTree
from zipfile import ZipFile
from openpyxl import load_workbook


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def verify_planning(wb, kind, payload):
    design = payload['design']
    hosts, members = payload['hosts'], payload['components']
    full = kind == 'full'
    overview = list(wb['方案摘要' if full else '规划概览'].values)[2:]
    totals = {'实际服务器': len(hosts), '租户数量': len(design['tenantPlans']), 'CN 总实例': design['totalCn'],
              'DN Group 总数': design['shardCount'], 'DN 副本实例': design['dnInstances'],
              'GTM 实例': design['gtmNodes'], '管理节点': design['managementNodes']}
    for name, value in totals.items():
        check([r[1] for r in overview if r[0] == name] == [value], kind + name)
    recovery = payload['foundation']['rebuild']
    label = 'DN整机重建必要条件' if full else '接管与恢复'
    text, = [r[2] for r in overview if r[0] == label]
    match = re.match(r'^DN整机重建必要条件：(\d+)个单机失效场景，预算内可排布(\d+)、存在缺口(\d+)、未评估(\d+)。', text)
    check(match is not None, label + ' 格式不符')
    n, placed, gaps, unknown = map(int, match.groups())
    check((gaps, unknown) == (recovery['gaps'], recovery['unknown']), label + ' 缺口或待核数不符')
    check((n, placed, gaps, unknown) == (0, 0, 0, 1) or
          n == len({c['hostId'] for c in members if c['type'] == 'DN'}) == placed + gaps + unknown > 0,
          label + ' 失效场景或预算内可排布数不符')
    centers = list(wb['组网规划'].values)[4]
    tenants = list(wb['租户资源'].values)[2:]
    check([r[20] for r in tenants] == [t['tenantId'] for t in design['tenantPlans']], '租户身份不符')
    # All assigned replicas in these specific fixtures have valid identities.
    # Only the 24-host sample is short, in the first tenant of each site.
    result = []
    for i in range(design['azCount']):
        local = [c for c in members if c['zone'] == str(i)]
        count = Counter(c['type'] for c in local)
        machines = sum(h['zone'] == str(i) for h in hosts)
        idle = machines - len({c['hostId'] for c in local})
        gap = 2 if len(hosts) == 24 else 0
        control_gap = 1 if len(hosts) == 24 else 0
        lines = centers[1 + i * 6].splitlines()
        cn, dn, gtm, mgr = (count[k] for k in ['CN', 'DN', 'GTM', 'MGR'])
        check(lines[0] == f'规划主机 {machines} 台（{idle} 台无实例落位）', '中心主机不符')
        check(lines[1] == f'落位 / 目标：CN {cn}/{cn} · DN {dn}/{dn+gap}', '中心 CN/DN 数量不符')
        check(lines[2] == f'落位 / 目标：GTM {gtm}/{gtm+control_gap} · 管理 {mgr}/{mgr}', '中心控制实例不符')
        check(lines[5] == f'有效落位缺口：CN 0 · DN 副本 {gap} · Group 0', '中心缺口不符')
        for j, row in enumerate(tenants):
            items = [c for c in local if c['tenantId'] == row[20]]
            valid_cn = sum(c['type'] == 'CN' for c in items)
            copies = [c for c in items if c['type'] == 'DN']
            groups = len({c['group'] for c in copies})
            expected = (f'中心{chr(65+i)}  CN {valid_cn}/{valid_cn} · DN 副本 '
                        f'{len(copies)}/{len(copies)+(gap if j==0 else 0)} · Group {groups}/{row[10]}')
            check(row[23].splitlines()[i] == expected, kind + ' 租户落位或缺口不符')
        check(lines[6:] == [], '合成样例没有未安排副本 Group，不应出现额外说明')
        result.append(dict(hosts=machines, idle=idle, components=count, missingDN=gap, missingGTM=control_gap))
    return dict(sites=result, rebuild=recovery)


def verify(path, expected_hosts=32, expected_components=43):
    with ZipFile(path) as archive:
        check(archive.testzip() is None, '项目 ZIP 损坏')
        manifest = json.loads(archive.read('manifest.json'))
        for entry in manifest['entries']:
            raw = archive.read(entry['path'])
            check(len(raw) == entry['bytes'] and sha256(raw).hexdigest() == entry['sha256'], entry['path'])
        plan = json.loads(archive.read('data/implementation.json'))
        freeze = json.loads(archive.read('data/freeze.json'))
        check(plan['canDeploy'] is False and manifest['stage'] == 'draft', '样例应为草案')
        check(plan['freezeSha256'] == freeze['sha256'] == manifest['freezeSha256'], '冻结不一致')
        check(plan['components'] == freeze['payload']['components'], '实施清单组件不一致')
        check(plan['hosts'] == freeze['payload']['hosts'], '主机清单不一致')
        hosts = {h['id']: h['zone'] for h in plan['hosts']}
        members = plan['components']
        check(len(hosts) == len(plan['hosts']) == expected_hosts and len({c['id'] for c in members}) == len(members) == expected_components,
              '主机或组件数量不符')
        identifiers = Counter((c['id'], c['hostId'], c['zone']) for c in members)
        for view in ('logical', 'physical'):
            root = ElementTree.fromstring(archive.read('data/' + view + '.svg'))
            rows = Counter((e.get('data-component-id'), e.get('data-host-id'), e.get('data-zone'))
                           for e in root.iter() if 'data-component-id' in e.attrib)
            check(rows == identifiers, view + ' 实例落位不一致')
            if view == 'physical':
                check(Counter(e.get('data-planning-host') for e in root.iter() if 'data-planning-host' in e.attrib)
                      == Counter(hosts.keys()), '物理图主机不一致')
        columns = ('hostId', 'zone', 'id', 'type', 'tenantId', 'group', 'role')
        expected = Counter(tuple(c.get(k) or '' for k in columns) for c in members)
        for h in set(hosts) - {c['hostId'] for c in members}:
            expected[h, hosts[h], '', '无实例', '', '', ''] += 1
        books = {}
        for kind in ('full', 'concise'):
            raw = archive.read('data/planning-' + kind + '.xlsx')
            wb = load_workbook(BytesIO(raw))
            check(wb['冻结交付标识']['B3'].value == freeze['sha256'], kind + ' 冻结摘要不符')
            check(Counter(r[:7] for r in list(wb['冻结落位对照'].values)[2:]) == expected, kind + ' 实例明细不一致')
            check(Counter(r[0] for r in list(wb['服务器清单'].values)[2:]) == Counter(hosts.keys()), '主机不一致')
            if kind == 'full':
                check(Counter((r[-1], r[0], hosts[r[0]]) for r in list(wb['组件实例'].values)[2:]) == identifiers,
                      '完整表实例编号不符')
            check(all(c.data_type not in ('f', 'e') for sheet in wb for row in sheet for c in row),
                  kind + ' 含错误或公式')
            planning = verify_planning(wb, kind, freeze['payload'])
            if kind == 'full':
                reference = planning
            check(planning == reference, '两版核算结果不同')
            books[kind] = dict(sheets=len(wb.sheetnames), sha256=sha256(raw).hexdigest())
    return dict(freeze=freeze['sha256'], hosts=len(hosts), components=len(members), planning=reference, books=books), identifiers


if __name__ == '__main__':
    folder = Path(sys.argv[1])
    old, before = verify(folder / 'synthetic-project.zip')
    new, after = verify(folder / 'moved-project.zip')
    shortfall = three_site = None
    if '--extended' in sys.argv or (folder / 'shortfall-project.zip').exists():
        shortfall, _ = verify(folder / 'shortfall-project.zip', 24, 37)
        three_site, _ = verify(folder / 'three-site-project.zip', 48, 49)
    check(old['freeze'] != new['freeze'], '变更后摘要未更新')
    check(before - after == Counter([('["Server-01","TID2-CN1"]', 'Server-01', '0')]), '原落位不符')
    check(after - before == Counter([('["Server-29","TID2-CN1"]', 'Server-29', '0')]), '新落位不符')
    edited = load_workbook(folder / 'edited-full.xlsx')
    check(edited['冻结交付标识']['B3'].value == old['freeze'] and edited['冻结落位对照']['A3'].value == 'Server-03',
          '测试副本未保留冻结首表或未改动目标单元格')
    print(json.dumps(dict(before=old, after=new, shortfall=shortfall, threeSite=three_site,
                          common=sum((before & after).values()), editedCopyRead=True,
                          canDeploy=False), indent=2))
