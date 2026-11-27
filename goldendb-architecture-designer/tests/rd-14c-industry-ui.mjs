import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const fixture=JSON.parse(await fs.readFile(new URL('./fixtures/rd-14c-industry.json',import.meta.url),'utf8'));
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14c');
await fs.mkdir(out,{recursive:true});
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:960}});
const results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
async function check(name,run){
  try{await run();results.push({name,pass:true});}
  catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}
}
async function save(name,value){await fs.writeFile(path.join(out,name),JSON.stringify(value,null,2)+'\n');}
async function download(selector,name){
  const waiting=page.waitForEvent('download',{timeout:8000});
  await page.locator(selector).click({timeout:8000});
  const file=await waiting;
  assert.match(file.suggestedFilename(),/^不可采购草稿/);
  const target=path.join(out,name);
  await file.saveAs(target);
  return target;
}
async function setup({tenants,mode='local2az',cap=2,refCores=48,refMemory=384,refTps=4000,refQps=40000,gtm='dedicated',siteRatio=.5,replicas=4}){
  await page.evaluate(({tenants,mode,cap,refCores,refMemory,refTps,refQps,gtm,siteRatio,replicas})=>{
    resetForm();
    const mixed=tenants.some(t=>t.kind==='centralized')&&tenants.some(t=>t.kind!=='centralized');
    for(const [key,value] of Object.entries({
      planningProduct:mixed?'v6-mixed':tenants[0].kind==='centralized'?'v6-centralized':'v6-distributed',
      planningBuild:'6.2.1-test',planningCarrier:'physical',deploymentMode:mode,
      onlineSizingBasis:'dual',cnCalibrationWaterMode:'safe',cnReferenceQpsPerCore:1250,singleCoreTps:125,
      years:0,maxShardTb:cap,dnReferenceCores:refCores,dnReferenceMemoryGb:refMemory,
      dnReferenceTps:refTps,dnReferenceQps:refQps,dnCalibrationSource:'Guide based synthetic input',
      gtmBindMode:gtm,businessGtmReplicasPerGroup:replicas,businessManagementNodes:mode==='twoSiteThreeDc'?5:3,
      businessDrCapacityRatio:siteRatio,gtmInstanceCores:4,gtmInstanceMemory:16,gtmInstanceSource:'Synthetic fixture',
      managementInstanceCores:4,managementInstanceMemory:16,managementInstanceSource:'Synthetic fixture',
      businessServerConfigMode:'customer',businessReserveRatio:.25,customerCnCores:96,customerCnMemoryGb:512,
      customerDnCores:96,customerDnMemoryGb:512,customerCnMaxInstances:1,customerDnMaxInstances:1
    })) $(key).value=value;
    for(const id of ['customerCnEnabled','customerDnEnabled'])$(id).checked=true;
    $('forceEven').checked=false;
    businessTenantSpecs=tenants.map((item,i)=>{
      const t=createBusinessTenantSpec(i+1);
      renderWorkloadEditor(t,i);
      return Object.assign(t,{name:item.id??'口径样例',type:item.kind??'distributed',deploymentStrategy:'shared',
        dataTb:item.dataTb??1,dnIndexPercent:0,dnTenantLogTb:0,transactionTps:item.tps??100,
        qps:item.qps??1000,dnLocalTxnTps:item.tps??100,dnLocalQps:item.qps??1000,replicaCount:replicas,
        cnSizingMode:'manual',cnCores:48,cnMemoryGb:384,cnFailurePolicy:'normal',...(item.overrides??{})});
    });
    render();
  },{tenants,mode,cap,refCores,refMemory,refTps,refQps,gtm,siteRatio,replicas});
  assert(await page.evaluate(()=>!!latestDesignData),await page.locator('#planningInputStatus').textContent());
}
async function snapshot(){
  return page.evaluate(()=>{
    const d=latestDesignData;
    return {tenants:d.tenantPlans,cn:d.totalCn,dn:d.dnInstances,gtm:d.gtmNodes,
      review:getProductionReport(d).status,canDeploy:getProductionReport(d).canDeploy,
      issues:getDnPlacementIssues(d),hosts:getPlanServers(d).map(h=>({id:h.id,zone:h.azIndex,
        roles:h.roles,spec:h.spec,resources:h.resourceAudit})),formula:$('formulaOutput').textContent};
  });
}

try {
  await page.goto(pathToFileURL(path.join(root,'index.html')).href+'?inputs=all');
  await check('T01 capacity and roles reproduce but the shared remote CN factor differs from report override',async()=>{
    await setup({tenants:fixture.scenarios[0].tenants,mode:'twoSiteThreeDc',replicas:5});
    const m=await snapshot();
    await save('finance-observed.json',m);
    assert.deepEqual(m.tenants.map(t=>t.shardCount),[6,2,1]);
    assert.deepEqual(m.tenants.map(t=>t.cnByAz),[[3,3,2],[2,2,1],[2,2,1]]);
    assert.equal(m.cn,18);
    assert.equal(m.dn,45);
    assert.equal(m.gtm,10);
    assert.equal(m.canDeploy,false);
    assert.equal(m.issues.length,0);
    assert(m.hosts.every(h=>!h.roles.length||h.resources?.withinWatermark===true));
    await download('#exportClusterPackage','finance-plan.json');
  });
  await check('T02/T03 government physical odd shard count and distinct container reference',async()=>{
    await setup({tenants:fixture.scenarios[2].tenants});
    const m=await snapshot();
    await save('government-observed.json',m);
    assert.deepEqual(m.tenants.map(t=>t.shardCount),[3,1,1,1,1]);
    assert.deepEqual(m.tenants.map(t=>t.cnPerAz),[2,2,2,2,2]);
    assert.deepEqual(m.tenants.map(t=>t.dnInstances),[12,4,4,4,4]);
    assert.deepEqual(m.tenants.map(t=>t.containerReferenceGroups),[10,2,1,2,1]);
    assert.equal(m.cn,20);
    assert.equal(m.dn,28);
    assert.equal(m.gtm,4);
    assert.equal(m.canDeploy,false);
    assert.equal(m.issues.length,0);
    await download('#downloadExcelBtn','government-physical.xlsx');
    await page.locator('#planningCarrier').selectOption('container');
    assert(await page.locator('#exportClusterPackage').isDisabled());
    assert.match(await page.locator('#planningInputStatus').textContent(),/容器/);
  });
  await check('T04 synthetic batch needs independent work and efficiency; missing joint DN evidence stays unknown',async()=>{
    await setup({tenants:[{...fixture.scenarios[3].tenants[0],overrides:{
      workloadMode:'split',onlineCoreTps:125,onlineCoreQps:1250,onlineCalibrationMode:'safe',onlineBenchmarkSource:'Synthetic online',
      batchSizingMode:'manual',batchCores:8,batchMemoryGb:32,batchDualBasis:'volume',
      batchTransactionTotal:6480000,batchDualSqlTotal:64800000,batchDualWindow:2,batchEfficiency:.5,
      batchCoreTps:100,batchCoreQps:1000,batchCalibrationMode:'safe',batchBenchmarkSource:'Synthetic batch only'
    }}]});
    const m=await snapshot(),t=m.tenants[0],batch=t.cnWorkloads.find(w=>w.key==='batch');
    await save('telecom-window-observed.json',m);
    assert.deepEqual([batch.target,batch.targetQps,batch.count,batch.windowAudit.withinWindow],[900,9000,3,true]);
    assert.deepEqual([t.shardByCapacity,t.shardByTps,t.shardCount,t.dnJointUnknown],[22,null,22,true]);
    assert.match(m.formula,/共享 DN 混合性能未评估/);
    assert.equal(m.canDeploy,false);
    await page.locator('[data-key="batchTransactionTotal"]').fill('');
    assert(await page.locator('#downloadExcelBtn').isDisabled());
  });
  await check('T05 manual 48C performance dimensions are [4,4] and follow the selected DN tier',async()=>{
    const tenants=[{tps:24000,qps:240000,dataTb:2}];
    await setup({tenants});
    const m=await snapshot(),t=m.tenants[0];
    await save('benchmark-48c.json',m);
    assert.deepEqual([t.cnCountByTps,t.cnCountByQps,t.cnPerAz,t.dnCountByTps,t.dnCountByQps,t.shardCount],[4,4,4,6,6,6]);
    assert.match(m.formula,/手动规格的性能下限取 max\(4 TPS所需台数, 4 QPS所需台数\)/);
    await setup({tenants:[{...tenants[0],overrides:{dnSizingMode:'manual',dnCores:24,dnMemoryGb:192}}]});
    const smaller=(await snapshot()).tenants[0];
    assert.deepEqual([smaller.dnCountByTps,smaller.dnCountByQps,smaller.shardCount],[12,12,12]);
  });
  await check('T06 actual RAID net 9.408 TB stays independent of 2 TB per Group',async()=>{
    await setup({tenants:[{dataTb:38,overrides:{dnTenantLogTb:4}}]});
    const r=await page.evaluate(()=>{
      const d=latestDesignData,t=d.tenantPlans[0];
      const disk=getDiskCapacity({diskTb:26.88,dataDiskCount:14,dataDiskTb:1.92,storage:{
        mode:'net',raid:'raid10',spareDisks:0,fsReserveRatio:0,logTb:0,indexTb:0,tempTb:0,watermark:.7
      }},.35);
      return {disk,lower:t.shardByCapacity,count:t.shardCount,data:t.futureDataTb};
    });
    await save('storage-t06.json',r);
    assert.deepEqual([r.data,r.lower,r.count],[42,21,21]);
    assert(Math.abs(r.disk.usableTb-9.408)<1e-12);
  });
  await check('T08 100000 QPS over six groups drives 16C even at light TPS',async()=>{
    await setup({tenants:[{dataTb:1,tps:600,qps:100000,overrides:{minShardsManual:true,minShards:6}}],refCores:16,refMemory:64,refTps:2000,refQps:20000});
    const t=(await snapshot()).tenants[0];
    assert.deepEqual([t.shardCount,t.dnCountByTps,t.dnCountByQps,t.dnCores,t.dnMemoryGb],[6,1,5,16,64]);
  });
  for(const [name,manual,extra,expected] of [
    ['exact-auto',false,0,[2,2,false]],
    ['exact-manual',true,0,[2,2,false]],
    ['one-byte-over',true,1e-12,[3,2,true]]
  ])await check(name+' aligns planning, candidate and actual Excel',async()=>{
    await setup({cap:.3,tenants:[{dataTb:.4,overrides:{dnIndexPercent:50,dnTenantLogTb:extra,minShardsManual:manual,minShards:2}}]});
    const r=await page.evaluate(extra=>{
      const d=latestDesignData,t=d.tenantPlans[0],context=getShardCandidateContext(d,t);
      const candidate=GoldenDBShardCandidateReview.evaluate(JSON.stringify({...GoldenDBShardCandidateReview.template(context),
        groups:2,dataByGroupTb:[.3,.3+extra],mapping:{key:'synthetic',source:'test'}}),context);
      return {values:[t.shardByCapacity,t.shardCount,t.shardBelowMinimum],candidate,
        review:getShardReviewRows(d),takeover:getDnTakeoverCapacity(d).map(x=>x.text)};
    },extra);
    await save(name+'.json',r);
    assert.deepEqual(r.values,expected);
    assert.equal(r.candidate.capacityLowerBound,expected[0]);
    assert.equal(r.review[0][1],extra?'存在容量缺口':'容量口径初核');
    assert.equal(r.candidate.status,extra?'候选存在缺口':'候选待补资料');
    if(manual)await download('#downloadExcelBtn',name+'.xlsx');
  });
}finally{
  await save('results.json',{results,errors});
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(x=>x.pass));
