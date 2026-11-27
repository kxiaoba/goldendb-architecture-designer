/* Read-only membership declarations; no vendor election/commit algorithm is inferred. */
(function(root){'use strict';
 const json=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null);
 const versions=root.GoldenDBVersionCapabilities||(typeof module==='object'&&module.exports?require('./version-capabilities.js'):null);
 const evidenceMetadata=root.GoldenDBEvidenceMetadata||(typeof module==='object'&&module.exports?require('./evidence-metadata.js'):null);
 const SCHEMA='goldendb-component-membership-v1',LIMITS={groups:2000,members:10000,rows:30000,bytes:4*1024*1024};
 const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v),arr=v=>Array.isArray(v)&&Object.keys(v).length===v.length;
 const text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=5000&&!/[\x00-\x1f\x7f]/.test(v);
 const unique=v=>arr(v)&&v.every(text)&&new Set(v).size===v.length;
 const same=(a,b)=>json.canonical(a)===json.canonical(b),clone=v=>JSON.parse(json.canonical(v));
 const exact=(a,b)=>unique(a)&&unique(b)&&a.length===b.length&&a.every(v=>b.includes(v));
 function instant(s){if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(s))return NaN;const n=Date.parse(s);return Number.isFinite(n)&&new Date(n).toISOString()===(s.length===20?s.slice(0,-1)+'.000Z':s)?n:NaN;}
 function configuration(c,m){return {design:{id:m?.design?.id??null,revision:m?.design?.revision??null,environmentId:m?.design?.environmentId??null,productId:m?.design?.productId??null,targetVersion:m?.design?.targetVersion??null,entry:c?.entry??null},snapshot:c?.snapshot??null,replicaGroups:c?.replicaGroups??null,components:c?.components??null,topology:m?.topology??null,evidence:m?.evidence??null,resources:c?.performanceInstances??null};}
 function template(c,m){
  const catalog=Array.isArray(c?.replicaGroups)?c.replicaGroups:[],types=[...new Set(catalog.filter(g=>g.type!=='MGR').map(g=>g.type))];
  return {schema:SCHEMA,configuration:clone(configuration(c,m)),evidenceIds:[],
   managementCatalog:catalog.some(g=>g.type==='MGR')?{source:null,serviceIds:null}:null,
   policies:types.map(type=>({id:'POLICY-'+type,type,serviceId:null,source:null,teamRule:null,electionRule:null,confirmationRule:null,fencingRule:null,evidenceIds:[]})),
   groups:catalog.filter(g=>g.type!=='MGR').map(g=>({id:g.id,type:g.type,serviceId:null,policyId:'POLICY-'+g.type,memberSource:null,observedAt:null,
    members:(c.components||[]).filter(x=>x.type===g.type&&x.group===g.id).map(x=>({instanceId:x.id,runtimeMemberId:null,voter:null,promotionEligible:null})),
    arbitration:{state:'unknown',source:null,members:null}}))};
 }
 function withdraw(r,reason='上层材料阻断；成员声明不能作为可用选主或接管依据。'){
  return {...r,status:'阻断',declarationsMatched:false,groups:r.groups.map(g=>({...g,declarationsMatched:false,declaredVoters:null,declaredArbiters:null,declaredEligible:null,members:[],arbiters:[]})),withdrawal:reason};
 }
 function evaluate(input,c,m,now=new Date().toISOString()){
  const r={schema:SCHEMA,status:'未评估',issues:[],groups:[],declarationsMatched:false,canDeploy:false,authenticated:false,electionStatus:'未评估',limitation:'只核对声明目录、绑定和来源；未认证原文/实际配置，不推导选主、可写、确认点或RPO/RTO。'};
  const add=(severity,code,path,message)=>r.issues.push({severity,code:'membership-'+code,path,message});
  const unknown=(p,s)=>add('unknown','missing',p,s),error=(k,p,s)=>add('error',k,p,s);
  const finish=()=>{if(r.issues.some(i=>i.severity==='error'))return withdraw(r);r.declarationsMatched=!!r.groups.length&&!r.issues.length;r.status=r.declarationsMatched?'声明成员已核对，选主未认证':'未评估';return r;};
  const fields=(v,keys,p)=>{if(!obj(v)){error('type',p,'须为对象。');return false;}for(const k of Object.keys(v))if(!keys.includes(k))error('field',p+'.'+k,'未知字段，不能手填批准、选主成功或可写状态。');return true;};
  if(input==null){unknown('$','未导入分组件成员声明；实际投票、仲裁、TEAM、确认与管理子服务继续待核。');return finish();}
  if(!json||!versions||!evidenceMetadata){unknown('$','成员核对依赖模块未加载。');return finish();}
  try{if(new TextEncoder().encode(json.canonical(input)).length>LIMITS.bytes)throw Error();}catch{error('budget','$','须为有限完整JSON且不超过4MiB工具规模保护；非产品上限，不输出部分结果。');return finish();}
  if(!fields(input,['schema','configuration','evidenceIds','managementCatalog','policies','groups'],'$'))return finish();
  if(input.schema!==SCHEMA)error('schema','$.schema','成员声明版本不支持。');
  const catalog=c?.replicaGroups,components=c?.components,hosts=c?.hostIds,time=instant(now),design=m?.design;
  if(!arr(catalog)||!catalog.length||!arr(components)||!unique(components.map(x=>x?.id))||!unique(hosts)||!Number.isFinite(time)){
   error('context','$context','缺少当前完整期望组/实例/主机目录或有效检查时间，不能从实际少落的实例反推期望。');return finish();
  }
  if(catalog.length>LIMITS.groups||components.length>LIMITS.members||!arr(input.groups)||input.groups.length>LIMITS.groups||!arr(input.policies)||input.policies.length>LIMITS.groups||input.groups.reduce((n,g)=>n+(Array.isArray(g?.members)?g.members.length:0)+(Array.isArray(g?.arbitration?.members)?g.arbitration.members.length:0),0)>LIMITS.members){error('budget','$','超过2000组/10000成员工具规模保护，非产品上限，不输出部分结果。');return finish();}
  const currentGroups=new Map(),byId=new Map(components.map(x=>[x.id,x]));
  for(const g of catalog){
   if(!g||!text(g.id)||!['DN','GTM','MGR'].includes(g.type)||!['id','role'].includes(g.keyKind)||!arr(g.expectedKeys)||!g.expectedKeys.length||g.expectedKeys.some(x=>!text(x))||currentGroups.has(g.id)){error('context','$context.replicaGroups','期望组身份、类型和成员键口径无效。');return finish();}
   const actual=components.filter(x=>x.type===g.type&&x.group===g.id),counts=xs=>{const v=new Map();for(const x of xs)v.set(x,(v.get(x)||0)+1);return [...v].sort(([a],[b])=>a.localeCompare(b));};
   const actualKeys=actual.map(x=>x[g.keyKind]);
   if(actualKeys.some(x=>!text(x))||!same(counts(g.expectedKeys),counts(actualKeys))||new Set(actual.map(x=>x.hostId)).size!==actual.length||actual.some(x=>!hosts.includes(x.hostId)))error('placement','$context.replicaGroups.'+g.id,'当前期望成员与实际落位不齐或同组共宿；不得缩小期望集合。');
   currentGroups.set(g.id,g);
  }
  if(components.some(x=>['DN','GTM','MGR'].includes(x.type)&&(!currentGroups.has(x.group)||currentGroups.get(x.group).type!==x.type)))error('context','$context.components','当前存在不属于期望组的组件。');
  if(input.configuration==null)unknown('$.configuration','缺少设计、产品、完整构建和当前目录绑定。');
  else if(!same(input.configuration,configuration(c,m)))error('binding','$.configuration','设计版本、构建、布局、物理映射或资源已变化；重新核对原始配置后重建声明，不能只改绑定借用结论。');
  if(!obj(design)||!['id','revision','environmentId','productId','targetVersion'].every(k=>text(design[k])))unknown('$.configuration.design','填写明确设计ID/修订/环境、产品和完整构建号。');
  if(design?.productId!=null&&design.productId!=='goldendb-v6')error('product-model','$.configuration.design','当前适配器仅有V6组件模型；不得将成员声明套用未建模的V7/Lite。');
  if(text(design?.targetVersion)&&text(design?.productId)&&versions.assessBuild(design.productId,design.targetVersion).targetVersion!==design.targetVersion)error('build','$.configuration.design','须绑定受支持语法的完整构建号，不能用产品系列或未登记速记。');
  if(design?.snapshot==null||!same(design.snapshot,c.snapshot))error('snapshot','$.configuration','材料的规划快照与当前设计不匹配。');
  function proof(ids,p){for(const i of evidenceMetadata.audit(ids,m,now,['versionSupport','ha'],p))add(i.severity,i.code,i.path,i.message);}
  proof(input.evidenceIds,'$.evidenceIds');
  let serviceIds=[];const management=components.filter(x=>x.type==='MGR');
  if(management.length){
   if(input.managementCatalog==null)unknown('$.managementCatalog','管理部署单元不能作为投票组；按目标构建补实际子服务目录及出处。');
   else if(fields(input.managementCatalog,['source','serviceIds'],'$.managementCatalog')){
    if(!text(input.managementCatalog.source))unknown('$.managementCatalog.source','补管理子服务完整目录的版本手册章节及实际配置出处。');
    const ids=input.managementCatalog.serviceIds;if(ids==null)unknown('$.managementCatalog.serviceIds','从实际配置列出管理子服务，不能默认CM/PM/MDS使用同一规则。');
    else if(!unique(ids)||!ids.length)error('management-catalog','$.managementCatalog.serviceIds','存在管理部署单元，子服务目录须非空且不重复。');else serviceIds=ids;
   }
  }else if(input.managementCatalog!=null)error('management-catalog','$.managementCatalog','当前无管理部署单元，不能额外声明管理投票组。');
  const policies=new Map();
  for(const [i,p]of input.policies.entries()){
   const at='$.policies['+i+']';if(!fields(p,['id','type','serviceId','source','teamRule','electionRule','confirmationRule','fencingRule','evidenceIds'],at))continue;
   if(!text(p.id)||policies.has(p.id)||!['DN','GTM','MGR'].includes(p.type)){error('policy',at,'策略ID须唯一，类型须明确。');continue;}
   policies.set(p.id,p);
   if(p.type==='MGR'?!serviceIds.includes(p.serviceId):p.serviceId!==null)error('policy-service',at,'管理策略必须绑定声明子服务；DN/GTM不使用管理子服务ID。');
   for(const k of ['source','teamRule','electionRule','confirmationRule','fencingRule'])if(!text(p[k]))unknown(at+'.'+k,'补充构建手册/实际参数出处和明确规则；确实不适用也要写明依据，不按拓扑名补默认。');
   proof(p.evidenceIds,at+'.evidenceIds');
  }
  const expectedGroupIds=catalog.filter(g=>g.type!=='MGR').map(g=>g.id).concat(serviceIds.map(s=>'MGR/'+s)),seen=new Set(),used=new Set(),covered=new Set();
  for(const [i,g]of input.groups.entries()){
   const start=r.issues.length,at='$.groups['+i+']';
   if(!fields(g,['id','type','serviceId','policyId','memberSource','observedAt','members','arbitration'],at))continue;
   const control=g.type==='MGR',parent=control?currentGroups.get('MGR'):currentGroups.get(g.id);
   if(!text(g.id)||seen.has(g.id)||!expectedGroupIds.includes(g.id)||!parent||parent.type!==g.type|| (control?g.id!=='MGR/'+g.serviceId||!serviceIds.includes(g.serviceId):g.serviceId!==null)){error('group',at,'组重复、缺少期望身份或与组件/管理子服务不匹配。');continue;}seen.add(g.id);
   const policy=policies.get(g.policyId);if(!policy||policy.type!==g.type||policy.serviceId!==g.serviceId)error('policy-reference',at,'策略不存在或不属于本组件/子服务。');else used.add(g.policyId);
   if(!text(g.memberSource))unknown(at+'.memberSource','补本组实际成员配置/只读查询出处，不能用规划目标冒充。');
   if(g.observedAt==null)unknown(at+'.observedAt','填写实际成员配置的UTC采集时刻。');else if(!Number.isFinite(instant(g.observedAt))||instant(g.observedAt)>time)error('observed-time',at,'采集时刻须为有效且不晚于当前的UTC时间。');
   const members=[],arbiters=[];
   if(!arr(g.members)||!g.members.length){if(g.members==null)unknown(at+'.members','缺少实际成员清单。');else error('members',at,'本组成员清单须非空。');}
   else {
    if(!unique(g.members.map(x=>x?.instanceId)))error('members',at,'本组实例身份重复或缺失。');
    const runtime=[];
    for(const [j,v]of g.members.entries()){
     if(!fields(v,['instanceId','runtimeMemberId','voter','promotionEligible'],at+'.members['+j+']'))continue;
     const cpt=byId.get(v.instanceId);if(!cpt||cpt.type!==g.type||cpt.group!==parent.id){error('member-reference',at,'成员不是本组当前已部署实例；不能跨租户借用或把管理单元当DN。');continue;}
     if(!text(v.runtimeMemberId))unknown(at,'缺少原生运行成员ID；不要直接拿规划编号替代实际ID。');else runtime.push(v.runtimeMemberId);
     for(const k of ['voter','promotionEligible'])if(typeof v[k]!=='boolean')unknown(at+'.members.'+k,'投票/提升资格须逐成员明确true或false；未知不补false。');
     members.push({instanceId:v.instanceId,runtimeMemberId:v.runtimeMemberId,hostId:cpt.hostId,voter:v.voter,promotionEligible:v.promotionEligible});if(control)covered.add(v.instanceId);
    }
    if(new Set(runtime).size!==runtime.length)error('runtime-identity',at,'同一逻辑组的原生成员ID重复。');
    if(!control&&!exact(g.members.map(x=>x?.instanceId),components.filter(x=>x.type===g.type&&x.group===parent.id).map(x=>x.id)))error('member-coverage',at,'DN/GTM须恰好覆盖当前全部组成员，包括非投票成员，不得按数量补齐。');
   }
   if(g.arbitration==null)unknown(at+'.arbitration','仲裁适用性未知；不能把空值当作无仲裁。');
   else if(fields(g.arbitration,['state','source','members'],at+'.arbitration')){
    const a=g.arbitration;
    if(a.state==='unknown')unknown(at+'.arbitration','核对有无额外仲裁及其实际部署。');
    else if(!['none','recorded'].includes(a.state))error('arbitration-state',at,'仲裁状态只接受unknown/none/recorded。');
    else {
     if(!text(a.source))unknown(at+'.arbitration.source','补仲裁适用性和配置出处。');
     if(!arr(a.members)||(a.state==='none'?a.members.length!==0:a.members.length===0))error('arbitration-members',at,'无仲裁须显式空清单；已配置仲裁须列出完整实例。');
     else if(!unique(a.members.map(v=>v?.instanceId)))error('arbitration-members',at,'仲裁实例ID不得重复。');
     else for(const v of a.members){
      if(!fields(v,['instanceId','runtimeMemberId','voter','dataTb'],at+'.arbitration.members'))continue;
      const asset=byId.get(v.instanceId),res=c.performanceInstances?.find(x=>x.instanceId===v.instanceId);
      if(!asset||asset.type!=='ARBITER'||asset.group!==g.id||!hosts.includes(asset.hostId))error('arbiter-unplanned',at,'额外仲裁未进入当前部署/BOM及所属组，不能当成已有选票；先补部署模型和厂商支持。');
      if(!res?.known||!(res.cpuPhysicalCores>0)||!(res.memoryGb>0))unknown(at,'仲裁CPU/内存资源未纳入当前主机审计，不能提供可用投票计数。');
      if(v.dataTb!==0)error('arbiter-data',at,'仲裁不承载数据副本，dataTb必须显式为0；系统盘/日志资源仍须另核。');
      if(!text(v.runtimeMemberId)||typeof v.voter!=='boolean')unknown(at,'仲裁原生ID与投票资格须明确。');
      if(v.runtimeMemberId&&runtimeIdConflict(v.runtimeMemberId,members,arbiters))error('runtime-identity',at,'仲裁与其他成员的原生ID重复。');
      if(asset)arbiters.push({instanceId:asset.id,runtimeMemberId:v.runtimeMemberId,hostId:asset.hostId,voter:v.voter,dataTb:0});
     }
    }
   }
   const local=r.issues.slice(start),matched=!local.length;
   r.groups.push({id:g.id,parentId:parent.id,type:g.type,serviceId:g.serviceId,policyId:g.policyId,memberCount:members.length,dataReplicas:g.type==='DN'?components.filter(v=>v.type==='DN'&&v.group===parent.id).length:0,declarationsMatched:matched,
    declaredVoters:matched?members.filter(v=>v.voter).length+arbiters.filter(v=>v.voter).length:null,declaredEligible:matched?members.filter(v=>v.promotionEligible).length:null,declaredArbiters:matched?arbiters.length:null,
    members:matched?members:[],arbiters:matched?arbiters:[],rules:policy?{source:policy.source,team:policy.teamRule,election:policy.electionRule,confirmation:policy.confirmationRule,fencing:policy.fencingRule}:null,electionStatus:'未评估'});
  }
  for(const id of expectedGroupIds)if(!seen.has(id))unknown('$.groups','缺少当前组声明：'+id);
  if(serviceIds.length&&!exact([...covered],management.map(x=>x.id)))unknown('$.managementCatalog','管理子服务未覆盖全部规划管理部署单元；补实际进程或明确非投票服务。');
  for(const id of policies.keys())if(!used.has(id))error('unused-policy','$.policies','策略未绑定到当前任何组/子服务：'+id);
  // Global binding, evidence and policy gaps withdraw all counts; per-group missing fields retain only independent, locally complete groups.
  if(r.issues.some(i=>!i.path.startsWith('$.groups')))for(const g of r.groups){g.declarationsMatched=false;g.declaredVoters=null;g.declaredEligible=null;g.declaredArbiters=null;g.members=[];g.arbiters=[];}
  return finish();
 }
 function runtimeIdConflict(id,members,arbiters){return [...members,...arbiters].some(x=>x.runtimeMemberId===id);}
 function faultRows(report,fault){
  const rows=[],domains=new Map((fault?.domains||[]).map(d=>[JSON.stringify([d.kind,d.id]),new Set(d.hostIds)]));
  for(const g of report.groups){
   const base=(fault?.rows||[]).filter(r=>r.groupId===g.parentId),cases=[...base],keys=new Set(base.map(r=>JSON.stringify([r.domainKind,r.domainId])));
   for(const a of g.arbiters)if(!keys.has(JSON.stringify(['host',a.hostId]))){cases.push({domainKind:'host',domainId:a.hostId,domainLabel:'主机 '+a.hostId,complete:true});keys.add(JSON.stringify(['host',a.hostId]));}
   if(rows.length+cases.length>LIMITS.rows)return [{groupId:'工具规模保护',type:'',domain:'',data:null,voters:null,arbiters:null,eligible:null,status:'超过30000行工具预算；非产品上限，未输出部分诊断'}];
   for(const f of cases){const lost=domains.get(JSON.stringify([f.domainKind,f.domainId])),usable=g.declarationsMatched&&f.complete&&lost;
    const alive=usable?g.members.filter(v=>!lost.has(v.hostId)):[],arbiters=usable?g.arbiters.filter(v=>!lost.has(v.hostId)):[];
    rows.push({groupId:g.id,type:g.type,domain:f.domainLabel,data:usable?g.type==='DN'?alive.length:0:null,voters:usable?alive.filter(v=>v.voter).length+arbiters.filter(v=>v.voter).length:null,arbiters:usable?arbiters.length:null,eligible:usable?alive.filter(v=>v.promotionEligible).length:null,status:usable?'声明幸存计数；实际选主未评估':'声明/落位/故障域未齐，计数未评估'});
   }
  }
  return rows;
 }
 const headers=['声明组/管理子服务','类型','声明清单成员数','规划DN数据副本数','声明投票成员数','声明仲裁数','声明提升资格数','状态','规则出处','TEAM/成员规则','选主规则','写确认规则','旧主隔离规则'];
 function tableRows(r){return r.groups.map(g=>[g.id,g.type,g.memberCount,g.dataReplicas,g.declaredVoters??'未评估',g.declaredArbiters??'未评估',g.declaredEligible??'未评估',g.declarationsMatched?'声明目录齐备，未认证':'未评估',g.rules?.source??'',g.rules?.team??'',g.rules?.election??'',g.rules?.confirmation??'',g.rules?.fencing??'']);}
 const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function html(r){
  const value=v=>v==null?'未评估':String(v),policies=new Map();
  for(const g of r.groups)if(g.rules&&!policies.has(g.policyId))policies.set(g.policyId,g.rules);
  const counts=r.groups.map(g=>'<p><strong>'+esc(g.id)+'（'+esc(g.type)+'）</strong>：清单成员 '+g.memberCount+'；规划DN数据副本 '+g.dataReplicas+'；声明投票成员 '+value(g.declaredVoters)+'；声明仲裁 '+value(g.declaredArbiters)+'；声明提升资格 '+value(g.declaredEligible)+'。'+(g.declarationsMatched?'声明目录齐备，未认证。':'未评估。')+'策略：'+esc(g.policyId??'待补')+'</p>').join('');
  const rules=[...policies].map(([id,p])=>'<details><summary>策略 '+esc(id)+'：规则与出处</summary><dl>'+[['出处',p.source],['TEAM/成员规则',p.team],['选主规则',p.election],['写确认规则',p.confirmation],['旧主隔离规则',p.fencing]].map(([label,v])=>'<dt>'+label+'</dt><dd>'+esc(v??'待补')+'</dd>').join('')+'</dl></details>').join('');
  return '<div class="membership-review"><strong>版本绑定的成员声明</strong><p>'+esc(r.status)+'。'+esc(r.limitation)+'</p><ul>'+r.issues.slice(0,5).map(i=>'<li>'+esc(i.message)+'</li>').join('')+'</ul><details><summary>全部成员缺项与计数（'+r.issues.length+'项）</summary><ul>'+r.issues.map(i=>'<li>'+esc(i.path+'：'+i.message)+'</li>').join('')+'</ul>'+counts+rules+'</details></div>';
 }

 const api={SCHEMA,LIMITS,configuration,template,evaluate,withdraw,faultRows,headers,tableRows,html};root.GoldenDBComponentMembership=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
