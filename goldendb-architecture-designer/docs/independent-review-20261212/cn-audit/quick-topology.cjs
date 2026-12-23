'use strict';
// A real wizard handoff is consumed by the embedded expert scripts in run-dom.
// The port is local to this test. No product, load, or tenant approval is imported.
module.exports=async function checkQuickTopology(w,send,read,save){
 const assert=require('node:assert/strict');
 const g=id=>w.document.getElementById(id),wizard=w.GoldenDBPlanningWizard;
 const change=(id,value)=>{
  g(id).value=value;
  g(id).dispatchEvent(new w.Event('change',{bubbles:true}));
 };
 const base={purpose:'new',scene:'bankCore',failureScope:'site',siteInventory:'metro',topology:'local2az',
   projectId:'dual-site',tenantName:'交接测试',capacityBasis:'planned',dataTb:31};
 let epoch=0;
 async function handoff(patch,revision=epoch+1){
  const file=wizard.projectHandoff(wizard.assess({...base,...patch,revision}));
  await send({data:{type:'handoff',file,epoch:++epoch}});
  assert(!g('expertBrief').hidden);
 }
 function fillPlan(){
  change('planningProduct','v6-distributed');
  const status=g('planningInputStatus').textContent;
  assert.match(status,/峰值 TPS/);
  assert(!status.includes('handoffSupplement-'));
  const tps=g('businessTenantEditor').querySelector('[data-key="transactionTps"]');
  tps.value='1600';
  tps.dispatchEvent(new w.Event('input',{bubbles:true}));
 }
 async function checkPngSource(){
  // Stop just before rasterization. Check the exact serialized table passed to the browser.
  const original=w.loadExportImage;
  const stop=new Error('SVG captured');
  let captured;
  w.loadExportImage=url=>{captured=decodeURIComponent(url.slice(url.indexOf(',')+1));throw stop;};
  try{
   await assert.rejects(w.renderElementToPng(g('topology')),error=>error===stop);
   const source=new w.DOMParser().parseFromString(captured,'image/svg+xml');
   const table=source.querySelector('.architecture-map table');
   assert(table&&!source.querySelector('.architecture-detail'));
   assert(Number(source.documentElement.getAttribute('viewBox').split(' ')[2])>=Number(table.dataset.minWidth));
   const grid=el=>Array.from(el.querySelectorAll('td,th'),c=>[c.textContent,c.getAttribute('rowspan'),c.getAttribute('colspan')]);
   assert.deepEqual(grid(table),grid(g('topology').querySelector('.architecture-map table')));
  }finally{w.loadExportImage=original;}
 }
 const snapshots=[];
 async function check(name,mode,exportPair=false){
  assert.equal(g('deploymentMode').value,mode,name);
  for(const id of ['preparedFullExcel','preparedConciseExcel'])assert(!g(id).hasAttribute('href'),name+' stale download');
  const count=mode==='local2az'?2:3;
  const data=w.getCurrentPlanForAction();
  assert(data&&data.mode===mode&&data.azCount===count,name+' '+g('planningInputStatus').textContent.slice(0,160));
  const sites=w.getDeliverySitePlacement(data).sites;
  const hosts=w.getPlanServers(data);
  assert.equal(sites.length,count);
  assert.equal(sites.reduce((sum,s)=>sum+s.hosts.length,0),hosts.length);
  assert.deepEqual(Array.from(data.siteCapacityFactors).slice(0,2),[1,1]);
  assert(data.tenantPlans.every(t=>t.cnByAz.length===count&&t.cnByAz[0]===t.cnByAz[1]));
  assert.equal(data.tenantPlans[0].name,'租户1');
  assert.equal(data.tenantPlans[0].dataTb,3);
  const labels=Array.from(g('topology').querySelectorAll('.arch-site'),e=>e.textContent);
  assert.equal(labels.length,count);
  assert.equal(labels.some(v=>v.includes('异地')),count===3);
  const expected=Array.from(hosts,h=>[h.id,h.az,h.rack,h.roles.length]);
  if(exportPair){
   await checkPngSource();
   for(const [button,link,kind] of [['downloadExcelBtn','preparedFullExcel','full'],['downloadConciseExcelBtn','preparedConciseExcel','brief']]){
    assert(!g(button).disabled);g(button).click();
    const anchor=g(link);
    // Read the current attribute. jsdom caches the getter for opaque blob URLs.
    assert(anchor.download.includes(mode));
    save(name+'-'+kind+'.xlsx',await read(anchor.getAttribute('href')));
   }
  }
  snapshots.push({name,mode,labels,expected,exportPair});
 }
 await handoff({});
 assert.equal(g('deploymentMode').value,'local2az');
 fillPlan();
 await check('first','local2az',true);
 change('deploymentMode','twoSiteThreeDc');
 await handoff({},1);
 assert(!g('alignMode').hidden);
 await check('manual','twoSiteThreeDc');
 g('alignMode').click();
 await check('realigned','local2az');
 await handoff({siteInventory:'remote',topology:'twoSiteThreeDc'});
 await check('remote','twoSiteThreeDc',true);
 await handoff({topology:'unknown'});
 await check('inventory','local2az');
 await handoff({siteInventory:'remote',topology:'twoSiteThreeDc'});
 await handoff({});
 await check('returned','local2az',true);
 await handoff({failureScope:'city',siteInventory:'metro',topology:'twoSiteThreeDc'});
 assert(g('alignMode').hidden);
 await check('conflict','local2az');
 change('designModule','reverse');
 const reverse=g('reverseDeploymentMode').value;
 await handoff({siteInventory:'remote',topology:'twoSiteThreeDc'});
 assert.equal(g('reverseDeploymentMode').value,reverse);
 change('designModule','business');
 await check('after-reverse','twoSiteThreeDc');
 await handoff({siteInventory:'custom',localSiteCount:2,remoteSiteCount:0,plannedSiteCount:1,topology:'unknown'});
 await check('custom','local2az');
 g('resetBtn').click();
 fillPlan();
 await check('reset','local2az');
 return snapshots;
};
