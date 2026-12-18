const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const output=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/fixed-constraints');fs.mkdirSync(output,{recursive:true});vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../leader-balance.js'),'utf8'));vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../fixed-planner.js'),'utf8'));const api=global.GoldenDBFixed,base=api.defaults,checks=[];const check=(name,fn)=>{try{fn();checks.push({name,pass:true});}catch(e){checks.push({name,pass:false,error:e.message});}};
let final;
check('exact-case-total-and-shards',()=>{final=api.plan(base);assert(final.audit.passed);assert.equal(final.total,212);assert.deepEqual(final.summary,{DN:168,CN:18,GTM:18,'管理':6,'运维CN':2});assert.deepEqual(final.config.tenants.map(t=>t.shards),[24,3,1]);assert.equal(final.requiredServers,60);assert.equal(final.freeHosts,0);});
check('independent-instance-enumeration',()=>{const expected=[];base.tenants.forEach((t,i)=>{let id='T'+(i+1);for(let j=1;j<=6;j++){expected.push(id+'-CN'+j,id+'-GTM-R'+j);for(let g=1;g<=t.shards;g++)expected.push(id+'-DN-G'+g+'-R'+j);}});for(let j=1;j<=6;j++)expected.push('MGR-R'+j);expected.push('OPS-CN1','OPS-CN2');const actual=final.hosts.flatMap(h=>h.components.map(t=>t.id));assert.equal(new Set(actual).size,212);assert.deepEqual(actual.sort(),expected.sort());});
check('independent-sites-density-and-isolation',()=>{for(const site of [0,1]){const hs=final.hosts.filter(h=>h.site===site);assert.equal(hs.length,30);assert.equal(hs.filter(h=>h.pool==='DN共享池').length,21);assert.equal(hs.filter(h=>h.pool.includes('CN/GTM')).length,5);const ts=hs.flatMap(h=>h.components);assert.equal(ts.filter(t=>t.type==='DN').length,84);assert.equal(ts.filter(t=>t.type==='CN').length,9);assert.equal(ts.filter(t=>t.type==='GTM').length,9);assert.equal(ts.filter(t=>t.type==='管理').length,3);assert.equal(ts.filter(t=>t.type==='运维CN').length,1);}for(const h of final.hosts){assert(h.components.length<=4);assert.equal(new Set(h.components.map(t=>t.group)).size,h.components.length);assert(!h.components.some(t=>t.role==='主'&&h.site!==0));if(h.components.some(t=>['管理','运维CN'].includes(t.type)))assert.equal(h.components.length,1);if(h.components.some(t=>t.type==='DN'))assert(h.components.every(t=>t.type==='DN'));}});
check('each-primary-and-three-replicas-per-site',()=>{for(const t of base.tenants.map((x,i)=>({...x,id:'T'+(i+1)}))){const all=final.hosts.flatMap(h=>h.components.map(c=>({...c,host:h.id,az:h.site}))).filter(c=>c.tenant===t.id);for(let g=1;g<=t.shards;g++){const cs=all.filter(c=>c.group===t.id+'-DN-G'+g);assert.equal(cs.length,6);assert.equal(cs.filter(c=>c.role==='主').length,1);assert.equal(cs.filter(c=>c.az===0).length,3);assert.equal(new Set(cs.map(c=>c.host)).size,6);}assert.equal(all.filter(c=>c.type==='GTM'&&c.role==='主').length,1);}});
check('cn-isolation-proven-68-required',()=>{const r=api.plan({...base,shareCn:false});assert.equal(r.requiredServers,68);assert(!r.audit.passed);assert.equal(r.hosts.flatMap(h=>h.components).length,0);});
check('cn-isolated-with-68-is-feasible',()=>assert(api.plan({...base,shareCn:false,serverCount:68}).audit.passed));
check('58-servers-cannot-pass',()=>assert(!api.plan({...base,serverCount:58}).audit.passed));
check('60-no-cn-gtm-mix-needs62',()=>{const r=api.plan({...base,mixCnGtm:false});assert.equal(r.requiredServers,62);assert(!r.audit.passed);assert(api.plan({...base,mixCnGtm:false,serverCount:62}).audit.passed);});
check('extra-inventory-does-not-change-counts',()=>{const r=api.plan({...base,serverCount:64});assert(r.audit.passed);assert.equal(r.total,212);assert.equal(r.freeHosts,4);});
for(const [name,patch]of [['odd-inventory',{serverCount:59}],['negative-density',{maxComponents:-1}],['zero-density',{maxComponents:0}],['fractional',{maxComponents:2.1}],['blank',{maxComponents:''}],['odd-management',{managementReplicas:5}],['oversized',{serverCount:502}],['missing-tenants',{tenants:[]}],['odd-cn',{tenants:[{...base.tenants[0],cn:3}]}],['odd-replicas',{tenants:[{...base.tenants[0],dnReplicas:5}]}]])check('reject-'+name,()=>assert.throws(()=>api.plan({...base,...patch})));
for(const name of ['duplicate','missing','wrong-site','density','management-mix','unexpected','role-identity'])check('tamper-'+name,()=>{const hs=structuredClone(final.hosts),dn=hs.find(h=>h.components.some(t=>t.type==='DN')),mgr=hs.find(h=>h.components.some(t=>t.type==='管理'));
 if(name==='duplicate')dn.components[1]=dn.components[0];if(name==='missing')dn.components.pop();if(name==='wrong-site')dn.site=1;if(name==='density')dn.components.push(structuredClone(dn.components[0]));if(name==='management-mix')mgr.components.push(dn.components.pop());if(name==='unexpected')dn.components[0].id='FAKE';if(name==='role-identity')dn.components[0].role='从';assert(!api.audit(base,hs).passed);});
check('stable-identities-with-duplicate-names',()=>{const r=api.plan({...base,tenants:base.tenants.map(t=>({...t,name:'同名'}))});assert(r.audit.passed);assert.equal(new Set(r.hosts.flatMap(h=>h.components.map(c=>c.id))).size,212);});
for(const cap of [1,2,3,4,5,6])check('density-'+cap,()=>{const attempt=api.plan({...base,maxComponents:cap}),r=api.plan({...base,maxComponents:cap,serverCount:Math.max(60,attempt.requiredServers)});assert(r.audit.passed);assert(r.hosts.every(h=>h.components.length<=cap));});
for(const shards of [1,3,24])check('manual-shards-'+shards,()=>{const r=api.plan({...base,tenants:[{...base.tenants[0],shards}]});assert(r.audit.passed);assert.equal(r.summary.DN,shards*6);});
check('fixed 60 reports 42 distinct DN host failures, each missing four rebuild positions',()=>{
 const raw=JSON.stringify(final);
 const r=api.assessDnRebuild(final);
 assert.equal(r.evaluated,true);
 assert.deepEqual(r.sites.map(s=>[s.dnHosts,s.unassignedHosts,s.existingGapCases,s.maxExistingGap,s.maxConditionalGap]),[[21,0,21,4,4],[21,0,21,4,4]]);
 assert.equal(new Set(r.cases.map(x=>x.lostHost)).size,42);
 assert(r.cases.every(x=>x.lostCopies===4&&x.existingMatched===0&&x.conditionalMatched===0));
 for(const c of r.cases){
  const lost=final.hosts.find(h=>h.id===c.lostHost);
  assert.deepEqual(c.copies.map(x=>[x.id,x.group,x.previousRole]),lost.components.map(x=>[x.id,x.group,x.role]));
  assert(c.copies.every(x=>x.existingHost===null&&x.conditionalHost===null));
 }
 assert.equal(JSON.stringify(final),raw);
});
check('62 host what-if uses one ideal empty host per side and preserves known pool deficit',()=>{
 const plan=api.plan({...base,serverCount:62});
 const r=api.assessDnRebuild(plan);
 assert.deepEqual(r.sites.map(s=>[s.unassignedHosts,s.maxExistingGap,s.maxConditionalGap]),[[1,4,0],[1,4,0]]);
 assert(r.cases.every(x=>x.existingGap===4&&x.conditionalMatched===4));
 for(const row of r.cases){
  const emptyHost=plan.hosts.find(h=>h.site===row.site&&h.pool==='空闲');
  assert(row.copies.every(x=>x.existingHost===null&&x.conditionalHost===emptyHost.id));
  assert.equal(new Set(row.copies.map(x=>x.group)).size,4);
 }
});
check('free slots on the remaining DN host cannot place a surviving copy of the same Group',()=>{
 const plan=api.plan({...base,serverCount:8,managementReplicas:2,opsCn:0,tenants:[{name:'Sample',shards:1,cn:2,dnReplicas:4,gtmReplicas:2}]});
 assert(plan.audit.passed);
 assert.equal(plan.hosts.filter(h=>h.pool==='DN共享池').length,4);
 const r=api.assessDnRebuild(plan);
 assert.equal(r.cases.length,4);
 assert(r.cases.every(x=>x.lostCopies===1&&x.existingGap===1&&x.conditionalGap===1));
});
check('unplaced plans have no decision or host cases',()=>{
 const r=api.assessDnRebuild(api.plan({...base,serverCount:58}));
 assert.equal(r.evaluated,false);
 assert.deepEqual(r.cases,[]);
});
const evidence=require('../fixed-dn-rebuild-evidence.js');
const fieldBinding={product:'v6-mixed',targetBuild:'6.2.1-test',snapshotSha256:'1'.repeat(64)};
const fieldTemplate=()=>evidence.template(fieldBinding,api.assessDnRebuild(api.plan({...base,serverCount:62})));
const populate=(row)=>{for(const key of Object.keys(row))row[key]='record-001';};
function fillScenario(row){
 populate(row.observation);
 Object.assign(row.observation,{faultAtUtc:'2026-11-30T01:00:00Z',businessRecoveredAtUtc:'2026-11-30T01:00:15.000Z',
  replicasRestoredAtUtc:'2026-11-30T01:00:25Z'});
 for(const copy of row.copies)populate(copy.observation);
}
check('field template keeps 42 scenarios with explicit unknowns',()=>{
 const expected=fieldTemplate(),result=evidence.review(structuredClone(expected),expected);
 assert.equal(result.status,'已匹配，仍有缺项');
 assert.equal(result.declaredCases,0);
 assert.equal(result.expectedCases,42);
 assert.equal(result.missingEvidenceFields,4);
 assert(!result.canDeploy);
});
check('field declarations may restore business before replica count, without online approval',()=>{
 const expected=fieldTemplate(),input=structuredClone(expected);
 populate(input.evidence);
 fillScenario(input.cases[0]);
 const partial=evidence.review(input,expected);
 assert.equal(partial.declaredCases,1);
 assert.equal(partial.remainingCases.length,41);
 for(const row of input.cases)fillScenario(row);
 input.cases.reverse();
 input.cases[0].copies.reverse();
 const full=evidence.review(input,expected);
 assert.equal(full.declaredCases,42);
 assert.equal(full.status,'已填写，待人工复核');
 assert.equal(full.canDeploy,false);
});
check('field readback rejects stale digest, changed identity and duplicated case',()=>{
 const expected=fieldTemplate();
 for(const mutate of [
  input=>input.plan.snapshotSha256='2'.repeat(64),
  input=>input.cases[0].copies[0].conditionalHost='A-999',
  input=>input.cases[0].copies[0].id=input.cases[0].copies[1].id,
  input=>input.cases[0]=input.cases[1]
 ]){
  const input=structuredClone(expected);mutate(input);
  const result=evidence.review(input,expected);
  assert.equal(result.status,'阻断');
  assert.equal(result.bound,false);
  assert.equal(result.declaredCases,0);
 }
});
check('field readback checks exact shape and UTC ordering',()=>{
 const expected=fieldTemplate(),input=structuredClone(expected);
 fillScenario(input.cases[0]);
 input.cases[0].observation.businessRecoveredAtUtc='2026-11-30T00:59:59Z';
 input.cases[1].observation.replicasRestoredAtUtc='2026-11-31T01:00:00Z';
 input.cases[2].observation.businessRecoveredAtUtc={toString:0};
 const r=evidence.review(input,expected);
 assert.equal(r.status,'阻断');assert(r.bound);
 assert(r.issues.some(issue=>/早于故障起点/.test(issue)));
 assert.equal(r.issues.filter(issue=>issue.includes('有效的 UTC 时间')).length,2);
 assert.throws(()=>evidence.read(Buffer.from('{"schema":"old","schema":"new"}')),/重复键/);
});
check('review clock bounds each UTC observation and keeps recovery durations independent',()=>{
 const expected=fieldTemplate(),input=structuredClone(expected);
 const cutoff=Date.parse('2026-11-30T01:00:25Z');
 assert.equal(evidence.review(input,expected,cutoff).observedTiming,null);
 fillScenario(input.cases[0]);
 fillScenario(input.cases[1]);
 // One case completes business first; the other completes replica repair first.
 Object.assign(input.cases[0].observation,{faultAtUtc:'2026-11-30T01:00:00.125Z'});
 Object.assign(input.cases[1].observation,{businessRecoveredAtUtc:'2026-11-30T01:00:23Z',
  replicasRestoredAtUtc:'2026-11-30T01:00:00Z'});
 const partial=evidence.review(input,expected,cutoff);
 assert.equal(partial.declaredCases,2);
 assert.deepEqual(partial.observedTiming,{maxBusinessMs:23000,maxReplicasMs:24875});
 for(const key of ['faultAtUtc','businessRecoveredAtUtc','replicasRestoredAtUtc']){
  const changed=structuredClone(input);
  changed.cases[0].observation[key]='2026-11-30T01:00:25.001Z';
  const result=evidence.review(changed,expected,cutoff);
  assert.equal(result.status,'阻断');assert.equal(result.declaredCases,1);
  assert(result.issues.some(i=>i.includes(key)&&i.includes('晚于本次回读时间')));
  assert.equal(result.observedTiming,null);assert.equal(result.canDeploy,false);
 }
 const zero=structuredClone(expected);fillScenario(zero.cases[0]);
 for(const key of ['faultAtUtc','businessRecoveredAtUtc','replicasRestoredAtUtc'])zero.cases[0].observation[key]='2026-11-30T01:00:25Z';
 assert.deepEqual(evidence.review(zero,expected,cutoff).observedTiming,{maxBusinessMs:0,maxReplicasMs:0});
 assert.equal(evidence.review(zero,expected,NaN).status,'阻断');
});
check('failed host assets use the same inventory source and exact physical ID',()=>{
 const expected=fieldTemplate(),input=structuredClone(expected);
 const inventory={source:'ledger-01',topology:{hosts:input.cases.map(r=>({id:r.lostHost,clusterId:'cluster',physicalId:'00-'+r.lostHost}))}};
 input.evidence.assetInventoryRef='ledger-01';
 const run=inv=>evidence.review(input,expected,Date.parse('2026-12-01T00:00:00Z'),inv);
 const [a,b]=input.cases;
 for(const row of [a,b]){fillScenario(row);row.observation.failedHostAssetId='00-'+row.lostHost;}
 let r=run(inventory);
 assert.deepEqual(r.failedHostAssets,{state:'comparable',matched:2,conflicts:0});assert.equal(r.declaredCases,2);
 a.observation.failedHostAssetId=b.observation.failedHostAssetId;
 r=run(inventory);
 assert.deepEqual(r.failedHostAssets,{state:'comparable',matched:1,conflicts:1});
 assert.equal(r.status,'阻断');assert(r.issues.some(s=>s.includes(a.lostHost)&&s.includes('00-'+b.lostHost)));
 assert.equal(r.declaredCases,1);assert.equal(r.observedTiming,null);assert.equal(r.canDeploy,false);
 a.observation.failedHostAssetId=null;r=run(inventory);
 assert.equal(r.failedHostAssets.conflicts,0);assert.equal(r.declaredCases,1);assert.equal(r.status,'已匹配，仍有缺项');
 input.evidence.assetInventoryRef='different-ledger';
 assert.equal(run(inventory).failedHostAssets.state,'reference-unmatched');
 for(const inv of [null,{...inventory,source:null}])assert.equal(run(inv).failedHostAssets.state,'unavailable');
});
check('alternate idle targets are conditional and outage scenarios are independent',()=>{
 const plan=api.plan({...base,serverCount:64});
 const expected=evidence.template(fieldBinding,api.assessDnRebuild(plan)),input=structuredClone(expected);
 const inventory={configuration:plan,source:'ledger',topology:{hosts:plan.hosts.map(h=>({id:h.id,physicalId:'00-'+h.id,clusterId:'C'}))}};
 input.evidence.assetInventoryRef='ledger';
 const run=()=>evidence.review(input,expected,Date.parse('2026-12-01T00:00:00Z'),inventory);
 const [a,b]=input.cases;
 const idle=plan.hosts.filter(h=>h.pool==='空闲'&&h.site===0);
 assert.equal(idle.length,2);
 const alternate=idle.find(h=>h.id!==a.copies[0].conditionalHost);
 for(const row of [a,b]){
  fillScenario(row);row.observation.failedHostAssetId='00-'+row.lostHost;
  for(const copy of row.copies)copy.observation.targetHostAssetId='00-'+alternate.id;
 }
 const r=run();assert.equal(r.declaredCases,2);
 assert.deepEqual(r.targetPlacements,{comparable:true,existing:0,conditional:8,unknown:0,conflicts:0});
 for(const [host,reason] of [
  [a.lostHost,'故障主机'],[plan.hosts.find(h=>h.site===1).id,'其他机房'],
  [plan.hosts.find(h=>h.site===0&&h.pool==='管理专用池').id,'DN 池或空闲主机'],
  [plan.hosts.find(h=>h.id!==a.lostHost&&h.site===0&&h.components.some(c=>c.group===a.copies[0].group)).id,'已有同组幸存副本']
 ]){
  a.copies[0].observation.targetHostAssetId='00-'+host;
  const bad=run();assert.equal(bad.status,'阻断');assert.equal(bad.targetPlacements.conflicts,1);
  assert(bad.issues.some(x=>x.includes(reason)));assert.equal(bad.declaredCases,1);assert.equal(bad.observedTiming,null);
 }
 a.copies[0].observation.targetHostAssetId='new-asset';
 assert.equal(run().targetPlacements.unknown,1);assert.equal(run().declaredCases,2);
 input.evidence.assetInventoryRef='other';
 assert.deepEqual(run().targetPlacements,{comparable:false,existing:0,conditional:0,unknown:8,conflicts:0});
});
check('existing host limit includes all incoming copies irrespective of report order',()=>{
 const hosts=[
  {id:'lost',site:0,pool:'DN共享池',components:[{group:'G1'},{group:'G2'}]},
  {id:'survivor',site:0,pool:'DN共享池',components:[{group:'G3'},{group:'G4'},{group:'G5'}]}
 ];
 const inventory={source:'L',configuration:{hosts,config:{maxComponents:4}},
  topology:{hosts:hosts.map(h=>({id:h.id,physicalId:'00-'+h.id,clusterId:'C'}))}};
 const expected=evidence.template(fieldBinding,{sites:[],cases:[{lostHost:'lost',site:0,copies:[
  {id:'r1',group:'G1'},{id:'r2',group:'G2'}]}]});
 const input=structuredClone(expected),row=input.cases[0];
 input.evidence.assetInventoryRef='L';
 const run=()=>evidence.review(input,expected,undefined,inventory);
 row.copies[0].observation.targetHostAssetId='00-survivor';
 assert.equal(run().targetPlacements.existing,1);
 row.copies[1].observation.targetHostAssetId='00-survivor';
 for(let i=0;i<2;i++){
  row.copies.reverse();const r=run();assert.equal(r.status,'阻断');assert.equal(r.targetPlacements.conflicts,2);
  assert.equal(r.remainingCases[0].incompleteCopies,2);
  assert(r.issues.every(x=>x.includes('原有 3 个组件，本场景又申报 2 个副本，超过单机上限 4')));
 }
});
check('opt-in source mapping checks surviving DN membership within the frozen group',()=>{
 const recovery={sites:[],cases:[
  {lostHost:'A',site:0,copies:[{id:'001',group:'T1-G1'}]},
  {lostHost:'B',site:1,copies:[{id:'002',group:'T1-G1'}]},
  {lostHost:'C',site:0,copies:[{id:'003',group:'T2-G1'}]}
 ]};
 const expected=evidence.template(fieldBinding,recovery);
 const input=evidence.template(fieldBinding,recovery,true);
 const run=()=>evidence.review(input,expected,Date.parse('2026-12-01T00:00:00Z'));
 const row=input.cases[0],obs=row.copies[0].observation;
 fillScenario(row);obs.sourceReplicaId='003'; // Opaque field ID can coincide with a different plan ID.
 obs.sourcePlanReplicaId='002';
 let r=run();assert.equal(r.declaredCases,1);assert.equal(r.canDeploy,false);
 assert.deepEqual(r.sourceMappings,{matched:1,missing:2,conflicts:0});
 input.cases.reverse();
 for(const [id,reason] of [['001','故障主机 A'],['003','属于 T2-G1'],['2','没有该编号']]){
  obs.sourcePlanReplicaId=id;r=run();
  assert.equal(r.status,'阻断');assert.equal(r.declaredCases,0);assert.equal(r.observedTiming,null);
  assert(r.issues.some(x=>x.includes('sourcePlanReplicaId')&&x.includes(reason)));
 }
 obs.sourcePlanReplicaId=null;r=run();assert.equal(r.status,'已匹配，仍有缺项');assert.equal(r.sourceMappings.missing,3);
 delete obs.sourcePlanReplicaId;assert.equal(run().status,'阻断');
 const legacy=structuredClone(expected);fillScenario(legacy.cases[0]);
 legacy.cases[0].copies[0].observation.sourceReplicaId='001';
 assert.equal(evidence.review(legacy,expected).declaredCases,1);
 legacy.schema='unknown';assert.equal(evidence.review(legacy,expected).bound,false);
});
check('restored member observations bind to the same exercise, snapshot, environment and asset ledger',()=>{
 const expected=fieldTemplate(),field=structuredClone(expected);
 populate(field.evidence);
 const row=field.cases[0];fillScenario(row);
 const file=evidence.memberTemplate(expected);
 Object.assign(file,{environmentId:field.evidence.environmentId,assetInventoryRef:field.evidence.assetInventoryRef});
 file.cases=file.cases.slice(0,1);
 const sample=file.cases[0];
 Object.assign(sample,{runRef:row.observation.runRef,sourceRef:'logs-43',observedAtUtc:row.observation.replicasRestoredAtUtc});
 for(const [index,m] of sample.members.entries()){
  const copy=row.copies[index];copy.observation.restoredReplicaId='00-new';
  Object.assign(m,{group:copy.group,assetId:copy.observation.targetHostAssetId,memberId:'00-new'});
 }
 const run=value=>evidence.review(field,expected,Date.parse('2026-12-01T00:00:00Z'),null,value);
 let r=run(file);assert.equal(r.declaredCases,1);assert.equal(r.canDeploy,false);
 assert.deepEqual(r.restoredMembers,{matched:4,pending:164,conflicts:0});
 for(const key of ['group','assetId','memberId']){
  const x=structuredClone(file);x.cases[0].members[0][key]='other';
  r=run(x);assert.equal(r.status,'阻断');assert.equal(r.restoredMembers.conflicts,1);assert.equal(r.observedTiming,null);
  assert(r.issues.some(i=>i.includes('logs-43')&&i.includes(row.copies[0].id)));
 }
 for(const mutate of [
  x=>x.environmentId='other',x=>x.assetInventoryRef='other',x=>x.plan.targetBuild='other',
  x=>x.cases[0].runRef='other',x=>x.cases[0].observedAtUtc='2026-11-30T01:00:01Z',
  x=>x.cases[0].observedAtUtc='2027-01-01T00:00:00Z',x=>x.cases.push(x.cases[0]),
  x=>x.cases[0].members[0]=x.cases[0].members[1],x=>x.cases[0].members[0].copyId='unknown',
  x=>x.cases[0].members[0].memberId=56
 ]){
  const x=structuredClone(file);mutate(x);assert.equal(run(x).status,'阻断');
 }
 for(const mutate of [x=>x.environmentId=null,x=>x.cases[0].sourceRef=null,x=>x.cases[0].members=[]]){
  const x=structuredClone(file);mutate(x);r=run(x);assert.equal(r.status,'已匹配，仍有缺项');assert.equal(r.restoredMembers.matched,0);
 }
 assert.equal(run(null).status,'阻断');assert.equal(run(undefined).declaredCases,1);
});
check('committed source boundary compared to contiguous applied position on bound restored member',()=>{
 const expected=fieldTemplate(),field=structuredClone(expected),file=evidence.memberTemplate(expected,true);
 populate(field.evidence);
 file.environmentId=field.evidence.environmentId;file.assetInventoryRef=field.evidence.assetInventoryRef;
 const row=field.cases[0],sample=file.cases[0];fillScenario(row);file.cases=[sample];
 Object.assign(sample,{runRef:row.observation.runRef,sourceRef:'membership',observedAtUtc:row.observation.replicasRestoredAtUtc});
 const obs=row.copies[0].observation,m=sample.members[0];sample.members=[m];
 Object.assign(m,{group:row.copies[0].group,assetId:obs.targetHostAssetId,memberId:obs.restoredReplicaId});
 const valid={sourceReplicaId:obs.sourceReplicaId,sourceStreamEpoch:'stream-1@term-2',targetStreamEpoch:'stream-1@term-2',
  committedAtUtc:row.observation.faultAtUtc,committedEndBytes:'9007199254740993',appliedThroughBytes:'9007199254740993',commitLogRef:'source-01',applyLogRef:'target-01'};
 const run=(overrides={})=>{
  m.checkpoint={...valid,...overrides};
  return evidence.review(field,expected,Date.parse('2026-12-01T00:00:00Z'),null,file);
 };
 assert.deepEqual(run().checkpoints,{reached:1,behind:0,pending:167,invalid:0});
 assert.equal(run({appliedThroughBytes:'18446744073709551615'}).checkpoints.reached,1);
 assert.equal(run({committedEndBytes:'0',appliedThroughBytes:'0'}).checkpoints.reached,1);
 const lag=run({appliedThroughBytes:'9007199254740992'});
 assert.equal(lag.status,'阻断');assert(lag.issues.some(x=>x.includes('仍差 1 字节')));assert.equal(lag.observedTiming,null);
 for(const x of [{applyLogRef:null},{appliedThroughBytes:null}])assert.equal(run(x).checkpoints.pending,168);
 for(const x of [{sourceReplicaId:'other'},{targetStreamEpoch:'reset'},{committedEndBytes:1},{appliedThroughBytes:'18446744073709551616'},{committedAtUtc:'2026-11-30T02:00:00Z'}]){
  const r=run(x);assert.equal(r.checkpoints.invalid,1);assert.equal(r.status,'阻断');assert.equal(r.canDeploy,false);
 }
 m.memberId='other';assert.equal(run().checkpoints.reached,0);
});
fs.writeFileSync(path.join(output,'model-tests.json'),JSON.stringify({checks,passed:checks.filter(c=>c.pass).length,total:checks.length},null,2));fs.writeFileSync(path.join(output,'corrected-plan.json'),JSON.stringify(final,null,2));console.log(JSON.stringify({passed:checks.filter(c=>c.pass).length,total:checks.length,failed:checks.filter(c=>!c.pass)}));if(checks.some(c=>!c.pass))process.exit(1);
