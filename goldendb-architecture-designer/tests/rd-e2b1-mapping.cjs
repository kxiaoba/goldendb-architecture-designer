const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),api=require('../business-intake-mapping.js'),sources=require('../business-demand-sources.js'),{make}=require('./rd-e2b1-mapping-fixture.cjs'),results=[];
const check=(name,fn)=>{try{fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});}},run=x=>api.evaluate(JSON.stringify(x.input),x.context,x.bindings),blocked=r=>{assert.equal(r.candidateSpecs,null);assert(!r.mappingComplete&&!r.canApply&&!r.canDeploy&&!r.productionApproved);},spec=r=>r.candidateSpecs[0];
check('current TB maps independent metrics and capacity components on a full input copy',()=>{const x=make(),r=run(x);assert(r.mappingComplete);assert.deepEqual([spec(r).dataTb,spec(r).dnIndexPercent,spec(r).dnTenantLogTb,spec(r).dnExternalBackupTb],[1,50,.1,2]);assert.deepEqual([spec(r).transactionTps,spec(r).qps,spec(r).dnLocalTxnTps,spec(r).dnLocalQps],[800,9000,100,9000]);assert.equal(spec(r).businessDataBasis,'current');assert.equal(spec(r).businessOnlineLoadBasis,'current');assert.equal(spec(r).tenantId,'TARGET-1');assert.equal(r.canApply,false);assert.equal(r.requiresRecalculation,true);assert.equal(r.requiresEvidenceRebind,true);});
check('three source declarations stay separate and legacy is unchanged',()=>{const x=make();x.input.tenants[0].batch.source='SYNTHETIC no-batch confirmation C';const r=run(x);assert.deepEqual(spec(r).businessDemandSources,{capacity:x.input.tenants[0].capacity.source,online:x.input.tenants[0].online.source,batch:'SYNTHETIC no-batch confirmation C'});assert.equal(spec(r).businessDemandSource,'SYNTHETIC legacy common source');assert.deepEqual(JSON.parse(JSON.stringify(spec(r).businessIntakeOrigin.record)),x.input.tenants[0]);});
check('legacy-only formatting is unchanged',()=>{assert.equal(sources.describe({businessDemandSource:'old'}),'需求来源（用户填写）：old');assert.equal(sources.describe({}),'需求来源待补充');});
check('explicit null or absent category never falls back to legacy',()=>{const s={businessDemandSource:'old',businessDemandSources:{capacity:'C',online:null}};assert.deepEqual(sources.read(s).values,{capacity:'C',online:null,batch:null});assert.match(sources.describe(s),/联机来源：待补/);assert.match(sources.describe(s),/原共用来源（保留未覆盖）：old/);});
check('source categories reject unknown fields and invalid objects',()=>{for(const v of [null,[],{other:'x'},{capacity:4},{capacity:''}])assert(sources.read({businessDemandSources:v}).issues.length);});
check('manual source identity is retained without replacing the current tenant ID',()=>{const x=make(),r=run(x);assert.equal(spec(r).tenantId,'TARGET-1');assert.equal(spec(r).businessIntakeOrigin.sourceTenantId,'BUS-001');assert.equal(r.bindings[0].sourceTenantId,'BUS-001');});
check('planned capacity3.2 and year0 are not grown or decomposed twice',()=>{const x=make();x.input.tenants[0].capacity={basis:'planned',unit:'TB',plannedTotal:3.2,plannedYears:0,externalBackup:0,source:'Synthetic planned total'};x.input.tenants[0].online.basis='planned';const r=run(x);assert(r.mappingComplete);assert.equal(spec(r).businessPlannedDataTb,3.2);assert.equal(spec(r).businessPlannedDataYears,0);assert.equal(spec(r).businessDataBasis,'planned');assert.equal(spec(r).businessOnlineLoadBasis,'planned');assert.equal(spec(r).dataTb,.5);assert.equal(spec(r).transactionTps,800);assert.equal(r.binding.context.inputs.growthFactor,'1.5');});
check('untouched manual modes and advanced data survive absent intent',()=>{const x=make(),r=run(x);assert.equal(spec(r).cnPerAz,4);assert.equal(spec(r).cnPerAzManual,true);assert.equal(spec(r).cnSizingMode,'manual');assert.equal(spec(r).minShardsManual,true);assert.deepEqual(spec(r).advancedEvidence,{original:'KEEP-UNCHANGED'});assert.equal(spec(r).dnGroupDataInput,'[0.25,0.25]');});
check('auto and unspecified never turn off existing manual settings',()=>{const x=make();x.input.tenants[0].intent={cnSpec:{mode:'auto'},cnCount:{mode:'unspecified'},dnGroups:{mode:'auto'}};const r=run(x);assert(r.mappingComplete);assert.equal(spec(r).cnSizingMode,'manual');assert.equal(spec(r).cnPerAzManual,true);assert.equal(spec(r).minShardsManual,true);assert(r.rows.filter(r=>r.state==='保留').length>=4);});
check('manual24C384GB, per-site6CN, Group8 and replica8 are kept as field intent',()=>{const x=make();x.input.tenants[0].intent={cnSpec:{mode:'manual',cores:24,memoryGB:384},cnCount:{mode:'manual',perProductionSite:6},dnSpec:{mode:'manual',cores:32,memoryGB:256},dnGroups:{mode:'manual',count:8},replicas:{mode:'manual',count:8}};const r=run(x);assert(r.mappingComplete);assert.deepEqual([spec(r).cnCores,spec(r).cnMemoryGb,spec(r).cnPerAz,spec(r).minShards,spec(r).replicaCount],[24,384,6,8,8]);assert.equal(r.canDeploy,false);});
check('manualCN0 is not silently made1',()=>{const x=make();x.input.tenants[0].intent={cnCount:{mode:'manual',perProductionSite:0}};const r=run(x);blocked(r);assert(!r.rows.some(v=>v.field==='cnPerAz'&&v.after===1));});
check('manual missing values remain gaps, never automatic fallback',()=>{const x=make();x.input.tenants[0].intent={cnSpec:{mode:'manual',cores:24,memoryGB:null}};blocked(run(x));});
check('capacity zero or below0.1 is retained in intake, never raised',()=>{for(const n of [0,.05]){const x=make();x.input.tenants[0].capacity.table=n;const r=run(x);blocked(r);assert.equal(r.intake.tenants[0].capacity.table,n);assert(!r.rows.some(v=>v.field==='dataTb'));}});
check('QPS0 and fractional values cannot be rounded into this input',()=>{for(const q of [0,.5]){const x=make();x.input.tenants[0].online.qps=q;const r=run(x);blocked(r);assert(!r.rows.some(v=>v.field==='qps'));}});
check('zero frontend or DN TPS does not default to1',()=>{for(const key of ['tps','dnLocalTps','dnLocalQps']){const x=make();x.input.tenants[0].online[key]=0;blocked(run(x));}});
check('TiB has no proposed TB quantity rows',()=>{const x=make();x.input.tenants[0].capacity.unit='TiB';const r=run(x);blocked(r);assert(!r.rows.some(v=>['dataTb','businessPlannedDataTb','dnExternalBackupTb'].includes(v.field)));assert.equal(r.intake.tenants[0].capacity.unit,'TiB');});
check('current target years differing from global settings are not applied globally',()=>{const x=make();x.input.tenants[0].capacity.plannedYears=3;blocked(run(x));assert.equal(x.context.inputs.years,'2');});
check('unknown fields or invalid intake never produce a candidate',()=>{const x=make();x.input.canDeploy=true;blocked(run(x));});
check('missing explicit binding never guesses matching display name',()=>{const x=make();x.context.tenants[0].name=x.input.tenants[0].name;x.bindings=[];const r=run(x);blocked(r);assert(r.issues.some(i=>i.message.includes('明确选择')));});
check('equal stable IDs still require explicit binding',()=>{const x=make();x.input.tenants[0].tenantId='TARGET-1';x.bindings=[];blocked(run(x));});
check('duplicates and many-to-one bindings are rejected',()=>{const x=make();x.input.tenants.push({...structuredClone(x.input.tenants[0]),tenantId:'BUS-002'});x.bindings.push({sourceTenantId:'BUS-002',targetTenantId:'TARGET-1'});blocked(run(x));x.bindings=[x.bindings[0],x.bindings[0]];blocked(run(x));});
check('unknown binding targets, source and extra fields are rejected',()=>{for(const b of [{sourceTenantId:'BUS-001',targetTenantId:'MISSING'},{sourceTenantId:'MISSING',targetTenantId:'TARGET-1'},{sourceTenantId:'BUS-001',targetTenantId:'TARGET-1',approved:true}]){const x=make();x.bindings=[b];blocked(run(x));}});
check('unmapped existing tenants remain byte-for-byte copies',()=>{const x=make(),other={...structuredClone(x.context.tenants[0]),tenantId:'OTHER',name:'别的租户'};x.context.tenants.push(other);const r=run(x);assert(r.mappingComplete);assert.deepEqual(spec({...r,candidateSpecs:[r.candidateSpecs[1]]}),other);});
check('same-name two businesses can map to separate IDs without merging',()=>{const x=make();x.input.tenants.push({...structuredClone(x.input.tenants[0]),tenantId:'BUS-002'});x.context.tenants.push({...structuredClone(x.context.tenants[0]),tenantId:'TARGET-2'});x.bindings.push({sourceTenantId:'BUS-002',targetTenantId:'TARGET-2'});const r=run(x);assert(r.mappingComplete&&r.candidateSpecs.length===2);assert.deepEqual(r.candidateSpecs.map(t=>t.tenantId),['TARGET-1','TARGET-2']);});
check('binding tracks every raw control and advanced tenant field',()=>{const x=make(),r=run(x);assert(api.isCurrent(r,x.context));for(const change of [c=>{c.inputs.planningBuild='6.2.2-test';},c=>{c.inputs.customerCnMemoryGb='512';},c=>{c.tenants[0].advancedEvidence.original='CHANGED';},c=>{c.entry='reverse';}]){const c=structuredClone(x.context);change(c);assert(!api.isCurrent(r,c));}});
check('inputs, bindings and intake are not mutated and binding is a detached copy',()=>{const x=make(),before=JSON.stringify(x),r=run(x);assert.equal(JSON.stringify(x),before);r.candidateSpecs[0].advancedEvidence.original='NEW';assert.equal(x.context.tenants[0].advancedEvidence.original,'KEEP-UNCHANGED');x.context.inputs.years='3';assert.equal(r.binding.context.inputs.years,'2');});
check('unsupported conversion mode cannot propose online metric replacements',()=>{const x=make();x.context.inputs.onlineSizingBasis='converted';const r=run(x);blocked(r);assert(!r.rows.some(v=>['qps','transactionTps','dnLocalTxnTps'].includes(v.field)));});
check('split workload and declared batch are not silently disabled or enabled',()=>{for(const side of ['current','import']){const x=make();if(side==='current')x.context.tenants[0].workloadMode='split';else x.input.tenants[0].batch={state:'present',basis:'current',transactionTotal:100,sqlTotal:200,totalWindowSeconds:60,source:'Synthetic batch'};const r=run(x);blocked(r);assert(!r.rows.some(v=>v.field==='workloadMode'));}});
check('per-Group local model is never replaced by aggregate demand',()=>{const x=make();x.context.tenants[0].dnLoadMode='local';const r=run(x);blocked(r);assert(!r.rows.some(v=>v.field==='dnLocalTxnTps'));});
check('shape changes and unsupported products fail without fallback toV6',()=>{for(const key of ['lite-v7','v7-distributed','']){const x=make();x.context.inputs.planningProduct=key;blocked(run(x));}const x=make();x.input.tenants[0].shape='centralized';blocked(run(x));});
check('centralized matching intent supports1Group but not8',()=>{const x=make();x.context.inputs.planningProduct='v6-centralized';x.input.tenants[0].shape='centralized';x.input.tenants[0].intent={dnGroups:{mode:'manual',count:1}};assert(run(x).mappingComplete);x.input.tenants[0].intent.dnGroups.count=8;blocked(run(x));});
check('reverse and invalid current plans do not produce field candidates',()=>{const x=make();x.context.entry='reverse';blocked(run(x));x.context.entry='business';x.context.validPlan=false;blocked(run(x));});
check('malformed context, duplicate current IDs and nonfinite data fail safely',()=>{for(const c of [null,{},[],{...make().context,tenants:[]}])blocked(api.evaluate(JSON.stringify(make().input),c,[]));const x=make();x.context.tenants.push(x.context.tenants[0]);blocked(run(x));x.context.inputs.years=Infinity;blocked(run(x));});
check('tool ranges and excessive bindings do not become product limits',()=>{const x=make();x.input.tenants[0].intent={replicas:{mode:'manual',count:2001}};const r=run(x);blocked(r);assert(r.issues.some(i=>i.message.includes('工具保护')));x.bindings=Array(101).fill(x.bindings[0]);blocked(run(x));});
check('literal malicious names and source strings stay data',()=>{const x=make();x.input.tenants[0].name='=HYPERLINK("bad")<img src=x>';x.input.tenants[0].capacity.source='<script>alert(1)</script>';const r=run(x);assert(r.mappingComplete);assert.equal(spec(r).name,x.input.tenants[0].name);assert.equal(spec(r).businessDemandSources.capacity,'<script>alert(1)</script>');});
check('prototype-like source IDs are data and never object-key writes',()=>{const x=make();x.input.tenants[0].tenantId='__proto__';x.bindings[0].sourceTenantId='__proto__';const r=run(x);assert(r.mappingComplete);assert.equal({}.polluted,undefined);});
check('invalid existing separate sources cannot be overwritten to hide a defect',()=>{const x=make();x.context.tenants[0].businessDemandSources={typo:'x'};blocked(run(x));});
check('malformed raw JSON and oversized context fail rather than throw',()=>{blocked(api.evaluate('{',make().context,[]));const x=make();x.context.inputs.large='x'.repeat(2*1024*1024);const r=run(x);blocked(r);assert.match(r.issues[0].message,/工具保护/);});
check('XML-incompatible control/name/source characters remain gaps, never silently stripped',()=>{for(const [section,key,value]of [[null,'name','Orders\u0001'],['capacity','source','C\uFFFF']]){const x=make();if(section)x.input.tenants[0][section][key]=value;else x.input.tenants[0][key]=value;const r=run(x);blocked(r);assert(r.issues.some(i=>i.message.includes('XML/Excel')));assert(!r.rows.some(v=>v.field==='name'));}});
check('paired supplementary Unicode and line breaks remain literal compatible text',()=>{const x=make();x.input.tenants[0].name='订单😀';x.input.tenants[0].capacity.source='容量报告\n2026';const r=run(x);assert(r.mappingComplete);assert.equal(spec(r).name,'订单😀');assert.equal(spec(r).businessDemandSources.capacity,'容量报告\n2026');});
check('100 explicit one-to-one mappings preserve every current tenant and original record',()=>{const x=make(),decl=structuredClone(x.input.tenants[0]),base=structuredClone(x.context.tenants[0]);x.input.tenants=Array.from({length:100},(_,i)=>({...structuredClone(decl),tenantId:'B'+i}));x.context.tenants=Array.from({length:100},(_,i)=>({...structuredClone(base),tenantId:'T'+i}));x.bindings=Array.from({length:100},(_,i)=>({sourceTenantId:'B'+i,targetTenantId:'T'+i}));const r=run(x);assert(r.mappingComplete);assert.equal(r.candidateSpecs.length,100);assert.equal(r.candidateSpecs[99].tenantId,'T99');assert.equal(r.candidateSpecs[99].businessIntakeOrigin.sourceTenantId,'B99');assert.deepEqual(r.candidateSpecs[99].advancedEvidence,{original:'KEEP-UNCHANGED'});});
const out=process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-e2b1-core';fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results},null,2));console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length}));assert(results.every(r=>r.pass));

{
 const fs=require('node:fs'),vm=require('node:vm'),wiz=require('../planning-wizard.js'),trial=require('../business-intake-trial.js');
 const fx=make();fx.context.inputs.years='3';fx.context.inputs.growthFactor='1';
 fx.input.tenants[0].capacity.table=3;fx.input.tenants[0].capacity.plannedYears=3;
 fx.input.tenants[0].capacity.indexPercent=0;fx.input.tenants[0].capacity.replicaLog=0;
 const other={...structuredClone(fx.context.tenants[0]),tenantId:'OTHER',name:'独立租户',dataTb:2,dnIndexPercent:0,dnTenantLogTb:0};
 fx.context.tenants.push(other);
 const makeTransfer=(growthPercent,shape='distributed',otherOptions={})=>{
  const data={...wiz.fromIntake(fx.input.tenants[0]),growthPercent,topology:fx.context.inputs.deploymentMode,...otherOptions};
  const file=wiz.projectHandoff(wiz.assess(data),fx.input.tenants[0]);
  const doc=wiz.readProjectHandoff(JSON.stringify(file)).document;
  return api.evaluate(JSON.stringify(doc),fx.context,fx.bindings,{file,shape});
 };
 const twenty=makeTransfer(20),forty=makeTransfer(40);
 assert(twenty.mappingComplete,JSON.stringify(twenty.issues));assert(forty.mappingComplete,JSON.stringify(forty.issues));
 assert.deepEqual(twenty.intake,forty.intake);
 assert.deepEqual(twenty.candidateSpecs[0].businessCapacityProjection,{years:3,growthPercent:20});
 assert.deepEqual(forty.candidateSpecs[0].businessCapacityProjection,{years:3,growthPercent:40});
 assert.deepEqual(twenty.candidateSpecs[1],other);assert.deepEqual(forty.candidateSpecs[1],other);
 assert(!makeTransfer(20,'').mappingComplete);
 assert(!makeTransfer(20,'centralized').mappingComplete);
 assert(!makeTransfer(null).mappingComplete);
 assert(!makeTransfer(20,'distributed',{topology:fx.context.inputs.deploymentMode==='local2az'?'twoSiteThreeDc':'local2az'}).mappingComplete);
 assert.deepEqual(trial.prepare(twenty,fx.context).candidateSpecs,twenty.candidateSpecs);
 const tampered=structuredClone(twenty);tampered.handoff.file.inputs.growthPercent=40;
 assert.throws(()=>trial.prepare(tampered,fx.context),/候选副本/);
 const file=wiz.projectHandoff(wiz.assess({dataTb:3,growthPercent:20,years:3,tps:800,qps:9000,batch:'none',topology:fx.context.inputs.deploymentMode}));
 const doc=wiz.readProjectHandoff(JSON.stringify(file)).document,bind=[{sourceTenantId:doc.tenants[0].tenantId,targetTenantId:fx.context.tenants[0].tenantId}];
 const bare=api.evaluate(JSON.stringify(doc),fx.context,bind,{file,shape:''});
 assert(!bare.mappingComplete&&bare.rows.some(r=>r.field==='dataTb'));
 const supplement={indexPercent:0,replicaLog:0,externalBackup:0,dnLocalTps:100,dnLocalQps:9000,capacitySource:'test capacity',onlineSource:'test online'};
 const supplemented=api.evaluate(JSON.stringify(doc),fx.context,bind,{file,shape:'distributed',supplement});
 assert(supplemented.mappingComplete,JSON.stringify(supplemented.issues));
 assert.equal(supplemented.intake.tenants[0].capacity.indexPercent,null);
 assert.equal(supplemented.candidateSpecs[0].dnIndexPercent,0);
 const rejected=api.evaluate(JSON.stringify(twenty.intake),fx.context,fx.bindings,{...twenty.handoff,supplement:{indexPercent:99}});
 assert(rejected.issues.some(issue=>issue.message.includes('不能覆盖原字段')));
 // Execute the actual tenant engine with deterministic, orthogonal deployment/math collaborators.
 const app=fs.readFileSync(require('node:path').resolve(__dirname,'../app.js'),'utf8');
 const source=app.slice(app.indexOf('function buildBusinessTenantPlans('),app.indexOf('function readReverseDataTime('));
 const sandbox={
  data:null,GoldenDBBusinessIntakeMapping:api,
  GoldenDBShardCandidateReview:require('../shard-candidate-review.js'),
  GoldenDBVersionCapabilities:require('../version-capabilities.js'),
  GoldenDBBusinessDemandSources:require('../business-demand-sources.js'),
  ensureTenantIdentities(){},numericInputError(){},getTenantDeploymentStrategy:()=> 'shared',tenantDeploymentStrategyLabels:{shared:'test'},
  maybeEven:n=>n,getReplicaCount:()=>3,getCnCountsBySite:(n,f)=>f.map(()=>n),recommendCnNodeSpec:()=>({safeTps:10000,cores:16,memoryGb:64}),
  recommendDnNodeSpec:({futureDataTb,shardCount})=>({cores:16,memoryGb:64,perShardTb:futureDataTb/shardCount}),
  normalizeTenantName:n=>n,workloadNumber:Number,hasWorkloadSettings:()=>false,tenantFieldTarget:()=>null,
  withInputTargets:(_,fn)=>fn(),parseDnGroupData:()=>null,parseDnGroupTps:()=>null,assertPlanningScale(){},
 };
 const data={shape:'distributed',dualSizing:true,cnCoreSafeQps:1000,dnSafeQps:10000,siteCapacityFactors:[1,1],cnSingleNodeTps:1000,
  growthPower:1,transactionGrowthPower:1,maxShardTb:2,safeShardTps:1000,cpuCores:8,forceEven:false,forceEvenShards:false};
 const run=r=>{sandbox.data={...data,specs:r.candidateSpecs.map(t=>({...t,dnDataSkewFactor:1}))};return vm.runInNewContext(source+'\nbuildBusinessTenantPlans(data);',sandbox);};
 const low=run(twenty),high=run(forty),nearly=(a,b)=>assert(Math.abs(a-b)<1e-12);
 nearly(low[0].futureDataTb,5.184);nearly(high[0].futureDataTb,8.232);
 assert.equal(low[0].shardByCapacity,3);assert.equal(high[0].shardByCapacity,5);
 assert.equal(low[1].futureDataTb,2);assert.equal(high[1].futureDataTb,2);
 assert.equal(low[0].plannedTxnTps,high[0].plannedTxnTps);
 assert.equal(fx.context.inputs.growthFactor,'1');
 const detail=makeTransfer(10,'distributed',{years:2,dataTb:.9,indexPercent:100,replicaLog:.3,externalBackup:7});
 assert(detail.mappingComplete,JSON.stringify(detail.issues));
 const full=run(detail);
 nearly(full[0].futureDataTb,2.541);
 nearly(full[0].futureDataTb,wiz.assess(detail.handoff.file.inputs).observed.volume);
 assert.equal(full[1].futureDataTb,2);
 console.log('PASS T07 compiled planning engine agrees on 2.541 TB with separate 7 TB backup');
 console.log('PASS confirmed handoff/supplements, compiled tenant engine 5.184/8.232 TB and 3/5 Group, no other tenant/global change');
}
