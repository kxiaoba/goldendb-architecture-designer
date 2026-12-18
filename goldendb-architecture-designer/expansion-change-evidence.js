/* Candidate-bound evidence intake. Hashes and declarations cannot approve a live change. */
(function(root){
  'use strict';
  const node=typeof module==='object'&&module.exports;
  const delivery=root.GoldenDBIncrementalDelivery||(node?require('./incremental-delivery.js'):null);
  const strict=root.GoldenDBStrictJsonSource||(node?require('./strict-json-source.js'):null);
  const {instant}=root.GoldenDBEvidenceMetadata||(node?require('./evidence-metadata.js'):null);
  const {hashBytes}=root.GoldenDBDrspEvidenceFiles||(node?require('./drsp-evidence-files.js'):null);
  const SCHEMA='goldendb-expansion-change-evidence-v1',REPORT='goldendb-expansion-change-evidence-review-v1';
  const LIMITS=Object.freeze({manifest:2*1024*1024,original:32*1024*1024,total:128*1024*1024,files:40});
  const DRAFT='不可采购草稿';
  const matchedReviews=new WeakMap();
  const id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(x);
  const text=x=>typeof x==='string'&&x.length>0&&x.length<=2048&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
  const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
  const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const exact=(x,keys)=>obj(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
  const uniq=a=>[...new Set(a)].sort();
  const sameIds=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every(id)&&a.slice().sort().every((x,n)=>x===b[n]);
  const rowKeys=['id','binding','scope','source','owner','collectedAt','validUntil','sha256','result','details'];
  const bindKeys=['originalSha256','candidateSha256','targetVersion','environmentId','changeId'];
  const scopeKeys=['tenantIds','groupIds','instanceIds'];
  const drillKeys=['runId','rehearsalEnvironmentId','startedAt','decisionAt','completedAt','firstTargetEffectAt','effectState','resolution','reconciledAt','procedureRef'];
  const windowKeys=['state','approvedAt','startsAt','endsAt','rollbackDecisionBy'];
  const blank=keys=>Object.fromEntries(keys.map(k=>[k,null]));
  const binding=(packet,environmentId,changeId=null)=>({originalSha256:packet.original.sha256,
    candidateSha256:packet.candidateSha256,targetVersion:packet.candidate.source.databaseVersion,environmentId,changeId});
  const scope=(tenantIds,groupIds,instances)=>({tenantIds:uniq(tenantIds),groupIds:uniq(groupIds),instanceIds:uniq(instances.map(i=>i.id))});

  function mandatory(packet){
    const d=packet.difference;
    const groups=new Map(packet.candidate.groups.map(g=>[g.id,g]));
    const reused=new Set(d.reusedGtm.map(g=>g.id)),addedGroups=new Set(d.addedIds.groups);
    const changed=d.instances.filter(i=>i.disposition!=='locked'||reused.has(i.groupId));
    const common=scope([...d.addedIds.tenants,...d.reusedGtm.flatMap(g=>g.existingTenants)], [...addedGroups,...reused],changed);
    const dnGroups=[...addedGroups].filter(k=>groups.get(k).component==='DN').sort();
    const byGroups=ids=>{
      const keys=new Set(ids);
      return scope(ids.flatMap(k=>groups.get(k).tenantIds),ids,d.instances.filter(i=>keys.has(i.groupId)));
    };
    const siteMap=new Map(dnGroups.map(k=>[k,new Set()]));
    for(const i of changed)siteMap.get(i.groupId)?.add(i.siteId);
    const multisite=dnGroups.filter(k=>siteMap.get(k).size>1);
    const items=[
      ['change-order','正式变更单',common,blank(windowKeys)],
      ['rollback-before','首笔写入前回退演练',common,{...blank(drillKeys),effectState:'confirmed-none',resolution:'restore-routing'}],
      ['rollback-after','首笔写入后处理演练',common,{...blank(drillKeys),effectState:'effect-observed'}],
      ['capacity-fault','容量与故障接管材料',common,null]
    ];
    if(dnGroups.length)items.push(['r8-tables','R8 表级行数与热点',byGroups(dnGroups),null]);
    if(multisite.length)items.push(['r9-network','R9 跨站点组的同城判定与 RTT',byGroups(multisite),
      {groups:multisite.map(groupId=>({groupId,classification:null}))}]);
    if(reused.size)items.push(['shared-gtm','既有 GTM 联合负载',byGroups([...reused]),null]);
    return items;
  }

  function template(packet,environmentId){
    if(!delivery.isReplayed(packet)||!id(environmentId))throw Error('先复算评审包，再填写项目登记的目标环境 ID。');
    const bind=binding(packet,environmentId);
    return {schema:SCHEMA,binding:bind,entries:mandatory(packet).map(([id,,scope,details])=>({
      id,binding:{...bind},scope,source:null,owner:null,collectedAt:null,validUntil:null,sha256:null,result:'unknown',details
    }))};
  }

  function inspectDetails(row,expected,time,errors,unknowns){
    const {details}=row;
    const missing=details===null||obj(details)&&Object.values(details).some(v=>v===null);
    const exactDetails=keys=>{
      if(details===null){unknowns.push('补齐本项结构化记录。');return false;}
      if(!exact(details,keys)){errors.push('本项字段与模板不一致。');return false;}
      return true;
    };
    if(row.id==='change-order'){
      if(!exactDetails(windowKeys))return null;
      const {state,approvedAt,startsAt,endsAt,rollbackDecisionBy}=details;
      if(state==='rejected'){errors.push('变更单声明已拒绝。');return null;}
      if(state!==null&&!['approved','pending'].includes(state)){errors.push('变更单状态非法。');return null;}
      if(state!=='approved'||missing){unknowns.push('补齐变更批准状态与 UTC 时间窗口。');return null;}
      const [approved,start,end,decision]=[approvedAt,startsAt,endsAt,rollbackDecisionBy].map(instant);
      if(![approved,start,end,decision].every(Number.isFinite)||approved>=start||approved>time||approved>instant(row.collectedAt)||
          decision<start||decision>=end||time>=decision){
        errors.push('批准、采集、窗口起止或回退截止时间不符，或已到最晚回退决策时间。');return null;
      }
      return {start,end,decision};
    }
    if(row.id==='rollback-before'||row.id==='rollback-after'){
      if(!exactDetails(drillKeys))return null;
      const before=row.id==='rollback-before';
      if(!before&&details.effectState!=='effect-observed'||before&&details.effectState!=='confirmed-none'){
        errors.push('演练的首次目标写入或外部副作用分界不符合本项。');return null;
      }
      if(before&&(details.firstTargetEffectAt!==null||details.reconciledAt!==null||details.resolution!=='restore-routing')){
        errors.push('写入前分支须明确无目标写入及外部副作用，并按恢复原路由演练。');return null;
      }
      const common=['runId','rehearsalEnvironmentId','startedAt','decisionAt','completedAt','procedureRef'];
      if(common.some(k=>details[k]===null)||!before&&['firstTargetEffectAt','reconciledAt','resolution'].some(k=>details[k]===null)){
        unknowns.push('补齐同次演练记录、写入边界及复核检查点。');return null;
      }
      const [start,decision,end]=[details.startedAt,details.decisionAt,details.completedAt].map(instant);
      if(!id(details.runId)||!id(details.rehearsalEnvironmentId)||!text(details.procedureRef)||
          ![start,decision,end].every(Number.isFinite)||start>decision||decision>=end||end>time||end>instant(row.collectedAt)){
        errors.push('演练标识、执行窗口或采集时间无效。');return null;
      }
      if(!before){
        const first=instant(details.firstTargetEffectAt),reconciled=instant(details.reconciledAt);
        if(!Number.isFinite(first)||!Number.isFinite(reconciled)||first<start||first>=decision||reconciled<=decision||reconciled>end||
            !['reverse-sync','controlled-restore','fix-forward'].includes(details.resolution)){
          errors.push('须先观察目标写入或外部副作用，再执行已选处置路径和对账。');return null;
        }
      }
      return {runId:details.runId,minutes:Math.ceil((end-decision)/60000)};
    }
    if(row.id==='r9-network'){
      if(!exactDetails(['groups']))return null;
      const entries=details.groups;
      if(!Array.isArray(entries)||entries.some(x=>!exact(x,['groupId','classification']))||
          !sameIds(entries.map(x=>x.groupId),expected[2].groupIds)){
        errors.push('R9 须逐组覆盖全部本次跨站点 DN Group。');return null;
      }
      if(entries.some(x=>x.classification===null))unknowns.push('逐组标明存在同城跨站点链路，或凭拓扑证据确认无同城链路。');
      if(entries.some(x=>x.classification!==null&&!['same-city','no-same-city'].includes(x.classification)))errors.push('R9 同城判定值不支持。');
      return null;
    }
    if(details!==null)errors.push('该证据项使用原件目录，无附加结构化字段。');
    return null;
  }

  async function digestFiles(files){
    if(!Array.isArray(files)||files.length>LIMITS.files)throw Error('原件最多选择 40 个。');
    let total=0;
    const entries=files.map(file=>{
      const isBytes=file instanceof Uint8Array;
      const size=isBytes?file.byteLength:file?.size;
      if(!Number.isSafeInteger(size)||size<=0||size>LIMITS.original||!isBytes&&typeof file?.arrayBuffer!=='function')
        throw Error('每份原件须为非空文件，且不超过 32 MiB。');
      total+=size;
      return {size,read:isBytes?()=>file:async()=>new Uint8Array(await file.arrayBuffer())};
    });
    if(total>LIMITS.total)throw Error('本次原件合计超过 128 MiB。');
    const hashes=new Set();
    for(const {size,read}of entries){
      const data=await read();
      if(data.byteLength!==size)throw Error('原件读取结果与声明长度不一致，请重选文件。');
      hashes.add(await hashBytes(data));
    }
    return hashes;
  }

  async function evaluate(packet,environmentId,bytes,files=[],now=new Date().toISOString()){
    const report={schema:REPORT,exportStatus:DRAFT,checkedAt:now,productionStatus:'未评估',canDeploy:false,authenticated:false,
      readOnly:true,binding:null,status:'待核对',rows:[],issues:[],window:null,originals:{selected:0,matched:0},
      limitation:'仅核对当前候选、范围、时效、声明事件和原件字节。原文语义、审批人身份、实际选主、容量、接管和回切须独立确认。'};
    const stop=message=>{report.status='阻断';report.issues.push(message);return report;};
    const time=instant(now);
    if(!delivery.isReplayed(packet)||!id(environmentId)||!Number.isFinite(time))return stop('先复算评审包，填写登记的目标环境 ID，并使用有效的检查时间。');
    if(bytes==null)return report;
    let manifest;
    try{
      if(!(bytes instanceof Uint8Array))throw Error('请选择 JSON 材料清单。');
      strict.parse(bytes,{bytes:LIMITS.manifest,nodes:120000});
      manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    }catch(error){return stop(error.message);}
    if(!exact(manifest,['schema','binding','entries'])||manifest.schema!==SCHEMA||!exact(manifest.binding,bindKeys)||!Array.isArray(manifest.entries))
      return stop('请选择按当前评审包生成的证据清单 JSON。');
    const expected=binding(packet,environmentId,manifest.binding.changeId);
    if(bindKeys.some(k=>manifest.binding[k]!==expected[k]))return stop('原约束摘要、候选摘要、构建号或登记环境不一致。');
    if(expected.changeId===null){report.issues.push('补齐正式变更编号及各证据项绑定。');return report;}
    if(!id(expected.changeId))return stop('正式变更编号非法。');
    report.binding=expected;
    const required=mandatory(packet);
    if(!sameIds(manifest.entries.map(r=>r?.id),required.map(([k])=>k).sort()))return stop('证据项缺失、重复或超出当前候选范围，请重新下载模板。');
    let hashes;
    try{hashes=await digestFiles(files);}
    catch(error){return stop(error.message);}
    report.originals.selected=files.length;
    const lookup=new Map(manifest.entries.map(r=>[r.id,r])),parsed=new Map(),digestCounts=new Map();
    for(const item of required){
      const [id,label,expectedScope]=item,record=lookup.get(id),errors=[],unknowns=[];
      const row={id,label,scope:expectedScope,status:'待补材料',errors,unknowns,originalMatched:false,reference:null};
      report.rows.push(row);
      if(!exact(record,rowKeys)||!exact(record.binding,bindKeys)||!exact(record.scope,scopeKeys)){
        errors.push('条目字段或范围结构与模板不一致。');continue;
      }
      row.reference={source:text(record.source)?record.source:null,owner:text(record.owner)?record.owner:null,
        collectedAt:Number.isFinite(instant(record.collectedAt))?record.collectedAt:null,
        validUntil:Number.isFinite(instant(record.validUntil))?record.validUntil:null,sha256:hex(record.sha256)?record.sha256:null};
      if(bindKeys.some(k=>record.binding[k]!==expected[k]))errors.push('该条目属于其他原件、候选、构建、环境或变更编号。');
      if(scopeKeys.some(k=>!sameIds(record.scope[k],expectedScope[k])))errors.push('该条目的租户、组或实例未精确覆盖当前范围。');
      if(![record.source,record.owner].every(text))unknowns.push('补齐来源和证据负责人。');
      if(record.result==='fail')errors.push('存在失败或未通过的证据。');
      else if(record.result==='unknown')unknowns.push('本项结果仍待声明。');
      else if(record.result!=='pass')errors.push('证据结果枚举非法。');
      if(record.collectedAt===null||record.validUntil===null)unknowns.push('补齐 UTC 采集时间和有效期。');
      else{
        const start=instant(record.collectedAt),end=instant(record.validUntil);
        if(!Number.isFinite(start)||!Number.isFinite(end)||start>time||end<=time||end<=start)
          errors.push('证据时间非法、采集时间在未来或证据已过期。');
      }
      const detail=inspectDetails(record,item,time,errors,unknowns);
      if(detail&&!errors.length)parsed.set(id,detail);
      if(record.sha256===null)unknowns.push('补齐原件 SHA-256。');
      else if(!hex(record.sha256))errors.push('原件 SHA-256 须为小写 64 位十六进制。');
      else if(!hashes.has(record.sha256))unknowns.push('尚未选择与摘要一致的原件。');
      else{
        row.originalMatched=true;
        digestCounts.set(record.sha256,(digestCounts.get(record.sha256)??0)+1);
      }
    }
    const w=parsed.get('change-order'),before=parsed.get('rollback-before'),after=parsed.get('rollback-after');
    if(w){
      for(const row of report.rows){
        const until=instant(lookup.get(row.id).validUntil);
        if(Number.isFinite(until)&&until<=w.end)row.errors.push('材料有效期须覆盖完整批准窗口，并晚于窗口结束。');
      }
      if(before&&after){
        const available=(w.end-w.decision)/60000,required=Math.max(before.minutes,after.minutes);
        report.window={availableMinutes:available,requiredMinutes:required,startUtc:new Date(w.start).toISOString(),
          cutoffUtc:new Date(w.decision).toISOString(),endUtc:new Date(w.end).toISOString()};
        if(available<required)report.rows.find(r=>r.id==='change-order').errors.push('最晚决策后可用时间短于其中一条实际演练路径。');
        if(before.runId===after.runId)report.rows.find(r=>r.id==='rollback-after').errors.push('写入前与写入后须分别提供独立演练记录 ID。');
      }
    }
    report.originals.matched=report.rows.filter(row=>row.originalMatched).length;
    if([...digestCounts.values()].some(n=>n>1))report.issues.push('多项引用同一原件。请独立核对原文对各项的覆盖。');
    for(const row of report.rows)row.status=row.errors.length?'阻断':row.unknowns.length?'待补材料':'匹配，待独立核验';
    report.status=report.rows.some(r=>r.errors.length)?'阻断':report.rows.some(r=>r.unknowns.length)?'待补材料':'资料匹配，待独立核验';
    if(report.status==='资料匹配，待独立核验'&&report.window){
      const validBefore=Math.min(instant(report.window.cutoffUtc),...report.rows.map(r=>instant(r.reference.validUntil)));
      matchedReviews.set(report,{packet,report:structuredClone(report),checkedAt:time,validBefore});
    }
    return report;
  }

  function currentMatch(packet,report,now=new Date().toISOString()){
    const known=matchedReviews.get(report),at=instant(now);
    return known&&known.packet===packet&&known.checkedAt<=at&&at<known.validBefore?structuredClone(known.report):null;
  }

  const api={SCHEMA,LIMITS,template,evaluate,currentMatch};
  root.GoldenDBExpansionChangeEvidence=api;
  if(node)module.exports=api;
})(globalThis);
