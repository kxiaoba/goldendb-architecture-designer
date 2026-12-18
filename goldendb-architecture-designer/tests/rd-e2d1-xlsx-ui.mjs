import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_ENTRY || 'playwright');
const output = path.resolve(process.env.REMEDIATION_TEST_OUTPUT);
const fixtures = path.join(output, '..', 'fixtures');
const example = path.resolve('examples/business-intake-example-v1.xlsx');
const template = path.resolve('examples/business-intake-template-v1.xlsx');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 960 } });
await context.setOffline(true);
const page = await context.newPage();
const planner = await context.newPage();
const results = [], errors = [];
for (const p of [page, planner]) p.on('pageerror', e => errors.push(e.message));
const filePage = name => pathToFileURL(path.resolve(name)).href;
const report = () => page.evaluate(() => GoldenDBBusinessIntakeView.report());
const load = async file => {
  await page.locator('#intakeFile').setInputFiles(file);
  await page.waitForFunction(() => !GoldenDBBusinessIntakeView.pending());
  return report();
};
const fixture = name => path.join(fixtures, name + '.xlsx');
async function check(name, test) {
  try { await test(); results.push({ name, pass: true }); }
  catch (e) { results.push({ name, pass: false, error: e.stack }); console.error(name, e.message); }
}
async function download(p, locator, filename) {
  const event = p.waitForEvent('download');
  await p.locator(locator).click();
  const d = await event;
  await d.saveAs(path.join(output, filename));
  return d;
}
try {
  await page.goto(filePage('business-intake.html'));
  await check('downloaded XLSX template and example are offline and round trip through real browser', async () => {
    await download(page, 'a[href$="template-v1.xlsx"]', 'downloaded-template.xlsx');
    await download(page, 'a[href$="example-v1.xlsx"]', 'downloaded-example.xlsx');
    assert.deepEqual(await fs.readFile(path.join(output,'downloaded-template.xlsx')), await fs.readFile(template));
    const empty = await load(path.join(output,'downloaded-template.xlsx'));
    assert.equal(empty.valid, false);
    assert.equal(empty.issues[0].location,'业务调研!A2');
    const r = await load(path.join(output,'downloaded-example.xlsx'));
    assert(r.valid, JSON.stringify(r.issues));
    assert.equal(r.document.project.id,'000713');
    const [a,b] = r.document.tenants;
    assert.equal(a.tenantId,'000001');
    assert.equal(a.capacity.externalBackup,0);
    assert.equal(a.capacity.plannedTotal,undefined);
    assert.equal(a.online.qps,9000);
    assert.equal(a.online.dnLocalTps,100);
    assert.deepEqual(a.intent.cnSpec,{mode:'manual',cores:24,memoryGB:96});
    assert.equal(b.tenantId,'000002');
    assert.equal(b.capacity.unit,'TiB');
    assert.equal(b.capacity.plannedYears,0);
    assert.equal(b.capacity.plannedTotal,3.2);
    assert.equal(b.batch.transactionTotal,0);
    assert.equal(b.intent.replicas.count,8);
    assert(r.issues.some(i=>i.location==='业务调研!E3'));
    assert(!r.canApply && !r.canDeploy && !r.productionApproved);
    await download(page,'#saveIntake','normalized.json');
    await download(page,'#saveIntakeReport','precheck-report.json');
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(output,'normalized.json'),'utf8')),r.document);
    assert.deepEqual((await load(path.join(output,'normalized.json'))).document,r.document);
  });
  await check('stored and deflated ZIP forms produce the same declaration', async () => {
    const a = await load(example), b = await load(fixture('stored'));
    assert(a.valid && b.valid,JSON.stringify(b.issues));
    assert.deepEqual(b.document,a.document);
    const resaved = await load(fixture('resaved'));
    assert(resaved.valid,JSON.stringify(resaved.issues));
    assert.deepEqual(resaved.document,a.document);
  });
  for (const [name, at, hint] of [
    ['formula','业务调研!N2',/公式/],['numeric-id','业务调研!A2',/文本/],
    ['invalid-number','业务调研!N2',/精确/],['business-error','业务调研!N2',/非负/],
    ['duplicate-id','业务调研!A3',/重复/],['unmatched-intent','可选规划意图!A3',/对应/],
    ['version','项目信息!B2',/版本/],['hidden','业务调研 第 2 行',/隐藏/],
    ['outside','业务调研!Y2',/范围/],['external','xl/externalLinks/externalLink1.xml',/部件/],
    ['macro','xl/vbaProject.bin',/部件/],['doctype','xl/worksheets/sheet1.xml',/实体/],
    ['overflow','xl/worksheets/sheet1.xml',/超限/],['broken','xl/workbook.xml',/校验/]
  ]) await check(name+' is rejected without candidate JSON at '+at, async () => {
    const r = await load(fixture(name));
    assert.equal(r.document,null);
    assert.equal(r.valid,false);
    assert.equal(r.issues[0].location,at,JSON.stringify(r.issues));
    assert.match(r.issues[0].message,hint);
    assert(await page.locator('#saveIntake').isDisabled());
    assert.match(await page.locator('#intakeIssues').innerText(),new RegExp(at.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  });
  await check('clear cancels delayed workbook read', async () => {
    await page.evaluate(()=>{const parse=GoldenDBBusinessIntakeXlsx.evaluate;GoldenDBBusinessIntakeXlsx.evaluate=async bytes=>{await new Promise(r=>setTimeout(r,150));return parse(bytes);};});
    await page.locator('#intakeFile').setInputFiles(example);
    await page.locator('#clearIntake').click();
    await page.waitForTimeout(350);
    assert.equal(await report(),null);
    assert(await page.locator('#saveIntake').isDisabled());
  });
  await check('offline preview works on narrow and desktop widths',async()=>{
    await load(example);
    for (const width of [390, 875, 1440]) {
      await page.setViewportSize({width,height:900});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await page.screenshot({ path: path.join(output,'intake-'+width+'.png'), fullPage:true });
    }
  });
  await check('planner rejects workbook errors and requires ID, trial and explicit confirmation for writes', async () => {
    await planner.goto(filePage('index.html')+'?inputs=all');
    await planner.evaluate(()=>{
      resetForm();
      for(const [k,v] of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.2.1-test',cnReferenceQpsPerCore:1500,dnReferenceQps:10000,years:0})) $(k).value=v;
      $('dbShape').value='distributed';
      Object.assign(businessTenantSpecs[0],{dataTb:.5,qps:9000,transactionTps:800,dnLocalTxnTps:100,dnLocalQps:9000,cnSizingMode:'manual',cnCores:16,cnMemoryGb:64,cnPerAzManual:true,cnPerAz:4});
      render();
      $('businessMappingPanel').open=true;
    });
    const snapshot = () => planner.evaluate(()=>JSON.stringify({inputs:getBusinessMappingContext(),plan:latestDesignData}));
    const before = await snapshot();
    const picker = planner.locator('#businessMappingFile');
    await picker.setInputFiles(fixture('formula'));
    await planner.waitForFunction(()=>!GoldenDBBusinessMappingView.pending());
    assert.match(await planner.locator('#businessMappingIssues').innerText(),/业务调研!N2/);
    assert(await planner.locator('#previewBusinessMapping').isDisabled());
    await picker.setInputFiles(fixture('single'));
    await planner.waitForFunction(()=>!GoldenDBBusinessMappingView.pending());
    const target=await planner.evaluate(()=>businessTenantSpecs[0].tenantId);
    await planner.locator('#previewBusinessMapping').click();
    assert(!await planner.evaluate(()=>GoldenDBBusinessMappingView.report().mappingComplete));
    await planner.locator('[data-business-source-id="000001"]').selectOption(target);
    await planner.locator('#previewBusinessMapping').click();
    assert(await planner.evaluate(()=>GoldenDBBusinessMappingView.report().mappingComplete));
    await planner.locator('#runBusinessTrial').click();
    await planner.waitForFunction(()=>GoldenDBBusinessTrialView.report());
    assert.equal(await snapshot(),before);
    await planner.locator('#reviewBusinessDemand').click();
    await planner.locator('#businessDemandConfirm').check();
    assert(await planner.locator('#commitBusinessDemand').isDisabled());
    await planner.locator('#businessPolicyConfirm').check();
    await planner.locator('#commitBusinessDemand').click();
    await planner.waitForFunction(()=>GoldenDBBusinessDemandWriteView.record()?.applied===true);
    const summary=await planner.evaluate(()=>({id:businessTenantSpecs[0].tenantId,source:businessTenantSpecs[0].businessIntakeOrigin.sourceTenantId,
      cores:businessTenantSpecs[0].cnCores,memory:businessTenantSpecs[0].cnMemoryGb,backup:businessTenantSpecs[0].dnExternalBackupTb,
      cn:latestDesignData.totalCn,dn:latestDesignData.dnInstances,gtm:latestDesignData.gtmNodes,mgr:latestDesignData.managementNodes,
      deploy:getProductionReport(latestDesignData).canDeploy}));
    assert.deepEqual(summary,{id:target,source:'000001',cores:24,memory:96,backup:0,cn:10,dn:8,gtm:5,mgr:5,deploy:false});
    await download(planner,'#saveBusinessDemandRecord','xlsx-application.json');
    await fs.writeFile(path.join(output,'xlsx-applied-summary.json'),JSON.stringify(summary,null,2));
  });
} finally {
  await fs.writeFile(path.join(output,'results.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
