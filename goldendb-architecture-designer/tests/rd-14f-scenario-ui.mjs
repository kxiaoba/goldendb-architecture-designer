import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const root=fileURLToPath(new URL('../',import.meta.url));
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14f');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:960}});
page.setDefaultTimeout(10000);
const results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const url=name=>pathToFileURL(path.join(root,name)).href;
const entry=()=>page.evaluate(()=>getProductionContext(latestDesignData));
const gate=()=>page.evaluate(()=>getProductionReport(latestDesignData));
const controls='#productionReview ';
async function check(name,run){
  try{await run();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});console.error(name,error.message);}
}
async function download(selector,file){
  const pending=page.waitForEvent('download',{timeout:8000});
  await page.locator(selector).click();
  const result=await pending;
  assert.match(result.suggestedFilename(),/^不可采购草稿/);
  const dest=path.join(out,file);
  await result.saveAs(dest);
  if(file.endsWith('.json'))return JSON.parse(await fs.readFile(dest,'utf8'));
}
async function importReview(material){
  await page.locator(controls+'[data-file]').setInputFiles({name:'synthetic-r8-r9.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify(material))});
  await page.waitForFunction(t=>JSON.stringify(GoldenDBProductionView.material(getProductionContext(latestDesignData)))===t,JSON.stringify(material));
}
let material,base;
try{
  await page.goto(url('index.html')+'?inputs=all');
  await page.evaluate(()=>{
    resetForm();
    for(const [k,v]of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.2.1-test',dbShape:'distributed',
      deploymentMode:'local2az',environmentType:'production',onlineSizingBasis:'dual',years:0,
      cnReferenceQpsPerCore:1500,dnReferenceQps:10000,gtmInstanceCores:4,gtmInstanceMemory:16,gtmInstanceSource:'Synthetic resource',
      managementInstanceCores:4,managementInstanceMemory:16,managementInstanceSource:'Synthetic resource'}))$(k).value=v;
    Object.assign(businessTenantSpecs[0],{dataTb:.5,qps:9200,transactionTps:825,dnLocalTxnTps:100,dnLocalQps:9000});
    render();
  });
  await check('main-page template uses live DN Group IDs and leaves policy and observations empty',async()=>{
    base=await entry();
    assert(base.components.some(c=>c.type==='DN'));
    const t=await download(controls+'[data-scenario-constraints-template]','table-metro-template.json');
    assert.deepEqual(t.design.snapshot,base.snapshot);
    assert.deepEqual(t.scenarioConstraints.tables.items[0].groups.map(x=>x.groupId),base.replicaGroups.filter(g=>g.type==='DN').map(g=>g.id));
    assert.equal(t.scenarioConstraints.tables.items[0].maxRowsPerGroup,null);
    assert.equal(t.scenarioConstraints.tables.items[0].groups[0].rows,null);
    assert.deepEqual(t.scenarioConstraints.metro.items,[]);
    const report=await gate();
    assert(report.issues.some(i=>i.path==='$.scenarioConstraints.tables'));
    assert(report.issues.some(i=>i.path==='$.scenarioConstraints.metro'));
    material=t;
  });
  await check('normal import detects worst Group and hot key; page, JSON and both workbook outputs retain the reason without changing sizing',async()=>{
    Object.assign(material.design,{id:'RD14F-SYNTHETIC',revision:'r1',environmentId:'synthetic-test'});
    const e=material.evidence.find(x=>x.category==='capacity');
    Object.assign(e,{designId:material.design.id,revision:material.design.revision,environmentId:material.design.environmentId,
      targetVersion:material.design.targetVersion,source:'synthetic://capacity-run',sourceVersion:'v1',sha256:'a'.repeat(64),
      collectedAt:'2026-10-01T00:00:00Z',validUntil:'2099-10-01T00:00:00Z',owner:'synthetic',limitations:'Synthetic test only',result:'pass'});
    const r8=material.scenarioConstraints.tables;
    r8.scopeSource='Selected synthetic critical orders table';r8.evidenceIds=[e.id];
    const table=r8.items[0];
    assert.equal(table.groups.length,2);
    Object.assign(table,{tableId:'<orders>',partitionKey:'synthetic account key',mappingVersion:'r1',asOf:'2026-09-30T00:00:00Z',
      totalRows:120000000,maxRowsPerGroup:100000000,limitSource:'Synthetic project threshold',hotKeyAssessment:'listed',
      hotKeys:[{keyId:'synthetic-heavy-key',groupId:table.groups[0].groupId,rows:105000000}]});
    table.groups[0].rows=110000000;table.groups[1].rows=10000000;
    await importReview(material);
    assert.deepEqual((await entry()).snapshot,base.snapshot);
    const r=await gate();
    assert(r.issues.some(i=>i.code==='scenario-group-over-limit'));
    assert(r.issues.some(i=>i.code==='scenario-hot-key-over-limit'));
    assert.equal(r.scenarioReport.tables[0].hottestGroupRows,110000000);
    assert.equal(r.scenarioReport.tables[0].status,'阻断');
    assert(!r.canDeploy);
    assert.match(await page.locator(controls+'[data-result]').textContent(),/超过项目上限 100000000 行/);
    assert.equal(await page.locator(controls+'orders').count(),0);
    const exported=await download(controls+'[data-report]','table-metro-review.json');
    assert.equal(exported.report.scenarioReport.tables[0].maxHotKeyRows,105000000);
    assert.equal(exported.report.canDeploy,false);
    await download('#downloadExcelBtn','table-review-full.xlsx');
    await download('#downloadConciseExcelBtn','table-review-concise.xlsx');
  });
  await check('changing planning parameters refuses stale review; clearing withdraws the old table',async()=>{
    await page.locator('#planningBuild').fill('6.2.2-test');
    const old=await gate();
    assert(old.issues.some(i=>i.code==='snapshot'||i.code==='planning-product-mismatch'));
    assert(!old.canDeploy);
    await page.locator(controls+'[data-clear]').click();
    assert.equal((await gate()).scenarioReport.tables.length,0);
  });
  await check('browser uses current route and membership modules for the real synthetic R9 input',async()=>{
    const fixture=JSON.parse(await fs.readFile(path.join(out,'..','core','rd-14f-scenario-constraints','metro-case.json'),'utf8'));
    const compared=await page.evaluate(({context,material})=>{
      const ready=GoldenDBProductionContract.evaluate(material,context,'2026-11-28T00:00:00Z');
      material.scenarioConstraints.metro.items[0].observation.timeouts=11;
      const exceeded=GoldenDBProductionContract.evaluate(material,context,'2026-11-28T00:00:00Z');
      return {ready:ready.scenarioReport.metro[0],canDeploy:ready.canDeploy,issues:exceeded.issues};
    },fixture);
    assert.equal(compared.ready.status,'声明条件满足，待独立核验');
    assert.deepEqual([compared.ready.rttMs,compared.ready.maxRttMs,compared.ready.successful],[4,4,1990]);
    assert(!compared.canDeploy&&compared.issues.some(i=>i.code==='scenario-timeout-over-budget'));
    await fs.writeFile(path.join(out,'browser-metro-cases.json'),JSON.stringify(compared,null,2));
  });
  await check('review renders on 390 and 1440 px and fixed 60 still yields 212 components',async()=>{
    await page.goto(url('fixed-constraints.html'));
    const t=await download(controls+'[data-scenario-constraints-template]','fixed-template.json');
    assert.equal(t.scenarioConstraints.tables.items.length,3);
    const current=await page.evaluate(()=>GoldenDBFixedView.getCurrent());
    assert.equal(current.hosts.length,60);
    assert.equal(current.total,212);
    assert(!current.productionReview.canDeploy);
    for(const width of [390,1440]){
      await page.setViewportSize({width,height:960});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await page.locator(controls+'[data-scenario-constraints-template]').screenshot({path:path.join(out,'scenario-control-'+width+'.png')});
    }
  });
}finally{
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
