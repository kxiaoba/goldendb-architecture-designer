import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium} = await import(process.env.PLAYWRIGHT_ENTRY || 'playwright');
const out = path.resolve(process.env.REMEDIATION_TEST_OUTPUT || 'test-artifacts/rd-b1');
await fs.mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:'chrome',headless:true});
const page = await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
const results=[], errors=[];
page.on('pageerror',error=>errors.push(error.message));
const field = key => page.locator(`#businessTenantEditor [data-index="0"][data-key="${key}"]`).first();
const read = fn => page.evaluate(fn);
async function check(name, run) {
  try { await run(); results.push({name,pass:true}); }
  catch (error) { results.push({name,pass:false,error:String(error.stack || error)}); console.error(name,error.message); }
}
async function setup(spec={},settings={}) {
  await page.evaluate(({spec,settings})=>{
    resetForm();
    for (const [key,value] of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.2.1-test',
      onlineSizingBasis:'dual',deploymentMode:'local1az',cnReferenceQpsPerCore:1500,dnReferenceQps:10000,
      years:2,growthFactor:1.5,transactionGrowthFactor:2,...settings})) $(key).value=value;
    $('forceEven').checked=false;
    Object.assign(businessTenantSpecs[0],{qps:9000,transactionTps:800,dnLocalTxnTps:100,dnLocalQps:9000,
      dataTb:1,dnIndexPercent:50,dnTenantLogTb:.1,dnExternalBackupTb:2,
      minShardsManual:true,minShards:2,dnGroupDataInput:'[1, 0.6]',...spec});
    render();
  },{spec,settings});
}
const snapshot = () => read(()=>{
  const d=latestDesignData,t=d?.tenantPlans[0];
  if (!t) throw Error($('planningInputStatus').textContent);
  return {data:t.futureDataTb,groups:t.dnGroupDataTb,backup:t.capacityInputs.backupDataTb,years:t.dataHorizonYears,
    throughput:[t.cnTargetTps,t.cnTargetQps,t.plannedDnTxnTps,t.plannedDnQps],horizon:getDataHorizonAudits(d)[0].status,
    split:t.cnWorkloads?.map(w=>[w.target,w.targetQps,w.windowAudit?.nominalTransactions,w.windowAudit?.nominalSql])};
});
const disabled = () => page.locator('#downloadExcelBtn').isDisabled();
const volume = {workloadMode:'split',onlineGrowth:2,onlineCoreTps:40,onlineCoreQps:200,onlineCalibrationMode:'safe',
  onlineBenchmarkSource:'Online fixture',batchDualBasis:'volume',batchGrowth:3,batchTransactionTotal:720000,
  batchDualSqlTotal:7200000,batchDualWindow:1,batchEfficiency:1,batchCoreTps:50,batchCoreQps:125,
  batchCalibrationMode:'safe',batchBenchmarkSource:'Batch fixture',jointDnLocalTps:1300,jointDnLocalQps:25000,jointDnSource:'Joint fixture'};
try {
  await page.goto(pathToFileURL(path.resolve('index.html')).href+'?inputs=all');
  await check('legacy current data adds index and log once then applies annual growth',async()=>{
    await setup();
    const x=await snapshot();
    assert.equal(x.data,3.6);
    assert.deepEqual(x.groups.map(value=>Number(value.toFixed(9))),[2.25,1.35]);
    assert.equal(x.backup,2);
    assert.deepEqual(x.throughput,[3200,36000,400,36000]);
  });
  await check('planned data is explicitly entered, years are optional, and edits are independent',async()=>{
    await field('businessDataBasis').selectOption('planned');
    assert(await disabled());
    assert.equal(await field('dnIndexPercent').count(),0);
    await field('businessPlannedDataTb').fill('3.2');
    assert.equal((await snapshot()).horizon,'年限未评估');
    const group=field('businessPlannedDnGroupDataInput');
    await group.locator('xpath=ancestor::label').scrollIntoViewIfNeeded();
    await group.fill('[2.3, 0.9]');
    await field('businessPlannedDataYears').fill('0');
    let x=await snapshot();
    assert.deepEqual([x.data,x.groups,x.backup,x.years,x.horizon],[3.2,[2.3,.9],2,0,'年限短于参考目标']);
    await page.locator('#growthFactor').fill('2');
    assert.equal((await snapshot()).data,3.2);
    await field('businessDataBasis').selectOption('current');
    x=await snapshot();
    assert.deepEqual([x.data,x.groups],[6.4,[4,2.4]]);
    assert.equal(await field('dataTb').inputValue(),'1');
    await field('businessDataBasis').selectOption('planned');
    assert.equal(await group.inputValue(),'[2.3, 0.9]');
    await group.fill('[2.3, 1]');
    assert(await disabled());
    assert.match(await page.locator('#planningInputStatus').textContent(),/单份规划数据量 3.2TB/);
    assert.equal(await group.getAttribute('aria-invalid'),'true');
    await group.fill('[2.3, 0.9]');
    assert.equal(await disabled(),false);
  });
  await check('ordinary planned TPS, SQL QPS and DN local workload bypass growth',async()=>{
    await field('businessOnlineLoadBasis').selectOption('planned');
    assert.deepEqual((await snapshot()).throughput,[800,9000,100,9000]);
    await page.locator('#transactionGrowthFactor').fill('3');
    assert.deepEqual((await snapshot()).throughput,[800,9000,100,9000]);
    await field('businessOnlineLoadBasis').selectOption('current');
    assert.deepEqual((await snapshot()).throughput,[7200,81000,900,81000]);
    await field('businessOnlineLoadBasis').selectOption('planned');
    assert.match(await page.locator('#formulaOutput').textContent(),/目标期量乘数为 1/);
  });
  await check('split window and online peak use independent timing; joint DN stays target-period',async()=>{
    await setup(volume);
    await field('businessBatchLoadBasis').selectOption('planned');
    let x=await snapshot();
    assert.deepEqual(x.split,[[3200,36000,undefined,undefined],[200,2000,720000,7200000]]);
    await field('businessOnlineLoadBasis').selectOption('planned');
    await field('businessBatchLoadBasis').selectOption('current');
    x=await snapshot();
    assert.deepEqual(x.split,[[800,9000,undefined,undefined],[1800,18000,6480000,64800000]]);
    assert.deepEqual(x.throughput,[800,9000,1300,25000]);
    await field('batchDualBasis').selectOption('peak');
    await field('batchTargetTps').fill('400');
    await field('batchTargetQps').fill('6000');
    await field('businessBatchLoadBasis').selectOption('planned');
    assert.deepEqual((await snapshot()).split[1].slice(0,2),[400,6000]);
  });
  await check('one calculation can mix target and current tenants without applying the same growth',async()=>{
    await setup({businessDataBasis:'planned',businessPlannedDataTb:3.2,businessPlannedDataYears:3});
    const result=await read(()=>{
      businessTenantSpecs.push(createBusinessTenantSpec(2));
      Object.assign(businessTenantSpecs[1],{qps:1000,transactionTps:100,dnLocalTxnTps:100,dnLocalQps:1000,dataTb:2});
      render();
      return [latestDesignData.tenantPlans.map(t=>t.futureDataTb),latestDesignData.futureDataTb];
    });
    assert.deepEqual(result,[[3.2,4.5],7.7]);
  });
  await check('physical selection gates both modules and disables old exports',async()=>{
    await setup();
    for(const module of ['business','reverse']) {
      await page.locator('#designModule').selectOption(module);
      assert.equal(await disabled(),false);
      await page.locator('#planningCarrier').selectOption('container');
      assert.equal(await read(()=>latestDesignData),null);
      assert(await disabled());
      assert(await page.locator('#downloadTopologyBtn').isDisabled());
      assert.match(await page.locator('#planningInputStatus').textContent(),/容器部署需独立核对/);
      await page.locator('#planningCarrier').selectOption('unknown');
      assert(await disabled());
      assert.match(await page.locator('#planningInputStatus').textContent(),/部署载体待确认/);
      await page.locator('#planningCarrier').selectOption('physical');
      assert.equal(await disabled(),false);
    }
    await page.locator('#designModule').selectOption('business');
    assert.equal(await field('dataTb').inputValue(),'1');
  });
  await check('reverse explicit capacity preserves both historical time bases',async()=>{
    await setup();
    const result=await read(()=>{
      $('designModule').value='reverse';
      const t=reverseTenantSpecs[0];
      Object.assign(t,{storageDemandMode:'explicit',dataTimeBasis:'current',currentDataTb:1,dataGrowthFactor:2,
        dataYears:2,shardCount:2,currentDnGroupDataInput:'[0.75, 0.25]'});
      render();
      const inspect=()=>{
        const d=latestDesignData,t=d?.tenantPlans[0];
        if(!t) throw Error($('planningInputStatus').textContent);
        return [t.storageDataBasis,t.futureDataTb,t.dnGroupDataTb];
      };
      const current=inspect();
      Object.assign(t,{dataTimeBasis:'planned',plannedDataTb:3.2,plannedDataYears:3,dnGroupDataInput:'[2.3, 0.9]'});
      render();
      return [current,inspect()];
    });
    assert.deepEqual(result,[['current',4,[3,1]],['planned',3.2,[2.3,.9]]]);
  });
  await check('downloaded workbook records timing and scope, and form fits three widths',async()=>{
    await setup({businessDataBasis:'planned',businessPlannedDataTb:3.2,businessPlannedDataYears:3,
      businessPlannedDnGroupDataInput:'[2.3, 0.9]',businessOnlineLoadBasis:'planned'});
    await field('businessDemandSource').fill('Q4 容量表 & 峰段计数');
    const wait = page.waitForEvent('download');
    await page.locator('#downloadExcelBtn').click();
    const file=await wait;
    assert.match(file.suggestedFilename(),/^不可采购草稿/);
    await file.saveAs(path.join(out,'planned-input.xlsx'));
    await fs.writeFile(path.join(out,'planned-input-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
    for (const width of [390,875,1440]) {
      await page.setViewportSize({width,height:1000});
      assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await field('businessDataBasis').locator('xpath=ancestor::label').screenshot({path:path.join(out,`basis-${width}.png`)});
    }
  });
} finally {
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
