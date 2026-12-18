"""Synthetic data. No files here are exports from a production system or from the GoldenDB application."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase,main
from openpyxl import Workbook,load_workbook
from collections import defaultdict
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from cn_host_review import report, reconcile, simulate, METRICS, shared_hosts

def fixture(shared=True,adjust=False,city=False,same=False,base=2):
    sites=['中心A','中心B']+(['中心C'] if city else [])
    roles=defaultdict(list)
    tenants=[]
    for t in range(1,5):
        key=f'TID{t}'
        name=('渠道' if same and t>=3 else ['账务','清算','渠道甲','渠道乙'][t-1])
        alias=f'{name} [{key}]' if same and t>=3 else name
        n=({3:base-1,4:base+1}.get(t,base) if adjust else base)
        counts=[n,n]+([(n+1)//2] if city else [])
        ordinal=0
        for i,(site,c) in enumerate(zip(sites,counts)):
            for j in range(c):
                ordinal+=1
                host=chr(65+i)+'-'+str(7+j+(0 if shared else (base+1)*(t-1))).zfill(2)
                roles[(host,site)].append(f'{alias}-CN{ordinal}')
        tenants.append([key,name,'是' if adjust and t>=3 else '否',' / '.join(f'{s}:{c}' for s,c in zip(sites,counts)),
                        sum(counts),'\n'.join(f'{s}  CN {c}/{c} · DN 副本 1/1 · Group 1/1' for s,c in zip(sites,counts))])
    hosts=[[h,s,len(v),' / '.join(v)] for (h,s),v in sorted(roles.items())]
    hosts.append(['A-01',sites[0],0,'管理节点'])
    summary=[['交付阶段','阻断'],['部署方式','同城异地两地三中心' if city else '同城本地两机房'],['组网范围','两地三中心' if city else '同城双中心'],
             ['设计模块','业务场景性能测算'],['实际服务器',len(hosts)],['CN 总实例',sum(x[4] for x in tenants)],
             ['DN Group 总数',4],['DN 副本实例',4*len(sites)],['红线结论','合成测试，未验收']]
    net=[['合成数据'],['规划口径'],[''],['中心 / AZ'],['中心摘要']]
    for s in sites:
        selected=[h for h in hosts if h[1]==s]
        c=sum(h[2] for h in selected)
        net[3].extend([s+' · 测试']+[None]*5)
        net[4].extend([f'规划主机 {len(selected)} 台（0 台无实例落位）\n落位 / 目标：CN {c}/{c} · DN 4/4\n测试\n测试\n测试\n有效落位缺口：CN 0 · DN 副本 0 · Group 0']+[None]*5)
    def make(full):
        b=Workbook();b.remove(b.active)
        def add(name,rows):
            ws=b.create_sheet(name)
            for row in rows:ws.append(row)
        add('方案摘要' if full else '规划概览',[['测试'],['项目','结果'],*summary])
        add('组网规划',net)
        add('规划主机清单',[['测试'],['台数'],[len(hosts)]])
        add('租户资源',[['测试'],['租户ID','租户','CN手工','各站点CN','CN总数',METRICS],*tenants])
        add('服务器清单',[['测试'],['服务器','中心/AZ','CN数','实例明细'],*hosts])
        if full:add('CN逐机失效',[['仅为占位，不作为真实性能数据']])
        return b
    return make(True),make(False)

def run_case(*args,**kw):
    return simulate(*reconcile(*fixture(*args,**kw))[1:])

class Checks(TestCase):
    def test_dedicated(self):
        h,d,t=run_case(False)
        self.assertEqual((len(h),max(r[2] for r in h),len(d)),(16,1,32))
        self.assertTrue(all(r[5:7]==[2,1] for r in t))
    def test_shared(self):
        h,d,t=run_case()
        self.assertEqual((len(h),h[0][:5]),(4,['A-07','中心A',4,'TID1、TID2、TID3、TID4',4]))
        self.assertEqual([r[7] for r in d if r[0]=='A-07'],[1,2]*4)
        self.assertTrue(all(r[-2:]==['未评估']*2 for r in d))
    def test_adjust_third_fourth(self):
        h,d,t=run_case(True,True)
        self.assertEqual(h[0][5],'TID3')
        self.assertEqual([(r[2],r[7]) for r in d if r[0]=='A-07' and r[4]=='中心A'],[('TID1',1),('TID2',1),('TID3',0),('TID4',2)])
        self.assertEqual([r[7] for r in d if r[0]=='A-07' and r[4]=='中心B'],[2,2,1,3])
    def test_return_auto(self):
        for share in [True,False]:
            baseline=run_case(share)
            self.assertNotEqual(run_case(share,True),baseline)
            self.assertEqual(run_case(share),baseline)
    def test_three_center(self):
        h,d,t=run_case(True,True,True)
        self.assertEqual([r[7] for r in d if r[0]=='A-07' and r[4]=='中心C'],[1,1,1,2])
    def test_same_name(self):
        h,d,t=run_case(True,True,same=True)
        self.assertEqual(h[0][5],'TID3')
        self.assertEqual([r[7] for r in d if r[0]=='A-07' and r[3]=='渠道' and r[4]=='中心A'],[0,2])
    def test_pair_mismatch(self):
        a,b=fixture();b['服务器清单']['C3']=0
        with self.assertRaisesRegex(ValueError,'两版内容不同'):reconcile(a,b)
    def test_cross_pair(self):
        with self.assertRaisesRegex(ValueError,'摘要不一致'):reconcile(fixture()[0],fixture(False)[1])
    def test_duplicate_id(self):
        a,b=fixture()
        for book in (a,b):book['租户资源']['A6']='TID3'
        with self.assertRaisesRegex(ValueError,'ID 缺失或重复'):reconcile(a,b)
    def test_duplicate_role_equal_count(self):
        a,b=fixture()
        for book in (a,b):
            cell=book['服务器清单']['D3']
            cell.value=cell.value.replace('渠道乙','渠道甲')
        with self.assertRaisesRegex(ValueError,'CN 身份重复'):reconcile(a,b)
    def test_wrong_center(self):
        a,b=fixture()
        for book in (a,b):book['服务器清单']['B3']='中心B'
        with self.assertRaisesRegex(ValueError,'所在中心'):reconcile(a,b)
    def test_unplaced(self):
        a,b=fixture()
        for book in (a,b):
            cell=book['租户资源']['F5'];cell.value=cell.value.replace('CN 2/2','CN 1/2')
        with self.assertRaisesRegex(ValueError,'有效 CN'):reconcile(a,b)
    def test_colocated_roles(self):
        a,b=fixture()
        for book in (a,b):
            s=book['服务器清单']
            s['D3']=s['D3'].value+' / 渠道甲-CN2';s['C3']=5
            s['D4']=s['D4'].value.replace('渠道甲-CN2 / ','');s['C4']=3
        h,d,t=simulate(*reconcile(a,b)[1:])
        self.assertEqual(h[0][2:6],[4,'TID1、TID2、TID3、TID4',5,'TID3'])
    def test_mixed_table_corruption(self):
        a,b=fixture()
        for book in (a,b):book['服务器清单']['C3']=3
        with self.assertRaisesRegex(ValueError,'CN 数不符'):reconcile(a,b)
    def test_non_unique_server(self):
        a,b=fixture()
        for book in (a,b):book['服务器清单']['A4']='A-07'
        with self.assertRaisesRegex(ValueError,'主机 ID'):reconcile(a,b)
    def test_formula_stopped(self):
        a,b=fixture()
        for book in (a,b):book['租户资源']['B3']='=1+1'
        with self.assertRaisesRegex(ValueError,'公式'):reconcile(a,b)
    def test_shared_pairs_after_adjustment(self):
        pairs=shared_hosts(reconcile(*fixture(True,True))[-1])
        self.assertEqual([r for r in pairs if r[1:3]==['TID3','TID4']],
                         [['中心A','TID3','TID4',1,'A-07'],['中心B','TID3','TID4',1,'B-07']])
    def test_no_pairs_when_isolated(self):
        self.assertEqual(shared_hosts(reconcile(*fixture(False))[-1]),[])
    def test_unknown_labels_stop(self):
        a,b=fixture()
        for x in (a,b):
            c=x['服务器清单']['D3']
            c.value=c.value.replace('渠道乙-CN1','渠道乙-特殊标签-CN1')
        with self.assertRaisesRegex(ValueError,'无法唯一映射'):reconcile(a,b)
    def test_inventory_only_rejected(self):
        a,b=fixture()
        for x,s in [(a,'方案摘要'),(b,'规划概览')]:
            x[s]['B6']='资源约束反推架构'
        with self.assertRaisesRegex(ValueError,'业务正算'):reconcile(a,b)
    def test_hidden_target_mismatch(self):
        a,b=fixture()
        for x in (a,b):x['租户资源']['D3']='中心A:1 / 中心B:3'
        with self.assertRaisesRegex(ValueError,'各站点 CN'):reconcile(a,b)
    def test_file_roundtrip(self):
        with TemporaryDirectory() as tmp:
            files=[Path(tmp)/f'{i}.xlsx' for i in range(3)]
            for wb,p in zip(fixture(),files):wb.save(p)
            originals=[p.read_bytes() for p in files[:2]]
            self.assertEqual(report(*files),(4,4,32))
            result=load_workbook(files[2])
            self.assertEqual(result.sheetnames,['核对说明','主机影响','租户分布','租户共宿','逐机逐租户'])
            self.assertEqual(result['逐机逐租户']['H2'].value,1)
            self.assertEqual(result['主机影响'].auto_filter.ref,'A1:G5')
            self.assertTrue(all(c.data_type not in ('f','e') for s in result for r in s for c in r))
            with self.assertRaisesRegex(ValueError,'覆盖'):report(*files)
            self.assertEqual(originals,[p.read_bytes() for p in files[:2]])

if __name__=='__main__':main()
