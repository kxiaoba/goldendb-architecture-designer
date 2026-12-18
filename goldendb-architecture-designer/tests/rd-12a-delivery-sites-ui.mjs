import reviewFourTenantCuts from '../docs/independent-review-20261212/cn-audit/four-tenants.cjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_ENTRY || 'playwright');
const project = path.resolve(process.env.GOLDENDB_RELEASE_DIR || '.');
const output = path.resolve(process.env.REMEDIATION_TEST_OUTPUT);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1440, height: 960 } });
const results = [], errors = [];
page.on('pageerror', error => errors.push(error.message));
const read = fn => page.evaluate(fn);
async function check(name, fn) {
  try { await fn(); results.push({ name, pass: true }); }
  catch (e) { results.push({ name, pass: false, error: e.stack }); console.error(name, e.message); }
}

async function setup(c) {
  await page.evaluate(c => {
    resetForm();
    for (const [key, value] of Object.entries({
      planningProduct: c.central ? 'v6-centralized' : 'v6-distributed',
      planningBuild: '6.2.1-test', deploymentMode: c.mode, reverseDeploymentMode: c.mode,
      onlineSizingBasis: 'dual', cnReferenceQpsPerCore: 1500, dnReferenceQps: 10000, years: 0
    })) $(key).value = value;
    $('dbShape').value = c.central ? 'centralized' : 'distributed';
    if (c.reverse) $('designModule').value = 'reverse';
    if (c.inventory) $('reverseServerCount').value = c.inventory;
    const first = businessTenantSpecs[0];
    Object.assign(first, { name: '样例甲', dataTb: 1, qps: 9000, transactionTps: 800,
      dnLocalTxnTps: 100, dnLocalQps: 9000, cnSizingMode: 'manual', cnCores: 16, cnMemoryGb: 64,
      cnPerAzManual: true, cnPerAz: 4 });
    if (c.multi) {
      const second = createBusinessTenantSpec(2);
      second.tenantId = 'TID901';
      Object.assign(second, { name: '样例乙', dataTb: .2, qps: 4500, transactionTps: 400,
        dnLocalTxnTps: 50, dnLocalQps: 4500, cnSizingMode: 'manual', cnCores: 16, cnMemoryGb: 64,
        cnPerAzManual: true, cnPerAz: 2, deploymentStrategy: 'dedicated' });
      businessTenantSpecs.push(second);
      $('gtmBindMode').value = 'dedicated';
    }
    render();
  },c);
  assert(await read(()=>!!latestDesignData),await read(()=>$('planningInputStatus').textContent));
}

async function download(selector,name,prefix='不可采购草稿') {
  const pending = page.waitForEvent('download');
  await page.locator(selector).click();
  const d = await pending;
  assert(d.suggestedFilename().startsWith(prefix));
  await d.saveAs(path.join(output,name));
}

function independent(servers,count) {
  return Array.from({length:count},(_,i)=>{
    const records=servers.filter(h=>h.azIndex===i), roles=records.flatMap(h=>h.roles);
    const dn=roles.filter(r=>/-DN-G\d+-(?:Master|Slave\d*)$/.test(r));
    return {
      hosts:records.length, empty:records.filter(h=>h.roles.length===0).length,
      cn:roles.filter(r=>/-CN\d+$/.test(r)).length, dn:dn.length,
      gtm:roles.filter(r=>/^(?:GTM-SYS|.+-GTM)\d+$/.test(r)).length,
      manager:roles.filter(r=>r==='管理节点').length,
      primary:dn.filter(r=>r.endsWith('-Master')).length,
      groups:new Set(dn.map(r=>r.replace(/-(?:Master|Slave\d*)$/,''))).size
    };
  });
}

async function reviewManualPlacement(width) {
  const g=id=>document.getElementById(id);
  let checks=0;
  function check(ok,why){if(!ok)throw Error(why);checks++;}
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const edit=(key,value,mode='business')=>updateTenantSpec({dataset:{mode,index:'0',key},value:String(value),
    type:typeof value==='boolean'?'checkbox':'text',checked:value===true});
  resetForm();
  const mode=width===390?'twoSiteThreeDc':width===875?'threeSiteFiveDc':'local2az';
  for(const [key,value] of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.2.1-test',deploymentMode:mode,
      reverseDeploymentMode:mode,dbShape:'distributed',onlineSizingBasis:'dual',cnReferenceQpsPerCore:1500,dnReferenceQps:10000,years:0}))g(key).value=value;
  g('forceEven').checked=false;
  for(const [k,v] of Object.entries({dataTb:4.1,qps:41000,transactionTps:2500,dnLocalTxnTps:3500,dnLocalQps:30500,
    cnSizingMode:'manual',cnCores:8,cnMemoryGb:32,cnPerAzManual:false,minShardsManual:false}))edit(k,v);
  render();
  const trace=[];
  const sample=label=>{
    const data=getCurrentPlanForAction();
    check(data?.mode===mode,label+' '+g('planningInputStatus').textContent.slice(0,130));
    const full=buildExcelSheets(data),brief=buildConciseExcelSheets(data,full);
    const sheet=(name,book=full)=>book.find(s=>s.name===name);
    for(const name of ['组网规划','服务器清单','规划主机清单','租户资源'])check(equal(sheet(name),sheet(name,brief)),name);
    const network=sheet('组网规划').rows.find(r=>r[0]==='中心摘要');
    const metrics=id=>[...g(id).querySelectorAll('.delivery-site-metrics')].map(el=>[...el.children].map(c=>c.textContent));
    const logical=metrics('topology'),physical=metrics('serverTopology');
    check(equal(logical,physical)&&logical.length===data.azCount,'两图');
    const hosts=sheet('服务器清单').rows.slice(2),tenants=sheet('租户资源').rows.slice(2);
    const servers=getPlanServers(data);
    check(servers.length===hosts.length&&hosts.every((h,i)=>h[0]===servers[i].id&&h[1]===servers[i].az),'服务器');
    check(tenants.length===data.tenantPlans.length,'租户');
    const ids=getPlanRoleIdentityAudit(data);
    const sites=getAzNames(mode,data.azCount);
    let missing=0;
    sites.forEach((name,i)=>{
      const lines=logical[i],records=hosts.filter(h=>h[1]===name);
      const sum=k=>records.reduce((s,r)=>s+r[k],0);
      check(lines.join('\n')===network[1+6*i],name+' 摘要');
      check(lines[0].startsWith('规划主机 '+records.length+' 台'),name+' 主机数');
      let cn=0,dn=0,cGap=0,dGap=0,gGap=0,unplanned=0;
      for(const [j,t] of data.tenantPlans.entries()){
        const targetCn=t.cnByAz[i],planned=new Set(),valid=new Set();
        let copies=0,placed=0;
        const key=t.tenantId;
        const validCn=[...ids.validRoleHosts].filter(([r,h])=>h.azIndex===i&&r.startsWith(key+'-CN')).length;
        for(let group=1;group<=t.shardCount;group++)for(let replica=1;replica<=t.replicasPerShard;replica++){
          if(getDnReplicaAz(t,group,replica,data)!==i)continue;
          copies++;planned.add(group);
          if(ids.validRoleHosts.has(key+'-DN-G'+group+'-'+(replica===1?'Master':'Slave'+(replica-1)))){placed++;valid.add(group);}
        }
        cn+=targetCn;dn+=copies;cGap+=targetCn-validCn;dGap+=copies-placed;gGap+=planned.size-valid.size;unplanned+=t.shardCount-planned.size;
        const line=name+'  CN '+validCn+'/'+targetCn+' · DN 副本 '+placed+'/'+copies+' · Group '+valid.size+'/'+planned.size;
        check(tenants[j][20]===key&&tenants[j][23].split('\n')[i]===line,name+' 租户 '+line);
      }
      check(lines[1]==='落位 / 目标：CN '+sum(7)+'/'+cn+' · DN '+sum(8)+'/'+dn,name+' 实例');
      check(lines[5]==='有效落位缺口：CN '+cGap+' · DN 副本 '+dGap+' · Group '+gGap,name+' 缺口');
      check(lines[6]===(unplanned?'本中心未安排副本：'+unplanned+' 个 Group':undefined),name+' 覆盖范围');
      missing+=cGap+dGap;
    });
    check(document.documentElement.scrollWidth<=document.documentElement.clientWidth+1,'水平溢出');
    check(!getProductionReport(data).canDeploy,'评审边界');
    const t=data.tenantPlans[0],gaps=getTenantPlanningAudits(data).filter(a=>a.sizingGap);
    check(['topology','serverTopology'].every(id=>!!g(id).querySelector('[data-sizing-warning]')===!!gaps.length),'容量警告');
    const result=[t.cnPerAz,t.shardCount,hosts.length,missing,gaps.length];
    trace.push([label,...result]);
    return {data,result,logical,tenants};
  };
  const first=sample('自动');
  check(first.result[0]>1&&first.result[1]>1,'初始下限 '+first.result);
  const old=first.data;
  // Exercise the actual generation paths without auto-saving test files.
  const suppress=e=>{if(e.target.closest('a[download]'))e.preventDefault();};
  document.addEventListener('click',suppress,true);
  try {
    downloadExcelPlan();downloadConciseExcelPlan();
    const links=['preparedFullExcel','preparedConciseExcel'].map(g);
    check(links.every(a=>a.getAttribute('href')&&!a.hidden),'原下载');
    if(mode==='local2az'){
      const c=GoldenDBProjectReleaseReview.criteriaTemplate(mode,'new',true);
      Object.assign(c,{changeId:'SYNTHETIC',approvalRecord:'TEST-ONLY',approvalSha256:'1'.repeat(64),requireSameCenterDnRebuild:false});
      Object.assign(c.pilot,{deployment:'physical-v6-rowstore',buildSupportRef:'SYNTHETIC',buildSupportSha256:'2'.repeat(64)});
      for(const t of c.targets){
        Object.assign(t,{rpoTargetSeconds:0,rtoTargetSeconds:120});
        Object.assign(t.method,{probeId:'synthetic',intervalSeconds:30,steadyWindows:1,minRequests:4,minGoodPerSecond:1,maxP99Ms:200,maxErrorsPermille:10,confirmationWindowSeconds:300});
      }
      g('implementationScope').value='new';g('implementationCriteria').value=JSON.stringify(c);
      await g('freezeImplementation').onclick();
      check(!!GoldenDBProjectReleaseView.activeFreeze(),g('implementationReviewStatus').textContent);
    }
    const action=(name,delta='')=>document.querySelector('[data-index="0"][data-action="'+name+'"]'+(delta?'[data-delta="'+delta+'"]':'')).click();
    action('adjust-business-cn','-1');
    check(links.every(a=>a.hidden&&!a.hasAttribute('href')),'旧下载未撤回');
    check(!GoldenDBProjectReleaseView.activeFreeze()&&g('implementationEvidenceFiles').disabled,'旧证据未撤回');
    const cn=sample('下调CN');
    check(cn.result[0]===first.result[0]-1&&cn.result[1]===first.result[1],'手调CN '+cn.result+' / '+first.result);
    action('adjust-business-shards','-1');
    const reduced=sample('下调Group');
    check(reduced.result[1]===first.result[1]-1&&reduced.result[4]===2,'手调Group '+reduced.result+' / '+first.result);
    let rejected=false;
    try{buildFrozenDeliveryWorkbooks(old,{payload:{criteria:{}}});}catch(e){rejected=e.message.includes('当前方案已改变');}
    check(rejected,'旧冻结');
    action('auto-business-cn');action('auto-business-shards');
    const restored=sample('恢复');
    check(equal(first.result,restored.result)&&equal(first.logical,restored.logical)&&equal(first.tenants,restored.tenants),'恢复自动');
    check(!GoldenDBProjectReleaseView.activeFreeze()&&links.every(a=>a.hidden),'旧下载重新生效');
    if(width===875){
      g('designModule').value='reverse';edit('cnPerAz',6,'reverse');render();
      check(sample('资源反推').result[3]>0,'库存缺口');
    }
    if(width===390){action('adjust-business-cn','-1');action('adjust-business-shards','-1');sample('手调导出');}
  } finally {document.removeEventListener('click',suppress,true);}
  return {checks,mode,trace,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
}

const scenarios=[
  {key:'single',mode:'local1az',cn:[4],hosts:[11]},
  {key:'same-city',mode:'local2az',cn:[4,4],hosts:[8,8]},
  {key:'three-centers',mode:'twoSiteThreeDc',cn:[4,4,2],hosts:[8,8,4]},
  {key:'centralized',mode:'local2az',central:true,cn:[4,4]},
  {key:'multi-tenant',mode:'twoSiteThreeDc',multi:true,cn:[6,6,3]},
  {key:'reverse-short',mode:'twoSiteThreeDc',reverse:true,cn:[4,4,2],hosts:[7,7,6]}
];
try {
  await page.goto(pathToFileURL(path.resolve(project,'index.html')).href+'?inputs=all');
  for (const scenario of scenarios) await check(scenario.key+' site values reconcile across both diagrams and both Excel views',async()=>{
    await setup(scenario);
    const model=await read(()=>{
      const d=latestDesignData, full=buildExcelSheets(d), concise=buildConciseExcelSheets(d);
      const report=getCnHostLossReview(d);
      const hostSheet=full.find(s=>s.name==='CN逐机失效');
      if(d.reverse){
        if(report||hostSheet||document.querySelector('.cn-host-loss'))throw Error('reverse retained business host losses');
      }else{
        if(!document.querySelector('.cn-host-loss')?.textContent.includes(report.summary))throw Error('missing host loss summary');
        for(const table of report.tables){
          const sheet=full.find(s=>s.name===table.name);
          if(JSON.stringify(sheet?.rows.slice(2))!==JSON.stringify(table.dataRows))throw Error(table.name+' diverges');
        }
      }
      const network=full.find(x=>x.name==='组网规划');
      return { servers:getPlanServers(d).map(h=>({id:h.id,azIndex:h.azIndex,roles:h.roles})),
        azCount:d.azCount, requestedCn:d.totalCn, requestedDn:d.dnInstances, requestedGtm:d.gtmNodes, requestedMgr:d.managementNodes,
        groups:d.shardCount, cn:$('summaryCn').textContent, proof:getProductionReport(d).canDeploy,
        network:network.rows,
        concise:concise.find(x=>x.name==='组网规划').rows,
        logical:[...document.querySelectorAll('#topology .delivery-site-metrics')].map(x=>[...x.children].map(y=>y.textContent)),
        physical:[...document.querySelectorAll('#serverTopology .delivery-site-metrics')].map(x=>[...x.children].map(y=>y.textContent)),
        tags:[...document.querySelectorAll('#topology .ppt-site-apps')].map(x=>x.textContent.trim()),
        guards:document.querySelector('#topology .delivery-placement-note')?.textContent??null,
        preview:$('excelExportStats').innerText
      };
    });
    const observed=independent(model.servers,model.azCount), summary=model.network.find(row=>row[0]==='中心摘要');
    assert.equal(model.cn,String(scenario.cn.reduce((a,b)=>a+b,0)));
    assert.deepEqual(model.logical,model.physical);
    assert.deepEqual(model.network,model.concise);
    if(scenario.hosts)assert.deepEqual(observed.map(x=>x.hosts),scenario.hosts);
    for(const [i,c] of observed.entries()){
      const lines=model.logical[i], fromSheet=summary[1+6*i];
      assert.equal(lines.join('\n'),fromSheet);
      assert.equal(lines[0],`规划主机 ${c.hosts} 台（${c.empty} 台无实例落位）`);
      assert.match(lines[1],new RegExp(`^落位 / 目标：CN ${c.cn}/${scenario.cn[i]} · DN ${c.dn}/\\d+$`));
      assert.match(lines[2],new RegExp(`^落位 / 目标：GTM ${c.gtm}/\\d+ · 管理 ${c.manager}/\\d+$`));
      assert.equal(lines[3],`DN 主 ${c.primary} 个 · 覆盖 ${c.groups}/${model.groups} Group`);
      assert.equal(lines[4],`仅 CN 规划目标按 ${i===2?50:100}%`);
      assert(!model.tags[i].includes('业务接入'));
    }
    if (scenario.central) assert.equal(observed.reduce((sum,s)=>sum+s.gtm,0),0);
    if (scenario.reverse) {
      assert.deepEqual(observed.map(s=>s.cn),[2,2,2]);
      assert(model.guards);
      assert.match(model.preview,/库存 20 台/);
      assert(!model.preview.includes('新增'));
    }
    assert(!model.proof);
    await fs.writeFile(path.join(output,scenario.key+'.json'),JSON.stringify(model,null,2));
    await download('#downloadConciseExcelBtn',scenario.key+'.xlsx');
    if (scenario.key==='three-centers') {
      await download('#downloadTopologyBtn','three-centers-network.png');
      await download('#downloadServerTopologyBtn','three-centers-physical.png');
    }
    if (scenario.key==='reverse-short') await download('#downloadTopologyBtn','reverse-short-network.png');
  });
  await check('unused reverse inventory remains visible as hosts without placed instances',async()=>{
    await setup({mode:'twoSiteThreeDc',reverse:true,inventory:90});
    const model=await read(()=>{
      const d=latestDesignData;
      const servers=getPlanServers(d);
      return { entries:servers.map(h=>({id:h.id,azIndex:h.azIndex,roles:h.roles})),
        labels:[...document.querySelectorAll('#topology .delivery-site-metrics span:first-child')].map(x=>x.textContent),
        preview:$('excelExportStats').innerText, count:d.serverCount };
    });
    const sites=independent(model.entries,3), empty=sites.reduce((n,s)=>n+s.empty,0);
    assert.equal(model.count,90);
    assert(empty>0);
    assert.match(model.preview,new RegExp(empty+' 台无实例落位'));
    assert.deepEqual(model.labels,sites.map(s=>`规划主机 ${s.hosts} 台（${s.empty} 台无实例落位）`));
    await fs.writeFile(path.join(output,'available-inventory.json'),JSON.stringify(model,null,2));
  });
  await check('narrow screens keep the outer page within viewport and site summary remains reachable',async()=>{
    await setup(scenarios[2]);
    const losses=page.locator('.cn-host-loss');
    await losses.locator('details').first().locator(':scope > summary').click();
    await losses.locator('.cn-loss-scroll').first().waitFor({state:'visible'});
    for(const width of [390,875,1440]){

      await page.setViewportSize({width,height:950});
      assert(await read(()=>document.documentElement.scrollWidth <= innerWidth + 1));
      await page.locator('#topology .delivery-site-metrics').first().scrollIntoViewIfNeeded();
      await page.locator('#topology .delivery-site-metrics').first().screenshot({path:path.join(output,'site-'+width+'.png')});
    }
  });
  for (const [width,height] of [[390,844],[875,960],[1440,900]]) {
    await check('manual CN and Group changes, recovery and invalidation at '+width,async()=>{
      await page.setViewportSize({width,height});
      await page.reload();
      const review=await page.evaluate(reviewManualPlacement,width);
      assert.equal(review.overflow,0);
      await fs.writeFile(path.join(output,'manual-'+width+'.json'),JSON.stringify(review,null,2));
    });
    for(const policy of ['isolated','shared']){
      await check('four tenants, CN loss and both workbooks '+policy+' at '+width,async()=>{
        await page.reload();
        const review=await page.evaluate(reviewFourTenantCuts,policy);
        const prefix=policy+'-'+width;
        await fs.writeFile(path.join(output,prefix+'.json'),JSON.stringify(review,null,2));
        await download('#downloadExcelBtn',prefix+'-full.xlsx');
        await download('#downloadConciseExcelBtn',prefix+'-brief.xlsx');
      });
    }
  }
  await check('two independent 2-center packages expose four logical centers while retaining DRSP evidence gates',async()=>{
    await page.setViewportSize({width:1440,height:960});
    await setup({mode:'local2az'});
    await download('#exportClusterPackage','four-centers-source.json');
    await setup({mode:'local2az',multi:true});
    await download('#exportClusterPackage','four-centers-target.json');
    const source=JSON.parse(await fs.readFile(path.join(output,'four-centers-source.json'),'utf8'));
    const target=JSON.parse(await fs.readFile(path.join(output,'four-centers-target.json'),'utf8'));
    assert.notEqual(source.packageId,target.packageId);
    await page.goto(pathToFileURL(path.resolve(project,'drsp-planning.html')).href);
    for(const side of ['source','target']){
      await page.locator('#'+side+'File').setInputFiles(path.join(output,'four-centers-'+side+'.json'));
      await page.waitForFunction(side=>!!GoldenDBDrspView.state()[side],side);
    }
    const r=await read(()=>GoldenDBDrspView.report());
    assert(r.inventoryCompared,JSON.stringify(r.issues));
    assert.equal(r.source.summary.zones,2);
    assert.equal(r.target.summary.zones,2);
    assert.equal(r.logicalHostTotal,source.hosts.length+target.hosts.length);
    assert.equal(r.declaredPhysicalHostTotal,null);
    assert(!r.drspReady&&!r.canDeploy);
    assert(r.issues.some(i=>i.code==='drsp-geography'));
    await download('#downloadCsv','four-centers-hosts.csv');
    await download('#downloadReport','four-centers-report.html');
    await fs.writeFile(path.join(output,'four-centers-review.json'),JSON.stringify(r,null,2));
  });
} finally {
  await fs.writeFile(path.join(output,'results.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
