/* Project declarations only. No DRSP protocol, native configuration or production approval. */
(function(root){'use strict';
 const json=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null);
 const SCHEMA='goldendb-drsp-replication-scope-v1',MAX_BYTES=4*1024*1024,MAX_ITEMS=2000;
 const obj=v=>!!v&&typeof v==='object'&&!Array.isArray(v),text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=2048;
 const clone=v=>JSON.parse(json.canonical(v)),same=(a,b)=>json.canonical(a)===json.canonical(b);
 const STEPS={takeover:{fencing:'目标接管写入前，隔离旧主及旧写入口',writeAuthority:'确认唯一写入侧及未决事务处理',checkpoint:'记录可恢复确认点及允许丢失范围',reconciliation:'逐业务数据及跨分片事务对账',clientRouting:'客户端、连接池、DNS/VIP切流及残留连接',dependencies:'认证、密钥、应用和外部依赖就绪',validation:'业务验证、停止条件及恢复处置'},failback:{writeBoundary:'接管后已有新写入，禁止仅切连接回旧库',reverseMapping:'单独核实反向范围与重分布映射，不假定原映射可逆',reverseReplication:'反向追数或重建方法、源日志保留与版本支持',loopPrevention:'复制方向切换、防回环与冲突处理',checkpoint:'回切确认点、停写/追平及未决事务边界',reconciliation:'数据、跨分片事务及外部副作用对账',fencing:'回切前隔离当前写侧，防止双写',clientRouting:'回切入口、连接排空及应用依赖',validation:'回切后业务验证与监控',abortRecovery:'回切失败的停止条件及继续服务/修复路径'}};
 function groupCatalog(pack){const groups=new Map();for(const c of Array.isArray(pack?.plan?.components)?pack.plan.components:[])if(c?.type==='DN'&&text(c.tenantId)&&text(c.group)){if(!groups.has(c.group))groups.set(c.group,{groupId:c.group,tenantId:c.tenantId});}return [...groups.values()].sort((a,b)=>a.tenantId.localeCompare(b.tenantId)||a.groupId.localeCompare(b.groupId));}
 function template(source,target){
  const catalogs={};for(const [side,pack]of Object.entries({source,target})){const groups=groupCatalog(pack),tenants=[...new Set(groups.map(g=>g.tenantId))];catalogs[side]={state:'unknown',source:null,objects:tenants.map((tenantId,i)=>({id:side+'-tenant-'+(i+1),kind:'tenant',tenantId,schemaName:null,tableName:null,groupIds:groups.filter(g=>g.tenantId===tenantId).map(g=>g.groupId)}))};}
  return {schema:SCHEMA,binding:{source:clone(source??null),target:clone(target??null)},direction:'source-to-target',catalogs,mappings:[],exclusions:[],dependencies:{state:'unknown',source:null,items:[]},procedures:Object.fromEntries(Object.entries(STEPS).map(([phase,steps])=>[phase,Object.fromEntries(Object.keys(steps).map(k=>[k,{state:'unknown',owner:null,source:null,method:null}]))]))};
 }
 function evaluate(input,source,target,parentsValid){
  const r={schema:SCHEMA,status:'未评估',issues:[],catalogs:{source:groupCatalog(source),target:groupCatalog(target)},rows:[],checks:[],scopeSummary:null,declaredComplete:false,authenticated:false,canDeploy:false};
  const add=(severity,code,path,message)=>r.issues.push({severity,code:'drsp-scope-'+code,path,message});
  const finish=()=>{const errors=r.issues.some(i=>i.severity==='error');if(errors||!parentsValid){r.rows=[];r.checks=[];r.scopeSummary=null;r.declaredComplete=false;}else r.declaredComplete=r.issues.length===0;r.status=errors?'阻断':r.declaredComplete?'资料声明已填齐；未核验实施':'未评估';return r;};
  if(input==null){add('unknown','missing','$','复制范围与接管/回切资料尚未提供；可下载绑定两侧规划的模板，未知项留空。');return finish();}
  try{if(new TextEncoder().encode(json.canonical(input)).length>MAX_BYTES)throw Error();}catch{add('error','budget','$','范围资料须为有限JSON且不超过4MiB工具规模保护，非产品上限；不可截断实例或数据目录。');return finish();}
  const fields=(v,keys,p)=>{if(v==null){add('unknown','missing',p,'缺少资料对象。');return false;}if(!obj(v)){add('error','type',p,'须为对象。');return false;}for(const k of Object.keys(v))if(!keys.includes(k))add('error','field',p+'.'+k,'未知字段，不接受自填通过/覆盖率/实施批准。');return true;};
  const need=(v,p)=>{if(v==null||v===''){add('unknown','missing',p,'缺少来源、责任人或具体方法；不要用待定/已完成代替现场资料。');return false;}if(!text(v)){add('error','text',p,'须为1–2048字符文本。');return false;}return true;};
  const list=(v,p)=>{if(!Array.isArray(v)||v.length>MAX_ITEMS){add('error','budget',p,'清单须为数组且不超过2000项工具规模保护，非产品上限。');return false;}return true;};
  const state=(v,p)=>{if(!['unknown','partial','complete'].includes(v))add('error','state',p,'目录状态只接受unknown/partial/complete。');else if(v!=='complete')add('unknown','partial',p,'目录未声明完整；只能核对已列对象，不代表实际业务覆盖。');};
  if(!fields(input,['schema','binding','direction','catalogs','mappings','exclusions','dependencies','procedures'],'$'))return finish();
  if(input.schema!==SCHEMA)add('error','schema','$','范围资料版本不支持。');
  if(!parentsValid){add('unknown','parents','$.binding','须先修正两侧冻结规划包红线并重新导入；不保留旧映射正向结论。');return finish();}
  if(!fields(input.binding,['source','target'],'$.binding')||!same(input.binding,{source,target})){add('error','binding','$.binding','两侧冻结包、配置或来源已改变；重新生成模板并重新核对映射，不能沿用旧声明。');return finish();}
  if(input.direction!=='source-to-target')add('error','direction','$.direction','本资料仅建模正常生产侧到灾备侧；回切另列前提，不把双向复制当双主能力。');
  const objects={source:new Map(),target:new Map()},catalogs=input.catalogs;
  if(fields(catalogs,['source','target'],'$.catalogs'))for(const side of ['source','target']){
   const c=catalogs[side],p='$.catalogs.'+side;if(!fields(c,['state','source','objects'],p))continue;state(c.state,p+'.state');need(c.source,p+'.source');if(!list(c.objects,p+'.objects'))continue;
   const native=new Map(r.catalogs[side].map(g=>[g.groupId,g.tenantId])),seen=new Set(),kinds=new Map();
   for(const o of c.objects){const q=p+'.objects['+(text(o?.id)?o.id:'?')+']';if(!fields(o,['id','kind','tenantId','schemaName','tableName','groupIds'],q))continue;
    if(!text(o.id)||objects[side].has(o.id)){add('error','object-id',q,'范围对象ID缺失或重复。');continue;}objects[side].set(o.id,o);
    if(!['tenant','table'].includes(o.kind)||!text(o.tenantId))add('error','object',q,'对象须明确tenant/table及本侧原租户ID。');
    if(o.kind==='tenant'&&(o.schemaName!==null||o.tableName!==null))add('error','object',q,'整租户范围的schemaName/tableName须为null，不能混成部分表。');
    if(o.kind==='table'){need(o.schemaName,q+'.schemaName');need(o.tableName,q+'.tableName');}
    const key=JSON.stringify([o.tenantId,o.kind,o.schemaName,o.tableName]);if(seen.has(key))add('error','object-duplicate',q,'同一租户/表对象重复；不能按两个逻辑ID重复计覆盖。');seen.add(key);
    const prior=kinds.get(o.tenantId)||new Set();prior.add(o.kind);kinds.set(o.tenantId,prior);if(prior.size>1)add('error','overlap',q,'同租户的整租户范围与逐表范围重叠；本适配器须选一种目录粒度，非产品限制。');
    if(!list(o.groupIds,q+'.groupIds'))continue;if(!o.groupIds.length)add('unknown','groups',q,'缺少原生对象分布映射，不从表名或副本数量猜分片。');
    if(new Set(o.groupIds).size!==o.groupIds.length)add('error','group-duplicate',q,'同一对象分片ID重复。');
    for(const id of o.groupIds)if(!text(id)||native.get(id)!==o.tenantId)add('error','group-reference',q,'分片必须存在于本侧原DN目录且属于该租户；不能用GTM、另一侧组或DN副本ID。');
    if(o.kind==='tenant'&&!same([...o.groupIds].sort(),r.catalogs[side].filter(g=>g.tenantId===o.tenantId).map(g=>g.groupId).sort()))add('error','tenant-groups',q,'整租户范围须列出本侧该租户全部DN Group；副本数不计入分片数。');
   }
   if(c.state==='complete'&&objects[side].size===0)add('unknown','empty-catalog',p,'目录为空，尚不能证明有可复制业务。');
   if(c.state==='complete'&&r.catalogs[side].some(g=>!c.objects.some(o=>o?.tenantId===g.tenantId)))add('unknown','tenant-catalog',p,'部分原租户未列入目录；完整声明仍需原生业务目录佐证，不能报告全租户覆盖。');
  }
  const used={source:new Set(),target:new Set()},ids=new Set(),mapped=new Set(),excluded=new Set();
  if(list(input.mappings,'$.mappings'))for(const m of input.mappings){const p='$.mappings['+(text(m?.id)?m.id:'?')+']';if(!fields(m,['id','sourceObjectIds','targetObjectIds','rule','consistency','confirmation','source'],p))continue;
   if(!text(m.id)||ids.has(m.id))add('error','mapping-id',p,'映射ID缺失或重复。');ids.add(m.id);
   for(const side of ['source','target']){const k=side+'ObjectIds';if(!list(m[k],p+'.'+k))continue;if(!m[k].length)add('unknown','mapping-empty',p+'.'+k,'映射至少需要一个本侧对象。');for(const id of m[k]){if(!text(id)||!objects[side].has(id))add('error','object-reference',p+'.'+k,'映射引用必须是本侧已声明目录对象。');if(used[side].has(id))add('error','mapping-overlap',p+'.'+k,'对象被重复归入映射；把拆分/合并放在同一个映射束并说明规则，非产品限制。');used[side].add(id);if(side==='source')mapped.add(id);}}
   for(const k of ['rule','consistency','confirmation','source'])need(m[k],p+'.'+k);
   const groups=side=>[...new Set((Array.isArray(m[side+'ObjectIds'])?m[side+'ObjectIds']:[]).flatMap(id=>objects[side].get(id)?.groupIds||[]))];
   r.rows.push({id:m.id,sourceObjects:m.sourceObjectIds,targetObjects:m.targetObjectIds,sourceGroups:groups('source'),targetGroups:groups('target'),rule:m.rule??'未提供',consistency:m.consistency??'未提供',confirmation:m.confirmation??'未提供',source:m.source??'未提供'});
  }
  if(list(input.exclusions,'$.exclusions'))for(const e of input.exclusions){const p='$.exclusions';if(!fields(e,['objectId','reason','owner','source'],p))continue;if(!text(e.objectId)||!objects.source.has(e.objectId))add('error','exclusion-reference',p,'排除对象须存在于生产侧目录。');if(excluded.has(e.objectId)||mapped.has(e.objectId))add('error','exclusion-overlap',p,'对象不能同时映射与排除，也不能重复排除。');excluded.add(e.objectId);for(const k of ['reason','owner','source'])need(e[k],p+'.'+k);}
  const unmapped=[...objects.source.keys()].filter(id=>!mapped.has(id)&&!excluded.has(id));
  if(unmapped.length)add(catalogs?.source?.state==='complete'?'error':'unknown','unmapped','$.mappings','生产侧已列对象未映射或明确排除：'+unmapped.slice(0,8).join(' / ')+'；修正映射或目录完整性声明。');
  if(!mapped.size)add('unknown','no-mapping','$.mappings','尚无复制映射；不自动按相同租户名称/分片数生成一对一规则。');
  r.scopeSummary={declaredSourceObjects:objects.source.size,mappedSourceObjects:mapped.size,excludedSourceObjects:excluded.size,unmappedSourceObjects:unmapped.length};
  if(fields(input.dependencies,['state','source','items'],'$.dependencies')){const d=input.dependencies;state(d.state,'$.dependencies.state');need(d.source,'$.dependencies.source');if(list(d.items,'$.dependencies.items')){if(!d.items.length)add('unknown','dependencies','$.dependencies.items','尚无依赖目录；须收集网络、认证/密钥、应用/外部系统等及两侧共享点。');const seen=new Set();for(const v of d.items){const p='$.dependencies.items';if(!fields(v,['id','kind','shared','owner','source','failover','failback'],p))continue;if(!text(v.id)||seen.has(v.id))add('error','dependency-id',p,'依赖ID缺失或重复。');seen.add(v.id);if(!['network','security','kms','dns','application','external','operations','other'].includes(v.kind)||!['unknown','yes','no'].includes(v.shared))add('error','dependency',p,'依赖类型或共享声明无效。');if(v.shared==='unknown')add('unknown','shared',p,'共享依赖未知，不等于两侧独立。');for(const k of ['owner','source','failover','failback'])need(v[k],p+'.'+k);}}}
  if(fields(input.procedures,Object.keys(STEPS),'$.procedures'))for(const [phase,steps]of Object.entries(STEPS))if(fields(input.procedures[phase],Object.keys(steps),'$.procedures.'+phase))for(const [id,label]of Object.entries(steps)){const p='$.procedures.'+phase+'.'+id,v=input.procedures[phase][id];if(!fields(v,['state','owner','source','method'],p))continue;
   if(!['unknown','declared','unsupported'].includes(v.state))add('error','procedure-state',p,'步骤状态只接受unknown/declared/unsupported，不接受执行通过。');else if(v.state==='unsupported')add('error','unsupported',p,label+'：已声明不支持，须修改方案后重新核对。');
   const missing=['owner','source','method'].filter(k=>v[k]==null||v[k]==='');for(const k of ['owner','source','method'])if(!missing.includes(k)&&!text(v[k]))add('error','text',p+'.'+k,'须为1–2048字符文本。');
   if(v.state==='unknown'||missing.length)add('unknown','procedure',p,label+'：前提资料未齐'+(missing.length?'（'+missing.join(' / ')+'）':'')+'，不表示已经执行。');
   r.checks.push({phase,id,label,state:v.state??'unknown',owner:v.owner??'未提供',source:v.source??'未提供',method:v.method??'未提供'});
  }
  return finish();
 }
 const headers=['映射束','生产侧对象','灾备侧对象','生产侧DN分片（非副本）','灾备侧DN分片（非副本）','重分布/过滤规则','跨分片一致性','复制确认点','来源'];
 const tableRows=r=>(r?.rows||[]).map(v=>[v.id,(v.sourceObjects||[]).join(' / '),(v.targetObjects||[]).join(' / '),v.sourceGroups.join(' / '),v.targetGroups.join(' / '),v.rule,v.consistency,v.confirmation,v.source]);
 function csv(r){const cell=v=>'"'+(/^[=+@\-\t\r\n]/.test(String(v))?"'":'')+String(v).replace(/"/g,'""')+'"';return '\ufeff'+[['不可采购草稿：复制映射声明；非业务覆盖率或实施证明'],headers,...tableRows(r)].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';}
 const api={SCHEMA,MAX_BYTES,MAX_ITEMS,STEPS,template,evaluate,groupCatalog,headers,tableRows,csv};root.GoldenDBDrspReplicationScope=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
