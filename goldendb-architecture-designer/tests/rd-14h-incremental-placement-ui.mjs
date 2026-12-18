import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import fixture from './rd-14h-trial-fixture.cjs';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14h');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000}});
page.setDefaultTimeout(10000);
const results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const field=page.locator('#baselineContractFile');
const panel=page.locator('#incrementalPlacementPanel');
const run=panel.locator('#runIncrementalPlacementBtn');
const save=panel.locator('#downloadIncrementalPlacementBtn');
const status=panel.locator('#incrementalPlacementStatus');
const upload=(name,v)=>field.setInputFiles({name,mimeType:'application/json',
  buffer:Buffer.isBuffer(v)?v:Buffer.from(JSON.stringify(v))});
const waitFile=name=>page.waitForFunction(name=>latestBaselineContractReport?.fileName===name,name);
const design=()=>page.evaluate(()=>({design:JSON.stringify(getProductionContext(latestDesignData)),gtm:JSON.stringify(gtmPlanningContexts)}));
async function clickSave(file){
  const pending=page.waitForEvent('download');
  await save.click();
  const download=await pending;
  assert.match(download.suggestedFilename(),/^不可采购草稿/);
  const dest=path.join(out,file);
  await download.saveAs(dest);
  return JSON.parse(await fs.readFile(dest,'utf8'));
}
async function check(name,run){
  try{await run();results.push({name,pass:true});}
  catch(error){console.error(name,error);results.push({name,pass:false,error:error.stack});}
}
try{
  await page.goto(new URL('../index.html',import.meta.url).href+'?view=expert');
  await page.evaluate(()=>{
    resetForm();
    for(const [id,value]of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.2.1-test',dbShape:'distributed',
      deploymentMode:'local2az',environmentType:'production',onlineSizingBasis:'dual',years:0,
      cnReferenceQpsPerCore:1500,dnReferenceQps:10000,gtmInstanceCores:4,gtmInstanceMemory:16,gtmInstanceSource:'Synthetic resource',
      managementInstanceCores:4,managementInstanceMemory:16,managementInstanceSource:'Synthetic resource'}))$(id).value=value;
    Object.assign(businessTenantSpecs[0],{dataTb:.5,qps:9200,transactionTps:825,dnLocalTxnTps:100,dnLocalQps:9000});
    render();captureGtmComparisonBaseline();
  });
  await page.locator('.baseline-contract-panel > summary').click();
  const before=await design();

  await check('published synthetic example reports missing evidence without assignments',async()=>{
    await field.setInputFiles(new URL('../examples/incremental-add-tenant-synthetic.json',import.meta.url).pathname);
    await waitFile('incremental-add-tenant-synthetic.json');
    assert.equal(await panel.isVisible(),true);
    assert.match(await status.textContent(),/待试排 18/);
    assert.equal(await save.isDisabled(),true);
    await run.click();
    assert.match(await status.textContent(),/资料不足/);
    assert.match(await panel.textContent(),/资产号/);
    const r=await clickSave('sample-missing-data.json');
    assert.equal(r.status,'missing-evidence');
    assert.deepEqual(r.assignments,[]);
    assert.equal(r.candidate,null);
    assert.deepEqual(await design(),before);
  });

  await check('18 placements download with original 38 roles pinned and no application',async()=>{
    const p=fixture.complete();
    await upload('full.json',p);
    await waitFile('full.json');
    assert.equal(await save.isDisabled(),true);
    await run.click();
    assert.match(await status.textContent(),/完整试排草稿/);
    assert.match(await panel.textContent(),/待试排 18 个，生成落位 18 个/);
    const r=await clickSave('complete-draft.json');
    assert.equal(r.candidate.instances.length,56);
    assert.equal(r.candidate.hosts.length,60);
    assert.equal(r.basis.oldInstances,38);
    assert.equal(r.assignments.length,18);
    assert.equal(r.canDeploy,false);
    assert.equal(r.exportStatus,'不可采购草稿');
    assert.deepEqual(r.candidate.instances.slice(0,38),p.baseline.instances);
    assert.deepEqual(await design(),before);
    await panel.screenshot({path:path.join(out,'desktop.png')});
    await page.setViewportSize({width:390,height:844});
    assert(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    await panel.screenshot({path:path.join(out,'mobile.png')});
  });

  await check('invalid replacement and duplicate JSON clear old output; standalone baseline remains valid',async()=>{
    const p=fixture.complete();
    p.candidate.instances[0].hostId=null;
    await upload('moved.json',p);
    await waitFile('moved.json');
    assert.equal(await panel.isVisible(),false);
    assert.equal(await save.isDisabled(),true);
    assert.match(await page.locator('#baselineContractResult').textContent(),/未通过/);
    await upload('duplicate.json',Buffer.from('{"schema":"old","schema":"new"}'));
    await waitFile('duplicate.json');
    assert.match(await page.locator('#baselineContractResult').textContent(),/重复键/);
    assert.equal(await save.isDisabled(),true);
    await field.setInputFiles(new URL('../examples/expansion-baseline-60-synthetic.json',import.meta.url).pathname);
    await waitFile('expansion-baseline-60-synthetic.json');
    assert.equal(await panel.isVisible(),false);
    assert.equal(await page.evaluate(()=>latestBaselineContractReport.counts.instances),212);
    assert.deepEqual(await design(),before);
  });

  await check('all reset explicitly discards the file, trial and diagnostic download',async()=>{
    await upload('full-reset.json',fixture.complete());
    await waitFile('full-reset.json');
    await run.click();
    assert.equal(await save.isDisabled(),false);
    await page.locator('#resetBtn').click();
    assert.equal(await panel.isVisible(),false);
    assert.equal(await save.isDisabled(),true);
    assert.equal(await field.inputValue(),'');
    assert.equal(await page.evaluate(()=>incrementalPlacementInput===null&&incrementalPlacementReport===null),true);
  });
}finally{
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
}
console.log(JSON.stringify({passed:results.filter(r=>r.pass).length,total:results.length,errors}));
assert.equal(results.length,4);
assert(results.every(r=>r.pass));
assert.deepEqual(errors,[]);
