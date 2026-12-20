/* Declared interface lineage and directed physical link sharing in one fault run. */
(function (root) {
'use strict';

const json = root.GoldenDBDnMatching || (typeof module === 'object' && module.exports ? require('./dn-capacity-matching.js') : null);
const SCHEMA = 'goldendb-cn-network-mapping-v1';
const MAX_ROWS = 2000;
const MAX_STEPS = 20000;
const LAYERS = new Map([
  ['physical', []], ['bond', ['physical']],
  ['vlan', ['physical', 'bond']], ['tunnel', ['physical', 'bond', 'vlan']]
]);
const token = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && value.trim() === value;
const source = value => typeof value === 'string' && value.length <= 2048 && value.trim().length > 0;
const list = value => Array.isArray(value) && Object.keys(value).length === value.length;
const ids = value => list(value) && value.every(token) && new Set(value).size === value.length;
const fields = (value, allowed) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).every(key => allowed.includes(key));
const physical = material => material?.connectivity?.routing?.physical;
const byId = (items, max) => list(items) && items.length <= max && ids(items.map(item => item?.id))
  ? new Map(items.map(item => [item.id, item])) : null;

function binding(caseData, context, material) {
  const input = caseData.networkMapping;
  return JSON.parse(json.canonical({
    caseId: caseData.id, hostIds: context.hostIds, lost: caseData.unavailableHostIds,
    targetVersion: material.design?.targetVersion, physical: physical(material),
    run: caseData.resourceObservations?.run, evidenceIds: input?.evidenceIds,
    interfaces: input?.interfaces, uses: input?.uses
  }));
}

function withdraw(report, reason) {
  if (!report) return;
  report.declarationsMatched = false;
  report.status = '未评估（' + reason + '）';
  report.interfaces = [];
  report.uses = [];
  report.sharedLinks = [];
  report.sharedDirectionCount = null;
}

function audit(caseData, context, material, parent) {
  const input = caseData?.networkMapping;
  if (input == null) return null;
  const report = {
    status: '未评估', issues: [], interfaces: [], uses: [], sharedLinks: [], sharedDirectionCount: null,
    declarationsMatched: false, sharedCapacityValidated: false, instantPeakValidated: false,
    pathFailoverValidated: false, collectionCertified: false, authenticated: false, canDeploy: false
  };
  const note = (severity, code, message) => report.issues.push({
    severity, code, path: 'case ' + caseData.id + ' / networkMapping', message
  });
  const error = (code, message) => note('error', code, message);
  const unknown = (code, message) => note('unknown', code, message);
  const finish = () => {
    if (!report.issues.length) {
      report.declarationsMatched = true;
      report.status = '所列路径映射声明一致，未认证';
      report.sharedDirectionCount = report.sharedLinks.length;
    } else withdraw(report, '网络映射条件未齐');
    return report;
  };

  if (!fields(input, ['schema', 'binding', 'run', 'evidenceIds', 'interfaces', 'uses']) ||
      input.schema !== SCHEMA || !list(input.interfaces) || !list(input.uses) ||
      !fields(input.run, ['id', 'start', 'end']) || !ids(input.evidenceIds)) {
    error('net-map-fields', '核对版本、同次窗口、证据、接口及路径使用项字段');
    return finish();
  }
  if (input.interfaces.length > MAX_ROWS || input.uses.length > MAX_ROWS || input.evidenceIds.length > MAX_ROWS) {
    unknown('net-map-budget', '接口、路径或证据超出单情景2000项核对上限');
    return finish();
  }
  if (!parent?.declarationsMatched || !input.interfaces.length || !input.uses.length) {
    unknown('net-map-parent', '补齐同次联合资源观测及非空接口、路径使用清单');
    return finish();
  }
  const run = caseData.resourceObservations.run;
  if (!token(input.run.id) || json.canonical(input.run) !== json.canonical(run)) {
    error('net-map-run', '网络映射须与联合资源观测使用同一运行ID及起止时刻');
    return finish();
  }

  const inventory = physical(material);
  const ports = byId(inventory?.ports, 5000), paths = byId(inventory?.paths, 5000);
  const cables = byId(inventory?.cables, 5000), transits = byId(inventory?.transits, 5000);
  const switches = byId(inventory?.switches, 1000);
  if (inventory?.schema !== 'goldendb-network-physical-v1' ||
      !token(inventory.targetVersion) || inventory.targetVersion !== material.design?.targetVersion ||
      inventory.review?.coverage !== 'declared-complete' || !source(inventory.review?.source) ||
      !ports || !paths || !cables || !transits || !switches ||
      !ids(context?.hostIds) || !ids(caseData.unavailableHostIds)) {
    unknown('net-map-inventory', '补齐与目标版本一致的物理端口、交换机、线缆及路径目录');
    return finish();
  }
  if (input.binding == null) unknown('net-map-binding', '按当前情景、目录和映射重新生成快照');
  else if (json.canonical(input.binding) !== json.canonical(binding(caseData, context, material))) {
    error('net-map-binding', '目录、运行窗口或映射已变更，核对原始资料后重新生成快照');
  }
  const evidence = byId(material.evidence, 5000);
  if (input.evidenceIds.some(id => !evidence?.has(id))) {
    error('net-map-proof', '证据引用不存在或不唯一');
  } else if (!input.evidenceIds.length || input.evidenceIds.some(id =>
    evidence.get(id).category !== 'network' || evidence.get(id).result !== 'pass' || !caseData.evidenceIds?.includes(id))) {
    unknown('net-map-proof', '关联本情景的网络证据，注明接口清单、端口及路径的采集来源');
  }
  if (report.issues.length) return finish();

  const inventoryById = byId(input.interfaces, MAX_ROWS);
  const useById = byId(input.uses, MAX_ROWS);
  if (!inventoryById || !useById) {
    error('net-map-id', '接口ID与路径使用ID须分别在情景内唯一');
    return finish();
  }
  const live = new Set(context.hostIds);
  for (const lost of caseData.unavailableHostIds) live.delete(lost);
  const resolved = new Map(), declaredPorts = new Set(), members = new Set();
  for (const [kind, lowerKinds] of LAYERS) {
    for (const item of input.interfaces.filter(item => item.kind === kind)) {
      const lower = (list(item.lowerIds) ? item.lowerIds : []).map(id => resolved.get(id));
      const baseFields = ['id', 'hostId', 'kind', 'lowerIds'];
      const extraFields = {physical: ['portId'], bond: ['mode', 'activeMemberId'], vlan: ['vlanId'], tunnel: ['tunnelType']};
      if (!fields(item, [...baseFields, ...extraFields[kind]]) || !live.has(item.hostId) || !ids(item.lowerIds) ||
          lower.some(x => !x || x.hostId !== item.hostId || !lowerKinds.includes(x.kind))) {
        error('net-map-lineage', '接口 ' + item.id + ' 的宿主机、下层接口或字段无效');
        continue;
      }

      let portIds = [...new Set(lower.flatMap(x => x.portIds))];
      let egressPortIds = [...new Set(lower.flatMap(x => x.egressPortIds))];
      if (kind === 'physical') {
        const port = ports.get(item.portId);
        if (lower.length || port?.owner?.kind !== 'host' || port.owner.id !== item.hostId ||
            declaredPorts.has(port.id) || !source(port.source)) {
          error('net-map-port', '接口 ' + item.id + ' 须使用唯一且归属本宿主机的物理口');
          continue;
        }
        declaredPorts.add(port.id);
        portIds = [port.id];
        egressPortIds = port.state === 'up' ? [port.id] : [];
      } else if (kind === 'bond') {
        const active = resolved.get(item.activeMemberId);
        if (lower.length < 2 || item.lowerIds.some(id => members.has(id)) ||
            !['active-backup', '802.3ad'].includes(item.mode) ||
            (item.mode === 'active-backup' ? !item.lowerIds.includes(item.activeMemberId) : item.activeMemberId != null)) {
          error('net-map-bond', 'bond ' + item.id + ' 需至少两个专属物理成员；仅主备模式填写当前活动成员');
          continue;
        }
        item.lowerIds.forEach(id => members.add(id));
        if (item.mode === 'active-backup') egressPortIds = active.egressPortIds;
      } else if (lower.length !== 1 || (kind === 'vlan'
        ? !Number.isInteger(item.vlanId) || item.vlanId < 1 || item.vlanId > 4094
        : !['vxlan', 'gre'].includes(item.tunnelType))) {
        error('net-map-overlay', '接口 ' + item.id + ' 需一个下层，VLAN ID须为1–4094，隧道类型为vxlan或gre');
        continue;
      }
      resolved.set(item.id, {id: item.id, hostId: item.hostId, kind, lowerIds: item.lowerIds, portIds, egressPortIds});
    }
  }
  if (resolved.size !== input.interfaces.length && !report.issues.length) error('net-map-kind', '发现未支持的接口类型');
  if (report.issues.length) return finish();

  const cablePorts = new Map();
  for (const cable of cables.values()) {
    for (const portId of [cable.aPortId, cable.bPortId]) {
      cablePorts.set(portId, (cablePorts.get(portId) || 0) + 1);
    }
  }
  const usages = new Map(), distinctUses = new Set(), usedPaths = new Map();
  let steps = 0;
  for (const use of input.uses) {
    const iface = resolved.get(use.interfaceId), path = paths.get(use.pathId);
    if (list(path?.segments)) steps += path.segments.length;
    if (steps > MAX_STEPS) {
      unknown('net-map-budget', '有向路径段累计超过20000，不输出部分结果');
      return finish();
    }
    const useKey = list(path?.segments) ? json.canonical([use.interfaceId, path.segments]) : null;
    if (!fields(use, ['id', 'interfaceId', 'pathId']) || !iface || members.has(iface.id) ||
        !list(path?.segments) || !path.segments.length || !source(path.source) || distinctUses.has(useKey)) {
      error('net-map-use', '路径使用项 ' + use.id + ' 引用错误、重复或直接使用了bond成员');
      continue;
    }
    distinctUses.add(useKey);
    const sourcePort = path.segments[0]?.fromPortId;
    if (!iface.egressPortIds.includes(sourcePort)) {
      error('net-map-egress', '路径使用项 ' + use.id + ' 未从该接口的可用物理出口出发');
      continue;
    }

    if (!usedPaths.has(path.id)) usedPaths.set(path.id, tracePath(path, ports, cables, transits, switches, live, cablePorts));
    const links = usedPaths.get(path.id);
    if (!links) {
      error('net-map-path', '路径 ' + path.id + ' 的端口、链路方向、状态、连续性或交换机归属不匹配，或物理口重复登记为多条线缆');
      continue;
    }
    report.uses.push({id: use.id, interfaceId: iface.id, pathId: path.id, sourcePortId: sourcePort});
    for (const link of links) {
      const key = JSON.stringify([link.cableId, link.fromPortId, link.toPortId]);
      if (!usages.has(key)) usages.set(key, {...link, useIds: []});
      usages.get(key).useIds.push(use.id);
    }
  }
  report.interfaces = [...resolved.values()];
  report.sharedLinks = [...usages.values()].filter(link => link.useIds.length > 1);
  return finish();
}

function tracePath(path, ports, cables, transits, switches, live, cablePorts) {
  const links = [];
  let current = path.segments[0]?.fromPortId, previousKind = 'transit';
  const visited = new Set([current]);
  const networkId = ports.get(current)?.networkId;
  for (const segment of path.segments) {
    if (!fields(segment, ['kind', 'id', 'fromPortId', 'toPortId'])) return null;
    const from = ports.get(segment.fromPortId), to = ports.get(segment.toPortId);
    const cable = segment.kind === 'cable' ? cables.get(segment.id) : null;
    const transit = segment.kind === 'transit' ? transits.get(segment.id) : null;
    if (!from || current !== from.id || to?.id == null || visited.has(to.id) ||
        !networkId || from.networkId !== networkId || to.networkId !== networkId ||
        ![from, to, cable || transit].every(entry => entry?.state === 'up' && source(entry.source)) ||
        segment.kind === previousKind) return null;
    for (const port of [from, to]) {
      if (port.owner?.kind === 'switch' && !source(switches.get(port.owner.id)?.source)) return null;
    }
    const fromSwitch = from.owner?.kind === 'switch' ? from.owner.id : null;
    const toSwitch = to.owner?.kind === 'switch' ? to.owner.id : null;
    if (cable) {
      const forward = cable.aPortId === from.id && cable.bPortId === to.id;
      const reverse = cable.bPortId === from.id && cable.aPortId === to.id;
      if ((!forward && !reverse) || (fromSwitch && fromSwitch === toSwitch) ||
          cablePorts.get(from.id) !== 1 || cablePorts.get(to.id) !== 1) return null;
      if (fromSwitch && toSwitch) links.push({cableId: cable.id, fromPortId: from.id, toPortId: to.id});
    } else if (!transit || !fromSwitch || fromSwitch !== toSwitch || transit.switchId !== fromSwitch ||
        transit.fromPortId !== from.id || transit.toPortId !== to.id || transit.networkId !== networkId) return null;
    previousKind = segment.kind;
    current = to.id;
    visited.add(current);
  }
  const target = ports.get(current)?.owner;
  const validTarget = target?.kind === 'host' ? live.has(target.id) : ['router', 'external'].includes(target?.kind);
  return previousKind === 'cable' && validTarget ? links : null;
}

const api = {SCHEMA, audit, binding, withdraw};
root.GoldenDBCnNetworkMapping = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis === 'undefined' ? window : globalThis);
