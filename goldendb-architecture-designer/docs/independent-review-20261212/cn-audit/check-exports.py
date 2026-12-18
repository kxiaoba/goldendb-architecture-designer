"""Check both four-tenant export pairs from run-dom.cjs or a Playwright run."""
import argparse
import json
import runpy
from hashlib import sha256
from pathlib import Path

from audit_r18 import HEADERS, check, compare_rows, load_snapshot, read_sheet, verify
from cn_host_review import read_book, reconcile

compare = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'verify-summary-pair.py'))['compare']


def check_pair(directory, policy, width):
    prefix = f'{policy}-{width}' if width else policy
    paths = [directory / (prefix + ext) for ext in ('.json', '-full.xlsx', '-brief.xlsx')]
    snapshot = load_snapshot(paths[0])
    check(snapshot['policy'] == policy, '策略不匹配')
    trace = snapshot['trace']
    check([step['cn'] for step in trace] == [[6]*4, [6,6,5,6], [6,6,5,7], [6]*4, [6,6,5,7]], '调节或恢复不符')
    check([step['metrics'] for step in trace] == [96,92,96,96,96], '指标条数不符')
    full, a = read_book(paths[1])
    brief, b = read_book(paths[2])
    summary = compare(full, brief)
    check(summary['stage'] == '阻断', '测试方案必须阻断')
    _, sites, tenants, inventory = reconcile(full, brief)
    if not width:
        check(snapshot.get('runner') == 'jsdom' and snapshot['overflow'] is None, '模拟页面来源不符')
        compare_rows({n: read_sheet(full, n) for n in HEADERS}, snapshot)
    audit = verify(full, sites, tenants, inventory, policy, snapshot if width else None)
    last = trace[-1]
    check(audit['lossRows'] == last['metrics'] and audit['shortageRows'] == last['shortage'] == 44,
          '失效或不足条数不符')
    check(audit['sharedHosts'] == last['shared'] and audit['observationRows'] == 0,
          '共享主机数或观测行数不符')
    check([sha256(p.read_bytes()).hexdigest() for p in paths[1:]] == [a, b], '输入工作簿已变化')
    return dict(summary=summary, audit=audit, trace=trace, checks=snapshot['checks'], rowsCompared=True,
                width=width, fullSha256=a, briefSha256=b)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--width', type=int, choices=(390,875,1440))
    args = parser.parse_args()
    results = {p: check_pair(args.directory, p, args.width) for p in ('isolated','shared')}
    print(json.dumps(results, ensure_ascii=False, indent=2))
