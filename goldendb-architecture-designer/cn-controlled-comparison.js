/* A/B/A declaration audit. Reproduction signals do not authenticate the experiment. */
(function (root) {
'use strict';

const json = root.GoldenDBDnMatching || (typeof module === 'object' && module.exports ? require('./dn-capacity-matching.js') : null);
const clock = root.GoldenDBCnEnvelope || (typeof module === 'object' && module.exports ? require('./cn-execution-envelope.js') : null);
const counters = root.GoldenDBCnNetworkObservations || (typeof module === 'object' && module.exports ? require('./cn-network-observations.js') : null);
const recovery = root.GoldenDBCnRecoveryAudit || (typeof module === 'object' && module.exports ? require('./cn-recovery-audit.js') : null);
const SCHEMA = 'goldendb-cn-controlled-comparison-v1';
const DOMAINS = ['network','storage','service'];
const STAGES = ['baseline','change','restore'];
const SCOPE = ['group','replicaInstanceId','diskAssetId','pathUseId','cableId','fromPortId','toPortId','startMs','endMs'];
const CONTROLS = ['topology','failure','build','dataset','workload','initialState','instrumentation','nonTargetConfig'];
const COUNTS = ['offered','successful','failed','initialOutstanding','finalOutstanding'];
const POLICY = ['maxClockErrorMs','settleMs','minLatencyImprovementPct','minPressureReliefPct','maxBaselineDriftPct','maxSideEffectPct'];
const token = x => typeof x === 'string' && x.length > 0 && x.length <= 160 && x.trim() === x;
const digest = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const list = x => Array.isArray(x) && Object.keys(x).length === x.length;
const arr = x => list(x) ? x : [];
const whole = x => Number.isSafeInteger(x) && x >= 0;
const nonnegative = x => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const fields = (x, keys) => x !== null && typeof x === 'object' && !Array.isArray(x) &&
  Object.keys(x).length === keys.length && keys.every(key => Object.hasOwn(x,key));
const same = (a,b) => json.canonical(a ?? null) === json.canonical(b ?? null);
const choose = (row,keys) => Object.fromEntries(keys.map(key => [key,row?.[key]]));
const signed = x => typeof x === 'string' && /^(?:-?[1-9][0-9]{0,19}|0)$/.test(x) &&
  counters.counter(x.replace(/^-/,'')) !== null ? BigInt(x) : null;
const difference = (a,b) => ({n:a.n*b.d-b.n*a.d,d:a.d*b.d});
const product = (a,b) => ({n:a.n*b.n,d:a.d*b.d});
const compare = (a,b) => a.n*b.d-b.n*a.d;
const percent = (value,reference) => {
  const a=recovery.exact(value), b=recovery.exact(reference), diff=difference(b,a);
  return recovery.number({n:diff.n*100n*b.d,d:diff.d*b.n});
};
function within(value,baseline,scale,pct,absolute) {
  const d=difference(recovery.exact(value),recovery.exact(baseline));
  if (absolute && d.n<0n) d.n=-d.n;
  return compare({n:d.n*100n,d:d.d},product(recovery.exact(scale),recovery.exact(pct)))<=0n;
}
function improves(value,baseline,required) {
  const a=recovery.exact(value), b=recovery.exact(baseline);
  return compare(product(difference(b,a),{n:100n,d:1n}),product(b,recovery.exact(required)))>=0n;
}

function binding(c,material) {
  const input=c.controlledComparison;
  const evidence=new Set(arr(input?.rounds).flatMap(round=>arr(round?.phases).flatMap(p=>[p?.evidenceId,p?.transition?.evidenceId])));
  return JSON.parse(json.canonical({
    design:material.design ?? null, caseId:c.id, scenario:c.scenario, lost:c.unavailableHostIds,
    bottleneck:c.bottleneckReview?.binding ?? null, run:c.bottleneckReview?.run ?? null,
    streams:c.jointServices?.sources ?? null, scope:input?.scope ?? null, factor:input?.factor ?? null,
    policy:input?.policy ?? null, outcomeStreamId:input?.outcomeStreamId ?? null, rounds:input?.rounds ?? null,
    evidence:arr(material.evidence).filter(x=>evidence.has(x?.id))
  }));
}

function withdraw(report,reason) {
  if (!report) return;
  report.declarationsMatched=false;
  report.repeatableDeclared=false;
  report.status='未评估（'+reason+'）';
  report.rows=[];
  report.anchor=null;
  report.matchedRounds=0;
}

function audit(c,material,parent) {
  const input=c?.controlledComparison;
  if (input==null) return null;
  const report={status:'未评估',declarationsMatched:false,repeatableDeclared:false,rows:[],issues:[],matchedRounds:0,outcomeStreamId:null,
    experimentVerified:false,causalValidated:false,authenticated:false,canDeploy:false,appliedToSizing:false};
  const note=(severity,code,message,scope=[])=>report.issues.push({
    severity,code,message,path:['case '+c.id,'controlledComparison',...scope].join(' / ')
  });
  const finish=()=>{
    if (report.issues.some(x=>x.severity==='error')) withdraw(report,'受控材料冲突');
    else {
      report.matchedRounds=report.rows.filter(row=>row.matched).length;
      report.declarationsMatched=!report.issues.length;
      report.repeatableDeclared=report.declarationsMatched&&report.matchedRounds>=2;
      report.status=report.repeatableDeclared?'所列轮次重复出现改善，原始证据待认证':'对照证据不足或未复现';
    }
    return report;
  };
  const factor=input.factor,policy=input.policy;
  if (!fields(input,['schema','binding','scope','factor','policy','outcomeStreamId','rounds']) || input.schema!==SCHEMA ||
      !fields(input.scope,SCOPE) || !fields(factor,['domain','id','baselineSetting','treatmentSetting']) ||
      !DOMAINS.includes(factor.domain) || ![factor.id,factor.baselineSetting,factor.treatmentSetting].every(token) ||
      factor.baselineSetting===factor.treatmentSetting || !fields(policy,POLICY) || !list(input.rounds) || input.rounds.length>12) {
    note('error','control-fields','核对版本、锚定区间、唯一因素及 A/B/A 轮次格式');
    return finish();
  }
  if (![policy.maxClockErrorMs,policy.settleMs].every(whole) ||
      ![policy.minLatencyImprovementPct,policy.minPressureReliefPct].every(x=>nonnegative(x)&&x>0&&x<100) ||
      ![policy.maxBaselineDriftPct,policy.maxSideEffectPct].every(x=>nonnegative(x)&&x<100)) {
    note('unknown','control-policy','先声明时钟、稳定等待、最小改善及漂移/副作用容差');
  }
  const anchors=arr(parent?.bottleneckReport?.rows).filter(x=>same(choose(x,SCOPE),input.scope));
  const row=anchors.length===1 ? anchors[0] : null;
  if (!parent?.bottleneckReport?.declarationsMatched) note('unknown','control-parent','先核对完整的同窗证据');
  else if (!row) note('error','control-anchor','锚点须精确对应当前副本、路径、整盘与时间桶');
  else if (!row.coincident || !row.signals.some(s=>s.domain===factor.domain&&s.atOrAbove)) {
    note('unknown','control-anchor','所选因素须在该桶达到诊断阈值，并与总积压明确增长同窗');
  }
  if (input.rounds.length<2) note('unknown','control-repeats','至少两轮各自完整的 A/B/A，保留独立采集');
  const streams=arr(c.jointServices?.sources).map(s=>s?.streamId);
  if (!streams.length||!streams.every(token)||new Set(streams).size!==streams.length) {
    note('unknown','control-streams','当前共同服务的业务流清单缺失或不唯一');
  }
  if (!streams.includes(input.outcomeStreamId)) note('error','control-streams','指定一个现有业务流作为成功请求 P99 的固定观测对象');
  else report.outcomeStreamId=input.outcomeStreamId;
  if (input.binding==null) note('unknown','control-binding','核对实验记录和证据后生成绑定');
  else if (!same(input.binding,binding(c,material))) note('error','control-binding','当前同窗、对照材料或证据已改变');
  if (report.issues.length) return finish();

  report.anchor=choose(row,SCOPE);
  const anchorRun=c.bottleneckReview.run, start=clock.instant(anchorRun.start)+row.startMs;
  const duration=row.endMs-row.startMs, anchorEnd=clock.instant(anchorRun.end);
  const evidence=new Map();
  for (const item of arr(material.evidence)) {
    if (token(item?.id)) evidence.set(item.id,evidence.has(item.id)?null:item);
  }
  const used={rounds:new Set(), runs:new Set(), artifacts:new Set(), events:new Set()};
  let previous=null, reference=null;
  for (const round of input.rounds) {
    if (!fields(round,['id','phases']) || !token(round.id) || used.rounds.has(round.id) ||
        !list(round.phases) || round.phases.length!==3) {
      note('error','control-round','每轮须唯一并依次提供基线、单因素变更和恢复基线');
      continue;
    }
    used.rounds.add(round.id);
    const issue=(level,code,message,stage)=>note(level,code,message,stage?[round.id,stage]:[round.id]);
    const results=[], issuesBefore=report.issues.length;
    for (const [i,phase] of round.phases.entries()) {
      const current=parsePhase(phase,STAGES[i],factor,policy,streams,input.outcomeStreamId,duration,evidence,used,issue);
      if (!current) return finish();
      const stage=current.stage;
      if (!reference) {
        reference=current;
        current.protectedEnd=Math.max(current.end,anchorEnd);
        if (stage!=='baseline'||current.run.id!==anchorRun.id||current.begin!==start||
            !same(current.metrics.signals,Object.fromEntries(row.signals.map(s=>[s.domain,s.value])))||
            current.growth.min!==BigInt(row.totalGrowth.minBytes)||current.growth.max!==BigInt(row.totalGrowth.maxBytes)) {
          issue('error','control-anchor','第一轮 A 必须复用已核对的运行、桶、资源值和积压变化',stage);
        }
      }
      if (previous&&current.begin-current.errorMs<previous.protectedEnd+previous.errorMs) {
        issue('error','control-time','运行窗口重叠或计入时钟误差后先后不明',stage);
      }
      checkChange(phase.transition,current,previous,factor,policy,evidence,used,issue);
      previous=current;
      results.push(current);
    }
    const [a,b,restored]=results;
    const reasons=reviewRound(a,b,restored,reference,row.signals,factor,policy);
    for (const reason of reasons) issue('unknown','control-outcome',reason);
    report.rows.push({
      roundId:round.id, factorId:factor.id, targetDomain:factor.domain, targetUnit:row.signals.find(x=>x.domain===factor.domain).unit,
      runIds:results.map(x=>x.run.id),
      latencyMs:results.map(x=>x.metrics.successP99Ms),
      targetValues:results.map(x=>x.metrics.signals[factor.domain]),
      growth:results.map(x=>({minBytes:String(x.growth.min),maxBytes:String(x.growth.max)})),
      latencyImprovementPct:percent(b.metrics.successP99Ms,Math.min(a.metrics.successP99Ms,restored.metrics.successP99Ms)),
      pressureReliefPct:Math.min(a.metrics.signals[factor.domain],restored.metrics.signals[factor.domain])>0?
        percent(b.metrics.signals[factor.domain],Math.min(a.metrics.signals[factor.domain],restored.metrics.signals[factor.domain])):null,
      matched:report.issues.length===issuesBefore,reasons:report.issues.slice(issuesBefore).map(x=>x.message)
    });
  }
  return finish();
}

function parsePhase(phase,stage,factor,policy,streams,outcomeStreamId,duration,evidence,used,issue) {
  const fail=(code,message)=>{issue('error',code,message,stage);return null;};
  if (!fields(phase,['stage','run','clockErrorMs','setting','controls','streams','metrics','evidenceId','transition']) ||
      phase.stage!==stage || phase.setting!==(stage==='change'?factor.treatmentSetting:factor.baselineSetting) ||
      !fields(phase.run,['id','start','end']) || !token(phase.run.id) || !whole(phase.clockErrorMs) ||
      !fields(phase.controls,CONTROLS) || !CONTROLS.every(key=>digest(phase.controls[key])) ||
      !list(phase.streams) || phase.streams.length!==streams.length ||
      !fields(phase.metrics,['successP99Ms','signals','totalGrowth']) || !fields(phase.metrics.signals,DOMAINS) ||
      !DOMAINS.every(key=>nonnegative(phase.metrics.signals[key])) || phase.metrics.signals.network>100 ||
      !nonnegative(phase.metrics.successP99Ms) ||
      phase.metrics.successP99Ms===0 || !fields(phase.metrics.totalGrowth,['minBytes','maxBytes'])) {
    return fail('control-phase','阶段、单因素设置、控制量或测量字段不符');
  }
  const begin=clock.instant(phase.run.start),end=clock.instant(phase.run.end);
  if (!Number.isFinite(begin)||end-begin!==duration||used.runs.has(phase.run.id)) {
    return fail('control-time','运行 ID 须独立唯一，UTC 时长须等于锚定窗口');
  }
  used.runs.add(phase.run.id);
  if (phase.clockErrorMs>policy.maxClockErrorMs||2*phase.clockErrorMs>=duration) {
    issue('unknown','control-clock','时钟误差超出对照预算',stage);
    return null;
  }
  const proof=evidence.get(phase.evidenceId);
  if (!proof || !['capacity','operations'].includes(proof.category) || !digest(proof.sha256) ||
      used.artifacts.has(proof.sha256) || !Number.isFinite(clock.instant(proof.collectedAt)) || clock.instant(proof.collectedAt)<end) {
    return fail('control-proof','须为每次运行提供独立原始证据摘要，采集时间须覆盖窗口末端');
  }
  used.artifacts.add(proof.sha256);
  if (proof.result!=='pass') {
    issue('unknown','control-proof','本次运行的证据尚待补齐',stage);
    return null;
  }
  const min=signed(phase.metrics.totalGrowth.minBytes),max=signed(phase.metrics.totalGrowth.maxBytes);
  if (min===null||max===null||min>max) return fail('control-growth','积压变化须为有序的精确整数字节区间');

  const loads=new Map();
  for (const stream of phase.streams) {
    if (!fields(stream,['streamId',...COUNTS])||!streams.includes(stream.streamId)||loads.has(stream.streamId)) {
      return fail('control-streams','逐项登记本情景每个业务流，不能遗漏、重复或混入其他流');
    }
    const counts=Object.fromEntries(COUNTS.map(key=>[key,counters.counter(stream[key])]));
    const {offered,successful,failed,initialOutstanding,finalOutstanding}=counts;
    if (Object.values(counts).includes(null)||offered===0n||
        offered+initialOutstanding!==successful+failed+finalOutstanding) {
      return fail('control-ledger','每流须使用精确去重计数，核对初始未完成＋新业务＝成功＋失败＋末尾未完成');
    }
    loads.set(stream.streamId,counts);
  }
  if (loads.size!==streams.length||!loads.get(outcomeStreamId)?.successful) {
    return fail('control-streams','业务流须完整且存在成功样本，才能比较成功请求 P99');
  }
  return {stage,run:phase.run,begin,end,protectedEnd:end,errorMs:phase.clockErrorMs,controls:phase.controls,
    metrics:phase.metrics,loads,growth:{min,max}};
}

function checkChange(change,current,previous,factor,policy,evidence,used,issue) {
  const stage=current.stage;
  if (stage==='baseline') {
    if (change!==null) issue('error','control-change','基线阶段不应存在因素变更',stage);
    return;
  }
  const from=stage==='change'?factor.baselineSetting:factor.treatmentSetting;
  const to=stage==='change'?factor.treatmentSetting:factor.baselineSetting;
  if (!fields(change,['eventId','at','clockErrorMs','factorId','fromSetting','toSetting','evidenceId']) ||
      !token(change.eventId)||used.events.has(change.eventId)||change.factorId!==factor.id||
      change.fromSetting!==from||change.toSetting!==to||!whole(change.clockErrorMs)) {
    issue('error','control-change','缺少唯一单因素变更账本或恢复记录',stage);
    return;
  }
  used.events.add(change.eventId);
  const at=clock.instant(change.at),proof=evidence.get(change.evidenceId);
  if (!previous||!Number.isFinite(at)||!proof||proof.category!=='operations'||!digest(proof.sha256)||
      !Number.isFinite(clock.instant(proof.collectedAt))||clock.instant(proof.collectedAt)<at) {
    issue('error','control-change','变更时刻、上个窗口及运维证据不符',stage);
  } else if (proof.result!=='pass'||change.clockErrorMs>policy.maxClockErrorMs||
      at-change.clockErrorMs<previous.protectedEnd+previous.errorMs||
      current.begin-current.errorMs<at+change.clockErrorMs+policy.settleMs) {
    issue('unknown','control-settle','核对变更先后、对时误差和测量前稳定等待',stage);
  }
}

function reviewRound(a,b,restored,reference,signals,factor,policy) {
  const reasons=[];
  const p99=x=>x.metrics.successP99Ms;
  const value=(x,domain)=>x.metrics.signals[domain];
  if ([a,b,restored].some(x=>!same(x.controls,reference.controls))) reasons.push('拓扑、版本、数据、故障、工作负载或其他控制量存在变化');
  const roles=[a,b,restored];
  for (const [id,expected] of reference.loads) {
    if (roles.some(x=>x.loads.get(id).offered!==expected.offered||x.loads.get(id).initialOutstanding!==expected.initialOutstanding)) {
      reasons.push('业务流 '+id+' 的新业务量或初始未完成量不一致');
    }
    if ([a,restored].some(x=>['successful','failed','finalOutstanding'].some(key=>x.loads.get(id)[key]!==expected[key]))) {
      reasons.push('业务流 '+id+' 的基线或恢复结果未复现');
    }
    const treatment=b.loads.get(id);
    if ([a,restored].some(x=>{
      const base=x.loads.get(id);
      return treatment.successful<base.successful||treatment.failed>base.failed||treatment.finalOutstanding>base.finalOutstanding;
    })) reasons.push('业务流 '+id+' 改善伴随成功量下降、失败增加或未完成量增加');
  }
  if ([a,restored].some(x=>!within(p99(x),p99(reference),p99(reference),policy.maxBaselineDriftPct,true))||
      signals.some(s=>[a,restored].some(x=>!within(value(x,s.domain),value(reference,s.domain),s.limit,policy.maxBaselineDriftPct,true)))) {
    reasons.push('A 基线或 A 恢复与首轮 A 的业务/资源读数漂移超限');
  }
  if ([a,restored].some(x=>x.growth.min<=0n||x.growth.min>reference.growth.max||x.growth.max<reference.growth.min)) {
    reasons.push('未能复现基线及恢复阶段的积压增长范围');
  }
  if ([a,restored].some(x=>!improves(p99(b),p99(x),policy.minLatencyImprovementPct))) reasons.push('B 的成功请求 P99 未同时优于两个 A 达到最小改善');
  const target=signals.find(x=>x.domain===factor.domain);
  if ([a,restored].some(x=>value(x,target.domain)<target.limit||
      !improves(value(b,target.domain),value(x,target.domain),policy.minPressureReliefPct))) {
    reasons.push('目标资源压力未重现基线阈值或未达到所需下降幅度');
  }
  if ([a,restored].some(x=>b.growth.max>=x.growth.min)) reasons.push('B 积压变化上界未严格低于两个 A 的下界');
  if (signals.some(s=>s.domain!==factor.domain&&[a,restored].some(x=>
      !within(value(b,s.domain),value(x,s.domain),s.limit,policy.maxSideEffectPct,false)))) {
    reasons.push('非目标资源压力上升超出容差');
  }
  return reasons;
}

const api={SCHEMA,binding,audit,withdraw};
root.GoldenDBCnControlledComparison=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof globalThis==='undefined'?window:globalThis);
