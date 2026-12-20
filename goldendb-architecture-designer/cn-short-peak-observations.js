/* Scoped fine TX windows and reset-scoped queue watermarks. No event or wire-peak certification. */
(function (root) {
'use strict';

const json = root.GoldenDBDnMatching || (typeof module === 'object' && module.exports ? require('./dn-capacity-matching.js') : null);
const counters = root.GoldenDBCnNetworkObservations || (typeof module === 'object' && module.exports ? require('./cn-network-observations.js') : null);
const recovery = root.GoldenDBCnRecoveryAudit || (typeof module === 'object' && module.exports ? require('./cn-recovery-audit.js') : null);
const SCHEMA = 'goldendb-cn-short-peak-observations-v1';
const MAX_POINTS = 10000;
const token = x => typeof x === 'string' && x.length > 0 && x.length <= 160 && x.trim() === x;
const list = x => Array.isArray(x) && Object.keys(x).length === x.length;
const whole = x => Number.isSafeInteger(x) && x >= 0;
const fields = (x, allowed) => x !== null && typeof x === 'object' && !Array.isArray(x) &&
  Object.keys(x).every(key => allowed.includes(key));
const same = (a, b) => json.canonical(a ?? null) === json.canonical(b ?? null);
const compare = (a, b) => a.n * b.d - b.n * a.d;
const size = x => list(x) ? x.length : 0;
const windowKey = x => JSON.stringify([x?.cableId, x?.fromPortId, x?.windowStartMs, x?.windowEndMs]);

function sampleCount(input) {
  return list(input?.windows) ? input.windows.reduce((n, w) => n + size(w?.samples) + 2 * size(w?.watermarks), 0) : 0;
}

function binding(c, material) {
  const input = c.shortPeakObservations;
  const ids = new Set(list(input?.evidenceIds) ? input.evidenceIds : []);
  const cables = new Set((list(input?.windows) ? input.windows : []).map(w => w?.cableId));
  const select = section => (list(section?.links) ? section.links : []).filter(link => cables.has(link?.cableId));
  return JSON.parse(json.canonical({
    design: material.design ?? null, caseId: c.id, scenario: c.scenario, run: c.sharedLinkObservations?.run ?? null,
    linkSamples: select(c.sharedLinkObservations), queueSamples: select(c.sharedQueueObservations),
    submitted: input?.windows ?? null,
    evidence: (material.evidence || []).filter(item => ids.has(item?.id))
  }));
}

function indexWindows(rows) {
  const byWindow = new Map();
  for (const row of rows || []) {
    if (!row.matched) continue;
    for (const interval of row.metrics?.intervals || []) {
      const key = windowKey({cableId:row.cableId, fromPortId:row.portId,
        windowStartMs:interval.startMs, windowEndMs:interval.endMs});
      if (!byWindow.has(key)) byWindow.set(key, []);
      byWindow.get(key).push({...interval, queueId:row.queueId});
    }
  }
  return byWindow;
}
function withdraw(report, reason) {
  if (!report) return;
  report.declarationsMatched = false;
  report.status = '未评估（' + reason + '）';
  for (const row of report.rows) {
    row.rates = null;
    row.watermarks = [];
    row.portWindow = null;
    row.queueWindows = [];
    row.missingQueueIds = [];
  }
}

function audit(c, material, parent) {
  const input = c?.shortPeakObservations;
  if (input == null) return null;
  const report = {status:'未评估', declarationsMatched:false, issues:[], rows:[], authenticated:false,
    instantPeakValidated:false, eventDetectionValidated:false, lossValidated:false, canDeploy:false, appliedToSizing:false};
  const note = (severity, code, message, scope = []) => report.issues.push({
    severity, code, message, path: ['case ' + c.id, 'shortPeakObservations', ...scope].join(' / ')
  });
  const finish = () => {
    if (report.issues.some(issue => issue.severity === 'error')) withdraw(report, '短区间材料冲突');
    else if (!report.issues.length) {
      report.declarationsMatched = true;
      report.status = '所列短区间和清理窗口声明齐备，未认证';
    } else report.status = '短区间或高水位材料待补';
    return report;
  };
  if (!fields(input, ['schema','binding','run','evidenceIds','windows']) || input.schema !== SCHEMA ||
      !fields(input.run, ['id','start','end']) || !list(input.windows) || input.windows.length > 1000 ||
      !list(input.evidenceIds) || !input.evidenceIds.every(token) || new Set(input.evidenceIds).size !== input.evidenceIds.length) {
    note('error','peak-fields','检查短区间版本、运行窗口、采集清单和证据引用');
    return finish();
  }
  if (sampleCount(input) > MAX_POINTS) {
    note('unknown','peak-budget','短区间采样及水位读数超过10000点，不输出部分结果');
    return finish();
  }
  const base = c.sharedLinkObservations, ports = parent?.sharedLinkReport;
  const queueBase = c.sharedQueueObservations, queues = parent?.sharedQueueReport;
  if (!ports?.countersMatched || !list(base?.links)) {
    note('unknown','peak-parent','先补齐共享线缆双端计数');
    return finish();
  }
  if (!same(input.run, base.run)) {
    note('error','peak-run','短区间须与共享线缆双端计数同次、同起止');
    return finish();
  }
  if (!input.windows.length) note('unknown','peak-window','至少选择一个已核对的原始采样区间');
  const evidence = new Map();
  for (const item of material.evidence || []) {
    if (token(item?.id)) evidence.set(item.id, evidence.has(item.id) ? null : item);
  }
  const proof = input.evidenceIds.map(id => evidence.get(id));
  if (proof.some(item => !item)) note('error','peak-proof','采集、清理或设备证据不存在或不唯一');
  else if (proof.some(item => item.result !== 'pass' || !base.evidenceIds.includes(item.id)) ||
      !['network','capacity'].every(category => proof.some(item => item.category === category))) {
    note('unknown','peak-proof','关联本次线缆计数的网络、容量证据和设备清理原始资料');
  }
  if (input.binding == null) note('unknown','peak-binding','按同次采集、队列和证据生成绑定');
  else if (!same(input.binding, binding(c, material))) note('error','peak-binding','原始采集、证据或短区间已变更');
  if (report.issues.length) return finish();

  const linkById = new Map(base.links.map(link => [link.cableId, link]));
  const queueByLink = new Map((list(queueBase?.links) ? queueBase.links : []).map(link => [link.cableId, link]));
  const inventories = new Map((queues?.portRows || []).map(row =>
    [JSON.stringify([row.cableId,row.portId]),row.expectedQueueIds || []]));
  const portWindows = indexWindows(queues?.portRows);
  const queueWindows = indexWindows(queues?.queueRows);
  const seen = new Set();
  for (const window of input.windows) {
    if (!fields(window,['cableId','fromPortId','windowStartMs','windowEndMs','maxIntervalUs','maxTimingErrorUs','timeErrorUs','samples','watermarks']) ||
        !token(window.cableId) || !token(window.fromPortId) || !whole(window.windowStartMs) ||
        !whole(window.windowEndMs) || window.windowEndMs <= window.windowStartMs ||
        !list(window.watermarks) || window.watermarks.length > 128 || seen.has(windowKey(window))) {
      note('error','peak-window','窗口、方向或队列清单无效，禁止同一方向重复登记原始区间');
      continue;
    }
    seen.add(windowKey(window));
    const scope = [window.cableId, window.fromPortId, window.windowStartMs + '–' + window.windowEndMs + ' ms'];
    const issue = (severity, code, message, id) => note(severity, code, message, id ? [...scope,id] : scope);
    const link = linkById.get(window.cableId);
    const side = ['a','b'].find(end => link?.[end]?.portId === window.fromPortId);
    const port = side && link[side];
    const index = port?.samples.findIndex((sample, i, samples) =>
      sample.boundaryMs === window.windowStartMs && samples[i + 1]?.boundaryMs === window.windowEndMs) ?? -1;
    if (index < 0) {
      issue('error','peak-window-identity','须引用同一发送物理口的一对相邻原始采样边界');
      continue;
    }
    const first = port.samples[index], last = port.samples[index + 1];
    const duration = (last.observedMs - first.observedMs) * 1000;
    if (!whole(duration) || !duration) {
      issue('unknown','peak-resolution','原始窗口超出可精确换算的微秒范围');
      continue;
    }
    const rates = auditSamples(window, first, last, duration, port.speedMbps, issue);
    const queuePort = queueByLink.get(window.cableId)?.[side];
    const key = windowKey(window);
    const portInterval = (portWindows.get(key) || []).find(row => row.elapsedMs * 1000 === duration);
    const queueIntervals = (queueWindows.get(key) || []).filter(row => row.elapsedMs * 1000 === duration);
    const captured = new Set(queueIntervals.map(row=>row.queueId));
    const declared = inventories.get(JSON.stringify([window.cableId,window.fromPortId])) || [];
    const missingQueueIds = declared.filter(id=>!captured.has(id));
    const marks = auditWatermarks(window, queuePort, index, duration, captured, issue);
    const portWindow = portInterval ? {txDiscards:portInterval.txDiscardsDelta} : null;
    const sameWindowQueues = queueIntervals.map(row => ({queueId:row.queueId, droppedPkts:row.droppedPktsDelta,
      boundarySamplePeakBytes:row.boundarySamplePeakBytes}));
    report.rows.push({cableId:window.cableId, fromPortId:window.fromPortId, windowStartMs:window.windowStartMs,
      windowEndMs:window.windowEndMs, durationUs:duration, timeErrorUs:window.timeErrorUs ?? null,
      rates, watermarks:marks, portWindow, queueWindows:sameWindowQueues, missingQueueIds});
  }
  return finish();
}

function auditSamples(window, first, last, duration, speedMbps, issue) {
  const {maxIntervalUs, maxTimingErrorUs, timeErrorUs, samples} = window;
  if (![maxIntervalUs,maxTimingErrorUs,timeErrorUs].every(whole) || timeErrorUs > maxTimingErrorUs ||
      maxIntervalUs <= 2 * maxTimingErrorUs || maxIntervalUs >= duration || !list(samples) || samples.length < 3) {
    issue('unknown','peak-resolution','提供至少两个短区间，并声明小于原窗口的采样间隔上限和时间误差');
    return null;
  }
  let previous = null, peak = null, lowerPeak = null;
  const intervals = [];
  for (const [i, sample] of samples.entries()) {
    const allowed = ['boundaryUs','observedUs','epoch','txOctets','state','reason'];
    if (!fields(sample,allowed) || !whole(sample.boundaryUs) || sample.boundaryUs > duration ||
        (previous && sample.boundaryUs <= previous.boundaryUs)) {
      issue('error','peak-sample','采样边界非法、重复或倒序');
      return null;
    }
    if (sample.state === 'missing') {
      const clean = token(sample.reason) && [sample.observedUs,sample.epoch,sample.txOctets].every(value => value == null);
      issue(clean?'unknown':'error','peak-gap',clean?'短区间缺测（'+sample.reason+'）':'缺测点仅填写边界和原因');
      return null;
    }
    const tx = counters.counter(sample.txOctets);
    if (sample.state !== 'observed' || !whole(sample.observedUs) || !token(sample.epoch) || tx === null || sample.reason != null) {
      issue('error','peak-sample','实采时刻、世代及64位发送计数格式无效');
      return null;
    }
    if (sample.epoch !== first.epoch || (previous && tx < previous.tx)) {
      issue('unknown','peak-reset','计数世代变化或回退，撤销本区间结果');
      return null;
    }
    const endpoint = i === 0 ? {at:0, tx:first.txOctets} :
      i === samples.length - 1 ? {at:duration, tx:last.txOctets} : null;
    if (endpoint && (sample.boundaryUs !== endpoint.at || sample.observedUs !== endpoint.at)) {
      issue('unknown','peak-gap','细采样须完整覆盖原始实采窗口首尾');
      return null;
    }
    if (endpoint && sample.txOctets !== endpoint.tx) {
      issue('error','peak-ledger','细采样首末计数与原始计数不一致');
      return null;
    }
    if (Math.abs(sample.observedUs - sample.boundaryUs) + timeErrorUs > maxTimingErrorUs) {
      issue('unknown','peak-clock','采样偏差与时钟误差之和超过允许值');
      return null;
    }
    if (previous) {
      const dt = sample.observedUs - previous.observedUs, width = sample.boundaryUs - previous.boundaryUs;
      if (dt <= 2 * timeErrorUs || width <= 2 * maxTimingErrorUs || Math.max(dt,width) > maxIntervalUs) {
        issue('unknown','peak-gap','实际或申报间隔超限，或短到无法区分时间误差');
        return null;
      }
      const bytes = tx - previous.tx, bits = bytes * 8n;
      const average = {n:bits,d:BigInt(dt)*1000n};
      const lower = {n:bits,d:(BigInt(dt)+2n*BigInt(timeErrorUs))*1000n};
      if (compare(lower,{n:BigInt(speedMbps),d:1000n}) > 0n) {
        issue('unknown','peak-line-rate','保守平均下界仍高于协商线速，核对计数及时间基准');
        return null;
      }
      if (!peak || compare(average,peak)>0n) peak=average;
      if (!lowerPeak || compare(lower,lowerPeak)>0n) lowerPeak=lower;
      intervals.push({startUs:previous.observedUs,endUs:sample.observedUs,txOctetDelta:String(bytes),
        txAverageGbps:recovery.number(average), txAverageLowerBoundGbps:recovery.number(lower)});
    }
    previous = {boundaryUs:sample.boundaryUs, observedUs:sample.observedUs, tx};
  }
  return {intervals,maxObservedAverageGbps:recovery.number(peak),maxAverageLowerBoundGbps:recovery.number(lowerPeak)};
}

function auditWatermarks(window, port, index, duration, matchedQueues, issue) {
  const rows = [], ids = new Set();
  if (!window.watermarks.length) issue('unknown','peak-watermark','未提交本区间的设备队列高水位材料');
  for (const mark of window.watermarks) {
    if (!fields(mark,['queueId','basis','beforeEpoch','clearEpoch','readEpoch','clearOffsetUs','readOffsetUs','afterClearBytes','highWaterBytes']) ||
        !token(mark.queueId) || ids.has(mark.queueId) || mark.basis !== 'reset-scoped-hardware-watermark-bytes') {
      issue('error','peak-watermark','仅接受唯一队列的清理窗口硬件字节高水位');
      continue;
    }
    ids.add(mark.queueId);
    if (!list(port?.queues)) {
      issue('unknown','peak-queue','补齐该物理端口的出口队列目录',mark.queueId);
      continue;
    }
    const queue = port.queues.find(q => q?.id === mark.queueId);
    if (!queue) {
      issue('error','peak-queue','队列不属于该物理发送端口已登记的出口队列',mark.queueId);
      continue;
    }
    if (!matchedQueues.has(mark.queueId)) {
      issue('unknown','peak-queue','先补齐该出口队列的原始采样',mark.queueId);
      continue;
    }
    if (![mark.beforeEpoch,mark.clearEpoch,mark.readEpoch].every(token) || mark.beforeEpoch === mark.clearEpoch ||
        mark.clearEpoch !== mark.readEpoch || mark.clearOffsetUs !== 0 || mark.readOffsetUs !== duration) {
      issue('unknown','peak-clear-window','清理须发生在窗口起点，读取须发生在终点，且需证明清理世代在期间连续',mark.queueId);
      continue;
    }
    const baseline = counters.counter(mark.afterClearBytes), high = counters.counter(mark.highWaterBytes);
    if (baseline === null || high === null) {
      issue('error','peak-watermark','清理后基准及高水位须为规范无符号64位字节字符串',mark.queueId);
      continue;
    }
    const a = counters.counter(queue.samples[index].occupancyBytes), b = counters.counter(queue.samples[index + 1].occupancyBytes);
    const boundaryPeak = a > b ? a : b;
    if (high < baseline || high < boundaryPeak) {
      issue('error','peak-watermark-ledger','硬件高水位低于清理后基准或边界采样，核对窗口、队列与单位',mark.queueId);
      continue;
    }
    rows.push({queueId:mark.queueId, afterClearBytes:String(baseline), highWaterBytes:String(high),
      boundarySamplePeakBytes:String(boundaryPeak), aboveBoundarySamples:high > boundaryPeak && high > baseline});
  }
  return rows;
}

const api = {SCHEMA, MAX_POINTS, sampleCount, binding, audit, withdraw};
root.GoldenDBCnShortPeakObservations = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis === 'undefined' ? window : globalThis);
