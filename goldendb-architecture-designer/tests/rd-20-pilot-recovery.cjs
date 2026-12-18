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
(async()=>{
 const x=fixture(),f=await api.freeze(x);
 assert.equal(f.schema,api.PILOT_FREEZE);
 assert.equal(f.payload.preflight.staticStatus,'静态结构符合');
 assert.equal(f.payload.preflight.implementationReady,false);
 assert.equal(f.payload.preflight.fieldChecks.every(x=>x.status==='待核验'),true);
 const checked=async (change, expected, fz=f, benchmark)=>{
  const {input,files}=fill(fz,change,benchmark);
  const r=await api.review(fz,api.read(enc(input)),files,now);
  assert.equal(r.status,expected,JSON.stringify(r.issues));assert.equal(r.canDeploy,false);assert.equal(r.authenticated,false);return r;
 };
 const good=await checked(()=>{},'资料齐备，待独立签审');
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
 el('implementationCriteria').value=JSON.stringify(api.criteriaTemplate(mode,scope));await el('freezeImplementation').onclick();
 assert.match(el('implementationReviewStatus').textContent,/仅供归档/);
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
 assert.equal(exported.canDeploy,false);assert.deepEqual(exported.measurements[0].rto,[60,120]);assert.equal(exported.measurements[0].rpo,undefined);
 el('implementationCriteria').oninput();
 assert.equal(el('saveImplementationAssessment').disabled,true);
 console.log('PASS preflight, 17+ positive/adverse checks, benchmark digest, structured drill and expert DOM flow');
})().catch(e=>{console.error(e);process.exitCode=1});
