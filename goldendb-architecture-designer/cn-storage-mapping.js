/* Declared Linux block-device lineage for one fault scenario. */
(function (root) {
'use strict';

const SCHEMA = 'goldendb-cn-storage-mapping-v1';
const MAX_NODES = 2000;
const MAX_EDGES = 8000;
const MAX_LINEAGE_REFERENCES = 20000;
const BACKING_KINDS = new Map([
  ['whole-disk', []],
  ['lun-path', []],
  ['multipath', ['lun-path']],
  ['partition', ['whole-disk', 'multipath']],
  ['logical-volume', ['whole-disk', 'partition', 'multipath', 'logical-volume']]
]);
const token = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && value.trim() === value;
const list = value => Array.isArray(value) && Object.keys(value).length === value.length;
const key = (host, id) => JSON.stringify([host, id]);
const wwid = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_.:+-]{0,159}$/i.test(value);
const fields = (value, allowed) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).every(name => allowed.includes(name));

function withdraw(report, reason) {
  if (!report) return;
  report.declarationsMatched = false;
  report.status = '未评估（' + reason + '）';
  report.nodes = [];
  report.lunGroups = [];
  report.sharedLunCount = null;
}

function audit(input, devices) {
  const report = {
    status: '未评估', issues: [], nodes: [], lunGroups: [], sharedLunCount: null,
    declarationsMatched: false, sharedCapacityValidated: false, throughputValidated: false,
    pathFailoverValidated: false, authenticated: false, canDeploy: false
  };
  const add = (severity, code, message) => report.issues.push({severity, code, message});
  const error = (code, message) => add('error', code, message);
  const unknown = (code, message) => add('unknown', code, message);

  if (!fields(input, ['schema', 'nodes']) || input.schema !== SCHEMA || !list(input.nodes)) {
    error('storage-map-fields', '存储映射版本或节点清单无效');
    return report;
  }
  if (!input.nodes.length) {
    unknown('storage-map-empty', '缺少存储映射节点');
    return report;
  }
  if (input.nodes.length > MAX_NODES) {
    unknown('storage-map-budget', '存储映射超过 2000 节点预算');
    return report;
  }
  const expectedDisks = new Map([...devices.values()].map(disk => [disk.assetId, disk]));
  const liveHosts = new Set([...expectedDisks.values()].map(disk => disk.hostId));
  const nodes = new Map();
  const kernelNames = new Set();
  const deviceNumbers = new Set();
  const mappedDisks = new Set();
  const mapsByHost = new Set();
  const localWwids = new Set();
  const lunWwids = new Set();
  let edgeCount = 0;

  for (const item of input.nodes) {
    if (!fields(item, ['id', 'hostId', 'kernelName', 'majorMinor', 'kind', 'backingIds', 'assetId', 'wwid']) ||
        !token(item.id) || !liveHosts.has(item.hostId) || !token(item.kernelName) ||
        typeof item.majorMinor !== 'string' || !/^(0|[1-9][0-9]{0,6}):(0|[1-9][0-9]{0,6})$/.test(item.majorMinor) ||
        !list(item.backingIds) || !item.backingIds.every(token) || new Set(item.backingIds).size !== item.backingIds.length) {
      error('storage-map-node', '节点字段、宿主机、设备号或依赖清单无效');
      continue;
    }
    if (!BACKING_KINDS.has(item.kind)) {
      unknown('storage-map-kind', '设备层次需要专项映射');
      continue;
    }
    edgeCount += item.backingIds.length;
    if (edgeCount > MAX_EDGES) {
      unknown('storage-map-budget', '存储映射超过 8000 条依赖预算');
      return report;
    }
    const id = key(item.hostId, item.id);
    const kernel = key(item.hostId, item.kernelName);
    const number = key(item.hostId, item.majorMinor);
    if (nodes.has(id) || kernelNames.has(kernel) || deviceNumbers.has(number)) {
      error('storage-map-alias', '同一宿主机的节点 ID、设备名或设备号重复');
      continue;
    }
    nodes.set(id, item);
    kernelNames.add(kernel);
    deviceNumbers.add(number);
    if (item.kind === 'whole-disk') {
      const disk = expectedDisks.get(item.assetId);
      if (!disk || disk.hostId !== item.hostId || disk.kernelName !== item.kernelName ||
          disk.majorMinor !== item.majorMinor || mappedDisks.has(item.assetId)) {
        error('storage-map-inventory', '整盘节点须与本地计数目录逐一匹配');
      } else mappedDisks.add(item.assetId);
      if (item.wwid != null) {
        if (!wwid(item.wwid)) error('storage-map-wwid', '整盘 WWID 无效');
        else {
          const id = item.wwid.toLowerCase();
          if (localWwids.has(id)) error('storage-map-alias', '多个本地整盘使用同一个 WWID');
          localWwids.add(id);
        }
      }
    } else if (item.assetId != null) {
      error('storage-map-asset-layer', '整盘资产 ID 只用于本地整盘节点');
    }

    if (item.kind === 'lun-path' || item.kind === 'multipath') {
      if (!wwid(item.wwid)) {
        error('storage-map-wwid', 'LUN 路径及多路径设备须填写同一口径的 WWID');
      } else {
        const identity = item.wwid.toLowerCase();
        lunWwids.add(identity);
        if (item.kind === 'multipath') {
          const mapId = key(item.hostId, identity);
          if (mapsByHost.has(mapId)) error('storage-map-duplicate-lun-map', '同一宿主机的 WWID 出现多个多路径聚合设备');
          mapsByHost.add(mapId);
        }
      }
    } else if (item.kind !== 'whole-disk' && item.wwid != null) {
      error('storage-map-wwid-layer', '逻辑卷和分区的 LUN 身份须从依赖节点解析');
    }
  }
  if (mappedDisks.size !== expectedDisks.size) error('storage-map-inventory', '映射清单须包含本地计数目录内的全部整盘');
  const overlaps = [...expectedDisks.keys()].some(id => lunWwids.has(id.replace(/^wwid:/i, '').toLowerCase())) ||
    [...localWwids].some(id => lunWwids.has(id));
  if (overlaps) error('storage-map-local-lun-overlap', '同一 WWID 同时登记为本地计数整盘和 LUN');
  if (report.issues.length) return report;

  const dependents = new Map();
  const pending = new Map();
  const usedPaths = new Set();
  const queue = [];
  for (const [id, item] of nodes) {
    const allowed = BACKING_KINDS.get(item.kind);
    const count = item.backingIds.length;
    if ((!allowed.length && count !== 0) || (allowed.length && count === 0) || (item.kind === 'partition' && count !== 1)) {
      error('storage-map-edge-count', '设备层次与依赖数量不符');
    }
    pending.set(id, count);
    if (count === 0) queue.push(id);
    for (const backing of item.backingIds) {
      const targetId = key(item.hostId, backing);
      const target = nodes.get(targetId);
      if (!target || !allowed.includes(target.kind)) {
        error('storage-map-edge', '依赖节点必须存在于同一宿主机，且层次相容');
        continue;
      }
      if (item.kind === 'multipath') {
        if (item.wwid.toLowerCase() !== target.wwid.toLowerCase()) {
          error('storage-map-mixed-wwid', '同一多路径设备混入了其他 WWID 的路径');
        }
        if (usedPaths.has(targetId)) error('storage-map-path-reuse', '同一路径被多个聚合设备引用');
        usedPaths.add(targetId);
      }
      if (!dependents.has(targetId)) dependents.set(targetId, []);
      dependents.get(targetId).push(id);
    }
  }
  for (const [id, node] of nodes) {
    if (node.kind === 'lun-path' && !usedPaths.has(id)) error('storage-map-orphan-path', 'LUN 路径缺少对应的多路径聚合设备');
  }
  if (report.issues.length) return report;

  const lineage = new Map();
  let references = 0;
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index];
    const node = nodes.get(id);
    const physical = new Set();
    if (node.kind === 'whole-disk') physical.add('disk:' + node.assetId);
    else if (node.kind === 'lun-path') physical.add('lun:' + node.wwid.toLowerCase());
    else {
      for (const backing of node.backingIds) {
        for (const identity of lineage.get(key(node.hostId, backing))) physical.add(identity);
      }
    }
    references += physical.size;
    if (references > MAX_LINEAGE_REFERENCES) {
      unknown('storage-map-budget', '底层身份投影超过 20000 项预算');
      return report;
    }
    lineage.set(id, [...physical].sort());
    for (const dependent of dependents.get(id) || []) {
      const remaining = pending.get(dependent) - 1;
      pending.set(dependent, remaining);
      if (remaining === 0) queue.push(dependent);
    }
  }
  if (lineage.size !== nodes.size) {
    error('storage-map-cycle', '设备依赖存在循环，无法确定底层身份');
    return report;
  }

  const luns = new Map();
  for (const [id, item] of nodes) {
    report.nodes.push({
      hostId: item.hostId, id: item.id, kind: item.kind, kernelName: item.kernelName, majorMinor: item.majorMinor,
      backingIds: [...item.backingIds], physicalResources: lineage.get(id), countsForHostIo: item.kind === 'whole-disk'
    });
    if (item.kind === 'multipath') {
      const id = item.wwid.toLowerCase();
      if (!luns.has(id)) luns.set(id, []);
      luns.get(id).push({hostId: item.hostId, nodeId: item.id, pathCount: item.backingIds.length});
    }
  }
  report.lunGroups = [...luns].map(([id, attachments]) => ({wwid: id, attachments, shared: attachments.length > 1}));
  report.sharedLunCount = report.lunGroups.filter(lun => lun.shared).length;
  report.declarationsMatched = true;
  report.status = '存储映射声明一致';
  return report;
}

const api = {SCHEMA, audit, withdraw};
root.GoldenDBCnStorageMapping = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
