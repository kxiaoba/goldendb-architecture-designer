const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const delivery=require('../incremental-delivery.js');
const evidence=require('../expansion-change-evidence.js');
const handoff=require('../expansion-handoff.js');
const {NOW,ENV,encode,fill,complete,forSharedGtm}=require('./rd-14j-change-evidence-fixture.cjs');

const results=[],out=process.env.REMEDIATION_TEST_OUTPUT;
async function check(name,run){
  try{await run();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});}
}
async function prepare(fixture=complete()){
  const bytes=encode(fixture),packet=await delivery.create(bytes),pair=fill(evidence.template(packet,ENV));
  const evaluate=(manifest=pair.manifest,files=pair.files)=>evidence.evaluate(packet,ENV,encode(manifest),files.map(x=>x.body),NOW);
  return {bytes,packet,pair,evaluate};
}
const rows=(html,table)=>html.match(new RegExp('<table id="'+table+'">.*?<tbody>(.*?)</tbody>','s'))?.[1]??'';
const count=(html,pattern)=>[...html.matchAll(pattern)].length;
function write(name,file){
  if(!out)return;
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,name),file);
}

async function main(){
  const {bytes,packet,pair,evaluate}=await prepare();
  const assessment=await evaluate();
  await check('added rows equal actual candidate and preserve all six evidence rows',()=>{
    const html=handoff.html(packet,assessment,NOW),layout=rows(html,'new-instances');
    assert.equal(count(layout,/ data-instance=/g),18);
    assert.equal(count(rows(html,'evidence'),/ data-evidence=/g),6);
    assert.equal(count(rows(html,'site-summary'),/ data-site=/g),2);
    assert.equal(count(html,/ data-branch=/g),3);
    assert.match(html,/60 → 60 台，实例 38 → 56/);
    assert.match(html,/生产状态未评估/);
    assert.match(html,/待独立核验/);
    assert(html.includes(packet.candidateSha256)&&html.includes(packet.original.sha256));
    for(const i of packet.difference.instances.filter(i=>i.disposition!=='locked'))
      assert(layout.includes('data-instance="'+i.id+'" data-host="'+i.afterHostId+'"'));
    assert.doesNotMatch(html,/<script|http:\/\//);
    write('candidate-checklist.html',html);
  });
  await check('failed, pending, copied and foreign evidence cannot produce a checklist',async()=>{
    const pending=await evaluate(pair.manifest,pair.files.slice(1));
    const blocked=structuredClone(pair.manifest);
    blocked.entries[0].result='fail';
    for(const r of [pending,await evaluate(blocked),structuredClone(assessment),null])
      assert.throws(()=>handoff.html(packet,r,NOW),/重新核对/);
    assert.equal(evidence.currentMatch(undefined,null,NOW),null);
    const another=await delivery.create(bytes);
    assert.throws(()=>handoff.html(another,assessment,NOW),/重新核对/);
    const reread=await delivery.verify(bytes,encode(packet));
    assert(reread.valid);
    assert.throws(()=>handoff.html(reread.packet,assessment,NOW),/重新核对/);
  });
  await check('cutoff is exclusive and a report is not valid before its actual check',()=>{
    assert.doesNotThrow(()=>handoff.html(packet,assessment,'2026-11-29T15:44:59.999Z'));
    assert.throws(()=>handoff.html(packet,assessment,'2026-11-29T15:45:00Z'),/最晚/);
    assert.throws(()=>handoff.html(packet,assessment,'2026-11-28T01:59:59.999Z'),/重新核对/);
    assert.throws(()=>handoff.html(packet,assessment,'invalid'),/重新核对/);
  });
  await check('editing a report view cannot change existing match identity or printed fields',()=>{
    assessment.binding.changeId='not-the-change';
    assessment.rows[0].reference.owner='not-the-owner';
    assessment.window.cutoffUtc='2099-01-01T00:00:00Z';
    const html=handoff.html(packet,assessment,NOW);
    assert.match(html,/CHG-SYNTHETIC-104/);
    assert.doesNotMatch(html,/not-the-change|not-the-owner/);
    assert.throws(()=>handoff.html(packet,assessment,'2026-11-29T16:00:00Z'),/最晚/);
  });
  await check('shared GTM only affects review, preserves existing nodes and adds no GTM installation',async()=>{
    const shared=await prepare(forSharedGtm());
    const html=handoff.html(shared.packet,await shared.evaluate(),NOW),layout=rows(html,'new-instances');
    assert.equal(count(layout,/ data-instance=/g),12);
    assert.doesNotMatch(layout,/<td>GTM<\/td>/);
    assert.match(rows(html,'shared-gtm'),/<td>GTM-SYS<\/td><td>T1、T2<\/td><td>T3<\/td>/);
    for(let i=1;i<=6;i++)assert(rows(html,'shared-gtm').includes('GTM-SYS-R'+i));
    assert.equal(count(rows(html,'evidence'),/ data-evidence=/g),7);
    assert.match(rows(html,'affected-hosts'),/复核共享 GTM 负载/);
    write('shared-checklist.html',html);
  });
  await check('special source text remains printable without being treated as markup',async()=>{
    const m=structuredClone(pair.manifest);
    m.entries[0].source='来源 <质控> & 审查';
    const html=handoff.html(packet,await evaluate(m),NOW);
    assert.match(html,/来源 &lt;质控&gt; &amp; 审查/);
    assert.doesNotMatch(html,/<质控>/);
  });
  write('results.json',JSON.stringify({results},null,2));
  console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors:results.filter(r=>!r.pass)}));
  assert(results.every(r=>r.pass));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
