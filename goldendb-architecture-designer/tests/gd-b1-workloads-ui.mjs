import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium} = await import(process.env.PLAYWRIGHT_ENTRY || 'playwright');
const output = path.resolve(process.env.REMEDIATION_TEST_OUTPUT || 'test-artifacts/gd-b1');
await fs.mkdir(output,{recursive:true});
const browser = await chromium.launch({channel:'chrome',headless:true});
const page = await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
const errors = [], checks = [];
page.on('pageerror',e=>errors.push(e.message));
const check = async (name,fn) => {
  try { await fn(); checks.push({name,pass:true}); }
  catch (e) { checks.push({name,pass:false,error:String(e.stack||e)}); console.error(name,e.message); }
};
const field = key => page.locator(`#businessTenantEditor [data-index="0"][data-key="${key}"]`).first();
const read = fn => page.evaluate(fn);
async function setup(overrides={}) {
  await page.evaluate(overrides=>{
    resetForm();
    $('planningProduct').value='v6-distributed';
    $('planningBuild').value='6.2.1-test';
    $('onlineSizingBasis').value='dual';
    $('forceEven').checked=false;
    $('deploymentMode').value='local1az';
    $('dnReferenceQps').value='10000';
    const t=businessTenantSpecs[0];
    renderWorkloadEditor(t,0);
    Object.assign(t,{workloadMode:'split',qps:9000,transactionTps:800,dataTb:1,
      onlineCoreTps:40,onlineCoreQps:200,onlineCalibrationMode:'safe',onlineBenchmarkSource:'Online synthetic',
      cnSizingMode:'manual',cnCores:16,cnMemoryGb:64,batchSizingMode:'manual',batchCores:16,batchMemoryGb:64,
      batchDualBasis:'peak',batchTargetTps:400,batchTargetQps:6000,batchCoreTps:50,batchCoreQps:125,
      batchCalibrationMode:'safe',batchBenchmarkSource:'Batch synthetic',...overrides});
    render();
  },overrides);
}
const volume={batchDualBasis:'volume',batchTransactionTotal:720000,batchDualSqlTotal:7200000,
  batchDualWindow:1,batchEfficiency:.8,batchPauseMinutes:10,batchRetryRatio:.1,cnFailurePolicy:'required'};
try {
  await page.goto(pathToFileURL(path.resolve('index.html')).href+'?view=expert');
  await check('peak split uses independent per-pool quantities and retains a capacity-only DN candidate',async()=>{
    await setup();
    assert(await field('transactionTps').isVisible());
    assert(await field('batchTargetQps').isVisible());
    assert.equal(await field('onlineSqlPerTxn').count(),0);
    assert.deepEqual(await read(()=>{
      const t=latestDesignData.tenantPlans[0];
      return [t.cnWorkloads.map(w=>[w.countByTps,w.countByQps,w.count,w.safeQpsPerNode]),t.cnPerAz,t.shardByTps,t.recommendedShardCount];
    }),[[[2,3,3,3200],[1,3,3,2000]],6,null,null]);
    assert.deepEqual(await read(()=>getActualCnCapacityAudits(latestDesignData).filter(x=>x.unit==='QPS').map(x=>[x.key,x.actual,x.planned,x.failureCapacity,x.oneHostWithinCapacity])),
      [['online',3,3,6400,false],['batch',3,3,4000,false]]);
  });
  await check('missing joint benchmark still reports the maximum Group and every replica uses that data',async()=>{
    await setup({dataTb:4,dnDataSkewFactor:2});
    await page.locator('#maxShardTb').fill('3');
    const checked=await read(()=>{
      const d=latestDesignData,t=d.tenantPlans[0],r=getDnTakeoverCapacity(d)[0];
      const hot=getPlanServers(d).flatMap(h=>h.roles.filter(role=>role.includes('-DN-G1-'))
        .map(role=>getRoleResourceDemand(role,d.tenantPlans,d).disk));
      return [t.recommendedShardCount,r.dataTb,r.storageEnough,r.performanceEnough,r.error,hot,
        getResourceReductionRedlines(d).some(line=>line.includes('超过容量水位'))];
    });
    assert.deepEqual(checked,[null,4,false,null,true,[4,4,4,4],true]);
    await setup();
  });
  await check('same-window DN uses the larger dimension and keeps GTM separate',async()=>{
    await field('jointDnLocalTps').fill('1300');
    await field('jointDnLocalQps').fill('25000');
    assert.equal(await read(()=>latestDesignData.tenantPlans[0].shardByTps),null);
    await field('jointDnSource').fill('Same-window fixture');
    assert.deepEqual(await read(()=>{
      const t=latestDesignData.tenantPlans[0];
      return [t.dnCountByTps,t.dnCountByQps,t.shardCount,t.dnCores,t.plannedDnTxnTps,t.plannedDnQps];
    }),[1,3,3,16,1300,25000]);
    assert.match(await page.locator('#formulaOutput').textContent(),/共享 GTM 性能未评估/);
    await page.locator('#dnReferenceQps').fill('');
    assert.equal(await read(()=>latestDesignData.tenantPlans[0].shardByTps),null);
  });
  await check('dual window uses SQL bottleneck, includes retry and pause once, then tests actual host loss',async()=>{
    await setup(volume);
    assert.deepEqual(await read(()=>{
      const b=latestDesignData.tenantPlans[0].cnWorkloads[1],a=b.windowAudit;
      const p=getActualBatchWindowAudits(latestDesignData)[0];
      return [b.countByTps,b.countByQps,b.count,b.target,b.targetQps,a.nominalTransactions,a.nominalSql,Math.round(a.seconds),Math.round(p.oneHostSeconds),p.oneHostWithinWindow];
    }),[1,2,3,200,2000,720000,7200000,2250,3075,true]);
    await page.evaluate(()=>{businessTenantSpecs[0].batchCount=2;render();});
    assert.deepEqual(await read(()=>{const p=getActualBatchWindowAudits(latestDesignData)[0];return [Math.round(p.seconds),Math.round(p.oneHostSeconds),p.error];}),[3075,5550,true]);
  });
  await check('window switch restores saved peak inputs and invalid window identifies the field',async()=>{
    await field('batchDualBasis').selectOption('peak');
    assert.equal(await field('batchTargetQps').inputValue(),'6000');
    await field('batchDualBasis').selectOption('volume');
    assert.equal(await field('batchDualSqlTotal').inputValue(),'7200000');
    await field('batchPauseMinutes').fill('60');
    assert(await page.locator('#downloadExcelBtn').isDisabled());
    assert.match(await page.locator('#planningInputStatus').textContent(),/停顿已用尽有效窗口/);
  });
  await check('instance QPS calibration uses the same benchmark cores and water as TPS',async()=>{
    await setup({batchBenchmarkMode:'instance',batchBenchmarkCores:16,batchBenchmarkMemoryGb:64,
      batchBenchmarkRate:1600,batchBenchmarkQps:8000,batchCalibrationMode:'raw',batchCpuLimit:.5});
    assert.deepEqual(await read(()=>{const b=latestDesignData.tenantPlans[0].cnWorkloads[1];return [b.k*b.water*b.cores,b.safeQpsPerNode,b.countByTps,b.countByQps];}),[800,4000,1,2]);
    await field('batchBenchmarkQps').fill('');
    assert(await page.locator('#downloadExcelBtn').isDisabled());
    assert.match(await page.locator('#planningInputStatus').textContent(),/跑批SQL QPS 标定/);
  });
  await check('dual window exports the same figures and the layout fits mobile and desktop',async()=>{
    await setup({...volume,jointDnLocalTps:1300,jointDnLocalQps:25000,jointDnSource:'Same-window fixture'});
    const wait = page.waitForEvent('download');
    await page.locator('#downloadExcelBtn').click();
    const download = await wait;
    assert.match(download.suggestedFilename(),/不可采购草稿/);
    await download.saveAs(path.join(output,'dual-window.xlsx'));
    await fs.writeFile(path.join(output,'sheets.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
    for (const width of [390,875,1440]) {
      await page.setViewportSize({width,height:1000});
      assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await page.locator('.workload-settings').screenshot({path:path.join(output,`input-${width}.png`)});
    }
  });
} finally {
  await fs.writeFile(path.join(output,'results.json'),JSON.stringify({checks,errors},null,2));
  await browser.close();
}
assert.deepEqual(errors,[]);
assert(checks.every(x=>x.pass));
console.log(`${checks.length} checks passed`);
