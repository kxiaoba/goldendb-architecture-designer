'use strict';
// T10. Use the calculator and review renderers from the offline application.
// Synthetic targets exercise the per-AZ arithmetic only. No real failover is inferred.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const mod=name=>require('../'+name+'.js'),ver=mod('version-capabilities');
function section(s,start,end){
 const a=s.indexOf(start),b=s.indexOf(end,a+start.length);
 assert(a>=0&&b>a,start);return s.slice(a,b)+'\n';
}
const review=section(source,'function renderTopology(','function renderExcelExportSummary(')+
 section(source,'function getTenantKey(','function displayRole(')+
 section(source,'function escapeAttr(','function getAzCount(')+
 section(source,'function canPlaceRoleWithinWatermark(','function getServerAuditStatus(');
const helper=section(source,'function withinResourceBudget(','function resourceUsagePercent(')+
  section(source,'function capacityInputStateIssues(','function getPlanningProduct(')+
  section(source,'function hasWorkloadSettings(','function recommendCnNodeSpec(')+
  section(source,'function workloadField(','function resolvePlanningField(')+
  section(source,'function buildBusinessTenantPlans(','function readReverseDataTime(')+
  section(source,'function getCnCountsBySite(','const layoutFeasibilityCache')+
  section(source,'function recommendCnNodeSpec(','function applyGtmLabels(')+
  section(source,'function evenUp(','function getResourceReductionConfig(');
function tenantPlan(mode,overrides={},settings={}){
 const ctx={GoldenDBVersionCapabilities:ver,GoldenDBShardCandidateReview:mod('shard-candidate-review'),
   GoldenDBBusinessIntakeMapping:mod('business-intake-mapping'),instanceCoreTiers:[8,16,32,64,96,128,256],cnMemoryPerCoreGb:4,
   ensureTenantIdentities(){},numericInputError(){},getTenantDeploymentStrategy:()=> 'shared',
   tenantDeploymentStrategyLabels:{shared:'synthetic'},normalizeTenantName:x=>x,workloadNumber:Number,round:v=>v,
   tenantFieldTarget:()=>null,withInputTargets:(_,fn)=>fn(),
   parseDnGroupData:()=>null,parseDnGroupTps:()=>null,assertPlanningScale(){}};
 const specs=[{tenantId:'A',name:'缴费',type:'distributed',qps:24500,transactionTps:2300,dnLocalQps:30500,
   dnLocalTxnTps:4500,businessPlannedDataTb:4.1,businessDataBasis:'planned',businessOnlineLoadBasis:'planned',
   followReplicaRecommendation:true,...overrides}];
 if(specs[0].businessDataBasis==='current')delete specs[0].businessPlannedDataTb;
 ctx.inputs={specs,mode,shape:'distributed',environment:'production',dualSizing:true,cnCoreSafeQps:1250,cpuCores:8,
   singleCoreTps:250,cpuLimit:.5,cnSingleNodeTps:1000,dnSafeQps:10000,safeShardTps:1500,dnReferenceTps:1500,
   dnReferenceCores:16,dnReferenceMemoryGb:64,cnCalibrationWaterMode:"raw",growthPower:1,transactionGrowthPower:1,maxShardTb:2,forceEven:false,forceEvenShards:false,...settings};
 vm.runInNewContext(helper+review,ctx);
 ctx.inputs.siteCapacityFactors=ctx.getSiteCapacityFactors(mode,0.5);
 const data={...ctx.inputs,azCount:ctx.inputs.siteCapacityFactors.length,tenantPlans:ctx.buildBusinessTenantPlans(ctx.inputs)};
 return {ctx,data,row:data.tenantPlans[0]};
}

const lowered={cnPerAzManual:true,cnPerAz:2,minShardsManual:true,minShards:3};
const gaps=({ctx,data})=>Array.from(ctx.getTenantPlanningAudits(data)).filter(a=>a.error);
for(const [mode,cn,dn] of [['local2az',[3,3],16],['twoSiteThreeDc',[3,3,2],20],['threeSiteFiveDc',[3,3,2,2,2],20]]){
 const first=tenantPlan(mode);
 assert.deepEqual([...first.row.cnByAz],cn);
 assert.equal(first.row.shardCount,4);
 assert.equal(first.row.dnInstances,dn);
 assert.equal(gaps(first).length,0);
 const reduced=tenantPlan(mode,lowered),{ctx,data,row}=reduced;
 assert.deepEqual([...row.cnByAz],cn.map((n,i)=>i<2?2:1));
 assert.equal(row.dnInstances,dn*3/4);
 assert(row.cnBelowMinimum&&row.shardBelowMinimum);
 const errors=gaps(reduced);
 assert.deepEqual(errors.map(x=>x.kind),['CN 单 AZ 下限','DN Group 下限']);
 assert.match(errors[0].text,/2000.*2300 TPS/);
 assert.match(errors[0].text,/20000.*24500 QPS/);
 assert.match(errors[1].text,/3 个 Group.*QPS.*4 个/);
 assert.doesNotMatch(errors[1].text,/TPS/);
 assert.match(ctx.getTenantPlanningSummary(data),/阻断 2 项/);
 const html=ctx.renderTenantPlanningAudits(data);
 const forExcel=source.split('\n').filter(x=>x.includes('getTenantPlanningAudits(data).forEach(a=>')&&/summaryRows|riskRows/.test(x));
 assert.equal(forExcel.length,2);
 const projection=vm.runInNewContext('(data)=>{const summaryRows=[],riskRows=[];'+forExcel.join('\n')+'return {summaryRows,riskRows};}',ctx);
 const sheets=projection(data);
 const diagrams={topology:{classList:{toggle(){}}},serverTopology:{}};
 Object.assign(ctx,{$:id=>diagrams[id],getDeliverySitePlacement:()=>({}),
   renderPptNetworkPlan:()=>'<logical>',renderPptServerTopology:()=>'<physical>'});
 ctx.renderTopology(data);
 const pngNote=vm.runInNewContext('(latestDesignData)=>{const policyNote={};'+
   section(source,'policyNote.textContent=getTenantPlanningSummary(', 'policyNote.style.cssText')+
   'return policyNote.textContent;}',ctx);
 for(const issue of errors){
   assert(html.includes(issue.text));
   for(const el of Object.values(diagrams))assert(el.innerHTML.includes(issue.text));
   assert(pngNote(data).includes(issue.text));
   assert(sheets.summaryRows.some(r=>r[1]==='未通过'&&r[2]===issue.text));
   assert(sheets.riskRows.some(r=>r[1]==='高风险'&&r[3]===issue.text));
 }
 row.name='<示例租户>';
 ctx.renderTopology(data);
 assert(!diagrams.topology.innerHTML.includes('<示例租户>'));
 assert(diagrams.topology.innerHTML.includes('&lt;示例租户&gt;'));
 const restored=tenantPlan(mode,{...lowered,cnPerAzManual:false,minShardsManual:false});
 assert.equal(gaps(restored).length,0);
 ctx.renderTopology(restored.data);
 assert.equal(diagrams.topology.innerHTML,'<logical>');
 assert.equal(diagrams.serverTopology.innerHTML,'<physical>');
 assert.doesNotMatch(pngNote(restored.data),/CN 单 AZ 下限|DN Group 下限/);
 assert.deepEqual([...restored.row.cnByAz],cn);
 assert.equal(restored.row.dnInstances,dn);
 assert.doesNotMatch(ctx.renderTenantPlanningAudits(restored.data),/CN 单 AZ 下限|DN Group 下限/);
 assert.equal(projection(restored.data).riskRows.filter(r=>r[1]==='高风险').length,0);
 console.log('PASS T10 '+mode+' per-AZ count, manual reduction, both Excel tables and recovery');
}
const qpsOnly=tenantPlan('local2az',{...lowered,transactionTps:1500});
assert.match(gaps(qpsOnly)[0].text,/QPS/);
assert.doesNotMatch(gaps(qpsOnly)[0].text,/TPS/);
const capacityOnly=tenantPlan('local2az',{minShardsManual:true,minShards:2,dnLocalQps:10000,dnLocalTxnTps:1500});
assert.match(gaps(capacityOnly)[0].text,/容量.*3 个/);
assert.doesNotMatch(gaps(capacityOnly)[0].text,/TPS|QPS/);
const onlyTps=tenantPlan('local2az',{minShardsManual:true,minShards:3,dnLocalQps:10000,dnLocalTxnTps:4501});
assert.match(gaps(onlyTps)[0].text,/TPS.*4 个/);
assert.doesNotMatch(gaps(onlyTps)[0].text,/QPS/);
const skew=tenantPlan('local2az');
Object.assign(skew.row,{shardBelowMinimum:true,dnPerShardTb:2.2});
assert.match(gaps(skew)[0].text,/单组容量 2.2 TB 超过 2 TB/);
assert.doesNotMatch(gaps(skew)[0].text,/TPS|QPS|至少需要/);
const local=tenantPlan('local2az',{...lowered,cnPerAzManual:false});
local.row.dnLocalWorkload={};
local.row.shardByCapacity=4;
local.ctx.GoldenDBDnLocalWorkload={summary:()=>''};
assert.match(gaps(local)[0].text,/本地吞吐未评估/);
assert.doesNotMatch(gaps(local)[0].text,/TPS|QPS/);
const split=tenantPlan('local2az');
Object.assign(split.row,{cnBelowMinimum:true,cnWorkloads:[
 {label:'联机',count:2,capacity:3000,target:2300,unit:'TPS'},
 {label:'跑批',count:1,capacity:4000,target:5000,unit:'业务单位/秒'}]});
assert.match(gaps(split)[0].text,/跑批 CN 1.*4000.*5000 业务单位\/秒/);
assert.doesNotMatch(gaps(split)[0].text,/联机|TPS/);
split.data.reverse=true;
assert.equal(gaps(split).length,0);
console.log('PASS T10 isolated QPS, TPS, storage, batch work units, reverse mode');

// The server default must not replace a tenant's manual 8-core CN in either dimension.
const settings={cpuCores:64,cnSingleNodeTps:2240,singleCoreTps:50,cpuLimit:.7,cnCoreSafeQps:1050};
const spec={cnSizingMode:'manual',cnCores:8,cnMemoryGb:32,cnFailurePolicy:'required',transactionTps:1200,qps:46000};
const automatic=tenantPlan('local2az',spec,settings);
assert.deepEqual([automatic.row.cnRaw,automatic.row.recommendedCnPerAz,automatic.row.cnPerAz],[6,7,7]);
assert.equal(gaps(automatic).length,0);
const fixed={...spec,cnPerAzManual:true,cnPerAz:6};
for(const mode of ['local2az','twoSiteThreeDc','threeSiteFiveDc']){
 const result=tenantPlan(mode,fixed,settings);
 assert.equal(result.row.cnBelowMinimum,false);
 assert.deepEqual(Array.from(result.row.cnByAz.slice(0,2)),[6,6]);
 assert.deepEqual(gaps(result).map(a=>a.kind),['CN N+1 实例余量']);
 assert.match(gaps(result)[0].text,/42000.*46000 QPS/);
 assert.doesNotMatch(gaps(result)[0].text,/TPS/);
 assert(result.row.workloadIssues.some(s=>s.includes('N+1')&&s.includes('46000 QPS')));
}
for(const [transactionTps,qps,units] of [[1400,42000,[]],[1401,42000,['TPS']],[1400,42001,['QPS']],[1401,42001,['TPS','QPS']]]){
 const result=tenantPlan('local2az',{...fixed,transactionTps,qps},settings);
 const text=gaps(result).map(a=>a.text).join('');
 assert.equal(gaps(result).length,units.length?1:0);
 for(const unit of ['TPS','QPS'])assert.equal(text.includes(unit),units.includes(unit));
}
for(const cnFailurePolicy of ['normal','audit']){
 assert.equal(gaps(tenantPlan('local2az',{...fixed,cnFailurePolicy},settings)).length,0);
}
assert.equal(gaps(tenantPlan('local2az',fixed,{...settings,environment:'poc'})).length,0);
assert.deepEqual(gaps(tenantPlan('local2az',{...fixed,cnPerAz:5},settings)).map(a=>a.kind),['CN 单 AZ 下限']);
const even=tenantPlan('local2az',spec,{...settings,forceEven:true});
assert.deepEqual([even.row.cnRaw,even.row.recommendedCnPerAz,even.row.cnPerAz],[6,8,8]);
const lowDn=tenantPlan('local2az',{...fixed,cnPerAz:7,dnLocalQps:34000,minShardsManual:true,minShards:3},settings);
assert.deepEqual(gaps(lowDn).map(a=>a.kind),['DN Group 下限']);
assert.match(gaps(lowDn)[0].text,/QPS.*4 个/);
console.log('PASS T10 manual CN reference, TPS/QPS N+1 boundaries, policies, rounding and DN Group');
