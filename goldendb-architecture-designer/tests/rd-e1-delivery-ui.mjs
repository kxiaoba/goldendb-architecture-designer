import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');const out=path.resolve(process.env.REMEDIATION_TEST_OUTPUT||'test-artifacts/rd-e1');await fs.mkdir(out,{recursive:true});const browser=await chromium.launch({channel:'chrome',headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),results=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
async function check(name,fn){try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.stack});console.error(name,e.message);}}
const read=fn=>page.evaluate(fn),names=['规划概览','组网规划','规划主机清单','服务器清单','租户资源','必要计算','问题与待办'];
async function setup(options={}){await page.evaluate(options=>{resetForm();$('planningProduct').value=options.product||'v6-distributed';$('planningBuild').value='6.2.1-test';$('deploymentMode').value=options.mode||'local1az';$('forceEven').checked=false;$('onlineSizingBasis').value='dual';$('cnReferenceQpsPerCore').value=1500;$('dnReferenceQps').value=10000;$('dbShape').value=options.product==='v6-centralized'?'centralized':'distributed';Object.assign(businessTenantSpecs[0],{dataTb:1,qps:9000,transactionTps:800,dnLocalTxnTps:100,dnLocalQps:9000});if(options.reverse)$('designModule').value='reverse';if(options.tenants)$('tenantCount').value=options.tenants;render();},options);assert(await read(()=>!!latestDesignData),await read(()=>$('planningInputStatus').textContent));}
async function model(tag){const value=await read(()=>({sheets:buildConciseExcelSheets(latestDesignData),full:buildExcelSheets(latestDesignData),pending:getDeliveryActionRows(latestDesignData,buildExcelSheets(latestDesignData)),gate:getProductionReport(latestDesignData),roles:{CN:latestDesignData.totalCn,DN:latestDesignData.dnInstances,GTM:latestDesignData.gtmNodes,MGR:latestDesignData.managementNodes},bom:getPlannedHostBom(latestDesignData),essential:$('essentialFormulaOutput').textContent,mode:latestDesignData.mode,shape:getPlanShapeLabel(latestDesignData)}));await fs.writeFile(path.join(out,tag+'-model.json'),JSON.stringify(value));return value;}
async function download(tag,id='downloadConciseExcelBtn'){const wait=page.waitForEvent('download');await page.locator('#'+id).click();const d=await wait;assert.match(d.suggestedFilename(),/^不可采购草稿/);if(id==='downloadConciseExcelBtn')assert.match(d.suggestedFilename(),/精简规划/);await d.saveAs(path.join(out,tag+'.xlsx'));await model(tag);await page.waitForFunction(id=>!document.getElementById(id).disabled,id);}
try{
await page.goto(pathToFileURL(path.resolve('index.html')).href+'?inputs=all');
await check('new concise export is disabled with no selected product and shares input invalidation',async()=>{await page.locator('#planningProduct').selectOption('');assert.equal(await read(()=>latestDesignData),null);assert(await page.locator('#downloadConciseExcelBtn').isDisabled());assert(await page.locator('#downloadExcelBtn').isDisabled());});
await check('seven sheets reuse four full tables without mutating sizing or hiding current gate',async()=>{await setup();const before=await read(()=>JSON.stringify(latestDesignData));const v=await model('local');assert.deepEqual(v.sheets.map(s=>s.name),names);assert.equal(v.sheets[0].rows[2][0],'交付状态');assert.match(v.sheets[0].rows[0][0],/不可采购草稿/);for(const n of names.slice(1,5))assert.deepEqual(v.sheets.find(s=>s.name===n),v.full.find(s=>s.name===n));assert.equal(await read(()=>JSON.stringify(latestDesignData)),before);assert.equal(v.bom.total,v.full.find(s=>s.name==='服务器清单').rows.length-2);assert.deepEqual(v.roles,{CN:2,DN:4,GTM:3,MGR:3});assert.equal(v.bom.total,9);assert(!v.gate.canDeploy);assert.equal(v.sheets[5].rows.slice(2).map(r=>r[1]).join('\n'),v.essential);await download('local');});
await check('full audit workbook remains available and preserves all prior tables',async()=>{await download('full-control','downloadExcelBtn');const v=await model('full-control');assert(v.full.length>7);assert(v.full.some(s=>s.name==='实例主机适配'));assert(v.full.some(s=>s.name==='风险水位'));});
await check('all redlines and gate issues remain in action table without a topN cutoff',async()=>{const v=await model('local');const rows=v.sheets[6].rows.slice(2);assert(rows.length>4);assert(rows.every(r=>r[0]!=='通过'));assert.equal(rows.length,v.pending.length);for(const i of v.gate.issues)assert(rows.some(r=>r[1]==='生产门禁 / '+i.code&&r[2]===i.path&&r[3]===i.message));const red=await read(()=>getResourceReductionRedlines(latestDesignData));for(const text of red)assert(rows.some(r=>r[1]==='架构红线'&&r[3]===text));});
await check('same-city and three-center exports retain actual site CN and DN quantities',async()=>{for(const mode of ['local2az','twoSiteThreeDc']){await setup({mode});const v=await model(mode);assert.deepEqual(v.sheets[1],v.full.find(s=>s.name==='组网规划'));assert.equal(v.sheets[0].rows.find(r=>r[0]==='部署方式')[1],mode==='local2az'?'同城本地两机房':'同城异地两地三中心');assert.equal(v.sheets[0].rows.find(r=>r[0]==='CN 总实例')[1],v.roles.CN);await download(mode);}});
await check('V6 centralized has no GTM and one DN Group in concise and full tables',async()=>{await setup({product:'v6-centralized'});const v=await model('centralized');assert.equal(v.roles.GTM,0);assert.equal(v.sheets[0].rows.find(r=>r[0]==='DN Group 总数')[1],1);assert.equal(v.sheets[0].rows.find(r=>r[0]==='GTM 实例')[1],0);assert.match(v.shape,/集中式/);await download('centralized');});
await check('resource reverse uses current tenant shape and does not invent business throughput',async()=>{await setup({reverse:true,mode:'twoSiteThreeDc'});const v=await model('reverse');assert.equal(v.sheets[0].rows.find(r=>r[0]==='设计模块')[1],'资源约束反推架构');assert.match(v.essential,/未由库存反推业务吞吐/);assert.equal(v.sheets[3].rows.length,v.full.find(s=>s.name==='服务器清单').rows.length);await download('reverse');});
await check('changes replace concise output and invalid inputs cannot export the previous result',async()=>{await setup();const old=await read(()=>latestDesignData.totalCn);await page.evaluate(()=>{businessTenantSpecs[0].cnPerAzManual=true;businessTenantSpecs[0].cnPerAz=8;render();});const current=await read(()=>latestDesignData.totalCn);assert.notEqual(current,old);assert.equal((await model('updated')).sheets[0].rows.find(r=>r[0]==='CN 总实例')[1],current);await page.locator('#businessManagementNodes').fill('0');assert.equal(await read(()=>latestDesignData),null);assert(await page.locator('#downloadConciseExcelBtn').isDisabled());assert(await page.locator('#downloadExcelBtn').isDisabled());await setup();});
await check('failed generation restores only the current available actions',async()=>{await read(()=>{globalThis.savedConciseBuilder=buildConciseExcelSheets;buildConciseExcelSheets=()=>{throw Error('SYNTHETIC_EXPORT_FAILURE');};});const log=[];const handler=m=>{if(m.type()==='error')log.push(m.text());};page.on('console',handler);await page.locator('#downloadConciseExcelBtn').click();assert.match(await page.locator('#downloadConciseExcelBtn').getAttribute('title'),/SYNTHETIC_EXPORT_FAILURE/);await page.waitForFunction(()=>!$('downloadConciseExcelBtn').disabled);assert.match(await page.locator('#downloadConciseExcelBtn').innerText(),/草稿/);await read(()=>{buildConciseExcelSheets=globalThis.savedConciseBuilder;delete globalThis.savedConciseBuilder;});page.off('console',handler);});
await check('literal formula-like tenant text remains a string in actual xlsx',async()=>{await setup();await read(()=>{businessTenantSpecs[0].name='=HYPERLINK("bad")<标签>&_x000D_';render();});await download('escaped');});
await check('special review and deployment gate remain independent in both workbook views',async()=>{
 await setup({mode:'threeSiteFiveDc'});
 for(const mode of ['threeSiteFiveDc','twoSiteThreeDc','local2az','threeSiteFiveDc']){
  await page.selectOption('#deploymentMode',mode);
  const x=await read(()=>{
   const d=latestDesignData,full=buildExcelSheets(d),concise=buildConciseExcelSheets(d,full);
   const rows=(list,name)=>list.find(s=>s.name===name).rows.slice(2);
   const fields=['交付阶段','部署方式','组网范围','组网专项','红线结论','生产设计门禁'];
   const pick=items=>items.filter(row=>fields.includes(row[0]));
   return {mode:d.mode,gate:$('summaryDeliveryStage').textContent,notice:$('summarySpecial').textContent,
    a:pick(rows(full,'方案摘要')),b:pick(rows(concise,'规划概览')),
    lines:getResourceReductionRedlines(d),tasks:rows(concise,'问题与待办')};
  });
  assert.equal(x.mode,mode);assert.deepEqual(x.a,x.b);
  assert.equal(x.a.find(r=>r[0]==='交付阶段')[1],x.gate);
  assert(x.a.some(r=>r[0]==='组网范围'));
  const special=x.a.filter(r=>r[0]==='组网专项');
  assert.equal(special.length,mode==='threeSiteFiveDc'?1:0);
  assert.equal(x.notice,special[0]?.[2]||'');
  if(special.length)assert.match(x.notice,/三地五中心.*仲裁.*现场验收/);
  if(x.lines.length)assert.equal(x.gate,'阻断');
  for(const item of new Set(x.lines)){
   assert.equal(x.tasks.filter(r=>['架构红线','风险水位 / 架构红线'].includes(r[1])&&r[3]===item).length,1);
  }
 }
 await download('special-concise');
 await download('special-full','downloadExcelBtn');
 await page.selectOption('#planningProduct','');
 assert(await page.locator('#summaryReview').isHidden());
 assert.equal(await page.locator('#summarySpecial').textContent(),'');
 await page.selectOption('#planningProduct','v6-distributed');
 await page.locator('#planningBuild').fill('6.2.1-test');
 await page.selectOption('#deploymentMode','threeSiteFiveDc');
 assert.match(await page.locator('#topologySubtitle').textContent(),/三地五中心/);
});
await check('responsive delivery controls at3908751440 have no page overflow',async()=>{await setup();for(const width of [390,875,1440]){await page.setViewportSize({width,height:1000});await page.locator('.excel-export-card').scrollIntoViewIfNeeded();assert(await read(()=>document.documentElement.scrollWidth<=innerWidth+1));const box=await page.locator('.excel-export-card').boundingBox();assert(box.width<=width);await page.locator('.excel-export-card').screenshot({path:path.join(out,'delivery-'+width+'.png')});}});
}finally{await fs.writeFile(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));await browser.close();}console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.pass).length,errors}));assert.deepEqual(errors,[]);assert(results.every(r=>r.pass));
