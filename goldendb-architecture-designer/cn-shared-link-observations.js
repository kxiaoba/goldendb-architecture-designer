/* Declared physical inter-switch counter intervals. Neither wire utilization nor loss certification. */
(function (root) {
'use strict';

const json = root.GoldenDBDnMatching || (typeof module === 'object' && module.exports ? require('./dn-capacity-matching.js') : null);
const env = root.GoldenDBCnEnvelope || (typeof module === 'object' && module.exports ? require('./cn-execution-envelope.js') : null);
const network = root.GoldenDBCnNetworkObservations || (typeof module === 'object' && module.exports ? require('./cn-network-observations.js') : null);
const recovery = root.GoldenDBCnRecoveryAudit || (typeof module === 'object' && module.exports ? require('./cn-recovery-audit.js') : null);
const SCHEMA = 'goldendb-cn-shared-link-observations-v1';
const MAX_POINTS = 10000;
const MAX_LINKS = 1000;
const token = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && value.trim() === value;
const list = value => Array.isArray(value) && Object.keys(value).length === value.length;
const whole = value => Number.isSafeInteger(value) && value >= 0;
const fields = (value, allowed) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).every(key => allowed.includes(key));
const same = (a, b) => json.canonical(a ?? null) === json.canonical(b ?? null);
const physical = material => material?.connectivity?.routing?.physical;
const compare = (a, b) => a.n * b.d - b.n * a.d;

function sampleCount(input) {
  return list(input?.links) ? input.links.reduce((n, link) =>
    n + [link?.a, link?.b].reduce((total, endpoint) =>
      total + (list(endpoint?.samples) ? endpoint.samples.length : 0), 0), 0) : 0;
}

function binding(c, material) {
  const input = c.sharedLinkObservations;
  const proofIds = new Set(list(input?.evidenceIds) ? input.evidenceIds : []);
  const linkIds = new Set(list(input?.links) ? input.links.map(link => link?.cableId) : []);
  const cables = (physical(material)?.cables || []).filter(cable => linkIds.has(cable?.id));
  const ports = new Set(cables.flatMap(cable => [cable.aPortId, cable.bPortId]));
  return JSON.parse(json.canonical({
    design: material.design, id: c.id, scenario: c.scenario,
    mapping: c.networkMapping?.binding ?? null, resourceRun: c.resourceObservations?.run ?? null,
    jointRun: c.jointServices?.run ?? null,
    evidence: (material.evidence || []).filter(item => proofIds.has(item?.id)),
    cables, ports: (physical(material)?.ports || []).filter(port => ports.has(port?.id)),
    run: input?.run, maxSkewMs: input?.maxSkewMs, maxIntervalMs: input?.maxIntervalMs, links: input?.links
  }));
}

function withdraw(report, reason, keepCoverage = false) {
  if (!report) return;
  report.declarationsMatched = false;
  report.countersMatched = false;
  if (!keepCoverage) report.coverage = [];
  report.status = '未评估（' + reason + '）';
  for (const row of report.rows) {
    row.intervals = [];
    row.maxTxGbps = null;
    row.maxPeerRxGbps = null;
    row.maxCounterRatioPct = null;
    row.withinPolicy = null;
    row.status = report.status;
  }
}

function audit(c, material, parent) {
  const input = c?.sharedLinkObservations;
  const map = parent?.networkMappingReport;
  const matchedMapping = parent?.declarationsMatched && map?.declarationsMatched;
  if (input == null && !(matchedMapping && map.sharedLinks.length)) return null;
  const report = {
    status: '未评估', issues: [], rows: [], coverage: [], expectedLinks: null,
    declarationsMatched: false, countersMatched: false, authenticated: false, instantPeakValidated: false,
    wireUtilizationValidated: false, lossValidated: false, sharedCapacityValidated: false, canDeploy: false
  };
  const note = (severity, code, message, cableId) => report.issues.push({
    severity, code, message, path: 'case ' + c.id + ' / sharedLinkObservations' + (cableId ? ' / ' + cableId : '')
  });
  const error = (code, message, id) => note('error', code, message, id);
  const unknown = (code, message, id) => note('unknown', code, message, id);
  const invalid = () => {
    withdraw(report, '共享链路采集条件未齐', true);
    return report;
  };

  if (matchedMapping) {
    const shared = new Map();
    const uses = new Map((map.uses || []).map(use => [use.id, use]));
    for (const link of map.sharedLinks) {
      const key = JSON.stringify([link.cableId, link.fromPortId, link.toPortId]);
      if (!shared.has(key)) shared.set(key, {...link, useIds: new Set()});
      for (const id of link.useIds || []) shared.get(key).useIds.add(id);
    }
    const cables = new Set([...shared.values()].map(link => link.cableId));
    report.expectedLinks = cables.size;
    for (const cable of (physical(material)?.cables || []).filter(item => cables.has(item.id))) {
      for (const [fromPortId, toPortId] of [[cable.aPortId, cable.bPortId], [cable.bPortId, cable.aPortId]]) {
        const link = shared.get(JSON.stringify([cable.id, fromPortId, toPortId]));
        const useIds = [...(link?.useIds || [])];
        report.coverage.push({cableId: cable.id, fromPortId, toPortId, sharedDirection: !!link,
          useIds, pathIds: [...new Set(useIds.map(id => uses.get(id)?.pathId).filter(Boolean))]});
      }
    }
    if (input == null) {
      for (const id of cables) unknown('shared-obs-missing-link', '缺少本次共享线缆双端采集，不能补零', id);
      return invalid();
    }
  }

  if (!fields(input, ['schema', 'binding', 'run', 'maxSkewMs', 'maxIntervalMs', 'evidenceIds', 'links']) ||
      input.schema !== SCHEMA || !fields(input.run, ['id', 'start', 'end']) || !list(input.links) ||
      input.links.length > MAX_LINKS || !list(input.evidenceIds) || !input.evidenceIds.every(token) ||
      new Set(input.evidenceIds).size !== input.evidenceIds.length) {
    error('shared-obs-fields', '核对共享链路格式、窗口、证据和物理线缆清单');
    return invalid();
  }
  if (sampleCount(input) > MAX_POINTS) {
    unknown('shared-obs-budget', '共享链路计数超过10000点，不输出部分结果');
    return invalid();
  }
  if (!matchedMapping) {
    unknown('shared-obs-parent', '先补齐同次联合资源和有向物理链路映射');
    return invalid();
  }
  const shared = new Set(map.sharedLinks.map(link => link.cableId));
  report.expectedLinks = shared.size;
  if (!shared.size) {
    if (input.links.length) error('shared-obs-coverage', '所列映射未识别共享线缆，请核对路径后重新登记');
    else unknown('shared-obs-coverage', '本次所列路径未识别共享线缆，缺少可核对对象');
    return invalid();
  }

  const duration = env.instant(input.run.end) - env.instant(input.run.start);
  if (!token(input.run.id) || !whole(duration) || duration === 0) unknown('shared-obs-run', '填写同次运行ID和UTC起止时间');
  else if (!same(input.run, c.resourceObservations?.run) || !same(input.run, c.jointServices?.run) ||
           !same(input.run, c.networkMapping?.run)) {
    error('shared-obs-run', '共享线缆须与联合资源、服务测量及物理映射同次同窗口');
  }
  if (!whole(input.maxSkewMs) || !whole(input.maxIntervalMs) || input.maxIntervalMs <= 2 * input.maxSkewMs) {
    unknown('shared-obs-clock-policy', '填写经核对的最大对时误差和采样间隔，间隔上限须大于两倍允许偏差');
  }
  if (input.binding == null) unknown('shared-obs-binding', '补齐原始依据后生成线缆、窗口和计数绑定');

  const proofs = input.evidenceIds.map(id => {
    const records = (material.evidence || []).filter(item => item?.id === id);
    return records.length === 1 ? records[0] : null;
  });
  if (proofs.some(item => !item)) error('shared-obs-proof', '计数、协商速率或阈值证据不存在或不唯一');
  else if (proofs.some(item => item.result !== 'pass') ||
           !proofs.some(item => item.category === 'network' && c.networkMapping.evidenceIds.includes(item.id)) ||
           !proofs.some(item => item.category === 'capacity' && c.resourceObservations.evidenceIds.includes(item.id))) {
    unknown('shared-obs-proof', '引用本次物理映射的网络证据和联合资源的容量证据，保留对时、采集和阈值依据');
  }
  const submitted = new Set(input.links.map(link => link?.cableId));
  if (submitted.size !== input.links.length || [...submitted].some(id => !shared.has(id))) {
    error('shared-obs-coverage', '按物理线缆 ID 填写，不能重复登记或借用其他物理口、聚合口和逻辑别名');
  }
  for (const id of shared) {
    if (!submitted.has(id)) unknown('shared-obs-coverage', '缺少所列共享线缆的双端采集，不能补零', id);
  }
  if (report.issues.length) return invalid();
  if (!same(input.binding, binding(c, material))) {
    error('shared-obs-binding', '目录、计数或证据已变更，核对原始资料后重新绑定');
    return invalid();
  }

  const cables = new Map(physical(material).cables.map(cable => [cable.id, cable]));
  const policy = {duration, maxSkewMs: input.maxSkewMs, maxIntervalMs: input.maxIntervalMs};
  for (const link of input.links) {
    const id = link.cableId, cable = cables.get(id);
    if (!fields(link, ['cableId', 'basis', 'a', 'b']) || link.basis !== 'if-mib-hc-physical' || !cable ||
        !fields(link.a, ['portId', 'speedMbps', 'duplex', 'clockErrorMs', 'txLimitPct', 'samples']) ||
        !fields(link.b, ['portId', 'speedMbps', 'duplex', 'clockErrorMs', 'txLimitPct', 'samples']) ||
        link.a.portId !== cable.aPortId || link.b.portId !== cable.bPortId) {
      error('shared-obs-identity', '计数必须来自该线缆 A、B 物理端口的 IF-MIB 高容量计数', id);
      continue;
    }
    if (!whole(link.a.speedMbps) || !link.a.speedMbps || link.a.speedMbps !== link.b.speedMbps ||
        [link.a, link.b].some(end => end.duplex !== 'full' || !whole(end.clockErrorMs) ||
          typeof end.txLimitPct !== 'number' || !Number.isFinite(end.txLimitPct) || end.txLimitPct <= 0 || end.txLimitPct > 100)) {
      unknown('shared-obs-line-policy', '核对双端一致的固定全双工协商速率、时钟误差和两个方向的 TX 百分比上限', id);
      continue;
    }
    const endpoint = end => counters(end.samples, end.clockErrorMs, policy,
      (level, code, message) => note(level, code, end.portId + '：' + message, id));
    const a = endpoint(link.a), b = endpoint(link.b);
    if (!a || !b) continue;
    if (a.length !== b.length || a.some((point, i) => point.boundary !== b[i].boundary ||
        Math.abs(point.time - b[i].time) + link.a.clockErrorMs + link.b.clockErrorMs > policy.maxSkewMs)) {
      unknown('shared-obs-pairing', '双端采样边界不一致或计入时钟误差后超出对时容差', id);
      continue;
    }
    const forward = direction(id, link.a, link.b, a, b, map);
    const reverse = direction(id, link.b, link.a, b, a, map);
    if ([forward, reverse].some(row => row.impossible)) {
      unknown('shared-obs-reference', '字节速率超出所填线速，核对速率、采样时间、计数层次与计数重置', id);
      continue;
    }
    for (const row of [forward, reverse]) {
      delete row.impossible;
      report.rows.push(row);
    }
  }
  if (report.issues.length) return invalid();
  report.countersMatched = true;
  report.declarationsMatched = report.rows.every(row => row.withinPolicy);
  report.status = report.declarationsMatched ? '双端计数和方向阈值声明满足，未认证' : '有方向超出区间平均阈值，待排查';
  for (const row of report.rows.filter(row => !row.withinPolicy)) {
    unknown('shared-obs-threshold', row.fromPortId + ' → ' + row.toPortId + ' 区间平均 TX 计数占比超过申报上限', row.cableId);
  }
  return report;
}

function counters(samples, clockErrorMs, policy, note) {
  if (!list(samples) || samples.length < 2) {
    note('unknown', 'shared-obs-samples', '每端至少提供覆盖整个申报窗口的起止计数');
    return null;
  }
  const result = [];
  let previous = null;
  for (const [index, sample] of samples.entries()) {
    if (!fields(sample, ['boundaryMs', 'observedMs', 'state', 'epoch', 'txOctets', 'rxOctets', 'reason']) ||
        !whole(sample.boundaryMs) || sample.boundaryMs > policy.duration ||
        (previous && sample.boundaryMs <= previous.boundary)) {
      note('error', 'shared-obs-point', '采样边界非法、倒序、重叠或超出申报窗口');
      return null;
    }
    if (sample.state === 'missing') {
      const clean = token(sample.reason) && [sample.observedMs, sample.epoch, sample.txOctets, sample.rxOctets].every(value => value == null);
      note(clean ? 'unknown' : 'error', clean ? 'shared-obs-gap' : 'shared-obs-point',
        clean ? '存在缺测采样点（' + sample.reason + '），保留空值' : '缺测点仅填写申报边界和原因');
      return null;
    }
    const tx = network.counter(sample.txOctets), rx = network.counter(sample.rxOctets);
    if (sample.state !== 'observed' || !Number.isSafeInteger(sample.observedMs) || !token(sample.epoch) ||
        tx === null || rx === null || sample.reason != null) {
      note('error', 'shared-obs-point', '计数须为规范64位无符号十进制字符串，并填写实采时间和计数世代');
      return null;
    }
    if (Math.abs(sample.observedMs - sample.boundaryMs) + clockErrorMs > policy.maxSkewMs ||
        (!index && sample.boundaryMs !== 0) ||
        (index === samples.length - 1 && sample.boundaryMs !== policy.duration)) {
      note('unknown', 'shared-obs-window', '须覆盖申报窗口边界，实采时间与时钟误差须在容差内');
      return null;
    }
    if (previous) {
      const width = sample.boundaryMs - previous.boundary;
      if (width > policy.maxIntervalMs || width <= 2 * policy.maxSkewMs || sample.observedMs <= previous.time) {
        note('unknown', 'shared-obs-window', '采样间隔超限，或过短而无法分辨对时误差');
        return null;
      }
      if (sample.epoch !== previous.epoch || tx < previous.tx || rx < previous.rx) {
        note('unknown', 'shared-obs-reset', '计数世代变化或计数回退，重新采集连续区间');
        return null;
      }
    }
    previous = {boundary: sample.boundaryMs, time: sample.observedMs, epoch: sample.epoch, tx, rx};
    result.push(previous);
  }
  return result;
}

function direction(cableId, from, to, a, b, map) {
  const speed = BigInt(from.speedMbps);
  const threshold = recovery.exact(from.txLimitPct);
  const hundred = {n: 100n, d: 1n};
  let maxTx = {n: 0n, d: 1n}, maxRx = maxTx, maxPct = maxTx, impossible = false;
  const intervals = [];
  for (let i = 1; i < a.length; i++) {
    const txBits = (a[i].tx - a[i - 1].tx) * 8n;
    const rxBits = (b[i].rx - b[i - 1].rx) * 8n;
    const txMs = BigInt(a[i].time - a[i - 1].time), rxMs = BigInt(b[i].time - b[i - 1].time);
    const txGbps = {n: txBits, d: txMs * 1000000n}, rxGbps = {n: rxBits, d: rxMs * 1000000n};
    const pct = {n: txBits * 100n, d: txMs * 1000n * speed};
    const rxPct = {n: rxBits * 100n, d: rxMs * 1000n * speed};
    if (compare(pct, hundred) > 0n || compare(rxPct, hundred) > 0n) impossible = true;
    if (compare(txGbps, maxTx) > 0n) maxTx = txGbps;
    if (compare(rxGbps, maxRx) > 0n) maxRx = rxGbps;
    if (compare(pct, maxPct) > 0n) maxPct = pct;
    intervals.push({startMs: a[i - 1].boundary, endMs: a[i].boundary,
      txElapsedMs: Number(txMs), peerRxElapsedMs: Number(rxMs), txOctetDelta: String(txBits / 8n),
      peerRxOctetDelta: String(rxBits / 8n), txGbps: recovery.number(txGbps), peerRxGbps: recovery.number(rxGbps),
      counterRatioPct: recovery.number(pct)});
  }
  const withinPolicy = compare(maxPct, threshold) <= 0n;
  return {cableId, fromPortId: from.portId, toPortId: to.portId,
    sharedDirection: map.sharedLinks.some(link => link.cableId === cableId &&
      link.fromPortId === from.portId && link.toPortId === to.portId),
    speedMbps: from.speedMbps, txLimitPct: from.txLimitPct, intervals, impossible, withinPolicy,
    maxTxGbps: recovery.number(maxTx), maxPeerRxGbps: recovery.number(maxRx), maxCounterRatioPct: recovery.number(maxPct),
    status: withinPolicy ? '方向区间均值符合申报阈值' : '方向区间均值超过申报阈值'};
}

const api = {SCHEMA, MAX_POINTS, sampleCount, binding, audit, withdraw};
root.GoldenDBCnSharedLinkObservations = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis === 'undefined' ? window : globalThis);
