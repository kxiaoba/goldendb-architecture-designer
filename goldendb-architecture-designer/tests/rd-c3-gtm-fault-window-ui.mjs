import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {makeInfrastructure}=require('./infrastructure-fixture.cjs'),{fillCapabilities}=require('./capability-fixture.cjs');
const {attachFault}=require('./rd-c3-gtm-fault-fixture.cjs');
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-c3');await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const read=fn=>page.evaluate(fn),editor=page.locator('#gtmWindowInput'),status=page.locator('#gtmFaultWindowStatus');
async function check(name,fn){try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}}
async function submit(input){await editor.fill(JSON.stringify(input));await page.locator('#gtmWindowCheck').click();}
async function load(material){await page.locator('#productionReview [data-file]').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(material))});await page.waitForFunction(()=>document.querySelector('#productionReview .production-summary').textContent.includes('RD-C2-SYNTHETIC'));}
function complete(context,material){
 const build=material.design.targetVersion;
 Object.assign(material.design,{id:'RD-C2-SYNTHETIC',revision:'r1',environmentId:'test-only'});
 material.topology.clusters=[{id:'C'}];material.topology.dcs=[{id:'D',region:'R'}];material.topology.azs=[{id:'Z',dcId:'D'}];
 material.topology.racks=[{id:'R',azId:'Z',powerDomain:'P',networkDomain:'N'}];
 material.topology.hosts.forEach(h=>Object.assign(h,{physicalId:'TEST-'+h.id,clusterId:'C',azId:'Z',rackId:'R'}));
 material.evidence.forEach(e=>Object.assign(e,{designId:material.design.id,revision:'r1',targetVersion:build,environmentId:'test-only',source:'synthetic://'+e.id,sourceVersion:'v1',sha256:'a'.repeat(64),collectedAt:'2026-01-01T00:00:00Z',validUntil:'2099-01-01T00:00:00Z',owner:'fixture',result:'pass',limitations:'Synthetic test only'}));
 material.infrastructure=makeInfrastructure(context,build);
 material.infrastructure.hosts.forEach(h=>Object.assign(h,{cpuPhysicalCores:1024,memoryGiB:8192,dataUsableGiB:100000}));
 return fillCapabilities(material,context);
}
let input,material,group,original;
try{
 await page.goto(pathToFileURL(path.resolve('index.html')).href+'?view=expert');
 await read(()=>{
  for(const [key,value]of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.1.4-P2',onlineSizingBasis:'dual',deploymentMode:'local1az',environmentType:'poc',businessManagementNodes:3,businessGtmReplicasPerGroup:3,cnReferenceQpsPerCore:2000,dnReferenceQps:10000,gtmInstanceCores:4,gtmInstanceMemory:16,gtmInstanceSource:'Synthetic GTM demand',managementInstanceCores:4,managementInstanceMemory:16,managementInstanceSource:'Synthetic management demand'}))$(key).value=value;
  Object.assign(businessTenantSpecs[0],{dataTb:.2,qps:3000,transactionTps:100,dnLocalTxnTps:100,dnLocalQps:3000});render();
 });
 await page.locator('#gtmWindowPanel > summary').click();await page.locator('#gtmWindowTemplate').click();
 input=JSON.parse(await editor.inputValue());
 Object.assign(input,{operationModelId:'OPS-1',operations:[{id:'allocate',definition:'allocation attempt'},{id:'release',definition:'release attempt'}]});
 Object.assign(input.run,{id:'NORMAL-ROLE',start:'2026-10-01T00:00:00.000Z',seconds:60,serviceInstanceId:input.instances[0],serviceRole:'primary',roleSource:'Synthetic normal role',roleStable:true});
 input.streams.forEach(s=>Object.assign(s,{source:'Synthetic normal stream',values:[{operationId:'allocate',rates:[9,18]},{operationId:'release',rates:[3,6]}]}));
 input.background={state:'none',source:'Synthetic normal scope',values:null};await submit(input);
 await page.locator('#gtmFaultWindowDetails > summary').click();
 await check('fault addon preserves normal input and leaves source activity unknown',async()=>{
  await page.locator('#gtmFaultWindowTemplate').click();const value=JSON.parse(await editor.inputValue());
  assert.deepEqual(value.streams,input.streams);assert.deepEqual(value.run,input.run);assert.equal(value.faultReview.caseId,null);assert.equal(value.faultReview.streams[0].activity,null);
  input=value;await page.locator('#gtmWindowCheck').click();assert.match(await status.textContent(),/资料待补/);
 });
 const context=await read(()=>getProductionContext(latestDesignData));group=await read(()=>getGtmWindowGroups(latestDesignData)[0]);
 const base=complete(context,await read(()=>GoldenDBProductionContract.template(getProductionContext(latestDesignData))));
 const attached=attachFault(context,base,group,input.run.serviceInstanceId);material=attached.material;
 Object.assign(input.faultReview,{caseId:'F-HOST',run:attached.case.jointServices.run,unavailableHostIds:attached.case.unavailableHostIds,seconds:300,
  faultAt:'2026-10-01T23:59:00.000Z',faultSource:'Synthetic fault injection event log',beforeRole:{instanceId:input.run.serviceInstanceId,at:'2026-10-01T23:59:00.000Z',source:'Synthetic pre-fault role log',evidenceIds:['ha'],stableUntilFault:true},service:{instanceId:attached.after.id,role:'promoted-primary',roleSource:'Synthetic promoted service capture',roleStable:true,
   isolation:{at:'2026-10-01T23:59:30.000Z',source:'Synthetic fencing log',evidenceIds:['ha']}},cohortSource:'Synthetic GTID snapshot before injection'});
 input.faultReview.streams.forEach(s=>Object.assign(s,{streamId:JSON.stringify([s.tenantId,s.workload]),source:'Synthetic joint fault counters',activity:['running','running'],values:[{operationId:'allocate',rates:[225,225]},{operationId:'release',rates:[75,75]}]}));
 input.faultReview.background={state:'none',source:'Synthetic complete counting scope',values:null};
 await submit(input);
 original=await read(()=>[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]);
 await check('real imported joint material binds promoted GTM, full timeline and fixed cohort',async()=>{
  await load(material);const report=await read(()=>getProductionReport(latestDesignData));
  assert.equal(report.errorCount,0,JSON.stringify(report.issues.filter(x=>x.severity==='error')));
  assert.match(await status.textContent(),/故障时间线已衔接/);
  const detail=await page.locator('#gtmFaultWindowRows').textContent();assert.match(detail,/promoted-primary/);assert.match(detail,/300 gtm-op\/s/);assert.match(detail,/7 = 5 提交 \+ 2 回滚 \+ 0 未决/);
  assert.equal(await read(()=>getGtmFaultWindowReviews(latestDesignData)[getGtmWindowGroups(latestDesignData)[0].id].safeRate),null);
  assert.equal(report.canDeploy,false);
 });
 await check('paused and unscheduled buckets require zero operations and stay distinct from completion',async()=>{
  const changed=structuredClone(input);changed.faultReview.streams[0].activity=['paused','running'];await submit(changed);assert.match(await status.textContent(),/活动时间线需修正/);
  changed.faultReview.streams[0].values[0].rates=[0,450];changed.faultReview.streams[0].values[1].rates=[0,150];await submit(changed);
  assert.match(await status.textContent(),/已衔接/);assert.match(await page.locator('#gtmFaultWindowRows').textContent(),/600 gtm-op\/s/);
  await submit(input);assert.match(await status.textContent(),/已衔接/);
 });
 await check('editing, isolation, stale build and upstream failed evidence withdraw fault results',async()=>{
  const bad=structuredClone(input);bad.faultReview.service.isolation=null;await submit(bad);assert.match(await status.textContent(),/提升隔离/);
  await submit(input);await editor.fill('{bad');assert(!/已衔接/.test(await status.textContent()));await submit(input);
  await page.locator('#planningBuild').fill('6.1.4-P3');assert(!/已衔接/.test(await status.textContent()));await page.locator('#planningBuild').fill('6.1.4-P2');assert.match(await status.textContent(),/已衔接/);
  const failed=structuredClone(material);failed.evidence.find(e=>e.id==='ha').result='fail';await load(failed);
  await page.waitForFunction(()=>document.getElementById('gtmFaultWindowStatus').textContent.includes('上层阻断'));
  await load(material);await page.waitForFunction(()=>document.getElementById('gtmFaultWindowStatus').textContent.includes('已衔接'));
 });
 await check('actual workbook and saved raw inputs carry the fault ledger and never import normal capacity',async()=>{
  const pending=page.waitForEvent('download');await page.locator('#downloadExcelBtn').click();const file=await pending;assert.match(file.suggestedFilename(),/^不可采购草稿/);await file.saveAs(path.join(out,'gtm-fault-window.xlsx'));
  await fs.writeFile(path.join(out,'gtm-fault-window-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
  await fs.writeFile(path.join(out,'gtm-window-input.json'),JSON.stringify(input,null,2));await fs.writeFile(path.join(out,'imported-material.json'),JSON.stringify(material));
  await fs.writeFile(path.join(out,'current-context.json'),JSON.stringify(await read(()=>getProductionContext(latestDesignData))));await fs.writeFile(path.join(out,'fault-review.json'),JSON.stringify(await read(()=>getGtmFaultWindowReviews(latestDesignData))));
  assert.deepEqual(await read(()=>[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]),original);
 });
 await check('optional fault details fit mobile tablet desktop and reverse remains independent',async()=>{
  for(const width of [390,875,1440]){await page.setViewportSize({width,height:1000});assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.locator('#gtmWindowPanel').screenshot({path:path.join(out,`gtm-fault-${width}.png`)});}
  await page.locator('#designModule').selectOption('reverse');assert(await page.locator('#gtmWindowPanel').isHidden());await page.locator('#designModule').selectOption('business');assert.match(await status.textContent(),/已衔接/);
 });
}finally{await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));await browser.close();}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));assert.deepEqual(errors,[]);assert(results.every(r=>r.pass));
