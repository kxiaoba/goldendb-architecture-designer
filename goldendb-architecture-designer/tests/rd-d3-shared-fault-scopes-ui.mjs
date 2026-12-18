import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),scopeApi=require('../shared-fault-scopes.js'),memberApi=require('../component-membership.js'),{fill:fillMembers}=require('./rd-d2-membership-fixture.cjs'),{fill:fillScopes}=require('./rd-d3-shared-scopes-fixture.cjs'),{makeInfrastructure}=require('./infrastructure-fixture.cjs'),{fillCapabilities}=require('./capability-fixture.cjs');
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright'),out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-d3');await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),results=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
const read=fn=>page.evaluate(fn);
async function check(name,fn){try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}}
async function load(m,fixed=false){await page.locator('#productionReview [data-file]').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(m))});await page.waitForFunction(({value,fixed})=>{const c=fixed?GoldenDBFixedView.context(GoldenDBFixedView.getCurrent()):getProductionContext(latestDesignData);return JSON.stringify(GoldenDBProductionView.material(c))===value;},{value:JSON.stringify(m),fixed});}
async function download(selector,file){const pending=page.waitForEvent('download');await page.locator(selector).click();const d=await pending;assert.match(d.suggestedFilename(),/^不可采购草稿/);await d.saveAs(path.join(out,file));return file.endsWith('.json')?JSON.parse(await fs.readFile(path.join(out,file),'utf8')):null;}
function complete(c,m){
 Object.assign(m.design,{id:'RD-D3-SYNTHETIC',revision:'r1',environmentId:'isolated-synthetic',productId:'goldendb-v6',targetVersion:'6.1.4-P2'});
 const zs=[...new Set(c.hostZones.map(h=>h.zone))];m.topology.clusters=[{id:'C'}];m.topology.dcs=zs.map(z=>({id:'D'+z,region:'R'}));m.topology.azs=zs.map(z=>({id:'Z'+z,dcId:'D'+z}));m.topology.racks=zs.map(z=>({id:'K'+z,azId:'Z'+z,powerDomain:'P'+z,networkDomain:'N'+z}));m.topology.hosts=c.hostZones.map(h=>({id:h.id,physicalId:'SYN-'+h.id,clusterId:'C',azId:'Z'+h.zone,rackId:'K'+h.zone}));
 m.evidence.forEach(e=>Object.assign(e,{designId:m.design.id,revision:'r1',environmentId:m.design.environmentId,targetVersion:m.design.targetVersion,source:'synthetic://'+e.id,sourceVersion:'v1',sha256:'a'.repeat(64),collectedAt:'2026-10-01T00:00:00Z',validUntil:'2099-01-01T00:00:00Z',owner:'fixture',result:'pass',limitations:'Synthetic declarations, no actual product/facility verification'}));
 m.infrastructure=makeInfrastructure(c,m.design.targetVersion);m.infrastructure.hosts.forEach(h=>Object.assign(h,{cpuPhysicalCores:1024,memoryGiB:8192,dataUsableGiB:100000}));fillCapabilities(m,c);m.replicaMembership=fillMembers(c,m);m.sharedFaultScopes=fillScopes(c,m);return m;
}
let material,context,baseline,report;
try{
 await page.goto(pathToFileURL(path.resolve('index.html')).href+'?view=expert');
 await read(()=>{for(const [key,v]of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.1.4-P2',onlineSizingBasis:'dual',deploymentMode:'local1az',environmentType:'poc',businessPocCnLimit:1,businessPocTenantCnLimit:1,businessManagementNodes:3,businessGtmReplicasPerGroup:3,cnReferenceQpsPerCore:2000,dnReferenceQps:10000,gtmInstanceCores:4,gtmInstanceMemory:16,gtmInstanceSource:'Synthetic demand',managementInstanceCores:4,managementInstanceMemory:16,managementInstanceSource:'Synthetic demand'}))$(key).value=v;Object.assign(businessTenantSpecs[0],{dataTb:.2,qps:3000,transactionTps:100,dnLocalTxnTps:100,dnLocalQps:3000});render();});
 await check('blank scope remains unknown; actual template preserves other materials and invents no cities',async()=>{
  assert.match(await page.locator('#haGuide .shared-scope-review').innerText(),/尚未导入/);
  const t=await download('#productionReview [data-shared-scope-template]','scope-template.json');assert.deepEqual(t.sharedFaultScopes.domains,[]);assert.deepEqual(t.sharedFaultScopes.scenarios,[]);assert.deepEqual(t.sharedFaultScopes.evidenceIds,[]);
  context=await read(()=>getProductionContext(latestDesignData));baseline=await read(()=>[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]);assert.equal(context.hostIds.length,9);material=complete(context,t);
 });
 await check('power3 and network3 are exposures, combined5; one explicit city covers all9 hosts',async()=>{
  await load(material);report=await read(()=>getSharedScopeReview(latestDesignData));assert(report.declarationsMatched,JSON.stringify(report.issues));assert.deepEqual(report.cases.map(s=>[s.knownExposure,s.outside]),[[3,6],[3,6],[9,0],[5,4]]);
  const root=await read(()=>getProductionReport(latestDesignData));assert.equal(root.errorCount,0,JSON.stringify(root.issues));assert(root.membershipReport.declarationsMatched);assert(!root.canDeploy);
  assert.match(await page.locator('#haGuide .shared-scope-review').innerText(),/覆盖全部规划主机/);assert.match(await page.locator('#haGuide .shared-scope-review').innerText(),/曝险不等于节点失效/);
  assert(report.cases.every(c=>!Object.hasOwn(c,'unavailableHostIds')));const dn=report.rows.find(r=>r.caseId==='COMBINED'&&r.groupId==='TID1-DN-G1');assert.deepEqual([dn.total,dn.exposedKnown,dn.outside],[4,3,1]);
  const projected=await read(()=>getSharedMemberExposure(latestDesignData));const p=projected.find(v=>v.caseId==='COMBINED'&&v.groupId==='TID1-DN-G1');assert.deepEqual([p.exposedVoters,p.outsideVoters],[1,1]);
 });
 await check('partial domain coverage keeps known lower bound and withdraws outside quantity',async()=>{
  const p=structuredClone(material);p.sharedFaultScopes.domains[0].coverage='unknown';await load(p);const r=await read(()=>getSharedScopeReview(latestDesignData));assert.equal(r.cases[0].knownExposure,3);assert.equal(r.cases[0].outside,null);assert.equal(r.cases[1].outside,6);assert.match(await page.locator('#haGuide .shared-scope-review').innerText(),/声明曝险下界/);
  await download('#downloadExcelBtn','shared-partial.xlsx');await fs.writeFile(path.join(out,'shared-partial-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));await load(material);
 });
 await check('aliases deduplicate; contradictory canonical identities revoke scope and prior member statements',async()=>{
  const good=structuredClone(material),alias={...structuredClone(good.sharedFaultScopes.domains[0]),id:'ALIAS'};good.sharedFaultScopes.domains.push(alias);good.sharedFaultScopes.scenarios[0].domainIds=['UPS-A','ALIAS'];await load(good);assert.equal(await read(()=>getSharedScopeReview(latestDesignData).cases[0].knownExposure),3);
  const bad=structuredClone(good);bad.sharedFaultScopes.domains.at(-1).subjects=[{kind:'host',id:context.hostIds.at(-1)}];await load(bad);assert.equal(await read(()=>getSharedScopeReview(latestDesignData).status),'阻断');assert.equal(await read(()=>getSharedScopeReview(latestDesignData).cases.length),0);assert.equal(await read(()=>getMembershipReview(latestDesignData).declarationsMatched),false);await load(material);
 });
 await check('actual Excel, full diagnostic JSON and gate JSON share risk counts and unverified boundary',async()=>{
  await download('#downloadExcelBtn','shared-scopes.xlsx');await fs.writeFile(path.join(out,'shared-scopes-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
  const j=await download('#downloadFaultDiagnostics','shared-diagnostic.json');assert.deepEqual(j.sharedScopeReview,report);assert.equal(j.sharedScopeReview.independenceProven,false);assert(j.sharedMemberExposure.length>0);assert(!j.sharedScopeReview.canDeploy);
  const g=await download('#productionReview [data-report]','shared-gate.json');assert(g.report.sharedScopeReport.declarationsMatched);assert(!g.report.canDeploy);await fs.writeFile(path.join(out,'imported-material.json'),JSON.stringify(material));await fs.writeFile(path.join(out,'current-context.json'),JSON.stringify(context));
  assert.deepEqual(await read(()=>[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]),baseline);
 });
 await check('source digest change, clear, invalid plan and reverse cannot keep stale complete scope results',async()=>{
  const changed=structuredClone(material);changed.evidence.find(e=>e.id==='inventory').sha256='b'.repeat(64);await load(changed);assert.equal(await read(()=>getSharedScopeReview(latestDesignData).status),'阻断');await load(material);
  const excessive=structuredClone(material);excessive.evidence.push(...Array.from({length:1001-excessive.evidence.length},(_,i)=>({id:'EXTRA-'+i})));excessive.sharedFaultScopes.configuration=scopeApi.configuration(context,excessive);excessive.replicaMembership.configuration=memberApi.configuration(context,excessive);await load(excessive);assert.equal(await read(()=>getProductionReport(latestDesignData).sharedScopeReport),null);assert.equal(await read(()=>getSharedScopeReview(latestDesignData).status),'阻断');assert.equal(await read(()=>getSharedScopeReview(latestDesignData).cases.length),0);assert.equal(await read(()=>getMembershipReview(latestDesignData).declarationsMatched),false);await load(material);
  await page.locator('#productionReview [data-clear]').click();assert.match(await page.locator('#haGuide .shared-scope-review').innerText(),/尚未导入/);await load(material);await page.locator('#planningBuild').fill('');assert.equal(await page.locator('#haGuide .shared-scope-review').count(),0);await page.locator('#planningBuild').fill('6.1.4-P2');
  await page.locator('#designModule').selectOption('reverse');assert.equal(await read(()=>getSharedScopeReview(latestDesignData).declarationsMatched),false);await page.locator('#designModule').selectOption('business');assert.equal(await read(()=>getSharedScopeReview(latestDesignData).declarationsMatched),true);
 });
 await check('long scenario names and all scope details fit mobile tablet desktop without executing markup',async()=>{
  const long=structuredClone(material);long.sharedFaultScopes.scenarios[0].label='<img src=x>'+('LONG'.repeat(100));await load(long);const panel=page.locator('#haGuide .shared-scope-review');assert.equal(await panel.locator('img').count(),0);assert((await panel.locator(':scope > p').allTextContents()).every(t=>t.length<220));await panel.locator('summary').click();
  for(const width of [390,875,1440]){await page.setViewportSize({width,height:1000});assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await panel.screenshot({path:path.join(out,`shared-scopes-${width}.png`)});}await load(material);
 });
 await page.goto(pathToFileURL(path.resolve('fixed-constraints.html')).href);
 await check('same-city60-host case exposes all212 components, still no claim of node failure or recovery',async()=>{
  const t=await download('#productionReview [data-shared-scope-template]','fixed-scope-template.json'),c=await read(()=>GoldenDBFixedView.context(GoldenDBFixedView.getCurrent())),m=complete(c,t);
  m.sharedFaultScopes.domains=m.sharedFaultScopes.domains.filter(d=>d.kind!=='city'||d.id==='CITY-0');m.sharedFaultScopes.domains.find(d=>d.id==='CITY-0').subjects=m.topology.dcs.map(dc=>({kind:'dc',id:dc.id}));await load(m,true);
  const j=await download('#downloadJson','fixed-shared-scopes.json');assert.equal(j.total,212);assert.equal(j.hosts.length,60);const r=j.sharedScopeReview;assert(r.declarationsMatched,JSON.stringify(r.issues));const city=r.cases.find(v=>v.id==='CITY');assert.equal(city.knownExposure,60);assert.equal(city.outside,0);assert(city.allHostsExposed);assert.equal(r.rows.filter(v=>v.caseId==='CITY').reduce((n,v)=>n+v.exposedKnown,0),212);assert(!r.canDeploy&&!r.authenticated&&!r.independenceProven);
  await download('#downloadReport','fixed-shared-scopes.html');const actual=await browser.newPage();await actual.goto(pathToFileURL(path.join(out,'fixed-shared-scopes.html')).href);assert.equal(await actual.locator('.fixed-host-deployment tbody tr').count(),60);assert.match(await actual.locator('.shared-scope-review').innerText(),/覆盖全部规划主机/);await actual.close();
  for(const width of [390,1440]){await page.setViewportSize({width,height:1000});assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.locator('#faultDiagnostics .shared-scope-review').screenshot({path:path.join(out,`fixed-shared-scopes-${width}.png`)});}await fs.writeFile(path.join(out,'fixed-material.json'),JSON.stringify(m));await page.locator('#serverCount').fill('58');assert.equal(await page.locator('#faultDiagnostics .shared-scope-review').count(),0);
 });
}finally{await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));await browser.close();}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));assert.deepEqual(errors,[]);assert(results.every(r=>r.pass));
