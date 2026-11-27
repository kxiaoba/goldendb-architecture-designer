/* Native selected-path interruption only. No new FIB engine, convergence or quorum model. */
(function(root){'use strict';
 const scopes=root.GoldenDBSharedFaultScopes||(typeof module==='object'&&module.exports?require('./shared-fault-scopes.js'):null);
 const json=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null);
 const metadata=root.GoldenDBEvidenceMetadata||(typeof module==='object'&&module.exports?require('./evidence-metadata.js'):null);
 const network=root.GoldenDBComponentNetwork||(typeof module==='object'&&module.exports?require('./component-network.js'):null);
 const SCHEMA='goldendb-network-failure-conditions-v1',LIMITS={cases:100,links:5000,rows:30000,visits:200000,bytes:4*1024*1024};
 const arr=v=>Array.isArray(v)&&Object.keys(v).length===v.length,obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v),text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=2048&&!/[\x00-\x1f\x7f]/.test(v);
 const ids=v=>arr(v)&&v.every(text)&&new Set(v).size===v.length,key=(...v)=>JSON.stringify(v),same=(a,b)=>json.canonical(a)===json.canonical(b);
 function configuration(c,m){return {base:scopes.configuration(c,m),sharedFaultScopes:m?.sharedFaultScopes??null,connectivity:m?.connectivity??null};}
 function template(c,m){return {schema:SCHEMA,configuration:JSON.parse(json.canonical(configuration(c,m))),evidenceIds:[],cases:[]};}
 function withdraw(r,reason='上层材料、网络路径或作用域存在红线，已撤销选定路径中断计数。'){return {...r,status:'阻断',analysisComplete:false,cases:[],directionRows:[],linkRows:[],withdrawal:reason};}
 function evaluate(input,c,m,scopeReport,computedNetwork,now=new Date().toISOString()){
  const r={schema:SCHEMA,status:'未评估',analysisComplete:false,issues:[],cases:[],directionRows:[],linkRows:[],canDeploy:false,authenticated:false,reachabilityProven:false,partitionProven:false,
   limitation:'仅在固定当前选路/物理路径、所列原生网络域中断的假设下核对逐连接正反向路径；未列中断不等于可达，中断也不等于节点或选票丢失。',
   pending:['故障后有效FIB、重选路径、收敛时间与完整转发策略','实际ARP/ND、ACL/会话/NAT/隧道及业务连通性','组件通信矩阵完整性、全局网络分区及GoldenDB选主/可写','共享带宽、接管容量、原始真实性、RPO/RTO与独立验收']};
  const add=(severity,code,path,message)=>r.issues.push({severity,code:'network-failure-'+code,path,message}),unknown=(p,s)=>add('unknown','missing',p,s),error=(k,p,s)=>add('error',k,p,s);
  const fields=(v,allowed,p)=>{if(!obj(v)){error('type',p,'须为对象');return false;}for(const k of Object.keys(v))if(!allowed.includes(k))error('field',p+'.'+k,'未知字段；不能导入手填可达、分区、存活或选主成功。');return true;};
  const finish=()=>{if(r.issues.some(i=>i.severity==='error'))return withdraw(r);r.analysisComplete=r.issues.length===0&&r.cases.length>0&&r.cases.every(v=>v.complete);r.status=r.analysisComplete?'声明选定路径结果齐备，故障后可达未评估':'未评估';return r;};
  if(input==null){unknown('$','尚未导入选定网络域中断场景；不从曝险主机数量推断连接中断或副本丢失。');return finish();}
  if(!scopes||!json||!metadata||!network){unknown('$','作用域、绑定、证据或原生网络检查模块未完整加载。');return finish();}
  try{if(new TextEncoder().encode(json.canonical(input)).length>LIMITS.bytes)throw Error();}catch{error('budget','$','须为完整有限JSON且不超过4MiB工具规模保护，非产品上限。');return finish();}
  if(!fields(input,['schema','configuration','evidenceIds','cases'],'$'))return finish();
  if(input.schema!==SCHEMA)error('schema','$.schema','不支持此网络中断材料版本。');
  if(!ids(c?.hostIds)||!c.hostIds.length||c.hostIds.length>2000){error('context','$context','当前唯一主机目录缺失或超过2000台工具预算。');return finish();}
  if(!arr(input.cases)||input.cases.length>LIMITS.cases){error('budget','$.cases','最多100场景为工具保护，非产品上限。');return finish();}
  const links=m?.connectivity?.links;
  if(!arr(links)||!links.length||links.length>LIMITS.links||!ids(links.map(v=>v?.id))||links.length*input.cases.length*3>LIMITS.rows){error('catalog','$.configuration.connectivity.links','当前连接目录须完整唯一，最多5000连接/30000投影行为工具预算；不输出部分成功。');return finish();}
  if(input.configuration==null)unknown('$.configuration','缺少当前设计、完整通信/选路/物理目录、作用域及证据绑定。');else if(!same(input.configuration,configuration(c,m)))error('binding','$.configuration','设计、通信矩阵、选路/活动路径、物理/作用域或证据已变，旧网络中断材料失效。');
  for(const i of metadata.audit(input.evidenceIds,m,now,['inventory','network','ha'],'$.evidenceIds'))add(i.severity,i.code,i.path,i.message);
  const sr=scopeReport||scopes.evaluate(m?.sharedFaultScopes,c,m,now);
  if(sr.status==='阻断'){error('scope','$scope','共享作用域已阻断，不能继续核对网络中断。');return finish();}
  let nr=computedNetwork;
  try{if(!nr)nr=network.evaluate(m.connectivity,c,m.infrastructure,m.design.targetVersion,m.evidence);}catch{error('native','$network','原生连接、选路或物理材料无法完整解析，请修正目录；未生成局部路径结论。');return finish();}
  if(!arr(nr?.issues)||!arr(nr?.rows)){error('native','$network','缺少完整原生网络检查结果。');return finish();}
  if(nr.issues.some(i=>i.severity==='error')){error('native','$network','原生组件、监听、选路、逐跳、物理或MTU目录存在红线；先修正已有网络诊断。');return finish();}
  if(nr.issues.length)unknown('$network','原生网络目录仍有缺项；不把局部路径当完整故障后可达性。');
  const common=r.issues.length===0&&input.configuration!=null,domains=new Map((sr.domains||[]).map(d=>[d.id,d])),native=m.connectivity.routing?.physical,phys=new Map(),directions=new Map(),flows=new Map((m.infrastructure?.flows||[]).map(f=>[f.id,f]));
  for(const row of nr.rows){if(row.category==='network-physical'&&text(row.adjacencyId)){if(phys.has(row.adjacencyId))error('computed','$network','同一邻接存在重复活动物理结果，不能任选。');else phys.set(row.adjacencyId,row);}if(row.category==='network-mtu'&&text(row.linkId)){const k=key(row.linkId,row.direction);if(directions.has(k))error('computed','$network','同一连接方向存在重复端到端结果。');else directions.set(k,row);}}
  const nativeIds=new Set((native?.faultDomains||[]).map(d=>d.id)),nativeIdentities=Array.isArray(native?.identities?.domains)?native.identities.domains:[],seen=new Set();let visits=0;
  for(const [index,v]of input.cases.entries()){
   const p='$.cases['+index+']';if(!fields(v,['scenarioId','source','model','linkIds'],p))continue;
   if(!text(v.scenarioId)||seen.has(v.scenarioId)){error('case-id',p,'场景须唯一引用当前共享作用域的场景ID。');continue;}seen.add(v.scenarioId);
   const sc=sr.cases.find(s=>s.id===v.scenarioId);if(!sc){error('case-ref',p,'当前共享场景不存在。');continue;}
   if(sc.domainIds.some(id=>domains.get(id)?.kind!=='network')){unknown(p,'本批只检查纯网络域中断；电源、城市及混合影响继续未评估。');continue;}
   const start=r.issues.length;
   if(v.model==='unknown')unknown(p+'.model','中断后路径选择假设未明确。');else if(v.model!=='fixed-selection')error('model',p+'.model','本批仅支持fixed-selection固定当前选路，不能假定自动重选、ECMP或成功切换。');
   if(!text(v.source))unknown(p+'.source','补充所列原生网络域资源中断及固定当前选路假设的来源、范围与适用时点。');
   if(!sc.complete)unknown(p,'共享网络域范围及来源未齐。');
   if(!ids(v.linkIds))error('links',p+'.linkIds','连接引用须为显式不重复ID数组。');else{if(v.linkIds.some(id=>!links.some(l=>l.id===id)))error('links',p+'.linkIds','引用当前目录以外的连接。');if(links.some(l=>!v.linkIds.includes(l.id)))unknown(p+'.linkIds','须覆盖当前全部声明连接，不能挑选容易通过的连接；不把未声明连接视为不存在。');}
   const faultIds=new Set();
   for(const id of sc.domainIds){const d=domains.get(id),raw=m.sharedFaultScopes.domains.find(x=>x.id===id);if(links.some(l=>!d.purposes.includes(flows.get(l.flowId)?.purpose)))unknown(p,'某个网络域用途未覆盖全部当前连接；未覆盖用途不能判为未受影响。');
    if(!raw?.physicalDomainIds?.length)unknown(p,'网络域尚未对齐现有物理故障域目录。');
    for(const nativeId of raw?.physicalDomainIds||[]){if(!nativeIds.has(nativeId))error('native-domain',p,'引用的原生故障域不存在。');else faultIds.add(nativeId);}
    const identity=json.canonical(d.identity);for(const binding of nativeIdentities)if(binding?.subject?.kind==='domain'&&json.canonical([binding.identity?.namespace??null,binding.identity?.value??null])===identity)faultIds.add(binding.subject.id);
   }
   const ready=common&&sc.complete&&r.issues.length===start&&v.model==='fixed-selection',localDirections=[],localLinks=[];
   for(const link of links){const pair=[];
    for(const side of ['forward','reverse']){
     const trace=directions.get(key(link.id,side)),hits=[],pathIds=[],adjacencyIds=Array.isArray(trace?.adjacencyIds)?trace.adjacencyIds:[];let valid=ready;
     const local=trace?.status==='本机通信，不适用网络MTU';
     if(!local&&trace?.status!=='声明端到端MTU待实测')valid=false;
     if(!local&&!adjacencyIds.length)valid=false;
     for(const adjacencyId of adjacencyIds){if(++visits>LIMITS.visits){error('budget',p,'路径投影超过200000次工具保护；非产品上限，不输出部分结果。');return finish();}const row=phys.get(adjacencyId);if(!row||row.status!=='声明物理路径待实测'||!row.selected||!text(row.pathId)||!ids(row.faultDomainIds)){valid=false;continue;}pathIds.push(row.pathId);for(const id of row.faultDomainIds){if(++visits>LIMITS.visits){error('budget',p,'邻接及故障域标签核对超过200000次工具保护，不输出部分结果；非产品上限。');return finish();}if(faultIds.has(id))hits.push(id);}}
     const row={caseId:sc.id,linkId:link.id,direction:side,sourceEndpointId:side==='forward'?link.sourceEndpointId:link.targetEndpointId,targetEndpointId:side==='forward'?link.targetEndpointId:link.sourceEndpointId,purpose:flows.get(link.flowId)?.purpose??null,adjacencyIds,pathIds,hitDomainIds:[...new Set(hits)],interrupted:valid?hits.length>0:null,status:!valid?'未评估':hits.length?'固定选定路径中断（条件模型）':local?'本机路径未列网络中断，非进程可用证明':'选定路径未列中断，非可达证明'};
     if(!valid){row.hitDomainIds=[];row.pathIds=[];}pair.push(row);localDirections.push(row);
    }
    const assessed=pair.every(d=>d.interrupted!==null),cut=assessed?pair.some(d=>d.interrupted):null;
    localLinks.push({caseId:sc.id,linkId:link.id,purpose:flows.get(link.flowId)?.purpose??null,forwardInterrupted:pair[0].interrupted,reverseInterrupted:pair[1].interrupted,roundTripInterrupted:cut,status:!assessed?'未评估':cut?'固定选定往返路径中断，重选路未评估':'选定往返未列中断，非业务可达证明'});
   }
   const complete=ready&&localLinks.every(l=>l.roundTripInterrupted!==null);
   if(!complete)unknown(p,'部分方向或场景条件未知，场景中断总数保留未评估。');
   r.directionRows.push(...localDirections);r.linkRows.push(...localLinks);r.cases.push({id:sc.id,label:sc.label,complete,declaredLinks:links.length,interruptedLinks:complete?localLinks.filter(l=>l.roundTripInterrupted).length:null,interruptedDirections:complete?localDirections.filter(d=>d.interrupted).length:null,uninterruptedSelectedLinks:complete?localLinks.filter(l=>!l.roundTripInterrupted).length:null,status:complete?'当前选择条件结果齐备，重选路/实际可达未评估':'未评估'});
  }
  if(!input.cases.length)unknown('$.cases','选择明确的纯网络域中断场景，逐连接/逐向复核；不自动模拟全局分区。');return finish();
 }
 const headers=['场景','连接','用途','正向选定路径中断','返回选定路径中断','往返选定路径中断','状态'],flag=v=>v===null?'未评估':v?'是（条件模型）':'未列中断';
 const tableRows=r=>r.linkRows.map(v=>[v.caseId,v.linkId,v.purpose??'未评估',flag(v.forwardInterrupted),flag(v.reverseInterrupted),flag(v.roundTripInterrupted),v.status]);
 const directionHeaders=['场景','连接','方向','用途','逻辑邻接','活动物理路径','命中原生故障域','选定路径中断','状态'];
 const directionTableRows=r=>r.directionRows.map(v=>[v.caseId,v.linkId,v.direction,v.purpose??'未评估',v.adjacencyIds.join(' / '),v.pathIds.join(' / '),v.hitDomainIds.join(' / '),flag(v.interrupted),v.status]);
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),short=(s,n)=>Array.from(String(s)).slice(0,n).join('')+(Array.from(String(s)).length>n?'…':'');
 function html(r){return '<div class="network-failure-review"><strong>选定网络路径中断</strong><p>'+esc(r.status)+'。'+esc(r.limitation)+'</p><ul>'+r.issues.slice(0,5).map(i=>'<li title="'+esc(i.message)+'">'+esc(short(i.message,140))+'</li>').join('')+'</ul>'+r.cases.slice(0,5).map(c=>'<p title="'+esc(c.label)+'">'+esc(short(c.label,36))+'：声明连接 '+c.declaredLinks+'；选定往返中断 '+(c.interruptedLinks??'未评估')+'，方向中断 '+(c.interruptedDirections??'未评估')+'。实际可达/全局分区未评估。</p>').join('')+'<details><summary>全部网络缺项与中断方向</summary><ul>'+r.issues.map(i=>'<li>'+esc(i.path+'：'+i.message)+'</li>').join('')+'</ul>'+r.directionRows.filter(d=>d.interrupted===true).map(d=>'<p>'+esc(d.caseId+' / '+d.linkId+' / '+d.direction+'：'+d.status+'；'+d.hitDomainIds.join(' / '))+'</p>').join('')+'<p>仍待核验：'+esc(r.pending.join('；'))+'</p></details></div>';}
 const api={SCHEMA,LIMITS,configuration,template,evaluate,withdraw,headers,tableRows,directionHeaders,directionTableRows,html};root.GoldenDBNetworkFailureConditions=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
