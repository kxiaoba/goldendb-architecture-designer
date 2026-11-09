/* Same-run field collection declarations. Process metrics are diagnostic, never sizing inputs. */
(function (root) {
'use strict';

const json = root.GoldenDBDnMatching || (typeof module === 'object' && module.exports ? require('./dn-capacity-matching.js') : null);
const env = root.GoldenDBCnEnvelope || (typeof module === 'object' && module.exports ? require('./cn-execution-envelope.js') : null);
const SCHEMA = 'goldendb-cn-field-collection-v1';
const MAX_SAMPLES = 10000;
const MAX_MEMBERS = 2000;
const token = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && value.trim() === value;
const list = value => Array.isArray(value) && Object.keys(value).length === value.length;
const uniqueIds = value => list(value) && value.every(token) && new Set(value).size === value.length;
const whole = value => Number.isSafeInteger(value) && value >= 0;
const fields = (value, allowed) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).every(key => allowed.includes(key));
const equal = (left, right) => json.canonical(left ?? null) === json.canonical(right ?? null);

function catalogue(context, c) {
  const hosts = context?.hostIds, lost = c?.unavailableHostIds, components = context?.components;
  if (!uniqueIds(hosts) || !uniqueIds(lost) || !list(components)) return null;
  const live = new Set(hosts);
  if (lost.some(id => !live.delete(id))) return null;
  const all = components.filter(component => component?.type === 'GTM');
  const choices = c?.dependencyServices?.filter?.(item => item?.type === 'GTM');
  if (!all.length || all.length > MAX_MEMBERS || !uniqueIds(all.map(item => item.id)) ||
      all.some(item => !token(item.group) || !hosts.includes(item.hostId)) || !list(choices) ||
      !uniqueIds(choices.map(item => item.group))) return null;
  const groups = new Set(all.map(item => item.group));
  const serving = new Map(choices.map(item => [item.group, item]));
  const byId = new Map(all.map(item => [item.id, item]));
  if (serving.size !== groups.size || choices.some(item => {
    const member = byId.get(item.instanceId);
    return !member || member.group !== item.group || !live.has(member.hostId) || item.role !== 'gtm-serving';
  })) return null;
  return all.filter(item => live.has(item.hostId)).map(item => ({
    instanceId: item.id, group: item.group, hostId: item.hostId,
    selectedService: serving.get(item.group).instanceId === item.id
  }));
}

function binding(context, material, c) {
  const input = c.fieldCollection;
  const resource = c.resourceObservations;
  const evidenceIds = new Set((input?.members || []).map(member => member?.evidenceId));
  return JSON.parse(json.canonical({
    design: material.design ?? null, caseId: c.id, scenario: c.scenario,
    lost: c.unavailableHostIds, catalogue: catalogue(context, c),
    resourceRun: resource?.run ?? null, jointRun: c.jointServices?.run ?? null,
    resourceEvidence: resource?.evidenceIds ?? null,
    selectedGtm: (c.jointServices?.services || []).filter(item => item?.type === 'GTM'),
    evidence: (material.evidence || []).filter(item => evidenceIds.has(item?.id)),
    maxBucketMs: input?.maxBucketMs ?? null, members: input?.members ?? null
  }));
}

function templateCases(context, material) {
  const copy = JSON.parse(JSON.stringify(material));
  for (const c of copy.cnEnvelope?.failover?.cases || []) {
    if (c.fieldCollection !== undefined) continue;
    const expected = catalogue(context, c);
    if (!expected) continue;
    c.fieldCollection = {
      schema: SCHEMA, binding: null, run: c.resourceObservations?.run ?? {id: null, start: null, end: null},
      maxBucketMs: null, members: expected.map(({instanceId, group, hostId}) =>
        ({instanceId, group, hostId, evidenceId: null, buckets: []}))
    };
  }
  return copy;
}

function sampleCount(input) {
  return list(input?.members) ? input.members.reduce((n, item) => n + (list(item?.buckets) ? item.buckets.length : 0), 0) : 0;
}

function scopes(parent, gtmMatched) {
  const resource = parent?.declarationsMatched === true;
  return [
    {label: '主机汇总', scope: '全部幸存主机的七项资源极值', matched: resource},
    {label: '服务 DN', scope: '所选服务 DN 的复制与锁等待', matched: resource},
    {label: '其他幸存 DN', scope: '幸存非服务 DN 的分区间复制观测', matched: resource && parent.replicaReport?.declarationsMatched === true},
    {label: '物理网卡', scope: '专用一对一物理网卡的 TX/RX 区间计数', matched: resource && parent.networkReport?.declarationsMatched === true},
    {label: '本地整盘', scope: '目录中用于主机汇总的本地整盘区间计数', matched: resource && parent.storageReport?.declarationsMatched === true},
    {label: 'GTM 进程', scope: '所有幸存 GTM 的同次进程采集', matched: gtmMatched}
  ];
}

function withdraw(report, reason) {
  if (!report) return;
  report.gtmMatched = false;
  report.declarationsMatched = false;
  report.observedMembers = 0;
  report.status = '未评估（' + reason + '）';
  for (const scope of report.scopes) scope.matched = false;
  for (const member of report.members) {
    member.bucketCount = null;
    member.cpuPeakAverageCores = null;
    member.sampledRssPeakMiB = null;
  }
}

function audit(c, context, material, parent) {
  const input = c?.fieldCollection;
  if (input == null) return null;
  const report = {
    status: '未评估', issues: [], scopes: [], members: [], expectedMembers: null, observedMembers: 0,
    gtmMatched: false, declarationsMatched: false, authenticated: false, collectionCertified: false,
    transactionConsistencyCertified: false, canRecover: false, canDeploy: false, appliedToSizing: false
  };
  const note = (severity, code, message, memberId) => report.issues.push({
    severity, code, path: 'case ' + c.id + ' / fieldCollection' + (memberId ? ' / ' + memberId : ''), message
  });
  const error = (code, message, id) => note('error', code, message, id);
  const unknown = (code, message, id) => note('unknown', code, message, id);
  const finish = () => {
    report.gtmMatched = report.issues.length === 0;
    if (report.gtmMatched) report.observedMembers = report.members.length;
    else for (const member of report.members) {
      member.bucketCount = null;
      member.cpuPeakAverageCores = null;
      member.sampledRssPeakMiB = null;
    }
    report.scopes = scopes(parent, report.gtmMatched);
    report.declarationsMatched = report.scopes.every(scope => scope.matched);
    report.status = report.declarationsMatched ? '六项范围的采集声明齐备，未认证' :
      report.gtmMatched ? 'GTM 采集声明齐备，其他范围待补' : '采集声明未齐';
    if (report.issues.some(issue => issue.severity === 'error')) withdraw(report, '现场采集材料阻断');
    return report;
  };

  const expected = catalogue(context, c);
  if (!expected) unknown('field-catalogue', '补齐本情景所有 GTM 组、实例宿主机和所选幸存服务实例');
  else {
    report.expectedMembers = expected.length;
    report.members = expected.map(member => ({...member, bucketCount: null, cpuPeakAverageCores: null, sampledRssPeakMiB: null}));
  }
  if (!fields(input, ['schema', 'binding', 'run', 'maxBucketMs', 'members']) || input.schema !== SCHEMA ||
      !fields(input.run, ['id', 'start', 'end']) || !list(input.members) || input.members.length > MAX_MEMBERS) {
    error('field-fields', '核对现场采集格式、同次窗口及 GTM 清单，不能填写自报通过');
    return finish();
  }
  if (sampleCount(input) > MAX_SAMPLES) {
    unknown('field-budget', 'GTM 观测超过 10000 个区间，不输出部分结果');
    return finish();
  }
  if (!parent?.declarationsMatched) unknown('field-parent', '同次主机、服务 DN 及联合服务观测尚未齐备');
  const start = env.instant(input.run.start), end = env.instant(input.run.end);
  const durationMs = end - start;
  if (!token(input.run.id) || !whole(durationMs) || !durationMs) unknown('field-run', '填入真实运行 ID 及 UTC 起止时间');
  else if (!equal(input.run, c.resourceObservations?.run) || !equal(input.run, c.jointServices?.run)) {
    error('field-run', 'GTM 采集必须与联合资源和服务测量同次、同起止');
  }
  if (!whole(input.maxBucketMs) || !input.maxBucketMs) {
    unknown('field-bucket-policy', '填入演练采集约定的最大区间毫秒数');
  }
  if (input.binding == null) unknown('field-binding', '补齐清单后生成绑定快照');
  if (report.issues.length) return finish();
  if (!equal(input.binding, binding(context, material, c))) {
    error('field-binding', '版本、情景、证据或采集记录已改变，核对原始资料并重新生成绑定');
    return finish();
  }

  const target = new Map(report.members.map(member => [member.instanceId, member]));
  const seen = new Set();
  const evidence = new Map();
  for (const item of material.evidence || []) {
    if (token(item?.id)) evidence.set(item.id, evidence.has(item.id) ? null : item);
  }
  for (const entry of input.members) {
    const id = entry?.instanceId;
    const member = target.get(id);
    if (!fields(entry, ['instanceId', 'group', 'hostId', 'evidenceId', 'buckets']) || !member || seen.has(id) ||
        entry.group !== member.group || entry.hostId !== member.hostId) {
      error('field-member', '实例、组、宿主机与幸存 GTM 目录不符或重复', token(id) ? id : null);
      continue;
    }
    seen.add(id);
    if (!token(entry.evidenceId)) unknown('field-proof', '补录同次进程采集依据', id);
    else if (!evidence.get(entry.evidenceId)) error('field-proof', '采集证据不存在或不唯一', id);
    else {
      const proof = evidence.get(entry.evidenceId);
      if (proof.category !== 'capacity' || proof.result !== 'pass' || !c.resourceObservations.evidenceIds.includes(entry.evidenceId)) {
        unknown('field-proof', '关联已通过且本次联合资源观测引用的容量证据', id);
      }
    }
    auditBuckets(entry.buckets, member, durationMs, input.maxBucketMs, error, unknown);
  }
  for (const id of target.keys()) {
    if (!seen.has(id)) unknown('field-missing-member', '缺少此幸存 GTM 的采集清单，不能补零', id);
  }
  return finish();
}

function auditBuckets(buckets, member, durationMs, maxBucketMs, error, unknown) {
  const id = member.instanceId;
  if (!list(buckets) || !buckets.length) {
    unknown('field-buckets', '缺少覆盖整个窗口的进程观测区间', id);
    return;
  }
  let cursor = 0, epoch = null, peakCpu = 0, peakRss = 0;
  const gaps = new Set();
  for (const bucket of buckets) {
    if (!fields(bucket, ['startMs', 'endMs', 'state', 'processEpoch', 'cpuTimeMs', 'sampledRssPeakMiB', 'reason']) ||
        !whole(bucket.startMs) || !whole(bucket.endMs) || bucket.endMs <= bucket.startMs ||
        bucket.startMs < cursor || bucket.endMs > durationMs) {
      error('field-interval', '采集区间无效、重叠、乱序或超出本次窗口', id);
      return;
    }
    if (bucket.startMs !== cursor || bucket.endMs - bucket.startMs > maxBucketMs) gaps.add('存在未覆盖时段或区间过长');
    cursor = bucket.endMs;
    if (bucket.state === 'missing') {
      if (!token(bucket.reason) || bucket.processEpoch != null || bucket.cpuTimeMs != null || bucket.sampledRssPeakMiB != null) {
        error('field-gap-values', '缺测区间须填写原因，进程身份和指标留空', id);
        return;
      }
      if (gaps.size < 4) gaps.add('有明确缺测区间（' + bucket.reason + '）');
      continue;
    }
    if (bucket.state !== 'observed' || !token(bucket.processEpoch) || !whole(bucket.cpuTimeMs) ||
        typeof bucket.sampledRssPeakMiB !== 'number' || !Number.isFinite(bucket.sampledRssPeakMiB) ||
        bucket.sampledRssPeakMiB <= 0 || bucket.reason != null) {
      error('field-values', '已采集区间须提供进程世代、非负 CPU 时间和正的采样 RSS 峰值', id);
      return;
    }
    if (epoch !== null && epoch !== bucket.processEpoch) gaps.add('进程世代发生变化');
    epoch = bucket.processEpoch;
    peakCpu = Math.max(peakCpu, bucket.cpuTimeMs / (bucket.endMs - bucket.startMs));
    peakRss = Math.max(peakRss, bucket.sampledRssPeakMiB);
  }
  if (cursor !== durationMs) gaps.add('采集未覆盖窗口尾部');
  if (gaps.size) {
    unknown('field-gaps', [...gaps].join('；') + '。补采同次资料，重启前后分开核对', id);
    return;
  }
  member.bucketCount = buckets.length;
  member.cpuPeakAverageCores = peakCpu;
  member.sampledRssPeakMiB = peakRss;
}

const api = {SCHEMA, MAX_SAMPLES, catalogue, binding, templateCases, sampleCount, audit, withdraw};
root.GoldenDBCnFieldCollection = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis === 'undefined' ? window : globalThis);
