const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const delivery=require('../incremental-delivery.js');
const api=require('../expansion-change-evidence.js');
const fixture=require('./rd-14j-change-evidence-fixture.cjs');
const {NOW,ENV,encode,complete,forSharedGtm,fill}=fixture;
const results=[],out=process.env.REMEDIATION_TEST_OUTPUT;
const row=(m,id)=>m.entries.find(x=>x.id===id);
const proof=(r,id)=>r.rows.find(x=>x.id===id);
const save=(n,v)=>{
  if(!out)return;
  fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,n),JSON.stringify(v,null,2));
};
async function check(name,run){
  try{await run();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});}
}

async function main(){
  const original=encode(complete()),packet=await delivery.create(original);
  const pair=fill(api.template(packet,ENV));
  const contents=pair.files.map(x=>x.body);
  const review=(manifest=pair.manifest,files=contents,now=NOW)=>api.evaluate(packet,ENV,encode(manifest),files,now);

  await check('verified artifacts alone can create a bound template',async()=>{
    assert(Object.isFrozen(packet)&&Object.isFrozen(packet.candidate.source));
    assert.throws(()=>api.template(structuredClone(packet),ENV),/复算/);
    assert.throws(()=>api.template(packet,' bad env '),/目标环境/);
    const rejected=await api.evaluate(structuredClone(packet),ENV,encode(pair.manifest),contents,NOW);
    assert.equal(rejected.status,'阻断');
    const reread=await delivery.verify(original,encode(packet));
    assert(reread.valid);
    assert.equal(api.template(reread.packet,ENV).binding.candidateSha256,packet.candidateSha256);
  });

  await check('all six required sources with matching bytes remain pending independent verification',async()=>{
    const r=await review();
    assert.equal(r.status,'资料匹配，待独立核验');
    assert.equal(r.productionStatus,'未评估');
    assert.equal(r.authenticated,false);
    assert.equal(r.canDeploy,false);
    assert.deepEqual(r.binding,pair.manifest.binding);
    assert.deepEqual(r.originals,{selected:6,matched:6});
    assert.deepEqual(r.rows.map(x=>x.id),['change-order','rollback-before','rollback-after','capacity-fault','r8-tables','r9-network']);
    assert.deepEqual(proof(r,'r8-tables').scope.groupIds,['T3-DN-G1']);
    assert.equal(proof(r,'r8-tables').scope.instanceIds.length,6);
    assert.equal(proof(r,'r8-tables').reference.sha256,row(pair.manifest,'r8-tables').sha256);
    assert.deepEqual([r.window.availableMinutes,r.window.requiredMinutes],[75,75]);
    save('matched.json',r);
    save('manifest-filled.json',pair.manifest);
    if(out){
      fs.writeFileSync(path.join(out,'original-constraint.json'),original);
      fs.writeFileSync(path.join(out,'delivery-packet.json'),encode(packet));
      for(const file of pair.files)fs.writeFileSync(path.join(out,file.id+'.txt'),file.body);
    }
  });

  await check('a valid but old candidate or wrong target environment/configuration cannot attach',async()=>{
    for(const key of ['originalSha256','candidateSha256','targetVersion','environmentId']){
      const m=structuredClone(pair.manifest);m.binding[key]='otherwise';
      const r=await review(m);
      assert.equal(r.status,'阻断');
      assert.equal(r.rows.length,0);
    }
    const m=structuredClone(pair.manifest);row(m,'r8-tables').binding.changeId='other-change';
    assert.equal(proof(await review(m),'r8-tables').status,'阻断');
    const wrong=await api.evaluate(packet,'ENV-OTHER',encode(pair.manifest),contents,NOW);
    assert.equal(wrong.status,'阻断');
  });

  await check('scope drift, duplicate entries and self-reported approval are blocked',async()=>{
    const m=structuredClone(pair.manifest);
    row(m,'r8-tables').scope.instanceIds.pop();
    assert.equal(proof(await review(m),'r8-tables').status,'阻断');
    row(m,'r8-tables').scope=structuredClone(row(pair.manifest,'r8-tables').scope);
    row(m,'r8-tables').scope.groupIds.push('T1-DN-G1');
    assert.equal(proof(await review(m),'r8-tables').status,'阻断');
    m.entries.push(m.entries[0]);
    assert.equal((await review(m)).rows.length,0);
    const forged={...pair.manifest,canDeploy:true};
    assert.equal((await review(forged)).status,'阻断');
  });

  await check('missing or altered original bytes cannot clear the evidence row',async()=>{
    const r=await review(pair.manifest,contents.map((b,i)=>i===2?Buffer.from('different bytes'):b));
    assert.equal(r.status,'待补材料');
    assert.equal(r.originals.matched,5);
    assert.equal(proof(r,'rollback-after').originalMatched,false);
    assert.match(proof(r,'rollback-after').unknowns.join(''),/与摘要一致/);
    const shared=structuredClone(pair.manifest);
    row(shared,'rollback-after').sha256=row(shared,'rollback-before').sha256;
    const duplicates=await review(shared);
    assert.match(duplicates.issues.join(''),/多项引用同一原件/);
    assert.equal(duplicates.canDeploy,false);
  });

  await check('expiry is exclusive at review and must extend past the approved window',async()=>{
    const m=structuredClone(pair.manifest),r8=row(m,'r8-tables');
    for(const expires of [NOW,'2026-11-29T17:00:00Z','2026-11-28T03:00:00Z']){
      r8.validUntil=expires;
      assert.equal(proof(await review(m),'r8-tables').status,'阻断');
    }
    r8.validUntil='2026-11-29T17:00:00.001Z';
    assert.equal(proof(await review(m),'r8-tables').status,'匹配，待独立核验');
    r8.collectedAt='2026-11-28T02:00:00.001Z';
    assert.equal(proof(await review(m),'r8-tables').status,'阻断');
  });

  await check('rollback boundary uses both measured paths and floors no timing margin',async()=>{
    const m=structuredClone(pair.manifest),after=row(m,'rollback-after');
    after.details.completedAt='2026-11-27T18:27:01Z';
    let r=await review(m);
    assert.equal(r.status,'阻断');
    assert.deepEqual([r.window.availableMinutes,r.window.requiredMinutes],[75,76]);
    assert.match(proof(r,'change-order').errors.join(''),/短于/);
    save('window-overrun.json',r);
    after.details.completedAt='2026-11-27T18:27:00Z';
    after.details.firstTargetEffectAt=after.details.decisionAt;
    r=await review(m);
    assert.match(proof(r,'rollback-after').errors.join(''),/先观察/);
    after.details.firstTargetEffectAt='2026-11-27T17:05:00Z';
    after.details.reconciledAt='2026-11-27T18:28:00Z';
    assert.equal(proof(await review(m),'rollback-after').status,'阻断');
  });

  await check('pre-write and post-write evidence cannot use the same attempt or be silently skipped',async()=>{
    const m=structuredClone(pair.manifest),before=row(m,'rollback-before'),after=row(m,'rollback-after');
    before.details.firstTargetEffectAt='2026-11-27T15:14:00Z';
    assert.match(proof(await review(m),'rollback-before').errors.join(''),/无目标写入/);
    before.details.firstTargetEffectAt=null;
    after.details.runId=before.details.runId;
    assert.match(proof(await review(m),'rollback-after').errors.join(''),/独立演练/);
    after.details.runId='SYN-after';
    after.result='fail';
    assert.equal(proof(await review(m),'rollback-after').status,'阻断');
    after.result='unknown';
    assert.equal(proof(await review(m),'rollback-after').status,'待补材料');
  });

  await check('expired or contradictory change approvals cannot authorize a new decision',async()=>{
    const m=structuredClone(pair.manifest),change=row(m,'change-order');
    const cutoff=change.details.rollbackDecisionBy;
    assert.equal(proof(await review(m,contents,cutoff),'change-order').status,'阻断');
    change.details.state='rejected';
    assert.match(proof(await review(m),'change-order').errors.join(''),/已拒绝/);
    change.details.state='approved';
    change.details.approvedAt='2026-11-27T22:00:00Z';
    assert.equal(proof(await review(m),'change-order').status,'阻断');
  });

  await check('R9 needs an explicit classification and evidence for the cross-site scope',async()=>{
    const m=structuredClone(pair.manifest),r9=row(m,'r9-network');
    r9.details.groups[0].classification=null;
    assert.equal(proof(await review(m),'r9-network').status,'待补材料');
    r9.details.groups[0].classification='no-same-city';
    assert.equal(proof(await review(m,contents.slice(0,-1)),'r9-network').status,'待补材料');
    assert.equal(proof(await review(m),'r9-network').status,'匹配，待独立核验');
    r9.details.groups=[];
    assert.equal(proof(await review(m),'r9-network').status,'阻断');
  });

  await check('reused GTM scope covers old tenants as well as the added tenant',async()=>{
    const sharedPacket=await delivery.create(encode(forSharedGtm()));
    const p=fill(api.template(sharedPacket,ENV)),g=row(p.manifest,'shared-gtm');
    assert.deepEqual(g.scope.tenantIds,['T1','T2','T3']);
    assert.deepEqual(g.scope.groupIds,['GTM-SYS']);
    assert.equal(g.scope.instanceIds.length,6);
    const r=await api.evaluate(sharedPacket,ENV,encode(p.manifest),p.files.map(f=>f.body),NOW);
    assert.equal(r.status,'资料匹配，待独立核验');
    assert.equal(r.originals.matched,7);
    save('shared-GTM.json',r);
    g.scope.tenantIds=['T3'];
    const wrong=await api.evaluate(sharedPacket,ENV,encode(p.manifest),p.files.map(f=>f.body),NOW);
    assert.equal(proof(wrong,'shared-gtm').status,'阻断');
  });

  await check('R8 remains in scope for a single-site added group without inventing an R9 link',async()=>{
    const p=complete(),g=p.candidate.groups.find(x=>x.id==='T3-DN-G1');
    g.replicaCount=3;g.requiredBySite={LOCAL:3,METRO:0};
    const remove=new Set(p.candidate.instances.filter(i=>i.groupId===g.id).slice(3).map(i=>i.id));
    p.candidate.instances=p.candidate.instances.filter(i=>!remove.has(i.id));
    p.additions.instances=p.additions.instances.filter(i=>!remove.has(i));
    const single=await delivery.create(encode(p)),spec=api.template(single,ENV);
    assert(spec.entries.some(x=>x.id==='r8-tables'));
    assert(!spec.entries.some(x=>x.id==='r9-network'));
  });

  await check('invalid UTF8, duplicate keys, limits and declared file length mismatch fail closed',async()=>{
    for(const bytes of [Buffer.of(255),Buffer.from('{"schema":"a","schema":"b"}'),Buffer.alloc(api.LIMITS.manifest+1,32)]){
      const r=await api.evaluate(packet,ENV,bytes,[],NOW);
      assert.equal(r.status,'阻断');assert.equal(r.rows.length,0);
    }
    for(const files of [
      [Buffer.alloc(0)],Array.from({length:41},()=>contents[0]),[{size:4,arrayBuffer:async()=>new ArrayBuffer(1)}],
      Array.from({length:5},()=>({size:api.LIMITS.original,arrayBuffer:async()=>{throw Error('must not read');}}))
    ]){
      const r=await review(pair.manifest,files);
      assert.equal(r.status,'阻断');assert.equal(r.rows.length,0);
    }
  });

  save('results.json',{results});
  console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors:results.filter(r=>!r.pass)}));
  assert(results.every(r=>r.pass));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
