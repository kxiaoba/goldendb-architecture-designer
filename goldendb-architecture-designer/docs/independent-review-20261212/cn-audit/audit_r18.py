"""Cross-check unmodified R18 online TPS + QPS exports. No pass/fail decision on deployment."""
from collections import Counter
from math import isfinite, isclose
from pathlib import Path
import json

LOSS, BUDGET, OBS = 'CN逐机失效', '主机资源复核', 'CN失效观测'
HEADERS = {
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
    check(tuple(c.value for c in sheet[2]) == HEADERS[name], name+' 表头不符，需第十八轮原始表')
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
            check(number(actual) and number(limit) and (actual>=limit if j==1 else actual<=limit),
                  where+' '+HEADERS[OBS][j+3]+' 观测与阈值不符')
        observed.add(lost)
    return observed


def verify(book,sites,tenants,inventory,policy=None,snapshot=None):
    """Strict scope: complete online placements, dual dimensions, all placed CN eligible."""
    sheets={k:read_sheet(book,k) for k in HEADERS}
    observed=observations(sheets[OBS],inventory)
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
            'observedHosts':len(observed),'sharedHosts':shared,'shortageRows':shortage,
            'browserCompared':snapshot is not None,'canDeploy':False}


def load_snapshot(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))
