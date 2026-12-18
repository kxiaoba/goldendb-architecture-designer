import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-15a');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const p=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:960}});
p.setDefaultTimeout(12000);
const results=[],errors=[];
p.on('pageerror',e=>errors.push(e.message));
const open=name=>p.goto(new URL('../'+name+'?inputs=all',import.meta.url).href);
const report=()=>p.evaluate(()=>GoldenDBFixedView.getCurrent());
const field=(row,key)=>p.locator('#tenants tr').nth(row).locator('[data-key="'+key+'"]');
const select=(id,value)=>p.locator('#'+id).selectOption(value);
const fill=(id,value)=>p.locator('#'+id).fill(value);
const click=id=>p.locator('#'+id).click();
async function check(name,run){
  try{await run();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});console.error(name,error);}
}
async function download(selector,name){
  const pending=p.waitForEvent('download');
  await click(selector);
  const d=await pending;
  assert.equal(await d.failure(),null);
  assert.match(d.suggestedFilename(),/^不可采购草稿/);
  const file=path.join(out,name);
  await d.saveAs(file);
  return name.endsWith('.json')?JSON.parse(await fs.readFile(file,'utf8')):file;
}
async function main(entry,product,oneShard=false){
  await p.evaluate(({entry,product,oneShard})=>{
    resetForm();
    for(const [id,value] of Object.entries({designModule:entry,planningProduct:product,planningBuild:product.includes('v7')?'7.0.1-test':'6.2.1-test',
      dbShape:product==='v6-centralized'?'centralized':'distributed',deploymentMode:'local2az',reverseDeploymentMode:'local2az',
      onlineSizingBasis:'converted',sqlPerTxn:20,sqlPerTxnSource:'Synthetic scope',years:0,reverseServerCount:90,
      gtmInstanceCores:4,gtmInstanceMemory:16,gtmInstanceSource:'Synthetic scope',managementInstanceCores:4,
      managementInstanceMemory:16,managementInstanceSource:'Synthetic scope'}))$(id).value=value;
    Object.assign(businessTenantSpecs[0],{dataTb:.5,qps:5000});
    if(product==='v6-mixed'){
      Object.assign(businessTenantSpecs[0],{type:'centralized',deploymentStrategy:'dedicated'});
      businessTenantSpecs.push({...businessTenantSpecs[0],tenantId:undefined,name:'Distributed test',type:'distributed'});
      Object.assign(reverseTenantSpecs[0],{type:'centralized'});
      Object.assign(reverseTenantSpecs[1],{type:'distributed',shardCount:2});
    }
    if(oneShard){
      Object.assign(reverseTenantSpecs[0],{shardCount:1});
      Object.assign(businessTenantSpecs[0],{minShards:1,minShardsManual:true});
    }
    render();
  },{entry,product,oneShard});
}
try{
  await open('fixed-constraints.html');
  await check('original 60 stays diagnostic and cannot be rebound as pure V6 distributed',async()=>{
    const r=await report();
    assert.equal(r.total,212);
    assert.equal(r.product,null);
    assert.equal(r.deploymentShape,null);
    await select('fixedPlanningProduct','v6-distributed');
    await fill('fixedPlanningBuild','6.2.1-test');
    await click('run');
    assert.equal(await report(),null);
    assert.match(await p.locator('#result .error').innerText(),/租户3 分布式至少需要 2 个 DN Group/);
    assert.equal(await p.locator('#exportClusterPackage').isDisabled(),true);
  });
  await check('mixed 60 keeps 24/3/1 Groups and places 206 components without tenant-three GTM',async()=>{
    await click('loadMixedPreset');
    const r=await report();
    assert.equal(r.deploymentShape,'mixed');
    assert.equal(r.product.mode,'mixed');
    assert.deepEqual(r.config.tenants.map(t=>[t.shards,t.gtmReplicas]),[[24,6],[3,6],[1,0]]);
    assert.equal(r.total,206);
    assert.deepEqual(r.summary,{DN:168,CN:18,GTM:12,'管理':6,'运维CN':2});
    assert.equal(r.requiredServers,58);
    assert.equal(r.freeHosts,2);
    assert.equal(r.audit.maxComponents,4);
    assert.equal(r.audit.passed,true);
    assert.equal(r.productionReview.canDeploy,false);
    assert.deepEqual([0,1].map(site=>r.hosts.filter(h=>h.site===site).flatMap(h=>h.components).length),[103,103]);
    assert.ok(r.hosts.flatMap(h=>h.components).every(c=>c.type!=='GTM'||c.tenant!=='T3'));
    assert.ok(r.hosts.flatMap(h=>h.components).every(c=>c.role!=='主'||c.site===0));
    const packet=await download('exportClusterPackage','mixed-60-package.json');
    assert.equal(packet.plan.snapshot.deploymentShape,'mixed');
    assert.equal(await p.evaluate(packet=>GoldenDBDrspBoundary.auditPackage(packet).valid,packet),true);
    const fake=structuredClone(packet);
    fake.plan.snapshot.product.mode='centralized';
    assert.equal(await p.evaluate(packet=>GoldenDBDrspBoundary.auditPackage(packet).valid,fake),false);
    await download('downloadJson','mixed-60-diagnostic.json');
    const html=await download('downloadReport','mixed-60-layout.html');
    assert.match(await fs.readFile(html,'utf8'),/实际租户形态 集中式 \+ 分布式（混合）/);
  });
  await check('fixed centralized generates CN and single-group DN with no GTM instances',async()=>{
    await select('fixedPlanningProduct','v6-centralized');
    for(let i=0;i<3;i++){
      await field(i,'shards').fill('1');
      await field(i,'gtmReplicas').fill('0');
    }
    await click('run');
    const r=await report();
    assert.deepEqual(r.summary,{DN:18,CN:18,GTM:0,'管理':6,'运维CN':2});
    assert.equal(r.deploymentShape,'centralized');
    const packet=await download('exportClusterPackage','central-fixed-package.json');
    assert.equal(packet.plan.replicaGroups.filter(g=>g.type==='GTM').length,0);
    assert.equal(await p.evaluate(packet=>GoldenDBDrspBoundary.auditPackage(packet).valid,packet),true);
    await field(0,'gtmReplicas').fill('2');
    await click('run');
    assert.match(await p.locator('#result .error').innerText(),/专属 GTM 副本数须填写 0/);
  });
  await open('index.html');
  await check('main entrances export explicit mixed shape and reject manual distributed single-group inputs',async()=>{
    for(const entry of ['business','reverse']){
      await main(entry,'v6-mixed');
      const state=await p.evaluate(()=>({
        shape:latestDesignData.shape,
        deploymentShape:latestDesignData.deploymentShape,
        groups:latestDesignData.tenantPlans.map(t=>t.shardCount),
        tenantGtm:latestDesignData.tenantPlans[0].gtmLabel
      }));
      assert.deepEqual(state,{shape:'distributed',deploymentShape:'mixed',groups:[1,2],tenantGtm:'无租户 GTM'});
      assert.match(await p.locator('#summaryShape').innerText(),/混合/);
      const packet=await download('exportClusterPackage',entry+'-mixed-package.json');
      assert.equal(packet.plan.snapshot.deploymentShape,'mixed');
      await main(entry,'v6-distributed',true);
      assert.equal(await p.evaluate(()=>latestDesignData),null);
      assert.match(await p.locator('#planningInputStatus').innerText(),/DN Group.*2/);
      assert.equal(await p.locator('#downloadExcelBtn').isDisabled(),true);
    }
  });
  await check('V7 and Lite V7 stay unmodelled independently of V6 selection',async()=>{
    for(const product of ['v7-distributed','lite-v7']){
      await main('business',product);
      assert.equal(await p.evaluate(()=>latestDesignData),null);
      assert.equal(await p.locator('#exportClusterPackage').isDisabled(),true);
    }
  });
}finally{
  await browser.close();
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
}
for(const row of results)console.log((row.pass?'PASS ':'FAIL ')+row.name);
assert.deepEqual(errors,[]);
assert.equal(results.length,5);
assert.ok(results.every(r=>r.pass));
