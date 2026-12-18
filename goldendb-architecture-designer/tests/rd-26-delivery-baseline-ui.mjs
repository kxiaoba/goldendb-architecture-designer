import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const delivery=require('../project-delivery'),zip=require('../project-delivery-zip');
const project=fileURLToPath(new URL('../',import.meta.url)),release=path.resolve(process.env.GOLDENDB_RELEASE_DIR||project);
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||path.join(project,'test-artifacts/rd-26'));
const fixture=path.join(out,'synthetic');
await fs.mkdir(fixture,{recursive:true});
execFileSync(process.execPath,['tests/rd-21-frozen-delivery.cjs'],{cwd:project,stdio:'inherit',env:{...process.env,REMEDIATION_TEST_OUTPUT:fixture}});
const input=path.join(fixture,'synthetic-project.zip');
const bytes=new Uint8Array(await fs.readFile(input));
const frozen=await delivery.inspect(bytes,{now:'2026-12-01T10:00:00.000Z'});
const manifest=JSON.parse(new TextDecoder().decode(zip.read(bytes).get('manifest.json')));
const base={schema:delivery.BASELINE,purpose:'current',approvedOrder:manifest.changeId,packageChangeId:manifest.changeId,
 freezeSha256:manifest.freezeSha256,manifestSha256:frozen.manifestSha256};
const rb={...base,purpose:'rollback',approvedOrder:'INDEPENDENT-SYNTHETIC-ROLLBACK'};
const browser=await chromium.launch({channel:'chrome',headless:true}), errors=[],results=[];
const page=await browser.newPage({acceptDownloads:true,offline:true,viewport:{width:1440,height:900}});
await page.addInitScript(()=>{
 const Real=Date;
 window.rd26Now=Real.parse('2026-12-01T10:00:00.000Z');
 window.Date=class extends Real {constructor(...args){super(...(args.length?args:[window.rd26Now]));}static now(){return window.rd26Now;}};
});
page.on('pageerror',e=>errors.push(e.message));
const x=id=>page.locator('#'+id),purpose=x('deliveryReviewPurpose'),baseline=x('deliveryReviewBaseline'),
 check=x('checkFrozenDelivery'),form=x('deliveryReviewTemplate');
const status=needle=>page.waitForFunction(s=>document.getElementById('deliveryReviewStatus').textContent.includes(s),needle);
async function step(name,fn){await fn();results.push({name,pass:true});}
async function template(name){
 const expecting=page.waitForEvent('download',{timeout:10000});await form.click();
 const result=await expecting,dest=path.join(out,name+'.json');await result.saveAs(dest);
 return JSON.parse(await fs.readFile(dest,'utf8'));
}
try{
 await page.goto(pathToFileURL(path.join(release,'index.html')).href+'?view=expert');
 await x('frozenDeliveryReadOnly').locator(':scope > summary').click();
 await x('deliveryReviewFile').setInputFiles(input);
 await step('history remains usable without an approval or template',async()=>{
  assert(await form.isDisabled());assert(await baseline.isDisabled());
  await check.click();await status('历史只读：文件完整');
 });
 await step('current template is blank even with project loaded',async()=>{
  await purpose.selectOption('current');
  assert(await check.isDisabled());
  const t=await template('current-template');
  assert.deepEqual(t,delivery.baselineTemplate('current'));
  assert.equal(await baseline.inputValue(),'');
  await baseline.fill(JSON.stringify(t));await check.click();await status('基线不匹配');
 });
 await step('current independent baseline can match, without production authorization',async()=>{
  await baseline.fill(JSON.stringify(base));await check.click();await status('当前工单基线匹配，待独立签审');
  assert.match(await x('deliveryReviewStatus').innerText(),/不放行生产/);
  assert.deepEqual(await template('current-after-review'),delivery.baselineTemplate('current'));
  assert.deepEqual(JSON.parse(await baseline.inputValue()),base);
 });
 await step('wrong digest and same-ticket rollback are rejected',async()=>{
  await baseline.fill(JSON.stringify({...base,manifestSha256:'a'.repeat(64)}));await check.click();await status('基线不匹配');
  await purpose.selectOption('rollback');
  assert.deepEqual(await template('rollback-template'),delivery.baselineTemplate('rollback'));
  await baseline.fill(JSON.stringify({...rb,approvedOrder:base.approvedOrder}));await check.click();await status('基线不匹配');
 });
 await step('eligible rollback matches and expiry demotes the same unchanged bytes',async()=>{
  await baseline.fill(JSON.stringify(rb));await check.click();await status('回退工单基线匹配，待独立签审');
  await page.evaluate(()=>{window.rd26Now=Date.parse('2027-01-13T10:00:00.000Z');});
  await check.click();await status('材料待补或过期');
  assert.equal(await x('implementationCriteria').inputValue(),'');
  assert.equal(await page.evaluate(()=>Boolean(latestDesignData)),false);
 });
 await step('390px remains within page and history revokes prior result',async()=>{
  await page.setViewportSize({width:390,height:844});await purpose.selectOption('history');
  assert(await form.isDisabled());assert.equal(await x('deliveryReviewStatus').textContent(),'');
  assert(await x('frozenDeliveryReadOnly').evaluate(el=>el.scrollWidth-el.clientWidth<=1));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
 });
 assert.deepEqual(errors,[]);
}finally{
 await browser.close();
 await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
}
console.log(results.length+' real offline Chrome case groups passed');
