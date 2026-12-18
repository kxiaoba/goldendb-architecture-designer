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
 workbookBound(payload.concise,frozen,'concise');workbookBound(payload.full,frozen,'full');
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
 workbookBound(parts.get(types.concise),frozen,'concise',legacy);workbookBound(parts.get(types.full),frozen,'full',legacy);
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
 verifiedPackages.set(result,{placement:legacy?null:placementSnapshot(frozen.payload),freezeSha256:m.freezeSha256,manifestSha256,entries:m.entries.filter(x=>x.role==='full'||x.role==='concise')
  .map(x=>({role:x.role,bytes:x.bytes,sha256:x.sha256}))});
 return result;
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
const api={SCHEMA,BASELINE,types,workbookTables,assertCurrentDesign,MAX:zip.MAX,build,inspect,baselineTemplate,comparePlacement,compareWorkbook};root.GoldenDBProjectDelivery=api;
if(req)module.exports=api;
})(globalThis);
