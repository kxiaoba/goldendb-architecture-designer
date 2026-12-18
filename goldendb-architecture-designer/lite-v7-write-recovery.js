/* Declared write-path and transaction observations for a single Lite V7 failure scenario. */
(function(root){
'use strict';
const {instant}=root.GoldenDBEvidenceMetadata||(typeof module==='object'&&module.exports?require('./evidence-metadata.js'):null);
const MAX_REQUESTS=200;
const FIELDS=['sourceRef','beforeWriter','afterWriter','failureAt','oldWriterIsolatedAt',
  'newWriterWritableAt','driverReconnectedAt','writeVerifiedAt','uncertainRequestIds','outcomes'];
const RETAINED_TIMES=['oldWriterIsolatedAt','newWriterWritableAt','driverReconnectedAt'];
const OUTCOMES=['committed','rolled-back','unknown'];
const text=(value,max)=>typeof value==='string'&&value.length>0&&value.length<=max&&value.trim()===value&&!/[\u0000-\u001f\u007f]/.test(value);
const record=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>keys.includes(key));
const requestList=value=>Array.isArray(value)&&value.length<=MAX_REQUESTS&&
  Object.keys(value).length===value.length&&Object.keys(value).every((key,i)=>key===String(i));
function template(){
  return {sourceRef:null,beforeWriter:{id:null,center:null},afterWriter:{id:null,center:null},
    failureAt:null,oldWriterIsolatedAt:null,newWriterWritableAt:null,driverReconnectedAt:null,writeVerifiedAt:null,
    uncertainRequestIds:null,outcomes:[]};
}
function evaluate(input,{scenario,primaryCenter,layout,rtoSeconds}){
  const issues=[],empty=()=>({issues,route:null,observedWriteRtoSeconds:null,transactions:null});
  if(!record(input,FIELDS)){
    issues.push('缺少故障写入与事务对账记录，请按新版 PoC 模板填写 writeRecovery。');
    return empty();
  }
  if(!text(input.sourceRef,240))issues.push('填写同次演练的驱动、DN 与业务写入原件编号。');
  const before=input.beforeWriter,after=input.afterWriter,counts=new Map(layout.map(row=>[row.center,row.dn]));
  const writer=row=>record(row,['id','center'])&&text(row.id,120)&&(counts.get(row.center)>0);
  if(!writer(before)||!writer(after)){
    issues.push('填写故障前后的写入节点 ID 和所在机房，两者都须对应已布置 DN。');
    return empty();
  }
  const moved=before.id!==after.id;
  const lostCenter=scenario.startsWith('center-')?scenario.slice(7):null;
  if(before.center!==primaryCenter)issues.push('故障前写入中心与当前配置不一致。');
  if(!moved&&before.center!==after.center)issues.push('同一写入节点 ID 不能被记录在两个机房。');
  if(moved&&before.center===after.center&&counts.get(after.center)<2)issues.push('同一机房内切换须有另一个 DN。');
  if(lostCenter&&after.center===lostCenter)issues.push('故障机房仍被记录为写入端。');
  if((scenario==='dn-host'||lostCenter===before.center)&&!moved)issues.push('原写入 DN 不可用，须证实业务改由另一个 DN 接管。');

  const failure=instant(input.failureAt),verified=instant(input.writeVerifiedAt);
  const validElapsed=Number.isFinite(failure)&&Number.isFinite(verified)&&verified>=failure;
  const observed=validElapsed?(verified-failure)/1000:null;
  if(!validElapsed)issues.push('按 UTC 填写故障时间和经应用驱动完成首笔业务写入的时间，写入验证须在故障后。');
  else if(typeof rtoSeconds==='number'&&rtoSeconds<observed)issues.push('填写的 RTO 小于故障至首笔验证写入的 '+observed+' 秒。');
  if(moved){
    const times=[failure,...RETAINED_TIMES.map(key=>instant(input[key])),verified];
    if(times.some(t=>!Number.isFinite(t))||times.some((t,i)=>i>0&&t<times[i-1])){
      issues.push('切换时序须依次为故障、旧写入端隔离、新端可写、驱动重连、应用写入验证。请核对同一时钟下的 UTC 时间。');
    }
  }else if(RETAINED_TIMES.some(key=>input[key]!==null)){
    issues.push('写入端保持时，将换主专用的隔离、新端可写和重连时间留为 null，仍填写首笔业务写入时间。');
  }

  const ids=input.uncertainRequestIds,rows=input.outcomes;
  if(!requestList(ids)||ids.some(id=>!text(id,120))||new Set(ids).size!==ids.length||!requestList(rows)){
    issues.push('填写去重的提交结果未知请求清单及逐笔对账，每个场景可核对最多 '+MAX_REQUESTS+' 笔。');
    return {issues,route:moved?'changed':'retained',observedWriteRtoSeconds:observed,transactions:null};
  }
  if(moved&&!ids.length)issues.push('写入端变更的演练须覆盖至少一笔已发出但提交结果未知的请求。');
  const expected=new Set(ids),seen=new Set(),transactions={expected:ids.length,committed:0,rolledBack:0};
  for(const row of rows){
    if(!record(row,['requestId','appResult','dnResult','durableWrites'])||!expected.has(row.requestId)||seen.has(row.requestId)){
      issues.push('应用对账包含清单外或重复的请求 ID。');continue;
    }
    seen.add(row.requestId);
    const {requestId,appResult,dnResult,durableWrites}=row;
    if(!OUTCOMES.includes(appResult)||!OUTCOMES.includes(dnResult)||appResult==='unknown'||dnResult==='unknown'||appResult!==dnResult){
      issues.push(requestId+' 的应用与 DN 最终结果不一致或仍未知。');continue;
    }
    const committed=appResult==='committed';
    if(durableWrites!==(committed?1:0)){
      issues.push(requestId+' 的持久化写入次数与最终结果不一致，检查重复写入或已确认写入缺失。');continue;
    }
    if(committed)transactions.committed++;
    else transactions.rolledBack++;
  }
  if(seen.size!==expected.size)issues.push('仍有提交结果未知的请求未逐笔对账。');
  return {issues,route:moved?'changed':'retained',observedWriteRtoSeconds:observed,transactions};
}
const api={template,evaluate};
root.GoldenDBLiteV7WriteRecovery=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
