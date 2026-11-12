/* Conditional GTM fault operation capacity. No joint recovery or production approval. */
(function(root){
 'use strict';
 const windowApi=root.GoldenDBGtmFaultWindow||(typeof module==='object'&&module.exports?require('./gtm-fault-window.js'):null);
 const ledger=root.GoldenDBGtmWindowLedger||(typeof module==='object'&&module.exports?require('./gtm-window-ledger.js'):null);
 const math=root.GoldenDBGtmServiceScope||(typeof module==='object'&&module.exports?require('./gtm-service-scope.js'):null);
 const recovery=root.GoldenDBCnRecoveryAudit||(typeof module==='object'&&module.exports?require('./cn-recovery-audit.js'):null);
 const one=(xs,id,key='id')=>{const a=Array.isArray(xs)?xs.filter(x=>x?.[key]===id):[];return a.length===1?a[0]:null;};
 const num=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER;
 const sameSet=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(v=>b.includes(v));
 const from=v=>{try{return v&&/^\d{1,2048}$/.test(v.n)&&/^[1-9]\d{0,2047}$/.test(v.d)?{n:BigInt(v.n),d:BigInt(v.d)}:null;}catch{return null;}};
 function evaluate(raw,group,context,material,parent){
  const finish=(status,detail,rows=[],extra={})=>({status,detail,rows,matched:false,safeRate:null,canRecover:false,canDeploy:false,authenticated:false,appliedToSizing:false,...extra});
  const timeline=windowApi.evaluate(raw,group,context,material,parent);
  if(!timeline.timelineBound)return finish('未评估','故障角色与完整时间线未绑定，暂停故障操作能力核对。');
  if(!timeline.transactionConditionsMet)return finish('未评估','固定未决集合仍有未决或提交异常，先核对事务条件。');
  const input=ledger.evaluate(raw,group,{includeDemand:true}).demand,f=input.faultReview;
  const c=one(material.cnEnvelope.failover.cases,f.caseId),caseReport=one(parent.cnFailoverReport.cases,f.caseId);
  const services=c.jointServices.services.filter(s=>s?.type==='GTM'&&s.group===group.id),s=services[0];
  const r=one(material.capacityProfiles?.records,s?.profileId);
  const profileRows=(parent.rows??[]).filter(x=>x.category==='capacity-profile'&&x.label==='压测档案 / '+s?.profileId);
  const serviceRows=(caseReport.jointReport?.rows??[]).filter(x=>x.type==='GTM'&&x.group===group.id);
  if(!r||profileRows.length!==1||!num(profileRows[0].safeRate)||profileRows[0].safeRate<=0||serviceRows.length!==1||serviceRows[0].matched!==true){
   return finish('故障档案未评估','所选故障档案、显式范围/背景声明或联合GTM必要条件未齐备。'+(serviceRows[0]?.detail??'不借用正常/旧标量能力。'));
  }
  const g=r.measurement?.gtmFault,q=s.constraints;
  if(!g||!s.gtmScope||math.validate(s.gtmScope,context,group.id).issues.length||!math.same(s.gtmScope,g.scope))return finish('故障范围未匹配','需要同组全部租户、数据模型和活跃GTID状态的显式故障范围。');
  if(r.component!=='gtm'||r.scope!=='single-instance'||r.scenario!==c.scenario||r.rate?.unit!=='gtm-op/s'
    ||r.measurement.instanceId!==f.service.instanceId||!sameSet(r.measurement.unavailableHostIds,c.unavailableHostIds)
    ||r.measurement.run?.id!==f.run.id||Date.parse(r.measurement.run.start)!==Date.parse(f.run.start)||Date.parse(r.measurement.run.end)!==Date.parse(f.run.end)
    ||g.serviceRole!==f.service.role||g.roleStable!==true){
   return finish('故障角色或运行不匹配','只接受该次失效集合、实际服务实例及原主/提升角色的同次完整故障记录。');
  }
  if(g.operationModelId!==input.operationModelId||r.workload.sqlModelId!==input.operationModelId
    ||!Array.isArray(g.operations)||g.operations.length!==input.operations.length
    ||input.operations.some(op=>g.operations.filter(m=>m?.id===op.id&&m.definition===op.definition&&num(m.rate)).length!==1)){
   return finish('故障操作模型未匹配','操作模型ID、全部操作种类和计数定义须与当前组逐项一致。');
  }
  if(r.workload.dataValue!==q.dataValue||r.workload.dataUnit!==q.dataUnit||r.workload.concurrency!==q.concurrency
    ||r.observed.p99Ms>q.maxP99Ms||r.observed.errorRatio>q.maxErrorRatio||r.workload.durationSeconds<(Date.parse(f.run.end)-Date.parse(f.run.start))/1000){
   return finish('故障适用条件未满足','故障数据/并发、延迟/错误率或完整测量时长不满足当前目标。');
  }
  const count=timeline.totals.bucketCount,mean=values=>{const total=math.sum(values);return total?{n:total.n,d:total.d*BigInt(count)}:null;};
  const rows=[];
  for(const flow of f.streams){
   const src=one(c.jointServices.sources,flow.streamId,'streamId'),maps=s.contributions.filter(x=>x?.streamId===flow.streamId);
   if(!src||maps.length!==1||!num(src.rate)||!num(maps[0].workPerSource))return finish('逐流映射待补','每条绑定流须有唯一同口径联合源速率及GTM工作系数。');
   const observed=mean(flow.values.flatMap(v=>v.rates)),expected=math.mul(math.exact(src.rate),math.exact(maps[0].workPerSource));
   if(!observed||math.cmp(observed,expected)!==0n)return finish('逐流操作量不守恒','流 '+flow.streamId+' 的完整窗口平均操作率与源成功率×工作系数不相等；不能在租户/联机跑批流之间挪用操作量。');
   rows.push([flow.tenantId+' / '+flow.workload,'目标窗口均值一致',recovery.number(observed)+' gtm-op/s；源 '+src.rate+' '+src.unit+' × '+maps[0].workPerSource]);
  }
  const background=f.background.state==='none'?math.exact(0):mean(f.background.values.flatMap(v=>v.rates));
  if(!background||!num(s.gtmBackground?.rate)||math.cmp(background,math.exact(s.gtmBackground.rate))!==0n)return finish('背景操作量不守恒','背景流完整窗口均值须等于显式背景率；未知不能填0，也不能并入其他租户。');
  const streams=[...f.streams,...(f.background.state==='recorded'?[f.background]:[])];
  const actualMean=mean(streams.flatMap(flow=>flow.values.flatMap(v=>v.rates))),scalar=from(serviceRows[0].targetRateExact);
  if(!actualMean||!scalar||math.cmp(actualMean,scalar)!==0n)return finish('联合标量未对齐','全组窗口平均操作量须等于联合服务复合目标（含背景），避免漏计和重复计数。');
  const measured=math.sum(g.operations.map(op=>op.rate));
  const safe=r.rate.basis==='raw'?math.mul(math.exact(r.rate.value),math.exact(r.rate.factor)):math.exact(r.rate.value);
  if(!measured||measured.n<=0n||!safe||math.cmp(measured,safe)<0n||r.rate.basis==='raw'&&math.cmp(measured,math.exact(r.rate.value))!==0n)return finish('故障档案总量需修正','分操作实测合计与raw/safe口径不一致。');
  let peak=math.exact(0);
  for(let i=0;i<count;i++){
   const bucket=math.sum(streams.flatMap(flow=>input.operations.map(op=>flow.values.find(v=>v.operationId===op.id).rates[i])));
   for(const op of input.operations){
    const part=math.sum(streams.map(flow=>flow.values.find(v=>v.operationId===op.id).rates[i]));
    if(bucket.n>0n&&math.cmp(math.mul(part,measured),math.mul(bucket,math.exact(g.operations.find(m=>m.id===op.id).rate)))!==0n)return finish('故障操作混合未匹配','第 '+(i+1)+' 个非零桶的操作比例不适用于所选故障压测，即使总量较低也须重新标定。');
   }
   if(math.cmp(bucket,peak)>0n)peak=bucket;
  }
  if(peak.n===0n)return finish('零操作量待核验','全窗零值不能证明故障业务承载。');
  const enough=math.cmp(safe,peak)>=0n,value=recovery.number(safe);
  rows.unshift(['故障能力档案',r.id,c.scenario+'；'+g.serviceRole+'；'+f.run.id+'；当前实例 '+f.service.instanceId],
   ['故障GTM范围','声明匹配',s.gtmScope.tenantIds.join('、')+'；数据模型 '+s.gtmScope.dataset.modelId+'；活跃GTID '+s.gtmScope.state.activeGtids+'，模型 '+s.gtmScope.state.modelId]);
  rows.push(['背景操作','目标窗口均值一致',recovery.number(background)+' gtm-op/s；出处 '+s.gtmBackground.source],
   ['故障容量必要条件',enough?'满足，待独立核验':'不足','全组同窗目标峰值 '+timeline.totals.rate+' gtm-op/s；声明安全能力 '+value+' gtm-op/s；'+(r.rate.basis==='raw'?'raw × '+r.rate.factor+'，折减一次':'safe，不再折减')],
   ['完整故障恢复','未评估','GTM操作必要条件不替代跑批完成、DN/CN共同资源、逐GTID一致性、原始证据及RPO/RTO验证。']);
  return finish(enough?'故障操作容量必要条件满足，待核验':'故障操作容量必要条件不足',
   '仅当前配置、失效集合、角色、完整成员和同一操作混合下的声明核对；状态/来源及真实故障恢复仍待独立验证。',rows,
   {matched:enough,safeRate:value,profileId:r.id,targetRate:timeline.totals.rate,scalarRate:recovery.number(actualMean)});
 }
 const api={evaluate};root.GoldenDBGtmFaultCapacity=api;
 if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
