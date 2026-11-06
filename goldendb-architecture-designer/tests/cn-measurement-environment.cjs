const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),api=require('../cn-measurement-environment.js'),envelope=require('../cn-execution-envelope.js'),candidates=require('../cn-measured-candidates.js'),{make}=require('./cn-envelope-fixture.cjs'),{attachEnvironment}=require('./cn-environment-fixture.cjs'),results=[],out=process.env.REMEDIATION_TEST_OUTPUT;fs.mkdirSync(out,{recursive:true});
function data(){const m=make();m.material=attachEnvironment({...m.material,cnEnvelope:m.input},m.context);m.input=m.material.cnEnvelope;return m;}
const run=m=>api.evaluate(m.input.environmentRuns,m.context,m.material,'2026-11-04T00:00:00Z'),joint=m=>m.input.environmentRuns.find(x=>x.run.id==='joint-run'),check=(name,f)=>{try{f();results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:e.stack})}};
check('two-runs-explicit-retained-states',()=>{const r=run(data());assert.equal(r.status,'声明运行环境完整，未认证');assert.equal(r.runs.length,2);assert(r.runs.every(x=>x.complete&&!x.authenticated&&!x.canDeploy));});
check('read-only',()=>{const m=data(),before=JSON.stringify(m);run(m);assert.equal(JSON.stringify(m),before);});
check('template-prefills-current-not-measured-states',()=>{const m=data(),t=api.template(m.context,m.material);assert.equal(t.length,2);assert(t.every(x=>x.activePointIds===null&&x.idleCnIds===null&&x.backgroundLoads===null&&x.unavailableHostIds===null&&x.evidenceIds.length===0));assert(t.every(x=>x.keptInstanceIds.length===6));m.input.environmentRuns=t;assert(!run(m).runs.some(x=>x.complete));});
for(const [name,mut,code]of [
 ['unknown-field',m=>joint(m).productionApproved=true,'cn-env-field'],
 ['wrong-run',m=>joint(m).run.id='fabricated','cn-env-run'],
 ['wrong-time',m=>joint(m).run.end='2026-10-01T00:11:00Z','cn-env-run'],
 ['future',m=>joint(m).run.end='2099-01-01T00:00:00Z','cn-env-time'],
 ['invalid-date',m=>joint(m).run.start='2026-02-30T00:00:00Z','cn-env-time'],
 ['duplicate-run',m=>m.input.environmentRuns.push(structuredClone(joint(m))),'cn-env-run'],
 ['relabel-cpu',m=>joint(m).configuration.resources[0].cpuPhysicalCores=24,'cn-env-configuration'],
 ['relabel-layout',m=>joint(m).configuration.capacity.snapshot.changed=true,'cn-env-configuration'],
 ['relabel-version',m=>joint(m).configuration.targetVersion='V7.9.0','cn-env-configuration'],
 ['drop-retained-instance',m=>joint(m).keptInstanceIds.pop(),'cn-env-kept'],
 ['alias-retained-instance',m=>joint(m).keptInstanceIds[0]='C2','cn-env-kept'],
 ['unknown-retained-instance',m=>joint(m).keptInstanceIds.push('UNKNOWN'),'cn-env-kept'],
 ['omit-simultaneous-point',m=>joint(m).activePointIds.pop(),'cn-env-active'],
 ['repeated-point',m=>joint(m).activePointIds.push('FOUR'),'cn-env-state'],
 ['foreign-point',m=>joint(m).activePointIds[0]='ONE','cn-env-active'],
 ['omit-idle-CN',m=>m.input.environmentRuns.find(x=>x.run.id==='baseline-run').idleCnIds.pop(),'cn-env-partition'],
 ['active-also-idle',m=>joint(m).idleCnIds.push('C1'),'cn-env-partition'],
 ['unknown-idle',m=>joint(m).idleCnIds.push('OTHER'),'cn-env-partition'],
 ['different-loss',m=>joint(m).unavailableHostIds=['H1'],'cn-env-loss'],
 ['unknown-loss',m=>joint(m).unavailableHostIds=['OTHER'],'cn-env-loss'],
 ['untracked-background-target',m=>joint(m).backgroundLoads=[{id:'B',modelId:'CDC-v1',targetInstanceIds:['UNKNOWN'],evidenceIds:['CAP']}],'cn-env-background'],
 ['background-on-idle-CN',m=>m.input.environmentRuns.find(x=>x.run.id==='baseline-run').backgroundLoads=[{id:'B',modelId:'batch-v1',targetInstanceIds:['C2'],evidenceIds:['CAP']}],'cn-env-background'],
 ['unknown-background-field',m=>joint(m).backgroundLoads=[{id:'B',modelId:'CDC-v1',targetInstanceIds:['C1'],evidenceIds:['CAP'],approved:true}],'cn-env-field'],
 ['empty-background-model',m=>joint(m).backgroundLoads=[{id:'B',modelId:'',targetInstanceIds:['C1'],evidenceIds:['CAP']}],'cn-env-background'],
 ['duplicate-background',m=>joint(m).backgroundLoads=Array(2).fill({id:'B',modelId:'CDC-v1',targetInstanceIds:['C1'],evidenceIds:['CAP']}),'cn-env-background'],
 ['missing-evidence-reference',m=>joint(m).evidenceIds=['UNKNOWN'],'cn-env-evidence']
])check('error-'+name,()=>{const m=data();mut(m);const r=run(m);assert(r.issues.some(x=>x.code===code),JSON.stringify(r));assert(!r.runs.some(x=>x.complete));});
for(const [name,mut,code] of [
 ['missing-whole',m=>delete m.input.environmentRuns,'cn-env-missing'],
 ['no-runs',m=>m.input.environmentRuns=[],'cn-env-missing'],
 ['no-configuration',m=>joint(m).configuration=null,'cn-env-configuration'],
 ['no-kept',m=>joint(m).keptInstanceIds=null,'cn-env-kept'],
 ['no-active',m=>joint(m).activePointIds=null,'cn-env-state'],
 ['no-idle',m=>joint(m).idleCnIds=null,'cn-env-state'],
 ['no-failures',m=>joint(m).unavailableHostIds=null,'cn-env-state'],
 ['no-background',m=>joint(m).backgroundLoads=null,'cn-env-background'],
 ['no-evidence',m=>joint(m).evidenceIds=[],'cn-env-evidence'],
 ['no-inventory-proof',m=>joint(m).evidenceIds=['CAP'],'cn-env-inventory-proof'],
 ['no-shared-proof',m=>{m.material.evidence.push({id:'CAP2',category:'capacity',result:'pass'});m.material.capacityProfiles.records.find(x=>x.id==='B2').evidenceIds=['CAP2'];joint(m).evidenceIds.push('CAP2')},'cn-env-joint-proof'],
 ['uncompleted-evidence',m=>m.material.evidence.find(x=>x.id==='INV').result='unknown','cn-env-evidence-result'],
 ['background-without-proof',m=>joint(m).backgroundLoads=[{id:'B',modelId:'CDC-v1',targetInstanceIds:['C1'],evidenceIds:[]}],'cn-env-background-proof']
])check('unknown-'+name,()=>{const m=data();mut(m);const r=run(m);assert(r.issues.some(x=>x.code===code),JSON.stringify(r));assert(!r.runs.find(x=>x.run?.id==='joint-run')?.complete);});
check('explicit-background-load-preserved-no-capacity-addition',()=>{const m=data();joint(m).backgroundLoads=[{id:'CDC',modelId:'synthetic-CDC-v1',targetInstanceIds:['C1'],evidenceIds:['CAP']}];assert(run(m).runs.find(x=>x.run.id==='joint-run').complete);});
check('different-shared-model-is-error',()=>{const m=data();m.input.points.find(x=>x.id==='TWO').sharedModelId='OTHER';assert(run(m).issues.some(x=>x.code==='cn-env-model'));});
check('baseline-cannot-share-run-with-multicn-same-pool',()=>{const m=data();m.input.points[0].run={...m.input.points[1].run};joint(m).activePointIds.push('ONE');assert(run(m).issues.some(x=>x.code==='cn-env-pool'));});
for(const value of [null,7,{},[null],[7]])check('malformed-'+JSON.stringify(value),()=>{const m=data();m.input.environmentRuns=value;const r=run(m);assert(r.issues.length);assert(!r.runs.some(x=>x.complete));});
for(const field of ['activePointIds','idleCnIds','unavailableHostIds','backgroundLoads','evidenceIds'])for(const value of [7,{}])check('malformed-'+field+'-'+JSON.stringify(value),()=>{const m=data();joint(m)[field]=value;if(field!=='backgroundLoads')joint(m).backgroundLoads=[{id:'B',modelId:'CDC-v1',targetInstanceIds:['C1'],evidenceIds:['CAP']}];assert(run(m).issues.length);});
check('budget-no-partial-coverage',()=>{const m=data();m.input.environmentRuns=Array(101).fill(joint(m));const r=run(m);assert.equal(r.runs.length,0);assert(r.issues.some(x=>x.code==='cn-env-json'));});
check('sparse-json-no-crash',()=>{const m=data();delete m.input.environmentRuns[0];assert.equal(run(m).status,'阻断');});
check('nonfinite-json',()=>{const m=data();joint(m).configuration.resources[0].memoryGb=Infinity;assert.equal(run(m).status,'阻断');});
check('missing-environment-withdraws-candidate-rate',()=>{const m=data();delete m.input.environmentRuns;const e=envelope.evaluate(m.input,m.context,m.material,m.support),r=candidates.evaluate(m.context,m.material,{status:e.status,cnCountPoints:e.pointCatalog});assert(r.rows.length);assert(r.rows.every(x=>!x.matched&&x.safeRate===null));});
check('same-run-required-CN-pools-covered-not-production',()=>{const m=data(),e=envelope.evaluate(m.input,m.context,m.material,m.support),r=candidates.evaluate(m.context,m.material,{status:e.status,cnCountPoints:e.pointCatalog});assert(r.rows.every(x=>x.matched&&x.measurementCoverageStatus==='当前必需CN池声明覆盖，未认证'));assert(!r.canDeploy&&!r.canReduceInventory);assert.equal(r.jointStatus,'未评估');});
check('single-pool-test-not-all-required-coverage',()=>{const m=data();m.input.points.find(x=>x.id==='TWO').run.id='batch-alone';m.material=attachEnvironment({...m.material,cnEnvelope:m.input},m.context);m.input=m.material.cnEnvelope;const e=envelope.evaluate(m.input,m.context,m.material,m.support),r=candidates.evaluate(m.context,m.material,{status:e.status,cnCountPoints:e.pointCatalog});assert(r.rows.some(x=>x.matched));assert(r.rows.every(x=>x.measurementCoverageStatus==='未评估'));});
check('DN-GTM-kept-even-if-not-CN',()=>{const m=data();m.context.components.push({id:'D1',type:'DN',hostId:'H1'},{id:'G1',type:'GTM',hostId:'H2'});m.context.performanceInstances.push({instanceId:'D1',cpuPhysicalCores:16,memoryGb:64},{instanceId:'G1',cpuPhysicalCores:8,memoryGb:32});m.material=attachEnvironment({...m.material,cnEnvelope:m.input},m.context);m.input=m.material.cnEnvelope;assert(run(m).runs.every(x=>x.complete&&x.keptCount===8));joint(m).keptInstanceIds=joint(m).keptInstanceIds.filter(x=>x!=='D1');assert(run(m).issues.some(x=>x.code==='cn-env-kept'));});
check('joint-coverage-counts-normal-only-not-full-fault',()=>{const m=data(),e=envelope.evaluate(m.input,m.context,m.material,m.support),r=candidates.evaluate(m.context,m.material,{status:e.status,cnCountPoints:e.pointCatalog});assert.equal(r.coverageRuns.length,1);assert.equal(r.coverageRuns[0].scenario,'normal');assert.equal(r.jointStatus,'未评估');});
check('failed-host-CN-neither-idle-nor-active',()=>{const m=data();m.input.points=m.input.points.filter(x=>x.id==='FOUR');m.input.points[0].activeCnIds=['C2','C3','C4'];m.material.capacityProfiles.records=m.material.capacityProfiles.records.filter(x=>x.id==='N4');m.material.capacityProfiles.records[0].scenario='host-loss';m.material.capacityProfiles.records[0].measurement.unavailableHostIds=['H1'];m.material=attachEnvironment({...m.material,cnEnvelope:m.input},m.context);m.input=m.material.cnEnvelope;assert(run(m).runs[0].complete);assert(!m.input.environmentRuns[0].idleCnIds.includes('C1'));assert.equal(run(m).runs[0].keptCount,6);});
check('failing-source-profile-never-positive-candidate',()=>{const m=data();m.material.capacityProfiles.records[1].observed.errorRatio=.8;const e=envelope.evaluate(m.input,m.context,m.material,m.support),r=candidates.evaluate(m.context,m.material,{status:e.status,cnCountPoints:e.pointCatalog});assert(!r.rows.some(x=>x.safeRate!=null));});
check('capture-resources-not-floored-or-averaged',()=>{const m=data();m.context.performanceInstances[0].memoryGb=384;m.context.performanceInstances[0].cpuPhysicalCores=24;m.material=attachEnvironment({...m.material,cnEnvelope:m.input},m.context);m.input=m.material.cnEnvelope;assert.equal(m.input.environmentRuns[0].configuration.resources[0].memoryGb,384);assert(run(m).runs.every(x=>x.complete));});
check('bad-current-directory-no-partial-positive',()=>{const m=data();m.context.components.push({...m.context.components[0]});const r=run(m);assert.equal(r.runs.length,0);assert(r.issues.some(x=>x.code==='cn-env-context'));});
fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results,sourceHashes:Object.fromEntries(['cn-measurement-environment.js','cn-measured-candidates.js','cn-execution-envelope.js','production-contract.js','tests/cn-environment-fixture.cjs','tests/cn-measurement-environment.cjs'].map(n=>[n,crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',n))).digest('hex')]))},null,2));console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass)}));if(results.some(x=>!x.pass))process.exitCode=1;
