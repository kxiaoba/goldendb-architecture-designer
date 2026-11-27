/* Declared risk exposure only: no power redundancy, routing partition or election simulation. */
(function(root){'use strict';
 const json=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null);
 const metadata=root.GoldenDBEvidenceMetadata||(typeof module==='object'&&module.exports?require('./evidence-metadata.js'):null);
 const physical=root.GoldenDBFaultDomains||(typeof module==='object'&&module.exports?require('./fault-domain-diagnostics.js'):null);
 const SCHEMA='goldendb-shared-fault-scopes-v1',LIMITS={domains:1000,scenarios:100,subjects:20000,expansions:200000,rows:30000,bytes:4*1024*1024};
 const arr=v=>Array.isArray(v)&&Object.keys(v).length===v.length,obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=5000&&!/[\x00-\x1f\x7f]/.test(v);
 const ids=v=>arr(v)&&v.every(text)&&new Set(v).size===v.length;
 const key=(...v)=>JSON.stringify(v),same=(a,b)=>json.canonical(a)===json.canonical(b);
 const PURPOSES=['business','replication','management','backup'];
 function configuration(c,m){return {design:{id:m?.design?.id??null,revision:m?.design?.revision??null,environmentId:m?.design?.environmentId??null,productId:m?.design?.productId??null,targetVersion:m?.design?.targetVersion??null,entry:c?.entry??null},snapshot:c?.snapshot??null,hostZones:c?.hostZones??null,components:c?.components??null,topology:m?.topology??null,physicalNetwork:m?.connectivity?.routing?.physical??null,infrastructure:m?.infrastructure??null,evidence:m?.evidence??null};}
 function template(c,m){return {schema:SCHEMA,configuration:JSON.parse(json.canonical(configuration(c,m))),evidenceIds:[],domains:[],scenarios:[]};}
 function withdraw(r,reason='上层材料或作用域存在红线，不能沿用曝险/域外计数。'){
  return {...r,status:'阻断',declarationsMatched:false,domains:[],cases:[],rows:[],withdrawal:reason};
 }
 function evaluate(input,c,m,now=new Date().toISOString()){
  const r={schema:SCHEMA,status:'未评估',issues:[],domains:[],cases:[],rows:[],declarationsMatched:false,canDeploy:false,authenticated:false,independenceProven:false,
   limitation:'仅核对声明风险暴露范围；电源/网络曝险不等于节点失效、数据丢失或投票失效，域外也不等于可用。',
   pending:['双路供电最低需求、切换与实际带载能力','端到端路由、网络分区与故障切流','未知/隐藏共享依赖、原始证据真实性','GoldenDB实际选主、确认、接管容量及RPO/RTO']};
  const add=(severity,code,path,message)=>r.issues.push({severity,code:'shared-scope-'+code,path,message}),unknown=(p,s)=>add('unknown','missing',p,s),error=(k,p,s)=>add('error',k,p,s);
  const finish=()=>{if(r.issues.some(i=>i.severity==='error'))return withdraw(r);r.declarationsMatched=!!r.cases.length&&r.cases.every(s=>s.complete);r.status=r.declarationsMatched?'选定场景声明范围齐备，独立性未认证':r.cases.length?'已列声明曝险下界，范围仍待补':'未评估';return r;};
  const fields=(v,ks,p)=>{if(!obj(v)){error('type',p,'须为对象');return false;}for(const k of Object.keys(v))if(!ks.includes(k))error('field',p+'.'+k,'未知字段；不接受手工填写可用、独立、已失效或选主成功。');return true;};
  if(input==null){unknown('$','尚未导入共享电源/网络/城市作用域；不按名称或Region推测独立性。');return finish();}
  if(!json||!metadata||!physical){unknown('$','作用域核对模块未完整加载。');return finish();}
  try{if(new TextEncoder().encode(json.canonical(input)).length>LIMITS.bytes)throw Error();}catch{error('budget','$','须为有限完整JSON且不超过4MiB工具规模保护；非产品上限，不输出部分结果。');return finish();}
  if(!fields(input,['schema','configuration','evidenceIds','domains','scenarios'],'$'))return finish();
  if(input.schema!==SCHEMA)error('schema','$.schema','不支持此作用域材料版本。');
  if(!ids(c?.hostIds)||!c.hostIds.length||!arr(c?.hostZones)||c.hostZones.length!==c.hostIds.length||!ids(c.hostZones.map(h=>h?.id))||c.hostZones.some(h=>!c.hostIds.includes(h.id)||!text(h.zone))||!arr(c?.components)||!ids(c.components.map(v=>v?.id))||c.hostIds.length>2000||c.components.length>10000){error('context','$context','当前主机/组件目录缺失、不唯一或超过工具保护规模，不能推断为空。');return finish();}
  if(!arr(input.domains)||input.domains.length>LIMITS.domains||!arr(input.scenarios)||input.scenarios.length>LIMITS.scenarios||input.domains.reduce((n,d)=>n+(Array.isArray(d?.subjects)?d.subjects.length:0),0)>LIMITS.subjects){error('budget','$','作用域最多1000个、场景最多100个、直接映射最多20000项；工具规模保护，非产品上限。');return finish();}
  if(input.configuration==null)unknown('$.configuration','缺少当前设计/构建、物理目录和来源绑定。');else if(!same(input.configuration,configuration(c,m)))error('binding','$.configuration','设计、物理/网络目录或证据元数据已变；重新核对来源后生成模板，不借用旧作用域。');
  if(m?.design?.snapshot==null||!same(m.design.snapshot,c.snapshot))error('snapshot','$.configuration','评审材料快照与当前规划不匹配。');
  for(const k of ['id','revision','environmentId','productId','targetVersion'])if(!text(m?.design?.[k]))unknown('$.configuration.design','补齐当前设计身份、环境、产品和完整构建号。');
  for(const i of metadata.audit(input.evidenceIds,m,now,['inventory','ha',...(input.domains.some(d=>d?.kind==='network')?['network']:[])],'$.evidenceIds'))add(i.severity,i.code,i.path,i.message);
  const commonComplete=r.issues.length===0&&input.configuration!=null&&same(input.configuration,configuration(c,m));
  const audit=physical.auditPhysicalTopology(m?.topology,c.hostZones);
  if(!audit.hostClusters){if(audit.status==='物理映射异常')error('physical','$.configuration.topology',audit.detail);else unknown('$.configuration.topology','先补齐当前全部主机到真实物理资产、机架、AZ和机房的唯一映射；不计算部分物理清单的曝险。');return finish();}
  const topology=m.topology,hostMap=new Map(topology.hosts.map(h=>[h.id,h])),azMap=new Map(topology.azs.map(a=>[a.id,a])),racks=new Set(topology.racks.map(a=>a.id)),dcs=new Set(topology.dcs.map(d=>d.id));
  if(c.components.some(v=>!text(v.type)||!text(v.group)||!c.hostIds.includes(v.hostId))){error('context','$context.components','组件类型/组身份缺失，或宿主机不属于当前物理目录。');return finish();}
  const native=m?.connectivity?.routing?.physical,physicalDomains=new Map();
  for(const d of Array.isArray(native?.faultDomains)?native.faultDomains:[]){if(!obj(d)||!text(d.id)||physicalDomains.has(d.id)){error('native-catalog','$.configuration.physicalNetwork','既有物理网络域目录缺失身份或重复，先修正目录。');continue;}physicalDomains.set(d.id,d);}
  const nativeIdentities=Array.isArray(native?.identities?.domains)?native.identities.domains:[],nativeOwners=new Map(),byId=new Map(),byIdentity=new Map(),cityOfDc=new Map();let expansions=0;
  // Reconcile direct host-access dependencies already present in the physical inventory.
  // This does not propagate remote service impact or calculate end-to-end reachability.
  const ports=new Map((Array.isArray(native?.ports)?native.ports:[]).filter(v=>v&&text(v.id)).map(v=>[v.id,v]));
  const networks=new Map((Array.isArray(m?.infrastructure?.networks)?m.infrastructure.networks:[]).filter(v=>v&&text(v.id)).map(v=>[v.id,v]));
  for(const n of networks.values())if(!ids(n.purposes))error('native-purposes','$.configuration.infrastructure','网络用途目录须为明确且不重复的用途数组。');
  function nativeHostExposure(d){
   const found=new Set(),refs=new Set(d.physicalDomainIds||[]),has=v=>Array.isArray(v?.faultDomainIds)&&v.faultDomainIds.some(id=>refs.has(id));
   const addPort=p=>{const purposes=networks.get(p?.networkId)?.purposes;if(p?.owner?.kind==='host'&&hostMap.has(p.owner.id)&&(d.kind!=='network'||Array.isArray(purposes)&&purposes.some(v=>d.purposes.includes(v))))found.add(p.owner.id);};
   for(const p of ports.values())if(has(p))addPort(p);
   const badSwitches=new Set((Array.isArray(native?.switches)?native.switches:[]).filter(has).map(v=>v.id));
   for(const cable of Array.isArray(native?.cables)?native.cables:[]){const a=ports.get(cable?.aPortId),b=ports.get(cable?.bPortId);if(has(cable)){addPort(a);addPort(b);}if(a?.owner?.kind==='switch'&&badSwitches.has(a.owner.id))addPort(b);if(b?.owner?.kind==='switch'&&badSwitches.has(b.owner.id))addPort(a);}
   return found;
  }
  for(const [i,d]of input.domains.entries()){
   const start=r.issues.length,p='$.domains['+i+']';
   if(!fields(d,['id','kind','identity','source','coverage','purposes','physicalDomainIds','subjects'],p))continue;
   if(!text(d.id)||byId.has(d.id)||!['power','network','city'].includes(d.kind)){error('domain',p,'作用域ID须唯一，类型只接受power/network/city。');continue;}
   if(!fields(d.identity,['namespace','value'],p+'.identity')||!text(d.identity?.namespace)||!text(d.identity?.value)){unknown(p+'.identity','填写有来源的统一身份命名空间和编号；同名不能合并，不同标签也不能证明独立。');continue;}
   const identity=key(d.identity.namespace,d.identity.value),seenSubjects=new Set(),hostIds=new Set();
   if(!text(d.source))unknown(p+'.source','补充依赖清单、设施/CMDB及作用域完整性的原始出处。');
   if(d.coverage==='unknown')unknown(p+'.coverage','依赖范围未声明完整，仅列已录入曝险下界。');else if(d.coverage!=='declared-complete')error('coverage',p,'范围只接受unknown/declared-complete。');
   if(!ids(d.purposes)||(d.kind==='network'?!d.purposes.length||d.purposes.some(x=>!PURPOSES.includes(x)):d.purposes.length!==0))error('purposes',p,'网络域须明确业务/复制/管理/备份用途；电源和城市不自动推测网络用途。');
   if(!ids(d.physicalDomainIds))error('native-list',p,'物理网络故障域引用须为显式、不重复的ID清单，未知填空清单。');
   else {
    if(d.kind==='network'&&!d.physicalDomainIds.length)unknown(p+'.physicalDomainIds','网络声明尚未对齐现有物理故障域目录，仅列声明曝险下界，不据此证明路径独立。');
    if(d.kind==='city'&&d.physicalDomainIds.length)error('native-city',p,'城市须使用机房到城市的明确映射，不能将网络标签当城市。');
    for(const id of d.physicalDomainIds){
     const v=physicalDomains.get(id);if(!v){error('native-reference',p,'引用的物理网络故障域不存在：'+id);continue;}
     if((d.kind==='power')!==(v.kind==='power'))error('native-kind',p,'原生电源域与网络域类型不符，先统一真实对象。');
     const mapped=nativeIdentities.filter(x=>x?.subject?.kind==='domain'&&x.subject.id===id);
     if(mapped.length>1)error('native-identity',p,'既有物理域身份映射不唯一。');
     else if(mapped.length===1&&key(mapped[0].identity?.namespace,mapped[0].identity?.value)!==identity)error('native-identity',p,'新作用域与既有统一身份不一致，不能分成假独立对象。');
     if(nativeOwners.has(id)&&nativeOwners.get(id)!==identity)error('native-identity',p,'同一原生物理域指向多个统一身份。');else nativeOwners.set(id,identity);
    }
   }
   if(!arr(d.subjects))error('subjects',p,'依赖对象须为显式清单；空清单必须有完整范围声明和来源，不能把null当无依赖。');
   else for(const subject of d.subjects){
    if(!fields(subject,['kind','id'],p+'.subjects'))continue;
    const sk=key(subject.kind,subject.id);if(seenSubjects.has(sk))error('subject-duplicate',p,'同一直接对象重复；主机与所属机架重叠会自动去重。');seenSubjects.add(sk);
    let affected=[];
    if(d.kind==='city'){
     if(subject.kind!=='dc'||!dcs.has(subject.id)){error('city-subject',p,'城市域仅引用当前真实机房ID，不从Region/AZ名称反推。');continue;}
     if(cityOfDc.has(subject.id)&&cityOfDc.get(subject.id)!==identity)error('city-conflict',p,'同一真实机房被分配到多个城市身份。');else cityOfDc.set(subject.id,identity);
    }
    if(subject.kind==='host'&&hostMap.has(subject.id))affected=[subject.id];
    else if(subject.kind==='rack'&&racks.has(subject.id))affected=topology.hosts.filter(h=>h.rackId===subject.id).map(h=>h.id);
    else if(subject.kind==='az'&&azMap.has(subject.id))affected=topology.hosts.filter(h=>h.azId===subject.id).map(h=>h.id);
    else if(subject.kind==='dc'&&dcs.has(subject.id))affected=topology.hosts.filter(h=>azMap.get(h.azId).dcId===subject.id).map(h=>h.id);
    else {error('subject-reference',p,'依赖对象类型或引用无效，只支持当前host/rack/az/dc。');continue;}
    expansions+=affected.length;if(expansions>LIMITS.expansions){error('budget',p,'展开机架/机房等依赖超过200000次工具预算；非产品上限，不输出部分诊断。');return finish();}for(const h of affected)hostIds.add(h);
   }
   if(d.kind!=='city'&&ids(d.physicalDomainIds)&&ids(d.purposes))for(const id of nativeHostExposure(d)){if(d.coverage==='declared-complete'&&!hostIds.has(id))error('native-scope-conflict',p,'完整范围遗漏现有物理端口/线缆/直连交换设备已表明的主机依赖：'+id);hostIds.add(id);}
   const local=r.issues.slice(start),entry={id:d.id,kind:d.kind,identity,source:d.source,coverage:d.coverage,purposes:ids(d.purposes)?[...d.purposes]:[],hostIds:[...hostIds],complete:!local.length};
   byId.set(d.id,entry);if(!byIdentity.has(identity))byIdentity.set(identity,[]);byIdentity.get(identity).push(entry);
  }
  for(const aliases of byIdentity.values()){
   if(new Set(aliases.map(d=>d.kind)).size!==1){error('identity-kind','$.domains','同一统一身份混用了不同类型；先统一对象定义，不能任选。');continue;}
   const complete=aliases.filter(d=>d.complete);if(complete.length&&(complete.some(d=>!same([...d.hostIds].sort(),[...complete[0].hostIds].sort())||!same([...d.purposes].sort(),[...complete[0].purposes].sort()))||aliases.some(d=>d.hostIds.some(id=>!complete[0].hostIds.includes(id))||d.purposes.some(v=>!complete[0].purposes.includes(v)))))error('alias-conflict','$.domains','同一统一身份的完整声明与其他已知范围/用途矛盾；先合并核对，不能取并集掩盖遗漏。');
  }
  r.domains=[...byId.values()].map(d=>({...d,identity:JSON.parse(d.identity)}));
  const citiesComplete=[...dcs].every(id=>cityOfDc.has(id));if([...byId.values()].some(d=>d.kind==='city')&&!citiesComplete)unknown('$.domains','城市映射未覆盖全部当前机房；城市场景不提供域外数量。');
  const grouped=new Map();for(const v of c.components){const k=key(v.type,v.group);if(!grouped.has(k))grouped.set(k,{id:v.group,type:v.type,components:[]});grouped.get(k).components.push(v);}
  if(input.scenarios.length*grouped.size>LIMITS.rows){error('budget','$.scenarios','场景×组件组超过30000行工具预算；非产品上限，不输出部分结果。');return finish();}
  const scenarioIds=new Set();
  for(const [i,s]of input.scenarios.entries()){
   const start=r.issues.length,p='$.scenarios['+i+']';if(!fields(s,['id','label','domainIds','source'],p))continue;
   if(!text(s.id)||scenarioIds.has(s.id)||!text(s.label)||!ids(s.domainIds)||!s.domainIds.length){error('scenario',p,'场景ID须唯一，名称明确且包含非空、不重复的作用域ID。');continue;}scenarioIds.add(s.id);
   if(!text(s.source))unknown(p+'.source','补充所选单一/组合场景的设计依据和范围出处。');
   const selected=s.domainIds.map(id=>byId.get(id));if(selected.some(d=>!d)){error('scenario-reference',p,'场景引用了未登记/身份未齐的作用域。');continue;}
   const expanded=[...new Set(selected.flatMap(d=>byIdentity.get(d.identity)))],affected=new Set(expanded.flatMap(d=>d.hostIds));
   const complete=commonComplete&&start===r.issues.length&&expanded.every(d=>d.complete)&&(!expanded.some(d=>d.kind==='city')||citiesComplete);
   const byKind=Object.fromEntries(['power','network','city'].map(kind=>[kind,[...new Set(expanded.filter(d=>d.kind===kind).flatMap(d=>d.hostIds))]]));
   const purposeHosts=Object.fromEntries(PURPOSES.map(kind=>[kind,[...new Set(expanded.filter(d=>d.kind==='network'&&d.purposes.includes(kind)).flatMap(d=>d.hostIds))]]));
   const item={id:s.id,label:s.label,domainIds:[...s.domainIds],canonicalDomains:[...new Set(expanded.map(d=>d.identity))].map(v=>JSON.parse(v)),hostIds:[...affected],byKind,purposeHosts,knownExposure:affected.size,outside:complete?c.hostIds.length-affected.size:null,allHostsExposed:affected.size===c.hostIds.length,complete,status:complete?'声明曝险范围齐备；不是失效/可用判定':'已声明曝险下界；域外范围未评估'};
   r.cases.push(item);
   for(const g of grouped.values()){const count=g.components.filter(v=>affected.has(v.hostId)).length;r.rows.push({caseId:s.id,groupId:g.id,type:g.type,total:g.components.length,exposedKnown:count,outside:complete?g.components.length-count:null,status:item.status});}
  }
  if(!input.domains.length)unknown('$.domains','未登记作用域，不能把空目录当成没有共享依赖。');if(!input.scenarios.length)unknown('$.scenarios','至少明确一个单一或组合风险场景；不自动穷举并声称覆盖所有故障。');
  return finish();
 }
 function projectMembers(r,membership){
  const rows=[];if(r.status==='阻断')return rows;
  if(r.cases.length*(membership?.groups?.length||0)>LIMITS.rows)return [{caseId:'工具规模保护',groupId:'',type:'',exposedVoters:null,outsideVoters:null,exposedArbiters:null,outsideArbiters:null,status:'超过30000行工具预算；非产品上限，未输出部分投票曝险'}];
  for(const c of r.cases)for(const g of membership?.groups||[]){const ids=new Set(c.hostIds),valid=g.declarationsMatched,all=[...g.members,...g.arbiters],voters=all.filter(v=>v.voter),exposed=voters.filter(v=>ids.has(v.hostId)).length,arbiters=g.arbiters.filter(v=>ids.has(v.hostId)).length;
   rows.push({caseId:c.id,groupId:g.id,type:g.type,exposedVoters:valid?exposed:null,outsideVoters:valid&&c.complete?voters.length-exposed:null,exposedArbiters:valid?arbiters:null,outsideArbiters:valid&&c.complete?g.arbiters.length-arbiters:null,status:valid?'声明成员曝险；票数权重、选主和可用性未评估':'成员声明未齐/已撤销，未提供投票曝险计数'});
  }return rows;
 }
 const headers=['场景','组件组','类型','当前组件数','已声明曝险数（下界）','域外数量（非可用数）','状态'];
 const tableRows=r=>r.rows.map(v=>[v.caseId,v.groupId,v.type,v.total,v.exposedKnown,v.outside??'未评估',v.status]);
 const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const short=(s,n)=>{const v=Array.from(String(s));return v.length>n?v.slice(0,n).join('')+'…':String(s);};
 function displayCase(c){return Array.from(c.label).length>48?short(c.label,32)+' ['+short(c.id,24)+']':c.label;}
 function html(r){
  const cases=r.cases.slice(0,5).map(c=>'<p title="'+esc(c.label)+'">'+esc(displayCase(c))+'：已声明曝险主机 '+c.knownExposure+' 台；域外 '+(c.outside==null?'未评估':c.outside+' 台')+'。</p>'+(c.allHostsExposed?'<p class="warning">此声明场景覆盖全部规划主机。请核对跨域恢复目标与域外资源，不能据此证明接管。</p>':'')).join('');
  return '<div class="shared-scope-review"><strong>共享依赖与组合场景曝险</strong><p>'+esc(r.status)+'。'+esc(r.limitation)+'组合范围按主机并集去重，各分类可重叠，不能相加。</p><ul>'+r.issues.slice(0,5).map(i=>'<li title="'+esc(i.message)+'">'+esc(short(i.message,180))+'</li>').join('')+'</ul>'+cases+'<details><summary>全部缺项与场景范围（'+r.issues.length+'项）</summary><ul>'+r.issues.map(i=>'<li>'+esc(i.path+'：'+i.message)+'</li>').join('')+'</ul>'+r.cases.map(c=>'<p title="'+esc(c.label)+'">'+esc(short(c.id,48)+' / '+displayCase(c))+'：'+esc(c.hostIds.join(' / '))+'。'+esc(c.status)+'</p>').join('')+'<p>仍待核验：'+esc(r.pending.join('；'))+'</p></details></div>';
 }

 const api={SCHEMA,LIMITS,configuration,template,evaluate,withdraw,projectMembers,headers,tableRows,html};root.GoldenDBSharedFaultScopes=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
