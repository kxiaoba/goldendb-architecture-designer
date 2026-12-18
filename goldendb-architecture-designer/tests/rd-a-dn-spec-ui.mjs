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
      planningBuild:'6.2.1-test',onlineSizingBasis:'dual',deploymentMode:'local2az',
      cnReferenceQpsPerCore:1500,dnReferenceQps:settings.dnReferenceQps ?? 10000});
    for (const [key,value] of Object.entries(settings)) {
      if($(key).type==='checkbox')$(key).checked=value===true;
      else $(key).value=value;
    }
    $('forceEven').checked=false;
    Object.assign(businessTenantSpecs[0],{dataTb:1,qps:9000,transactionTps:800,
      dnLocalTxnTps:100,dnLocalQps:9000,...spec});
    render();
  },{spec,settings});
}
const centralized={planningProduct:'v6-centralized',dbShape:'centralized'};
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
  await check('V6 distributed has two Groups; local QPS is sized per Group',async()=>{
    await setup();
    const x=await snapshot();
    assert.deepEqual([x.groups,x.cores,x.memory,x.limit,x.qpsAverage,x.qpsShort,x.enough],[2,8,32,5000,4500,false,true]);
    assert.match(x.state,/逐组 QPS 与接管未评估/);
    assert.match(await page.locator('#nodePlan').textContent(),/4500 本地 QPS.*8 核.*8C/);
    assert.match(await page.locator('#formulaOutput').textContent(),/4500 本地 QPS/);
    await download('automatic');
  });
  await check('at and just above 8C QPS boundary, with independent TPS constraint',async()=>{
    await setup({dnLocalQps:5000},centralized);
    assert.deepEqual(await snapshot().then(x=>[x.cores,x.qpsShort]),[8,false]);
    await setup({dnLocalQps:5001},centralized);
    assert.deepEqual(await snapshot().then(x=>[x.cores,x.qpsShort]),[16,false]);
    await setup({dnLocalQps:500,dnLocalTxnTps:1500},centralized);
    assert.deepEqual(await snapshot().then(x=>[x.cores,x.tps,x.enough]),[16,1500,true]);
  });
  await check('CN-only override still sizes DN with QPS',async()=>{
    await setup({cnSizingMode:'manual',cnCores:16,cnMemoryGb:64},centralized);
    assert.deepEqual(await snapshot().then(x=>[x.cores,x.limit,x.qpsShort]),[16,10000,false]);
    assert.match(await page.locator('#nodePlan').textContent(),/9000 本地 QPS/);
  });
  await check('manual 8C remains in the plan and both reports show the shortage',async()=>{
    await setup({dnSizingMode:'manual',dnCores:8,dnMemoryGb:32},centralized);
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
    await setup({dnLocalQps:4500},{...centralized,dnCalibrationWaterMode:'raw',dnCalibrationCpuLimit:.5});
    const x=await snapshot();
    assert.deepEqual([x.cores,x.effectiveRefQps,x.limit,x.qpsShort],[16,5000,5000,false]);
  });
  await check('TPS hotspots remain a separate check from QPS average',async()=>{
    await setup({dnLocalTxnTps:2200,dnLocalQps:3000,dnHotspotFactor:2});
    const x=await snapshot();
    assert.deepEqual([x.groups,x.cores,x.tps,x.qpsAverage,x.qpsShort,x.enough],[2,16,2200,1500,false,false]);
  });
  await check('configured DN reference memory is kept exactly when the full calibration tier is required',async()=>{
    for(const memory of [64,128,52]){
      await setup({}, {...centralized,dnReferenceMemoryGb:memory});
      assert.deepEqual(await snapshot().then(x=>[x.groups,x.cores,x.memory,x.limit]),[1,16,memory,10000]);
    }
    await setup({dnLocalTxnTps:.3,dnLocalQps:100},{
      ...centralized,dnReferenceTps:1,dnCalibrationWaterMode:'raw',dnCalibrationCpuLimit:.5
    });
    assert.deepEqual(await snapshot().then(x=>[x.cores,x.tps,x.enough]),[16,.3,true]);
  });
  await check('QPS-only pressure can exceed a host budget although CPU allocation fits',async()=>{
    await setup({dnSizingMode:'manual',dnCores:8,dnMemoryGb:32,dnLocalQps:40000},centralized);
    const x=await read(()=>{
      const d=latestDesignData;
      const rows=getDnHostPressure(d);
      return {takeover:getDnTakeoverCapacity(d)[0],pressure:rows.map(r=>({
        pressureCpu:r.pressureCpu,usedCpu:r.usedCpu,usableCpu:r.usableCpu,error:r.error,details:r.details
      }))};
    });
    assert.deepEqual([x.takeover.target,x.takeover.qpsAverage,x.takeover.qpsLimit,x.takeover.performanceEnough],[100,40000,5000,false]);
    assert.equal(x.pressure.length,4);
    for(const row of x.pressure){
      assert.equal(row.error,true);
      assert.deepEqual(row.details.map(d=>[d.requiredTpsCpu,d.requiredQpsCpu]),[[1,64]]);
      assert.equal(row.usedCpu,8);
      assert.ok(row.usedCpu<=row.usableCpu&&row.pressureCpu>row.usableCpu);
    }
    await download('qps-pressure');
  });
  await check('a planning reference can be changed without weakening actual usable disk placement',async()=>{
    await setup({dataTb:3},centralized);
    assert.equal(await read(()=>getDnTakeoverCapacity(latestDesignData)[0].storageEnough),false);
    await setup({dataTb:3},{...centralized,maxShardTb:4});
    assert.equal(await read(()=>getDnTakeoverCapacity(latestDesignData)[0].storageEnough),true);
    assert.equal(await read(()=>getInstanceFitIssues(latestDesignData).some(x=>x.component==='dn')),false);
    await setup({dataTb:3},{...centralized,maxShardTb:4,businessServerConfigMode:'customer',
      customerDnEnabled:true,customerDnDataDiskTb:1,customerDnDataDiskCount:1});
    const undersized=await read(()=>{
      const d=latestDesignData;
      return [getDnTakeoverCapacity(d)[0].storageEnough,getInstanceFitIssues(d).some(x=>x.component==='dn'),
        getProductionReport(d).canDeploy];
    });
    assert.deepEqual(undersized,[true,true,false]);
    await download('disk-shortfall');
  });
  await check('manual 24C384G stays explicit and leaves an actionable host fit gap',async()=>{
    await setup({cnSizingMode:'manual',cnCores:24,cnMemoryGb:384},{cnCalibrationWaterMode:'safe'});
    const result=await read(()=>{
      const d=latestDesignData,w=d.tenantPlans[0].cnWorkloads[0];
      return [w.cores,w.memoryGb,w.water,w.capacity/w.count,w.safeQpsPerNode,w.reason,
        getInstanceFitIssues(d).some(x=>x.component==='cn')];
    });
    assert.deepEqual(result.slice(0,5),[24,384,1,1200,36000]);
    assert.match(result[5],/已含安全水位/);
    assert.equal(result[6],true);
    await setup({cnSizingMode:'manual',cnCores:24,cnMemoryGb:384},{cnCalibrationWaterMode:'raw',cpuLimit:.7});
    assert.deepEqual(await read(()=>{
      const w=latestDesignData.tenantPlans[0].cnWorkloads[0];
      return [w.water,w.capacity/w.count,w.safeQpsPerNode];
    }),[.7,840,25200]);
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
