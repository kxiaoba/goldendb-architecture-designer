/* Place only unassigned added instances, using a checked incremental snapshot. */
(function(root){
  'use strict';
  const SCHEMA='goldendb-incremental-placement-v1';
  const LIMITS=Object.freeze({pending:256,nodes:20000,checks:300000});
  const LABELS=Object.freeze({
    'invalid-input':'输入约束未通过','nothing-to-place':'没有新增实例待落位',
    'missing-evidence':'资料不足，试排未评估','budget-exhausted':'试排预算耗尽，结果未评估',
    'infeasible-within-input':'当前声明库存与约束内无解','declared-feasible':'已生成完整试排草稿'
  });
  const SAME_HOST={
    'site-quota':'站点配额或主站点不符','pool':'不在允许资源池',
    'cn-affinity':'同租户 CN 须跨主机','replica-affinity':'同组副本须跨主机',
    density:'单机组件上限','isolation':'专用组件隔离','cn-gtm-mix':'CN/GTM 禁止混布','tenant-isolation':'跨租户隔离',
    cpuCores:'CPU 联合预算不足',memoryGb:'内存联合预算不足',dataTb:'数据盘联合预算不足',
    'host-identity':'主机原生资产身份待补','host-density':'单机组件上限待补',
    'host-resources':'主机预算或已占用需求待补','instance-resources':'新增实例 CPU／内存／数据盘需求待补'
  };
  const text=v=>typeof v==='string'&&v.trim().length>0;
  const index=values=>new Map(values.map(v=>[v.id,v]));
  const order=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
  const newDemand=i=>root.GoldenDBBaseline.hasBudget(i.resourceDemand)&&i.resourceDemand.cpuCores>0&&i.resourceDemand.memoryGb>0;

  function solve(input,{maxNodes=LIMITS.nodes,maxChecks=LIMITS.checks}={}){
    const result={schema:SCHEMA,readOnly:true,exportStatus:'不可采购草稿',productionStatus:'未评估',canDeploy:false,
      basis:null,pending:0,assignments:[],candidate:null,checks:0,nodes:0,diagnostics:[],notes:[],
      limitation:'仅按录入的主机、站点、资源池和预算生成试排草稿。真实资产、版本、机柜、网络、共享容量和故障接管仍待独立核验。'};
    const finish=(status,detail)=>({...result,status,label:LABELS[status],detail});
    if(![maxNodes,maxChecks].every((n,i)=>Number.isSafeInteger(n)&&n>=0&&n<=[LIMITS.nodes,LIMITS.checks][i]))
      return finish('invalid-input','试排预算参数非法。');
    const {validate,hostProblems,hasBudget}=root.GoldenDBBaseline;
    const validateIncrement=root.GoldenDBIncremental.validate;
    const reviewed=validateIncrement(input);
    if(!reviewed.valid){
      result.diagnostics=reviewed.errors;
      const exhausted=reviewed.structuralStatus.includes('预算超限');
      return finish(exhausted?'budget-exhausted':'invalid-input',
        exhausted?'既有约束比较未完成。':'请先修正基线、相对锁定或目标约束。');
    }
    const c=input.candidate,added=new Set(input.additions.instances),newTenants=new Set(input.additions.tenants);
    const pending=c.instances.filter(i=>added.has(i.id)&&i.hostId===null).sort(order);
    result.pending=pending.length;
    result.basis={source:structuredClone(c.source),mapping:reviewed.mappingStatus,
      oldInstances:reviewed.lockedInstances.length,addedInstances:added.size,hosts:c.hosts.length,addedHosts:input.additions.hosts.length};
    if(!pending.length)return finish('nothing-to-place','已有落位可继续使用结构检查报告复核。');
    if(pending.length>LIMITS.pending)return finish('budget-exhausted','超过 256 个待落位实例的交互工具规模，建议分批导入。');

    const pinned=c.instances.filter(i=>i.hostId!==null),groups=index(c.groups),tenants=index(c.tenants);
    const byId=index(c.instances),hostIds=index(c.hosts),needs=new Map();
    const scoped=i=>i.component==='CN'?tenants.get(i.tenantId):groups.get(i.groupId);
    const groupKey=i=>(i.component==='CN'?'CN:':'GROUP:')+(i.groupId??i.tenantId);
    for(const i of c.instances.filter(x=>added.has(x.id))){
      const record=scoped(i);
      const isCn=i.component==='CN';
      const quota=isCn?record.cnRequiredBySite:record.requiredBySite;
      const pools=isCn?record.allowedCnPoolIds:record.allowedPoolIds;
      const primary=isCn?null:record.primarySiteId;
      if(quota===null||pools===null||!isCn&&(primary===null||record.replicaCount===null)){
        result.diagnostics.push({instanceId:i.id,code:'scope',message:'补齐允许池、逐站点配额、副本总数或主站点。'});
        continue;
      }
      if(!newDemand(i)&&i.hostId!==null)result.diagnostics.push({instanceId:i.id,code:'instance-resources',message:SAME_HOST['instance-resources']});
      if(!needs.has(groupKey(i)))needs.set(groupKey(i),{quota:new Map(Object.entries(quota)),allowed:new Set(pools),primary});
    }
    const withNativeId=new Set([...(input.baselineIdentityMap?.hosts??[]),...(input.newHostIdentityMap??[])]
      .filter(x=>text(x.externalId)).map(x=>x.id));
    const placedHostIds=new Set(pinned.map(i=>i.hostId));
    const missingOccupiedHosts=[...placedHostIds].filter(id=>!withNativeId.has(id)).sort();
    if(missingOccupiedHosts.length)result.diagnostics.push({code:'occupied-identity',hostIds:missingOccupiedHosts,
      message:'已有实例的宿主机须补齐 CMDB 资产号，才能排除与新增库存重复计数。'});
    if(c.source.kind==='unknown'||!text(c.source.reference)||!text(c.source.databaseVersion))
      result.diagnostics.push({code:'source',message:'补齐来源记录与构建号。'});
    if(result.diagnostics.length)return finish('missing-evidence','已出现必填资料缺口，补齐后重新试排。');

    for(const i of pinned){
      if(i.component!=='CN'&&i.groupId===null)continue;
      const rule=needs.get(groupKey(i));
      if(!rule)continue;
      const site=hostIds.get(i.hostId).siteId;
      rule.quota.set(site,rule.quota.get(site)-1);
    }
    const oldGroups=new Set(input.baseline.groups.filter(g=>g.component==='GTM').map(g=>g.id));
    const sharedGtm=[...new Set(c.tenants.filter(t=>newTenants.has(t.id)&&oldGroups.has(t.gtmGroupId)).map(t=>t.gtmGroupId))].sort();
    if(sharedGtm.length)result.notes.push('新增租户复用既有 GTM '+sharedGtm.join('、')+'，须另核新增事务负载、余量及故障接管能力。');
    const states=c.hosts.slice().sort(order).map(host=>({host,list:[]}));
    const byHost=new Map(states.map(s=>[s.host.id,s]));
    for(const i of pinned)byHost.get(i.hostId).list.push(i);
    const missingHost=s=>!withNativeId.has(s.host.id)?'host-identity':s.host.maxComponents===null?'host-density':
      !hasBudget(s.host.usableResources)||s.list.some(i=>!hasBudget(i.resourceDemand))?'host-resources':null;
    for(const id of new Set(pinned.filter(i=>added.has(i.id)).map(i=>i.hostId))){
      const code=missingHost(byHost.get(id));
      if(code)result.diagnostics.push({hostId:id,code,message:SAME_HOST[code]});
    }
    if(result.diagnostics.length)return finish('missing-evidence','已有新增落位的宿主机仍缺少试排资料。');

    const UNKNOWN=new Set(['host-identity','host-density','host-resources','instance-resources']);
    const domains=new Map(),initialUnknown=new Set();
    let exhausted=false;
    function freeCheck(){
      if(result.checks>=maxChecks){exhausted=true;return false;}
      result.checks++;
      return true;
    }
    function reject(s,i,rule){
      if(!rule.quota.get(s.host.siteId)||i.role==='primary'&&s.host.siteId!==rule.primary)return 'site-quota';
      if(!rule.allowed.has(s.host.poolId))return 'pool';
      if(i.component==='CN'){
        if(c.policies.sameTenantCnAntiAffinity&&s.list.some(j=>j.component==='CN'&&j.tenantId===i.tenantId))return 'cn-affinity';
      }else if(s.list.some(j=>j.groupId===i.groupId))return 'replica-affinity';
      const violations=hostProblems(s.host,[...s.list,i],c.policies);
      if(violations.length)return violations[0].dimension??violations[0].code;
      return missingHost(s)??(!newDemand(i)?'instance-resources':null);
    }
    for(const i of pending){
      const possible=[],counts=new Map(),rule=needs.get(groupKey(i));
      for(const s of states){
        if(!freeCheck())return finish('budget-exhausted','主机候选筛查耗尽预算。');
        const reason=reject(s,i,rule);
        if(reason===null)possible.push(s);
        else counts.set(reason,(counts.get(reason)??0)+1);
      }
      if([...counts.keys()].some(k=>UNKNOWN.has(k)))initialUnknown.add(i.id);
      domains.set(i.id,possible);
      result.diagnostics.push({instanceId:i.id,component:i.component,groupId:i.groupId,tenantId:i.tenantId,role:i.role,
        eligibleHosts:possible.length,reasons:[...counts].map(([code,hostCount])=>({code,hostCount,message:SAME_HOST[code]}))});
    }

    const assignments=new Map();
    function search(left){
      if(!left.length)return true;
      let best=null,targets=[];
      for(const i of left){
        const fit=[],rule=needs.get(groupKey(i));
        for(const s of domains.get(i.id)){
          if(!freeCheck())return false;
          if(reject(s,i,rule)===null)fit.push(s);
        }
        if(!fit.length)return false;
        if(best===null||fit.length<targets.length){best=i;targets=fit;}
      }
      const rule=needs.get(groupKey(best)),remaining=left.filter(i=>i!==best);
      for(const s of targets){
        if(result.nodes>=maxNodes){exhausted=true;return false;}
        result.nodes++;
        const site=s.host.siteId;
        s.list.push(best);rule.quota.set(site,rule.quota.get(site)-1);assignments.set(best.id,s.host.id);
        if(search(remaining))return true;
        s.list.pop();rule.quota.set(site,rule.quota.get(site)+1);assignments.delete(best.id);
        if(exhausted)return false;
      }
      return false;
    }
    if(!search(pending)){
      if(exhausted)return finish('budget-exhausted','已停止试排，未导出部分落位。');
      const noDomain=pending.filter(i=>!domains.get(i.id).length);
      if(!noDomain.some(i=>!initialUnknown.has(i.id))&&initialUnknown.size)
        return finish('missing-evidence','只有已知资料的宿主机未找到完整落位，请补齐可能宿主机或实例的缺项。');
      const detail=noDomain.length?'至少一个实例没有满足约束的宿主机。':'候选主机单独可用，但组合受站点配额、反亲和或联合预算限制。';
      return finish('infeasible-within-input',detail+' 可原地调整新增需求，或在原站点显式补录物理库存后重新试排。');
    }
    const candidate=structuredClone(c);
    for(const i of candidate.instances)if(assignments.has(i.id))i.hostId=assignments.get(i.id);
    const verified=validateIncrement({...input,candidate});
    if(!verified.valid||verified.unplacedInstances.length||!validate(candidate).valid)
      return finish('invalid-input','试排后完整约束复核失败，结果已撤回。');
    result.candidate=candidate;
    result.assignments=[...assignments].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([instanceId,hostId])=>({
      instanceId,hostId,siteId:hostIds.get(hostId).siteId,poolId:hostIds.get(hostId).poolId,
      component:byId.get(instanceId).component,role:byId.get(instanceId).role
    }));
    return finish('declared-feasible','只填补了本次待落位的新增实例，既有实例和已落位的新增实例均通过锁定复核。');
  }
  const api={SCHEMA,LIMITS,solve};
  root.GoldenDBIncrementalPlacement=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
