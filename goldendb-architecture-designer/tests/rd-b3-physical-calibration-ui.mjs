import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=path.resolve(process.env.GOLDENDB_RELEASE_DIR||fileURLToPath(new URL('../',import.meta.url)));

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-b3');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({offline:true,viewport:{width:1440,height:950},acceptDownloads:true});
const results=[],errors=[];
page.on('pageerror',error=>errors.push(error.message));
const editor=page.locator('#physicalCalibrationInput');
const panel=page.locator('#physicalCalibrationPanel');
const rows=page.locator('#physicalCalibrationRows');
const status=page.locator('#physicalCalibrationStatus');
const counts=()=>page.evaluate(()=>[latestDesignData.totalCn,latestDesignData.dnInstances,getPlanServers(latestDesignData).length]);
async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}
}
async function submit(material){
  await editor.fill(JSON.stringify(material));
  await page.locator('#physicalCalibrationCheck').click();
}
let material, originalCounts;
try{
  await page.goto(pathToFileURL(path.join(root,'index.html')).href+'?view=expert');
  await page.evaluate(()=>{
    $('planningProduct').value='v6-distributed';
    $('planningBuild').value='V6.1.4-P2';
    $('onlineSizingBasis').value='dual';
    $('deploymentMode').value='local1az';
    $('dnReferenceQps').value='10000';
    $('cnReferenceQpsPerCore').value='1500';
    $('cnCalibrationSource').value='Legacy source fixture';
    Object.assign(businessTenantSpecs[0],{qps:9000,transactionTps:800,dnLocalTxnTps:100,dnLocalQps:9000,dataTb:1});
    $('businessServerConfigMode').value='customer';
    for(const [kind,model] of [['cn','Test-CN'],['dn','Test-DN']]){
      $(componentInputId(kind,'Enabled')).checked=true;
      for(const [key,value] of Object.entries({Model:model,CpuModel:'CPU-A',Arch:'x86_64',Os:'kylin'}))
        $(componentInputId(kind,key)).value=value;
    }
    render();
  });
  await panel.locator(':scope > summary').click();
  const template=async component=>{
    const target=await page.evaluate(component=>getPhysicalCalibrationTargets(latestDesignData).find(t=>t.component===component),component);
    assert(target?.hostDeclared);
    await page.locator('#physicalCalibrationTarget').selectOption(target.id);
    await page.locator('#physicalCalibrationTemplate').click();
    const doc=JSON.parse(await editor.inputValue());
    assert.equal(doc.schema,'goldendb-physical-calibration-v2');
    assert.equal(doc.records[0].measurement.build,null);
    for(const key of ['sockets','cores','memoryGb','dataDiskCount','dataDiskTb']){
      assert.equal(doc.records[0].measurement.host[key],null);
      assert(target.host[key]>0,key);
    }
    Object.assign(doc.records[0].measurement,{
      productId:target.productId,build:target.build,carrier:'physical',host:target.host,cores:target.cores,
      cpuUnit:'physicalCores',memory:target.memory,memoryUnit:'GB',component,
      scope:'single-instance',scenario:'normal',sqlModelId:'SQL-fixture',dataValue:1,dataUnit:'TB',concurrency:40,
      durationSeconds:600,source:'Synthetic run 4, p.2',
      rate:component==='dn'?{tps:500,qps:9000,basis:'safe',factor:null}:{tps:600,qps:1800,basis:'raw',factor:.7}
    });
    return doc;
  };
  await check('CN and primary DN declarations check independently and preserve planner counts',async()=>{
    await page.waitForFunction(()=>document.getElementById('physicalCalibrationStatus').textContent.includes('未评估'));
    assert(await page.evaluate(()=>getPerformanceEvidence(latestDesignData).some(row=>row.text.includes('Legacy source fixture')&&!row.verified)));
    originalCounts=await counts();
    material=await template('online-cn');
    material.records.push((await template('dn')).records[0]);
    await submit(material);
    assert.match(await status.textContent(),/同配置口径初筛/);
    assert.match(await rows.textContent(),/420 TPS \/ 1260 QPS/);
    assert.match(await rows.textContent(),/500 TPS \/ 9000 QPS/);
    assert.deepEqual(await counts(),originalCounts);
    assert.equal(await page.evaluate(()=>getProductionReport(latestDesignData).canDeploy),false);
  });
  await check('wrong disk setup invalidates only that host and duplicate build clears the review',async()=>{
    const edited=structuredClone(material);
    edited.records[0].measurement.host.dataDiskCount++;
    await submit(edited);
    const text=await rows.textContent();
    assert.match(text,/整机规格未填或不一致/);
    assert.doesNotMatch(text,/420 TPS/);
    assert.match(text,/500 TPS/);
    await editor.fill(JSON.stringify(material).replace('"build":','"build":"V7.0.1","build":'));
    await page.locator('#physicalCalibrationCheck').click();
    assert.match(await status.textContent(),/重复键/);
    assert.doesNotMatch(await rows.textContent(),/单实例初筛/);
    assert.deepEqual(await counts(),originalCounts);
  });
  await check('unsupported units and changing build revoke prior positive values',async()=>{
    const bad=structuredClone(material);
    bad.records[0].measurement.carrier='container';
    bad.records[1].measurement.cpuUnit='vCPU';
    await submit(bad);
    assert.match(await rows.textContent(),/容器和 vCPU 不能直接套用/);
    assert(!/单实例初筛/.test(await rows.textContent()));
    await submit(material);
    await page.locator('#planningBuild').fill('V6.1.4-P3');
    assert.match(await rows.textContent(),/已变化/);
    assert(!/单实例初筛/.test(await rows.textContent()));
    await page.locator('#planningBuild').fill('V6.1.4-P2');
    await editor.fill('{bad');
    assert.match(await status.textContent(),/未评估/);
    assert.equal(await page.evaluate(()=>latestDesignData.physicalCalibration),undefined);
    await page.locator('#physicalCalibrationCheck').click();
    assert.match(await status.textContent(),/JSON 无法读取/);
    assert.deepEqual(await counts(),originalCounts);
  });
  await check('download is a draft and includes the exact audit with no reverse leakage',async()=>{
    await submit(material);
    const pending=page.waitForEvent('download');
    await page.locator('#downloadExcelBtn').click();
    const file=await pending;
    assert.match(file.suggestedFilename(),/^不可采购草稿/);
    await file.saveAs(path.join(out,'physical-calibration.xlsx'));
    const model=await page.evaluate(()=>buildExcelSheets(latestDesignData));
    await fs.writeFile(path.join(out,'physical-calibration-model.json'),JSON.stringify(model));
    await page.locator('#designModule').selectOption('reverse');
    assert(await panel.isHidden());
    assert.equal(await page.evaluate(()=>latestDesignData.physicalCalibration),undefined);
    await page.locator('#designModule').selectOption('business');
    assert.match(await status.textContent(),/同配置口径初筛/);
  });
  await check('layout is readable on mobile and desktop',async()=>{
    for(const width of [390,875,1440]){
      await page.setViewportSize({width,height:950});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await panel.screenshot({path:path.join(out,`calibration-${width}.png`)});
    }
  });
  await check('split batch CN cannot borrow an online CN declaration',async()=>{
    await page.evaluate(()=>{
      Object.assign(businessTenantSpecs[0],{workloadMode:'split',onlineCoreTps:40,onlineCoreQps:200,
        onlineCalibrationMode:'safe',onlineBenchmarkSource:'fixture',batchDualBasis:'peak',
        batchTargetTps:400,batchTargetQps:6000,batchCoreTps:50,batchCoreQps:125,
        batchCalibrationMode:'safe',batchBenchmarkSource:'fixture'});
      render();
    });
    const batch=await template('batch-cn');
    batch.records[0].measurement.component='online-cn';
    await submit(batch);
    assert.match(await rows.textContent(),/同角色/);
    assert(!/单实例初筛/.test(await rows.textContent()));
    batch.records[0].measurement.component='batch-cn';
    await submit(batch);
    assert.match(await rows.textContent(),/跑批 CN.*420 TPS \/ 1260 QPS/);
  });
}finally{
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(x=>x.pass));
