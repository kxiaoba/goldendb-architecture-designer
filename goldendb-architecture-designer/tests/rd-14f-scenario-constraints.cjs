const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const scenario=require('../scenario-constraints-review.js');
const production=require('../production-contract.js');
const {make}=require('./rd-d3-shared-scopes-fixture.cjs');
const {metro,rebind}=require('./rd-14f-metro-fixture.cjs');
const NOW='2026-11-28T00:00:00Z';
const END='2026-09-30T23:50:00Z';
const GOOD='声明条件满足，待独立核验';
const results=[];
function check(name,run){
  try{run();results.push({name,pass:true});}
  catch(e){results.push({name,pass:false,error:e.stack});}
}
function fillTable(table){
  Object.assign(table,{tableId:'orders',partitionKey:'synthetic:account_id',mappingVersion:'route-r1',
    asOf:END,totalRows:120000000,maxRowsPerGroup:100000000,limitSource:'Synthetic project threshold',
    hotKeyAssessment:'listed', hotKeys:[{keyId:'opaque-key',groupId:table.groups[0].groupId,rows:50000000}]});
  table.groups[0].rows=70000000;
  table.groups[1].rows=50000000;
}
function tables(edit=()=>{}){
  const {context:c,material:m}=make();
  c.components[3].group='T1-DN-G2';
  c.replicaGroups.push({id:'T1-DN-G2',type:'DN'});
  const input=scenario.template(c);
  input.metro=null;
  input.tables.scopeSource='Synthetic same-horizon table catalog';
  input.tables.evidenceIds=['capacity'];
  fillTable(input.tables.items[0]);
  edit(input.tables.items[0],input,c);
  return scenario.evaluate(input,c,m,{},NOW);
}
function network(edit=()=>{}){
  const {c,m,link}=metro();edit(link,m,c);
  return production.evaluate(m,c,NOW);
}
const has=(r,code)=>r.issues.some(x=>x.code==='scenario-'+code);
check('uneven data uses max Group and a declared limit, not a tenant average',()=>{
  const r=tables(),t=r.tables[0];
  assert.equal(t.hottestGroupRows,70000000);assert.equal(t.maxHotKeyRows,50000000);
  assert.equal(t.idealGroupLowerBound,2);assert.equal(t.status,GOOD);assert(!r.canDeploy&&!r.authenticated);
});
check('mean 60 million conceals 110 million Group and 105 million single-key exceedance',()=>{
  const r=tables(t=>{t.groups[0].rows=110000000;t.groups[1].rows=10000000;t.hotKeys[0].rows=105000000;});
  assert(has(r,'group-over-limit')&&has(r,'hot-key-over-limit'));
  assert.equal(r.tables[0].status,'阻断');
});
check('at the exact row limit this condition is met; one row over blocks',()=>{
  for(const delta of [0,1]){
    const r=tables(t=>{t.groups[0].rows=100000000+delta;t.groups[1].rows=20000000-delta;});
    assert.equal(has(r,'group-over-limit'),!!delta);
  }
});
check('blank, explicit zero, incomplete Group coverage, and no universal threshold',()=>{
  const missing=tables(t=>{t.groups[1].rows=null;t.hotKeyAssessment='unknown';t.hotKeys=[];});
  assert.equal(missing.tables[0].status,'未评估');
  const partial=tables(t=>t.groups.pop());assert.equal(partial.tables[0].status,'未评估');
  const zero=tables(t=>{t.groups[0].rows=t.groups[1].rows=t.totalRows=0;t.hotKeys=[];t.hotKeyAssessment='none-in-scope';});
  assert.equal(zero.tables[0].hottestGroupRows,0);assert.equal(zero.tables[0].status,GOOD);
  const noLimit=tables(t=>{t.maxRowsPerGroup=null;});assert.equal(noLimit.tables[0].status,'未评估');assert(!has(noLimit,'group-over-limit'));
});
check('DN copies are never counted as logical rows; a conflicting total blocks',()=>{
  const r=tables(t=>t.totalRows=120000001);assert(has(r,'row-conservation'));assert(!has(r,'group-over-limit'));
});
check('foreign Group, duplicate Group, broadcast table, and invalid row number are rejected',()=>{
  for(const [edit,code] of [
    [t=>t.groups[1].groupId='FOREIGN','group-reference'],
    [t=>t.groups[1].groupId=t.groups[0].groupId,'group-reference'],
    [t=>t.routing='broadcast','table-routing'],
    [t=>t.groups[1].rows=Number.MAX_SAFE_INTEGER+1,'row-count']
  ])assert(has(tables(edit),code),code);
});
check('duplicate hot key and disjoint hot counts above Group total block',()=>{
  assert(has(tables(t=>t.hotKeys.push({...t.hotKeys[0]})),'hot-reference'));
  assert(has(tables(t=>t.hotKeys.push({...t.hotKeys[0],keyId:'other',rows:20000001})),'hot-conservation'));
});
check('changed candidate cannot reuse the old Group mapping',()=>{
  const r=tables((t,input,c)=>{c.components[3].group='T1-DN-G3';c.replicaGroups[1].id='T1-DN-G3';});
  assert(has(r,'group-reference'));
});
check('projected network selects actual forward and reverse IDs with the DN confirmation rule',()=>{
  const {link}=metro();
  assert.equal(link.binding.sourceInstanceId,'D2');assert.equal(link.binding.targetInstanceId,'D3');
  assert.deepEqual(link.binding.forward.paths.map(x=>x.pathId),['PP-ADJ-4']);
  assert.deepEqual(link.binding.reverse.paths.map(x=>x.pathId),['PP-ADJ-5']);
  assert.equal(link.binding.confirmation.policyId,'POLICY-DN');
});
check('RTT at project 4 ms and 10/2000 timeouts exactly meets the declared thresholds',()=>{
  const r=network(),v=r.scenarioReport.metro[0];
  assert.equal(r.errorCount,0,JSON.stringify(r.issues));
  assert.deepEqual([v.rttMs,v.maxRttMs,v.successful,v.status],[4,4,1990,GOOD]);
  assert(!r.canDeploy);
});
check('4.01 ms against project 4 blocks even under 5 ms, raises one-way and load mismatches',()=>{
  for(const [edit,code] of [
    [l=>l.observation.rttMs=4.01,'rtt-over-limit'],
    [l=>l.observation.metric='one-way-ms','metro-metric'],
    [l=>l.observation.initiatorInstanceId='D3','metro-initiator'],
    [l=>l.observation.load='idle-only','metro-load'],
    [l=>l.observation.percentile=95,'percentile']
  ])assert(has(network(edit),code),code);
  const wider=network(l=>{l.target.maxRttMs=7;l.observation.rttMs=6;});
  assert(!has(wider,'rtt-over-limit'));assert.equal(wider.scenarioReport.metro[0].status,GOOD);
});
check('11 timeouts fail despite a 1 ms P99; too few successes leave RTT unknown',()=>{
  assert(has(network(l=>{l.observation.rttMs=1;l.observation.timeouts=11;}),'timeout-over-budget'));
  const r=network(l=>{l.observation.attempts=999;l.observation.timeouts=0;l.observation.rttMs=6;});
  assert.equal(r.scenarioReport.metro[0].status,'未评估');assert(!has(r,'rtt-over-limit'));
});
check('missing observation across eligible links is explicit and cannot claim complete coverage',()=>{
  const r=network((l,m)=>m.scenarioConstraints.metro.items=[]);
  assert(r.issues.some(i=>i.path==='$.scenarioConstraints.metro.items'&&i.message.includes('L2')));
  assert.equal(r.scenarioReport.metro.length,0);
});
check('reordered directions, changed physical route, and changed confirmation detach old measurements',()=>{
  assert(has(network(l=>{[l.binding.forward,l.binding.reverse]=[l.binding.reverse,l.binding.forward];}),'stale-metro-binding'));
  const changedPath=network((l,m,c)=>{
    const physical=m.connectivity.routing.physical,path=physical.paths.find(p=>p.id==='PP-ADJ-4');
    physical.paths.push({...structuredClone(path),id:'NEW-PATH'});
    (physical.selections??=[]).push({id:'s-new',adjacencyId:path.adjacencyId,activePathId:'NEW-PATH',mode:'declared-single-active',source:'Synthetic replacement'});
    rebind(c,m);
  });
  assert(has(changedPath,'stale-metro-binding'),JSON.stringify(changedPath.issues));
  assert(has(network((l,m)=>{m.replicaMembership.policies.find(p=>p.id==='POLICY-DN').confirmationRule='Other confirmed endpoint';}),'stale-metro-binding'));
});
check('old, future or reversed samples do not produce usable RTT; upstream failure withdraws positive status',()=>{
  assert(has(network(l=>l.observation.end='2026-10-02T00:00:00Z'),'sample-proof-window'));
  assert(has(network(l=>l.observation.end='2100-10-02T00:00:00Z'),'sample-window'));
  assert(has(network(l=>l.observation.start=END),'sample-window'));
  const blocked=network((l,m)=>m.design.snapshot.unrelatedChangedInput=true);
  assert(blocked.errorCount);
  assert.deepEqual([blocked.scenarioReport.tables.length,blocked.scenarioReport.metro.length],[0,0]);
  const failedEvidence=network((l,m)=>m.evidence.find(e=>e.category==='security').result='fail');
  assert(failedEvidence.errorCount&&failedEvidence.scenarioReport.tables[0].status==='未评估（上层已阻断）');
});
check('missing city declarations prevent R9 comparison; same-region names yield no auto assumption',()=>{
  const r=network((l,m)=>{m.sharedFaultScopes=null;});
  assert(r.scenarioReport.metroBindings.length===0);
  assert(!has(r,'rtt-over-limit'));
});
check('single-center template shows no invented metro requirement',()=>{
  const {c}=metro();c.snapshot.mode='local1az';c.hostZones.forEach(h=>h.zone='0');
  assert.equal(scenario.template(c).metro,null);
  const r=scenario.evaluate(null,c,null,{},NOW,{required:true});
  assert(r.issues.some(i=>i.path==='$.tables'));
  assert(!r.issues.some(i=>i.path==='$.metro'));
});
check('legacy review material and template preserve previous controls',()=>{
  const {c,m}=metro();delete m.scenarioConstraints;
  const legacy=production.evaluate(m,c,NOW);assert(!legacy.errorCount,JSON.stringify(legacy.issues));
  const t=production.scenarioConstraintsTemplate(c,m);
  assert.deepEqual(t.sharedFaultScopes,m.sharedFaultScopes);
  assert.deepEqual(t.replicaMembership,m.replicaMembership);
  assert.deepEqual(t.connectivity,m.connectivity);
  assert.equal(t.scenarioConstraints.metro.items[0].target.maxRttMs,null);
});
check('declared at-site and intercity links do not become invented metro observations',()=>{
  const r=network((l,m,c)=>{
    m.sharedFaultScopes.domains.find(d=>d.id==='CITY-0').subjects.pop();
    m.sharedFaultScopes.domains.push({id:'CITY-1',kind:'city',identity:{namespace:'synthetic-cmdb',value:'CITY-1'},
      source:'Synthetic distinct city scope',coverage:'declared-complete',purposes:[],physicalDomainIds:[],subjects:[{kind:'dc',id:'D1'}]});
    m.scenarioConstraints.metro.items=[];
    rebind(c,m);
  });
  assert.equal(r.scenarioReport.metroBindings.length,0);
  assert.equal(r.scenarioReport.rows.find(row=>row.category==='metro-rtt').status,'不适用（声明范围）');
});
const out=process.env.REMEDIATION_TEST_OUTPUT;
if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results},null,2));const {c,m}=metro();fs.writeFileSync(path.join(out,'metro-case.json'),JSON.stringify({context:c,material:m},null,2));}
console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,failures:results.filter(x=>!x.pass)},null,2));
assert(results.every(x=>x.pass));
