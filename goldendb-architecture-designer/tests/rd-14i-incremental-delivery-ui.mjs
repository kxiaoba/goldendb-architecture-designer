import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import fixture from './rd-14h-trial-fixture.cjs';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14i');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000}});
page.setDefaultTimeout(12000);
const results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const file=page.locator('#baselineContractFile');
const panel=page.locator('#incrementalDeliveryPanel');
const packField=panel.locator('#incrementalDeliveryFile');
const status=panel.locator('#incrementalDeliveryStatus');
const report=panel.locator('#incrementalDeliveryResult');
const save=panel.locator('#incrementalDeliverySave');
const w=panel.locator('#incrementalWindowPanel');
const encode=o=>Buffer.from(JSON.stringify(o));
const original=encode(fixture.complete());
const model=()=>page.evaluate(()=>({design:JSON.stringify(getProductionContext(latestDesignData)),gtm:JSON.stringify(gtmPlanningContexts)}));
const upload=(locator,name,buffer)=>locator.setInputFiles({name,mimeType:'application/json',buffer});
const waitFile=name=>page.waitForFunction(name=>latestBaselineContractReport?.fileName===name,name);
const waitStatus=msg=>page.waitForFunction(msg=>document.getElementById('incrementalDeliveryStatus').textContent.includes(msg),msg);
const draft='draft-review.json';
let payload,before;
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
  before=await model();

  await check('actual download includes original byte digest, candidate and complete difference',async()=>{
    await upload(file,'constraint.json',original);
    await waitFile('constraint.json');
    assert.equal(await panel.isVisible(),true);
    assert.equal(await save.isDisabled(),true);
    await page.locator('#runIncrementalPlacementBtn').click();
    const downloading=page.waitForEvent('download');
    await save.click();
    const item=await downloading;
    assert.match(item.suggestedFilename(),/^不可采购草稿/);
    await item.saveAs(path.join(out,draft));
    await fs.writeFile(path.join(out,'original-constraint.json'),original);
    payload=JSON.parse(await fs.readFile(path.join(out,draft),'utf8'));
    assert.equal(payload.schema,'goldendb-incremental-delivery-v1');
    assert.equal(payload.original.sha256,createHash('sha256').update(original).digest('hex'));
    assert.equal(payload.canDeploy,false);
    assert.equal(payload.difference.instances.length,56);
    assert.equal(payload.difference.instances.filter(v=>v.disposition==='new-trial').length,18);
    assert.deepEqual(await model(),before);
    await waitStatus('已生成扩容评审包');
    await panel.screenshot({path:path.join(out,'desktop.png')});
  });

  await check('renamed original and actual downloaded package replay without clicking trial again',async()=>{
    await upload(file,'renamed.json',original);
    await waitFile('renamed.json');
    assert.equal(await save.isDisabled(),true);
    await packField.setInputFiles(path.join(out,draft));
    await waitStatus('原件摘要和候选复算一致');
    assert.match(await report.textContent(),/主机 60 → 60，实例 38 → 56/);
    assert.match(await report.textContent(),/按首次目标业务写入判断回退路径/);
    await page.setViewportSize({width:390,height:844});
    assert(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    await panel.screenshot({path:path.join(out,'mobile.png')});
    assert.deepEqual(await model(),before);
  });

  await check('calendar and rollback duration maths never approve a change',async()=>{
    await w.locator(':scope > summary').click();
    assert.equal(await w.locator('.planning-field-guide').count(),0);
    await w.locator('#incrementalWindowStart').fill('2026-11-28T22:00+08:00');
    await w.locator('#incrementalWindowEnd').fill('2026-11-29T01:00+08:00');
    await w.locator('#incrementalWindowDecision').fill('2026-11-28T23:45+08:00');
    const minute=w.locator('#incrementalWindowMinutes'),message=w.locator('#incrementalWindowStatus');
    await minute.fill('76');
    assert.match(await message.textContent(),/75 分钟.*少于/);
    await minute.fill('75');
    assert.match(await message.textContent(),/75 分钟.*仍须核对审批/);
    await panel.screenshot({path:path.join(out,'mobile-window.png')});
    await w.locator('#incrementalWindowEnd').fill('2026-11-29T01:00');
    assert.match(await message.textContent(),/带时区/);
    assert.equal(await w.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
    assert.deepEqual(await model(),before);
  });

  await check('tampered package, reformatted original and a legacy draft withdraw the review',async()=>{
    const forged=structuredClone(payload);
    forged.canDeploy=true;
    await upload(packField,'forged.json',encode(forged));
    await waitStatus('与复算不一致');
    assert.equal(await report.textContent(),'');
    assert.equal(await w.isVisible(),false);
    await upload(file,'reformatted.json',Buffer.from(JSON.stringify(fixture.complete(),null,2)));
    await waitFile('reformatted.json');
    await packField.setInputFiles(path.join(out,draft));
    await waitStatus('原约束文件字节不匹配');
    await upload(packField,'old-diagnostic.json',Buffer.from('{"schema":"goldendb-incremental-placement-v1"}'));
    await waitStatus('这是试排诊断草稿');
    assert.equal(await w.isVisible(),false);
  });

  await check('a late review cannot overwrite a replaced original, and reset removes all file state',async()=>{
    await upload(file,'before-race.json',original);
    await waitFile('before-race.json');
    await page.evaluate(()=>{
      const api=GoldenDBIncrementalDelivery,verify=api.verify;
      let resolve;
      window.pendingPacketRead=new Promise(done=>resolve=done);
      api.verify=async(...args)=>{
        window.packetRaceEntered=true;
        await window.pendingPacketRead;
        api.verify=verify;
        let result;
        try{result=await verify(...args);return result;}
        finally{window.packetRaceSettled=true;}
      };
      window.releasePacketRead=resolve;
    });
    await packField.setInputFiles(path.join(out,draft));
    await waitStatus('正在核对');
    await page.waitForFunction(()=>window.packetRaceEntered===true);
    await upload(file,'after-race.json',original);
    await waitFile('after-race.json');
    await page.evaluate(()=>releasePacketRead());
    await page.waitForFunction(()=>window.packetRaceSettled===true);
    await waitStatus('可选择既有评审包');
    assert.equal(await report.textContent(),'');
    await page.locator('#resetBtn').click();
    assert.equal(await panel.isVisible(),false);
    assert.equal(await packField.inputValue(),'');
    assert.equal(await file.inputValue(),'');
    assert.equal(await save.isDisabled(),true);
  });
}finally{
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
}
console.log(JSON.stringify({passed:results.filter(r=>r.pass).length,total:results.length,errors}));
assert.equal(results.length,5);
assert(results.every(r=>r.pass));
assert.deepEqual(errors,[]);
