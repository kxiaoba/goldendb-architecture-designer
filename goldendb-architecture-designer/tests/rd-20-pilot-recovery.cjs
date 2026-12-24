'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const vm=require('node:vm');
const api=require('../project-release-review.js');
const recover=require('../business-recovery-evidence.js');
const wizard=require('../planning-wizard.js');
const now='2026-12-01T14:00:00Z';
const enc=x=>new TextEncoder().encode(typeof x==='string'?x:JSON.stringify(x));
const sha=x=>createHash('sha256').update(x).digest('hex');
const at=(s)=>new Date(Date.parse('2026-12-01T10:00:00Z')+s*1000).toISOString();
const mode='local2az',scope='new',physical='physical-v6-rowstore';
const method={...recover.methodTemplate(),probeId:'app-rw',intervalSeconds:30,steadyWindows:2,minRequests:100,minGoodPerSecond:3,maxP99Ms:200,maxErrorsPermille:10,confirmationWindowSeconds:300};
const fixture=()=>{
 const criteria=api.criteriaTemplate(mode,scope,true);
 Object.assign(criteria,{changeId:'TEST-20',approvalRecord:'TEST-APPROVAL',approvalSha256:sha(enc('approved-targets')),requireSameCenterDnRebuild:true});
 Object.assign(criteria.pilot,{deployment:physical,buildSupportRef:'test only',buildSupportSha256:sha(enc('vendor-support'))});
 for(const row of criteria.targets)Object.assign(row,{rpoTargetSeconds:0,rtoTargetSeconds:120,method:{...method}});
 const ids=['A1','B1'];
 const components=ids.flatMap((hostId,i)=>[{id:'dn'+i,hostId,zone:String(i),group:'t1-g1',tenantId:'t1',type:'DN',role:i?'S1':'M'},
  {id:'gtm'+i,hostId,zone:String(i),group:'t1-gtm',tenantId:'t1',type:'GTM',role:i?'S1':'M'}]);
 return {criteria,scope,hosts:ids.map(id=>({id,spec:{cores:16}})),context:{entry:'business',structuralStatus:'passed',components,
  hostZones:ids.map((id,i)=>({id,zone:String(i)})),demands:ids.map(id=>({id,complete:true})),
  performanceInstances:components.map(x=>({instanceId:x.id,known:true})),
  snapshot:{environment:'production',mode,product:{productId:'goldendb-v6',targetVersion:'6.2.1-test'},tenantPlans:[{isDistributed:true}]}},
  production:{status:'待独立核验',materialsComplete:true},rebuild:{gaps:0,unknown:0},
  material:{infrastructure:{hosts:ids.map(id=>({id}))},topology:{hosts:ids.map((id,i)=>({id,physicalId:'asset-'+id,azId:'az'+i,rackId:'r'+i})),
   azs:ids.map((_,i)=>({id:'az'+i,dcId:'dc'+i})),dcs:ids.map((_,i)=>({id:'dc'+i,region:'city'})),
   racks:ids.map((_,i)=>({id:'r'+i,powerDomain:'p'+i,networkDomain:'n'+i}))}}};
};
function scenario(f,id,slow=false){
 const x=recover.template(f,id);
 Object.assign(x,{runId:'run-'+id,probeId:method.probeId,faultAt:at(0),endedAt:at(180),
  clockSource:'UTC controller log',appSource:'application journal',gtmSource:'GTM trace',dnSource:'DN trace',confirmationStart:at(-300),confirmationCount:2});
 for(let j=0;j<6;j++)x.probeWindows.push({startAt:at(j*30),endAt:at((j+1)*30),attempts:120,successes:slow&&j<4?0:120,p99Ms:slow&&j<4?null:100});
 for(const key of ['x','y']){
  const a={requestId:key,idempotencyKey:'idem-'+key,gtid:'gtid-'+key,gtmGroup:'t1-gtm'};
  x.confirmed.push({...a,dnGroups:['t1-g1'],confirmedAt:at(-1)});
  x.observed.push({...a,checkedAt:at(180),app:'committed',gtm:'committed',dnResults:[{groupId:'t1-g1',result:'committed'}],effectCount:1});
 }
 return x;
}
function fill(f,modify=()=>{}, benchModify=()=>{}){
 const input=api.template(f),files=[];
 for(const m of input.measurements)m.runId='run-'+m.id;
 const bench=recover.benchmarkTemplate(f);
 Object.assign(bench,{runId:'baseline-20',benchRevision:'0.0-test',driverBuild:'fixture',configSha256:'1'.repeat(64),datasetSeed:7,terminals:2,rawBundleSha256:sha(enc('raw-bench'))});
 for(const w of bench.workloads)Object.assign(w,{workload:'smallbank',seconds:60,successes:600,errors:0,p99Ms:20});
 benchModify(bench);
 for(const row of input.records){
  const evidence=input.measurements.some(m=>m.id===row.id)?scenario(f,row.id):null;
  if(evidence&&row.id==='host-loss')modify(evidence);
  const data=enc(evidence??({'recovery-targets':'approved-targets','build-support':'vendor-support','synthetic-benchmark':bench,'synthetic-benchmark-raw':'raw-bench'}[row.id]??row.id));
  Object.assign(row,{fileName:row.id+(evidence?'.json':'.dat'),sha256:sha(data),source:'TEST fixture',owner:'TEST QA',
   observedAt:'2026-12-01T12:00:00Z',validUntil:'2026-12-02T00:00:00Z'});
  files.push({name:row.fileName,bytes:data});
 }
 return {input,files};
}
function attachRegisters(e){
 e.schema='goldendb-business-recovery-v2';
 e.applicationRegister={sourceRef:'approved application query',runId:e.runId,startAt:e.confirmationStart,endAt:e.faultAt,count:2,
  rows:e.confirmed.map(({requestId,idempotencyKey,confirmedAt})=>({requestId,idempotencyKey,confirmedAt,tenantId:'t1'}))};
 e.participantRegister={sourceRef:'transaction coordinator log',runId:e.runId,
  rows:e.confirmed.map(({requestId,gtid,gtmGroup,dnGroups})=>({requestId,gtid,gtmGroup,dnGroups:[...dnGroups],tenantId:'t1'}))};
}
function attachPostings(e){
 attachRegisters(e);
 e.schema='goldendb-business-recovery-v3';
 e.postingRegister={sourceRef:'synthetic posting ledger query',runId:e.runId,rows:e.observed.map(x=>({
  requestId:x.requestId,idempotencyKey:x.idempotencyKey,checkedAt:x.checkedAt,postingIds:['entry-'+x.requestId],reversedPostingIds:[]
 }))};
}
async function testWindowBoundaries(checked){
 const fail=(e,n)=>e.probeWindows.slice(0,n).forEach(w=>Object.assign(w,{successes:0,p99Ms:null}));
 const exact=await checked(e=>fail(e,2),'资料齐备，待独立签审');
 assert.deepEqual(exact.measurements[0].rto,[120,120]);
 const atLimit=exact.measurements[0].probeProgress;
 assert.deepEqual(atLimit.firstQualified,{from:3,to:4});
 assert.equal(atLimit.lastFailure.window,2);
 assert.match(api.measurementText(exact.measurements[0]),/第 3–4 窗.*RTO 120/);
 const reset=await checked(e=>{
  Object.assign(e.probeWindows[1],{attempts:100,successes:98,p99Ms:201});
  e.probeWindows[4].p99Ms=300;
 },'资料齐备，待独立签审');
 const progress=reset.measurements[0].probeProgress;
 assert.deepEqual(progress.lastFailure,{window:2,reasons:['错误率超限','P99 超限']});
 assert.deepEqual(progress.firstQualified,{from:3,to:4});
 assert.equal(progress.checked,6);
 const boundary=await checked(e=>{
  for(const v of e.probeWindows)Object.assign(v,{attempts:100,successes:99,p99Ms:200});
 },'资料齐备，待独立签审');
 assert.deepEqual(boundary.measurements[0].probeProgress.firstQualified,{from:1,to:2});
 assert.equal(boundary.measurements[0].probeProgress.lastFailure,null);
 const over=await checked(e=>fail(e,3),'阻断');
 assert.deepEqual(over.measurements[0].rto,[150,120]);
 for(const [count,expected] of [[3,'待补材料'],[4,'阻断'],[5,'阻断']]){
  const r=await checked(e=>{fail(e,3);e.probeWindows.length=count;e.confirmed.pop();},expected);
  const m=r.measurements[0];
  assert.equal(m.probePrefix.continuousSeconds,30*count);
  assert.equal(m.probePrefix.window,count+1);
  assert.equal(m.probeProgress.checked,count);
  assert.deepEqual(m.probeProgress.firstQualified,count===5?{from:4,to:5}:null);
  assert.equal(m.probePrefix.firstQualifiedSeconds,count===5?150:null);
  assert(!m.rto&&!m.rpo);
  assert.match(api.measurementText(m),/目标 120 秒/);
 }
 for(const [change,reason] of [
  [w=>{w.startAt=at(29.999);},/重叠/],[w=>{w.startAt=at(30.001);},/缺段/],
  [w=>{w.endAt=at(59.999);},/间隔/],[w=>{w.endAt=at(181);},/超出/],
  [w=>{w.endAt=w.startAt;},/无效/],[w=>{w.startAt='invalid';},/无效/]
 ]){
  const r=await checked(e=>change(e.probeWindows[1]),'待补材料');
  const m=r.measurements[0];
  assert.match(m.probePrefix.reason,reason);assert.equal(m.probePrefix.window,2);
  assert.equal(m.probePrefix.continuousSeconds,30);assert(!m.rto);
  assert.deepEqual(m.rpo,[0,0]);
 }
 const early=await checked(e=>e.probeWindows.splice(2,1),'待补材料');
 assert.equal(early.measurements[0].probePrefix.firstQualifiedSeconds,60);assert(!early.measurements[0].rto);
 for(const modify of [x=>{x.effectCount=2;},x=>{x.gtm='absent';},x=>{x.gtid='other';}]){
  const r=await checked(e=>{e.confirmed.pop();modify(e.observed[0]);e.probeWindows.splice(1,1);},'阻断');
  assert.match(r.issues[0].message,/逐笔记录存在冲突/);assert(!r.measurements[0].rpo);
 }
 const subset=await checked(e=>{e.confirmed.pop();e.observed.reverse();},'待补材料');
 assert(!subset.measurements[0].rpo);assert.deepEqual(subset.measurements[0].rto,[60,120]);
 const loss=await checked(e=>{
  e.probeWindows.splice(1,1);e.observed.pop();
  Object.assign(e.observed[0],{app:'absent',gtm:'absent',dnResults:[{groupId:'t1-g1',result:'absent'}],effectCount:0});
 },'阻断');
 assert.equal(loss.measurements[0].lossAgeLowerBoundSeconds,1);
 assert(!loss.measurements[0].rpo&&!loss.measurements[0].rto);
 console.log('PASS T16 exact cutoff, interrupted prefix, overlap, partial confirmation and conflicting effects');
}
async function testReconciliation(checked){
 const run=async (edit,status='阻断')=>{
  const r=await checked(e=>{attachPostings(e);edit(e);},status);
  const line=r.measurements[0];
  assert.deepEqual(line.rto,[60,120]);
  if(status!=='资料齐备，待独立签审')assert.equal(line.matchedPostingRequests,undefined);
  return line;
 };
 const gap=await run(e=>e.confirmed.pop(),'待补材料');
 assert.equal(gap.rpo,undefined);
 assert.equal(gap.reconciliation.confirmed,1);
 assert.match(api.measurementText(gap),/确认清单 1\/2/);
 for(const edit of [
  e=>e.participantRegister.rows[0].tenantId='other',
  e=>e.applicationRegister.rows[0].confirmedAt=at(-2),
  e=>e.applicationRegister.rows[1]=structuredClone(e.applicationRegister.rows[0]),
  e=>e.observed[1].effectCount=2,
  e=>e.observed[1].gtm='absent',
  e=>e.participantRegister.rows[1].gtid='other-for-missing',
  e=>e.applicationRegister.rows[1].idempotencyKey='different-for-missing',
  e=>e.applicationRegister.rows[1].confirmedAt=at(-301),
  e=>e.observed.push(structuredClone(e.observed[1])),
  e=>e.postingRegister.rows[1].postingIds=['entry-x'],
  e=>e.observed[1].requestId='third'
 ])assert(!(await run(e=>{e.confirmed.pop();edit(e);})).rpo);
 for(const edit of [
  e=>e.observed.push(structuredClone(e.observed[0])),
  e=>e.confirmed.push(structuredClone(e.confirmed[0])),
  e=>e.participantRegister.runId='other',
  e=>{e.dnSource=null;e.observed[0].effectCount=2;},
  e=>{e.gtmSource=null;e.participantRegister.rows[0].gtid='other';},
  e=>{e.confirmationStart=at(-1);e.observed[1].effectCount=2;},
  e=>{e.confirmationCount=null;e.observed[0].effectCount=2;},
  e=>{e.confirmed[0].confirmedAt=e.applicationRegister.rows[0].confirmedAt=at(-300.001);},
  e=>{e.confirmed[0].confirmedAt=e.applicationRegister.rows[0].confirmedAt=at(.001);}
 ])assert(!(await run(edit)).rpo);
 const exact=await run(e=>{
  e.confirmed[0].confirmedAt=e.applicationRegister.rows[0].confirmedAt=at(-300);
  e.confirmed[1].confirmedAt=e.applicationRegister.rows[1].confirmedAt=at(0);
  e.observed.reverse();e.applicationRegister.rows.reverse();
 },'资料齐备，待独立签审');
 assert.equal(exact.matchedPostingRequests,2);
 assert.deepEqual(exact.rpo,[0,0]);
 const missing=await run(e=>{e.observed.pop();e.postingRegister.rows.shift();},'待补材料');
 assert.equal(missing.reconciliation.observed,1);
 assert.equal(missing.reconciliation.postings,1);
 assert.equal(missing.reconciliation.common,0);
 const hidden=await checked(e=>{e.appSource=null;e.observed[0].effectCount=2;},'阻断');
 assert(!hidden.measurements[0].rto&&!hidden.measurements[0].rpo);
 await run(e=>{e.confirmed=[];e.observed[1].effectCount=2;});
 await run(e=>{e.confirmed=[];},'待补材料');
 assert.match(api.measurementText(missing),/恢复记录 1\/2.*外部流水 1\/2/);
 const dup=await run(e=>e.observed.push(structuredClone(e.observed[0])));
 assert.match(api.measurementText(dup),/恢复记录重复 1/);
 assert(!JSON.stringify(dup.reconciliation).includes('idem-'));
 const wrong=await run(e=>e.postingRegister.runId='other');
 assert.equal(wrong.reconciliation.postings,undefined);
 assert.equal(wrong.rpo,undefined);
 const incompletePosting=await run(e=>e.postingRegister.rows.pop(),'待补材料');
 assert.equal(incompletePosting.rpo,undefined);
 const out=await run(e=>{e.postingRegister.rows[0].postingIds=[];});
 assert.equal(out.matchedPostingRequests,undefined);assert.equal(out.rpo,undefined);
 const lower=await run(e=>{
  e.postingRegister.rows.pop();e.postingRegister.rows[0].postingIds=[];
  Object.assign(e.observed[0],{app:'absent',gtm:'absent',effectCount:0,dnResults:[{groupId:'t1-g1',result:'absent'}]});
 });
 assert.equal(lower.lossAgeLowerBoundSeconds,1);assert(!lower.rpo);
 console.log('PASS T16 partial confirmations, duplicates, source gaps, independent registers, cutoff ±1 ms and cross-run evidence');
}
async function testRunIsolation(checked,f){
 const check=async(edit,status='阻断')=>{
  const r=await checked(e=>{attachPostings(e);edit(e);},status);
  const row=r.measurements[0];
  assert(!row.rpo&&!row.matchedPostingRequests);
  return {row,text:api.measurementText(row),message:r.issues.map(x=>x.message).join(' ')};
 };
 for(const [key,name,field] of [['applicationRegister','application','idempotencyKey'],
  ['participantRegister','participants','gtid'],['postingRegister','postings','idempotencyKey']]){
  for(const runId of [null,'foreign']){
   const {row,text,message}=await check(e=>{
    e[key].runId=runId;e[key].rows[0][field]='not-this-run';
    e[key].rows.push({...e[key].rows[0]});
   },runId?'阻断':'待补材料');
   const counts=row.reconciliation;
   assert.equal(counts.excluded[name],runId?'different-run':'missing-run');
   assert.equal(counts[name],undefined);assert.equal(counts.common,undefined);
   assert.equal(counts.duplicates[name],undefined);
   assert.match(text,runId?/运行编号不符，未计入/:/缺运行编号，未计入/);
   assert.doesNotMatch(message,/幂等键|重复请求|事务身份/);
   assert.deepEqual(row.rto,[60,120]);
  }
 }
 const mixed=await check(e=>{
  e.applicationRegister.runId='a';e.participantRegister.runId='b';e.postingRegister.runId='c';
  e.observed[0].effectCount=2;
 });
 assert.match(mixed.message,/应用确认.*协调器.*外部流水/);
 assert.match(mixed.message,/业务效果重复/);
 assert.equal(Object.keys(mixed.row.reconciliation.excluded).length,3);
 for(const change of [e=>e.endedAt=null,e=>e.appSource=null,e=>e.clockSource=null]){
  const {row,text}=await check(e=>{change(e);e.observed.push({...e.observed[1]},{...e.observed[0]});});
  assert(!row.rto);assert.deepEqual(row.reconciliation.firstDuplicate.observed,[2,3]);
  assert.match(text,/恢复记录重复 2 行（首例为第 2、3 行）/);
 }
 const gaps=await check(e=>{e.observed.pop();e.postingRegister.rows.shift();},'待补材料');
 assert.equal(gaps.row.reconciliation.common,0);
 assert.deepEqual(gaps.row.reconciliation.missing.observed,{count:1,firstConfirmedRow:2});
 assert.deepEqual(gaps.row.reconciliation.missing.postings,{count:1,firstConfirmedRow:1});
 assert.doesNotMatch(JSON.stringify(gaps.row.reconciliation),/idem-|gtid-|entry-/);
 for(const edit of [
  e=>e.participantRegister.rows[1].dnGroups=['different'],
  e=>e.observed[1].dnResults.push({...e.observed[1].dnResults[0]}),
  e=>e.participantRegister.rows[1].gtid=e.observed[1].gtid='gtid-x',
  e=>e.applicationRegister.rows[1].idempotencyKey=e.observed[1].idempotencyKey=e.postingRegister.rows[1].idempotencyKey='idem-x'
 ])await check(e=>{e.confirmed.pop();edit(e);});
 await check(e=>{
  e.confirmed.pop();
  e.participantRegister.rows[1].dnGroups.push('other');
  e.observed[1].dnResults.unshift({groupId:'other',result:'committed'});
 },'待补材料');
 // The upload size limit is separate from the per-source row budget.
 const boundary=scenario(f,'host-loss');
 const assess=()=>recover.evaluate(f,f.payload.criteria.targets[0],boundary,Date.parse(now));
 boundary.confirmationCount=5000;
 boundary.confirmed=Array.from({length:5000},(_,i)=>({...boundary.confirmed[0],
  requestId:'r'+i,idempotencyKey:'k'+i,gtid:'g'+i}));
 boundary.observed=boundary.confirmed.map(({requestId,idempotencyKey,gtid})=>({...boundary.observed[0],requestId,idempotencyKey,gtid}));
 assert.equal(assess().reconciliation.common,5000);
 const last=boundary.observed.pop();
 assert.deepEqual(assess().reconciliation.missing.observed,{count:1,firstConfirmedRow:5000});
 boundary.observed.push(boundary.observed[0]);
 assert.deepEqual(assess().reconciliation.firstDuplicate.observed,[1,5000]);
 boundary.observed.push(last);
 const over=assess();
 assert.equal(over.status,'待核验');assert.equal(over.rpo,null);assert.equal(over.reconciliation.common,undefined);
 console.log('PASS T16 isolate unmatched runs, trace missing and duplicate rows, preserve known contradictions');
}
async function testDrillBinding(f){
 const {canonical}=require('../dn-capacity-matching.js');
 for(const change of [
  p=>p.product.targetVersion='OTHER',p=>p.design.product.targetVersion='OTHER',p=>p.preflight.product.targetVersion='OTHER',
  p=>p.preflight.changeId='OTHER',p=>p.preflight.scope='replacement',p=>p.preflight.pilot.buildSupportSha256='0'.repeat(64),
  p=>p.preflight.scenarios[0].rtoTargetSeconds++,p=>p.preflight.scenarios[0].method.probeId='other',
  p=>p.preflight.scenarios[1]=p.preflight.scenarios[0],p=>p.preflight.canDeploy=true
 ]){
  const altered=structuredClone(f);change(altered.payload);
  altered.sha256=sha(enc(canonical(altered.payload)));
  const {input,files}=fill(altered);
  const result=await api.review(altered,input,files,now);
  assert.equal(result.status,'阻断');assert.equal(result.issues[0].id,'preflight');
  assert.equal(result.measurements.length,0);assert(!result.canDeploy);
 }
 const review=async (change,indexChange=()=>{})=>{
  const {input,files}=fill(f);
  const row=input.records.find(r=>r.id==='host-loss'),file=files.find(v=>v.name===row.fileName);
  const original=api.read(file.bytes);
  file.bytes=enc(change(original)??original);row.sha256=sha(file.bytes);
  indexChange(input.measurements[0]);
  const r=await api.review(f,input,files,now);
  assert(!r.canDeploy&&!r.authenticated);
  assert.equal(r.measurements[1].runId,'run-site-a-loss');
  return r;
 };
 const missing=m=>{m.runId=null;};
 const pending=await review(()=>{},missing);
 assert.equal(pending.status,'待补材料');assert(!pending.measurements[0].rto);
 for(const change of [
  ()=> 'null',()=>[],()=>42,e=>{e.build='different';},e=>{e.freezeSha256='0'.repeat(64);},
  e=>{e.scenarioId='site-a-loss';},e=>{e.probeId='foreign';},
  e=>{attachPostings(e);e.postingRegister.runId='different';e.appSource=null;}
 ])for(const indexChange of [missing,()=>{}]){
  const r=await review(change,indexChange);
  assert.equal(r.status,'阻断');assert.equal(r.measurements[0].status,'阻断');
  assert(!r.measurements[0].rto&&!r.measurements[0].rpo);
 }
 for(const field of ['applicationRegister','participantRegister','postingRegister']){
  const r=await review(e=>{attachPostings(e);e[field].runId='wrong';e.gtmSource=null;});
  assert.equal(r.status,'阻断');assert.match(r.issues[0].message,/运行编号/);
  assert.deepEqual(r.measurements[0].rto,[60,120]);assert.equal(r.measurements[0].rpo,undefined);
 }
 const reordered=structuredClone(f);reordered.payload.preflight.scenarios.reverse();
 reordered.sha256=sha(enc(canonical(reordered.payload)));
 const good=fill(reordered);good.input.measurements.reverse();
 const valid=await api.review(reordered,good.input,good.files,now);
 assert.equal(valid.status,'资料齐备，待独立签审');
 assert.equal(valid.measurements[0].originalSha256,good.input.records.find(r=>r.id==='host-loss').sha256);
 assert.match(api.measurementText(valid.measurements[0]),/运行 run-host-loss.*构建 6\.2\.1-test/);
 console.log('PASS T16 freeze consistency, run identity, mixed omissions, null JSON and independent RTO');
}
// Direct contract boundary tests. Uploaded originals also have a separate 512 KiB byte limit.
function testWindowGridLimits(){
 const targets=recover.loadTargets().map((t,i)=>({...t,probeId:'p',intervalSeconds:1,
  startAt:at(i?1:0),endAt:at(i?2049:1),minGoodPerSecond:1,maxErrorsPermille:0,maxP99Ms:1}));
 assert(recover.validLoadTargets(targets));
 assert(!recover.validLoadTargets([targets[0],{...targets[1],endAt:at(2050)}]));
 const f={sha256:'synthetic',payload:{product:{targetVersion:'test'},criteria:{loadTargets:targets}}};
 const trace=recover.traceTemplate(f),summary=recover.loadTemplate(f);
 for(const doc of [trace,summary]){
  doc.capacitySha256='cap';
  doc.workloads.forEach((w,i)=>{
   Object.assign(w,{runId:'r'+i,sourceRef:'test'});
   if(i)Object.assign(w,{batchStartAt:at(1),batchEndAt:at(2049)});
   w.windows=Array.from({length:i?2048:1},(_,k)=>({startAt:at(i+k),endAt:at(i+k+1),
    ...(doc===trace?{errors:0,successMs:[[0,1]]}:{attempts:1,successes:1,p99Ms:0})}));
  });
 }
 const verify=()=>recover.traceLoad(f,trace,summary,'cap',Date.parse(at(2049)));
 assert.deepEqual(verify().rows.map(r=>r.matched),[1,2048]);
 trace.workloads[1].windows=trace.workloads[1].windows.filter((_,i)=>i%2===0);
 const partial=verify(),row=partial.rows[1];
 assert.equal(row.matched,1024);assert.equal(row.coverage.missingTrace.length,1024);
 assert.equal(row.coverage.missingTrace.at(-1),2048);
 const line=api.fieldLoadText({fieldLoad:{rows:[]},capacityTrace:partial}).at(-1);
 assert.match(line,/2、4、6、8、10、12、…/);assert(line.length<200);
 console.log('PASS T16 approved 1 and 2048 windows, 2049 rejected, compact display and full gap list');
}
async function testFieldLoad(){
 testWindowGridLimits();
 const v=fixture(),criteria=api.fieldCriteriaTemplate(mode,scope);
 for(const [i,t] of criteria.loadTargets.entries())Object.assign(t,{probeId:'business',intervalSeconds:30,
  startAt:'2026-12-01T07:0'+i+':00Z',endAt:'2026-12-01T07:0'+(i+1)+':00Z',
  minGoodPerSecond:33,maxErrorsPermille:10,maxP99Ms:200});
 Object.assign(v.criteria,{drillProfile:criteria.drillProfile,loadTargets:criteria.loadTargets});
 for(const patch of [{intervalSeconds:0},{intervalSeconds:23},{maxErrorsPermille:1000},{minGoodPerSecond:0},{maxP99Ms:null},{mode:'peak-batch'},{startAt:'2026-02-30T07:00:00Z'}]){
  const bad=structuredClone(v.criteria);Object.assign(bad.loadTargets[0],patch);
  assert.throws(()=>api.criteriaFor(mode,scope,bad),/批准 UTC/);
 }
 const frozen=await api.freeze(v);
 const check=async(mutate,status,omit)=>{
  const {input,files}=fill(frozen),x=api.loadTemplate(frozen);
  const write=(id,bytes)=>{
   const r=input.records.find(t=>t.id===id);
   files.find(t=>t.name===r.fileName).bytes=bytes;r.sha256=sha(bytes);
  };
  x.capacitySha256=sha(enc('capacity'));
  for(const [i,w] of x.workloads.entries()){
   const t=v.criteria.loadTargets[i],mid=t.startAt.replace(':00Z',':30Z');
   w.runId='FIELD-'+i;w.sourceRef='Synthetic test data';
   if(i)Object.assign(w,{batchStartAt:t.startAt,batchEndAt:t.endAt});
   for(const [startAt,endAt] of [[t.startAt,mid],[mid,t.endAt]])w.windows.push({startAt,endAt,attempts:1000,successes:990,p99Ms:200});
  }
  const trace=api.traceTemplate(frozen);
  trace.capacitySha256=x.capacitySha256;
  trace.workloads=x.workloads.map(w=>({...w,windows:w.windows.map(({startAt,endAt})=>({
   startAt,endAt,errors:10,successMs:[[100,980],[200,1],[500,9]]
  }))}));
  mutate(x,x.workloads[0],x.workloads[1],write,trace);
  write('capacity-trace',enc(trace));
  write('field-load',enc(x));
  const r=await api.review(frozen,input,files.filter(v=>v.name!==omit+'.dat'),now);
  assert.equal(r.status,status,JSON.stringify(r.issues));assert.equal(r.drillCoverage.measured,7);
  assert(!r.canDeploy&&!r.fieldLoad.canDeploy);
  return r;
 };
 const pass=await check(()=>{},'资料齐备，待独立签审');
 assert.equal(pass.capacityTrace.status,'窗口一致');
 assert.deepEqual(pass.capacityTrace.rows.map(r=>r.matched),[2,2]);
 assert.equal((await check(()=>{},'待补材料','capacity-trace')).capacityTrace.status,'待核验');
 const changeTrace=(change,status)=>check((x,n,p,write,t)=>change(t,t.workloads[1],t.workloads[1].windows[1]),status);
 for(const change of [
  t=>t.workloads.pop(),(t,w)=>w.windows.shift(),(t,w)=>w.runId=null,(t,w)=>w.sourceRef=''
 ])assert.equal((await changeTrace(change,'待补材料')).capacityTrace.status,'待核验');
 for(const change of [
  t=>t.capacitySha256='0'.repeat(64),t=>t.build='wrong',t=>t.freezeSha256='1'.repeat(64),t=>t.percentileMethod='average',
  (t,w)=>w.runId='wrong',(t,w)=>w.mode='normal',(t,w)=>w.sourceRef='other',(t,w)=>w.probeId='other',
  (t,w)=>w.batchStartAt='2026-12-01T06:00:00Z',(t,w)=>w.windows.reverse(),
  (t,w,s)=>s.errors=9,(t,w,s)=>s.successMs=[[100,990]],(t,w,s)=>s.successMs=[[200,990],[200,1]],
  (t,w,s)=>s.successMs=[[200,990],[100,0]],(t,w,s)=>s.successMs=[[200,1e12]],
  (t,w,s)=>s.endAt=s.startAt,(t,w,s)=>s.errors=-1,(t,w,s)=>s.successMs=[]
 ]){
  const bad=await changeTrace(change,'阻断');
  assert.equal(bad.fieldLoad.status,'测量符合，待独立签审');
  assert.equal(bad.capacityTrace.status,'阻断');
 }
 const diff=await changeTrace((t,w,s)=>{w.windows.shift();s.successMs=[[199,990]];},'阻断');
 assert.deepEqual(diff.capacityTrace.rows[1].difference,{index:2,field:'p99Ms',calculated:199,reported:200});
 // R47: equal counters cannot establish an identity or a shared batch time span.
 for(const side of ['trace','summary']){
  for(const key of ['runId','sourceRef','batchStartAt','batchEndAt']){
   const pending=await check((x,n,p,write,t)=>{(side==='trace'?t.workloads[1]:p)[key]=null;},'待补材料');
   const row=pending.capacityTrace.rows[1];
   assert.equal(row.matched,0);assert.equal(row.status,'待核验');
   assert.match(row.message,side==='trace'?/采集侧/:/填报侧/);
   assert.equal(pending.capacityTrace.rows[0].matched,2);
  }
  for(const patch of [{batchStartAt:null,batchEndAt:'2026-12-01T07:01:59.999Z'},
    {batchEndAt:null,batchStartAt:'2026-12-01T07:01:00.001Z'},{batchStartAt:null,batchEndAt:'invalid'}]){
   const bad=await check((x,n,p,write,t)=>Object.assign(side==='trace'?t.workloads[1]:p,patch),'阻断');
   assert.match(bad.capacityTrace.rows[1].message,/跑批时间/);
  }
 }
 const partial=await check((x,n,p,write,t)=>{p.windows.shift();t.workloads[1].windows.pop();},'待补材料');
 assert.deepEqual(partial.capacityTrace.rows[1].coverage,{missingTrace:[2],missingSummary:[1],missingBoth:[],conflicts:[]});
 assert.match(api.fieldLoadText(partial).at(-1),/仅采集侧缺少.*序号 2.*仅填报侧缺少.*序号 1/);
 const both=await check((x,n,p,write,t)=>{p.windows.shift();t.workloads[1].windows.shift();},'待补材料');
 assert.deepEqual(both.capacityTrace.rows[1].coverage.missingBoth,[1]);
 assert.equal(both.capacityTrace.rows[1].matched,1);
 const several=await changeTrace((t,w)=>{
  w.windows[0].successMs=[[199,990]];
  w.windows[1].successMs=[[198,991]];
 },'阻断');
 const detail=several.capacityTrace.rows[1];
 assert.deepEqual(detail.coverage.conflicts,[1,2]);
 assert.deepEqual(detail.differences.map(x=>x.field),['p99Ms','attempts','successes','p99Ms']);
 assert.deepEqual(detail.difference,detail.differences[0]);assert.equal(detail.matched,0);
 const first=await changeTrace((t,w)=>{w.windows[0].errors=9;},'阻断');
 assert.equal(first.capacityTrace.rows[1].matched,1);
 const noId=await changeTrace((t,w)=>{w.runId=null;w.windows[0].errors=9;},'阻断');
 assert.equal(noId.capacityTrace.rows[1].matched,0);
 assert.match(noId.capacityTrace.rows[1].message,/请求数.*运行编号/);
 const noMix=await changeTrace((t,w)=>{w.runId='other';w.windows[0].errors=9;},'阻断');
 assert(!noMix.capacityTrace.rows[1].coverage);assert.equal(noMix.capacityTrace.rows[1].matched,0);
 const stamp=await changeTrace((t,w)=>{w.windows[0].startAt=w.windows[0].startAt.replace('Z','.000Z');},'资料齐备，待独立签审');
 assert.equal(stamp.capacityTrace.rows[1].matched,2);
 const shifted=await changeTrace((t,w)=>{w.windows[1].startAt='2026-12-01T07:01:30.001Z';},'阻断');
 assert.match(shifted.capacityTrace.rows[1].message,/第 2 条记录.*间隔/);
 console.log('PASS T16 unbound identity, partial batch contradictions, disjoint gaps, multiple differences, UTC alignment');
 const duplicate=await check((x,n)=>n.windows.unshift({...n.windows[0],p99Ms:199}),'阻断');
 assert.equal(duplicate.fieldLoad.status,'阻断');
 assert.equal(duplicate.capacityTrace.status,'阻断');
 assert.match(duplicate.capacityTrace.rows[0].message,/填报窗口/);
 if(process.env.REMEDIATION_TEST_OUTPUT){
  const dir=process.env.REMEDIATION_TEST_OUTPUT;
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(require('node:path').join(dir,'duplicate.json'),JSON.stringify(duplicate,null,2));
 }
 const unordered=await check((x,n)=>n.windows.reverse(),'阻断');
 assert.equal(unordered.capacityTrace.status,'阻断');
 for(const primitive of [0,false,'',null]){
  const invalid=fill(frozen),record=invalid.input.records.find(t=>t.id==='field-load');
  const body=enc(JSON.stringify(primitive));record.sha256=sha(body);
  invalid.files.find(t=>t.name===record.fileName).bytes=body;
  const trace=api.traceTemplate(frozen);trace.capacitySha256=sha(enc('capacity'));
  const t=invalid.input.records.find(t=>t.id==='capacity-trace');
  t.sha256=sha(enc(trace));invalid.files.find(f=>f.name===t.fileName).bytes=enc(trace);
  const invalidReport=await api.review(frozen,invalid.input,invalid.files,now);
  assert.equal(invalidReport.status,'阻断');assert.equal(invalidReport.capacityTrace.status,'阻断');
 }
 const independent=await check((x,n,p,write,t)=>{p.windows.pop();t.workloads[1].windows[1].errors=25;},'阻断');
 assert.equal(independent.fieldLoad.status,'待核验');
 assert.match(independent.capacityTrace.rows[1].message,/错误率超限/);
 assert.deepEqual(pass.fieldLoad.rows[1].worst,{minSuccessesPerSecond:33,maxErrorsPermille:10,maxP99Ms:200});
 assert.match(api.fieldLoadText(pass)[1],/33 次.*10‰.*200 ms/);
 for(const id of ['capacity','field-load']){
  const missing=await check(()=>{},'待补材料',id);
  assert.equal(missing.fieldLoad.status,'待核验');assert(missing.benchmark);assert.deepEqual(missing.fieldLoad.rows,[]);
 }
 for(const fn of [x=>x.workloads.pop(),(x,n)=>n.windows.shift(),(x,n,p)=>p.batchStartAt=null,
   (x,n)=>n.sourceRef='',(x,n)=>n.windows.pop()]){
  const pending=await check(fn,'待补材料');assert.equal(pending.fieldLoad.status,'待核验');
 }
 for(const fn of [
  x=>x.environment='isolated-synthetic',x=>x.freezeSha256='2'.repeat(64),x=>x.capacitySha256='3'.repeat(64),
  x=>x.build='other',(x,n,p)=>p.mode=n.mode,(x,n)=>n.probeId='other',(x,n)=>n.windows.reverse(),
  (x,n,p)=>p.batchEndAt=p.batchStartAt,(x,n,p)=>p.batchEndAt='2026-12-01T13:00:00Z',
  (x,n)=>n.windows[0].successes=989,(x,n)=>n.windows[1].attempts=1001,(x,n)=>n.windows[0].p99Ms=201,
  (x,n)=>n.windows[0].successes=1001,(x,n)=>n.windows[0].attempts=-1,(x,n)=>n.windows[1]=n.windows[0],
  (x,n)=>Object.assign(n.windows[0],{attempts:0,successes:0,p99Ms:null}),
  (x,n,p,write)=>{write('capacity',enc('raw-bench'));x.capacitySha256=sha(enc('raw-bench'));}
 ]){
  const invalid=await check(fn,'阻断');assert.equal(invalid.fieldLoad.status,'阻断');
 }
 const mixed=await check((x,n,p)=>{n.windows=[];p.windows.shift();p.windows[0].p99Ms=201;},'阻断');
 assert.equal(mixed.fieldLoad.rows[0].status,'待核验');
 assert.match(mixed.fieldLoad.rows[1].message,/第 2 个窗口P99 超限/);
 console.log('PASS T16 field load thresholds, missing windows, binding, mixed failures and synthetic separation');
 return v;
}
(async()=>{
 const fieldFixture=await testFieldLoad();
 const x=fixture(),f=await api.freeze(x);
 await testDrillBinding(f);
 assert.equal(x.criteria.drillProfile,'t16-v1');
 const drillIds=x.criteria.targets.map(t=>t.id);
 assert.deepEqual(drillIds,['host-loss','site-a-loss','site-b-loss','network-partition','backup-restore','operator-error-recovery','metro-failback']);
 assert.deepEqual(api.template(f).measurements.map(t=>t.id),drillIds);
 const remote=api.criteriaTemplate('twoSiteThreeDc',scope,true).targets.map(t=>t.id);
 assert.deepEqual(remote.filter(id=>!drillIds.includes(id)),['remote-takeover','remote-failback']);
 for(const patch of [{drillProfile:'unknown'},{targets:x.criteria.targets.slice(0,-1)}]){
  assert.throws(()=>api.criteriaFor(mode,scope,{...x.criteria,...patch}));
 }
 const blank=await api.review(f,null,[],now);
 assert.equal(blank.drillCoverage.measured,0);
 assert(blank.drillCoverage.rows.every(t=>t.status==='待补原件'));
 const swapped=fill(f);
 const backup=swapped.files.find(t=>t.name==='backup-restore.json');
 swapped.files.find(t=>t.name==='operator-error-recovery.json').bytes=backup.bytes;
 swapped.input.records.find(t=>t.id==='operator-error-recovery').sha256=sha(backup.bytes);
 swapped.input.measurements.find(t=>t.id==='operator-error-recovery').runId='run-backup-restore';
 const wrongDrill=await api.review(f,swapped.input,swapped.files,now);
 assert.equal(wrongDrill.status,'阻断');
 assert.equal(wrongDrill.drillCoverage.measured,6);
 assert.match(api.coverageText(wrongDrill.drillCoverage),/误操作恢复（阻断）/);
 assert(wrongDrill.issues.some(t=>t.id==='operator-error-recovery'&&t.message.includes('场景编号')));
 assert.equal(f.schema,api.PILOT_FREEZE);
 assert.equal(f.payload.preflight.staticStatus,'静态结构符合');
 assert.equal(f.payload.preflight.implementationReady,false);
 assert.equal(f.payload.preflight.fieldChecks.every(x=>x.status==='待核验'),true);
 const checked=async (change, expected, fz=f, benchmark)=>{
  const {input,files}=fill(fz,change,benchmark);
  const r=await api.review(fz,api.read(enc(input)),files,now);
  assert.equal(r.status,expected,JSON.stringify(r.issues));assert.equal(r.canDeploy,false);assert.equal(r.authenticated,false);return r;
 };
 await testWindowBoundaries(checked);
 await testReconciliation(checked);
 await testRunIsolation(checked,f);
 const good=await checked(()=>{},'资料齐备，待独立签审');
 assert.equal(good.drillCoverage.measured,7);
 assert.deepEqual(good.drillCoverage.fieldChecks,['正常业务','峰值与跑批重叠']);
 assert(!good.drillCoverage.approved&&!good.drillCoverage.canDeploy);
 assert.equal(good.measurements[0].rto[0],60);
 assert.equal(good.measurements[0].rpo[0],0);
 assert.equal(good.benchmark.rows[0].successesPerSecond,10);
 const slow=await checked(e=>e.probeWindows=scenario(f,'host-loss',true).probeWindows,'阻断');
 assert.equal(slow.measurements[0].rto[0],180);
 await checked(e=>e.observed[0].effectCount=2,'阻断');
 await checked(e=>e.observed[1]=structuredClone(e.observed[0]),'阻断');
 await checked(e=>Object.assign(e.observed[0],{app:'absent',dnResults:[{groupId:'t1-g1',result:'absent'}],gtm:'absent',effectCount:0}),'阻断');
 await checked(e=>e.observed[0].gtm='unknown','待补材料');
 await checked(e=>Object.assign(e.observed[0],{gtm:'absent',dnResults:[{groupId:'t1-g1',result:'unknown'}]}),'阻断');
 await checked(e=>Object.assign(e.observed[0],{app:'unknown',effectCount:0}),'阻断');
 await checked(e=>Object.assign(e.observed[0],{gtm:'absent',effectCount:null}),'阻断');
 await checked(e=>e.observed[0].dnResults=[],'阻断');
 await checked(e=>e.probeWindows.splice(2,1),'待补材料');
 await checked(e=>e.confirmed.pop(),'待补材料');
 await checked(e=>e.confirmationStart=at(-10),'待补材料');
 await checked(e=>e.runId='another-run','阻断');
 await checked(e=>e.freezeSha256='8'.repeat(64),'阻断');
 await checked(e=>e.build='another-build','阻断');
 await checked(()=>{},'阻断',f,b=>b.rawBundleSha256='9'.repeat(64));
 await checked(()=>{},'阻断',f,b=>b.environment='production');
 const more=fixture();more.criteria.targets[0].method.steadyWindows=3;
 const revision=await api.freeze(more);
 assert.notEqual(revision.sha256,f.sha256);
 const original=fill(f);
 assert.equal((await api.review(revision,original.input,original.files,now)).status,'阻断');
 const relaxed=fixture();relaxed.criteria.targets[0].rpoTargetSeconds=2;
 const loss=await checked(e=>Object.assign(e.observed[0],{app:'absent',dnResults:[{groupId:'t1-g1',result:'absent'}],gtm:'absent',effectCount:0}),'资料齐备，待独立签审',await api.freeze(relaxed));
 assert.deepEqual(loss.measurements[0].rpo,[1,2]);
 const lateMissing=await checked(e=>{
  e.probeWindows=scenario(f,'host-loss',true).probeWindows;e.confirmed.pop();
 },'阻断');
 assert.deepEqual(lateMissing.measurements[0].rto,[180,120]);assert.equal(lateMissing.measurements[0].rpo,undefined);
 assert.match(api.measurementText(lateMissing.measurements[0]),/RTO 180 \/ 120/);
 const noProbe=await checked(e=>{e.probeWindows=[];e.observed[0].effectCount=2;},'阻断');
 assert(noProbe.issues.some(i=>i.message.includes('效果重复')));
 const onlyLoss=await checked(e=>{e.probeWindows=[];},'待补材料');
 assert.deepEqual(onlyLoss.measurements[0].rpo,[0,0]);assert.equal(onlyLoss.measurements[0].rto,undefined);
 const part=e=>{Object.assign(e.observed[0],{app:'absent',gtm:'absent',dnResults:[{groupId:'t1-g1',result:'absent'}],effectCount:0});e.observed.pop();};
 const incompleteLoss=await checked(part,'阻断');
 assert.equal(incompleteLoss.measurements[0].lossAgeLowerBoundSeconds,1);
 assert.equal(incompleteLoss.measurements[0].rpo,undefined);
 assert.match(api.measurementText(incompleteLoss.measurements[0]),/损失年龄下限 1 秒/);
 const atBound=fixture();atBound.criteria.targets[0].rpoTargetSeconds=1;
 await checked(part,'待补材料',await api.freeze(atBound));
 const lateGap=await checked(e=>{e.probeWindows=scenario(f,'host-loss',true).probeWindows.slice(0,4);},'阻断');
 assert.equal(lateGap.measurements[0].rto,undefined);
 await checked(e=>{e.probeWindows=scenario(f,'host-loss',true).probeWindows.slice(0,3);},'待补材料');
 const withoutDn=await checked(e=>{e.dnSource=null;},'待补材料');
 assert.deepEqual(withoutDn.measurements[0].rto,[60,120]);
 const wrongRun=await checked(e=>{e.runId='other';},'阻断');
 assert(!wrongRun.measurements[0].rto&&!wrongRun.measurements[0].rpo);
 const registerCase=async (change,status)=>checked(e=>{attachRegisters(e);change(e);},status);
 const registered=await registerCase(e=>e.participantRegister.rows.reverse(),'资料齐备，待独立签审');
 assert.equal(registered.measurements[0].matchedRegisterRequests,2);
 assert.match(api.measurementText(registered.measurements[0]),/摘录相符 2 笔/);
 for(const change of [
  e=>e.applicationRegister.rows[0].requestId='substitute',
  e=>e.applicationRegister.rows[0].idempotencyKey='001-other',
  e=>e.applicationRegister.rows[0].confirmedAt=at(-2),
  e=>e.applicationRegister.count=3,
  e=>e.applicationRegister.startAt=at(-299),
  e=>e.applicationRegister.rows[1]=structuredClone(e.applicationRegister.rows[0]),
  e=>e.participantRegister.runId='other',
  e=>e.participantRegister.rows[0].dnGroups=['same-count-different-group'],
  e=>e.participantRegister.rows[0].tenantId='t2',
  e=>{e.applicationRegister.rows=[];e.participantRegister.rows[0].tenantId='t2';},
  e=>e.participantRegister.rows[0].gtid=e.confirmed[1].gtid
 ]){const r=await registerCase(change,'阻断');assert.deepEqual(r.measurements[0].rto,[60,120]);assert.equal(r.measurements[0].rpo,undefined);}
 for(const change of [e=>e.applicationRegister.sourceRef=null,e=>e.participantRegister.rows.pop()]){
  const r=await registerCase(change,'待补材料');assert.equal(r.measurements[0].matchedRegisterRequests,undefined);
 }
 const postingCase=(change,status)=>checked(e=>{attachPostings(e);change(e,e.postingRegister.rows);},status);
 const postingOk=await postingCase((e,rows)=>rows.reverse(),'资料齐备，待独立签审');
 assert.equal(postingOk.measurements[0].matchedPostingRequests,2);
 assert.match(api.measurementText(postingOk.measurements[0]),/外部入账摘录相符 2 笔请求/);
 for(const change of [
  (e,rows)=>rows[1].postingIds=['entry-x'],
  (e,rows)=>Object.assign(rows[0],{postingIds:['a','b'],reversedPostingIds:['b']}),
  (e,rows)=>rows[0].reversedPostingIds=['entry-y'],
  (e,rows)=>rows[0].postingIds=[],
  (e,rows)=>rows[0].idempotencyKey='other',
  (e,rows)=>rows[0].checkedAt=at(120),
  (e,rows)=>rows[1]=rows[0],
  (e,rows)=>rows[0].postingIds=['entry-x','entry-x'],
  (e,rows)=>{rows[0].postingIds=null;rows[1].postingIds=['a','b'];},
  (e)=>e.postingRegister.runId='another-run'
 ]){const r=await postingCase(change,'阻断');assert.deepEqual(r.measurements[0].rto,[60,120]);assert.equal(r.measurements[0].matchedPostingRequests,undefined);}
 for(const change of [
  (e,rows)=>rows.pop(),(e,rows)=>rows[0].postingIds=null,(e,rows)=>rows[0].reversedPostingIds=null,
  (e,rows)=>rows[0].reversedPostingIds=['entry-x'],e=>e.postingRegister.sourceRef=null
 ])await postingCase(change,'待补材料');
 const absent=await checked(e=>{attachPostings(e);e.postingRegister.rows[0].postingIds=[];
  Object.assign(e.observed[0],{app:'absent',gtm:'absent',dnResults:[{groupId:'t1-g1',result:'absent'}],effectCount:0});},
  '资料齐备，待独立签审',await api.freeze(relaxed));
 assert.deepEqual(absent.measurements[0].rpo,[1,2]);assert.equal(absent.measurements[0].matchedPostingRequests,2);
 const two=fixture(),components=two.context.components;
 components.push(...components.filter(c=>c.type==='DN').map(c=>({...c,id:'extra-'+c.id,group:'t2-g1',tenantId:'t2'})));
 two.context.performanceInstances=components.map(c=>({instanceId:c.id,known:true}));
 const foreign=e=>{e.confirmed[0].dnGroups=['t2-g1'];e.observed[0].dnResults[0].groupId='t2-g1';};
 await checked(foreign,'阻断',await api.freeze(two));
 // Shared coordinators may serve either declared tenant. One request still belongs to one tenant.
 two.context.snapshot.gtmBinding={kind:'shared'};
 two.context.snapshot.tenantPlans=['t1','t2'].map(tenantId=>({tenantId,isDistributed:true}));
 components.filter(c=>c.type==='GTM').forEach(c=>{c.group='GTM-SYS';c.tenantId=null;});
 const shared=await api.freeze(two);
 const sharedInput=scenario(shared,'host-loss');
 for(const row of [...sharedInput.confirmed,...sharedInput.observed])row.gtmGroup='GTM-SYS';
 foreign(sharedInput);
 assert.equal(recover.evaluate(shared,shared.payload.criteria.targets[0],sharedInput,Date.parse(now)).rpo,0);
 sharedInput.confirmed[0].dnGroups.push('t1-g1');sharedInput.observed[0].dnResults.push({groupId:'t1-g1',result:'committed'});
 assert.equal(recover.evaluate(shared,shared.payload.criteria.targets[0],sharedInput,Date.parse(now)).status,'阻断');
 const noSites=fixture();noSites.material=null;
 assert.equal((await api.freeze(noSites)).payload.preflight.staticStatus,'待补');
 const invalidSite=fixture();invalidSite.material.topology.azs[1].dcId='dc0';
 await checked(()=>{},'阻断',await api.freeze(invalidSite));
 const wrong=fixture();wrong.context.snapshot.tenantPlans[0].isDistributed=false;
 await checked(()=>{},'待补材料',await api.freeze(wrong));
 const bad=fixture();bad.rebuild={gaps:42,unknown:0};
 await checked(()=>{},'阻断',await api.freeze(bad));
 const structure=fixture();structure.context.components.push({...structure.context.components[0],id:'duplicate-copy'});
 const anti=await api.freeze(structure);
 assert(anti.payload.preflight.issues.some(x=>x.id==='anti-affinity'));
 const strict=fixture();strict.criteria.targets[0].method.confirmationWindowSeconds=0;
 await assert.rejects(()=>api.freeze(strict),/批准测量方法/);
 const missing=wizard.assess({scene:'bankCore',dataTb:80,capacityBasis:'planned',topology:'twoSiteThreeDc',rpoSeconds:0,rtoSeconds:60});
 assert.equal(missing.stage,'初筛方向／待核验');
 assert(missing.pending.some(e=>e.message.includes('异地异步')));
 const html=fs.readFileSync('index.html','utf8');
 const ids=[...html.match(/<details class="formula-card" id="implementationReview">([\s\S]+?)<\/details>/)[1].matchAll(/id="([^"]+)"/g)].map(m=>m[1]).concat('implementationReview');
 const elements=new Map(ids.map(id=>[id,{files:[],value:'',append(){},prepend(){},replaceChildren(){}}]));
 let blob;
 const reviewAtFixtureTime={...api,review:(freeze,index,files)=>api.review(freeze,index,files,now)};
 const sandbox={GoldenDBProjectReleaseReview:reviewAtFixtureTime,TextEncoder,Uint8Array,Blob,confirm:()=>true,setTimeout(){},
  URL:{createObjectURL(x){blob=x;},revokeObjectURL(){}},document:{getElementById:id=>elements.get(id),createElement:()=>({click(){},append(){}})}};
 vm.runInNewContext(fs.readFileSync('project-release-review-ui.js','utf8'),sandbox);
 const el=id=>elements.get(id);
 sandbox.GoldenDBProjectReleaseView.update(x.context.snapshot,()=>x);
 el('implementationScope').value=scope;el('implementationScope').onchange();
 el('loadImplementationCriteria').onclick();
 assert.equal(JSON.parse(el('implementationCriteria').value).schema,api.PILOT);
 assert.deepEqual(JSON.parse(el('implementationCriteria').value).loadTargets, recover.loadTargets());
 assert.deepEqual(JSON.parse(el('implementationCriteria').value).targets.map(t=>t.id),drillIds);
 el('implementationCriteria').value=JSON.stringify(api.criteriaTemplate(mode,scope));await el('freezeImplementation').onclick();
 assert.match(el('implementationReviewStatus').textContent,/仅供归档/);
 el('implementationCriteria').value=JSON.stringify(fieldFixture.criteria);await el('freezeImplementation').onclick();
 el('saveRecoveryTemplate').onclick();
 assert.deepEqual(JSON.parse(await blob.text()).fieldLoad,api.loadTemplate(await api.freeze(fieldFixture)));
 assert.deepEqual(JSON.parse(await blob.text()).capacityTrace,api.traceTemplate(await api.freeze(fieldFixture)));
 el('implementationCriteria').value=JSON.stringify(x.criteria);await el('freezeImplementation').onclick();
 el('saveImplementationPreflight').onclick();
 assert.equal(JSON.parse(await blob.text()).freezeSha256,f.sha256);
 el('saveRecoveryTemplate').onclick();
 assert.equal(JSON.parse(await blob.text()).benchBase.freezeSha256,f.sha256);
 const live=fill(f,e=>{e.dnSource=null;});
 const idx=enc(live.input);
 el('implementationEvidenceIndex').files=[{size:idx.length,arrayBuffer:async()=>idx.buffer}];
 el('implementationEvidenceFiles').files=live.files.map(file=>({name:file.name,size:file.bytes.length,arrayBuffer:async()=>file.bytes.buffer}));
 el('implementationEvidenceIndex').onchange();
 await el('checkImplementation').onclick();
 assert.equal(el('saveImplementationAssessment').disabled,false);
 el('saveImplementationAssessment').onclick();
 const exported=JSON.parse(await blob.text());
 assert.equal(exported.drillCoverage.measured,6);
 assert.equal(exported.measurements[0].runId,'run-host-loss');
 assert.equal(exported.measurements[0].build,f.payload.product.targetVersion);
 assert.equal(exported.measurements[0].originalSha256,live.input.records.find(r=>r.id==='host-loss').sha256);
 assert.equal(exported.canDeploy,false);assert.deepEqual(exported.measurements[0].rto,[60,120]);assert.equal(exported.measurements[0].rpo,undefined);
 el('implementationCriteria').oninput();
 assert.equal(el('saveImplementationAssessment').disabled,true);
 console.log('PASS preflight, 17+ positive/adverse checks, benchmark digest, structured drill and expert DOM flow');
})().catch(e=>{console.error(e);process.exitCode=1});
