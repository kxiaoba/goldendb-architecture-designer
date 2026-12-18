import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{fill}=require('./rd-d2-membership-fixture.cjs'),{makeInfrastructure}=require('./infrastructure-fixture.cjs'),{fillCapabilities}=require('./capability-fixture.cjs');
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-d2');await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));const read=fn=>page.evaluate(fn);
async function check(name,fn){try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}}
async function load(m,fixed=false){await page.locator('#productionReview [data-file]').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(m))});await page.waitForFunction(({value,fixed})=>{const c=fixed?GoldenDBFixedView.context(GoldenDBFixedView.getCurrent()):getProductionContext(latestDesignData);return JSON.stringify(GoldenDBProductionView.material(c))===value;},{value:JSON.stringify(m),fixed});}
async function download(selector,file){const pending=page.waitForEvent('download');await page.locator(selector).click();const d=await pending;assert.match(d.suggestedFilename(),/^不可采购草稿/);await d.saveAs(path.join(out,file));return JSON.parse(file.endsWith('.json')?await fs.readFile(path.join(out,file),'utf8'):'null');}
function complete(c,m){
 Object.assign(m.design,{id:'RD-D2-SYNTHETIC',revision:'r1',environmentId:'isolated-synthetic',productId:'goldendb-v6',targetVersion:'6.1.4-P2'});
 const zones=[...new Set(c.hostZones.map(x=>x.zone))];m.topology.clusters=[{id:'C'}];m.topology.dcs=zones.map(z=>({id:'D'+z,region:'R'}));m.topology.azs=zones.map(z=>({id:'Z'+z,dcId:'D'+z}));m.topology.racks=zones.map(z=>({id:'K'+z,azId:'Z'+z,powerDomain:'P'+z,networkDomain:'N'+z}));
 m.topology.hosts=c.hostZones.map(h=>({id:h.id,physicalId:'SYN-'+h.id,clusterId:'C',azId:'Z'+h.zone,rackId:'K'+h.zone}));
 m.evidence.forEach(e=>Object.assign(e,{designId:m.design.id,revision:'r1',environmentId:m.design.environmentId,targetVersion:m.design.targetVersion,source:'synthetic://'+e.id,sourceVersion:'v1',sha256:'a'.repeat(64),collectedAt:'2026-10-01T00:00:00Z',validUntil:'2099-01-01T00:00:00Z',owner:'fixture',result:'pass',limitations:'Synthetic declarations only; no real product support'}));
 m.infrastructure=makeInfrastructure(c,m.design.targetVersion);m.infrastructure.hosts.forEach(h=>Object.assign(h,{cpuPhysicalCores:1024,memoryGiB:8192,dataUsableGiB:100000}));fillCapabilities(m,c);m.replicaMembership=fill(c,m);return m;
}
let material,context,baseline,report;
try{
 await page.goto(pathToFileURL(path.resolve('index.html')).href+'?view=expert');
 await read(()=>{for(const [key,v]of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.1.4-P2',onlineSizingBasis:'dual',deploymentMode:'local1az',environmentType:'poc',businessManagementNodes:3,businessGtmReplicasPerGroup:3,cnReferenceQpsPerCore:2000,dnReferenceQps:10000,gtmInstanceCores:4,gtmInstanceMemory:16,gtmInstanceSource:'Synthetic demand',managementInstanceCores:4,managementInstanceMemory:16,managementInstanceSource:'Synthetic demand'}))$(key).value=v;Object.assign(businessTenantSpecs[0],{dataTb:.2,qps:3000,transactionTps:100,dnLocalTxnTps:100,dnLocalQps:3000});render();});
 await check('no declaration means unknown votes; downloaded template leaves identities and qualifications unknown',async()=>{
  assert.match(await page.locator('#haGuide .membership-review').innerText(),/未导入分组件成员声明/);
  const t=await download('#productionReview [data-membership-template]','membership-template.json');assert.equal(t.replicaMembership.schema,'goldendb-component-membership-v1');assert.equal(t.replicaMembership.managementCatalog.serviceIds,null);assert(t.replicaMembership.groups.every(g=>g.members.every(v=>v.voter===null&&v.runtimeMemberId===null)&&g.arbitration.state==='unknown'));
  baseline=await read(()=>[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]);
  context=await read(()=>getProductionContext(latestDesignData));material=complete(context,t);
 });
 await check('real import matches 4 DN replicas against2 declared voters; MGR services stay separate',async()=>{
  await load(material);report=await read(()=>getMembershipReview(latestDesignData));assert(report.declarationsMatched,JSON.stringify(report.issues));
  const root=await read(()=>getProductionReport(latestDesignData));assert.equal(root.errorCount,0,JSON.stringify(root.issues));assert(!root.canDeploy);
  const dn=report.groups.find(g=>g.id==='TID1-DN-G1');assert.deepEqual([dn.memberCount,dn.dataReplicas,dn.declaredVoters,dn.declaredArbiters],[4,4,2,0]);assert.equal(report.groups.find(g=>g.id==='MGR/INSIGHT').declaredVoters,0);assert(report.groups.some(g=>g.id==='MGR/CM'));assert.equal(report.electionStatus,'未评估');
  const before=await read(()=>JSON.stringify(latestDesignData));await read(()=>getMembershipFaultRows(latestDesignData));assert.equal(await read(()=>JSON.stringify(latestDesignData)),before);
 });
 await check('unknown vote and unknown arbitration stay unevaluated; unplanned arbiter blocks and revokes counts',async()=>{
  const pending=structuredClone(material);pending.replicaMembership.groups[0].members[0].voter=null;await load(pending);let r=await read(()=>getMembershipReview(latestDesignData));assert.equal(r.groups[0].declaredVoters,null);assert.equal(r.status,'未评估');
  await download('#downloadExcelBtn','membership-unknown.xlsx');await fs.writeFile(path.join(out,'membership-unknown-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
  const unknown=structuredClone(material);unknown.replicaMembership.groups[0].arbitration={state:'unknown',source:null,members:null};await load(unknown);assert.equal(await read(()=>getMembershipReview(latestDesignData).groups[0].declaredArbiters),null);
  const bad=structuredClone(material);bad.replicaMembership.groups[0].arbitration={state:'recorded',source:'Synthetic claim without deployed arbiter',members:[{instanceId:'UNPLANNED',runtimeMemberId:'A1',voter:true,dataTb:0}]};await load(bad);r=await read(()=>getMembershipReview(latestDesignData));assert.equal(r.status,'阻断');assert(r.groups.every(g=>g.declaredVoters===null));assert.match(await page.locator('#haGuide .membership-review').innerText(),/未进入当前部署/);
  await load(material);
 });
 await check('actual workbook, fault JSON and gate JSON carry same declarations without production approval',async()=>{
  await download('#downloadExcelBtn','membership.xlsx');await fs.writeFile(path.join(out,'membership-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
  const j=await download('#downloadFaultDiagnostics','membership-diagnostic.json');assert.deepEqual(j.membershipReview,report);assert(j.membershipFaults.length>0);assert(j.membershipFaults.every(r=>r.status.includes('实际选主未评估')));
  const gate=await download('#productionReview [data-report]','membership-gate.json');assert(gate.report.membershipReport.declarationsMatched);assert(!gate.report.canDeploy&&!gate.report.membershipReport.authenticated);assert.equal(gate.material.replicaMembership.groups[0].members[0].voter,true);
  await fs.writeFile(path.join(out,'imported-material.json'),JSON.stringify(material));await fs.writeFile(path.join(out,'current-context.json'),JSON.stringify(context));
  assert.deepEqual(await read(()=>[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]),baseline);
 });
 await check('changed design revision or inventory withdraws previous counts; clear and invalid plan hide stale results',async()=>{
  const stale=structuredClone(material);stale.design.revision='r2';await load(stale);assert.equal(await read(()=>getMembershipReview(latestDesignData).status),'阻断');assert.equal(await read(()=>getMembershipReview(latestDesignData).groups[0].declaredVoters),null);
  const changed=structuredClone(material);changed.evidence.find(e=>e.id==='ha').sha256='b'.repeat(64);await load(changed);assert.equal(await read(()=>getMembershipReview(latestDesignData).status),'阻断');assert.equal(await read(()=>getMembershipReview(latestDesignData).groups[0].declaredVoters),null);
  await load(material);await page.locator('#productionReview [data-clear]').click();assert.match(await page.locator('#haGuide .membership-review').innerText(),/未导入/);
  await load(material);await page.locator('#planningBuild').fill('');assert.equal(await page.locator('#haGuide .membership-review').count(),0);await page.locator('#planningBuild').fill('6.1.4-P2');assert.equal(await read(()=>getMembershipReview(latestDesignData).status),'声明成员已核对，选主未认证');
 });
 await check('rule text is escaped and expands within mobile tablet desktop widths',async()=>{
  const long=structuredClone(material);long.replicaMembership.policies[0].source='<img src=x>'+('LONG'.repeat(200));await load(long);
  const panel=page.locator('#haGuide .membership-review');await panel.locator(':scope > details > summary').click();assert.equal(await panel.locator('img').count(),0);assert.match(await panel.innerText(),/数据副本 4；声明投票成员 2/);
  for(const width of [390,875,1440]){await page.setViewportSize({width,height:1000});assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await panel.screenshot({path:path.join(out,`membership-${width}.png`)});}
  await panel.locator('summary').filter({hasText:'策略 POLICY-DN：'}).click();assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await panel.screenshot({path:path.join(out,'membership-rules-1440.png')});await panel.locator(':scope > details > summary').click();await load(material);
 });
 await check('reverse template retains complete expected catalogue, partial placement cannot become a matched declaration',async()=>{
  await page.locator('#designModule').selectOption('reverse');const t=await download('#productionReview [data-membership-template]','reverse-membership-template.json');const c=await read(()=>getProductionContext(latestDesignData));const raw=fill(c,complete(c,t));
  // fill/complete produce declarations only; actual missing reverse members must still block this path.
  const m=complete(c,t);m.replicaMembership=raw;await load(m);const r=await read(()=>getMembershipReview(latestDesignData));assert.equal(r.status,'阻断');assert(r.issues.some(i=>i.code==='membership-placement'));assert(!r.declarationsMatched);
 });
 await page.goto(pathToFileURL(path.resolve('fixed-constraints.html')).href);
 await check('fixed60 keeps212 components; statement groups do not turn six management units into six universal votes',async()=>{
  const t=await download('#productionReview [data-membership-template]','fixed-membership-template.json');const c=await read(()=>GoldenDBFixedView.context(GoldenDBFixedView.getCurrent()));const m=complete(c,t);await load(m,true);
  const r=await read(()=>GoldenDBFixedView.membershipReview(GoldenDBFixedView.getCurrent()));assert(r.declarationsMatched,JSON.stringify(r.issues));assert.equal(r.groups.filter(g=>g.type==='DN').length,28);assert.equal(r.groups.find(g=>g.id==='MGR/CM').declaredVoters,6);assert.equal(r.groups.find(g=>g.id==='MGR/INSIGHT').declaredVoters,0);
  const j=await download('#downloadJson','fixed-membership.json');assert.equal(j.total,212);assert.equal(j.hosts.length,60);assert.deepEqual(j.membershipReview,r);const dn=j.membershipFaults.filter(x=>x.groupId==='T1-DN-G1'&&x.domain.startsWith('规划中心'));assert.deepEqual(dn.map(x=>[x.data,x.voters]),[[3,2],[3,1]]);
  await download('#downloadReport','fixed-membership.html');const actual=await browser.newPage();await actual.goto(pathToFileURL(path.join(out,'fixed-membership.html')).href);assert.equal(await actual.locator('.fixed-host-deployment tbody tr').count(),60);assert.match(await actual.locator('.membership-review').innerText(),/选主未认证/);await actual.close();
  for(const width of [390,1440]){await page.setViewportSize({width,height:1000});assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.locator('#faultDiagnostics .membership-review').screenshot({path:path.join(out,`fixed-membership-${width}.png`)});}
  await page.locator('#serverCount').fill('58');assert.equal(await page.locator('#faultDiagnostics .membership-review').count(),0);
 });
}finally{await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));await browser.close();}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));assert.deepEqual(errors,[]);assert(results.every(r=>r.pass));
