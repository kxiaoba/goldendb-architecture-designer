"""Independent readback of the synthetic T13 sample, using openpyxl and Node.js."""
from collections import Counter
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from xml.etree import ElementTree
from zipfile import ZipFile
import openpyxl

HERE = Path(__file__).resolve().parent
SAMPLE = HERE / '第七轮同版交付验收样例.zip'
COMPARE = """
const fs=require('node:fs'),api=require('./project-delivery.js');
(async()=>{
 const [source,...files]=process.argv.slice(1);
 const review=await api.inspect(fs.readFileSync(source),{now:'2026-12-13T11:00:00.000Z'});
 const states=[];
 for(const path of files)states.push((await api.compareWorkbook(review,fs.readFileSync(path))).classification);
 console.log(JSON.stringify(states));
})().catch(e=>{console.error(e);process.exitCode=1});
"""


def verify(source, tmp):
    z = ZipFile(source)
    assert z.testzip() is None
    manifest = json.loads(z.read('manifest.json'))
    assert manifest['stage'] == 'draft' and len(z.namelist()) == len(manifest['entries']) + 1
    payload = {}
    for entry in manifest['entries']:
        data = z.read(entry['path'])
        assert len(data) == entry['bytes'] and sha256(data).hexdigest() == entry['sha256']
        payload[entry['role']] = data
    snapshot = json.loads(payload['freeze'])
    impl = json.loads(payload['implementation'])
    assert snapshot['sha256'] == manifest['freezeSha256'] == impl['freezeSha256']
    assert not impl['canDeploy']
    for key in ('hosts', 'components', 'preflight', 'replicaGroups'):
        assert snapshot['payload'][key] == impl[key]
    hosts = {h['id']: h['zone'] for h in impl['hosts']}
    instances = impl['components']
    assert len(hosts) == len(impl['hosts']) == 32 and len(instances) == 43
    links = Counter((c['id'], c['hostId'], c['zone']) for c in instances)
    assets = {h['id']: h for h in impl['preflight']['assets']}
    ledger = []
    for host, zone in hosts.items():
        members = [c for c in instances if c['hostId'] == host]
        for c in members or [{}]:
            ledger.append((host, zone, c.get('id'), c.get('type', '无实例'), c.get('tenantId'),
                           c.get('group'), c.get('role'), assets[host]['physicalId'], assets[host]['rackId']))
    assert len(ledger) == 47
    for role in ('logical', 'physical'):
        root = ElementTree.fromstring(payload[role])
        assert snapshot['sha256'] in ''.join(root.itertext())
        elements = [v.attrib for v in root.iter() if 'data-component-id' in v.attrib]
        assert links == Counter((v['data-component-id'], v['data-host-id'], v['data-zone']) for v in elements)
        if role == 'physical':
            assert Counter(hosts.keys()) == Counter(v.attrib['data-planning-host'] for v in root.iter()
                                                   if 'data-planning-host' in v.attrib)
    report = {'sampleSha256': sha256(source.read_bytes()).hexdigest(), 'openpyxl': openpyxl.__version__,
              'hosts': len(hosts), 'componentsPerDiagram': len(instances), 'ledgerRows': len(ledger)}
    paths = []
    for role, total in [('concise', 9), ('full', 34)]:
        wb = openpyxl.load_workbook(BytesIO(payload[role]))
        assert len(wb.sheetnames) == total and wb.sheetnames[:2] == ['冻结交付标识', '冻结落位对照']
        assert not any(cell.data_type == 'e' for sheet in wb for row in sheet for cell in row)
        meta = dict(list(wb.worksheets[0].values)[2:])
        assert meta['冻结 SHA-256'] == snapshot['sha256'] and meta['交付角色'] == 'goldendb-delivery-role:' + role
        assert meta['规划主机数'] == 32 and meta['组件实例数'] == 43
        sheet = wb.worksheets[1]
        assert sheet.auto_filter.ref == 'A2:I49'
        actual = [tuple(v if v != '' else None for v in row) for row in list(sheet.values)[2:]]
        assert actual == ledger
        servers = list(wb['服务器清单'].values)[2:]
        assert [r[0] for r in servers] == list(hosts)
        for row in servers:
            counts = Counter(c['type'] for c in instances if c['hostId'] == row[0])
            assert row[7:11] == tuple(counts[t] for t in ('CN', 'DN', 'GTM', 'MGR'))
        if role == 'full':
            detail = wb['组件实例']
            assert detail.auto_filter.ref == 'A2:L45'
            assert Counter((r[11], r[0], hosts[r[0]]) for r in list(detail.values)[2:]) == links
        else:
            assert '组件实例' not in wb.sheetnames
        for variant in ('resaved', 'edited'):
            path = tmp / f'{role}-{variant}.xlsx'
            if variant == 'edited':
                sheet['A3'] = 'Server-03'
            wb.save(path)
            again = openpyxl.load_workbook(path)
            assert again.sheetnames == wb.sheetnames
            assert again.worksheets[1]['A3'].value == ('Server-03' if variant == 'edited' else 'Server-01')
            assert [r[2] for r in list(again.worksheets[1].values)[2:]] == [r[2] for r in ledger]
            paths.append(path)
        report[role] = {'sheets': total, 'serverRows': len(servers), 'errorCells': 0}
    states = json.loads(subprocess.check_output(['node', '-e', COMPARE, source, *paths], cwd=HERE.parents[1]))
    assert states == ['unbound'] * 4
    report['copyChecks'] = dict(zip([p.stem for p in paths], states))
    return report


if __name__ == '__main__':
    if not __debug__:
        sys.exit('Run without -O to keep all checks enabled.')
    with TemporaryDirectory() as folder:
        result = verify(Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else SAMPLE, Path(folder))
        print(json.dumps(result, indent=2))
