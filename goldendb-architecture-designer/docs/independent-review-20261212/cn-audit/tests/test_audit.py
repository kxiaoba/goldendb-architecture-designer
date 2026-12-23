"""Independent synthetic R18 dual-rate fixtures. These files do not come from the application."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
import json,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from test_review import fixture, reconcile, report, load_workbook
from audit_r18 import LOSS,BUDGET,OBS,COVERAGE,DEVICE,WINDOW,HEADERS,verify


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


def coverage_pair():
    f,b,_ = pair(observation=False)
    f[OBS]['A1'] = '详见「CN观测核对」'
    tab = f.create_sheet(COVERAGE)
    tab.append(['测试'])
    tab.append(HEADERS[COVERAGE])
    hosts = list(f[BUDGET].values)[2:]
    failed = 'A-07'
    n = len(hosts)-1
    for i, (_,host,placed,*_) in enumerate(hosts,3):
        if host == failed:
            f[BUDGET].cell(i,10,'有匹配记录')
            tab.append(['F1',failed,n,n,'有匹配记录','—','七项匹配'])
        else:
            f[OBS].append(['F1',failed,host,'60 / 80','32 / 16','500 / 1000','50 / 100','2 / 5','2 / 5','3 / 6'])
            if placed:
                tab.append(['—',host,n,0,'缺少情景','—','请补充'])
    for row in list(f[LOSS].rows)[2:]:
        if row[1].value == failed:
            row[14].value = '有匹配记录'
    tab.append(['F2',failed,n,0,'未评估','A-08','IOPS 缺失'])
    return f,b


class Coverage(TestCase):
    def test_complete_and_missing_cases(self):
        f,b=coverage_pair()
        result=validate(f,b)
        self.assertEqual(result['observedHosts'],1)
        self.assertEqual(result['coverageRows'],f[COVERAGE].max_row-2)
        self.assertFalse(result['canDeploy'])

    def test_missing_survivor(self):
        f,b=coverage_pair()
        f[OBS].delete_rows(3)
        with self.assertRaisesRegex(ValueError,'未完整覆盖'):validate(f,b)

    def test_not_combined_across_runs(self):
        f,b=coverage_pair()
        f[OBS]['A3']='F2'
        with self.assertRaisesRegex(ValueError,'未完整覆盖'):validate(f,b)

    def test_wrong_denominator_or_failed_host(self):
        for col,value in [(3,1),(4,1),(6,'A-07'),(6,'unknown')]:
            with self.subTest(col=col):
                f,b=coverage_pair()
                f[COVERAGE].cell(f[COVERAGE].max_row,col,value)
                with self.assertRaises(ValueError):validate(f,b)

    def test_missing_sheet_or_row(self):
        f,b=coverage_pair()
        f[COVERAGE].delete_rows(4)
        with self.assertRaisesRegex(ValueError,'缺少核对'):validate(f,b)
        del f[COVERAGE]
        with self.assertRaisesRegex(ValueError,'缺失 CN观测核对'):validate(f,b)

    def test_impossible_limits(self):
        for key,value in [('D3','60 / 101'),('E3','32 / 0')]:
            with self.subTest(key=key):
                f,b=coverage_pair()
                f[OBS][key]=value
                with self.assertRaisesRegex(ValueError,'阈值'):validate(f,b)


def device_pair():
    f,b = coverage_pair()
    f[COVERAGE]['A1'] = '见「CN设备核对」'
    tab = f.create_sheet(DEVICE)
    tab.append(['合成数据'])
    tab.append(HEADERS[DEVICE])
    for kind,metrics in [('网卡',[('TX Gbps',.5,2),('RX Gbps',.25,3)]),
                         ('整盘',[('IOPS',80,500),('吞吐 MiB/s',20,50)])]:
        for trial,lost,host,*_ in list(f[OBS].values)[2:]:
            for start in [0,300]:
                for name,avg,peak in metrics:
                    tab.append([trial,lost,host,kind,2,start,start+300,name,avg,peak,'下界满足','仅核下界'])
        tab.append(['F2','A-07','—',kind,*['—']*6,'未评估','缺项'])
    return f,b


class Devices(TestCase):
    def test_device_pair(self):
        f,b=device_pair()
        self.assertEqual(validate(f,b)['deviceRows'],f[DEVICE].max_row-2)

    def test_missing_tab(self):
        f,b=device_pair()
        del f[DEVICE]
        with self.assertRaisesRegex(ValueError,'缺失 CN设备核对'):validate(f,b)

    def test_tampered_values(self):
        for col,val,why in [('A','F2','情景'),('C','A-07','主机'),('E',1,'数量'),('F',2,'区间'),
                            ('I',2.01,'均值'),('J',4,'峰值'),('H','RX Gbps','重复')]:
            with self.subTest(col=col):
                f,b=device_pair()
                f[DEVICE][col+'3']=val
                with self.assertRaisesRegex(ValueError,why):validate(f,b)

    def test_located_device_issues(self):
        f,b=device_pair()
        tab=f[DEVICE]
        for col,value in {'C':'A-08','F':0,'G':300,'H':'IOPS','K':'汇总不符'}.items():
            tab[col+str(tab.max_row)]=value
        self.assertEqual(validate(f,b)['deviceRows'],tab.max_row-2)
        for col,value in [('C','A-07'),('C','unknown'),('E',1),('F',300),('G','—'),('H','RX Gbps'),('I',0),('J',1)]:
            with self.subTest(col=col):
                cell=tab[col+str(tab.max_row)]
                original=cell.value
                cell.value=value
                with self.assertRaisesRegex(ValueError,'待核记录'):validate(f,b)
                cell.value=original

    def test_withdrawn(self):
        f,b=device_pair()
        f[DEVICE].cell(f[DEVICE].max_row,9,0)
        with self.assertRaisesRegex(ValueError,'待核记录'):validate(f,b)

    def test_missing_survivor(self):
        f,b=device_pair()
        f[DEVICE].delete_rows(3,4)
        with self.assertRaisesRegex(ValueError,'未覆盖'):validate(f,b)

    def test_only_one_interval(self):
        f,b=device_pair()
        f[DEVICE].delete_rows(5,2)
        with self.assertRaisesRegex(ValueError,'区间数量'):validate(f,b)

    def test_missing_direction(self):
        f,b=device_pair()
        f[DEVICE].delete_rows(3)
        with self.assertRaisesRegex(ValueError,'指标缺失'):validate(f,b)


def window_pair():
    f,b = device_pair()
    f[OBS]['A1'] = '见「CN同窗明细」'
    tab = f.create_sheet(WINDOW)
    tab.append(['合成数据'])
    tab.append(HEADERS[WINDOW])
    for trial,lost,host,*_ in list(f[OBS].values)[2:]:
        for start in (0,300):
            tab.append([trial,lost,host,'run1','2026-12-01T00:00:00Z','2026-12-01T00:10:00Z',
                        start,start+300,60 if start else 0,40 if start else 32,500,50,2,2,3,
                        '0 / 10','TID1、TID2、TID3、TID4'])
    return f,b


class WindowReview(TestCase):
    def test_match_and_legacy(self):
        f,b=window_pair()
        self.assertEqual(validate(f,b)['windowRows'], 2*(f[OBS].max_row-2))
        self.assertIsNone(validate(*device_pair())['windowRows'])

    def test_missing_sheet(self):
        f,b=window_pair()
        del f[WINDOW]
        with self.assertRaisesRegex(ValueError,'缺失 CN同窗明细'):validate(f,b)

    def test_window_tampering(self):
        for col,value in [('D','other'),('H',290),('I',61),('J',31),('P','0 / 12'),('Q','TID1、TID2')]:
            with self.subTest(col=col):
                f,b=window_pair()
                f[WINDOW][col+'3']=value
                with self.assertRaisesRegex(ValueError,WINDOW):validate(f,b)

    def test_host_shift(self):
        f,b=window_pair()
        f[WINDOW]['H3']=f[WINDOW]['G4']=240
        with self.assertRaisesRegex(ValueError,'采样区间不同'):validate(f,b)

    def test_per_window_device_peak(self):
        f,b=window_pair()
        f[DEVICE]['J3']=1
        with self.assertRaisesRegex(ValueError,'设备分段或峰值不符'):validate(f,b)

    def test_missing_survivor(self):
        f,b=window_pair()
        f[WINDOW].delete_rows(3,2)
        with self.assertRaisesRegex(ValueError,'幸存主机不完整'):validate(f,b)

    def test_deployment_labels_and_component_ids(self):
        f,b,_=pair(observation=False)
        components=f.create_sheet('组件实例')
        components.append(['测试'])
        components.append(['服务器','中心/AZ','组件类型','实例名称','实例ID'])
        for book in (f,b):
            for row in list(book['服务器清单'].rows)[2:]:
                roles=row[3].value.split(' / ')
                row[3].value=' / '.join(r+' · 计算接入' if '-CN' in r else r for r in roles)
                if book is f:
                    for role in roles:
                        if '-CN' not in role:continue
                        label,ordinal=role.rsplit('-CN',1)
                        key={'账务':'TID1','清算':'TID2'}.get(label,label[-5:-1])
                        components.append([row[0].value,row[1].value,'CN',role+' · 计算接入',key+'-CN'+ordinal])
        self.assertEqual(validate(f,b)['lossRows'],96)
        components['E3']='TID1-CN999'
        with self.assertRaisesRegex(ValueError,'实例 ID'):validate(f,b)
