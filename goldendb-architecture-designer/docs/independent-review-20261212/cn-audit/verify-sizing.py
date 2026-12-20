"""Read the R29 two-site synthetic exports and compare full and concise projections."""
from pathlib import Path
import sys
import json
from openpyxl import load_workbook


def check(condition, message):
    if not condition:
        raise ValueError(message)


def verify(folder):
    results = []
    for entry in json.loads((folder/'sizing.json').read_text()):
        policy, trace = entry['policy'], entry['trace']
        check(len(trace)==5 and trace[0]['hosts']==trace[-1]['hosts'], '恢复后主机数不符')
        expected = trace[2]
        reference = None
        for kind in ['full','brief']:
            path = folder/f'{policy}-{kind}.xlsx'
            wb = load_workbook(path, read_only=True)
            try:
                def read(sheet):
                    return list(wb[sheet].values)[2:]
                tenants, hosts = read('租户资源'), read('服务器清单')
                check(len(tenants)==4 and len(hosts)==expected['hosts'], '租户数或主机数不符')
                check(len(set(r[0] for r in hosts))==len(hosts), '主机 ID 重复')
                check(all(c.data_type not in ('e','f') for name in ['租户资源','服务器清单'] for row in wb[name] for c in row), '明细含公式或错误')
                check(reference is None or reference==(tenants,hosts), '精简版和完整版数据不符')
                reference = (tenants,hosts)
                by_id = {r[20]:r for r in tenants}
                for i in range(4):
                    r = by_id['TID90'+str(i)]
                    check((r[5],r[6],r[9])==(6,7 if i==2 else 6,12), 'CN 数量不符')
                    check((r[10],r[11],r[13],r[14])==((3,4,4,12) if i==3 else (2,2,4,8)), 'DN 数量不符')
                    if i>=2:
                        check(r[19]=='未通过','手调缺口未标明')
                for site in ['中心A','中心B']:
                    selected = [r for r in hosts if r[1]==site]
                    check(len(selected)*2==len(hosts), '同城主机数不对等')
                    check((sum(r[7] for r in selected),sum(r[8] for r in selected))==(24,18), '中心 CN 或 DN 数不符')
                peak = max(max(r[17:20]) for r in hosts)
                check(peak==expected['peak'], '可用预算占用率不符')
                summary = read('方案摘要' if kind=='full' else '规划概览')
                counts = {r[0]:r[1] for r in summary}
                check([counts[x] for x in ['CN 总实例','DN Group 总数','DN 副本实例','实际服务器']]==[48,9,36,len(hosts)], '摘要总数不符')
                issues = read('风险水位' if kind=='full' else '问题与待办')
                check(any('TID902' in str(r) and '42000' in str(r) and '46000 QPS' in str(r) for r in issues), '缺少 N+1 QPS 缺口')
                check(any('TID903' in str(r) and 'QPS至少需要 4 个 Group' in str(r) for r in issues), '缺少 DN QPS 缺口')
                results.append(dict(file=path.name, hosts=len(hosts),peak=peak,cn=48,groups=9,dn=36))
            finally:
                wb.close()
    check(len(results)==4,'工作簿数量不符')
    return results


if __name__=='__main__':
    print(json.dumps(verify(Path(sys.argv[1])),indent=2))
