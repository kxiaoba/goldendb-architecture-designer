"""Independently verify the R26 synthetic shared-resource export and optional DOM capture."""
import json
from pathlib import Path
import sys
from openpyxl import load_workbook


def check(ok, msg):
    if not ok:
        raise ValueError(msg)


def verify(path, snapshot=None):
    book = load_workbook(path)
    check(book.sheetnames == ['共享资源去重', '资源关联明细', '多资源同窗核对'], '工作表或顺序错误')
    physical, owners, detail = book.worksheets
    check(list(owners.values)[1][:8]==list(physical.values)[1][:8], '关联字段未对齐')
    for sheet, width, count in [(physical,15,26),(owners,16,50),(detail,17,14)]:
        check((sheet.max_row,sheet.max_column)==(count,width), sheet.title+' 行列不符')
        check(all(c.data_type not in ('f','e') for row in sheet for c in row), '含公式或错误')
        check(all(sheet.row_dimensions[i].height >= 26 for i in range(3,count+1)), '明细行高缺失')
    # Re-saving can represent the same empty cell as an absent value.
    rows=[tuple('' if x is None else x for x in r) for r in list(physical.values)[2:]]
    expected={}
    cases=['双组共享','漏采队列','冲突演示']
    for case in cases:
        for start,tx,drops,peak in [(0,6,2,4096),(1000,3,1,0)]:
            def put(kind,asset,queue,a,b,state='已核对'):
                key=(case,start,start+1000,kind,asset,'a' if asset=='wire' else '',
                     'b' if asset=='wire' else '',queue)
                expected[key]=(a,b,state)
            put('线缆方向','wire','',40,str(tx))
            if case=='冲突演示' and start==0:
                put('本地整盘','d','','','','同一物理资源读数冲突，已撤下本行数值')
            else:
                put('本地整盘','d','',40,'')
            if case=='漏采队列':
                put('出口队列','wire','be','','','采集待补')
            else:
                put('出口队列','wire','be',str(drops),str(peak))
            put('出口队列','wire','priority',str(2*drops),str(2*peak))
    units={'线缆方向':('TX %','发送端丢弃 包'),'出口队列':('队列丢弃 包','采样最大占用 B'),'本地整盘':('IOPS','MiB/s')}
    for i,r in enumerate(rows,3):
        name=f'共享资源去重第 {i} 行'
        check(r[:8] in expected,name+' 重复或身份不符')
        check(r[8:10]==(2,2),name+' 副本数或路径数不符')
        check((r[10],r[12])==units[r[3]],name+' 量纲错误')
        check((r[11],r[13],r[14])==expected.pop(r[:8]),name+' 读数或状态错误')
    check(not expected,'漏掉物理对象')
    links=[tuple('' if x is None else x for x in r) for r in list(owners.values)[2:]]
    for i,link in enumerate(links):
        name=f'资源关联明细第 {i+3} 行'
        key=rows[i//2][:8]
        second=i%2
        ambiguous=key[0]=='冲突演示'
        dn=('g2','S2','R2','another') if second else ('g','S','R','path-use')
        tenant='T2' if second else 'T1'
        status='已核对'
        if second and ambiguous:
            tenant=''
            status='待核 · 服务 DN 与副本的租户 ID 不一致'
        check(link==key+dn+('path-1',tenant,'' if ambiguous else 2,status),name+' 资源、实例、路径或租户不符')
    source=list(detail.values)[2:]
    for case in cases:
        for interval in ('0–1000','1000–2000'):
            peers={(r[1],r[3],r[13]) for r in source if r[0]==case and r[5]==interval}
            check(peers=={('g','R','path-use'),('g2','R2','another')},'原副本明细丢失或错位')
    if snapshot:
        view=json.loads(Path(snapshot).read_text())
        check([list(r) for r in rows]==view['rows'],'页面数据与导出不一致')
        check([list(r) for r in links]==view['links'],'页面关联与导出不一致')
    return dict(scenarios=3,rows=len(rows),associations=len(links),pendingOwners=8,sourceRows=len(source),perWindow=4,peers=2,
                missing=2,conflicts=1,domCompared=bool(snapshot),synthetic=True,canDeploy=False)


if __name__=='__main__':
    print(json.dumps(verify(*sys.argv[1:]),indent=2))
