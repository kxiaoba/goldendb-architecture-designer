import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-d1');await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const read=fn=>page.evaluate(fn);
async function check(name,fn){try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}}
async function download(selector,file){const pending=page.waitForEvent('download');await page.locator(selector).click();const d=await pending;assert.match(d.suggestedFilename(),/^不可采购草稿/);await d.saveAs(path.join(out,file));}
async function load(material){await page.locator('#productionReview [data-file]').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(material))});await page.waitForFunction(expected=>JSON.stringify(GoldenDBProductionView.material(getProductionContext(latestDesignData)))===expected,JSON.stringify(material));}
let original,material,forwardReport;
try{
 await page.goto(pathToFileURL(path.resolve('index.html')).href+'?view=expert');
 await read(()=>{$('planningProduct').value='v6-distributed';$('planningBuild').value='6.1.4-P2';$('deploymentMode').value='twoSiteThreeDc';$('onlineSizingBasis').value='converted';$('sqlPerTxn').value=20;$('sqlPerTxnSource').value='Synthetic paired-count regression';render();});
 await check('forward counts DN/GTM/MGR independently and preserves original placement and snapshot',async()=>{
  const value=await read(()=>{const before=JSON.stringify(latestDesignData),r=getFaultDomainAudit(latestDesignData);return {r,changed:before!==JSON.stringify(latestDesignData),totals:[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]};});
  assert(!value.changed);original=value.totals;forwardReport=value.r;
  const g=forwardReport.rows.filter(x=>x.groupId==='TID1-DN-G1'&&x.domainKind==='planned-zone');
  assert.deepEqual(g.map(x=>x.remaining),[2,3,3]);assert(g.every(x=>x.referenceMajority===3&&x.electionStatus==='未评估'));
  assert.equal(forwardReport.groups.find(x=>x.type==='GTM').expected,5);assert.equal(forwardReport.groups.find(x=>x.type==='MGR').expected,5);assert(forwardReport.rows.filter(x=>x.type==='MGR').every(x=>x.referenceMajority===null));
  assert.match(await page.locator('#haGuide .fault-diagnostics').textContent(),/管理部署单元不套多数公式/);
 });
 await check('actual full JSON and Excel share every diagnostic row with explicit hypotheses',async()=>{
  await download('#downloadFaultDiagnostics','forward-fault-domains.json');
  const j=JSON.parse(await fs.readFile(path.join(out,'forward-fault-domains.json'),'utf8'));assert.deepEqual(j.report,forwardReport);assert(!j.report.authenticated&&!j.report.canDeploy);
  await download('#downloadExcelBtn','fault-domains.xlsx');await fs.writeFile(path.join(out,'fault-domains-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
  await fs.writeFile(path.join(out,'forward-report.json'),JSON.stringify(forwardReport));
 });
 await check('complete declared physical mapping adds rack/AZ/DC without inferring city or votes',async()=>{
  material=await read(()=>{const c=getProductionContext(latestDesignData),m=GoldenDBProductionContract.template(c);m.topology.clusters=[{id:'C'}];m.topology.dcs=[{id:'D0',region:'R'},{id:'D1',region:'R'}];m.topology.azs=[{id:'Z0',dcId:'D0'},{id:'Z1',dcId:'D0'},{id:'Z2',dcId:'D1'}];m.topology.racks=[0,1,2].map(i=>({id:'K'+i,azId:'Z'+i,powerDomain:'P'+i,networkDomain:'N'+i}));m.topology.hosts=c.hostZones.map(h=>({id:h.id,physicalId:'SYN-'+h.id,clusterId:'C',azId:'Z'+h.zone,rackId:'K'+h.zone}));return m;});
  await load(material);const r=await read(()=>getFaultDomainAudit(latestDesignData));assert.match(r.physicalStatus,/结构完整/);
  const g=r.rows.filter(x=>x.groupId==='TID1-DN-G1'&&x.domainKind==='dc');assert.deepEqual(g.map(x=>x.remaining),[1,3]);assert(g.every(x=>x.electionStatus==='未评估'&&x.basis.includes('未认证')));
  assert(!r.rows.some(x=>x.domainKind==='city'));assert.equal(r.actualVoters,null);assert.equal(r.actualArbitrators,null);
  await download('#downloadExcelBtn','physical-fault-domains.xlsx');await fs.writeFile(path.join(out,'physical-fault-domains-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
  await fs.writeFile(path.join(out,'physical-report.json'),JSON.stringify(r));
 });
 await check('missing or stale physical mapping withdraws physical results while retaining logical counts',async()=>{
  const missing=structuredClone(material);missing.topology.hosts.pop();await load(missing);
  let r=await read(()=>getFaultDomainAudit(latestDesignData));assert.equal(r.physicalStatus,'物理映射异常');assert(!r.rows.some(x=>x.domainKind==='dc'));assert.equal(r.rows.filter(x=>x.domainKind==='planned-zone').length,forwardReport.rows.filter(x=>x.domainKind==='planned-zone').length);
  const stale=structuredClone(material);stale.design.snapshot.staleRevision='previous';await load(stale);r=await read(()=>getFaultDomainAudit(latestDesignData));assert.equal(r.physicalStatus,'材料未绑定当前规划');assert(!r.rows.some(x=>x.domainKind==='dc'));assert.match(await page.locator('#haGuide .fault-diagnostics').innerText(),/快照不匹配/);
  await page.locator('#productionReview [data-clear]').click();r=await read(()=>getFaultDomainAudit(latestDesignData));assert.equal(r.physicalStatus,'待补完整物理映射');
  assert.deepEqual(await read(()=>[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]),original);
 });
 await check('reverse incomplete groups use full expected catalogue, no false majority from partial placement',async()=>{
  await page.locator('#designModule').selectOption('reverse');await read(()=>{$('planningProduct').value='v6-distributed';$('planningBuild').value='6.1.4-P2';render();});
  const r=await read(()=>getFaultDomainAudit(latestDesignData));assert(r.groups.some(g=>!g.complete));assert(r.rows.filter(x=>!x.complete).every(x=>x.referenceState==='不可对照（落位未齐）'||x.type==='MGR'));
  await download('#downloadFaultDiagnostics','reverse-fault-domains.json');
  await download('#downloadExcelBtn','reverse-fault-domains.xlsx');await fs.writeFile(path.join(out,'reverse-fault-domains-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
  await page.locator('#designModule').selectOption('business');await page.locator('#planningBuild').fill('');assert.equal(await page.locator('#downloadFaultDiagnostics').count(),0);await page.locator('#planningBuild').fill('6.1.4-P2');assert.equal(await page.locator('#downloadFaultDiagnostics').count(),1);
 });
 await check('mobile tablet desktop disclosures scroll internally and escape long labels',async()=>{
  await read(()=>{businessTenantSpecs[0].name='<script>'+('LONG'.repeat(70));render();});
  for(const width of [390,875,1440]){
   await page.setViewportSize({width,height:1000});const panel=page.locator('#haGuide .fault-diagnostics');await panel.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,`fault-summary-${width}.png`)});await panel.locator('summary').filter({hasText:'展开分组件计数'}).click();
   assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await panel.screenshot({path:path.join(out,`fault-domains-${width}.png`)});await panel.locator('summary').filter({hasText:'展开分组件计数'}).click();
  }
  assert.equal(await page.locator('#haGuide script').count(),0);assert((await page.locator('#haGuide .fault-diagnostics > ul').innerText()).length<1600);assert.match(await page.locator('#haGuide .fault-diagnostics > ul').innerText(),/TID1-DN-G/);
 });
 await page.goto(pathToFileURL(path.resolve('fixed-constraints.html')).href);
 await check('fixed60 uses shared diagnostics, 212components and planned3+3 keep election unknown',async()=>{
  const x=await read(()=>{const r=GoldenDBFixedView.getCurrent();return {total:r.total,summary:r.summary,report:GoldenDBFixedView.faultAudit(r)};});
  assert.equal(x.total,212);assert.deepEqual(x.summary,{DN:168,CN:18,GTM:18,'管理':6,'运维CN':2});
  assert.equal(x.report.groups.length,32);assert(x.report.groups.every(g=>g.complete));
  const dn=x.report.rows.filter(r=>r.type==='DN'&&r.domainKind==='planned-zone');assert.equal(dn.length,56);assert(dn.every(r=>r.remaining===3&&r.referenceMajority===4&&r.electionStatus==='未评估'));
  assert(x.report.rows.filter(r=>r.type==='MGR').every(r=>r.referenceMajority===null));
  await download('#downloadJson','fixed-fault-domains.json');const j=JSON.parse(await fs.readFile(path.join(out,'fixed-fault-domains.json'),'utf8'));assert.deepEqual(j.faultDomainDiagnostics,x.report);
  await download('#downloadReport','fixed-fault-domains.html');const h=await fs.readFile(path.join(out,'fixed-fault-domains.html'),'utf8');assert.match(h,/分组件故障域诊断/);assert.match(h,/管理部署单元不套多数公式/);assert.match(h,/不可采购草稿/);const rendered=await browser.newPage();await rendered.goto(pathToFileURL(path.join(out,'fixed-fault-domains.html')).href);assert.equal(await rendered.locator('.fixed-host-deployment tbody tr').count(),60);await rendered.close();
 });
 await check('fixed view invalidates diagnostics with input changes; responsive disclosure fits',async()=>{
  const m=await read(()=>{const c=GoldenDBFixedView.context(GoldenDBFixedView.getCurrent()),m=GoldenDBProductionContract.template(c);m.topology.clusters=[{id:'C'}];m.topology.dcs=[{id:'D0',region:'R'},{id:'D1',region:'R'}];m.topology.azs=[0,1].map(i=>({id:'Z'+i,dcId:'D'+i}));m.topology.racks=[0,1].map(i=>({id:'K'+i,azId:'Z'+i,powerDomain:'P'+i,networkDomain:'N'+i}));m.topology.hosts=c.hostZones.map(h=>({id:h.id,physicalId:'SYN-'+h.id,clusterId:'C',azId:'Z'+h.zone,rackId:'K'+h.zone}));return m;});await page.locator('#productionReview [data-file]').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(m))});await page.waitForFunction(()=>GoldenDBFixedView.faultAudit(GoldenDBFixedView.getCurrent()).physicalStatus.includes('结构完整'));assert.match(await page.locator('#faultDiagnostics').textContent(),/声明，未认证/);
  for(const width of [390,875,1440]){await page.setViewportSize({width,height:1000});await page.locator('#faultDiagnostics').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,`fixed-summary-${width}.png`)});await page.locator('#faultDiagnostics summary').filter({hasText:'展开分组件计数'}).click();assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.locator('#faultDiagnostics').screenshot({path:path.join(out,`fixed-fault-domains-${width}.png`)});await page.locator('#faultDiagnostics summary').filter({hasText:'展开分组件计数'}).click();}
  await page.locator('#serverCount').fill('58');assert.match(await page.locator('#faultDiagnostics').textContent(),/等待有效计算/);await page.locator('#run').click();const r=await read(()=>GoldenDBFixedView.faultAudit(GoldenDBFixedView.getCurrent()));assert(r.groups.every(g=>!g.complete));assert(!r.rows.some(x=>x.referenceState==='条件下数量足够'));
 });
}finally{await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));await browser.close();}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));assert.deepEqual(errors,[]);assert(results.every(r=>r.pass));
