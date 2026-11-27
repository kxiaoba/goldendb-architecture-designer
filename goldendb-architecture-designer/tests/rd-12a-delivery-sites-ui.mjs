import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_ENTRY || 'playwright');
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

const scenarios=[
  {key:'single',mode:'local1az',cn:[4],hosts:[11]},
  {key:'same-city',mode:'local2az',cn:[4,4],hosts:[8,8]},
  {key:'three-centers',mode:'twoSiteThreeDc',cn:[4,4,2],hosts:[8,8,4]},
  {key:'centralized',mode:'local2az',central:true,cn:[4,4]},
  {key:'multi-tenant',mode:'twoSiteThreeDc',multi:true,cn:[6,6,3]},
  {key:'reverse-short',mode:'twoSiteThreeDc',reverse:true,cn:[4,4,2],hosts:[7,7,6]}
];
try {
  await page.goto(pathToFileURL(path.resolve('index.html')).href+'?inputs=all');
  for (const scenario of scenarios) await check(scenario.key+' site values reconcile across both diagrams and both Excel views',async()=>{
    await setup(scenario);
    const model=await read(()=>{
      const d=latestDesignData, full=buildExcelSheets(d), concise=buildConciseExcelSheets(d);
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
    for(const width of [390,875,1440]){
      await page.setViewportSize({width,height:950});
      assert(await read(()=>document.documentElement.scrollWidth <= innerWidth + 1));
      await page.locator('#topology .delivery-site-metrics').first().scrollIntoViewIfNeeded();
      await page.locator('#topology .delivery-site-metrics').first().screenshot({path:path.join(output,'site-'+width+'.png')});
    }
  });
  await check('two independent 2-center packages expose four logical centers while retaining DRSP evidence gates',async()=>{
    await page.setViewportSize({width:1440,height:960});
    await setup({mode:'local2az'});
    await download('#exportClusterPackage','four-centers-source.json');
    await setup({mode:'local2az',multi:true});
    await download('#exportClusterPackage','four-centers-target.json');
    const source=JSON.parse(await fs.readFile(path.join(output,'four-centers-source.json'),'utf8'));
    const target=JSON.parse(await fs.readFile(path.join(output,'four-centers-target.json'),'utf8'));
    assert.notEqual(source.packageId,target.packageId);
    await page.goto(pathToFileURL(path.resolve('drsp-planning.html')).href);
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
