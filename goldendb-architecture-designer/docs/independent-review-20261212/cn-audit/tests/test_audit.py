"""Independent synthetic R18 dual-rate fixtures. These files do not come from the application."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
import json,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from test_review import fixture, reconcile, report, load_workbook
from audit_r18 import LOSS,BUDGET,OBS,HEADERS,verify


def pair(shared=True,adjust=True,n=6,observation=True):
    full,brief=fixture(shared,adjust,same=True,base=n)
    tabs={LOSS:full[LOSS],BUDGET:full.create_sheet(BUDGET),OBS:full.create_sheet(OBS)}
    for name,sheet in tabs.items():
        sheet['A1']='合成测试 · 未接入实际项目'
        sheet.append(HEADERS[name])
    a='A-07'
    if observation:
        tabs[OBS].append(['F01',a,'A-08','60 / 80','32 / 16','500 / 1000','50 / 100','2 / 5','2 / 5','3 / 6'])
    source=list(full['服务器清单'].values)[2:]
    for h,site,size,roles in source:
        flag='有匹配记录' if h==a and observation else '未评估'
        tabs[BUDGET].append([site,h,size,size,'16 / 48','64 / 192','0 / 10','净盘','通过',flag if size else '—'])
        for role in roles.split(' / '):
            if '-CN' not in role:continue
            label=role.rsplit('-CN',1)[0]
            key={'账务':'TID1','清算':'TID2'}.get(label,label[-5:-1])
            left=sum(1 for other,z,_,items in source if other!=h and z==site and
                     any(r.startswith(label+'-CN') for r in items.split(' / ')))
            for unit,rate,target in [('TPS',1000,4500),('QPS',10000,51000)]:
                gap=max(0,target-rate*left)
                tabs[LOSS].append([site,h,size,label,'联机',left+1,1,left,unit,left*rate,target,gap,
                                   '不足' if gap else '算式满足',key,flag])
    snap={'policy':'shared' if shared else 'isolated','overflow':0,
          'rows':{name:[list(map(str,r)) for r in list(sheet.values)[2:]] for name,sheet in tabs.items()}}
    return full,brief,snap


def validate(f,b,snap=None,policy=None):
    return verify(f,*reconcile(f,b)[1:],policy or (snap or {}).get('policy'),snap)


class Audit(TestCase):
    def test_96_rows(self):
        for shared in (False,True):
            for edited in (False,True):
                with self.subTest(shared=shared,edited=edited):
                    f,b,s=pair(shared,edited)
                    x=validate(f,b,s)
                    self.assertEqual(x['lossRows'],96)
                    self.assertEqual(x['observedHosts'],1)
                    self.assertFalse(x['canDeploy'])
                    self.assertEqual(x['sharedHosts'],12 if shared else 0)
    def test_no_evidence(self):
        self.assertEqual(validate(*pair(observation=False))['observedHosts'],0)
    def test_no_survivors(self):
        f,b,s=pair(n=2)
        self.assertEqual(validate(f,b,s)['lossRows'],32)
        f[LOSS]['J7']=1
        f[LOSS]['L7']=4499
        with self.assertRaisesRegex(ValueError,'零剩余'):validate(f,b)
    def test_rows_80_81(self):
        for i in (79,80):
            f,b,s=pair()
            s['rows'][LOSS][i][7]='123'
            with self.assertRaisesRegex(ValueError,'第 '+str(i+1)+' 条'):validate(f,b,s)
    def test_dom_without_layout_is_not_a_browser_result(self):
        f,b,s=pair()
        s['overflow']=None
        with self.assertRaisesRegex(ValueError,'宽度记录'):validate(f,b,s)
    def test_missing_browser_page(self):
        f,b,s=pair()
        del s['rows'][LOSS][80:]
        with self.assertRaisesRegex(ValueError,'页面条数'):validate(f,b,s)
    def test_duplicate(self):
        f,b,_=pair()
        f[LOSS].append([c.value for c in f[LOSS][3]])
        with self.assertRaisesRegex(ValueError,'重复行'):validate(f,b)
    def test_missing(self):
        f,b,_=pair();f[LOSS].delete_rows(83)
        with self.assertRaisesRegex(ValueError,'缺少逐机指标'):validate(f,b)
    def test_bad_policy(self):
        f,b,_=pair()
        with self.assertRaisesRegex(ValueError,'布局'):validate(f,b,policy='isolated')
    def test_missing_budget(self):
        f,b,_=pair();f[BUDGET].delete_rows(3)
        with self.assertRaisesRegex(ValueError,'漏主机'):validate(f,b)
    def test_no_empty_placeholder(self):
        with self.assertRaises(ValueError):validate(*fixture())
    def test_observation_duplicate(self):
        f,b,_=pair();f[OBS].append([c.value for c in f[OBS][3]])
        with self.assertRaisesRegex(ValueError,'重复观测'):validate(f,b)
    def test_bad_cells(self):
        for sheet,addr,value,error in [
            (LOSS,'N7','TID4','租户'),(LOSS,'C3',3,'数量'),(LOSS,'F3',5,'数量'),
            (LOSS,'G3',2,'数量'),(LOSS,'H3',7,'数量'),(LOSS,'M3','不足','状态'),
            (LOSS,'J3',6000,'初算值'),(LOSS,'L3',99,'缺口'),(LOSS,'J3','=1+1','公式'),
            (LOSS,'E3','排除项','专项'),(LOSS,'E3','跑批','专项'),(LOSS,'O3','未评估','观测状态'),
            (BUDGET,'D3',1,'排除项'),(BUDGET,'J3','未评估','观测状态'),
            (BUDGET,'E3','49 / 48','预算'),(BUDGET,'F3','未评估','预算'),(BUDGET,'G3','11 / 10','预算'),
            (OBS,'C3','A-07','无效'),(OBS,'E3','12 / 16','阈值'),(OBS,'I3','6 / 5','阈值'),
            (OBS,'J3','6 / 5','阈值'),(OBS,'F3','未评估','格式'),(OBS,'D3','nan / 80','阈值')]:
            with self.subTest(sheet=sheet,addr=addr,value=value):
                f,b,_=pair();f[sheet][addr]=value
                with self.assertRaisesRegex(ValueError,error):validate(f,b)
    def test_writes_only_after_match(self):
        with TemporaryDirectory() as d:
            a,b,out,s=[Path(d)/name for name in ['a.xlsx','b.xlsx','new.xlsx','page.json']]
            f,g,view=pair();f.save(a);g.save(b)
            view['rows'][LOSS][80][7]='-1'
            s.write_text(json.dumps(view))
            with self.assertRaisesRegex(ValueError,'第 81 条'):report(a,b,out,browser=s)
            self.assertFalse(out.exists())
            s.write_text(json.dumps(pair()[2]))
            report(a,b,out,browser=s)
            info=dict(list(load_workbook(out)['核对说明'].values)[1:])
            self.assertEqual(info['逐机指标行数'],96)
            self.assertEqual(info['三张表与网页逐行核对'],'一致')
