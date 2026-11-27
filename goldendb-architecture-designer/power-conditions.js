/* Bounded, declared steady-state power conditions. Never a real outage or HA certificate. */
(function(root){'use strict';
 const scopes=root.GoldenDBSharedFaultScopes||(typeof module==='object'&&module.exports?require('./shared-fault-scopes.js'):null);
 const json=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null);
 const meta=root.GoldenDBEvidenceMetadata||(typeof module==='object'&&module.exports?require('./evidence-metadata.js'):null);
 const SCHEMA='goldendb-power-conditions-v1',LIMITS={hosts:2000,resources:4000,paths:10000,cases:100,rows:30000,bytes:4*1024*1024};
 const arr=v=>Array.isArray(v)&&Object.keys(v).length===v.length,obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=2048&&!/[\x00-\x1f\x7f]/.test(v);
 const ids=v=>arr(v)&&v.every(text)&&new Set(v).size===v.length,watts=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e9;
 const same=(a,b)=>json.canonical(a)===json.canonical(b),clone=v=>JSON.parse(json.canonical(v));
 function configuration(c,m){return {base:scopes.configuration(c,m),sharedFaultScopes:m?.sharedFaultScopes??null};}
 function template(c,m){return {schema:SCHEMA,configuration:clone(configuration(c,m)),evidenceIds:[],resources:[],hosts:c.hostIds.map(hostId=>({hostId,source:null,coverage:'unknown',demandW:null,minimumInputs:null,paths:[]})),cases:[]};}
 function withdraw(r,reason='上层材料或供电模型存在红线，已撤销供电条件计数。'){return {...r,status:'阻断',conditionsMatched:false,cases:[],hostRows:[],resourceRows:[],withdrawal:reason};}
 function evaluate(input,c,m,scopeReport,now=new Date().toISOString()){
  let r={schema:SCHEMA,status:'未评估',conditionsMatched:false,issues:[],cases:[],hostRows:[],resourceRows:[],canDeploy:false,authenticated:false,availabilityProven:false,
   limitation:'只核对选定电源中断声明下的稳态供电必要条件；不证明真实断电、连续运行、节点存活、选主或接管。',
   pending:['完整供电接线与设备额定条件、带载/切换原始真实性','瞬态浪涌、UPS续航、相位/电流/功率因数与保护配合','网络分区、城市中断及其他依赖影响','GoldenDB实际选主、容量、确认策略、RPO/RTO与现场验收']};
  const add=(severity,code,path,message)=>r.issues.push({severity,code:'power-'+code,path,message}),unknown=(p,s)=>add('unknown','missing',p,s),error=(k,p,s)=>add('error',k,p,s);
  const fields=(v,allowed,p)=>{if(!obj(v)){error('type',p,'须为对象');return false;}for(const k of Object.keys(v))if(!allowed.includes(k))error('field',p+'.'+k,'未知字段；不接受手填节点存活、RPO、可写或生产通过。');return true;};
  const finish=()=>{if(r.issues.some(i=>i.severity==='error'))return withdraw(r);r.conditionsMatched=r.issues.length===0&&!!r.cases.length&&r.cases.every(v=>v.complete&&!v.shortfall);r.status=r.cases.some(v=>v.shortfall)?'供电必要条件有缺口':r.conditionsMatched?'声明供电必要条件齐备，非可用性认证':'未评估';return r;};
  if(input==null){unknown('$','尚未导入供电路径、需求与故障后带载分配；双电源或电源域不同名不能证明冗余。');return finish();}
  if(!scopes||!json||!meta){unknown('$','供电作用域、绑定或证据模块未完整加载。');return finish();}
  try{if(new TextEncoder().encode(json.canonical(input)).length>LIMITS.bytes)throw Error();}catch{error('budget','$','须为完整有限JSON且不超过4MiB工具规模保护，非产品上限。');return finish();}
  if(!fields(input,['schema','configuration','evidenceIds','resources','hosts','cases'],'$'))return finish();
  if(input.schema!==SCHEMA)error('schema','$.schema','不支持此供电材料版本。');
  if(!ids(c?.hostIds)||!c.hostIds.length||c.hostIds.length>LIMITS.hosts){error('context','$context','当前唯一主机目录缺失或超过2000台工具预算。');return finish();}
  if(!arr(input.resources)||input.resources.length>LIMITS.resources||!arr(input.hosts)||input.hosts.length>LIMITS.hosts||!arr(input.cases)||input.cases.length>LIMITS.cases||input.hosts.reduce((n,h)=>n+(Array.isArray(h?.paths)?h.paths.length:0),0)>LIMITS.paths||(input.hosts.length+input.resources.length)*input.cases.length>LIMITS.rows){error('budget','$','超出工具预算：2000主机、4000供电资源、10000输入路径、100场景或30000投影行；不输出部分结果，非产品上限。');return finish();}
  if(input.configuration==null)unknown('$.configuration','缺少当前设计、物理目录、作用域和证据绑定。');else if(!same(input.configuration,configuration(c,m)))error('binding','$.configuration','设计、物理/网络目录、作用域或证据已变，请重新核对并生成供电材料。');
  for(const i of meta.audit(input.evidenceIds,m,now,['inventory','ha'],'$.evidenceIds'))add(i.severity,i.code,i.path,i.message);
  const sr=scopeReport||scopes.evaluate(m?.sharedFaultScopes,c,m,now);
  if(sr.status==='阻断'){error('scope','$scope','共享作用域存在红线，不能继续推导供电条件。');return finish();}
  const common=r.issues.length===0&&input.configuration!=null,domains=new Map((sr.domains||[]).map(d=>[d.id,{...d,identity:json.canonical(d.identity)}])),resourceMap=new Map(),identityMap=new Map(),hostMap=new Map(),pathMap=new Map();
  function domainKeys(v,p){if(!ids(v)){error('domains',p,'依赖域须为显式不重复ID清单；空清单不证明独立。');return [];}const keys=[];for(const id of v){const d=domains.get(id);if(!d||d.kind!=='power')error('domain-ref',p,'只可引用当前共享作用域的电源域：'+id);else keys.push(d.identity);}return [...new Set(keys)];}
  for(const [i,v]of input.resources.entries()){
   const p='$.resources['+i+']';if(!fields(v,['id','identity','source','capacityW','domainIds'],p))continue;
   if(!text(v.id)||resourceMap.has(v.id)){error('resource-id',p,'供电资源ID必须唯一。');continue;}
   const start=r.issues.length;let identity=null;
   if(fields(v.identity,['namespace','value'],p+'.identity')&&text(v.identity?.namespace)&&text(v.identity?.value)){identity=JSON.stringify([v.identity.namespace,v.identity.value]);if(identityMap.has(identity))error('resource-alias',p,'同一真实供电资源不能以别名拆成多份容量；统一ID后在多条路径共享引用。');identityMap.set(identity,v.id);}else unknown(p+'.identity','填写实际设施目录的统一身份命名空间及编号。');
   if(!text(v.source))unknown(p+'.source','补充容量、供电链路及适用负载条件的来源。');
   if(v.capacityW==null)unknown(p+'.capacityW','填写按持续带载、预留和现场条件核定后的有效容量W，不用铭牌值直接保证。');else if(!watts(v.capacityW)||v.capacityW===0)error('watts',p+'.capacityW','有效供电能力须为正数W，最大1e9为工具保护。');
   const keys=domainKeys(v.domainIds,p+'.domainIds');resourceMap.set(v.id,{...v,keys,complete:r.issues.length===start});
  }
  for(const [i,v]of input.hosts.entries()){
   const p='$.hosts['+i+']';if(!fields(v,['hostId','source','coverage','demandW','minimumInputs','paths'],p))continue;
   if(!c.hostIds.includes(v.hostId)||hostMap.has(v.hostId)){error('host-ref',p,'主机须为当前目录且只记录一次。');continue;}
   const start=r.issues.length;
   if(!text(v.source))unknown(p+'.source','补充全部PSU/输入路径、运行负载及最低输入要求的来源。');
   if(v.coverage==='unknown')unknown(p+'.coverage','输入路径完整性未知，不能把未列路径当不存在。');else if(v.coverage!=='declared-complete')error('coverage',p+'.coverage','只接受unknown/declared-complete。');
   if(v.demandW==null)unknown(p+'.demandW','填写目标及接管负载下服务器交流输入总需求W（含PSU损耗），含同机全部组件，不按组件重复加整机功耗。');else if(!watts(v.demandW)||v.demandW===0)error('watts',p+'.demandW','主机需求须为正数W。');
   if(v.minimumInputs==null)unknown(p+'.minimumInputs','填写满足设备工作要求的最低有效输入数量，不默认双电源只需一路。');else if(!Number.isInteger(v.minimumInputs)||v.minimumInputs<1||v.minimumInputs>32)error('inputs',p+'.minimumInputs','最低输入数须为1至32的整数，32为工具保护。');
   const paths=[];
   if(!arr(v.paths)||v.paths.length>32){error('paths',p+'.paths','输入路径须为显式清单，每机最多32条为工具保护。');continue;}
   if(!v.paths.length)unknown(p+'.paths','尚未列出服务器的全部电源输入路径。');
   for(const a of v.paths){if(!fields(a,['id','source','maxW','resourceIds','resourceFactors','domainIds'],p+'.paths'))continue;if(!text(a.id)||pathMap.has(a.id)){error('path-id',p+'.paths','每个PSU/输入路径ID须全局唯一。');continue;}
    const mark=r.issues.length;
    if(!text(a.source))unknown(p+'.paths','补充此输入的实际接线与交流输入能力边界来源。');
    if(a.maxW==null)unknown(p+'.paths','输入可承载的交流输入需求上限W未知。');else if(!watts(a.maxW)||a.maxW===0)error('watts',p+'.paths','输入可承载的交流输入需求上限须为正数W。');
    const keys=domainKeys(a.domainIds,p+'.paths.domainIds');
    if(!ids(a.resourceIds))error('resource-list',p+'.paths.resourceIds','供电资源引用须为显式、不重复的ID数组。');
    else if(!a.resourceIds.length)unknown(p+'.paths.resourceIds','逐输入列出全部串联供电资源（如PDU/UPS/回路），不以空链路证明独立。');
    else for(const id of a.resourceIds){const resource=resourceMap.get(id);if(!resource)error('resource-ref',p+'.paths','引用供电资源不存在：'+id);else keys.push(...resource.keys);}
    const factors=new Map();
    if(!arr(a.resourceFactors))unknown(p+'.paths.resourceFactors','填写逐供电资源负载倍率，交流输入需求乘倍率计入该边界，包含中间损耗；同边界才可填1。');
    else for(const f of a.resourceFactors){if(!fields(f,['resourceId','multiplier'],p+'.paths.resourceFactors'))continue;if(!ids(a.resourceIds)||!a.resourceIds.includes(f.resourceId)||factors.has(f.resourceId)||typeof f.multiplier!=='number'||!Number.isFinite(f.multiplier)||f.multiplier<1||f.multiplier>100)error('factor',p+'.paths.resourceFactors','倍率须唯一匹配输入资源，取1至100的有限数；100为工具保护。');else factors.set(f.resourceId,f.multiplier);}
    if(ids(a.resourceIds)&&a.resourceIds.some(id=>!factors.has(id)))unknown(p+'.paths.resourceFactors','每个资源的负载边界倍率必须明确，不能默认转换无损。');
    const depKeys=[...new Set(keys)];for(const d of domains.values())if(d.kind==='power'&&depKeys.includes(d.identity)&&d.complete&&!d.hostIds.includes(v.hostId))error('scope-conflict',p+'.paths','完整电源作用域遗漏本输入依赖的主机：'+v.hostId);
    const path={...a,resourceIds:ids(a.resourceIds)?a.resourceIds:[],factors,hostId:v.hostId,keys:depKeys,complete:r.issues.length===mark&&ids(a.resourceIds)&&a.resourceIds.every(id=>resourceMap.get(id)?.complete)};paths.push(path);pathMap.set(a.id,path);
   }
   for(const d of domains.values())if(d.kind==='power'&&d.hostIds.includes(v.hostId)&&!paths.some(a=>a.keys.includes(d.identity)))unknown(p+'.paths','已声明电源曝险未出现在任何输入路径中，补齐接线依赖：'+d.id);
   if(Number.isInteger(v.minimumInputs)&&v.minimumInputs>paths.length&&v.coverage==='declared-complete')error('inputs',p+'.minimumInputs','最低输入数超过声明的全部输入数量，先修正设备要求或漏项。');
   hostMap.set(v.hostId,{...v,paths,complete:r.issues.length===start&&paths.every(a=>a.complete)});
  }
  if(c.hostIds.some(id=>!hostMap.has(id)))unknown('$.hosts','须覆盖当前全部主机，包括未受此电源中断影响的主机，以核对共同上游负载。');
  const allComplete=common&&hostMap.size===c.hostIds.length&&[...hostMap.values()].every(v=>v.complete)&&[...resourceMap.values()].every(v=>v.complete),seenCases=new Set();
  for(const [i,v]of input.cases.entries()){
   const p='$.cases['+i+']';if(!fields(v,['scenarioId','source','switching','backgroundCoverage','background','allocations'],p))continue;
   if(!text(v.scenarioId)||seenCases.has(v.scenarioId)){error('case-id',p,'场景须唯一引用当前共享作用域的场景ID。');continue;}seenCases.add(v.scenarioId);
   const sc=sr.cases.find(s=>s.id===v.scenarioId);if(!sc){error('case-ref',p,'当前共享场景不存在。');continue;}
   if(sc.domainIds.some(id=>domains.get(id)?.kind!=='power')){unknown(p,'本批仅分析纯电源中断场景；网络、城市及混合场景失效影响继续待评估。');continue;}
   const start=r.issues.length,failed=new Set(sc.domainIds.map(id=>domains.get(id).identity)),background=new Map(),allocations=new Map();
   if(!sc.complete)unknown(p,'所选电源作用域范围或来源未齐，供电条件保持未知。');
   if(!text(v.source))unknown(p+'.source','补充此电源中断、分配及完整外部负载的演练/评审来源。');
   if(v.backgroundCoverage==='unknown'||v.backgroundCoverage==null)unknown(p+'.backgroundCoverage','声明外部背景负载的范围完整性；未覆盖的负载不能按零处理。');else if(v.backgroundCoverage!=='declared-complete')error('background-coverage',p+'.backgroundCoverage','只接受unknown/declared-complete。');
   if(v.switching==='unknown')unknown(p+'.switching','尚无对应中断与负载下的切换/带载声明，数值充足也不表示持续运行。');else if(v.switching!=='declared-tested')error('switching',p+'.switching','只接受unknown/declared-tested；声明测试不认证真实切换。');
   if(!arr(v.background)||v.background.length>LIMITS.resources||!arr(v.allocations)||v.allocations.length>LIMITS.paths){error('budget',p,'背景及输入分配须为显式清单，并受4000/10000项工具保护。');continue;}
   for(const a of v.background){if(!fields(a,['resourceId','watts'],p+'.background'))continue;if(!resourceMap.has(a.resourceId)||background.has(a.resourceId))error('background-ref',p,'每个供电资源的外部背景负载须唯一引用。');else{background.set(a.resourceId,a.watts);if(a.watts==null)unknown(p+'.background','外部背景负载未知，0必须显式且有来源。');else if(!watts(a.watts))error('watts',p,'背景负载须为非负W。');}}
   for(const a of v.allocations){if(!fields(a,['pathId','watts'],p+'.allocations'))continue;if(!pathMap.has(a.pathId)||allocations.has(a.pathId))error('allocation-ref',p,'每个输入分配须唯一引用当前输入路径。');else{allocations.set(a.pathId,a.watts);if(a.watts==null)unknown(p+'.allocations','输入分配未知，不按0处理。');else if(!watts(a.watts))error('watts',p,'输入分配须为非负W。');}}
   const mapped=[...pathMap.keys()].every(id=>watts(allocations.get(id)))&&[...resourceMap.keys()].every(id=>watts(background.get(id)));
   if(!mapped)unknown(p,'逐路径分配及逐资源外部背景须完整（含显式0）；不输出部分上游利用率。');
   const complete=allComplete&&sc.complete&&r.issues.length===start&&mapped;let shortfall=false;
   const resourceLoad=new Map([...resourceMap].map(([id])=>[id,background.get(id)])),hostRows=[];
   for(const [id,h]of hostMap){
    const surviving=h.paths.filter(a=>!a.keys.some(k=>failed.has(k))),failedPaths=h.paths.filter(a=>!surviving.includes(a));
    const known=h.complete&&sc.complete,remainingMax=known?surviving.reduce((n,a)=>n+a.maxW,0):null,remainingInputs=known?surviving.length:null;
    let gap=known&&(remainingInputs<h.minimumInputs||remainingMax<h.demandW),supplied=null;
    if(mapped){supplied=h.paths.reduce((n,a)=>n+allocations.get(a.id),0);if(h.complete&&supplied>h.demandW+1e-6)error('allocation-total',p,'主机输入分配总和超过目标需求，不能重复计算整机负载：'+id);
     if(h.complete&&supplied<h.demandW-1e-6)gap=true;
     for(const a of h.paths){const w=allocations.get(a.id);if(failedPaths.includes(a)&&w>0)error('failed-allocation',p,'已中断的输入仍分配正负载：'+a.id);if(w>a.maxW)gap=true;for(const resourceId of a.resourceIds||[])if(resourceLoad.has(resourceId))resourceLoad.set(resourceId,resourceLoad.get(resourceId)+w*(a.factors.get(resourceId)??NaN));}
    }
    shortfall=shortfall||gap;hostRows.push({caseId:sc.id,hostId:id,demandW:watts(h.demandW)?h.demandW:null,remainingInputs,remainingMaxW:remainingMax,allocatedW:mapped?supplied:null,localShortfall:!!gap,sharedBudgetShortfall:false,shortfall:!!gap,status:gap?'必要条件有缺口':complete?'声明必要条件齐备，非连续运行证明':'未评估'});
   }
   for(const [id,a]of resourceMap){const load=allComplete&&mapped?resourceLoad.get(id):null,gap=load!=null&&(load>a.capacityW+1e-6||a.keys.some(k=>failed.has(k))&&load>0);shortfall=shortfall||gap;r.resourceRows.push({caseId:sc.id,resourceId:id,capacityW:watts(a.capacityW)?a.capacityW:null,loadW:load,shortfall:!!gap,status:gap?'共同资源带载超限':complete?'声明预算内，非实际供电证明':'未评估'});}
   const overloaded=new Set(r.resourceRows.filter(a=>a.caseId===sc.id&&a.shortfall).map(a=>a.resourceId));
   for(const row of hostRows)if(hostMap.get(row.hostId).paths.some(a=>allocations.get(a.id)>0&&a.resourceIds.some(id=>overloaded.has(id)))){row.sharedBudgetShortfall=true;row.shortfall=true;row.status='共同供电资源有缺口';}
   if(shortfall)unknown(p,'所选电源中断下存在最低输入、输出或共同上游带载缺口；调整接线、有效容量/负载及分配后重核。');
   r.hostRows.push(...hostRows);r.cases.push({id:sc.id,label:sc.label,complete,shortfall,hostCount:hostMap.size,hostsWithNecessaryGaps:hostRows.filter(h=>h.shortfall).length,resourcesWithNecessaryGaps:overloaded.size,status:shortfall?'供电必要条件有缺口':complete?'声明必要条件齐备，非可用性认证':'未评估'});
  }
  if(!input.cases.length)unknown('$.cases','选择明确的纯电源中断场景，不由风险曝险自动推断服务器断电。');
  return finish();
 }
 const headers=['场景','对象类型','对象ID','需求/有效容量W','剩余输入数','剩余输入能力/总负载W','分配W','状态'];
 function tableRows(r){return [...r.hostRows.map(h=>[h.caseId,'主机',h.hostId,h.demandW??'未评估',h.remainingInputs??'未评估',h.remainingMaxW??'未评估',h.allocatedW??'未评估',h.status]),...r.resourceRows.map(h=>[h.caseId,'共同供电资源',h.resourceId,h.capacityW??'未评估','不适用',h.loadW??'未评估','不适用',h.status])];}
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),short=s=>Array.from(String(s)).slice(0,120).join('')+(Array.from(String(s)).length>120?'…':'');
 function html(r){return '<div class="power-condition-review"><strong>供电必要条件</strong><p>'+esc(r.status)+'。'+esc(r.limitation)+'</p><ul>'+r.issues.slice(0,5).map(i=>'<li title="'+esc(i.message)+'">'+esc(short(i.message))+'</li>').join('')+'</ul>'+r.cases.slice(0,5).map(v=>'<p title="'+esc(v.label)+'">'+esc(Array.from(v.label).length>48?Array.from(v.label).slice(0,32).join('')+'…':v.label)+'：'+esc(v.status)+'；主机必要条件缺口 '+v.hostsWithNecessaryGaps+' 台；共同资源缺口 '+v.resourcesWithNecessaryGaps+' 项。</p>').join('')+'<details><summary>全部供电缺项与异常</summary><ul>'+r.issues.map(i=>'<li>'+esc(i.path+'：'+i.message)+'</li>').join('')+'</ul>'+r.hostRows.filter(v=>v.shortfall).map(v=>'<p>'+esc(v.caseId+' / '+v.hostId+'：'+v.status)+'</p>').join('')+r.resourceRows.filter(v=>v.shortfall).map(v=>'<p>'+esc(v.caseId+' / '+v.resourceId+'：'+v.status)+'</p>').join('')+'<p>仍待核验：'+esc(r.pending.join('；'))+'</p></details></div>';}
 const api={SCHEMA,LIMITS,configuration,template,evaluate,withdraw,headers,tableRows,html};root.GoldenDBPowerConditions=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
