import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import fixture from './rd-14j-change-evidence-fixture.cjs';

const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const {NOW,ENV,encode,complete,forSharedGtm,fill}=fixture;
const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-14k');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const results=[],errors=[];
const newPage=async(width=1440)=>{
  const page=await browser.newPage({acceptDownloads:true,viewport:{width,height:1000}});
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(10000);
  return page;
};
const application=name=>new URL('../'+name,import.meta.url).href;
const local=name=>path.join(out,name);
const compare=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
const readJson=async name=>JSON.parse(await fs.readFile(local(name),'utf8'));
const upload=(loc,name,buffer)=>loc.setInputFiles({name,mimeType:'application/json',buffer});

async function check(name,fn){
  try{await fn();results.push({name,pass:true});}
  catch(error){results.push({name,pass:false,error:error.stack});console.error(name,error);}
}
async function download(page,selector,file){
  const pending=page.waitForEvent('download',{timeout:11000});
  await page.locator(selector).click();
  const d=await pending;
  if(!file.includes('template'))assert.match(d.suggestedFilename(),/^不可采购草稿/);
  assert.equal(await d.failure(),null);
  await d.saveAs(local(file));
  return file.endsWith('.json')?readJson(file):null;
}
async function viewFile(view,file){
  await view.goto(pathToFileURL(local(file)).href);
}
function tally(rows,key){
  const out={};for(const x of rows)out[x[key]]=(out[x[key]]??0)+1;return out;
}

let fixedData;
async function fixedRun(){
  const fixed=await newPage(),view=await newPage();
  try{
    await fixed.goto(application('fixed-constraints.html'));
    await check('fixed 60 JSON independently reconciles every role, site quota and primary',async()=>{
      fixedData=await download(fixed,'#downloadJson','fixed-60.json');
      const hosts=fixedData.hosts,rows=hosts.flatMap(h=>h.components.map(i=>({...i,hostId:h.id,hostSite:h.site})));
      assert.equal(hosts.length,60);
      assert.equal(new Set(hosts.map(h=>h.id)).size,60);
      assert.equal(rows.length,212);
      assert.equal(new Set(rows.map(i=>i.id)).size,212);
      assert.deepEqual(tally(rows,'type'),{DN:168,CN:18,GTM:18,'管理':6,'运维CN':2});
      assert.deepEqual(tally(hosts,'site'),{'0':30,'1':30});
      assert.deepEqual(tally(rows,'site'),{'0':106,'1':106});
      assert(hosts.every(h=>h.components.length>0&&h.components.length<=4));
      assert(rows.every(i=>i.site===i.hostSite));
      const primary=rows.filter(i=>i.role==='主');
      assert.equal(primary.length,32);
      assert(primary.every(i=>i.site===0));
      const groups=new Map();
      for(const i of rows.filter(i=>['DN','GTM','管理'].includes(i.type))){
        if(!groups.has(i.group))groups.set(i.group,[]);
        groups.get(i.group).push(i);
      }
      assert.equal(groups.size,32);
      for(const members of groups.values()){
        assert.equal(new Set(members.map(i=>i.hostId)).size,6);
        assert.deepEqual(tally(members,'site'),{'0':3,'1':3});
        assert.equal(members.filter(i=>i.role==='主').length,1);
      }
      for(const [tenant,expected]of [['T1',24],['T2',3],['T3',1]]){
        const dn=rows.filter(i=>i.type==='DN'&&i.tenant===tenant),cn=rows.filter(i=>i.type==='CN'&&i.tenant===tenant);
        assert.equal(new Set(dn.map(i=>i.group)).size,expected);
        assert.equal(new Set(cn.map(i=>i.hostId)).size,6);
        assert.deepEqual(tally(cn,'site'),{'0':3,'1':3});
      }
      assert.equal(fixedData.productionReview.canDeploy,false);
      assert.equal(fixedData.productionStatus,'未评估');
    });
    await check('actual fixed HTML, SVG and planning package agree with downloaded JSON',async()=>{
      await download(fixed,'#downloadReport','fixed-deployment.html');
      await download(fixed,'#downloadNetwork','fixed-network.svg');
      const pack=await download(fixed,'#exportClusterPackage','fixed-cluster.json');
      assert.equal(pack.exportStatus,'不可采购草稿');
      assert.equal(pack.hosts.length,60);
      await viewFile(view,'fixed-deployment.html');
      const rows=await view.locator('table.fixed-host-deployment tbody tr').evaluateAll(trs=>trs.map(tr=>({
        id:tr.dataset.hostId,ids:[...tr.querySelectorAll('[data-instance-id]')].map(n=>n.dataset.instanceId),count:Number(tr.cells[3].textContent)
      })));
      assert.deepEqual(rows.sort(compare),fixedData.hosts.map(h=>({id:h.id,ids:h.components.map(i=>i.id),count:h.components.length})).sort(compare));
      assert.match(await view.locator('body').textContent(),/生产准入未评估/);
      await viewFile(view,'fixed-network.svg');
      for(const name of ['本地A','同城B']){
        const zone=await view.locator('g[data-site-summary="'+name+'"]').textContent();
        assert.match(zone,/规划主机 30 台/);
        assert.match(zone,/组件 106 个/);
        assert.match(zone,/DN 84 · 管理 3 · 运维 CN 1/);
        assert.match(zone,/业务 CN 9 · GTM 9/);
      }
      assert.equal(await view.locator('parsererror').count(),0);
      await view.locator('svg').screenshot({path:local('fixed-network.png')});
    });
    await check('editing fixed inventory withdraws previous files and shortage emits diagnosis only',async()=>{
      await fixed.locator('#serverCount').fill('58');
      for(const selector of ['#downloadReport','#downloadNetwork','#downloadJson'])assert.equal(await fixed.locator(selector).isDisabled(),true);
      await fixed.locator('#run').click();
      assert.equal(await fixed.locator('#downloadReport').isDisabled(),true);
      assert.equal(await fixed.locator('#downloadNetwork').isDisabled(),true);
      const gap=await download(fixed,'#downloadJson','fixed-gap.json');
      assert.equal(gap.audit.passed,false);
      assert.equal(gap.requiredServers,60);
      assert.equal(gap.productionReview.canDeploy,false);
      assert.match(await fixed.locator('#network').textContent(),/无完整可行落位/);
    });
  }finally{await fixed.close();await view.close();}
}

async function prepareMain(page){
  await page.goto(application('index.html')+'?view=expert');
  await page.evaluate(()=>{
    resetForm();
    for(const [id,value]of Object.entries({planningProduct:'v6-distributed',planningBuild:'6.2.1-test',dbShape:'distributed',
      deploymentMode:'local2az',environmentType:'production',onlineSizingBasis:'dual',years:0,
      cnReferenceQpsPerCore:1500,dnReferenceQps:10000,gtmInstanceCores:4,gtmInstanceMemory:16,gtmInstanceSource:'Synthetic resource',
      managementInstanceCores:4,managementInstanceMemory:16,managementInstanceSource:'Synthetic resource'}))$(id).value=value;
    Object.assign(businessTenantSpecs[0],{dataTb:.5,qps:9200,transactionTps:825,dnLocalTxnTps:100,dnLocalQps:9000});
    render();captureGtmComparisonBaseline();
  });
  await page.locator('.baseline-contract-panel > summary').click();
}
const snapshot=page=>page.evaluate(()=>JSON.stringify([getProductionContext(latestDesignData),gtmPlanningContexts]));
async function selectOriginal(page,name,original){
  await upload(page.locator('#baselineContractFile'),name,original);
  await page.waitForFunction(name=>latestBaselineContractReport?.fileName===name,name);
}
async function selectFiles(page,files){
  await page.locator('#expansionChangeOriginals').setInputFiles(files.map(f=>({name:f.id+'.txt',mimeType:'text/plain',buffer:f.body})));
}
async function wait(page,id,text){
  await page.waitForFunction(([id,text])=>document.getElementById(id).textContent.includes(text),[id,text]);
}
async function materialReview(page,prefix){
  await page.locator('#expansionChangeEvidencePanel > summary').click();
  await page.locator('#expansionChangeEnvironment').fill(ENV);
  const templ=await download(page,'#expansionChangeTemplate',prefix+'-template.json');
  const pair=fill(templ);
  await fs.writeFile(local(prefix+'-manifest.json'),encode(pair.manifest));
  for(const f of pair.files)await fs.writeFile(local(prefix+'-proof-'+f.id+'.txt'),f.body);
  await upload(page.locator('#expansionChangeManifest'),prefix+'-manifest.json',encode(pair.manifest));
  await selectFiles(page,pair.files);
  await page.locator('#expansionChangeRun').click();
  await wait(page,'expansionChangeStatus','资料匹配，待独立核验');
  const review=await download(page,'#expansionChangeSave',prefix+'-evidence-review.json');
  return {review,pair};
}
async function assertHandoff(view,prefix,packet,newCount,evidenceCount){
  await viewFile(view,prefix+'-handoff.html');
  assert.equal(await view.locator('body').getAttribute('data-production-status'),'未评估');
  assert.match(await view.locator('h1').textContent(),/不可采购草稿/);
  assert((await view.locator('body').textContent()).includes(packet.candidateSha256));
  assert.equal(await view.locator('#evidence tbody tr').count(),evidenceCount);
  assert.deepEqual(await view.locator('#rollback li').evaluateAll(items=>items.map(x=>x.dataset.branch)),
    ['unknown','before-first-write','after-first-write']);
  assert.match(await view.locator('#rollback').textContent(),/暂停切回.*恢复原路由.*反向同步/s);
  assert((await view.locator('#go-no-go tbody tr td:last-child').allTextContents()).every(s=>s==='待独立核验'));
  const rows=await view.locator('#new-instances tbody tr').evaluateAll(trs=>trs.map(tr=>({id:tr.dataset.instance,hostId:tr.dataset.host})));
  const exp=packet.difference.instances.filter(i=>i.disposition!=='locked').map(i=>({id:i.id,hostId:i.afterHostId}));
  assert.equal(rows.length,newCount);
  assert.deepEqual(rows.sort(compare),exp.sort(compare));
  return rows;
}

async function expansionRuns(){
  const page=await newPage(),view=await newPage();
  await page.clock.setFixedTime(new Date(NOW));
  let packet,material,pairShared;
  const independent=complete(),independentInput=encode(independent);
  try{
    await prepareMain(page);
    await check('dedicated GTM addition round-trips through cleared session before evidence review',async()=>{
      const before=await snapshot(page);
      await fs.writeFile(local('dedicated-original.json'),independentInput);
      await selectOriginal(page,'dedicated-original.json',independentInput);
      await page.locator('#runIncrementalPlacementBtn').click();
      const trial=await download(page,'#downloadIncrementalPlacementBtn','dedicated-trial.json');
      packet=await download(page,'#incrementalDeliverySave','dedicated-packet.json');
      assert.equal(trial.assignments.length,18);
      assert.deepEqual(trial.candidate,packet.candidate);
      assert.deepEqual(packet.difference.counts.instances,{before:38,after:56,added:18});
      for(const i of independent.baseline.instances)assert.deepEqual(packet.candidate.instances.find(x=>x.id===i.id),i);
      assert.equal(await page.locator('#expansionHandoffSave').isDisabled(),true);
      assert.deepEqual(await snapshot(page),before);
      await prepareMain(page);
      await selectOriginal(page,'dedicated-replay-original.json',independentInput);
      await page.locator('#incrementalDeliveryFile').setInputFiles(local('dedicated-packet.json'));
      await wait(page,'incrementalDeliveryStatus','原件摘要和候选复算一致');
      assert.equal(await page.locator('#incrementalDeliverySave').isDisabled(),true);
      material=await materialReview(page,'dedicated');
      assert.equal(material.review.originals.matched,6);
      assert.deepEqual(await snapshot(page),before);
    });
    await check('dedicated HTML reflects both sites, all 18 new placements and printable limits',async()=>{
      await download(page,'#expansionHandoffSave','dedicated-handoff.html');
      await assertHandoff(view,'dedicated',packet,18,6);
      const sites=await view.locator('#site-summary tbody tr').evaluateAll(trs=>trs.map(tr=>[tr.dataset.site,...[...tr.cells].slice(1,5).map(c=>Number(c.textContent))]));
      assert.deepEqual(sites,[['LOCAL',30,0,19,9],['METRO',30,0,19,9]]);
      assert.equal(await view.locator('#shared-gtm').count(),0);
      assert.match(await view.locator('body').textContent(),/可用 75 分钟.*需要 75 分钟/);
      await view.screenshot({path:local('dedicated-handoff-desktop.png')});
      const mobile=await newPage(390);
      try{
        await viewFile(mobile,'dedicated-handoff.html');
        assert.equal(await mobile.locator('h1').count(),1);
        assert(await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
        await mobile.screenshot({path:local('dedicated-handoff-mobile.png')});
      }finally{await mobile.close();}
      await view.emulateMedia({media:'print'});
      assert(await view.locator('table').evaluateAll(tables=>tables.every(t=>getComputedStyle(t).tableLayout==='fixed')));
      await view.emulateMedia({media:'screen'});
    });
    await check('missing selected proof and a just-reached cutoff withdraw the handoff',async()=>{
      await selectFiles(page,material.pair.files.slice(1));
      assert.equal(await page.locator('#expansionHandoffSave').isDisabled(),true);
      await page.locator('#expansionChangeRun').click();
      await wait(page,'expansionChangeStatus','待补材料');
      assert.equal(await page.locator('#expansionHandoffSave').isDisabled(),true);
      await selectFiles(page,material.pair.files);
      await page.locator('#expansionChangeRun').click();
      await wait(page,'expansionChangeStatus','资料匹配');
      assert.equal(await page.locator('#expansionHandoffSave').isDisabled(),false);
      await page.clock.setFixedTime(new Date(material.review.window.cutoffUtc));
      let downloads=0;
      const count=()=>downloads++;
      page.on('download',count);
      await page.locator('#expansionHandoffSave').click();
      await wait(page,'expansionChangeStatus','阻断');
      assert.equal(downloads,0);
      page.off('download',count);
      assert.equal(await page.locator('#expansionHandoffSave').isDisabled(),true);
      assert.equal(await page.locator('#expansionChangeSave').isDisabled(),false);
      const diagnostic=await download(page,'#expansionChangeSave','dedicated-cutoff.json');
      assert.equal(diagnostic.status,'阻断');
      assert.match(diagnostic.rows.find(x=>x.id==='change-order').errors.join(''),/最晚回退决策时间/);
      await page.clock.setFixedTime(new Date(NOW));
    });
    await check('shared GTM handoff preserves existing nodes and requires seven material classes',async()=>{
      const p=forSharedGtm(),bytes=encode(p);
      await fs.writeFile(local('shared-original.json'),bytes);
      await selectOriginal(page,'shared-original.json',bytes);
      await page.locator('#runIncrementalPlacementBtn').click();
      const shared=await download(page,'#incrementalDeliverySave','shared-packet.json');
      assert.deepEqual(shared.difference.counts.instances,{before:38,after:50,added:12});
      assert.equal(shared.difference.roles.GTM.trial,0);
      pairShared=await materialReview(page,'shared');
      assert.equal(pairShared.review.originals.matched,7);
      assert.deepEqual(pairShared.review.rows.find(r=>r.id==='shared-gtm').scope.tenantIds,['T1','T2','T3']);
      await download(page,'#expansionHandoffSave','shared-handoff.html');
      await assertHandoff(view,'shared',shared,12,7);
      assert.match(await view.locator('#shared-gtm tbody tr').textContent(),/GTM-SYS.*T1、T2.*T3/s);
      assert.match(await view.locator('#affected-hosts tbody').textContent(),/复核共享 GTM 负载/);
      assert.equal((await view.locator('#new-instances tbody tr td:nth-child(2)').allTextContents()).filter(s=>s==='GTM').length,0);
      await view.setViewportSize({width:1440,height:1000});
      await view.locator('#shared-gtm').screenshot({path:local('shared-gtm-section.png')});
      await selectFiles(page,pairShared.pair.files.filter(f=>f.id!=='shared-gtm'));
      await page.locator('#expansionChangeRun').click();
      await wait(page,'expansionChangeStatus','待补材料');
      assert.equal(await page.locator('#expansionHandoffSave').isDisabled(),true);
    });
  }finally{await page.close();await view.close();}
}

try{await fixedRun();await expansionRuns();}
finally{
  await fs.writeFile(local('results.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
}
console.log(JSON.stringify({passed:results.filter(r=>r.pass).length,total:results.length,errors}));
assert.equal(results.length,7);
assert(results.every(r=>r.pass));
assert.deepEqual(errors,[]);
