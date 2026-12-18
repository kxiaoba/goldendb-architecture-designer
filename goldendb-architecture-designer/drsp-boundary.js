/* Two frozen planning inventories, never a DRSP deployment or election adapter. */
(function(root){'use strict';
 const json=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null),faults=root.GoldenDBFaultDomains||(typeof module==='object'&&module.exports?require('./fault-domain-diagnostics.js'):null),bom=root.GoldenDBPlannedHostBom||(typeof module==='object'&&module.exports?require('./planned-host-bom.js'):null),versions=root.GoldenDBVersionCapabilities||(typeof module==='object'&&module.exports?require('./version-capabilities.js'):null);
 const scopeApi=root.GoldenDBDrspReplicationScope||(typeof module==='object'&&module.exports?require('./drsp-replication-scope.js'):null);
 const linkageApi=root.GoldenDBDrspEvidenceLinkage||(typeof module==='object'&&module.exports?require('./drsp-evidence-linkage.js'):null);
 const filesApi=root.GoldenDBDrspEvidenceFiles||(typeof module==='object'&&module.exports?require('./drsp-evidence-files.js'):null);
 const contentApi=root.GoldenDBDrspContentMapping||(typeof module==='object'&&module.exports?require('./drsp-content-mapping.js'):null);
 const PACKAGE='goldendb-cluster-planning-v1',SCHEMA='goldendb-drsp-boundary-v1',GEOGRAPHY_SCHEMA='goldendb-drsp-geography-v1',SIDES=['source','target'],LIMITS={geographyBytes:4*1024*1024,packageBytes:4*1024*1024,workspaceBytes:10*1024*1024,hosts:2000,components:10000,groups:2000};
 const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v),arr=v=>Array.isArray(v)&&Object.keys(v).length===v.length,text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=2048&&!/[\x00-\x1f\x7f]/.test(v),num=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0,clone=v=>JSON.parse(json.canonical(v)),same=(a,b)=>json.canonical(a)===json.canonical(b),types=['CN','DN','GTM','MGR','OPS','ARBITER'];
 const time=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v.replace(/(?<!\.\d{3})Z$/,'.000Z')?Date.parse(v):NaN;
 function boundInventory(c,material){
  const physical=material?.topology,bound=material?.design?.snapshot!=null&&same(material.design.snapshot,c.snapshot),audited=bound?faults.auditPhysicalTopology(physical,c.hostZones):null;
  if(audited?.status!=='映射结构完整（声明，未认证）')return null;
  const evidence=Array.isArray(material.evidence)?material.evidence.find(e=>e?.category==='inventory'):null;
  return {configuration:clone(c.snapshot),topology:clone(physical),source:evidence?.source??null};
 }
 function createPackage(c,hosts,material,review,options={}){
  const plan=clone({entry:c.entry,structuralStatus:c.structuralStatus,snapshot:c.snapshot,hostZones:c.hostZones,components:c.components,replicaGroups:c.replicaGroups});
  return {schema:PACKAGE,exportStatus:'不可采购草稿',packageId:options.packageId||root.crypto.randomUUID(),exportedAt:options.exportedAt||new Date().toISOString(),plan,hosts:clone(hosts.map(h=>({id:h.id,zone:c.hostZones.find(z=>z.id===h.id)?.zone??null,spec:h.spec??null,componentIds:c.components.filter(v=>v.hostId===h.id).map(v=>v.id)}))),inventory:boundInventory(c,material),review:{status:review?.status??'未评估',errorCount:review?.errorCount??0,unknownCount:review?.unknownCount??1,canDeploy:false}};
 }
 function template(){return {schema:SCHEMA,source:null,target:null,requirements:{rpoSeconds:null,rtoSeconds:null},replication:{mode:'unknown',protection:'unknown',source:null,confirmation:null}};}
 function checkFixedSnapshot(plan,zones,components,error){
  const path='$.plan.snapshot',snapshot=plan.snapshot;
  const fixed=root.GoldenDBFixed||(typeof module==='object'&&module.exports?require('./fixed-planner.js'):null);
  if(!fixed||snapshot.schema!=='goldendb-fixed-v1'||!obj(snapshot.config)||!arr(snapshot.hosts)){
   error('fixed-constraints',path,'固定台数规划缺少完整配置、逐机快照或校验模块。请从固定台数入口重新导出。');return;
  }
  if(Object.hasOwn(snapshot.config,'productMode')){
   const product=snapshot.product;
   const declaration=versions.resolvePlanningProduct(product?.key,product?.targetVersion);
   const tenants=snapshot.config.tenants;
   if(declaration.issue||declaration.mode!==product.mode||declaration.mode!==snapshot.config.productMode||
      !Array.isArray(tenants)||snapshot.deploymentShape!==versions.effectiveDeploymentShape(tenants.filter(t=>t?.shards>1).length,tenants.length)){
    error('fixed-shape',path,'固定台数产品形态与租户组网声明不一致，请在原入口重算后导出。');return;
   }
  }
  let audit;
  try{audit=fixed.audit(snapshot.config,snapshot.hosts);}catch{
   error('fixed-constraints',path,'固定台数规划参数无效。请回原入口核对库存、同机上限和副本配置，重新导出。');return;
  }
  if(!audit.passed){
   const first=audit.errors[0];
   error('fixed-constraints',path,'固定台数结构复核未通过（'+first.code+'）：'+first.detail+'。请回原入口修正后重新导出。');return;
  }
  const expected=fixed.componentDirectory(snapshot.hosts);
  if(expected.length!==components.size||snapshot.hosts.length!==zones.size||
     snapshot.hosts.some(h=>zones.get(h.id)!==String(h.site))||
     expected.some(c=>!components.has(c.id)||!same(c,components.get(c.id)))||
     plan.replicaGroups.some(g=>g.keyKind!=='id')){
   error('fixed-projection','$.plan','固定台数的主机、中心、组件身份或主从与原快照不一致。请从原入口重新导出。');
  }
 }
 function auditPackage(input,now=new Date().toISOString()){
  const r={valid:false,issues:[],summary:null,hostRows:[],bomRows:[],physicalHosts:null,physicalDcs:null,groups:[]},add=(severity,code,path,message)=>r.issues.push({severity,code:'drsp-'+code,path,message}),error=(k,p,s)=>add('error',k,p,s),unknown=(p,s)=>add('unknown','missing',p,s);
  const finish=()=>{r.valid=!!r.summary&&!r.issues.some(v=>v.severity==='error');if(!r.valid){r.summary=null;r.hostRows=[];r.bomRows=[];r.groups=[];r.physicalHosts=null;r.physicalDcs=null;}return r;};
  const fields=(v,keys,p)=>{if(!obj(v)){error('type',p,'须为对象');return false;}for(const k of Object.keys(v))if(!keys.includes(k))error('field',p+'.'+k,'未支持字段，不能导入实施通过或额外计数。');return true;};
  if(input==null){unknown('$','请从单集群规划入口导出本侧集群规划包，再分别导入两侧。');return finish();}
  if(!json||!faults||!bom||!versions){error('module','$','规划、版本或清单模块未加载。');return finish();}
  try{if(new TextEncoder().encode(json.canonical(input)).length>LIMITS.packageBytes)throw Error();}catch{error('budget','$','规划包须为有限JSON且不超过4MiB工具规模保护，非产品上限。');return finish();}
  if(!fields(input,['schema','exportStatus','packageId','exportedAt','plan','hosts','inventory','review'],'$'))return finish();
  if(input.schema!==PACKAGE||input.exportStatus!=='不可采购草稿'||!text(input.packageId))error('package','$','只接受本工具独立集群规划包，旧诊断JSON不能冒充此包。');
  if(!Number.isFinite(time(now))||!Number.isFinite(time(input.exportedAt))||time(input.exportedAt)>time(now))error('time','$.exportedAt','导出UTC时间无效或晚于检查时间。');
  if(!fields(input.plan,['entry','structuralStatus','snapshot','hostZones','components','replicaGroups'],'$.plan'))return finish();const p=input.plan;
  if(!['business','reverse','fixed'].includes(p.entry)||!['passed','blocked','unknown'].includes(p.structuralStatus)||!obj(p.snapshot))error('plan','$.plan','缺少当前冻结入口、结构状态或快照。');
  if(p.structuralStatus==='blocked')error('plan-blocked','$.plan.structuralStatus','本侧规划存在结构/落位红线，先回到单集群入口修正。');else if(p.structuralStatus==='unknown')unknown('$.plan.structuralStatus','本侧结构尚未核对，不把未知规划变成DRSP实施清单。');
  if(obj(p.snapshot)&&(p.entry==='business'||p.entry==='reverse')){
   const siteIssue=versions.productionSiteIssue(p.snapshot);
   if(siteIssue)error('production-site','$.plan.snapshot.mode',siteIssue);
  }
  for(const [k,n]of Object.entries({hosts:LIMITS.hosts}))if(!arr(input[k])||!input[k].length||input[k].length>n)error('budget','$.'+k,'主机目录缺失或超过2000台工具保护，非产品上限。');
  for(const [k,n]of Object.entries({hostZones:LIMITS.hosts,components:LIMITS.components,replicaGroups:LIMITS.groups}))if(!arr(p[k])||p[k].length>n)error('budget','$.plan.'+k,'目录缺失或超过工具规模保护 '+n+'，非产品上限。');
  if(r.issues.some(v=>v.severity==='error'))return finish();
  const zs=new Map(),hs=new Map(),cs=new Map();for(const h of p.hostZones){if(!fields(h,['id','zone'],'$.plan.hostZones')||!text(h?.id)||!text(h?.zone)||zs.has(h.id)){error('host-zone','$.plan.hostZones','主机与中心身份缺失或重复。');continue;}zs.set(h.id,h.zone);}
  for(const h of input.hosts){if(!fields(h,['id','zone','spec','componentIds'],'$.hosts')||!text(h.id)||hs.has(h.id)||zs.get(h.id)!==h.zone||!arr(h.componentIds)||h.componentIds.some(v=>!text(v))||new Set(h.componentIds).size!==h.componentIds.length){error('host','$.hosts','主机身份/中心或完整实例列表有误。');continue;}hs.set(h.id,h);if(h.spec!=null){if(!obj(h.spec))error('spec','$.hosts','主机规格须为对象或null。');else for(const k of ['cores','memoryGb','diskTb'])if(h.spec[k]!=null&&(!num(h.spec[k])||k!=='diskTb'&&h.spec[k]===0||k==='cores'&&!Number.isInteger(h.spec[k])))error('spec','$.hosts.spec.'+k,'冻结规格必须是有效非负数，CPU/内存应大于0；CPU为物理核。');}}
  if(hs.size!==zs.size)error('host-coverage','$.hosts','主机清单与冻结中心目录未恰好对应。');
  for(const v of p.components){if(!fields(v,['id','type','tenantId','group','role','hostId','zone'],'$.plan.components')||!text(v.id)||cs.has(v.id)||!types.includes(v.type)||!text(v.role)||!hs.has(v.hostId)||zs.get(v.hostId)!==v.zone||v.tenantId!==null&&!text(v.tenantId)){error('component','$.plan.components','组件身份、类型、租户或宿主机/中心归属有误。');continue;}cs.set(v.id,v);}
  if([...hs.values()].some(h=>!obj(h.spec)||!num(h.spec.cores)||!num(h.spec.memoryGb)||!num(h.spec.diskTb)))unknown('$.hosts.spec','部分主机规格未提供，数量对照不能代替CPU/内存/净磁盘、IO和故障承载核对。');
  if([...cs.values()].some(v=>v.type==='ARBITER'))error('arbiter-adapter','$.plan.components','当前规划入口尚无原生仲裁部署/资源适配，不能靠导入新增仲裁BOM。');
  for(const h of hs.values())if(!same([...h.componentIds].sort(),[...cs.values()].filter(v=>v.hostId===h.id).map(v=>v.id).sort()))error('component-coverage','$.hosts','逐机实例清单与冻结完整组件目录不一致，不能少落或重复计数。');
  for(const g of p.replicaGroups)if(!obj(g)||!['id','role'].includes(g.keyKind))error('member-key','$.plan.replicaGroups','组须保留当前入口的成员身份口径id/role，不能混用。');
  if(r.issues.some(v=>v.severity==='error'))return finish();
  if(p.entry==='fixed')checkFixedSnapshot(p,zs,cs,error);
  else if(p.snapshot.schema==='goldendb-fixed-v1')error('fixed-projection','$.plan.entry','固定台数快照须保留原入口身份，请从原入口重新导出。');
  if(r.issues.some(v=>v.severity==='error'))return finish();
  const defs=new Map(p.replicaGroups.map(g=>[g.id,g]));const structural=faults.evaluate({groups:p.replicaGroups,hosts:p.hostZones,components:p.components.map(v=>({...v,memberKey:defs.get(v.group)?.keyKind==='id'?v.id:v.role}))},null,false);
  const budgetIssue=structural.issues.find(v=>v.code==='budget');if(budgetIssue)error('budget','$.plan.replicaGroups',budgetIssue.detail);else if(!structural.groups.length||structural.groups.some(g=>!g.complete)||structural.issues.some(v=>v.code!=='physical-mapping'))error('replicas','$.plan.replicaGroups','期望副本/管理目录与实际落位不完整或同组同机；先修正本侧，不把部分清单当完整BOM。');
  r.groups=structural.groups.map(g=>({id:g.id,type:g.type,expected:g.expected,placed:g.placed}));
  const product=p.snapshot.product;if(product==null)unknown('$.plan.snapshot.product','固定台数入口未绑定产品/完整构建；只比较结构清单，不猜V6/V7/Lite或DRSP支持。');else{const deployment=versions.assessPlanningDeployment({key:product.key,rawBuild:product.targetVersion,carrier:'physical',topology:p.snapshot.mode,entry:p.entry});if(!deployment.canPlan||deployment.product.productId!==product.productId||deployment.product.targetVersion!==product.targetVersion)error('product','$.plan.snapshot.product','产品、完整构建或本侧拓扑未匹配现有单集群模型，不能套用V6组件清单。');}
  if(p.entry==='fixed'&&product!=null&&!Object.hasOwn(p.snapshot.config,'productMode'))
   unknown('$.plan.snapshot.config','历史固定台数包仅按数量结构回读。请在原入口重新绑定产品并核对租户形态后导出。');
  if(!fields(input.review,['status','errorCount','unknownCount','canDeploy'],'$.review'))return finish();const review=input.review;
  if(!['未评估','阻断','待独立核验'].includes(review.status)||![review.errorCount,review.unknownCount].every(v=>Number.isSafeInteger(v)&&v>=0)||review.canDeploy!==false)error('review','$.review','只接受原门禁诊断状态及非负整数缺项数，不接受实施批准。');else if(review.errorCount>0||review.status==='阻断')error('review-redline','$.review','本侧原生产材料有红线，先回到单集群入口修正再重新导出。');
  let mappedDcCount=null;
  if(input.inventory==null)unknown('$.inventory','缺少绑定本侧快照的完整物理主机/机房映射，不能给出实物去重总数。');else if(fields(input.inventory,['configuration','topology','source'],'$.inventory')){if(!same(input.inventory.configuration,p.snapshot))error('inventory-binding','$.inventory.configuration','物理映射未绑定本侧冻结快照。');if(!text(input.inventory.source))unknown('$.inventory.source','缺少物理资产映射来源。');const physical=faults.auditPhysicalTopology(input.inventory.topology,p.hostZones);if(physical.status!=='映射结构完整（声明，未认证）')error('inventory','$.inventory.topology',physical.detail||'完整物理映射无效。');else{
   r.physicalHosts=input.inventory.topology.hosts.map(h=>({id:h.id,physicalId:h.physicalId,clusterId:h.clusterId}));
   const assetsByHost=new Map(r.physicalHosts.map(h=>[h.id,h.physicalId]));
   r.physicalDcs=physical.domains.filter(d=>d.kind==='dc').map(d=>({
    localDcId:d.id,assetIds:[...d.hosts].map(id=>assetsByHost.get(id)).sort()
   })).sort((a,b)=>a.localDcId<b.localDcId?-1:a.localDcId>b.localDcId?1:0);
   mappedDcCount=r.physicalDcs.length;
  }if(new Set(r.physicalHosts?.map(h=>h.clusterId)).size!==1)error('single-cluster','$.inventory.topology','每侧必须是一个独立集群的规划，不能把多集群放进单侧包。');}
  const frozenHosts=p.entry==='fixed'?p.snapshot.hosts:p.entry==='reverse'?p.snapshot.serverPlan:p.snapshot.serverSizing?.serverPlan;
  if(!arr(frozenHosts)||!frozenHosts.length)unknown('$.plan.snapshot','冻结快照未包含完整逐机原清单，不能认证源清单往返一致性。');else{
   const frozenIds=frozenHosts.map(h=>h?.id);if(frozenIds.some(id=>!text(id))||new Set(frozenIds).size!==frozenIds.length||!same([...frozenIds].sort(),[...hs.keys()].sort()))error('frozen-hosts','$.hosts','主机目录与原快照逐机清单不一致。');
   for(const old of frozenHosts){const h=hs.get(old?.id);if(!h)continue;const ids=arr(old.roles)?old.roles.map(role=>JSON.stringify([old.id,role])):arr(old.components)?old.components.map(v=>v?.id):null;if(ids&&!same([...ids].sort(),[...h.componentIds].sort()))error('frozen-components','$.hosts','实例身份与原快照逐机落位不一致；回原入口重算，不手工缩减。');if((arr(old.roles)||arr(old.components))&&!same(old.spec??null,h.spec))error('frozen-spec','$.hosts.spec','服务器规格与原快照不同，不能在双集群导入中静默改BOM。');}
  }
  const expected=p.entry==='fixed'?{DN:p.snapshot.summary?.DN,CN:p.snapshot.summary?.CN,GTM:p.snapshot.summary?.GTM,MGR:p.snapshot.summary?.['管理'],OPS:p.snapshot.summary?.['运维CN']}:{DN:p.snapshot.dnInstances,CN:p.snapshot.totalCn,GTM:p.snapshot.gtmNodes,MGR:p.snapshot.managementNodes};
  for(const [type,n]of Object.entries(expected)){if(n==null)unknown('$.plan.snapshot','原快照缺少 '+type+' 合计，不能把新导入计数当源结果认证。');else if(!Number.isSafeInteger(n)||n<0||n!==[...cs.values()].filter(v=>v.type===type).length)error('frozen-count','$.plan.snapshot','原快照 '+type+' 合计与当前完整目录不一致。');}
  const b=bom.evaluate([...hs.values()].map(h=>({id:h.id,zone:h.zone,spec:h.spec,types:[...cs.values()].filter(v=>v.hostId===h.id).map(v=>v.type)})));for(const message of b.issues)error('bom','$.hosts',message);
  r.bomRows=b.rows.map(row=>({...row}));const counts=Object.fromEntries(types.map(type=>[type,[...cs.values()].filter(v=>v.type===type).length]));
  r.summary={entry:p.entry,packageId:input.packageId,productId:product?.productId??null,targetVersion:product?.targetVersion??null,hosts:hs.size,zones:new Set(zs.values()).size,mappedDcCount,components:cs.size,counts,reviewStatus:review.status,unknownCount:review.unknownCount,plannedSpecificationsOnly:true};
  r.hostRows=[...hs.values()].map(h=>({id:h.id,zone:h.zone,spec:h.spec,componentIds:h.componentIds,components:h.componentIds.map(id=>cs.get(id))}));return finish();
 }
 function geographyTemplate(w,r){
  if(!SIDES.every(side=>r[side]?.summary?.zones===2&&r[side].physicalDcs?.length===2&&text(w[side].inventory.source)))return null;
  const bySide=map=>Object.fromEntries(SIDES.map(side=>[side,map(side)]));
  return {schema:GEOGRAPHY_SCHEMA,evidenceRef:null,
   binding:bySide(side=>({packageId:w[side].packageId,exportedAt:w[side].exportedAt,
    inventorySource:w[side].inventory.source,centres:r[side].physicalDcs})),
   mappings:bySide(side=>r[side].physicalDcs.map(({localDcId})=>({localDcId,siteId:null,cityId:null})))};
 }
 function checkGeography(input,template,add){
  if(input==null)return null;
  const error=(code,path,message)=>add('error','geo-'+code,'$.geography'+path,message);
  const fieldShape=(value,keys)=>obj(value)&&Object.keys(value).every(k=>keys.includes(k));
  const status='资料存在冲突或错误';
  if(!template)return '待补两侧各两个实际机房映射及来源';
  if(!fieldShape(input,['schema','evidenceRef','binding','mappings'])||input.schema!==GEOGRAPHY_SCHEMA){
   error('schema','','地理资料格式错误，请下载当前机房与城市模板。');return status;
  }
  if(input.binding==null||!same(input.binding,template.binding)){
   error('binding','.binding','资料所绑定的规划包、资产来源或实际机房主机目录已改变。请重新下载模板，核对后重新导入。');return status;
  }
  if(!fieldShape(input.mappings,SIDES)){
   error('mapping','.mappings','机房映射仅接受生产侧和灾备侧。');return status;
  }
  let invalid=false,incomplete=input.evidenceRef==null;
  if(input.evidenceRef!=null&&!text(input.evidenceRef)){
   error('source','.evidenceRef','请填写项目资产目录来源或导出记录。');invalid=true;
  }
  const sites=new Set(),cities={source:new Set(),target:new Set()};
  for(const side of SIDES){
   const path='.mappings.'+side,rows=input.mappings[side]??[];
   const expected=new Set(template.mappings[side].map(v=>v.localDcId)),used=new Set();
   if(!arr(rows)||rows.length>expected.size){error('mapping',path,'只能填写模板列出的两个在用机房。');invalid=true;continue;}
   for(const [index,row] of rows.entries()){
    const rowPath=path+'['+index+']';
    if(!fieldShape(row,['localDcId','siteId','cityId'])||!expected.has(row.localDcId)||used.has(row.localDcId)){
     error('local-dc',rowPath,'机房须与本侧在用机房一一对应，不得重复或添加空机房。');invalid=true;continue;
    }
    used.add(row.localDcId);
    for(const field of ['siteId','cityId']){
     const value=row[field];
     if(value==null){incomplete=true;continue;}
     if(!text(value)||value.length>256){error('id',rowPath+'.'+field,'请填写项目统一编号，最长 256 字符。');invalid=true;continue;}
     if(field==='cityId'){cities[side].add(value);continue;}
     if(sites.has(value)){error('shared-site',rowPath+'.siteId','统一机房编号 '+value+' 重复，四个中心需要四座不同机房。核对别名或修订拓扑。');invalid=true;}
     sites.add(value);
    }
   }
   if(used.size!==expected.size)incomplete=true;
   if(cities[side].size>1){error('split-city',path,'本侧两个机房声明为不同城市，与本双集群候选每侧同城双中心的口径冲突。');invalid=true;}
  }
  if([...cities.source].some(id=>cities.target.has(id))){
   error('same-city','.mappings','生产侧和灾备侧声明含同一城市。四座机房无法满足本候选的两地口径，请复核城市统一编号或修订方案。');invalid=true;
  }
  if(invalid)return status;
  if(incomplete){
   add('unknown','geo-incomplete','$.geography','补齐四座在用机房的统一机房编号、城市编号及资产目录来源。');
   return '地理资料待补齐';
  }
  return '声明为两城四机房，待核验原件及共享依赖';
 }
 function sameFixedPlacement(source,target){
  if(source.summary.entry!=='fixed'||target.summary.entry!=='fixed'||source.hostRows.length!==target.hostRows.length)return false;
  const targetHosts=new Map(target.hostRows.map(h=>[h.id,h]));
  return source.hostRows.every(h=>{
   const peer=targetHosts.get(h.id);
   return peer&&peer.zone===h.zone&&same([...h.componentIds].sort(),[...peer.componentIds].sort());
  });
 }
 const waitingForFixedAssets=r=>r.issues.some(i=>i.code==='drsp-fixed-asset-confirmation');
 function withdraw(r,status='阻断'){r.status=status;r.inventoryCompared=false;r.logicalHostTotal=null;r.declaredPhysicalHostTotal=null;r.roleTotals=null;if(r.evidenceLinkage)r.evidenceLinkage={...r.evidenceLinkage,resourceRows:[],streamRows:[],drillRows:[],declarationsMatched:false};if(r.replicationScope)r.replicationScope={...r.replicationScope,rows:[],checks:[],scopeSummary:null,declaredComplete:false};for(const side of ['source','target'])if(r[side])r[side]={...r[side],summary:null,hostRows:[],bomRows:[],groups:[],physicalHosts:null,physicalDcs:null,valid:false};return r;}
 function evaluate(input,now=new Date().toISOString()){
  const r={schema:SCHEMA,status:'未评估',issues:[],source:null,target:null,inventoryCompared:false,logicalHostTotal:null,declaredPhysicalHostTotal:null,roleTotals:null,locationCheck:null,geographyStatus:null,geographyTemplate:null,recoveryTargets:{rpoSeconds:null,rtoSeconds:null},replicationScope:null,evidenceLinkage:null,fileEvidence:null,contentReport:null,canDeploy:false,authenticated:false,bomComplete:false,drspReady:false,limitation:'仅并列两个冻结单集群规划；不合并DN/GTM/管理组、不创建DRSP组件。复制、许可、接管及回切未实施核验；所有导出均为不可采购草稿。'};
  const add=(severity,code,path,message)=>r.issues.push({severity,code:'drsp-'+code,path,message});
  const finish=()=>{if(r.issues.some(v=>v.severity==='error'))return withdraw(r);if(waitingForFixedAssets(r)){r.status='两侧落位相同，独立资产待核';return r;}if(input?.rawEvidence!=null||input?.contentMapping!=null){r.fileEvidence=filesApi?.empty('正在重新计算原文件摘要；不沿用保存的结果。')??null;return withdraw(r,'原文件待字节核对');}r.status=r.inventoryCompared?'双集群规划清单已并列；DRSP实施未评估':'未评估';return r;};
  if(input==null){add('unknown','missing','$','先导入两侧独立集群规划包。');return finish();}
  try{if(!obj(input)||new TextEncoder().encode(json.canonical(input)).length>LIMITS.workspaceBytes)throw Error();}catch{add('error','budget','$','工作区须为完整有限JSON且不超过10MiB工具保护，非产品上限。');return finish();}
  for(const k of Object.keys(input))if(!['schema','source','target','requirements','replication','geography','replicationScope','evidenceLinkage','rawEvidence','contentMapping'].includes(k))add('error','field','$.'+k,'未知字段；不能声明实施通过或注入额外采购数量。');if(input.schema!==SCHEMA)add('error','schema','$','不支持此双集群工作区版本。');
  for(const side of ['source','target']){r[side]=auditPackage(input[side],now);for(const i of r[side].issues)r.issues.push({...i,path:'$.'+side+i.path.slice(1)});}
  if(input.source?.packageId&&input.source.packageId===input.target?.packageId)add('error','same-package','$','不能把同一规划包同时当两套独立集群；分别规划和导出，再核实实物资产。');
  const req=input.requirements,rep=input.replication;
  if(!obj(req)||Object.keys(req).some(k=>!['rpoSeconds','rtoSeconds'].includes(k)))add('error','requirements','$.requirements','目标仅接受rpoSeconds/rtoSeconds对象。');else for(const k of ['rpoSeconds','rtoSeconds']){
   if(req[k]==null)continue;
   if(!num(req[k])||req[k]>1e9)add('error','target','$.requirements.'+k,'目标须为非负有限秒数，1e9为工具保护；目标不等于已实现。');
   else r.recoveryTargets[k]=req[k];
  }
  if(!obj(rep)||Object.keys(rep).some(k=>!['mode','protection','source','confirmation'].includes(k))||!['unknown','asynchronous','synchronous'].includes(rep.mode)||!['unknown','none','declared'].includes(rep.protection))add('error','replication','$.replication','复制方式只接受unknown/asynchronous/synchronous；保护声明为unknown/none/declared。');else{if(rep.mode==='unknown'||!text(rep.source)||!text(rep.confirmation))add('unknown','replication','$.replication','复制策略、版本来源或确认点不全，不能保证RPO/RTO；同步名称也不是端到端持久性证明。');if(req?.rpoSeconds===0&&rep.mode==='asynchronous'&&rep.protection==='none'&&text(rep.source))add('error','rpo-conflict','$.requirements.rpoSeconds','已声明纯异步且无保护，不能承诺RPO目标0；保留目标，调整策略或经项目批准调整目标。');}
  if(r.source?.valid&&r.target?.valid){
   const bothMapped=r.source.physicalHosts&&r.target.physicalHosts;
   if(bothMapped){
    const ids=new Set(r.source.physicalHosts.map(h=>h.physicalId));
    const shared=r.target.physicalHosts.filter(h=>ids.has(h.physicalId));
    if(shared.length)add('error','shared-physical-host','$','两侧出现相同physicalId：'+shared.slice(0,5).map(h=>h.physicalId).join(' / ')+'；核对全局资产编码，确认前不能当两套独立主机采购。');
   }
   const bothSourced=bothMapped&&text(input.source.inventory.source)&&text(input.target.inventory.source);
   if(!bothSourced&&sameFixedPlacement(r.source,r.target)){
    add('unknown','fixed-asset-confirmation','$','两个固定台数规划的主机、中心和组件落位完全相同。重复导出会生成不同编号。请在各自的固定台数入口补齐绑定原方案的物理主机映射及来源，确认两侧资产编号在同一口径下不重叠，然后重新导出。');
   }else{
    r.inventoryCompared=true;
    r.logicalHostTotal=r.source.summary.hosts+r.target.summary.hosts;
    r.roleTotals=Object.fromEntries(types.map(t=>[t,r.source.summary.counts[t]+r.target.summary.counts[t]]));
    if(bothMapped)r.declaredPhysicalHostTotal=r.logicalHostTotal;
   }
   r.locationCheck=Object.fromEntries(SIDES.map(side=>{
    const {zones,mappedDcCount}=r[side].summary;
    return [side,{logicalCenters:zones,mappedDcCount}];
   }));
   if(r.source.summary.zones!==2||r.target.summary.zones!==2){
    add('unknown','four-centres','$','当前不是每侧2个规划中心，尚不满足两地四中心候选口径；不自动删除/复制中心。');
   }else{
    for(const side of SIDES){
     const {mappedDcCount}=r.locationCheck[side];
     if(mappedDcCount!==null&&mappedDcCount<2){
      const label=side==='source'?'生产侧':'灾备侧';
      add('error','dc-collapse','$.'+side+'.inventory.topology',label+'两个规划中心只落在 '+mappedDcCount+' 个物理机房，不能按两地四中心继续核对。请从资产目录核对主机 → AZ → 机房归属；确认只有一个机房时，用实际部署方案重新规划。');
     }
    }
   }
   if(r.inventoryCompared&&!r.issues.some(v=>v.severity==='error'))r.geographyTemplate=geographyTemplate(input,r);
   r.geographyStatus=checkGeography(input.geography,r.geographyTemplate,add);
   add('unknown','geography','$','需独立核对两侧实际机房、城市和共享依赖。逻辑标签与资产声明需对照项目原件。');
  }
  if(scopeApi){r.replicationScope=scopeApi.evaluate(input.replicationScope??null,input.source,input.target,r.inventoryCompared&&!r.issues.some(v=>v.severity==='error'));for(const i of r.replicationScope.issues)r.issues.push({...i,code:input.replicationScope==null?'drsp-scope':i.code,path:'$.replicationScope'+i.path.slice(1)});}else add(input.replicationScope==null?'unknown':'error','scope','$','复制范围模块未加载；不接受未经核对的映射资料。');
  if(linkageApi){r.evidenceLinkage=linkageApi.evaluate(input.evidenceLinkage??null,input,r.replicationScope?.declaredComplete&&!r.issues.some(i=>i.severity==='error'),now);for(const i of r.evidenceLinkage.issues)r.issues.push({...i,path:'$.evidenceLinkage'+i.path.slice(1)});}else add(input.evidenceLinkage==null?'unknown':'error','link-module','$','证据关联模块未加载，不能判断原生同步与事件关联。');
  add('unknown','implementation','$','须补目标构建组合、DRSP版本/授权、DRSP组件实际部署与资源、两侧独立控制面、链路/端口、接管容量、旧主隔离、客户端切流、反向同步/回切及端到端演练；本批不生成可实施DRSP模板。');return finish();
 }
 async function evaluateWithFiles(input,now=new Date().toISOString()){
  // Validate the complete workspace budget before removing optional attachment bytes.
  const initial=evaluate(input,now);if(waitingForFixedAssets(initial)||input?.rawEvidence==null&&input?.contentMapping==null)return initial;
  if(initial.issues.some(i=>i.severity==='error')){initial.fileEvidence=filesApi?.empty('先修正上层红线；不保留旧文件核对结果。')??null;return initial;}
  if(!filesApi){initial.issues.push({severity:'error',code:'file-module',path:'$.rawEvidence',message:'原文件摘要模块未加载，不能绕过字节核对。'});return withdraw(initial);}
  const snap=clone(input),without={...snap};delete without.rawEvidence;delete without.contentMapping;const r=evaluate(without,now);
  try{r.fileEvidence=await filesApi.audit(snap.rawEvidence,snap.evidenceLinkage);for(const i of r.fileEvidence.issues)r.issues.push({...i,path:'$.rawEvidence'+i.path.slice(1)});if(snap.contentMapping!=null){if(!contentApi)throw Error('字段对账模块未加载');r.contentReport=await contentApi.evaluate(snap.contentMapping,snap.evidenceLinkage??null,snap.rawEvidence??null);for(const i of r.contentReport.issues)r.issues.push({...i,path:'$.contentMapping'+i.path.slice(1)});}}catch{r.fileEvidence=filesApi.empty('摘要核对未完成，请重新选择文件；不能保留之前的匹配结果。');r.issues.push({severity:'error',code:'file-read',path:'$.rawEvidence',message:'原文件摘要核对失败。'});}
  return r.issues.some(i=>i.severity==='error')?withdraw(r):r;
 }
 const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function prioritizedIssues(issues){
  const rank=i=>i.severity==='error'?0:i.code==='drsp-fixed-asset-confirmation'?1:2;
  return [...issues].sort((a,b)=>rank(a)-rank(b));
 }
 function locationText(r){
  if(!r.locationCheck)return '';
  const sideText=side=>{
   const {logicalCenters,mappedDcCount}=r.locationCheck[side];
   return (side==='source'?'生产侧':'灾备侧')+' '+logicalCenters+' 个规划中心，物理机房 '+(mappedDcCount===null?'待提供映射':mappedDcCount+' 个（按主机落位声明）');
  };
  return sideText('source')+'。'+sideText('target')+'。'+(r.geographyStatus??'两侧是否位于不同城市、是否共用物理机房及共享依赖仍待核验')+'。';
 }
 function specText(s){return s?String(s.model??'机型待确认')+' / '+(s.cores??'未知')+'物理核 / '+(s.memoryGb??'未知')+'GB / '+(s.diskTb??'未知')+'TB（规划原口径，非净容量通过）':'规格未提供';}
 const headers=['集群侧','规划主机','规划中心','服务器规格（原规划）','组件类型','数量','实例身份（仅本侧有效）'];
 function hostCells(r){if(waitingForFixedAssets(r))return [];return ['source','target'].flatMap(side=>(r[side]?.hostRows||[]).map(h=>[side==='source'?'生产侧':'灾备侧',h.id,h.zone,specText(h.spec),[...new Set(h.components.map(v=>v.type))].sort().join('+')||'空闲/预留',h.components.length,h.componentIds]));}
 function tableRows(r){return hostCells(r).map(([side,id,zone,spec,roles,count,ids])=>[side,id,zone,spec,roles,count,ids.join(' / ')]);}
 function csv(r){const cell=v=>{const s=String(v);return '"'+(/^[=+@\-\t\r\n]/.test(s)?"'"+s:s).replace(/"/g,'""')+'"';};return '\ufeff'+[['不可采购草稿：两侧规划主机合计，非DRSP完整采购清单'],headers,...tableRows(r)].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';}
 function siteInventory(r) {
  if (!r.inventoryCompared) return [];
  return ['source', 'target'].flatMap(side => {
   const byZone = new Map();
   for (const host of r[side].hostRows) {
    if (!byZone.has(host.zone)) byZone.set(host.zone, { side, zone:host.zone, hosts:0, unused:0,
     components:0, counts:Object.fromEntries(types.map(type => [type, 0])) });
    const site = byZone.get(host.zone);
    site.hosts++;
    site.components += host.components.length;
    if (!host.components.length) site.unused++;
    for (const component of host.components) site.counts[component.type]++;
   }
   return [...byZone.values()];
  });
 }

 function siteSummaryHtml(r) {
  const labels = { CN:'CN', DN:'DN', GTM:'GTM', MGR:'管理', OPS:'运维CN', ARBITER:'仲裁' };
  const sites = siteInventory(r);
  if (!sites.length) return '';
  return '<div class="drsp-site-summary" aria-label="两侧逐中心落位汇总">' + sites.map(site => `
    <article data-site-summary data-side="${site.side}" data-zone="${esc(site.zone)}">
      <h3>${site.side === 'source' ? '生产侧' : '灾备侧'} · 中心 ${esc(site.zone)}</h3>
      <p>规划主机 ${site.hosts} 台 · 无实例落位 ${site.unused} 台 · 组件 ${site.components} 个</p>
      <p>${Object.entries(labels).map(([key, label]) => label + ' ' + site.counts[key]).join(' · ')}</p>
    </article>`).join('') + '</div>';
 }
 function recoveryObjectivesText(r) {
  const targets=r.recoveryTargets;
  const target=value=>value==null?'待提供':value+' 秒';
  return '项目要求 · RPO 目标 '+target(targets?.rpoSeconds)+'，实测 未评估 · RTO 目标 '+target(targets?.rtoSeconds)+'，实测 未评估。';
 }
 function scopeHtml(r){const s=r.replicationScope;if(!s||!s.scopeSummary)return '';const q=s.scopeSummary;return '<h2>复制范围与回切资料</h2><p>'+esc(s.status)+'；生产侧已列对象 '+q.declaredSourceObjects+'，映射 '+q.mappedSourceObjects+'，明确排除 '+q.excludedSourceObjects+'，未映射 '+q.unmappedSourceObjects+'。以上为声明目录计数，不是数据覆盖率。</p><div class="scroll"><table class="scope-table"><thead><tr>'+scopeApi.headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+scopeApi.tableRows(s).map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div><ul>'+s.checks.map(v=>'<li>'+esc((v.phase==='takeover'?'接管':'回切')+' / '+v.label+' / '+v.state+' / '+v.owner+' / '+v.method+' / '+v.source)+'</li>').join('')+'</ul>';}
 function linkageHtml(r){const v=r.evidenceLinkage;if(!v||!linkageApi.tableRows(v).length)return '';return '<h2>DRSP原生资料关联</h2><p>'+esc(v.status)+'；增量资源不加入原采购BOM，位置比较与步骤观测均为声明。</p>'+linkageApi.sections(v).filter(s=>s.rows.length).map(s=>'<h3>'+esc(s.title)+'</h3><div class="scroll"><table><thead><tr>'+s.headers.map(v=>'<th>'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+s.rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>').join('');}
 function fileHtml(r){const f=r.fileEvidence;if(!f?.rows?.length)return '';return '<h2>原文件字节核对</h2><p>'+esc(f.status)+'；字节匹配 '+f.matchedCount+' / '+f.expectedCount+'；去重字节文件 '+f.uniqueFileCount+' 份，共 '+f.totalBytes+' 字节。不代表来源真实或原生解析通过。</p><div class="scroll"><table><thead><tr>'+filesApi.headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+filesApi.tableRows(f).map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
 function contentHtml(r){const c=r.contentReport;if(!c?.rows?.length)return '';return '<h2>项目JSON字段对账</h2><p>'+esc(c.status)+'；仅核对所选字段，未证明完整目录或原生语义。</p><div class="scroll"><table><thead><tr>'+contentApi.headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+contentApi.tableRows(c).map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
 function html(r) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>不可采购草稿 · GoldenDB DRSP双集群核对</title>
    <style>
      *{box-sizing:border-box}body{font-family:sans-serif;margin:24px;color:#193744}h1{font-size:24px}
      p,li,td,th{line-height:1.5;overflow-wrap:anywhere}
      table{border-collapse:collapse;min-width:1000px;width:100%}td,th{border:1px solid #ccd8dd;padding:7px;text-align:left;vertical-align:top}
      .scroll{max-width:100%;overflow:auto}.scope-table{min-width:1500px}.scope-table th{white-space:nowrap}.scope-table td{min-width:110px}
      .drsp-instance{display:inline-block;max-width:100%}
      .drsp-site-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
      .drsp-site-summary article{min-width:0;border:1px solid #9cb6bf;padding:10px}
      .drsp-site-summary h3,.drsp-site-summary p{margin:3px 0}
      @media(max-width:600px){body{margin:14px}.drsp-site-summary{grid-template-columns:1fr}}
      @media print{
        @page{size:A4 landscape;margin:12mm}
        body{margin:0;font-size:9pt}.drsp-site-summary{grid-template-columns:repeat(2,minmax(0,1fr))}
        .scroll{overflow:visible}table,.scope-table{min-width:0;table-layout:fixed}
        .scope-table th,.scope-table td{min-width:0;white-space:normal}
        thead{display:table-header-group}tr,.drsp-site-summary article{break-inside:avoid}th,td{padding:4px}
        h2,h3{break-after:avoid-page}
        .drsp-host-table th:nth-child(1){width:8%}.drsp-host-table th:nth-child(2){width:10%}
        .drsp-host-table th:nth-child(3){width:8%}.drsp-host-table th:nth-child(4){width:20%}
        .drsp-host-table th:nth-child(5){width:9%}.drsp-host-table th:nth-child(6){width:5%}
      }
    </style>
    <h1>不可采购草稿 · GoldenDB DRSP双集群核对</h1>
    <p>${esc(r.status)}。两侧规划主机合计 ${esc(r.logicalHostTotal ?? '未评估')}，声明资产去重总数 ${esc(r.declaredPhysicalHostTotal ?? '未评估')}。</p>
    ${r.locationCheck?'<p>'+esc(locationText(r))+'</p>':''}
    <p>${esc(recoveryObjectivesText(r))}</p>
    <p>${esc(r.limitation)}</p>
    ${siteSummaryHtml(r)}
    <h2>逐服务器清单</h2>
    ${waitingForFixedAssets(r)?'<p>待核对两侧独立资产。各侧原清单可在固定台数入口查看。</p>':''}
    <div class="scroll" tabindex="0" aria-label="可横向滚动的双集群主机表">
      <table class="drsp-host-table"><thead><tr>${headers.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
        <tbody>${hostCells(r).map(row => '<tr>' + row.slice(0,-1).map(v => '<td>' + esc(v) + '</td>').join('') +
          '<td>' + row.at(-1).map(id => '<span class="drsp-instance">' + esc(id) + '</span>').join(' / ') + '</td></tr>').join('')}</tbody>
      </table>
    </div>
    <h2>待核事项</h2><ul>${prioritizedIssues(r.issues).map(i => '<li>' + esc(i.path + '：' + i.message) + '</li>').join('')}</ul>
    ${scopeHtml(r)}${linkageHtml(r)}${fileHtml(r)}${contentHtml(r)}</html>`;
 }

 const api={PACKAGE,SCHEMA,LIMITS,createPackage,boundInventory,template,auditPackage,evaluate,evaluateWithFiles,headers,tableRows,csv,html,specText,siteSummaryHtml,recoveryObjectivesText,locationText,prioritizedIssues};root.GoldenDBDrspBoundary=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
