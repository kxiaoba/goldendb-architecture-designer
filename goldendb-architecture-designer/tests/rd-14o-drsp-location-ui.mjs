import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import fixture from './rd-d6a-drsp-fixture.cjs';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14o');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000}});
const errors=[],results=[];
page.setDefaultTimeout(10000);
page.on('pageerror',error=>errors.push(error.message));
const getReport=()=>page.evaluate(()=>GoldenDBDrspView.report());
const expectedSide=(mappedDcCount)=>({logicalCenters:2,mappedDcCount});
async function load(value){
  await page.locator('#workspaceFile').setInputFiles({
    name:'synthetic-location.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))
  });
  await page.waitForFunction(ids=>ids.every((id,i)=>GoldenDBDrspView.state()[['source','target'][i]]?.packageId===id),
    [value.source.packageId,value.target.packageId]);
}
async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});console.error(name,error);}
}
async function downloadReport(name){
  const pending=page.waitForEvent('download');
  await page.locator('#downloadReport').click();
  const d=await pending;
  assert.equal(await d.failure(),null);
  assert.match(d.suggestedFilename(),/^不可采购草稿/);
  const file=path.join(out,name);
  await d.saveAs(file);
  return file;
}
function collapse(value,side){
  const topology=value[side].inventory.topology;
  assert.equal(topology.dcs.length,2);
  assert.equal(topology.azs.length,2);
  topology.azs[1].dcId=topology.azs[0].dcId;
  return value;
}

try{
  await page.goto(new URL('../drsp-planning.html',import.meta.url).href);
  await check('missing physical maps stay unknown for the two claimed logical centres',async()=>{
    const sample=fixture.make();
    sample.source.inventory=null;
    await load(sample);
    const r=await getReport();
    assert.deepEqual(r.locationCheck,{source:expectedSide(null),target:expectedSide(2)});
    assert.equal(r.logicalHostTotal,12);
    assert.equal(r.declaredPhysicalHostTotal,null);
    assert.equal(r.canDeploy,false);
    assert.match(await page.locator('#locations').innerText(),/生产侧 2 个规划中心，物理机房 待提供映射/);
  });
  await check('same local DC labels in separately validated inventories do not assert a global identity',async()=>{
    const sample=fixture.make();
    assert.deepEqual(sample.source.inventory.topology.dcs,sample.target.inventory.topology.dcs);
    await load(sample);
    const r=await getReport();
    assert.deepEqual(r.locationCheck,{source:expectedSide(2),target:expectedSide(2)});
    assert.equal(r.logicalHostTotal,12);
    assert.equal(r.declaredPhysicalHostTotal,12);
    assert.equal(r.drspReady,false);
    assert.ok(r.issues.some(i=>i.code==='drsp-geography'));
    assert.match(await page.locator('#locations').innerText(),/是否位于不同城市、是否共用物理机房及共享依赖仍待核验/);
  });
  await check('unused catalog entry does not count as occupied DC and both side conflicts are reported',async()=>{
    const sample=collapse(collapse(fixture.make(),'source'),'target');
    await load(sample);
    const r=await getReport();
    assert.deepEqual(r.locationCheck,{source:expectedSide(1),target:expectedSide(1)});
    assert.equal(r.status,'阻断');
    assert.equal(r.logicalHostTotal,null);
    assert.equal(r.declaredPhysicalHostTotal,null);
    assert.equal(r.inventoryCompared,false);
    assert.equal(r.replicationScope.declaredComplete,false);
    const issues=r.issues.filter(i=>i.code==='drsp-dc-collapse');
    assert.deepEqual(issues.map(i=>i.path),['$.source.inventory.topology','$.target.inventory.topology']);
    assert.equal(await page.locator('#downloadCsv').isDisabled(),true);
    assert.equal(await page.locator('#downloadScopeTemplate').isDisabled(),true);
    assert.equal(await page.locator('#hostRows tr').count(),0);
    await fs.writeFile(path.join(out,'blocked-workspace.json'),JSON.stringify(sample,null,2)+'\n');
    await fs.writeFile(path.join(out,'blocked-result.json'),JSON.stringify(r,null,2)+'\n');
    const html=await downloadReport('blocked-location.html');
    const mobile=await browser.newPage({viewport:{width:390,height:844}});
    try{
      await mobile.goto(pathToFileURL(html).href);
      assert.match(await mobile.locator('body').innerText(),/生产侧 2 个规划中心，物理机房 1 个/);
      assert.equal(await mobile.locator('table.drsp-host-table tbody tr').count(),0);
      assert.match(await mobile.locator('body > ul li').first().innerText(),/生产侧两个规划中心只落在 1 个物理机房/);
      assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth),390);
      await mobile.screenshot({path:path.join(out,'mobile-blocked-location.png')});
    }finally{await mobile.close();}
  });
  await check('replacing collapsed inventory restores draft comparison and retains geographic uncertainty',async()=>{
    await load(collapse(fixture.make(),'target'));
    assert.equal((await getReport()).issues.filter(i=>i.code==='drsp-dc-collapse').length,1);
    const restored=fixture.make();
    await load(restored);
    const r=await getReport();
    assert.equal(r.logicalHostTotal,12);
    assert.equal(r.status,'双集群规划清单已并列；DRSP实施未评估');
    assert.ok(r.issues.some(i=>i.code==='drsp-geography'));
    assert.ok(!r.issues.some(i=>i.code==='drsp-dc-collapse'));
    assert.equal(await page.locator('#downloadCsv').isEnabled(),true);
    assert.equal(await page.locator('#hostRows tr').count(),12);
  });
}finally{
  await browser.close();
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
}
for(const row of results)console.log((row.pass?'PASS ':'FAIL ')+row.name);
assert.deepEqual(errors,[]);
assert.equal(results.length,4);
assert.ok(results.every(r=>r.pass));
