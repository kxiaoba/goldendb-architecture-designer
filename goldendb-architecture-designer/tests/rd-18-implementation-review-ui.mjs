import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const release=path.resolve(process.env.GOLDENDB_RELEASE_DIR||fileURLToPath(new URL('../',import.meta.url)));
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-18');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,offline:true,viewport:{width:1440,height:900}});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
const field=id=>page.locator('#'+id);
async function download(id,name){
 const pending=page.waitForEvent('download',{timeout:12000});await field(id).click();
 const d=await pending;await d.saveAs(path.join(out,name));return JSON.parse(await fs.readFile(path.join(out,name),'utf8'));
}
try{
 await page.goto(pathToFileURL(path.join(release,'index.html')).href);
 await page.waitForURL('**/wizard.html');
 await page.getByRole('link',{name:'打开专家规划'}).click();
 await field('implementationReview').locator('summary').click();
 assert(await field('freezeImplementation').isDisabled());
 await page.evaluate(()=>{
  for(const [id,value] of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.2.1-test',
   deploymentMode:'local2az',onlineSizingBasis:'converted',sqlPerTxn:20,sqlPerTxnSource:'Synthetic test only'}))document.getElementById(id).value=value;
  render();
 });
 await field('implementationScope').selectOption('replacement');
 await field('loadImplementationCriteria').click();
 const criteria=JSON.parse(await field('implementationCriteria').inputValue());
 Object.assign(criteria,{changeId:'SYNTHETIC-CHANGE',approvalRecord:'SYNTHETIC-APPROVAL',approvalSha256:'0'.repeat(64),requireSameCenterDnRebuild:true});
 Object.assign(criteria.pilot,{deployment:'physical-v6-rowstore',buildSupportRef:'synthetic fixture',buildSupportSha256:'1'.repeat(64)});
 for(const [i,t] of criteria.loadTargets.entries())Object.assign(t,{probeId:'business',intervalSeconds:30,
  startAt:'2026-12-01T07:0'+i+':00Z',endAt:'2026-12-01T07:0'+(i+1)+':00Z',
  minGoodPerSecond:33,maxErrorsPermille:10,maxP99Ms:200});
 for(const target of criteria.targets){target.rpoTargetSeconds=0;target.rtoTargetSeconds=120;Object.assign(target.method,{probeId:'fixture-app',intervalSeconds:30,steadyWindows:2,minRequests:30,minGoodPerSecond:1,maxP99Ms:400,maxErrorsPermille:10,confirmationWindowSeconds:300});}
 await field('implementationCriteria').fill(JSON.stringify(criteria));
 assert(await field('freezeImplementation').isEnabled());
 const freeze=await download('freezeImplementation','freeze.json');
 assert.equal(freeze.schema,'goldendb-implementation-freeze-v3');
 const inventory=await download('saveImplementationPreflight','preflight.json');
 assert.equal(inventory.freezeSha256,freeze.sha256);
 const runs=await download('saveRecoveryTemplate','sample-recovery.json');
 assert.equal(runs.fieldLoad.freezeSha256,freeze.sha256);
 assert.equal(runs.capacityTrace.freezeSha256,freeze.sha256);
 assert.equal(runs.capacityTrace.percentileMethod,'nearest-rank-success-ms-v1');
 assert.deepEqual(runs.fieldLoad.workloads.map(w=>w.mode),['normal','peak-batch']);
 assert(runs.scenarios.some(x=>x.scenarioId==='rollback-after-write'));
 assert(runs.scenarios.every(s=>s.schema==='goldendb-business-recovery-v1'));
 await field('includeTransactionRegisters').check();
 const extended=await download('saveRecoveryTemplate','sample-recovery-with-registers.json');
 assert(extended.scenarios.every(s=>s.schema==='goldendb-business-recovery-v2'&&s.freezeSha256===freeze.sha256&&
   s.applicationRegister.count===null&&s.applicationRegister.rows.length===0&&s.participantRegister.rows.length===0));
 await field('includeTransactionRegisters').uncheck();
 await field('includePostingRegister').check();
 const postings=await download('saveRecoveryTemplate','sample-recovery-with-postings.json');
 assert(postings.scenarios.every(s=>s.schema==='goldendb-business-recovery-v3'&&s.postingRegister.rows.length===0&&s.participantRegister&&s.applicationRegister));
 await field('includePostingRegister').uncheck();
 assert.match(freeze.sha256,/^[a-f0-9]{64}$/);
 assert.equal(freeze.canDeploy,false);
 assert.equal(freeze.payload.topology,'local2az');
 assert(freeze.payload.hosts.length>0);
 assert(freeze.payload.components.every(v=>freeze.payload.hosts.some(h=>h.id===v.hostId&&h.zone===v.zone)));
 const manifest=await download('saveEvidenceTemplate','template.json');
 assert.equal(manifest.freezeSha256,freeze.sha256);
 assert.equal(freeze.payload.criteria.approvalRecord,'SYNTHETIC-APPROVAL');
 assert(!manifest.measurements.some(v=>Object.hasOwn(v,'rtoTargetSeconds')));
 assert(manifest.measurements.some(v=>v.id==='rollback-after-write'));
 await field('buildFrozenDelivery').click();
 const packageLink=field('downloadFrozenDelivery');
 await packageLink.waitFor({state:'visible',timeout:30000});
 const waitingZip=page.waitForEvent('download',{timeout:15000});
 await packageLink.click();
 const savedZip=await waitingZip, projectZip=path.join(out,'same-freeze-draft.zip');
 await savedZip.saveAs(projectZip);
 const zipBytes=await fs.readFile(projectZip);
 assert(zipBytes.length>0);
 const fresh=await browser.newPage({offline:true,viewport:{width:390,height:844}});
 try {
  await fresh.goto(pathToFileURL(path.join(release,'index.html')).href+'?view=expert');
  await fresh.locator('#frozenDeliveryReadOnly > summary').click();
  await fresh.locator('#deliveryReviewFile').setInputFiles(projectZip);
  await fresh.locator('#checkFrozenDelivery').click();
  await fresh.waitForFunction(()=>document.getElementById('deliveryReviewStatus').textContent.includes('历史只读：文件完整'));
  assert.match(await fresh.locator('#deliveryReviewDetails').textContent(),new RegExp(freeze.sha256));
  assert(await fresh.locator('#implementationCriteria').inputValue()==='');
  assert(await fresh.locator('#frozenDeliveryReadOnly').evaluate(el=>el.scrollWidth-el.clientWidth<=1));
 } finally { await fresh.close(); }
 await field('implementationEvidenceIndex').setInputFiles(path.join(out,'template.json'));
 await field('checkImplementation').click();
 await field('saveImplementationAssessment').waitFor({state:'visible'});
 await page.waitForFunction(()=>!document.getElementById('saveImplementationAssessment').disabled);
 const assessment=await download('saveImplementationAssessment','assessment.json');
 assert.equal(assessment.canDeploy,false);
 assert.notEqual(assessment.status,'资料齐备，待独立签审');
 await page.setViewportSize({width:390,height:844});
 const width=await field('implementationReview').evaluate(el=>el.scrollWidth-el.clientWidth);
 assert(width<=1,'implementation review pane must not overflow');
 await page.evaluate(()=>render());
 assert(await field('saveImplementationAssessment').isDisabled());
 assert(await field('implementationEvidenceIndex').isDisabled());
 assert.deepEqual(errors,[]);
 console.log('PASS unpacked offline freeze, real downloads, import, 390px panel and invalidation');
}finally{await browser.close();}
