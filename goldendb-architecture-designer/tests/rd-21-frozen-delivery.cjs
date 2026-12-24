'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {createHash}=require('node:crypto');
const delivery=require('../project-delivery'),reader=require('../project-delivery-zip'),review=require('../project-release-review');
const e=new TextEncoder(),hash=b=>createHash('sha256').update(b).digest('hex');
const enc=x=>e.encode(typeof x==='string'?x:JSON.stringify(x));
const now='2026-12-01T10:00:00.000Z';
const later='2027-01-13T10:00:00.000Z';
const look=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
const app=fs.readFileSync('app.js','utf8');
const make={GoldenDBProjectDelivery:delivery,TextEncoder,Blob,Uint8Array,DataView,excelStyles:{title:1,header:2,body:3,default:0},xmlTextError:()=>null};
vm.runInNewContext(look(app,'function buildExcelTableSheet(', 'function buildExcelSheets(')+
 look(app,'function excelColumnName(', '// A read-only delivery view:')+
 look(app,'function buildFrozenDeliveryWorkbooks(', 'function clearPreparedExcel('),make);
const archive=async p=>new Uint8Array(await make.createZipBlob(p,'application/zip').arrayBuffer());
const sheet=(name,rows)=>make.buildExcelTableSheet({name,title:'SYNTHETIC',headers:['字段','值'],widths:[32,72],dataRows:rows});
let datum;
make.getCurrentPlanForAction=()=>datum;
make.buildExcelSheets=()=>{
 const {hosts,context}=fixture();
 const table=(name,dataRows)=>make.buildExcelTableSheet({name,title:'SYNTHETIC',headers:Array(11).fill('字段'),widths:Array(11).fill(24),dataRows});
 return [table('服务器清单',hosts.map(h=>[h.id,'','','','','','',0,1,1,0])),
  table('组件实例',context.components.map(c=>[c.hostId,'','','','',c.type,'',c.role,'','',''])),
  sheet('风险水位',[['标记','仅测试']])];
};
make.buildConciseExcelSheets=(_d,s)=>[s[0]];
const wb=async f=>{
 const mixed=make.buildWorksheetXml(sheet('筛选与合并',[['DN','fixture']]));
 assert.match(mixed,/<sheetData>[\s\S]*<\/sheetData><autoFilter ref="[^"]+"\/><mergeCells /,
  'OOXML worksheets must serialize autoFilter before mergeCells');
 const w=make.buildFrozenDeliveryWorkbooks(datum,f);
 return {concise:new Uint8Array(await w.concise.arrayBuffer()),full:new Uint8Array(await w.full.arrayBuffer())};
};
const contract=(extended=false)=>{
 const c=review.criteriaTemplate('local2az','replacement',true,extended);
 Object.assign(c,{changeId:'CHG-A',approvalRecord:'APPROVED-REF',approvalSha256:hash(enc('approved targets')),requireSameCenterDnRebuild:false});
 Object.assign(c.pilot,{deployment:'physical-v6-rowstore',buildSupportRef:'fixture',buildSupportSha256:hash(enc('support original'))});
 for(const t of c.targets){
  Object.assign(t,{rpoTargetSeconds:0,rtoTargetSeconds:120});
  Object.assign(t.method,{probeId:'app-rw',intervalSeconds:30,steadyWindows:1,minRequests:4,minGoodPerSecond:1,maxP99Ms:200,maxErrorsPermille:10,confirmationWindowSeconds:300});
 }
 return c;
};
const fixture=()=>{
 const ids=['A&1','B2'], hosts=ids.map(id=>({id,spec:{cores:16}}));
 const components=ids.flatMap((hostId,i)=>['DN','GTM'].map(type=>({id:type+hostId,hostId,zone:String(i),group:'T1-'+type,tenantId:'T1',type,role:i?'S1':'M'})));
 return {criteria:contract(),scope:'replacement',hosts,context:{entry:'business',structuralStatus:'passed',components,snapshot:{environment:'production',mode:'local2az',
  product:{productId:'goldendb-v6',targetVersion:'6.2.1-fixture'},tenantPlans:[{isDistributed:true}],reserve:0.35},
  demands:ids.map(id=>({id,complete:true})),performanceInstances:components.map(c=>({instanceId:c.id,known:true})),
  hostZones:ids.map((id,i)=>({id,zone:String(i)}))},
  production:{status:'待独立核验',materialsComplete:true},rebuild:{gaps:0,unknown:0},
  material:{infrastructure:{hosts:ids.map(id=>({id}))},topology:{hosts:ids.map((id,i)=>({id,physicalId:'AS'+i,azId:'AZ'+i,rackId:'R'+i})),
   azs:ids.map((_,i)=>({id:'AZ'+i,dcId:'DC'+i})),dcs:ids.map((_,i)=>({id:'DC'+i,region:'same-city'})),
   racks:ids.map((_,i)=>({id:'R'+i,powerDomain:'P'+i,networkDomain:'N'+i}))}}};
};
function materials(f){
 const i=review.template(f), files=[];
 const bench=review.benchmarkTemplate(f);
 Object.assign(bench,{runId:'BENCH-FIXTURE',benchRevision:'sample',driverBuild:'fixture',configSha256:'1'.repeat(64),datasetSeed:7,terminals:2,rawBundleSha256:hash(enc('raw'))});
 for(const w of bench.workloads)Object.assign(w,{workload:'smallbank',seconds:60,successes:600,errors:0,p99Ms:20});
 for(const r of i.records){
  const tag=i.measurements.find(m=>m.id===r.id);
  let body=({'recovery-targets':'approved targets','build-support':'support original','synthetic-benchmark':bench,'synthetic-benchmark-raw':'raw',
    cutover:'SYNTHETIC: signed procedure source, no real target'})[r.id]??r.id;
  if(tag){
   const w=review.recoveryTemplate(f,r.id), a='2026-12-01T08:00:00.000Z', b='2026-12-01T08:00:30.000Z';
   const identity={requestId:'one',idempotencyKey:'one',gtid:'one',gtmGroup:'T1-GTM'};
   tag.runId='run-'+r.id;
   body={...w,runId:tag.runId,probeId:'app-rw',faultAt:a,endedAt:b,clockSource:'test UTC',appSource:'test app',gtmSource:'test GTM',dnSource:'test DN',
    confirmationStart:'2026-12-01T07:55:00.000Z',confirmationCount:1,probeWindows:[{startAt:a,endAt:b,attempts:60,successes:60,p99Ms:20}],
    confirmed:[{...identity,confirmedAt:a,dnGroups:['T1-DN']}],observed:[{...identity,checkedAt:b,app:'committed',gtm:'committed',effectCount:1,dnResults:[{groupId:'T1-DN',result:'committed'}]}]};
  }
  const bytes=enc(body),name=r.id+'.data';
  Object.assign(r,{fileName:name,sha256:hash(bytes),observedAt:'2026-12-01T09:00:00Z',validUntil:'2027-01-12T10:00:00Z',source:'TEST original',owner:'TEST QA'});
  files.push({name,bytes});
 }
 return {index:i,files};
}
// Each scenario uses independent v3 originals. Always rebuild the file digest after edits.
async function reconciliationPackage(f,workbooks,isolation=false){
 const source=materials(f);
 for(const {id} of source.index.measurements){
  const tag=source.index.records.find(r=>r.id===id);
  const file=source.files.find(x=>x.name===tag.fileName);
  const e=review.read(file.bytes),runId=e.runId;
  e.schema='goldendb-business-recovery-v3';
  e.confirmationCount=2;
  const second={requestId:'two',idempotencyKey:'two',gtid:'two'};
  e.confirmed.push({...e.confirmed[0],...second,confirmedAt:e.confirmationStart});
  e.observed.push({...e.observed[0],...second});
  e.applicationRegister={sourceRef:'synthetic app',runId,startAt:e.confirmationStart,endAt:e.faultAt,count:2,
   rows:e.confirmed.map(({requestId,idempotencyKey,confirmedAt})=>({requestId,idempotencyKey,confirmedAt,tenantId:'T1'}))};
  e.participantRegister={sourceRef:'synthetic coordinator',runId,
   rows:e.confirmed.map(({requestId,gtid,gtmGroup,dnGroups})=>({requestId,gtid,gtmGroup,dnGroups,tenantId:'T1'}))};
  e.postingRegister={sourceRef:'synthetic postings',runId,rows:e.observed.map(({requestId,idempotencyKey,checkedAt})=>
   ({requestId,idempotencyKey,checkedAt,postingIds:['entry-'+requestId],reversedPostingIds:[]}))};
  if(isolation){
   switch(id){
    case 'host-loss':e.postingRegister.runId=null;e.postingRegister.rows[0].postingIds=[];break;
    case 'site-a-loss':e.applicationRegister.runId='other';e.participantRegister.runId='different';e.postingRegister.runId='third';break;
    case 'site-b-loss':e.endedAt=null;e.observed.push({...e.observed[1]});break;
    case 'network-partition':e.confirmed.pop();e.participantRegister.rows[1].dnGroups=['other'];break;
    case 'backup-restore':e.confirmed.pop();e.observed[1].gtid=e.participantRegister.rows[1].gtid=e.observed[0].gtid;break;
    case 'rollback-before-write':e.observed.pop();e.postingRegister.rows.shift();break;
    case 'rollback-after-write':e.observed.reverse();e.postingRegister.rows.reverse();break;
   }
  }else switch(id){
   case 'host-loss':e.observed.reverse();break;
   case 'site-a-loss':e.confirmed.pop();break;
   case 'site-b-loss':e.observed.push({...e.observed[0]});break;
   case 'network-partition':e.confirmed.pop();e.participantRegister.rows[0].gtid='other';break;
   case 'backup-restore':e.postingRegister.runId='wrong-run';break;
   case 'rollback-before-write':e.observed.pop();e.postingRegister.rows.shift();break;
   case 'rollback-after-write':e.postingRegister.rows[1].postingIds=[];break;
  }
  file.bytes=enc(e);tag.sha256=hash(file.bytes);
 }
 const built=await delivery.build({frozen:f,workbooks,...source,allowOriginals:true,at:now});
 assert.equal(built.manifest.stage,'draft');
 const bytes=await archive(built.parts);
 const {report}=await delivery.inspect(bytes,{purpose:'history',now});
 assert.equal(report.status,'阻断');assert(!report.canDeploy);
 const byId=id=>report.measurements.find(r=>r.id===id);
 if(isolation){
  assert.deepEqual(report.measurements.map(r=>r.status),['待核验','阻断','阻断','阻断','阻断','待核验','测量符合，待独立签审']);
  assert.equal(byId('host-loss').reconciliation.excluded.postings,'missing-run');
  assert.equal(Object.keys(byId('site-a-loss').reconciliation.excluded).length,3);
  assert.deepEqual(byId('site-b-loss').reconciliation.firstDuplicate.observed,[2,3]);
  assert(report.measurements.every(r=>r.id==='site-b-loss'?!r.rto:r.rto[0]===30));
  assert(report.measurements.every(r=>r.id==='rollback-after-write'?r.rpo[0]===0:!r.rpo&&!r.matchedPostingRequests));
  return {bytes,report,source};
 }
 assert(report.measurements.every(r=>r.rto[0]===30));
 assert.equal(byId('host-loss').matchedPostingRequests,2);
 assert(report.measurements.every(r=>r.id==='host-loss'?r.rpo[0]===0:r.rpo===undefined));
 assert.equal(byId('site-a-loss').status,'待核验');assert(!byId('site-a-loss').rpo);
 assert.equal(byId('site-b-loss').reconciliation.duplicates.observed,1);
 for(const id of ['site-b-loss','network-partition','backup-restore','rollback-after-write']){
  assert.equal(byId(id).status,'阻断');assert.equal(byId(id).matchedPostingRequests,undefined);
 }
 assert.equal(byId('backup-restore').reconciliation.postings,undefined);
 assert.equal(byId('rollback-before-write').reconciliation.common,0);
 assert.equal(byId('rollback-before-write').status,'待核验');
 return {bytes,report};
}
const baseline=(p,opts={})=>({schema:delivery.BASELINE,purpose:'current',approvedOrder:p.manifest.changeId,packageChangeId:p.manifest.changeId,
 freezeSha256:p.manifest.freezeSha256,manifestSha256:p.manifestSha256,...opts});
(async()=>{
 datum=fixture().context.snapshot;
 const f=await review.freeze(fixture()),workbooks=await wb(f),m=materials(f);
 const p=await delivery.build({frozen:f,workbooks,...m,allowOriginals:true,at:now});
 const bytes=await archive(p.parts), draft=await delivery.build({frozen:f,workbooks,at:now}),draftBytes=await archive(draft.parts);
 assert.equal(p.manifest.stage,'review');assert.equal(draft.manifest.stage,'draft');
 // Exercise all boundary cases in one test run using synthetic files.
 const reconciliation=await reconciliationPackage(f,workbooks);
 const isolation=await reconciliationPackage(f,workbooks,true);
 const windowCase=materials(f);
 for(const [id,failures,length] of [['host-loss',3,6],['site-a-loss',3,3],['site-b-loss',4,4],
    ['network-partition',0,6],['backup-restore',4,5]]){
  const tag=windowCase.index.records.find(r=>r.id===id);
  const file=windowCase.files.find(x=>x.name===tag.fileName);
  const ev=review.read(file.bytes),stamp=s=>new Date(Date.parse(ev.faultAt)+s*1000).toISOString();
  ev.endedAt=stamp(180);
  ev.probeWindows=Array.from({length},(_,j)=>({startAt:stamp(30*j),endAt:stamp(30*(j+1)),attempts:60,
   successes:j<failures?0:60,p99Ms:j<failures?null:20}));
  if(id==='network-partition'){
   ev.probeWindows[1].startAt=stamp(29);ev.confirmationCount=2;ev.observed[0].effectCount=2;
  }
  file.bytes=enc(ev);tag.sha256=hash(file.bytes);
 }
 const timing=await delivery.build({frozen:f,workbooks,...windowCase,allowOriginals:true,at:now});
 assert.equal(timing.manifest.stage,'draft');
 const timingBytes=await archive(timing.parts);
 const timingReview=(await delivery.inspect(timingBytes,{purpose:'history',now})).report;
 assert.equal(timingReview.status,'阻断');assert(!timingReview.canDeploy);
 const [limit,short,expired,overlap,late]=timingReview.measurements;
 assert.deepEqual(limit.rto,[120,120]);assert.equal(short.status,'待核验');
 assert.equal(short.probePrefix.continuousSeconds,90);assert.equal(expired.status,'阻断');
 assert.equal(expired.probePrefix.continuousSeconds,120);
 assert.equal(overlap.status,'阻断');assert.match(overlap.probePrefix.reason,/重叠/);
 assert(!overlap.rpo&&!overlap.rto);assert.equal(late.probePrefix.firstQualifiedSeconds,150);
 assert.equal(late.status,'阻断');assert(!late.rto);
 // Recompute the actual original digest to isolate identity errors from byte corruption.
 const divergent=materials(f);
 const tag=divergent.index.records.find(r=>r.id==='host-loss');
 const raw=divergent.files.find(file=>file.name===tag.fileName);
 const evidence=review.read(raw.bytes);
 evidence.runId='unrelated-run';raw.bytes=enc(evidence);tag.sha256=hash(raw.bytes);
 const conflict=await delivery.build({frozen:f,workbooks,...divergent,allowOriginals:true,at:now});
 assert.equal(conflict.manifest.stage,'draft');
 const conflictBytes=await archive(conflict.parts);
 const rejected=await delivery.inspect(conflictBytes,{purpose:'history',now});
 assert.equal(rejected.report.status,'阻断');assert(!rejected.canDeploy);
 assert.match(rejected.report.issues[0].message,/运行编号/);
 assert(!rejected.report.measurements[0].rto&&rejected.report.measurements[1].rto);
 const inconsistent=structuredClone(f);
 inconsistent.payload.preflight.product.targetVersion='DIFFERENT';
 inconsistent.sha256=hash(enc(require('../dn-capacity-matching').canonical(inconsistent.payload)));
 await assert.rejects(()=>delivery.build({frozen:inconsistent,workbooks,at:now}),/冻结校验失败/);
 assert.equal(p.manifest.entries.length,22);
 assert.equal(reader.read(bytes).size,p.manifest.entries.length+1);
 const inspect=(b,base=baseline(p),purpose='current',date=now)=>delivery.inspect(b,{baseline:base,purpose,now:date});
 const ok=await inspect(bytes);assert.match(ok.status,/当前工单基线匹配，待独立签审/);assert.equal(ok.canDeploy,false);assert.equal(ok.authenticated,false);
 assert.match((await inspect(bytes,null,'history')).status,/历史只读/);
 const legacy=ok.report.drillCoverage;
 assert.equal(legacy.measured,7);
 assert.deepEqual(legacy.rows.filter(r=>r.status==='未纳入冻结').map(r=>r.id),['operator-error-recovery','metro-failback']);
 const expanded=await review.freeze({...fixture(),criteria:contract(true)});
 const extBooks=await wb(expanded),extMaterials=materials(expanded);
 const replay=async files=>{
  const pack=await delivery.build({frozen:expanded,workbooks:extBooks,index:extMaterials.index,files,allowOriginals:true,at:now});
  const data=await archive(pack.parts);
  const result=await delivery.inspect(data,{purpose:'history',now});
  assert(!result.canDeploy&&!result.report.drillCoverage.approved);
  return {data,report:result.report,stage:result.manifest.stage};
 };
 const complete=await replay(extMaterials.files);
 const partial=await replay(extMaterials.files.filter(t=>t.name!=='operator-error-recovery.data'));
 assert.equal(complete.stage,'review');assert.equal(partial.stage,'draft');
 assert.equal(complete.report.drillCoverage.measured,9);
 assert.equal(partial.report.drillCoverage.measured,8);
 assert.match(review.coverageText(partial.report.drillCoverage),/误操作恢复（待补原件）/);
 for(const id of ['rollback-before-write','rollback-after-write','metro-failback','backup-restore']){
  assert.equal(partial.report.drillCoverage.rows.find(t=>t.id===id).status,'测量符合，待独立签审');
 }
 assert.match(review.fieldLoadText(complete.report)[0],/旧冻结/);
 const criteria=review.fieldCriteriaTemplate('local2az','replacement');
 for(const [i,t] of criteria.loadTargets.entries())Object.assign(t,{probeId:'business',intervalSeconds:30,
  startAt:'2026-12-01T07:0'+i+':00Z',endAt:'2026-12-01T07:0'+(i+1)+':00Z',
  minGoodPerSecond:33,maxErrorsPermille:10,maxP99Ms:200});
 const loadFreeze=await review.freeze({...fixture(),criteria:{...contract(true),drillProfile:criteria.drillProfile,loadTargets:criteria.loadTargets}});
 const loadBooks=await wb(loadFreeze),samples={};
 for(const variant of ['complete','gap','blocked','conflict','missing','unbound','split','partial-end','multiple']){
  const {index,files}=materials(loadFreeze);
  const field=review.loadTemplate(loadFreeze);
  field.capacitySha256=hash(enc('capacity'));
  for(const [i,w] of field.workloads.entries()){
   const t=criteria.loadTargets[i],mid=t.startAt.replace(':00Z',':30Z');
   Object.assign(w,{runId:'TEST-'+i,sourceRef:'SYNTHETIC TEST ONLY'});
   if(i)Object.assign(w,{batchStartAt:t.startAt,batchEndAt:t.endAt});
   w.windows=[{startAt:t.startAt,endAt:mid,attempts:1000,successes:990,p99Ms:200},
    {startAt:mid,endAt:t.endAt,attempts:1000,successes:1000,p99Ms:variant==='blocked'&&i?201:180}];
   if(i&&variant==='gap')w.windows.shift();
  }
  const trace=review.traceTemplate(loadFreeze);
  trace.capacitySha256=field.capacitySha256;
  trace.workloads=field.workloads.map(w=>({...w,windows:w.windows.map(v=>({
   startAt:v.startAt,endAt:v.endAt,errors:v.attempts-v.successes,successMs:[[v.p99Ms,v.successes]]
  }))}));
  if(variant==='conflict')trace.workloads[1].windows[1].successMs=[[179,1000]];
  if(variant==='missing')trace.workloads[1].windows.shift();
  const peak=trace.workloads[1];
  if(variant==='unbound')peak.runId=null;
  if(variant==='split'){peak.windows.pop();field.workloads[1].windows.shift();}
  if(variant==='partial-end'){peak.batchStartAt=null;peak.batchEndAt=peak.windows[0].endAt;}
  if(variant==='multiple'){peak.windows[0].errors=9;peak.windows[1].successMs=[[179,1000]];}
  const source=files.find(t=>t.name==='capacity-trace.data');
  source.bytes=enc(trace);
  index.records.find(t=>t.id==='capacity-trace').sha256=hash(source.bytes);
  const original=files.find(t=>t.name==='field-load.data');
  original.bytes=enc(field);
  index.records.find(t=>t.id==='field-load').sha256=hash(original.bytes);
  const pack=await delivery.build({frozen:loadFreeze,workbooks:loadBooks,index,files,allowOriginals:true,at:now});
  const data=await archive(pack.parts);
  const result=await delivery.inspect(data,{purpose:'history',now});
  assert.equal(result.report.fieldLoad.status,({gap:'待核验',split:'待核验',blocked:'阻断'})[variant]||'测量符合，待独立签审');
  assert.equal(result.manifest.stage,variant==='complete'?'review':'draft');
  assert.equal(result.report.drillCoverage.measured,9);
  assert(!result.canDeploy);
  const expiredLoad=await delivery.inspect(data,{purpose:'history',now:later});
  assert.equal(expiredLoad.report.fieldLoad.status,'阻断');
  assert.equal(result.report.capacityTrace.status,({complete:'窗口一致',gap:'待核验',blocked:'阻断',missing:'待核验',conflict:'阻断',unbound:'待核验',split:'待核验','partial-end':'阻断',multiple:'阻断'})[variant]);
  assert.equal(expiredLoad.report.capacityTrace.status,'阻断');
  const audit=result.report.capacityTrace.rows[1];
  if(variant==='unbound'){assert.equal(audit.matched,0);assert.match(audit.message,/采集侧运行编号/);}
  if(variant==='split'){assert.deepEqual(audit.coverage.missingTrace,[2]);assert.deepEqual(audit.coverage.missingSummary,[1]);}
  if(variant==='partial-end')assert.match(audit.message,/跑批时间/);
  if(variant==='multiple')assert.deepEqual(audit.coverage.conflicts,[1,2]);
  samples[variant]={data,report:{fieldLoad:result.report.fieldLoad,capacityTrace:result.report.capacityTrace}};
 }
 const expiredDrills=await delivery.inspect(complete.data,{purpose:'history',now:later});
 assert.equal(expiredDrills.report.drillCoverage.measured,0);
 assert(expiredDrills.report.drillCoverage.rows.every(t=>t.status==='阻断'));
 assert.match((await inspect(bytes,baseline(p,{purpose:'rollback',approvedOrder:'RB-NEW'}),'rollback')).status,/回退工单基线匹配/);
 assert.match((await inspect(bytes,baseline(p,{purpose:'rollback'}),'rollback')).status,/基线不匹配/);
 assert.match((await inspect(bytes,baseline(p),'current',later)).status,/待补或过期/);
 const b=fixture();b.criteria.changeId='CHG-B';
 const f2=await review.freeze(b),p2=await delivery.build({frozen:f2,workbooks:await wb(f2),at:now});
 assert.match((await inspect(bytes,baseline(p2))).status,/基线不匹配/);
 assert.match((await inspect(draftBytes,baseline(draft))).status,/待补或过期/);
 assert.match((await inspect(bytes,{...baseline(p),manifestSha256:'a'.repeat(64)})).status,/基线不匹配/);
 await assert.rejects(()=>delivery.build({frozen:f,workbooks:{concise:workbooks.full,full:workbooks.concise},at:now}),/精简／完整/);
 await assert.rejects(()=>delivery.build({frozen:f2,workbooks,at:now}),/与当前冻结/);
 await assert.rejects(()=>delivery.build({frozen:f,workbooks,...m,at:now}),/确认/);
 await assert.rejects(()=>delivery.build({frozen:f,workbooks,...m,files:[...m.files,{name:'unrelated',bytes:enc('x')}],allowOriginals:true,at:now}),/未在索引/);
 const copied=()=>p.parts.map(x=>({...x}));
 const mutate=async(fn,editManifest)=>{
  const parts=copied(),manifest=structuredClone(p.manifest);fn(parts,manifest);
  if(editManifest)parts[0].content=enc(manifest);
  return archive(parts);
 };
 await assert.rejects(()=>mutate(a=>a.pop()).then(inspect),/数量不一致/);
 await assert.rejects(()=>mutate(a=>a.push({path:'data/sneaky.svg',content:enc('x')})).then(inspect),/数量不一致/);
 await assert.rejects(()=>mutate(a=>a.push(a[1])).then(inspect),/重复/);
 await assert.rejects(()=>mutate(a=>a[1].path='../bad.bin').then(inspect),/路径/);
 await assert.rejects(()=>mutate(a=>a[1].path='data/FREEZE.JSON').then(inspect),/路径/);
 await assert.rejects(()=>mutate((a,m)=>m.entries[1].role=m.entries[0].role,true).then(inspect),/角色／路径重复/);
 await assert.rejects(()=>mutate(a=>a.find(i=>i.path===delivery.types.full).content=workbooks.concise).then(inspect),/大小不同或摘要不符/);
 await assert.rejects(()=>mutate((a,m)=>{
  const file=a.find(x=>x.path===delivery.types.logical);
  file.content=enc('mixed diagram');
  Object.assign(m.entries.find(e=>e.role==='logical'),{bytes:file.content.length,sha256:hash(file.content)});
 },true).then(inspect),/与冻结重新生成/);
 // A changed but well-formed manifest is not the approved independent baseline.
 const rewritten=await mutate((_a,m)=>m.createdAt='2026-12-01T09:59:00.000Z',true);
 assert.match((await inspect(rewritten)).status,/基线不匹配/);
 const damaged=bytes.slice();damaged[200]^=1;await assert.rejects(()=>inspect(damaged),/CRC/);
 const attrs=bytes.slice();const dv=new DataView(attrs.buffer);dv.setUint32(dv.getUint32(attrs.length-6,true)+38,0xa1ff0000,true);
 await assert.rejects(()=>inspect(attrs),/扩展元数据/);
 const parts=reader.read(bytes);assert.match(new TextDecoder().decode(parts.get(delivery.types.physical)),/A&amp;1/);
 assert.match(new TextDecoder().decode(parts.get(delivery.types.runbook)),/首次目标写入或外部效果之后/);
 const html=fs.readFileSync('index.html','utf8'), ids=[...html.matchAll(/id="(deliveryReview[^"]+|checkFrozenDelivery)"/g)].map(m=>m[1]);
 const el=new Map(ids.map(id=>[id,{files:[],value:'',textContent:'',children:[],replaceChildren(){this.children=[];},append(x){this.children.push(x);}}]));
 const reviewUI={TextEncoder,Uint8Array,GoldenDBProjectDelivery:{...delivery,inspect:(b,o)=>delivery.inspect(b,{...o,now})},GoldenDBProjectReleaseReview:review,
  document:{getElementById:id=>el.get(id),createElement:()=>({append(){}})}};
 el.get('deliveryReviewPurpose').value='history';
 vm.runInNewContext(fs.readFileSync('project-delivery-readonly-ui.js','utf8'),reviewUI);
 const details=el.get('deliveryReviewDetails');
 el.get('deliveryReviewFile').files=[{size:isolation.bytes.length,arrayBuffer:async()=>isolation.bytes.buffer}];
 el.get('deliveryReviewFile').onchange();await el.get('checkFrozenDelivery').onclick();
 const expectedLines=isolation.report.measurements.map(review.measurementText);
 const visibleLines=box=>box.children.map(p=>p.textContent).filter(t=>expectedLines.includes(t));
 assert.deepEqual(visibleLines(details),expectedLines);
 el.get('deliveryReviewFile').files=[{size:bytes.length,arrayBuffer:async()=>bytes.buffer}];el.get('deliveryReviewFile').onchange();
 await el.get('checkFrozenDelivery').onclick();
 assert.match(el.get('deliveryReviewStatus').textContent,/历史只读/);
 assert(!details.children.some(p=>/未计入|首例为第/.test(p.textContent)));
 el.get('deliveryReviewPurpose').value='current';el.get('deliveryReviewPurpose').onchange();
 assert(el.get('checkFrozenDelivery').disabled);
 el.get('deliveryReviewBaseline').value=JSON.stringify(baseline(p));el.get('deliveryReviewBaseline').oninput();
 await el.get('checkFrozenDelivery').onclick();
 assert.match(el.get('deliveryReviewStatus').textContent,/当前工单基线匹配/);
 // Exercise prepare, resume, and revocation with independent UI state and the app byte writers.
 const block=html.match(/<details class="formula-card" id="implementationReview">([\s\S]+?)<\/details>/)[1];
 const coreIds=[...block.matchAll(/id="([^"]+)"/g)].map(x=>x[1]).concat('implementationReview');
 const uiCore=new Map(coreIds.map(id=>[id,{files:[],value:'',textContent:'',hidden:true,checked:false,children:[],
    replaceChildren(){this.children=[];},append(x){this.children.push(x);},prepend(x){this.children.unshift(x);},
    removeAttribute(k){delete this[k];}}]));
 let lastExport, revoked=0;
 const binaryFile=bytes=>({size:bytes.length,arrayBuffer:async()=>bytes.buffer});
 const dom={TextEncoder,Uint8Array,Blob,confirm:()=>true,setTimeout(){},
  URL:{createObjectURL(blob){lastExport=blob;return 'blob:sandbox';},revokeObjectURL(){revoked++;}},
  GoldenDBProjectReleaseReview:{...review,review:(f,i,v)=>review.review(f,i,v,now)},GoldenDBProjectDelivery:{...delivery,build:input=>delivery.build({...input,at:now})},
  document:{getElementById:id=>uiCore.get(id),createElement:()=>({click(){},append(){}})}};
 const X=id=>uiCore.get(id), live=fixture();
 vm.runInNewContext(fs.readFileSync('project-release-review-ui.js','utf8'),dom);
 reviewUI.GoldenDBProjectReleaseView=dom.GoldenDBProjectReleaseView;
 dom.GoldenDBDeliveryReadOnly=reviewUI.GoldenDBDeliveryReadOnly;
 dom.GoldenDBProjectReleaseView.update(live.context.snapshot,()=>({...live,makeDelivery:f=>make.buildFrozenDeliveryWorkbooks(datum,f),
   deliveryZip:v=>make.createZipBlob(v,'application/zip')}));
 X('implementationScope').value='replacement';X('implementationScope').onchange();
 X('implementationCriteria').value=JSON.stringify(live.criteria);
 await X('freezeImplementation').onclick();
 assert.equal(dom.GoldenDBProjectReleaseView.activeFreeze(),f.sha256);
 await el.get('checkFrozenDelivery').onclick();
 assert.match(el.get('deliveryReviewStatus').textContent,/当前工单基线匹配/);
 // The same fixture also generates historical packages using the archived R17 runtime.
 const comparison=el.get('deliveryReviewPlacement');
 if(delivery.comparePlacement)assert.match(comparison.children[0].textContent,/冻结摘要一致/);
 await X('buildFrozenDelivery').onclick();
 assert.equal(X('downloadFrozenDelivery').hidden,false);
 assert.match(X('deliveryBuildStatus').textContent,/仅评审草案/);
 assert.equal((await inspect(new Uint8Array(await lastExport.arrayBuffer()),null,'history')).manifest.stage,'draft');
 X('implementationEvidenceIndex').files=[binaryFile(enc(m.index))];X('implementationEvidenceIndex').onchange();
 assert.equal(X('downloadFrozenDelivery').hidden,true);assert.equal(revoked,1);
 await X('buildFrozenDelivery').onclick();assert.match(X('deliveryBuildStatus').textContent,/先核对/);
 X('implementationCriteria').oninput();assert.equal(X('buildFrozenDelivery').disabled,true);
 assert.equal(dom.GoldenDBProjectReleaseView.activeFreeze(),null);
 assert.equal(el.get('deliveryReviewStatus').textContent,'');
 if(delivery.comparePlacement)assert.equal(comparison.children.length,0);
 await el.get('checkFrozenDelivery').onclick();
 assert.match(el.get('deliveryReviewStatus').textContent,/仅历史只读/);
 // Exercise the actual assessment download, then compare with the independently reopened ZIP.
 X('implementationCriteria').value=JSON.stringify(live.criteria);
 await X('freezeImplementation').onclick();
 X('implementationEvidenceIndex').files=[binaryFile(enc(isolation.source.index))];
 X('implementationEvidenceFiles').files=isolation.source.files.map(({name,bytes})=>({...binaryFile(bytes),name}));
 X('implementationEvidenceIndex').onchange();
 await X('checkImplementation').onclick();
 assert.deepEqual(visibleLines(X('implementationReviewDetails')),expectedLines);
 X('saveImplementationAssessment').onclick();
 const assessment=JSON.parse(await lastExport.text());
 assert.deepEqual(assessment.measurements,isolation.report.measurements);
 assert.deepEqual(assessment.issues,isolation.report.issues);
 X('implementationEvidenceFiles').onchange();
 assert(X('saveImplementationAssessment').disabled);
 assert.equal(X('implementationReviewDetails').children.length,0);
 console.log('PASS T16 seven run isolation scenarios agree across both panels, JSON download and ZIP replay');
 if(process.env.REMEDIATION_TEST_OUTPUT){
  const d=process.env.REMEDIATION_TEST_OUTPUT;fs.mkdirSync(d,{recursive:true});
  fs.writeFileSync(path.join(d,'synthetic-project.zip'),bytes);
  for(const [key,v] of Object.entries(samples))fs.writeFileSync(path.join(d,'load-'+key+'.zip'),v.data);
  fs.writeFileSync(path.join(d,'field-results.json'),JSON.stringify(Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,v.report])),null,2)+'\n');
  fs.writeFileSync(path.join(d,'expanded.zip'),complete.data);
  fs.writeFileSync(path.join(d,'missing.zip'),partial.data);
  fs.writeFileSync(path.join(d,'coverage.json'),JSON.stringify({legacy,complete:complete.report.drillCoverage,partial:partial.report.drillCoverage},null,2)+'\n');
  fs.writeFileSync(path.join(d,'isolation-cases.zip'),isolation.bytes);
  fs.writeFileSync(path.join(d,'isolation-review.json'),JSON.stringify(assessment,null,2)+'\n');
  fs.writeFileSync(path.join(d,'reconciliation-cases.zip'),reconciliation.bytes);
  fs.writeFileSync(path.join(d,'reconciliation-review.json'),JSON.stringify(reconciliation.report,null,2)+'\n');
  fs.writeFileSync(path.join(d,'window-cases.zip'),timingBytes);
  fs.writeFileSync(path.join(d,'window-review.json'),JSON.stringify(timingReview,null,2)+'\n');
  fs.writeFileSync(path.join(d,'conflicting-run.zip'),conflictBytes);
  fs.writeFileSync(path.join(d,'drill-review.json'),JSON.stringify({normal:ok.report,conflict:rejected.report},null,2)+'\n');
  fs.writeFileSync(path.join(d,'synthetic-full.xlsx'),workbooks.full);
  fs.writeFileSync(path.join(d,'synthetic-concise.xlsx'),workbooks.concise);
 }
 console.log('PASS actual app ZIP/XLSX serialization, draft/complete, baseline/rollback/expiry, mixed/missing package and read-only UI');
})().catch(e=>{console.error(e);process.exitCode=1});
