import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY||'playwright');
const out=process.env.REMEDIATION_TEST_OUTPUT;fs.mkdirSync(out,{recursive:true});const b=await chromium.launch({channel:'chrome',headless:true}),page=await b.newPage({viewport:{width:1600,height:1100}}),results=[],errors=[];page.on('pageerror',e=>errors.push(e.message));const ck=(name,pass)=>results.push({name,pass:!!pass});
try{
 await page.goto('file://'+path.resolve('goldendb-architecture-designer/index.html')+'?inputs=all');
 await page.locator('#planningProduct').selectOption('v6-distributed');
 await page.locator('#planningBuild').fill('6.2.1-test');
 await page.locator('#onlineSizingBasis').selectOption('converted');
 await page.locator('#sqlPerTxn').fill('20');
 await page.locator('#sqlPerTxnSource').fill('Synthetic paired counters for host budget regression');
 await page.waitForFunction(()=>latestDesignData?.tenantPlans?.length>0);
 results.push(...await page.evaluate(()=>{
  const rows=[],ck=(name,pass)=>rows.push({name,pass}),base=structuredClone(latestDesignData),make=()=>{const d=structuredClone(base),t=d.tenantPlans[0];t.cnRoleSpecs=undefined;t.cnCores=8;t.cnMemoryGb=32;d.serverSizing.reserveRatio=.25;return d;},hosts=d=>getPlanServers(d).filter(h=>h.componentKeys.includes('cn')&&h.azIndex===0&&h.tenantPool===getTenantResourcePoolKey(d.tenantPlans[0])),assessment=d=>getInstanceFitAssessments(d).find(x=>x.component==='cn'&&x.azIndex===0);
  let d=make();hosts(d).forEach(h=>Object.assign(h.spec,{cores:8,memoryGb:32}));let r=assessment(d),c=r.candidates[0];ck('reserve-budget-exact',c.usable.cpu===6&&c.usable.memory===24);ck('reserve-deficit-exact',c.deficits.cpu===2&&c.deficits.memory===8);ck('blocked',r.status==='blocked');
  const saved=JSON.stringify(d);getInstanceFitAssessments(d);ck('read-only',JSON.stringify(d)===saved);
  d=make();d.serverSizing.reserveRatio=0;hosts(d).forEach(h=>Object.assign(h.spec,{cores:8,memoryGb:32}));ck('exact-fits',assessment(d).status==='fits');ck('zero-deficits',Object.values(assessment(d).candidates[0].deficits).every(x=>x===0));
  d=make();d.serverSizing.reserveRatio=0;hosts(d).forEach((h,i)=>Object.assign(h.spec,{cores:i%2?4:16,memoryGb:i%2?64:16}));ck('no-synthetic-best-host',assessment(d).status==='blocked');ck('candidate-correlations-kept',assessment(d).candidates.every(x=>x.deficits.cpu>0||x.deficits.memory>0));
  const fit=structuredClone(hosts(d)[0]);fit.id='FIT-NEW';fit.roles=[];fit.spec.cores=16;fit.spec.memoryGb=64;d.serverSizing.serverPlan.push({...fit,azIndex:1});ck('wrong-center-excluded',assessment(d).status==='blocked');d.serverSizing.serverPlan.push({...fit,tenantPool:'wrong'});ck('wrong-pool-excluded',assessment(d).status==='blocked');d.serverSizing.serverPlan.push(fit);ck('one-real-fit',assessment(d).status==='fits');
  d=make();hosts(d).forEach(h=>Object.assign(h.spec,{cores:4,memoryGb:16}));hosts(d)[0].spec=null;r=assessment(d);ck('mixed-unknown-not-all-blocked',r.status==='unknown');ck('known-deficits-preserved',r.candidates.some(x=>x.status==='blocked'&&x.deficits.memory>0));ck('unknown-not-zero',r.candidates.some(x=>x.status==='unknown'&&!('deficits'in x)));ck('legacy-no-false-oversize',getInstanceFitIssues(d).filter(x=>x.component==='cn'&&x.azIndex===0).length===0);
  d=make();hosts(d).forEach(h=>h.spec=null);ck('all-unknown',assessment(d).status==='unknown');
  d=make();const target=hosts(d);d.serverSizing.serverPlan=d.serverSizing.serverPlan.filter(h=>!target.includes(h));ck('missing-hosts',assessment(d).status==='unknown'&&assessment(d).candidates.length===0);
  d=make();d.serverSizing.reserveRatio=.35;hosts(d).forEach(h=>{Object.assign(h.spec,{cores:16,memoryGb:64,diskTb:8,dataDiskTb:2,dataDiskCount:4});h.spec.storage={mode:'net',raid:'raid10',spareDisks:0,fsReserveRatio:.1,logTb:.2,indexTb:.1,tempTb:.1,watermark:.8,recoveryMode:'none',recoverySource:'synthetic'};});c=assessment(d).candidates[0];ck('net-disk-not-reserved-twice',Math.abs(c.usable.disk-2.56)<1e-10);ck('net-CPU-reserve-once',c.usable.cpu===10.4);hosts(d).forEach(h=>Object.assign(h.spec.storage,{recoveryMode:'extra',recoveryTb:.5}));ck('recovery-space-once',Math.abs(assessment(d).candidates[0].usable.disk-2.16)<1e-10);
  d=make();d.tenantPlans[0].storageDemandKnown=false;let unknownDisk=getInstanceFitAssessments(d).filter(x=>x.component==='dn');ck('unknown-disk-not-fit',unknownDisk.every(x=>x.status==='unknown'||x.status==='blocked'));ck('unknown-disk-not-zero',unknownDisk.every(x=>x.candidates.every(c=>c.deficits.disk===null)));d.tenantPlans[0].dnCores=100000;ck('unknown-disk-keeps-known-CPU-block',getInstanceFitIssues(d).some(x=>x.component==='dn'&&x.candidates.some(c=>c.deficits.cpu>0)));
  d=make();d.tenantPlans[0].dnGroupDataTb=Array(d.tenantPlans[0].shardCount).fill(.00001);ck('small-DN-data-label-not-zero',getRoleSpecLabel(getTenantKey(d.tenantPlans[0])+'-DN-G1-Master',d).includes('0.00001TB'));
  ck('small-deficit-visible',formatFitValue(.00001)!=='0');ck('unknown-formatted',formatFitValue(undefined)==='未知');
  return rows;
 }));
 const f=k=>page.locator('.tenant-input[data-mode="business"][data-index="0"][data-key="'+k+'"]');await f('cnSizingMode').selectOption('manual');await f('cnCores').fill('24');await f('cnMemoryGb').fill('384');
 const manual = await page.evaluate(()=>getInstanceFitGroups(latestDesignData)
   .filter(group=>group.component==='cn' && group.azIndex===0));
 ck('manual-24c384g-applied',manual.length>0 && manual.every(group=>group.demand.cpu===24 && group.demand.memory===384));
 ck('manual-memory-shortfall',manual.length>0 && manual.every(group=>group.status==='blocked' &&
   group.candidates.length>0 && group.candidates.every(host=>host.usable.memory===166.4 && host.deficits.memory===217.6)));
 ck('budget-details-present',await page.locator('#calculationFeedback').textContent().then(t=>t.includes('候选主机预算及缺口')&&t.includes('可用')&&t.includes('缺口')));
 ck('matching-sheet-present',await page.evaluate(()=>buildExcelSheets(latestDesignData).some(s=>s.name==='实例主机适配')));
 fs.writeFileSync(path.join(out,'expected-fit-rows.json'),JSON.stringify(await page.evaluate(()=>buildExcelSheets(latestDesignData).find(s=>s.name==='实例主机适配').rows)));
 const pending=page.waitForEvent('download');await page.locator('#downloadExcelBtn').click();await(await pending).saveAs(path.join(out,'host-budgets.xlsx'));fs.writeFileSync(path.join(out,'assessments.json'),await page.evaluate(()=>JSON.stringify(getInstanceFitGroups(latestDesignData))));
 for(const width of[390,875,1600]){await page.setViewportSize({width,height:1100});await page.locator('#calculationFeedback').scrollIntoViewIfNeeded();const details=page.locator('#calculationFeedback details').first();await details.evaluate(e=>e.open=true);await page.screenshot({path:path.join(out,'host-budgets-'+width+'.png')});ck('no-overflow-'+width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
 ck('no-errors',!errors.length);
}finally{await b.close();fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results,errors,sourceHashes:Object.fromEntries(['app.js','tests/host-fit-budget-ui.mjs'].map(n=>[n,crypto.createHash('sha256').update(fs.readFileSync(path.resolve('goldendb-architecture-designer',n))).digest('hex')]))},null,2));}
console.log(JSON.stringify({total:results.length,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass),errors}));if(errors.length||results.some(x=>!x.pass))process.exitCode=1;
