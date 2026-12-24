'use strict';
// Synthetic branch, placement, evidence and workbook tests for the single-host scenario.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),vm=require('node:vm');
const fixed=require('../fixed-planner.js'),zip=require('../project-delivery-zip.js');
const {makeResources,run}=require('./cn-resource-fixture.cjs');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const app=read('app.js'),ui=read('fixed-constraints-ui.js');
function section(source,from,to){
 const start=source.indexOf(from),end=source.indexOf(to,start+from.length);
 assert(start>=0&&end>start,from);return source.slice(start,end)+'\n';
}
const fixedRender=section(ui,'const escape=','function read()')+section(ui,'function targetLabel(','function updateTargetInputs(')+
 section(ui,'const rebuildReports=','function faultHtml(')+section(ui,'function deploymentReport(',"$('downloadReport').onclick");
const planFor=(extra={})=>fixed.plan({productMode:'distributed',serverCount:36,maxComponents:4,managementReplicas:4,opsCn:0,
 shareCn:false,mixCnGtm:false,primaryPolicy:'balanced',tenants:['账务','清算','渠道','消息'].map(name=>({name,cn:4,shards:2,dnReplicas:4,gtmReplicas:2})),...extra});
const artifact=process.env.REMEDIATION_TEST_OUTPUT;
function save(name,content){
 if(!artifact)return;
 fs.mkdirSync(artifact,{recursive:true});
 fs.writeFileSync(path.join(artifact,name),content);
}
const sample=[];
for(const shareCn of [false,true]){
 const plan=planFor({shareCn}),prev=JSON.stringify(plan);
 const r=fixed.assessCnHostLoss(plan);
 assert.equal(r.evaluated,true);assert.equal(r.canDeploy,false);
 assert.equal(r.cases.length,shareCn?4:16);
 assert.equal(r.maxAffected,shareCn?4:1);
 assert.equal(r.noLocalCn,0);
 const hosts=new Set();
 for(const c of r.cases){
  assert(!hosts.has(c.hostId));hosts.add(c.hostId);
  assert.equal(c.affected.length,r.maxAffected);
  for(const t of c.affected){
    const remaining=plan.hosts.filter(h=>h.site===c.site&&h.id!==c.hostId).flatMap(h=>h.components)
     .filter(x=>x.type==='CN'&&x.tenant===t.id);
    assert.equal(t.remaining,remaining.length);
    assert.deepEqual([t.before,t.lost,t.remaining],[2,1,1]);
  }
 }
 assert.deepEqual(r.cases.filter(c=>c.site===0).map(c=>c.hostId),shareCn?['A-07','A-08']:['07','08','10','11','13','14','16','17'].map(n=>'A-'+n));
 const html=vm.runInNewContext(fixedRender+'deploymentReport(plan)',{api:fixed,plan,faultHtml:()=>'',GoldenDBProductionView:{html:()=>''}});
 assert.equal((html.match(/data-cn-loss=/g)||[]).length,r.cases.length);
 assert.equal((html.match(/2 → 1/g)||[]).length,16);
 assert.match(html,/剩余 TPS 与 QPS 未评估/);
 assert.equal(prev,JSON.stringify(plan));
 save(shareCn?'shared.html':'dedicated.html',html);
 sample.push({shareCn,scenarios:r.cases.length,maxAffected:r.maxAffected,first:r.cases[0]});
}
assert(!fixed.assessCnHostLoss(planFor({serverCount:34})).evaluated);
const tampered=planFor({shareCn:true});
tampered.hosts[6].components.push(tampered.hosts[7].components.pop());
assert(!fixed.assessCnHostLoss(tampered).evaluated);
const single=planFor({shareCn:true,mixCnGtm:true,opsCn:2,
 tenants:[1,2].map(()=>({name:'<同名>',cn:2,shards:2,dnReplicas:4,gtmReplicas:2}))});
const zero=fixed.assessCnHostLoss(single);
assert(zero.noLocalCn>0);
assert.deepEqual([...new Set(zero.cases.flatMap(c=>c.affected.map(t=>t.id)))].sort(),['T1','T2']);
assert(zero.cases.every(c=>!c.other.some(id=>id.startsWith('OPS'))));
const special=vm.runInNewContext(fixedRender+'cnHostLossHtml(plan)',{api:fixed,plan:single});
assert.match(special,/&lt;同名&gt;/);assert(!special.includes('<同名>'));
console.log('PASS T11 fixed, four tenants, dedicated/shared, no local survivors, no guessed rates, HTML and tampering');

const methods=['getTenantKey','displayTenantKey','getPlanRoleIdentityAudit','getPlanServers','getTenantResourcePoolKey',
 'getGtmRolePlacements','getAzNames','distributeCount','parseCnTenant','isCnRole','getServerAuditStatus','withinResourceBudget',
 'batchWindowEstimate','round','escapeAttr','xmlTextError','buildExcelTableSheet'];
const src=methods.map(n=>section(app,'function '+n+'(','\n}')+'}\n').join('')+
 section(app,'function getCnHostInventory(','function renderCnPlacementSummary(')+
 section(app,'function excelColumnName(','// A read-only delivery view:')+
 section(app,'function sharedLinkScenarioRows(','function fieldCollectionRows(')+
 section(app,'function controlledComparisonRows(','function replicationBacklogRows(')+
 section(app,'function shortPeakScenarioRows(','function sharedQueueObservationRows(');
let cases=[];
const ctx={GoldenDBCnRecoveryAudit:require('../cn-recovery-audit.js'),getFailoverReview:()=>({cases}),TextEncoder,Blob,Uint8Array,DataView,excelStyles:{default:0,title:1,header:2,body:3}};
vm.runInNewContext(src,ctx);
function host(id,azIndex,roles){
 return {id,azIndex,roles,componentKeys:['cn'],tenantPool:'shared',spec:{storage:{mode:'net'}},
  resourceAudit:{withinWatermark:true,cpuPercent:25,memoryPercent:25,diskPercent:0,issues:[],
   used:{cpu:16,memory:64,disk:0},usable:{cpu:48,memory:192,disk:10}}};
}
function make(){
 const tenantPlans=Array.from({length:4},(_,i)=>({tenantId:'T'+(i+1),name:i===2?'<示例>':'同名',
  shardCount:0,cnByAz:[2,2],cnSafeTpsPerNode:1000,cnTargetTps:950,cnSafeQpsPerNode:10000,cnTargetQps:12500}));
 const serverPlan=[1,2,3,4].map(n=>host('H'+n,n>2?1:0,tenantPlans.map(t=>t.tenantId+'-CN'+n)));
 return {mode:'local2az',azCount:2,environment:'production',gtmBinding:{kind:'none',groupCount:0},
  gtmNodes:0,managementNodes:0,tenantPlans,serverSizing:{serverPlan}};
}
const plan=make(),original=JSON.stringify(plan),review=ctx.getCnHostLossReview;
const rates=ctx.getActualCnCapacityAudits(plan);
assert.equal(rates.length,16);
for(const m of rates){
 assert.equal(m.actual,2);
 assert.equal(m.failureCapacity,Math.min(...m.losses.map(x=>x.value)));
 assert.equal(m.error,m.unit==='QPS');assert.equal(m.losses.length,2);
 for(const x of m.losses){assert.equal(x.remaining,1);assert.equal(x.lost,1);}
}
const a=review(plan),records=a.tables[0].dataRows;
assert.equal(records.length,32);assert.equal(a.warnings.length,4);
assert.equal(records.filter(r=>r[1]==='H1'&&r[8]==='QPS'&&r[11]===2500&&r[12]==='不足').length,4);
assert(records.every(r=>r[2]===4));
assert.equal(a.tables[1].dataRows[0][4],'16 / 48');
assert.equal(a.tables[2].dataRows.length,0);
assert.match(a.obsNote,/未评估/);
assert.equal(JSON.stringify(plan),original);
const fragment=ctx.renderCnHostLossReview(plan);
assert.match(fragment,/&lt;示例&gt;/);assert.match(fragment,/同名 \[T1\]/);assert(!fragment.includes('<示例>'));
assert.equal(review({...plan,reverse:true}),null);
assert.equal(ctx.renderCnHostLossReview({...plan,reverse:true}),'');
for(const condition of [d=>d.environment='poc',d=>d.tenantPlans[0].cnFailurePolicy='normal']){
 const p=make();condition(p);
 const q=ctx.getActualCnCapacityAudits(p).find(m=>m.unit==='QPS');
 assert(!q.error&&!q.oneHostWithinCapacity);
 assert.match(review(p).tables[0].dataRows.find(r=>r[8]==='QPS')[12],/参考/);
}
const mixed=make(),h=mixed.serverSizing.serverPlan;
h[0].roles.push(h[1].roles.shift());
const colocated=ctx.getActualCnCapacityAudits(mixed)[0];
assert.equal(colocated.largestHost,2);
assert.equal(colocated.losses[0].remaining,0);
assert.equal(colocated.failureCapacity,0);
h[0].roles.push(h[0].roles[0]);assert.equal(ctx.getActualCnCapacityAudits(mixed)[0].actual,1);
for(const mutate of [h=>h.resourceAudit.withinWatermark=false,h=>h.resourceAudit.diskDemandUnknown=true,h=>h.resourceAudit.controlResourceUnknown=true,
 h=>delete h.resourceAudit.cpuPercent,h=>delete h.resourceAudit.usable,h=>h.resourceAudit.used.memory=193,h=>delete h.spec,h=>h.componentKeys=[],h=>h.tenantPool='wrong',h=>h.id='']){
 const p=make();mutate(p.serverSizing.serverPlan[0]);
 const rows=ctx.getActualCnCapacityAudits(p);
 assert.equal(rows[0].actual,1);assert.equal(rows[1].actual,2);
 assert.equal(rows[0].losses[0].hostId,'H2');assert.equal(rows[0].failureCapacity,0);
 assert.match(review(p).summary,/未计入容量的 CN 共 4 个/);
}
const duplicate=make();duplicate.serverSizing.serverPlan[1].id='H1';
assert.equal(ctx.getActualCnCapacityAudits(duplicate)[0].actual,0);
assert(!review(duplicate).tables[0].dataRows.some(r=>r[1]==='H1'&&r[8]==='TPS'));
console.log('PASS T11 independently verified host cuts, separate TPS/QPS, invalid roles/budgets, host IDs, POC and policy');

// Independently recount every physical cut. Two tenants share a display name.
function fourTenantCuts(shared,counts){
 const p=make(),hosts=p.serverSizing.serverPlan=[];
 for(const [i,t] of p.tenantPlans.entries()){
  t.name=i>=2?'同名业务':'业务'+i;
  t.cnByAz=[counts[i],counts[i]];
  for(let az=0;az<2;az++)for(let n=0;n<counts[i];n++){
   const id=[az,shared?'shared':t.tenantId,n].join('-');
   let h=hosts.find(x=>x.id===id);
   if(!h)hosts.push(h=host(id,az,[]));
   h.roles.push(t.tenantId+'-CN'+(az*counts[i]+n+1));
  }
 }
 const result=review(p),rows=result.tables[0].dataRows;
 assert.equal(rows.length,counts.reduce((a,b)=>a+b)*4);
 for(const h of hosts){
  const affected=h.roles.map(r=>r.split('-')[0]);
  const cut=rows.filter(r=>r[1]===h.id);
  assert.equal(cut.length,affected.length*2);
  assert(cut.every(r=>r[2]===affected.length&&r[14]==='未评估'));
  for(const key of affected){
   const other=hosts.filter(s=>s!==h&&s.azIndex===h.azIndex&&s.roles.some(role=>role.startsWith(key+'-CN'))).length;
   for(const [unit,rate,target] of [['TPS',1000,950],['QPS',10000,12500]]){
    const row=cut.find(r=>r[13]===key&&r[8]===unit);
    assert(row,key+' / '+unit);
    assert.deepEqual([...row.slice(5,12)],[other+1,1,other,unit,other*rate,target,Math.max(0,target-other*rate)]);
   }
  }
 }
 if(rows.length>80)assert.match(ctx.renderCnHostLossReview(p),/下一页/);
 return JSON.stringify(rows);
}
for(const shared of [false,true]){
 const before=fourTenantCuts(shared,[6,6,6,6]);
 fourTenantCuts(shared,[6,6,5,6]);
 fourTenantCuts(shared,[6,6,5,7]);
 fourTenantCuts(shared,[6,6,1,7]);
 assert.equal(fourTenantCuts(shared,[6,6,6,6]),before);
}
const partial=make();
partial.serverSizing.serverPlan[0].roles.push('T3-CN1','foreign-CN1');
const rejected=review(partial).tables[0].dataRows.filter(r=>r[4]==='排除项');
assert.deepEqual(Array.from(rejected,r=>r[13]),['T3','身份待核']);
assert(rejected.every(r=>!r[3].includes('T1')&&r[14]==='未评估'));
assert.equal(rejected[0][3],'<示例>');
console.log('PASS T11/T13 four tenants, isolated/shared, manual CN, same names, zero survivors, selective exclusions and restoration');

const batch=make(),t=batch.tenantPlans[0];
t.cnByAz=[3,0];t.cnRoleSpecs=[1,2,3].map(()=>({azIndex:0,key:'batch'}));
t.cnWorkloads=[{key:'batch',cnByAz:[3,0],cores:10,k:10,water:1,
 windowAudit:{efficiency:1,work:4500,pauseSeconds:5,lost:1,windowSeconds:60,workQps:20000,perNodeQps:250}}];
batch.serverSizing.serverPlan=[host('H1',0,['T1-CN1','T1-CN2']),host('H2',0,['T1-CN3'])];
const win=ctx.getActualBatchWindowAudits(batch)[0];
assert.equal(win.oneHostSeconds,85);assert.equal(win.seconds,45);
assert.deepEqual(Array.from(win.losses,x=>[x.lost,x.remaining,x.value]),[[2,1,85],[1,2,45]]);
assert.equal(review(batch).tables[0].dataRows[0][11],25);
assert.equal(review(batch).tables[0].dataRows[1][11],0);
assert(!ctx.getActualCnCapacityAudits(batch).some(m=>m.tenant==='T1'&&m.unit==='TPS'));
console.log('PASS T11 batch window keeps the stricter host loss and declared outage without double counting');

const fixture=makeResources(),trial=run(fixture).cases[0];
assert(trial.resourceReport.declarationsMatched&&trial.cnMatched);
cases=[trial];
// The trial has five survivors. A four-host design cannot reuse three matching IDs.
assert.equal(review(plan).tables[2].dataRows.length,0,'partial matching must not count');
const measuredPlan=make();
measuredPlan.serverSizing.serverPlan.push(host('H5',0,[]),host('H6',1,[]));
const evidence=()=>review(measuredPlan);
const checkRows=()=>evidence().tables[3].dataRows.filter(r=>r[1]==='H1');
const checkMissing=()=>{
 assert.equal(evidence().tables[2].dataRows.length,0);
 assert(evidence().tables[0].dataRows.every(r=>r[14]==='未评估'));
 assert(checkRows().every(r=>r[3]===0));
};
const measured=evidence().tables[2].dataRows;
assert.equal(measured.length,5);
const cuts=evidence().tables[0].dataRows;
assert(cuts.every(r=>r[14]===(r[1]==='H1'?'有匹配记录':'未评估')));
assert.equal(evidence().tables[1].dataRows[0][9],'有匹配记录');
assert.deepEqual([...measured[0]],['F-HOST','H1','H2','60 / 80','32 / 16','500 / 1000','50 / 100','2 / 5','2 / 5','3 / 6']);
assert.deepEqual([...checkRows()[0]].slice(0,5),['F-HOST','H1',5,5,'有匹配记录']);
assert.equal(evidence().tables[3].dataRows.filter(r=>r[4]==='缺少情景').length,3);
// R46: a full-run extreme can match even when two hosts sampled different intervals.
const alignedRows=()=>evidence().tables.find(t=>t.name==='CN同窗明细').dataRows;
const alignedTrial=(edit=()=>{})=>{
 const f=makeResources(),input=f.input.cases[0].resourceObservations;
 input.maxSampleGapSeconds=400;
 edit(input.metrics.filter(m=>m.targetType==='host'),input);
 return run(f).cases[0];
};
const splitAt=(m,t)=>{m.samples[0].endSeconds=t;m.samples[1].startSeconds=t;};
const variable=alignedTrial((ms,input)=>{
 for(const m of ms)splitAt(m,240);
 ms[0].samples[0].value=0;
 ms[1].samples[1].value=40;
 input.metrics.reverse();
});
cases=[variable];
assert.equal(alignedRows().length,10);
assert.deepEqual([...alignedRows()[0]],['F-HOST','H1','H2','fault-run','2026-10-02T00:00:00Z','2026-10-02T00:10:00Z',
 0,240,0,32,500,50,2,2,3,'0 / 10','T1、T2、T3、T4']);
assert.deepEqual([...alignedRows()[1].slice(6,10)],[240,600,60,40]);
const survivor=measuredPlan.serverSizing.serverPlan[1];
survivor.spec.storage.mode='legacy';
assert.equal(alignedRows()[0][15],'口径待核');
survivor.spec.storage.mode='net';
const shifted=alignedTrial(ms=>splitAt(ms.find(m=>m.targetId==='H3'&&m.metric==='networkRxGbps'),240));
assert(shifted.resourceReport.declarationsMatched);
for(const changed of [shifted,alignedTrial(ms=>ms.filter(m=>m.targetId==='H6').forEach(m=>splitAt(m,240)))]){
 cases=[changed];checkMissing();
 assert.equal(alignedRows().length,0);
 assert.match(checkRows()[0][6],/240.*300/);
 assert(evidence().tables[4].dataRows.every(r=>r[8]==='—'));
}
for(const mutate of [r=>delete r.hostWindowRun,r=>r.hostWindowRun.duration=599,
 r=>delete r.rows[0].intervals,r=>r.rows[1].intervals[0][2]=0,r=>r.rows[1].intervals.pop(),
 r=>r.rows[0].intervals[0][1]++,r=>r.rows[0].intervals[0][2]=NaN]){
 const c=structuredClone(trial);mutate(c.resourceReport);cases=[c];checkMissing();assert.equal(alignedRows().length,0);
}
const withdrawn=structuredClone(variable).resourceReport;
require('../cn-resource-observations.js').withdraw(withdrawn,'测试撤回');
assert(!withdrawn.hostWindowRun&&withdrawn.rows.every(m=>!m.intervals));
cases=[variable,{...shifted,id:'F-SHIFT'}];
assert.equal(alignedRows().length,10);
assert(alignedRows().every(row=>row[0]==='F-HOST'));
assert.match(ctx.renderCnHostLossReview(measuredPlan),/CN同窗明细.*fault-run/);
save('window-checks.json',JSON.stringify({windows:alignedRows(),checks:checkRows(),observations:evidence().tables[2].dataRows},null,2));
cases=[trial];
console.log('PASS T11 same-run seven metrics, variable windows, staggered hosts, missing evidence, net disk and withdrawal');
for(const mutate of [c=>c.scenario='site-loss',c=>c.unavailableHostIds=['H1','H2'],c=>c.unavailableHostIds=['X'],
 c=>c.cnMatched=false,c=>c.resourceReport.declarationsMatched=false,c=>c.id='',c=>c.resourceReport.rows[0].matched=false,
 c=>c.resourceReport.rows.push(c.resourceReport.rows[0]),c=>c.resourceReport.rows[0].targetId='H1',
 c=>c.resourceReport.rows[0].unit='核',c=>c.resourceReport.rows[0].limit=101,
 c=>c.resourceReport.rows.find(m=>m.metric==='memoryAvailableGiB').observed=1,
 c=>c.resourceReport.rows=c.resourceReport.rows.filter(m=>m.targetId!=='H3')]){
 cases=[structuredClone(trial)];mutate(cases[0]);checkMissing();
}
cases=[trial,structuredClone(trial)];checkMissing();
const separate=[structuredClone(trial),structuredClone(trial)];
separate[1].id='second';
separate[0].resourceReport.rows.shift();separate[1].resourceReport.rows.splice(2,1);
cases=separate;checkMissing();
assert.equal(checkRows().length,2);
function incomplete(edit){
 const f=makeResources();
 edit(f.input.cases[0].resourceObservations.metrics);
 return run(f).cases[0];
}
const missing=incomplete(rows=>rows.splice(2,1));
for(const [fault,reason] of [[missing,/IOPS.*缺失/],[incomplete(rows=>rows.push(rows[2])),/IOPS.*重复/],
 [incomplete(rows=>rows[2].samples[0].value=2000),/IOPS.*越过/],
 [incomplete(rows=>rows[1].samples[0].value=2),/内存.*越过/]]){
 cases=[fault];checkMissing();
 assert(checkRows().some(r=>r[5]==='H2'&&reason.test(r[6])),JSON.stringify(checkRows()));
 assert.equal(evidence().canDeploy,false);
}
cases=[trial,{...missing,id:'F-SECOND'}];
assert.equal(evidence().tables[2].dataRows.length,5);
assert.equal(checkRows().length,2);
assert.match(ctx.renderCnHostLossReview(measuredPlan),/IOPS.*缺失/);
console.log('PASS T11 complete survivor set, no splicing, gaps by host and metric, no evidence uplift');

// Rebuild synthetic bindings after supplying the physical IDs required by the disk inventory.
function deviceTrial(edit=()=>{}){
 const {makeNetwork,attachNetwork}=require('./cn-network-fixture.cjs');
 const {attachStorage}=require('./cn-storage-fixture.cjs');
 const {attachReplicas}=require('./cn-replica-fixture.cjs');
 const {attachResources}=require('./cn-resource-fixture.cjs');
 const {attachEnvironment}=require('./cn-environment-fixture.cjs');
 const m=makeNetwork(),{context,material}=m;
 for(const h of material.topology.hosts)h.physicalId='asset-'+h.id;
 material.cnEnvelope.binding=require('../cn-execution-envelope.js').binding(context,material);
 m.input.binding=structuredClone(material.cnEnvelope.binding);
 material.capacityProfiles.configuration=require('../capacity-profiles.js').configuration(context,material);
 const env=attachEnvironment(material,context);
 for(const c of env.cnEnvelope.failover.cases)delete c.resourceObservations;
 m.material=attachStorage(context,attachNetwork(context,attachReplicas(context,attachResources(context,env))),2);
 m.input=m.material.cnEnvelope.failover;
 const c=m.input.cases[0];
 edit(c.resourceObservations.networkObservations.interfaces,c.storageObservations.observations,c);
 return run(m).cases[0];
}
const devices=()=>evidence().tables[4].dataRows;
const validDevices=deviceTrial();
cases=[validDevices];
assert.equal(devices().length,40);
const firstBucket=devices().filter(r=>r[2]==='H2'&&r[5]===0);
assert.deepEqual(Array.from(firstBucket,r=>[r[7],r[4],r[8],r[9]]),[
 ['TX Gbps',1,0.5,2],['RX Gbps',1,0.25,3],['IOPS',2,80,500],['吞吐 MiB/s',2,20,50]]);
assert(devices().every(r=>r[10]==='下界满足'&&r[6]>r[5]&&r[8]<=r[9]));
assert.equal(evidence().canDeploy,false);
// R53: a complete list of hosts alone cannot establish coverage of a device series.
function changedDevice(id,edit,kind='网卡'){
 const t=structuredClone(validDevices); t.id=id;
 edit(t.resourceReport[kind==='网卡'?'networkReport':'storageReport'].hostWindows);
 return t;
}
const gap=changedDevice('漏采接收',a=>a.splice(a.findIndex(x=>x.hostId==='H2'&&x.start===300&&x.metric==='RX Gbps'),1));
cases=[gap];
const gapRows=devices().filter(r=>r[3]==='网卡');
assert.equal(gapRows.length,1);
assert.deepEqual([...gapRows[0].slice(1,11)],['H1','H2','网卡','—',300,600,'RX Gbps','—','—','缺少记录']);
assert.match(gapRows[0][11],/0 \/ 10.*T1、T2、T3、T4/);
survivor.spec.storage.mode='legacy';
assert.match(devices().find(r=>r[3]==='网卡')[11],/口径待核/);
survivor.spec.storage.mode='net';
survivor.resourceAudit.diskDemandUnknown=true;
assert.match(devices().find(r=>r[3]==='网卡')[11],/规划净盘.*未评估/);
delete survivor.resourceAudit.diskDemandUnknown;
for(const [edit,why] of [
 [a=>a.push({...a[1]}),'区间不符'], [a=>a[0].end++,'区间不符'],
 [a=>a[0].hostId='H1','设备不符'], [a=>a.push({...a[1],hostId:'H7'}),'设备不符'],
 [a=>a[0].count++,'设备不符'],[a=>a[0].peak++,'汇总不符'],[a=>a[0].metric='其他','设备不符'],
 [a=>a[1].average=-1,'汇总不符'],[a=>a[1].average=NaN,'汇总不符'],[a=>a[1].average=10000,'汇总不符']
]){
 for(const kind of ['网卡','整盘']){
  cases=[changedDevice('异常',edit,kind)];
  const before=structuredClone(cases),actual=devices();
  assert(actual.some(r=>r[3]===kind&&r[10]===why),why);
  assert(actual.filter(r=>r[3]===kind).every(r=>r[4]==='—'&&r[8]==='—'&&r[9]==='—'));
  assert.equal(actual.filter(r=>r[10]==='下界满足'&&r[3]!==kind).length,20);
  assert.deepEqual(cases,before);
 }
}
// R57: change the backing counters as well. A zero painted over nonzero counters is a conflict.
const zeroTrial=deviceTrial(n=>{for(const sample of n[0].samples)sample.txBytes='0';});
zeroTrial.id='乱序零值';
zeroTrial.resourceReport.networkReport.hostWindows.reverse();
zeroTrial.resourceReport.networkReport.rows.reverse();
zeroTrial.resourceReport.storageReport.rows.forEach(r=>r.intervals.reverse());
cases=[zeroTrial];
assert.equal(devices().filter(r=>r[10]==='下界满足').length,40);
assert(devices().some(r=>r[8]===0));
function deviceMismatch(id,kind,edit){
 const t=structuredClone(validDevices);t.id=id;
 const source=t.resourceReport[kind==='网卡'?'networkReport':'storageReport'];
 edit(source,source.rows[0],source.hostWindows.filter(w=>w.hostId==='H2'));
 return t;
}
const inflated=(source,first,windows)=>windows.forEach(w=>w.count*=4);
const doubled=(source,first,windows)=>windows[0].average*=2;
const repeated=(source,first)=>source.rows.push(structuredClone(first));
const lostSample=(source,first)=>first.intervals.pop();
for(const kind of ['网卡','整盘']){
 const net=kind==='网卡';
 for(const [edit,why] of [
  [inflated,'设备不符'],[doubled,'汇总不符'],[repeated,'设备不符'],[lostSample,'缺少记录'],
  [(s,d)=>d.intervals[1]=structuredClone(d.intervals[0]),'区间不符'],
  [(s,d)=>d.intervals[0].endSeconds++,'区间不符'],
  [(s,d)=>d.intervals[0][net?'txExact':'iopsExact'].d='0','汇总不符'],
  [(s,d)=>d.intervals[0][net?'rxAverageGbps':'averageMiBps']++,'汇总不符'],
  [(s,d)=>d.matched=false,'设备不符'],
  [(s,d)=>s.rows[1][net?'portId':'assetId']=net?d.portId:d.assetId.toUpperCase(),'设备不符'],
  [(s,d)=>s.rows[1][net?'interfaceId':'majorMinor']=net?d.interfaceId:d.majorMinor,'设备不符'],
  [(s,d)=>s.rows[1][net?'hostId':'kernelName']=net?d.hostId:d.kernelName,'设备不符'],
  [(s,d)=>s.rows=[],'缺少记录'],[(s,d)=>d.hostId='H1','设备不符'],
  [(s,d,w)=>w[0].average=0,'汇总不符']
 ]){
  const fault=deviceMismatch('多租户共享核对',kind,edit),before=JSON.stringify(fault);
  cases=[fault];const rows=devices(), affected=rows.filter(r=>r[3]===kind);
  assert(affected.some(r=>r[10]===why),kind+' '+edit.toString()+' '+JSON.stringify(affected[0]));
  assert(affected.every(r=>r[4]==='—'&&r[8]==='—'&&r[9]==='—'&&r[11].includes('T1、T2、T3、T4')));
  assert.equal(rows.filter(r=>r[3]!==kind&&r[10]==='下界满足').length,20);
  assert.equal(JSON.stringify(fault),before);
 }
}
cases=[validDevices];
assert(devices().every(r=>r[11].includes('失效机影响租户 T1、T2、T3、T4')));
assert.match(devices().find(r=>r[7]==='IOPS')[11],/synthetic-disk-H2-0.*synthetic-disk-H2-1/);
assert.match(devices().find(r=>r[7]==='TX Gbps')[11],/PORT-1/);
const originalDuplicates=[
 {...deviceTrial(n=>n.push(structuredClone(n[0]))),id:'网卡原件重复'},
 {...deviceTrial((_,s)=>s.push(structuredClone(s[0]))),id:'整盘原件重复'}
];
for(const [i,trial] of originalDuplicates.entries()){
 cases=[trial];
 const issues=devices().filter(r=>r[3]===(i?'整盘':'网卡'));
 assert.equal(issues.length,1);assert.equal(issues[0][2],'H2');
 assert.equal(issues[0][10],'设备不符');
 assert.match(issues[0][11],i?/synthetic-disk-H2-0 第 1、11 条记录重复/:/IF-1 第 1、6 条记录重复/);
}
cases=[deviceTrial(n=>n[1]=structuredClone(n[0]))];
assert(devices().some(r=>r[2]==='H2'&&r[10]==='设备不符'));
assert(devices().some(r=>r[2]==='H3'&&r[10]==='缺少记录'));
const {checkedIntervalSum}=ctx.GoldenDBCnRecoveryAudit;
assert.equal(checkedIntervalSum([[{n:'1',d:'10'},0.1],[{n:'1',d:'5'},0.2]],0.3),0.3);
assert.equal(checkedIntervalSum([[{n:'1000000000000000001',d:'1000000000000000000'},1]],1),null);
cases=[validDevices];
console.log('PASS R57 physical device identity, exact totals, missing samples, aliases and four-tenant attribution');
console.log('PASS R53 complete device grid, per-kind withdrawal, net disk and affected tenants');
for(const [edit,kind,why] of [
 [(n)=>n.pop(),'网卡','缺少记录'],
 [(_,s)=>s.pop(),'整盘','缺少记录'],
 [(n)=>n[0].samples[1].tSeconds++,'网卡','区间不符'],
 [(_,s)=>s[0].samples[1].tSeconds++,'整盘','区间不符'],
 [(n)=>n[0].rxLimitGbps=0.24,'网卡','超过阈值'],
 [(_,s)=>s[0].limitIops=39,'整盘','超过阈值'],
 [(n)=>{n[0].txLimitGbps=10;for(const v of n[0].samples)v.txBytes=String(BigInt(v.tSeconds)*375000000n);},'网卡','汇总不符'],
 [(_,s)=>{s[0].limitIops=1000;for(const v of s[0].samples)v.readCompleted=String(BigInt(v.tSeconds)*600n);},'整盘','汇总不符'],
 [(n)=>n[0].samples[1].txBytes='1','网卡','计数异常']
]){
 cases=[deviceTrial(edit)];
 const child=cases[0].resourceReport[kind==='网卡'?'networkReport':'storageReport'];
 assert.equal(child.hostWindows.length,0);
 const rows=devices().filter(r=>r[3]===kind);
 const issue=rows.find(r=>r[10]===why);
 assert(issue,JSON.stringify(rows.slice(0,2)));
 assert.match(issue[2],/^H[2-6]$/);
 assert.match(issue[11],/规划净盘.*T1、T2、T3、T4/);
 if(why!=='缺少记录')assert(Number.isFinite(issue[5])&&issue[6]>issue[5],JSON.stringify(issue));
 if(['超过阈值','汇总不符'].includes(why))assert.notEqual(issue[7],'—');
 assert(rows.every(r=>r[8]==='—'&&r[9]==='—'));
}
cases=[];assert.equal(devices().length,0);
const blocked=ctx.getCnDeviceRows({cases,deviceIssues:[{path:'$.cnEnvelope.case F1',code:'storage-host-lower-bound',message:'主机 H4 汇总异常'}]}, {hosts:[]},{checks:[]});
assert.equal(blocked[0][10],'汇总不符');assert.equal(blocked[0][8],'—');assert.match(blocked[0][11],/F1.*H4/);
cases=[trial];assert(devices().every(r=>r[8]==='—'));
cases=[validDevices,{...missing,id:'F-SECOND'}];
assert.equal(devices().filter(r=>r[10]==='下界满足').length,40);
assert.match(ctx.renderCnHostLossReview(measuredPlan),/CN设备核对/);
console.log('PASS T11 aligned per-host TX, RX, disk IOPS and throughput, missing devices, shifted intervals, thresholds and withdrawal');

// Use the production projection and actual Excel serializer, with matched and missing inputs.
async function sharedLinkWorkbook(){
 const api=require('../cn-shared-link-observations.js'),{makeInput}=require('./cn-shared-link-fixture.cjs');
 const cable={id:'CABLE-X',aPortId:'端口A',bPortId:'端口B'};
 const run={id:'RUN',start:'2026-11-07T00:00:00.000Z',end:'2026-11-07T00:00:02.000Z'};
 const c={id:'F-READY',scenario:'host-loss',resourceObservations:{run,evidenceIds:['cap']},
  networkMapping:{run,evidenceIds:['net'],binding:{}},jointServices:{run}};
 const material={design:{id:'S',targetVersion:'synthetic'},
  evidence:[{id:'net',category:'network',result:'pass'},{id:'cap',category:'capacity',result:'pass'}],
  connectivity:{routing:{physical:{cables:[cable],ports:[{id:'端口A'},{id:'端口B'}]}}}};
 const parent={declarationsMatched:true,networkMappingReport:{declarationsMatched:true,
  uses:[{id:'U1',pathId:'<路径甲>'},{id:'U2',pathId:'路径乙'}],
  sharedLinks:[{cableId:cable.id,fromPortId:cable.aPortId,toPortId:cable.bPortId,useIds:['U1','U2']}]}};
 c.sharedLinkObservations=makeInput(c,cable);
 c.sharedLinkObservations.binding=api.binding(c,material);
 const wrap=(id,sharedLinkReport)=>({id,resourceReport:{sharedLinkReport}});
 const ready=wrap(c.id,api.audit(c,material,parent));
 const missingCase={...c,id:'F-MISSING',sharedLinkObservations:undefined};
 const missing=wrap(missingCase.id,api.audit(missingCase,material,parent));
 const previous=cases; cases=[ready,missing];
 const rows=ctx.sharedLinkObservationRows({});
 assert.equal(rows.length,5);
 assert.deepEqual(Array.from(rows[0].slice(4,9)),[1000,0.4,0.384,40,40]);
 assert.deepEqual(Array.from(rows[1].slice(4,9)),[1000,0.2,0.192,20,30]);
 assert.equal(rows[0][10],'<路径甲>、路径乙');
 assert.equal(rows[1][10],'');
 assert(rows.slice(2).every(x=>x.slice(4,9).every(y=>y==='')));
 assert.match(rows[4][9],/CABLE-X.*缺少本次共享线缆双端采集/);
 const html=ctx.renderSharedLinkObservations(ready)+ctx.renderSharedLinkObservations(missing);
 assert.match(html,/TX 0.4 Gbps \/ 对端 RX 0.384 Gbps/);
 assert.match(html,/&lt;路径甲&gt;、路径乙/);
 assert.match(html,/F-MISSING.*未评估/);
 assert(!html.includes('<路径甲>'));
 const sheetDef=section(app,'name: "共享链路区间计数"','})] : []),');
 const sheet=vm.runInNewContext('buildExcelTableSheet({'+sheetDef+'})',{
  buildExcelTableSheet:ctx.buildExcelTableSheet,sharedLinkObservationRows:ctx.sharedLinkObservationRows,data:{}});
 cases=previous;
 const bytes=new Uint8Array(await ctx.createExcelWorkbook([sheet]).arrayBuffer());
 const xml=new TextDecoder().decode(zip.read(bytes,'workbook').get('xl/worksheets/sheet1.xml'));
 for(const value of ['<v>0.384</v>','<v>0.192</v>','F-MISSING','路径 ID','&lt;路径甲&gt;'])assert(xml.includes(value),value);
 save('cn-shared-link.xlsx',bytes);save('cn-shared-link.html',html);
 console.log('PASS T11 shared link projections, separate TX/peer RX, missing evidence and physical direction identity');
}

async function shortPeakWorkbook(){
 const queue=require('../cn-shared-queue-observations.js'),peak=require('../cn-short-peak-observations.js');
 const run={id:'RUN',start:'2026-11-08T00:00:00.001Z',end:'2026-11-08T00:00:00.041Z'};
 const c={id:'F-SHORT',scenario:'host-loss',resourceObservations:{run,evidenceIds:['cap']},
  networkMapping:{evidenceIds:['net']}};
 const material={design:{targetVersion:'synthetic'},evidence:[
  {id:'net',category:'network',result:'pass'},{id:'cap',category:'capacity',result:'pass'}]};
 c.sharedLinkObservations=require('./cn-shared-link-fixture.cjs').makeInput(c,{id:'wire',aPortId:'a',bPortId:'b'});
 c.sharedQueueObservations=require('./cn-shared-queue-fixture.cjs').makeInput(c);
 c.sharedQueueObservations.binding=queue.binding(c,material);
 c.shortPeakObservations=require('./cn-short-peak-fixture.cjs').makeInput(c);
 c.shortPeakObservations.binding=peak.binding(c,material);
 const parent={sharedLinkReport:{countersMatched:true}};
 parent.sharedQueueReport=queue.audit(c,material,parent);
 assert(parent.sharedQueueReport.declarationsMatched);
 const good=peak.audit(c,material,parent);
 const gap=structuredClone(c);
 gap.id='F-GAP';
 gap.shortPeakObservations.windows[0].samples[1]={boundaryUs:5000,state:'missing',reason:'未收到快照'};
 gap.shortPeakObservations.binding=peak.binding(gap,material);
 const gapReport=peak.audit(gap,material,parent);
 const wrap=(id,shortPeakReport)=>({id,resourceReport:{shortPeakReport}});
 const previous=cases; cases=[wrap(c.id,good),wrap(gap.id,gapReport)];
 const rows=ctx.shortPeakObservationRows({});
 assert.equal(rows.length,9);
 assert.deepEqual(Array.from(rows.slice(0,4),r=>[r[4],r[6],r[7],r[8],r[10],r[11]]),[
  [.6,'','','','',''],['','','','','3',''],['','be','4096','16384','','1'],['','priority','8192','','','2']]);
 assert.equal(rows[4][4],'');
 assert.equal(rows[6][11],'1');
 assert.match(rows[8][9],/未收到快照/);
 const html=cases.map(ctx.renderShortPeakObservations).join('');
 assert.match(html,/发送端 TX 丢弃 3 包/);
 assert.match(html,/出口队列丢弃 1 包/);
 assert.match(html,/故障|同窗不代表因果/);
 const sheetDef=section(app,'name: "短区间与设备高水位"','})] : []),');
 const sheet=vm.runInNewContext('buildExcelTableSheet({'+sheetDef+'})',{
  buildExcelTableSheet:ctx.buildExcelTableSheet,shortPeakObservationRows:ctx.shortPeakObservationRows,data:{}});
 cases=previous;
 const bytes=new Uint8Array(await ctx.createExcelWorkbook([sheet]).arrayBuffer());
 const xml=new TextDecoder().decode(zip.read(bytes,'workbook').get('xl/worksheets/sheet1.xml'));
 for(const value of ['<v>0.6</v>','16384','F-GAP','原区间出口队列丢弃','未收到快照'])assert(xml.includes(value),value);
 save('cn-short-peak.xlsx',bytes);save('cn-short-peak.html',html);
 console.log('PASS T11 short mean, same-window port/queue discard, hardware watermark and independent missing evidence');
}

async function alignedWorkbook(){
 const {withQueue,aligned}=require('./cn-window-fixture.cjs');
 const {c,material,context,parent,joint}=withQueue();
 const audit=require('../cn-bottleneck-review.js'),control=require('../cn-controlled-comparison.js');
 const fixture=require('./cn-controlled-comparison-fixture.cjs');
 c.jointServices.sources=[{streamId:'s1'},{streamId:'s2'}];
 c.bottleneckReview.run.start='2026-10-02T01:00:00Z';
 c.bottleneckReview.run.end='2026-10-02T01:00:02Z';
 c.sharedQueueObservations.run=structuredClone(c.bottleneckReview.run);
 const queue=require('../cn-shared-queue-observations.js');
 c.sharedQueueObservations.binding=queue.binding(c,material);
 parent.sharedQueueReport=queue.audit(c,material,parent);
 fixture.addComparisonEvidence(material);
 c.bottleneckReview.binding=audit.binding(c,material);
 parent.bottleneckReport=audit.audit(c,context,material,parent,joint);
 c.controlledComparison=fixture.makeInput(c,parent.bottleneckReport.rows[0]);
 c.controlledComparison.binding=control.binding(c,material);
 parent.controlledComparisonReport=control.audit(c,material,parent);
 assert(parent.controlledComparisonReport.repeatableDeclared,JSON.stringify(parent.controlledComparisonReport.issues));
 const previous=cases;
 cases=[{id:c.id,resourceReport:parent},
   {id:'partial',resourceReport:{bottleneckReport:aligned(a=>a.queues.shift(),(p,c)=>c.id='partial')}},
   {id:'shifted',resourceReport:{bottleneckReport:aligned(undefined,(p,c)=>{
     c.id='shifted';p.replicationBacklogReport.rows[0].metrics.observations[0].sampledAtMs=100;
   })}}];
 const rows=ctx.bottleneckObservationRows({});
 assert(rows.every(r=>r.length===17));
 assert.equal(rows[0][14],'6');assert.equal(rows[1][14],'3');
 assert.match(rows[0][16],/A\/B\/A 2\/2/);
 assert(rows.slice(1).every(r=>r[16]===''));
 assert.match(rows[2][15],/be 待补.*priority 4 包/);
 assert.match(rows.at(-1)[12],/0–1000 ms.*误差超出/);
 const html=cases.map(ctx.renderBottleneckReview).join('')+ctx.renderControlledComparison(cases[0]);
 assert.match(html,/总积压变化 80 至 120 B/);
 assert.match(html,/对照对象与原区间.*path-use.*0–1000 ms/);
 const tables=['多资源同窗核对','受控对照证据'].map(name=>{
   const sheetDef=section(app,'name: "'+name+'"','})] : []),');
   return vm.runInNewContext('buildExcelTableSheet({'+sheetDef+'})',{
    buildExcelTableSheet:ctx.buildExcelTableSheet,bottleneckObservationRows:ctx.bottleneckObservationRows,
    controlledComparisonRows:ctx.controlledComparisonRows,data:{}});
 });
 for(const table of tables)assert(table.rows.every(row=>row.length===table.rows[1].length));
 const bytes=new Uint8Array(await ctx.createExcelWorkbook(tables).arrayBuffer());
 const archive=zip.read(bytes,'workbook');
 const xml=i=>new TextDecoder().decode(archive.get('xl/worksheets/sheet'+i+'.xml'));
 assert.match(xml(1),/be 待补/);assert.match(xml(2),/path-use.*0–1000 ms/);
 save('cn-aligned.xlsx',bytes);save('cn-aligned.html',html);
 cases=previous;
 console.log('PASS T11 aligned DN, storage, queues and independent A/B/A workbook');
}

// Two DN groups on the same host pair reference one physical direction and one local disk.
async function physicalWorkbook(){
 const audit=require('../cn-bottleneck-review.js');
 const {withQueue}=require('./cn-window-fixture.cjs');
 function makeScenario(id,edit){
  const {c,material,context,parent,joint}=withQueue((a,b,s)=>{s.id=id;edit?.(a);});
  function duplicate(list,changes){list.push({...structuredClone(list[0]),...changes});}
  const peer={group:'g2',replicaInstanceId:'R2'};
  const service={group:'g2',instanceId:'S2'};
  duplicate(c.bottleneckReview.scopes,{...peer,pathUseId:'another'});
  duplicate(c.replicationBacklog.members,peer);
  duplicate(parent.replicationBacklogReport.rows,{...peer,referenceInstanceId:'S2'});
  duplicate(parent.replicaReport.rows,peer);
  duplicate(c.networkMapping.uses,{id:'another'});
  duplicate(parent.networkMappingReport.uses,{id:'another'});
  duplicate(c.resourceObservations.metrics,{targetId:'S2'});
  for(const list of [c.dependencyServices,c.jointServices.services,joint.rows])duplicate(list,service);
  context.components.push(...context.components.map(x=>({...x,id:x.id+'2',tenantId:'T2',group:'g2'})));
  context.snapshot.tenantPlans.push({tenantId:'T2',name:'同名租户'});
  if(id==='冲突演示') context.components[3].tenantId='T1';
  c.bottleneckReview.binding=audit.binding(c,material);
  parent.bottleneckReport=audit.audit(c,context,material,parent,joint);
  assert.equal(parent.bottleneckReport.declarationsMatched,true,JSON.stringify(parent.bottleneckReport.issues));
  return {id:c.id,resourceReport:parent};
 }
 const previous=cases;
 const normal=makeScenario('双组共享');
 const missing=makeScenario('漏采队列',a=>a.queues.shift());
 const conflict=makeScenario('冲突演示');
 conflict.resourceReport.bottleneckReport.rows[2].signals[1].value=99;
 cases=[normal,missing,conflict];
 const rows=ctx.cnPhysicalTable(cases).dataRows;
 assert.equal(rows.length,24);
 assert(rows.every(r=>r[8]===2&&r[9]===2));
 assert.deepEqual(Array.from(rows.slice(0,4),r=>[r[3],r[11],r[13]]),[
  ['线缆方向',40,'6'],['本地整盘',40,''],['出口队列','2','4096'],['出口队列','4','8192']]);
 assert.equal(rows[10][14],'采集待补');assert.equal(rows[10][11],'');
 assert.equal(rows[17][11],'');assert.match(rows[17][14],/冲突/);
 assert.equal(rows[21][11],40);
 const html=cases.map(ctx.renderBottleneckReview).join('');
 assert.match(html,/4 个资源对象 · 2 个关联副本/);
 assert.match(html,/冲突 1 条/);assert.match(html,/待补 2 条/);
 const def=section(app,'name: "多资源同窗核对"','})] : []),');
 const detail=vm.runInNewContext('buildExcelTableSheet({'+def+'})',{
   buildExcelTableSheet:ctx.buildExcelTableSheet,bottleneckObservationRows:ctx.bottleneckObservationRows,data:{}});
 assert.equal(detail.rows.length,14);
 const tables=[...ctx.cnPhysicalSheets({}),detail];
 assert.equal(tables[1].name,'资源关联明细');
 assert.equal(tables[1].rows.length,50);
 assert.equal(tables[1].rows[2][14],2);
 assert.equal(tables[1].rows[34][14],'');
 assert.match(tables[1].rows[35][15],/待核/);
 const bytes=new Uint8Array(await ctx.createExcelWorkbook(tables).arrayBuffer());
 const archive=zip.read(bytes,'workbook');
 assert.match(new TextDecoder().decode(archive.get('xl/workbook.xml')),/共享资源去重/);
 save('cn-physical.xlsx',bytes);save('cn-physical.html',html);
 save('cn-physical.json',JSON.stringify({cases},null,2));
 const partial=structuredClone(normal);
 partial.id='采样区间不全';
 const report=partial.resourceReport.bottleneckReport;
 report.declarationsMatched=false;
 report.issues.push({severity:'unknown',code:'bottleneck-clock',message:'时钟误差超限，部分区间未纳入'});
 report.rows=report.rows.filter(r=>r.startMs===report.rows[0].startMs);
 cases=[partial];
 const partialSheets=ctx.cnPhysicalSheets({});
 assert(partialSheets[0].rows.slice(2).every(row=>row[14]==='同窗覆盖待核'));
 assert(partialSheets[1].rows.slice(2).every(row=>row[14]===''));
 const page=ctx.renderCnPhysicalWindows(partial);
 assert.match(page,/同窗覆盖待核/);assert.match(page,/租户数待核/);
 const partialBook=new Uint8Array(await ctx.createExcelWorkbook(partialSheets).arrayBuffer());
 const parts=zip.read(partialBook,'workbook');
 assert.match(new TextDecoder().decode(parts.get('xl/worksheets/sheet1.xml')),/同窗覆盖待核/);
 save('cn-partial.xlsx',partialBook);save('cn-partial.html',page);
 // Combine the checked five-survivor trial and synthetic four-tenant physical readings.
 function sampled(id,edit=()=>{}){
  const t=structuredClone(trial);t.id=id;
  const resource=t.resourceReport,report=resource.bottleneckReport=structuredClone(normal.resourceReport.bottleneckReport);
  const {id:runId,start,end}=resource.hostWindowRun;
  report.run={id:runId,start,end};
  const source=report.rows.slice(0,2);
  report.rows=[];
  for(let i=1;i<=4;i++)for(const row of source)report.rows.push({...structuredClone(row),
   startMs:row.startMs*300,endMs:row.endMs*300,group:'G'+i,owner:{tenantId:'T'+i},
   serviceInstanceId:'S'+i,replicaInstanceId:'R'+i,pathUseId:'P'+i});
  edit(report,resource);
  return t;
 }
 const offset=r=>{if(r.startMs===0)r.endMs++;else r.startMs++;};
 const samples=[sampled('同窗'),sampled('第四租户错位',r=>r.rows.slice(-2).forEach(offset)),
  sampled('整体错位',r=>r.rows.forEach(offset)),sampled('漏掉一个副本区间',r=>r.rows.pop()),
  sampled('运行不同',r=>r.run.id='different'),sampled('幸存主机缺失',(_,a)=>a.rows=a.rows.filter(m=>m.targetId!=='H6')),
  sampled('主机分段不一致',(_,a)=>{const rows=a.rows.find(m=>m.metric==='networkRxGbps').intervals;
   rows[0][1]=rows[1][0]=240;})];
 const changedLinks=[];
 for(const [id,edit,why] of [['第四租户归属变化',r=>r.owner.tenantId='T1',/租户归属/],
  ['第四租户路径变化',r=>r.pathId='changed',/物理路径/],['第四租户路径缺失',r=>delete r.pathId,/物理路径/]]){
  const fault=sampled(id,r=>edit(r.rows.at(-1)));
  changedLinks.push(fault);
  const result=ctx.cnPhysicalWindows(fault);
  assert.equal(result.pending,8);
  assert(result.rows.every(r=>why.test(r[14])&&r[14].includes('P4')));
  assert(result.associations.every(a=>a.every(r=>r[6]===''&&why.test(r[7]))));
 }
 const before=JSON.stringify(samples);
 const aligned=ctx.cnPhysicalWindows(samples[0]);
 assert.equal(aligned.rows.length,8);
 assert(aligned.rows.every(r=>r[8]===4&&r[9]===4&&r[14]==='已核对'));
 assert(aligned.associations.every(a=>a.length===4&&a[0][6]===4));
 assert.deepEqual(Array.from(aligned.rows.filter(r=>r[3]==='线缆方向'),r=>r[13]),['6','3']);
 for(const [i,reason] of [/重叠/,/主机区间/,/关联缺段/,/运行/,/缺失/,/主机区间/].entries()){
  const fault=samples[i+1], projection=ctx.cnPhysicalWindows(fault);
  assert(projection.rows.every(r=>reason.test(r[14])),JSON.stringify(projection.rows[0]));
  assert.equal(projection.pending,projection.rows.length);
  assert(projection.associations.every(a=>a.every(r=>r[6]===''&&reason.test(r[7]))));
  assert.match(ctx.renderCnPhysicalWindows(fault),/租户数待核/);
 }
 assert.equal(before,JSON.stringify(samples));
 // Several tenants may reference one physical path. Replays must not multiply resources or associations.
 const shared=sampled('四租户共用一路径',r=>{
  r.rows.forEach(x=>x.pathUseId='common');
  r.rows.push(...structuredClone(r.rows).reverse());
 });
 const sharedView=ctx.cnPhysicalWindows(shared);
 assert.equal(sharedView.rows.length,8);
 assert(sharedView.rows.every(r=>r[8]===4&&r[9]===1&&r[14]==='已核对'));
 assert(sharedView.associations.every(a=>a.length===4&&a.every(r=>r[6]===4)));
 const different=structuredClone(shared);
 different.id='同一引用指向两条路径';
 for(const r of different.resourceReport.bottleneckReport.rows)if(r.group==='G4')r.pathId='elsewhere';
 const clash=ctx.cnPhysicalWindows(different);
 assert(clash.rows.every(r=>r[9]===1&&r[14].includes('物理路径待核')));
 assert(clash.associations.every(a=>a.every(r=>r[6]==='')));
 const inconsistent=sampled('同一副本跨路径归属冲突',r=>{
  r.rows.push(...structuredClone(r.rows.slice(-2)).map(row=>({...row,pathUseId:'other',owner:{tenantId:'T1'}})));
 });
 const ambiguous=ctx.cnPhysicalWindows(inconsistent);
 assert(ambiguous.rows.every(r=>r[8]===4&&r[9]===5&&r[14].includes('租户归属待核')));
 assert(ambiguous.associations.every(a=>a.length===5&&a.every(r=>r[6]==='')));
 cases=[...samples,...changedLinks,shared,different,inconsistent];
 const matrix=ctx.cnPhysicalTable(cases);
 const sampleBook=new Uint8Array(await ctx.createExcelWorkbook(ctx.cnPhysicalSheets({})).arrayBuffer());
 save('cn-host-grid.xlsx',sampleBook);
 save('cn-host-grid.json',JSON.stringify({cases,rows:matrix.dataRows,links:matrix.associationRows},null,2));
 audit.withdraw(normal.resourceReport.bottleneckReport,'上游撤销');
 assert.equal(ctx.cnPhysicalTable([normal]),null);
 cases=previous;
 console.log('PASS T11 two DN groups, deduplicated resources, missing queue, divergent readings and withdrawal');
}

async function locatorWorkbook(){
 const original=cases;
 cases=[validDevices,gap,changedDevice('整盘峰值不符',rows=>rows[0].peak++,'整盘'),
  {...deviceTrial(n=>n[0].rxLimitGbps=0.24),id:'网卡超阈值'},
  {...deviceTrial((_,s)=>s[0].samples[1].tSeconds++),id:'整盘边界错位'},
  deviceMismatch('网卡按租户重复计数','网卡',inflated),deviceMismatch('整盘读数翻倍','整盘',doubled),
  deviceMismatch('整盘重复引用','整盘',repeated),deviceMismatch('网卡缺段','网卡',lostSample),...originalDuplicates];
 const review=evidence();
 const tables=review.tables.map(t=>ctx.buildExcelTableSheet(t));
 save('cn-locator.xlsx',new Uint8Array(await ctx.createExcelWorkbook(tables).arrayBuffer()));
 save('cn-locator.json',JSON.stringify(review));
 cases=original;
}
async function workbook(){
 const result=evidence();
 const tables=result.tables.map(t=>ctx.buildExcelTableSheet(t));
 const bytes=new Uint8Array(await ctx.createExcelWorkbook(tables).arrayBuffer());
 const archive=zip.read(bytes,'workbook'),readXml=name=>new TextDecoder().decode(archive.get(name));
 const titles=readXml('xl/workbook.xml');
 tables.forEach((s,i)=>{
  assert(titles.includes(s.name));const xml=readXml('xl/worksheets/sheet'+(i+1)+'.xml');
  assert.equal((xml.match(/<row /g)||[]).length,s.rows.length);
  assert(!/NaN|undefined|Infinity/.test(xml));
 });
 const first=readXml('xl/worksheets/sheet1.xml');
 assert.match(first,/&lt;示例&gt;/);assert.match(first,/<v>2500<\/v>/);
 assert.match(readXml('xl/worksheets/sheet3.xml'),/500 \/ 1000/);
 assert.match(readXml('xl/worksheets/sheet4.xml'),/IOPS.*缺失/);
 assert.match(readXml('xl/worksheets/sheet5.xml'),/TX Gbps.*<v>0.5<\/v>.*下界满足/);
 const windows=readXml('xl/worksheets/sheet6.xml');
 assert.match(windows,/fault-run.*T1、T2、T3、T4/);
 assert.equal(result.tables[5].dataRows.length,10);
 assert(!windows.includes('F-SECOND'));
 save('cn-host-loss.xlsx',bytes);save('summary.json',JSON.stringify({fixed:sample,summary:result.summary,obs:result.obsNote,first:result.tables.map(t=>t.dataRows[0])},null,2));
 console.log('PASS T11 workbook archive, six projections, row counts, XML escaping and values');
}
sharedLinkWorkbook().then(shortPeakWorkbook).then(alignedWorkbook).then(physicalWorkbook).then(locatorWorkbook).then(workbook).catch(e=>{console.error(e);process.exitCode=1;});
