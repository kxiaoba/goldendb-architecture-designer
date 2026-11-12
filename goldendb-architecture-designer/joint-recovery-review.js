/* Read-only conjunction of modeled recovery declarations. Never grants production recovery. */
(function(root){
 'use strict';
 const one=(xs,k,id)=>{const a=Array.isArray(xs)?xs.filter(x=>x?.[k]===id):[];return a.length===1?a[0]:null;};
 const unique=xs=>Array.isArray(xs)&&xs.every(x=>typeof x==='string'&&x.length>0)&&new Set(xs).size===xs.length;
 const sameSet=(a,b)=>unique(a)&&unique(b)&&a.length===b.length&&a.every(x=>b.includes(x));
 const serviceKey=s=>JSON.stringify([s?.type,s?.group]);
 const RESOURCES=[['replicaReport','其他幸存DN复制'],['networkReport','物理网卡计数'],['storageReport','整盘IO采集'],['networkMappingReport','共享网络路径'],['fieldCollectionReport','全部幸存GTM进程及采集范围'],['sharedLinkReport','共享链路容量'],['sharedQueueReport','共享队列'],['shortPeakReport','短时峰值'],['replicationBacklogReport','复制积压与清空']];
 function evaluate(context,material,parent,gtmReviews=[]){
  const result={cases:[],modeledDeclarationsComplete:false,authenticated:false,canRecover:false,canDeploy:false,
   detail:'仅当前情景的建模项联合核对。实际故障/活动时序与目标对齐、原始证据真实性、跨事务隔离及RPO/RTO仍须独立验收。'};
  const raw=material?.cnEnvelope?.failover?.cases;
  if(!Array.isArray(raw)||!raw.length)return result;
  const components=Array.isArray(context?.components)?context.components:[],pools=Array.isArray(context?.cnPools)?context.cnPools:[];
  const expectedServices=[...new Set(components.filter(c=>c.type==='DN'||c.type==='GTM').map(serviceKey))];
  const gtmGroups=[...new Set(components.filter(c=>c.type==='GTM').map(c=>c.group))];
  for(const c of raw){
   const r=one(parent?.cnFailoverReport?.cases,'id',c?.id),checks=[];
   const caseId=typeof c?.id==="string"&&c.id.trim()?c.id:"?";
   const blocked=!parent||parent.errorCount!==0||context?.structuralStatus!=="passed"||!c||typeof c!=="object"||Array.isArray(c)||caseId==="?"||!r;
   if (blocked) {
    const action=(parent?.issues??[]).filter(i=>i?.severity==="error"&&typeof i.message==="string").slice(0,3).map(i=>i.message).join("；")||"先修正当前结构、情景身份或上层证据";
    const row={label:"上层材料与结构",matched:false,status:"上层阻断",action};
    result.cases.push({caseId,scenario:typeof c?.scenario==="string"?c.scenario:null,status:"联合恢复核对被上层阻断",modeledDeclarationsComplete:false,checks:[row],pending:[row],canRecover:false,canDeploy:false,authenticated:false,detail:result.detail});
    continue;
   }
   const add=(label,pass,action,notApplicable=false)=>checks.push({label,matched:!blocked&&pass===true,status:blocked?'上层阻断':notApplicable?'不适用':pass===true?'声明条件齐备':'待补充或不满足',action:blocked?'先修正当前版本、结构、库存或证据错误':pass===true?(notApplicable?'当前情景没有此类接收池':'保持当前绑定，原始证据待独立核验'):action});
   const received=Array.isArray(c?.routes)?[...new Set(c.routes.map(x=>x?.toPoolId))]:[];
   const cnRows=(parent?.cnFailoverReport?.rows??[]).filter(x=>x.caseId===c?.id);
   const knownPools=received.length>0&&unique(received)&&received.every(id=>one(pools,'id',id)&&['online','batch'].includes(one(pools,'id',id).workloadKey));
   add('接收CN与工作量',knownPools&&r?.cnMatched===true&&sameSet(cnRows.map(x=>x.poolId),received)&&cnRows.every(x=>x.matched===true),'补齐所有实际接收CN池的故障档案、工作量、SLO和精确路由，不能只核对部分池');
   const serviceRows=r?.jointReport?.rows??[];
   add('全部DN/GTM联合服务',expectedServices.length>0&&gtmGroups.length>0&&components.some(x=>x.type==='DN')&&r?.jointReport?.jointMatched===true&&sameSet(serviceRows.map(serviceKey),expectedServices)&&serviceRows.every(x=>x.matched===true),'补齐每个DN/GTM组的实际角色、逐组数据、混合工作量和故障能力；缺数据不填平均值');
   const gtmComplete=gtmGroups.length>0&&gtmGroups.every(group=>{const reports=gtmReviews.filter(x=>x?.groupId===group&&x.caseId===c.id),service=one((c.jointServices?.services??[]).filter(x=>x.type==='GTM'),'group',group);return reports.length===1&&reports[0].report?.matched===true&&reports[0].report.profileId===service?.profileId;});
   add('全部GTM故障操作模型',gtmComplete,'逐组核对同一情景的故障操作能力；完整成员、状态、背景和逐流目标对账缺一不可');
   const online=knownPools?received.filter(id=>one(pools,'id',id).workloadKey==='online'):[];
   const onlineRows=r?.recoveryRows??[];
   add('联机积压实际清空',knownPools&&(online.length===0||sameSet(onlineRows.map(x=>x.poolId),online)&&onlineRows.every(x=>x.modelPassed===true&&x.observation?.observationMatched===true)),'补齐每个联机接收池的初始积压、预算、同次去重观测、端到端SLO和清空后保持期；理论B/(μ−λ)不代替实际观测',knownPools&&online.length===0);
   const batch=knownPools?received.filter(id=>one(pools,'id',id).workloadKey==='batch'):[];
   const batchRows=r?.batchReport?.rows??[];
   add('跑批全窗口完成',knownPools&&(batch.length===0||r?.batchReport?.observationsMatched===true&&sameSet(batchRows.map(x=>x.poolId),batch)&&batchRows.every(x=>x.matched===true)),'按原始去重工作量覆盖整个截止窗口，包含停顿和重试口径；短时吞吐或GTM暂停桶不证明批任务完成',knownPools&&batch.length===0);
   const resource=r?.resourceReport;
   add('幸存主机及服务DN资源',resource?.declarationsMatched===true,'补齐同次CPU、内存、IO、网络、服务DN复制/锁观测及阈值证据，不能仅凭TPS判断资源充足');
   for(const [key,label]of RESOURCES)add(label,resource?.[key]?.declarationsMatched===true,'补齐'+label+'的同次完整覆盖、采样/计数、明确范围和阈值；未知范围不能当作不适用');
   add('固定GTID逐项最终对账',r?.transactionReport?.declarationsMatched===true,'补齐全部GTM固定业务GTID集合、实际参与DN、应用最终结果与外部效果对账；计数相等或unknown均不能证明一致');
   const complete=checks.length>0&&checks.every(x=>x.matched);
   result.cases.push({caseId:c?.id??null,scenario:c?.scenario??null,status:blocked?'联合恢复核对被上层阻断':complete?'建模项声明齐备，真实恢复未认证':'联合恢复声明未齐',modeledDeclarationsComplete:complete,checks,
    pending:checks.filter(x=>!x.matched),canRecover:false,canDeploy:false,authenticated:false,
    detail:result.detail});
  }
  result.modeledDeclarationsComplete=result.cases.length>0&&result.cases.every(c=>c.modeledDeclarationsComplete);
  return result;
 }
 const api={evaluate,RESOURCES};root.GoldenDBJointRecoveryReview=api;
 if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
