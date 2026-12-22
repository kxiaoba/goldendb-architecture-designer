/* Same-bucket diagnostic overlap for explicitly bound replication chains. */
(function (root) {
'use strict';

const json = root.GoldenDBDnMatching || (typeof module === 'object' && module.exports ? require('./dn-capacity-matching.js') : null);
const counters = root.GoldenDBCnNetworkObservations || (typeof module === 'object' && module.exports ? require('./cn-network-observations.js') : null);
const recovery = root.GoldenDBCnRecoveryAudit || (typeof module === 'object' && module.exports ? require('./cn-recovery-audit.js') : null);
const SCHEMA = 'goldendb-cn-bottleneck-review-v1';
const MAX_BUCKETS = 5000;
const token = x => typeof x === 'string' && x.trim() === x && x.length > 0 && x.length <= 160;
const list = x => Array.isArray(x) && Object.keys(x).length === x.length;
const arr = x => list(x) ? x : [];
const fields = (x, keys) => x !== null && typeof x === 'object' && !Array.isArray(x) &&
  Object.keys(x).every(key => keys.includes(key));
const unique = x => list(x) && x.every(token) && new Set(x).size === x.length;
const positive = x => typeof x === 'number' && Number.isFinite(x) && x > 0;
const same = (a,b) => json.canonical(a ?? null) === json.canonical(b ?? null);
const one = (items,predicate) => {
  const found = arr(items).filter(predicate);
  return found.length === 1 ? found[0] : null;
};
const directionKey = x => JSON.stringify([x?.cableId,x?.fromPortId,x?.toPortId]);
const targetKey = x => JSON.stringify([x?.group,x?.replicaInstanceId,x?.diskAssetId,directionKey(x)]);
const scopedPeer = (row, scope) => row?.group === scope.group && row?.replicaInstanceId === scope.replicaInstanceId;

function binding(c, material) {
  const input = c.bottleneckReview;
  const scopes = arr(input?.scopes);
  const evidence = new Set(arr(input?.evidenceIds));
  const uses = arr(c.networkMapping?.uses).filter(use => scopes.some(x => x?.pathUseId === use?.id));
  const pathIds = new Set(uses.map(use => use.pathId));
  const physical = material.connectivity?.routing?.physical;
  const paths = arr(physical?.paths).filter(path => pathIds.has(path?.id));
  const ports = new Set(paths.flatMap(path => arr(path?.segments).flatMap(x => [x?.fromPortId,x?.toPortId])));
  return JSON.parse(json.canonical({
    design:material.design ?? null, caseId:c.id, scenario:c.scenario, lost:c.unavailableHostIds,
    run:c.resourceObservations?.run ?? null, scopes, alignment:input?.maxAlignmentErrorMs ?? null,
    services:arr(c.jointServices?.services).filter(x => x?.type === 'DN' && scopes.some(s => s?.group === x.group)),
    serviceWindows:arr(c.resourceObservations?.metrics).filter(m => m?.metric === 'lockWaitP99Ms' &&
      arr(c.dependencyServices).some(d => d?.type === 'DN' && d.instanceId === m.targetId && scopes.some(s => s?.group === d.group))),
    disks:arr(c.storageObservations?.observations).filter(x => scopes.some(s => s?.diskAssetId === x?.assetId)),
    links:arr(c.sharedLinkObservations?.links).filter(x => scopes.some(s => s?.cableId === x?.cableId)),
    backlogPeers:arr(c.replicationBacklog?.members).filter(x => scopes.some(s => s && scopedPeer(x,s))),
    backlogSources:arr(c.replicationBacklog?.sources).filter(x => scopes.some(s => s?.group === x?.group)),
    uses,paths,ports:arr(physical?.ports).filter(p => ports.has(p?.id)),
    evidence:arr(material.evidence).filter(x => evidence.has(x?.id))
  }));
}

function withdraw(report, reason) {
  if (!report) return;
  report.declarationsMatched = false;
  report.status = '未评估（' + reason + '）';
  delete report.run;
  report.rows = [];
  report.coincidentBuckets = 0;
}

// Queue counters are optional context. Never feed them into the diagnostic thresholds.
function egressReader(c, report, scope, tx) {
  const none = () => null;
  if (!report || !same(c.sharedQueueObservations?.run,c.sharedLinkObservations.run)) return none;
  const local = x => x.cableId === scope.cableId && x.portId === scope.fromPortId;
  const port = one(report.portRows,local);
  if (!port?.expectedQueueIds) return none;
  const queues = new Map(arr(report.queueRows).filter(local).map(q=>[q.queueId,q]));
  const index = new Map(tx.samples.map((s,i)=>[s.boundaryMs,i]));
  // The queue audit produces one interval per adjacent pair of physical-port snapshots.
  function collect(row, start, end, key) {
    if (!row?.matched || !row.metrics?.intervals || !(start < end)) return null;
    let total=0n, peak=0n;
    for (let i=start;i<end;i++) {
      const a=tx.samples[i], b=tx.samples[i+1], item=row.metrics.intervals[i];
      if (!item || item.startMs!==a.boundaryMs || item.endMs!==b.boundaryMs ||
          item.elapsedMs!==b.observedMs-a.observedMs) return null;
      const delta=counters.counter(item[key]);
      if (delta===null) return null;
      total+=delta;
      if (key==='droppedPktsDelta') {
        const sample=counters.counter(item.boundarySamplePeakBytes);
        if (sample===null) return null;
        if (sample>peak) peak=sample;
      }
    }
    return {total:String(total),peak:String(peak)};
  }
  return (startMs,endMs) => {
    const start=index.get(startMs), end=index.get(endMs);
    return {
      txDiscards:collect(port,start,end,'txDiscardsDelta')?.total ?? null,
      queues:port.expectedQueueIds.map(id=>{
        const data=collect(queues.get(id),start,end,'droppedPktsDelta');
        return {id,droppedPkts:data?.total ?? null,samplePeakBytes:data?.peak ?? null};
      })
    };
  };
}

function audit(c, context, material, parent, joint) {
  const input = c?.bottleneckReview;
  if (input == null) return null;
  const report = {status:'未评估', declarationsMatched:false, rows:[], issues:[], coincidentBuckets:0,
    causalValidated:false, experimentVerified:false, authenticated:false, canDeploy:false, appliedToSizing:false};
  const note = (severity,code,message,scope = []) => report.issues.push({
    severity,code,message,path:['case '+c.id,'bottleneckReview',...scope].join(' / ')
  });
  const finish = () => {
    if (report.issues.some(issue => issue.severity === 'error')) withdraw(report,'同窗材料冲突');
    else {
      report.declarationsMatched = !report.issues.length;
      report.status = report.declarationsMatched ? '所列同窗声明已核对，因果待验证' : '同窗证据待补';
      report.coincidentBuckets = report.rows.filter(row => row.coincident).length;
    }
    return report;
  };
  if (!fields(input,['schema','binding','run','maxAlignmentErrorMs','evidenceIds','scopes']) || input.schema !== SCHEMA ||
      !fields(input.run,['id','start','end']) || !unique(input.evidenceIds) || !list(input.scopes) || input.scopes.length > 100) {
    note('error','bottleneck-fields','核对同窗版本、运行窗口、证据和对象清单');
    return finish();
  }
  const {storageReport:storage, sharedLinkReport:network, networkMappingReport:mapping,
    replicationBacklogReport:backlog} = parent ?? {};
  if (!parent?.declarationsMatched || !joint?.jointMatched || !storage?.declarationsMatched ||
      !network?.countersMatched || !mapping?.declarationsMatched || !backlog?.rows.some(row => row.matched)) {
    note('unknown','bottleneck-parent','补齐同次资源、混合服务、整盘、物理映射、共享链路及有效副本位置');
    return finish();
  }
  const sources = [c.resourceObservations,c.jointServices,c.storageObservations,c.sharedLinkObservations,c.networkMapping,c.replicationBacklog];
  if (sources.some(section => !same(input.run,section?.run))) {
    note('error','bottleneck-run','各类证据必须来自同一运行及起止时间');
    return finish();
  }
  if (!Number.isSafeInteger(input.maxAlignmentErrorMs) || input.maxAlignmentErrorMs < 0 ||
      input.maxAlignmentErrorMs >= Date.parse(input.run.end)-Date.parse(input.run.start)) {
    note('unknown','bottleneck-clock','填写本次毫秒边界容差，须小于运行窗口');
  }
  if (!input.scopes.length) note('unknown','bottleneck-scopes','至少选一个副本、同主机整盘和有向共享链路');
  const proof = input.evidenceIds.map(id => one(material.evidence,item => item?.id === id));
  if (proof.some(x => !x)) note('error','bottleneck-proof','诊断阈值或同步证据不存在或不唯一');
  else if (proof.some(x => x.result !== 'pass') ||
      !proof.some(x => x.category === 'capacity' && c.resourceObservations.evidenceIds.includes(x.id)) ||
      !proof.some(x => x.category === 'network' && c.sharedLinkObservations.evidenceIds.includes(x.id))) {
    note('unknown','bottleneck-proof','引用本次容量和链路证据，附采样同步和阈值依据');
  }
  if (input.binding == null) note('unknown','bottleneck-binding','按本次诊断对象和证据生成绑定');
  else if (!same(input.binding,binding(c,material))) note('error','bottleneck-binding','当前证据、阈值或采样已变化');
  if (report.issues.length) return finish();

  if (c.scenario === 'host-loss' && c.unavailableHostIds?.length === 1) report.run = {...input.run};
  const used = new Set();
  let buckets = 0;
  for (const scope of input.scopes) {
    if (!fields(scope,['group','replicaInstanceId','diskAssetId','storageMetric','pathUseId','cableId','fromPortId','toPortId','limits']) ||
        !['group','replicaInstanceId','diskAssetId','pathUseId','cableId','fromPortId','toPortId'].every(key => token(scope[key])) ||
        !['iops','mibps'].includes(scope.storageMetric) || used.has(targetKey(scope))) {
      note('error','bottleneck-scope','副本、整盘和有向物理链路须唯一，明确选用 IOPS 或 MiB/s');
      continue;
    }
    used.add(targetKey(scope));
    const issue = (severity,code,message,...detail) => note(severity,code,message,
      [scope.group,scope.replicaInstanceId,scope.diskAssetId,scope.cableId,scope.fromPortId,...detail]);
    const limit = scope.limits;
    if (!fields(limit,['txPct','storage','lockMs']) || ![limit.txPct,limit.storage,limit.lockMs].every(positive) || limit.txPct > 100) {
      issue('unknown','bottleneck-limit','填写各量纲正值诊断阈值，TX 占比上限为100%');
      continue;
    }
    const peer = one(backlog.rows,x => scopedPeer(x,scope));
    if (!peer) {
      const exists = arr(parent.replicaReport?.rows).some(row => scopedPeer(row,scope));
      issue(exists?'unknown':'error','bottleneck-peer',exists?'当前幸存副本位置待补':'副本不属于本场景的该 DN 组');
      continue;
    }
    if (!peer.matched) {
      issue('unknown','bottleneck-peer','当前幸存副本位置待补');
      continue;
    }
    const disk = one(storage.rows,x => x.assetId === scope.diskAssetId);
    const service = one(joint.rows,x => x.type === 'DN' && x.group === peer.group && x.instanceId === peer.referenceInstanceId && x.matched);
    const source = one(context.components,x => x?.id === peer.referenceInstanceId);
    const pathId = matchedPathId(scope,source?.hostId,peer.hostId,mapping,material);
    const cable = one(network.rows,x => directionKey(x) === directionKey(scope) && x.sharedDirection);
    if (!disk?.matched || disk.kind !== 'local-whole-disk' || disk.hostId !== peer.hostId || !service || !source?.hostId || !cable || !pathId) {
      issue('error','bottleneck-identity','核对服务 DN 到副本的声明路径、共享线缆方向及副本同主机本地整盘');
      continue;
    }

    const owner = dnOwner(context,source,peer);
    const port = one(c.sharedLinkObservations.links,x => x.cableId === scope.cableId);
    const tx = [port?.a,port?.b].find(x => x?.portId === scope.fromPortId);
    const member = one(c.replicationBacklog.members,x => scopedPeer(x,scope));
    const lock = one(c.resourceObservations.metrics,x => x.targetType === 'DN' &&
      x.targetId === peer.referenceInstanceId && x.metric === 'lockWaitP99Ms' && x.unit === 'ms');
    if (!tx || !member || !lock) {
      issue('unknown','bottleneck-series','缺少当前发送端、副本或服务锁等待原始区间');
      continue;
    }
    const metrics = peer.metrics;
    buckets += metrics.intervals.length;
    if (buckets > MAX_BUCKETS) {
      note('unknown','bottleneck-budget','同窗核对超出5000桶预算，不提供部分结果');
      withdraw(report,'同窗预算不足');
      return finish();
    }
    const egress = egressReader(c,parent.sharedQueueReport,scope,tx);
    const netPoints = new Map(tx.samples.map(x => [x.boundaryMs,x]));
    const windowKey = (a,b) => JSON.stringify([a,b]);
    const diskWindows = new Map(disk.intervals.map(x => [windowKey(x.startSeconds,x.endSeconds),x]));
    const lockWindows = new Map(lock.samples.map(x => [windowKey(x.startSeconds,x.endSeconds),x]));
    for (const [i, interval] of metrics.intervals.entries()) {
      const {startMs,endMs} = interval;
      const key = windowKey(startMs/1000,endMs/1000);
      const io = diskWindows.get(key), wait = lockWindows.get(key);
      const a = netPoints.get(startMs), b = netPoints.get(endMs);
      if (!a || !b || !io || !wait) {
        const missing=[(!a||!b)&&'链路边界',!io&&'整盘',!wait&&'锁等待'].filter(Boolean).join('、');
        issue('unknown','bottleneck-grid',missing+'缺少对齐区间，不插值或拆分',startMs+'–'+endMs+' ms');
        continue;
      }
      const [p,q] = metrics.observations.slice(i,i+2);
      const budget = input.maxAlignmentErrorMs;
      if (endMs-startMs <= 2*budget || [
        [a.observedMs,startMs,tx.clockErrorMs],[b.observedMs,endMs,tx.clockErrorMs],
        [p.sampledAtMs,startMs,member.clockErrorMs],[q.sampledAtMs,endMs,member.clockErrorMs]
      ].some(([time,boundary,error]) => Math.abs(time-boundary)+error > budget) ||
          Math.abs(a.observedMs-p.sampledAtMs)+tx.clockErrorMs+member.clockErrorMs > budget ||
          Math.abs(b.observedMs-q.sampledAtMs)+tx.clockErrorMs+member.clockErrorMs > budget) {
        issue('unknown','bottleneck-clock','采样实时时刻及误差超出同窗容差',startMs+'–'+endMs+' ms');
        continue;
      }
      const octets = counters.counter(b.txOctets)-counters.counter(a.txOctets);
      const txPct = {n:octets*800n,d:BigInt(b.observedMs-a.observedMs)*1000n*BigInt(tx.speedMbps)};
      const ioExact = scope.storageMetric === 'iops' ? io.iopsExact : io.mibpsExact;
      const signals = [
        diagnostic('network','TX 计数占比','%',txPct,limit.txPct),
        diagnostic('storage',scope.storageMetric === 'iops' ? '整盘 IOPS' : '整盘吞吐',
          scope.storageMetric === 'iops' ? 'IOPS' : 'MiB/s',{n:BigInt(ioExact.n),d:BigInt(ioExact.d)},limit.storage),
        diagnostic('service','锁等待 P99','ms',recovery.exact(wait.value),limit.lockMs)
      ];
      const totalGrowth = growth(p.totalBacklogMinBytes,p.totalBacklogMaxBytes,q.totalBacklogMinBytes,q.totalBacklogMaxBytes);
      const receiveGrowth = growth(p.receiveBacklogMinBytes,p.receiveBacklogMaxBytes,q.receiveBacklogMinBytes,q.receiveBacklogMaxBytes);
      const applyGrowth = growth(p.applyBacklogBytes,p.applyBacklogBytes,q.applyBacklogBytes,q.applyBacklogBytes);
      report.rows.push({group:scope.group,replicaInstanceId:peer.replicaInstanceId,serviceInstanceId:service.instanceId,
        diskAssetId:scope.diskAssetId,cableId:scope.cableId,fromPortId:scope.fromPortId,toPortId:scope.toPortId,
        pathUseId:scope.pathUseId,pathId,owner,startMs,endMs,signals,receiveGrowth,applyGrowth,totalGrowth,
        egress:egress(startMs,endMs),
        coincident:totalGrowth.state === 'growing' && signals.some(x => x.atOrAbove)});
    }
  }
  return finish();
}

// Ownership annotates an already matched observation. Never infer it from group labels.
function dnOwner(context,source,peer) {
  const pending = reason => ({tenantId:null,reason});
  const replica = one(context.components,x => x?.id === peer.replicaInstanceId);
  if (!replica || replica.id === source.id || replica.hostId !== peer.hostId ||
      [source,replica].some(x => x.type !== 'DN' || x.group !== peer.group))
    return pending('DN 组件缺失、重复或与组及主机不符');
  if (!token(source.tenantId) || !token(replica.tenantId)) return pending('组件缺少租户 ID');
  if (source.tenantId !== replica.tenantId) return pending('服务 DN 与副本的租户 ID 不一致');
  if (!one(context.snapshot?.tenantPlans,t => t?.tenantId === source.tenantId))
    return pending('租户清单中 ID 缺失或重复');
  return {tenantId:source.tenantId,reason:''};
}

function matchedPathId(scope, fromHost, toHost, mapping, material) {
  const use = one(mapping.uses,x => x.id === scope.pathUseId);
  const link = one(mapping.sharedLinks,x => directionKey(x) === directionKey(scope));
  if (!use || !link?.useIds.includes(use.id)) return false;
  const physical = material.connectivity?.routing?.physical;
  const path = one(physical?.paths,x => x.id === use.pathId);
  const first = one(physical?.ports,x => x.id === use.sourcePortId);
  const last = one(physical?.ports,x => x.id === path?.segments?.at(-1)?.toPortId);
  return first?.owner?.kind === 'host' && first.owner.id === fromHost &&
    last?.owner?.kind === 'host' && last.owner.id === toHost && token(path?.id) ? path.id : null;
}
function diagnostic(domain,label,unit,value,limit) {
  const bound = recovery.exact(limit);
  return {domain,label,unit,value:recovery.number(value),limit,atOrAbove:value.n*bound.d >= bound.n*value.d};
}
function growth(startMin,startMax,endMin,endMax) {
  const min = BigInt(endMin)-BigInt(startMax), max = BigInt(endMax)-BigInt(startMin);
  const state = min > 0n ? 'growing' : max < 0n ? 'draining' : min === 0n && max === 0n ? 'flat' : 'uncertain';
  return {minBytes:String(min),maxBytes:String(max),state};
}

const api = {SCHEMA,binding,audit,withdraw};
root.GoldenDBCnBottleneckReview = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis === 'undefined' ? window : globalThis);
