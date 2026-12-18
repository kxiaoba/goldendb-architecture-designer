import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {makeInfrastructure}=require('./infrastructure-fixture.cjs'),{fillCapabilities}=require('./capability-fixture.cjs');
const {attachFault}=require('./rd-c4-gtm-ui-fixture.cjs');
const {attach:attachLedger}=require('./rd-c5-recovery-fixture.cjs');
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-c5');await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const read=fn=>page.evaluate(fn),editor=page.locator('#gtmWindowInput'),status=page.locator('#jointRecoveryStatus');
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

 let template,observed;
 await check('unified review keeps real joint gaps visible despite matched GTM capacity',async()=>{
  await load(material);await page.waitForFunction(()=>!document.getElementById('jointRecoveryPanel').hidden);await page.locator('#jointRecoveryPanel > summary').click();
  assert.match(await status.textContent(),/联合恢复声明未齐/);assert.match(await status.textContent(),/优先显示 5 项/);
  assert.equal(await page.locator('#jointRecoveryPending > li').count(),5);
  assert.match(await page.locator('#jointRecoveryAll').textContent(),/全部GTM故障操作模型.*声明条件齐备/);
  assert.match(await page.locator('#jointRecoveryAll').textContent(),/固定GTID逐项最终对账.*待补充/);
  assert.equal(await read(()=>getJointRecoveryReview(latestDesignData).modeledDeclarationsComplete),false);
 });
 await check('actual template preserves design and refuses to invent GTID identities or application outcomes',async()=>{
  const pending=page.waitForEvent('download');await page.locator('#jointRecoveryTemplate').click();const file=await pending;assert.match(file.suggestedFilename(),/^不可采购草稿/);await file.saveAs(path.join(out,'gtid-template.json'));
  template=JSON.parse(await fs.readFile(path.join(out,'gtid-template.json'),'utf8'));
  const c=template.cnEnvelope.failover.cases[0],g=c.jointRecovery.gtmCohorts[0];assert.equal(g.beforeGtids,null);assert.equal(g.transactions,null);assert.equal(g.externalEffects.mode,'unknown');assert.equal(c.jointRecovery.basis,'observed-reconciled-business-gtids');
  assert.deepEqual(template.design,material.design);assert.deepEqual(template.capacityProfiles,material.capacityProfiles);
 });
 await check('observed seven-GTID ledger integrates while missing resources still prevent complete recovery',async()=>{
  observed=attachLedger(context,template);await load(observed);
  const report=await read(()=>getProductionReport(latestDesignData));assert.equal(report.errorCount,0,JSON.stringify(report.issues.filter(i=>i.severity==='error')));
  const ledger=report.cnFailoverReport.cases[0].transactionReport;assert(ledger.declarationsMatched);assert.equal(ledger.coveredGtids,7);assert.equal(ledger.rows[0].committed,5);assert.equal(ledger.rows[0].rolledBack,2);
  assert.match(await page.locator('#jointRecoveryAll').textContent(),/固定GTID逐项最终对账.*声明条件齐备/);assert.match(await status.textContent(),/联合恢复声明未齐/);
  assert.equal(await read(()=>getJointRecoveryReview(latestDesignData).cases[0].modeledDeclarationsComplete),false);
 });
 await check('unknown app outcome remains pending; contradictory DN outcome revokes all upstream rates',async()=>{
  const unknown=structuredClone(observed);unknown.cnEnvelope.failover.cases[0].jointRecovery.gtmCohorts[0].transactions[0].appResult='unknown';await load(unknown);
  assert.equal(await read(()=>getProductionReport(latestDesignData).errorCount),0);assert.match(await page.locator('#jointRecoveryAll').textContent(),/固定GTID逐项最终对账.*待补充/);
  assert.equal(await read(()=>getGtmFaultCapacityReviews(latestDesignData)['GTM-SYS'].matched),true);
  const conflict=structuredClone(observed);conflict.cnEnvelope.failover.cases[0].jointRecovery.gtmCohorts[0].transactions[0].dnResults[0].result='rolled-back';await load(conflict);
  assert.match(await status.textContent(),/上层阻断/);assert.equal(await read(()=>getGtmFaultCapacityReviews(latestDesignData)['GTM-SYS'].safeRate),null);
  await load(observed);assert.match(await status.textContent(),/联合恢复声明未齐/);
 });
 await check('actual workbook and gate JSON preserve the same GTID conditions and unverified boundary',async()=>{
  let pending=page.waitForEvent('download');await page.locator('#downloadExcelBtn').click();let file=await pending;assert.match(file.suggestedFilename(),/^不可采购草稿/);await file.saveAs(path.join(out,'joint-recovery.xlsx'));
  await fs.writeFile(path.join(out,'joint-recovery-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
  pending=page.waitForEvent('download');await page.locator('#productionReview [data-report]').click();file=await pending;await file.saveAs(path.join(out,'joint-recovery-gate.json'));
  const gate=JSON.parse(await fs.readFile(path.join(out,'joint-recovery-gate.json'),'utf8'));assert.equal(gate.report.canDeploy,false);assert(gate.report.cnFailoverReport.cases[0].transactionReport.declarationsMatched);assert.equal(gate.material.cnEnvelope.failover.cases[0].jointRecovery.gtmCohorts[0].beforeGtids.length,7);
  await fs.writeFile(path.join(out,'review.json'),JSON.stringify(await read(()=>getJointRecoveryReview(latestDesignData))));
  await fs.writeFile(path.join(out,'gtm-window-input.json'),JSON.stringify(input,null,2));await fs.writeFile(path.join(out,'imported-material.json'),JSON.stringify(observed));await fs.writeFile(path.join(out,'current-context.json'),JSON.stringify(await read(()=>getProductionContext(latestDesignData))));
  assert.deepEqual(await read(()=>[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]),original);
 });
 await check('invalid planning input and reverse mode hide stale recovery results, material clear withdraws them',async()=>{
  await page.locator('#planningBuild').fill('');assert(await page.locator('#jointRecoveryPanel').isHidden());await page.locator('#planningBuild').fill('6.1.4-P2');assert.match(await status.textContent(),/联合恢复声明未齐/);
  await page.locator('#designModule').selectOption('reverse');assert(await page.locator('#jointRecoveryPanel').isHidden());await page.locator('#designModule').selectOption('business');assert.match(await status.textContent(),/联合恢复声明未齐/);
  await page.locator('#productionReview [data-clear]').click();assert(await page.locator('#jointRecoveryPanel').isHidden());await load(observed);assert(!await page.locator('#jointRecoveryPanel').isHidden());
 });
 await check('priority and complete checklists fit mobile tablet desktop',async()=>{
  const longId='X'.repeat(150),longMaterial=JSON.parse(JSON.stringify(observed).split(JSON.stringify('F-HOST')).join(JSON.stringify(longId))),longInput=structuredClone(input);longInput.faultReview.caseId=longId;await submit(longInput);await load(longMaterial);await page.setViewportSize({width:390,height:1000});assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await submit(input);await load(observed);
  for(const width of [390,875,1440]){await page.setViewportSize({width,height:1000});assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.locator('#jointRecoveryPanel').screenshot({path:path.join(out,`joint-recovery-${width}.png`)});}
  await page.locator('#jointRecoveryPanel > details > summary').click();await page.setViewportSize({width:390,height:1000});assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.locator('#jointRecoveryPanel').screenshot({path:path.join(out,'joint-recovery-all-390.png')});
 });
}finally{await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));await browser.close();}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));assert.deepEqual(errors,[]);assert(results.every(r=>r.pass));
