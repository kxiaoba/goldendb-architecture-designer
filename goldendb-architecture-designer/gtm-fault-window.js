/* Current-group fault timeline bridge. Never borrows normal capacity or certifies recovery. */
(function(root){
  'use strict';
  const ledger=root.GoldenDBGtmWindowLedger||(typeof module==='object'&&module.exports?require('./gtm-window-ledger.js'):null);
  const obj=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
  const text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=2048&&!/[\x00-\x1f\x7f]/.test(v);
  const list=v=>Array.isArray(v)&&Object.keys(v).length===v.length;
  const unique=v=>list(v)&&v.every(text)&&new Set(v).size===v.length;
  const set=(a,b)=>unique(a)&&unique(b)&&a.length===b.length&&a.every(v=>b.includes(v));
  const one=(xs,id)=>{const a=Array.isArray(xs)?xs.filter(v=>v?.id===id):[];return a.length===1?a[0]:null;};
  const key=v=>JSON.stringify([v?.tenantId,v?.workload]);
  const instant=v=>{if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v))return NaN;const t=Date.parse(v);return Number.isFinite(t)&&new Date(t).toISOString()===v.replace(/(?<!\.\d{3})Z$/,'.000Z')?t:NaN;};
  const sameRun=(a,b)=>a?.id===b?.id&&Number.isFinite(instant(a?.start))&&instant(a.start)===instant(b?.start)&&instant(a.end)===instant(b?.end);
  function template(group){return {caseId:null,run:{id:null,start:null,end:null},unavailableHostIds:null,seconds:null,
    faultAt:null,faultSource:null,beforeRole:{instanceId:null,at:null,source:null,evidenceIds:null,stableUntilFault:null},service:{instanceId:null,role:null,roleSource:null,roleStable:null,isolation:null},
    streams:group.streams.map(s=>({...s,streamId:null,source:null,activity:null,values:null})),
    background:{state:'unknown',source:null,values:null},cohortSource:null};}
  function evaluate(raw,group,context,material,parent){
    const finish=(status,detail,rows=[],extra={})=>({status,detail,rows,timelineBound:false,transactionConditionsMet:false,
      totals:null,safeRate:null,canRecover:false,canDeploy:false,authenticated:false,...extra});
    const normal=ledger.evaluate(raw,group,{includeDemand:true});
    if(!normal.totals||!normal.demand)return finish('未评估','正常账本的组身份和角色未齐备，先完成正常账本核对。');
    const source=normal.demand,f=source.faultReview;
    if(f==null)return finish('未评估','未填写当前组的故障衔接资料。');
    if(!obj(f,['caseId','run','unavailableHostIds','seconds','faultAt','faultSource','beforeRole','service','streams','background','cohortSource'])||!text(f.caseId)){
      return finish('资料待补','填写 faultReview.caseId 并使用当前故障衔接模板，不接受自报通过或恢复结果。');
    }
    if(material==null||!parent)return finish('未评估','先导入当前设计的故障路由与联合服务材料。');
    if(parent.errorCount!==0)return finish('未评估（上层阻断）','当前版本、库存、证据、结构或故障材料有红线，暂停输出故障衔接正向结果。');
    const c=one(material.cnEnvelope?.failover?.cases,f.caseId),caseReport=one(parent.cnFailoverReport?.cases,f.caseId);
    if(!c||!caseReport||caseReport.cnMatched!==true)return finish('未评估','未找到唯一且接收 CN 必要条件齐备的故障情景。');
    if(!['host-loss','site-loss'].includes(c.scenario)||!set(f.unavailableHostIds,c.unavailableHostIds)
      ||!f.unavailableHostIds.length||f.unavailableHostIds.some(id=>!context.hostIds?.includes(id))){
      return finish('资料不匹配','失效主机须与所选主机/中心故障情景完全一致，不把正常、城市或部分中心故障混用。');
    }
    if(!obj(f.run,['id','start','end'])||!sameRun(f.run,c.jointServices?.run)||!text(f.run.id)
      ||!Number.isFinite(instant(f.run.end))||instant(f.run.end)<=instant(f.run.start)){
      return finish('资料不匹配','故障运行 ID 与 UTC 起止须与联合服务窗口完全一致。');
    }
    const begin=instant(f.run.start),end=instant(f.run.end),fault=instant(f.faultAt);
    const normalEnd=instant(source.run.start)+normal.totals.bucketCount*source.run.seconds*1000;
    if(!text(f.faultSource)||!Number.isFinite(fault)||normalEnd>fault||fault>begin)return finish('时间线需修正','填写故障时刻出处；正常角色观察窗须先结束，再发生故障，随后开始当前服务窗口，不得拼接倒置记录。');
    const s=f.service;
    if(!obj(s,['instanceId','role','roleSource','roleStable','isolation'])||!group.instances.includes(s.instanceId)
      ||!['primary','promoted-primary'].includes(s.role)||!text(s.roleSource)||s.roleStable!==true){
      return finish('角色待补','明确当前组实际服务实例、原主或提升角色、出处及整个故障服务窗口内角色稳定。切换时拆分窗口。');
    }
    const before=one(context.components,source.run.serviceInstanceId),after=one(context.components,s.instanceId);
    const valid=x=>x?.type==='GTM'&&x.group===group.id&&group.instances.includes(x.id);
    const choices=(c.dependencyServices??[]).filter(x=>x?.type==='GTM'&&x.group===group.id);
    const services=(c.jointServices?.services??[]).filter(x=>x?.type==='GTM'&&x.group===group.id);
    if(!valid(before)||!valid(after)||f.unavailableHostIds.includes(after.hostId)||choices.length!==1||services.length!==1
      ||choices[0].instanceId!==s.instanceId||services[0].instanceId!==s.instanceId
      ||choices[0].role!=='gtm-serving'||services[0].role!=='gtm-serving'){
      return finish('角色不匹配','正常/故障实例须属于当前组，故障服务实例存活，并与依赖选择及联合服务唯一一致。');
    }
    const evidence=material.evidence??[];
    const proof=ids=>unique(ids)&&ids.length>0&&ids.every(id=>one(evidence,id)?.category==='ha'&&one(evidence,id)?.result==='pass');
    const prior=f.beforeRole;
    if(!obj(prior,['instanceId','at','source','evidenceIds','stableUntilFault'])||prior.instanceId!==before.id
      ||!text(prior.source)||prior.stableUntilFault!==true||!proof(prior.evidenceIds)
      ||!prior.evidenceIds.some(id=>c.evidenceIds?.includes(id)&&c.jointServices.evidenceIds?.includes(id))
      ||!Number.isFinite(instant(prior.at))||instant(prior.at)<normalEnd||instant(prior.at)>fault){
      return finish('故障前角色待核对','补充正常观察结束后、故障发生前的原主角色快照、出处与共同HA证据，并明确角色持续到故障边界；不能仅沿用较早正常窗的主实例。');
    }
    if(s.role==='primary'){
      if(s.instanceId!==before.id||f.unavailableHostIds.includes(before.hostId)||s.isolation!==null)return finish('角色不匹配','原主继续服务须为同一存活实例，isolation 为 null；不能把提升写成原主继续服务。');
    }else{
      const iso=s.isolation;
      if(s.instanceId===before.id||!f.unavailableHostIds.includes(before.hostId)||!obj(iso,['at','source','evidenceIds'])
        ||!text(iso.source)||!proof(iso.evidenceIds)||!iso.evidenceIds.some(id=>c.evidenceIds?.includes(id)&&c.jointServices.evidenceIds?.includes(id))||!Number.isFinite(instant(iso.at))||instant(iso.at)<fault||instant(iso.at)>begin){
        return finish('提升隔离待核对','提升须为不同存活实例，原主在声明失效集合；提供故障发生后、服务开始前的旧主隔离时刻、出处及 HA 证据。');
      }
    }
    const expected=group.streams.map(key);
    if(!list(f.streams)||f.streams.length!==expected.length||new Set(f.streams.map(key)).size!==expected.length
      ||f.streams.some(v=>!obj(v,['tenantId','workload','streamId','source','activity','values'])||!expected.includes(key(v)))){
      return finish('成员需修正','故障时间线须恰好覆盖当前组全部绑定租户的联机/跑批流，不遗漏、重复或跨组。');
    }
    for(const flow of f.streams){
      const pools=(context.cnPools??[]).filter(p=>p.tenantId===flow.tenantId&&p.workloadKey===flow.workload);
      const route=one(material.cnEnvelope?.failover?.streams,flow.streamId);
      if(!text(flow.streamId)||!route||!pools.length||flow.streamId!==JSON.stringify([flow.tenantId,flow.workload])
        ||!route.normalShares?.length||route.normalShares.some(x=>!pools.some(p=>p.id===x.poolId))
        ||(c.jointServices.sources??[]).filter(x=>x?.streamId===flow.streamId).length!==1){
        return finish('业务流不匹配','每条租户/联机跑批流须绑定既有故障路由的同一稳定流 ID 及当前池，并有唯一联合源流。');
      }
    }
    if(!Number.isInteger(f.seconds)||f.seconds<1||f.seconds>86400)return finish('时间桶待补','故障桶宽须为1–86400整数秒。');
    const transformed={...source,run:{id:f.run.id,start:new Date(begin).toISOString(),seconds:f.seconds,
      serviceInstanceId:s.instanceId,serviceRole:'primary',roleSource:s.roleSource,roleStable:true},
      streams:f.streams.map(({tenantId,workload,source,values})=>({tenantId,workload,source,values})),background:f.background,
      normalCapacity:null,faultReview:null};
    const demand=ledger.evaluate(JSON.stringify(transformed),group);
    if(!demand.totals)return finish('故障账本待修正',demand.detail);
    const count=demand.totals.bucketCount;
    if(count*f.seconds*1000!==end-begin)return finish('时间线需修正','故障桶须连续覆盖完整联合服务窗口，不能留空、截短或外推。');
    for(const flow of f.streams){
      if(!list(flow.activity)||flow.activity.length!==count||flow.activity.some(v=>!['running','paused','not-scheduled'].includes(v))
        ||flow.activity.some((state,i)=>state!=='running'&&flow.values.some(v=>v.rates[i]!==0))){
        return finish('活动时间线需修正','每个桶显式填写 running、paused 或 not-scheduled；暂停/未排期桶所有操作须为0，未知状态不能默认暂停。');
      }
    }
    const st=services[0].transactionState,counts=['before','resolvedCommit','resolvedRollback','after','duplicateCommitCount','missingCommitCount'];
    if(!text(f.cohortSource)||!obj(st,['cohortId','observedAt',...counts,'evidenceIds'])||!text(st.cohortId)||!proof(st.evidenceIds)
      ||!st.evidenceIds?.some(id=>c.evidenceIds?.includes(id)&&c.jointServices.evidenceIds?.includes(id))
      ||!Number.isFinite(instant(st.observedAt))||instant(st.observedAt)<begin||instant(st.observedAt)>end
      ||!counts.every(k=>Number.isSafeInteger(st[k])&&st[k]>=0))return finish('未决集合待补','引用联合服务的固定未决 GTID 集合、观察时刻、计数、HA证据及原始集合出处；不能混入故障后新事务。');
    if(BigInt(st.before)!==BigInt(st.resolvedCommit)+BigInt(st.resolvedRollback)+BigInt(st.after))return finish('未决集合需修正','固定集合须满足 before=提交+回滚+after。');
    const closed=st.after===0&&st.duplicateCommitCount===0&&st.missingCommitCount===0;
    const rows=[
      ['故障情景',c.id,c.scenario+'；失效主机 '+f.unavailableHostIds.join('、')],
      ['故障角色',s.role,before.id+' → '+s.instanceId+'；故障前观察 '+prior.at+' '+prior.source+'；角色来源 '+s.roleSource+(s.isolation?'；隔离 '+s.isolation.at+' '+s.isolation.source:'；原主继续服务')],
      ['故障时间线',f.run.id,'故障 '+f.faultAt+'，出处 '+f.faultSource+'；服务窗 '+f.run.start+' 至 '+f.run.end+'；'+count+' 桶 × '+f.seconds+' 秒；该时间差不是端到端 RTO'],
      ...f.streams.map(flow=>[flow.tenantId+' / '+flow.workload,'逐桶活动',flow.activity.join(' / ')+'；源 '+flow.streamId+'；出处 '+flow.source]),
      ['故障组操作量','同窗峰值',demand.totals.rate+' gtm-op/s；峰值桶 '+demand.totals.at+'；含已声明背景流'],
      ['固定未决集合',closed?'计数条件满足，待核验':'仍有未决或提交异常',st.cohortId+'；'+st.before+' = '+st.resolvedCommit+' 提交 + '+st.resolvedRollback+' 回滚 + '+st.after+' 未决；重复 '+st.duplicateCommitCount+'；缺失 '+st.missingCommitCount+'；出处 '+f.cohortSource],
      ['故障容量与恢复','未评估','此处不借用正常吞吐；故障分操作能力、共享组映射、共同资源、逐GTID一致性及恢复完成仍须独立核对。']
    ];
    return finish(closed?'故障时间线已衔接，容量与恢复待核验':'故障时间线已衔接，未决集合条件不足',
      '仅核对当前组与已有故障情景的身份、角色、成员、活动窗口及固定集合声明。暂停桶的零操作不能证明跑批按期完成。',rows,
      {timelineBound:true,transactionConditionsMet:closed,totals:demand.totals,caseId:c.id});
  }
  const api={template,evaluate};root.GoldenDBGtmFaultWindow=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
