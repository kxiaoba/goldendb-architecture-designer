import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {makeInfrastructure}=require('./infrastructure-fixture.cjs'),{fillCapabilities}=require('./capability-fixture.cjs');
const {attachFault}=require('./rd-c4-gtm-ui-fixture.cjs');
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-c4');await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const read=fn=>page.evaluate(fn),editor=page.locator('#gtmWindowInput'),status=page.locator('#gtmFaultCapacityStatus');
async function check(name,fn){try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}}
async function submit(input){await editor.fill(JSON.stringify(input));await page.locator('#gtmWindowCheck').click();}
async function load(material){await page.locator('#productionReview [data-file]').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(material))});await page.waitForFunction(expected=>JSON.stringify(GoldenDBProductionView.material(getProductionContext(latestDesignData)))===expected,JSON.stringify(material));}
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
const service=m=>m.cnEnvelope.failover.cases[0].jointServices.services.find(s=>s.type==='GTM');
const record=m=>m.capacityProfiles.records.find(r=>r.id===service(m).profileId);
async function download(name){const pending=page.waitForEvent('download');await page.locator('#downloadExcelBtn').click();const file=await pending;assert.match(file.suggestedFilename(),/^不可采购草稿/);await file.saveAs(path.join(out,name+'.xlsx'));await fs.writeFile(path.join(out,name+'-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));}
let input,material,group,original;
try{
 await page.goto(pathToFileURL(path.resolve('index.html')).href+'?view=expert');
 await read(()=>{
  for(const [key,value]of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.1.4-P2',onlineSizingBasis:'dual',deploymentMode:'local1az',environmentType:'poc',businessManagementNodes:3,businessGtmReplicasPerGroup:3,gtmBindMode:'shared',cnReferenceQpsPerCore:2000,dnReferenceQps:10000,gtmInstanceCores:4,gtmInstanceMemory:16,gtmInstanceSource:'Synthetic GTM demand',managementInstanceCores:4,managementInstanceMemory:16,managementInstanceSource:'Synthetic management demand'}))$(key).value=value;
  businessTenantSpecs.push(createBusinessTenantSpec(2));businessTenantSpecs.forEach(t=>Object.assign(t,{deploymentStrategy:'shared',dataTb:.2,qps:3000,transactionTps:100,dnLocalTxnTps:100,dnLocalQps:3000}));render();
 });
 await page.locator('#gtmWindowPanel > summary').click();await page.locator('#gtmWindowTemplate').click();input=JSON.parse(await editor.inputValue());
 Object.assign(input,{operationModelId:'OPS-1',operations:[{id:'allocate',definition:'allocation attempt'},{id:'release',definition:'release attempt'}]});
 Object.assign(input.run,{id:'NORMAL-ROLE',start:'2026-10-01T00:00:00.000Z',seconds:60,serviceInstanceId:input.instances[0],serviceRole:'primary',roleSource:'Synthetic normal role',roleStable:true});
 input.streams.forEach(s=>Object.assign(s,{source:'Synthetic normal stream',values:[{operationId:'allocate',rates:[9,18]},{operationId:'release',rates:[3,6]}]}));input.background={state:'none',source:'Synthetic normal scope',values:null};await submit(input);
 await page.locator('#gtmFaultWindowDetails > summary').click();await page.locator('#gtmFaultWindowTemplate').click();input=JSON.parse(await editor.inputValue());await page.locator('#gtmWindowCheck').click();
 const context=await read(()=>getProductionContext(latestDesignData));group=await read(()=>getGtmWindowGroups(latestDesignData)[0]);assert.equal(group.id,'GTM-SYS');assert.equal(group.tenants.length,2);
 const attached=attachFault(context,complete(context,await read(()=>GoldenDBProductionContract.template(getProductionContext(latestDesignData)))),group,input.run.serviceInstanceId);material=attached.material;
 Object.assign(input.faultReview,{caseId:'F-HOST',run:attached.case.jointServices.run,unavailableHostIds:attached.case.unavailableHostIds,seconds:300,
  faultAt:'2026-10-01T23:59:00.000Z',faultSource:'Synthetic fault injection event log',beforeRole:{instanceId:input.run.serviceInstanceId,at:'2026-10-01T23:59:00.000Z',source:'Synthetic pre-fault role log',evidenceIds:['ha'],stableUntilFault:true},
  service:{instanceId:attached.after.id,role:'promoted-primary',roleSource:'Synthetic promoted service capture',roleStable:true,isolation:{at:'2026-10-01T23:59:30.000Z',source:'Synthetic fencing log',evidenceIds:['ha']}},cohortSource:'Synthetic GTID snapshot before injection'});
 input.faultReview.streams.forEach(s=>Object.assign(s,{streamId:JSON.stringify([s.tenantId,s.workload]),source:'Synthetic planned per-tenant replay demand',activity:['running','running'],values:[{operationId:'allocate',rates:[225,225]},{operationId:'release',rates:[75,75]}]}));
 input.faultReview.background={state:'recorded',source:'Synthetic planned system replay demand',values:[{operationId:'allocate',rates:[30,30]},{operationId:'release',rates:[10,10]}]};await submit(input);
 original=await read(()=>[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]);
 await check('real imported shared GTM: both tenants300 plus background40 equals safe640',async()=>{
  await load(material);const r=await read(()=>getProductionReport(latestDesignData));assert.equal(r.errorCount,0,JSON.stringify(r.issues.filter(i=>i.severity==='error')));
  assert.match(await status.textContent(),/故障操作容量必要条件满足/);
  const report=await read(()=>getGtmFaultCapacityReviews(latestDesignData)['GTM-SYS']);assert.equal(report.safeRate,640);assert.equal(report.scalarRate,640);assert.equal(report.targetRate,640);assert(!report.canRecover&&!report.canDeploy);
  assert.match(await page.locator('#gtmFaultCapacityRows').textContent(),/活跃GTID 200/);assert.match(await page.locator('#gtmFaultCapacityEvidenceRows').textContent(),/背景操作.*40 gtm-op\/s/);
 });
 await check('per-tenant redistribution with the same group total withdraws capacity',async()=>{
  const x=structuredClone(input);x.faultReview.streams[0].values[0].rates=[210,210];x.faultReview.streams[0].values[1].rates=[70,70];x.faultReview.streams[1].values[0].rates=[240,240];x.faultReview.streams[1].values[1].rates=[80,80];await submit(x);assert.match(await status.textContent(),/逐流操作量不守恒/);await submit(input);
 });
 await check('wrong operation mix and immediate edit revoke the prior match',async()=>{
  const x=structuredClone(input);x.faultReview.streams[0].values[0].rates=[200,200];x.faultReview.streams[0].values[1].rates=[100,100];await submit(x);assert.match(await status.textContent(),/故障操作混合未匹配/);
  await submit(input);await editor.fill('{bad');assert(!/必要条件满足/.test(await status.textContent()));await submit(input);assert.match(await status.textContent(),/必要条件满足/);
 });
 await check('missing shared member and mismatched GTID state are rejected by the actual material gate',async()=>{
  const missing=structuredClone(material);service(missing).gtmScope.tenantIds.pop();record(missing).measurement.gtmFault.scope.tenantIds.pop();await load(missing);await page.waitForFunction(()=>!document.getElementById('gtmFaultCapacityStatus').textContent.includes('必要条件满足'));
  const state=structuredClone(material);record(state).measurement.gtmFault.scope.state.activeGtids=201;await load(state);assert(!/必要条件满足/.test(await status.textContent()));
  await load(material);await page.waitForFunction(()=>document.getElementById('gtmFaultCapacityStatus').textContent.includes('必要条件满足'));
 });
 await check('actual sufficient and peak-shortfall workbooks match the declared figures',async()=>{
  await download('gtm-fault-capacity');
  await fs.writeFile(path.join(out,'gtm-window-input.json'),JSON.stringify(input,null,2));await fs.writeFile(path.join(out,'imported-material.json'),JSON.stringify(material));await fs.writeFile(path.join(out,'current-context.json'),JSON.stringify(await read(()=>getProductionContext(latestDesignData))));await fs.writeFile(path.join(out,'capacity-review.json'),JSON.stringify(await read(()=>getGtmFaultCapacityReviews(latestDesignData))));
  const x=structuredClone(input);x.faultReview.streams[0].activity=['paused','running'];x.faultReview.streams[0].values[0].rates=[0,450];x.faultReview.streams[0].values[1].rates=[0,150];await submit(x);assert.match(await status.textContent(),/必要条件不足/);assert.match(await page.locator('#gtmFaultCapacityRows').textContent(),/峰值 940 gtm-op\/s.*安全能力 640/);await download('gtm-fault-shortfall');await submit(input);
  assert.deepEqual(await read(()=>[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]),original);
 });
 await check('failed evidence, cleared material and stale build withdraw the shared match',async()=>{
  const x=structuredClone(material);x.evidence.find(e=>e.id==='capacity').result='fail';await load(x);await page.waitForFunction(()=>!document.getElementById('gtmFaultCapacityStatus').textContent.includes('必要条件满足'));
  await page.locator('#productionReview [data-clear]').click();assert(!/必要条件满足/.test(await status.textContent()));await load(material);await page.waitForFunction(()=>document.getElementById('gtmFaultCapacityStatus').textContent.includes('必要条件满足'));
  await page.locator('#planningBuild').fill('6.1.4-P3');assert(!/必要条件满足/.test(await status.textContent()));await page.locator('#planningBuild').fill('6.1.4-P2');assert.match(await status.textContent(),/必要条件满足/);
 });
 await check('new capacity details fit mobile tablet desktop; reverse has no business fault match',async()=>{
  await page.locator('#gtmFaultCapacityEvidence > summary').click();
  const long=structuredClone(material);service(long).gtmBackground.source='S'.repeat(1200);await page.setViewportSize({width:390,height:1000});await load(long);assert.match(await status.textContent(),/必要条件满足/);assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await load(material);await page.locator('#gtmFaultCapacityEvidence > summary').click();
  for(const width of [390,875,1440]){await page.setViewportSize({width,height:1000});assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.locator('#gtmWindowPanel').screenshot({path:path.join(out,`gtm-fault-capacity-${width}.png`)});}
  await page.locator('#designModule').selectOption('reverse');assert(await page.locator('#gtmWindowPanel').isHidden());assert.deepEqual(await read(()=>getGtmFaultCapacityReviews(latestDesignData)),{});await page.locator('#designModule').selectOption('business');assert.match(await status.textContent(),/必要条件满足/);
 });
}finally{await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));await browser.close();}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));assert.deepEqual(errors,[]);assert(results.every(r=>r.pass));
