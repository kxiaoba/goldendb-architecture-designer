import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import fixture from './rd-d6a-drsp-fixture.cjs';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14p');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:960}});
const results=[],errors=[];
const currentReport=()=>page.evaluate(()=>GoldenDBDrspView.report());
const dataFile=(selector,data)=>page.locator(selector).setInputFiles({
  name:'synthetic-geography.json',mimeType:'application/json',
  buffer:Buffer.from(typeof data==='string'?data:JSON.stringify(data))
});
page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(10000);
async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});console.error(name,error);}
}
async function opened(selector){
  const el=page.locator(selector);
  if(await el.getAttribute('open')===null)await el.locator('summary').click();
}
async function loadWorkspace(value){
  await dataFile('#workspaceFile',value);
  await page.waitForFunction(id=>GoldenDBDrspView.state().source?.packageId===id,value.source.packageId);
}
async function upload(value,status){
  await dataFile('#geographyFile',value);
  await page.waitForFunction(status=>GoldenDBDrspView.report().geographyStatus===status,status);
}
async function download(selector,name){
  const pending=page.waitForEvent('download');
  await page.locator(selector).click();
  const d=await pending;
  assert.equal(await d.failure(),null);
  assert.match(d.suggestedFilename(),/^不可采购草稿/);
  const file=path.join(out,name);
  await d.saveAs(file);
  return name.endsWith('.json')?JSON.parse(await fs.readFile(file,'utf8')):file;
}
const positive='声明为两城四机房，待核验原件及共享依赖';
const conflict='资料存在冲突或错误';
let base,ready;
try{
  await page.goto(new URL('../drsp-planning.html',import.meta.url).href);
  await opened('#geographySettings');
  await check('legacy workspace keeps unknown geography and only complete sourced mappings unlock the template',async()=>{
    assert.equal(await page.locator('#downloadGeographyTemplate').isDisabled(),true);
    const incomplete=fixture.make();
    incomplete.target.inventory.source=null;
    await loadWorkspace(incomplete);
    assert.equal(await page.locator('#downloadGeographyTemplate').isDisabled(),true);
    base=fixture.make();
    await loadWorkspace(base);
    assert.equal(await page.locator('#downloadGeographyTemplate').isEnabled(),true);
    const r=await currentReport();
    assert.equal(r.logicalHostTotal,12);
    assert.equal(r.geographyStatus,null);
    assert.ok(r.issues.some(i=>i.code==='drsp-geography'));
    const t=await download('#downloadGeographyTemplate','geography-template.json');
    assert.deepEqual(t.mappings.source,[{localDcId:'D0',siteId:null,cityId:null},{localDcId:'D1',siteId:null,cityId:null}]);
    assert.deepEqual(t.mappings.target,t.mappings.source);
    assert.equal(t.binding.source.centres.flatMap(x=>x.assetIds).length,6);
    assert.equal(t.evidenceRef,null);
    await upload(t,'地理资料待补齐');
    assert.equal((await currentReport()).logicalHostTotal,12);
    ready=structuredClone(t);
    ready.evidenceRef='Synthetic CMDB export, geography fixture';
    for(const [side,city] of [['source','CITY-A'],['target','CITY-B']]){
      ready.mappings[side].forEach((row,i)=>Object.assign(row,{cityId:city,siteId:city+'-SITE-'+(i+1)}));
    }
  });
  await check('four sites in two distinct cities are declared only and survive workspace save and restore',async()=>{
    await upload(ready,positive);
    const r=await currentReport();
    assert.equal(r.status,'双集群规划清单已并列；DRSP实施未评估');
    assert.equal(r.logicalHostTotal,12);
    assert.equal(r.declaredPhysicalHostTotal,12);
    assert.equal(r.canDeploy,false);
    assert.equal(r.authenticated,false);
    assert.match(await page.locator('#locations').innerText(),/声明为两城四机房/);
    const saved=await download('#saveWorkspace','geography-workspace.json');
    assert.deepEqual(saved.geography,ready);
    await page.locator('#clearWorkspace').click();
    await loadWorkspace(saved);
    assert.equal((await currentReport()).geographyStatus,positive);
  });
  await check('shared physical room, shared city, and split same-side cities each withdraw the DRSP draft comparison',async()=>{
    const cases=[
      ['shared-site',v=>{v.mappings.target[0].siteId='CITY-A-SITE-1';}],
      ['same-city',v=>v.mappings.target.forEach(row=>{row.cityId='CITY-A';})],
      ['split-city',v=>{v.mappings.source[1].cityId='CITY-C';}]
    ];
    for(const [code,edit] of cases){
      const invalid=structuredClone(ready);
      invalid.evidenceRef+=' '+code;
      edit(invalid);
      await upload(invalid,conflict);
      await page.waitForFunction(code=>GoldenDBDrspView.report().issues.some(i=>i.code==='drsp-geo-'+code),code);
      const r=await currentReport();
      assert.equal(r.status,'阻断');
      assert.equal(r.logicalHostTotal,null);
      assert.equal(r.declaredPhysicalHostTotal,null);
      assert.equal(r.replicationScope.declaredComplete,false);
      assert.equal(await page.locator('#downloadCsv').isDisabled(),true);
      assert.equal(await page.locator('#downloadScopeTemplate').isDisabled(),true);
      assert.equal(await page.locator('#downloadGeographyTemplate').isEnabled(),true);
      await fs.writeFile(path.join(out,code+'.json'),JSON.stringify(r,null,2)+'\n');
    }
    const local=await download('#downloadReport','geography-conflict.html');
    const mobile=await browser.newPage({viewport:{width:390,height:844}});
    try{
      await mobile.goto(pathToFileURL(local).href);
      assert.match(await mobile.locator('body > ul li').first().innerText(),/本侧两个机房声明为不同城市/);
      assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth),390);
      await mobile.screenshot({path:path.join(out,'mobile-geography-conflict.png')});
    }finally{await mobile.close();}
  });
  await check('asset replacement with the same package ID invalidates a saved mapping; malformed upload preserves prior state',async()=>{
    await upload(ready,positive);
    const changed=structuredClone(base.target);
    assert.equal(changed.packageId,base.target.packageId);
    changed.inventory.topology.hosts[0].physicalId='SYNTHETIC-REPLACED-PHYSICAL-HOST';
    await dataFile('#targetFile',changed);
    await page.waitForFunction(()=>GoldenDBDrspView.report().issues.some(i=>i.code==='drsp-geo-binding'));
    assert.equal((await currentReport()).logicalHostTotal,null);
    await dataFile('#geographyFile','{not JSON');
    await page.waitForFunction(()=>document.getElementById('fileErrors').textContent.includes('已保留之前载入'));
    assert.ok((await currentReport()).issues.some(i=>i.code==='drsp-geo-binding'));
    const t=await download('#downloadGeographyTemplate','geography-rebound-template.json');
    assert.ok(t.binding.target.centres.some(x=>x.assetIds.includes('SYNTHETIC-REPLACED-PHYSICAL-HOST')));
    await page.locator('#clearGeography').click();
    assert.equal((await currentReport()).geographyStatus,null);
    assert.equal((await currentReport()).logicalHostTotal,12);
  });
}finally{
  await browser.close();
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
}
for(const row of results)console.log((row.pass?'PASS ':'FAIL ')+row.name);
assert.deepEqual(errors,[]);
assert.equal(results.length,4);
assert.ok(results.every(r=>r.pass));
