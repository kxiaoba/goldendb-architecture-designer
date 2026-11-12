import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium} = await import(process.env.PLAYWRIGHT_ENTRY || 'playwright');
const out = path.resolve(process.env.REMEDIATION_TEST_OUTPUT || 'test-artifacts/rd-a');
await fs.mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:'chrome',headless:true});
const page = await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
const results=[], errors=[];
page.on('pageerror',error=>errors.push(error.message));
async function check(name, run) {
  try { await run(); results.push({name,pass:true}); }
  catch (error) { results.push({name,pass:false,error:String(error.stack || error)}); console.error(name,error.message); }
}
const read = fn=>page.evaluate(fn);
async function setup(spec={}, settings={}) {
  await page.evaluate(({spec,settings})=>{
    resetForm();
    Object.assign(settings,{planningProduct:settings.planningProduct || 'v6-distributed',
      planningBuild:'6.2.1-test',onlineSizingBasis:'dual',deploymentMode:'local1az',
      cnReferenceQpsPerCore:1500,dnReferenceQps:settings.dnReferenceQps ?? 10000});
    for (const [key,value] of Object.entries(settings)) $(key).value=value;
    $('forceEven').checked=false;
    Object.assign(businessTenantSpecs[0],{dataTb:1,qps:9000,transactionTps:800,
      dnLocalTxnTps:100,dnLocalQps:9000,...spec});
    render();
  },{spec,settings});
}
const snapshot = ()=>read(()=>{
  const d=latestDesignData,t=d?.tenantPlans[0];
  if (!t) throw Error($('planningInputStatus').textContent);
  const a=getDnTakeoverCapacity(d)[0];
  return {groups:t.shardCount, cores:t.dnCores, memory:t.dnMemoryGb, gtms:d.gtmNodes,
    qps:t.plannedDnQps, qpsAverage:a.qpsAverage, limit:a.qpsLimit, effectiveRefQps:d.dnSafeQps,
    qpsShort:a.qpsInsufficient, tps:a.target, enough:a.performanceEnough, text:a.text,
    state:a.status, formula:t.dnSpecFormula};
});
async function download(tag) {
  const wait = page.waitForEvent('download');
  await page.locator('#downloadExcelBtn').click();
  const file=await wait;
  assert.match(file.suggestedFilename(),/^不可采购草稿/);
  await file.saveAs(path.join(out,tag+'.xlsx'));
  await fs.writeFile(path.join(out,tag+'-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
}
try {
  await page.goto(pathToFileURL(path.resolve('index.html')).href+'?inputs=all');
  await check('ordinary dual 9,000 QPS selects 16C and reports the same safe capacity',async()=>{
    await setup();
    const x=await snapshot();
    assert.deepEqual([x.groups,x.cores,x.memory,x.limit,x.qpsAverage,x.qpsShort,x.enough],[1,16,64,10000,9000,false,true]);
    assert.match(x.state,/逐组 QPS 与接管未评估/);
    assert.match(await page.locator('#nodePlan').textContent(),/9000 本地 QPS.*15 核.*16C/);
    assert.match(await page.locator('#formulaOutput').textContent(),/9000 本地 QPS/);
    await download('automatic');
  });
  await check('at and just above 8C QPS boundary, with independent TPS constraint',async()=>{
    await setup({dnLocalQps:5000});
    assert.deepEqual(await snapshot().then(x=>[x.cores,x.qpsShort]),[8,false]);
    await setup({dnLocalQps:5001});
    assert.deepEqual(await snapshot().then(x=>[x.cores,x.qpsShort]),[16,false]);
    await setup({dnLocalQps:500,dnLocalTxnTps:1500});
    assert.deepEqual(await snapshot().then(x=>[x.cores,x.tps,x.enough]),[16,1500,true]);
  });
  await check('CN-only override still sizes DN with QPS',async()=>{
    await setup({cnSizingMode:'manual',cnCores:16,cnMemoryGb:64});
    assert.deepEqual(await snapshot().then(x=>[x.cores,x.limit,x.qpsShort]),[16,10000,false]);
    assert.match(await page.locator('#nodePlan').textContent(),/9000 本地 QPS/);
  });
  await check('manual 8C remains in the plan and both reports show the shortage',async()=>{
    await setup({dnSizingMode:'manual',dnCores:8,dnMemoryGb:32,minShardsManual:true,minShards:1});
    const x=await snapshot();
    assert.deepEqual([x.groups,x.cores,x.limit,x.qpsShort,x.enough],[1,8,5000,true,false]);
    assert.match(x.text,/缺口 4000 QPS/);
    assert(await read(()=>getResourceReductionRedlines(latestDesignData).some(x=>x.includes('缺口 4000 QPS'))));
    await download('manual-shortfall');
  });
  await check('centralized over-range remains single Group and reports shortfall',async()=>{
    await setup({dnLocalQps:15000},{planningProduct:'v6-centralized',dbShape:'centralized'});
    const x=await snapshot();
    assert.deepEqual([x.groups,x.gtms,x.cores,x.qpsShort],[1,0,16,true]);
    assert.match(x.formula,/初算需要 24C.*16C 仅保留为落位候选/);
    assert.match(x.text,/缺口 5000 QPS/);
  });
  await check('reference watermark is applied once to QPS',async()=>{
    await setup({dnLocalQps:4500},{dnCalibrationWaterMode:'raw',dnCalibrationCpuLimit:.5});
    const x=await snapshot();
    assert.deepEqual([x.cores,x.effectiveRefQps,x.limit,x.qpsShort],[16,5000,5000,false]);
  });
  await check('TPS hotspots remain a separate check from QPS average',async()=>{
    await setup({dnLocalTxnTps:2200,dnLocalQps:3000,dnHotspotFactor:2});
    const x=await snapshot();
    assert.deepEqual([x.groups,x.cores,x.tps,x.qpsAverage,x.qpsShort,x.enough],[2,16,2200,1500,false,false]);
  });
  await check('missing local QPS or reference QPS invalidates the previous result',async()=>{
    await setup();
    await page.locator('[data-key="dnLocalQps"]').first().fill('');
    assert(await page.locator('#downloadExcelBtn').isDisabled());
    assert.match(await page.locator('#planningInputStatus').textContent(),/本地 SQL QPS/);
    await setup({}, {dnReferenceQps:''});
    assert(await page.locator('#downloadExcelBtn').isDisabled());
    assert.equal(await read(()=>latestDesignData),null);
  });
  await check('dual review fits the mobile and desktop pages',async()=>{
    await setup();
    for (const width of [390,875,1440]) {
      await page.setViewportSize({width,height:1000});
      assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await page.locator('#nodePlan').screenshot({path:path.join(out,`dn-plan-${width}.png`)});
    }
  });
} finally {
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
