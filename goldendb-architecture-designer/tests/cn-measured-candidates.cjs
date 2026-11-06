const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),api=require('../cn-measured-candidates.js'),envelope=require('../cn-execution-envelope.js'),capacity=require('../capacity-profiles.js'),{make,record,point}=require('./cn-envelope-fixture.cjs');
const results=[],out=process.env.REMEDIATION_TEST_OUTPUT;fs.mkdirSync(out,{recursive:true});
const base=()=>{const m=make();m.material.capacityProfiles.records.push(record('N2','online-cn','db-tps',40));m.input.points.push({...point('HALF','N2','ONLINE',['C1','C2']),run:{...point('HALF','N2','ONLINE',['C1','C2']).run,id:'alternative-run'}});return m;};
function data(m=base()){const e=envelope.evaluate(m.input,m.context,m.material,m.support,'2026-11-04T00:00:00Z');return {context:m.context,material:require('./cn-environment-fixture.cjs').attachEnvironment({...m.material,cnEnvelope:m.input},m.context),gate:{status:e.status,cnCountPoints:e.pointCatalog}};}
const run=d=>api.evaluate(d.context,d.material,d.gate),check=(name,f)=>{try{f();results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:e.stack})}},online=r=>r.rows.filter(x=>x.poolId==='ONLINE');
check('measured-only-2-and-4-no-1-no-3',()=>{const r=run(data());assert.deepEqual(online(r).map(x=>x.activeCount),[2,4]);assert.equal(r.excluded.length,1);assert(r.excluded[0].reason.includes('基点'));assert(online(r).every(x=>x.matched));});
check('safe-rate-once-and-window-once',()=>{const r=run(data());assert.deepEqual(online(r).map(x=>x.safeRate),[32,64]);const b=r.rows.find(x=>x.poolId==='BATCH');assert.equal(b.window.effectiveWork,1320);assert.equal(b.window.processingSeconds,33);assert.equal(b.window.availableSeconds,90);});
check('boundaries-and-read-only',()=>{const d=data(),before=JSON.stringify(d),r=run(d);assert.equal(JSON.stringify(d),before);assert(!r.canDeploy&&!r.canReduceInventory&&!r.appliedToSizing&&!r.authenticated);assert.equal(r.jointStatus,'未评估');assert(r.rows.every(x=>!x.canDeploy&&x.detail.includes('不能减少库存')));});
for(const [name,mut]of[
 ['sql',d=>d.material.capacityProfiles.records.find(r=>r.id==='N2').workload.sqlModelId='other'],
 ['data',d=>d.material.capacityProfiles.records.find(r=>r.id==='N2').workload.dataValue=2],
 ['unit',d=>d.material.capacityProfiles.records.find(r=>r.id==='N2').workload.dataUnit='TiB'],
 ['concurrency',d=>d.material.capacityProfiles.records.find(r=>r.id==='N2').workload.concurrency=32],
 ['p99',d=>d.material.capacityProfiles.records.find(r=>r.id==='N2').observed.p99Ms=30],
 ['errors',d=>d.material.capacityProfiles.records.find(r=>r.id==='N2').observed.errorRatio=.1],
 ['duration',d=>d.material.capacityProfiles.records.find(r=>r.id==='N2').workload.durationSeconds=50],
 ['schedule',d=>d.material.cnEnvelope.requests[0].schedule.endSeconds=900],
 ['retry',d=>d.material.cnEnvelope.points.find(p=>p.id==='HALF').retryRatio=.1],
 ['rate-short',d=>d.gate.cnCountPoints.find(p=>p.pointId==='HALF').safeRate=19],
 ['attempt-rate',d=>d.material.cnEnvelope.points.find(p=>p.id==='HALF').retryAccounting='attempt-rate'],
 ['fault',d=>d.material.capacityProfiles.records.find(r=>r.id==='N2').measurement.unavailableHostIds=['H1']]
])check('local-mismatch-'+name,()=>{const d=data();mut(d);const r=run(d),half=r.rows.find(x=>x.pointId==='HALF');assert(half&&!half.matched&&half.safeRate===null&&half.window===null);});
for(const[name,mut]of[
 ['platform',d=>d.material.cnEnvelope.points.find(p=>p.id==='HALF').platformModelId='other'],
 ['shared-model',d=>d.material.cnEnvelope.points.find(p=>p.id==='HALF').sharedModelId='other'],
 ['case',d=>d.material.cnEnvelope.points.find(p=>p.id==='HALF').caseId='other'],
 ['count',d=>d.gate.cnCountPoints.find(p=>p.pointId==='HALF').count=3],
 ['duplicate-id',d=>d.gate.cnCountPoints.find(p=>p.pointId==='HALF').activeCnIds=['C1','C1']],
 ['resources',d=>d.context.performanceInstances[0].memoryGb=384],
 ['unknown-cpu',d=>d.context.performanceInstances[0].known=false],
 ['catalog-shape',d=>d.gate.cnCountPoints.find(p=>p.pointId==='HALF').specs[0].cpuPhysicalCores=24]
])check('excluded-'+name,()=>{const d=data();mut(d);const r=run(d);assert(!r.rows.some(x=>x.pointId==='HALF'));assert(r.excluded.some(x=>x.pointId==='HALF'));});
check('heterogeneous-exact-shapes-not-averaged',()=>{const d=data();d.context.performanceInstances[0].cpuPhysicalCores=24;d.context.performanceInstances[0].memoryGb=384;for(const x of d.gate.cnCountPoints)for(const s of x.specs)if(s.instanceId==='C1')Object.assign(s,{cpuPhysicalCores:24,memoryGb:384});const r=run(d);assert(r.rows.find(x=>x.pointId==='HALF').specText.includes('1 × 24C/384GB'));assert(r.rows.find(x=>x.pointId==='HALF').specText.includes('1 × 8C/32GB'));});
check('raw-safe-margin-not-repeated',()=>{const m=base();m.material.capacityProfiles.records.find(x=>x.id==='N2').rate={basis:'safe',value:32,unit:'db-tps',factor:null};assert.equal(run(data(m)).rows.find(x=>x.pointId==='HALF').safeRate,32);});
check('isolated-measurement-not-joint-plan',()=>{const m=base();m.input.points.find(x=>x.id==='HALF').run.id='separate-run';const r=run(data(m));assert(r.rows.find(x=>x.pointId==='HALF').matched);assert.equal(r.jointStatus,'未评估');});
check('normal-single-only-excluded-but-fault-survivor-valid',()=>{const m=base();const p=m.input.points.find(x=>x.id==='FOUR'),q=m.input.requests[0],r=m.material.capacityProfiles.records.find(x=>x.id==='N4');p.activeCnIds=['C4'];p.run.id='fault-alone';p.caseId=q.caseId='FAULT';q.unavailableHostIds=r.measurement.unavailableHostIds=['H1'];r.scenario='host-loss';const d=data(m);const x=run(d).rows.find(x=>x.pointId==='FOUR');assert(x&&x.activeCount===1&&x.matched);});
check('batch-shortfall-no-positive',()=>{const d=data();d.gate.cnCountPoints.find(x=>x.pointId==='TWO').safeRate=1;const b=run(d).rows.find(x=>x.poolId==='BATCH');assert(!b.matched&&b.safeRate===null&&b.window===null);});
check('net-window-no-double-pause',()=>{const d=data();Object.assign(d.material.cnEnvelope.requests[1].window,{basis:'net',seconds:90,pauseSeconds:0});assert.equal(run(d).rows.find(x=>x.poolId==='BATCH').window.processingSeconds,33);});
check('double-retry-blocked',()=>{const d=data();Object.assign(d.material.cnEnvelope.requests[1].window,{retryBasis:'already-in-work',work:1320,workUnit:'db-attempts',retryRatio:.1});assert.equal(run(d).rows.find(x=>x.poolId==='BATCH').safeRate,null);});
for(const [name,mut] of [['root-block',d=>d.gate.status='阻断'],['no-catalog',d=>d.gate.cnCountPoints=[]],['no-material',d=>d.material=null],['reverse',d=>d.context.entry='reverse'],['anchor-absent',d=>d.material.cnEnvelope.requests=[]],['pool-incomplete',d=>d.context.cnPools.forEach(x=>x.complete=false)]])check('no-guess-'+name,()=>{const d=data();mut(d);assert.equal(run(d).rows.length,0);});
check('pair-budget-no-partial',()=>{const d=data();d.material.cnEnvelope.requests=Array.from({length:500},(_,i)=>({...d.material.cnEnvelope.requests[0],id:'Q'+i}));d.material.cnEnvelope.points=Array.from({length:100},(_,i)=>({...d.material.cnEnvelope.points[0],id:'P'+i}));const r=run(d);assert.equal(r.rows.length,0);assert(r.issues[0].includes('预算'));});
check('row-budget-withdraws-partial',()=>{const d=data();d.material.cnEnvelope.requests=Array.from({length:500},(_,i)=>({...d.material.cnEnvelope.requests[0],id:'Q'+i}));d.gate.cnCountPoints.push({...structuredClone(d.gate.cnCountPoints.find(x=>x.pointId==='HALF')),pointId:'HALF2',profileId:'N22'});d.material.cnEnvelope.points.push({...structuredClone(d.material.cnEnvelope.points.find(x=>x.id==='HALF')),id:'HALF2',profileId:'N22'});d.material.capacityProfiles.records.push({...structuredClone(d.material.capacityProfiles.records.find(x=>x.id==='N2')),id:'N22'});const r=run(d);assert.equal(r.rows.length,0);assert(r.issues.some(x=>x.includes('撤销部分')));});
for(const [name,mut]of [['binding',m=>m.input.binding.snapshot={changed:true}],['profile-support',m=>m.support=null],['bad-resource',m=>m.context.performanceInstances[0].known=false],['missing-selection',m=>m.input.requests[0].pointId=null]])check('pipeline-'+name,()=>{const m=base();mut(m);const r=run(data(m));assert(!r.rows.some(x=>x.matched&&x.poolId==='ONLINE'));});
fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results,sourceHashes:Object.fromEntries(['cn-measured-candidates.js','cn-execution-envelope.js','production-contract.js','tests/cn-measured-candidates.cjs'].map(n=>[n,crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',n))).digest('hex')]))},null,2));console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass)}));if(results.some(x=>!x.pass))process.exitCode=1;
