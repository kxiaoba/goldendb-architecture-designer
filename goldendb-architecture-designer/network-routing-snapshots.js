/* Post-event declared effective selections only. No live collection, convergence or service proof. */
(function(root){'use strict';
 const failure=root.GoldenDBNetworkFailureConditions||(typeof module==='object'&&module.exports?require('./network-failure-conditions.js'):null);
 const scopes=root.GoldenDBSharedFaultScopes||(typeof module==='object'&&module.exports?require('./shared-fault-scopes.js'):null);
 const json=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null);
 const metadata=root.GoldenDBEvidenceMetadata||(typeof module==='object'&&module.exports?require('./evidence-metadata.js'):null);
 const nativeNetwork=root.GoldenDBComponentNetwork||(typeof module==='object'&&module.exports?require('./component-network.js'):null);
 const SCHEMA='goldendb-network-routing-snapshots-v1',LIMITS={snapshots:20,items:5000,rows:30000,bytes:4*1024*1024};
 const SECTIONS=['hostTables','hostPaths','forwardingTables','gatewayBindings','directPaths','physicalSelections'];
 const arr=v=>Array.isArray(v)&&Object.keys(v).length===v.length,obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v),text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=2048&&!/[\x00-\x1f\x7f]/.test(v),key=(...v)=>JSON.stringify(v);
 const clone=v=>JSON.parse(json.canonical(v)),same=(a,b)=>json.canonical(a)===json.canonical(b);
 function configuration(c,m){return {base:failure.configuration(c,m),currentCases:m?.networkFailureConditions?.cases??null};}
 function template(c,m){return {schema:SCHEMA,configuration:clone(configuration(c,m)),snapshots:[]};}
 function selected(r){return {hostTables:r?.tables??null,hostPaths:r?.paths??null,forwardingTables:r?.forwarding?.tables??null,gatewayBindings:r?.fabric?.gatewayBindings??null,directPaths:r?.fabric?.directPaths??null,physicalSelections:r?.physical?.selections??[]};}
 function withdraw(r,reason='上层材料、故障场景或快照存在红线，已撤销前后对照。'){return {...r,status:'阻断',comparisonComplete:false,snapshots:[],directionRows:[],linkRows:[],changes:[],withdrawal:reason};}
 function evaluate(input,c,m,baselineReport,now=new Date().toISOString()){
  const r={schema:SCHEMA,status:'未评估',comparisonComplete:false,issues:[],snapshots:[],directionRows:[],linkRows:[],changes:[],canDeploy:false,authenticated:false,convergenceProven:false,reachabilityProven:false,partitionProven:false,
   limitation:'仅对照同一故障投影在当前与故障后声明选择下的变化；解除选定路径中断条件不等于收敛成功、业务恢复、数据库可写或RPO/RTO达标。',
   pending:['原始采集真实性与跨设备同窗、持续故障证据','完整故障时序/收敛窗口及实际业务往返验证','未建模转发策略、全局分区与通信覆盖','共享接管容量、GoldenDB确认/选主及独立生产验收']};
  const add=(severity,code,path,message)=>r.issues.push({severity,code:'routing-snapshot-'+code,path,message}),unknown=(p,s)=>add('unknown','missing',p,s),error=(k,p,s)=>add('error',k,p,s);
  const fields=(v,ks,p)=>{if(!obj(v)){error('type',p,'须为对象');return false;}for(const k of Object.keys(v))if(!ks.includes(k))error('field',p+'.'+k,'未知字段；不能改库存、端点、故障标签或手填已恢复。');return true;};
  const finish=()=>{if(r.issues.some(i=>i.severity==='error'))return withdraw(r);r.comparisonComplete=r.issues.length===0&&r.snapshots.length>0&&r.snapshots.every(s=>s.complete);r.status=r.comparisonComplete?'声明快照对照齐备，实际恢复未认证':'未评估';return r;};
  if(input==null){unknown('$','尚未导入故障后有效选路快照；不复制正常选择后宣称已恢复。');return finish();}
  if(!failure||!scopes||!json||!metadata||!nativeNetwork){unknown('$','网络投影、作用域、绑定或证据模块未完整加载。');return finish();}
  try{if(new TextEncoder().encode(json.canonical(input)).length>LIMITS.bytes)throw Error();}catch{error('budget','$','须为完整有限JSON且不超过4MiB工具规模保护，非产品上限。');return finish();}
  if(!fields(input,['schema','configuration','snapshots'],'$'))return finish();
  if(input.schema!==SCHEMA)error('schema','$.schema','不支持此选路快照材料版本。');
  if(!arr(input.snapshots)||input.snapshots.length>LIMITS.snapshots){error('budget','$.snapshots','最多20份快照为工具保护；不输出部分成功，非产品上限。');return finish();}
  const links=m?.connectivity?.links;if(!arr(links)||!links.length||links.length>5000||links.length*input.snapshots.length*3>LIMITS.rows){error('budget','$context','当前连接目录缺失或超过5000连接/30000投影行工具预算。');return finish();}
  if(input.configuration==null)unknown('$.configuration','缺少当前设计、故障场景与完整基线选择的绑定。');else if(!same(input.configuration,configuration(c,m)))error('binding','$.configuration','基线设计、场景、网络或证据已变，旧故障后快照不能沿用。');
  const baseline=baselineReport||failure.evaluate(m.networkFailureConditions,c,m,null,null,now);
  if(baseline.status==='阻断'){error('baseline','$baseline','基线网络中断投影已阻断，先修正现有材料。');return finish();}
  if(!baseline.analysisComplete)unknown('$baseline','基线网络中断投影仍有未知项，不能作完整前后对照。');
  const common=r.issues.length===0&&input.configuration!=null,seenIds=new Set(),seenCases=new Set(),seenEvents=new Set(),time=metadata.instant(now),baseSections=selected(m.connectivity.routing);
  for(const [i,s]of input.snapshots.entries()){
   const p='$.snapshots['+i+']',start=r.issues.length;
   if(!fields(s,['id','scenarioId','eventId','runId','source','failureAt','captureStart','captureEnd','failureState','evidenceIds','selections','changes'],p))continue;
   if(!text(s.id)||seenIds.has(s.id)||!text(s.scenarioId)||seenCases.has(s.scenarioId)||!text(s.eventId)||seenEvents.has(s.eventId)){error('identity',p,'快照/事件ID须唯一；每个场景当前仅接受一份明确观测快照，时序序列另行核对。');continue;}seenIds.add(s.id);seenCases.add(s.scenarioId);seenEvents.add(s.eventId);
   const baseCase=m.networkFailureConditions?.cases?.find(v=>v.scenarioId===s.scenarioId),before=baseline.cases.find(v=>v.id===s.scenarioId);
   if(!baseCase||!before){error('case',p,'快照必须引用当前已核对的同一纯网络故障场景。');continue;}
   if(!text(s.runId)||!text(s.source))unknown(p,'补充同次采集runId及故障、持续状态、全设备快照和变更范围的原始定位。');
   const failureAt=metadata.instant(s.failureAt),captureStart=metadata.instant(s.captureStart),captureEnd=metadata.instant(s.captureEnd);
   if([s.failureAt,s.captureStart,s.captureEnd].some(v=>v==null))unknown(p,'补充故障时点及全部设备快照的UTC采集起止时间。');else if(![time,failureAt,captureStart,captureEnd].every(Number.isFinite)||failureAt>captureStart||captureStart>captureEnd||captureEnd>time)error('time',p,'须为有效UTC且故障时点≤采集开始≤采集结束≤检查时间。');
   if(s.failureState==='unknown'||s.failureState==null)unknown(p+'.failureState','采集窗口内故障是否持续未知，不能当作同故障条件对照。');else if(s.failureState!=='declared-active')error('failure-state',p+'.failureState','本批只接受declared-active持续故障声明；故障已修复不能冒充重选路恢复。');
   for(const issue of metadata.audit(s.evidenceIds,m,now,['inventory','network','ha'],p+'.evidenceIds'))add(issue.severity,issue.code,issue.path,issue.message);
   if(arr(s.evidenceIds))for(const id of s.evidenceIds){const e=m.evidence?.find(e=>e.id===id);if(e&&['network','ha'].includes(e.category)){if(m.networkFailureConditions.evidenceIds?.includes(id))error('proof-reuse',p+'.evidenceIds','故障后网络/HA采集须使用独立材料引用，不能只复用正常基线证明。');if(Number.isFinite(captureEnd)&&metadata.instant(e.collectedAt)<captureEnd)error('proof-window',p+'.evidenceIds','所引用网络/HA材料采集时间早于完整快照窗口，不能证明本次故障后采集。');}}
   let completeSelections=fields(s.selections,SECTIONS,p+'.selections');const postSections={},expected=new Map();
   for(const section of SECTIONS){const values=s.selections?.[section],original=baseSections[section];if(values==null){unknown(p+'.selections.'+section,'须提供本次完整有效选择清单，不能把缺失当沿用正常配置。');completeSelections=false;continue;}
    if(!arr(values)||values.length>LIMITS.items||values.some(v=>!obj(v)||!text(v.id))||new Set(values.map(v=>v.id)).size!==values.length){error('selection-list',p+'.selections.'+section,'须为最多5000项且ID唯一的完整清单，5000为工具保护。');completeSelections=false;continue;}
    postSections[section]=values;const a=new Map((Array.isArray(original)?original:[]).map(v=>[v.id,v])),b=new Map(values.map(v=>[v.id,v]));
    for(const id of new Set([...a.keys(),...b.keys()]))if(!a.has(id)||!b.has(id)||!same(a.get(id),b.get(id)))expected.set(key(section,id),{section,id,action:!a.has(id)?'新增':!b.has(id)?'删除':'修改'});
   }
   const declared=new Map();if(!arr(s.changes)||s.changes.length>LIMITS.items)error('changes',p+'.changes','变更须为最多5000项显式清单，无变更也填空数组。');else for(const change of s.changes){if(!fields(change,['section','id','source'],p+'.changes'))continue;const k=key(change.section,change.id);if(!SECTIONS.includes(change.section)||!text(change.id)||declared.has(k))error('changes',p+'.changes','变更须唯一对应受支持的选择区及ID。');else{declared.set(k,change);if(!text(change.source))unknown(p+'.changes','补充逐项变更来源/定位。');}}
   if(completeSelections&&(expected.size!==declared.size||[...expected.keys()].some(k=>!declared.has(k))))error('changes-mismatch',p+'.changes','声明变更与逐项比较不一致，存在漏报或虚报；不允许隐藏额外选路变化。');
   for(const [k,v]of expected)r.changes.push({snapshotId:s.id,scenarioId:s.scenarioId,...v,source:declared.get(k)?.source??null});
   let post=null,postDiagnostic=[];
   if(completeSelections&&common&&r.issues.length===start){
    // Derive a read-only view from strictly bounded selection arrays. Inventory, endpoints,
    // flow demand and fault tags remain the original objects; no imported approval is upgraded.
    const view={...m,connectivity:clone(m.connectivity),sharedFaultScopes:clone(m.sharedFaultScopes)},routing=view.connectivity.routing;
    routing.tables=clone(postSections.hostTables);routing.paths=clone(postSections.hostPaths);routing.forwarding.tables=clone(postSections.forwardingTables);routing.fabric.gatewayBindings=clone(postSections.gatewayBindings);routing.fabric.directPaths=clone(postSections.directPaths);routing.physical.selections=clone(postSections.physicalSelections);
    view.sharedFaultScopes.configuration=scopes.configuration(c,view);
    const projection={...m.networkFailureConditions,evidenceIds:clone(s.evidenceIds),cases:[clone(baseCase)]};projection.configuration=failure.configuration(c,view);
    let nativePost=null;
    try{nativePost=nativeNetwork.evaluate(view.connectivity,c,view.infrastructure,view.design.targetVersion,view.evidence);post=failure.evaluate(projection,c,view,null,nativePost,now);}catch{post=null;unknown(p,'故障后原生选路材料无法完整解析，不能按局部成功认定恢复。');}
    if(!post?.analysisComplete){postDiagnostic=(nativePost?.issues?.length?nativePost.issues:post?.issues||[]).map(v=>({severity:v.severity,code:v.code,path:v.path,message:v.message}));unknown(p,'故障后声明路径存在红线或未知项，后值保持未评估；不能自动选备用或认证恢复。');}
   }
   const ready=common&&r.issues.length===start&&post?.analysisComplete===true,afterDirections=new Map((post?.directionRows||[]).map(v=>[key(v.linkId,v.direction),v])),afterLinks=new Map((post?.linkRows||[]).map(v=>[v.linkId,v]));
   const classify=(a,b)=>a==null||b==null?'未评估':a&&!b?'解除选定路径中断条件（非恢复证明）':!a&&b?'新增选定路径中断条件':a?'仍命中所列中断域':'前后均未列中断（非可达证明）';
   const dirRows=baseline.directionRows.filter(v=>v.caseId===s.scenarioId).map(v=>{const after=afterDirections.get(key(v.linkId,v.direction)),b=ready?after?.interrupted??null:null;return {snapshotId:s.id,scenarioId:s.scenarioId,linkId:v.linkId,direction:v.direction,before:v.interrupted,after:b,pathChanged:ready&&after?!same([v.adjacencyIds,v.pathIds],[after?.adjacencyIds,after?.pathIds]):null,beforePaths:v.pathIds,afterPaths:ready?after?.pathIds??[]:[],status:classify(v.interrupted,b)};});
   const linkRows=baseline.linkRows.filter(v=>v.caseId===s.scenarioId).map(v=>{const b=ready?afterLinks.get(v.linkId)?.roundTripInterrupted??null:null;return {snapshotId:s.id,scenarioId:s.scenarioId,linkId:v.linkId,before:v.roundTripInterrupted,after:b,status:classify(v.roundTripInterrupted,b)};});
   const complete=ready&&dirRows.length===links.length*2&&linkRows.length===links.length&&dirRows.every(v=>v.after!==null)&&linkRows.every(v=>v.after!==null);
   const counts=rows=>({removed:rows.filter(v=>v.before&&!v.after).length,added:rows.filter(v=>!v.before&&v.after).length,remaining:rows.filter(v=>v.before&&v.after).length,unlisted:rows.filter(v=>!v.before&&!v.after).length});
   r.directionRows.push(...dirRows);r.linkRows.push(...linkRows);r.snapshots.push({id:s.id,scenarioId:s.scenarioId,eventId:s.eventId,runId:s.runId,captureStart:s.captureStart,captureEnd:s.captureEnd,complete,changedItems:expected.size,links:complete?counts(linkRows):null,directions:complete?counts(dirRows):null,postDiagnostic,status:complete?'声明快照条件对照齐备，实际恢复未认证':'未评估'});
  }
  if(!input.snapshots.length)unknown('$.snapshots','补充同一设计、故障事件及明确采集窗口的故障后快照；不自动填充正常选择。');return finish();
 }
 const flag=v=>v==null?'未评估':v?'命中中断':'未列中断',headers=['快照','场景','连接','当前选择故障投影','故障后选择故障投影','条件变化'];
 const tableRows=r=>r.linkRows.map(v=>[v.snapshotId,v.scenarioId,v.linkId,flag(v.before),flag(v.after),v.status]);
 const directionHeaders=['快照','场景','连接','方向','当前投影','故障后投影','路径变化','当前活动路径','故障后活动路径','条件变化'];
 const directionTableRows=r=>r.directionRows.map(v=>[v.snapshotId,v.scenarioId,v.linkId,v.direction,flag(v.before),flag(v.after),v.pathChanged==null?'未评估':v.pathChanged?'是':'否',v.beforePaths.join(' / '),v.afterPaths.join(' / '),v.status]);
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),short=s=>Array.from(String(s)).slice(0,80).join('')+(Array.from(String(s)).length>80?'…':'');
 function html(r){return '<div class="routing-snapshot-review"><strong>故障后选路快照对照</strong><p>'+esc(r.status)+'。'+esc(r.limitation)+'</p><ul>'+r.issues.slice(0,5).map(i=>'<li>'+esc(short(i.message))+'</li>').join('')+'</ul>'+r.snapshots.slice(0,5).map(s=>'<p title="'+esc(s.id)+'">'+esc(short(s.id))+'：变更 '+s.changedItems+' 项；连接中断条件解除 '+(s.links?.removed??'未评估')+'，新增 '+(s.links?.added??'未评估')+'，仍命中 '+(s.links?.remaining??'未评估')+'；方向新增 '+(s.directions?.added??'未评估')+'。实际恢复未认证。</p>').join('')+'<details><summary>全部快照缺项与新增中断</summary><ul>'+r.issues.map(i=>'<li>'+esc(i.path+'：'+i.message)+'</li>').join('')+'</ul>'+r.directionRows.filter(v=>v.after===true).map(v=>'<p>'+esc(v.snapshotId+' / '+v.linkId+' / '+v.direction+'：'+v.status)+'</p>').join('')+r.snapshots.flatMap(s=>s.postDiagnostic.slice(0,10).map(d=>'<p>'+esc(s.id+'：'+d.message)+'</p>')).join('')+'<p>仍待核验：'+esc(r.pending.join('；'))+'</p></details></div>';}
 const api={SCHEMA,LIMITS,SECTIONS,configuration,template,selected,evaluate,withdraw,headers,tableRows,directionHeaders,directionTableRows,html};root.GoldenDBNetworkRoutingSnapshots=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
