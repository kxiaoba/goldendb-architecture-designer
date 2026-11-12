/* Explicit GTM membership/state scope and exact decimal arithmetic. No inferred product support. */
(function(root){
 'use strict';
 const object=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
 const text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=2048&&!/[\x00-\x1f\x7f]/.test(v);
 const ids=v=>Array.isArray(v)&&Object.keys(v).length===v.length&&v.length>0&&v.every(x=>text(x)&&x.length<=160)&&new Set(v).size===v.length;
 const set=(a,b)=>ids(a)&&ids(b)&&a.length===b.length&&a.every(v=>b.includes(v));
 const gcd=(a,b)=>{while(b){const t=a%b;a=b;b=t;}return a;};
 const normalize=(n,d)=>{const g=gcd(n,d);return {n:n/g,d:d/g};};
 function exact(v){if(typeof v!=='number'||!Number.isFinite(v)||v<0)return null;const [m,e='0']=String(v).split('e'),p=m.split('.'),s=(p[1]?.length||0)-Number(e);return s>=0?normalize(BigInt(p.join('')),10n**BigInt(s)):normalize(BigInt(p.join(''))*10n**BigInt(-s),1n);}
 const add=(a,b)=>normalize(a.n*b.d+b.n*a.d,a.d*b.d);
 const mul=(a,b)=>normalize(a.n*b.n,a.d*b.d);
 const cmp=(a,b)=>a.n*b.d-b.n*a.d;
 function sum(values){let r=exact(0);for(const v of values){const x=exact(v);if(!x)return null;r=add(r,x);}return r;}
 function number(r){if(!r||r.d<=0n)return null;if(r.n===0n)return 0;const shift=32-(r.n.toString().length-r.d.toString().length),digits=shift>=0?r.n*10n**BigInt(shift)/r.d:r.n/(r.d*10n**BigInt(-shift)),v=Number(String(digits)+'e'+(-shift));return Number.isFinite(v)&&v!==0?v:null;}
 function groupTenants(context,groupId){
  const tenants=context?.snapshot?.tenantPlans,binding=context?.snapshot?.gtmBinding;
  if(!Array.isArray(tenants)||!['dedicated','shared'].includes(binding?.kind)||!text(groupId))return null;
  const distributed=tenants.filter(t=>t?.isDistributed===true);
  if(!distributed.length||!ids(distributed.map(t=>t.tenantId)))return null;
  const selected=binding.kind==='shared'?(groupId==='GTM-SYS'?distributed:[]):distributed.filter(t=>groupId===t.tenantId+'-GTM');
  const members=selected.map(t=>t.tenantId);
  if(!members.length||(!Array.isArray(context.components)||!context.components.some(c=>c?.type==='GTM'&&c.group===groupId)))return null;
  return members;
 }
 function validate(input,context,groupId){
  const issues=[],note=(severity,message)=>issues.push({severity,code:'gtm-scope',message});
  if(!object(input,['groupId','tenantIds','dataset','state'])){note('error','GTM范围须为当前组、租户、数据模型和状态模型对象，不接受额外批准字段');return {issues,tenantIds:[]};}
  const expected=groupTenants(context,groupId);
  if(!expected)note('unknown','缺少当前显式GTM绑定和分布式租户目录，不能推断共享成员');
  if(input.groupId!==groupId||!ids(input.tenantIds)||expected&&!set(input.tenantIds,expected))note('error','GTM范围须恰好覆盖当前组的全部绑定租户，不能遗漏、额外加入或重复');
  for(const kind of ['dataset','state']){
   const model=input[kind],keys=kind==='state'?['modelId','definition','activeGtids','source']:['modelId','definition','source'];
   if(!object(model,keys)||!text(model.modelId)||!text(model.definition)||!text(model.source))note('unknown','明确'+(kind==='state'?'GTM状态':'压测数据')+'模型ID、定义及采集出处，不用租户表容量推导GTID状态');
   if(kind==='state'&&(!Number.isSafeInteger(model?.activeGtids)||model.activeGtids<0))note('unknown','状态模型须显式填写同窗目标/实测最大活跃GTID数，非负安全整数；缺项不填0');
  }
  return {issues,tenantIds:issues.length?[]:[...input.tenantIds]};
 }
 function same(a,b){return a?.groupId===b?.groupId&&set(a?.tenantIds,b?.tenantIds)&&['dataset','state'].every(k=>a?.[k]?.modelId===b?.[k]?.modelId&&a?.[k]?.definition===b?.[k]?.definition)&&a?.state?.activeGtids===b?.state?.activeGtids;}
 const api={validate,groupTenants,same,exact,add,mul,cmp,sum,number};root.GoldenDBGtmServiceScope=api;
 if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
