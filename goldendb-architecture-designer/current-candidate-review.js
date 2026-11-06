/* Read-only checks. A logical witness never authenticates material or grants deployment. */
(function(root){'use strict';
const kernel=root.GoldenDBJointStructuralPlanner||(typeof module==='object'&&module.exports?require('./joint-structural-planner.js'):null);
const text=x=>typeof x==='string'&&x.trim().length>0&&x===x.trim();
function structural(facts,options){
 const issues=[...(facts.issues||[])],unknown=[...(facts.unknown||[])];
 let result=null,status='未评估';
 if(issues.length)status='阻断';
 else if(!unknown.length&&facts.contract&&kernel){result=kernel.solve(facts.contract,options);status=result.status==='structural-feasible'?'结构算式满足':['invalid-input','infeasible-within-input'].includes(result.status)?'阻断':'未评估';if(status!=='结构算式满足')(status==='阻断'?issues:unknown).push(result.detail);}
 else if(!kernel)unknown.push('结构内核未加载');
 const primary=facts.primary||[];
 const spread=r=>Array.isArray(r.hosts)&&r.hosts.length&&r.hosts.every(h=>Number.isInteger(h.masters)&&h.masters>=0)?Math.max(...r.hosts.map(h=>h.masters))-Math.min(...r.hosts.map(h=>h.masters)):null;
 const observedAggregate=r=>Array.isArray(r.hosts)&&r.hosts.length&&r.hosts.every(h=>Number.isInteger(h.totalMasters)&&h.totalMasters>=0)?Math.max(...r.hosts.map(h=>h.totalMasters))-Math.min(...r.hosts.map(h=>h.totalMasters)):null;
 const aggregate=r=>Number.isFinite(r.aggregateSpread)?r.aggregateSpread:observedAggregate(r);
 const primaryStatus=!facts.hasDn?'无DN':primary.some(r=>spread(r)>1||aggregate(r)>1||observedAggregate(r)>1)?'计数偏斜':primary.length&&primary.every(r=>spread(r)!==null&&spread(r)===r.spread&&aggregate(r)!==null&&aggregate(r)<=1&&r.evaluationStatus==='通过'&&!r.incomplete)?'计数目标满足':'未评估';
 return {structureStatus:status,kernelStatus:result?.status??null,logicalHostCount:status==='结构算式满足'?new Set(result.assignments.map(a=>a.hostId)).size:null,instanceCount:facts.instanceCount??null,issues,unknown,primaryStatus,primaryDetails:primary.map(r=>r.text),canDeploy:false,authenticated:false,appliedToSizing:false};
}
function combine(base,{selected=false,bindingMatches=false,hostIds=[],material=null,report=null}={}){
 const out={...base,issues:[...base.issues],unknown:[...base.unknown],selected,physicalStatus:'未评估',capacityStatus:'未评估',productionStatus:'未评估',canDeploy:false,authenticated:false,appliedToSizing:false};
 if(selected&&bindingMatches){
  const rows=material?.topology?.hosts;
  if(Array.isArray(rows)){
   const ids=new Set(),physical=new Set();let missing=false;
   for(const r of rows){if(!r||!text(r.id)||ids.has(r.id)||!hostIds.includes(r.id)){out.issues.push('实物映射的规划主机ID重复或不属于当前候选');continue;}ids.add(r.id);if(!text(r.physicalId)){missing=true;continue;}if(physical.has(r.physicalId))out.issues.push('多个规划主机声明同一实物资产，不能视为副本反亲和');physical.add(r.physicalId);}
   if(out.issues.length===base.issues.length&&!missing&&hostIds.length>0&&new Set(hostIds).size===hostIds.length&&ids.size===hostIds.length&&physical.size===hostIds.length)out.physicalStatus='声明映射一致（未认证）';
  }
 }
 if(!selected||!bindingMatches)out.unknown.push('本候选没有绑定的版本/库存/能力材料，不能沿用其他布局记录');
 if(selected&&report?.status==='阻断'){out.issues.push('当前生产门禁已有阻断；先修正材料、结构或资源问题');out.capacityStatus='上层阻断，未评估';}
 else if(selected&&bindingMatches)out.capacityStatus='声明需独立核验';
 if(out.issues.length){out.structureStatus='阻断';out.logicalHostCount=null;out.productionStatus='未通过';if(out.physicalStatus!=='未评估')out.physicalStatus='待重新核验';}
 out.detail=[...out.issues,...out.unknown, ...(out.primaryStatus==='计数偏斜'?['主数计数仍偏斜；须核对允许池、零主节点及均衡约束']:[]), '只核对现有规格/数量与固定落位，不重选规格或实施迁移；计数均衡不等于负载均衡，声明不等于生产核验。'].join('；');
 return out;
}
const api={structural,combine};root.GoldenDBCurrentCandidateReview=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
