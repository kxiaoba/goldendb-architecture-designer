/* Compare two frozen gate records without applying inventory, observations or approval. */
(function(root){
  'use strict';
  const production=root.GoldenDBProductionContract||(typeof module==='object'&&module.exports?require('./production-contract.js'):null);
  const SCHEMA='goldendb-expansion-evidence-review-v1',GATE='goldendb-production-check-v1';
  const FILE_LIMIT=8*1024*1024;
  const READY='声明条件满足，待独立核验';
  const STATUS={reference:'可作为复核参考',changed:'需更新证据',unknown:'待核对',added:'新增对象待取证',removed:'候选未列此对象'};
  const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const list=v=>Array.isArray(v)?v:[];
  const text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=2048&&!/[\x00-\x1f\x7f]/.test(v);
  const key=(...v)=>JSON.stringify(v);
  const canonical=v=>production.canonical(v);
  const equal=(a,b)=>canonical(a)===canonical(b);
  const ordered=values=>values.map(v=>[canonical(v),v]).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,v])=>v);
  const index=(a,id=v=>v?.id)=>new Map(list(a).filter(v=>obj(v)&&text(id(v))).map(v=>[id(v),v]));

  function freeze(file){
    if(!obj(file)||file.schema!==GATE||file.exportStatus!=='不可采购草稿'||!obj(file.context)||
       (file.material!==null&&!obj(file.material)))throw Error('请选择从「下载门禁检查记录」生成的完整 JSON。');
    const c=file.context;
    if(!['business','reverse','fixed'].includes(c.entry)||!obj(c.snapshot)||
       !Array.isArray(c.hostIds)||!c.hostIds.length||c.hostIds.length>2000||
       !Array.isArray(c.hostZones)||c.hostZones.length!==c.hostIds.length||
       !Array.isArray(c.components)||c.components.length>10000||
       !Array.isArray(c.replicaGroups)||c.replicaGroups.length>2000)
      throw Error('冻结记录缺少入口、主机、组件或组目录，或超出比较预算。');
    const hosts=new Set(c.hostIds),zones=index(c.hostZones),components=index(c.components),groups=index(c.replicaGroups);
    if(c.hostIds.some(h=>!text(h))||hosts.size!==c.hostIds.length||zones.size!==hosts.size||components.size!==c.components.length||groups.size!==c.replicaGroups.length||
       [...zones].some(([id,v])=>!hosts.has(id)||!text(v.zone))||
       [...components.values()].some(v=>!hosts.has(v.hostId)||v.zone!==zones.get(v.hostId)?.zone||!text(v.type)||!text(v.group)||!text(v.role)))
      throw Error('冻结记录的主机、组件或组身份不一致。');
    // The saved report is deliberately ignored. Recompute against the frozen input at review time.
    const {report,...input}=file;
    return input;
  }

  function project(file,checked){
    const c=file.context,m=file.material,domain=index(m?.topology?.hosts),azs=index(m?.topology?.azs);
    const inventories=index(m?.infrastructure?.hosts),interfaces=index(m?.infrastructure?.interfaces);
    const hostDemands=index(c.demands),instanceDemands=index(c.performanceInstances,v=>v?.instanceId);
    const components=index(c.components),groupMembers=new Map(),hostMembers=new Map();
    for(const v of components.values()){
      if(!hostMembers.has(v.hostId))hostMembers.set(v.hostId,[]);
      hostMembers.get(v.hostId).push([v.type,v.tenantId??null,v.group,v.role]);
      if(v.type!=='DN')continue;
      if(!groupMembers.has(v.group))groupMembers.set(v.group,[]);
      groupMembers.get(v.group).push(v);
    }
    const groupsByTenant=new Map();
    for(const [id,members]of groupMembers){
      const tenant=members[0].tenantId;
      if(!text(tenant)||!members.every(v=>v.tenantId===tenant))continue;
      if(!groupsByTenant.has(tenant))groupsByTenant.set(tenant,[]);
      groupsByTenant.get(tenant).push(id);
    }
    const physicalCounts=new Map();
    for(const h of domain.values())if(text(h.physicalId))physicalCounts.set(h.physicalId,(physicalCounts.get(h.physicalId)||0)+1);
    const physical=id=>{
      const h=domain.get(id),az=azs.get(h?.azId);
      return text(h?.physicalId)&&physicalCounts.get(h.physicalId)===1&&text(h.clusterId)&&text(h.azId)&&text(az?.dcId)&&text(h.rackId)
        ? [h.physicalId,h.clusterId,h.azId,az.dcId,h.rackId] : null;
    };
    const roster=id=>{
      const members=groupMembers.get(id)||[];
      const placement=members.map(v=>[v.role,v.zone,physical(v.hostId)]);
      return placement.length&&placement.every(v=>v[2])?ordered(placement):null;
    };
    const tableBook=m?.scenarioConstraints?.tables,metroBook=m?.scenarioConstraints?.metro;
    const tableRows=new Map();
    for(const table of list(tableBook?.items)){
      if(!text(table?.tenantId)||!text(table.tableId))continue;
      const id=key(table.tenantId,table.tableId);
      const tenantGroups=[...(groupsByTenant.get(table.tenantId)||[])].sort();
      const groups=ordered(list(table.groups)),placement=groups.map(g=>[g?.groupId??null,roster(g?.groupId)]);
      tableRows.set(id,{label:table.tenantId+' / '+table.tableId,status:checked.scenarioReport?.tables.find(t=>key(t.tenantId,t.tableId)===id)?.status,
        known:tableRows.has(id)?false:tenantGroups.length>0&&placement.length>0&&placement.every(([,v])=>v)&&text(tableBook.scopeSource)&&
          text(table.partitionKey)&&text(table.mappingVersion)&&text(table.limitSource)&&text(table.asOf)&&Number.isSafeInteger(table.totalRows)&&
          Number.isSafeInteger(table.maxRowsPerGroup)&&groups.every(g=>Number.isSafeInteger(g?.rows))&&['listed','none-in-scope'].includes(table.hotKeyAssessment),
        signature:{scope:tableBook.scopeSource,tenantGroups,placement,dataset:{...table,groups,hotKeys:ordered(list(table.hotKeys))}}});
    }
    const metroRows=new Map();
    const bindings=index(list(checked.scenarioReport?.metroBindings).map(v=>({...v,id:v.linkId})));
    const groupRules=index(checked.membershipReport?.groups);
    for(const row of list(metroBook?.items)){
      if(!text(row?.linkId))continue;
      const id=row.linkId,binding=bindings.get(id)?.binding??null,group=groupRules.get(binding?.groupId);
      const peers=binding?[binding.sourceInstanceId,binding.targetInstanceId]:[];
      const footprint=peers.map(id=>{
        const host=components.get(id)?.hostId;
        return [physical(host),inventories.get(host)??null,hostDemands.get(host)??null,instanceDemands.get(id)??null,
          ordered(hostMembers.get(host)||[])];
      });
      const targets=row.target??null;
      const usedInterfaces=binding?[binding.sourceInterfaceId,binding.targetInterfaceId].map(id=>interfaces.get(id)??null):[];
      const scopeKnown=!!binding&&!!group?.declarationsMatched&&!!roster(binding.groupId)&&footprint.every(v=>v[0]&&v[1])&&usedInterfaces.every(Boolean);
      metroRows.set(id,{label:id,status:checked.scenarioReport?.metro.find(v=>v.linkId===id)?.status,
        known:!metroRows.has(id)&&scopeKnown&&text(metroBook.scopeSource)&&obj(targets)&&
          [95,99,99.9].includes(targets.percentile)&&typeof targets.maxRttMs==='number'&&
          targets.maxRttMs>0&&Number.isSafeInteger(targets.minimumSuccessfulSamples)&&
          Number.isSafeInteger(targets.maxTimeoutPermille)&&text(targets.load)&&text(targets.source),
        signature:{scope:metroBook.scopeSource,binding,targets,footprint,usedInterfaces,
          placement:roster(binding?.groupId),
          rules:group?{rules:group.rules,members:ordered(list(group.members)),arbiters:ordered(list(group.arbiters))}:null}});
    }
    // A known route without a declaration remains unobserved.
    for(const [id,v]of bindings)if(!metroRows.has(id)&&v.binding)metroRows.set(id,{label:id,known:false,signature:null});
    return {tableRows,metroRows,physical};
  }

  function comparisonRows(before,after,scope,baseline,candidate){
    const rows=[];
    const add=(id,label,status,detail)=>rows.push({id,label,status,detail});
    for(const id of [...new Set([...before.keys(),...after.keys()])].sort()){
      const a=before.get(id),b=after.get(id),label=b?.label??a.label;
      if(!scope){add(id,label,STATUS.unknown,'设计、环境、产品、构建或规划入口缺失或不一致。');continue;}
      if(!a){add(id,label,STATUS.added,'基线中没有同一对象的材料，请采集目标证据。');continue;}
      if(!b){add(id,label,STATUS.removed,'候选材料未列此对象；若仍在实施范围，须补齐后重核。');continue;}
      const left=a.signature,right=b.signature;
      if(left?.tenantGroups?.length&&right?.tenantGroups?.length&&!equal(left.tenantGroups,right.tenantGroups)){
        add(id,label,STATUS.changed,'租户的 DN Group 集合发生变化，请按候选重新映射这张表。');continue;
      }
      if(left?.binding&&right?.binding&&!equal(left.binding,right.binding)){
        add(id,label,STATUS.changed,'连接端点、往返路径或确认规则发生变化，请重新采样。');continue;
      }
      if(!a.known||!b.known){add(id,label,STATUS.unknown,'缺少当前对象、物理身份、映射、路径、规则或门槛，不能推定未变。');continue;}
      const labels={scope:'声明范围',tenantGroups:'租户分片',placement:'分片成员或落位',dataset:'表数据、路由或门槛',
        binding:'连接端点、往返路径或确认',targets:'RTT 工况或门槛',footprint:'端点主机资源或共宿',
        usedInterfaces:'接口配置',rules:'复制成员或规则'};
      const changed=Object.keys(left).filter(k=>!equal(left[k],right[k]));
      if(changed.length){add(id,label,STATUS.changed,changed.map(k=>labels[k]).join('、')+'发生变化，请更新本对象证据。');continue;}
      if(a.status!==READY||baseline.errorCount||candidate.errorCount){
        add(id,label,STATUS.unknown,'基线证据不足、过期或存在门禁阻断，请处理后重新对照。');continue;
      }
      add(id,label,STATUS.reference,'当前声明条件相同，基线原件可供独立复核。复核后才能关联新设计修订。');
    }
    return rows;
  }

  function evaluate(baselineFile,candidateFile,now=new Date().toISOString()){
    const report={schema:SCHEMA,checkedAt:now,status:'待核对',issues:[],scopeMatched:false,baseline:null,candidate:null,inventory:null,tables:[],metro:[],
      readOnly:true,canReuseAutomatically:false,canDeploy:false,productionApproved:false,
      limitation:'仅比较冻结资料。规划编号不是现网资产身份。复核参考不会应用参数、回写证据或批准生产。'};
    if(!baselineFile||!candidateFile){report.issues.push('请分别选择现网基线与扩容候选的门禁检查记录。');return report;}
    let files,reviews;
    try{
      files=[freeze(baselineFile),freeze(candidateFile)];
      reviews=files.map(f=>production.evaluate(f.material,f.context,now));
    }catch(error){report.status='输入错误';report.issues.push(error.message||'无法重新核对冻结输入。');return report;}
    const [b,c]=files,[br,cr]=reviews;
    const identify=(file,replay)=>{
      const d=file.material?.design;
      const id=v=>text(v)?v:null;
      return {entry:file.context.entry,designId:id(d?.id),revision:id(d?.revision),environmentId:id(d?.environmentId),
        productId:id(d?.productId),targetVersion:id(d?.targetVersion),gateStatus:replay.status};
    };
    report.baseline=identify(b,br);
    report.candidate=identify(c,cr);
    const fields=['id','environmentId','productId','targetVersion'];
    const designMatches=b.context.entry===c.context.entry&&fields.every(k=>text(b.material?.design?.[k])&&b.material.design[k]===c.material?.design?.[k])&&
      text(b.material?.design?.revision)&&text(c.material?.design?.revision);
    report.scopeMatched=designMatches;
    if(!designMatches)report.issues.push('两份记录的设计ID、环境、产品构建或入口未对齐。数量仅供各自参考，禁止复用结论。');
    let bp,cp;
    try{bp=project(b,br);cp=project(c,cr);}
    catch(error){report.status='输入错误';report.issues.push('资料中的对象范围无法规范化，请重新导出冻结记录。');return report;}
    const delta=(a,b)=>({before:a.length,after:b.length,net:designMatches?b.length-a.length:null});
    const groupIds=f=>f.context.replicaGroups.filter(v=>v.type==='DN').map(v=>v.id);
    const componentIds=f=>f.context.components.map(v=>v.id);
    const oldHosts=new Set(b.context.hostIds),newHosts=new Set(c.context.hostIds);
    const flips=[...oldHosts].filter(id=>newHosts.has(id)&&bp.physical(id)&&cp.physical(id)&&!equal(bp.physical(id),cp.physical(id)));
    report.inventory={hosts:delta(b.context.hostIds,c.context.hostIds),components:delta(componentIds(b),componentIds(c)),
      dnGroups:delta(groupIds(b),groupIds(c)),addedHostLabels:designMatches?[...newHosts].filter(id=>!oldHosts.has(id)):[],
      removedHostLabels:designMatches?[...oldHosts].filter(id=>!newHosts.has(id)):[],changedHostDeclarations:designMatches?flips:[]};
    report.tables=comparisonRows(bp.tableRows,cp.tableRows,designMatches,br,cr);
    report.metro=comparisonRows(bp.metroRows,cp.metroRows,designMatches,br,cr);
    if(!report.tables.length&&!report.metro.length)report.issues.push('两份材料未列可对照的表级或同城 RTT 专项，先补范围与证据。');
    report.status=designMatches?'已对照，待独立复核':'范围待核对';
    return report;
  }

  const api={SCHEMA,GATE,FILE_LIMIT,evaluate};
  root.GoldenDBExpansionEvidence=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
