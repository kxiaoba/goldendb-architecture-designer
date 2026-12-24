/* Same-run local whole-disk counters and host I/O lower bounds. */
(function (root) {
'use strict';

const json = root.GoldenDBDnMatching || (typeof module === 'object' ? require('./dn-capacity-matching.js') : null);
const recovery = root.GoldenDBCnRecoveryAudit || (typeof module === 'object' ? require('./cn-recovery-audit.js') : null);
const envelope = root.GoldenDBCnEnvelope || (typeof module === 'object' ? require('./cn-execution-envelope.js') : null);
const network = root.GoldenDBCnNetworkObservations || (typeof module === 'object' ? require('./cn-network-observations.js') : null);
const storageMapping = root.GoldenDBCnStorageMapping || (typeof module === 'object' ? require('./cn-storage-mapping.js') : null);
const SCHEMA = 'goldendb-cn-storage-observations-v1';
const HOST_BASIS = 'listed-local-disks-read-write';
const MAX_DEVICES = 2000;
const MAX_POINTS = 10000;
const COUNTERS = ['readCompleted', 'writeCompleted', 'readSectors', 'writeSectors'];
const METRICS = ['ioTotalIOPS', 'ioTotalMiBps'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = value => Array.isArray(value) && Object.keys(value).length === value.length;
const token = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && value.trim() === value;
const nonnegative = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const same = (left, right) => json.canonical(left ?? null) === json.canonical(right ?? null);
const exceeds = (ratio, limit) => {
  const threshold = recovery.exact(limit);
  return ratio.n * threshold.d > threshold.n * ratio.d;
};

function hostMetrics(caseData) {
  const metrics = caseData.resourceObservations?.metrics;
  return Array.isArray(metrics) ? metrics.filter(item => item?.targetType === 'host' && METRICS.includes(item.metric)) : [];
}

function binding(caseData) {
  return JSON.parse(json.canonical({
    parentBinding: caseData.resourceObservations?.binding ?? null,
    run: caseData.resourceObservations?.run ?? null,
    metrics: hostMetrics(caseData),
    hostBasis: caseData.storageObservations?.hostBasis ?? null,
    inventory: caseData.storageObservations?.inventory ?? null
  }));
}

function templateCases(material) {
  const copy = JSON.parse(JSON.stringify(material));
  for (const caseData of copy.cnEnvelope?.failover?.cases || []) {
    if (caseData.storageObservations !== undefined) continue;
    caseData.storageObservations = {
      schema: SCHEMA, binding: null, run: {id: null, start: null, end: null},
      hostBasis: null, inventory: {sourceEvidenceId: null, devices: [], mapping: null},
      evidenceIds: [], observations: []
    };
  }
  return copy;
}

function sampleCount(input) {
  return Array.isArray(input?.observations)
    ? input.observations.reduce((total, item) => total + (Array.isArray(item?.samples) ? item.samples.length : 0), 0)
    : 0;
}

function withdraw(report, reason) {
  if (!report) return;
  report.declarationsMatched = false;
  report.observedDevices = 0;
  report.hostWindows = [];
  report.status = '未评估（' + reason + '）';
  storageMapping.withdraw(report.mappingReport, reason);
  for (const row of report.rows) {
    row.matched = false;
    row.maxAverageIops = null;
    row.maxAverageMiBps = null;
    row.intervals = [];
    row.status = report.status;
  }
}

function evidenceIndex(material) {
  const index = new Map();
  for (const item of Array.isArray(material?.evidence) ? material.evidence : []) {
    if (!token(item?.id)) continue;
    index.set(item.id, index.has(item.id) ? null : item);
  }
  return index;
}

function deriveRates(delta, begin, end) {
  const start = recovery.exact(begin);
  const finish = recovery.exact(end);
  const elapsedNumerator = finish.n * start.d - start.n * finish.d;
  const elapsedDenominator = finish.d * start.d;
  return {
    iops: {n: delta.operations * elapsedDenominator, d: elapsedNumerator},
    mibps: {n: delta.sectors * 512n * elapsedDenominator, d: elapsedNumerator * 1048576n}
  };
}

function readCounters(sample) {
  return COUNTERS.map(key => network.counter(sample[key]));
}

function inventoryDevices(input, context, material, caseData, fields, note, report) {
  if (!fields(input, ['sourceEvidenceId', 'devices', 'mapping'], 'storage-inventory')) return null;
  if (!list(input.devices) || input.devices.length > MAX_DEVICES) {
    note('error', 'storage-inventory', '整盘目录须为不超过 2000 项的清单');
    return null;
  }
  const ids = context?.hostIds;
  const lost = caseData.unavailableHostIds;
  if (!list(ids) || !ids.every(token) || new Set(ids).size !== ids.length || !list(lost) ||
      !lost.every(id => ids.includes(id)) || new Set(lost).size !== lost.length) {
    note('unknown', 'storage-host-scope', '当前主机或失效范围未明确');
    return null;
  }
  const liveHosts = new Set(ids.filter(id => !lost.includes(id)));
  if (!liveHosts.size || !input.devices.length) {
    note('unknown', 'storage-inventory', '缺少幸存主机整盘目录');
    return null;
  }
  const physical = new Map();
  const physicalIds = new Set();
  for (const host of Array.isArray(material?.topology?.hosts) ? material.topology.hosts : []) {
    if (!liveHosts.has(host?.id)) continue;
    if (!token(host.physicalId) || physical.has(host.id) || physicalIds.has(host.physicalId)) {
      note('unknown', 'storage-host-identity', '幸存宿主机物理身份缺失或重复');
      return null;
    }
    physical.set(host.id, host.physicalId);
    physicalIds.add(host.physicalId);
  }
  if (physical.size !== liveHosts.size) {
    note('unknown', 'storage-host-identity', '缺少幸存宿主机物理身份');
    return null;
  }

  const devices = new Map();
  const kernelNames = new Set();
  const kernelNumbers = new Set();
  const listedHosts = new Set();
  for (const item of input.devices) {
    if (!fields(item, ['assetId', 'hostId', 'physicalHostId', 'kernelName', 'majorMinor', 'kind'], 'storage-device')) continue;
    if (!token(item.assetId) || !token(item.kernelName) ||
        typeof item.majorMinor !== 'string' || !/^(0|[1-9][0-9]{0,6}):(0|[1-9][0-9]{0,6})$/.test(item.majorMinor) ||
        !liveHosts.has(item.hostId) || item.physicalHostId !== physical.get(item.hostId)) {
      note('error', 'storage-device', '设备身份、major:minor 或所属幸存物理主机不符');
      continue;
    }
    if (item.kind !== 'local-whole-disk') {
      note('unknown', 'storage-layer', '仅核对显式声明的本地整盘，其他设备层次需要专门映射');
      continue;
    }
    const assetKey = item.assetId.toLowerCase();
    const nameKey = JSON.stringify([item.hostId, item.kernelName]);
    const numberKey = JSON.stringify([item.hostId, item.majorMinor]);
    if (devices.has(assetKey) || kernelNames.has(nameKey) || kernelNumbers.has(numberKey)) {
      note('error', 'storage-alias', '目录中物理设备、内核设备名或 major:minor 重复');
      continue;
    }
    devices.set(assetKey, item);
    kernelNames.add(nameKey);
    kernelNumbers.add(numberKey);
    listedHosts.add(item.hostId);
  }
  if (devices.size !== input.devices.length || listedHosts.size !== liveHosts.size) {
    note('unknown', 'storage-inventory-coverage', '须为每个幸存宿主机列明本次统计的本地整盘');
    return null;
  }
  report.expectedDevices = devices.size;
  return devices;
}

function matchedHostWindows(caseData, hostId) {
  const rows = hostMetrics(caseData).filter(metric => metric.targetId === hostId);
  const iops = rows.find(row => row.metric === 'ioTotalIOPS');
  const mibps = rows.find(row => row.metric === 'ioTotalMiBps');
  if (rows.length !== 2 || iops?.unit !== 'IOPS' || mibps?.unit !== 'MiB/s' ||
      !list(iops.samples) || !list(mibps.samples) || iops.samples.length !== mibps.samples.length ||
      iops.samples.length < 2 || iops.samples.length > 1000) return null;
  for (let index = 0; index < iops.samples.length; index++) {
    const left = iops.samples[index];
    const right = mibps.samples[index];
    if (!object(left) || !object(right) || !nonnegative(left.startSeconds) || !nonnegative(left.endSeconds) ||
        left.endSeconds <= left.startSeconds || left.startSeconds !== (index ? iops.samples[index - 1].endSeconds : 0) ||
        left.startSeconds !== right.startSeconds || left.endSeconds !== right.endSeconds ||
        !nonnegative(left.value) || !nonnegative(right.value)) return null;
  }
  return {iops: iops.samples, mibps: mibps.samples};
}

function audit(caseData, context, material, parentReport) {
  const report = {
    issues: [], rows: [], hostWindows: [], status: '未评估', expectedDevices: null, observedDevices: 0,
    declarationsMatched: false, collectionCertified: false, instantPeakValidated: false,
    storageBottleneckValidated: false, authenticated: false, canDeploy: false, canRecover: false,
    detail: '仅核对本次声明的本地整盘采集、区间均值及宿主机同桶峰值下界。'
  };
  const note = (severity, code, message, location) => report.issues.push({
    ...location,
    severity, code, path: 'case ' + (token(caseData?.id) ? caseData.id : '?') + ' / storageObservations', message
  });
  const fields = (value, allowed, code) => {
    if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) {
      note('error', code, '块设备观测字段无效');
      return false;
    }
    return true;
  };
  const input = caseData?.storageObservations;
  if (input == null) {
    note('unknown', 'storage-missing', '缺少同次本地整盘清单与计数采集');
    return report;
  }
  if (!fields(input, ['schema', 'binding', 'run', 'hostBasis', 'inventory', 'evidenceIds', 'observations'], 'storage-fields')) return report;
  if (input.schema !== SCHEMA) note('error', 'storage-schema', '块设备观测版本不匹配');
  if (!parentReport?.declarationsMatched) note('unknown', 'storage-parent', '上层联合资源条件未齐');
  if (input.hostBasis !== HOST_BASIS) note('unknown', 'storage-basis', '宿主机 I/O 峰值须声明采用目录内同一批整盘的读写口径');
  if (input.binding == null) note('unknown', 'storage-binding', '缺少本次设备目录和宿主机 I/O 区间绑定');
  else {
    try {
      if (!same(input.binding, binding(caseData))) note('error', 'storage-binding', '设备目录或宿主机 I/O 区间已变更，须重建同次观测');
    } catch {
      note('error', 'storage-binding', '块设备绑定不是有效的有限 JSON');
    }
  }
  let duration = null;
  if (fields(input.run, ['id', 'start', 'end'], 'storage-run')) {
    const start = envelope.instant(input.run.start);
    const end = envelope.instant(input.run.end);
    if (!token(input.run.id) || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      note('unknown', 'storage-run', '须提供同次运行 ID 和 UTC 起止');
    } else {
      duration = (end - start) / 1000;
      if (!same(input.run, caseData.resourceObservations?.run) || !same(input.run, caseData.jointServices?.run)) {
        note('error', 'storage-run', '块设备、宿主机及联合服务须同次同窗口');
      }
    }
  }

  const evidence = evidenceIndex(material);
  const checkCapacity = (ids, common) => {
    if (!list(ids) || !ids.length || !ids.every(token) || new Set(ids).size !== ids.length) {
      note('unknown', 'storage-proof', '须提供完整的容量或逐盘阈值依据');
      return;
    }
    const parentIds = caseData.resourceObservations?.evidenceIds;
    if (ids.some(id => !evidence.get(id))) {
      note('error', 'storage-proof', '证据引用不存在或不唯一');
    } else if (ids.some(id => evidence.get(id).result !== 'pass') ||
               !ids.some(id => evidence.get(id).category === 'capacity' && (!common || (Array.isArray(parentIds) && parentIds.includes(id))))) {
      note('unknown', 'storage-proof', '缺少有效的同次容量证据或逐盘阈值依据');
    }
  };

  if (input.inventory?.sourceEvidenceId == null) note('unknown', 'storage-inventory-proof', '须提供设备清单来源证据');
  else {
    const source = evidence.get(input.inventory.sourceEvidenceId);
    if (!source) note('error', 'storage-inventory-proof', '设备清单来源证据不存在或不唯一');
    else if (source.category !== 'inventory' || source.result !== 'pass') {
      note('unknown', 'storage-inventory-proof', '设备清单须引用已通过的资产清单证据');
    }
  }
  checkCapacity(input.evidenceIds, true);
  const devices = inventoryDevices(input.inventory, context, material, caseData, fields, note, report);
  if (!devices) return report;
  if (input.inventory.mapping != null) {
    report.mappingReport = storageMapping.audit(input.inventory.mapping, devices);
    for (const issue of report.mappingReport.issues) note(issue.severity, issue.code, issue.message);
    if (report.issues.length) {
      withdraw(report, '存储映射条件未齐');
      return report;
    }
  }
  if (!list(input.observations) || input.observations.length > MAX_DEVICES || sampleCount(input) > MAX_POINTS) {
    note('unknown', 'storage-budget', '每情景最多 2000 盘和 10000 个计数点');
    withdraw(report, '块设备采样超限');
    return report;
  }
  if (!input.observations.length) {
    note('unknown', 'storage-observations-missing', '缺少设备目录对应的采样');
    withdraw(report, '缺少块设备采样');
    return report;
  }

  const used = new Map();
  const hostDeltas = new Map(), deviceCounts = new Map();
  for (const [index,item] of input.observations.entries()) {
    const before = report.issues.length;
    if (!fields(item, ['assetId', 'policyEvidenceIds', 'limitIops', 'limitMiBps', 'samples'], 'storage-observation')) continue;
    const device = token(item.assetId) ? devices.get(item.assetId.toLowerCase()) : null;
    if (!device || device.assetId !== item.assetId) {
      note('error', 'storage-device-coverage', '第 '+(index+1)+' 条采样设备不在目录中或身份写法不符');
      continue;
    }
    if (used.has(device.assetId)) {
      note('error', 'storage-device-coverage', '主机 '+device.hostId+' 整盘 '+device.assetId+' 第 '+
        used.get(device.assetId)+'、'+(index+1)+' 条记录重复', {hostId:device.hostId});
      continue;
    }
    used.set(device.assetId,index+1);
    deviceCounts.set(device.hostId, (deviceCounts.get(device.hostId) || 0) + 1);
    const row = {
      ...device, matched: false, intervals: [], intervalCount: 0, maxAverageIops: null, maxAverageMiBps: null,
      status: '未评估', detail: '区间均值 = 完成计数差÷秒，或扇区差×512÷2^20÷秒。'
    };
    report.rows.push(row);
    checkCapacity(item.policyEvidenceIds, false);
    const limitsValid = nonnegative(item.limitIops) && nonnegative(item.limitMiBps);
    if (!limitsValid) note('unknown', 'storage-limits', '须提供逐盘读写 IOPS 与 MiB/s 实测阈值');
    const windows = matchedHostWindows(caseData, device.hostId);
    if (!windows || (duration !== null && windows.iops.at(-1).endSeconds !== duration)) {
      note('unknown', 'storage-host-windows', '宿主机 IOPS 与 MiB/s 须采用同一完整窗口及时间桶');
      continue;
    }
    if (!list(item.samples) || item.samples.length !== windows.iops.length + 1) {
      note('unknown', 'storage-sample-count', '设备计数边界须逐点覆盖宿主机所有时间桶');
      continue;
    }
    const points = [];
    for (const [index, sample] of item.samples.entries()) {
      if (!fields(sample, ['tSeconds', 'majorMinor', 'counterEpoch', ...COUNTERS], 'storage-sample')) continue;
      const expectedTime = index ? windows.iops[index - 1].endSeconds : 0;
      const counters = readCounters(sample);
      if (sample.tSeconds !== expectedTime) {
        note('error', 'storage-sample', '主机 ' + device.hostId + ' 整盘 ' + device.assetId + ' 第 ' + (index+1) + ' 个计数边界与主机区间不一致',
          {hostId:device.hostId, start:windows.iops[index-1]?.startSeconds, end:expectedTime});
        continue;
      }
      if (sample.majorMinor !== device.majorMinor || counters.some(value => value === null)) {
        note('error', 'storage-sample', '设备 major:minor 或无符号 64 位十进制计数不符');
        continue;
      }
      if (!token(sample.counterEpoch)) {
        note('unknown', 'storage-epoch', '须记录本次启动和设备挂接对应的计数代次');
        continue;
      }
      points.push({time: sample.tSeconds, epoch: sample.counterEpoch, counters});
    }
    if (points.length !== item.samples.length) continue;

    const deltas = [];
    const intervals = [];
    let maxAverageIops = 0;
    let maxAverageMiBps = 0;
    for (let index = 1; index < points.length; index++) {
      const previous = points[index - 1];
      const current = points[index];
      if (current.epoch !== previous.epoch || current.counters.some((value, key) => value < previous.counters[key])) {
        note('unknown', 'storage-reset', '计数回退或采集代次变更。请核对设备重挂、重启或计数重置后重新采集',
          {hostId:device.hostId, start:previous.time, end:current.time});
        break;
      }
      const [reads, writes, readSectors, writeSectors] = current.counters.map((value, key) => value - previous.counters[key]);
      const delta = {operations: reads + writes, sectors: readSectors + writeSectors};
      const rates = deriveRates(delta, previous.time, current.time);
      const averageIops = recovery.number(rates.iops);
      const averageMiBps = recovery.number(rates.mibps);
      if (averageIops === null || averageMiBps === null) {
        note('unknown', 'storage-rate-range', '区间速率超出可显示范围');
        break;
      }
      if (limitsValid && (exceeds(rates.iops, item.limitIops) || exceeds(rates.mibps, item.limitMiBps))) {
        const exceeded = [exceeds(rates.iops, item.limitIops) ? 'IOPS' : '', exceeds(rates.mibps, item.limitMiBps) ? 'MiB/s' : ''];
        note('unknown', 'storage-over-limit', '主机 ' + device.hostId + ' 整盘 ' + device.assetId + ' 区间 ' +
          previous.time + '–' + current.time + ' 秒 ' + exceeded.filter(Boolean).join('、') + ' 均值超过逐盘阈值',
          {hostId:device.hostId, start:previous.time, end:current.time,
            metric:exceeded.every(Boolean)?null:exceeded[0]?'IOPS':'吞吐 MiB/s'});
      }
      deltas.push(delta);
      intervals.push({
        startSeconds: previous.time, endSeconds: current.time, averageIops, averageMiBps,
        iopsExact: {n: String(rates.iops.n), d: String(rates.iops.d)},
        mibpsExact: {n: String(rates.mibps.n), d: String(rates.mibps.d)}
      });
      maxAverageIops = Math.max(maxAverageIops, averageIops);
      maxAverageMiBps = Math.max(maxAverageMiBps, averageMiBps);
    }
    if (report.issues.length !== before) continue;
    Object.assign(row, {matched: true, intervals, intervalCount: intervals.length, maxAverageIops, maxAverageMiBps});
    let aggregate = hostDeltas.get(device.hostId);
    if (!aggregate) {
      aggregate = deltas.map(() => ({operations: 0n, sectors: 0n}));
      hostDeltas.set(device.hostId, aggregate);
    }
    deltas.forEach((delta, index) => {
      aggregate[index].operations += delta.operations;
      aggregate[index].sectors += delta.sectors;
    });
  }
  for (const device of devices.values()) {
    if (!used.has(device.assetId)) note('error', 'storage-device-coverage', '主机 ' + device.hostId + ' 缺少整盘 ' + device.assetId + ' 的记录', {hostId:device.hostId});
  }
  if (report.issues.length === 0) {
    for (const [hostId, deltas] of hostDeltas) {
      const windows = matchedHostWindows(caseData, hostId);
      deltas.forEach((delta, index) => {
        const interval = windows.iops[index];
        const rates = deriveRates(delta, interval.startSeconds, interval.endSeconds);
        for (const [metric, rate, peak] of [['IOPS',rates.iops,interval.value],['吞吐 MiB/s',rates.mibps,windows.mibps[index].value]]) {
          if (exceeds(rate, peak)) {
            note('error', 'storage-host-lower-bound', '宿主机 ' + hostId + ' 区间 ' + interval.startSeconds + '–' +
              interval.endSeconds + ' 秒 ' + metric + ' 峰值低于目录内整盘均值之和',
              {hostId, start:interval.startSeconds, end:interval.endSeconds, metric});
          } else {
            report.hostWindows.push({hostId, count:deviceCounts.get(hostId), start:interval.startSeconds,
              end:interval.endSeconds, metric, average:recovery.number(rate), peak});
          }
        }
      });
    }
  }
  if (report.issues.length) {
    withdraw(report, '块设备条件未齐');
    return report;
  }
  report.declarationsMatched = true;
  report.observedDevices = report.rows.length;
  report.status = '本地整盘区间均值声明满足';
  for (const row of report.rows) row.status = report.status;
  return report;
}

const api = {SCHEMA, HOST_BASIS, MAX_POINTS, binding, templateCases, sampleCount, deriveRates, withdraw, audit};
root.GoldenDBCnStorageObservations = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
