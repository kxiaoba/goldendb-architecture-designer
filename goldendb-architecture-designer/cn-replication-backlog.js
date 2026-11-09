/* Contiguous source-log byte positions and bounded snapshots. No transaction or recovery proof. */
(function (root) {
'use strict';

const json = root.GoldenDBDnMatching || (typeof module === 'object' && module.exports ? require('./dn-capacity-matching.js') : null);
const counters = root.GoldenDBCnNetworkObservations || (typeof module === 'object' && module.exports ? require('./cn-network-observations.js') : null);
const recovery = root.GoldenDBCnRecoveryAudit || (typeof module === 'object' && module.exports ? require('./cn-recovery-audit.js') : null);
const replicas = root.GoldenDBCnReplicaObservations || (typeof module === 'object' && module.exports ? require('./cn-replica-observations.js') : null);
const SCHEMA = 'goldendb-cn-replication-backlog-v1';
const MAX_POINTS = 10000;
const MAX_SERIES = 2000;
const token = value => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 160;
const list = value => Array.isArray(value) && Object.keys(value).length === value.length;
const unique = value => list(value) && value.every(token) && new Set(value).size === value.length;
const whole = value => Number.isSafeInteger(value) && value >= 0;
const fields = (value, allowed) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).every(key => allowed.includes(key));
const same = (a,b) => json.canonical(a ?? null) === json.canonical(b ?? null);
const memberKey = row => JSON.stringify([row?.group, row?.referenceInstanceId, row?.replicaInstanceId]);
const max = (a,b) => a > b ? a : b;
const rate = (bytes, ms) => recovery.number({n: bytes * 1000n, d: BigInt(ms)});

function sampleCount(input) {
  const points = rows => list(rows) ? rows.reduce((n,row) => n + (list(row?.samples) ? row.samples.length : 0), 0) : 0;
  return 2 * points(input?.sources) + points(input?.members);
}
function binding(c, material) {
  const input = c.replicationBacklog, base = c.resourceObservations?.replicaObservations;
  const ids = new Set((list(input?.sources) ? input.sources : []).flatMap(row =>
    list(row?.evidenceIds) ? row.evidenceIds : []));
  return JSON.parse(json.canonical({
    design: material.design ?? null, caseId:c.id, scenario:c.scenario, unavailableHostIds:c.unavailableHostIds,
    dependencyServices:c.dependencyServices, replicaRun:base?.run ?? null, replicaSamples:base?.members ?? null,
    maxBracketMs:input?.maxBracketMs, sources:input?.sources, members:input?.members,
    evidence:(material.evidence || []).filter(row => ids.has(row?.id))
  }));
}
function withdraw(report, reason) {
  if (!report) return;
  report.declarationsMatched = false;
  report.status = '未评估（' + reason + '）';
  for (const row of report.rows) {
    row.matched = false;
    row.metrics = null;
  }
}

function ms(seconds) {
  const value = recovery.exact(seconds);
  if (!value || (value.n * 1000n) % value.d !== 0n) return null;
  const result = Number(value.n * 1000n / value.d);
  return whole(result) ? result : null;
}
function grid(samples) {
  if (!list(samples) || !samples.length) return null;
  const times = [ms(samples[0].startSeconds), ...samples.map(sample => ms(sample.endSeconds))];
  return times.some(t => t === null) || times.some((t,i) => i && t <= times[i-1]) ? null : times;
}

function audit(c, context, material, parent) {
  const input = c?.replicationBacklog;
  if (input == null) return null;
  const report = {status:'未评估', declarationsMatched:false, rows:[], issues:[], expectedMembers:null,
    authenticated:false, streamContinuityCertified:false, transactionConsistencyCertified:false,
    canRecover:false, canDeploy:false, appliedToSizing:false};
  const note = (severity,code,message,scope = []) => report.issues.push({
    severity,code,message,path:['case '+c.id,'replicationBacklog',...scope].join(' / ')
  });
  const finish = () => {
    if (report.issues.some(issue => issue.severity === 'error')) withdraw(report,'复制位置材料冲突');
    else if (!report.issues.length) {
      report.declarationsMatched = true;
      report.status = '所列复制进度与积压声明齐备，未认证';
    } else report.status = '复制积压证据待补';
    return report;
  };
  if (!fields(input,['schema','binding','run','maxBracketMs','sources','members']) || input.schema !== SCHEMA ||
      !fields(input.run,['id','start','end']) || !list(input.sources) || !list(input.members) ||
      input.sources.length > MAX_SERIES || input.members.length > MAX_SERIES) {
    note('error','backlog-fields','核对版本、窗口以及逐组源端和逐副本清单');
    return finish();
  }
  if (sampleCount(input) > MAX_POINTS) {
    note('unknown','backlog-budget','复制位置读数超过10000点，不提供部分结果');
    return finish();
  }
  const base = c.resourceObservations?.replicaObservations;
  if (!parent?.replicaReport?.declarationsMatched || !list(base?.members)) {
    note('unknown','backlog-parent','先补齐同次幸存副本和延迟汇总，核对服务DN和副本身份');
    return finish();
  }
  if (!same(input.run,base.run) || !same(input.run,c.resourceObservations?.run) ||
      !same(input.run,c.jointServices?.run)) {
    note('error','backlog-run','源端、副本和既有观测须使用同次运行和起止');
    return finish();
  }

  const cat = replicas.catalogue(context,c);
  if (!cat.valid) {
    note('unknown','backlog-catalogue',cat.reason);
    return finish();
  }
  report.expectedMembers = cat.members.length;
  const expected = new Map(cat.members.map(row => [memberKey(row),row]));
  const byGroup = new Map(cat.members.map(row => [row.group,row.referenceInstanceId]));
  const memberSamples = new Map(base.members.map(row => [memberKey(row),row.samples]));
  const groupSamples = new Map(base.members.map(row => [row.group,row.samples]));
  if (!whole(input.maxBracketMs) || !input.maxBracketMs || input.maxBracketMs >= Date.parse(base.run.end)-Date.parse(base.run.start)) {
    note('unknown','backlog-clock-policy','填写大于0且短于演练窗口的单侧最大取证间隔（ms）');
  }
  if (input.binding == null) note('unknown','backlog-binding','补齐同次位置和证据后生成绑定');
  else if (!same(input.binding,binding(c,material))) note('error','backlog-binding','当前运行、样本或证据已变更，重新取证');
  if (report.issues.length) return finish();

  const evidence = new Map();
  for (const item of material.evidence || []) {
    if (token(item?.id)) evidence.set(item.id,evidence.has(item.id) ? null : item);
  }
  const seenGroups = new Set(), seenStreams = new Set(), sources = new Map();
  for (const source of input.sources) {
    if (!fields(source,['group','referenceInstanceId','streamId','basis','clockErrorMs','evidenceIds','samples']) ||
        !byGroup.has(source.group) || byGroup.get(source.group) !== source.referenceInstanceId ||
        seenGroups.has(source.group) || !token(source.streamId) || seenStreams.has(source.streamId) ||
        source.basis !== 'contiguous-source-log-bytes') {
      note('error','backlog-source','仅接受当前组唯一服务源端及独立的连续日志字节坐标',token(source?.group)?[source.group]:[]);
      continue;
    }
    seenGroups.add(source.group);
    seenStreams.add(source.streamId);
    const scope = [source.group,source.referenceInstanceId];
    const issue = (level,code,message) => note(level,code,message,scope);
    if (!unique(source.evidenceIds)) {
      issue('error','backlog-proof','证据ID须为唯一清单');
      continue;
    }
    const proof = source.evidenceIds.map(id => evidence.get(id));
    const role = c.dependencyServices.find(row => row.type === 'DN' && row.group === source.group);
    if (proof.some(item => !item)) {
      issue('error','backlog-proof','证据不存在或不唯一');
      continue;
    }
    if (proof.some(item => item.result !== 'pass') ||
        !proof.some(item => item.category === 'capacity' && c.resourceObservations.evidenceIds.includes(item.id)) ||
        !proof.some(item => item.category === 'ha' && role.evidenceIds.includes(item.id))) {
      issue('unknown','backlog-proof','补齐同次容量及本组角色证据，保存连续位置和字节映射依据');
      continue;
    }
    const points = readSeries(source,grid(groupSamples.get(source.group)),input.maxBracketMs,true,issue);
    if (points) sources.set(source.group,{...source,points});
  }
  for (const group of byGroup.keys()) {
    if (!seenGroups.has(group)) note('unknown','backlog-source-missing','缺少当前组源端双读', [group]);
  }

  const seen = new Set();
  for (const member of input.members) {
    const key = memberKey(member), target = expected.get(key);
    if (!fields(member,['group','referenceInstanceId','replicaInstanceId','streamId','clockErrorMs','samples']) ||
        !target || seen.has(key) || !token(member.streamId)) {
      note('error','backlog-member','副本必须属于当前组及幸存目录，不能重复、混组或借失效节点');
      continue;
    }
    seen.add(key);
    const scope = [target.group,target.replicaInstanceId];
    const issue = (level,code,message) => note(level,code,message,scope);
    const source = sources.get(member.group);
    let metrics = null;
    if (!source) issue('unknown','backlog-member-parent','本组源端双读待补');
    else if (member.streamId !== source.streamId) issue('error','backlog-lineage','接收和应用必须使用当前源端同一日志世代的坐标系');
    else {
      const points = readSeries(member,grid(memberSamples.get(key)),input.maxBracketMs,false,issue);
      if (points) metrics = reconcile(source.points,points,source.clockErrorMs,member.clockErrorMs,input.maxBracketMs,issue);
    }
    report.rows.push({...target,streamId:member.streamId,matched:!!metrics,metrics});
  }
  for (const [key,target] of expected) {
    if (!seen.has(key)) note('unknown','backlog-member-missing','缺少此幸存副本的接收与应用进度',[target.group,target.replicaInstanceId]);
  }
  return finish();
}

function readSeries(series, boundaries, maxBracket, source, issue) {
  const {samples,clockErrorMs:errorMs} = series;
  if (!boundaries || !whole(errorMs) || errorMs > maxBracket ||
      !list(samples) || samples.length !== boundaries.length) {
    issue('unknown','backlog-grid','提供与原副本区间边界完全对应的毫秒采样和时钟误差');
    return null;
  }
  const times = source ? ['beforeAtMs','afterAtMs'] : ['sampledAtMs'];
  const values = source ? ['generatedBeforeBytes','generatedAfterBytes'] : ['receivedBytes','appliedBytes'];
  const allowed = ['boundaryMs','state','epoch','reason',...times,...values];
  const points = [];
  for (const [i,sample] of samples.entries()) {
    if (!fields(sample,allowed) || sample.boundaryMs !== boundaries[i]) {
      issue('error','backlog-alignment','采样边界、顺序或字段与既有副本区间不一致');
      return null;
    }
    if (sample.state === 'missing') {
      const clean = token(sample.reason) && ['epoch',...times,...values].every(key => sample[key] == null);
      issue(clean?'unknown':'error','backlog-gap',clean?'缺测（'+sample.reason+'），保留未知':'缺测只填边界和原因');
      return null;
    }
    const positions = values.map(key => counters.counter(sample[key]));
    if (sample.state !== 'observed' || !token(sample.epoch) || sample.reason != null ||
        positions.includes(null) || times.some(key => !Number.isSafeInteger(sample[key]))) {
      issue('error','backlog-sample','填写实采毫秒、世代及64位无符号连续日志位置');
      return null;
    }
    const [lo,hi] = source ? positions : positions.slice().reverse();
    const first = sample[times[0]], last = sample[times.at(-1)];
    if (lo > hi) {
      issue('error','backlog-order',source?'源端前读位置大于后读':'应用位置大于同一快照的接收位置');
      return null;
    }
    if (times.some(key => Math.abs(sample[key]-sample.boundaryMs)+errorMs > maxBracket) ||
        (source && first + errorMs > last - errorMs)) {
      issue('unknown','backlog-clock','采样超出本边界取证范围或时钟误差下源端读序不确定');
      return null;
    }
    const prev = points.at(-1);
    if (prev && (sample.epoch !== prev.epoch || lo < prev.lo || hi < prev.hi || (source && lo < prev.hi))) {
      issue('unknown','backlog-reset','计数回退、世代切换或不同源流，按新连续窗口重新取证');
      return null;
    }
    if (prev && first-errorMs <= prev.last+errorMs) {
      issue('unknown','backlog-clock','相邻采样在时间误差下无法确认严格先后');
      return null;
    }
    points.push({first,last,lo,hi,epoch:sample.epoch,boundaryMs:sample.boundaryMs});
  }
  return points;
}

function reconcile(source, peer, sourceError, peerError, maxBracket, issue) {
  const observations = [], intervals = [];
  let maxReceiveBacklogBytes = 0n, maxApplyBacklogBytes = 0n, maxTotalBacklogBytes = 0n;
  for (const [i,p] of peer.entries()) {
    const s = source[i];
    const uncertainty = sourceError + peerError;
    const before = p.first-s.first, after = s.last-p.first;
    if (before < uncertainty || after < uncertainty || Math.max(before,after)+uncertainty > maxBracket) {
      issue('unknown','backlog-bracket','计入两端时钟误差后，源端双读未可靠夹住副本快照或间隔过长');
      return null;
    }
    if (p.hi > s.hi) {
      issue('error','backlog-ledger','副本接收超出源端后读位置，核对日志世代、通道或计数口径');
      return null;
    }
    const generatedMin = max(s.lo,p.hi), generatedMax = s.hi;
    const receiveMax = generatedMax-p.hi, apply = p.hi-p.lo, totalMax = generatedMax-p.lo;
    maxReceiveBacklogBytes = max(maxReceiveBacklogBytes,receiveMax);
    maxApplyBacklogBytes = max(maxApplyBacklogBytes,apply);
    maxTotalBacklogBytes = max(maxTotalBacklogBytes,totalMax);
    observations.push({boundaryMs:p.boundaryMs,sampledAtMs:p.first,
      sourceBytesMin:String(generatedMin),sourceBytesMax:String(generatedMax),receivedBytes:String(p.hi),appliedBytes:String(p.lo),
      receiveBacklogMinBytes:String(generatedMin-p.hi),receiveBacklogMaxBytes:String(receiveMax),
      applyBacklogBytes:String(apply),totalBacklogMinBytes:String(generatedMin-p.lo),totalBacklogMaxBytes:String(totalMax)});
    if (!i) continue;
    const prev = peer[i-1], beforeSource = source[i-1], dt = p.first-prev.first;
    const generatedPrevMin = max(beforeSource.lo,prev.hi), generatedPrevMax = beforeSource.hi;
    intervals.push({startMs:prev.boundaryMs,endMs:p.boundaryMs,elapsedMs:dt,
      generationMinBytesPerSecond:rate(max(0n,generatedMin-generatedPrevMax),dt+2*peerError),
      generationMaxBytesPerSecond:rate(generatedMax-generatedPrevMin,dt-2*peerError),
      receiveObservedBytesPerSecond:rate(p.hi-prev.hi,dt), applyObservedBytesPerSecond:rate(p.lo-prev.lo,dt)});
  }
  return {observations,intervals,maxReceiveBacklogBytes:String(maxReceiveBacklogBytes),
    maxApplyBacklogBytes:String(maxApplyBacklogBytes),maxTotalBacklogBytes:String(maxTotalBacklogBytes)};
}

const api = {SCHEMA,MAX_POINTS,sampleCount,binding,audit,withdraw};
root.GoldenDBCnReplicationBacklog = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis === 'undefined' ? window : globalThis);
