const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const api=require('../gtm-fault-window.js'),ledger=require('../gtm-window-ledger.js');
const {makeJoint,run:jointRun}=require('./cn-joint-fixture.cjs');
function fixture(){
 const m=makeJoint();m.context.hostIds=m.material.topology.hosts.map(h=>h.id);const group={id:'T1-GTM',binding:'synthetic-binding',complete:true,tenants:['T1'],instances:['G1','G2'],streams:[{tenantId:'T1',workload:'online'}]};
 const input=ledger.template(group);Object.assign(input,{operationModelId:'OPS-1',operations:[{id:'allocate',definition:'allocation attempt'},{id:'release',definition:'release attempt'}]});
 Object.assign(input.run,{id:'NORMAL-ROLE',start:'2026-10-01T00:00:00.000Z',seconds:60,serviceInstanceId:'G1',serviceRole:'primary',roleSource:'Synthetic normal role',roleStable:true});
 Object.assign(input.streams[0],{source:'Synthetic normal stream',values:[{operationId:'allocate',rates:[9,18]},{operationId:'release',rates:[3,6]}]});
 input.background={state:'none',source:'Synthetic background scope',values:null};
 const f=api.template(group);Object.assign(f,{caseId:'F-HOST',run:{...m.input.cases[0].jointServices.run},unavailableHostIds:['H1'],seconds:300,faultAt:'2026-10-01T23:59:00.000Z',faultSource:'Synthetic fault injection event log',beforeRole:{instanceId:'G1',at:'2026-10-01T23:59:00.000Z',source:'Synthetic pre-fault role log',evidenceIds:['HA'],stableUntilFault:true},cohortSource:'Synthetic fixed GTID list, snapshot before injection'});
 Object.assign(f.service,{instanceId:'G1',role:'primary',roleSource:'Synthetic continued primary capture',roleStable:true,isolation:null});
 Object.assign(f.streams[0],{streamId:'["T1","online"]',source:'Synthetic fault stream',activity:['running','running'],values:[{operationId:'allocate',rates:[225,225]},{operationId:'release',rates:[75,75]}]});
 f.background={state:'none',source:'Synthetic full counting scope',values:null};input.faultReview=f;
 const r=jointRun(m),parent={errorCount:r.issues.filter(i=>i.severity==='error').length,cnFailoverReport:r};
 return {...m,group,window:input,parent};
}
function run(m){return api.evaluate(JSON.stringify(m.window),m.group,m.context,m.material,m.parent);}
const results=[];function check(name,fn){try{fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});}}
check('same primary survives: actual joint case bound, two buckets, 300 peak, fixed cohort7=5+2+0',()=>{
 const m=fixture(),r=run(m);assert.equal(m.parent.errorCount,0);assert.equal(r.timelineBound,true,JSON.stringify(r));assert.equal(r.totals.rate,300);assert(r.transactionConditionsMet);assert.equal(r.safeRate,null);assert(!r.canRecover&&!r.canDeploy&&!r.authenticated);
});
check('different surviving instance promoted only after old primary loss and explicit isolation',()=>{
 const m=fixture(),f=m.window.faultReview,c=m.input.cases[0];m.window.run.serviceInstanceId='G2';m.window.faultReview.beforeRole.instanceId='G2';
 // G2 is hosted on H4. Existing host-loss case loses H1; rebind normal role to the actual lost GTM host H1.
 m.context.components.find(x=>x.id==='G2').hostId='H1';
 f.service.role='promoted-primary';f.service.isolation={at:'2026-10-01T23:59:30.000Z',source:'Synthetic fencing log',evidenceIds:['HA']};
 assert(run(m).timelineBound);
});
for(const [name,change,pattern]of[
 ['case absent',m=>m.window.faultReview.caseId='other',/未评估/],
 ['case duplicate',m=>m.material.cnEnvelope.failover.cases.push(structuredClone(m.input.cases[0])),/未评估/],
 ['normal cannot masquerade as fault',m=>m.input.cases[0].scenario='normal',/不匹配/],
 ['lost hosts differ',m=>m.window.faultReview.unavailableHostIds=['H2'],/不匹配/],
 ['lost host duplicates',m=>m.window.faultReview.unavailableHostIds=['H1','H1'],/不匹配/],
 ['run ID mismatch',m=>m.window.faultReview.run.id='another',/不匹配/],
 ['run end mismatch',m=>m.window.faultReview.run.end='2026-10-02T00:09:00Z',/不匹配/],
 ['invalid calendar',m=>m.window.faultReview.faultAt='2026-02-30T00:00:00Z',/时间线/],
 ['fault timestamp provenance missing',m=>m.window.faultReview.faultSource=null,/时间线/],
 ['fault before normal observation finishes',m=>m.window.faultReview.faultAt='2026-10-01T00:00:30Z',/时间线/],
 ['fault later than serving start',m=>m.window.faultReview.faultAt='2026-10-02T00:01:00Z',/时间线/],
 ['unknown actual role',m=>m.window.faultReview.service.role='gtm-serving',/角色待补/],
 ['unstable service window',m=>m.window.faultReview.service.roleStable=false,/角色待补/],
 ['role source missing',m=>m.window.faultReview.service.roleSource=null,/角色待补/],
 ['wrong group instance',m=>m.window.faultReview.service.instanceId='OTHER',/角色待补/],
 ['current service host lost',m=>m.context.components.find(x=>x.id==='G1').hostId='H1',/角色不匹配/],
 ['dependency mismatch',m=>m.input.cases[0].dependencyServices.find(x=>x.type==='GTM').instanceId='G2',/角色不匹配/],
 ['joint service mismatch',m=>m.input.cases[0].jointServices.services.find(x=>x.type==='GTM').instanceId='G2',/角色不匹配/],
 ['promotion called primary',m=>{m.window.run.serviceInstanceId='G2';m.window.faultReview.beforeRole.instanceId='G2';},/角色不匹配/],
 ['pre-fault role snapshot missing',m=>m.window.faultReview.beforeRole=null,/故障前角色/],
 ['pre-fault role changed',m=>m.window.faultReview.beforeRole.stableUntilFault=false,/故障前角色/],
 ['pre-fault role from future',m=>m.window.faultReview.beforeRole.at='2026-10-02T00:00:01Z',/故障前角色/],
 ['pre-fault role wrong instance',m=>m.window.faultReview.beforeRole.instanceId='G2',/故障前角色/],
 ['promotion of same instance',m=>m.window.faultReview.service.role='promoted-primary',/提升隔离/],
 ['promotion without old primary loss',m=>{m.window.run.serviceInstanceId='G2';m.window.faultReview.beforeRole.instanceId='G2';m.window.faultReview.service.role='promoted-primary';},/提升隔离/],
 ['primary with fake isolation',m=>m.window.faultReview.service.isolation={},/角色不匹配/],
 ['stream missing',m=>m.window.faultReview.streams=[],/成员需修正/],
 ['null stream does not crash',m=>m.window.faultReview.streams=[null],/成员需修正/],
 ['cross tenant',m=>m.window.faultReview.streams[0].tenantId='T2',/成员需修正/],
 ['route stream mismatch',m=>m.window.faultReview.streams[0].streamId='another',/业务流不匹配/],
 ['joint source missing',m=>m.input.cases[0].jointServices.sources=[],/业务流不匹配/],
 ['fractional bucket',m=>m.window.faultReview.seconds=.5,/时间桶待补/],
 ['shortened timeline',m=>m.window.faultReview.seconds=200,/时间线需修正/],
 ['counter missing',m=>m.window.faultReview.streams[0].values[0].rates=null,/故障账本/],
 ['unknown activity',m=>m.window.faultReview.streams[0].activity=['unknown','running'],/活动时间线/],
 ['paused with positive operations',m=>m.window.faultReview.streams[0].activity=['paused','running'],/活动时间线/],
 ['activity missing',m=>m.window.faultReview.streams[0].activity=null,/活动时间线/],
 ['background unknown',m=>m.window.faultReview.background.state='unknown',/故障账本/],
 ['cohort source missing',m=>m.window.faultReview.cohortSource=null,/未决集合待补/],
 ['cohort conservation fails',m=>m.input.cases[0].jointServices.services.find(x=>x.type==='GTM').transactionState.before=8,/未决集合需修正/],
 ['cohort observed outside window',m=>m.input.cases[0].jointServices.services.find(x=>x.type==='GTM').transactionState.observedAt='2026-10-02T00:11:00Z',/未决集合待补/],
 ['HA source failed',m=>m.material.evidence.find(x=>x.id==='HA').result='fail',/故障前角色待核对/],
 ['normal binding stale',m=>m.group.binding='changed',/未评估/],
 ['self approval',m=>m.window.faultReview.canRecover=true,/资料待补/]
])check(name,()=>{const m=fixture();change(m);const r=run(m);assert.match(r.status,pattern,JSON.stringify(r));assert.equal(r.timelineBound,false);assert.equal(r.totals,null);assert.equal(r.safeRate,null);});
check('upstream redline withdraws all positive values',()=>{const m=fixture();m.parent.errorCount=1;assert.equal(run(m).totals,null);});
check('receiving CN not matched withdraws timeline',()=>{const m=fixture();m.parent.cnFailoverReport.cases[0].cnMatched=false;assert.equal(run(m).timelineBound,false);});
check('paused bucket0 and restarted bucket600 stay explicit, no batch completion claim',()=>{const m=fixture(),flow=m.window.faultReview.streams[0];flow.activity=['paused','running'];flow.values[0].rates=[0,450];flow.values[1].rates=[0,150];const r=run(m);assert(r.timelineBound);assert.equal(r.totals.rate,600);assert.match(r.detail,/不能证明跑批按期完成/);});
check('nonzero cohort remains visible without claiming recovery',()=>{const m=fixture(),st=m.input.cases[0].jointServices.services.find(x=>x.type==='GTM').transactionState;st.after=1;st.resolvedCommit=4;const r=run(m);assert(r.timelineBound);assert.equal(r.transactionConditionsMet,false);assert.match(r.status,/条件不足/);assert(!r.canRecover);});
check('normal capacity not required, not copied into fault output',()=>{const m=fixture();m.window.normalCapacity={profileId:'pretend-normal',requirements:{}};const r=run(m);assert(r.timelineBound);assert.equal(r.safeRate,null);});
check('split group requires the batch member even when paused',()=>{
 const m=fixture();m.group.streams.push({tenantId:'T1',workload:'batch'});
 m.window.streams.push({tenantId:'T1',workload:'batch',source:'Synthetic normal batch',values:[{operationId:'allocate',rates:[0,0]},{operationId:'release',rates:[0,0]}]});
 assert.match(run(m).status,/成员需修正/);
});
check('split timeline counts online plus explicitly paused/restarted batch, without claiming completion',()=>{
 const m=fixture();m.group.streams.push({tenantId:'T1',workload:'batch'});
 m.window.streams.push({tenantId:'T1',workload:'batch',source:'Synthetic normal batch',values:[{operationId:'allocate',rates:[0,0]},{operationId:'release',rates:[0,0]}]});
 m.context.cnPools.push({id:'BATCH-SYNTHETIC',tenantId:'T1',workloadKey:'batch'});
 m.material.cnEnvelope.failover.streams.push({id:'["T1","batch"]',normalShares:[{poolId:'BATCH-SYNTHETIC',fraction:1}]});
 m.input.cases[0].jointServices.sources.push({streamId:'["T1","batch"]',rate:100,unit:'db-tps'});
 m.window.faultReview.streams.push({tenantId:'T1',workload:'batch',streamId:'["T1","batch"]',source:'Synthetic fault batch',activity:['paused','running'],values:[{operationId:'allocate',rates:[0,150]},{operationId:'release',rates:[0,50]}]});
 const r=run(m);assert(r.timelineBound);assert.equal(r.totals.rate,500);assert(r.rows.some(row=>row[0]==='T1 / batch'&&row[2].includes('paused / running')));assert(!r.canRecover);
});
check('shared template lists all tenants and both workloads without guessing activity',()=>{
 const group={streams:[{tenantId:'T1',workload:'online'},{tenantId:'T2',workload:'online'},{tenantId:'T2',workload:'batch'}]};
 const t=api.template(group);assert.equal(t.streams.length,3);assert(t.streams.every(s=>s.activity===null&&s.values===null&&s.streamId===null));
});
check('legacy shared-capacity redline remains a withdrawal condition',()=>{const m=fixture();m.parent.errorCount=1;assert.equal(run(m).timelineBound,false);assert.equal(run(m).totals,null);});
check('read-only evaluation preserves all inputs',()=>{const m=fixture(),before=JSON.stringify(m);run(m);assert.equal(JSON.stringify(m),before);});
const out=process.env.REMEDIATION_TEST_OUTPUT;if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results},null,2));}
console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).map(x=>({name:x.name,error:x.error.split('\n').slice(0,3).join(' ')}))}));assert(results.every(x=>x.pass));
