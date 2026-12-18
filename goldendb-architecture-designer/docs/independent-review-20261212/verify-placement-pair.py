"""Independently verify the two synthetic project ZIPs produced by tests/frozen-alignment.cjs."""
from collections import Counter
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sys
from xml.etree import ElementTree
from zipfile import ZipFile
from openpyxl import load_workbook


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def verify(path):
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
        check(len(hosts) == len(plan['hosts']) == 32 and len({c['id'] for c in members}) == len(members) == 43,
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
            books[kind] = dict(sheets=len(wb.sheetnames), sha256=sha256(raw).hexdigest())
    return dict(freeze=freeze['sha256'], hosts=len(hosts), components=len(members), books=books), identifiers


if __name__ == '__main__':
    folder = Path(sys.argv[1])
    old, before = verify(folder / 'synthetic-project.zip')
    new, after = verify(folder / 'moved-project.zip')
    check(old['freeze'] != new['freeze'], '变更后摘要未更新')
    check(before - after == Counter([('["Server-01","TID2-CN1"]', 'Server-01', '0')]), '原落位不符')
    check(after - before == Counter([('["Server-29","TID2-CN1"]', 'Server-29', '0')]), '新落位不符')
    edited = load_workbook(folder / 'edited-full.xlsx')
    check(edited['冻结交付标识']['B3'].value == old['freeze'] and edited['冻结落位对照']['A3'].value == 'Server-03',
          '测试副本未保留冻结首表或未改动目标单元格')
    print(json.dumps(dict(before=old, after=new, common=sum((before & after).values()), editedCopyRead=True,
                          canDeploy=False), indent=2))
