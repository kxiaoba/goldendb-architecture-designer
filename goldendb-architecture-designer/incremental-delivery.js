/* Versioned, read-only expansion review package. No live identity, approval or deployment. */
(function(root){
  'use strict';
  const node=typeof module==='object'&&module.exports;
  if(node&&!root.GoldenDBIncremental){require('./expansion-baseline.js');require('./incremental-constraints.js');}
  const strict=root.GoldenDBStrictJsonSource||(node?require('./strict-json-source.js'):null);
  const placement=root.GoldenDBIncrementalPlacement||(node?require('./incremental-placement.js'):null);
  const {canonical}=root.GoldenDBProductionContract||(node?require('./production-contract.js'):null);
  const {hashBytes}=root.GoldenDBDrspEvidenceFiles||(node?require('./drsp-evidence-files.js'):null);
  const SCHEMA='goldendb-incremental-delivery-v1';
  const REPLAY_REVISION='RD-14h';
  const replayed=new WeakSet();
  const DRAFT='不可采购草稿';
  const LIMITS={original:2*1024*1024,packet:8*1024*1024};
  const profiles={original:{bytes:LIMITS.original,nodes:220000},packet:{bytes:LIMITS.packet,nodes:600000}};
  const kinds=['sites','pools','hosts','tenants','groups','instances'];
  const compare=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
  const byId=values=>new Map(values.map(v=>[v.id,v]));
  const encode=v=>new TextEncoder().encode(v);
  function remember(packet){
    function freeze(value){
      if(value&&typeof value==='object'){
        for(const child of Object.values(value))freeze(child);
        Object.freeze(value);
      }
    }
    freeze(packet);
    replayed.add(packet);
    return packet;
  }

  function fail(code,message){
    const error=new Error(message);error.code=code;throw error;
  }
  function parse(bytes,kind){
    if(!(bytes instanceof Uint8Array)||!bytes.byteLength)fail('file','请选择完整 JSON 原件。');
    const {data}=strict.parse(bytes,profiles[kind]);
    // Reject a numeric edit that would otherwise disappear during JSON.parse.
    const stack=[data];
    while(stack.length){
      const item=stack.pop();
      if(strict.isNumber(item)){
        const v=Number(item.raw),serialized=JSON.stringify(v);
        if(!Number.isFinite(v)||item.raw!==serialized&&strict.decimal(item.raw)!==strict.decimal(serialized))
          fail('number','JSON 有数值无法精确保留，请使用原始导出文件或修正数字精度。');
      }else if(item&&typeof item==='object'){
        for(const value of Object.values(item))stack.push(value);
      }
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  }

  function difference(source,candidate){
    const baseline=source.baseline;
    const before=byId(baseline.instances),draft=byId(source.candidate.instances),hosts=byId(candidate.hosts);
    const instances=candidate.instances.slice().sort(compare).map(i=>{
      const h=hosts.get(i.hostId),old=before.get(i.id),proposed=draft.get(i.id);
      return {id:i.id,component:i.component,tenantId:i.tenantId,groupId:i.groupId,role:i.role,
        disposition:old?'locked':proposed.hostId===null?'new-trial':'new-preassigned',
        beforeHostId:old?.hostId??null,providedHostId:old?null:proposed.hostId,afterHostId:i.hostId,
        siteId:h.siteId,poolId:h.poolId};
    });
    const counts=Object.fromEntries(kinds.map(k=>[k,{before:baseline[k].length,after:candidate[k].length,added:source.additions[k].length}]));
    const additions=Object.fromEntries(kinds.map(k=>[k,source.additions[k].slice().sort()]));
    const oldTenants=byId(baseline.tenants),newMembers=new Set(additions.tenants);
    const renamedTenants=candidate.tenants.filter(t=>oldTenants.has(t.id)&&oldTenants.get(t.id).name!==t.name).sort(compare)
      .map(t=>({id:t.id,before:oldTenants.get(t.id).name,after:t.name}));
    const oldGroups=byId(baseline.groups);
    const reusedGtm=candidate.groups.filter(g=>g.component==='GTM'&&oldGroups.has(g.id)&&g.tenantIds.some(t=>newMembers.has(t))).sort(compare)
      .map(g=>({id:g.id,existingTenants:oldGroups.get(g.id).tenantIds.slice().sort(),
        addedTenants:g.tenantIds.filter(t=>newMembers.has(t)).sort()}));
    const roles=Object.fromEntries(['CN','DN','GTM','MGMT','OPS_CN'].map(k=>{
      const rows=instances.filter(x=>x.component===k);
      const locked=rows.filter(x=>x.disposition==='locked').length;
      const preassigned=rows.filter(x=>x.disposition==='new-preassigned').length;
      return [k,{locked,preassigned,trial:rows.length-locked-preassigned}];
    }));
    return {counts,addedIds:additions,roles,instances,renamedTenants,reusedGtm};
  }

  function changeControl(diff){
    const items=[
      ['window','变更窗口','变更经理','明确审批编号、窗口起止与时区、最晚回退决策时间、已演练回退耗时和数据停写要求。'],
      ['assets','版本及资产','DBA／基础设施','核对准确构建、许可、CMDB、机柜与电源边界、访问策略及发现的漂移。'],
      ['capacity','容量与故障','性能／运维','用当前业务负载复核主机和共享资源、站点故障接管及压测余量。'],
      ['newGroups','副本、链路与数据','DBA／网络','确认新组实际成员、写确认、复制追平、表热点和链路 RTT，取得备份恢复及对账演练记录。'],
      ['routing','流量与首次写入','应用／DBA','确认新旧路由和写入口隔离，记录首次目标业务写入（含任务与消息消费）、一致性和外部副作用验证。'],
      ['rehearsal','回退与观察','变更经理／业务负责人','演练停止导流、恢复入口或前向修复，明确数据对账、失败升级、业务签字和观察期限。']
    ];
    for(const g of diff.reusedGtm)items.push(['shared-gtm:'+g.id,'共享 GTM '+g.id+' 新增负载','DBA／性能','以新旧租户并发联合压测，核对正常与故障窗口容量及事务性能。']);
    return {readiness:'待变更审批与演练',items:items.map(([id,title,ownerRole,acceptance])=>({id,title,ownerRole,acceptance,status:'待提交独立证据'})),
      window:{changeId:null,approvedStart:null,approvedEnd:null,rollbackDecisionBy:null,rehearsedRollbackMinutes:null,approvalRef:null},
      rollback:[
        {id:'unknown',when:'首次目标业务写入未能确认',action:'停止新增租户导流和写入，保全日志、任务、位点与审计，由应用和 DBA 查明写入边界。在边界确认前暂停切回。'},
        {id:'before-first-write',when:'已确认本次变更没有目标业务写入，且没有外部业务副作用',action:'按已审批且已演练的流程停止新增租户接入，恢复原路由和配置并逐项核对既有租户及共享 GTM。只处理本次新增对象与批准范围。'},
        {id:'after-first-write',when:'已发生目标业务写入或外部业务副作用',action:'隔离写流并保全增量和位点。仅按已演练并获审批的反向同步、受控恢复或前向修复路径处理，核对数据、幂等与外部副作用后再决定流量去向。'}
      ]};
  }

  function utcInstant(value){
    const match=/^(\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?)(Z|([+-])(\d\d):(\d\d))$/.exec(value);
    if(!match)return NaN;
    const at=Date.parse(value);
    if(!Number.isFinite(at))return NaN;
    const offset=match[2]==='Z'?0:(match[3]==='-'?-1:1)*(Number(match[4])*60+Number(match[5]));
    const local=new Date(at+offset*60000).toISOString().slice(0,19);
    const source=match[1].length===16?match[1]+':00':match[1];
    return local===source?at:NaN;
  }

  function assessWindow(fields){
    const {approvedStart,approvedEnd,rollbackDecisionBy,rehearsedRollbackMinutes}=fields;
    const answer=(status,detail,availableMinutes=null)=>({status,detail,availableMinutes,canDeploy:false});
    if(!approvedStart||!approvedEnd||!rollbackDecisionBy||rehearsedRollbackMinutes==null)
      return answer('pending','请填写窗口起止、最晚回退决策时间、已演练的回退耗时。');
    const [start,end,decision]=[approvedStart,approvedEnd,rollbackDecisionBy].map(utcInstant);
    if(![start,end,decision].every(Number.isFinite)||!Number.isSafeInteger(rehearsedRollbackMinutes)||rehearsedRollbackMinutes<=0)
      return answer('invalid','时间须为有效的 ISO 8601 时间并带时区，演练耗时须为正整数分钟。');
    if(start>=end||decision<start||decision>=end)
      return answer('invalid','最晚回退决策须在窗口内，且早于窗口结束。');
    const minutes=(end-decision)/60000;
    if(rehearsedRollbackMinutes>minutes)
      return answer('insufficient','决策后可用时间少于已演练回退耗时。请前移决策或调整窗口。',minutes);
    return answer('time-fit','窗口的时长足够容纳已填演练耗时。仍须核对审批、演练原件和实施缓冲。',minutes);
  }

  async function materialize(source,original,provided){
    if(source?.schema!=='goldendb-incremental-constraints-v1')fail('schema','请选择原始新增租户约束文件。');
    const trial=placement.solve(source);
    if(trial.status!=='declared-feasible')fail('trial','原约束无法复算出完整试排。'+trial.detail);
    if(provided!==undefined&&canonical(provided)!==canonical(trial))
      fail('trial-drift','当前试排与原文件复算不一致，请重新导入并试排。');
    const candidate=trial.candidate,diff=difference(source,candidate);
    return {schema:SCHEMA,exportStatus:DRAFT,operation:'add-tenants',replayRevision:REPLAY_REVISION,readOnly:true,authenticated:false,
      productionStatus:'未评估',canDeploy:false,original,
      candidateSha256:await hashBytes(encode(canonical(candidate))),candidate,
      difference:diff,changeControl:changeControl(diff),
      limitation:'摘要核对与复算只覆盖本地文件。现场身份、项目批准、生产变更与回退执行须由独立流程确认。'};
  }
  async function create(originalBytes,trial){
    const source=parse(originalBytes,'original');
    const original={algorithm:'SHA-256',bytes:originalBytes.byteLength,sha256:await hashBytes(originalBytes)};
    const packet=await materialize(source,original,trial);
    if(encode(JSON.stringify(packet)).byteLength>LIMITS.packet)fail('budget','评审包超出 8 MiB 工具限额。');
    return remember(packet);
  }

  async function verify(originalBytes,packetBytes){
    try{
      const packet=parse(packetBytes,'packet');
      if(packet?.schema===placement.SCHEMA)fail('legacy','这是试排诊断草稿。请用原约束重新试排并下载带摘要的扩容评审包。');
      if(packet?.schema!==SCHEMA||packet.exportStatus!==DRAFT)fail('schema','请选择本工具导出的扩容评审包。');
      if(packet.replayRevision!==REPLAY_REVISION)fail('replay-version','试排规则版本不同，请使用与评审包同版的工具归档。');
      const source=parse(originalBytes,'original');
      const original={algorithm:'SHA-256',bytes:originalBytes.byteLength,sha256:await hashBytes(originalBytes)};
      if(packet.original?.algorithm!==original.algorithm||packet.original.bytes!==original.bytes||packet.original.sha256!==original.sha256)
        fail('original-mismatch','原约束文件字节不匹配，请选择当时的原文件。改名可以保留摘要，重新保存可能改变摘要。');
      const checked=await materialize(source,original);
      if(canonical(packet)!==canonical(checked))
        fail('packet-mismatch','候选快照、差异或评审字段与复算不一致，请重新导出。');
      return {valid:true,code:'matched',detail:'原件摘要和候选复算一致，现场变更条件仍待审批与演练。',packet:remember(checked),canDeploy:false};
    }catch(error){
      return {valid:false,code:error.code??'verification',detail:error.message,packet:null,canDeploy:false};
    }
  }

  const api={SCHEMA,LIMITS,create,verify,assessWindow,isReplayed:packet=>replayed.has(packet)};
  root.GoldenDBIncrementalDelivery=api;
  if(node)module.exports=api;
})(globalThis);
