import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/gd-review');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true}), p=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
const results=[],errors=[];
p.on('pageerror',e=>errors.push(e.message));
async function test(name,fn){try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:String(e.stack||e)});console.error(name,e.message);}}
const open=(name='index.html')=>p.goto(pathToFileURL(path.join(process.cwd(),name)).href+'?inputs=all');
const e=(fn,arg)=>p.evaluate(fn,arg);
const input=(id,value)=>p.locator('#'+id).fill(String(value));
const select=(id,value)=>p.locator('#'+id).selectOption(value);
const tenant=(key)=>p.locator(`[data-mode="business"][data-index="0"][data-key="${key}"]`).first();
async function legacy(product='v6-distributed'){
  await e(({product})=>{$('planningProduct').value=product;$('planningBuild').value='6.2.1-test';$('onlineSizingBasis').value='converted';$('sqlPerTxn').value=20;$('sqlPerTxnSource').value='Synthetic regression: paired counts';$('dbShape').value=product==='v6-centralized'?'centralized':'distributed';render();},{product});
}
async function dual(){
  await e(()=>{$('planningProduct').value='v6-distributed';$('planningBuild').value='6.2.1-test';$('cnCalibrationWaterMode').value='safe';$('cnReferenceQpsPerCore').value=1875;$('dnReferenceQps').value=10000;$('singleCoreTps').value=187.5;$('singleCoreTps').step='any';$('years').value=0;Object.assign(businessTenantSpecs[0],{qps:60000,transactionTps:1000,dnLocalTxnTps:1000,dnLocalQps:12000});render();});
}
async function download(selector,name){
  const [d]=await Promise.all([p.waitForEvent('download',{timeout:30000}),p.locator(selector).click()]);
  await d.saveAs(path.join(out,name));
  return d.suggestedFilename();
}
try{
  await test('GD01 blank product and build disable layout/export',async()=>{
    await open();assert(await p.locator('#downloadExcelBtn').isDisabled());
    await select('planningProduct','v6-distributed');assert(await p.locator('#downloadExcelBtn').isDisabled());
    await input('planningBuild','7.1.1-test');assert(await p.locator('#downloadExcelBtn').isDisabled());
    await input('planningBuild','6.2.1-test');assert(await p.locator('#downloadExcelBtn').isDisabled());
    assert.match(await p.locator('#planningInputStatus').textContent(),/口径待确认/);
    assert.equal(await e(()=>$('sqlPerTxn').value),'');
  });
  await test('GD01 V6 centralized CN=15/GTM=0; V7 and Lite fail closed',async()=>{
    await legacy('v6-centralized');assert.deepEqual(await e(()=>[latestDesignData.shape,latestDesignData.totalCn,latestDesignData.gtmNodes,latestDesignData.shardCount]),['centralized',15,0,1]);
    const [tpl,bad]=await e(()=>{const c=getProductionContext(latestDesignData),t=GoldenDBProductionContract.template(c);const b=structuredClone(t);b.design.targetVersion='6.2.2-test';return [t.design.productId,GoldenDBProductionContract.evaluate(b,c).issues.some(i=>i.code==='planning-product-mismatch')];});
    assert.equal(tpl,'goldendb-v6');assert.equal(bad,true);
    for(const [product,pattern] of [['lite-v7',/没有 CN\/GTM/],['v7-distributed',/不能套用 V6/]]){await select('planningProduct',product);assert(await p.locator('#downloadExcelBtn').isDisabled());assert.equal(await e(()=>latestDesignData),null);assert.match(await p.locator('#planningInputStatus').textContent(),pattern);}
  });
  await test('GD02/08/09 reverse centralized 4/4/2 and Excel draft; 100% gives 12',async()=>{
    await select('planningProduct','v6-centralized');await select('designModule','reverse');
    assert.deepEqual(await e(()=>[latestDesignData.shape,latestDesignData.gtmNodes,latestDesignData.totalCn,latestDesignData.tenantPlans.map(t=>t.cnByAz),latestDesignData.siteCapacityFactors]),['centralized',0,10,[[2,2,1],[2,2,1]],[1,1,.5]]);
    assert.match(await p.locator('#downloadExcelBtn').textContent(),/诊断草稿/);
    assert.match(await download('#downloadExcelBtn','reverse-draft.xlsx'),/^不可采购草稿/);
    const dn=await e(()=>latestDesignData.dnInstances);
    await input('reverseDrCapacityRatio',1);
    assert.deepEqual(await e(()=>[latestDesignData.totalCn,latestDesignData.dnInstances]),[12,dn]);
    assert(!((await p.locator('#riskList').textContent()).includes('/100')));
  });
  await test('GD03 independent TPS/QPS max, independently limiting DN QPS',async()=>{
    await open();await dual();
    assert.deepEqual(await e(()=>{const d=latestDesignData,t=d?.tenantPlans[0];return d&&[t.cnCountByTps,t.cnCountByQps,t.cnPerAz,t.dnCountByTps,t.dnCountByQps,t.shardByTps,d.cnSingleNodeTps,d.cnCoreSafeQps*d.cnPlanningCores];}),[1,1,2,1,2,2,6000,60000]);
    await tenant('qps').fill('180001');assert.deepEqual(await e(()=>{const t=latestDesignData.tenantPlans[0];return [t.cnCountByQps,t.cnPerAz];}),[4,4]);
    await tenant('transactionTps').fill('');assert(await p.locator('#downloadExcelBtn').isDisabled());assert.match(await p.locator('#planningInputStatus').textContent(),/口径待确认/);
  });
  await test('GD04 raw and pre-water benchmark; GD11 express 8 data copies',async()=>{
    await open();await legacy();
    assert.deepEqual(await e(()=>[latestDesignData.cnPlanningCores,latestDesignData.cnSingleNodeTps,latestDesignData.tenantPlans[0].cnByAz]),[32,1120,[6,6,3]]);
    assert.match(await p.locator('#formulaOutput').textContent(),/单实例可装入核数/);
    await select('cnCalibrationWaterMode','safe');assert.equal(await e(()=>latestDesignData.cnSingleNodeTps),1600);
    await tenant('replicaCount').fill('8');assert.equal(await e(()=>latestDesignData.tenantPlans[0].replicasPerShard),8);
    assert(!((await p.locator('#planningInputStatus').textContent()).includes('不得大于 7')));
  });
  await test('GD05 project density, actual host loss stays evaluated',async()=>{
    await open();await legacy();
    await e(()=>{$('businessProductionTenantCnLimit').value=2;const t=businessTenantSpecs[0];Object.assign(t,{cnSizingMode:'manual',cnCores:8,cnMemoryGb:32,cnPerAz:6,cnPerAzManual:true,qps:12000});render();});
    assert.deepEqual(await e(()=>[latestDesignData.resourceReduction.maxTenantCnPerServer,latestDesignData.serverSizing.cnSameTenantHostViolations.length]),[2,0]);
    assert(await e(()=>getActualCnCapacityAudits(latestDesignData).filter(a=>a.required).every(a=>a.actual===6&&a.largestHost===2&&a.oneHostWithinCapacity)));
    assert.match(await p.locator('#riskList').textContent(),/项目策略/);
    assert(!(await p.locator('#riskList').textContent()).includes('只能承载该租户'));
  });
  await test('GD06/13 independent control demands and two water denominators',async()=>{
    const [one,two,unknown]=await e(()=>{
      const spec={cores:64,memoryGb:256,diskTb:1.92},server={spec,roles:["管理节点"]},data={managementNodes:1,reserveRatio:.35,tenantPlans:[],controlResources:{management:{cpu:42,memory:32,declared:true}}};
      const one=getServerResourceAudit(server,data);
      const two=getServerResourceAudit({spec:{...spec,cores:32},roles:["管理节点"]},{...data,controlResources:{management:{cpu:20,memory:32,declared:true}}},{cpu:20,memory:32,disk:0});
      const host=getPlanServers(latestDesignData).find(h=>h.roles.includes("管理节点"));
      return [one,two,getServerAuditStatus(host).status];
    });
    assert.equal(one.physicalPercent.cpu,65.6);assert.equal(one.usablePercent.cpu,101);assert.equal(one.withinWatermark,false);
    assert.equal(two.used.cpu,40);assert.equal(two.withinWatermark,false);assert.equal(unknown,'未评估');
  });
  await test('GD07 four-copy failures and five-copy 2+2+1; GD08/14/15 honest output',async()=>{
    await open();await legacy();
    const rows=await e(()=>getReplicaSiteAudit(latestDesignData));
    assert.deepEqual(rows.slice(0,6).map(r=>r.remaining),[2,3,3,3,2,3]);
    assert(rows.every(r=>r.electionStatus.startsWith('未评估')&&r.arbitratorDataTb===0));
    await tenant('replicaCount').fill('5');assert(await e(()=>getReplicaSiteAudit(latestDesignData).every(r=>r.distribution==='2+2+1')));
    assert(!(await p.locator('#haGuide').textContent()).includes('已按架构资料核对'));
    const old=await e(()=>{const el=document.createElement('div');el.innerHTML=renderBusinessTopology(latestDesignData);return (el.textContent.match(/[0-9]+ GTM/g)||[]).join('/');});
    assert.equal(old,'2 GTM/2 GTM/1 GTM');
    await tenant('replicaCount').fill('4');
    assert.match(await download('#downloadExcelBtn','business-draft.xlsx'),/^不可采购草稿/);
    assert.match(await download('#downloadTopologyBtn','business-draft.png'),/^不可采购草稿/);
    await select('deploymentMode','local2az');assert(!(await p.locator('body').innerText()).includes('RPO=0'));
  });
  await test('GD10 no mixed DN rate; skew conserves 4TB, actual hottest uses 4TB',async()=>{
    await open();await legacy();
    await e(()=>{const t=businessTenantSpecs[0];renderWorkloadEditor(t,0);Object.assign(t,{workloadMode:'split',qps:10000,onlineSqlPerTxn:10,batchRate:10000,batchSqlPerTxn:10,batchCoreTps:100,batchRateMode:'qps',jointDnTps:'',dataTb:4,minShards:2,minShardsManual:true,dnDataSkewFactor:2});$('maxShardTb').value=4;render();});
    assert.deepEqual(await e(()=>{const d=latestDesignData,t=d?.tenantPlans[0];return d&&[t.shardByTps,t.recommendedShardCount,t.plannedTxnTps,getDnGroupDataTb(t,1),getDnGroupDataTb(t,2),getRoleResourceDemand(getTenantKey(t)+'-DN-G1-Master',d.tenantPlans,d).disk];}),[null,null,null,4,0,4]);
  });
  await test('GD12 indexes/logs affect 5 groups; backup separate; legacy RAID unknown',async()=>{
    await open();await legacy();
    await e(()=>{Object.assign(businessTenantSpecs[0],{dataTb:1,dnIndexPercent:100,dnTenantLogTb:.2,dnExternalBackupTb:3});$('maxShardTb').value=.5;render();});
    assert.deepEqual(await e(()=>{const t=latestDesignData.tenantPlans[0];return [t.futureDataTb,t.shardByCapacity,t.containerReferenceGroups,t.capacityInputs.backupDataTb];}),[2.2,5,5,3]);
    assert.match(await p.locator('#formulaOutput').textContent(),/RAID、日志等净空间未评估/);
  });
  await test('GD16 fixed 60 preserves counts and local-only masters, drafts all files',async()=>{
    await open('fixed-constraints.html');
    const [h,tot,summary,sites,d]=await e(()=>{const r=GoldenDBFixedView.getCurrent();return [r.hosts.length,r.total,r.summary,[...new Set(r.hosts.flatMap(h=>h.components.filter(c=>c.role==='主').map(c=>c.site)))],r.productionReview.canDeploy];});
    assert.equal(h,60);assert.equal(tot,212);assert.deepEqual(summary,{DN:168,CN:18,GTM:18,管理:6,运维CN:2});assert.deepEqual(sites,[0]);assert.equal(d,false);
    assert.match(await p.locator('#result').textContent(),/两侧合计/);
    for(const [selector,file] of [['#downloadJson','fixed-draft.json'],['#downloadReport','fixed-draft.html'],['#downloadNetwork','fixed-draft.svg']])assert.match(await download(selector,file),/^不可采购草稿/);
    assert.equal(JSON.parse(await fs.readFile(path.join(out,'fixed-draft.json'),'utf8')).exportStatus,'不可采购草稿');
    for(const file of ['fixed-draft.html','fixed-draft.svg'])assert.match(await fs.readFile(path.join(out,file),'utf8'),/不可采购草稿/);
  });
  await test('GD16 optional balanced DN policy across two sites keeps 3+3',async()=>{
    await select('primaryPolicy','balanced');await p.locator('#run').click();
    const r=await e(()=>{const r=GoldenDBFixedView.getCurrent();return [r.audit.passed,r.hosts.map(h=>h.components.filter(c=>c.type==='DN'&&c.role==='主').map(()=>h.site)).flat().reduce((v,i)=>(v[i]++,v),[0,0]),r.replicaSiteAudit.filter(a=>a.type==='DN').every(a=>a.remainingAfterLoss.join('/')==='3/3'&&a.referenceMajority===4&&a.electionStatus==='未评估')];});
    assert.deepEqual(r,[true,[15,13],true]);
  });
  await test('mobile/desktop and no page errors',async()=>{
    await open();await legacy();
    for(const width of [390,875,1440]){
      await p.setViewportSize({width,height:1050});
      assert(await e(()=>document.documentElement.scrollWidth<=innerWidth));
      await p.screenshot({path:path.join(out,'browser-'+width+'.png')});
    }
    assert.deepEqual(errors,[]);
  });
}finally{
  await fs.writeFile(path.join(out,'browser-results.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
}
if(results.some(r=>!r.pass))process.exitCode=1;
