/* Same-freeze engineering handoff. Manifest integrity is not authenticity or approval. */
(function(root){
'use strict';
const req=typeof module==='object'&&module.exports;
const zip=root.GoldenDBProjectDeliveryZip||(req?require('./project-delivery-zip.js'):null);
const review=root.GoldenDBProjectReleaseReview||(req?require('./project-release-review.js'):null);
const strict=root.GoldenDBStrictJsonSource||(req?require('./strict-json-source.js'):null);
const hash=(root.GoldenDBDrspEvidenceFiles||(req?require('./drsp-evidence-files.js'):null)).hashBytes;
const LEGACY='goldendb-project-delivery-v1',SCHEMA='goldendb-project-delivery-v2',BASELINE='goldendb-project-delivery-baseline-v1',MANIFEST='manifest.json';
const types=Object.freeze({freeze:'data/freeze.json',implementation:'data/implementation.json',logical:'data/logical.svg',physical:'data/physical.svg',
 concise:'data/planning-concise.xlsx',full:'data/planning-full.xlsx',evidence:'data/evidence-index.json',runbook:'data/cutover-rollback.md'});
const enc=new TextEncoder(),utf=new TextDecoder('utf-8',{fatal:true});
const verifiedPackages=new WeakMap();
const rebuild=root.GoldenDBProjectRebuild||(req?require('./project-rebuild.js'):null);
const MAX_REBUILD=16*1024*1024;
const json=x=>enc.encode(JSON.stringify(x,null,2)+'\n');
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>obj(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const text=(x,max=240)=>typeof x==='string'&&x.length>0&&x.length<=max&&x===x.trim()&&!/[\x00-\x1f\x7f\u2028\u2029]/.test(x);
const filename=x=>text(x,200)&&!/[\\/:]/.test(x)&&!['.','..'].includes(x);
const isTime=x=>typeof x==='string'&&/^[0-9]{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const originalPath=i=>'data/originals/'+String(i+1).padStart(2,'0')+'.bin';
const required=(v,m)=>{if(!v)throw Error(m);};
const fileBytes=x=>x instanceof Uint8Array&&x.length>0;
const readLarge=bytes=>{
 const convert=x=>{
  if(strict.isNumber(x)){const n=Number(x.raw);required(Number.isFinite(n)&&strict.decimal(x.raw)===strict.decimal(String(n)),'冻结含无法原样往返的数值。');return n;}
  if(Array.isArray(x))return x.map(convert);
  if(obj(x))return Object.fromEntries(Object.entries(x).map(([k,v])=>[k,convert(v)]));
  return x;
 };
 return convert(strict.parse(bytes,{...strict.LIMITS,bytes:16*1024*1024,nodes:350000}).data);
};
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]/gu,'�');
// v2 shares the exact identity tuple across both diagrams, both workbooks and the implementation list.
const canonical=(root.GoldenDBDnMatching||(req?require('./dn-capacity-matching.js'):null)).canonical;
const componentTypes=['CN','DN','GTM','MGR'];
function sourceProjects(p){
 const projects=new Map();
 for(const tenant of p.design.tenantPlans??[]){
  const origin=tenant.businessIntakeOrigin, id=origin?.project?.id, revision=origin?.handoffRevision;
  if(id!=null||revision!=null)projects.set(JSON.stringify([id,revision]),{id:id??null,revision:revision??null});
 }
 return [...projects.values()];
}
const projectLabel=p=>sourceProjects(p).map(x=>(x.id??'编号待核')+' / 修订 '+(x.revision??'待核')).join('、')||'未关联调研项目';
function directory(frozen){
 const p=frozen.payload,pre=p.preflight;
 const hosts=new Map(p.hosts.map(h=>[h.id,h])),components=new Map(p.components.map(c=>[c.id,c]));
 const assets=new Map(pre.assets.map(a=>[a.id,a])),records=new Map(pre.components.map(c=>[c.id,c]));
 required(hosts.size===p.hosts.length&&assets.size===hosts.size&&pre.assets.length===hosts.size&&
  components.size===p.components.length&&records.size===components.size&&pre.components.length===components.size,
  '冻结主机、组件或实施预检目录重复或数量不符。');
 const byHost=new Map();
 for(const h of p.hosts){
  const asset=assets.get(h.id);
  required(text(h.id,2048)&&text(h.zone)&&asset?.zone===h.zone&&canonical(asset.planningSpec)===canonical(h.spec),
   '冻结主机与实施预检的中心或规格不符。');
  byHost.set(h.id,[]);
 }
 for(const c of p.components){
  const other=records.get(c.id);
  required(text(c.id,4096)&&componentTypes.includes(c.type)&&text(c.group,2048)&&text(c.role,2048)&&
    hosts.has(c.hostId)&&hosts.get(c.hostId).zone===c.zone&&other&&
    ['hostId','zone','type','tenantId','group','role'].every(k=>(c[k]??null)===(other[k]??null)),
    '实例编号、分组、角色或宿主与冻结预检不一致。');
  byHost.get(c.hostId).push(c);
 }
 const plan=p.design.reverse?p.design.serverPlan:p.design.serverSizing?.serverPlan;
 if(plan!=null){
  required(Array.isArray(plan)&&plan.length===hosts.size&&new Set(plan.map(s=>s.id)).size===hosts.size,'冻结规划的服务器清单不一致。');
  for(const s of plan){
   const ids=byHost.get(s.id)?.map(c=>c.id).sort();
   required(ids&&String(s.azIndex)===hosts.get(s.id).zone&&Array.isArray(s.roles)&&
    canonical(s.roles.map(role=>JSON.stringify([s.id,role])).sort())===canonical(ids),'规划落位与冻结实例不一致，请重新计算。');
  }
 }
 const rows=[];
 for(const h of p.hosts){
  const members=byHost.get(h.id),asset=assets.get(h.id);
  for(const c of members.length?members:[null]){
   rows.push([h.id,h.zone,c?.id??'',c?.type??'无实例',c?.tenantId??'',c?.group??'',c?.role??'',asset.physicalId??'',asset.rackId??'']);
  }
 }
 return {byHost,rows,plan};
}
function workbookTables(frozen,kind){
 const p=frozen.payload,{rows}=directory(frozen);
 return [{name:'冻结交付标识',title:'GoldenDB 同冻结项目评审件',headers:['字段','值'],widths:[32,94],
  dataRows:[['冻结 SHA-256',frozen.sha256],['交付角色','goldendb-delivery-role:'+kind],['变更单',p.criteria.changeId],
   ['目标构建',p.product.targetVersion],['项目与修订',projectLabel(p)],['规划主机数',p.hosts.length],['组件实例数',p.components.length],
   ['用途','仅供独立评审，另存或编辑后须作为工作副本保留。']]},
  {name:'冻结落位对照',title:'逐机核对冻结编号和落位 · 空白实物编号及机柜待核实',
   headers:['规划主机 ID','逻辑中心','冻结实例 ID','组件','租户 ID','分组','角色','实物资产 ID','实物机柜'],
   widths:[22,14,48,14,20,26,25,24,22],dataRows:rows}];
}
function assertCurrentDesign(data,frozen){
 required(canonical(JSON.parse(JSON.stringify(data)))===canonical(frozen.payload.design),'当前方案已改变，请按本次落位重新冻结。');
}
function picture(title,frozen,lines,logical){
 const width=1500,wrap=x=>String(x).match(/.{1,63}/gu)??[''];
 const items=lines.flatMap(x=>wrap(x.text).map((v,i)=>({text:v,kind:i?'detail':x.kind,attrs:i?'':x.attrs})));
 const y0=logical?223:142, rowHeight=27;
 const box=(x,y,w,label)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="47" rx="7" fill="#e0edf8" stroke="#7a9ab9"/>'+
 '<text x="'+(x+20)+'" y="'+(y+29)+'" font-size="18">'+escape(label)+'</text>';
 const arrows='<path d="M285 163H337m-9-6 9 6-9 6M584 163H636m-9-6 9 6-9 6" fill="none" stroke="#336386" stroke-width="3"/>';
 return enc.encode('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+(y0+rowHeight*(items.length+1))+'" role="img" aria-label="'+escape(title)+'">'+
 '<rect width="100%" height="100%" fill="#f8fbfe"/><g font-family="sans-serif" fill="#18324c"><text x="30" y="35" font-size="27">'+escape(title)+'</text>'+
 '<text x="30" y="73" font-size="17">冻结 SHA-256：'+frozen.sha256+'</text><text x="30" y="103" font-size="17">只用于评审。未认证的连接、规格和恢复能力不得当作实际部署。</text>'+
 (logical?box(30,139,255,'应用入口（示意）')+box(337,139,247,'CN 接入与路由（示意）')+box(636,139,260,'DN 数据层（示意）')+box(946,139,255,'GTM / 管理面（待核）')+arrows:'')+
 items.map((v,i)=>{
  const y=y0+i*rowHeight, head=v.kind==='header',host=v.kind==='host';
  return (head||host?'<rect x="'+(head?30:50)+'" y="'+(y-19)+'" width="'+(head?1440:1380)+'" height="25" rx="3" fill="'+(head?'#d4e7f6':'#e7eff4')+'"/>':'')+
   '<text'+(v.attrs||'')+' x="'+(head?44:host?64:80)+'" y="'+y+'" font-size="'+(head?18:16)+'"'+(head||host?' font-weight="bold"':'')+'>'+escape(v.text)+'</text>';
 }).join('')+'</g></svg>\n');
}
function views(frozen,legacy=false){
 const {hosts,components,preflight,replicaGroups,product,criteria}=frozen.payload;
 const grouped=(rows,key)=>{
  const m=new Map();for(const row of rows){const k=key(row);if(!m.has(k))m.set(k,[]);m.get(k).push(row);}return m;
 };
 const roleOrder=['CN','DN','GTM','MGR'];
 const row=(text,kind='detail')=>({text,kind});
 const componentLine=c=>({...row(c.type+' · '+c.group+' · '+c.role+' | '+c.hostId+' | 中心 '+c.zone+' | ID '+c.id),
  attrs:' data-component-id="'+escape(c.id)+'" data-host-id="'+escape(c.hostId)+'" data-zone="'+escape(c.zone)+'"'});
 const logical=[row('构建 '+product.targetVersion+' | 变更 '+criteria.changeId),row('角色关系为示意，不代表已验证端口、链路或复制。')];
 const project=row('项目与修订 · '+projectLabel(frozen.payload));
 if(!legacy)logical.push(project);
 for(const [tenant,rows] of grouped(components,x=>legacy?x.tenantId??'共享/管理':x.tenantId??null)){
  logical.push(row('租户/作用域：'+(tenant??'共享/管理'),'header'));
  for(const type of roleOrder){
   const xxx=rows.filter(x=>x.type===type);if(!xxx.length)continue;
   for(const [group, members] of grouped(xxx,x=>x.group)){
    logical.push(row(type+' / '+group+' · '+members.length+' 实例；逻辑中心 '+[...new Set(members.map(x=>x.zone))].join('/')));
    if(!legacy)logical.push(...members.map(componentLine));
   }
  }
 }
 const physical=[row('构建 '+product.targetVersion+' | 变更 '+criteria.changeId)];
 if(!legacy)physical.push(project);
 const byHost=grouped(components,x=>x.hostId),assets=new Map(preflight.assets.map(x=>[x.id,x]));
 for(const [z,rows] of grouped(hosts,x=>x.zone)){
  const location=preflight.faultDomains.find(x=>x.id===z);
  physical.push(row('中心 '+z+' | '+(location?.dataCenterId??'物理机房待核验'),'header'));
  for(const h of rows){
   const a=assets.get(h.id);
   physical.push(row('宿主 '+h.id+' / 机柜 '+(a?.rackId??'待核验'),'host'));
   if(!legacy){
    physical.at(-1).attrs=' data-planning-host="'+escape(h.id)+'"';
    physical.at(-1).text+=' / 资产 '+(a?.physicalId??'待核验')+(byHost.has(h.id)?'':' / 无实例');
   }
   for(const c of byHost.get(h.id)??[])physical.push(legacy?row(c.type+' · '+c.group+' · '+c.role):componentLine(c));
  }
 }
 return {logical:picture('GoldenDB 逻辑组网（按冻结）',frozen,logical,true),physical:picture('GoldenDB 物理落位（按冻结）',frozen,physical),
 implementation:json({schema:legacy?'goldendb-frozen-implementation-list-v1':'goldendb-frozen-implementation-list-v2',...(legacy?{}:{projects:sourceProjects(frozen.payload)}),freezeSha256:frozen.sha256,changeId:criteria.changeId,
  build:product.targetVersion,hosts,components,replicaGroups,preflight,canDeploy:false})};
}
function handbook(frozen,report,index,legacy=false){
 const p=frozen.payload,clean=v=>String(v).replace(/[\r\n\x00-\x1f]/g,' ');
 const cutover=index?.records?.find(r=>r.id==='cutover');
 const original=report?.records?.find(r=>r.id==='cutover'&&r.status==='字节匹配');
 const rows=['# GoldenDB 割接与回退核对手册（随冻结生成）','',`冻结 SHA-256：${frozen.sha256}`,`变更单：${clean(p.criteria.changeId)}`,`构建：${clean(p.product.targetVersion)}`,
   '本手册是核对清单，不是可执行操作脚本，也不能替代项目批准的原件、决策时刻或 Go/No-Go。','',
   original&&cutover?'割接原件（请按证据索引和清单定位归档槽位）：'+clean(cutover.fileName)+'；SHA-256 '+cutover.sha256:'割接原件尚未通过字节核对。本包不能用于实施。',
   '', '## 割接前', '- 核对批准窗口、负责人、容量红线、变更停机/写入隔离、备份可恢复、回退资源及最晚决策时刻。缺项禁止执行。','',
   '## 应用恢复', '- 使用批准入口和连续探针窗口，按相同运行 ID 核对 GTID、应用及参与 DN 的逐笔结果；未知提交不视为失败或回滚。','',
   '## 回退分界',p.scope==='replacement'?'- 首次目标写入或外部效果之前：按批准清单确认源端状态、接入切回条件和应用复核。':'- 新建场景按批准原件核对停止、还原或重建路径。',
   ...(p.scope==='replacement'?['- 首次目标写入或外部效果之后：先停止增量和确认写入分界，按批准的对账、数据回流或补偿方案办理；不可直接回切。']:[]),
   '- 路径以批准工单和演练证据为准。抵达最晚决策时刻或触发否决条件时由责任人作 Go/No-Go。','',
   '## 冻结目标（实测见证据）',...p.criteria.targets.map(x=>'- '+x.id+'：RPO '+x.rpoTargetSeconds+' 秒，RTO '+x.rtoTargetSeconds+' 秒。'),''];
 if(!legacy)rows.splice(5,0,'项目与修订 · '+clean(projectLabel(p)));
 return enc.encode(rows.join('\n'));
}
// Parse only the uncompressed, densely written inline-cell tables produced by this tool.
// No general-purpose Excel parser: separately supplied workbooks are compared by digest only.
function tableRows(bytes){
 const s=utf.decode(bytes),start=s.indexOf('<sheetData>'),end=s.indexOf('</sheetData>');
 const bad='工作簿对照表的行列、顺序或单元格格式无效。';
 required(start>0&&end>start&&start===s.lastIndexOf('<sheetData>')&&end===s.lastIndexOf('</sheetData>'),bad);
 const rows=[],rowTag=/<row r="([0-9]+)"(?: ht="[0-9.]+" customHeight="1")?>/y;
 const cell=/<c r="([A-Z][0-9]+)"(?: t="inlineStr")?(?: s="[0-9]+")?>(?:<is><t xml:space="preserve">([^<]*)<\/t><\/is>|<v>([-+0-9.eE]+)<\/v>)<\/c>/y;
 let i=start+11;
 while(i<end){
  rowTag.lastIndex=i;
  const m=rowTag.exec(s);
  required(m&&m[1]===String(rows.length+1)&&rows.length<2502,bad);
  i=rowTag.lastIndex;
  const values=[];
  while(!s.startsWith('</row>',i)){
   cell.lastIndex=i;
   const v=cell.exec(s);
   required(v&&v[1]===String.fromCharCode(65+values.length)+m[1]&&values.length<26,bad);
   if(v[2]!==undefined){
    required(v[0].includes(' t="inlineStr"'),bad);
    values.push(v[2].replace(/&quot;/g,'"').replace(/&gt;/g,'>').replace(/&lt;/g,'<').replace(/&amp;/g,'&')
     .replace(/_x(005F|000D)_/g,(_,code)=>code==='005F'?'_':'\r'));
   }else{
    required(!v[0].includes(' t=')&&Number.isFinite(Number(v[3])),bad);
    values.push(Number(v[3]));
   }
   i=cell.lastIndex;
  }
  i+=6;
  rows.push(values);
 }
 required(i===end,bad);
 return rows;
}
// Planned totals can exceed actual placements in a draft. Check each against its own source.
function checkPlanningRows(rows,p,role){
 const d=p.design,full=role==='full',name=full?'方案摘要':'规划概览';
 const summary=rows(name),tenants=rows('租户资源');
 const field=key=>{
  const found=summary.filter(r=>r[0]===key);
  required(found.length===1,name+'缺少或重复字段「'+key+'」。');
  return found[0];
 };
 for(const [key,value] of [['实际服务器',p.hosts.length],['租户数量',d.tenantPlans.length],
  ['CN 总实例',d.totalCn],['DN Group 总数',d.shardCount],['DN 副本实例',d.dnInstances],
  ['GTM 实例',d.gtmNodes],['管理节点',d.managementNodes]]){
  required(field(key)[1]===value,name+'的「'+key+'」与冻结不一致。');
 }
 const {gaps,unknown}=p.foundation.rebuild;
 const recovery=field(full?'DN整机重建必要条件':'接管与恢复');
 const pattern=/^DN整机重建必要条件：(\d+)个单机失效场景，预算内可排布(\d+)、存在缺口(\d+)、未评估(\d+)。/;
 const counts=typeof recovery[2]==='string'?pattern.exec(recovery[2])?.slice(1).map(Number):null;
 required(recovery[1]===(full?'未评估':'未完成独立生产验收')&&
  counts?.every(Number.isSafeInteger)&&counts[2]===gaps&&counts[3]===unknown,
  name+'的 DN 重建缺口或未评估数与冻结不一致。');
 const [scenarios,placed]=counts;
 const dnHostCount=new Set(p.components.filter(c=>c.type==='DN').map(c=>c.hostId)).size;
 // Early exits produce one unassessed context row with no host, not one assessed host.
 const notStarted=scenarios===0&&placed===0&&gaps===0&&unknown===1;
 required(notStarted||(scenarios>0&&scenarios===dnHostCount&&scenarios===placed+gaps+unknown),
  name+'的 DN 重建场景数或预算内可排布数与冻结 DN 宿主及结果分类不一致。');
 required(tenants.length===d.tenantPlans.length,'租户资源行数与冻结不一致。');
 const sites=d.mode==='local2az'?['中心A','中心B']:['中心A','中心B','中心C'];
 const totals=sites.map(()=>({cn:0,dn:0,groups:0,missingCn:0,missingDn:0,missingGroups:0}));
 for(const [i,t] of d.tenantPlans.entries()){
  const r=tenants[i],bad='租户资源第 '+(i+3)+' 行的身份、规划数量或有效落位与冻结不一致。';
  required(r.length===24&&r[20]===t.tenantId&&r[5]===t.cnPerAz&&r[6]===(t.recommendedCnPerAz||t.cnPerAz)&&
   r[9]===t.totalCn&&r[10]===t.shardCount&&r[11]===(t.dnLocalWorkload?'未评估':t.recommendedShardCount||t.shardCount)&&
   r[13]===t.replicasPerShard&&r[14]===t.dnInstances&&typeof r[23]==='string',bad);
  const lines=r[23].split('\n');
  required(lines.length===sites.length,bad);
  let replicas=0;
  for(const [j,line] of lines.entries()){
   const m=/^(中心[ABC])  CN (\d+)\/(\d+) · DN 副本 (\d+)\/(\d+) · Group (\d+)\/(\d+)$/.exec(line);
   required(m&&m[1]===sites[j],bad);
   const [cn,targetCn,dn,targetDn,groups,targetGroups]=m.slice(2).map(Number);
   required(cn<=targetCn&&targetCn===(t.cnByAz?.[j]??t.cnPerAz)&&dn<=targetDn&&groups<=dn&&
    groups<=targetGroups&&targetGroups<=t.shardCount&&targetGroups<=targetDn&&targetGroups-groups<=targetDn-dn,bad);
   // Invalid, misplaced or duplicate roles can reduce effective coverage in blocked drafts.
   const assigned=p.components.filter(c=>c.tenantId===t.tenantId&&c.zone===String(j));
   const copies=assigned.filter(c=>c.type==='DN');
   const available=[assigned.filter(c=>c.type==='CN').length,copies.length,new Set(copies.map(c=>c.group)).size];
   required([cn,dn,groups].every((v,k)=>p.foundation.structuralStatus==='passed'?v===available[k]:v<=available[k]),bad);
   replicas+=targetDn;
   const site=totals[j];
   site.cn+=targetCn;site.dn+=targetDn;site.groups+=targetGroups;
   site.missingCn+=targetCn-cn;site.missingDn+=targetDn-dn;site.missingGroups+=targetGroups-groups;
  }
  required(replicas===t.dnInstances,bad);
 }
 const network=rows('组网规划'),centers=network[2];
 required(centers?.[0]==='中心摘要','组网规划缺少中心摘要。');
 for(const [j,t] of totals.entries()){
  const hosts=p.hosts.filter(h=>h.zone===String(j)),members=p.components.filter(c=>c.zone===String(j));
  const used=new Set(members.map(c=>c.hostId)),count=type=>members.filter(c=>c.type===type).length;
  const lines=String(centers[1+6*j]).split('\n');
  const share=n=>Math.floor(n/sites.length)+(j<n%sites.length?1:0);
  const groups=d.gtmBinding.groupCount;
  const extra=groups?d.gtmNodes%groups:0,base=groups?Math.floor(d.gtmNodes/groups):0;
  const gtm=(groups-extra)*share(base)+extra*share(base+1);
  const dn=members.filter(c=>c.type==='DN');
  required(lines[0]==='规划主机 '+hosts.length+' 台（'+(hosts.length-used.size)+' 台无实例落位）'&&
   lines[1]==='落位 / 目标：CN '+count('CN')+'/'+t.cn+' · DN '+count('DN')+'/'+t.dn&&
   lines[2]==='落位 / 目标：GTM '+count('GTM')+'/'+gtm+' · 管理 '+count('MGR')+'/'+share(d.managementNodes)&&
   lines[3]==='DN 主 '+dn.filter(c=>c.role==='M').length+' 个 · 覆盖 '+new Set(dn.map(c=>c.group)).size+'/'+d.shardCount+' Group'&&
   lines[5]==='有效落位缺口：CN '+t.missingCn+' · DN 副本 '+t.missingDn+' · Group '+t.missingGroups,
   '组网规划的'+sites[j]+'主机、实例或有效落位缺口与冻结及租户资源不一致。');
  const unscheduled=d.shardCount-t.groups;
  required(Number.isSafeInteger(unscheduled)&&unscheduled>=0&&
   (unscheduled===0?lines.length===6:lines.length===7&&lines[6]==='本中心未安排副本：'+unscheduled+' 个 Group'),
   '组网规划的'+sites[j]+'未安排副本 Group 与租户规划目标不一致。');
 }
 return {tenants,centers,rebuild:counts};
}
function checkTables(parts,frozen,role){
 const xml=utf.decode(parts.get('xl/workbook.xml')),rels=parts.get('xl/_rels/workbook.xml.rels');
 required(xml.length<=262144&&rels&&rels.length<=262144,'工作簿目录或关系表缺失或超限。');
 const links=utf.decode(rels),names=new Map();
 const sheets=xml.match(/<sheets>([^]*?)<\/sheets>/)?.[1];
 const tags=[...(sheets||'').matchAll(/<sheet name="([^"<>]+)" sheetId="(\d+)" r:id="rId(\d+)"\/>/g)];
 required(tags.length>2&&tags.map(m=>m[0]).join('')===sheets&&
  tags.length===[...parts.keys()].filter(k=>k.startsWith('xl/worksheets/')).length,'工作表数量或目录不符。');
 for(const [i,[,name,id,rid]] of tags.entries()){
  const target='worksheets/sheet'+id+'.xml';
  required(id===String(i+1)&&rid===id&&!names.has(name)&&parts.has('xl/'+target)&&
   links.includes('<Relationship Id="rId'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="'+target+'"/>')&&
   links.split(' Id="rId'+id+'"').length===2,'工作表重复或指向错误。');
  names.set(name,parts.get('xl/'+target));
 }
 const tables=workbookTables(frozen,role);
 for(const [i,t] of tables.entries()){
  const expected=[[t.title,...Array(t.headers.length-1).fill('')],t.headers,...t.dataRows];
  required(tags[i][1]===t.name&&canonical(tableRows(names.get(t.name)))===canonical(expected),
   i?'冻结落位对照与主机或组件清单不符。':'精简／完整 Excel 与当前冻结或角色不一致。');
 }
 const {byHost,plan}=directory(frozen);
 const p=frozen.payload;
 const rows=name=>{required(names.has(name),'缺少必需工作表 '+name);return tableRows(names.get(name)).slice(2);};
 const servers=rows('服务器清单');
 required(servers.length===p.hosts.length&&servers.every((r,i)=>{
  const id=p.hosts[i].id,items=byHost.get(id);
  return r[0]===id&&(!plan||plan[i].id===id&&r[1]===plan[i].az&&r[3]===plan[i].rack)&&
   componentTypes.every((type,k)=>r[7+k]===items.filter(c=>c.type===type).length);
 }),'服务器清单的编号、机柜或组件计数与冻结不一致。');
 if(role==='full'){
  const instances=rows('组件实例'),locations=new Map(plan?.map(h=>[h.id,h]));
  required(instances.length===p.components.length&&instances.every((r,i)=>{
   const c=p.components[i];
   return r[0]===c.hostId&&r[5]===(c.type==='MGR'?'管理节点':c.type)&&r[11]===c.id&&
    (!plan||r[1]===locations.get(c.hostId).az&&r[2]===locations.get(c.hostId).rack&&JSON.stringify([r[0],r[7]])===c.id);
  }),'组件实例的编号、类型、机柜或宿主与冻结不一致。');
 }else required(!names.has('组件实例'),'精简／完整 Excel 内容与角色不一致。');
 if(plan)return checkPlanningRows(rows,p,role);
}
function checkWorkbookPair(books,frozen,legacy=false){
 const concise=workbookBound(books.concise,frozen,'concise',legacy);
 const full=workbookBound(books.full,frozen,'full',legacy);
 if(full)required(canonical(concise)===canonical(full),'两版 Excel 的租户资源或组网规划中心摘要不一致。');
}

function workbookBound(bytes,frozen,role,legacy=false){
 const parts=zip.read(bytes,'workbook');
 const meta=parts.get('xl/worksheets/sheet1.xml'), description=parts.get('xl/workbook.xml');
 required(meta&&meta.length<=65536&&description&&parts.has('[Content_Types].xml')&&parts.has('xl/worksheets/sheet2.xml'),'工作簿缺独立冻结标识页或内容页。');
 if(!legacy)return checkTables(parts,frozen,role);
 const xml=utf.decode(meta);
 // The existing workbook writer serializes each marker as an inline string cell.
 required(utf.decode(description).includes('name="冻结交付标识"')&&xml.includes('>'+frozen.sha256+'<')&&
   xml.includes('>goldendb-delivery-role:'+role+'<'),'精简／完整 Excel 与当前冻结或角色不一致。');
}
async function validateFreeze(f,t){
 required(f?.schema===review.PILOT_FREEZE,'仅接受试点 v3 冻结；旧版资料请用原版独立留档。');
 const r=await review.review(f,null,[],t);
 required(!r.issues.some(x=>['freeze','criteria','preflight','clock'].includes(x.id)&&x.severity==='error'),'冻结校验失败或摘要不符。');
 const p=f.payload;
 required(Array.isArray(p.hosts)&&p.hosts.length>0&&p.hosts.length<=500&&Array.isArray(p.components)&&p.components.length<=2000&&
  Array.isArray(p.preflight.assets)&&Array.isArray(p.preflight.faultDomains)&&text(p.product?.targetVersion),
 '冻结目录缺失或超过项目包规模限额。');
}
async function originalsFor(index,files,frozen,at){
 required(Array.isArray(files)&&files.length<=review.MAX_FILES,'原件数超过本地限额。');
 if(index==null){required(!files.length,'无已核对证据索引时不能打包原件。');return {files:[],report:null};}
 const linked=new Set((Array.isArray(index.records)?index.records:[]).map(r=>r?.fileName).filter(filename));
 let total=0;
 const names=new Set();
 for(const f of files){
  required(filename(f.name)&&linked.has(f.name)&&fileBytes(f.bytes)&&!names.has(f.name.normalize('NFC').toLowerCase()),'存在未在索引登记、原名重复或非法的原件。');
  names.add(f.name.normalize('NFC').toLowerCase());total+=f.bytes.length;
 }
 required(total<=review.MAX_BYTES,'原件总量超过 32 MiB。不得截断；补齐经独立核对的留存方式。');
 const report=await review.review(frozen,index,files,at);
 required(!report.issues.some(x=>['binding','scope','files'].includes(x.id)&&x.severity==='error'),'索引不属于本次冻结或文件条件不符。');
 // Never put unchecked, expired or changed raw files in the draft automatically.
 required(files.every(f=>report.records.some(r=>r.fileName===f.name&&r.status==='字节匹配')),'有原件未通过实算摘要、来源登记或有效期校验，不能打包。');
 return {files:[...files].sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0),report};
}
async function build({frozen,workbooks,index=null,files=[],allowOriginals=false,at=new Date().toISOString()}){
 await validateFreeze(frozen,at);
 required(isTime(at)&&(!files.length||allowOriginals),'打包原件前，请确认均获准随交付传递且无密码、密钥或生产明文。');
 const part=await originalsFor(index,files,frozen,at), v=views(frozen);
 const buildStage=part.report?.status==='资料齐备，待独立签审'?'review':'draft';
 const payload={...v,freeze:json(frozen),concise:workbooks?.concise,full:workbooks?.full,
  evidence:json({schema:'goldendb-delivery-evidence-v1',freezeSha256:frozen.sha256,index}),runbook:handbook(frozen,part.report,index)};
 checkWorkbookPair(payload,frozen);
 const entries=[],contents=[];
 async function add(role,path,content,originalName){
  required(fileBytes(content)&&zip.safe(path),'缺失必需制品或文件为空：'+role);
  const entry={role,path,bytes:content.length,sha256:await hash(content),originalName};
  entries.push(entry);contents.push({path,content});
 }
 for(const [role,path] of Object.entries(types))await add(role,path,payload[role],null);
 for(const [i,f] of part.files.entries())await add('original-'+(i+1),originalPath(i),f.bytes,f.name);
 required(contents.reduce((sum,x)=>sum+x.content.length,0)<zip.MAX-65536,'项目包超过 64 MiB 工具保护。');
 const manifest={schema:SCHEMA,freezeSha256:frozen.sha256,changeId:frozen.payload.criteria.changeId,build:frozen.payload.product.targetVersion,
  scope:frozen.payload.scope,createdAt:at,stage:buildStage,entries};
 const bytes=json(manifest),manifestSha256=await hash(bytes);
 return {manifest,manifestSha256,parts:[{path:MANIFEST,content:bytes},...contents],canDeploy:false};
}
async function inspect(bytes,{baseline=null,purpose='history',activeFreeze=undefined,now=new Date().toISOString()}={}){
 required(['history','current','rollback'].includes(purpose)&&isTime(now),'复核用途或时钟无效。');
 const parts=zip.read(bytes),original=parts.get(MANIFEST);
 required(original&&original.length<=65536,'缺少清单或清单过大。');
 const m=review.read(original),manifestSha256=await hash(original);
 required(exact(m,['schema','freezeSha256','changeId','build','scope','createdAt','stage','entries'])&&[SCHEMA,LEGACY].includes(m.schema)&&hex(m.freezeSha256)&&text(m.changeId)&&
  text(m.build)&&['new','replacement'].includes(m.scope)&&isTime(m.createdAt)&&Date.parse(m.createdAt)<=Date.parse(now)&&['draft','review'].includes(m.stage)&&
  Array.isArray(m.entries)&&m.entries.length>=Object.keys(types).length&&m.entries.length<zip.MAX_ENTRIES&&m.entries.length+1===parts.size,'清单结构或目录文件数量不一致。');
 let counter=0;const roles=new Set(),paths=new Set(),files=[];
 for(const x of m.entries){
  required(exact(x,['role','path','bytes','sha256','originalName'])&&typeof x.role==='string'&&zip.safe(x.path)&&!roles.has(x.role)&&!paths.has(x.path)&&
   Number.isSafeInteger(x.bytes)&&x.bytes>0&&hex(x.sha256),'清单条目非法或角色／路径重复。');
  const data=parts.get(x.path);
  required(data&&data.length===x.bytes&&await hash(data)===x.sha256,'实际文件缺失、大小不同或摘要不符：'+x.path);
  if(Object.hasOwn(types,x.role))required(x.originalName===null&&x.path===types[x.role],'制品角色与路径不符。');
  else{
   required(x.role==='original-'+(counter+1)&&x.path===originalPath(counter)&&filename(x.originalName),'原件路径或角色非法。');
   files.push({name:x.originalName,bytes:data});counter++;
  }
  roles.add(x.role);paths.add(x.path);
 }
 required(Object.keys(types).every(r=>roles.has(r)),'冻结、图、Excel、证据或手册必需角色缺失。');
 const frozen=readLarge(parts.get(types.freeze));
 required(frozen?.sha256===m.freezeSha256&&frozen?.payload?.criteria?.changeId===m.changeId&&frozen?.payload?.scope===m.scope&&
  frozen?.payload?.product?.targetVersion===m.build,'冻结与清单身份不一致。');
 await validateFreeze(frozen,now);
 const legacy=m.schema===LEGACY;
 checkWorkbookPair({concise:parts.get(types.concise),full:parts.get(types.full)},frozen,legacy);
 const v=views(frozen,legacy);
 for(const [role,b] of Object.entries(v))required(await hash(b)===await hash(parts.get(types[role])),'制品与冻结重新生成结果不一致：'+role);
 const e=review.read(parts.get(types.evidence));
 required(exact(e,['schema','freezeSha256','index'])&&e.schema==='goldendb-delivery-evidence-v1'&&e.freezeSha256===m.freezeSha256,'证据索引外层和冻结不匹配。');
 const asBuilt=await originalsFor(e.index,files,frozen,m.createdAt);
 const expectedStage=asBuilt.report?.status==='资料齐备，待独立签审'?'review':'draft';
 required(expectedStage===m.stage,'出包状态与原件核验结果不一致。');
 required(await hash(handbook(frozen,asBuilt.report,e.index,legacy))===await hash(parts.get(types.runbook)),'割接回退手册与冻结或原件不一致。');
 const report=e.index?await review.review(frozen,e.index,files,now):null;
 const stale=purpose==='current'&&activeFreeze!==undefined&&activeFreeze!==m.freezeSha256;
 const isBound=!stale&&!legacy&&purpose!=='history'&&exact(baseline,['schema','purpose','approvedOrder','packageChangeId','freezeSha256','manifestSha256'])&&
  baseline.schema===BASELINE&&baseline.purpose===purpose&&text(baseline.approvedOrder)&&
  (purpose==='current'?baseline.approvedOrder===m.changeId:baseline.approvedOrder!==m.changeId)&&baseline.packageChangeId===m.changeId&&
  baseline.freezeSha256===m.freezeSha256&&baseline.manifestSha256===manifestSha256;
 const status=legacy?'旧版项目包仅历史只读，未核对逐实例落位':stale?'当前方案已变化或待重新冻结，仅历史只读':purpose==='history'?'历史只读：文件完整，未核对当前工单':!isBound?'基线不匹配：仅历史只读':
  m.stage!=='review'||report?.status!=='资料齐备，待独立签审'?'工单基线匹配，材料待补或过期':purpose==='rollback'?'回退工单基线匹配，待独立签审':'当前工单基线匹配，待独立签审';
 const alignment=legacy?null:{hosts:frozen.payload.hosts.length,components:frozen.payload.components.length,
  idleHosts:frozen.payload.hosts.filter(h=>!frozen.payload.components.some(c=>c.hostId===h.id)).length,
  project:projectLabel(frozen.payload)};
 const result={status,alignment,baselineMatched:isBound,integrityMatched:true,manifest:m,manifestSha256,report,canDeploy:false,authenticated:false};
 // Keep the verified source private. Neither a changed result object nor a returned
 // work copy may supply the planned values for the next comparison.
 const binding={changeId:m.changeId,build:m.build,stage:m.stage,freezeSha256:m.freezeSha256,manifestSha256};
 const eligible=!legacy&&(purpose==='history'||purpose==='current'&&isBound);
 const makeRecord=eligible&&rebuild?()=>rebuild.template(frozen.payload,binding):null;
 verifiedPackages.set(result,{makeRecord,placement:legacy?null:placementSnapshot(frozen.payload),freezeSha256:m.freezeSha256,manifestSha256,entries:m.entries.filter(x=>x.role==='full'||x.role==='concise')
  .map(x=>({role:x.role,bytes:x.bytes,sha256:x.sha256}))});
 return result;
}
function canRecord(checked){
 return !!verifiedPackages.get(checked)?.makeRecord;
}
function rebuildTemplate(checked){
 required(canRecord(checked),'请先只读复核新版项目包。回退或基线未匹配的当前工单不提供复建记录。');
 const bytes=json(verifiedPackages.get(checked).makeRecord());
 required(bytes.length<=MAX_REBUILD,'复建模板超出 16 MiB 核对限额。');
 return readLarge(bytes);
}
function readRebuild(checked,bytes){
 const plan=rebuildTemplate(checked);
 required(fileBytes(bytes)&&bytes.length<=MAX_REBUILD,'复建记录应为非空且不超过 16 MiB 的 JSON。');
 const record=readLarge(bytes);
 return {record,comparison:rebuild.compare(plan,record)};
}
function compareRebuild(checked,bytes){
 return readRebuild(checked,bytes).comparison;
}
async function compareRebuildChanges(checked,previous,current){
 required([previous,current].every(v=>fileBytes(v)&&v.length<=MAX_REBUILD),'两份复建记录均须非空且不超过 16 MiB。');
 // Copy before hashing so the comparisons and their digests always describe the same bytes.
 const a=new Uint8Array(previous),b=new Uint8Array(current);
 const result=rebuild.changes(compareRebuild(checked,a),compareRebuild(checked,b));
 const [previousSha256,currentSha256]=await Promise.all([hash(a),hash(b)]);
 return {...result,previousSha256,currentSha256};
}
// An independent index supplies the expected hashes. The template never reads originals.
const MAX_ORIGINALS=256;
async function rebuildIndex(checked,bytes){
 return indexForRecord(compareRebuild(checked,bytes),bytes);
}
async function indexForRecord(result,bytes){
 const refs=new Set(result.rows.map(r=>r.evidenceRef).filter(rebuild.validReference));
 required(refs.size,'请先在复建记录中填写受控证据编号。');
 required(refs.size<=MAX_ORIGINALS,'独立证据编号超过 256 个，无法完整核对。');
 return {schema:'goldendb-rebuild-index-v1',binding:result.binding,recordSha256:await hash(bytes),
  entries:[...refs].map(evidenceRef=>({evidenceRef,name:'',sha256:''}))};
}
async function compareOriginals(checked,bytes,indexBytes,files){
 return auditOriginals(readRebuild(checked,bytes),bytes,indexBytes,files);
}
async function auditOriginals({record,comparison},bytes,indexBytes,files){
 required(fileBytes(indexBytes)&&indexBytes.length<=MAX_REBUILD,'证据清单应为非空且不超过 16 MiB 的 JSON。');
 const index=readLarge(indexBytes),source=new Uint8Array(indexBytes);
 required(Array.isArray(files)&&files.length<=MAX_ORIGINALS,'一次最多选择 256 份原件。');
 const originals=new Map();
 let total=0;
 for(const f of files){
  required(filename(f?.name)&&!originals.has(f.name),'原件名无效或重名，请按清单选择唯一文件。');
  total+=f.size;
  required(Number.isSafeInteger(f.size)&&f.size>0&&total<=zip.MAX,'原件须非空，合计不得超过 64 MiB。');
  originals.set(f.name,f);
 }
 const template=await indexForRecord(comparison,bytes);
 required(exact(index,Object.keys(template))&&index.schema===template.schema&&
  canonical(index.binding)===canonical(template.binding)&&index.recordSha256===template.recordSha256,
  '清单与项目包或复建记录摘要不一致，请核对原始记录。');
 const refs=new Set(template.entries.map(e=>e.evidenceRef)),entries=new Map(),names=new Set();
 required(Array.isArray(index.entries)&&index.entries.length<=MAX_ORIGINALS,'清单条目无效。');
 for(const e of index.entries){
  required(exact(e,['evidenceRef','name','sha256'])&&refs.has(e.evidenceRef)&&!entries.has(e.evidenceRef),
   '清单包含未引用或重复的证据编号，或条目格式无效。');
  required(filename(e.name)&&!names.has(e.name)&&hex(e.sha256),'请核对唯一原件名和 64 位小写 SHA-256。');
  names.add(e.name);entries.set(e.evidenceRef,e);
 }
 const links=rebuild.evidenceLinks(comparison,record);
 let affectedRowCount=0;
 const counts={'摘要相符':0,'摘要不符':0,'缺清单项':0,'缺原件':0,'清单外':0};
 const rows=[];
 function add(status,evidenceRef,name,expectedSha256,actualSha256){
  const relatedRows=links.get(evidenceRef)||[];
  if(status!=='摘要相符')affectedRowCount+=relatedRows.length;
  counts[status]++;rows.push({status,evidenceRef,name,expectedSha256,actualSha256,relatedRows});
 }
 for(const ref of refs){
  const e=entries.get(ref);
  if(!e){add('缺清单项',ref,null,null,null);continue;}
  const f=originals.get(e.name);
  if(!f){add('缺原件',ref,e.name,e.sha256,null);continue;}
  const data=new Uint8Array(await f.arrayBuffer());
  required(data.length===f.size,'原件长度发生变化，请重新选择。');
  const digest=await hash(data);
  add(e.sha256===digest?'摘要相符':'摘要不符',ref,e.name,e.sha256,digest);
 }
 for(const name of originals.keys())if(!names.has(name))add('清单外',null,name,null,null);
 const matched=counts['摘要相符']===rows.length;
 return {schema:'goldendb-rebuild-digests-v1',binding:template.binding,recordSha256:template.recordSha256,
  indexSha256:await hash(source),recordStatus:comparison.status,recordCounts:comparison.counts,
  unreferencedRows:comparison.rows.filter(r=>!rebuild.validReference(r.evidenceRef)).length,
  affectedRowCount,counts,rows,status:matched?'所引原件摘要相符，待独立复核':'证据清单或原件存在差异，阻断',
  evidenceVerified:false,approved:false,canDeploy:false};
}
// Compare actual file contents independently of the two declarations. Neither side accepts a report.
async function compareRebuildOriginals(checked,previous,current){
 function snapshot(side){
  required([side?.record,side?.index].every(b=>fileBytes(b)&&b.length<=MAX_REBUILD),
   '两次记录及清单均须非空且不超过 16 MiB。');
  required(Array.isArray(side.files)&&side.files.length<=MAX_ORIGINALS,'每次最多选择 256 份原件。');
  const bytes=new Uint8Array(side.record);
  return [readRebuild(checked,bytes),bytes,new Uint8Array(side.index),side.files.slice()];
 }
 const a=snapshot(previous),b=snapshot(current);
 rebuild.assertSameEnvironment(a[0].comparison,b[0].comparison);
 async function audit(label,args){
  try{return await auditOriginals(...args);}
  catch(e){throw Error(label+'核对中止，'+e.message);}
 }
 const before=await audit('上次',a),after=await audit('本次',b);
 // Keep the deployment verdict and byte comparison independent. A reference may
 // survive a host move or a dependency change without a new file being supplied.
 const objectKey=r=>JSON.stringify([r.kind,r.id]);
 const changes=rebuild.changes(a[0].comparison,b[0].comparison);
 const changedObjects=new Map(changes.rows.map(r=>[objectKey(r),r]));
 const byRef=new Map(before.rows.filter(r=>r.evidenceRef).map(r=>[r.evidenceRef,r]));
 const common=new Set(after.rows.map(row=>row.evidenceRef).filter(ref=>byRef.has(ref)));
 const outside=side=>side.rows.filter(row=>!common.has(row.evidenceRef));
 const unpaired={previous:outside(before),current:outside(after)};
 function link(side,other){
  const lookup=new Map(other.relatedRows.map(r=>[objectKey(r),r.recordRow]));
  for(const r of side.relatedRows)r.counterpartRow=lookup.get(objectKey(r))??null;
 }
 const counts={'内容变化':0,'无法比较':0,'内容相同':0},rows=[];
 let reviewCount=0,previousRows=0,currentRows=0;
 function difference(x,y){return x===null||y===null?null:x!==y;}
 for(const next of after.rows){
  const prior=byRef.get(next.evidenceRef);
  if(!prior)continue;
  const changed=difference(prior.actualSha256,next.actualSha256);
  const status=changed===null?'无法比较':changed?'内容变化':'内容相同';
  const nameChanged=difference(prior.name,next.name);
  const declarationChanged=difference(prior.expectedSha256,next.expectedSha256);
  link(prior,next);link(next,prior);
  const retained=prior.relatedRows.filter(r=>r.counterpartRow!==null).length;
  const previousOnly=prior.relatedRows.length-retained,currentOnly=next.relatedRows.length-retained;
  const objectChanges=[];
  for(const r of next.relatedRows){
   if(r.counterpartRow===null)continue;
   const change=changedObjects.get(objectKey(r));
   if(change)objectChanges.push({kind:r.kind,id:r.id,previousRow:r.counterpartRow,currentRow:r.recordRow,
    change:change.change,changedFields:change.changedFields});
  }
  // A mismatch with its own index is necessary. Identical or absent digests alone
  // cannot show which batch an operator selected.
  const batchWarnings=[],reviewReasons=[];
  if(prior.status==='摘要不符'&&prior.actualSha256===next.expectedSha256)batchWarnings.push('上次原件与本次清单相符');
  if(next.status==='摘要不符'&&next.actualSha256===prior.expectedSha256)batchWarnings.push('本次原件与上次清单相符');
  if(changed)reviewReasons.push('同号原件内容变化');
  if(nameChanged)reviewReasons.push('文件名变化');
  if(declarationChanged)reviewReasons.push('清单摘要变化');
  if(prior.status!=='摘要相符')reviewReasons.push('上次'+prior.status);
  if(next.status!=='摘要相符')reviewReasons.push('本次'+next.status);
  if(previousOnly||currentOnly)reviewReasons.push('引用对象有增减');
  if(objectChanges.length)reviewReasons.push('共同对象实装变化 '+objectChanges.length+' 条');
  if(batchWarnings.length)reviewReasons.push('疑似混用批次');
  const needsReview=reviewReasons.length>0;
  counts[status]++;
  if(needsReview){
   reviewCount++;
   previousRows+=prior.relatedRows.length;currentRows+=next.relatedRows.length;
  }
  rows.push({evidenceRef:next.evidenceRef,status,nameChanged,declarationChanged,needsReview,reviewReasons,
   batchWarnings,objectChanges,retained,previousOnly,currentOnly,previous:prior,current:next});
 }
 rows.sort((l,r)=>r.batchWarnings.length-l.batchWarnings.length||Number(r.needsReview)-Number(l.needsReview));
 function summary({recordSha256,indexSha256,recordStatus,counts,unreferencedRows,status}){
  return {recordSha256,indexSha256,recordStatus,counts,unreferencedRows,status};
 }
 const materialGap=[before,after].some(side=>side.rows.some(row=>row.status!=='摘要相符'));
 const materialsBlocked=materialGap||!rows.length;
 const status=materialGap?'清单或原件存在缺项或差异，阻断':!rows.length?'无共同编号，无法比较':
  reviewCount||unpaired.previous.length||unpaired.current.length?'原件或关联有变化，需复核':'同号原件未发现变化，待独立复核';
 return {schema:'goldendb-rebuild-original-changes-v1',binding:after.binding,environmentId:b[0].comparison.environmentId,
  previous:summary(before),current:summary(after),counts,reviewCount,previousRows,currentRows,rows,unpaired,
  status,materialsBlocked,batchWarningCount:rows.filter(row=>row.batchWarnings.length).length,
  evidenceVerified:false,approved:false,canDeploy:false};
}
function baselineTemplate(purpose){
 required(purpose==='current'||purpose==='rollback','空白基线仅用于当前或回退工单。');
 return {schema:BASELINE,purpose,approvedOrder:'',packageChangeId:'',freezeSha256:'',manifestSha256:''};
}
// Retain only the placement fields from a verified package. Never join on the display name.
function placementSnapshot(p){
 const projects=sourceProjects(p);
 const projectIds=[...new Set(projects.map(x=>x.id))];
 const project=projectIds.length===0?null:projectIds.length===1&&text(projectIds[0])?projectIds[0]:undefined;
 const rows=new Map();
 for(const {id,hostId,zone,type,tenantId,group,role} of p.components){
  const row=Object.freeze({id,hostId,zone,type,tenantId:tenantId??null,group,role});
  rows.set(JSON.stringify(row),row);
 }
 return {project,changeId:p.criteria.changeId,entry:p.entry,scope:p.scope,hosts:p.hosts.length,rows};
}
function comparePlacement(checked,current){
 const context=verifiedPackages.get(checked);
 required(context,'请先复核项目 ZIP。');
 const before=context.placement,after=placementSnapshot(current.payload);
 if(!before||before.project===undefined||before.project!==after.project||before.changeId!==after.changeId||
    before.entry!==after.entry||before.scope!==after.scope){
  return {comparable:false,canDeploy:false};
 }
 // An instance ID can include its host. Show both sets without guessing which instance moved.
 const difference=(a,b)=>Array.from(a.keys()).filter(k=>!b.has(k)).map(k=>a.get(k));
 const packageOnly=difference(before.rows,after.rows),currentOnly=difference(after.rows,before.rows);
 return {comparable:true,sameFreeze:context.freezeSha256===current.sha256,canDeploy:false,
  packageHosts:before.hosts,currentHosts:after.hosts,common:before.rows.size-packageOnly.length,packageOnly,currentOnly};
}
async function compareWorkbook(checked,bytes){
 const context=verifiedPackages.get(checked);
 required(context,'须先检查同一项目 ZIP，再对照独立工作簿。');
 required(fileBytes(bytes)&&bytes.length<=zip.MAX,'工作簿为空或超过 64 MiB。');
 const sha256=await hash(bytes);
 const entry=context.entries.find(x=>x.bytes===bytes.length&&x.sha256===sha256);
 return {classification:entry?'exact-member':'unbound',role:entry?.role??null,sha256,
  freezeSha256:context.freezeSha256,manifestSha256:context.manifestSha256,authenticated:false,canDeploy:false};
}
const api={SCHEMA,BASELINE,types,workbookTables,assertCurrentDesign,MAX:zip.MAX,build,inspect,baselineTemplate,comparePlacement,compareWorkbook,canRecord,rebuildTemplate,compareRebuild,compareRebuildChanges,MAX_REBUILD,rebuildIndex,compareOriginals,compareRebuildOriginals};root.GoldenDBProjectDelivery=api;
if(req)module.exports=api;
})(globalThis);
