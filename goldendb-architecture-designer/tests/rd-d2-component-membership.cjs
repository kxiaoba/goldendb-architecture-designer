const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const api=require('../component-membership.js'),fault=require('../fault-domain-diagnostics.js'),production=require('../production-contract.js'),{make}=require('./rd-d2-membership-fixture.cjs');
const results=[],now='2026-11-12T00:00:00Z';
function check(name,fn){try{fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});}}
const run=m=>api.evaluate(m.input,m.context,m.material,now);
check('6data replicas are3 declared voters; management CM/INSIGHT are2/0 independently',()=>{const r=run(make());assert(r.declarationsMatched,JSON.stringify(r.issues));assert.deepEqual(r.groups.map(g=>[g.id,g.memberCount,g.declaredVoters,g.declaredArbiters,g.declaredEligible]),[['T1-DN-G1',6,3,0,2],['T1-GTM',3,3,0,1],['MGR/CM',2,2,0,2],['MGR/INSIGHT',2,0,0,0]]);assert(r.groups.every(g=>g.electionStatus==='未评估'));assert(!r.canDeploy&&!r.authenticated);assert(!('quorum' in r));});
check('centre failure keeps data3 but voter2/1; no election threshold inferred',()=>{const m=make(),r=run(m),f=fault.evaluate({groups:m.context.replicaGroups,hosts:m.context.hostZones,components:m.context.components.map(c=>({...c,memberKey:c.role}))},m.material.topology,true);const rows=api.faultRows(r,f).filter(x=>x.groupId==='T1-DN-G1'&&x.domain.startsWith('规划中心'));assert.deepEqual(rows.map(x=>[x.data,x.voters,x.eligible]),[[3,2,1],[3,1,1]]);assert(rows.every(x=>x.arbiters===0&&x.status.includes('实际选主未评估')));});
check('template preserves material and leaves voters/runtime IDs/arbiters unknown, no guessed MGR group',()=>{const m=make(),before=JSON.stringify(m),t=production.membershipTemplate(m.context,m.material);assert.equal(JSON.stringify(m),before);assert(t.replicaMembership.groups.every(g=>g.type!=='MGR'&&g.members.every(v=>v.voter===null&&v.promotionEligible===null&&v.runtimeMemberId===null)));assert(t.replicaMembership.groups.every(g=>g.arbitration.state==='unknown'));assert.equal(t.replicaMembership.managementCatalog.serviceIds,null);assert.deepEqual(t.design,m.material.design);assert.deepEqual(t.evidence,m.material.evidence);assert(!api.evaluate(t.replicaMembership,m.context,t,now).declarationsMatched);});
check('evaluation is read-only',()=>{const m=make(),before=JSON.stringify(m);run(m);assert.equal(JSON.stringify(m),before);});
for(const [name,mutate,code]of[
 ['wrong schema',m=>m.input.schema='other','membership-schema'],
 ['extra self approval',m=>m.input.canDeploy=true,'membership-field'],
 ['member approval field',m=>m.input.groups[0].members[0].approved=true,'membership-field'],
 ['wrong member identity, same count',m=>m.input.groups[0].members[0].instanceId='G0','membership-member-reference'],
 ['duplicate declared instance',m=>m.input.groups[0].members[1].instanceId='D0','membership-members'],
 ['duplicate native member',m=>m.input.groups[0].members[1].runtimeMemberId=m.input.groups[0].members[0].runtimeMemberId,'membership-runtime-identity'],
 ['omit nonvoting data member',m=>m.input.groups[0].members.pop(),'membership-member-coverage'],
 ['duplicated group',m=>m.input.groups.push(structuredClone(m.input.groups[0])),'membership-group'],
 ['cross group policy',m=>m.input.groups[0].policyId='POLICY-GTM','membership-policy-reference'],
 ['unused policy',m=>m.input.policies.push({...m.input.policies[0],id:'UNUSED'}),'membership-unused-policy'],
 ['generic management votes',m=>m.input.groups[2].id='MGR','membership-group'],
 ['empty management catalog',m=>m.input.managementCatalog.serviceIds=[],'membership-management-catalog'],
 ['future observation',m=>m.input.groups[0].observedAt='2099-01-01T00:00:00Z','membership-observed-time'],
 ['invalid UTC calendar',m=>m.input.groups[0].observedAt='2026-02-30T00:00:00Z','membership-observed-time'],
 ['stale design revision',m=>m.material.design.revision='r2','membership-binding'],
 ['stale target build',m=>m.material.design.targetVersion='6.1.4-P3','membership-binding'],
 ['stale physical topology',m=>m.material.topology.hosts[0].physicalId='NEW-ASSET','membership-binding'],
 ['stale resource spec',m=>m.context.performanceInstances[0].cpuPhysicalCores=8,'membership-binding'],
 ['stale snapshot',m=>m.context.snapshot.changed=true,'membership-binding'],
 ['unsupported product',m=>m.material.design.productId='goldendb-lite-v7','membership-product-model'],
 ['unknown evidence',m=>m.input.evidenceIds=['MISSING'],'membership-proof-reference'],
 ['failed HA evidence',m=>m.material.evidence.find(e=>e.id==='ha').result='fail','membership-negative-proof'],
 ['expired HA evidence',m=>m.material.evidence.find(e=>e.id==='ha').validUntil=now,'membership-proof-time'],
 ['proof digest changed under same ID',m=>m.material.evidence.find(e=>e.id==='ha').sha256='b'.repeat(64),'membership-binding'],
 ['proof wrong version',m=>m.material.evidence.find(e=>e.id==='ha').targetVersion='other','membership-proof-binding'],
 ['same-host group',m=>m.context.components[1].hostId='H0','membership-placement'],
 ['partial current group',m=>m.context.components.splice(0,1),'membership-placement'],
 ['non-text current role',m=>m.context.components[0].role=5,'membership-placement'],
 ['incomplete build',m=>m.material.design.targetVersion='6.1','membership-build'],
 ['unplanned arbiter',m=>m.input.groups[0].arbitration={state:'recorded',source:'synthetic',members:[{instanceId:'NEW',runtimeMemberId:'AR1',voter:true,dataTb:0}]},'membership-arbiter-unplanned'],
 ['arbiter storing data',m=>m.input.groups[0].arbitration={state:'recorded',source:'synthetic',members:[{instanceId:'D0',runtimeMemberId:'AR1',voter:true,dataTb:1}]},'membership-arbiter-data'],
 ['none with real arbiter list',m=>m.input.groups[0].arbitration.members=[{instanceId:'NEW'}],'membership-arbitration-members']
])check(name,()=>{const m=make();mutate(m);const r=run(m);assert(r.issues.some(i=>i.code===code),JSON.stringify(r.issues));assert.equal(r.status,'阻断');assert(r.groups.every(g=>g.declaredVoters===null&&!g.declarationsMatched));});
for(const [name,mutate]of[
 ['unknown vote',m=>m.input.groups[0].members[0].voter=null],
 ['string false is not false',m=>m.input.groups[0].members[0].voter='false'],
 ['unknown promotion eligibility',m=>m.input.groups[0].members[0].promotionEligible=null],
 ['unknown arbitration not none',m=>m.input.groups[0].arbitration={state:'unknown',source:null,members:null}],
 ['missing source',m=>m.input.groups[0].memberSource=null],
 ['missing TEAM config',m=>m.input.policies[0].teamRule=null],
 ['missing write confirmation',m=>m.input.policies[0].confirmationRule=null],
 ['unknown policy proof',m=>{m.material.evidence.find(e=>e.id==='ha').result='unknown';m.input.configuration=api.configuration(m.context,m.material);}],
 ['missing management inventory',m=>{m.input.managementCatalog=null;m.input.groups=m.input.groups.filter(g=>g.type!=='MGR');m.input.policies=m.input.policies.filter(g=>g.type!=='MGR');}],
 ['proof lacks version support',m=>{m.input.evidenceIds=['ha'];m.input.policies.forEach(p=>p.evidenceIds=['ha']);}]
])check(name,()=>{const m=make();mutate(m);const r=run(m);assert(!r.declarationsMatched);assert.equal(r.status,'未评估',JSON.stringify(r.issues));assert(!r.canDeploy);});
check('omitted group is pending, not inferred from another same-size group',()=>{const m=make();m.input.groups=m.input.groups.filter(g=>g.id!=='MGR/INSIGHT');m.input.policies=m.input.policies.filter(g=>g.serviceId!=='INSIGHT');const r=run(m);assert.equal(r.status,'未评估');assert(r.issues.some(i=>i.message.includes('MGR/INSIGHT')));});
check('a five-member partial declaration does not silently shrink the six planned data replicas',()=>{const m=make();m.input.groups[0].members.pop();const r=run(m);assert.equal(r.groups[0].memberCount,5);assert.equal(r.groups[0].dataReplicas,6);assert.equal(r.groups[0].declaredVoters,null);assert.equal(r.status,'阻断');});
check('declared planned arbiter contributes a vote but zero data; its isolated host failure is included',()=>{const m=make();m.context.hostIds.push('HA');m.context.hostZones.push({id:'HA',zone:'1'});m.context.components.push({id:'AR',type:'ARBITER',group:'T1-DN-G1',hostId:'HA',zone:'1'});m.context.performanceInstances.push({instanceId:'AR',known:true,cpuPhysicalCores:2,memoryGb:8});m.material.design.snapshot=structuredClone(m.context.snapshot);m.input.configuration=api.configuration(m.context,m.material);m.input.groups[0].arbitration={state:'recorded',source:'Synthetic planned arbiter with distinct instance and resources',members:[{instanceId:'AR',runtimeMemberId:'ARB1',voter:true,dataTb:0}]};const r=run(m);assert(r.declarationsMatched,JSON.stringify(r.issues));assert.equal(r.groups[0].declaredVoters,4);assert.equal(r.groups[0].dataReplicas,6);const f=fault.evaluate({groups:m.context.replicaGroups,hosts:m.context.hostZones,components:m.context.components.map(c=>({...c,memberKey:c.role}))});const a=api.faultRows(r,f).find(x=>x.groupId==='T1-DN-G1'&&x.domain==='主机 HA');assert.deepEqual([a.data,a.voters,a.arbiters],[6,3,0]);assert(!r.canDeploy);});
check('root contract revokes membership counts on unrelated structural redline',()=>{const m=make();const r=production.evaluate(m.material,m.context,now);assert(r.membershipReport,JSON.stringify(r.issues));assert.equal(r.errorCount,0,JSON.stringify(r.issues));assert(r.membershipReport.declarationsMatched);const blocked=production.evaluate(m.material,{...m.context,structuralStatus:'blocked'},now);assert.equal(blocked.status,'阻断');assert(!blocked.membershipReport.declarationsMatched);assert(blocked.membershipReport.groups.every(g=>g.declaredVoters===null));});
check('root template missing membership makes actual group context unassessed, not deployment approved',()=>{const m=make();m.material.replicaMembership=null;const r=production.evaluate(m.material,m.context,now);assert(!r.materialsComplete&&!r.canDeploy);assert(r.issues.some(i=>i.code==='membership-missing'));});
check('tool size budget does not return partial successful groups',()=>{const m=make();m.input.groups=Array(2001).fill(m.input.groups[0]);const r=run(m);assert.equal(r.status,'阻断');assert(r.issues.some(i=>i.code==='membership-budget'));assert.equal(r.groups.length,0);});
check('HTML handles names as text and unknown values stay unknown',()=>{const m=make();m.input.groups[0].memberSource=null;const r=run(m);r.issues[0].message='<img src=x>';assert(api.html(r).includes('&lt;img src=x&gt;'));assert(!api.html(r).includes('<img src=x>'));assert(api.tableRows(r)[0].includes('未评估'));});
check('null, malformed and non-finite inputs cannot be treated as an empty verified directory',()=>{const m=make();assert.equal(api.evaluate(null,m.context,m.material,now).status,'未评估');for(const v of [7,[],{...m.input,n:NaN}]){const r=api.evaluate(v,m.context,m.material,now);assert.equal(r.status,'阻断');assert(!r.declarationsMatched);}});
const out=process.env.REMEDIATION_TEST_OUTPUT;if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,failed:results.filter(r=>!r.pass)}));assert(results.every(r=>r.pass));
