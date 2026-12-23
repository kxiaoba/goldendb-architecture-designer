// Run against an unpacked offline package with GOLDENDB_RELEASE_DIR.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const root=path.resolve(process.env.GOLDENDB_RELEASE_DIR||fileURLToPath(new URL('../',import.meta.url)));
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/design-workspace');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const results=[],errors=[];
async function exercise(width){
 const page=await browser.newPage({acceptDownloads:true,offline:true,viewport:{width,height:width===390?844:900}});
 page.setDefaultTimeout(12000);
 page.on('pageerror',e=>errors.push(e.message));
 const q=id=>page.locator('#'+id);
 async function pickFile(filename){
  const event=page.waitForEvent('filechooser');
  await q('wizardFile').click();
  const picker=await event;
  assert(!picker.isMultiple());
  await picker.setFiles(filename);
 }
 async function cancelReload(target=page){
  const dialog=target.waitForEvent('dialog',{timeout:6000});
  const loading=target.reload({timeout:4000}).catch(error=>error);
  const guard=await dialog;
  await guard.dismiss();
  assert.equal(guard.type(),'beforeunload');
  await loading; // Cancellation can reject navigation. Check the original page state afterwards.
 }
 const pro=page.frameLocator('#deskFrame iframe'),field=id=>pro.locator('#'+id);
 const fits=async doc=>assert(await doc.locator('html').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 const focus=async id=>assert.equal(await page.evaluate(()=>document.activeElement.id),id);
 const visibleCenter=async locator=>assert(await locator.evaluate(el=>{
  const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
  return el.contains(el.ownerDocument.elementFromPoint(x,y));
 }), 'Focused control must be unobscured');
 const step=name=>pro.locator('[data-step="'+name+'"]').click();
 try{
  await page.goto(pathToFileURL(path.join(root,'index.html')).href);
  await q('baseFields').waitFor();
  assert.deepEqual(await page.locator('#baseFields :is(input,select):visible').evaluateAll(nodes=>nodes.map(el=>el.id)),
    ['purpose','sceneSearch','failureScope','siteInventory']);
  const scene=q('sceneSearch'),options=q('sceneOptions').getByRole('option');
  const firstStamp=await q('projectStamp').innerText();
  await scene.click();assert.equal(await options.count(),9);await fits(page);
  await scene.press('ArrowUp');await visibleCenter(options.last());
  assert.equal(await scene.getAttribute('aria-activedescendant'),await options.last().getAttribute('id'));
  await scene.press('Escape');assert.equal(await scene.inputValue(),'待确认');
  for(const word of ['账务','登录','清算','保单','统一受理','信息公开','计费','工单']){
    await scene.fill(word);assert.equal(await options.count(),1);
    await visibleCenter(options.first());await fits(page);
  }
  await scene.fill('无匹配业务');await scene.press('Enter');assert.match(await q('sceneStatus').innerText(),/未找到/);
  await scene.press('Tab');await focus('failureScope');assert.equal(await scene.inputValue(),'待确认');
  assert.equal(await q('projectStamp').innerText(),firstStamp);assert.equal(await q('changeStatus').innerText(),'');
  await q('purpose').selectOption('replacement');await q('nextCheck').click();await focus('sceneSearch');
  await scene.fill('银行');await scene.press('ArrowDown');await scene.press('ArrowUp');await scene.press('Enter');
  assert.equal(await q('scene').inputValue(),'bankCore');assert.equal(await scene.inputValue(),'银行 · 核心');
  assert.equal(await scene.getAttribute('aria-expanded'),'false');
  assert(await q('customSites').isHidden());
  await q('failureScope').selectOption('city');await q('siteInventory').selectOption('custom');
  await q('nextCheck').click();await focus('localSiteCount');await visibleCenter(q('localSiteCount'));
  await q('localSiteCount').fill('2');await q('plannedSiteCount').fill('1');
  await q('siteMemo').fill('A、B 同城，C 拟建');await fits(page);
  await q('nextCheck').click();await focus('remoteSiteCount');await visibleCenter(q('remoteSiteCount'));
  assert(await q('useRecommendation').isHidden());await q('remoteSiteCount').fill('0');
  assert.match(await q('networkTitle').innerText(),/无法覆盖城市/);
  await q('targetFields').locator('summary').click();await q('rpoSeconds').fill('0');
  await q('remoteSiteCount').fill('1');assert.match(await q('networkReason').innerText(),/异步/);
  assert(await q('quickDiagram').isHidden());assert(await q('useRecommendation').isHidden());
  await q('rpoSeconds').fill('30');assert.equal(await q('quickSites').locator('[role="listitem"]').count(),3);
  await q('remoteSiteCount').fill('2');assert(await q('cityCountGroup').isVisible());
  assert(await q('quickDiagram').isHidden());await q('remoteCityCount').fill('1');
  assert(await q('drspPairGroup').isVisible());assert(await q('useRecommendation').isHidden());
  await q('drspPair').selectOption('yes');assert.equal(await q('quickSites').locator('[role="listitem"]').count(),4);
  await fits(page);await q('remoteSiteCount').fill('3');assert.equal(await q('drspPair').inputValue(),'');
  assert.equal(await q('remoteCityCount').inputValue(),'');await q('remoteCityCount').fill('2');
  assert.equal(await q('quickSites').locator('[role="listitem"]').count(),5);await fits(page);
  await q('remoteSiteCount').fill('1');assert(await q('cityCountGroup').isHidden());
  const transfer=page.waitForEvent('download');await q('saveProject').click();
  const customFile=path.join(out,'custom-'+width+'.json');await (await transfer).saveAs(customFile);
  const custom=JSON.parse(await fs.readFile(customFile,'utf8')).inputs;
  assert.deepEqual([custom.siteInventory,custom.localSiteCount,custom.remoteSiteCount,custom.plannedSiteCount],['custom',2,1,1]);
  await q('targetFields').locator('summary').click();
  for(const [id,v] of Object.entries({failureScope:'site',siteInventory:'metro'}))
    await q(id).selectOption(v);
  await q('siteInventory').selectOption('five');
  await q('targetFields').locator('summary').click();
  await q('topology').selectOption('threeSiteFiveDc');
  assert.match(await q('networkTitle').textContent(),/专项.*三地五中心/);
  assert.match(await q('networkSelection').textContent(),/备选 · 同城双中心/);
  assert.equal(await q('quickSites').locator('[role="listitem"]').count(),5);
  assert.match(await q('nextCheck').textContent(),/RPO/);
  await q('topology').selectOption('unknown');await q('siteInventory').selectOption('metro');
  await q('targetFields').locator('summary').click();
  assert(await q('customSites').isHidden());assert.equal(await q('siteMemo').inputValue(),'');
  assert(await q('handoffRetry').isHidden());assert.equal(await q('rpoSeconds').inputValue(),'');
  if(width===390){
   assert.match(await q('compactAdvice').innerText(),/同城双中心/);
   await q('jumpToAdvice').click();await focus('networkTitle');await visibleCenter(q('networkTitle'));
  }
  assert.equal(await q('topology').inputValue(),'unknown');
  await q('useRecommendation').click();
  await q('nextCheck').click();await focus('rpoSeconds');await visibleCenter(q('rpoSeconds'));
  await q('rpoSeconds').fill('0');await q('nextCheck').click();await focus('rtoSeconds');
  await q('rtoSeconds').fill('120');
  assert.equal(await q('quickSites').locator('[role="listitem"]').count(),2);
  for(const id of ['demandFields','advancedFields'])await q(id).locator(':scope > summary').click();
  await q('host').selectOption('custom');await q('diskCount').fill('-1');await q('host').selectOption('lab64');
  assert(await q('saveProject').isDisabled());assert(await q('retainedHostNote').isVisible());
  for(const trigger of [q('firstIssue'),q('issues').getByRole('link',{name:/数据盘块数/})]){
   await q('advancedFields').locator(':scope > summary').click();
   await trigger.click();await focus('diskCount');await visibleCenter(q('diskCount'));
  }
  await q('diskCount').fill('8');assert(await q('saveProject').isEnabled());
  await q('projectId').fill('T'.repeat(200));await q('proNav').click();await field('expertBrief').waitFor();
  await fits(page);await fits(pro);
  assert.equal(await field('expertBrief').evaluate(el=>el.ownerDocument.defaultView.innerWidth),width);
  await q('backToQuick').click();await focus('proNav');await visibleCenter(q('proNav'));
  page.once('dialog',d=>d.accept());
  for(const [id,v] of Object.entries({projectId:'00053',dataTb:'31',qps:'7000',tps:'300'}))await q(id).fill(v);
  await q('host').selectOption('lab64');await q('raid').selectOption('raid10');
  assert.match(await q('diskMinimum').innerText(),/3 台/);await fits(page);
  await q('openProfessional').click();await field('expertBrief').waitFor();
  assert.match(await field('briefDemand').innerText(),/31 TB/);
  assert.equal(await field('deploymentMode').inputValue(),'local2az');
  assert(await field('alignMode').isHidden());
  await field('planningProduct').selectOption('v6-distributed');
  await step('tenant');
  await pro.locator('#businessTenantEditor [data-key="transactionTps"]').first().fill('1600');
  assert.equal(await pro.locator('.architecture-map .arch-site').count(),2);
  await step('project');await field('planningBuild').fill('6.2.1-test');
  await field('viewHandoff').click();
  assert.match(await field('projectHandoffContext').innerText(),/00053/);
  await step('load');await field('businessProductionTenantCnLimit').waitFor();
  await step('host');await field('businessServerProfile').waitFor();
  await step('verify');await fits(pro);
  for(const [button,id] of [['goDrawing','placementHeading'],['goRisks','riskHeading'],['goReview','implementationReview']]){
    await field(button).click();
    assert(await field(id).evaluate(el=>{const b=el.getBoundingClientRect();return b.bottom>=0&&b.top<el.ownerDocument.defaultView.innerHeight;}),id);
  }
  assert(await field('implementationReview').evaluate(el=>el.open));
  await q('backToQuick').click();await q('proOverview').waitFor();
  await focus('openProfessional');assert(await q('expertChanges').isVisible());
  assert.match(await q('proOverview').innerText(),/6\.2\.1-test/);
  assert.doesNotMatch(await q('proOverview').innerText(),/全方案/);
  await q('dataTb').fill('32');assert(await q('proOverview').isHidden());
  await q('proNav').click();await field('briefDemand').filter({hasText:'32 TB'}).waitFor();
  await step('project');assert.equal(await field('planningBuild').inputValue(),'6.2.1-test');
  assert.equal(await field('deploymentMode').inputValue(),'local2az');
  await q('backToQuick').click();await q('proOverview').waitFor();
  await q('capacityBasis').selectOption('current');
  await q('capacityDetails').locator(':scope > summary').click();
  for(const [id,v] of Object.entries({dataTb:'0.9',growthPercent:'10',years:'2',indexPercent:'100',replicaLog:'0.3',externalBackup:'7'}))
    await q(id).fill(v);
  assert.equal(await q('volume').innerText(),'2.541 TB');await fits(page);
  const event=page.waitForEvent('download');await q('saveProject').click();
  const item=await event;assert.equal(await item.failure(),null);
  const dest=path.join(out,'synthetic-'+width+'.json');await item.saveAs(dest);
  const saved=JSON.parse(await fs.readFile(dest,'utf8'));
  assert.equal(saved.inputs.scene,'bankCore');assert(!Object.hasOwn(saved.inputs,'sceneSearch'));
  await q('handoffRetry').waitFor();assert.match(await q('handoffNotice').innerText(),/通过回读/);
  const retryEvent=page.waitForEvent('download');await q('handoffRetry').click();
  const retry=await retryEvent,copy=path.join(out,'retry-'+width+'.json');await retry.saveAs(copy);
  assert.deepEqual(await fs.readFile(dest),await fs.readFile(copy));await fits(page);
  assert.equal(saved.inputs.projectId,'00053');assert.equal(saved.inputs.rpoSeconds,0);
  assert.match(await q('changeStatus').innerText(),/尚未确认/);
  await q('handoffConfirm').click();assert(await q('handoffConfirm').isHidden());
  assert.match(await q('handoffNotice').innerText(),/已确认保存/);
  assert(await q('expertChanges').isVisible());assert.equal(await q('changeStatus').innerText(),'');
  await q('filePanel').locator(':scope > summary').click();
  await q('dataTb').fill('1.2');
  assert(await q('handoffRetry').isHidden());assert.equal(await q('handoffRetry').getAttribute('href'),null);
  const fileWarning=page.waitForEvent('dialog');
  const loading=pickFile(dest);
  const warning=await fileWarning;
  const warningText=warning.message();
  await warning.dismiss();await loading;
  assert.match(warningText,/较早的修订.*快速设计.*专业参数/);
  await q('fileStatus').filter({hasText:'已取消替换'}).waitFor();
  assert.equal(await q('dataTb').inputValue(),'1.2');
  assert.equal(await page.locator('#deskFrame iframe').count(),1);
  page.once('dialog',d=>d.accept());await pickFile(dest);
  await q('fileStatus').filter({hasText:'已恢复完整项目交接'}).waitFor();
  assert.equal(await q('volume').innerText(),'2.541 TB');
  assert.equal(await page.locator('#deskFrame iframe').count(),0);
  assert(await q('expertChanges').isHidden());
  // After importing a project no professional frame remains to trigger a second warning.
  await q('textPanel').locator(':scope > summary').click();
  const unfinished='{"inputs":';
  await q('importText').fill(unfinished);
  assert(await q('textPending').isVisible());
  await q('importText').click();
  await cancelReload();
  assert.equal(await q('importText').inputValue(),unfinished);
  const textDialog=page.waitForEvent('dialog');
  const fileOverText=pickFile(dest);
  const discard=await textDialog,discardMessage=discard.message();
  await discard.dismiss();await fileOverText;
  assert.match(discardMessage,/粘贴/);
  await q('fileStatus').filter({hasText:'已取消替换'}).waitFor();
  assert.equal(await q('importText').inputValue(),unfinished);await fits(page);
  await q('importText').fill('{"schema":"a","schema":"b"}');await q('importJson').click();
  assert.match(await q('fileStatus').innerText(),/重复键/);
  assert.equal(await q('importText').getAttribute('aria-invalid'),'true');
  await focus('importText');await visibleCenter(q('importText'));
  await q('clearImportText').click();await focus('importText');
  assert.equal(await q('fileStatus').textContent(),'');
  assert.equal(await q('importText').getAttribute('aria-invalid'),null);
  assert.equal(await q('volume').innerText(),'2.541 TB');
  const gov={...saved,inputs:{...saved.inputs,revision:26,scene:'governmentCore',
    purpose:'new',failureScope:'city',siteInventory:'metro',rpoSeconds:30,rtoSeconds:600}};
  await q('importText').fill(JSON.stringify({...saved,inputs:{...saved.inputs,revision:saved.inputs.revision+1}}));
  await q('importJson').click();assert.equal(await q('importText').inputValue(),'');
  assert(await q('textPending').isHidden());
  assert.match(await q('fileStatus').innerText(),/已恢复完整项目交接/);await fits(page);
  const govPath=path.join(out,'government-'+width+'.json');
  await fs.writeFile(govPath,JSON.stringify(gov));
  // The preceding edits may have already advanced past 26. Start the fixed fixture on a clean page.
  await q('resetWizard').click();
  await q('filePanel').locator(':scope > summary').click();
  await pickFile(govPath);
  await q('projectStamp').filter({hasText:/00053.*修订 26$/}).waitFor();
  assert.equal(await scene.inputValue(),'政务 · 核心');
  await q('demandFields').locator(':scope > summary').click();
  assert.match(await q('networkTitle').innerText(),/无法覆盖城市失效/);
  await q('dataTb').fill('1.1');
  const draftEvent=page.waitForEvent('download');await q('saveDraft').click();
  const draftFile=await draftEvent;assert.equal(await draftFile.failure(),null);
  const draftPath=path.join(out,'draft-'+width+'.json');
  await draftFile.saveAs(draftPath);
  assert(await q('draftConfirm').isVisible());
  const stamp=await q('projectStamp').innerText(),href=await q('draftRetry').getAttribute('href');
  assert(href);assert.match(stamp,/00053.*修订 27$/);
  await scene.fill('登录');await scene.press('Escape');
  await scene.fill('统一受理');await options.first().click();
  assert.equal(await scene.inputValue(),'政务 · 核心');assert.equal(await q('projectStamp').innerText(),stamp);
  assert.equal(await q('draftRetry').getAttribute('href'),href);
  assert.equal(await q('volume').innerText(),'3.025 TB');
  await q('textPanel').locator(':scope > summary').click();
  await q('importText').fill(JSON.stringify({...saved,inputs:{...saved.inputs,revision:21}}));
  const rollbackDialog=page.waitForEvent('dialog');
  const rollbackClick=q('importJson').click();
  const conflict=await rollbackDialog,conflictText=conflict.message();
  await conflict.dismiss();await rollbackClick;
  assert.match(conflictText,/较早的修订.*尚未确认/);
  assert.equal(await q('draftRetry').getAttribute('href'),href);
  assert.equal(await q('projectStamp').innerText(),stamp);
  await q('clearImportText').click();await focus('importText');
  assert(await q('textPending').isHidden());
  await cancelReload();assert.equal(await q('dataTb').inputValue(),'1.1');
  assert.equal(await q('projectStamp').innerText(),stamp);
  assert.equal(await q('draftRetry').getAttribute('href'),href);
  assert(await q('draftConfirm').isVisible());await fits(page);
  await q('draftConfirm').click();assert.equal(await q('changeStatus').innerText(),'');
  await page.reload();await q('baseFields').waitFor();
  await q('filePanel').locator(':scope > summary').click();
  await pickFile(draftPath);
  await q('fileStatus').filter({hasText:'已恢复向导草稿'}).waitFor();
  assert.equal(await scene.inputValue(),'政务 · 核心');
  assert.equal(await q('projectStamp').innerText(),stamp);
  assert.equal(await q('volume').innerText(),'3.025 TB');
  assert.match(await q('networkTitle').innerText(),/无法覆盖城市失效/);
  await q('demandFields').locator(':scope > summary').click();
  await q('dataTb').fill('0.9');assert(await q('draftDownload').isHidden());
  await q('advancedFields').locator(':scope > summary').click();
  await q('onlineBasis').selectOption('current');
  await q('tps').fill('200');await q('qps').fill('5000');
  await q('batch').selectOption('present');
  await q('batchOverlap').selectOption('present');
  for(const [id,v] of Object.entries({batchTransactions:600000,batchSql:6000000,batchWindowSeconds:60}))
    await q(id).fill(String(v));
  await q('batchEvidence').locator(':scope > summary').click();
  await q('batchBasis').selectOption('current');
  const samples='0,30,3000,150000,360000,2400000,G1:240000:1800000,G2:60000:600000\n'+
    '30,60,6000,30000,240000,3600000,G1:30000:450000,G2:180000:3000000';
  await q('batchSamples').fill(samples);await q('batchSource').fill('SYN 2026-12-12 20:00 +08:00');
  assert.match(await q('batchReview').innerText(),/121,000/);
  await q('batchTrace').locator(':scope > summary').click();
  assert.match(await q('batchTrace').innerText(),/2 段/);await fits(page);
  await q('batchWindowSeconds').fill('61');
  assert.equal(await q('batchSource').inputValue(),'');
  assert.doesNotMatch(await q('batchReview').innerText(),/121,000/);
  await q('batchWindowSeconds').click();
  await cancelReload();
  assert.equal(await q('batchSamples').inputValue(),samples);
  assert.equal(await q('batchWindowSeconds').inputValue(),'61');
  // A direct expert entry has no quick-page state to protect its parameters.
  const standalone=await browser.newPage({offline:true,viewport:page.viewportSize()});
  try{
    standalone.on('pageerror',e=>errors.push(e.message));
    await standalone.goto(pathToFileURL(path.join(root,'index.html')).href+'?view=expert');
    const build=standalone.locator('#planningBuild');
    await build.click();await build.fill('6.1.4-P2');
    await cancelReload(standalone);
    assert.equal(await build.inputValue(),'6.1.4-P2');
    await standalone.locator('[data-step="tenant"]').click();
    assert.match(await standalone.locator('#expertStepHint').innerText(),/刷新或关闭/);
    await fits(standalone);
  }finally{await standalone.close();}
 }finally{await page.close();}
}
try{
 for(const width of [1440,390]){
  const name='offline integration '+width;
  try{await exercise(width);results.push({name,pass:true});}
  catch(err){results.push({name,pass:false,error:err.stack});console.error(name,err);}
 }
 await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));
 assert.deepEqual(errors,[]);assert(results.every(r=>r.pass));
}finally{await browser.close();}
