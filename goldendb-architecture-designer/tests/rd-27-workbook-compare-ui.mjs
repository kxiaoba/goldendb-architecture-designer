import checkPlacementPanel from '../docs/independent-review-20261212/placement-scenario.cjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const project=fileURLToPath(new URL('../',import.meta.url)), runtime=process.env.GOLDENDB_RELEASE_DIR||project;
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||path.join(project,'test-artifacts/rd-27'));
const fixture=path.join(out,'synthetic');await fs.mkdir(fixture,{recursive:true});
execFileSync(process.execPath,['tests/rd-21-frozen-delivery.cjs'],{cwd:project,env:{...process.env,REMEDIATION_TEST_OUTPUT:fixture}});
const browser=await chromium.launch({channel:'chrome',headless:true}),errors=[];
const page=await browser.newPage({offline:true,viewport:{width:1440,height:900}});
const loc=id=>page.locator('#'+id), file=loc('deliveryReviewWorkbook'),check=loc('checkFrozenDelivery');
const message=(needle,id='deliveryReviewWorkbookStatus')=>page.waitForFunction(([id,needle])=>document.getElementById(id).textContent.includes(needle),[id,needle]);
await page.addInitScript(()=>{
 const Real=Date;
 window.Date=class extends Real {constructor(...a){super(...(a.length?a:['2026-12-01T13:00:00.000Z']));}static now(){return Real.parse('2026-12-01T13:00:00.000Z');}};
});
page.on('pageerror',e=>errors.push(e.message));
try{
 await page.goto(pathToFileURL(path.join(runtime,'index.html')).href+'?view=expert');
 await loc('frozenDeliveryReadOnly').locator(':scope > summary').click();
 await loc('deliveryReviewWorkbookPanel').locator('summary').click();
 assert(await file.isDisabled());
 await loc('deliveryReviewFile').setInputFiles(path.join(fixture,'synthetic-project.zip'));
 assert(await file.isDisabled());await check.click();
 await message('历史只读','deliveryReviewStatus');
 assert(await file.isEnabled());
 const initial=await loc('deliveryReviewStatus').textContent();
 const full=await fs.readFile(path.join(fixture,'synthetic-full.xlsx'));
 const upload=async(buffer,name)=>file.setInputFiles({buffer,name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
 await upload(full,'renamed-full.xlsx');await message('完整工作簿副本');
 await file.setInputFiles(path.join(fixture,'synthetic-concise.xlsx'));await message('精简工作簿副本');
 const edited=Buffer.from(full);edited[0]^=1;
 await upload(edited,'not-the-original.xlsx');await message('不能替代冻结包');
 assert.equal(await loc('deliveryReviewStatus').textContent(),initial);
 await page.setViewportSize({width:390,height:844});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
 await loc('deliveryReviewPurpose').selectOption('current');
 assert(await file.isDisabled());assert.equal(await loc('deliveryReviewWorkbookStatus').textContent(),'');
 assert.equal(await loc('implementationCriteria').inputValue(),'');
 for(const width of [390,875,1440]){
  await page.setViewportSize({width,height:920});
  await page.goto(pathToFileURL(path.join(runtime,'index.html')).href+'?inputs=all');
  await loc('frozenDeliveryReadOnly').locator(':scope > summary').click();
  const review=await page.evaluate(checkPlacementPanel);
  assert.equal(review.overflow,0);
  await fs.writeFile(path.join(out,'placement-'+width+'.json'),JSON.stringify(review,null,2));
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
console.log('PASS verified ZIP gate, both Excel roles, renamed bytes, changed bytes, 390px and revocation');
