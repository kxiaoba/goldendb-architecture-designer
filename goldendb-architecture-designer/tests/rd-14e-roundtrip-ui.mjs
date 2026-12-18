import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const root=fileURLToPath(new URL('../',import.meta.url));
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14e');
const fixture=path.join(out,'..','fixtures');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const context=await browser.newContext({acceptDownloads:true,offline:true,viewport:{width:1440,height:980}});
const page=await context.newPage();
page.setDefaultTimeout(8000);
const results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const open=name=>page.goto(pathToFileURL(path.join(root,name)).href+(name==='index.html'?'?inputs=all':''));
async function check(name,run){
  try{await run();results.push({name,pass:true});}
  catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}
}
async function save(name,value){await fs.writeFile(path.join(out,name),JSON.stringify(value,null,2)+'\n');}
async function download(selector,name){
  const pending=page.waitForEvent('download',{timeout:7000});
  await page.locator(selector).click({timeout:7000});
  const d=await pending;
  await d.saveAs(path.join(out,name));
  if(name.endsWith('.json'))return JSON.parse(await fs.readFile(path.join(out,name),'utf8'));
}
async function loadIntake(name){
  await page.locator('#intakeFile').setInputFiles(path.join(fixture,name+'.xlsx'));
  await page.waitForFunction(()=>!GoldenDBBusinessIntakeView.pending());
  return page.evaluate(()=>GoldenDBBusinessIntakeView.report());
}
async function loadMapping(name){
  await page.locator('#businessMappingFile').setInputFiles(path.join(fixture,name+'.xlsx'));
  await page.waitForFunction(()=>!GoldenDBBusinessMappingView.pending());
}
async function openPlanner(){
  await open('index.html');
  return page.evaluate(()=>{
    resetForm();
    for(const [k,v] of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.2.1-test',
      dbShape:'distributed',deploymentMode:'twoSiteThreeDc',onlineSizingBasis:'dual',years:0,
      cnReferenceQpsPerCore:1500,dnReferenceQps:10000}))$(k).value=v;
    Object.assign(businessTenantSpecs[0],{dataTb:.5,qps:9000,transactionTps:800,dnLocalTxnTps:100,
      dnLocalQps:9000,cnSizingMode:'manual',cnCores:16,cnMemoryGb:64,cnPerAzManual:true,cnPerAz:4,
      replicaCount:4,followReplicaRecommendation:true});
    render();
    $('businessMappingPanel').open=true;
    return businessTenantSpecs[0].tenantId;
  });
}
async function preview(target){
  if(target)await page.locator('[data-business-source-id="000001"]').selectOption(target);
  await page.locator('#previewBusinessMapping').click();
  return page.evaluate(()=>GoldenDBBusinessMappingView.report());
}
async function loadOld(side){
  await page.locator('#'+side+'File').setInputFiles(path.join(fixture,'rd14e-old-'+side+'.json'));
  await page.waitForFunction(side=>GoldenDBDrspView.state()[side]?.packageId,side);
}

try{
  await open('business-intake.html');
  await check('native WPS save retains independently edited values, areas, IDs, units, blanks, and zero',async()=>{
    const r=await loadIntake('rd14e-wps-native');
    assert(r.valid,JSON.stringify(r.issues));
    assert.equal(r.document.project.id,'000713');
    const [a,b]=r.document.tenants;
    assert.deepEqual([a.tenantId,a.capacity.unit,a.capacity.externalBackup,a.capacity.plannedTotal,a.online.tps,a.online.qps,a.intent.cnSpec.cores],
      ['000001','TB',0,undefined,825,9200,24]);
    assert.deepEqual([b.tenantId,b.capacity.unit,b.capacity.plannedYears,b.capacity.plannedTotal,b.batch.transactionTotal,b.intent.replicas.count],
      ['000002','TiB',0,3.2,0,8]);
    assert(r.issues.some(i=>i.location==='业务调研!E3'));
    await save('native-wps-precheck.json',r);
  });
  await check('native ZIP directory metadata does not relax the template member or directory checks',async()=>{
    for(const [name,location,message] of [
      ['rd14e-directory-with-data','_rels/',/目录项必须为空/],
      ['rd14e-unlisted-directory','xl/media/',/模板之外的部件/],
    ]){
      const r=await loadIntake(name);
      assert(!r.valid&&!r.document);
      assert.equal(r.issues[0].location,location);
      assert.match(r.issues[0].message,message);
      assert(await page.locator('#saveIntake').isDisabled());
    }
  });
  await check('WPS native bad-header worksheet still reports the altered cell precisely',async()=>{
    const r=await loadIntake('rd14e-wps-bad-header');
    assert(!r.valid&&!r.document);
    assert.equal(r.issues[0].location,'业务调研!A1');
    assert.match(r.issues[0].message,/表头/);
  });
  await check('native explicit formats still reject currency and misleading numeric style overrides at the referring cell',async()=>{
    for(const name of ['rd14e-applied-accounting','rd14e-explicit-percent']){
      const r=await loadIntake(name);
      assert(!r.valid&&!r.document);
      assert.equal(r.issues[0].location,'业务调研!F2');
      assert.match(r.issues[0].message,/普通数字格式/);
    }
  });
  await check('R1 keeps independently counted 15000 TPS and 12000 QPS without inferring a ratio or declaring error',async()=>{
    const r=await loadIntake('rd14e-r1');
    assert(r.valid,JSON.stringify(r.issues));
    assert.equal(r.document.tenants[0].online.tps,15000);
    assert.equal(r.document.tenants[0].online.qps,12000);
    assert.equal(r.document.tenants[0].online.dnLocalTps,100);
    assert(!r.productionApproved);
  });
  await check('R2 duplicate business ID and orphan intent locate the second or stale row',async()=>{
    for(const [name,cell] of [['duplicate-id','业务调研!A3'],['unmatched-intent','可选规划意图!A3']]){
      const r=await loadIntake(name);
      assert(!r.valid);
      assert.equal(r.issues[0].location,cell);
    }
  });
  await check('R10 declared batch leaves exact missing fields and cannot use a stale online candidate',async()=>{
    const r=await loadIntake('rd14e-r10');
    assert(r.valid&&!r.declarationComplete);
    assert.deepEqual(r.issues.filter(i=>i.path.includes('.batch.')).map(i=>i.location),
      ['业务调研!T2','业务调研!U2','业务调研!V2','业务调研!W2','业务调研!X2']);
    assert.equal(r.document.tenants[0].batch.state,'present');
    const target=await openPlanner();
    await loadMapping('rd14e-r10');
    assert(!(await preview(target)).mappingComplete);
    assert(await page.locator('#runBusinessTrial').isDisabled());
    assert.match(await page.locator('#businessMappingIssues').innerText(),/业务调研!W2/);
  });
  await check('R11 workbook coordinates survive upload, binding, mapping preview, reset and saved diagnostic',async()=>{
    const target=await openPlanner();
    await loadMapping('rd14e-r11');
    assert.match(await page.locator('#businessMappingIssues').innerText(),/业务调研!L2/);
    const r=await preview(target);
    assert(!r.mappingComplete&&!r.canApply);
    assert(await page.locator('#runBusinessTrial').isDisabled());
    assert.deepEqual(r.issues.filter(i=>i.path.endsWith('.source')).map(i=>i.location),['业务调研!L2','业务调研!R2']);
    assert.match(await page.locator('#businessMappingIssues').innerText(),/业务调研!R2/);
    const exportReport=await download('#saveBusinessMapping','r11-saved-diagnostic.json');
    assert.equal(exportReport.issues.find(i=>i.path.endsWith('.capacity.source')).location,'业务调研!L2');
    await page.locator('[data-business-source-id="000001"]').selectOption('');
    assert.match(await page.locator('#businessMappingIssues').innerText(),/业务调研!L2/);
    assert.equal(await page.evaluate(()=>businessTenantSpecs[0].transactionTps),800);
  });
  await check('native WPS single-tenant XLSX through confirm and actual workbook plus cluster package export',async()=>{
    const target=await openPlanner();
    await loadMapping('rd14e-wps-single');
    const mapped=await preview(target);
    assert(mapped.mappingComplete,JSON.stringify(mapped.issues));
    await page.locator('#runBusinessTrial').click();
    await page.waitForFunction(()=>GoldenDBBusinessTrialView.report());
    const trial=await page.evaluate(()=>GoldenDBBusinessTrialView.report());
    assert(trial.summary?.completePlacement,JSON.stringify(trial.checks));
    assert(!trial.effects.some(e=>e.object.includes('每Group副本')),JSON.stringify(trial.effects));
    assert.equal(await page.evaluate(()=>businessTenantSpecs[0].transactionTps),800);
    await page.locator('#reviewBusinessDemand').click();
    await page.locator('#businessDemandConfirm').check();
    assert(await page.locator('#commitBusinessDemand').isDisabled());
    await page.locator('#businessPolicyConfirm').check();
    await page.locator('#commitBusinessDemand').click();
    await page.waitForFunction(()=>GoldenDBBusinessDemandWriteView.record()?.applied===true);
    const d=await download('#exportClusterPackage','t11-applied-plan.json');
    const t=d.plan.snapshot.tenantPlans[0];
    assert.equal(t.tenantId,target);
    assert.equal(t.businessTxnTps,825);
    assert.equal(t.qps,9200);
    assert.equal(t.plannedDnTxnTps,100);
    assert.equal(t.plannedDnQps,9000);
    assert.equal(t.futureDataTb,1.6);
    assert.equal(t.replicasPerShard,5);
    assert.equal(t.followReplicaRecommendation,true);
    assert.equal(t.manualReplicaDraft,4);
    assert.equal(t.shardCount,2);
    assert.equal(d.exportStatus,'不可采购草稿');
    assert.equal(d.review.canDeploy,false);
    const record=await download('#saveBusinessDemandRecord','t11-application.json');
    assert.equal(record.binding.bindings[0].sourceTenantId,'000001');
    await download('#downloadConciseExcelBtn','t11-applied.xlsx');
  });
  await open('drsp-planning.html');
  await check('T12 accepts two actual prior-version frozen packs and keeps unknown RPO/RTO beside independent inventories',async()=>{
    await loadOld('source');
    assert(await page.locator('#downloadCsv').isDisabled());
    await loadOld('target');
    const r=await page.evaluate(()=>GoldenDBDrspView.report());
    assert(r.inventoryCompared,JSON.stringify(r.issues));
    assert.deepEqual([r.source.summary.hosts,r.target.summary.hosts,r.logicalHostTotal],[60,64,124]);
    assert.deepEqual(r.roleTotals,{CN:36,DN:336,GTM:36,MGR:12,OPS:4,ARBITER:0});
    assert.equal(r.declaredPhysicalHostTotal,null);
    assert.equal(r.canDeploy,false);
    await download('#downloadCsv','t12-old-inventories.csv');
    await download('#downloadReport','t12-unknown.html');
    assert.match(await page.locator('#recoveryObjectives').innerText(),/RPO 目标 待提供，实测 未评估.*RTO 目标 待提供，实测 未评估/s);
    assert.match(await fs.readFile(path.join(out,'t12-unknown.html'),'utf8'),/RPO 目标 待提供，实测 未评估.*RTO 目标 待提供，实测 未评估/s);
    await save('t12-old-report.json',r);
  });
  await check('T12 explicit zero RPO and RTO=900 retain their target status in report and workspace',async()=>{
    await page.locator('summary').filter({hasText:'可选：'}).click();
    await page.locator('#rpoSeconds').fill('0');
    await page.locator('#rtoSeconds').fill('900');
    const state=await download('#saveWorkspace','t12-target-workspace.json');
    assert.deepEqual(state.requirements,{rpoSeconds:0,rtoSeconds:900});
    assert.match(await page.locator('#recoveryObjectives').innerText(),/RPO 目标 0 秒，实测 未评估.*RTO 目标 900 秒，实测 未评估/s);
    await download('#downloadReport','t12-targets.html');
    await page.locator('#clearWorkspace').click();
    assert.match(await page.locator('#recoveryObjectives').innerText(),/RPO 目标 待提供/);
    await page.locator('#workspaceFile').setInputFiles(path.join(out,'t12-target-workspace.json'));
    await page.waitForFunction(()=>GoldenDBDrspView.report().logicalHostTotal===124);
    assert.match(await page.locator('#recoveryObjectives').innerText(),/RPO 目标 0 秒，实测 未评估.*RTO 目标 900 秒，实测 未评估/s);
    for(const width of [390,1440]){
      await page.setViewportSize({width,height:980});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await page.locator('#recoveryObjectives').screenshot({path:path.join(out,'recovery-'+width+'.png')});
    }
  });
  await check('T12 blocks inventory on invalid objectives or pure asynchronous zero RPO and preserves labeled diagnostics',async()=>{
    if(!await page.locator('#rpoSeconds').isVisible())await page.locator('summary').filter({hasText:'可选：'}).click();
    await page.locator('#rpoSeconds').fill('-1');
    assert(await page.locator('#downloadCsv').isDisabled());
    assert.doesNotMatch(await page.locator('#recoveryObjectives').innerText(),/-1 秒/);
    await page.locator('#rpoSeconds').fill('0');
    await page.locator('#replicationMode').selectOption('asynchronous');
    await page.locator('#replicationProtection').selectOption('none');
    await page.locator('#replicationSource').fill('Synthetic test only');
    await page.locator('#replicationConfirmation').fill('Source-only acknowledgement');
    assert(await page.locator('#downloadCsv').isDisabled());
    assert.equal(await page.locator('#hostRows tr').count(),0);
    await download('#downloadReport','t12-blocked-diagnostic.html');
    const html=await fs.readFile(path.join(out,'t12-blocked-diagnostic.html'),'utf8');
    assert.match(html,/不可采购草稿/);
    assert.match(html,/不能承诺RPO目标0/);
    assert.match(html,/<tbody><\/tbody>/);
    const r=await page.evaluate(()=>GoldenDBDrspView.report());
    assert.equal(r.status,'阻断');
    assert(r.issues.some(i=>i.code==='drsp-rpo-conflict'));
    assert(!r.canDeploy);
  });
}finally{
  await save('results.json',{results,errors});
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
