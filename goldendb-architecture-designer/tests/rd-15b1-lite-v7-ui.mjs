import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const runtime=process.env.GOLDENDB_RELEASE_DIR?pathToFileURL(path.resolve(process.env.GOLDENDB_RELEASE_DIR)+path.sep):new URL('../',import.meta.url);
import fixture from './rd-15b3-write-recovery-fixture.cjs';
const {writeObservation}=fixture;
import continuityFixture from './rd-15b4-continuity-fixture.cjs';
const {restoreObservation,rollbackObservation}=continuityFixture;

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-15b1');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const results=[],errors=[];
async function newPage(){
  const tab=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1440,height:1000}});
  tab.setDefaultTimeout(12000);
  tab.on('pageerror',error=>errors.push(error.message));
  return tab;
}
let page=await newPage();
const fill=(id,value)=>page.locator('#'+id).fill(value);
const field=(row,name)=>page.locator('.tenant-row').nth(row).locator('[data-field="'+name+'"]');
const mainBuild='7.1.2-test';
async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});console.error(name,error);}
}
async function download(id,name){
  const pending=page.waitForEvent('download');
  await page.locator('#'+id).click();
  const d=await pending;
  assert.equal(await d.failure(),null);
  if(id==='download')assert.match(d.suggestedFilename(),/^不可采购草稿/);
  const file=path.join(out,name);
  await d.saveAs(file);
  return JSON.parse(await fs.readFile(file,'utf8'));
}
async function upload(value){
  const content=typeof value==='string'?value:JSON.stringify(value);
  await page.locator('#evidenceFile').setInputFiles({
    name:'synthetic-lite-v7-assessment.json',mimeType:'application/json',buffer:Buffer.from(content)
  });
  await page.waitForFunction(()=>!document.getElementById('status').textContent.includes('正在读取'));
}
function provide(template){
  const t=structuredClone(template);
  t.supportRef='Synthetic Lite V7 build and topology coverage';
  t.execution={environmentId:'synthetic-lab',driverVersion:'synthetic-driver-1',replicationConfigRef:'synthetic-confirmation-policy'};
  for(const row of t.instances){
    row.primaryCenter='A';
    row.dnSpec={model:'DN reference',cores:32,memoryGb:128,usableTb:4};
    if(t.binding.topology==='local1az'){
      Object.assign(row.layout[0],{dn:3});
    }else{
      row.layout.forEach((x,i)=>Object.assign(x,{dn:i===2?0:1,arbiter:i===2?1:0}));
      row.arbiterSpec={model:'Arbiter reference',cores:2,memoryGb:8,usableTb:.2};
    }
  }
  if(t.binding.mode==='managed')t.management=[{center:'A',count:1,spec:{model:'Manager',cores:8,memoryGb:32,usableTb:1}}];
  return t;
}
async function measured(template,file,expectedIds){
  await upload(provide(template));
  assert.match(await page.locator('#status').innerText(),/等待绑定的 PoC 观测/);
  assert.equal(await page.locator('#download').isDisabled(),true);
  const t=await download('pocTemplate',file);
  assert.deepEqual(t.instances[0].failures.map(f=>f.id),expectedIds);
  assert.equal(t.instances[0].pocRef,null);
  for(const row of t.instances){
    row.pocRef='Synthetic measurement with the same host profiles and topology';
    row.normal={tps:1000,qps:6000,p99Ms:12};
    row.restore=restoreObservation();
    row.failures.forEach(x=>Object.assign(x,{tps:1000,qps:6000,p99Ms:12,rpoSeconds:0,rtoSeconds:40,
      writeRecovery:writeObservation(x.id,row.layout,row.primaryCenter)}));
  }
  if(t.binding.purpose==='replacement')t.rollback=rollbackObservation(t.binding.tenants.map(row=>row.name));
  return t;
}
async function fillProject(){
  await fill('build',mainBuild);
  await fill('p99','12');
  await fill('rpo','0');
  await fill('rto','40');
  await fill('restoreRpo','30');
  await fill('restoreRto','600');
  for(const [f,value] of [['tps','1000'],['qps','6000'],['netTb','4']])await field(0,f).fill(value);
}
let filled;
try{
  await page.goto(new URL('index.html',runtime).href+'?view=expert');
  await page.getByRole('link',{name:'GoldenDB Lite V7 集中式规划'}).click();
  await check('entry from index and no output without target and project data',async()=>{
    assert.match(await page.locator('h1').innerText(),/Lite V7 集中式/);
    assert.equal(await page.locator('#template').isDisabled(),true);
    assert.equal(await page.locator('#download').isDisabled(),true);
    await fill('build','6.2.1-test');
    assert.match(await page.locator('#issues').innerText(),/版本主号不符/);
    await fillProject();
    await page.locator('#topology').selectOption('twoSiteThreeDc');
    assert.equal(await page.locator('#template').isEnabled(),true);
    assert.equal(await page.locator('#download').isDisabled(),true);
    assert.match(await page.locator('#status').innerText(),/待补版本与 PoC/);
  });
  await check('standalone candidate reports DN and separate arbiter with no CN, GTM or management',async()=>{
    const template=await download('template','standalone-template.json');
    assert.deepEqual(template.instances[0].failures.map(f=>f.id),['dn-host','center-A','center-B','center-C']);
    filled=await measured(template,'standalone-poc-template.json',['dn-host','arbiter-host','center-A','center-B','center-C']);
    await upload(filled);
    assert.match(await page.locator('#status').innerText(),/候选声明满足/);
    const file=await download('download','standalone-candidate.json');
    const {assessment:r}=file;
    assert.equal(file.exportStatus,'不可采购草稿');
    assert.deepEqual([r.candidate.hosts,r.candidate.cn,r.candidate.gtm],[3,0,0]);
    assert.deepEqual(r.candidate.pools.map(p=>[p.center,p.role,p.replicaDemandTb]),[['A','DN',4],['B','DN',4],['C','仲裁',0]]);
    assert.equal(r.productionStatus,'未评估');
    assert.equal(r.canDeploy,false);
    assert.match(await page.locator('#totals').innerText(),/3 台物理机 · CN 0 · GTM 0/);
    await fill('build','GoldenDB V7.1.2-test');
    assert.match(await page.locator('#issues').innerText(),/产品名.*GoldenDB Lite 不符/);
    assert(await page.locator('#template').isDisabled());
    assert(await page.locator('#download').isDisabled());
    assert.doesNotMatch(await page.locator('#totals').innerText(),/3 台物理机/);
    await fill('build',mainBuild);
    await upload(filled);
    assert(await page.locator('#download').isEnabled());
  });
  await check('stale input, measured QPS or missing failure and broken JSON withdraw the candidate',async()=>{
    await field(0,'qps').fill('6500');
    assert.match(await page.locator('#issues').innerText(),/已改变/);
    assert.equal(await page.locator('#download').isDisabled(),true);
    await field(0,'qps').fill('6000');
    const failure=structuredClone(filled);
    failure.instances[0].failures.find(f=>f.id==='center-A').qps=5999;
    failure.instances[0].failures.pop();
    await upload(failure);
    assert.match(await page.locator('#issues').innerText(),/机房 A 故障.*未达到/);
    assert.match(await page.locator('#issues').innerText(),/缺少 机房 C 故障/);
    assert.equal(await page.locator('#candidate').isVisible(),false);
    await upload(filled);
    assert.equal(await page.locator('#download').isEnabled(),true);
    await upload('{unfinished');
    assert.match(await page.locator('#fileMessage').innerText(),/读取失败/);
    assert.equal(await page.locator('#download').isDisabled(),true);
  });
  await check('edited specification and legacy evidence cannot reuse the prior PoC',async()=>{
    const moved=structuredClone(filled);
    moved.instances[0].dnSpec.cores=16;
    await upload(moved);
    assert.match(await page.locator('#issues').innerText(),/PoC 所测配置与当前方案不一致/);
    assert.equal(await page.locator('#download').isDisabled(),true);
    const refreshed=await download('pocTemplate','changed-poc-template.json');
    assert.equal(refreshed.instances[0].dnSpec.cores,16);
    assert.equal(refreshed.instances[0].normal.tps,null);
    assert.equal(refreshed.instances[0].pocRef,null);
    await upload({...filled,schema:'goldendb-lite-v7-assessment-v1'});
    assert.match(await page.locator('#issues').innerText(),/旧版资料缺少 PoC 配置绑定/);
    assert.equal(await page.locator('#download').isDisabled(),true);
  });
  await check('healthy rates alone cannot bypass unsafe ordering, short RTO or unresolved writes',async()=>{
    const proof=structuredClone(filled),row=proof.instances[0].failures.find(x=>x.id==='dn-host');
    assert.equal(row.qps,6000);
    row.rtoSeconds=1;
    row.writeRecovery.oldWriterIsolatedAt='2026-11-28T01:00:11.000Z';
    row.writeRecovery.outcomes[0].durableWrites=2;
    row.writeRecovery.outcomes.pop();
    await upload(proof);
    const errors=await page.locator('#issues').innerText();
    for(const pattern of [/RTO 小于.*20 秒/,/切换时序/,/重复写入/,/未逐笔对账/])assert.match(errors,pattern);
    assert.equal(await page.locator('#download').isDisabled(),true);
    await upload(filled);
    const recovered=await download('download','recovered-candidate.json');
    assert.deepEqual(recovered.assessment.writeChecks.find(x=>x.scenario==='dn-host'),{
      label:'实例 1 当前写入 DN 主机故障',scenario:'dn-host',fits:true,route:'changed',observedWriteRtoSeconds:20,
      transactions:{expected:2,committed:1,rolledBack:1}
    });
    assert.match(await page.locator('#basis').innerText(),/写入恢复已完成声明对账的场景 5 项/);
  });
  await check('backup restore is required with its own RPO and RTO even for a new deployment',async()=>{
    assert.equal(filled.binding.purpose,'new');
    assert.equal(filled.rollback,null);
    const slow=structuredClone(filled);
    slow.instances[0].restore.businessWriteVerifiedAt='2026-11-28T04:10:01.000Z';
    await upload(slow);
    assert.match(await page.locator('#issues').innerText(),/恢复演练复算 RPO 20 秒、RTO 601 秒/);
    assert.equal(await page.locator('#download').isDisabled(),true);
    await upload(filled);
    assert.equal(await page.locator('#download').isEnabled(),true);
    const proof=await download('download','restore-candidate.json');
    assert.deepEqual(proof.assessment.restoreChecks.map(row=>[row.rpoSeconds,row.rtoSeconds]),[[20,300]]);
    assert.deepEqual(proof.assessment.rollbackChecks,[]);
  });
  await check('replacement requires both rehearsals and rejects routing-only after target effects',async()=>{
    await page.locator('#purpose').selectOption('replacement');
    const skeleton=await download('template','replacement-template.json');
    assert.equal(skeleton.binding.purpose,'replacement');
    const proof=await measured(skeleton,'replacement-poc-template.json',['dn-host','arbiter-host','center-A','center-B','center-C']);
    const invalid=structuredClone(proof);
    invalid.rollback.after.resolution='restore-routing';
    invalid.rollback.after.businessWriteVerifiedAt='2026-11-28T06:31:00.000Z';
    await upload(invalid);
    assert.match(await page.locator('#issues').innerText(),/反向同步、受控恢复或前向修复/);
    assert.match(await page.locator('#issues').innerText(),/窗口关闭前/);
    assert.equal(await page.locator('#download').isDisabled(),true);
    await upload(proof);
    const candidate=await download('download','replacement-candidate.json');
    assert.deepEqual(candidate.assessment.rollbackChecks.map(r=>[r.phase,r.method]),[
      ['before','restore-routing'],['after','reverse-sync']
    ]);
    assert.match(await page.locator('#basis').innerText(),/替换演练 2 项/);
    await page.locator('#purpose').selectOption('new');
  });
  await check('managed multi-tenant mode requires its management BOM and fits on a narrow screen',async()=>{
    await page.close();
    page=await newPage();
    await page.goto(new URL('lite-v7-planning.html',runtime).href);
    await fillProject();
    await page.locator('#mode').selectOption('managed');
    await page.locator('#topology').selectOption('local1az');
    await page.locator('#addTenant').click();
    for(const [f,value] of [['tps','1000'],['qps','6000'],['netTb','4']])await field(1,f).fill(value);
    const t=await download('template','managed-template.json');
    assert.equal(t.instances.length,2);
    assert.equal(t.instances[0].failures.length,2);
    const proof=await measured(t,'managed-poc-template.json',['dn-host','management-host']),wrong={...proof,management:[]};
    await upload(wrong);
    assert.match(await page.locator('#issues').innerText(),/须提供管理节点数量和规格/);
    await upload(proof);
    const file=await download('download','managed-candidate.json');
    assert.equal(file.assessment.candidate.hosts,7);
    assert.deepEqual(file.assessment.candidate.pools.map(p=>p.role),['DN','DN','管理']);
    assert.equal(file.assessment.canDeploy,false);
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    await page.locator('#candidate').screenshot({path:path.join(out,'mobile-lite-candidate.png')});
  });
}finally{
  await browser.close();
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
}
for(const row of results)console.log((row.pass?'PASS ':'FAIL ')+row.name);
assert.deepEqual(errors,[]);
assert.equal(results.length,8);
assert.ok(results.every(r=>r.pass));
