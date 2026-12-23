"""Cross-check unmodified R18+ online TPS + QPS exports. No pass/fail decision on deployment."""
from collections import Counter
from datetime import datetime
from math import isfinite, isclose
from pathlib import Path
import json

LOSS, BUDGET, OBS = 'CN逐机失效', '主机资源复核', 'CN失效观测'
COVERAGE = 'CN观测核对'
DEVICE = 'CN设备核对'
WINDOW = 'CN同窗明细'
HEADERS = {
    WINDOW: ('情景','失效主机','幸存主机','运行 ID','运行开始 UTC','运行结束 UTC','起始秒','结束秒',
             'CPU %','可用内存 GiB','IOPS','吞吐 MiB/s','IO P99 ms','TX Gbps','RX Gbps','规划净盘 TB','受影响租户 ID'),
    DEVICE: ('情景','失效主机','幸存主机','设备类型','设备数','起始秒','结束秒','指标','设备均值之和','主机区间峰值','核对结果','核对说明'),
    COVERAGE: ('情景','失效主机','应核幸存主机数','匹配主机数','核对结果','待核幸存主机','核对说明'),
    LOSS: ('中心','失效主机','涉及租户数','租户','负载','原有效 CN','同机损失','按情景剩余','单位','失效后初算','目标或时限','缺口','状态','租户 ID','失效观测'),
    BUDGET: ('中心','规划主机','业务 CN','计入 CN','CPU（核）','内存（GB）','数据盘（TB）','磁盘口径','资源核对','CN 失效观测'),
    OBS: ('情景','失效主机','幸存主机','CPU %','可用内存 GiB','IOPS','吞吐 MiB/s','IO P99 ms','TX Gbps','RX Gbps'),
}


def check(ok, why):
    if not ok:
        raise ValueError(why)


def number(value):
    return type(value) in (int, float) and isfinite(value) and value >= 0


def close(a, b):
    return isclose(a, b, rel_tol=1e-10, abs_tol=1e-8)


def read_sheet(book, name):
    check(name in book.sheetnames, '缺失 '+name)
    sheet = book[name]
    check(sheet.max_column == len(HEADERS[name]) and sheet.max_row >= 2, name+' 列数或表头不符')
    check(tuple(c.value for c in sheet[2]) == HEADERS[name], name+' 表头不符，需第十八轮及以后的原始表')
    result = []
    for i, row in enumerate(sheet.iter_rows(min_row=3), 3):
        check(all(c.data_type not in ('f','e') and c.value is not None for c in row),
              f'{name} 第 {i} 行有公式、错误或空缺')
        result.append(tuple(c.value for c in row))
    return result


def compare_browser(sheets, snapshot, policy):
    check(snapshot.get('policy') == policy, '页面部署策略不符')
    check(type(snapshot.get('overflow')) is int and snapshot['overflow']==0, '页面溢出或缺少宽度记录')
    compare_rows(sheets, snapshot)


def compare_rows(sheets, snapshot):
    for name, rows in sheets.items():
        view = snapshot.get('rows', {}).get(name)
        check(isinstance(view,list) and len(view)==len(rows), name+' 页面条数不一致')
        for i, (actual, expected) in enumerate(zip(view,rows), 1):
            check(isinstance(actual,list) and len(actual)==len(expected), f'{name} 第 {i} 条列数不符')
            for col,(a,b) in enumerate(zip(actual,expected),1):
                ok = isinstance(a,str) and a==str(b)
                if isinstance(a,str) and number(b) and not ok:
                    try:
                        ok = close(float(a),b)
                    except (ValueError,OverflowError):
                        ok = False
                check(ok,f'{name} 第 {i} 条（Excel 第 {i+2} 行）第 {col} 列与页面不符')


def observations(rows,inventory):
    observed, seen = set(), set()
    for i, (trial,lost,live,*metrics) in enumerate(rows,3):
        where=f'{OBS} 第 {i} 行'
        check(isinstance(trial,str) and trial.strip() and lost in inventory and inventory[lost][1]
              and live in inventory and live!=lost,where+' 情景或主机无效')
        key=(trial,lost,live)
        check(key not in seen,where+' 重复观测')
        seen.add(key)
        for j,value in enumerate(metrics):
            try:
                actual,limit=map(float,str(value).split(' / '))
            except (ValueError,OverflowError):
                raise ValueError(where+' 观测格式不符') from None
            check(number(actual) and number(limit) and (j!=0 or limit<=100) and (actual>=limit>0 if j==1 else actual<=limit),
                  where+' '+HEADERS[OBS][j+3]+' 观测与阈值不符')
        observed.add(lost)
    return observed


def verify_coverage(rows, measurements, inventory):
    """Rebuild the expected survivor set independently for every declared scenario."""
    cn_hosts = {h for h, (_, members) in inventory.items() if members}
    expected = len(inventory) - 1
    measured, matched, declared, absent, seen = {}, set(), set(), set(), set()
    for trial, lost, live, *_ in measurements:
        measured.setdefault((trial, lost), set()).add(live)
    for i, (trial, lost, total, count, status, host, note) in enumerate(rows, 3):
        where = f'{COVERAGE} 第 {i} 行'
        check(lost in cn_hosts and isinstance(trial, str) and trial.strip()
              and isinstance(note, str) and note.strip(), where+' 情景、失效主机或说明无效')
        check(type(total) is int and total == expected and type(count) is int, where+' 幸存主机数不符')
        check((trial, lost, host) not in seen, where+' 重复核对')
        seen.add((trial, lost, host))
        if status == '缺少情景':
            check(trial == host == '—' and count == 0, where+' 缺少情景却有匹配')
            absent.add(lost)
            continue
        declared.add(lost)
        if status == '有匹配记录':
            check(count == total and total > 0 and host == '—' and trial not in matched,
                  where+' 匹配数量或情景编号错误')
            check(measured.get((trial,lost)) == set(inventory)-{lost}, where+' 幸存主机观测未完整覆盖')
            matched.add(trial)
        else:
            check(status == '未评估' and count == 0 and
                  (host == '—' or (host in inventory and host != lost)), where+' 待核主机或匹配数量错误')
            check((trial,lost) not in measured, where+' 未评估情景含匹配记录')
    check(not absent & declared and absent | declared == cn_hosts, '失效主机缺少核对或情景相互矛盾')
    check(len(matched) == len(measured), '匹配观测缺少对应核对记录')


def verify_devices(rows, measurements, coverage, inventory):
    """Reconstruct each device family from its own aligned, contiguous intervals."""
    columns = {'网卡': {'TX Gbps': 8, 'RX Gbps': 9}, '整盘': {'IOPS': 5, '吞吐 MiB/s': 6}}
    hosts = {(r[0], r[1], r[2]): r for r in measurements}
    expected = {(r[0], r[1], kind) for r in coverage if r[4] != '缺少情景' for kind in columns}
    failures, groups, counts = set(), {}, {}
    for i, row in enumerate(rows, 3):
        trial, lost, live, kind, count, start, end, metric, avg, peak, status, note = row
        where = f'{DEVICE} 第 {i} 行'
        group, key = (trial, lost, kind), (trial, lost, live)
        check(kind in columns and isinstance(note, str) and note.strip(), where+' 类型或说明错误')
        if status != '下界满足':
            check(status in ('未评估','超过阈值','汇总不符','区间不符','计数异常','设备不符','缺少记录')
                  and count == avg == peak == '—', where+' 待核记录含数值或状态异常')
            if live == '—':
                check(start == end == metric == '—', where+' 待核记录缺少幸存主机')
            else:
                check(trial not in ('—','编号待核') and lost in inventory and live in inventory and live != lost,
                      where+' 待核记录主机身份异常')
                check(metric == '—' or metric in columns[kind], where+' 待核记录指标异常')
                check(start == end == '—' or number(start) and number(end) and start < end, where+' 待核记录区间异常')
            if trial == lost == '—':
                continue
            check(group in expected, where+' 待核情景不符')
            failures.add(group)
            continue
        check(group in expected and key in hosts and metric in columns[kind], where+' 主机、情景或指标不符')
        check(type(count) is int and count > 0 and count == counts.setdefault((group, live), count),
              where+' 设备数量不符')
        check(number(start) and number(end) and start < end, where+' 区间边界无效')
        check(number(avg) and number(peak) and avg <= peak, where+' 设备均值高于主机峰值或无效')
        bucket = groups.setdefault(group, {}).setdefault(live, {}).setdefault((start, end), {})
        check(metric not in bucket, where+' 区间重复')
        bucket[metric] = peak
    check(not failures.intersection(groups) and failures.union(groups) == expected, '设备情景缺失或待核记录混入有效值')
    for (trial, lost, kind), live_hosts in groups.items():
        check(set(live_hosts) == {h for t,l,h in hosts if (t,l)==(trial,lost)}, '设备未覆盖全部幸存主机')
        for live, windows in live_hosts.items():
            check(2 <= len(windows) <= 1000, '设备区间数量不符')
            cursor = 0
            for (start, end), metrics in sorted(windows.items()):
                check(start == cursor and metrics.keys() == columns[kind].keys(), '设备区间不连续或指标缺失')
                cursor = end
            for metric, col in columns[kind].items():
                value = float(hosts[trial, lost, live][col].split(' / ')[0])
                check(close(max(w[metric] for w in windows.values()), value), '设备表与主机观测峰值不符')


def verify_windows(sheets, inventory):
    """Rebuild all seven extrema, sampling grids and device comparisons from the workbook."""
    observations = {tuple(r[:3]): r[3:] for r in sheets[OBS]}
    disks = {r[1]: r[6] if r[7] == '净盘' else '口径待核' for r in sheets[BUDGET]}
    runs, grids, groups = {}, {}, {}
    for i, row in enumerate(sheets[WINDOW], 3):
        trial, lost, live, run, begin, finish, start, end, *values, disk, ids = row
        where = f'{WINDOW} 第 {i} 行'
        key = trial, lost, live
        check(key in observations and live in disks, where+' 情景或主机不符')
        check(disk == disks[live], where+' 规划净盘不符')
        members = inventory[lost][1]
        check(isinstance(ids, str) and Counter(ids.split('、')) == Counter(members.keys()), where+' 受影响租户不符')
        check(isinstance(run, str) and run.strip() and all(isinstance(t, str) and t.endswith('Z') for t in (begin, finish)),
              where+' 运行编号或 UTC 时间不符')
        check(runs.setdefault(trial, (run, begin, finish)) == (run, begin, finish), where+' 混入不同运行')
        check(number(start) and number(end) and start < end and all(map(number, values)), where+' 非法区间或读数')
        windows = groups.setdefault(key, {})
        check((start,end) not in windows, where+' 重复区间')
        windows[start,end] = values
    check(groups.keys() == observations.keys(), WINDOW+' 幸存主机不完整')
    for key, windows in groups.items():
        trial = key[0]
        _, begin, finish = runs[trial]
        duration = (datetime.fromisoformat(finish[:-1])-datetime.fromisoformat(begin[:-1])).total_seconds()
        grid = sorted(windows)
        check(2 <= len(grid) <= 1000 and grid[0][0] == 0 and grid[-1][1] == duration and
              all(a[1] == b[0] for a,b in zip(grid, grid[1:])), WINDOW+' 未连续覆盖运行')
        check(grid == grids.setdefault(trial,grid), WINDOW+' 幸存主机采样区间不同')
        for j, expected in enumerate(observations[key]):
            actual = (min if j == 1 else max)(values[j] for values in windows.values())
            check(close(actual, float(expected.split(' / ')[0])), WINDOW+' 极值与失效观测不符')
    columns = {'TX Gbps': 5, 'RX Gbps': 6, 'IOPS': 2, '吞吐 MiB/s': 3}
    covered = {}
    for row in sheets[DEVICE]:
        key, slot = tuple(row[:3]), tuple(row[5:7])
        if row[10] != '下界满足':
            if key in groups and slot[0] != '—':
                check(slot in groups[key], WINDOW+' 异常定位与主机分段不符')
            continue
        values = groups.get(key, {}).get(slot)
        check(values is not None and close(values[columns[row[7]]],row[9]), WINDOW+' 设备分段或峰值不符')
        covered.setdefault((key,row[3]),set()).add(slot)
    for (key,_), slots in covered.items():
        check(slots == groups[key].keys(), WINDOW+' 设备区间未完整覆盖')


def read_audit_sheets(book):
    sheets = {name: read_sheet(book, name) for name in (LOSS, BUDGET, OBS)}
    # The R18/R19 titles do not reference the new sheet.
    if COVERAGE in book.sheetnames or COVERAGE in str(book[OBS]['A1'].value):
        sheets[COVERAGE] = read_sheet(book, COVERAGE)
    if DEVICE in book.sheetnames or any(DEVICE in str(book[n]['A1'].value) for n in (OBS,COVERAGE) if n in sheets):
        check(COVERAGE in sheets, '缺失 '+COVERAGE)
        sheets[DEVICE] = read_sheet(book, DEVICE)
    if WINDOW in book.sheetnames or WINDOW in str(book[OBS]['A1'].value):
        check(DEVICE in sheets, '缺失 '+DEVICE)
        sheets[WINDOW] = read_sheet(book, WINDOW)
    return sheets


def verify(book,sites,tenants,inventory,policy=None,snapshot=None):
    """Strict scope: complete online placements, dual dimensions, all placed CN eligible."""
    sheets=read_audit_sheets(book)
    observed=observations(sheets[OBS],inventory)
    if COVERAGE in sheets:
        verify_coverage(sheets[COVERAGE], sheets[OBS], inventory)
    if DEVICE in sheets:
        verify_devices(sheets[DEVICE], sheets[OBS], sheets[COVERAGE], inventory)
    if WINDOW in sheets:
        verify_windows(sheets, inventory)
    def flag(h):
        return '有匹配记录' if h in observed else '未评估'
    shared=sum(len(members)>1 for _,members in inventory.values())
    if policy:
        check(policy in ('shared','isolated') and (shared>0)==(policy=='shared'),
              '实测布局未覆盖指定独占或共享场景')
    hosts=set()
    for i,(zone,h,n,eligible,*resource,status) in enumerate(sheets[BUDGET],3):
        where=f'{BUDGET} 第 {i} 行'
        check(h in inventory and h not in hosts and inventory[h][0]==zone,where+' 主机重复、缺失或中心错误')
        hosts.add(h)
        check(type(n) is int and type(eligible) is int and n==sum(inventory[h][1].values()),where+' 业务 CN 数错误')
        check(n==eligible,where+' 有排除项，不能用原始实例数复算有效容量')
        check(status==(flag(h) if n else '—'),where+' 观测状态不符')
        if n:
            for j,v in enumerate(resource[:3]):
                try:
                    used,usable=map(float,str(v).split(' / '))
                except (ValueError,OverflowError):
                    raise ValueError(where+' 预算缺失或无法核对') from None
                check(number(used) and number(usable) and (used<=usable or close(used,usable)),
                      where+' '+HEADERS[BUDGET][4+j]+' 超预算或非法')
    check(hosts==set(inventory),'主机资源复核漏主机')
    expected={(h,t,u) for h,(_,m) in inventory.items() for t in m for u in ('TPS','QPS')}
    names=Counter(t.name for t in tenants.values())
    seen, targets, rates=set(),{},{}
    shortage=0
    for i,row in enumerate(sheets[LOSS],3):
        zone,h,affected,label,work,before,lost,left,unit,value,target,gap,status,key,obs=row
        where=f'{LOSS} 第 {i} 行 {h} / {key} / {unit}'
        identity=(h,key,unit)
        check(work=='联机',where+' 含跑批或排除项，需专项核对')
        check(identity in expected and identity not in seen,where+' 身份、指标或重复行错误')
        seen.add(identity)
        site,members=inventory[h]
        tenant=tenants[key]
        alias=tenant.name if names[tenant.name]==1 else f'{tenant.name} [{key}]'
        check(site==zone and label==alias,where+' 中心或租户不符')
        n=tenant.counts[sites.index(site)]
        check(all(type(x) is int for x in (affected,before,lost,left)) and
              (affected,before,lost,left)==(len(members),n,members[key],n-members[key]),where+' 单机失效数量不符')
        check(obs==flag(h),where+' 观测状态不符')
        check(all(number(x) for x in (value,target,gap)),where+' 非数值或未评估的性能项')
        check(close(gap,max(0,target-value)),where+' 缺口计算错误')
        ok=value>=target or close(value,target)
        state='算式满足' if ok else '不足'
        check(status in (state,state+'（参考）'),where+' 状态错误')
        shortage+=int(not ok)
        group=(key,unit)
        check(close(targets.setdefault(group,target),target),where+' 同租户目标不一致')
        if left:
            rate=value/left
            check(close(rates.setdefault(group,rate),rate),where+' 同租户单 CN 初算值不一致')
        else:
            check(value==0,where+' 零剩余却有承载')
    check(seen==expected,'缺少逐机指标 '+str(sorted(expected-seen)[:3]))
    if snapshot is not None:
        compare_browser(sheets,snapshot,policy)
    return {'lossRows':len(seen),'budgetRows':len(hosts),'observationRows':len(sheets[OBS]),
            'windowRows':len(sheets[WINDOW]) if WINDOW in sheets else None,
            'deviceRows':len(sheets[DEVICE]) if DEVICE in sheets else None,
            'coverageRows':len(sheets[COVERAGE]) if COVERAGE in sheets else None,
            'observedHosts':len(observed),'sharedHosts':shared,'shortageRows':shortage,
            'browserCompared':snapshot is not None,'canDeploy':False}


def load_snapshot(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))
