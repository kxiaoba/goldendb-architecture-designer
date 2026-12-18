const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const delivery=require('../incremental-delivery.js');
const evidence=require('../expansion-change-evidence.js');
const {markdown}=require('../expansion-field-checklist.js');
const {complete,forSharedGtm,encode,ENV}=require('./rd-14j-change-evidence-fixture.cjs');
const out=process.env.REMEDIATION_TEST_OUTPUT,results=[];
async function test(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});}
}
function save(name,content){
  if(!out)return;
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,name),content);
}
function verifyGuide(packet,env,expected){
  const m=evidence.template(packet,env),guide=markdown(packet,env);
  assert.equal(m.entries.length,expected);
  assert.equal((guide.match(/^### /gm)||[]).length,expected);
  assert(guide.includes(m.binding.originalSha256)&&guide.includes(m.binding.candidateSha256));
  assert.match(guide,/生产状态未评估/);
  for(const row of m.entries){
    assert(guide.includes('（'+row.id+'）'));
    for(const id of [...row.scope.tenantIds,...row.scope.groupIds,...row.scope.instanceIds])assert(guide.includes('`'+id+'`'));
  }
  return guide;
}

async function main(){
  const packet=await delivery.create(encode(complete()));
  await test('ordinary guide is before-evidence and follows all six template scopes',()=>{
    const guide=verifyGuide(packet,ENV,6);
    assert.match(guide,/安装介质摘要、许可/);
    assert.match(guide,/CMDB.*机柜、电源/);
    assert.match(guide,/批窗、备份恢复/);
    assert.match(guide,/RPO.*RTO/);
    assert.doesNotMatch(guide,/（shared-gtm）/);
    save('dedicated-field-guide.md',guide);
  });
  await test('shared GTM includes old and new tenants and their existing instances',async()=>{
    const shared=await delivery.create(encode(forSharedGtm()));
    const guide=verifyGuide(shared,'ENV-SHARED',7);
    assert.match(guide,/（shared-gtm）[\s\S]*租户 `T1`、`T2`、`T3`/);
    assert.match(guide,/GTM-SYS-R6/);
    save('shared-field-guide.md',guide);
  });
  await test('single-site added DN retains R8 without requesting an invented R9 path',async()=>{
    const f=complete(),p=f.candidate,g=p.groups.find(x=>x.id==='T3-DN-G1');
    g.replicaCount=3;g.requiredBySite={LOCAL:3,METRO:0};
    const remove=new Set(p.instances.filter(i=>i.groupId===g.id).slice(3).map(i=>i.id));
    p.instances=p.instances.filter(i=>!remove.has(i.id));
    f.additions.instances=f.additions.instances.filter(i=>!remove.has(i));
    const guide=verifyGuide(await delivery.create(encode(f)),ENV,5);
    assert(guide.includes('（r8-tables）'));
    assert(!guide.includes('（r9-network）'));
  });
  await test('cloned or unreplayed packet and invalid environment fail closed',()=>{
    assert.throws(()=>markdown(structuredClone(packet),ENV),/复算/);
    assert.throws(()=>markdown(packet,'错误的环境'),/目标环境/);
  });
  await test('version display values cannot insert markup or a separate heading',async()=>{
    const f=complete();
    for(const s of [f.baseline,f.candidate])s.source.databaseVersion='build <复核> & `1` [A] \n ## line';
    const guide=markdown(await delivery.create(encode(f)),ENV);
    assert.match(guide,/&lt;复核&gt; &amp; &#96;1&#96;/);
    assert.doesNotMatch(guide,/<复核>|^ ## line/m);
    assert.equal((guide.match(/^## /gm)||[]).length,4);
  });
  save('results.json',JSON.stringify({results},null,2));
  console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors:results.filter(r=>!r.pass)}));
  assert(results.every(r=>r.pass));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
