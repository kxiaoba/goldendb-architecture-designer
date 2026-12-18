import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-c1');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:950},acceptDownloads:true});
const results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const panel=page.locator('#gtmWindowPanel'),editor=page.locator('#gtmWindowInput');
const status=page.locator('#gtmWindowStatus'),rows=page.locator('#gtmWindowRows'),select=page.locator('#gtmWindowGroup');
const read=fn=>page.evaluate(fn);
const counts=()=>read(()=>[latestDesignData.totalCn,latestDesignData.dnInstances,latestDesignData.gtmNodes,getPlanServers(latestDesignData).length]);
async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}
}
async function loadTemplate(){
  await page.locator('#gtmWindowTemplate').click();
  return JSON.parse(await editor.inputValue());
}
function fill(input){
  Object.assign(input,{operationModelId:'MIX-1',operations:[
    {id:'allocate',definition:'Synthetic allocation events'},{id:'release',definition:'Synthetic release events'}]});
  Object.assign(input.run,{id:'RUN-1',start:'2026-11-11T01:00:00.000Z',seconds:60,
    serviceInstanceId:input.instances[0],serviceRole:'primary',roleSource:'Synthetic role capture',roleStable:true});
  const numbers=[[[10,2],[2,1]],[[1,12],[1,3]],[[0,5],[0,2]]];
  input.streams.forEach((s,i)=>Object.assign(s,{source:'Synthetic stream '+i,
    values:[{operationId:'allocate',rates:numbers[i][0]},{operationId:'release',rates:numbers[i][1]}]}));
  input.background={state:'recorded',source:'Synthetic background',
    values:[{operationId:'allocate',rates:[1,0]},{operationId:'release',rates:[0,1]}]};
  return input;
}
async function submit(input){
  await editor.fill(JSON.stringify(input));
  await page.locator('#gtmWindowCheck').click();
}
let shared,original;
try{
  await page.goto(pathToFileURL(path.resolve('index.html')).href+'?view=expert');
  await read(()=>{
    for(const [key,value] of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.1.4-P2',
      onlineSizingBasis:'dual',deploymentMode:'local1az',cnReferenceQpsPerCore:1500,dnReferenceQps:10000,
      gtmBindMode:'shared'})) $(key).value=value;
    const t=createBusinessTenantSpec(2);
    businessTenantSpecs.push(t);
    renderWorkloadEditor(t,1);
    businessTenantSpecs.forEach((s,i)=>Object.assign(s,{deploymentStrategy:'shared',dataTb:1,
      qps:9000,transactionTps:800,dnLocalTxnTps:100,dnLocalQps:9000}));
    Object.assign(t,{workloadMode:'split',onlineCoreTps:40,onlineCoreQps:200,onlineCalibrationMode:'safe',
      onlineBenchmarkSource:'Online fixture',batchDualBasis:'peak',batchTargetTps:400,batchTargetQps:6000,
      batchCoreTps:50,batchCoreQps:125,batchCalibrationMode:'safe',batchBenchmarkSource:'Batch fixture'});
    render();
  });
  assert(await read(()=>Boolean(latestDesignData)),await page.locator('#planningInputStatus').textContent());
  await panel.locator(':scope > summary').click();
  await page.waitForFunction(()=>document.getElementById('gtmWindowGroup').options.length===1);
  await check('shared group template covers both tenants and the split batch, with no assumed counters',async()=>{
    original=await counts();
    const input=await loadTemplate();
    assert.equal(input.groupId,'GTM-SYS');
    assert.equal(input.streams.length,3);
    assert.equal(input.streams.filter(s=>s.workload==='batch').length,1);
    assert.equal(input.background.state,'unknown');
    assert(input.streams.every(s=>s.values[0].rates===null));
    shared=fill(input);
    await submit(shared);
    assert.match(await status.textContent(),/同窗账本齐备，能力未评估/);
    assert.match(await rows.textContent(),/操作 allocate.*19 gtm-op\/s/);
    assert.match(await rows.textContent(),/操作 release.*7 gtm-op\/s/);
    assert.match(await rows.textContent(),/组总操作量.*26 gtm-op\/s.*01:01:00/);
    assert.deepEqual(await counts(),original);
    assert.equal(await read(()=>getProductionReport(latestDesignData).canDeploy),false);
  });
  await check('missing members, unknown background and wrong units withdraw all summary rates',async()=>{
    for(const mutate of [m=>m.streams.pop(),m=>m.background.state='unknown',m=>m.unit='db-tps']){
      const input=structuredClone(shared);mutate(input);
      await submit(input);
      assert(!/同窗账本齐备/.test(await status.textContent()));
      assert(!/26 gtm-op/.test(await rows.textContent()));
      assert.equal(await read(()=>latestDesignData.gtmWindowReviews['GTM-SYS'].totals),null);
    }
    await submit(shared);
    await editor.fill('{bad');
    assert.match(await status.textContent(),/未评估/);
    assert.equal(await read(()=>latestDesignData.gtmWindowReviews),undefined);
    await page.locator('#gtmWindowCheck').click();
    assert.match(await status.textContent(),/JSON 无法读取/);
    await submit(shared);
  });
  await check('new group member and replica changes invalidate the old binding',async()=>{
    await read(()=>{
      const t=createBusinessTenantSpec(3);
      Object.assign(t,{deploymentStrategy:'shared',qps:1000,transactionTps:100,dnLocalTxnTps:100,dnLocalQps:1000,dataTb:1});
      businessTenantSpecs.push(t);render();
    });
    assert.match(await status.textContent(),/待重新绑定/);
    await read(()=>{businessTenantSpecs.pop();render();});
    assert.match(await rows.textContent(),/26 gtm-op/);
    const control=page.locator('#businessParams [data-global-options="control"]');
    if(!await control.evaluate(e=>e.open))await control.locator(':scope > summary').click();
    await page.locator('#businessGtmReplicasPerGroup').fill('4');
    assert.match(await status.textContent(),/待重新绑定/);
    await page.locator('#businessGtmReplicasPerGroup').fill('0');
    assert.match(await rows.textContent(),/26 gtm-op/);
  });
  await check('dedicated groups retain separate drafts and shared draft restores by group identity',async()=>{
    await page.locator('#gtmBindMode').selectOption('dedicated');
    assert.equal(await select.locator('option').count(),2);
    const groups=await select.locator('option').evaluateAll(options=>options.map(o=>o.value));
    for(const id of groups){
      await select.selectOption(id);
      const input=await loadTemplate();
      assert.equal(new Set(input.streams.map(s=>s.tenantId)).size,1);
      await submit(fill(input));
      assert.match(await status.textContent(),/同窗账本齐备/);
    }
    await select.selectOption(groups[0]);
    assert.equal(JSON.parse(await editor.inputValue()).groupId,groups[0]);
    assert.match(await status.textContent(),/同窗账本齐备/);
    await page.locator('#gtmBindMode').selectOption('shared');
    assert.equal(JSON.parse(await editor.inputValue()).groupId,'GTM-SYS');
    assert.match(await rows.textContent(),/26 gtm-op/);
    assert.deepEqual(await counts(),original);
  });
  await check('actual workbook carries the group ledger and reverse stays independent',async()=>{
    const pending=page.waitForEvent('download');
    await page.locator('#downloadExcelBtn').click();
    const file=await pending;
    assert.match(file.suggestedFilename(),/^不可采购草稿/);
    await file.saveAs(path.join(out,'gtm-window.xlsx'));
    await fs.writeFile(path.join(out,'gtm-window-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
    await page.locator('#designModule').selectOption('reverse');
    assert(await panel.isHidden());
    assert.equal(await read(()=>latestDesignData.gtmWindowReviews),undefined);
    await page.locator('#designModule').selectOption('business');
    assert.match(await rows.textContent(),/26 gtm-op/);
    await page.locator('#planningProduct').selectOption('v6-centralized');
    assert(await panel.isHidden());
    assert.equal(await read(()=>latestDesignData.gtmNodes),0);
    await page.locator('#planningProduct').selectOption('v6-distributed');
    assert.match(await rows.textContent(),/26 gtm-op/);
  });
  await check('same-window results and the optional editor fit three viewport widths',async()=>{
    for(const width of [390,875,1440]){
      await page.setViewportSize({width,height:950});
      assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await panel.screenshot({path:path.join(out,`gtm-window-${width}.png`)});
    }
  });
}finally{
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
