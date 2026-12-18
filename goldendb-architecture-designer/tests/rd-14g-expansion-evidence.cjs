const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {metro,rebind}=require('./rd-14f-metro-fixture.cjs');
const production=require('../production-contract');
const core=require('../expansion-evidence-review');
const strict=require('../strict-json-source');

const NOW='2026-11-28T00:00:00Z';
const REFERENCE='可作为复核参考', CHANGED='需更新证据', UNKNOWN='待核对';
const results=[];
const gate=()=>{
  const {c,m}=metro();
  return {schema:core.GATE,exportStatus:'不可采购草稿',context:c,material:m,report:{canDeploy:true}};
};
const table=f=>f.material.scenarioConstraints.tables.items[0];
const link=f=>f.material.scenarioConstraints.metro.items[0];
const evaluate=(a,b)=>core.evaluate(a,b,NOW);
function check(name,run){
  try{run();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});}
}

check('same physical scope in r1 and r2 keeps reference only; saved verdict is ignored',()=>{
  const a=gate(),b=structuredClone(a);
  b.material.design.revision='r2';
  for(const e of b.material.evidence)e.revision='r2';
  rebind(b.context,b.material);
  const r=evaluate(a,b);
  assert.equal(r.scopeMatched,true);
  assert.deepEqual([r.baseline.revision,r.candidate.revision],['r1','r2']);
  assert.deepEqual(r.inventory.hosts,{before:6,after:6,net:0});
  assert.deepEqual([r.tables[0].status,r.metro[0].status],[REFERENCE,REFERENCE]);
  assert.equal(r.readOnly,true);
  assert.deepEqual([r.canReuseAutomatically,r.canDeploy,r.productionApproved],[false,false,false]);
  assert.equal(a.report.canDeploy,true);
});

check('changing only table mapping detaches R8, and does not detach R9',()=>{
  const a=gate(),b=structuredClone(a);table(b).mappingVersion='route-r2';
  const r=evaluate(a,b);
  assert.equal(r.tables[0].status,CHANGED);
  assert.match(r.tables[0].detail,/表数据、路由或门槛/);
  assert.equal(r.metro[0].status,REFERENCE);
});

check('tenant gains a logical DN Group and old table scope requires remapping',()=>{
  const a=gate(),b=structuredClone(a),c=b.context,m=b.material;
  c.components[3].group='T1-DN-G2';
  c.replicaGroups.push({id:'T1-DN-G2',type:'DN'});
  rebind(c,m);
  const r=evaluate(a,b);
  assert.deepEqual(r.inventory.dnGroups,{before:1,after:2,net:1});
  assert.equal(r.tables[0].status,CHANGED);
  assert.match(r.tables[0].detail,/Group 集合/);
  assert.notEqual(r.metro[0].status,REFERENCE);
});

check('an idle host increase records logical inventory without invalidating unchanged scopes',()=>{
  const a=gate(),b=structuredClone(a),c=b.context,m=b.material;
  c.hostIds.push('FREE');
  c.hostZones.push({id:'FREE',zone:'0'});
  c.snapshot.hosts.push('FREE');
  m.design.snapshot=structuredClone(c.snapshot);
  m.topology.hosts.push({...m.topology.hosts[0],id:'FREE',physicalId:'ASSET-FREE'});
  m.infrastructure.hosts.push({...m.infrastructure.hosts[0],id:'FREE'});
  rebind(c,m);
  const r=evaluate(a,b);
  assert.deepEqual(r.inventory.hosts,{before:6,after:7,net:1});
  assert.deepEqual(r.inventory.addedHostLabels,['FREE']);
  assert.deepEqual([r.tables[0].status,r.metro[0].status],[REFERENCE,REFERENCE],
    JSON.stringify(production.evaluate(m,c,NOW).issues.filter(i=>i.severity==='error')));
});

check('same host label with a replaced asset triggers new evidence on its groups and path',()=>{
  const a=gate(),b=structuredClone(a);
  const {context:c,material:m}=b;
  m.topology.hosts.find(v=>v.id==='H2').physicalId='REPLACEMENT-H2';
  rebind(c,m);
  const r=evaluate(a,b);
  assert.deepEqual(r.inventory.changedHostDeclarations,['H2']);
  assert.equal(r.tables[0].status,CHANGED);
  assert.notEqual(r.metro[0].status,REFERENCE);
});

check('planned endpoint resource change requires RTT at the new conditions',()=>{
  const a=gate(),b=structuredClone(a);
  const endpoint=b.context.performanceInstances.find(v=>v.instanceId==='D2');
  assert(endpoint);
  endpoint.cpuPhysicalCores+=1;
  rebind(b.context,b.material);
  const r=evaluate(a,b);
  assert.equal(r.tables[0].status,REFERENCE);
  assert.equal(r.metro[0].status,CHANGED);
  assert.match(r.metro[0].detail,/端点主机资源/);
});

check('a selected alternate forward route requires new RTT while the table scope remains stable',()=>{
  const a=gate(),b=structuredClone(a),{context:c,material:m}=b;
  const physical=m.connectivity.routing.physical;
  const previous=physical.paths.find(p=>p.id==='PP-ADJ-4');
  physical.paths.push({...structuredClone(previous),id:'RD14G-ALT'});
  (physical.selections??=[]).push({id:'RD14G-SEL',adjacencyId:previous.adjacencyId,activePathId:'RD14G-ALT',
    mode:'declared-single-active',source:'Synthetic route change'});
  rebind(c,m);
  const current=production.scenarioConstraintsTemplate(c,m).scenarioConstraints.metro.items[0];
  assert.deepEqual(current.binding.forward.paths.map(p=>p.pathId),['RD14G-ALT']);
  const stale=evaluate(a,b);
  assert.equal(stale.metro[0].status,CHANGED);
  link(b).binding=current.binding;
  link(b).observation=current.observation;
  const r=evaluate(a,b);
  assert.equal(r.tables[0].status,REFERENCE);
  assert.equal(r.metro[0].status,CHANGED);
  assert.match(r.metro[0].detail,/往返路径/);
  if(process.env.REMEDIATION_TEST_OUTPUT){
    fs.mkdirSync(process.env.REMEDIATION_TEST_OUTPUT,{recursive:true});
    fs.writeFileSync(path.join(process.env.REMEDIATION_TEST_OUTPUT,'path-changed.json'),JSON.stringify(r,null,2));
  }
});

check('a missing route or unresolved physical identity cannot be reused',()=>{
  const a=gate(),b=structuredClone(a);
  b.material.sharedFaultScopes=null;
  assert.equal(evaluate(a,b).metro[0].status,UNKNOWN);
  b.material.topology.hosts[0].physicalId=null;
  assert.equal(evaluate(a,b).tables[0].status,UNKNOWN);
});

check('expiration or a failed parent gate overrides a forged previously saved positive report',()=>{
  const a=gate(),b=structuredClone(a);
  const end='2026-10-31T00:00:00Z';
  for(const e of a.material.evidence)e.validUntil=end;
  const stale=evaluate(a,b);
  assert.deepEqual([stale.tables[0].status,stale.metro[0].status],[UNKNOWN,UNKNOWN]);
  b.material.evidence.find(x=>x.category==='security').result='fail';
  const refused=evaluate(gate(),b);
  assert.equal(refused.candidate.gateStatus,'阻断');
  assert.deepEqual([refused.tables[0].status,refused.metro[0].status],[UNKNOWN,UNKNOWN]);
});

check('environment, product build, design and entry mismatches yield incomparable counts',()=>{
  for(const change of [
    b=>b.material.design.environmentId='another-prod',
    b=>b.material.design.targetVersion='6.2.9',
    b=>b.material.design.productId='goldendb-lite-v7',
    b=>b.material.design.id='another-design',
    b=>b.context.entry='reverse'
  ]){
    const a=gate(),b=structuredClone(a);change(b);
    const r=evaluate(a,b);
    assert.equal(r.scopeMatched,false);
    assert.equal(r.inventory.hosts.net,null);
    assert.deepEqual([r.tables[0].status,r.metro[0].status],[UNKNOWN,UNKNOWN]);
  }
});

check('absent baseline observations and table removed from declarations stay explicitly unresolved',()=>{
  const a=gate(),b=structuredClone(a);
  a.material.scenarioConstraints.tables.items=[];
  assert.equal(evaluate(a,b).tables[0].status,'新增对象待取证');
  assert.equal(evaluate(b,a).tables[0].status,'候选未列此对象');
  const empty=structuredClone(b);
  empty.material=null;
  assert.equal(evaluate(a,empty).scopeMatched,false);
});

check('duplicate host identity and malformed JSON cannot produce a comparison',()=>{
  const a=gate(),b=structuredClone(a);b.context.hostIds[1]=b.context.hostIds[0];
  const r=evaluate(a,b);
  assert.equal(r.status,'输入错误');
  assert.equal(r.inventory,null);
  assert.throws(()=>strict.parse(Buffer.from('{"schema":1,"schema":2}'),{bytes:core.FILE_LIMIT,nodes:600000}),/重复键/);
  assert.throws(()=>strict.parse(Buffer.of(0xff),{bytes:core.FILE_LIMIT,nodes:600000}),/UTF-8/);
});

const out=process.env.REMEDIATION_TEST_OUTPUT;
if(out){
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results},null,2));
}
console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,failures:results.filter(x=>!x.pass)},null,2));
assert(results.every(x=>x.pass));
