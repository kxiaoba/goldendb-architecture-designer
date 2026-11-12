const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {make,makeShared,review}=require('./rd-c4-gtm-fault-fixture.cjs');
const api=require('../gtm-fault-capacity.js'),math=require('../gtm-service-scope.js');
const results=[];const service=m=>m.input.cases[0].jointServices.services.find(s=>s.type==='GTM');
const record=m=>m.material.capacityProfiles.records.find(r=>r.id===service(m).profileId);
function run(m){return api.evaluate(JSON.stringify(m.window),m.group,m.context,m.material,review(m));}
function check(name,fn){try{fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});}}
check('dedicated: explicit state/mix, 300 mean/peak equals raw400 times0.75 once',()=>{const m=make(),r=run(m);assert(r.matched,JSON.stringify(r));assert.equal(r.safeRate,300);assert.equal(r.targetRate,300);assert.equal(r.scalarRate,300);assert(!r.canDeploy&&!r.canRecover&&!r.authenticated&&!r.appliedToSizing);});
check('shared: both actual tenants, 300+100=400, no replica multiplier',()=>{const m=makeShared(),r=run(m);assert(r.matched,JSON.stringify(r));assert.equal(r.safeRate,400);assert.equal(r.targetRate,400);assert.equal(r.scalarRate,400);assert(r.rows.some(x=>x[0]==='故障GTM范围'&&x[2].includes('T1、T2')));});
check('safe300 is not discounted again',()=>{const m=make();record(m).rate={unit:'gtm-op/s',basis:'safe',value:300,factor:null};assert.equal(run(m).safeRate,300);assert(run(m).matched);});
check('peak shortfall despite the conserved average: 0/600 vs safe300',()=>{const m=make(),flow=m.window.faultReview.streams[0];flow.activity=['paused','running'];flow.values[0].rates=[0,450];flow.values[1].rates=[0,150];const r=run(m);assert.equal(r.matched,false);assert.equal(r.safeRate,300);assert.equal(r.targetRate,600);assert.match(r.status,/不足/);});
check('explicit background40 counts once in target and peak340',()=>{const m=make();service(m).gtmBackground={rate:40,source:'Synthetic system operations'};m.window.faultReview.background={state:'recorded',source:'Synthetic system operations',values:[{operationId:'allocate',rates:[30,30]},{operationId:'release',rates:[10,10]}]};record(m).rate.factor=.85;const r=run(m);assert(r.matched,JSON.stringify(r));assert.equal(r.targetRate,340);assert.equal(r.scalarRate,340);assert.equal(r.safeRate,340);});
for(const [name,change]of[
 ['normal record cannot replace fault',m=>record(m).scenario='normal'],
 ['normal extension cannot be mixed',m=>record(m).measurement.gtm=structuredClone(record(m).measurement.gtmFault)],
 ['legacy scalar archive is insufficient',m=>delete record(m).measurement.gtmFault],
 ['target basis missing',m=>delete service(m).gtmTargetBasis],
 ['target basis observed cannot masquerade as planned',m=>service(m).gtmTargetBasis='observed-rate'],
 ['missing explicit target scope',m=>delete service(m).gtmScope],
 ['missing state source',m=>record(m).measurement.gtmFault.scope.state.source=null],
 ['missing dataset definition',m=>service(m).gtmScope.dataset.definition=null],
 ['state model differs',m=>record(m).measurement.gtmFault.scope.state.modelId='OTHER'],
 ['active GTID count differs',m=>record(m).measurement.gtmFault.scope.state.activeGtids=201],
 ['active GTID count unknown',m=>record(m).measurement.gtmFault.scope.state.activeGtids=null],
 ['fractional active GTIDs',m=>record(m).measurement.gtmFault.scope.state.activeGtids=.5],
 ['scope self approval',m=>service(m).gtmScope.approved=true],
 ['background missing',m=>delete service(m).gtmBackground],
 ['background unknown source',m=>service(m).gtmBackground.source=''],
 ['background illegal control',m=>service(m).gtmBackground.source='bad\u0000source'],
 ['background not zero by default',m=>service(m).gtmBackground.rate=null],
 ['wrong actual role',m=>record(m).measurement.gtmFault.serviceRole='promoted-primary'],
 ['unstable role',m=>record(m).measurement.gtmFault.roleStable=false],
 ['role source missing',m=>record(m).measurement.gtmFault.roleSource=null],
 ['operation source missing',m=>record(m).measurement.gtmFault.countSource=null],
 ['operation model different',m=>{record(m).measurement.gtmFault.operationModelId='OTHER';record(m).workload.sqlModelId='OTHER';service(m).mixModelId='OTHER';}],
 ['operation definition differs',m=>record(m).measurement.gtmFault.operations[0].definition='different count'],
 ['duplicate operation',m=>record(m).measurement.gtmFault.operations[1].id='allocate'],
 ['operation sum raw mismatched',m=>record(m).measurement.gtmFault.operations[0].rate=299],
 ['operation sum safe too low',m=>{record(m).rate={unit:'gtm-op/s',basis:'safe',value:401,factor:null};}],
 ['double margin',m=>record(m).rate.basis='safe'],
 ['record run wrong',m=>record(m).measurement.run.id='another'],
 ['record unavailable hosts wrong',m=>record(m).measurement.unavailableHostIds=['H2']],
 ['record instance wrong',m=>record(m).measurement.instanceId='G2'],
 ['record unit db TPS wrong',m=>record(m).rate.unit='db-tps'],
 ['concurrency differs',m=>record(m).workload.concurrency=32],
 ['P99 misses goal',m=>service(m).constraints.maxP99Ms=1],
 ['failed capacity evidence',m=>m.material.evidence.find(e=>e.id==='CAP').result='fail'],
 ['build changed',m=>m.material.design.targetVersion='V7.2.1-new'],
 ['configuration changed',m=>m.context.snapshot.changed=true],
 ['missing group declaration',m=>delete m.context.snapshot.gtmBinding],
 ['normal context cannot imply group',m=>m.context.snapshot.tenantPlans[0].isDistributed=false],
 ['unknown normal binding',m=>m.group.binding='new-binding'],
 ['fault background unknown',m=>m.window.faultReview.background.state='unknown'],
 ['incomplete role timeline',m=>m.window.faultReview.beforeRole=null],
 ['unresolved transaction set',m=>{service(m).transactionState.resolvedCommit=4;service(m).transactionState.after=1;}]
])check(name,()=>{const m=make();change(m);const r=run(m);assert.equal(r.matched,false,JSON.stringify(r));assert.equal(r.safeRate,null,JSON.stringify(r));assert(!r.canDeploy&&!r.canRecover);});
check('same total but wrong per-operation mixing must be remeasured',()=>{const m=make(),flow=m.window.faultReview.streams[0];flow.values[0].rates=[200,200];flow.values[1].rates=[100,100];const r=run(m);assert.match(r.status,/操作混合未匹配/);assert.equal(r.safeRate,null);});
check('wrong per-stream mean is not compensated by background',()=>{const m=make(),flow=m.window.faultReview.streams[0];flow.values[0].rates=[210,210];flow.values[1].rates=[70,70];m.window.faultReview.background={state:'recorded',source:'Synthetic compensating background',values:[{operationId:'allocate',rates:[15,15]},{operationId:'release',rates:[5,5]}]};assert.match(run(m).status,/逐流操作量不守恒/);});
check('background counter cannot be hidden behind zero scalar',()=>{const m=make();m.window.faultReview.background={state:'recorded',source:'Synthetic background',values:[{operationId:'allocate',rates:[3,3]},{operationId:'release',rates:[1,1]}]};assert.match(run(m).status,/背景操作量不守恒/);});
check('two shared tenants cannot swap their operations while keeping total400',()=>{const m=makeShared(),streams=m.window.faultReview.streams;streams[0].values[0].rates=[210,210];streams[0].values[1].rates=[70,70];streams[1].values[0].rates=[90,90];streams[1].values[1].rates=[30,30];assert.match(run(m).status,/逐流操作量不守恒/);});
for(const [name,change]of[
 ['omitted bound tenant',m=>{service(m).gtmScope.tenantIds=['T1'];record(m).measurement.gtmFault.scope.tenantIds=['T1'];}],
 ['extra nonmember',m=>service(m).gtmScope.tenantIds.push('T3')],
 ['duplicate tenant',m=>service(m).gtmScope.tenantIds.push('T2')],
 ['foreign group',m=>service(m).gtmScope.groupId='OTHER'],
 ['DN must not inherit GTM scope',m=>m.input.cases[0].jointServices.services.find(s=>s.type==='DN').gtmScope=service(m).gtmScope],
 ['legacy shared fallback remains blocked',m=>{delete service(m).gtmScope;delete service(m).gtmBackground;}]
])check('shared '+name,()=>{const m=makeShared();change(m);const r=run(m);assert(!r.matched);assert.equal(r.safeRate,null);});
check('direct arithmetic .1+.2=.3 and .1x.7=.07, including tiny finite rates',()=>{assert.equal(math.cmp(math.sum([.1,.2]),math.exact(.3)),0n);assert.equal(math.number(math.mul(math.exact(.1),math.exact(.7))),.07);assert.equal(math.number(math.mul(math.exact(1e16),math.exact(5e-324))),5e-308);});
check('unrepresentable raw fault capacity is an error, never a complete null-rate archive',()=>{const m=make(),r=record(m);r.rate.value=.1;r.rate.factor=5e-324;r.measurement.gtmFault.operations[0].rate=.075;r.measurement.gtmFault.operations[1].rate=.025;const p=require('../capacity-profiles.js').evaluate(m.material.capacityProfiles,m.context,m.material,m.support);assert(p.issues.some(i=>i.code==='profile-rate-range'));assert.equal(p.rates.length,0);assert.equal(run(m).safeRate,null);});
check('missing components do not infer a valid scope',()=>{const m=make();m.context.components={};assert(math.validate(service(m).gtmScope,m.context,m.group.id).issues.length>0);});
check('evaluation preserves all declarations',()=>{const m=makeShared(),before=JSON.stringify(m);run(m);assert.equal(JSON.stringify(m),before);});
const out=process.env.REMEDIATION_TEST_OUTPUT;if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results},null,2));}
console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).map(x=>({name:x.name,error:x.error.split('\n').slice(0,3).join(' ')}))}));assert(results.every(x=>x.pass));
