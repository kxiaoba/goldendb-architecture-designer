import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import fixture from './rd-14f-metro-fixture.cjs';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14g');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000}});
page.setDefaultTimeout(10000);
const results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const panel=page.locator('#expansionEvidencePanel');
const status=panel.locator('#expansionEvidenceStatus');
const report=panel.locator('#expansionEvidenceResult');
const save=panel.locator('#expansionEvidenceSave');
const baseline=panel.locator('#expansionEvidenceBaseline');
const candidate=panel.locator('#expansionEvidenceCandidate');
const gate=()=>{
  const {c,m}=fixture.metro();
  return {schema:'goldendb-production-check-v1',exportStatus:'不可采购草稿',context:c,material:m,report:{canDeploy:true}};
};
const upload=(locator,value)=>locator.setInputFiles({name:'check.json',mimeType:'application/json',
  buffer:Buffer.isBuffer(value)?value:Buffer.from(JSON.stringify(value))});
const layout=()=>page.evaluate(()=>getProductionContext(latestDesignData).snapshot);
const waitStatus=msg=>page.waitForFunction(msg=>document.getElementById('expansionEvidenceStatus').textContent.includes(msg),msg);
async function download(locator,file){
  const pending=page.waitForEvent('download',{timeout:9000});
  await locator.click();
  const item=await pending;
  assert.match(item.suggestedFilename(),/^不可采购草稿/);
  const name=path.join(out,file);
  await item.saveAs(name);
  return JSON.parse(await fs.readFile(name,'utf8'));
}
async function check(name,run){
  try{await run();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});console.error(name,error.message);}
}
const current=gate();
const changed=structuredClone(current);
changed.material.scenarioConstraints.tables.items[0].mappingVersion='route-r2';
try{
  await page.goto(new URL('../index.html',import.meta.url).href+'?view=expert');
  await page.evaluate(()=>{
    resetForm();
    for(const [id,value]of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.2.1-test',dbShape:'distributed',
      deploymentMode:'local2az',environmentType:'production',onlineSizingBasis:'dual',years:0,
      cnReferenceQpsPerCore:1500,dnReferenceQps:10000,gtmInstanceCores:4,gtmInstanceMemory:16,gtmInstanceSource:'Synthetic resource',
      managementInstanceCores:4,managementInstanceMemory:16,managementInstanceSource:'Synthetic resource'}))$(id).value=value;
    Object.assign(businessTenantSpecs[0],{dataTb:.5,qps:9200,transactionTps:825,dnLocalTxnTps:100,dnLocalQps:9000});
    render();
  });
  await page.waitForFunction(()=>typeof latestDesignData!=='undefined'&&latestDesignData);
  await page.locator('.baseline-contract-panel > summary').click();
  await check('consumes the actual gate export and withholds a reference when design is unbound',async()=>{
    const actual=await download(page.locator('#productionReview [data-report]'),'native-gate-record.json');
    assert.equal(actual.schema,'goldendb-production-check-v1');
    assert.equal(actual.exportStatus,'不可采购草稿');
    const snapshot=await layout();
    await upload(baseline,actual);
    await upload(candidate,actual);
    await waitStatus('范围待核对');
    assert.match(await report.textContent(),/两份记录的设计ID/);
    assert.deepEqual(await layout(),snapshot);
    assert.equal((await download(save,'native-scope-unbound.json')).inventory.hosts.net,null);
  });
  await check('compares rows and RTT independently and safely archives only the diagnosis',async()=>{
    const snapshot=await layout();
    await upload(baseline,current);
    await upload(candidate,changed);
    await waitStatus('已对照，待独立复核');
    assert.match(await report.textContent(),/规划台数 6 → 6，DN Group 1 → 1，组件 11 → 11/);
    assert.match(await report.textContent(),/T1 \/ orders · 需更新证据/);
    assert.match(await report.textContent(),/L2 · 可作为复核参考/);
    const exported=await download(save,'evidence-diff.json');
    assert.equal(exported.exportStatus,'不可采购草稿');
    assert.equal(exported.baseline.designId,'D2-SYNTHETIC');
    assert.deepEqual([exported.canDeploy,exported.productionApproved,exported.canReuseAutomatically],[false,false,false]);
    assert(!('material' in exported)&&!('context' in exported));
    assert.deepEqual(await layout(),snapshot);
    await panel.screenshot({path:path.join(out,'expansion-evidence-desktop.png')});
  });
  await check('duplicate keys or oversized replacement withdraw the old result and export',async()=>{
    await upload(candidate,Buffer.from('{"schema":"old","schema":"new"}'));
    await waitStatus('重复键');
    assert.equal(await report.textContent(),'');
    assert.equal(await save.isDisabled(),true);
    const bytes=Buffer.alloc(8*1024*1024+1,32);
    await upload(candidate,bytes);
    await waitStatus('超过 8 MiB');
    assert.equal(await save.isDisabled(),true);
  });
  await check('mobile controls fit, clear and global reset withdraw both local file selections',async()=>{
    await page.setViewportSize({width:390,height:844});
    await upload(candidate,changed);
    await waitStatus('已对照，待独立复核');
    const widths=await panel.evaluate(node=>({scroll:node.scrollWidth,client:node.clientWidth}));
    assert(widths.scroll<=widths.client+1,JSON.stringify(widths));
    await panel.screenshot({path:path.join(out,'expansion-evidence-mobile.png')});
    await panel.locator('#expansionEvidenceClear').click();
    assert.equal(await baseline.inputValue(),'');
    assert.equal(await candidate.inputValue(),'');
    assert.equal(await save.isDisabled(),true);
    await upload(baseline,current);
    await upload(candidate,changed);
    await waitStatus('已对照，待独立复核');
    await page.locator('#resetBtn').click();
    await waitStatus('请选择两份门禁检查记录');
    assert.equal(await baseline.inputValue(),'');
    assert.equal(await candidate.inputValue(),'');
    assert.equal(await report.textContent(),'');
    assert.equal(await save.isDisabled(),true);
  });
}finally{
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.equal(results.length,4);
assert(results.every(r=>r.pass));
assert.deepEqual(errors,[]);
