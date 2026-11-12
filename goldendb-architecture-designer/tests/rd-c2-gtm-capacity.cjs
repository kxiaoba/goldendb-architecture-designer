const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const ledger=require('../gtm-window-ledger.js'),api=require('../gtm-normal-capacity.js'),profiles=require('../capacity-profiles.js');
const {make}=require('./capacity-profile-fixture.cjs');
const results=[];
function check(name,fn){try{fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});}}
function fixture(){
  const m=make();
  const group={id:'G',binding:'current binding',complete:true,tenants:['T1','T2'],instances:['G1','G2','G3'],
    streams:[{tenantId:'T1',workload:'online'},{tenantId:'T2',workload:'batch'}]};
  m.context.components.push({id:'G1',type:'GTM',hostId:'H1'});
  const input=ledger.template(group);
  Object.assign(input,{operationModelId:'OPS-1',operations:[{id:'allocate',definition:'allocation attempt'},{id:'release',definition:'release attempt'}]});
  Object.assign(input.run,{id:'TARGET',start:'2026-11-11T01:00:00.000Z',seconds:60,serviceInstanceId:'G1',serviceRole:'primary',roleSource:'synthetic target role',roleStable:true});
  input.streams.forEach((s,i)=>Object.assign(s,{source:'synthetic '+i,values:[{operationId:'allocate',rates:i?[3,6]:[6,12]},{operationId:'release',rates:i?[1,2]:[2,4]}]}));
  input.background={state:'none',source:'synthetic count scope',values:null};
  input.normalCapacity={profileId:'CAPACITY-1',requirements:{dataValue:3,dataUnit:'TB',concurrency:64,maxP99Ms:20,maxErrorRatio:0,minDurationSeconds:600,source:'synthetic target conditions'}};
  m.input=profiles.template(m.context,m.material);
  const r=m.input.records[0];
  Object.assign(r,{component:'gtm',scope:'single-instance',scenario:'normal',measurement:{instanceId:'G1',unavailableHostIds:[],
    run:{id:'BENCH',start:'2026-11-10T00:00:00.000Z',end:'2026-11-10T00:30:00.000Z'},
    gtm:{serviceRole:'primary',roleStable:true,roleSource:'synthetic benchmark role',operationModelId:'OPS-1',
      operations:[{id:'release',definition:'release attempt',rate:10},{id:'allocate',definition:'allocation attempt',rate:30}],countSource:'synthetic full-window observations'}},
    workload:{sqlModelId:'OPS-1',dataValue:3,dataUnit:'TB',concurrency:64,durationSeconds:1800},
    rate:{unit:'gtm-op/s',basis:'raw',value:40,factor:.6},observed:{p95Ms:5,p99Ms:10,errorRatio:0},
    acceptance:{maxP99Ms:20,maxErrorRatio:0,minDurationSeconds:600},evidenceIds:['PERF'],limitations:'Synthetic only'});
  m.material.capacityProfiles=m.input;
  return {...m,group,window:input,record:r};
}
function parent(m){const result=profiles.evaluate(m.input,m.context,m.material,m.support);return {errorCount:result.issues.filter(i=>i.severity==='error').length,rows:result.rows};}
function run(m,upstream){return api.evaluate(JSON.stringify(m.window),m.group,m.context,m.material,'2026-11-11T00:00:00.000Z',upstream??parent(m));}
check('exact normal primary mix: peak24 equals raw40 times0.6 once',()=>{const m=fixture(),r=run(m);assert.equal(r.matched,true);assert.equal(r.safeRate,24);assert.match(r.status,/满足/);assert(!r.canDeploy&&!r.authenticated&&!r.appliedToPlanner);});
check('safe24 is not discounted again',()=>{const m=fixture();m.record.rate={unit:'gtm-op/s',basis:'safe',value:24,factor:null};assert.equal(run(m).safeRate,24);assert(run(m).matched);});
check('rate shortfall withdraws positive match',()=>{const m=fixture();m.record.rate.factor=.59;assert.match(run(m).status,/不足/);assert.equal(run(m).matched,false);});
for(const [name,change,pattern] of [
  ['profile missing',m=>m.window.normalCapacity.profileId='other',/未评估/],
  ['wrong instance',m=>m.window.run.serviceInstanceId='G2',/不匹配/],
  ['no gtm detail',m=>delete m.record.measurement.gtm,/未评估/],
  ['role missing',m=>delete m.record.measurement.gtm.roleSource,/未评估/],
  ['secondary',m=>m.record.measurement.gtm.serviceRole='secondary',/未评估/],
  ['role changed',m=>m.record.measurement.gtm.roleStable=false,/未评估/],
  ['run missing',m=>delete m.record.measurement.run,/未评估/],
  ['run wrong duration',m=>m.record.measurement.run.end='2026-11-10T00:01:00.000Z',/未评估/],
  ['count source',m=>m.record.measurement.gtm.countSource=null,/未评估/],
  ['model differs',m=>m.window.operationModelId='OPS-2',/未评估/],
  ['definition differs',m=>m.window.operations[0].definition='another meaning',/不匹配/],
  ['operation missing',m=>m.record.measurement.gtm.operations.pop(),/不匹配/],
  ['operation duplicate',m=>m.record.measurement.gtm.operations[1].id='release',/未评估/],
  ['mix differs despite lower total',m=>m.window.streams[1].values[1].rates=[1,1],/操作混合未匹配/],
  ['raw total inconsistent',m=>m.record.measurement.gtm.operations[0].rate=9,/资料需修正/],
  ['safe exceeds measured',m=>{m.record.rate={unit:'gtm-op/s',basis:'safe',value:41,factor:null};},/资料需修正/],
  ['data differs',m=>m.window.normalCapacity.requirements.dataValue=4,/适用性未评估/],
  ['unit differs',m=>m.window.normalCapacity.requirements.dataUnit='TiB',/适用性未评估/],
  ['concurrency differs',m=>m.window.normalCapacity.requirements.concurrency=32,/适用性未评估/],
  ['p99 fails target',m=>m.window.normalCapacity.requirements.maxP99Ms=9,/目标未满足/],
  ['duration fails target',m=>m.window.normalCapacity.requirements.minDurationSeconds=2000,/目标未满足/],
  ['duration cannot extrapolate the target window',m=>m.window.run.seconds=1000,/目标未满足/],
  ['errors fail target',m=>{m.record.observed.errorRatio=.001;m.record.acceptance.maxErrorRatio=.01;},/目标未满足/],
  ['requirements missing',m=>m.window.normalCapacity.requirements.source=null,/资料待补/],
  ['requirements self approve',m=>m.window.normalCapacity.requirements.approved=true,/资料待补/],
  ['selection self approve',m=>m.window.normalCapacity.verified=true,/资料待补/],
  ['snapshot changes',m=>m.context.snapshot.changed=true,/未评估/],
  ['build changes',m=>m.material.design.targetVersion='V7.2.1-synthetic',/未评估/],
  ['capacity evidence failed',m=>m.material.evidence[0].result='fail',/未评估/],
  ['support incomplete',m=>m.support=null,/未评估/],
  ['double margin',m=>m.record.rate.basis='safe',/未评估/],
  ['unknown background',m=>m.window.background.state='unknown',/未评估/],
  ['group binding stale',m=>m.group.binding='new',/未评估/],
  ['zero all streams',m=>m.window.streams.forEach(s=>s.values.forEach(v=>v.rates=[0,0])),/零操作量/],
  ['negative op',m=>m.record.measurement.gtm.operations[0].rate=-1,/未评估/],
  ['nan op',m=>m.record.measurement.gtm.operations[0].rate=NaN,/未评估/],
  ['unknown extension',m=>m.record.measurement.gtm.approved=true,/未评估/]
])check(name,()=>{const m=fixture();change(m);const r=run(m);assert.match(r.status,pattern);assert.equal(r.matched,false);assert.equal(r.safeRate,null);});
check('unrelated upstream error withdraws capability',()=>{const m=fixture();const p=parent(m);p.errorCount=1;assert.equal(run(m,p).safeRate,null);});
check('real contract without current evidence cannot be bypassed by profile alone',()=>{const m=fixture();const r=api.evaluate(JSON.stringify(m.window),m.group,m.context,m.material,'2026-11-11T00:00:00.000Z');assert.equal(r.matched,false);});
check('legacy profile without GTM extension remains accepted as archive, not as normal match',()=>{const m=fixture();delete m.record.measurement.gtm;assert.equal(profiles.evaluate(m.input,m.context,m.material,m.support).rates.length,1);assert.equal(run(m).matched,false);});
check('read-only inputs',()=>{const m=fixture(),before=JSON.stringify(m);run(m);assert.equal(JSON.stringify(m),before);});
check('exact decimals at capacity boundary',()=>{const m=fixture();m.window.streams.forEach((s,i)=>{s.values[0].rates=i?[.05,.05]:[.1,.1];s.values[1].rates=i?[.05,.05]:[.1,.1];});m.record.measurement.gtm.operations.forEach(op=>op.rate=.5);m.record.rate={unit:'gtm-op/s',basis:'raw',value:1,factor:.3};assert.equal(run(m).matched,true);m.record.rate.factor=.29999999999999993;assert.equal(run(m).matched,false);});
check('zero bucket is permitted before valid nonzero same mix',()=>{const m=fixture();m.window.streams.forEach(s=>s.values.forEach(v=>v.rates[0]=0));assert(run(m).matched);});
const out=process.env.REMEDIATION_TEST_OUTPUT;
if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results},null,2));}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,failed:results.filter(r=>!r.pass)}));
assert(results.every(r=>r.pass));
