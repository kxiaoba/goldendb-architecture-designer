const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const api=require('../incremental-delivery.js');
const {solve}=require('../incremental-placement.js');
const {complete}=require('./rd-14h-trial-fixture.cjs');
const {makeExample,placedExample}=require('./incremental-fixture.cjs');

const results=[],out=process.env.REMEDIATION_TEST_OUTPUT;
const fixture=complete();
const bytes=(v,space)=>Buffer.from(JSON.stringify(v,null,space));
const digest=b=>createHash('sha256').update(b).digest('hex');
const original=bytes(fixture);
const ids=rows=>rows.map(r=>r.id).sort();
const canonical=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?
  '['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(key=>JSON.stringify(key)+':'+canonical(v[key])).join(',')+'}';
let packet;
async function check(name,run){
  try{await run();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});}
}
function rejected(report,code){
  assert.equal(report.valid,false);
  assert.equal(report.code,code);
  assert.equal(report.canDeploy,false);
  assert.equal(report.packet,null);
}
function save(name,value){
  if(out){
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,name),bytes(value,2));
  }
}

async function main(){
  await check('records raw file digest, canonical snapshot digest and role-by-role extents',async()=>{
    packet=await api.create(original,solve(fixture));
    assert.equal(packet.schema,'goldendb-incremental-delivery-v1');
    assert.equal(packet.replayRevision,'RD-14h');
    assert.deepEqual(packet.original,{algorithm:'SHA-256',bytes:original.length,sha256:digest(original)});
    assert.equal(packet.candidateSha256,digest(canonical(packet.candidate)));
    const d=packet.difference;
    assert.deepEqual(d.counts.hosts,{before:60,after:60,added:0});
    assert.deepEqual(d.counts.instances,{before:38,after:56,added:18});
    assert.deepEqual(d.roles,{
      CN:{locked:12,preassigned:0,trial:6},DN:{locked:12,preassigned:0,trial:6},GTM:{locked:6,preassigned:0,trial:6},
      MGMT:{locked:6,preassigned:0,trial:0},OPS_CN:{locked:2,preassigned:0,trial:0}
    });
    assert.deepEqual(ids(d.instances.filter(i=>i.disposition==='locked')),ids(fixture.baseline.instances));
    for(const i of fixture.baseline.instances)assert.equal(d.instances.find(r=>r.id===i.id).afterHostId,i.hostId);
    assert.deepEqual(ids(d.instances.filter(i=>i.disposition==='new-trial')),fixture.additions.instances.slice().sort());
    assert.deepEqual([packet.authenticated,packet.canDeploy,packet.readOnly],[false,false,true]);
    assert.equal(packet.productionStatus,'未评估');
    save('delivered-packet.json',packet);
    if(out)fs.writeFileSync(path.join(out,'original-constraint.json'),original);
  });
  if(!packet)throw Error('Reference packet was not built.');

  await check('replay trusts current recomputation and accepts equivalent packet formatting',async()=>{
    const reordered=Object.fromEntries(Object.entries(packet).reverse());
    const r=await api.verify(original,bytes(reordered,2));
    assert.equal(r.valid,true);
    assert.equal(r.code,'matched');
    assert.deepEqual(r.packet,packet);
    assert.equal(r.canDeploy,false);
    save('matched-review.json',r);
  });

  await check('original whitespace, BOM and same-length edit affect exact byte digest',async()=>{
    for(const altered of [bytes(fixture,2),Buffer.concat([Buffer.of(239,187,191),original]),
      Buffer.from(original.toString().replace('TEST-BUILD-001','TEST-BUILD-002'))]){
      rejected(await api.verify(altered,bytes(packet)),'original-mismatch');
    }
  });

  await check('an attacker-updated candidate digest cannot authorize a modified existing or new placement',async()=>{
    for(const id of [fixture.baseline.instances[0].id,fixture.additions.instances[0]]){
      const changed=structuredClone(packet),row=changed.candidate.instances.find(i=>i.id===id);
      row.hostId='A-30';
      changed.candidateSha256=digest(canonical(changed.candidate));
      changed.difference.instances.find(i=>i.id===id).afterHostId=row.hostId;
      rejected(await api.verify(original,bytes(changed)),'packet-mismatch');
    }
  });

  await check('forged summary or approvals and altered rollback policies withdraw the entire packet',async()=>{
    for(const change of [
      p=>p.canDeploy=true,p=>p.authenticated=true,p=>p.difference.counts.instances.added=17,
      p=>p.difference.instances.pop(),p=>p.changeControl.items[0].status='通过',
      p=>p.changeControl.rollback.pop(),p=>p.changeControl.window.approvalRef='forged',
      p=>p.candidateSha256='f'.repeat(64)
    ]){
      const altered=structuredClone(packet);change(altered);
      rejected(await api.verify(original,bytes(altered)),'packet-mismatch');
    }
  });

  await check('a trial from a different request and an incomplete trial cannot produce a packet',async()=>{
    const altered=structuredClone(fixture);
    altered.candidate.instances.find(i=>i.id==='T3-CN1').resourceDemand.cpuCores=3;
    await assert.rejects(()=>api.create(bytes(altered),solve(fixture)),{code:'trial-drift'});
    await assert.rejects(()=>api.create(bytes(makeExample(globalThis.GoldenDBFixed))),{code:'trial'});
    rejected(await api.verify(original,bytes(solve(fixture))),'legacy');
    rejected(await api.verify(original,bytes({...packet,replayRevision:'changed'})),'replay-version');
  });

  await check('duplicate keys, lossy decimal edits, invalid UTF-8, and large files fail closed',async()=>{
    const text=JSON.stringify(packet);
    const duplicate=Buffer.from(text.replace('{"schema":','{"schema":"duplicate","schema":'));
    const lossy=Buffer.from(text.replace('"bytes":'+original.length,'"bytes":'+original.length+'.000000000000000001'));
    rejected(await api.verify(original,duplicate),'ambiguous');
    rejected(await api.verify(original,lossy),'number');
    rejected(await api.verify(original,Buffer.of(255)),'format');
    rejected(await api.verify(original,Buffer.alloc(api.LIMITS.packet+1,32)),'budget');
    rejected(await api.verify(Buffer.alloc(api.LIMITS.original+1,32),bytes(packet)),'budget');
    rejected(await api.verify(original,Buffer.from(text.replace('"bytes":'+original.length,'"bytes":1e999'))),'number');
  });

  await check('preassigned new rows, optional rename and explicitly added hosts are traceable',async()=>{
    const p=complete(placedExample(globalThis.GoldenDBFixed));
    p.candidate.instances.find(v=>v.id==='T3-CN1').hostId=null;
    p.candidate.tenants[0].name='新的显示名';
    const h={id:'NEW-60',siteId:'LOCAL',poolId:'DN',maxComponents:4,usableResources:{cpuCores:128,memoryGb:256,dataTb:30}};
    p.candidate.hosts.push(h);p.additions.hosts.push(h.id);p.newHostIdentityMap.push({id:h.id,externalId:'SYN/NEW-60'});
    const result=await api.create(bytes(p));
    const d=result.difference;
    assert.equal(d.instances.filter(x=>x.disposition==='new-preassigned').length,17);
    assert.equal(d.instances.find(x=>x.disposition==='new-trial').id,'T3-CN1');
    assert(d.instances.some(x=>x.disposition==='new-preassigned'&&x.providedHostId===x.afterHostId));
    assert.equal(d.renamedTenants[0].after,'新的显示名');
    assert.deepEqual(d.counts.hosts,{before:60,after:61,added:1});
    assert.deepEqual(d.addedIds.hosts,['NEW-60']);
    const given=new Map(p.candidate.instances.filter(x=>x.hostId!==null).map(x=>[x.id,x.hostId]));
    for(const row of d.instances.filter(x=>x.disposition==='new-preassigned'))assert.equal(row.afterHostId,given.get(row.id));
  });

  await check('existing shared GTM membership generates a specific unclosed acceptance item',async()=>{
    const p=complete(),c=p.candidate;
    c.tenants.find(t=>t.id==='T3').gtmGroupId='GTM-SYS';
    c.groups.find(g=>g.id==='GTM-SYS').tenantIds.push('T3');
    c.groups=c.groups.filter(g=>g.id!=='T3-GTM');
    c.instances=c.instances.filter(i=>i.groupId!=='T3-GTM');
    p.additions.groups=p.additions.groups.filter(id=>id!=='T3-GTM');
    p.additions.instances=p.additions.instances.filter(id=>!id.startsWith('T3-GTM'));
    const r=await api.create(bytes(p));
    assert.deepEqual(r.difference.reusedGtm,[{id:'GTM-SYS',existingTenants:['T1','T2'],addedTenants:['T3']}]);
    assert.equal(r.changeControl.items.find(x=>x.id==='shared-gtm:GTM-SYS').status,'待提交独立证据');
    assert.equal(r.difference.roles.GTM.trial,0);
    save('shared-gtm-review.json',r);
  });

  await check('three write states preserve an explicit boundary and the approval window starts empty',()=>{
    const control=packet.changeControl;
    assert.equal(control.readiness,'待变更审批与演练');
    assert.deepEqual(control.rollback.map(x=>x.id),['unknown','before-first-write','after-first-write']);
    assert.match(control.rollback[0].action,/暂停切回/);
    assert.match(control.rollback[2].action,/反向同步.*前向修复/);
    assert.match(control.rollback[2].action,/外部副作用/);
    assert(Object.values(control.window).every(v=>v===null));
  });

  await check('cutover window compares UTC instants across sites, including the exact duration boundary',()=>{
    const w={approvedStart:'2026-11-28T22:00+08:00',approvedEnd:'2026-11-28T17:00Z',
      rollbackDecisionBy:'2026-11-28T23:45:00+08:00',rehearsedRollbackMinutes:75};
    const enough=api.assessWindow(w);
    assert.equal(enough.availableMinutes,75);
    assert.equal(enough.status,'time-fit');
    assert.equal(enough.canDeploy,false);
    assert.equal(api.assessWindow({...w,rehearsedRollbackMinutes:76}).status,'insufficient');
    assert.equal(api.assessWindow({...w,approvedStart:'2026-02-30T22:00+08:00'}).status,'invalid');
    assert.equal(api.assessWindow({...w,approvedEnd:'2026-11-29T01:00'}).status,'invalid');
    assert.equal(api.assessWindow({...w,rollbackDecisionBy:w.approvedEnd}).status,'invalid');
    assert.equal(api.assessWindow({...w,rollbackDecisionBy:'2026-11-28T21:59+08:00'}).status,'invalid');
    assert.equal(api.assessWindow({...w,rehearsedRollbackMinutes:1.5}).status,'invalid');
    assert.equal(api.assessWindow({...w,rehearsedRollbackMinutes:null}).status,'pending');
    save('window-math.json',{exact:enough,insufficient:api.assessWindow({...w,rehearsedRollbackMinutes:76})});
  });

  save('results.json',{results});
  console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors:results.filter(r=>!r.pass)}));
  assert(results.every(r=>r.pass));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
