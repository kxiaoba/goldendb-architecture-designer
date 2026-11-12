/* Reconciled fixed business-write GTID cohorts. Checks declarations, never authenticates outcomes. */
(function(root){
 'use strict';
 const scopes=root.GoldenDBGtmServiceScope||(typeof module==='object'&&module.exports?require('./gtm-service-scope.js'):null);
 const SCHEMA='goldendb-joint-recovery-v1';
 const object=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
 const text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=2048&&!/[\x00-\x1f\x7f]/.test(v);
 const token=v=>text(v)&&v.length<=160;
 const list=v=>Array.isArray(v)&&Object.keys(v).length===v.length;
 const ids=v=>list(v)&&v.every(token)&&new Set(v).size===v.length;
 const sameSet=(a,b)=>{if(!ids(a)||!ids(b)||a.length!==b.length)return false;const values=new Set(b);return a.every(x=>values.has(x));};
 const one=(xs,key,id)=>{const a=Array.isArray(xs)?xs.filter(x=>x?.[key]===id):[];return a.length===1?a[0]:null;};
 const instant=v=>{if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v))return NaN;const n=Date.parse(v);return Number.isFinite(n)&&new Date(n).toISOString()===(v.length===20?v.slice(0,-1)+'.000Z':v)?n:NaN;};
 const runEqual=(a,b)=>a?.id===b?.id&&Number.isFinite(instant(a?.start))&&instant(a.start)===instant(b?.start)&&Number.isFinite(instant(a?.end))&&instant(a.end)===instant(b?.end);
 function template(context,material){
  const m=JSON.parse(JSON.stringify(material));
  for(const c of m.cnEnvelope?.failover?.cases??[]){
   c.jointRecovery={schema:SCHEMA,caseId:c.id,basis:'observed-reconciled-business-gtids',run:c.jointServices?.run?{...c.jointServices.run}:{id:null,start:null,end:null},evidenceIds:[],gtmCohorts:(Array.isArray(c.jointServices?.services)?c.jointServices.services:[]).filter(s=>s.type==='GTM').map(s=>({
    groupId:s.group,instanceId:s.instanceId,cohortId:s.transactionState?.cohortId??null,observedAt:null,
    gtmSource:null,dnSource:null,appSource:null,evidenceIds:[],beforeGtids:null,committedGtids:null,rolledBackGtids:null,unresolvedGtids:null,transactions:null,
    externalEffects:{mode:'unknown',source:null,outcomes:null}
   }))};
  }
  return m;
 }
 function withdraw(report,reason){if(!report)return;report.declarationsMatched=false;report.coveredGtids=null;report.status='未评估（'+reason+'）';for(const row of report.rows??[]){row.matched=false;row.status=report.status;}}
 function audit(c,context,material){
  const issues=[],rows=[],report={status:'未评估',issues,rows,declarationsMatched:false,coveredGtids:null,authenticated:false,canRecover:false,canDeploy:false,
   detail:'仅固定业务写GTID集合的逐项最终对账声明；原始证据正文/签名、隔离级别与跨事务序列一致性未认证。'};
  const note=(severity,code,message)=>issues.push({severity,code,path:'case '+(token(c?.id)?c.id:'?')+' / jointRecovery',message});
  const finish=()=>{if(issues.some(i=>i.severity==='error'))withdraw(report,'事务对账资料错误');else if(rows.length&&rows.every(r=>r.matched)&&!issues.length){report.declarationsMatched=true;report.coveredGtids=rows.reduce((n,r)=>n+r.count,0);report.status='逐GTID最终结果声明一致，原始证据未认证';}return report;};
  const input=c?.jointRecovery;
  if(input==null){note('unknown','tx-ledger-missing','缺少固定业务GTID逐项对账：计数相等不能证明事务身份和结果相同');return finish();}
  if(!object(input,['schema','caseId','basis','run','evidenceIds','gtmCohorts'])||input.schema!==SCHEMA||input.caseId!==c.id||input.basis!=='observed-reconciled-business-gtids'){
   note('error','tx-ledger-schema','使用当前情景业务写GTID对账模板，不接受目标量或自报通过/恢复');return finish();
  }
  if(!object(input.run,['id','start','end'])||!token(input.run.id)||!runEqual(input.run,c.jointServices?.run)||instant(input.run.end)<=instant(input.run.start)){note('error','tx-ledger-run','事务对账须绑定同次联合故障运行ID及完整UTC起止');return finish();}
  const evidence=material?.evidence??[];
  const proof=(values,categories,common)=>ids(values)&&values.length>0&&values.every(id=>one(evidence,'id',id)?.result==='pass')
    &&categories.every(category=>values.some(id=>one(evidence,'id',id)?.category===category&&(!common||common.includes(id))));
  if(!proof(input.evidenceIds,['capacity','ha'],c.jointServices?.evidenceIds))note('unknown','tx-ledger-proof','引用与联合运行共同的capacity及HA证据；缺项或未知不得当作完成');
  const groups=[...new Set((Array.isArray(context?.components)?context.components:[]).filter(x=>x?.type==='GTM').map(x=>x.group))];
  if(!groups.length||!groups.every(token)){note('unknown','tx-ledger-context','缺少明确GTM组身份目录');return finish();}
  if(!list(input.gtmCohorts)||input.gtmCohorts.length>100||!sameSet(input.gtmCohorts.map(g=>g?.groupId),groups)){
   note('error','tx-ledger-coverage','逐GTID账本须恰好覆盖当前情景全部GTM组，不遗漏、重复；100组为工具交互预算');return finish();
  }
  const budget=input.gtmCohorts.reduce((n,g)=>n+(list(g?.beforeGtids)?g.beforeGtids.length:0),0);
  if(budget>5000){note('unknown','tx-ledger-budget','超过5000个按组GTID条目的工具交互预算；保留完整集合并使用独立离线审计，不拆小同一集合拼接通过');return finish();}
  const headerReady=issues.length===0;
  const dnTenantGroups=new Set((context.components??[]).filter(x=>x.type==='DN').map(x=>JSON.stringify([x.tenantId,x.group])));
  for(const g of input.gtmCohorts){
   const start=issues.length,label=g?.groupId??'?';
   if(!object(g,['groupId','instanceId','cohortId','observedAt','gtmSource','dnSource','appSource','evidenceIds','beforeGtids','committedGtids','rolledBackGtids','unresolvedGtids','transactions','externalEffects'])){note('error','tx-ledger-group','GTM对账项含未知字段或类型错误');continue;}
   const service=one((Array.isArray(c.jointServices?.services)?c.jointServices.services:[]).filter(s=>s?.type==='GTM'),'group',g.groupId),state=service?.transactionState,component=one(context.components,'id',g.instanceId);
   const tenants=scopes?.groupTenants(context,g.groupId);
   if(!service||!component||component.type!=='GTM'||component.group!==g.groupId||component.id!==service.instanceId||c.unavailableHostIds?.includes(component.hostId)
     ||!token(g.cohortId)||g.cohortId!==state?.cohortId||!Number.isFinite(instant(g.observedAt))||instant(g.observedAt)!==instant(state?.observedAt)
     ||instant(g.observedAt)<instant(input.run.start)||instant(g.observedAt)>instant(input.run.end))note('error','tx-ledger-identity','组 '+label+' 的服务实例、固定集合或观察时刻与当前联合服务不符');
   if(!tenants?.length)note('unknown','tx-ledger-members','缺少当前显式GTM成员，不能推断事务所属租户');
   if(![g.gtmSource,g.dnSource,g.appSource].every(text))note('unknown','tx-ledger-source','逐项记录GTM、参与DN及应用最终对账的原始出处');
   if(!proof(g.evidenceIds,['ha'],state?.evidenceIds)||!Array.isArray(input.evidenceIds)||!g.evidenceIds?.every(id=>input.evidenceIds.includes(id)))note('unknown','tx-ledger-group-proof','各组对账需引用固定集合共同HA证据并属于本次总证据范围');
   const sets=['beforeGtids','committedGtids','rolledBackGtids','unresolvedGtids'];
   if(!sets.every(k=>ids(g[k]))){note('error','tx-ledger-ids','GTID须为无重复的字符串清单，不用数值转换，避免精度损失');rows.push({groupId:label,matched:false,count:null,status:'GTID清单需修正'});continue;}
   const terminal=[...g.committedGtids,...g.rolledBackGtids,...g.unresolvedGtids];
   if(!sameSet(g.beforeGtids,terminal))note('error','tx-ledger-partition','提交、回滚和未决集合须互斥且恰好等于故障前固定集合，不能用其他GTID补数量');
   if(g.beforeGtids.length!==state?.before||g.committedGtids.length!==state?.resolvedCommit||g.rolledBackGtids.length!==state?.resolvedRollback||g.unresolvedGtids.length!==state?.after)note('error','tx-ledger-counts','逐GTID清单数量与同一固定集合的计数账本不符');
   if(g.unresolvedGtids.length||state?.duplicateCommitCount!==0||state?.missingCommitCount!==0)note('unknown','tx-ledger-open','仍有未决、重复或缺失提交，不能认定最终结果齐备');
   if(!list(g.transactions)||!sameSet(g.transactions.map(t=>t?.gtid),g.beforeGtids)){note('error','tx-ledger-transactions','逐事务记录须恰好覆盖固定集合每个GTID');rows.push({groupId:label,matched:false,count:g.beforeGtids.length,status:'逐事务记录需修正'});continue;}
   const participantBudget=g.transactions.reduce((n,t)=>n+(list(t?.participantGroupIds)?t.participantGroupIds.length:0),0);
   if(participantBudget>20000){note('unknown','tx-ledger-participant-budget','本组参与关系超过20000项工具预算，不输出部分通过');rows.push({groupId:label,matched:false,count:g.beforeGtids.length,status:'参与关系工具预算不足'});continue;}
   const committed=new Set(g.committedGtids),rolledBack=new Set(g.rolledBackGtids);
   let participants=0;
   for(const tx of g.transactions){
    if(!object(tx,['gtid','tenantId','participantGroupIds','dnResults','appResult'])||!tenants?.includes(tx.tenantId)||!ids(tx.participantGroupIds)||!tx.participantGroupIds.length
      ||tx.participantGroupIds.some(id=>!dnTenantGroups.has(JSON.stringify([tx.tenantId,id])))){note('error','tx-ledger-participants','GTID '+tx?.gtid+' 须明确绑定租户和实际参与DN组，不能跨租户借用或推断所有分片');continue;}
    participants+=tx.participantGroupIds.length;
    const expected=committed.has(tx.gtid)?'committed':rolledBack.has(tx.gtid)?'rolled-back':'unknown';
    if(!list(tx.dnResults)||!sameSet(tx.dnResults.map(d=>d?.groupId),tx.participantGroupIds))note('error','tx-ledger-dn-coverage','参与DN最终结果须逐一完整覆盖所列实际参与组');
    else for(const d of tx.dnResults){if(!object(d,['groupId','result'])||!['committed','rolled-back','unknown'].includes(d.result))note('error','tx-ledger-dn-result','DN结果只接受committed/rolled-back/unknown');else if(d.result==='unknown'||expected==='unknown')note('unknown','tx-ledger-dn-unknown','DN或GTM结果仍未知，不能把超时当回滚');else if(d.result!==expected)note('error','tx-ledger-dn-conflict','参与DN与GTM的最终结果冲突');}
    if(!['committed','rolled-back','unknown'].includes(tx.appResult))note('error','tx-ledger-app-result','应用最终对账结果只接受committed/rolled-back/unknown');else if(tx.appResult==='unknown'||expected==='unknown')note('unknown','tx-ledger-app-unknown','应用结果待查询/幂等对账，未知不等于失败');else if(tx.appResult!==expected)note('error','tx-ledger-app-conflict','应用对账结果与固定GTID最终结果冲突');
   }
   if(participants>20000)note('unknown','tx-ledger-participant-budget','本组参与关系超过20000项工具预算，不输出部分通过');
   const ext=g.externalEffects;
   if(!object(ext,['mode','source','outcomes'])||!['none','recorded','unknown'].includes(ext.mode)||!text(ext.source))note('unknown','tx-ledger-external','明确外部副作用适用性和原始对账出处；未知不当作无副作用');
   else if(ext.mode==='unknown')note('unknown','tx-ledger-external-unknown','外部副作用是否适用尚未确认');
   else if(ext.mode==='none'){if(!list(ext.outcomes)||ext.outcomes.length)note('error','tx-ledger-external-none','声明无外部副作用时outcomes为空清单，并说明范围依据');}
   else if(!list(ext.outcomes)||!sameSet(ext.outcomes.map(x=>x?.gtid),g.beforeGtids))note('error','tx-ledger-external-coverage','外部副作用对账须逐项覆盖固定集合，不遗漏或重复');
   else for(const x of ext.outcomes){if(!object(x,['gtid','expected','actual'])||!['present','absent','not-applicable'].includes(x.expected)||!['present','absent','not-applicable','unknown'].includes(x.actual))note('error','tx-ledger-external-result','按项目业务语义填写外部效果期望和实际状态');else if(x.actual==='unknown')note('unknown','tx-ledger-external-unknown','外部效果尚未完成对账');else if(x.actual!==x.expected)note('error','tx-ledger-external-conflict','外部副作用与声明的业务期望不一致，检查补偿/重复执行');}
   const matched=headerReady&&issues.length===start;
   rows.push({groupId:label,instanceId:g.instanceId,cohortId:g.cohortId,count:g.beforeGtids.length,committed:g.committedGtids.length,rolledBack:g.rolledBackGtids.length,unresolved:g.unresolvedGtids.length,matched,status:matched?'逐GTID最终结果声明一致，待独立核验':'逐GTID结果未齐或冲突',detail:issues.slice(start).map(i=>i.message).join('；')||'GTID集合/实际参与DN/应用及外部效果声明对应；不认证原始日志真实性或跨事务序列。'});
  }
  return finish();
 }
 const api={SCHEMA,template,audit,withdraw};root.GoldenDBTransactionResultLedger=api;
 if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
