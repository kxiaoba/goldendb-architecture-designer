/* Physical port and egress queue diagnostics tied to validated shared-link samples. */
(function (root) {
'use strict';

const json = root.GoldenDBDnMatching || (typeof module === 'object' && module.exports ? require('./dn-capacity-matching.js') : null);
const network = root.GoldenDBCnNetworkObservations || (typeof module === 'object' && module.exports ? require('./cn-network-observations.js') : null);
const recovery = root.GoldenDBCnRecoveryAudit || (typeof module === 'object' && module.exports ? require('./cn-recovery-audit.js') : null);
const SCHEMA = 'goldendb-cn-shared-queue-observations-v1';
const MAX_POINTS = 10000;
const MAX_QUEUES_PER_PORT = 128;
const PORT_COUNTERS = ['txPkts', 'rxPkts', 'txDiscards', 'rxDiscards'];
const QUEUE_COUNTERS = ['droppedPkts'];
const token = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && value.trim() === value;
const list = value => Array.isArray(value) && Object.keys(value).length === value.length;
const uniqueIds = value => list(value) && value.every(token) && new Set(value).size === value.length;
const fields = (value, allowed) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).every(key => allowed.includes(key));
const same = (a, b) => json.canonical(a ?? null) === json.canonical(b ?? null);

function sampleCount(input) {
  let count = 0;
  for (const link of list(input?.links) ? input.links : []) {
    for (const port of [link?.a, link?.b]) {
      count += list(port?.samples) ? port.samples.length : 0;
      for (const queue of list(port?.queues) ? port.queues : []) count += list(queue?.samples) ? queue.samples.length : 0;
    }
  }
  return count;
}

function binding(c, material) {
  const input = c.sharedQueueObservations;
  const source = c.sharedLinkObservations;
  const evidence = new Set(list(input?.evidenceIds) ? input.evidenceIds : []);
  return JSON.parse(json.canonical({
    design: material.design ?? null, caseId: c.id, scenario: c.scenario,
    run: source?.run ?? null, octetLinks: source?.links ?? null,
    evidence: (material.evidence || []).filter(item => evidence.has(item?.id)),
    submitted: input?.links ?? null
  }));
}

function withdraw(report, reason) {
  if (!report) return;
  report.declarationsMatched = false;
  report.status = '未评估（' + reason + '）';
  for (const row of [...report.portRows, ...report.queueRows]) {
    row.matched = false;
    row.status = report.status;
    row.metrics = null;
    delete row.expectedQueueIds;
  }
}

function audit(c, material, parent) {
  const input = c?.sharedQueueObservations;
  if (input == null) return null;
  const report = {
    status: '未评估', declarationsMatched: false, issues: [], expectedLinks: null, portRows: [], queueRows: [],
    authenticated: false, collectionCertified: false, instantPeakValidated: false,
    lossValidated: false, rootCauseValidated: false, canDeploy: false, appliedToSizing: false
  };
  const note = (severity, code, message, scope = []) => report.issues.push({
    severity, code, path: ['case ' + c.id, 'sharedQueueObservations', ...scope].join(' / '), message
  });
  const error = (code, message, scope) => note('error', code, message, scope);
  const unknown = (code, message, scope) => note('unknown', code, message, scope);
  const finish = () => {
    if (report.issues.some(issue => issue.severity === 'error')) withdraw(report, '端口或队列材料冲突');
    else if (!report.issues.length) {
      report.declarationsMatched = true;
      report.status = '所列端口与出口队列声明齐备，未认证';
    } else report.status = '端口或队列观测待补';
    return report;
  };

  if (!fields(input, ['schema', 'binding', 'run', 'evidenceIds', 'links']) || input.schema !== SCHEMA ||
      !fields(input.run, ['id', 'start', 'end']) || !uniqueIds(input.evidenceIds) || !list(input.links) ||
      input.links.length > 1000) {
    error('queue-obs-fields', '核对端口和队列格式、运行窗口、证据及物理线缆清单');
    return finish();
  }
  if (sampleCount(input) > MAX_POINTS) {
    unknown('queue-obs-budget', '端口和队列采样超过10000点，不输出部分结果');
    return finish();
  }
  const base = c.sharedLinkObservations;
  if (!parent?.sharedLinkReport?.countersMatched || !list(base?.links) || !base.links.length) {
    unknown('queue-obs-parent', '先补齐共享线缆同次双端计数，方可核对端口和队列采样');
    return finish();
  }
  if (!same(input.run, base.run)) error('queue-obs-run', '端口和队列须与共享线缆双端计数同次、同起止');
  const source = new Map(base.links.map(link => [link.cableId, link]));
  report.expectedLinks = source.size;
  const submitted = input.links.map(link => link?.cableId);
  if (!uniqueIds(submitted) || submitted.some(id => !source.has(id))) {
    error('queue-obs-coverage', '线缆不得重复或借用未核对的其他线缆');
  } else if (submitted.length !== source.size) unknown('queue-obs-coverage', '缺少部分线缆的端口或队列材料');
  const evidence = new Map();
  for (const item of material.evidence || []) {
    if (token(item?.id)) evidence.set(item.id, evidence.has(item.id) ? null : item);
  }
  const proof = input.evidenceIds.map(id => evidence.get(id));
  if (proof.some(item => !item)) error('queue-obs-proof', '采集或队列清单证据引用不存在或不唯一');
  else if (proof.some(item => item.result !== 'pass' || !base.evidenceIds.includes(item.id)) ||
      !['capacity', 'network'].every(category => proof.some(item => item.category === category))) {
    unknown('queue-obs-proof', '引用同次双端计数已关联的网络和容量证据，并保留队列清单与采集口径');
    return finish();
  }
  if (input.binding == null) {
    unknown('queue-obs-binding', '补齐证据后生成当前运行、端口和队列快照');
    return finish();
  }
  if (!same(input.binding, binding(c, material))) error('queue-obs-binding', '证据或双端计数与当前填报不一致');
  if (report.issues.some(issue => issue.severity === 'error')) return finish();

  for (const link of input.links) {
    const id = link.cableId, reference = source.get(id);
    if (!fields(link, ['cableId', 'a', 'b'])) {
      error('queue-obs-link', '每根线缆仅填写对应的两个物理端口', [id]);
      continue;
    }
    for (const side of ['a', 'b']) {
      const port = link[side], basePort = reference[side], scope = [id, basePort.portId];
      if (!fields(port, ['portId', 'basis', 'samples', 'expectedQueueIds', 'queues']) ||
          port.portId !== basePort.portId || port.basis !== 'openconfig-physical-interface') {
        error('queue-obs-port', '仅接受同一物理端口的 OpenConfig 接口计数，排除聚合口或子接口', scope);
        continue;
      }
      const portData = series(port.samples, basePort.samples, PORT_COUNTERS, false,
        (severity, code, message) => note(severity, code, message, scope));
      const identity = {cableId: id, portId: port.portId};
      report.portRows.push({...identity, basis: port.basis, discardScope: 'interface-in-out-discards',
        matched: !!portData, status: portData ? '端口区间声明齐备' : '端口区间待补', metrics: portData});
      if (!uniqueIds(port.expectedQueueIds) || !list(port.queues) ||
          port.expectedQueueIds.length > MAX_QUEUES_PER_PORT || port.queues.length > MAX_QUEUES_PER_PORT) {
        error('queue-obs-inventory', '出口队列目录须为唯一队列ID清单，每端最多128条', scope);
        continue;
      }
      const expected = new Set(port.expectedQueueIds), queueIds = port.queues.map(queue => queue?.id);
      if (!uniqueIds(queueIds) || queueIds.some(queueId => !expected.has(queueId))) {
        error('queue-obs-queue', '队列不存在于本端出口队列清单或重复登记', scope);
        continue;
      }
      // Keep the declared inventory even if a queue was not captured.
      report.portRows.at(-1).expectedQueueIds = [...expected];
      if (!expected.size || queueIds.length !== expected.size) {
        const absent = [...expected].filter(queueId => !queueIds.includes(queueId));
        unknown('queue-obs-inventory', expected.size ?
          '缺少所列出口队列采集：' + absent.slice(0, 8).join('、') : '补齐非空出口队列目录，不能以空清单证明覆盖', scope);
      }
      for (const queue of port.queues) {
        const queueScope = [...scope, queue.id];
        if (!fields(queue, ['id', 'basis', 'occupancyBasis', 'samples']) ||
            queue.basis !== 'openconfig-egress-queue' || queue.occupancyBasis !== 'sampled-occupancy-bytes') {
          error('queue-obs-queue', '仅支持出口队列丢弃和同次字节占用采样，禁止借用未知窗口的历史水位', queueScope);
          continue;
        }
        const data = series(queue.samples, basePort.samples, QUEUE_COUNTERS, true,
          (severity, code, message) => note(severity, code, message, queueScope));
        report.queueRows.push({...identity, queueId: queue.id, basis: queue.basis, occupancyBasis: queue.occupancyBasis,
          discardScope: 'egress-queue-overrun-or-aqm', matched: !!data,
          status: data ? '队列采样声明齐备' : '队列采样待补', metrics: data});
      }
    }
  }
  return finish();
}

function series(samples, base, keys, occupancy, note) {
  const fail = (level, code, message) => {
    note(level, code, message);
    return null;
  };
  if (!list(samples) || samples.length !== base.length) {
    return fail('unknown', 'queue-obs-gap', '补齐与双端字节采样一致的点数，缺测不能补零');
  }
  const intervals = [], maxima = new Map(), parsed = [];
  let peak = 0n, previousUsed = 0n;
  const allowed = ['boundaryMs', 'observedMs', 'epoch', 'state', 'reason', ...keys, ...(occupancy ? ['occupancyBytes'] : [])];
  for (const [i, sample] of samples.entries()) {
    if (!fields(sample, allowed) || sample.boundaryMs !== base[i].boundaryMs) {
      return fail('error', 'queue-obs-alignment', '申报边界、顺序或字段与同次字节采样不一致');
    }
    if (sample.state === 'missing') {
      const clean = token(sample.reason) && ['observedMs', 'epoch', 'occupancyBytes', ...keys].every(k => sample[k] == null);
      return fail(clean ? 'unknown' : 'error', 'queue-obs-gap', clean ?
        '存在缺测点（' + sample.reason + '），留空待补' : '缺测点只填写采样边界和原因');
    }
    if (sample.state !== 'observed' || sample.observedMs !== base[i].observedMs || !token(sample.epoch) || sample.reason != null) {
      return fail('error', 'queue-obs-alignment', '采用同一物理端口的同步快照时间，并填写本采集流的计数世代');
    }
    const values = keys.map(key => network.counter(sample[key]));
    const used = occupancy ? network.counter(sample.occupancyBytes) : 0n;
    if (values.includes(null) || used === null) {
      return fail('error', 'queue-obs-counter', '计数和采样占用须为规范的64位无符号十进制字符串');
    }
    if (used > peak) peak = used;
    if (i && (sample.epoch !== samples[i - 1].epoch || values.some((value, j) => value < parsed[i - 1][j]))) {
      return fail('unknown', 'queue-obs-reset', '计数世代变化或计数回退，须重新采集连续区间');
    }
    parsed.push(values);
    if (!i) { previousUsed = used; continue; }
    const elapsedMs = sample.observedMs - samples[i - 1].observedMs;
    const interval = {startMs: base[i - 1].boundaryMs, endMs: sample.boundaryMs, elapsedMs};
    for (const [j, key] of keys.entries()) {
      const delta = values[j] - parsed[i - 1][j];
      interval[key + 'Delta'] = String(delta);
      if (key !== 'txPkts' && key !== 'rxPkts') continue;
      const rate = {n: delta * 1000n, d: BigInt(elapsedMs)};
      const previous = maxima.get(key);
      if (!previous || rate.n * previous.d > previous.n * rate.d) maxima.set(key, rate);
      interval[key === 'txPkts' ? 'txPps' : 'rxPps'] = recovery.number(rate);
    }
    if (occupancy) interval.boundarySamplePeakBytes = String(used > previousUsed ? used : previousUsed);
    previousUsed = used;
    intervals.push(interval);
  }
  const totals = Object.fromEntries(keys.map((key, i) => [key, String(parsed.at(-1)[i] - parsed[0][i])]));
  return occupancy ? {intervals, droppedPkts: totals.droppedPkts, sampledPeakOccupancyBytes: String(peak)} :
    {intervals, maxTxPps: recovery.number(maxima.get('txPkts')), maxRxPps: recovery.number(maxima.get('rxPkts')),
      txDiscards: totals.txDiscards, rxDiscards: totals.rxDiscards};
}

const api = {SCHEMA, MAX_POINTS, sampleCount, binding, audit, withdraw};
root.GoldenDBCnSharedQueueObservations = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis === 'undefined' ? window : globalThis);
