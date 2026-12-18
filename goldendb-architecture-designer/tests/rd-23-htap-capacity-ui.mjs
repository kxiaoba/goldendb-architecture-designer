import assert from 'node:assert/strict';
import {readFile, mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const source=fileURLToPath(new URL('../',import.meta.url));
const release=path.resolve(process.env.GOLDENDB_RELEASE_DIR||source);
const output=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||path.join(source,'test-artifacts/rd-23-ui'));
const fixture=path.join(output,'synthetic');
await mkdir(fixture,{recursive:true});
execFileSync(process.execPath,[path.join(source,'tests','rd-23-htap-capacity.cjs')],{
 env:{...process.env,GOLDENDB_RUNTIME_ROOT:release,REMEDIATION_TEST_OUTPUT:fixture},stdio:'inherit'});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,offline:true,viewport:{width:1440,height:900}});
const errs=[];
page.on('pageerror',e=>errs.push(e.message));
const el=id=>page.locator('#'+id);
const fixturePath=n=>path.join(fixture,n);
async function download(id,name){
 const pending=page.waitForEvent('download',{timeout:12000});
 await el(id).click();
 const download=await pending;await download.saveAs(path.join(output,name));
 return JSON.parse(await readFile(path.join(output,name),'utf8'));
}
try{
 await page.addInitScript(()=>{
  const Orig=Date, fixed=Orig.parse('2026-12-01T12:00:00Z');
  window.Date=class extends Orig {constructor(...args){super(...(args.length?args:[fixed]));}static now(){return fixed;}};
 });
 await page.goto(pathToFileURL(path.join(release,'index.html')).href);
 await page.waitForURL('**/wizard.html');
 await page.locator('a[href="./storage-specialty.html"]').click();
 assert(await el('htapCapacityPanel').isHidden());
 await el('specialSolution').selectOption('v6-vengine-htap');await el('specialFault').selectOption('site');
 await el('specialMaterial').locator('summary').click();
 await el('specialPlanFile').setInputFiles(fixturePath('d1-plan.json'));
 await el('htapCapacityPanel').locator('summary').click();
 await el('htapCapacityPlan').setInputFiles(fixturePath('capacity-plan.json'));
 await el('htapCapacityFreeze').waitFor({state:'visible'});
 const frozen=await download('htapCapacityFreeze','downloaded-capacity-freeze.json');assert.equal(frozen.canDeploy,false);
 assert(await el('htapCapacityRun').isDisabled());
 await el('specialEvidenceFile').setInputFiles(fixturePath('d1-index.json'));
 const index=JSON.parse(await readFile(fixturePath('d1-index.json'),'utf8'));
 await el('specialOriginalFiles').setInputFiles([...Object.values(index.references),...index.cases.map(x=>x.fileName)].map(fixturePath));
 await el('specialCheck').click();
 await page.waitForFunction(()=>document.getElementById('specialReviewStatus').textContent.includes('待专项独立复核'));
 const obs=JSON.parse(await readFile(fixturePath('capacity-observation.json'),'utf8'));
 await el('htapCapacityEvidence').setInputFiles(fixturePath('capacity-observation.json'));
 await el('htapCapacitySources').setInputFiles(Object.values(obs.rows).map(x=>fixturePath(x.sourceFile)));
 await el('htapCapacityRun').click();
 await page.waitForFunction(()=>document.getElementById('htapCapacityResult').textContent.includes('待独立复核'));
 const outcome=await download('htapCapacityReport','downloaded-resource-review.json');
 assert.equal(outcome.capacitySha256,frozen.sha256);assert.equal(outcome.canDeploy,false);
 assert(outcome.resources.every(x=>x.margin===0));
 await page.setViewportSize({width:390,height:844});
 for(const id of ['specialReviewPane','htapCapacityPanel']){
  assert(await el(id).evaluate(e=>e.scrollWidth-e.clientWidth<=1),id+' overflow');
 }
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
 await el('specialBuild').fill('revised');
 assert(await el('htapCapacityPanel').isHidden());assert(await el('htapCapacityReport').isDisabled());
 assert.deepEqual(errs,[]);
} finally {await browser.close();}
