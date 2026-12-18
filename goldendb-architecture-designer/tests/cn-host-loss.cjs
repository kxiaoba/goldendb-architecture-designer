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
 section(app,'function excelColumnName(','// A read-only delivery view:');
let cases=[];
const ctx={getFailoverReview:()=>({cases}),TextEncoder,Blob,Uint8Array,DataView,excelStyles:{default:0,title:1,header:2,body:3}};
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
const measured=review(plan).tables[2].dataRows;
assert.equal(measured.length,3);
const cuts=review(plan).tables[0].dataRows;
assert(cuts.every(r=>r[14]===(r[1]==='H1'?'有匹配记录':'未评估')));
assert.match(review(plan).tables[1].dataRows[0][9],/有匹配记录/);
assert.deepEqual([...measured[0]],['F-HOST','H1','H2','60 / 80','32 / 16','500 / 1000','50 / 100','2 / 5','2 / 5','3 / 6']);
for(const mutate of [c=>c.scenario='site-loss',c=>c.unavailableHostIds=['H1','H2'],c=>c.unavailableHostIds=['X'],
 c=>c.cnMatched=false,c=>c.resourceReport.declarationsMatched=false]){
 cases=[structuredClone(trial)];mutate(cases[0]);
 assert.equal(review(plan).tables[2].dataRows.length,0);
}
cases=[structuredClone(trial)];cases[0].resourceReport.rows[0].matched=false;
assert(!review(plan).tables[2].dataRows.some(r=>r[2]==='H2'));
cases=[structuredClone(trial)];
cases[0].resourceReport.rows.find(m=>m.targetId==='H2'&&m.metric==='memoryAvailableGiB').observed=1;
assert(!review(plan).tables[2].dataRows.some(r=>r[2]==='H2'));
cases=[trial];
console.log('PASS T11 surviving hosts only, matched same-run IOPS and independent TX/RX, stale and unrelated cases withheld');

async function workbook(){
 const result=review(plan);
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
 save('cn-host-loss.xlsx',bytes);save('summary.json',JSON.stringify({fixed:sample,summary:result.summary,obs:result.obsNote,first:result.tables.map(t=>t.dataRows[0])},null,2));
 console.log('PASS T11 workbook archive, three projections, row counts, XML escaping and values');
}
workbook().catch(e=>{console.error(e);process.exitCode=1;});
