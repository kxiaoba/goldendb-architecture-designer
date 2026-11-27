(function(root){
  'use strict';
  const types=new Set(['DN','GTM','MGR']);
  const text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=5000;
  const array=v=>Array.isArray(v)?v:[];
  const key=(...v)=>JSON.stringify(v);
  const unit=type=>type==='DN'?'数据副本':type==='GTM'?'GTM部署实例':'管理部署单元';
  const hypothesis='仅假设全部DN/GTM实例等权投票、无额外仲裁且成员不变；只对照数量，不证明GoldenDB选主、复制确认、可写或RPO/RTO。管理部署单元不套多数公式。';
  const limits={hosts:2000,components:10000,groups:2000,rows:30000};
  function evaluate(input,topology,materialPlanBound=null){
    const issues=[],rows=[],groups=[],hosts=array(input?.hosts),catalog=array(input?.groups),components=array(input?.components);
    const report={schema:'goldendb-fault-domains-v1',status:'选主未评估',canDeploy:false,authenticated:false,
      actualVoters:null,actualArbitrators:null,materialPlanBound,hypothesis,issues,groups,rows,domains:[],
      physicalStatus:'待补完整物理映射',pending:['实际投票/TEAM/确认策略、仲裁及管理子组件','电源/网络共享域及网络分区','城市及组合故障、客户端切流和接管能力','原始证据真实性与真实故障演练']};
    const issue=(code,detail,groupId=null)=>issues.push({code,detail,groupId});
    const stop=(code,detail)=>{issue(code,detail);report.status=code==='budget'?'工具规模保护':'输入目录异常';return report;};
    if(!input||!Array.isArray(input.hosts)||!Array.isArray(input.groups)||!Array.isArray(input.components))return stop('catalog','缺少主机、分组或实际组件目录，不能推断为空。');
    if(hosts.length>limits.hosts||components.length>limits.components||catalog.length>limits.groups)return stop('budget','超过工具规模保护；非产品上限。保留原始完整清单另作离线核对，不输出部分诊断。');
    if(catalog.reduce((sum,g)=>sum+array(g?.expectedKeys).length,0)>limits.components)return stop('budget','期望成员目录超过工具规模保护；非产品上限，不输出部分诊断。');
    const hostMap=new Map(),groupMap=new Map(),idMap=new Map();
    for(const h of hosts){if(!h||!text(h.id)||!text(h.zone)||hostMap.has(h.id))return stop('host-catalog','主机ID/规划中心缺失或重复。');hostMap.set(h.id,h);}
    for(const g of catalog){
      if(!g||!text(g.id)||!types.has(g.type)||!Array.isArray(g.expectedKeys)||!g.expectedKeys.length||g.expectedKeys.length>limits.components||g.expectedKeys.some(v=>!text(v))||groupMap.has(g.id)||(g.type!=='MGR'&&new Set(g.expectedKeys).size!==g.expectedKeys.length))return stop('group-catalog','分组ID、组件类型或完整期望成员目录无效。');
      const item={id:g.id,label:text(g.label)?g.label:g.id,type:g.type,expected:g.expectedKeys.length,unit:unit(g.type),members:[],complete:false};
      groups.push(item);groupMap.set(g.id,{definition:g,item});
    }
    let unknown=false;
    for(const c of components){
      if(!c||!types.has(c.type))continue;
      const entry=groupMap.get(c.group);
      if(!entry||entry.item.type!==c.type){issue('unexpected-group','实际组件未对应期望分组：'+String(c.id));unknown=true;continue;}
      if(!text(c.id)||!text(c.memberKey)||!hostMap.has(c.hostId)||idMap.has(c.id)){issue('invalid-member','组件身份重复、缺失或宿主机不在目录中。',c.group);entry.invalid=true;if(idMap.has(c.id))idMap.get(c.id).invalid=true;continue;}
      idMap.set(c.id,entry);entry.item.members.push({id:c.id,key:c.memberKey,hostId:c.hostId});
    }
    for(const {definition:g,item}of groupMap.values()){
      const expected=new Map(),actual=new Map();
      for(const k of g.expectedKeys)expected.set(k,(expected.get(k)||0)+1);
      for(const c of item.members)actual.set(c.key,(actual.get(c.key)||0)+1);
      const exact=expected.size===actual.size&&[...expected].every(([k,n])=>actual.get(k)===n);
      item.placed=item.members.length;
      item.complete=!unknown&&!groupMap.get(g.id).invalid&&exact&&new Set(item.members.map(c=>c.hostId)).size===item.placed;
      if(!item.complete)issue('incomplete-group',item.label+'：期望成员身份、数量或同组跨机约束未满足；幸存数仅为已落位部分。',g.id);
      item.distribution=[...new Set(hosts.map(h=>h.zone))].map(zone=>({zone,count:item.members.filter(c=>hostMap.get(c.hostId).zone===zone).length}));
    }
    const domains=[];
    // A host failure is listed only for groups using that host; every planned centre is listed for every group.
    for(const h of hosts)domains.push({kind:'host',id:h.id,label:'主机 '+h.id,hosts:new Set([h.id]),basis:'规划落位',all:false});
    for(const z of new Set(hosts.map(h=>h.zone)))domains.push({kind:'planned-zone',id:z,label:'规划中心 '+(text(hosts.find(h=>h.zone===z).zoneLabel)?hosts.find(h=>h.zone===z).zoneLabel:z),hosts:new Set(hosts.filter(h=>h.zone===z).map(h=>h.id)),basis:'规划逻辑中心；非真实机房认证',all:true});
    const physical=materialPlanBound===false&&array(topology?.hosts).length
      ?{status:'材料未绑定当前规划',domains:[],detail:'物理映射材料的规划快照不匹配当前设计；先重新核对并绑定，不能沿用旧映射。'}
      :physicalDomains(topology,hosts);
    report.physicalStatus=physical.status;
    for(const d of physical.domains)domains.push(d);
    if(physical.detail)issue('physical-mapping',physical.detail);
    // A single logical group is never silently merged across independent clusters (e.g. DRSP).
    for(const g of groups)if(physical.hostClusters&&new Set(g.members.map(m=>physical.hostClusters.get(m.hostId))).size>1){g.complete=false;issue('cross-cluster-group',g.label+'跨多个声明集群；不得作为同一投票组或DRSP共用组。',g.id);}
    report.domains=domains.map(d=>({kind:d.kind,id:d.id,hostIds:[...d.hosts]}));
    const count=groups.reduce((sum,g)=>sum+domains.filter(d=>d.all||g.members.some(m=>d.hosts.has(m.hostId))).length,0);
    if(count>limits.rows)return stop('budget','超过工具规模保护（完整诊断最多'+limits.rows+'行）；非产品上限。未输出部分诊断。');
    for(const g of groups)for(const d of domains){
      const lost=g.members.filter(m=>d.hosts.has(m.hostId));
      if(!d.all&&!lost.length)continue;
      const remaining=g.members.length-lost.length,reference=g.type==='MGR'?null:Math.floor(g.expected/2)+1;
      rows.push({groupId:g.id,label:g.label,type:g.type,unit:g.unit,domainKind:d.kind,domainId:d.id,domainLabel:d.label,basis:d.basis,
        expected:g.expected,placed:g.placed,complete:g.complete,lost:lost.length,remaining,
        remainingHostIds:g.members.filter(m=>!d.hosts.has(m.hostId)).map(m=>m.hostId),
        referenceMajority:reference,referenceState:reference===null?'不适用（非投票成员模型）':!g.complete?'不可对照（落位未齐）':remaining>=reference?'条件下数量足够':'条件下数量不足',
        electionStatus:'未评估',actualVoters:null,actualArbitrators:null});
    }
    report.status=groups.some(g=>!g.complete)||unknown?'落位不完整；选主未评估':'规划幸存计数已核对；选主未评估';
    report.referenceShortfalls=rows.filter(r=>r.referenceState==='条件下数量不足').length;
    return report;
  }
  function physicalDomains(topology,hosts){
    const empty={status:'待补完整物理映射',domains:[],detail:'补齐当前全部主机的集群、物理资产、AZ、机架和机房映射后再计算物理故障域；不从Region推测城市。'};
    if(!topology||!array(topology.hosts).length)return empty;
    const reject=detail=>({status:'物理映射异常',domains:[],detail});
    const maps={};
    for(const name of ['clusters','dcs','azs','racks','hosts']){
      if(!Array.isArray(topology[name]))return reject('物理映射目录缺失：'+name);
      maps[name]=new Map();
      for(const x of topology[name]){if(!x||!text(x.id)||maps[name].has(x.id))return reject('物理映射身份缺失或重复：'+name);maps[name].set(x.id,x);}
    }
    if(maps.hosts.size!==hosts.length||hosts.some(h=>!maps.hosts.has(h.id)))return reject('物理主机目录未恰好覆盖当前规划；不使用部分/旧映射计算物理故障域。');
    for(const a of maps.azs.values())if(!maps.dcs.has(a.dcId))return reject('AZ未绑定已登记机房。');
    for(const r of maps.racks.values())if(!maps.azs.has(r.azId))return reject('机架未绑定已登记AZ。');
    const physicalIds=new Set(),zoneToAz=new Map(),azToZone=new Map(),hostClusters=new Map();
    for(const h of hosts){
      const p=maps.hosts.get(h.id),r=maps.racks.get(p.rackId);
      if(!text(p.physicalId)||physicalIds.has(p.physicalId)||!maps.clusters.has(p.clusterId)||!maps.azs.has(p.azId)||!r||r.azId!==p.azId)return reject('物理资产重复、集群/AZ/机架引用无效或归属冲突。');
      if((zoneToAz.has(h.zone)&&zoneToAz.get(h.zone)!==p.azId)||(azToZone.has(p.azId)&&azToZone.get(p.azId)!==h.zone))return reject('规划中心与材料AZ不是一一对应，先核对映射口径。');
      zoneToAz.set(h.zone,p.azId);azToZone.set(p.azId,h.zone);physicalIds.add(p.physicalId);hostClusters.set(h.id,p.clusterId);
    }
    const domains=[];
    for(const [kind,name,field]of [['rack','机架','rackId'],['az','AZ','azId'],['dc','机房','dcId']]){
      const by=new Map();
      for(const h of hosts){const p=maps.hosts.get(h.id),id=kind==='dc'?maps.azs.get(p.azId).dcId:p[field];if(!by.has(id))by.set(id,new Set());by.get(id).add(h.id);}
      for(const [id,ids]of by)domains.push({kind,id,label:name+' '+id,hosts:ids,basis:'物理映射声明（未认证）',all:true});
    }
    return {status:'映射结构完整（声明，未认证）',domains,hostClusters};
  }
  const escape=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const headers=['组件组','组件类型 / 计数口径','失效域','依据','期望数','已落位数','失去数','剩余数','落位完整','全部等权投票假设门槛','假设数量对照','实际选主','剩余宿主机'];
  function tableRows(r){return r.rows.map(x=>[x.label,x.type+' / '+x.unit,x.domainLabel,x.basis,x.expected,x.placed,x.lost,x.remaining,x.complete?'是':'否',x.referenceMajority??'不适用',x.referenceState,x.electionStatus,x.remainingHostIds.join(' / ')]);}
  const short=(v,n=48)=>{const chars=Array.from(String(v));return chars.length>n?chars.slice(0,n).join('')+'…':String(v);};
  const groupLabel=x=>Array.from(x.label).length>48?short(x.label,32)+'（'+short(x.groupId||x.id,32)+'）':x.label;
  function html(r){
    const priorities=[...r.issues.map(x=>x.detail),...r.rows.filter(x=>x.referenceState==='条件下数量不足'&&x.domainKind!=='host').map(x=>groupLabel(x)+' / '+short(x.domainLabel)+'失效：剩余'+x.remaining+' '+x.unit+'，等权投票假设需'+x.referenceMajority+'；实际选主未评估。')];
    return '<div class="fault-diagnostics"><strong>分组件故障域诊断</strong><p>'+escape(r.status)+'；'+r.groups.length+'组（DN '+r.groups.filter(g=>g.type==='DN').length+' / GTM '+r.groups.filter(g=>g.type==='GTM').length+' / 管理 '+r.groups.filter(g=>g.type==='MGR').length+'） / '+r.rows.length+'个故障组合。'+escape(r.physicalStatus)+'</p><p>'+escape(r.hypothesis)+'</p>'+(priorities.length?'<ul>'+priorities.slice(0,5).map(x=>'<li title="'+escape(x)+'">'+escape(short(x,180))+'</li>').join('')+'</ul><p>优先显示'+Math.min(5,priorities.length)+'项，共'+priorities.length+'项；完整计数见下方明细。</p>':'')+'<p>继续核验：'+escape(r.pending.join('；'))+'</p>'+(r.issues.length?'<details><summary>全部目录缺项与修正建议</summary><ul>'+r.issues.map(x=>'<li>'+escape(x.detail)+'</li>').join('')+'</ul></details>':'')+'<details><summary>展开分组件计数（最多预览60行，完整结果见诊断导出）</summary><div class="fault-diagnostics-scroll"><table><thead><tr>'+headers.map(h=>'<th>'+escape(h)+'</th>').join('')+'</tr></thead><tbody>'+tableRows(r).slice(0,60).map((row,rowIndex)=>'<tr>'+row.map((v,i)=>'<td title="'+escape(v)+'">'+escape(i===0?groupLabel({label:String(v),groupId:r.rows[rowIndex]?.groupId||''}):v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></details></div>';
  }
  root.GoldenDBFaultDomains={evaluate,html,headers,tableRows,limits,auditPhysicalTopology:physicalDomains};
  if(typeof module==='object'&&module.exports)module.exports=root.GoldenDBFaultDomains;
})(globalThis);
