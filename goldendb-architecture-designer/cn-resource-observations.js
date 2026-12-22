/* Same-run interval extrema declarations, never hardware or production certification. */
(function(root){'use strict';
const comparison=root.GoldenDBCnControlledComparison||(typeof module==='object'&&module.exports?require('./cn-controlled-comparison.js'):null);
const bottleneck=root.GoldenDBCnBottleneckReview||(typeof module==='object'&&module.exports?require('./cn-bottleneck-review.js'):null);
const backlog=root.GoldenDBCnReplicationBacklog||(typeof module==='object'&&module.exports?require('./cn-replication-backlog.js'):null);
const peaks=root.GoldenDBCnShortPeakObservations||(typeof module==='object'&&module.exports?require('./cn-short-peak-observations.js'):null);
const queue=root.GoldenDBCnSharedQueueObservations||(typeof module==='object'&&module.exports?require('./cn-shared-queue-observations.js'):null);
const shared=root.GoldenDBCnSharedLinkObservations||(typeof module==='object'&&module.exports?require('./cn-shared-link-observations.js'):null);
const collection=root.GoldenDBCnFieldCollection||(typeof module==='object'&&module.exports?require('./cn-field-collection.js'):null);
const storage=root.GoldenDBCnStorageObservations||(typeof module==='object'&&module.exports?require('./cn-storage-observations.js'):null);
const mapping=root.GoldenDBCnNetworkMapping||(typeof module==='object'&&module.exports?require('./cn-network-mapping.js'):null);
const network=root.GoldenDBCnNetworkObservations||(typeof module==='object'&&module.exports?require('./cn-network-observations.js'):null);
const replicas=root.GoldenDBCnReplicaObservations||(typeof module==='object'&&module.exports?require('./cn-replica-observations.js'):null);
const json=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null),profiles=root.GoldenDBCapacityProfiles||(typeof module==='object'&&module.exports?require('./capacity-profiles.js'):null),env=root.GoldenDBCnEnvelope||(typeof module==='object'&&module.exports?require('./cn-execution-envelope.js'):null),recovery=root.GoldenDBCnRecoveryAudit||(typeof module==='object'&&module.exports?require('./cn-recovery-audit.js'):null);
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x),list=x=>Array.isArray(x)&&Object.keys(x).length===x.length,num=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0,token=x=>typeof x==='string'&&x.trim().length>0&&x.length<=160,uniq=x=>list(x)&&x.every(token)&&new Set(x).size===x.length,one=(xs,k,id)=>{const a=(Array.isArray(xs)?xs:[]).filter(x=>x?.[k]===id);return a.length===1?a[0]:null;},same=(a,b)=>json.canonical(a??null)===json.canonical(b??null),key=x=>JSON.stringify([x.targetType,x.targetId,x.metric]);
const METRICS=Object.freeze({cpuNonIdlePct:{type:'host',unit:'%',direction:'max',label:'CPU非idle峰值'},memoryAvailableGiB:{type:'host',unit:'GiB',direction:'min',label:'MemAvailable最低值'},ioTotalIOPS:{type:'host',unit:'IOPS',direction:'max',label:'同区间混合读写IOPS峰值'},ioTotalMiBps:{type:'host',unit:'MiB/s',direction:'max',label:'同区间混合读写吞吐峰值'},ioP99Ms:{type:'host',unit:'ms',direction:'max',label:'IO P99最高值'},networkTxGbps:{type:'host',unit:'Gbps',direction:'max',label:'网络TX峰值'},networkRxGbps:{type:'host',unit:'Gbps',direction:'max',label:'网络RX峰值'},replicationLagSeconds:{type:'DN',unit:'s',direction:'max',label:'DN组最坏复制延迟'},lockWaitP99Ms:{type:'DN',unit:'ms',direction:'max',label:'服务DN锁等待P99最高值'}});
function binding(context,material,c){const qs=(material.cnEnvelope?.requests||[]).filter(q=>c.requestIds?.includes(q.id)),ps=(material.cnEnvelope?.points||[]).filter(p=>qs.some(q=>q.pointId===p.id)),ids=[...ps.map(p=>p.profileId),...(c.jointServices?.services||[]).map(s=>s.profileId)],scope={};for(const k of ['id','scenario','unavailableHostIds','additionalTransitionSeconds','routes','requestIds','evidenceIds','onlineRecovery','dependencyServices','jointServices','batchObservations'])scope[k]=c[k]??null;return JSON.parse(json.canonical({configuration:profiles.configuration(context,material),case:scope,requests:qs,points:ps,environmentRuns:material.cnEnvelope?.environmentRuns??null,evidence:material.evidence??null,records:(material.capacityProfiles?.records||[]).filter(r=>ids.includes(r.id))}));}
function targets(context,c){return [...(context.hostIds||[]).filter(id=>!c.unavailableHostIds?.includes(id)).flatMap(targetId=>Object.entries(METRICS).filter(([,v])=>v.type==='host').map(([metric,d])=>({targetType:'host',targetId,metric,unit:d.unit}))),...(Array.isArray(c.dependencyServices)?c.dependencyServices:[]).filter(s=>s.type==='DN').flatMap(s=>Object.entries(METRICS).filter(([,v])=>v.type==='DN').map(([metric,d])=>({targetType:'DN',targetId:s.instanceId,metric,unit:d.unit})))];}
function templateResources(context,material){const m=JSON.parse(JSON.stringify(material));for(const c of m.cnEnvelope?.failover?.cases||[])if(c.resourceObservations===undefined)c.resourceObservations={binding:binding(context,m,c),run:{id:null,start:null,end:null},evidenceIds:[],maxSampleGapSeconds:null,metrics:targets(context,c).map(x=>({...x,limit:null,policyEvidenceIds:[],samples:[]}))};return m;}
function withdraw(report,reason){if(!report)return;delete report.hostWindowRun;report.declarationsMatched=false;report.status='未评估（'+reason+'）';replicas?.withdraw(report.replicaReport,reason);network?.withdraw(report.networkReport,reason);storage?.withdraw(report.storageReport,reason);mapping?.withdraw(report.networkMappingReport,reason);collection?.withdraw(report.fieldCollectionReport,reason);shared?.withdraw(report.sharedLinkReport,reason);queue?.withdraw(report.sharedQueueReport,reason);peaks?.withdraw(report.shortPeakReport,reason);backlog?.withdraw(report.replicationBacklogReport,reason);bottleneck?.withdraw(report.bottleneckReport,reason);comparison?.withdraw(report.controlledComparisonReport,reason);for(const row of report.rows||[]){delete row.intervals;row.matched=false;row.observed=null;row.status=report.status;}}
function auditResources(c,context,material,jointReport){const issues=[],rows=[],out={issues,rows,status:'未评估',declarationsMatched:false,resourcesValidated:false,authenticated:false,canDeploy:false,canRecover:false,appliedToSizing:false,detail:'仅所列幸存主机与服务DN的同次分区间极值声明；设备/链路/所有副本采集完整性、原始数据真实性未认证，不代表完整资源或生产验收。'},note=(severity,code,message)=>issues.push({severity,code,path:'case '+(token(c?.id)?c.id:'?')+' / resourceObservations',message}),fields=(x,allowed)=>{if(!obj(x)){note('error','resource-type','资源观测须为对象');return false;}if(Object.keys(x).some(k=>!allowed.includes(k)))note('error','resource-field','未知资源字段，不接受手填通过/认证/安全容量');return true;};
 const x=c?.resourceObservations;if(x==null){note('unknown','resource-missing','缺少同次CPU/内存/IO/网络及DN复制/锁观测；不能仅凭服务TPS判定资源充足');return out;}
 if(!fields(x,['binding','run','evidenceIds','maxSampleGapSeconds','metrics','replicaObservations','networkObservations']))return out;
 if(!jointReport?.jointMatched||context.cnFailoverStructureStatus!=='结构算式满足')note('unknown','resource-parent','共同CN/DN/GTM负载或结构条件未齐，不能给出资源观测正向值');
 if(x.binding==null)note('unknown','resource-binding','缺少当前设计、故障、路由、负载、测量与恢复账本绑定');else try{if(!same(x.binding,binding(context,material,c)))note('error','resource-binding','设计/故障/负载/档案/账本已改变，原资源观测不能复用；须重新演练并生成绑定');}catch{note('error','resource-binding','资源绑定包含非法JSON或当前资料不完整');}
 let duration=null;if(fields(x.run,['id','start','end'])){const begin=env.instant(x.run.start),end=env.instant(x.run.end);if(!token(x.run.id)||!Number.isFinite(begin)||!Number.isFinite(end)||end<=begin)note('unknown','resource-run','缺少有效同次运行ID和UTC起止');else{duration=(end-begin)/1000;if(!same(x.run,c.jointServices?.run))note('error','resource-run','资源观测须与共同CN/DN/GTM测量同次、同起止，不能拼接独跑数据');}}
 const evidence=material.evidence||[],proof=(ids,common=false)=>{if(!uniq(ids)||!ids.length){note('unknown','resource-proof','缺少容量阈值依据或与联合运行共同的capacity证据');return;}if(ids.some(id=>!one(evidence,'id',id))){note('error','resource-proof','资源证据引用不存在/不唯一');return;}if(ids.some(id=>one(evidence,'id',id).result!=='pass')||!ids.some(id=>one(evidence,'id',id).category==='capacity'&&(!common||c.jointServices?.evidenceIds?.includes(id))))note('unknown','resource-proof','证据状态/容量类别或共同运行引用条件未满足');};proof(x.evidenceIds,true);
 if(!num(x.maxSampleGapSeconds)||x.maxSampleGapSeconds<=0)note('unknown','resource-gap-policy','明确演练最大聚合区间，未知留空，不套厂商默认值');
 const wanted=targets(context,c);if(!uniq(context.hostIds)||!wanted.length||wanted.some(t=>!token(t.targetId))||new Set(wanted.map(key)).size!==wanted.length){note('unknown','resource-context','幸存主机或服务DN目录不完整/重复，不能推断完整覆盖');return out;}
 if(!list(x.metrics)||x.metrics.length>1000){note('error','resource-budget','资源指标须为不超过1000行的完整清单');return out;}
 // Keep only diagnostic labels when the full declaration is withdrawn, never raw values.
 const counts=new Map();
 for(const m of x.metrics){
  const k=obj(m)?key(m):null;
  counts.set(k,(counts.get(k)??0)+1);
 }
 const hostIssue=(m,message)=>{
  if(m.targetType!=='host')return;
  const label=m.metric==='memoryAvailableGiB'?'可用内存':METRICS[m.metric].label;
  (out.hostMetricIssues??=[]).push({hostId:m.targetId,message:label+message});
 };
 if(x.metrics.length!==wanted.length||wanted.some(m=>counts.get(key(m))!==1)){
  for(const m of wanted){
   const n=counts.get(key(m))??0;
   if(n!==1)hostIssue(m,n?'重复':'缺失');
  }
  note('error','resource-coverage','须恰好覆盖全部幸存主机七项及全部所选服务DN两项，不能遗漏、重复、借用其他租户或失效节点');
  return out;
 }
 if(x.metrics.reduce((n,m)=>n+(list(m.samples)?m.samples.length:0),0)>10000){note('unknown','resource-budget','每场景资源区间超过10000项，本地预算不足，不提供部分结论');return out;}
 for(const m of x.metrics){const before=issues.length;if(!fields(m,['targetType','targetId','metric','unit','limit','policyEvidenceIds','samples'])){hostIssue(m,'字段待核');continue;}const d=METRICS[m.metric],host=one(material.infrastructure?.hosts,'id',m.targetId);if(m.targetType==='host'&&(!host||!num(host.memoryGiB)||host.memoryGiB<=0))note('unknown','resource-inventory','缺少唯一真实主机及物理内存清单，不以规划规格代替实物观测范围');if(m.unit==null)note('unknown','resource-unit','缺少显式指标单位');else if(m.unit!==d.unit)note('error','resource-unit','资源指标单位不符，不隐式转换');
  if(!num(m.limit)||d.direction==='min'&&m.limit<=0)note('unknown','resource-limit','须提供可考证阈值；内存是正的可用量下限，其余是非负上限，不默认0或CPU70%');else if(m.metric==='cpuNonIdlePct'&&m.limit>100||m.metric==='memoryAvailableGiB'&&num(host?.memoryGiB)&&m.limit>host.memoryGiB)note('error','resource-limit','CPU阈值超过100%或可用内存下限超过物理内存');proof(m.policyEvidenceIds);
  const ss=m.samples;let extreme=null;if(!list(ss)||ss.length<2||ss.length>1000)note('unknown','resource-samples','每指标须2—1000个完整连续聚合区间；填写各区间峰值或可用内存最低值，不能平均P99或以瞬时点代替');else{let end=0;for(const v of ss){if(!fields(v,['startSeconds','endSeconds','value']))continue;if(!num(v.startSeconds)||!num(v.endSeconds)||v.endSeconds<=v.startSeconds||!num(v.value)){note('error','resource-sample','区间时间须有限非负且结束大于开始，观测值须有限非负');continue;}
    if(v.startSeconds!==end)note('error','resource-interval','区间须从0连续覆盖至完整run，不能缺口、重叠、重置或截短');end=v.endSeconds;
    if(num(x.maxSampleGapSeconds)){const a=recovery.exact(v.endSeconds),b=recovery.exact(v.startSeconds),g=recovery.exact(x.maxSampleGapSeconds);if((a.n*b.d-b.n*a.d)*g.d>g.n*a.d*b.d)note('unknown','resource-gap','聚合区间超出演练最大间隔，不能隐藏瞬态峰值');}
    if(m.metric==='cpuNonIdlePct'&&v.value>100||m.metric==='memoryAvailableGiB'&&num(host?.memoryGiB)&&v.value>host.memoryGiB)note('error','resource-value','CPU超100%或MemAvailable超物理内存，采样口径有误');
    extreme=extreme==null?v.value:d.direction==='min'?Math.min(extreme,v.value):Math.max(extreme,v.value);
   }if(duration!=null&&end!==duration)note('unknown','resource-horizon','区间末尾须恰好覆盖完整联合运行，不能用短测外推');}
  if(extreme!=null&&num(m.limit)&&(d.direction==='min'?extreme<m.limit:extreme>m.limit))note('unknown','resource-threshold',d.label+'越过声明阈值；核对热点/共享组件/设备链路与复合负载后重测，不线性放大规格');
  if(issues.length>before)hostIssue(m,issues[before].code==='resource-threshold'?'越过声明阈值':'，'+issues[before].message);
  rows.push({targetType:m.targetType,targetId:m.targetId,metric:m.metric,label:d.label,unit:d.unit,direction:d.direction,limit:num(m.limit)?m.limit:null,observed:issues.length===before?extreme:null,matched:issues.length===before,status:issues.length===before?'分区间声明满足，未认证':'未评估/待修正',detail:'阈值来源：'+(uniq(m.policyEvidenceIds)?m.policyEvidenceIds.join('、'):'未填')+'；区间'+(list(ss)?ss.length:0)+'。设备/采集完整性与原始记录仍待核验。'});
 }
 if(issues.length){withdraw(out,'资源条件未齐');return out;}// Keep the validated boundaries for the single-host review. An extreme alone cannot prove alignment.
 if(c.scenario==='host-loss' && c.unavailableHostIds?.length===1){
  out.hostWindowRun={id:x.run.id,start:x.run.start,end:x.run.end,duration,
   survivors:context.hostIds.filter(id=>id!==c.unavailableHostIds[0])};
  const sources=new Map(x.metrics.map(m=>[key(m),m]));
  for(const row of rows)if(row.targetType==='host'){
   row.intervals=sources.get(key(row)).samples.map(({startSeconds,endSeconds,value})=>[startSeconds,endSeconds,value]);
  }
 }
 out.declarationsMatched=true;out.status='所列资源观测声明满足，未认证';return out;
}
function templateCases(context,material){return storage.templateCases(network.templateCases(context,replicas.templateCases(context,templateResources(context,material))));}
function audit(c,context,material,jointReport){const out=auditResources(c,context,material,jointReport);out.replicaReport=replicas.audit(c,context,material,out);out.networkReport=network.audit(c,context,material,out);out.storageReport=storage.audit(c,context,material,out);const map=mapping.audit(c,context,material,out);if(map)out.networkMappingReport=map;const field=collection.audit(c,context,material,out);if(field)out.fieldCollectionReport=field;const links=shared.audit(c,material,out);if(links)out.sharedLinkReport=links;const queues=queue.audit(c,material,out);if(queues)out.sharedQueueReport=queues;const short=peaks.audit(c,material,out);if(short)out.shortPeakReport=short;const replication=backlog.audit(c,context,material,out);if(replication)out.replicationBacklogReport=replication;const overlap=bottleneck.audit(c,context,material,out,jointReport);if(overlap)out.bottleneckReport=overlap;const experiment=comparison.audit(c,material,out);if(experiment)out.controlledComparisonReport=experiment;if([...out.replicaReport.issues,...out.networkReport.issues,...out.storageReport.issues,...(map?.issues||[]),...(field?.issues||[]),...(links?.issues||[]),...(queues?.issues||[]),...(short?.issues||[]),...(replication?.issues||[]),...(overlap?.issues||[]),...(experiment?.issues||[])].some(x=>x.severity==='error'))withdraw(out,'资源明细错误');return out;}
const api={METRICS,binding,targets,templateCases,audit,withdraw};root.GoldenDBCnResourceObservations=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
