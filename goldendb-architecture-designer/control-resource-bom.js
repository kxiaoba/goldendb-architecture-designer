/* Control-process CPU/memory consistency only; storage and production approval stay separate. */
(function(root){'use strict';
 const memberApi=root.GoldenDBComponentMembership||(typeof module==='object'&&module.exports?require('./component-membership.js'):null),json=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null),meta=root.GoldenDBEvidenceMetadata||(typeof module==='object'&&module.exports?require('./evidence-metadata.js'):null),capacity=root.GoldenDBInventoryCapacity||(typeof module==='object'&&module.exports?require('./inventory-capacity.js'):null);
 const SCHEMA='goldendb-control-resource-bom-v1',LIMITS={processes:10000,bindings:30000,bytes:4*1024*1024},GiB=2**30;
 const arr=v=>Array.isArray(v)&&Object.keys(v).length===v.length,obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v),text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=2048&&!/[\x00-\x1f\x7f]/.test(v),num=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e9,key=(...v)=>JSON.stringify(v),same=(a,b)=>json.canonical(a)===json.canonical(b),clone=v=>JSON.parse(json.canonical(v));
 const over=(a,b)=>a-b>Math.max(1,a,b)*Number.EPSILON*16;
 function configuration(c,m){return {base:memberApi.configuration(c,m),demands:c?.demands??null,infrastructure:m?.infrastructure??null,membership:m?.replicaMembership??null};}
 function template(c,m){return {schema:SCHEMA,configuration:clone(configuration(c,m)),source:null,coverage:'unknown',observedAt:null,evidenceIds:[],processes:[]};}
 function withdraw(r,reason='上层材料、控制实例或进程身份存在红线，已撤销资源一致性结果。'){return {...r,status:'阻断',cpuMemoryMatched:false,mappedUnits:null,unitRows:[],hostRows:[],withdrawal:reason};}
 function evaluate(input,c,m,membershipReport,now=new Date().toISOString()){
  const r={schema:SCHEMA,status:'未评估',cpuMemoryMatched:false,mappedUnits:null,issues:[],unitRows:[],hostRows:[],canDeploy:false,authenticated:false,bomComplete:false,
   limitation:'仅核对已规划管理/仲裁实例的进程归属及CPU/内存必要预算；不新增实例/选票，不认证实际部署，系统盘/日志卷与完整BOM仍待核。'};
  const add=(severity,code,path,message)=>r.issues.push({severity,code:'control-bom-'+code,path,message}),unknown=(p,s)=>add('unknown','missing',p,s),error=(k,p,s)=>add('error',k,p,s);
  const fields=(v,ks,p)=>{if(!obj(v)){error('type',p,'须为对象');return false;}for(const k of Object.keys(v))if(!ks.includes(k))error('field',p+'.'+k,'未知字段；不得导入额外主机、仲裁、数据副本或生产通过。');return true;};
  const finish=()=>{if(r.issues.some(i=>i.severity==='error'))return withdraw(r);r.cpuMemoryMatched=r.issues.length===0&&r.unitRows.length>0&&r.unitRows.every(v=>v.cpuMemoryMatched)&&r.hostRows.every(v=>v.cpuMemoryMatched);r.status=r.unitRows.some(v=>v.shortfall)||r.hostRows.some(v=>v.shortfall)?'控制资源预算存在缺口':r.cpuMemoryMatched?'CPU/内存声明一致，存储与完整BOM待核':'未评估';return r;};
  if(input==null){unknown('$','尚未导入控制进程清单与需求；管理部署单元不按子服务数量重复计资源，未知仲裁不自动创建。');return finish();}
  if(!memberApi||!json||!meta||!capacity){unknown('$','成员、单位或库存模块未完整加载。');return finish();}
  try{if(new TextEncoder().encode(json.canonical(input)).length>LIMITS.bytes)throw Error();}catch{error('budget','$','须为完整有限JSON且不超过4MiB工具规模保护，非产品上限。');return finish();}
  if(!fields(input,['schema','configuration','source','coverage','observedAt','evidenceIds','processes'],'$'))return finish();if(input.schema!==SCHEMA)error('schema','$.schema','不支持此控制资源材料版本。');
  if(!arr(c?.components)||!arr(c?.hostIds)||!c.hostIds.length||c.hostIds.length>2000||c.hostIds.some(v=>!text(v))||new Set(c.hostIds).size!==c.hostIds.length||c.components.some(v=>!obj(v)||!text(v.id)||!text(v.hostId)||!c.hostIds.includes(v.hostId))||new Set(c.components.map(v=>v.id)).size!==c.components.length){error('context','$context','当前组件/唯一主机目录缺失或超过工具预算。');return finish();}
  if(!arr(input.processes)||input.processes.length>LIMITS.processes||input.processes.reduce((n,p)=>n+(Array.isArray(p?.bindings)?p.bindings.length:0),0)>LIMITS.bindings){error('budget','$.processes','最多10000进程、30000绑定为工具保护，非产品上限，不输出部分成功。');return finish();}
  if(input.configuration==null)unknown('$.configuration','缺少当前设计、成员、实例资源、主机预算和证据绑定。');else if(!same(input.configuration,configuration(c,m)))error('binding','$.configuration','设计/构建、成员、实例资源、库存或证据改变，旧进程清单不能沿用。');
  if(!text(input.source))unknown('$.source','补齐目标构建的完整进程/子服务清单及需求依据。');if(input.coverage==='unknown')unknown('$.coverage','全部控制进程覆盖范围未知，不把未列进程当零资源。');else if(input.coverage!=='declared-complete')error('coverage','$.coverage','只接受unknown/declared-complete。');
  if(input.observedAt==null)unknown('$.observedAt','补充当前进程清单观测UTC时间。');else if(!Number.isFinite(meta.instant(input.observedAt))||meta.instant(input.observedAt)>meta.instant(now))error('time','$.observedAt','观测时间无效或晚于检查时间。');
  for(const i of meta.audit(input.evidenceIds,m,now,['inventory','versionSupport','ha'],'$.evidenceIds'))add(i.severity,i.code,i.path,i.message);
  const mr=membershipReport||memberApi.evaluate(m?.replicaMembership,c,m,now);if(mr.status==='阻断'){error('membership','$membership','成员目录存在红线，先修正身份/组及实际仲裁部署声明。');return finish();}
  const units=new Map(c.components.filter(v=>['MGR','ARBITER'].includes(v.type)).map(v=>[v.id,v]));if(!units.size){unknown('$context.components','当前没有已规划控制实例；不根据产品名称或声明创建管理/仲裁BOM。');return finish();}
  if(units.size!==c.components.filter(v=>['MGR','ARBITER'].includes(v.type)).length){error('context','$context.components','控制实例ID重复。');return finish();}
  const expected=new Map(),seenMembers=new Set(),unreadyGroups=new Set();
  for(const g of mr.groups||[]){const relevant=g.type==='MGR'||g.arbiters?.some(a=>units.has(a.instanceId));if(!relevant)continue;if(!g.declarationsMatched){unreadyGroups.add(g.id);unknown('$membership','控制服务或仲裁成员声明未齐，不能按规划数量补进程。');continue;}
   for(const v of [...(g.type==='MGR'?g.members:[]),...(g.arbiters||[])])if(units.has(v.instanceId)){expected.set(key(g.id,v.instanceId,v.runtimeMemberId),{groupId:g.id,...v});seenMembers.add(v.instanceId);}
  }
  for(const id of units.keys())if(!seenMembers.has(id))unknown('$membership','控制实例未对应到有效原生子服务/仲裁成员：'+id);
  const u=m?.infrastructure?.planUnits,unitsReady=u?.cpu==='physicalCores'&&['GB','GiB'].includes(u.memory)&&['TB','TiB'].includes(u.disk)&&text(u.source),memoryScale=unitsReady?capacity.UNITS[u.memory]/GiB:null;
  if(!unitsReady)unknown('$.configuration.infrastructure.planUnits','明确规划CPU为物理核、内存GB/GiB、磁盘TB/TiB及来源；memoryGb字段名称不作为单位依据。');
  if(Array.isArray(c.performanceInstances)&&c.performanceInstances.some(v=>!obj(v)||!text(v.instanceId))){error('context','$context.performanceInstances','实例预算记录缺少有效身份。');return finish();}
  if(Array.isArray(c.demands)&&(c.demands.some(v=>!obj(v)||!text(v.id))||new Set(c.demands.map(v=>v.id)).size!==c.demands.length)){error('context','$context.demands','冻结主机需求身份缺失或重复，不能任选一条作为预算。');return finish();}
  const resources=new Map(),resourceDuplicates=new Set();for(const v of Array.isArray(c.performanceInstances)?c.performanceInstances:[]){if(resources.has(v.instanceId))resourceDuplicates.add(v.instanceId);resources.set(v.instanceId,v);}
  const processes=new Map(),identities=new Set(),covered=new Set();
  for(const [i,p]of input.processes.entries()){
   const at='$.processes['+i+']',start=r.issues.length;if(!fields(p,['id','instanceId','hostId','identity','kind','source','bindings','cpuPhysicalCores','memoryGiB','storageGiB','storageSource'],at))continue;
   const unit=units.get(p.instanceId);if(!text(p.id)||processes.has(p.id)||!unit||unit.hostId!==p.hostId||!c.hostIds.includes(p.hostId)){error('process',at,'进程ID须唯一并归属当前已规划控制实例及其宿主机；声明仲裁不能代替部署/BOM。');continue;}
   if(!fields(p.identity,['namespace','value'],at+'.identity')||!text(p.identity?.namespace)||!text(p.identity?.value))unknown(at+'.identity','补主机范围内稳定进程身份（如容器ID或PID+启动标识）及命名空间。');else{const k=key(p.hostId,p.identity.namespace,p.identity.value);if(identities.has(k))error('process-alias',at,'同机同一进程被重复登记，不能按子服务/别名重复加资源。');identities.add(k);}
   if(!['member','support'].includes(p.kind))error('kind',at,'kind须为member或support。');if(!text(p.source))unknown(at+'.source','补进程身份、作用域及物理核/内存需求依据，不把瞬时RSS当完整预算。');
   if(!arr(p.bindings)||(p.kind==='member'?!p.bindings.length:p.bindings.length!==0))error('bindings',at,'成员进程须显式绑定服务成员；support须显式空绑定，不产生选票。');else{const local=new Set();for(const binding of p.bindings){if(!fields(binding,['groupId','runtimeMemberId'],at+'.bindings'))continue;const k=key(binding.groupId,p.instanceId,binding.runtimeMemberId);if(!expected.has(k)&&unreadyGroups.has(binding.groupId))unknown(at+'.bindings','对应控制组成员声明未齐，绑定与资源归属待核，不补零资源。');else if(local.has(k)||!expected.has(k))error('member-ref',at,'绑定须不重复且对应当前本实例的已核对原生成员，不能跨租户或借用其他实例。');else{local.add(k);covered.add(k);}}}
   for(const k of ['cpuPhysicalCores','memoryGiB'])if(p[k]==null)unknown(at+'.'+k,'进程物理核或GiB需求未知，不按0处理。');else if(!num(p[k])||p[k]===0)error('resource',at+'.'+k,'需求须为正的有限数，1e9为工具保护，不将vCPU直接换算物理核。');
   if(p.storageGiB!=null&&(!num(p.storageGiB)||!text(p.storageSource)))error('storage',at,'已填写存储需求时须为非负GiB并有系统盘/日志/外部存储口径依据；0也需来源。');
   processes.set(p.id,{...p,complete:r.issues.length===start});
  }
  for(const [k,v]of expected)if(!covered.has(k))unknown('$.processes','控制成员未列进程：'+v.groupId+' / '+v.instanceId+'；不得按子服务数乘整机需求。');
  const common=r.issues.length===0,perHost=new Map();
  for(const [id,unit]of units){const ps=[...processes.values()].filter(p=>p.instanceId===id),known=ps.length>0&&ps.every(p=>p.complete),budget=resources.get(id),budgetKnown=unitsReady&&!resourceDuplicates.has(id)&&budget?.known===true&&num(budget.cpuPhysicalCores)&&budget.cpuPhysicalCores>0&&num(budget.memoryGb)&&budget.memoryGb>0;
   if(!ps.length)unknown('$.processes','控制实例没有完整进程清单：'+id);if(!budgetKnown)unknown('$context.performanceInstances','控制实例CPU/内存规划预算缺失或不唯一：'+id+'；不以主机整机规格替代实例预算。');
   const cpu=known?ps.reduce((n,p)=>n+p.cpuPhysicalCores,0):null,memory=known?ps.reduce((n,p)=>n+p.memoryGiB,0):null,allocatedCpu=budgetKnown?budget.cpuPhysicalCores:null,allocatedMemory=budgetKnown?budget.memoryGb*memoryScale:null,shortfall=known&&budgetKnown&&(over(cpu,allocatedCpu)||over(memory,allocatedMemory));
   if(shortfall)unknown('$.processes','实例 '+id+' 需求 '+cpu+'物理核/'+memory+'GiB，规划实例预算 '+allocatedCpu+'物理核/'+allocatedMemory+'GiB，不足；请调整规划规格并重算，不借整机空余静默通过。');
   const storageKnown=ps.length>0&&ps.every(p=>num(p.storageGiB)&&text(p.storageSource));r.unitRows.push({instanceId:id,type:unit.type,hostId:unit.hostId,processCount:ps.length,cpuRequired:cpu,memoryRequiredGiB:memory,cpuAllocated:allocatedCpu,memoryAllocatedGiB:allocatedMemory,storageRequiredGiB:storageKnown?ps.reduce((n,p)=>n+p.storageGiB,0):null,storageStatus:'仅需求声明，系统盘/日志卷承载待核',shortfall,cpuMemoryMatched:common&&known&&budgetKnown&&!shortfall,status:shortfall?'实例CPU/内存预算不足':common&&known&&budgetKnown?'CPU/内存声明一致，存储待核':'未评估'});
   if(!perHost.has(unit.hostId))perHost.set(unit.hostId,[]);perHost.get(unit.hostId).push({known:known&&budgetKnown,cpu:known&&budgetKnown?Math.max(0,cpu-allocatedCpu):null,memory:known&&budgetKnown?Math.max(0,memory-allocatedMemory):null});
  }
  r.mappedUnits=common?[...units].filter(([id])=>seenMembers.has(id)&&[...processes.values()].some(p=>p.instanceId===id)).length:null;
  for(const [hostId,deltas]of perHost){const demand=(Array.isArray(c.demands)?c.demands:[]).find(d=>d.id===hostId),hostComponents=c.components.filter(v=>v.hostId===hostId),allBudgetsKnown=unitsReady&&hostComponents.every(v=>{const a=resources.get(v.id);return !resourceDuplicates.has(v.id)&&a?.known===true&&num(a.cpuPhysicalCores)&&a.cpuPhysicalCores>0&&num(a.memoryGb)&&a.memoryGb>0;});
   const frozenCpu=allBudgetsKnown?hostComponents.reduce((n,v)=>n+resources.get(v.id).cpuPhysicalCores,0):null,frozenMemory=allBudgetsKnown?hostComponents.reduce((n,v)=>n+resources.get(v.id).memoryGb,0):null;
   const baselineConsistent=allBudgetsKnown&&num(demand?.cpuPhysicalCores)&&num(demand?.memoryValue)&&!over(frozenCpu,demand.cpuPhysicalCores)&&!over(frozenMemory,demand.memoryValue);
   if(!baselineConsistent)unknown('$hosts.'+hostId,'同机全部实例预算缺失，或原主机合计小于实例预算之和，不能把缺项当0或重复/遗漏计数。');
   const known=unitsReady&&baselineConsistent&&demand?.complete!==false&&deltas.every(d=>d.known),cpu=known?demand.cpuPhysicalCores+deltas.reduce((n,d)=>n+d.cpu,0):null,memoryValue=known?demand.memoryValue+deltas.reduce((n,d)=>n+d.memory/memoryScale,0):null;
   const inventory=(Array.isArray(m?.infrastructure?.hosts)?m.infrastructure.hosts:[]).filter(h=>h.id===hostId);if(inventory.length!==1){unknown('$hosts','控制宿主机库存缺失或不唯一：'+hostId);r.hostRows.push({hostId,cpuRequired:null,memoryRequiredGiB:null,cpuMemoryMatched:false,shortfall:false,status:'未评估',detail:'库存缺失或不唯一'});continue;}
   const audited=capacity.evaluate(inventory,{demands:[{id:hostId,complete:known,cpuPhysicalCores:cpu,memoryValue,diskKnown:false}]},u),relevant=audited.issues.filter(i=>!i.path.endsWith('.disk')),gap=relevant.some(i=>i.severity==='error');
   for(const issue of relevant)unknown('$hosts.'+hostId,issue.message+'；核对控制进程增量及冻结主机预算。');
   r.hostRows.push({hostId,cpuRequired:cpu,memoryRequiredGiB:known?memoryValue*memoryScale:null,cpuMemoryMatched:common&&known&&!relevant.length,shortfall:gap,status:gap?'修正需求超出主机预算':common&&known&&!relevant.length?'CPU/内存必要预算内，存储待核':'未评估',detail:audited.rows[0]?.detail??'未评估'});
  }
  return finish();
 }
 const headers=['实例','类型','主机','独立进程数','需求物理核','规划物理核','需求GiB','规划GiB','控制存储需求GiB（非容量通过）','状态'];
 const tableRows=r=>r.unitRows.map(v=>[v.instanceId,v.type,v.hostId,v.processCount,v.cpuRequired??'未评估',v.cpuAllocated??'未评估',v.memoryRequiredGiB??'未评估',v.memoryAllocatedGiB??'未评估',v.storageRequiredGiB??'未评估',v.status]);
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function html(r){return '<div class="control-bom-review"><strong>控制进程与资源BOM核对</strong><p>'+esc(r.status)+'。'+esc(r.limitation)+'</p><ul>'+r.issues.slice(0,5).map(i=>'<li>'+esc(i.message)+'</li>').join('')+'</ul><details><summary>全部控制资源缺项与差额</summary><ul>'+r.issues.map(i=>'<li>'+esc(i.path+'：'+i.message)+'</li>').join('')+'</ul>'+r.unitRows.filter(v=>v.shortfall).map(v=>'<p>'+esc(v.instanceId+' / '+v.hostId+'：'+v.status)+'</p>').join('')+'<p>未录进程不按零资源；同一进程服务多个子服务只加一次。仲裁须先进入部署与资源模型；系统盘、日志卷、版本适用性及实际承载仍待核验。</p></details></div>';}
 const api={SCHEMA,LIMITS,configuration,template,evaluate,withdraw,headers,tableRows,html};root.GoldenDBControlResourceBom=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
