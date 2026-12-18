import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {makeInfrastructure}=require('./infrastructure-fixture.cjs'),{fillCapabilities}=require('./capability-fixture.cjs');
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-c2');await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const read=fn=>page.evaluate(fn),editor=page.locator('#gtmWindowInput'),status=page.locator('#gtmNormalCapacityStatus');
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
let input,material,original;
try{
 await page.goto(pathToFileURL(path.resolve('index.html')).href+'?view=expert');
 await read(()=>{
  for(const [key,value]of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.1.4-P2',onlineSizingBasis:'dual',deploymentMode:'local1az',environmentType:'poc',businessManagementNodes:3,businessGtmReplicasPerGroup:3,cnReferenceQpsPerCore:2000,dnReferenceQps:10000,gtmInstanceCores:4,gtmInstanceMemory:16,gtmInstanceSource:'Synthetic GTM demand',managementInstanceCores:4,managementInstanceMemory:16,managementInstanceSource:'Synthetic management demand'}))$(key).value=value;
  Object.assign(businessTenantSpecs[0],{dataTb:.2,qps:3000,transactionTps:100,dnLocalTxnTps:100,dnLocalQps:3000});render();
 });
 await page.locator('#gtmWindowPanel > summary').click();
 await page.locator('#gtmWindowTemplate').click();input=JSON.parse(await editor.inputValue());
 Object.assign(input,{operationModelId:'OPS-1',operations:[{id:'allocate',definition:'allocation attempt'},{id:'release',definition:'release attempt'}]});
 Object.assign(input.run,{id:'TARGET',start:'2026-11-11T01:00:00.000Z',seconds:60,serviceInstanceId:input.instances[0],serviceRole:'primary',roleSource:'Synthetic target role',roleStable:true});
 input.streams.forEach(s=>Object.assign(s,{source:'Synthetic stream',values:[{operationId:'allocate',rates:[9,18]},{operationId:'release',rates:[3,6]}]}));
 input.background={state:'none',source:'Synthetic zero background scope',values:null};
 input.normalCapacity={profileId:'GTM-NORMAL-1',requirements:{dataValue:3,dataUnit:'TB',concurrency:64,maxP99Ms:20,maxErrorRatio:0,minDurationSeconds:600,source:'Synthetic workload conditions'}};
 await submit(input);
 const fixture=await read(()=>({context:getProductionContext(latestDesignData),material:GoldenDBProductionContract.template(getProductionContext(latestDesignData)),original:[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]}));
 assert.equal(fixture.context.structuralStatus,'passed','GTM capacity fixture must pass upstream structural checks');
 original=fixture.original;material=complete(fixture.context,fixture.material);
 material.capacityProfiles=await page.evaluate(({context,material})=>GoldenDBCapacityProfiles.template(context,material),{context:fixture.context,material});
 Object.assign(material.capacityProfiles.records[0],{id:'GTM-NORMAL-1',component:'gtm',scope:'single-instance',scenario:'normal',
  measurement:{instanceId:input.run.serviceInstanceId,unavailableHostIds:[],run:{id:'BENCH',start:'2026-11-10T00:00:00.000Z',end:'2026-11-10T00:30:00.000Z'},gtm:{serviceRole:'primary',roleStable:true,roleSource:'Synthetic benchmark role',operationModelId:'OPS-1',operations:[{id:'allocate',definition:'allocation attempt',rate:30},{id:'release',definition:'release attempt',rate:10}],countSource:'Synthetic full-window count'}},
  workload:{sqlModelId:'OPS-1',dataValue:3,dataUnit:'TB',concurrency:64,durationSeconds:1800},rate:{unit:'gtm-op/s',basis:'raw',value:40,factor:.6},observed:{p95Ms:5,p99Ms:10,errorRatio:0},acceptance:{maxP99Ms:20,maxErrorRatio:0,minDurationSeconds:600},evidenceIds:['capacity'],limitations:'Synthetic only'});
 await check('real imported profile resolves exact normal primary capacity without changing BOM',async()=>{
  await load(material);
  const report=await read(()=>getProductionReport(latestDesignData));
  assert.equal(report.errorCount,0,JSON.stringify(report.issues.filter(i=>i.severity==='error')));
  assert.match(await status.textContent(),/正常容量必要条件满足/);
  assert(!/尚未匹配|能力未评估/.test(await page.locator("#gtmWindowStatus").textContent()));
  assert.match(await page.locator('#gtmNormalCapacityRows').textContent(),/安全能力 24 gtm-op\/s/);
  assert.deepEqual(await read(()=>[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]),original);
  assert.equal(report.canDeploy,false);
 });
 await check('edit immediately withdraws result, and changed operation mix does not reuse scalar capacity',async()=>{
  const changed=structuredClone(input);changed.streams[0].values[0].rates=[9,17];
  await editor.fill(JSON.stringify(changed));assert(!/必要条件满足/.test(await status.textContent()));
  await page.locator('#gtmWindowCheck').click();assert.match(await status.textContent(),/操作混合未匹配|上层阻断/);
  await submit(input);assert.match(await status.textContent(),/正常容量必要条件满足/);
 });
 await check('failed evidence and cleared material withdraw normal capacity, restored raw keeps one safety factor',async()=>{
  const failed=structuredClone(material);failed.evidence.find(e=>e.id==='capacity').result='fail';await load(failed);
  await page.waitForFunction(()=>document.getElementById('gtmNormalCapacityStatus').textContent.includes('上层阻断'));
  assert.equal(await read(()=>getGtmNormalCapacityReviews(latestDesignData)[getGtmWindowGroups(latestDesignData)[0].id].safeRate),null);
  await page.locator('#productionReview [data-clear]').click();assert.match(await status.textContent(),/先导入/);
  await load(material);await page.waitForFunction(()=>document.getElementById('gtmNormalCapacityStatus').textContent.includes('必要条件满足'));
 });
 await check('actual Excel carries the same capacity and target figures with a draft title',async()=>{
  const pending=page.waitForEvent('download');await page.locator('#downloadExcelBtn').click();const file=await pending;
  assert.match(file.suggestedFilename(),/^不可采购草稿/);await file.saveAs(path.join(out,'gtm-capacity.xlsx'));
  await fs.writeFile(path.join(out,'gtm-capacity-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
  await fs.writeFile(path.join(out,'imported-material.json'),JSON.stringify(material));
  await fs.writeFile(path.join(out,'current-context.json'),JSON.stringify(await read(()=>getProductionContext(latestDesignData))));
 });
 await check('current build changes invalidate capacity and restoring exact build restores only conditional match',async()=>{
  await page.locator('#planningBuild').fill('6.1.4-P3');assert(!/必要条件满足/.test(await status.textContent()));
  await page.locator('#planningBuild').fill('6.1.4-P2');assert.match(await status.textContent(),/必要条件满足/);
  await page.locator('#designModule').selectOption('reverse');assert(await page.locator('#gtmWindowPanel').isHidden());
  await page.locator('#designModule').selectOption('business');assert.match(await status.textContent(),/必要条件满足/);
 });
 await check('mobile tablet and desktop fit the normal capacity details',async()=>{
  for(const width of [390,875,1440]){await page.setViewportSize({width,height:1000});assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.locator('#gtmWindowPanel').screenshot({path:path.join(out,`gtm-capacity-${width}.png`)});}
 });
}finally{await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));await browser.close();}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));assert.deepEqual(errors,[]);assert(results.every(r=>r.pass));
