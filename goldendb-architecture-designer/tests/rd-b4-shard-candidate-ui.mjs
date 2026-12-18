import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-b4');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:950},acceptDownloads:true});
const results=[],errors=[];
page.on('pageerror',error=>errors.push(error.message));
const field=key=>page.locator(`[data-mode="business"][data-index="0"][data-key="${key}"]`);
const editor=field('shardCandidateInput');
const review=page.locator('#shardCandidateReview');
const data=fn=>page.evaluate(fn);
const counts=()=>data(()=>[latestDesignData.shardCount,latestDesignData.dnInstances,getPlanServers(latestDesignData).length]);
async function check(name,fn) {
  try{await fn();results.push({name,pass:true});}
  catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}
}
let sample, baseline;
try{
  await page.goto(pathToFileURL(path.resolve('index.html')).href+'?view=expert');
  await page.evaluate(()=>{
    Object.assign(businessTenantSpecs[0],{dataTb:4,qps:9000,transactionTps:800,dnLocalTxnTps:100,dnLocalQps:9000,
      minShardsManual:true,minShards:2,dnGroupDataInput:'[1,3]'});
    for(const [key,value] of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.1.4-P2',
      onlineSizingBasis:'dual',deploymentMode:'local1az',cnReferenceQpsPerCore:1500,dnReferenceQps:10000,
      maxShardTb:2,growthFactor:1})) $(key).value=value;
    $('forceEven').checked=false;
    render();
  });
  await check('current hottest group uses actual declared placement capacity, not average',async()=>{
    const r=await review.textContent();
    assert.match(r,/存在容量缺口.*最大组 G2 = 3 \/ 2 TB/);
    assert.match(r,/热点负载未评估/);
    baseline=await counts();
    assert.equal(baseline[0],2);
    const group=await data(()=>{const t=latestDesignData.tenantPlans[0];return [getDnGroupDataTb(t,1),getDnGroupDataTb(t,2)];});
    assert.deepEqual(group,[1,3]);
  });
  await check('candidate compares actual remap, row limit and a hot key without applying Group count',async()=>{
    await page.locator('[data-shard-editor="0"] > summary').click();
    assert(await editor.isVisible());
    assert(await editor.locator('xpath=ancestor::label').locator('[data-planning-guide="specific"] summary').isVisible());
    await page.locator('[data-action="load-shard-candidate-template"][data-index="0"]').click();
    sample=JSON.parse(await editor.inputValue());
    assert.equal(sample.groups,2);
    Object.assign(sample,{groups:3,mapping:{key:'account_id',source:'Synthetic route replay'},
      dataByGroupTb:[2.5,1,.5],
      table:{name:'ledger',rows:240000000,source:'Synthetic row growth',rowsByGroup:[120000000,60000000,60000000],
        limit:{rows:100000000,source:'Synthetic project policy'},keys:{distinct:6,maxRows:110000000,source:'Synthetic hot key report'}}});
    await editor.fill(JSON.stringify(sample));
    assert.match(await review.textContent(),/候选存在缺口.*仅加 Group 无法解决/);
    assert.match(await review.textContent(),/行数均摊下界 3 Group/);
    assert.deepEqual(await counts(),baseline);
  });
  await check('invalid and stale declarations revoke previous numbers while draft remains usable',async()=>{
    const bad=structuredClone(sample);
    bad.dataByGroupTb=[3,2,1];
    await editor.fill(JSON.stringify(bad));
    let body=await review.textContent();
    assert.match(body,/资料需修正.*合计/);
    assert(!body.includes('最大单键 110000000'));
    await editor.fill(JSON.stringify(sample));
    await page.locator('#planningBuild').fill('6.1.4-P3');
    body=await review.textContent();
    assert.match(body,/待重新映射/);
    assert(!body.includes('最大单键 110000000'));
    await page.locator('#planningBuild').fill('6.1.4-P2');
    assert.equal(JSON.parse(await editor.inputValue()).binding,sample.binding);
    assert.match(await review.textContent(),/候选存在缺口/);
    assert.deepEqual(await counts(),baseline);
  });
  await check('draft Excel includes distinct capacity and row findings, reverse does not inherit them',async()=>{
    const pending=page.waitForEvent('download');
    await page.locator('#downloadExcelBtn').click();
    const file=await pending;
    assert.match(file.suggestedFilename(),/^不可采购草稿/);
    await file.saveAs(path.join(out,'shard-candidate.xlsx'));
    await fs.writeFile(path.join(out,'shard-candidate-model.json'),JSON.stringify(await data(()=>buildExcelSheets(latestDesignData))));
    await page.locator('#designModule').selectOption('reverse');
    assert.equal(await review.count(),0);
    assert.equal(await data(()=>latestDesignData.shardCandidateReviews),undefined);
    await page.locator('#designModule').selectOption('business');
    assert.match(await review.textContent(),/仅加 Group 无法解决/);
  });
  await check('current capacity and local workload peaks may point to different Groups',async()=>{
    await data(()=>{
      const t=businessTenantSpecs[0];
      t.dnLoadMode='local';
      t.dnLocalWorkloadInput=JSON.stringify({schema:'goldendb-dn-local-workload-v1',unit:'local-txn/s',basis:'planned',
        groupCount:2,businessDbTps:800,sqlModelId:'SQL-1',partitionModelId:'KEY-1',source:'Synthetic group load',
        groups:[1000,800],hotKeyAssessment:'listed',hotKeys:[{id:'hashed-A',group:1,rate:600}]});
      render();
    });
    const body=await review.textContent();
    assert.match(body,/最大组 G2 = 3 \/ 2 TB/);
    assert.match(body,/本地负载申报峰值 G1 = 1000 local-txn\/s.*已列单键负载下界 600 local-txn\/s/);
    assert.match(body,/待重新映射/);
    await data(()=>{const t=businessTenantSpecs[0];t.dnLoadMode='transaction-share';render();});
  });
  await check('another tenant cannot reuse the first tenant candidate binding',async()=>{
    const states=await data(()=>{
      const t=createBusinessTenantSpec(2);
      Object.assign(t,{qps:9000,transactionTps:800,dnLocalTxnTps:100,dnLocalQps:9000,dataTb:4,
        minShardsManual:true,minShards:2,shardCandidateInput:businessTenantSpecs[0].shardCandidateInput});
      businessTenantSpecs.push(t);
      render();
      const result=latestDesignData.tenantPlans.map(t=>latestDesignData.shardCandidateReviews[t.tenantId].status);
      businessTenantSpecs.pop();
      render();
      return result;
    });
    assert.deepEqual(states,['候选存在缺口','待重新映射']);
  });
  await check('optional editor and report fit mobile, tablet and desktop',async()=>{
    if(!await review.evaluate(e=>e.open))await review.locator('summary').click();
    for(const width of [390,875,1440]){
      await page.setViewportSize({width,height:950});
      assert(await data(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await review.screenshot({path:path.join(out,`candidate-${width}.png`)});
    }
  });
}finally{
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(x=>x.pass));
