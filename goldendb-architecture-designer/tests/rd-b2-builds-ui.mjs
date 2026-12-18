import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium} = await import(process.env.PLAYWRIGHT_ENTRY || 'playwright');
const out = path.resolve(process.env.REMEDIATION_TEST_OUTPUT || 'test-artifacts/rd-b2');
await fs.mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:'chrome',headless:true});
const page = await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
const results=[], errors=[];
page.on('pageerror',e=>errors.push(e.message));
const build=page.locator('#planningBuild');
const status=page.locator('#planningInputStatus');
const url=pathToFileURL(path.resolve('index.html')).href+'?view=expert';
async function check(name,fn) {
  try { await fn(); results.push({name,pass:true}); }
  catch(e){results.push({name,pass:false,error:e.stack}); console.error(name,e.message);}
}
async function setup(){
  await page.evaluate(()=>{
    $('onlineSizingBasis').value='converted';
    $('sqlPerTxn').value=20;
    $('sqlPerTxnSource').value='Synthetic same-window counts';
    render();
  });
  await page.locator('#planningProduct').selectOption('v6-distributed');
}
async function download(name){
  const waiting=page.waitForEvent('download');
  await page.locator('#downloadExcelBtn').click();
  const file=await waiting;
  assert.match(file.suggestedFilename(),/^不可采购草稿/);
  await file.saveAs(path.join(out,name+'.xlsx'));
  const sheets=await page.evaluate(()=>buildExcelSheets(latestDesignData));
  await fs.writeFile(path.join(out,name+'-model.json'),JSON.stringify(sheets));
}
try{
  await page.goto(url);
  await setup();
  await check('accepted builds flow through main and reverse with the same evidence target',async()=>{
    for (const mode of ['business','reverse']) {
      await page.locator('#designModule').selectOption(mode);
      for(const value of ['6.1.4','V6.1.02','GoldenDB V6.1.03','6.2-P1']){
        await build.fill(value);
        const actual=await page.evaluate(()=>{
          const c=getProductionContext(latestDesignData);
          const t=GoldenDBProductionContract.template(c);
          return [latestDesignData.product.targetVersion,t.design.targetVersion,
            GoldenDBCapacityProfiles.productVersionIssues(t.design.productId,t.design.targetVersion)];
        });
        assert.deepEqual(actual,[value,value,[]]);
        assert.match(await page.locator('#summaryShape').textContent(),new RegExp(value.replaceAll('.','\\.')));
      }
    }
  });
  await check('opaque aliases, partial versions, and conflicts are distinct and revoke stale results',async()=>{
    for (const [input,expected] of [['614',/速记尚未登记/],['61205P3P4',/速记尚未登记/],['V6.1',/只标识/],
        ['7.1.4',/版本主号不符/],['GoldenDB Lite V7.1.4',/Lite 产品标识/]]){
      await build.fill('6.1.4');
      assert.equal(await page.locator('#downloadExcelBtn').isDisabled(),false);
      await build.fill(input);
      assert.equal(await build.inputValue(),input);
      assert.equal(await build.getAttribute('aria-invalid'),'true');
      assert.match(await status.textContent(),expected);
      assert(await page.locator('#downloadExcelBtn').isDisabled());
      assert(await page.locator('#downloadTopologyBtn').isDisabled());
      assert.equal(await page.evaluate(()=>latestDesignData),null);
    }
    for(const width of [390,875,1440]){
      await page.setViewportSize({width,height:950});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await build.locator('xpath=ancestor::label').screenshot({path:path.join(out,`invalid-${width}.png`)});
    }
  });
  await check('actual workbook preserves the exact dotted build',async()=>{
    await page.locator('#designModule').selectOption('business');
    await build.fill('6.1.4');
    await download('exact-build');
  });
  await check('reviewed project alias records source but requires exact evidence',async()=>{
    const file=await fs.readFile('version-capabilities.js','utf8');
    const fixture="const BUILD_ALIASES = Object.freeze([{alias:'614',productId:'goldendb-v6',targetVersion:'6.1.4-P2',source:'Synthetic manifest P2'}]);";
    const modified=file.replace('const BUILD_ALIASES = Object.freeze([]);',fixture);
    assert.notEqual(file,modified);
    await page.route('**/version-capabilities.js',route=>route.fulfill({contentType:'application/javascript',body:modified}));
    await page.reload();
    await setup();
    await build.fill('614');
    assert.equal(await build.inputValue(),'614');
    const result=await page.evaluate(()=>{
      const c=getProductionContext(latestDesignData), t=GoldenDBProductionContract.template(c);
      const exact=t.design.targetVersion;
      const same=structuredClone(t);
      Object.assign(same.design,{id:'RD-B2',revision:'1',environmentId:'synthetic'});
      const e=same.evidence[0];
      Object.assign(e,{designId:'RD-B2',revision:'1',environmentId:'synthetic',targetVersion:exact});
      const fields=issues=>issues.filter(i=>['planning-product-mismatch','scope'].includes(i.code));
      const good=GoldenDBProductionContract.evaluate(same,c);
      const badDesign=structuredClone(same);
      badDesign.design.targetVersion='614';
      const badEvidence=structuredClone(same);
      badEvidence.evidence[0].targetVersion='614';
      return {exact,alias:t.design.snapshot.product.buildAlias,good:fields(good.issues),approved:good.canDeploy,
        badDesign:fields(GoldenDBProductionContract.evaluate(badDesign,c).issues).some(i=>i.code==='planning-product-mismatch'),
        badEvidence:fields(GoldenDBProductionContract.evaluate(badEvidence,c).issues).some(i=>i.code==='scope')};
    });
    assert.deepEqual(result,{exact:'6.1.4-P2',alias:{raw:'614',source:'Synthetic manifest P2'},
      good:[],approved:false,badDesign:true,badEvidence:true});
    await download('synthetic-alias');
  });
} finally {
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
