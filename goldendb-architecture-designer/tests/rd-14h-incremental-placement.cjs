const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
require('../expansion-baseline.js');
require('../incremental-constraints.js');
const {solve}=require('../incremental-placement.js');
const {complete}=require('./rd-14h-trial-fixture.cjs');
const {makeExample,placedExample}=require('./incremental-fixture.cjs');
const report=[];
const clone=structuredClone;
const find=(p,id)=>p.candidate.instances.find(i=>i.id===id);
const old=globalThis.GoldenDBFixed;
const existing=globalThis.GoldenDBIncremental;
const artifacts=process.env.REMEDIATION_TEST_OUTPUT;
const write=(name,value)=>{
  if(!artifacts)return;
  fs.mkdirSync(artifacts,{recursive:true});
  fs.writeFileSync(path.join(artifacts,name),JSON.stringify(value,null,2)+'\n');
};
function test(name,fn){
  try{fn();report.push({name,pass:true});}
  catch(error){report.push({name,pass:false,error:error.stack});}
}
function noWitness(r,status){
  assert.equal(r.status,status,JSON.stringify(r.diagnostics.slice(0,2)));
  assert.equal(r.candidate,null);
  assert.deepEqual(r.assignments,[]);
  assert.equal(r.canDeploy,false);
}
function hosts(p,edit){
  for(const s of [p.baseline,p.candidate])s.hosts.forEach(edit);
}

test('60 machines test with 38 old instances keeps original assignments and places 18',()=>{
  const p=complete(),before=clone(p),r=solve(p);
  assert.equal(r.status,'declared-feasible',JSON.stringify(r.diagnostics.slice(0,2)));
  assert.equal(r.candidate.hosts.length,60);
  assert.equal(r.candidate.instances.length,56);
  assert.equal(r.basis.oldInstances,38);
  assert.equal(r.assignments.length,18);
  assert.equal(r.canDeploy,false);
  for(const i of p.baseline.instances)assert.deepEqual(r.candidate.instances.find(j=>j.id===i.id),i);
  assert.deepEqual(r.candidate.groups.find(g=>g.id==='GTM-SYS').tenantIds,['T1','T2']);
  assert.equal(r.candidate.tenants.find(v=>v.id==='T3').gtmGroupId,'T3-GTM');
  for(const component of ['DN','CN','GTM']){
    const x=r.assignments.filter(a=>a.component===component);
    assert.equal(x.length,6);
    assert.equal(new Set(x.map(a=>a.hostId)).size,6);
    for(const site of ['LOCAL','METRO'])assert.equal(x.filter(a=>a.siteId===site).length,3);
    if(component!=='CN')assert.equal(x.find(a=>a.role==='primary').siteId,'LOCAL');
  }
  for(const h of r.candidate.hosts){
    const members=r.candidate.instances.filter(i=>i.hostId===h.id);
    assert(members.length<=4&&2*members.length<=8&&4*members.length<=16);
    assert(0.5*members.filter(i=>i.component==='DN').length<=2);
  }
  assert.deepEqual(p,before);
  assert.equal(existing.validate({...p,candidate:r.candidate}).valid,true);
  write('feasible-input.json',p);
  write('feasible-result.json',r);
});

test('preassigned new instances stay pinned alongside every existing role',()=>{
  const p=complete(placedExample(old)),released=find(p,'T3-CN1');
  assert(released.hostId);released.hostId=null;
  const r=solve(p);
  assert.equal(r.status,'declared-feasible');
  assert.deepEqual(r.assignments.map(a=>a.instanceId),['T3-CN1']);
  for(const i of p.candidate.instances.filter(i=>i.hostId!==null))
    assert.deepEqual(r.candidate.instances.find(j=>j.id===i.id),i);
});

test('already complete candidate has no new work',()=>noWitness(solve(complete(placedExample(old))),'nothing-to-place'));

test('moving an existing CN or changing version, policy or GTM binding blocks the trial',()=>{
  for(const change of [
    p=>{const x=p.candidate.instances.filter(i=>i.component==='CN'&&i.tenantId==='T1');[x[0].hostId,x[1].hostId]=[x[1].hostId,x[0].hostId];},
    p=>p.candidate.source.databaseVersion='other',
    p=>p.candidate.policies.maxComponents=16,
    p=>p.candidate.tenants[0].gtmGroupId='T3-GTM'
  ]){
    const p=complete();change(p);noWitness(solve(p),'invalid-input');
  }
});

test('the published learning file lacks assets and budgets; no fictional assignments',()=>{
  const p=makeExample(old),r=solve(p);
  noWitness(r,'missing-evidence');
  assert.equal(r.pending,18);
  assert(r.diagnostics.some(x=>x.code==='occupied-identity'));
  assert(r.diagnostics.some(x=>x.code==='source'));
  write('missing-evidence.json',r);
});

test('unknown replica targets, budgets and zero CPU demand each stay unassessed',()=>{
  for(const change of [
    p=>p.candidate.groups.find(g=>g.id==='T3-GTM').replicaCount=null,
    p=>p.candidate.tenants.find(t=>t.id==='T3').cnRequiredBySite=null,
    p=>hosts(p,h=>{if(h.poolId==='DN')h.usableResources=null;}),
    p=>{find(p,'T3-CN1').resourceDemand=null;},
    p=>{find(p,'T3-CN1').resourceDemand.cpuCores=0;}
  ]){
    const p=complete();change(p);noWitness(solve(p),'missing-evidence');
  }
});

test('no suitable host is a known obstruction when CPU, memory or disk alone is over limit',()=>{
  for(const dim of ['cpuCores','memoryGb','dataTb']){
    const p=complete();find(p,'T3-DN-G1-R1').resourceDemand[dim]=20;
    const r=solve(p);
    noWitness(r,'infeasible-within-input');
    const d=r.diagnostics.find(x=>x.instanceId==='T3-DN-G1-R1');
    assert.equal(d.eligibleHosts,0);
    assert(d.reasons.some(x=>x.code===dim&&x.hostCount>0));
    if(dim==='dataTb')write('disk-gap.json',r);
  }
});

test('budget stops before exposing any partial assignments',()=>{
  for(const options of [{maxNodes:0},{maxNodes:5},{maxChecks:0},{maxChecks:1200}]){
    const r=solve(complete(),options);
    noWitness(r,'budget-exhausted');
    if(options.maxNodes===5)assert.equal(r.nodes,5);
  }
  noWitness(solve(complete(),{maxNodes:-1}),'invalid-input');
});

test('new asset alias is rejected and unknown new inventory cannot be counted',()=>{
  const p=complete(),h={id:'NEW-HOST',siteId:'LOCAL',poolId:'DN',maxComponents:4,
    usableResources:{cpuCores:128,memoryGb:256,dataTb:99}};
  p.candidate.hosts.push(h);p.additions.hosts.push(h.id);
  p.newHostIdentityMap=[{id:h.id,externalId:p.baselineIdentityMap.hosts[0].externalId}];
  noWitness(solve(p),'invalid-input');
  p.newHostIdentityMap[0].externalId=null;
  find(p,'T3-DN-G1-R1').resourceDemand.dataTb=40;
  noWitness(solve(p),'missing-evidence');
  p.newHostIdentityMap[0].externalId='SYN/new/NEW-HOST';
  const r=solve(p);
  assert.equal(r.status,'declared-feasible');
  assert.equal(r.assignments.find(a=>a.instanceId==='T3-DN-G1-R1').hostId,'NEW-HOST');
});

test('reuse of an existing shared GTM leaves its roles pinned and flags additional load',()=>{
  const p=complete(),c=p.candidate;
  c.tenants.find(t=>t.id==='T3').gtmGroupId='GTM-SYS';
  c.groups.find(g=>g.id==='GTM-SYS').tenantIds.push('T3');
  c.groups=c.groups.filter(g=>g.id!=='T3-GTM');
  c.instances=c.instances.filter(i=>i.groupId!=='T3-GTM');
  p.additions.groups=p.additions.groups.filter(id=>id!=='T3-GTM');
  p.additions.instances=p.additions.instances.filter(id=>!id.startsWith('T3-GTM'));
  const r=solve(p);
  assert.equal(r.status,'declared-feasible');
  assert.equal(r.assignments.length,12);
  assert(r.notes.some(s=>s.includes('GTM-SYS')&&s.includes('事务负载')));
  assert.equal(r.candidate.instances.filter(i=>i.groupId==='GTM-SYS').length,6);
});

function small(poolSets){
  const b={schema:'goldendb-expansion-baseline-v1',sites:[{id:'A'}],pools:['P1','P2','P3'].map(id=>({id})),
    hosts:[1,2,3].map(n=>({id:'H'+n,siteId:'A',poolId:'P'+n,maxComponents:1})),
    tenants:[{id:'BASE',name:'Baseline',cnCount:0,cnRequiredBySite:{A:0},allowedCnPoolIds:['P1'],dnGroupIds:[],gtmGroupId:null}],
    groups:[],instances:[],policies:{maxComponents:4,opsCnCount:0,sameTenantCnAntiAffinity:true,
      allowCnGtmColocation:true,allowCrossTenantDn:true,allowCrossTenantCn:true,managementDedicated:true,opsCnDedicated:true,dnDedicated:true}};
  const c=clone(b);
  const newRows=poolSets.map((ids,n)=>({id:'X'+n,name:'New '+n,cnCount:1,cnRequiredBySite:{A:1},allowedCnPoolIds:ids,dnGroupIds:[],gtmGroupId:null}));
  c.tenants.push(...newRows);
  c.instances=newRows.map(t=>({id:t.id+'-CN',tenantId:t.id,groupId:null,component:'CN',role:'service',hostId:null}));
  return complete({schema:'goldendb-incremental-constraints-v1',operation:'add-tenants',baseline:b,candidate:c,
    additions:{sites:[],pools:[],hosts:[],tenants:newRows.map(x=>x.id),groups:[],instances:c.instances.map(x=>x.id)},newHostIdentityMap:[]});
}

test('joint conflict with individually viable placements is proved in finite declared inventory',()=>{
  const r=solve(small([['P1','P2'],['P1','P2'],['P1','P2']]));
  noWitness(r,'infeasible-within-input');
  assert(r.diagnostics.every(x=>x.eligibleHosts===2));
  assert.match(r.detail,/组合/);
});

test('two individually valid CNs exceed the same host joint CPU budget',()=>{
  const p=small([['P1'],['P1']]);
  hosts(p,h=>{h.maxComponents=4;h.usableResources.cpuCores=3;});
  const r=solve(p);
  noWitness(r,'infeasible-within-input');
  assert.deepEqual(r.diagnostics.map(x=>x.eligibleHosts),[1,1]);
  hosts(p,h=>{h.usableResources.cpuCores=4;});
  assert.deepEqual(solve(p).assignments.map(x=>x.hostId),['H1','H1']);
});

test('same tenant CN cannot share the only allowed host at sufficient capacity',()=>{
  const p=small([['P1']]),tenant=p.candidate.tenants[1],first=p.candidate.instances[0];
  tenant.cnCount=tenant.cnRequiredBySite.A=2;
  p.candidate.instances.push({...first,id:'X0-CN2'});
  p.additions.instances.push('X0-CN2');
  hosts(p,h=>{h.maxComponents=4;});
  noWitness(solve(p),'infeasible-within-input');
  for(const v of [p.baseline,p.candidate])v.policies.sameTenantCnAntiAffinity=false;
  assert.equal(solve(p).assignments.length,2);
});

test('backtracking recovers from the first placement which blocks two remaining items',()=>{
  const p=small([['P1','P2'],['P1','P3'],['P1','P3']]),r=solve(p);
  assert.equal(r.status,'declared-feasible');
  assert.deepEqual(r.assignments.map(x=>x.hostId),['H2','H1','H3']);
  assert(r.nodes>3);
  p.candidate.hosts.reverse();p.candidate.instances.reverse();
  assert.deepEqual(solve(p).assignments,r.assignments);
});

test('joint search agrees with exhaustive independent oracle on all three CN nonempty pool sets',()=>{
  const all=[1,2,3,4,5,6,7].map(n=>[1,2,3].filter(x=>n&(1<<(x-1))).map(x=>'P'+x));
  const permutations=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  for(const a of all)for(const b of all)for(const c of all){
    const sets=[a,b,c];
    const expected=permutations.some(xs=>xs.every((x,i)=>sets[i].includes('P'+(x+1))));
    assert.equal(solve(small(sets)).status,expected?'declared-feasible':'infeasible-within-input',String(sets));
  }
});

write('results.json',{results:report});
console.log(JSON.stringify({passed:report.filter(x=>x.pass).length,total:report.length,failed:report.filter(x=>!x.pass)}));
assert(report.every(x=>x.pass));
