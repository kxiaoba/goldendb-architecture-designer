import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const root=path.resolve(process.env.GOLDENDB_RELEASE_DIR||fileURLToPath(new URL('../',import.meta.url)));
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-16e');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const results=[];
const errors=[];
const scenarios=[
  ['银行核心','bankCore','twoSiteThreeDc',20,30,150000,6000,'mysql','43.94 TB','优先评估分布式','优先评估分布式'],
  ['银行周边','bankPeripheral','local2az',3,20,30000,1200,'mysql','5.184 TB','优先评估分布式','集中式与分布式均需评审'],
  ['政务核心','governmentCore','local2az',6,20,60000,1800,'oracle','10.368 TB','优先评估分布式','集中式与分布式均需评审'],
  ['运营商核心','carrierCore','twoSiteThreeDc',40,25,200000,8000,'mysql','78.125 TB','优先评估分布式','优先评估分布式'],
  ['运营商周边','carrierPeripheral','local1az',1.5,20,20000,800,'mysql','2.592 TB','优先评估分布式','可评估集中式'],
  ['集中式小库','financePeripheral','local1az',0.5,10,5000,200,'mysql','0.6655 TB','可评估集中式','可评估集中式']
];

async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});console.error(name,error.message);}
}
async function offline(run){
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000},offline:true});
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  page.setDefaultTimeout(8000);
  try{await run(page);}
  finally{await page.close();}
}
function url(file){const [name,query]=file.split('?');return pathToFileURL(path.join(root,name)).href+(query?'?'+query:'');}

try{
  await check('all six local entries start with networking disabled',()=>offline(async page=>{
    for(const [file,control] of [
      ['index.html','#baseFields'],['index.html?view=expert','#planningInputStatus'],['wizard.html','#baseFields'],['business-intake.html','#intakeFile'],
      ['fixed-constraints.html','#run'],['drsp-planning.html','#sourceFile'],['lite-v7-planning.html','#project']
    ]){
      const response=await page.goto(url(file));
      assert(response===null||response.ok(),file);
      await page.locator(control).waitFor({state:'attached'});
      assert.equal(await page.locator(control).count(),1,file);
    }
  }));
  for(const [label,scene,topology,volume,growth,qps,tps,compatibility,expected,guide,matrix] of scenarios){
    await check(label+' · 典型场景独立回放',()=>offline(async page=>{
      await page.goto(url('wizard.html'));
      for(const id of ['targetFields','demandFields','pendingDetails'])await page.locator('#'+id+' > summary').click();
      await page.locator('#capacityBasis').selectOption('current');
      const field=id=>page.locator('#'+id);
      await field('sceneSearch').click();
      await page.locator('#sceneOptions [data-scene="'+scene+'"]').click();
      for(const [id,value] of Object.entries({topology,compatibility}))await field(id).selectOption(value);
      for(const [id,value] of Object.entries({dataTb:volume,growthPercent:growth,qps,tps}))await field(id).fill(String(value));
      assert.equal(await field('volume').innerText(),expected);
      assert.equal(await field('conclusion').innerText(),guide);
      await field('advancedFields').locator('summary').click();
      await field('policy').selectOption('comparison');
      assert.equal(await field('conclusion').innerText(),matrix);
      assert.match(await field('policySummary').innerText(),/待裁定比较/);
      const waiting=page.waitForEvent('download',{timeout:8000});
      await field('saveDraft').click();
      const draft=await waiting;
      const dest=path.join(out,scene+'.json');
      await draft.saveAs(dest);
      const saved=JSON.parse(await fs.readFile(dest,'utf8'));
      assert.equal(saved.inputs.scene,scene);
      assert.deepEqual([saved.inputs.dataTb,saved.inputs.growthPercent,saved.inputs.qps,saved.inputs.tps],[volume,growth,qps,tps]);
      await field('draftConfirm').click();
      await field('resetWizard').click();
      await field('wizardFile').setInputFiles(dest);
      await page.waitForFunction(()=>document.getElementById('fileStatus').textContent.includes('重新初筛'));
      assert.equal(await field('volume').innerText(),expected);
      assert.equal(await field('conclusion').innerText(),matrix);
      if(topology==='local1az')assert.match(await field('pending').textContent(),/整机房故障/);
      assert.equal(await page.getByRole('button',{name:/采购|部署/}).count(),0);
      if(scene==='financePeripheral'){
        assert.match(await field('candidates').getByRole('link',{name:/Lite/}).getAttribute('href'),/lite-v7-planning/);
      }
    }));
  }
  await check('Excel direct links recover from suppressed automatic download and expire on plan edits',()=>offline(async page=>{
    await page.goto(url('index.html?view=expert'));
    await page.evaluate(()=>{
      for(const [id,value] of Object.entries({
        planningProduct:'v6-distributed',planningBuild:'6.2.1-test',onlineSizingBasis:'converted',
        sqlPerTxn:20,sqlPerTxnSource:'Synthetic concurrent TPS/QPS for release test'
      }))document.getElementById(id).value=value;
      render();
      document.addEventListener('click',event=>{
        if(!event.isTrusted&&event.target.matches('#preparedConciseExcel,#preparedFullExcel'))event.preventDefault();
      },true);
    });
    let downloads=0;
    page.on('download',()=>downloads++);
    for(const [buttonId,linkId,name] of [
      ['downloadConciseExcelBtn','preparedConciseExcel','concise-direct.xlsx'],
      ['downloadExcelBtn','preparedFullExcel','full-direct.xlsx']
    ]){
      const button=page.locator('#'+buttonId), link=page.locator('#'+linkId);
      const initial=downloads;
      await button.click();
      assert.equal(await link.isVisible(),true);
      assert.match(await link.getAttribute('href'),/^blob:/);
      assert.equal(downloads,initial);
      const pending=page.waitForEvent('download',{timeout:8000});
      await link.click();
      const item=await pending;
      assert.match(item.suggestedFilename(),/^不可采购草稿.*\.xlsx$/);
      await item.saveAs(path.join(out,name));
    }
    await page.locator('#deploymentMode').selectOption('local2az');
    for(const id of ['preparedConciseExcel','preparedFullExcel']){
      const link=page.locator('#'+id);
      assert(await link.isHidden());
      assert.equal(await link.getAttribute('href'),null);
    }
    assert.equal(downloads,2);
  }));
}finally{
  await browser.close();
  await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2)+'\n');
}
assert.deepEqual(errors,[]);
assert.equal(results.length,8);
assert(results.every(row=>row.pass));
