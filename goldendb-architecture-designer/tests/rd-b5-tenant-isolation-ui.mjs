import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-b5');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:950},acceptDownloads:true});
const results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const panel=page.locator('#tenantIsolationPanel'),editor=page.locator('#tenantIsolationInput');
const status=page.locator('#tenantIsolationStatus'),rows=page.locator('#tenantIsolationRows');
const read=fn=>page.evaluate(fn);
const signature=()=>read(()=>{
  const d=latestDesignData;
  return [d.tenantPlans.map(t=>[t.tenantId,t.shardCount]),d.totalCn,d.dnInstances,d.gtmNodes,getPlanServers(d).map(h=>[h.id,h.roles])];
});
async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}
}
async function template(kind){
  await page.locator('#tenantIsolationKind').selectOption(kind);
  await page.locator('#tenantIsolationTemplate').click();
  return JSON.parse(await editor.inputValue());
}
async function submit(value){
  await editor.fill(JSON.stringify(value));
  await page.locator('#tenantIsolationCheck').click();
}
const fill=(draft,build='6.1.4-P2')=>{
  if (draft.proposal.kind!=='host-share') draft.proposal.clusterId='target-cluster';
  if (draft.proposal.kind==='tenant-merge') draft.proposal.tenantId='target-tenant';
  const ids=draft.members.map(m=>m.tenantId);
  draft.members.forEach((m,i)=>Object.assign(m,{businessId:'BIZ'+i,sourceClusterId:'source-'+i,
    compatibility:i===0?'MYSQL':'ORACLE',charset:'UTF8MB4',constraints:[],
    approval:{...draft.proposal,members:ids,build,decision:'approved',source:'Synthetic owner sign-off '+i}}));
  for (const key of Object.keys(draft.checks)) draft.checks[key]={decision:'supported',source:'Synthetic project '+key};
  draft.load={basis:'aligned',source:'Synthetic aligned replay',start:'2026-11-11T01:00:00.000Z',seconds:60,
    members:[{tenantId:ids[0],tps:[900,100],qps:[1000,9000]},{tenantId:ids[1],tps:[100,800],qps:[8000,1000]}]};
  return draft;
};
let aligned,baseline;
try{
  await page.goto(pathToFileURL(path.resolve('index.html')).href+'?view=expert');
  await read(()=>{
    for (const [id,value] of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.1.4-P2',
      onlineSizingBasis:'dual',deploymentMode:'local1az',cnReferenceQpsPerCore:1500,dnReferenceQps:10000,
      businessCnTenantPlacement:'shared',businessDnTenantPlacement:'shared'})) $(id).value=value;
    const second=createBusinessTenantSpec(2);
    businessTenantSpecs.push(second);
    businessTenantSpecs.forEach((t,i)=>Object.assign(t,{name:'重名测试',deploymentStrategy:'shared',
      dataTb:1,qps:i===0?9000:8000,transactionTps:i===0?900:800,dnLocalTxnTps:100,dnLocalQps:5000}));
    render();
  });
  await panel.locator(':scope > summary').click();
  await page.waitForFunction(()=>document.getElementById('tenantIsolationMembers').selectedOptions.length===2);
  await check('stable tenant IDs survive identical display names; template starts without approval',async()=>{
    baseline=await signature();
    const draft=await template('cluster-share');
    assert.equal(new Set(draft.members.map(m=>m.tenantId)).size,2);
    assert(draft.members.every(m=>m.approval===null));
    aligned=fill(draft);
    await submit(aligned);
    assert.match(await status.textContent(),/声明条件齐备，待项目复核/);
    assert.match(await rows.textContent(),/需精确构建支持/);
    assert.match(await rows.textContent(),/1000 TPS \/ 10000 QPS/);
    assert.match(await rows.textContent(),/TPS 峰值桶 2026-11-11T01:00:00.000Z，QPS 峰值桶 2026-11-11T01:01:00.000Z/);
    assert.deepEqual(await signature(),baseline);
    assert.equal(await read(()=>getProductionReport(latestDesignData).canDeploy),false);
  });
  await check('independent peaks are conservative and common-window refusal removes the peak',async()=>{
    const c=structuredClone(aligned);
    const ids=c.members.map(m=>m.tenantId);
    c.load={basis:'conservative',source:'Synthetic independent maxima',members:[
      {tenantId:ids[0],tps:900,qps:9000},{tenantId:ids[1],tps:800,qps:8000}]};
    await submit(c);
    assert.match(await rows.textContent(),/保守相加.*1700 TPS \/ 17000 QPS/);
    c.checks.changeWindow.decision='blocked';
    await submit(c);
    assert.match(await status.textContent(),/共同变更与回退窗口存在阻断/);
    assert(!/1700 TPS/.test(await rows.textContent()));
  });
  await check('cluster co-tenancy differs from tenant merge and host pool isolation',async()=>{
    await submit(fill(await template('tenant-merge')));
    assert.match(await status.textContent(),/兼容模式或字符集不同/);
    await read(()=>{businessTenantSpecs[1].deploymentStrategy='dedicated';render();});
    const host=fill(await template('host-share'));
    await submit(host);
    assert.match(await status.textContent(),/独立资源池冲突/);
    assert.match(await rows.textContent(),/跨成员共宿 0 台/);
    await read(()=>{businessTenantSpecs[1].deploymentStrategy='shared';render();});
    await submit(aligned);
    assert.deepEqual(await signature(),baseline);
  });
  await check('candidate becomes stale on build change and editing revokes the output immediately',async()=>{
    await page.locator('#planningBuild').fill('6.1.4-P3');
    assert.match(await status.textContent(),/待重新绑定/);
    assert(!/1000 TPS/.test(await rows.textContent()));
    await page.locator('#planningBuild').fill('6.1.4-P2');
    assert.match(await rows.textContent(),/1000 TPS/);
    const reserve=await read(()=>{
      const input=$('businessReserveRatio'),previous=input.value;
      input.value=Number(previous)===0.30?'0.35':'0.30';
      render();return previous;
    });
    assert.match(await status.textContent(),/待重新绑定/);
    await page.evaluate(reserve=>{$('businessReserveRatio').value=reserve;render();},reserve);
    assert.match(await rows.textContent(),/1000 TPS/);
    await editor.fill('{bad');
    assert.equal(await read(()=>latestDesignData.tenantIsolationReview),undefined);
    assert.match(await status.textContent(),/未评估/);
    await page.locator('#tenantIsolationCheck').click();
    assert.match(await status.textContent(),/JSON 无法读取/);
    await submit(aligned);
  });
  await check('actual draft Excel reflects the audit; reverse and prior plan stay independent',async()=>{
    const wait=page.waitForEvent('download');
    await page.locator('#downloadExcelBtn').click();
    const file=await wait;
    assert.match(file.suggestedFilename(),/^不可采购草稿/);
    await file.saveAs(path.join(out,'tenant-isolation.xlsx'));
    await fs.writeFile(path.join(out,'tenant-isolation-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
    await page.locator('#designModule').selectOption('reverse');
    assert(await panel.isHidden());
    assert.equal(await read(()=>latestDesignData.tenantIsolationReview),undefined);
    await page.locator('#designModule').selectOption('business');
    assert.match(await rows.textContent(),/1000 TPS/);
    assert.deepEqual(await signature(),baseline);
  });
  await check('candidate editor and audit are readable at three widths',async()=>{
    for(const width of [390,875,1440]){
      await page.setViewportSize({width,height:950});
      assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await panel.screenshot({path:path.join(out,`tenant-isolation-${width}.png`)});
    }
  });
}finally{
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
