import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import fixture from './rd-14j-change-evidence-fixture.cjs';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const {NOW,ENV,complete,encode,fill}=fixture;
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14j');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000}});
page.setDefaultTimeout(12000);
await page.clock.setFixedTime(new Date(NOW));
const errors=[],results=[];
page.on('pageerror',e=>errors.push(e.message));
const field=page.locator('#baselineContractFile');
const pane=page.locator('#expansionChangeEvidencePanel');
const env=pane.locator('#expansionChangeEnvironment'),template=pane.locator('#expansionChangeTemplate');
const manifest=pane.locator('#expansionChangeManifest'),originals=pane.locator('#expansionChangeOriginals');
const run=pane.locator('#expansionChangeRun'),save=pane.locator('#expansionChangeSave');
const status=pane.locator('#expansionChangeStatus'),review=pane.locator('#expansionChangeResult');
const original=encode(complete());
const upload=(loc,name,buffer)=>loc.setInputFiles({name,mimeType:'application/json',buffer});
const waitStatus=msg=>page.waitForFunction(msg=>document.getElementById('expansionChangeStatus').textContent.includes(msg),msg);
const waitFile=name=>page.waitForFunction(name=>latestBaselineContractReport?.fileName===name,name);
const model=()=>page.evaluate(()=>({design:JSON.stringify(getProductionContext(latestDesignData)),gtm:JSON.stringify(gtmPlanningContexts)}));
let pair;
async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(error){console.error(name,error);results.push({name,pass:false,error:error.stack});}
}
async function download(locator,name,filenamePattern){
  const wait=page.waitForEvent('download');await locator.click();
  const download=await wait;assert.match(download.suggestedFilename(),filenamePattern);
  const dest=path.join(out,name);await download.saveAs(dest);
  return JSON.parse(await fs.readFile(dest,'utf8'));
}
async function readOriginals(files){
  await originals.setInputFiles(files.map(f=>({name:'renamed-'+f.id+'.txt',mimeType:'text/plain',buffer:f.body})));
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
  const before=await model();

  await check('evidence intake only opens after a checked packet; template is scoped and bound',async()=>{
    assert.equal(await pane.isVisible(),false);
    await upload(field,'constraint.json',original);
    await waitFile('constraint.json');
    assert.equal(await pane.isVisible(),false);
    await page.locator('#runIncrementalPlacementBtn').click();
    const packet=await download(page.locator('#incrementalDeliverySave'),'delivery-packet.json',/^不可采购草稿/);
    assert.equal(await pane.isVisible(),true);
    await pane.locator(':scope > summary').click();
    assert.equal(await template.isDisabled(),true);
    await env.fill(ENV);
    const data=await download(template,'manifest-template.json',/证据清单模板/);
    assert.equal(data.binding.originalSha256,packet.original.sha256);
    assert.equal(data.binding.candidateSha256,packet.candidateSha256);
    assert.equal(data.binding.targetVersion,'TEST-BUILD-001');
    assert.equal(data.binding.environmentId,ENV);
    assert.equal(data.entries.length,6);
    assert.equal(data.entries.find(x=>x.id==='r8-tables').scope.instanceIds.length,6);
    pair=fill(data);
    await fs.writeFile(path.join(out,'manifest-filled.json'),encode(pair.manifest));
    assert.deepEqual(await model(),before);
  });

  await check('matched originals, scopes, and window return a non-approval diagnostic',async()=>{
    await upload(manifest,'filled.json',encode(pair.manifest));
    await readOriginals(pair.files);
    await run.click();
    await waitStatus('资料匹配，待独立核验');
    assert.match(await review.textContent(),/原件匹配 6 \/ 6/);
    assert.match(await review.textContent(),/可用 75 分钟，较长演练耗时 75 分钟/);
    const r=await download(save,'evidence-review.json',/^不可采购草稿/);
    assert.equal(r.originals.matched,6);
    assert.equal(r.canDeploy,false);
    assert.equal(r.productionStatus,'未评估');
    assert.equal(r.authenticated,false);
    await pane.screenshot({path:path.join(out,'desktop.png')});
    await page.setViewportSize({width:390,height:844});
    assert(await pane.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    await pane.screenshot({path:path.join(out,'mobile.png')});
    assert.deepEqual(await model(),before);
  });

  await check('changed originals and a wrong target environment revoke the prior view',async()=>{
    await readOriginals(pair.files.slice(1));
    assert.equal(await save.isDisabled(),true);
    assert.equal(await review.textContent(),'');
    await run.click();
    await waitStatus('待补材料');
    assert.match(await review.textContent(),/原件匹配 5 \/ 6/);
    await env.fill('ENV-OTHER');
    assert.equal(await save.isDisabled(),true);
    await run.click();
    await waitStatus('阻断');
    assert.match(await review.textContent(),/登记环境不一致/);
    assert(!/6 \/ 6/.test(await review.textContent()));
    await env.fill(ENV);
    await readOriginals(pair.files);
  });

  await check('changing the package during a pending review cannot restore stale material or downloads',async()=>{
    await page.evaluate(()=>{
      const api=GoldenDBExpansionChangeEvidence,native=api.evaluate;
      let release;
      const pending=new Promise(done=>release=done);
      window.releaseEvidence=release;
      api.evaluate=async(...args)=>{
        window.evidenceEntered=true;
        await pending;
        api.evaluate=native;
        let r;
        try{r=await native(...args);return r;}finally{window.evidenceFinished=true;}
      };
    });
    await run.click();
    await page.waitForFunction(()=>window.evidenceEntered===true);
    await upload(field,'replacement.json',original);
    await waitFile('replacement.json');
    await page.evaluate(()=>releaseEvidence());
    await page.waitForFunction(()=>window.evidenceFinished===true);
    assert.equal(await pane.isVisible(),false);
    assert.equal(await save.isDisabled(),true);
    assert.equal(await manifest.inputValue(),'');
    assert.equal(await originals.inputValue(),'');
    await page.locator('#resetBtn').click();
    assert.equal(await env.inputValue(),'');
    assert.equal(await review.textContent(),'');
  });
}finally{
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
}
console.log(JSON.stringify({passed:results.filter(r=>r.pass).length,total:results.length,errors}));
assert.equal(results.length,4);
assert(results.every(r=>r.pass));
assert.deepEqual(errors,[]);
