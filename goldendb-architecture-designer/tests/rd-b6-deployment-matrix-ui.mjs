import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-b6');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:950},acceptDownloads:true});
const results=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const matrix=page.locator('#planningDeploymentMatrix'),status=page.locator('#planningDeploymentStatus');
const rows=page.locator('#planningDeploymentRows');
const build=page.locator('#planningBuild'),product=page.locator('#planningProduct');
const read=fn=>page.evaluate(fn);
const counts=()=>read(()=>{
  const d=latestDesignData;
  return d?[d.totalCn,d.dnInstances,d.gtmNodes,getPlanServers(d).length]:null;
});
async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}
}
async function noPlan(){
  assert.equal(await counts(),null);
  for(const selector of ['#downloadExcelBtn','#downloadTopologyBtn','#downloadServerTopologyBtn','[data-template]'])
    assert(await page.locator(selector).isDisabled());
  assert.equal(await page.locator('#nodePlan tr').count(),0);
}
async function download(name){
  const waiting=page.waitForEvent('download');
  await page.locator('#downloadExcelBtn').click();
  const file=await waiting;
  assert.match(file.suggestedFilename(),/^不可采购草稿/);
  await file.saveAs(path.join(out,name+'.xlsx'));
  await fs.writeFile(path.join(out,name+'-model.json'),JSON.stringify(await read(()=>buildExcelSheets(latestDesignData))));
}

try{
  await page.goto(pathToFileURL(path.resolve(process.env.GOLDENDB_RELEASE_DIR||'.','index.html')).href+'?view=expert');
  await matrix.locator('summary').click();
  await check('missing or shorthand builds keep a readable concept with no deployment outputs',async()=>{
    await noPlan();
    await product.selectOption('v6-distributed');
    assert.match(await status.textContent(),/待补输入/);
    assert.match(await rows.textContent(),/典型多分片.*CN、DN 与 GTM/);
    assert.match(await matrix.locator('a').first().getAttribute('href'),/^https:\/\/www.zte.com.cn\//);
    await build.fill('614');
    assert.equal(await build.inputValue(),'614');
    assert.match(await status.textContent(),/速记尚未登记/);
    await noPlan();
  });
  await check('V6 physical planning resumes and distinguishes build spelling from evidence',async()=>{
    await read(()=>{
      $('onlineSizingBasis').value='converted';
      $('sqlPerTxn').value=20;
      $('sqlPerTxnSource').value='Synthetic paired sample';
      render();
    });
    await build.fill('6.1.4-P2');
    assert.match(await status.textContent(),/诊断草稿/);
    assert.match(await rows.textContent(),/完整构建已填写.*6.1.4-P2/);
    assert.match(await rows.textContent(),/部署能力证据 · 未评估/);
    const original=await counts();
    assert(original[0]>0 && original[1]>0 && original[2]>0);
    await page.locator('#planningCarrier').selectOption('container');
    assert.match(await rows.textContent(),/白皮书描述容器化.*Operator/);
    await noPlan();
    await page.locator('#planningCarrier').selectOption('physical');
    assert.deepEqual(await counts(),original);
  });
  await check('full V7 and Lite preserve distinct architecture without reusing V6 counts',async()=>{
    await product.selectOption('v7-distributed');
    await build.fill('GoldenDB Lite V7.2.1');
    assert.match(await status.textContent(),/Lite 产品标识与所选产品不符/);
    await noPlan();
    await build.fill('V7.2.1');
    assert.match(await status.textContent(),/完整 V7 不能套用 V6/);
    assert.match(await rows.textContent(),/分布式.*具体组件/);
    await noPlan();
    await product.selectOption('lite-v7');
    await build.fill('GoldenDB Lite V7.2.1');
    assert.match(await rows.textContent(),/驱动可直连 DN，无 CN\/GTM/);
    assert.match(await rows.textContent(),/完整构建已填写/);
    assert.match(await rows.textContent(),/GoldenDB Lite V7.*OpenCloudOS 9、TencentOS 4/);
    await noPlan();
    await product.selectOption('v6-centralized');
    await build.fill('6.1.4-P2');
    const n=await counts();
    assert(n[0]>0);
    assert.equal(n[2],0);
    assert.match(await rows.textContent(),/保留 CN 和单分片 DN/);
  });
  await check('both calculation entries refuse both four-centre concepts without losing existing inputs',async()=>{
    await product.selectOption('v6-distributed');
    for(const [entry,field] of [['business','deploymentMode'],['reverse','reverseDeploymentMode']]){
      await page.locator('#designModule').selectOption(entry);
      await page.locator('#'+field).selectOption('twoSiteThreeDc');
      const original=await counts();
      assert(original);
      for(const [code,expected] of [['twoSiteFourDc',/单集群跨四个 AZ/],['twoSiteFourDcDrsp',/独立灾备集群.*回切与实测 RPO\/RTO/]]){
        await page.locator('#'+field).selectOption(code);
        assert.match(await status.textContent(),/仅供概念核对/);
        assert.match(await rows.textContent(),expected);
        assert.equal(await page.locator('#'+field).getAttribute('aria-invalid'),'true');
        await noPlan();
      }
      await page.locator('#'+field).selectOption('twoSiteThreeDc');
      assert.deepEqual(await counts(),original);
    }
  });
  await check('production capability refusals appear in the matrix and workbook with the same version',async()=>{
    await page.locator('#designModule').selectOption('business');
    const material=await read(()=>{
      const ctx=getProductionContext(latestDesignData),m=GoldenDBProductionContract.template(ctx);
      m.capabilities.targetVersion=m.design.targetVersion;
      const deployment=m.capabilities.claims.find(c=>c.id==='deployment');
      deployment.decision='unsupported';
      deployment.conditions='Synthetic incompatible platform fixture';
      return m;
    });
    await page.locator('[data-file]').setInputFiles({name:'matrix-evidence.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(material))});
    await page.waitForFunction(()=>document.getElementById('planningDeploymentRows').textContent.includes('评审存在阻断'));
    assert.equal(await read(()=>getProductionReport(latestDesignData).canDeploy),false);
    await download('deployment-matrix');
    await page.locator('[data-clear]').click();
    assert.match(await rows.textContent(),/部署能力证据 · 未评估/);
  });
  await check('concept information fits three viewport widths',async()=>{
    await page.locator('#deploymentMode').selectOption('twoSiteFourDcDrsp');
    for(const width of [390,875,1440]){
      await page.setViewportSize({width,height:950});
      assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await matrix.screenshot({path:path.join(out,`deployment-matrix-${width}.png`)});
    }
  });
}finally{
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
  await browser.close();
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));
assert.deepEqual(errors,[]);
assert(results.every(r=>r.pass));
