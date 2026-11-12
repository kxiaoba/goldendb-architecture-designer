/* Conditional normal GTM capacity match. No sizing, failover or deployment approval. */
(function(root){
  'use strict';
  const ledger=root.GoldenDBGtmWindowLedger||(typeof module==='object'&&module.exports?require('./gtm-window-ledger.js'):null);
  const exactApi=root.GoldenDBCnRecoveryAudit||(typeof module==='object'&&module.exports?require('./cn-recovery-audit.js'):null);
  const joint=root.GoldenDBCnJointServices||(typeof module==='object'&&module.exports?require('./cn-joint-services.js'):null);
  const contract=root.GoldenDBProductionContract||(typeof module==='object'&&module.exports?require('./production-contract.js'):null);
  const object=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
  const text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=2048&&!/[\x00-\x1f\x7f]/.test(v);
  const finite=(v,zero=false)=>typeof v==='number'&&Number.isFinite(v)&&(zero?v>=0:v>0)&&v<=Number.MAX_SAFE_INTEGER;
  const mul=(a,b)=>({n:a.n*b.n,d:a.d*b.d});
  const compare=(a,b)=>a.n*b.d-b.n*a.d;
  const exact=v=>exactApi.exact(v);
  function sum(values){
    const r=joint.derive(values,values.map(()=>1));
    return r?.exact?{n:BigInt(r.exact.n),d:BigInt(r.exact.d)}:null;
  }
  function evaluate(raw,group,context,material,now,parentReport){
    const finish=(status,detail,rows=[],extra={})=>({status,detail,rows,matched:false,safeRate:null,
      canDeploy:false,authenticated:false,appliedToPlanner:false,...extra});
    const window=ledger.evaluate(raw,group,{includeDemand:true});
    if(!window.totals||!window.demand)return finish('未评估','同窗需求账本尚未齐备，暂停容量匹配。');
    const input=window.demand,selection=input.normalCapacity;
    if(selection==null)return finish('未评估','未选择当前生产材料中的 GTM 正常压测记录。');
    if(!object(selection,['profileId','requirements'])||!text(selection.profileId))return finish('资料待补','填写 normalCapacity.profileId，明确选择一条记录；不自动挑选最高吞吐。');
    const q=selection.requirements;
    if(!object(q,['dataValue','dataUnit','concurrency','maxP99Ms','maxErrorRatio','minDurationSeconds','source'])
      ||!finite(q.dataValue,true)||!['TB','TiB'].includes(q.dataUnit)||!Number.isSafeInteger(q.concurrency)||q.concurrency<1
      ||!finite(q.maxP99Ms)||!finite(q.maxErrorRatio,true)||q.maxErrorRatio>1||!finite(q.minDurationSeconds)||!text(q.source)){
      return finish('资料待补','填写需求数据口径、并发、P99/错误率/最短时长及出处；数据口径须与压测完全一致，不把业务表容量自动当 GTM 状态规模。');
    }
    if(material==null)return finish('未评估','先导入当前设计绑定的生产材料及能力档案。');
    const parent=parentReport??contract.evaluate(material,context,now);
    if(parent.errorCount!==0)return finish('未评估（上层阻断）','当前结构、版本、库存或证据有红线，暂停提供可用 GTM 能力。');
    const records=material.capacityProfiles?.records;
    const matches=Array.isArray(records)?records.filter(r=>r?.id===selection.profileId):[];
    const usable=(parent.rows??[]).filter(r=>r.category==='capacity-profile'&&r.label==='压测档案 / '+selection.profileId);
    if(matches.length!==1||usable.length!==1||!finite(usable[0].safeRate)){
      return finish('未评估','所选记录不存在、不唯一或档案/版本支持声明不完整，请先修正生产材料中的档案。');
    }
    const r=matches[0],g=r.measurement?.gtm;
    if(r.component!=='gtm'||r.scope!=='single-instance'||r.scenario!=='normal'||r.rate?.unit!=='gtm-op/s'
      ||r.measurement?.instanceId!==input.run.serviceInstanceId||r.measurement.unavailableHostIds?.length!==0){
      return finish('资料不匹配','只匹配当前组指定主服务实例的正常单实例 gtm-op/s；不套用备机、其他实例、故障或整组吞吐。');
    }
    if(!g||g.serviceRole!=='primary'||g.roleStable!==true||!text(g.roleSource)||!text(g.countSource)||!r.measurement.run
      ||g.operationModelId!==input.operationModelId||r.workload?.sqlModelId!==input.operationModelId){
      return finish('未评估','档案缺少同一操作模型、稳定主角色或完整运行窗口，不能只按总操作量套用。');
    }
    if(!Array.isArray(g.operations)||g.operations.length!==input.operations.length
      ||input.operations.some(op=>g.operations.filter(m=>m?.id===op.id&&m.definition===op.definition&&finite(m.rate,true)).length!==1)){
      return finish('资料不匹配','压测操作种类及计数定义必须与需求账本逐项一致。');
    }
    if(r.workload.dataValue!==q.dataValue||r.workload.dataUnit!==q.dataUnit||r.workload.concurrency!==q.concurrency){
      return finish('适用性未评估','数据单位/规模及并发与声明目标不一致；不按规模或并发自动外推。');
    }
    if(r.observed.p99Ms>q.maxP99Ms||r.observed.errorRatio>q.maxErrorRatio||r.workload.durationSeconds<Math.max(q.minDurationSeconds,window.totals.bucketCount*input.run.seconds)){
      return finish('目标未满足','所选记录的实测 P99、错误率或持续时长未满足当前目标；测量时长须覆盖账本整窗及要求的最短时长。');
    }
    const measured=sum(g.operations.map(op=>op.rate));
    const rate=r.rate.basis==='raw'?mul(exact(r.rate.value),exact(r.rate.factor)):exact(r.rate.value);
    if(!measured||measured.n<=0n||!rate||compare(measured,rate)<0n
      ||r.rate.basis==='raw'&&compare(measured,exact(r.rate.value))!==0n){
      return finish('资料需修正','操作速率合计须对应该次实测吞吐；raw 必须相等，safe 不得高于实测合计。安全折减只应用一次。');
    }
    const streams=[...input.streams];
    if(input.background.state==='recorded')streams.push(input.background);
    let peak=exact(0),peakAt=null;
    for(let i=0;i<window.totals.bucketCount;i++){
      const values=input.operations.map(op=>sum(streams.map(s=>s.values.find(v=>v.operationId===op.id).rates[i])));
      const total=sum(streams.flatMap(s=>input.operations.map(op=>s.values.find(v=>v.operationId===op.id).rates[i])));
      if(!total||values.some(v=>!v))return finish('数值未评估','操作速率无法精确表示，暂停比较。');
      if(total.n>0n&&values.some((v,j)=>compare(mul(v,measured),mul(total,exact(g.operations.find(op=>op.id===input.operations[j].id).rate)))!==0n)){
        return finish('操作混合未匹配','第 '+(i+1)+' 个非零桶的操作比例与所选压测不同；总吞吐更高也不能证明此混合可承载。');
      }
      if(compare(total,peak)>0n){peak=total;peakAt=new Date(Date.parse(input.run.start)+i*input.run.seconds*1000).toISOString();}
    }
    if(peak.n===0n)return finish('零操作量待核验','全窗为零不能证明正常业务承载能力。');
    const enough=compare(rate,peak)>=0n,shown=exactApi.number(rate);
    const rows=[
      ['正常能力档案',r.id,'当前实例 '+r.measurement.instanceId+'；主角色 '+g.roleSource],
      ['压测运行',r.measurement.run.id,r.measurement.run.start+' 至 '+r.measurement.run.end+'；计数 '+g.countSource],
      ['适用条件','声明一致',q.dataValue+' '+q.dataUnit+'；并发 '+q.concurrency+'；目标出处 '+q.source],
      ['正常容量必要条件',enough?'满足，待独立核验':'不足',
        '同窗峰值 '+window.totals.rate+' gtm-op/s；声明安全能力 '+shown+' gtm-op/s；峰值桶 '+peakAt
        +'；'+(r.rate.basis==='raw'?'raw × '+r.rate.factor+'，折减一次':'safe，保持已含水位能力')]
    ];
    return finish(enough?'正常容量必要条件满足，待核验':'正常容量必要条件不足',
      '仅核对当前配置、主角色和相同逐桶操作比例下的声明。采样粒度以下突发、资源争用、事务一致性及故障恢复另需验证。',rows,
      {matched:enough,safeRate:shown,profileId:r.id});
  }
  const api={evaluate};root.GoldenDBGtmNormalCapacity=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
