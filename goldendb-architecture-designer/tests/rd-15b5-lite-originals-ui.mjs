import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import planner from '../lite-v7-planner.js';
import writeFixture from './rd-15b3-write-recovery-fixture.cjs';
import continuityFixture from './rd-15b4-continuity-fixture.cjs';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-15b5');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1440,height:1000}});
page.setDefaultTimeout(12000);
const results=[],errors=[];
page.on('pageerror',error=>errors.push(error.message));
const get=id=>page.locator('#'+id);
const field=name=>page.locator('[data-field="'+name+'"]');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});console.error(name,error);}
}
async function download(button,name,marked=false){
  const pending=page.waitForEvent('download');
  await get(button).click();
  const download=await pending;
  assert.equal(await download.failure(),null);
  if(marked)assert.match(download.suggestedFilename(),/^不可采购草稿/);
  const file=path.join(out,name);
  await download.saveAs(file);
  return JSON.parse(await fs.readFile(file,'utf8'));
}
async function putJson(id,value){
  const buffer=Buffer.from(typeof value==='string'?value:JSON.stringify(value));
  await get(id).setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer});
}
async function waitText(id,value){
  await page.waitForFunction(({id,value})=>document.getElementById(id).textContent.includes(value),{id,value});
}
function observation(){
  const input={build:'7.1.2-test',mode:'standalone',topology:'twoSiteThreeDc',purpose:'replacement',
    p99Ms:12,rpoSeconds:0,rtoSeconds:40,restoreTargets:{rpoSeconds:30,rtoSeconds:600},
    tenants:[{name:'实例 1',tps:1000,qps:6000,netTb:4}]};
  const draft=planner.template(input);
  draft.supportRef='Synthetic build support';
  draft.execution={environmentId:'test lab',driverVersion:'test driver',replicationConfigRef:'test confirmation'};
  const [instance]=draft.instances;
  instance.primaryCenter='A';
  instance.dnSpec={model:'DN reference',cores:32,memoryGb:128,usableTb:4};
  instance.arbiterSpec={model:'Arbiter reference',cores:2,memoryGb:8,usableTb:.2};
  instance.layout.forEach((row,i)=>Object.assign(row,{dn:i===2?0:1,arbiter:i===2?1:0}));
  const proof=planner.pocTemplate(input,draft);
  const [row]=proof.instances;
  row.pocRef='Synthetic PoC source';
  row.normal={tps:1000,qps:6000,p99Ms:12};
  row.restore=continuityFixture.restoreObservation();
  for(const fail of row.failures)Object.assign(fail,{tps:1000,qps:6000,p99Ms:12,rpoSeconds:0,rtoSeconds:40,
    writeRecovery:writeFixture.writeObservation(fail.id,row.layout,row.primaryCenter)});
  proof.rollback=continuityFixture.rollbackObservation(['实例 1']);
  return proof;
}
const proof=observation();
let index, payloads, indexBytes;
try{
  const runtime=process.env.GOLDENDB_RELEASE_DIR?pathToFileURL(path.resolve(process.env.GOLDENDB_RELEASE_DIR)+path.sep):new URL('../',import.meta.url);
  await page.goto(new URL('lite-v7-planning.html',runtime).href);
  await check('index binds all 16 independent scope IDs and pending candidate stays a draft',async()=>{
    assert.equal(await get('originalTemplate').isDisabled(),true);
    assert.equal(await get('originalDownload').isDisabled(),true);
    await get('purpose').selectOption('replacement');
    await get('topology').selectOption('twoSiteThreeDc');
    for(const [id,value] of Object.entries({build:'7.1.2-test',p99:'12',rpo:'0',rto:'40',restoreRpo:'30',restoreRto:'600'})){
      await get(id).fill(value);
    }
    for(const [name,value] of Object.entries({tps:'1000',qps:'6000',netTb:'4'}))await field(name).fill(value);
    await putJson('evidenceFile',proof);
    await waitText('status','候选声明满足');
    await get('quorum').locator('summary').click();
    assert.deepEqual(await get('quorumRows').locator('tr').evaluateAll(rows=>rows.map(r=>Array.from(r.cells,c=>c.textContent))),
      [['实例 1','A','1','1','2 / 2','满足参考模型'],['实例 1','B','1','1','2 / 2','满足参考模型'],['实例 1','C','2','0','2 / 2','满足参考模型']]);
    const template=await download('originalTemplate','original-index-template.json');
    assert.deepEqual(template.records.map(r=>r.id),['build-support','replication-config','instance-1-poc',
      'instance-1-write-dn-host','instance-1-write-arbiter-host','instance-1-write-center-A',
      'instance-1-write-center-B','instance-1-write-center-C','instance-1-restore','instance-1-backup',
      'instance-1-restore-target','instance-1-archive','rollback-before','rollback-before-approval',
      'rollback-after','rollback-after-approval']);
    assert.equal(template.schema,'goldendb-lite-v7-original-index-v2');
    assert.equal(template.assessmentFileSha256,digest(Buffer.from(JSON.stringify(proof))));
    assert.match(template.assessmentSha256,/^[0-9a-f]{64}$/);
    assert.equal(template.records[9].reference,'backup-synthetic-1');
    assert.ok(template.records.every(row=>row.sha256===null));
    const pending=await download('download','candidate-without-originals.json',true);
    assert.deepEqual(pending.originalEvidence,{status:'待核验原件',allMatched:false,authenticated:false});
    index=structuredClone(template);
    index.checksumSource='Synthetic checksum list from a separate test producer';
    payloads=template.records.map((row,i)=>({name:'renamed-'+i+'.log',mimeType:'application/octet-stream',
      buffer:Buffer.concat([Buffer.from(i<2?'synthetic combined artifact':'synthetic '+row.id),Buffer.from([0,255,128])])}));
    index.records.forEach((row,i)=>row.sha256=digest(payloads[i].buffer));
    index.records.reverse();
    indexBytes=JSON.stringify(index);
  });
  await check('duplicate index fields, incomplete files and edited same-name bytes fail closed',async()=>{
    await putJson('originalIndexFile','{"schema":"another",'+indexBytes.slice(1));
    await waitText('originalIssues','重复键');
    assert.equal(await get('originalFiles').isDisabled(),true);
    await putJson('originalIndexFile',indexBytes);
    await waitText('originalStatus','0 / 16 项');
    assert.equal(await get('originalFiles').isEnabled(),true);
    await get('originalFiles').setInputFiles([payloads[0],{...payloads[2],buffer:Buffer.from('edited file')}]);
    await waitText('originalStatus','2 / 16 项');
    await waitText('originalIssues','未列入索引的文件 1 个');
    assert.equal(await get('originalMissingRows').locator('li').count(),14);
    assert.equal(await get('originalDownload').isDisabled(),true);
    await fs.writeFile(path.join(out,'partial-check.json'),JSON.stringify({status:await get('originalStatus').innerText(),
      issues:await get('originalIssues').innerText(),canDownload:await get('originalDownload').isEnabled()},null,2)+'\n');
  });
  await check('renamed originals match independently computed SHA-256 without deployment approval or raw bytes',async()=>{
    await get('originalFiles').setInputFiles(payloads.filter((_,i)=>i!==1));
    await waitText('originalStatus','16 / 16 项');
    const receipt=await download('originalDownload','original-check.json',true);
    const report=receipt.originalEvidence;
    assert.equal(receipt.exportStatus,'不可采购草稿');
    assert.equal(report.allMatched,true);
    assert.equal(report.authenticated,false);
    assert.equal(report.canDeploy,false);
    assert.equal(report.matchedCount,16);
    assert.equal(report.extraFileCount,0);
    assert.match(report.indexSha256,/^[0-9a-f]{64}$/);
    assert.equal(report.assessmentFileSha256,index.assessmentFileSha256);
    assert.equal(report.assessmentSha256,index.assessmentSha256);
    assert.deepEqual(report.rows.map(r=>[r.sha256,r.name,r.bytes,r.matched]),payloads.map((file,i)=>
      [digest(file.buffer),payloads[i===1?0:i].name,file.buffer.length,true]));
    assert.doesNotMatch(JSON.stringify(receipt),/synthetic combined artifact|base64|edited file/);
    const candidate=await download('download','candidate-with-originals.json',true);
    assert.equal(candidate.assessment.productionStatus,'未评估');
    assert.equal(candidate.assessment.canDeploy,false);
    assert.equal(candidate.originalEvidence.indexSha256,report.indexSha256);
    assert.equal(candidate.originalEvidence.allMatched,true);
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    await page.locator('section').filter({has:page.getByRole('heading',{name:'现场原件核对'})})
      .screenshot({path:path.join(out,'mobile-original-index.png')});
  });
  await check('PoC byte identity, legacy scope and ambiguous inputs',async()=>{
    await putJson('evidenceFile',JSON.stringify(proof,null,2));
    await waitText('status','候选声明满足');
    await putJson('originalIndexFile',indexBytes);
    await waitText('originalIssues','PoC 文件字节与此索引不一致');
    assert(await get('originalDownload').isDisabled());
    const legacy={...index,schema:'goldendb-lite-v7-original-index-v1'};
    delete legacy.assessmentFileSha256;
    await putJson('originalIndexFile',legacy);
    await waitText('originalStatus','0 / 16 项');
    await get('originalFiles').setInputFiles(payloads.filter((_,i)=>i!==1));
    await waitText('originalStatus','16 / 16 项');
    const receipt=await download('originalDownload','legacy-receipt.json',true);
    assert.match(receipt.originalEvidence.status,/旧版索引仅绑定/);
    assert.equal(receipt.originalEvidence.assessmentFileSha256,null);
    const raw=JSON.stringify(proof);
    const invalid=[
      [raw.replace('"build":"7.1.2-test"','"build":"GoldenDB V7.1.2-test","build":"7.1.2-test"'),'重复键'],
      [raw.replace('"normal":{"tps":1000','"normal":{"tps":999.99999999999999999'),'无法原样用于测算'],
      [raw.replace('"rpoSeconds":0','"rpoSeconds":1e-400'),'无法原样用于测算']
    ];
    for(const [data,message] of invalid){
      assert.notEqual(data,raw);
      await putJson('evidenceFile',data);
      await waitText('fileMessage',message);
      assert(await get('download').isDisabled());
      assert(await get('originalDownload').isDisabled());
    }
    await get('evidenceFile').setInputFiles({name:'renamed.json',mimeType:'application/json',buffer:Buffer.from(raw)});
    await waitText('status','候选声明满足');
    await putJson('originalIndexFile',indexBytes);
    await waitText('originalStatus','0 / 16 项');
    await get('originalFiles').setInputFiles(payloads.filter((_,i)=>i!==1));
    await waitText('originalStatus','16 / 16 项');
    assert(await get('originalDownload').isEnabled());
  });
  await check('project edits and changed PoC invalidate the previous byte result',async()=>{
    await field('qps').fill('6500');
    assert.equal(await get('originalDownload').isDisabled(),true);
    assert.equal(await get('originalIndexFile').isDisabled(),true);
    await field('qps').fill('6000');
    await waitText('originalStatus','待核验原件');
    assert.equal(await get('originalDownload').isDisabled(),true);
    const changed=structuredClone(proof);
    changed.instances[0].normal.qps=6001;
    await putJson('evidenceFile',changed);
    await waitText('status','候选声明满足');
    await putJson('originalIndexFile',indexBytes);
    await waitText('originalIssues','绑定另一份 PoC');
    assert.equal(await get('originalFiles').isDisabled(),true);
    assert.equal(await get('originalDownload').isDisabled(),true);
  });
  await check('odd total votes do not hide collocated fault-domain shortfall',async()=>{
    const shared=structuredClone(proof);
    shared.instances[0].layout[0].arbiter=1;
    shared.instances[0].layout[2].arbiter=0;
    await putJson('evidenceFile',shared);
    await waitText('issues','参考多数需 2 票');
    assert.equal(await get('download').isDisabled(),true);
    assert.equal(await get('pocTemplate').isDisabled(),true);
    assert.equal(await get('originalTemplate').isDisabled(),true);
    assert.match(await get('quorumRows').locator('tr').first().textContent(),/1 \/ 2存在缺口/);
  });
}finally{
  await browser.close();
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
}
for(const row of results)console.log((row.pass?'PASS ':'FAIL ')+row.name);
assert.deepEqual(errors,[]);
assert.equal(results.length,6);
assert.ok(results.every(row=>row.pass));
