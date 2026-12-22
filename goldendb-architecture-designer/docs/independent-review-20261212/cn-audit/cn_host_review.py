"""Read-only T11/T13 cross-check for paired GoldenDB professional exports. Python 3.10+."""
import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass
from hashlib import sha256
from io import BytesIO
from itertools import combinations
from pathlib import Path
import re
from zipfile import ZipFile, BadZipFile
from openpyxl import load_workbook, Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

SHARED = ('组网规划', '服务器清单', '规划主机清单', '租户资源')
METRICS = '各中心有效落位 / 目标（按实例身份核对）'
SCOPE = ('交付阶段','部署方式','组网范围','设计模块','实际服务器','CN 总实例','DN Group 总数','DN 副本实例','红线结论')


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_book(path):
    raw = Path(path).read_bytes()
    with ZipFile(BytesIO(raw)) as z:
        require(sum(x.file_size for x in z.infolist()) <= 128*1024**2, '解压后超过 128 MiB，请人工复核')
        require(z.testzip() is None, '工作簿有损坏')
    return load_workbook(BytesIO(raw), keep_links=False), sha256(raw).hexdigest()


def rows(book, name):
    require(name in book.sheetnames, '缺少工作表 ' + name)
    sheet = book[name]
    require(sheet.max_row >= 3, name+' 缺少数据')
    result = []
    for row in sheet.iter_rows():
        require(all(c.data_type not in ('e', 'f') for c in row), name+' 含错误或公式，请使用原始导出')
        result.append(tuple(c.value for c in row))
    return result


def records(table, columns):
    header = table[1]
    for column in columns:
        require(header.count(column) == 1, '缺失或重复列 '+column)
    return [dict(zip(header,row)) for row in table[2:]]


def summary(book, name):
    data = rows(book,name)[2:]
    result = {}
    for field in SCOPE:
        entries = [row[1] for row in data if row[0] == field]
        require(len(entries)==1, name+' 字段不唯一或缺失 '+field)
        result[field] = entries[0]
    return result


@dataclass(frozen=True)
class Tenant:
    key: str
    name: str
    counts: tuple
    manual: str


def parse_tenants(table, sites):
    raw = records(table, ['租户','租户ID','CN手工','各站点CN','CN总数',METRICS])
    names = Counter(r['租户'] for r in raw)
    tenants, aliases, targets = {}, {}, {}
    for r in raw:
        key, name = r['租户ID'], r['租户']
        require(isinstance(key,str) and key and key not in tenants, '租户 ID 缺失或重复')
        require(isinstance(name,str) and name and ' / ' not in name, key+' 租户名无法按实例分隔符无歧义识别')
        alias = name if names[name]==1 else f'{name} [{key}]'
        require(alias not in aliases, '租户显示名冲突 '+alias)
        aliases[alias] = key
        lines = str(r[METRICS]).splitlines()
        require(len(lines)==len(sites), key+' 中心数量不符')
        counts = []
        for site,line in zip(sites,lines):
            m = re.fullmatch(re.escape(site)+r'\s+CN (\d+)/(\d+) · DN 副本 \d+/\d+ · Group \d+/\d+',line)
            require(m, key+' '+site+' 逐中心明细格式不符')
            actual, goal = map(int,m.groups())
            require(actual==goal, f'{key} {site} 有效 CN {actual}/{goal}，请先修复原方案，不能把未落位实例计为幸存实例')
            counts.append(goal)
        require(' / '.join(f'{s}:{n}' for s,n in zip(sites,counts))==r['各站点CN'], key+' 各站点 CN 不符')
        require(sum(counts)==r['CN总数'] and 0<sum(counts)<=100000, key+' CN 总数非法或不符')
        require(r['CN手工'] in ('是','否'),key+' 缺少 CN 手调标志')
        tenants[key]=Tenant(key,name,tuple(counts),r['CN手工'])
        ordinal=0
        for site,n in zip(sites,counts):
            for _ in range(n):
                ordinal+=1
                targets[f'{alias}-CN{ordinal}']=(key,site)
    return tenants,targets


def reconcile(full,brief):
    state=summary(full,'方案摘要')
    require(state==summary(brief,'规划概览'), '两版摘要不一致')
    require('反推' not in str(state['设计模块']), '仅核对业务正算，反推库存不能代替业务需求')
    require('CN逐机失效' in full.sheetnames, '完整表缺少 CN逐机失效，请确认使用专业页的业务正算导出')
    tables={}
    for name in SHARED:
        tables[name]=rows(full,name)
        require(tables[name]==rows(brief,name),name+' 两版内容不同')
    network=tables['组网规划']
    require(len(network)>=5 and network[3][0]=='中心 / AZ' and network[4][0]=='中心摘要','中心表头不符')
    sites=[str(c).split(' · ')[0] for c in network[3][1::6]]
    require(len(sites)>=2 and len(set(sites))==len(sites) and 'None' not in sites,'需至少两个不同的中心')
    tenants,targets=parse_tenants(tables['租户资源'],sites)
    require(len(targets)==state['CN 总实例'],'方案 CN 总数不符')
    directory=records(tables['服务器清单'],['服务器','中心/AZ','CN数','实例明细'])
    require(len(directory)==state['实际服务器'],'实际服务器总数不符')
    inventory,seen,placed={},set(),Counter()
    expected_cn = Counter()
    for r in directory:
        host,site,n=r['服务器'],r['中心/AZ'],r['CN数']
        require(isinstance(host,str) and host.strip() and host not in inventory, '主机 ID 重复或缺失 '+str(host))
        require(site in sites and type(n) is int and n>=0, host+' 中心或 CN 数不符')
        roles=str(r['实例明细']).split(' / ')
        members=Counter()
        for role in roles:
            display = role
            role = role.removesuffix(' · 计算接入')
            if not re.search(r'-CN\d+$',role):
                continue
            require(role in targets, host+' 无法唯一映射 '+role+'，分池、改名或自定义标签请用原工具核对')
            require(role not in seen,'CN 身份重复 '+role)
            seen.add(role)
            key,planned=targets[role]
            require(site==planned,role+' 所在中心与预期不符')
            expected_cn[host,site,display,key+'-CN'+role.rsplit('-CN',1)[1]] += 1
            members[key]+=1
            placed[site]+=1
        require(sum(members.values())==n,host+' 实例明细和 CN 数不符')
        inventory[host]=(site,members)
    require(seen==set(targets),'服务器清单缺少目标 CN')
    if '组件实例' in full.sheetnames:
        components = records(rows(full,'组件实例'), ['服务器','中心/AZ','组件类型','实例名称','实例ID'])
        actual_cn = Counter((r['服务器'],r['中心/AZ'],r['实例名称'],r['实例ID'])
                            for r in components if r['组件类型']=='CN')
        require(actual_cn == expected_cn, '组件实例与服务器清单的 CN 主机、名称或实例 ID 不符')
    for i,site in enumerate(sites):
        lines=str(network[4][1+i*6]).splitlines()
        count=sum(zone==site for zone,_ in inventory.values())
        require(len(lines)>=6 and lines[0].startswith(f'规划主机 {count} 台') and
                lines[1].startswith(f'落位 / 目标：CN {placed[site]}/{placed[site]} · DN ') and
                lines[5].startswith('有效落位缺口：CN 0 · '), site+' 中心摘要与主机清单不符')
    return state,sites,tenants,inventory


def simulate(sites,tenants,inventory):
    """One physical host fails at a time. Never offset a shortfall with another tenant or site."""
    by_host,details,distribution=[],[],[]
    for key,t in tenants.items():
        for i,site in enumerate(sites):
            hosts=[(h,m[key]) for h,(s,m) in inventory.items() if s==site and m[key]]
            distribution.append([key,t.name,site,t.manual,t.counts[i],len(hosts),max((n for _,n in hosts),default=0),
                                 '、'.join(f'{h} × {n}' for h,n in hosts) or '无目标'])
    for host,(zone,members) in inventory.items():
        if not members:
            continue
        failed=sites.index(zone)
        affected=sorted(members)
        local_loss=[]
        for key in affected:
            t=tenants[key]
            if t.counts[failed]==members[key]:
                local_loss.append(key)
            for i,site in enumerate(sites):
                lost=members[key] if i==failed else 0
                left=t.counts[i]-lost
                require(left>=0,'负数幸存实例')
                details.append([host,zone,key,t.name,site,t.counts[i],lost,left,
                                '本中心无目标' if not t.counts[i] else '本中心无剩余 CN' if not left else
                                '本中心数量减少' if lost else '数量未变', '未评估','未评估'])
        by_host.append([host,zone,len(affected),'、'.join(affected),sum(members.values()),
                        '、'.join(local_loss) or '无', '跨租户共享' if len(affected)>1 else '单租户承载'])
    require(bool(by_host),'没有可核对的 CN 主机')
    return by_host,details,distribution


def shared_hosts(inventory):
    pairs=defaultdict(list)
    for host,(site,members) in inventory.items():
        for left,right in combinations(sorted(members),2):
            pairs[site,left,right].append(host)
    return [[site,left,right,len(hosts),'、'.join(sorted(hosts))]
            for (site,left,right),hosts in sorted(pairs.items())]


def table(book,name,header,values,widths):
    sheet=book.create_sheet(name)
    for i,row in enumerate([header,*values],1):
        height=1
        for j,value in enumerate(row,1):
            cell=sheet.cell(i,j,value)
            if isinstance(value,str):
                cell.data_type='s'
            text=str(value)
            require(len(text)<32767,'内容过长，不能截断 '+name)
            units=sum(2 if ord(c)>127 else 1 for c in text)
            height=max(height,1+units//(widths[j-1]-3))
            warn=value in ('本中心无剩余 CN','跨租户共享','阻断')
            cell.font=Font(name='Microsoft YaHei',size=10,bold=i==1 or warn,color='FFFFFF' if i==1 else '9C330C' if warn else '18344A')
            cell.fill=PatternFill('solid',fgColor='135D63' if i==1 else 'FFE3CD' if warn else 'EBF5F4' if i%2==0 else 'FFFFFF')
            cell.alignment=Alignment(wrap_text=True,vertical='center')
        sheet.row_dimensions[i].height=min(405,max(28,18*height+8))
    for j,w in enumerate(widths,1):
        sheet.column_dimensions[get_column_letter(j)].width=w
    sheet.freeze_panes='C2' if len(header)>2 else 'B2'
    sheet.auto_filter.ref=sheet.dimensions
    sheet.sheet_view.showGridLines=False
    sheet.sheet_properties.pageSetUpPr.fitToPage=True
    sheet.page_setup.orientation='landscape'
    sheet.page_setup.fitToWidth=1
    sheet.page_setup.fitToHeight=0


def report(full_path,brief_path,dest,*,audit=False,policy=None,browser=None):
    dest=Path(dest)
    require(dest.suffix.lower()=='.xlsx' and not dest.exists(), '请指定未占用的 .xlsx 输出路径，避免覆盖原件')
    full,a=read_book(full_path)
    brief,b=read_book(brief_path)
    state,sites,tenants,inventory=reconcile(full,brief)
    checks=[]
    if audit or policy or browser:
        from audit_r18 import verify,load_snapshot
        snap=load_snapshot(browser) if browser else None
        info=verify(full,sites,tenants,inventory,policy or (snap or {}).get('policy'),snap)
        checks=[
            ['逐机指标行数',info['lossRows']],['其中初算不足的指标行数',info['shortageRows']],
            ['主机资源行数',info['budgetRows']],['匹配观测行数',info['observationRows']],
            ['有匹配记录的失效主机数',info['observedHosts']],
            ['观测核对行数',info['coverageRows'] if info['coverageRows'] is not None else '旧版未提供'],
            ['设备核对行数',info['deviceRows'] if info['deviceRows'] is not None else '旧版未提供'],
            ['同窗明细行数',info['windowRows'] if info['windowRows'] is not None else '旧版未提供'],
            ['六张表与网页逐行核对' if info['windowRows'] is not None else '五张表与网页逐行核对' if info['deviceRows'] is not None else '四张表与网页逐行核对' if info['coverageRows'] is not None else '三张表与网页逐行核对','一致' if info['browserCompared'] else '未提供页面记录'],
            ['严格核对范围','同一方案的联机 TPS 和 QPS。检查失效数量、预算、指标算术和观测关联。未复核实测来源、容量标定和生产资格。']]
    else:
        checks=[['核对范围','仅按落位数复算，未检查审计表。需要逐行核对时请附加 --audit。']]
    hosts,details,dist=simulate(sites,tenants,inventory)
    pairs=shared_hosts(inventory)
    worst=max(r[2] for r in hosts)
    book=Workbook()
    book.remove(book.active)
    table(book,'核对说明',['项目','核对结果与使用范围'],[
        ['输入文件',Path(full_path).name+'  /  '+Path(brief_path).name],
        ['报告性质','离线结构复算，逐台假设单机失效。未确认生产部署、负载转移、压测或容灾能力。'],
        ['原方案交付阶段',state['交付阶段']],['原方案红线',state['红线结论']],
        ['组网',state['部署方式']],['租户数',len(tenants)],['含 CN 的主机数',len(hosts)],
        ['单机最多影响租户数',worst],['最大影响主机','、'.join(r[0] for r in hosts if r[2]==worst)],
        ['出现本中心无剩余 CN 的主机数',sum(r[5]!='无' for r in hosts)],
        ['复算方法','每次撤下一台主机上的全部业务 CN，分租户、分中心统计幸存数。其他中心的实例不抵扣故障中心的减少量。'],
        ['同机影响','同一中心内有共同 CN 宿主的每对租户单列。共同宿主数按主机 ID 去重，各对之间不可相加。是否允许共享须按项目策略判断。'],
        ['性能边界','TPS、QPS、CPU、内存、净盘、IOPS 和链路未独立评估。请结合完整审计表 CN逐机失效、失效观测和真实测量证据核对。'],
        ['一致性边界','比对两版摘要关键字段和四张共享表。未验证签名与完整审计表的性能结论。'],
        *checks,['完整版 SHA-256',a],['精简版 SHA-256',b]], [34,98])
    table(book,'主机影响',['失效主机','故障中心','影响租户数','受影响租户 ID','损失 CN','故障中心无剩余 CN 的租户','实际承载'],hosts,[19,16,16,40,14,34,20])
    table(book,'租户分布',['租户 ID','租户名','中心','手调 CN','原有 CN','主机数','单机最多 CN','主机及实例数'],dist,[16,22,16,14,14,12,17,64])
    table(book,'租户共宿',['中心','租户一 ID','租户二 ID','共同主机数','共同 CN 宿主'],pairs or [['全部','—','—',0,'未发现跨租户共用 CN 宿主']],[16,20,20,18,70])
    table(book,'逐机逐租户',['失效主机','故障中心','租户 ID','租户名','核对中心','故障前 CN','损失 CN','剩余 CN','本中心情况','TPS','QPS'],details,[18,15,15,21,15,15,14,14,24,14,14])
    payload=BytesIO()
    book.save(payload)
    verified=load_workbook(BytesIO(payload.getvalue()))
    require(verified['逐机逐租户'].max_row==len(details)+1,'结果回读失败')
    with dest.open('xb') as f:
        f.write(payload.getvalue())
    return len(hosts),worst,len(details)


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('full',help='完整审计版 xlsx')
    cli.add_argument('brief',help='同一方案精简版 xlsx')
    cli.add_argument('output',help='新增核对表 xlsx')
    cli.add_argument('--audit',action='store_true',help='额外校验第十八轮及以后联机双维度的审计表')
    cli.add_argument('--policy',choices=['isolated','shared'],help='要求样例实际覆盖该布局，并启动严格核对')
    cli.add_argument('--browser',help='与四租户页面导出的 JSON 逐行核对，并启动严格核对')
    args=cli.parse_args()
    try:
        n,worst,details=report(args.full,args.brief,args.output,audit=args.audit,policy=args.policy,browser=args.browser)
    except (ValueError,OSError,BadZipFile,KeyError) as e:
        cli.error(str(e))
    print(f'已复算 {n} 台 CN 主机，单台最多影响 {worst} 个租户，共 {details} 行逐中心明细。')
