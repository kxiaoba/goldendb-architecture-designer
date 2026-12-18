/* Fixed-instance, symmetric two-site structural planner. No performance/HA certification. */
(function(root){
'use strict';
const LIMIT=2000;
const leaderBalance=root.GoldenDBLeaderBalance||(typeof module==="object"&&module.exports&&typeof require==="function"?require("./leader-balance.js"):null);
function number(v,name,min=1,max=LIMIT){if(v===''||v===null||typeof v==='boolean'||!Number.isInteger(Number(v))||Number(v)<min||Number(v)>max)throw new Error(name+'须为'+min+'至'+max+'的整数');return Number(v);}
function normalize(input){
 const c={serverCount:number(input.serverCount,'服务器总数',2,500),maxComponents:number(input.maxComponents,'单机组件上限',1,32),managementReplicas:number(input.managementReplicas,'管理副本数',2,100),opsCn:number(input.opsCn,'专用运维CN数',0,100),shareCn:input.shareCn===true,mixCnGtm:input.mixCnGtm===true,tenants:[]};
 const productMode=input.productMode;
 if(productMode!=null){
  if(!['centralized','distributed','mixed'].includes(productMode))throw new Error('固定数量方案的 V6 形态无效');
  c.productMode=productMode;
 }
 c.primaryPolicy=input.primaryPolicy??'centerA';
 if(!['centerA','balanced'].includes(c.primaryPolicy))throw new Error('主分片分布策略无效');
 if(c.serverCount%2||c.managementReplicas%2||c.opsCn%2)throw new Error('本对称两机房模式要求服务器、管理副本与运维CN总数为偶数；不会静默修改输入。');
 if(!Array.isArray(input.tenants)||!input.tenants.length||input.tenants.length>100)throw new Error('请提供1至100个租户');
 const version=root.GoldenDBVersionCapabilities||(typeof module==='object'&&module.exports?require('./version-capabilities.js'):null);
 c.tenants=input.tenants.map((t,i)=>{
  const name=String(t.name??'').trim();
  if(!name||name.length>60||/[\u0000-\u001f\ud800-\udfff]/u.test(name))throw new Error('租户名称为空、过长或含非法字符');
  const shards=number(t.shards,name+' 分片数',1,200);
  const tenant={id:'T'+(i+1),name,shards,cn:number(t.cn,'业务CN数',2,100),
   dnReplicas:number(t.dnReplicas,'DN副本数',2,100),gtmReplicas:number(t.gtmReplicas,'专属GTM副本数',productMode==null?2:0,100)};
  if(productMode!=null){
   const type=productMode==='mixed'?(shards===1?'centralized':'distributed'):productMode;
   const {min,max}=version.v6TenantGroupBounds(type);
   if(shards<min||shards>max)throw new Error(name+(type==='centralized'?' 集中式只能有 1 个 DN Group。':' 分布式至少需要 2 个 DN Group。单分片租户可使用 V6 混合或集中式模板。'));
   if(type==='centralized'&&tenant.gtmReplicas!==0)throw new Error(name+' 为集中式单分片，专属 GTM 副本数须填写 0。');
   if(type==='distributed'&&tenant.gtmReplicas<2)throw new Error(name+' 的专属 GTM 在此对称两机房模型中至少填 2 个。');
  }
  if(tenant.cn%2||tenant.dnReplicas%2||tenant.gtmReplicas%2)throw new Error(name+'的CN/DN副本/GTM副本须为偶数，便于两机房等量分配');
  return tenant;
 });
 const total=c.tenants.reduce((n,t)=>n+t.cn+t.shards*t.dnReplicas+t.gtmReplicas,0)+c.managementReplicas+c.opsCn;if(total>LIMIT)throw new Error('本地交互保护：组件总数不得超过2000；不是GoldenDB产品上限');return c;
}
function tasks(c){const out=[];function add(x){out.push(x);}
 for(const t of c.tenants){for(let i=0;i<t.cn;i++)add({id:t.id+'-CN'+(i+1),type:'CN',tenant:t.id,name:t.name,group:t.id+'-CN',site:i<t.cn/2?0:1,role:'服务'});
 for(let g=1;g<=t.shards;g++)for(let r=0;r<t.dnReplicas;r++)add({id:t.id+'-DN-G'+g+'-R'+(r+1),type:'DN',tenant:t.id,name:t.name,group:t.id+'-DN-G'+g,site:r<t.dnReplicas/2?0:1,role:r===leaderBalance.choosePrimarySite(c.primaryPolicy,[0,1],g-1)*t.dnReplicas/2?'主':'从',replica:r+1});
 for(let r=0;r<t.gtmReplicas;r++)add({id:t.id+'-GTM-R'+(r+1),type:'GTM',tenant:t.id,name:t.name,group:t.id+'-GTM',site:r<t.gtmReplicas/2?0:1,role:r===0?'主':'从',replica:r+1});}
 for(let r=0;r<c.managementReplicas;r++)add({id:'MGR-R'+(r+1),type:'管理',tenant:null,name:'集群',group:'MGR',site:r<c.managementReplicas/2?0:1,role:r===0?'主':'从',replica:r+1});
 for(let i=0;i<c.opsCn;i++)add({id:'OPS-CN'+(i+1),type:'运维CN',tenant:null,name:'集群运维',group:'OPS',site:i<c.opsCn/2?0:1,role:'运维'});return out;}
function blocks(c,all,site){const local=all.filter(t=>t.site===site),result=[];function block(name,list,onePerHost=false){if(list.length)result.push({name,list,onePerHost});}
 block('DN共享池',local.filter(t=>t.type==='DN'));block('管理专用池',local.filter(t=>t.type==='管理'),true);block('运维CN专用池',local.filter(t=>t.type==='运维CN'),true);
 const sets=c.shareCn?[c.tenants.map(t=>t.id)]:c.tenants.map(t=>[t.id]);
 for(const ids of sets){const list=local.filter(t=>ids.includes(t.tenant)&&(t.type==='CN'||t.type==='GTM')),label=c.shareCn?'跨租户':ids.join('/');if(c.mixCnGtm)block(label+'CN/GTM池',list);else{block(label+'CN池',list.filter(t=>t.type==='CN'));block(label+'GTM池',list.filter(t=>t.type==='GTM'));}}
 return result;}
function minHosts(b,cap){const counts=new Map();for(const t of b.list)counts.set(t.group,(counts.get(t.group)||0)+1);return Math.max(Math.ceil(b.list.length/(b.onePerHost?1:cap)),...counts.values());}
// DN candidate order rotates by Group to avoid packing a tenant into the first host subset.
// This is an initial-layout heuristic; exact leader feasibility is checked separately.
// Integral max-flow: group->host capacity one enforces physical-host anti-affinity.
function pack(block,hosts,cap,returnAssignments=false){
 const limits=hosts.map(host=>{
  const free=(block.onePerHost?1:cap)-host.components.length;
  if(!block.additionalSlots)return Math.max(0,free);
  const extra=block.additionalSlots.get(host.id);
  return Number.isSafeInteger(extra)&&extra>0?Math.max(0,Math.min(free,extra)):0;
 });
 const occupiedGroups=hosts.map(host=>new Set(host.components.map(component=>component.group)));
 const grouped=new Map();for(const t of block.list){if(!grouped.has(t.group))grouped.set(t.group,[]);grouped.get(t.group).push(t);}
 const groups=[...grouped.values()],S=0,G=1,H=G+groups.length,T=H+hosts.length,N=T+1,graph=Array.from({length:N},()=>[]);let edges=0;
 function edge(a,b,capacity){const f={to:b,rev:graph[b].length,cap:capacity,initial:capacity},r={to:a,rev:graph[a].length,cap:0,initial:0};graph[a].push(f);graph[b].push(r);return f;}
 const links=groups.map((ts,i)=>{edge(S,G+i,ts.length);const row=Array(hosts.length);for(let k=0;k<hosts.length;k++){const h=block.name==='DN共享池'?(k+i)%hosts.length:k;if(++edges>250000)throw new Error('约束搜索边数超过交互保护预算；结果未评估');if(limits[h]&&!occupiedGroups[h].has(ts[0].group))row[h]=edge(G+i,H+h,1);}return row;});hosts.forEach((_,h)=>edge(H+h,T,limits[h]));
 let flow=0;while(true){const prev=Array(N).fill(null),q=[S];prev[S]=[-1,-1];for(let i=0;i<q.length&&!prev[T];i++)for(let k=0;k<graph[q[i]].length;k++){const e=graph[q[i]][k];if(e.cap>0&&!prev[e.to]){prev[e.to]=[q[i],k];q.push(e.to);}}
 if(!prev[T])break;let v=T;while(v!==S){const [u,k]=prev[v],e=graph[u][k];e.cap--;graph[v][e.rev].cap++;v=u;}flow++;}
 if(!returnAssignments&&flow!==block.list.length)return false;
 const assignments=groups.flatMap((list,i)=>links[i].flatMap((edge,h)=>edge.initial-edge.cap===1?[hosts[h]]:[])
  .map((host,j)=>({host,component:list[j]})));
 if(returnAssignments)return new Map(assignments.map(({host,component})=>[component.id,host.id]));
 for(const {host,component} of assignments)host.components.push(component);
 return true;
}
function audit(config,hosts){
 const c=normalize(config),expected=tasks(c),map=new Map(expected.map(t=>[t.id,t])),seen=new Map(),errors=[];
 const poolById=new Map([0,1].flatMap(site=>blocks(c,expected,site).flatMap(pool=>pool.list.map(item=>[item.id,pool.name]))));
 const fail=(code,detail)=>errors.push({code,detail}),siteCounts=[0,0],safeHosts=Array.isArray(hosts)&&hosts.length<=500?hosts:[];
 const result=()=>({passed:!errors.length,errors,checkedComponents:expected.length,
   actualComponents:safeHosts.reduce((n,h)=>n+(Array.isArray(h?.components)?h.components.length:0),0),
   maxComponents:Math.max(0,...Array.from(safeHosts,h=>Array.isArray(h?.components)?h.components.length:0)),siteCounts});
 if(!Array.isArray(hosts)||hosts.length>500){fail('hosts-input','服务器清单必须为不超过500项的数组');return result();}
 if(hosts.length!==c.serverCount)fail('host-count','服务器数不等于输入');
 if(hosts.reduce((n,h)=>n+(Array.isArray(h?.components)?h.components.length:0),0)>LIMIT){fail('components-input','组件清单超过交互校验预算');return result();}
 const ids=new Set();
 for(const h of hosts){
  if(!h||typeof h!=='object'||Array.isArray(h)){fail('host-input','服务器对象为空或非法');continue;}
  if(typeof h.id!=='string'||!h.id.trim()||h.id!==h.id.trim()||h.id.length>120||/[\u0000-\u001f]/u.test(h.id))fail('host-id','服务器ID缺失或非法');
  else{if(ids.has(h.id))fail('duplicate-host',h.id);ids.add(h.id);}
  if(h.site!==0&&h.site!==1){fail('site',h.id);continue;}siteCounts[h.site]++;
  if(!Array.isArray(h.components)){fail('components',h.id);continue;}
  if(!h.components.length&&h.pool!=='空闲')fail('pool',h.id+'：无实例的主机须标记为空闲');
  if(h.components.length>c.maxComponents)fail('density',h.id);
  const valid=h.components.filter(t=>t&&typeof t==='object'&&!Array.isArray(t));
  if(valid.length!==h.components.length)fail('component-input',h.id+':存在空或非法组件');
  const groups=new Set(),types=new Set(valid.map(t=>t.type)),tenants=new Set(valid.filter(t=>t.tenant).map(t=>t.tenant));
  if(types.has('管理')&&h.components.length!==1)fail('management-isolation',h.id);
  if(types.has('运维CN')&&h.components.length!==1)fail('ops-isolation',h.id);
  if(types.has('DN')&&types.size>1)fail('dn-isolation',h.id);
  if(!c.mixCnGtm&&types.has('CN')&&types.has('GTM'))fail('cn-gtm-mix',h.id);
  if(!c.shareCn&&!types.has('DN')&&tenants.size>1)fail('cn-tenant-isolation',h.id);
  for(const t of valid){
   const e=map.get(t.id);seen.set(t.id,(seen.get(t.id)||0)+1);if(!e){fail('unexpected',t.id);continue;}
   if(h.pool!==poolById.get(t.id))fail('pool',h.id+'：'+t.id+'所属组件池应为'+poolById.get(t.id));
   // JSON object property order is not identity. All expected primitive fields and the exact key set still matter.
   if(Object.keys(t).length!==Object.keys(e).length||Object.keys(e).some(k=>!Object.hasOwn(t,k)||t[k]!==e[k]))fail('identity',t.id);
   if(h.site!==e.site)fail('wrong-site',t.id);if(t.role==='主'&&h.site!==e.site)fail('primary-site',t.id);
   if(groups.has(t.group))fail('anti-affinity',h.id+':'+t.group);groups.add(t.group);
  }
 }
 for(const t of expected)if(seen.get(t.id)!==1)fail('missing-or-duplicate',t.id);
 if(siteCounts.some(n=>n!==c.serverCount/2))fail('site-count','两机房服务器应各占一半');return result();
}
function balancePrimaries(config,hosts){
 if(!leaderBalance)return {status:'unavailable',applied:false,meaning:'主均衡模块不可用，保持原落位'};
 if(!audit(config,hosts).passed)return {status:'invalid',applied:false,meaning:'副本结构不完整，未执行均衡'};
 const hs=hosts.filter(h=>h.components.some(c=>c.type==='DN')&&(config.primaryPolicy==='balanced'||h.site===0));
 const domain=site=>site===0?'LOCAL-DN':'PEER-DN';
 const groups=config.tenants.flatMap(t=>Array.from({length:t.shards},(_,i)=>{
  const id=t.id+'-DN-G'+(i+1),site=leaderBalance.choosePrimarySite(config.primaryPolicy,[0,1],i);
  const candidates=hs.filter(h=>h.site===site&&h.components.some(c=>c.group===id));
  return {id,tenantId:t.id,domainId:domain(site),currentHostId:candidates.find(h=>h.components.some(c=>c.group===id&&c.role==='主')).id,candidateHostIds:candidates.map(h=>h.id)};
 }));
 const tenantScopes=[...new Set(groups.map(g=>JSON.stringify([g.tenantId,g.domainId])))].map(key=>{
  const [tenantId,domainId]=JSON.parse(key);
  return {tenantId,domainId,hostIds:hs.filter(h=>domain(h.site)===domainId).map(h=>h.id)};
 });
 const report=leaderBalance.solve({hosts:hs.map(h=>({id:h.id,domainId:domain(h.site)})),groups,tenantScopes});
 if(!report.optimal)return report;
 const saved=hosts.map(h=>h.components.slice());
 for(const change of report.changes){const source=hs.find(h=>h.id===change.fromHostId),target=hs.find(h=>h.id===change.toHostId);
  const i=source.components.findIndex(c=>c.group===change.groupId&&c.role==='主'),j=target.components.findIndex(c=>c.group===change.groupId&&c.role==='从');
  if(i<0||j<0){hosts.forEach((h,k)=>{h.components=saved[k];});return {...report,status:'rejected',applied:false};}
  [source.components[i],target.components[j]]=[target.components[j],source.components[i]];
 }
 if(!audit(config,hosts).passed){hosts.forEach((h,k)=>{h.components=saved[k];});return {...report,status:'rejected',applied:false};}
 report.applied=true;return report;
}
function replicaSiteAudit(hosts){
 const groups=new Map();
 for(const h of hosts)for(const c of h.components){
  if(!['DN','GTM','管理'].includes(c.type))continue;
  if(!groups.has(c.group))groups.set(c.group,{group:c.group,type:c.type,sites:[0,0]});
  groups.get(c.group).sites[h.site]++;
 }
 return [...groups.values()].map(({group,type,sites})=>({group,type,sites,referenceMajority:type==='管理'?null:Math.floor((sites[0]+sites[1])/2)+1,remainingAfterLoss:[sites[1],sites[0]],electionStatus:'未评估',arbitratorDataTb:0}));
}
function inventory(hosts){
 const instances=hosts.flatMap(h=>h.components);
 const counts=Object.fromEntries(['DN','CN','GTM','管理','运维CN'].map(type=>[type,0]));
 for(const instance of instances)counts[instance.type]++;
 return {counts,total:instances.length};
}
function controlNotes(hosts,counts){
 const split=site=>hosts.filter(h=>h.site===site).flatMap(h=>h.components).filter(c=>c.type==='管理').length;
 return [
  '管理副本共 '+counts['管理']+' 个（本地 '+split(0)+'、同城 '+split(1)+'）。TEAM、仲裁及复制选主规则须按目标构建核验，不能仅凭数量推断可写性。',
  (counts['运维CN']?'独立运维 CN 共 '+counts['运维CN']+' 个。':'未独立部署运维 CN。')+'另核查运维接入方式与跨租户授权。'
 ];
}
function checkDirectory(result){
 if(!result?.audit?.passed||!audit(result.config,result.hosts).passed)return false;
 const {counts,total}=inventory(result.hosts);
 return total===result.total&&Object.keys(counts).every(k=>counts[k]===result.summary?.[k])&&
   controlNotes(result.hosts,counts).every(line=>result.warnings.includes(line));
}
function plan(input){const config=normalize(input),all=tasks(config),siteBlocks=[0,1].map(i=>blocks(config,all,i));const requirements=siteBlocks.map(bs=>bs.map(b=>({pool:b.name,components:b.list.length,hosts:minHosts(b,config.maxComponents)})));const requiredBySite=requirements.map(rs=>rs.reduce((n,r)=>n+r.hosts,0));const hosts=Array.from({length:config.serverCount},(_,i)=>({id:(i<config.serverCount/2?'A':'B')+'-'+String(i%(config.serverCount/2)+1).padStart(2,'0'),site:i<config.serverCount/2?0:1,pool:'空闲',components:[]}));
 const result={schema:'goldendb-fixed-v1',config,requiredBySite,requiredServers:requiredBySite[0]*2,requirements,hosts,structuralStatus:'未通过',productionStatus:'未评估',warnings:['本结果为新建部署设计；重新规划可能改变DN副本宿主机，不能直接作为已有集群的迁移或变更清单。','这是固定数量及物理落位校验，不是性能/容量/生产准入证明。','未提供CPU/内存/净磁盘/IO/网络/数据量/负载/RPO/RTO，均未评估；机柜与真实交换机/地址由项目补齐。','同城两机房不能覆盖城市级灾害。'],missing:[]};
 if(config.productMode==null)result.warnings.push('仅按输入复核数量和落位。单分片与专属 GTM 同时存在时须核对目标产品形态，现有数量不能用于采购。');
 if(requiredBySite.some(n=>n>config.serverCount/2)){result.missing=all.map(t=>t.id);result.audit={passed:false,errors:[{code:'insufficient-hosts',detail:'按当前隔离和密度约束至少需要'+result.requiredServers+'台，不能输出部分落位冒充完整方案。'}]};return result;}
 for(let site=0;site<2;site++){let cursor=0;const local=hosts.filter(h=>h.site===site);siteBlocks[site].forEach((b,i)=>{const hs=local.slice(cursor,cursor+requirements[site][i].hosts);cursor+=hs.length;hs.forEach(h=>h.pool=b.name);if(!pack(b,hs,config.maxComponents))throw new Error('数量下界未能构造完整落位；方案未评估，不能视为可行');});}
 result.primaryBalance=balancePrimaries(config,hosts);
 result.audit=audit(config,hosts);result.replicaSiteAudit=replicaSiteAudit(hosts);result.structuralStatus=result.audit.passed?'通过（仅结构）':'未通过';const {counts,total}=inventory(hosts);
 result.summary=counts;result.total=total;result.warnings.push(...controlNotes(hosts,counts));
 result.freeHosts=hosts.filter(h=>!h.components.length).length;
 if(!result.freeHosts)result.warnings.push(config.serverCount+'台全部占用，无空闲物理服务器；空组件槽位不等于故障重建或N+1资源。');return result;}
const defaults={serverCount:60,maxComponents:4,managementReplicas:6,opsCn:2,shareCn:true,mixCnGtm:true,tenants:[24,3,1].map((shards,i)=>({name:'租户'+(i+1),shards,cn:6,dnReplicas:6,gtmReplicas:6}))};
function componentDirectory(hosts){
 return hosts.flatMap(h=>h.components.map(c=>({
  id:c.id,type:({管理:'MGR',运维CN:'OPS'})[c.type]||c.type,tenantId:c.tenant,
  group:c.group,role:c.role,hostId:h.id,zone:String(h.site)
 })));
}
// The fixed planner has a directory, but no per-instance performance measurements.
// A component slot is never treated as spare transaction capacity.
function assessCnHostLoss(result) {
 const pending={evaluated:false,cases:[],canDeploy:false,reason:'主机清单或实例身份未通过核对。'};
 if(!checkDirectory(result))return pending;
 const local=[new Map(),new Map()],cases=[];
 for(const host of result.hosts){
  for(const c of host.components){
   if(c.type!=='CN')continue;
   const counts=local[host.site];
   counts.set(c.tenant,(counts.get(c.tenant)||0)+1);
  }
 }
 const names=new Map(result.config.tenants.map((t,i)=>["T"+(i+1),t.name]));
 for(const host of result.hosts){
  const lost=new Map();
  for(const c of host.components)if(c.type==='CN')lost.set(c.tenant,(lost.get(c.tenant)||0)+1);
  if(!lost.size)continue;
  const affected=Array.from(lost,([id,count])=>{
   const before=local[host.site].get(id);
   return {id,name:names.get(id),before,lost:count,remaining:before-count};
  });
  const other=host.components.filter(c=>c.type!=='CN').map(c=>c.id);
  cases.push({site:host.site,hostId:host.id,affected,other});
 }
 return {evaluated:true,cases,canDeploy:false,
  maxAffected:Math.max(0,...cases.map(c=>c.affected.length)),
  noLocalCn:cases.filter(c=>c.affected.some(t=>!t.remaining)).length};
}

// Measure only the missing DN copies. Keep all surviving components on their original hosts.
function assessDnRebuild(result){
 if(!result?.audit?.passed||!audit(result.config,result.hosts).passed)return {evaluated:false,reason:'结构落位未通过，先补齐组网。',sites:[],cases:[]};
 const cap=result.config.maxComponents;
 const sites=[],cases=[];
 for(const site of [0,1]){
  const local=result.hosts.filter(host=>host.site===site);
  const dn=local.filter(host=>host.pool==='DN共享池');
  const idle=local.filter(host=>host.pool==='空闲'&&host.components.length===0);
  const start=cases.length;
  for(const lost of dn){
   const survivors=dn.filter(host=>host!==lost&&host.components.length<cap);
   const block={name:'DN共享池',list:lost.components};
   const existing=pack(block,survivors,cap,true);
   const conditional=idle.length&&existing.size<lost.components.length?pack(block,[...survivors,...idle],cap,true):existing;
   const copies=lost.components.map(({id,group,role})=>({id,group,previousRole:role,
    existingHost:existing.get(id)??null,conditionalHost:conditional.get(id)??null}));
   cases.push({site,lostHost:lost.id,lostCopies:copies.length,
    existingMatched:existing.size,existingGap:copies.length-existing.size,
    conditionalMatched:conditional.size,conditionalGap:copies.length-conditional.size,copies});
  }
  const localCases=cases.slice(start);
  sites.push({site,dnHosts:dn.length,unassignedHosts:idle.length,cases:localCases.length,
   existingGapCases:localCases.filter(row=>row.existingGap>0).length,
   maxExistingGap:Math.max(0,...localCases.map(row=>row.existingGap)),
   maxConditionalGap:Math.max(0,...localCases.map(row=>row.conditionalGap))});
 }
 return {evaluated:true,sites,cases};
}
// Additional slots apply only to repair. They must never change initial packing.
function matchDnReserve(result,slots,outages){
 const {hosts,config}=result;
 if(!checkDirectory(result))throw Error('主机目录或结构校验已变化，请重新计算。');
 const dn=hosts.filter(h=>h.pool==='DN共享池');
 let budget=1000000;
 function solve(site,down){
  const lost=dn.filter(h=>h.site===site&&down.has(h.id));
  const list=lost.flatMap(h=>h.components);
  const targets=hosts.filter(h=>h.site===site&&!down.has(h.id)&&
   (h.pool==='DN共享池'||(h.pool==='空闲'&&!h.components.length))&&slots.get(h.id)>0);
  const row={site,lostHosts:lost.map(h=>h.id),lostCopies:list.length,matched:null,gap:null,assignments:[]};
  const edges=new Set(list.map(c=>c.group)).size*targets.length;
  // Correlated disruptions may be much larger than a single-host failure.
  if(list.length>128||edges>budget)return {...row,reason:'组合场景超过交互试排预算'};
  budget-=edges;
  const matched=pack({name:'DN共享池',list,additionalSlots:slots},targets,config.maxComponents,true);
  return {...row,matched:matched.size,gap:list.length-matched.size,
   assignments:list.map(c=>({id:c.id,group:c.group,target:matched.get(c.id)??null}))};
 }
 const cases=dn.map(h=>solve(h.site,new Set([h.id])));
 const powerCases=outages.map(({id,affected,complete})=>{
  const down=new Set(affected);
  const rows=complete?[0,1].filter(site=>dn.some(h=>h.site===site&&down.has(h.id))).map(site=>solve(site,down)):[];
  const survivingGroups=new Set(dn.filter(h=>!down.has(h.id)).flatMap(h=>h.components.map(c=>c.group)));
  const withoutSource=complete?[...new Set(dn.flatMap(h=>h.components.map(c=>c.group)).filter(g=>!survivingGroups.has(g)))]:null;
  return {id,affected:[...down],complete,rows,withoutSource};
 });
 return {cases,powerCases};
}

const api={normalize,plan,audit,matchDnReserve,checkDirectory,balancePrimaries,componentDirectory,defaults,assessDnRebuild,assessCnHostLoss};
root.GoldenDBFixed=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
