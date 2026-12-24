/* T15. Read-only comparison of isolated rebuild observations. No approval path. */
(function(root){
'use strict';
const canonical=(root.GoldenDBDnMatching||(typeof require==='function'?require('./dn-capacity-matching.js'):null)).canonical;
const schema='goldendb-isolated-rebuild-v1';
const list=v=>Array.isArray(v)?v:[];
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const string=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=8192&&!/[\x00-\x1f\x7f]/.test(v);
const validReference=v=>string(v)&&!/[\u2028\u2029]/.test(v);
const sameKeys=(a,b)=>object(a)&&canonical(Object.keys(a).sort())===canonical(Object.keys(b).sort());
const ensure=(ok,msg)=>{if(!ok)throw Error(msg);};
const key=r=>JSON.stringify([r.kind,r.id]);
const present=v=>string(v)||Number.isFinite(v);
const ids=v=>list(v).length&&v.every(string)&&new Set(v).size===v.length?[...v].sort():null;
function index(rows,label){
 const map=new Map();
 for(const r of list(rows)){
  ensure(string(r?.id)&&!map.has(r.id),label+'编号缺失或重复，请重新核对冻结材料。');
  map.set(r.id,r);
 }
 return map;
}
// Only explicitly declared endpoint bindings and directed connections are projected.
function template(p,binding){
 const rows=[];
 const add=(kind,id,expected)=>{
  ensure(rows.length<12000,'复建记录超过 12000 行，无法完整核对。');
  rows.push({kind,id,expected,actual:Object.fromEntries(Object.keys(expected).map(k=>[k,null])),evidenceRef:'',note:''});
 };
 const material=p.material||{},infra=material.infrastructure||{},net=material.connectivity||{};
 const assets=index(p.preflight.assets,'资产'),components=index(p.components,'组件');
 const interfaces=index(infra.interfaces,'接口'),flows=index(infra.flows,'网络流');
 const endpoints=index(net.endpoints,'端点'),links=index(net.links,'连接');
 const bound=new Set(),linked=new Set(),diskHosts=new Set();
 for(const h of p.hosts){
  const asset=assets.get(h.id);
  add('主机',h.id,{zone:h.zone,physicalId:asset?.physicalId??null,rackId:asset?.rackId??null});
 }
 for(const c of components.values()){
  add('组件',c.id,{hostId:c.hostId,zone:c.zone,type:c.type,group:c.group,role:c.role,...(c.tenantId==null?{}:{tenantId:c.tenantId})});
  add('构建',c.id,{build:binding.build});
  // These are inspection tasks, never pre-filled measurements.
  add('监控',c.id,{collection:'已验证',alarmDelivery:'已验证'});
 }
 for(const e of endpoints.values()){
  if(e.kind==='external'){
   add('地址',e.id,{externalKind:e.externalKind??null,networkId:e.networkId??null,address:e.address??null});
  }else{
   const c=components.get(e.componentId),nic=interfaces.get(e.interfaceId);
   if(c)bound.add(c.id);
   add('地址',e.id,{componentId:c?.id??null,hostId:c?.hostId??null,interfaceId:nic?.id??null,
    networkId:nic?.networkId??null,address:c&&nic?.hostId===c.hostId?nic.address??null:null});
  }
 }
 for(const link of links.values()){
  const from=endpoints.get(link.sourceEndpointId),to=endpoints.get(link.targetEndpointId),flow=flows.get(link.flowId);
  if(from?.componentId)linked.add(from.componentId);
  if(to?.componentId)linked.add(to.componentId);
  add('网络方向',link.id,{from:from?.id??null,to:to?.id??null,flowId:flow?.id??null,protocol:flow?.protocol??null,port:flow?.port??null});
 }
 for(const c of components.values()){
  if(!bound.has(c.id))add('地址待补',c.id,{address:null});
  if(!linked.has(c.id))add('方向待补',c.id,{from:null,to:null,protocol:null,port:null});
 }
 for(const pool of index(material.controlStorageBom?.pools,'盘组').values()){
  const id=pool.identity,hosts=ids(pool.hostIds)||[];
  for(const h of hosts)if(assets.has(h))diskHosts.add(h);
  add('盘组',pool.id,{namespace:id?.namespace??null,value:id?.value??null,
   hostIds:hosts.length&&hosts.every(h=>assets.has(h))?hosts:null,
   netGiB:pool.budget?.netGiB??null,basis:pool.budget?.basis??null});
 }
 for(const h of p.hosts)if(!diskHosts.has(h.id))add('盘组待补',h.id,{
  diskGroup:null,dataDiskCount:h.spec?.dataDiskCount??null,dataDiskTb:h.spec?.dataDiskTb??null});
 return {schema,binding:{...binding},environmentId:'',operator:'',rows};
}
function compare(plan,record){
 ensure(sameKeys(record,plan)&&record.schema===schema&&canonical(record.binding)===canonical(plan.binding),
  '记录格式、工单、目标构建、冻结或清单摘要不一致，请下载本包核对表。');
 ensure(Array.isArray(record.rows)&&record.rows.length<=12000,'记录行数或格式无效。');
 const byKey=new Map(),results=[],missing=[];
 ensure(typeof record.environmentId==='string'&&typeof record.operator==='string','环境编号和核验人应当为文本。');
 for(const field of ['environmentId','operator'])if(!string(record[field]))missing.push(field);
 for(const r of record.rows){
  ensure(sameKeys(r,plan.rows[0])&&string(r.kind)&&string(r.id)&&object(r.actual)&&object(r.expected)&&
    typeof r.evidenceRef==='string'&&typeof r.note==='string','记录行字段有误。不得添加审批、部署标记或删除字段。');
  ensure(!byKey.has(key(r)),'记录编号重复：'+r.kind+' / '+r.id);
  byKey.set(key(r),{...r,recordRow:byKey.size+1});
 }
 for(const row of plan.rows){
  const r=byKey.get(key(row));
  if(!r){results.push({...row,status:'缺行',fields:[]});continue;}
  byKey.delete(key(row));
  ensure(canonical(row.expected)===canonical(r.expected)&&sameKeys(r.actual,row.expected),
   '冻结预期值或实装字段已改变：'+row.kind+' / '+row.id);
  const gaps=[],diff=[];
  for(const [name,value] of Object.entries(row.expected)){
   if(name==='hostIds'){
    const observed=ids(r.actual[name]);
    if(!value)gaps.push('预期.'+name);
    if(!observed)gaps.push('实装.'+name);
    if(value&&observed&&canonical(value)!==canonical(observed))diff.push(name);
    continue;
   }
   if(!present(value))gaps.push('预期.'+name);
   if(!present(r.actual[name]))gaps.push('实装.'+name);
   else if(present(value)&&value!==r.actual[name])diff.push(name);
  }
  const fieldStatus=diff.length?'偏差':gaps.length?'缺项':'相符';
  if(!validReference(r.evidenceRef))gaps.push('证据编号');
  results.push({...r,fieldStatus,status:diff.length?'偏差':gaps.length?'待补':'填报相符',fields:diff,gaps});
 }
 for(const r of byKey.values())results.push({...r,status:'计划外',fields:[]});
 // Resolve dependencies after the entire record has been read, regardless of row order.
 const endpoints=new Map(),components=new Map(),hosts=new Map();
 for(const row of results){
  if(row.status==='计划外')continue;
  if(row.kind==='地址')endpoints.set(row.id,row);
  if(row.kind==='组件')components.set(row.id,row);
  if(row.kind==='主机')hosts.set(row.id,row);
 }
 // Resolve upstream rows first. Preserve direct discrepancies even when a prerequisite fails.
 function pending(row,message){
  (row.dependencyGaps??=[]).push(message);
  row.gaps.push(message);
  if(row.status==='填报相符')row.status='待补';
 }
 function dependency(row,kind,id,reference){
  if(reference?.status!=='填报相符')pending(row,kind+' '+id+' 的记录'+(reference?.status||'缺失'));
 }
 for(const row of results){
  if(!row.fieldStatus||!['组件','盘组'].includes(row.kind))continue;
  const hostIds=row.kind==='盘组'?list(row.expected.hostIds):[row.expected.hostId];
  for(const id of hostIds)if(string(id))dependency(row,'主机',id,hosts.get(id));
 }
 for(const row of results){
  if(!row.fieldStatus)continue;
  if(['构建','监控','地址待补','方向待补'].includes(row.kind)){
   dependency(row,'组件',row.id,components.get(row.id));
  }else if(row.kind==='地址'&&row.expected.componentId!=null){
   const {componentId,hostId}=row.expected,component=components.get(componentId);
   if(string(hostId))dependency(row,'主机',hostId,hosts.get(hostId));
   dependency(row,'组件',componentId,component);
   if(component?.status==='填报相符'&&component.actual.hostId!==hostId)
    pending(row,'组件 '+componentId+' 主机不一致');
  }
 }
 for(const row of results){
  if(row.kind!=='网络方向'||!row.fieldStatus)continue;
  for(const [side,label] of [['from','来源'],['to','目标']]){
   const id=row.expected[side],endpoint=endpoints.get(id);
   if(string(id)&&endpoint?.status!=='填报相符')
    pending(row,label+'端点 '+id+' 的地址记录'+(endpoint?.status||'缺失'));
  }
 }
 const counts={'填报相符':0,'待补':0,'缺行':0,'偏差':0,'计划外':0};
 for(const r of results)counts[r.status]++;
 const blocked=!!missing.length||counts['填报相符']!==plan.rows.length||counts['计划外']!==0;
 return {schema:'goldendb-isolated-rebuild-report-v1',binding:{...plan.binding},environmentId:record.environmentId,
  operator:record.operator,missing,counts,status:blocked?'有缺项或偏差，阻断':'填报相符，待独立复核',rows:results,
  evidenceVerified:false,approved:false,canDeploy:false};
}
// Look up by kind and ID, but number the original input rows, not the sorted comparison.
function placementIndex(comparison){
 const rows=new Map(comparison.rows.map(r=>[key(r),r]));
 const lookup=(kind,id)=>rows.get(key({kind,id}));
 function placement(r,side){
  const hostIds=new Set(),componentIds=new Set();
  const data=row=>(side==='expected'&&row?.status==='计划外')||(side==='actual'&&row?.status==='缺行')?null:row?.[side];
  const values=data(r);
  const host=id=>{if(string(id))hostIds.add(id);};
  const component=id=>{if(string(id))componentIds.add(id);};
  // An endpoint and its component may report different hosts after a move.
  const endpoints=[];
  function endpoint(id,e,direction){
   if(!string(id))return;
   component(e?.componentId);host(e?.hostId);
   const componentId=string(e?.componentId)?e.componentId:null;
   const componentHost=componentId?data(lookup('组件',componentId))?.hostId:null;
   endpoints.push({direction,id,componentId,hostId:string(e?.hostId)?e.hostId:null,
    componentHostId:string(componentHost)?componentHost:null,external:!!e&&Object.hasOwn(e,'externalKind')});
  }
  if(values){
   switch(r.kind){
    case '主机':case '盘组待补':host(r.id);break;
    case '盘组':for(const id of list(values.hostIds))host(id);break;
    case '组件':component(r.id);host(values.hostId);break;
    case '监控':case '构建':case '地址待补':case '方向待补':
     component(r.id);host(data(lookup('组件',r.id))?.hostId);break;
    case '地址':endpoint(r.id,values,'本端');break;
    case '网络方向':
     for(const [id,label] of [[values.from,'来源'],[values.to,'目标']])
      if(string(id))endpoint(id,data(lookup('地址',id)),label);
     break;
   }
  }
  return {hostIds:[...hostIds],componentIds:[...componentIds],...(endpoints.length?{endpoints}:{})};
 }
 return row=>({planned:placement(row,'expected'),reported:placement(row,'actual')});
}
function evidenceLinks(comparison,record){
 const rows=new Map(comparison.rows.map(r=>[key(r),r]));
 const locate=placementIndex(comparison),links=new Map();
 record.rows.forEach((input,i)=>{
  const r=rows.get(key(input));
  if(!validReference(r.evidenceRef))return;
  if(!links.has(r.evidenceRef))links.set(r.evidenceRef,[]);
  links.get(r.evidenceRef).push({recordRow:i+1,kind:r.kind,id:r.id,status:r.status,fields:r.fields,
   fieldStatus:r.fieldStatus,dependencyGaps:r.dependencyGaps||[],...locate(r)});
 });
 return links;
}
// A changed reference is independent of the deployment verdict. Only expose valid IDs.
function referenceChanges(oldLocation,newLocation){
 const unchanged=[];
 const counts={'新增引用':0,'更换引用':0,'取消引用':0},rows=[],groups=new Map();
 function group(evidenceRef){
  if(!groups.has(evidenceRef))groups.set(evidenceRef,{evidenceRef,previousCount:0,currentCount:0,retained:[],departedRows:[],joinedRows:[]});
  return groups.get(evidenceRef);
 }
 const ref=r=>validReference(r?.evidenceRef)?r.evidenceRef:null;
 function side(r,evidenceRef,locate){
  if(!r)return {reason:'计划外未填报'};
  if(r.status==='缺行')return {reason:'缺行'};
  const reference=evidenceRef?{evidenceRef}:{reason:r.evidenceRef?'编号无效':'编号留空'};
  return {...reference,recordRow:r.recordRow,status:r.status,reported:locate(r).reported};
 }
 function visit(a,b){
  const from=ref(a),to=ref(b);
  if(from===to){if(to)unchanged.push([a,b]);return;}
  const change=!from?'新增引用':!to?'取消引用':'更换引用';
  // Index this change once, even if it leaves one reference and joins another.
  const index=rows.length+1;
  if(from){const g=group(from);g.previousCount++;g.departedRows.push(index);}
  if(to){const g=group(to);g.currentCount++;g.joinedRows.push(index);}
  counts[change]++;
  const {kind,id}=b||a;
  rows.push({kind,id,change,previous:side(a,from,oldLocation),current:side(b,to,newLocation)});
 }
 function scope(group,indices,label){
  const hosts=new Set(),components=new Set();
  function add({reported}){
   for(const id of reported.hostIds)hosts.add(id);
   for(const id of reported.componentIds)components.add(id);
   // An endpoint address and the component it names may be on different hosts.
   for(const ep of reported.endpoints||[])if(ep.componentHostId)hosts.add(ep.componentHostId);
  }
  for(const link of group.retained)add(link[label]);
  for(const number of indices)add(rows[number-1][label]);
  return {hostIds:[...hosts].sort(),componentIds:[...components].sort()};
 }
 function finish(deploymentRows){
  const deployments=new Map(deploymentRows.map(row=>[key(row),row]));
  for(const [a,b] of unchanged){
   const g=groups.get(b.evidenceRef);
   if(!g)continue;
   g.previousCount++;g.currentCount++;
   const {kind,id,status,recordRow}=b,change=deployments.get(key(b));
   const previous=side(a,g.evidenceRef,oldLocation),current=side(b,g.evidenceRef,newLocation);
   // Preserve the original current-side fields for existing v1 readers.
   g.retained.push({kind,id,status,recordRow,reported:current.reported,previous,current,
    deploymentChange:change?.change??null,changedFields:change?.changedFields??[]});
  }
  for(const g of groups.values()){
   g.previousScope=scope(g,g.departedRows,'previous');
   g.currentScope=scope(g,g.joinedRows,'current');
  }
  return {counts,rows,groups:[...groups.values()]};
 }
 return {visit,finish};
}
// Both sides are comparisons against the same verified template, never imported reports.
function assertSameEnvironment(before,after){
 ensure(canonical(before.binding)===canonical(after.binding),'两次记录对应的冻结项目不同。');
 ensure(string(before.environmentId)&&string(after.environmentId)&&before.environmentId===after.environmentId,
  '两次记录须填写相同的隔离环境编号。');
}
function changes(before,after){
 assertSameEnvironment(before,after);
 const prior=new Map(before.rows.map(row=>[key(row),row]));
 const oldLocation=placementIndex(before),newLocation=placementIndex(after);
 const references=referenceChanges(oldLocation,newLocation);
 const counts={'新增异常':0,'异常有变':0,'计划外未再填报':0,'转为相符':0,'异常未变':0,'持续相符':0};
 const rows=[];
 function facts(row,locate){
  if(!row)return null;
  const {reported}=locate(row);
  if(row.kind==='盘组')reported.hostIds.sort();
  return {status:row.status,fields:row.fields,gaps:row.gaps||[],reported};
 }
 function changedFields(a,b){
  if(!a||!b||a.status==='缺行'||b.status==='缺行')return [];
  const names=new Set([...Object.keys(a.actual),...Object.keys(b.actual)]);
  const value=(row,k)=>{
   const v=row.actual[k];
   return row.kind==='盘组'&&k==='hostIds'?(ids(v)||v):v;
  };
  return [...names].filter(k=>!Object.hasOwn(a.actual,k)||!Object.hasOwn(b.actual,k)||
   canonical(value(a,k))!==canonical(value(b,k))).sort();
 }
 function visit(a,b){
  references.visit(a,b);
  if(a?.status==='填报相符'&&b?.status==='填报相符'){counts['持续相符']++;return;}
  const previous=facts(a,oldLocation),current=facts(b,newLocation);
  const fields=changedFields(a,b);
  let change;
  if(!b)change='计划外未再填报';
  else if(!a||a.status==='填报相符')change='新增异常';
  else if(b.status==='填报相符')change='转为相符';
  else if(fields.length||canonical(previous)!==canonical(current))change='异常有变';
  else{counts['异常未变']++;return;}
  counts[change]++;
  const {kind,id}=b||a;
  rows.push({change,kind,id,changedFields:fields,previous,current});
 }
 for(const row of after.rows){
  const id=key(row);
  visit(prior.get(id),row);
  prior.delete(id);
 }
 // A missing planned object is already a 缺行 row. Only unplanned entries can disappear.
 for(const row of prior.values())visit(row,null);
 return {schema:'goldendb-isolated-rebuild-changes-v1',binding:{...after.binding},environmentId:after.environmentId,
  previousStatus:before.status,currentStatus:after.status,previousMissing:before.missing,currentMissing:after.missing,
  counts,rows,evidenceChanges:references.finish(rows),approved:false,evidenceVerified:false,canDeploy:false};
}
const api={template,compare,changes,assertSameEnvironment,placementIndex,evidenceLinks,validReference};
root.GoldenDBProjectRebuild=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
