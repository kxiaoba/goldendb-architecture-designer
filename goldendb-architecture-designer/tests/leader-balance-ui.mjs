import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const root=fileURLToPath(new URL('../',import.meta.url));
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/leader-balance-ui');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000}});
const results=[],errors=[];
page.on('pageerror',error=>errors.push(error.message));

async function check(name,run){
  try { await run(); results.push({name,pass:true}); }
  catch(error){results.push({name,pass:false,error:error.stack});console.error(name,error.message);}
}
const url=file=>pathToFileURL(path.join(root,file)).href;
async function download(selector,name){
  const waiting=page.waitForEvent('download',{timeout:7000});
  await page.locator(selector).click({timeout:7000});
  const item=await waiting;
  assert.match(item.suggestedFilename(),/^不可采购草稿/);
  const target=path.join(out,name);
  await item.saveAs(target);
  return target;
}
async function save(name,value){
  await fs.writeFile(path.join(out,name),JSON.stringify(value,null,2)+'\n');
}

// Synthetic planning constraints. Counts come from 4 groups and declared per-group site allocations.
const topologies={
  local1az:{replicas:4,perGroup:[4],cn:[4],gtm:[3],management:[3],balancedPrimary:[4]},
  local2az:{replicas:4,perGroup:[2,2],cn:[4,4],gtm:[2,2],management:[2,1],balancedPrimary:[2,2]},
  twoSiteThreeDc:{replicas:5,perGroup:[2,2,1],cn:[4,4,2],gtm:[2,2,1],management:[1,1,1],balancedPrimary:[2,2,0]}
};
async function setup({entry='business',mode='twoSiteThreeDc',policy='balanced',environment='production',inventory=90,memory=256,ratio=.5}={}){
  await page.evaluate(({entry,mode,policy,environment,inventory,memory,ratio,replicas})=>{
    resetForm();
    for(const [key,value] of Object.entries({
      planningProduct:'v6-distributed',planningBuild:'6.2.1-test',designModule:entry,
      environmentType:environment,deploymentMode:mode,reverseDeploymentMode:mode,
      reverseServerCount:inventory,reverseMemoryGb:memory,reverseCpuCores:64,
      businessDrCapacityRatio:ratio,reverseDrCapacityRatio:ratio,
      onlineSizingBasis:'dual',cnReferenceQpsPerCore:1500,dnReferenceQps:10000,years:0,
      gtmInstanceCores:4,gtmInstanceMemory:16,gtmInstanceSource:'Synthetic test',
      managementInstanceCores:4,managementInstanceMemory:16,managementInstanceSource:'Synthetic test',
      businessManagementNodes:3,reverseManagementNodes:3,
      businessGtmReplicasPerGroup:mode==='local1az'?3:replicas,
      reverseGtmReplicasPerGroup:mode==='local1az'?3:replicas
    })) $(key).value=value;
    if(entry==='reverse'){
      reverseTenantSpecs.splice(1);
      Object.assign(reverseTenantSpecs[0],{shardCount:4,replicaCount:replicas,cnPerAz:4,
        primaryStrategy:policy,storageDemandMode:'explicit',dataTimeBasis:'planned',plannedDataTb:1});
    }else{
      Object.assign(businessTenantSpecs[0],{dataTb:1,dnIndexPercent:0,dnTenantLogTb:0,qps:9000,
        transactionTps:800,dnLocalTxnTps:100,dnLocalQps:9000,cnSizingMode:'manual',
        cnCores:16,cnMemoryGb:64,dnSizingMode:'manual',dnCores:16,dnMemoryGb:64,cnPerAzManual:true,cnPerAz:4,minShardsManual:true,
        minShards:4,replicaCount:replicas,primaryStrategy:policy});
    }
    render();
  },{entry,mode,policy,environment,inventory,memory,ratio,replicas:topologies[mode].replicas});
}
async function collect(){
  return page.evaluate(()=>{
    const d=latestDesignData;
    if(!d)return {input:$('planningInputStatus').textContent};
    const servers=getPlanServers(d);
    const ctx=getProductionContext(d);
    const review=getProductionReport(d);
    const diagnostics=getFaultDomainAudit(d);
    return {
      tenant:d.tenantPlans[0].tenantId,overview:d.tenantPlans[0].cnByAz,
      hosts:servers.map(h=>({id:h.id,zone:h.azIndex,roles:h.roles,pool:h.tenantPool,
        dnPool:h.componentKeys.includes('dn'),spec:h.spec,resources:h.resourceAudit})),
      structural:ctx.structuralStatus,review:review.status,canDeploy:review.canDeploy,
      groups:diagnostics.groups.map(g=>({type:g.type,complete:g.complete,id:g.id})),
      election:diagnostics.rows.filter(r=>r.domainKind==='planned-zone'),
      stats:getDnPrimaryDistribution(d),
      workbook:buildExcelSheets(d).flatMap(s=>s.rows).filter(r=>r[0]==='主角色分布'),
      display:[...document.querySelectorAll('.dn-primary-distribution')].map(x=>x.textContent),
      redlines:getResourceReductionRedlines(d),centerQuota:d.centerQuotaAudit??null,
      solver:d.reverse?d.primaryBalance:d.serverSizing.primaryBalance
    };
  });
}
const dnRole=/^(.+)-DN-G(\d+)-(Master|Slave\d+)$/;
function roleKind(role){
  if(dnRole.test(role))return 'dn';
  if(/-CN\d+$/.test(role))return 'cn';
  if(/^(GTM-SYS|.+-GTM)\d+$/.test(role))return 'gtm';
  assert.equal(role,'管理节点');
  return 'mgmt';
}
function topologyCheck(model,entry,mode,policy){
  const expected=topologies[mode];
  assert.deepEqual(model.overview,expected.cn);
  assert.equal(new Set(model.hosts.map(h=>h.id)).size,model.hosts.length);
  if(entry==='reverse')assert.equal(model.hosts.length,90);
  const counts=expected.cn.map(()=>({cn:0,dn:0,gtm:0,mgmt:0,primary:0}));
  const groups=[[],[],[],[]];
  const instances=new Set();
  for(const host of model.hosts){
    let cpu=0,mem=0,disk=0;
    for(const role of host.roles){
      const kind=roleKind(role);
      counts[host.zone][kind]++;
      if(kind!=='mgmt'){assert(!instances.has(role),role);instances.add(role);}
      if(kind==='dn'){
        const [,id,shard,tag]=role.match(dnRole);
        assert.equal(id,model.tenant);
        assert(Number(shard)>=1&&Number(shard)<=4);
        const rows=groups[Number(shard)-1];
        assert(rows.every(r=>r.host!==host.id),role);
        rows.push({host:host.id,zone:host.zone,primary:tag==='Master'});
        if(tag==='Master') counts[host.zone].primary++;
        cpu+=16;mem+=64;disk+=.25;
      }
      if(kind==='cn'){cpu+=entry==='reverse'?8:16;mem+=entry==='reverse'?16:64;}
      if(kind==='gtm'||kind==='mgmt'){cpu+=4;mem+=16;}
    }
    if(!host.resources){
      assert.equal(host.roles.length,0,host.id);
      continue;
    }
    assert.deepEqual(host.resources.used,{cpu,memory:mem,disk},host.id);
    assert(cpu<=host.spec.cores*.65+1e-8,host.id);
    assert(mem<=host.spec.memoryGb*.65+1e-8,host.id);
    assert.equal(host.resources.withinWatermark,true,host.id);
    assert(host.roles.filter(r=>roleKind(r)==='cn').length<=1,host.id);
    assert(host.roles.filter(r=>roleKind(r)==='gtm').length<=1,host.id);
    assert(host.roles.filter(r=>roleKind(r)==='mgmt').length<=1,host.id);
  }
  assert.deepEqual(counts,expected.cn.map((cn,i)=>({
    cn,dn:expected.perGroup[i]*4,gtm:expected.gtm[i],mgmt:expected.management[i],
    primary:policy==='balanced'?expected.balancedPrimary[i]:i===0?4:0
  })));
  assert.equal(model.groups.filter(g=>g.type==='DN'&&g.complete).length,4);
  const failures=model.election.filter(r=>r.type==='DN');
  assert.equal(failures.length,4*expected.perGroup.length);
  for(const [i,group] of groups.entries()){
    assert.equal(group.length,expected.replicas);
    assert.deepEqual(expected.perGroup.map((_,s)=>group.filter(r=>r.zone===s).length),expected.perGroup);
    const masters=group.filter(x=>x.primary);
    assert.equal(masters.length,1);
    assert.equal(masters[0].zone,policy==='balanced'&&mode!=='local1az'?i%2:0);
    const failureRows=failures.filter(r=>r.groupId.endsWith('-G'+(i+1)));
    assert.deepEqual(failureRows.map(r=>r.remaining),mode==='local1az'?[0]:mode==='local2az'?[2,2]:[3,3,4]);
    assert(failureRows.every(r=>r.referenceMajority===3&&r.electionStatus==='未评估'));
  }
  assert.equal(model.canDeploy,false);
  assert.equal(model.structural,mode==='local1az'?'blocked':'passed');
  assert.equal(model.review,mode==='local1az'?'阻断':'未评估');
  assert.equal(model.solver.status,'balanced');
  assert.equal(model.solver.applied,true);
  if(entry==='reverse'&&mode==='twoSiteThreeDc'){
    assert.deepEqual(model.centerQuota.map(s=>s.required),[10,10,5]);
    assert.deepEqual(model.centerQuota.map(s=>s.available),[30,30,30]);
    assert.deepEqual(model.centerQuota.map(s=>s.missing),[0,0,0]);
  }
  assert(model.stats.length&&model.stats.every(r=>r.spread<=1&&(r.aggregateSpread??0)<=1));
  for(const [i,stat] of model.stats.entries()){
    const local=model.hosts.filter(h=>h.zone===i&&h.dnPool&&h.pool==='shared');
    const leaderCounts=local.map(h=>h.roles.filter(r=>r.startsWith(model.tenant+'-')&&dnRole.test(r)&&r.endsWith('-Master')).length);
    assert.deepEqual(stat.hosts.map(h=>[h.id,h.masters]),local.map((h,j)=>[h.id,leaderCounts[j]]));
    assert.equal(stat.spread,Math.max(...leaderCounts)-Math.min(...leaderCounts));
  }
  assert.deepEqual(model.display,model.stats.map(r=>r.text));
  assert.deepEqual(model.workbook.map(r=>[r[1],r[3]]),model.stats.map(r=>[r.evaluationStatus,r.text]));
}

try {
  await page.goto(url('fixed-constraints.html'));
  await check('fixed 60 balances all 21 local DN hosts and preserves machine and tenant identities',async()=>{
    const plan=JSON.parse(await fs.readFile(await download('#downloadJson','fixed-60.json'),'utf8'));
    assert.equal(plan.total,212);
    assert.equal(plan.audit.passed,true);
    assert.equal(plan.productionReview.canDeploy,false);
    const dn=plan.hosts.filter(h=>h.site===0&&h.pool==='DN共享池');
    assert.equal(dn.length,21);
    for(const [tenant,expected] of [['T1',24],['T2',3],['T3',1]]){
      const counts=dn.map(h=>h.components.filter(c=>c.type==='DN'&&c.tenant===tenant&&c.role==='主').length);
      assert.equal(counts.reduce((a,b)=>a+b,0),expected);
      assert.equal(Math.max(...counts)-Math.min(...counts),1);
    }
    const local=dn.map(h=>h.components.filter(c=>c.type==='DN'&&c.role==='主').length);
    assert.equal(Math.max(...local)-Math.min(...local),1);
    const report=await download('#downloadReport','fixed-60.html');
    const diagram=await download('#downloadNetwork','fixed-60.svg');
    const file=await browser.newPage();
    try{
      await file.goto(pathToFileURL(report).href);
      assert.equal(await file.locator('.fixed-host-deployment tbody tr').count(),60);
      assert.match(await file.locator('[data-site-summary]').first().innerText(),/DN 主 28 个/);
      await file.goto(pathToFileURL(diagram).href);
      assert.match(await file.locator('g[data-site-summary]').first().textContent(),/DN 主 28 个/);
    }finally{await file.close();}
  });
  await page.goto(url('index.html')+'?inputs=all');
  for(const entry of ['business','reverse'])for(const mode of Object.keys(topologies))for(const policy of ['centerA','balanced']){
    await check(entry+' '+mode+' '+policy+' independent placement and capacity',async()=>{
      await setup({entry,mode,policy});
      const model=await collect();
      await save(entry+'-'+mode+'-'+policy+'.json',model);
      assert(model.hosts,model.input);
      topologyCheck(model,entry,mode,policy);
      if(policy==='balanced'){
        const target=await download('#exportClusterPackage',entry+'-'+mode+'.json');
        const packet=JSON.parse(await fs.readFile(target,'utf8'));
        assert.equal(packet.review.canDeploy,false);
        assert.equal(packet.plan.structuralStatus,mode==='local1az'?'blocked':'passed');
        assert.equal(packet.review.status,mode==='local1az'?'阻断':'未评估');
        const counts=Array.from({length:topologies[mode].cn.length},(_,zone)=>packet.plan.components
          .filter(c=>c.type==='CN'&&c.zone===String(zone)).length);
        assert.deepEqual(counts,topologies[mode].cn);
        if(entry==='business'&&mode==='local1az') await download('#downloadConciseExcelBtn','business-local1az-blocked.xlsx');
      }
    });
  }
  for(const entry of ['business','reverse']){
    await check(entry+' rejects center B primary for one site and disables stale plan actions',async()=>{
      await setup({entry,mode:'local1az'});
      await setup({entry,mode:'local1az',policy:'centerB'});
      const model=await collect();
      assert.match(model.input,/不能选择中心 B/);
      assert(await page.locator('#downloadConciseExcelBtn').isDisabled());
      assert(await page.locator('#exportClusterPackage').isDisabled());
    });
    await check(entry+' POC single site preserves planning and does not trip production policy',async()=>{
      await setup({entry,mode:'local1az',environment:'poc'});
      const m=await collect();
      assert.equal(m.structural,'passed',JSON.stringify(m.redlines));
      assert.equal(m.review,'未评估');
      assert.equal(m.canDeploy,false);
    });
    await check(entry+' DR 75 percent changes CN to three, preserves DN copies and primary allocation',async()=>{
      await setup({entry,mode:'twoSiteThreeDc',ratio:.75});
      const m=await collect();
      assert.deepEqual(m.overview,[4,4,3]);
      assert.deepEqual([0,1,2].map(site=>m.hosts.filter(h=>h.zone===site).flatMap(h=>h.roles).filter(r=>roleKind(r)==='cn').length),[4,4,3]);
      assert.deepEqual([0,1,2].map(site=>m.hosts.filter(h=>h.zone===site).flatMap(h=>h.roles).filter(r=>dnRole.test(r)).length),[8,8,4]);
      assert.equal(m.hosts.filter(h=>h.zone===2).flatMap(h=>h.roles).filter(r=>dnRole.test(r)&&r.endsWith('-Master')).length,0);
    });
  }
  await check('reverse inventory shortage reports a real quota gap and withholds partial complete status',async()=>{
    await setup({entry:'reverse',inventory:6});
    const m=await collect();
    await save('reverse-shortage.json',m);
    assert.equal(m.hosts.length,6);
    assert.equal(m.structural,'blocked');
    assert.equal(m.review,'阻断');
    assert.equal(m.canDeploy,false);
    assert(m.groups.some(g=>g.type==='DN'&&!g.complete));
    assert.deepEqual(m.centerQuota.map(s=>s.available),[2,2,2]);
    assert.deepEqual(m.centerQuota.map(s=>s.missing),[8,8,3]);
    assert(m.redlines.some(r=>/不足|未完整落位/.test(r)));
  });
  await check('reverse 32 GB cannot host a 64 GB DN at 35 percent reserve',async()=>{
    await setup({entry:'reverse',inventory:90,memory:32});
    const m=await collect();
    await save('reverse-insufficient-memory.json',m);
    assert.equal(m.structural,'blocked');
    assert.equal(m.review,'阻断');
    assert(m.groups.some(g=>g.type==='DN'&&!g.complete));
    assert.equal(m.hosts.flatMap(h=>h.roles).filter(r=>dnRole.test(r)).length,0);
  });
  await check('old single-site plan cannot bypass DRSP gate by carrying a stale positive review',async()=>{
    const packet=JSON.parse(await fs.readFile(path.join(out,'business-local1az.json'),'utf8'));
    packet.plan.structuralStatus='passed';
    packet.review={status:'未评估',errorCount:0,unknownCount:1,canDeploy:false};
    const report=await page.evaluate(p=>GoldenDBDrspBoundary.auditPackage(p),packet);
    assert.equal(report.valid,false);
    assert(report.issues.some(i=>i.code==='drsp-production-site'));
    assert.equal(report.summary,null);
    await save('legacy-single-site-audit.json',report);
  });
  await check('optimisation changes only M/S assignments within existing DN replica host sets',async()=>{
    await setup();
    const stable=await collect();
    const raw=await page.evaluate(()=>{
      const solve=GoldenDBLeaderBalance.solve;
      try{
        GoldenDBLeaderBalance.solve=()=>({status:'budget-exceeded',optimal:false});
        render();
        return getPlanServers(latestDesignData).map(h=>({id:h.id,zone:h.azIndex,roles:h.roles,spec:h.spec,resources:h.resourceAudit}));
      }finally{GoldenDBLeaderBalance.solve=solve;}
    });
    const identities=hosts=>hosts.map(({id,zone,roles,spec,resources})=>({id,zone,spec,resources,roles:roles.map(r=>r.replace(/-DN-G(\d+)-(?:Master|Slave\d+)$/,'-DN-G$1')).sort()}));
    assert.deepEqual(identities(raw),identities(stable.hosts));
    const budget=await collect();
    assert.equal(budget.solver.status,'budget-exceeded');
    assert(budget.stats.length&&budget.stats.every(r=>r.evaluationStatus==='未评估'));
    assert(budget.workbook.every(r=>r[1]==='未评估'));
    assert(budget.display.every(r=>r.includes('预算已用尽')));
  });
  await check('aggregate skew and responsive layout stay visible in page and workbook',async()=>{
    await setup();
    const flags=await page.evaluate(()=>{
      const d=latestDesignData,b=d.serverSizing.primaryBalance;
      b.after.domains.find(x=>x.spread!=null).spread=3;
      renderRisks(d);
      const rows=buildExcelSheets(d).flatMap(s=>s.rows).filter(r=>r[0]==='主角色分布');
      return {sheet:rows.some(r=>r[1]==='提示'&&r[3].includes('合计仍偏斜')),risk:$('riskList').textContent.includes('合计仍偏斜')};
    });
    assert.deepEqual(flags,{sheet:true,risk:true});
    for(const width of [390,875,1440]){
      await page.setViewportSize({width,height:1000});
      await page.locator('#fullPlacementDetails').evaluate(el=>el.open=true);
      assert(await page.locator('.dn-primary-distribution').evaluateAll(rows=>rows.length&&rows.every(el=>el.scrollWidth<=el.clientWidth+2)));
      await page.locator('.dn-primary-distribution').first().screenshot({path:path.join(out,'leader-'+width+'.png')});
    }
    await page.setViewportSize({width:1440,height:1000});
    await setup();
    await download('#downloadExcelBtn','leader-full.xlsx');
  });
} finally{
  await save('results.json',{results,errors});
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
