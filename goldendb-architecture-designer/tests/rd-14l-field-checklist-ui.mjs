import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import fixture from './rd-14j-change-evidence-fixture.cjs';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14l');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000}});
const errors=[],results=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(11000);
const original=page.locator('#baselineContractFile'),pane=page.locator('#expansionChangeEvidencePanel');
const env=pane.locator('#expansionChangeEnvironment'),guide=pane.locator('#expansionFieldChecklist');
const packetInput=page.locator('#incrementalDeliveryFile');
let firstCandidate;
const status=()=>page.evaluate(()=>JSON.stringify([latestDesignData,gtmPlanningContexts]));
async function upload(name,bytes){
  await original.setInputFiles({name,mimeType:'application/json',buffer:bytes});
  await page.waitForFunction(name=>latestBaselineContractReport?.fileName===name,name);
}
async function download(button,file,pattern){
  const promise=page.waitForEvent('download');await button.click();
  const item=await promise;assert.match(item.suggestedFilename(),pattern);
  assert.equal(await item.failure(),null);
  await item.saveAs(path.join(out,file));return fs.readFile(path.join(out,file),'utf8');
}
async function makePacket(filename){
  await page.locator('#runIncrementalPlacementBtn').click();
  return JSON.parse(await download(page.locator('#incrementalDeliverySave'),filename,/^不可采购草稿/));
}
async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(error){console.error(name,error);results.push({name,pass:false,error:error.stack});}
}

try{
  await page.goto(new URL('../index.html',import.meta.url).href+'?view=expert');
  await page.locator('.baseline-contract-panel > summary').click();
  const before=await status(),dedicated=fixture.encode(fixture.complete());
  await check('guide requires a replayed candidate and environment, independent of evidence uploads',async()=>{
    await upload('ordinary-original.json',dedicated);
    assert.equal(await pane.isVisible(),false);
    const p=await makePacket('ordinary-packet.json');
    firstCandidate=p.candidateSha256;
    await pane.locator(':scope > summary').click();
    assert.equal(await guide.isDisabled(),true);
    await env.fill('bad space');
    assert.equal(await guide.isDisabled(),true);
    await env.fill(fixture.ENV);
    const file=await download(guide,'ordinary-field-guide.md',/现场验收取证清单\.md$/);
    const template=JSON.parse(await download(pane.locator('#expansionChangeTemplate'),'ordinary-template.json',/证据清单模板/));
    assert.equal(template.entries.length,6);
    assert(file.includes(p.original.sha256)&&file.includes(p.candidateSha256));
    assert.match(file,/本候选要求 6 项/);
    for(const row of template.entries)assert(file.includes('（'+row.id+'）'));
    assert.equal(await pane.locator('#expansionHandoffSave').isDisabled(),true);
    assert.deepEqual(await status(),before);
    await pane.screenshot({path:path.join(out,'desktop.png')});
  });

  await check('a downloaded packet rereads after replacement and still generates its own guide',async()=>{
    await upload('same-bytes-renamed.json',dedicated);
    assert.equal(await guide.isDisabled(),true);
    await packetInput.setInputFiles(path.join(out,'ordinary-packet.json'));
    await page.waitForFunction(()=>document.getElementById('incrementalDeliveryStatus').textContent.includes('原件摘要和候选复算一致'));
    await pane.locator(':scope > summary').click();
    await env.fill(fixture.ENV);
    const file=await download(guide,'reread-field-guide.md',/现场验收取证清单\.md$/);
    assert.equal(file,await fs.readFile(path.join(out,'ordinary-field-guide.md'),'utf8'));
  });

  await check('shared guide uses its own digest and portable collection section on mobile',async()=>{
    await upload('shared-original.json',fixture.encode(fixture.forSharedGtm()));
    assert.equal(await guide.isDisabled(),true);
    const p=await makePacket('shared-packet.json');
    await pane.locator(':scope > summary').click();
    await env.fill('ENV-SHARED');
    assert.notEqual(p.candidateSha256,firstCandidate);
    const file=await download(guide,'shared-field-guide.md',/现场验收取证清单\.md$/);
    assert(file.includes(p.candidateSha256));
    assert(!file.includes(firstCandidate));
    assert.match(file,/本候选要求 7 项/);
    assert.match(file,/（shared-gtm）[\s\S]*租户 `T1`、`T2`、`T3`/);
    await page.setViewportSize({width:390,height:844});
    assert(await pane.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await pane.screenshot({path:path.join(out,'mobile.png')});
    assert.deepEqual(await status(),before);
    await page.locator('#resetBtn').click();
    assert.equal(await pane.isVisible(),false);
    assert.equal(await guide.isDisabled(),true);
  });
}finally{
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
}
console.log(JSON.stringify({passed:results.filter(r=>r.pass).length,total:results.length,errors}));
assert.equal(results.length,3);
assert(results.every(r=>r.pass));
assert.deepEqual(errors,[]);
