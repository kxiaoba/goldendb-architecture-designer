'use strict';
module.exports=function checkPeakDemand(){
 const g=id=>document.getElementById(id);
 const field=(key,i=0)=>document.querySelector('#businessTenantEditor [data-index="'+i+'"][data-key="'+key+'"]');
 const set=(el,value)=>{
  el.value=String(value);
  el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));
 };
 const check=(ok,label)=>{if(!ok)throw Error(label+' '+g('planningInputStatus').textContent.slice(0,200));};
 const data=()=>getCurrentPlanForAction();
 resetForm();
 check(g('onlineSizingBasis').value==='demand','default mode');
 set(g('planningProduct'),'v6-distributed');set(g('deploymentMode'),'local2az');
 check(!field('dnLocalTxnTps')&&!field('dnLocalQps')&&!g('planningBuild').hasAttribute('aria-invalid'),'optional fields');
 for(const id of ['cnReferenceQpsPerCore','dnReferenceQps','singleCoreTps','dnReferenceTps']){
  check(g(id).disabled&&g(id).closest('label').hidden,id);
 }
 set(field('transactionTps'),1600);set(field('qps'),16000);
 check(data()?.demandOnly&&!data().product.targetVersion,'draft without build');
 const first=()=>data().tenantPlans[0];
 check(first().peakDemand.tps===100&&first().peakDemand.qps===1000,'per AZ');
 check(first().shardByTps===null&&first().plannedDnQps===null&&first().cnSafeTpsPerNode===null,'no fabricated rates');
 check(getActualCnCapacityAudits(data()).every(a=>a.capacity===null&&a.losses.every(l=>l.value===null)),'unknown performance');
 check(!getProductionReport(data()).canDeploy&&planExportDisposition(data()).draft,'production gate');
 set(field('cnCores'),16);
 check(first().peakDemand.tps===50&&first().cnMemoryGb===32,'change cores');
 set(field('cnPerAz'),4);
 check(first().peakDemand.qps===250,'change instances');
 set(g('years'),2);set(g('transactionGrowthFactor'),1.5);
 check(first().peakDemand.qps===562.5,'growth applied once');
 set(field('businessOnlineLoadBasis'),'planned');
 check(first().peakDemand.qps===250,'target already projected');
 set(field('transactionTps'),'');
 check(!latestDesignData&&g('downloadExcelBtn').disabled&&!document.querySelector('.architecture-map')&&!document.querySelector('[data-core-need]').textContent,'invalidate stale output');
 set(field('transactionTps'),1600);
 set(g('planningBuild'),'7.2.1');
 check(!latestDesignData,'contradictory product');
 set(g('planningBuild'),'');
 set(g('onlineSizingBasis'),'dual');
 check(!latestDesignData&&field('dnLocalQps')&&!g('cnReferenceQpsPerCore').disabled,'advanced requires calibration');
 set(g('onlineSizingBasis'),'demand');
 check(first().peakDemand.qps===250,'restore draft');
 set(g('years'),0);
 set(field('name'),'交易');set(field('cnPerAz'),2);set(field('cnCores'),8);
 for(const [i,name] of [[1,'清算'],[2,'报表']]){
  g('addBusinessTenantBtn').click();
  set(field('name',i),name);set(field('qps',i),8000*i);set(field('transactionTps',i),400*i);
 }
 check(data().tenantPlans.map(t=>t.peakDemand.tps).join(',')==='100,25,50','three independent tenants');
 check(!document.querySelector('.architecture-detail').open,'compact default');
 const view=architectureView(data(),getDeliverySitePlacement(data()));
 const map=architectureSheet(view);
 check(!/NaN|Infinity|undefined|全租户/.test(g('topology').textContent),'no invalid labels');
 return {demand:data().tenantPlans.map(t=>[t.name,t.peakDemand,t.cnSpecReason]),overview:map.rows,merges:map.merges,
  canDeploy:getProductionReport(data()).canDeploy};
};
