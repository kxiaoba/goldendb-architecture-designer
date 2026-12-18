/* Backup restore and replacement rehearsal checks for Lite V7 planning declarations. */
(function(root){
'use strict';
const {instant}=root.GoldenDBEvidenceMetadata||(typeof module==='object'&&module.exports?require('./evidence-metadata.js'):null);
const text=v=>typeof v==='string'&&v.length>0&&v.length<=240&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
const record=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
const count=v=>Number.isSafeInteger(v)&&v>=0;
const ordered=values=>values.every((v,i)=>Number.isFinite(v)&&(i===0||v>=values[i-1]));
const blank=keys=>Object.fromEntries(keys.map(k=>[k,null]));

const restoreKeys=['sourceRef','backupId','restoreTargetRef','method','archiveRef','incidentAt','recoveryPointAt',
  'restoreStartedAt','dataVerifiedAt','businessWriteVerifiedAt','expectedChecks','completedChecks','mismatchCount'];
function restoreTemplate(){return blank(restoreKeys);}
function restore(input,targets){
  const issues=[];
  if(!record(input,restoreKeys))return {issues:['缺少备份恢复演练，按新版模板填写 restore。'],summary:null};
  if(![input.sourceRef,input.backupId,input.restoreTargetRef].every(text)){
    issues.push('填写同次演练的恢复证据、备份编号和隔离恢复目标记录。');
  }
  if(!['full','pitr'].includes(input.method))issues.push('恢复方式仅接受 full（全备恢复）或 pitr（按时间点恢复）。');
  else if(input.method==='pitr'&&!text(input.archiveRef))issues.push('按时间点恢复须引用连续归档日志链和覆盖验证记录。');

  const times=[input.recoveryPointAt,input.incidentAt,input.restoreStartedAt,input.dataVerifiedAt,input.businessWriteVerifiedAt].map(instant);
  if(!ordered(times))issues.push('时序须为恢复点、故障、开始恢复、数据核对、首笔业务写入，填写同一时钟的 UTC 时间。');
  if(!count(input.expectedChecks)||input.expectedChecks<1||input.completedChecks!==input.expectedChecks||input.mismatchCount!==0){
    issues.push('恢复数据验收须覆盖全部预定检查，且差异数为 0。');
  }
  if(!ordered(times))return {issues,summary:null};
  const [point,incident,,,write]=times;
  const rpoSeconds=(incident-point)/1000,rtoSeconds=(write-incident)/1000;
  if(rpoSeconds>targets.rpoSeconds||rtoSeconds>targets.rtoSeconds){
    issues.push('恢复演练复算 RPO '+rpoSeconds+' 秒、RTO '+rtoSeconds+' 秒，超出备份恢复目标。');
  }
  return {issues,summary:{method:input.method,rpoSeconds,rtoSeconds,completedChecks:input.completedChecks}};
}

const windowKeys=['approvalRef','startsAt','decisionBy','endsAt'];
const commonKeys=['runId','sourceRef','coveredInstances','window','decisionAt','businessWriteVerifiedAt'];
const beforeKeys=[...commonKeys,'targetWriteState','externalEffectsState'];
const afterKeys=[...commonKeys,'firstTargetEffectAt','targetWriteIsolatedAt','resolution','reconciledAt',
  'unreconciledTargetWrites','unresolvedExternalEffects','mismatchCount'];
function rollbackTemplate(){
  return {
    before:{...blank(beforeKeys),coveredInstances:[],window:blank(windowKeys)},
    after:{...blank(afterKeys),coveredInstances:[],window:blank(windowKeys)}
  };
}
function rollback(input,instanceNames){
  const issues=[],summaries=[];
  if(!record(input,['before','after']))return {issues:['数据库替换须提供首次目标写入或外部副作用前、后的两次独立演练。'],summaries};
  for(const [phase,label,keys] of [
    ['before','首次目标写入或外部副作用前',beforeKeys],['after','首次目标写入或外部副作用后',afterKeys]
  ]){
    const row=input[phase],issue=msg=>issues.push(label+'：'+msg);
    const start=issues.length;
    if(!record(row,keys)){issue('演练记录缺失或字段无效。');continue;}
    if(!text(row.runId)||!text(row.sourceRef))issue('请填写该次演练编号及原件出处。');
    const covered=row.coveredInstances,expected=new Set(instanceNames);
    if(!Array.isArray(covered)||covered.length!==expected.size||
       new Set(covered).size!==expected.size||covered.some(name=>!expected.has(name))){
      issue('演练须逐一覆盖当前规划的全部业务实例。');
    }
    if(!record(row.window,windowKeys)||!text(row.window.approvalRef)){
      issue('请提供该演练的批准窗口及出处。');continue;
    }
    const [begin,cutoff,end,decision,write]=[row.window.startsAt,row.window.decisionBy,row.window.endsAt,
      row.decisionAt,row.businessWriteVerifiedAt].map(instant);
    if(!ordered([begin,decision,cutoff,end])||!(write>=decision&&write<=end)){
      issue('回退决策须在批准窗口和最晚决策前，业务写入验证须在窗口关闭前。');
    }
    if(phase==='before'){
      if(row.targetWriteState!=='confirmed-none'||row.externalEffectsState!=='confirmed-none'){
        issue('只有确认目标无业务写入且无外部副作用，才可执行单纯路由回退。');
      }
    }else{
      if(!['reverse-sync','controlled-restore','fix-forward'].includes(row.resolution)){
        issue('已有写入或外部副作用时，须采用批准的反向同步、受控恢复或前向修复。');
      }
      const [effect,isolated,reconciled]=[row.firstTargetEffectAt,row.targetWriteIsolatedAt,row.reconciledAt].map(instant);
      if(!ordered([begin,effect,decision,reconciled,write,end])||!ordered([effect,isolated,reconciled])){
        issue('请按首次影响、隔离与决策、对账完成、业务验证记录先后关系。隔离和决策均须早于对账。');
      }
      if(row.unreconciledTargetWrites!==0||row.unresolvedExternalEffects!==0||row.mismatchCount!==0){
        issue('仍有未对账写入、未处理外部副作用或数据差异。');
      }
    }
    if(issues.length===start)summaries.push({phase,method:phase==='before'?'restore-routing':row.resolution,
      runId:row.runId,elapsedSeconds:(write-decision)/1000});
  }
  if(text(input.before?.runId)&&input.before.runId===input.after?.runId)issues.push('写入或副作用前、后的演练编号须独立。');
  return {issues,summaries:issues.length?[]:summaries};
}

const api={restoreTemplate,rollbackTemplate,restore,rollback};
root.GoldenDBLiteV7Continuity=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
