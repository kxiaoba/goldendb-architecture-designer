import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14m');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const results=[],errors=[];
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000}});
page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(10000);
const target=page.locator('#fixedPlanningProduct'),build=page.locator('#fixedPlanningBuild');
const run=()=>page.locator('#run').click();
const summary=()=>page.evaluate(()=>GoldenDBFixedView.getCurrent());
const buttons=['#downloadJson','#downloadReport','#downloadNetwork','#exportClusterPackage','[data-template]'];
const selectors={json:'#downloadJson',package:'#exportClusterPackage',html:'#downloadReport',svg:'#downloadNetwork',template:'[data-template]'};
const version='V6.2.1-test',next='V6.2.2-test';
async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});}
}
async function download(kind,name){
  const pending=page.waitForEvent('download');
  await page.locator(selectors[kind]).click();
  const d=await pending;
  assert.equal(await d.failure(),null);
  if(kind!=='template')assert.match(d.suggestedFilename(),/^不可采购草稿/);
  const file=path.join(out,name);
  await d.saveAs(file);
  const value=await fs.readFile(file,'utf8');
  return file.endsWith('.json')?JSON.parse(value):value;
}
async function importMaterial(material){
  await page.locator('[data-file]').setInputFiles({
    name:'synthetic-review.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(material))
  });
  await page.waitForFunction(()=>Boolean(GoldenDBProductionView.material()));
}
function fixedCounts(r,distributed=false){
  assert.equal(r.config.serverCount,distributed?62:60);
  assert.equal(r.hosts.length,distributed?62:60);
  assert.equal(r.total,distributed?218:212);
  assert.deepEqual(r.summary,{DN:distributed?174:168,CN:18,GTM:18,'管理':6,'运维CN':2});
  assert.equal(r.audit.passed,true);
  assert.equal(r.audit.maxComponents,4);
  assert.equal(r.productionReview.canDeploy,false);
}
let baseline,first,planningPackage;
const auditPackage=pack=>page.evaluate(pack=>GoldenDBDrspBoundary.auditPackage(pack),pack);

try{
  await page.goto(new URL('../fixed-constraints.html',import.meta.url).href);
  await check('unbound preset keeps the exact 60-host/212-component structural diagnostic',async()=>{
    assert.equal(await build.isDisabled(),true);
    baseline=await download('json','unbound-diagnostic.json');
    fixedCounts(baseline);
    assert.equal(baseline.product,null);
    assert.match(await page.locator('.planning-target').innerText(),/未绑定/);
    const template=await download('template','unbound-template.json');
    assert.equal(template.design.targetVersion,null);
    assert.equal(template.design.productId,null);
    const pack=await download('package','unbound-cluster.json');
    const report=await auditPackage(pack);
    assert.equal(report.valid,true);
    assert.equal(report.summary.targetVersion,null);
    delete pack.plan.snapshot.product;
    delete pack.plan.snapshot.mode;
    const legacy=await auditPackage(pack);
    assert.equal(legacy.valid,true);
    assert.equal(legacy.summary.targetVersion,null);
  });
  await check('review file cannot supply the fixed planning target on its own',async()=>{
    const template=await download('template','unbound-target-claim-template.json');
    template.design.targetVersion=version;
    template.design.productId='goldendb-v6';
    await importMaterial(template);
    const report=(await summary()).productionReview;
    assert.equal(report.materialsComplete,false);
    assert.equal(report.canDeploy,false);
    assert.ok(report.issues.some(i=>i.path==='$.design.productId'&&i.message.includes('先在规划页面绑定')));
    await page.locator('[data-clear]').click();
  });
  await check('editing inputs withdraws stale files and missing, partial and wrong-family builds cannot compute',async()=>{
    await target.selectOption('v6-distributed');
    assert.equal(await build.isEnabled(),true);
    for(const [value,expected] of [['',/完整版本/],['6.2',/补充完整版本/],['V7.0.1-test',/版本主号不符/]]){
      await build.fill(value);
      await run();
      assert.equal(await summary(),null);
      assert.equal(await build.getAttribute('aria-invalid'),'true');
      assert.match(await page.locator('#result .error').innerText(),expected);
      for(const selector of buttons)assert.equal(await page.locator(selector).isDisabled(),true);
    }
  });
  await check('exact target appears consistently in frozen review, JSON, HTML, SVG and the DRSP package',async()=>{
    await target.selectOption('');
    await page.locator('#serverCount').fill('62');
    await page.locator('#tenants tr').nth(2).locator('[data-key="shards"]').fill('2');
    await run();
    const comparable=await summary();
    fixedCounts(comparable,true);
    await target.selectOption('v6-distributed');
    await build.fill(version);
    await run();
    assert.equal(await build.getAttribute('aria-invalid'),null);
    first=await download('json','bound-diagnostic.json');
    fixedCounts(first,true);
    assert.deepEqual(first.hosts,comparable.hosts);
    assert.deepEqual(first.product,{key:'v6-distributed',productId:'goldendb-v6',targetVersion:version,mode:'distributed',label:'GoldenDB V6 分布式'});
    assert.equal(first.mode,'local2az');
    assert.equal(first.productionStatus,'未评估');
    const template=await download('template','bound-template.json');
    assert.equal(template.design.targetVersion,version);
    assert.equal(template.design.productId,'goldendb-v6');
    assert.deepEqual(template.design.snapshot.product,first.product);
    const html=await download('html','bound-deployment.html'),svg=await download('svg','bound-network.svg');
    for(const file of [html,svg])assert.ok(file.includes(version)&&file.includes('构建支持待核')&&file.includes('不可采购草稿'));
    planningPackage=await download('package','bound-cluster.json');
    assert.deepEqual(planningPackage.plan.snapshot,template.design.snapshot);
    const report=await auditPackage(planningPackage);
    assert.equal(report.valid,true);
    assert.equal(report.summary.targetVersion,version);
    assert.equal(report.summary.productId,'goldendb-v6');
    assert.equal(planningPackage.review.canDeploy,false);
    await importMaterial(template);
    const result=(await summary()).productionReview;
    assert.ok(!result.issues.some(i=>['snapshot','planning-product-mismatch','planning-deployment-matrix'].includes(i.code)));
  });
  await check('switching only the patch invalidates previous review and forged fixed product/topology are refused',async()=>{
    await build.fill(next);
    for(const selector of buttons)assert.equal(await page.locator(selector).isDisabled(),true);
    await run();
    const current=await summary();
    fixedCounts(current,true);
    assert.deepEqual(current.hosts,first.hosts);
    assert.equal(current.product.targetVersion,next);
    assert.ok(current.productionReview.issues.some(i=>i.code==='snapshot'));
    assert.ok(current.productionReview.issues.some(i=>i.code==='planning-product-mismatch'));
    const newTemplate=await download('template','rebound-template.json');
    assert.equal(newTemplate.design.targetVersion,next);
    const productVariant=structuredClone(planningPackage);
    productVariant.plan.snapshot.product.key='v6-centralized';
    const topologyVariant=structuredClone(planningPackage);
    topologyVariant.plan.snapshot.mode='local1az';
    for(const pack of [productVariant,topologyVariant]){
      const result=await auditPackage(pack);
      assert.equal(result.valid,false);
      assert.ok(result.issues.some(i=>['drsp-product','drsp-fixed-shape'].includes(i.code)));
    }
  });
  await check('reset clears target and small screen still fits input fields',async()=>{
    await page.locator('#reset').click();
    assert.equal(await build.inputValue(),'');
    assert.equal(await build.isDisabled(),true);
    assert.equal(await target.inputValue(),'');
    fixedCounts(await summary());
    await page.locator('#loadMixedPreset').click();
    await build.fill(version);
    await page.setViewportSize({width:390,height:844});
    await run();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    await page.locator('.target-fields').screenshot({path:path.join(out,'mobile-target.png')});
  });
}finally{
  await browser.close();
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
}
for(const row of results)console.log((row.pass?'PASS ':'FAIL ')+row.name+(row.error?'\n'+row.error:''));
assert.deepEqual(errors,[]);
assert.equal(results.length,6);
assert.ok(results.every(r=>r.pass));
