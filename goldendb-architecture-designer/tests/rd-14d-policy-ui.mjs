import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const root=path.resolve(process.env.GOLDENDB_RELEASE_DIR||fileURLToPath(new URL('../',import.meta.url)));
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14d');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000}});
const results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
async function check(name,run){
  try{await run();results.push({name,pass:true});}
  catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}
}
const field=(entry,key,index=0)=>page.locator(`[data-mode="${entry}"][data-index="${index}"][data-key="${key}"]`);
async function setup({entry='business',product='v6-distributed',dataTb=5,tps=100,qps=2500,localQps=2500,dual=true}={}){
  await page.evaluate(({entry,product,dataTb,tps,qps,localQps,dual})=>{
    resetForm();
    for(const [id,value] of Object.entries({designModule:entry,planningProduct:product,planningBuild:'6.2.1-test',
      dbShape:product==='v6-centralized'?'centralized':'distributed',deploymentMode:'local2az',reverseDeploymentMode:'local2az',
      onlineSizingBasis:dual?'dual':'converted',cnReferenceQpsPerCore:1500,dnReferenceQps:10000,
      sqlPerTxn:5,sqlPerTxnSource:'Synthetic scope',years:0,
      gtmInstanceCores:4,gtmInstanceMemory:16,gtmInstanceSource:'Synthetic scope',
      managementInstanceCores:4,managementInstanceMemory:16,managementInstanceSource:'Synthetic scope',reverseServerCount:90}))$(id).value=value;
    Object.assign(businessTenantSpecs[0],{dataTb,dnIndexPercent:0,dnTenantLogTb:0,qps,transactionTps:tps,dnLocalTxnTps:100,dnLocalQps:localQps,replicaCount:4});
    render();
  },{entry,product,dataTb,tps,qps,localQps,dual});
}
async function read(){
  return page.evaluate(()=>{
    const d=latestDesignData;
    if(!d)return {blockedInput:$('planningInputStatus').textContent};
    const r=getProductionReport(d);
    return {mode:d.mode,forCN:d.forceEven??null,forDN:d.forceEvenShards??null,management:d.managementNodes,
      configuredManagement:d.configuredManagementNodes,gtm:d.gtmNodes,review:r.status,canDeploy:r.canDeploy,
      tenants:d.tenantPlans.map(t=>({type:t.isDistributed?'distributed':'centralized',groups:t.shardCount,
        shardsFromTb:t.shardByCapacity??null,below:t.shardBelowMinimum??null,manualShard:t.shardManual??null,
        cn:t.cnPerAz,replicas:t.replicasPerShard,requested:t.requestedReplicas,recommendation:t.recommendedReplicas,
        follow:t.followReplicaRecommendation,draft:t.manualReplicaDraft??null,advice:t.shapeAdvice??null})),
      controls:getPlanServers(d).flatMap(h=>h.roles.map(role=>({role,site:h.azIndex}))).filter(x=>isGtmRole(x.role)||x.role==='管理节点'),
      hints:getTenantPlanningAudits(d).filter(a=>a.kind==='副本规划'||a.kind==='形态建议'),
      redlines:getResourceReductionRedlines(d)
    };
  });
}
async function download(selector,name){
  const pending=page.waitForEvent('download',{timeout:9000});
  await page.locator(selector).click({timeout:9000});
  const d=await pending;
  assert.match(d.suggestedFilename(),/^不可采购草稿/);
  const dest=path.join(out,name);
  await d.saveAs(dest);
  if(name.endsWith('.json'))return JSON.parse(await fs.readFile(dest,'utf8'));
}
async function save(file,v){await fs.writeFile(path.join(out,file),JSON.stringify(v,null,2)+'\n');}

try{
  await page.goto(pathToFileURL(path.join(root,'index.html')).href+'?inputs=all');
  await check('TC-03 explicit two Groups and five copies reconcile the draft package',async()=>{
    await setup({dataTb:3,tps:100,qps:2500,localQps:2500});
    await field('business','minShards').fill('2');
    await field('business','followReplicaRecommendation').check();
    await page.locator('#businessManagementNodes').fill('0');
    await page.locator('#deploymentMode').selectOption('twoSiteThreeDc');
    const d=await read();
    assert.deepEqual(d.tenants.map(t=>[t.groups,t.replicas]),[[2,5]]);
    assert.deepEqual([d.gtm,d.management,d.canDeploy],[5,5,false]);
    const p=await download('#exportClusterPackage','tc-03.json');
    assert.equal(p.plan.snapshot.tenantPlans[0].dnInstances,10);
    const nodes=p.plan.components.filter(row=>row.type==='DN');
    assert.equal(nodes.length,10);
    const groupIds=new Set(nodes.map(row=>row.group));
    assert.equal(groupIds.size,2);
    for(const group of groupIds){
      const members=nodes.filter(row=>row.group===group);
      assert.equal(new Set(members.map(row=>row.hostId)).size,5);
      assert.deepEqual(['0','1','2'].map(zone=>members.filter(row=>row.zone===zone).length),[2,2,1]);
    }
    await download('#downloadExcelBtn','tc-03.xlsx');
  });
  await check('T07 0.9, 1.5 and 2.5 TB advise independently and leave explicit V6 shape intact',async()=>{
    const result=[];
    for(const [dataTb,expected] of [[.9,'可评估集中式'],[1.5,'集中式与分布式均需评审'],[2.5,'优先评估分布式']]){
      await setup({dataTb,tps:1900,qps:19000});
      const d=await read();
      assert.equal(d.tenants[0].advice.result,expected);
      assert.equal(d.tenants[0].type,'distributed');
      assert.equal(d.tenants[0].advice.tps,1900);
      assert.equal(d.tenants[0].advice.qps,19000);
      assert.equal(d.gtm,4);
      assert(d.hints.some(r=>r.kind==='形态建议'&&!r.error&&r.text.includes(expected)));
      result.push(d);
    }
    await save('shape-advice.json',result);
  });
  await check('T07 tests each limit separately and does not treat converted TPS as independent',async()=>{
    for(const [tps,qps] of [[4001,1000],[100,40001]]){
      await setup({dataTb:.9,tps,qps});
      assert.equal((await read()).tenants[0].advice.result,'优先评估分布式');
    }
    await setup({dataTb:.9,tps:2000,qps:20000,dual:false});
    assert.deepEqual((await read()).tenants[0].advice,{dataTb:.9,tps:null,qps:20000,result:'补齐容量和独立联机口径后评估'});
    await setup({product:'v6-centralized',dataTb:2.5,tps:1900,qps:19000});
    const c=await read();
    assert.equal(c.tenants[0].type,'centralized');
    assert.equal(c.tenants[0].groups,1);
    assert.equal(c.gtm,0);
    assert.equal(c.tenants[0].advice.result,'优先评估分布式');
    assert.equal(c.review,'阻断');
    await setup({dataTb:.9,dual:false,qps:40001});
    assert.equal((await read()).tenants[0].advice.result,'优先评估分布式');
    await setup({dataTb:.9,tps:100,qps:2500});
    const distributed=await read();
    assert.deepEqual([distributed.forDN,distributed.tenants[0].groups],[false,2]);

  });
  await check('T10 odd DN default is independent of CN even policy; opt-in affects only automatic Group count',async()=>{
    await setup({qps:95000});
    const d=await read();
    assert.deepEqual([d.forCN,d.forDN,d.tenants[0].shardsFromTb,d.tenants[0].groups,d.tenants[0].cn],[true,false,3,3,4]);
    const p=await download('#exportClusterPackage','odd-default.json');
    assert.equal(p.plan.snapshot.forceEvenShards,false);
    assert.equal(p.plan.snapshot.tenantPlans[0].dnInstances,12);
    await page.locator('#forceEvenShards').check();
    assert.deepEqual((await read()).tenants.map(t=>[t.groups,t.cn]),[[4,4]]);
    await field('business','minShards').fill('3');
    const manual=await read();
    assert.deepEqual([manual.tenants[0].groups,manual.tenants[0].manualShard,manual.tenants[0].below],[3,true,false]);
    await page.locator('#forceEven').uncheck();
    assert.deepEqual((await read()).tenants.map(t=>[t.groups,t.cn]),[[3,3]]);
    await download('#downloadConciseExcelBtn','manual-odd.xlsx');
  });
  for(const entry of ['business','reverse']){
    await check(entry+' T09 explicit DN/GTM/management follow 4/4/3 to 5/5/5, restoring manual draft',async()=>{
      await setup({entry});
      if(entry==='reverse') await page.locator('button[data-action="remove-reverse-tenant"][data-index="1"]').click();
      const mode=page.locator(entry==='business'?'#deploymentMode':'#reverseDeploymentMode');
      const managers=page.locator(entry==='business'?'#businessManagementNodes':'#reverseManagementNodes');
      await field(entry,'replicaCount').fill('6');
      await field(entry,'followReplicaRecommendation').check();
      await managers.fill('0');
      const before=await read();
      assert.deepEqual([before.tenants[0].replicas,before.gtm,before.management,before.tenants[0].draft],[4,4,3,6]);
      assert(await field(entry,'replicaCount').isDisabled());
      await mode.selectOption('twoSiteThreeDc');
      const after=await read();
      await save(entry+'-replica-modes.json',{before,after});
      assert.deepEqual([after.tenants[0].replicas,after.gtm,after.management,after.tenants[0].draft],[5,5,5,6]);
      assert.deepEqual([0,1,2].map(site=>after.controls.filter(x=>x.role==='管理节点'&&x.site===site).length),[2,2,1]);
      assert.equal(after.configuredManagement,0);
      assert.equal(after.canDeploy,false);
      const pack=await download('#exportClusterPackage',entry+'-mode-follow.json');
      assert.equal(pack.plan.snapshot.tenantPlans[0].manualReplicaDraft,6);
      assert.equal(pack.plan.snapshot.tenantPlans[0].replicasPerShard,5);
      assert.equal(pack.plan.snapshot.configuredManagementNodes,0);
      await field(entry,'followReplicaRecommendation').uncheck();
      assert.equal((await read()).tenants[0].replicas,6);
      assert.equal(await field(entry,'replicaCount').inputValue(),'6');
      await mode.selectOption('local2az');
      assert.equal((await read()).tenants[0].replicas,6);
    });
  }
  await check('T09 manual two replicas are retained and blocked when three centers require coverage',async()=>{
    await setup();
    await field('business','replicaCount').fill('2');
    await page.locator('#deploymentMode').selectOption('twoSiteThreeDc');
    const d=await read();
    assert.deepEqual([d.tenants[0].requested,d.tenants[0].replicas,d.tenants[0].recommendation,d.management],[2,2,5,5]);
    assert.equal(d.review,'阻断');
    assert(d.hints.some(x=>x.error&&x.text.includes('无法覆盖 3 个规划中心')));
    assert.equal(d.canDeploy,false);
    await save('manual-shortfall.json',d);
    await download('#downloadExcelBtn','manual-shortfall.xlsx');
  });
  for(const entry of ['business','reverse']){
    await check(entry+' V6 centralized candidates share replica placement and preserve manual settings',async()=>{
      await setup({entry,product:'v6-centralized',dataTb:.5});
      if(entry==='reverse')await page.locator('button[data-action="remove-reverse-tenant"][data-index="1"]').click();
      const mode=page.locator(entry==='business'?'#deploymentMode':'#reverseDeploymentMode');
      const managers=page.locator(entry==='business'?'#businessManagementNodes':'#reverseManagementNodes');
      assert.equal(await managers.inputValue(),'0');
      await field(entry,'replicaCount').fill('2');
      await field(entry,'followReplicaRecommendation').check();
      const verify=async(expected,siteCounts,surviving,majority)=>{
        const d=await read(),audit=await page.evaluate(()=>{
          const d=latestDesignData;
          const fault=getFaultDomainAudit(d);
          return {groups:fault.groups.filter(g=>g.type==='DN'),sites:getReplicaSiteAudit(d),
            management:fault.rows.filter(r=>r.type==='MGR'&&r.domainKind==='planned-zone'),
            hosts:getPlanServers(d).filter(h=>h.roles.some(isDnRole)).map(h=>h.id)};
        });
        assert.deepEqual([d.tenants[0].groups,d.tenants[0].replicas,d.gtm,d.management,d.canDeploy],expected);
        assert(d.tenants[0].cn>0);
        assert.deepEqual(audit.groups[0].distribution.map(x=>x.count),siteCounts);
        assert.equal(new Set(audit.hosts).size,expected[1]);
        assert.deepEqual(audit.sites.map(row=>row.remaining),surviving);
        assert(audit.sites.every(row=>row.referenceMajority===majority&&row.electionStatus.includes('未评估')));
        return {d,audit};
      };
      const metro=await verify([1,4,0,3,false],[2,2],[2,2],3);
      assert.deepEqual(metro.audit.management.map(r=>r.remaining),[1,2]);
      await mode.selectOption('twoSiteThreeDc');
      const geo=await verify([1,5,0,5,false],[2,2,1],[3,3,4],3);
      assert.deepEqual(geo.audit.management.map(r=>r.remaining),[3,3,4]);
      assert(geo.audit.management.every(r=>r.referenceMajority===null&&r.actualVoters===null&&r.electionStatus==='未评估'));
      await managers.fill('3');
      const savedManagement=await read();
      assert.deepEqual([savedManagement.management,savedManagement.configuredManagement,savedManagement.canDeploy],[3,3,false]);
      assert(!savedManagement.redlines.some(line=>String(line).includes('低于工具结构检查阈值')));
      await field(entry,'followReplicaRecommendation').uncheck();
      const manual=await read();
      assert.deepEqual([manual.tenants[0].requested,manual.tenants[0].replicas,
        manual.tenants[0].recommendation,manual.configuredManagement,manual.management,manual.review],[2,2,5,3,3,'阻断']);
      await field(entry,'followReplicaRecommendation').check();
      await mode.selectOption('local1az');
      const single=await read();
      assert.deepEqual([single.tenants[0].groups,single.tenants[0].replicas,single.gtm,single.management,single.review],[1,3,0,3,'阻断']);
      assert(single.redlines.some(line=>JSON.stringify(line).includes('风险接受审批')));
      await save(entry+'-v6-centralized-fault-domains.json',{metro,geo,manual,single});
    });
  }
  await check('T10 three Groups with five copies fit existing hosts while preserving site and host anti-affinity',async()=>{
    await page.evaluate(()=>{
      resetForm();
      for(const [id,value] of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.2.1-test',
        dbShape:'distributed',onlineSizingBasis:'converted',sqlPerTxn:20,sqlPerTxnSource:'Synthetic paired counts'}))$(id).value=value;
      render();
    });
    await field('business','replicaCount').fill('5');
    const placement=await page.evaluate(()=>{
      const d=latestDesignData;
      return {groups:d.shardCount,issues:getDnPlacementIssues(d),
        members:getPlanServers(d).flatMap(server=>server.roles.filter(isDnRole).map(role=>({host:server.id,site:server.azIndex,role}))),
        hostIssues:getPlanServers(d).filter(server=>server.roles.some(isDnRole)&&server.resourceAudit?.withinWatermark===false)
          .map(server=>server.id)};
    });
    assert.equal(placement.groups,3);
    assert.equal(placement.members.length,15);
    assert.deepEqual(placement.issues,[]);
    assert.deepEqual(placement.hostIssues,[]);
    for(const group of [1,2,3]){
      const items=placement.members.filter(member=>member.role.includes(`-DN-G${group}-`));
      assert.equal(new Set(items.map(member=>member.host)).size,5);
      assert.deepEqual([0,1,2].map(site=>items.filter(member=>member.site===site).length),[2,2,1]);
    }
    await save('odd-five-copy-placement.json',placement);
  });
  await check('centralized five-center automatic policy requests five copies and retains one Group',async()=>{
    await setup({product:'v6-centralized',dataTb:.5});
    await field('business','followReplicaRecommendation').check();
    await page.locator('#deploymentMode').selectOption('threeSiteFiveDc');
    const d=await read();
    assert.deepEqual([d.tenants[0].groups,d.tenants[0].replicas,d.gtm],[1,5,0]);
    const centers=await page.evaluate(()=>getFaultDomainAudit(latestDesignData).groups.find(g=>g.type==='DN').distribution.map(x=>x.count));
    assert.deepEqual(centers,[1,1,1,1,1]);
    assert.equal(d.canDeploy,false);
  });
  await check('switching reverse mixed to a pure template and back restores original types and shard inputs',async()=>{
    await setup({entry:'reverse',product:'v6-mixed'});
    await field('reverse','type',1).selectOption('centralized');
    await field('reverse','shardCount',0).fill('7');
    const seed=await read();
    assert.deepEqual(seed.tenants.map(t=>[t.type,t.groups]),[['distributed',7],['centralized',1]]);
    assert.equal(seed.gtm,4);
    await page.locator('#planningProduct').selectOption('v6-centralized');
    assert(await field('reverse','type',0).isDisabled());
    assert(await field('reverse','shardCount',0).isDisabled());
    const central=await read();
    assert.deepEqual(central.tenants.map(t=>[t.type,t.groups]),[['centralized',1],['centralized',1]]);
    assert.equal(central.gtm,0);
    await page.locator('#planningProduct').selectOption('v6-distributed');
    const distributed=await read();
    assert.deepEqual(distributed.tenants.map(t=>[t.type,t.groups]),[['distributed',7],['distributed',2]]);
    await page.locator('#planningProduct').selectOption('v6-mixed');
    const restored=await read();
    assert.deepEqual(restored.tenants.map(t=>[t.type,t.groups]),seed.tenants.map(t=>[t.type,t.groups]));
    assert.equal(restored.gtm,4);
    await save('reverse-template-roundtrip.json',{seed,central,distributed,restored});
    await page.locator('#planningProduct').selectOption('lite-v7');
    assert(await page.locator('#exportClusterPackage').isDisabled());
  });
  await check('form at 390 and 1440 px contains the policy controls without overflow',async()=>{
    await setup();
    for(const width of [390,1440]){
      await page.setViewportSize({width,height:1000});
      const node=page.locator('label').filter({has:field('business','followReplicaRecommendation')});
      assert(await node.isVisible());
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await node.screenshot({path:path.join(out,'replica-control-'+width+'.png')});
    }
  });
}finally{
  await save('results.json',{results,errors});
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
