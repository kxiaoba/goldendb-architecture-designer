import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14n');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000}});
const results=[],errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(10000);
const report=()=>page.evaluate(()=>GoldenDBDrspView.report());
const disabled=['#downloadCsv','#downloadScopeTemplate','#downloadScopeCsv','#downloadLinkageTemplate','#downloadLinkageCsv'];
const file=(selector,value)=>page.locator(selector).setInputFiles({
  name:'synthetic-test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))
});
async function upload(side,value){
  await file('#'+side+'File',value);
  await page.waitForFunction(({side,id})=>GoldenDBDrspView.state()[side]?.packageId===id,{side,id:value.packageId});
}
async function workspace(value){
  await file('#workspaceFile',value);
  await page.waitForFunction(({source,target})=>GoldenDBDrspView.state().source?.packageId===source&&GoldenDBDrspView.state().target?.packageId===target,
    {source:value.source?.packageId,target:value.target?.packageId});
}
async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});console.error(name,error);}
}
async function download(selector,name){
  const pending=page.waitForEvent('download');
  await page.locator(selector).click();
  const d=await pending;
  assert.equal(await d.failure(),null);
  assert.match(d.suggestedFilename(),/^不可采购草稿/);
  const file=path.join(out,name);
  await d.saveAs(file);
  const data=await fs.readFile(file,'utf8');
  return name.endsWith('.json')?JSON.parse(data):data;
}
async function pendingAssets(){
  const r=await report();
  assert.equal(r.status,'两侧落位相同，独立资产待核');
  assert.equal(r.inventoryCompared,false);
  assert.equal(r.logicalHostTotal,null);
  assert.equal(r.declaredPhysicalHostTotal,null);
  assert.equal(r.roleTotals,null);
  assert.equal(r.canDeploy,false);
  assert.equal(r.drspReady,false);
  assert.equal(r.source.summary.hosts,60);
  assert.equal(r.target.summary.hosts,60);
  assert.equal(r.replicationScope.declaredComplete,false);
  assert.equal(r.evidenceLinkage.declarationsMatched,false);
  for(const selector of disabled)assert.equal(await page.locator(selector).isDisabled(),true);
  assert.equal(await page.locator('#hostRows tr').count(),0);
}
function mapped(pack,side,withSource=true){
  const value=structuredClone(pack);
  const cluster=side+'-cluster';
  value.inventory={configuration:value.plan.snapshot,
    source:withSource?'Synthetic CMDB export for '+side:null,
    topology:{
      clusters:[{id:cluster}],
      dcs:['0','1'].map(zone=>({id:side+'-dc-'+zone})),
      azs:['0','1'].map(zone=>({id:side+'-az-'+zone,dcId:side+'-dc-'+zone})),
      racks:['0','1'].map(zone=>({id:side+'-rack-'+zone,azId:side+'-az-'+zone})),
      hosts:value.hosts.map(h=>({id:h.id,physicalId:side+'-asset-'+h.id,clusterId:cluster,
        azId:side+'-az-'+h.zone,rackId:side+'-rack-'+h.zone}))
    }};
  return value;
}

let source,target,larger,saved;
try{
  await page.goto(new URL('../fixed-constraints.html',import.meta.url).href);
  await page.locator('#loadMixedPreset').click();
  await page.locator('#fixedPlanningBuild').fill('V6.2.1-test');
  await page.locator('#run').click();
  source=await download('#exportClusterPackage','actual-fixed-60-a.json');
  target=await download('#exportClusterPackage','actual-fixed-60-b.json');
  await page.locator('#serverCount').fill('64');
  await page.locator('#run').click();
  larger=await download('#exportClusterPackage','actual-fixed-64.json');
  await page.goto(new URL('../drsp-planning.html',import.meta.url).href);

  await check('separate actual downloads of the same 60-host plan enter asset review and cannot export a combined list',async()=>{
    assert.notEqual(source.packageId,target.packageId);
    assert.deepEqual(source.plan,target.plan);
    await upload('source',source);
    assert.equal((await report()).source.summary.hosts,60);
    await upload('target',target);
    await pendingAssets();
    assert.match(await page.locator('#issues li').first().innerText(),/物理主机映射及来源/);
    const html=await download('#downloadReport','pending-assets-report.html');
    assert.ok(html.includes('两侧落位相同，独立资产待核'));
    assert.ok(html.includes('两侧规划主机合计 未评估'));
    assert.ok(!html.includes('<td>生产侧</td>'));
    saved=await download('#saveWorkspace','pending-assets-workspace.json');
  });
  await check('workspace restore and one-sided or unsourced asset mappings cannot remove the pending decision',async()=>{
    await page.locator('#clearWorkspace').click();
    await workspace(saved);
    await pendingAssets();
    const reordered=structuredClone(target);
    reordered.hosts.reverse();
    for(const host of reordered.hosts)host.componentIds.reverse();
    await upload('target',reordered);
    await pendingAssets();
    await upload('source',mapped(source,'A'));
    await pendingAssets();
    await upload('target',mapped(target,'B',false));
    await pendingAssets();
    const withRaw={...saved,rawEvidence:{}};
    const replay=await page.evaluate(value=>GoldenDBDrspBoundary.evaluateWithFiles(value),withRaw);
    assert.equal(replay.status,'两侧落位相同，独立资产待核');
    assert.equal(replay.fileEvidence,null);
  });
  await check('complete disjoint declared assets support 120 draft logical and declared physical entries',async()=>{
    await upload('target',mapped(target,'B'));
    const r=await report();
    assert.equal(r.logicalHostTotal,120);
    assert.equal(r.declaredPhysicalHostTotal,120);
    assert.equal(r.canDeploy,false);
    assert.equal(r.authenticated,false);
    assert.deepEqual(r.roleTotals,{CN:36,DN:336,GTM:24,MGR:12,OPS:4,ARBITER:0});
    assert.equal(await page.locator('#downloadCsv').isEnabled(),true);
    const csv=await download('#downloadCsv','disjoint-asset-draft.csv');
    assert.equal(csv.trimEnd().split('\r\n').length,122);
  });
  await check('same asset on both sides still blocks and clears all combined output',async()=>{
    const conflict=mapped(target,'B');
    conflict.inventory.topology.hosts[0].physicalId='A-asset-'+source.hosts[0].id;
    await upload('target',conflict);
    const r=await report();
    assert.equal(r.status,'阻断');
    assert.equal(r.logicalHostTotal,null);
    assert.ok(r.issues.some(i=>i.code==='drsp-shared-physical-host'));
    assert.equal(await page.locator('#downloadCsv').isDisabled(),true);
  });
  await check('different 60 and 64 host catalogs retain a 124-host logical draft without claiming physical count',async()=>{
    await upload('source',source);
    await upload('target',larger);
    const r=await report();
    assert.equal(r.logicalHostTotal,124);
    assert.equal(r.declaredPhysicalHostTotal,null);
    assert.equal(r.canDeploy,false);
    assert.equal(await page.locator('#hostRows tr').count(),124);
    assert.equal(await page.locator('#downloadCsv').isEnabled(),true);
  });
}finally{
  await browser.close();
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
}
for(const row of results)console.log((row.pass?'PASS ':'FAIL ')+row.name);
assert.deepEqual(errors,[]);
assert.equal(results.length,5);
assert.ok(results.every(r=>r.pass));
