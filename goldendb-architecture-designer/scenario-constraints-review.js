/* R8 and R9 are project evidence comparisons, separate from sizing and deploy approval. */
(function(root){
'use strict';
const node=typeof module==='object'&&module.exports;
const metadata=root.GoldenDBEvidenceMetadata||(node?require('./evidence-metadata.js'):null);
const json=root.GoldenDBDnMatching||(node?require('./dn-capacity-matching.js'):null);
const SCHEMA='goldendb-table-metro-review-v1';
const LIMITS={tables:200,groupRows:10000,hotKeys:2000,links:1000};
const arr=v=>Array.isArray(v)&&Object.keys(v).length===v.length;
const list=v=>arr(v)?v:[];
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=2048&&!/[\x00-\x1f\x7f]/.test(v);
const count=v=>Number.isSafeInteger(v)&&v>=0;
const ms=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const same=(a,b)=>json.canonical(a)===json.canonical(b);
const index=a=>new Map(list(a).filter(v=>text(v?.id)).map(v=>[v.id,v]));
const tableLabel='表级分片行数与单键热点';
const metroLabel='同城 DN 复制链路 RTT';

function dnCatalog(context){
  const groups=new Map(),allowed=new Set(list(context?.replicaGroups).filter(g=>g?.type==='DN').map(g=>g.id));
  for(const c of list(context?.components)){
    if(c?.type!=='DN'||!text(c.tenantId)||!allowed.has(c.group))continue;
    if(!groups.has(c.tenantId))groups.set(c.tenantId,new Set());
    groups.get(c.tenantId).add(c.group);
  }
  return groups;
}

function metroPossible(context){
  const mode=context?.snapshot?.mode;
  return Boolean(mode&&mode!=='local1az')||new Set(list(context?.hostZones).map(h=>h.zone)).size>1;
}
function metroCatalog(context,material,{connection,scopes,membership}={}){
  const result={links:new Map(),unclassified:[],absent:!metroPossible(context),available:false};
  if(!list(material?.connectivity?.links).length||connection?.issues?.some(i=>i.severity==='error'))return result;
  result.available=true;
  const flows=index(material.infrastructure?.flows),endpoints=index(material.connectivity.endpoints),components=index(context?.components);
  const hosts=index(material.topology?.hosts),azs=index(material.topology?.azs);
  const dcs=index(material.topology?.dcs);
  const cityByHost=new Map();
  if(scopes?.status!=='阻断')for(const city of list(scopes?.domains)){
    if(city?.kind!=='city'||!city.complete||!arr(city.identity))continue;
    for(const id of city.hostIds){
      const identity=json.canonical(city.identity);
      cityByHost.set(id,cityByHost.has(id)&&cityByHost.get(id)!==identity?null:identity);
    }
  }
  const dcOf=c=>azs.get(hosts.get(c?.hostId)?.azId)?.dcId;
  const paths=new Map(),directions=new Map();
  for(const row of list(connection?.rows)){
    if(row.category==='network-physical'&&row.status==='声明物理路径待实测'&&row.selected)paths.set(row.adjacencyId,row);
    if(row.category==='network-mtu'&&row.status==='声明端到端MTU待实测')directions.set(JSON.stringify([row.linkId,row.direction]),row);
  }
  const directory=index(membership?.groups);
  const pathFor=(linkId,side)=>{
    const trace=directions.get(JSON.stringify([linkId,side]));
    const parts=list(trace?.adjacencyIds).map(id=>paths.get(id));
    if(!parts.length||parts.some(p=>!p||!text(p.pathId)||!list(p.segments).length))return null;
    return {ipPacketBytes:trace.ipPacketBytes??null,paths:parts.map(p=>({adjacencyId:p.adjacencyId,pathId:p.pathId,segments:p.segments,resources:p.resources??null}))};
  };
  let classified=0;
  for(const link of list(material.connectivity.links)){
    const flow=flows.get(link.flowId);
    if(flow?.purpose!=='replication')continue;
    const aEndpoint=endpoints.get(link.sourceEndpointId),bEndpoint=endpoints.get(link.targetEndpointId);
    const a=components.get(aEndpoint?.componentId),b=components.get(bEndpoint?.componentId);
    if(!a||!b){result.unclassified.push(link.id);continue;}
    if(a.type!=='DN'||b.type!=='DN')continue;
    const dcA=dcOf(a),dcB=dcOf(b);
    if(!dcs.has(dcA)||!dcs.has(dcB)){result.unclassified.push(link.id);continue;}
    if(a.group!==b.group||a.tenantId!==b.tenantId){result.unclassified.push(link.id);continue;}
    if(dcA===dcB){classified++;continue;}
    const cityA=cityByHost.get(a.hostId),cityB=cityByHost.get(b.hostId);
    if(!cityA||!cityB){result.unclassified.push(link.id);continue;}
    classified++;
    if(cityA!==cityB)continue;
    const forward=pathFor(link.id,'forward'),reverse=pathFor(link.id,'reverse');
    const group=directory.get(a.group);
    const policy=membership?.status!=='阻断'&&group?.type==='DN'&&group.declarationsMatched&&group.members.some(v=>v.instanceId===a.id)&&group.members.some(v=>v.instanceId===b.id);
    const binding=forward&&reverse&&policy&&text(group.policyId)&&text(group.rules?.confirmation)&&text(group.rules?.source)
      ? {groupId:a.group,sourceInstanceId:a.id,targetInstanceId:b.id,cityIdentity:JSON.parse(cityA),
         sourceDcId:dcA,targetDcId:dcB,sourceHostAssetId:hosts.get(a.hostId)?.physicalId??null,
         targetHostAssetId:hosts.get(b.hostId)?.physicalId??null,flowId:link.flowId,protocol:flow.protocol,port:flow.port,
         sourceInterfaceId:aEndpoint.interfaceId,targetInterfaceId:bEndpoint.interfaceId,forward,reverse,
         confirmation:{policyId:group.policyId,rule:group.rules.confirmation,source:group.rules.source}}
      : null;
    result.links.set(link.id,binding);
  }

  if(classified>0&&!result.links.size&&!result.unclassified.length&&connection?.issues?.length===0)
    result.absent=true;
  return result;
}

function template(context,previous){
  const tenants=dnCatalog(context);
  return {schema:SCHEMA,
    tables:{scopeSource:null,evidenceIds:[],items:[...tenants].map(([tenantId,groups])=>({
      tenantId,tableId:null,routing:'all-tenant-groups',partitionKey:null,mappingVersion:null,asOf:null,
      totalRows:null,maxRowsPerGroup:null,limitSource:null,
      groups:[...groups].map(groupId=>({groupId,rows:null})),hotKeyAssessment:'unknown',hotKeys:[]
    }))},
    metro:metroPossible(context)?{scopeSource:null,items:[...(previous?.metroBindings||[])].map(({linkId,binding})=>({
      linkId,binding,target:{percentile:null,maxRttMs:null,minimumSuccessfulSamples:null,maxTimeoutPermille:null,load:null,source:null},
      observation:{metric:'round-trip-ms',initiatorInstanceId:binding?.sourceInstanceId??null,percentile:null,rttMs:null,attempts:null,timeouts:null,start:null,end:null,method:null,load:null,evidenceIds:[]}
    }))}:null
  };
}

function evaluate(input,context,material,reports,now,{required=false}={}){
  const result={schema:SCHEMA,issues:[],rows:[],tables:[],metro:[],metroBindings:[],canDeploy:false,authenticated:false,
    limitation:'仅对声明对象和项目阈值做必要条件核对，行数不代表吞吐，RTT不代表复制确认耗时、RPO或RTO。'};
  const add=(severity,code,path,message)=>result.issues.push({severity,code:'scenario-'+code,path,message});
  const missing=(path,message)=>add('unknown','missing',path,message);
  const error=(code,path,message)=>add('error',code,path,message);
  const fields=(v,keys,path)=>{
    if(!obj(v)){error('object',path,'应为对象。');return false;}
    if(Object.keys(v).some(k=>!keys.includes(k))){error('field',path,'存在未知字段。');return false;}
    return true;
  };
  const status=i=>result.issues.slice(i).some(x=>x.severity==='error')?'阻断':result.issues.length>i?'未评估':'声明条件满足，待独立核验';
  const proof=(ids,categories,path,observedEnd)=>{
    if(!metadata){missing(path,'证据检查模块未加载。');return;}
    for(const issue of metadata.audit(ids,material,now,categories,path))add(issue.severity,issue.code,issue.path,issue.message);
    if(Number.isFinite(observedEnd)){
      const refs=new Set(list(ids));
      const scoped=list(material?.evidence).filter(e=>refs.has(e?.id)&&categories.includes(e.category));
      if(scoped.length&&scoped.every(e=>metadata.instant(e.collectedAt)<observedEnd))
        error('sample-proof-window',path,'引用证据采集时间早于本次观测结束，不能用旧材料确认新样本。');
    }
  };
  const empty=(category,label,detail)=>result.rows.push({category,label,status:'未评估',detail});
  const tenants=dnCatalog(context);
  const isMetroPossible=metroPossible(context);
  if(input==null){
    if(tenants.size){empty('table-distribution',tableLabel,'待采同一目标期的逻辑表总量、逐Group行数、分片键及项目单组上限。');if(required)missing('$.tables','生产方案待补表级分片行数和单键热点证据。');}
    if(isMetroPossible){empty('metro-rtt',metroLabel,'待采当前同城路径的往返延迟、采样窗口、项目门槛与复制确认点。');if(required)missing('$.metro','多中心生产方案待识别同城DN复制路径及其RTT证据。');}
    if(material&&reports)result.metroBindings=[...metroCatalog(context,material,reports).links].map(([linkId,binding])=>({linkId,binding}));
    return result;
  }
  if(!fields(input,['schema','tables','metro'],'$'))return result;
  if(input.schema!==SCHEMA){error('schema','$.schema','不支持此表级与同城链路材料版本。');return result;}
  const tableStart=result.issues.length;
  const tables=input.tables;
  if(tables==null){if(tenants.size)missing('$.tables','待补表级分片行数和单键热点证据。');}
  else if(fields(tables,['scopeSource','evidenceIds','items'],'$.tables')){
    if(!text(tables.scopeSource))missing('$.tables.scopeSource','填写待评审表目录、选择范围与排除依据。');
    proof(tables.evidenceIds,['capacity'],'$.tables.evidenceIds');
    if(!arr(tables.items)||tables.items.length>LIMITS.tables||
       list(tables.items).reduce((n,t)=>n+list(t?.groups).length,0)>LIMITS.groupRows||
       list(tables.items).reduce((n,t)=>n+list(t?.hotKeys).length,0)>LIMITS.hotKeys){
      error('table-budget','$.tables.items','表、Group或热点项超过工具限额，或目录无效。');
    }else{
      const tableReady=result.issues.length===tableStart,seen=new Set(),covered=new Set();
      for(const [i,t]of tables.items.entries()){
        const p='$.tables.items['+i+']',start=result.issues.length;
        if(!fields(t,['tenantId','tableId','routing','partitionKey','mappingVersion','asOf','totalRows','maxRowsPerGroup','limitSource','groups','hotKeyAssessment','hotKeys'],p))continue;
        const expected=tenants.get(t.tenantId),key=JSON.stringify([t.tenantId,t.tableId]);
        if(!expected){error('table-tenant',p,'租户须匹配当前DN目录。');continue;}
        if(t.tableId==null)missing(p+'.tableId','填写唯一表标识，建议使用脱敏模式名和表名。');
        else if(!text(t.tableId)||seen.has(key))error('table-id',p,'同一租户的表标识非法或重复。');
        else {seen.add(key);covered.add(t.tenantId);}
        if(!['all-tenant-groups','single-group'].includes(t.routing))error('table-routing',p,'仅适用逐组分片表或确知单Group表；广播/多副本行不能相加。');
        for(const name of ['partitionKey','mappingVersion','limitSource'])if(!text(t[name]))missing(p+'.'+name,'填写当前候选的路由/分片键、映射版本或项目阈值出处。');
        const at=metadata?.instant(t.asOf),checkAt=metadata?.instant(now);
        if(t.asOf==null)missing(p+'.asOf','填写同一目标期数据快照采集或模型出具的UTC时刻。');
        else if(!Number.isFinite(at)||at>checkAt)error('table-time',p+'.asOf','时刻须为有效且不晚于检查时刻的UTC时间。');
        for(const name of ['totalRows','maxRowsPerGroup']){
          if(t[name]==null)missing(p+'.'+name,'补同一目标期逻辑表记录数或项目单Group行数上限。');
          else if(!count(t[name])||name==='maxRowsPerGroup'&&t[name]===0)error('row-count',p+'.'+name,'行数必须是精确安全整数，上限须大于0。');
        }
        const groups=new Map();
        if(!arr(t.groups))error('table-groups',p+'.groups','逐Group目录应为数组。');
        for(const g of list(t.groups)){
          if(!fields(g,['groupId','rows'],p+'.groups'))continue;
          if(!expected.has(g.groupId)||groups.has(g.groupId)){error('group-reference',p+'.groups','存在跨租户、不属于当前候选或重复的Group。');continue;}
          groups.set(g.groupId,g.rows);
          if(g.rows==null)missing(p+'.groups','补 Group '+g.groupId+' 行数，实际为空可填0。');
          else if(!count(g.rows))error('row-count',p+'.groups','Group行数必须为安全非负整数。');
        }
        if(t.routing==='single-group'&&groups.size!==1||t.routing==='all-tenant-groups'&&groups.size!==expected.size)
          missing(p+'.groups','逐Group覆盖不全，不能用已知平均值替代最大Group。');
        const countsKnown=groups.size>0&&[...groups.values()].every(count);
        if(countsKnown&&count(t.totalRows)&&(t.routing==='single-group'?groups.size===1:groups.size===expected.size)&&
           [...groups.values()].reduce((sum,value)=>sum+BigInt(value),0n)!==BigInt(t.totalRows))
          error('row-conservation',p+'.groups','逻辑表总行数与逐Group合计不一致，检查快照和数据范围，勿重复计副本。');
        const hotStart=result.issues.length;
        if(t.hotKeyAssessment==='unknown'||t.hotKeyAssessment==null)missing(p+'.hotKeyAssessment','采集单个路由键的集中度，不能把空清单当作没有热点。');
        else if(!['listed','none-in-scope'].includes(t.hotKeyAssessment))error('hot-assessment',p+'.hotKeyAssessment','只接受unknown/listed/none-in-scope。');
        const hot=new Map(),rowsByGroup=new Map();
        if(!arr(t.hotKeys)||(t.hotKeyAssessment==='listed'?t.hotKeys.length===0:t.hotKeys.length!==0))
          error('hot-list',p+'.hotKeys','已列热点须提供非空清单；未知或声明范围内无热点须为空。');
        for(const h of list(t.hotKeys)){
          if(!fields(h,['keyId','groupId','rows'],p+'.hotKeys'))continue;
          if(!text(h.keyId)||hot.has(h.keyId)||!groups.has(h.groupId)||!count(h.rows)){error('hot-reference',p+'.hotKeys','热点键须为唯一脱敏ID、当前表的已列Group及有效行数。');continue;}
          hot.set(h.keyId,h.rows);rowsByGroup.set(h.groupId,(rowsByGroup.get(h.groupId)||0n)+BigInt(h.rows));
        }
        for(const [g,sum]of rowsByGroup)if(count(groups.get(g))&&sum>BigInt(groups.get(g)))error('hot-conservation',p+'.hotKeys','同组不同已列路由键的合计超出该组行数。');
        const sorted=[...groups].filter(([,v])=>count(v)).sort((a,b)=>b[1]-a[1]);
        const peak=sorted[0],maxKey=hot.size?Math.max(...hot.values()):null;
        const limit=count(t.maxRowsPerGroup)&&t.maxRowsPerGroup>0?t.maxRowsPerGroup:null;
        const lowerBound=limit!=null&&count(t.totalRows)?Number((BigInt(t.totalRows)+BigInt(limit)-1n)/BigInt(limit)):null;
        const reliable=tableReady&&!result.issues.slice(start,hotStart).some(x=>x.severity==='error')&&
          text(t.tableId)&&text(t.mappingVersion)&&text(t.partitionKey)&&text(t.limitSource)&&Number.isFinite(at)&&at<=checkAt&&limit!=null;
        if(reliable&&peak?.[1]>limit)error('group-over-limit',p+'.groups','表 '+t.tableId+' 的 '+peak[0]+' 为 '+peak[1]+' 行，超过项目上限 '+limit+' 行；按新路由重做逐组分布验证。');
        if(reliable&&maxKey>limit&&!result.issues.slice(hotStart).some(i=>i.severity==='error'&&!i.code.endsWith('group-over-limit')))
          error('hot-key-over-limit',p+'.hotKeys','单个路由键已有 '+maxKey+' 行，超过项目单Group上限；仅增Group不解除该键集中。');
        const entry={tenantId:t.tenantId,tableId:t.tableId,totalRows:t.totalRows??null,
          maxRowsPerGroup:limit,hottestGroup:peak?.[0]??null,hottestGroupRows:peak?.[1]??null,maxHotKeyRows:maxKey,idealGroupLowerBound:lowerBound,
          status:tableReady?status(start):status(tableStart)};
        result.tables.push(entry);
        result.rows.push({category:'table-distribution',label:tableLabel+' / '+(t.tableId??t.tenantId),status:entry.status,
          detail:'逻辑表 '+(entry.totalRows??'待补')+' 行，已列最重 '+(entry.hottestGroup??'未评估')+' '+(entry.hottestGroupRows??'未评估')+
            ' 行，项目单组上限 '+(limit??'待补')+' 行，已列单键最大 '+(maxKey??'未评估')+' 行；理想均匀组数下界 '+(lowerBound??'未评估')+'，分片调整后须重新测算。'});
      }
      for(const tenant of tenants.keys())if(!covered.has(tenant))missing('$.tables.items','租户 '+tenant+' 未提供表级评审项；不能将已列样本当全租户覆盖。');
    }
  }
  if(!result.tables.length&&tenants.size)empty('table-distribution',tableLabel,'缺少适用于当前候选的逐表逐Group行数与热点。');
  const catalog=metroCatalog(context,material,reports);
  result.metroBindings=[...catalog.links].map(([linkId,binding])=>({linkId,binding}));
  const metroStart=result.issues.length;
  if(input.metro==null){
    if(isMetroPossible)missing('$.metro','待识别同城DN复制路径并补RTT观测。');
  }else if(fields(input.metro,['scopeSource','items'],'$.metro')){
    if(!text(input.metro.scopeSource))missing('$.metro.scopeSource','确认适用复制连接目录及采集范围，包含正向连接与返回选路。');
    if(catalog.unclassified.length)missing('$.metro','复制方向中仍有未核的端点、城市归属或跨组用途：'+catalog.unclassified.slice(0,5).join(' / ')+'。');
    if(!catalog.links.size&&!catalog.absent)missing('$.metro','无已识别的同城DN复制路径，先补组件连接、物理机房与城市范围；不按拓扑命名猜。');
    if(!arr(input.metro.items)||input.metro.items.length>LIMITS.links)error('metro-budget','$.metro.items','RTT目录须为最多1000条。');
    else{
      const metroReady=result.issues.length===metroStart,seen=new Set();
      for(const [i,row]of input.metro.items.entries()){
        const p='$.metro.items['+i+']',start=result.issues.length;
        if(!fields(row,['linkId','binding','target','observation'],p))continue;
        if(!text(row.linkId)||seen.has(row.linkId)){error('metro-link',p+'.linkId','连接ID缺失或重复。');continue;}
        if(!catalog.links.has(row.linkId)){
          if(catalog.unclassified.includes(row.linkId)||!catalog.available)missing(p+'.linkId','当前连接的物理机房或城市待核。');
          else error('metro-link',p+'.linkId','连接不属于当前已识别的同城同组DN复制范围。');
          continue;
        }
        seen.add(row.linkId);
        const binding=catalog.links.get(row.linkId);
        if(binding==null||row.binding==null)missing(p+'.binding','当前往返物理选路或同组写确认声明未齐，补齐后重新下载模板。');
        else if(!same(row.binding,binding))error('stale-metro-binding',p+'.binding','往返路径、端点、机房或写确认策略已变，须按新路径重采。');
        const t=row.target,o=row.observation;
        const targetFields=['percentile','maxRttMs','minimumSuccessfulSamples','maxTimeoutPermille','load','source'];
        const obsFields=['metric','initiatorInstanceId','percentile','rttMs','attempts','timeouts','start','end','method','load','evidenceIds'];
        if(!fields(t,targetFields,p+'.target')||!fields(o,obsFields,p+'.observation'))continue;
        if(o.metric!=='round-trip-ms')error('metro-metric',p+'.observation.metric','只接受从复制发起端测得的往返毫秒，单程或应用耗时不能直接比较。');
        if(binding&&o.initiatorInstanceId!==binding.sourceInstanceId)
          error('metro-initiator',p+'.observation.initiatorInstanceId','实测发起端须匹配当前有向复制连接。');
        const tails=new Map([[95,20],[99,100],[99.9,1000]]);
        const min=tails.get(t.percentile);
        if(t.percentile==null||o.percentile==null||t.maxRttMs==null||t.minimumSuccessfulSamples==null||t.maxTimeoutPermille==null||o.rttMs==null||o.attempts==null||o.timeouts==null)
          missing(p,'补项目和实测分位数、毫秒门槛、采样与超时预算。');
        if(t.percentile!=null&&!min||o.percentile!=null&&!tails.has(o.percentile)||t.percentile!=null&&o.percentile!=null&&o.percentile!==t.percentile)
          error('percentile',p,'项目与观测须为同一P95、P99或P99.9；不得混用平均或单程测值。');
        if(t.maxRttMs!=null&&(!ms(t.maxRttMs)||t.maxRttMs===0)||o.rttMs!=null&&!ms(o.rttMs)||
           t.minimumSuccessfulSamples!=null&&(!count(t.minimumSuccessfulSamples)||min&&t.minimumSuccessfulSamples<min)||
           t.maxTimeoutPermille!=null&&(!count(t.maxTimeoutPermille)||t.maxTimeoutPermille>1000)||
           o.attempts!=null&&(!count(o.attempts)||o.attempts===0)||o.timeouts!=null&&(!count(o.timeouts)||o.timeouts>o.attempts))
          error('sample-value',p,'检查正的毫秒门槛、最少成功样本数、0–1000超时千分比及尝试/超时整数。');
        if(!text(t.load))missing(p+'.target.load','登记项目门槛适用的负载/采样工况ID。');
        else if(text(o.load)&&t.load!==o.load)error('metro-load',p+'.observation.load','实测工况与项目门槛不匹配。');
        const from=metadata?.instant(o.start),to=metadata?.instant(o.end),checkAt=metadata?.instant(now);
        if(o.start==null||o.end==null||!text(t.source)||!text(o.method)||!text(o.load))
          missing(p,'补项目门槛出处、同次UTC起止、从复制发送端发起的RTT方法及采样负载。');
        else if(!Number.isFinite(from)||!Number.isFinite(to)||from>=to||to>checkAt)error('sample-window',p,'观测窗口必须为有效UTC、严格递增且已经结束。');
        proof(o.evidenceIds,['network'],p+'.observation.evidenceIds',to);
        const ready=text(input.metro.scopeSource)&&result.issues.length===start;
        const successful=count(o.attempts)&&count(o.timeouts)&&o.attempts>=o.timeouts?o.attempts-o.timeouts:null;
        if(ready){
          if(BigInt(o.timeouts)*1000n>BigInt(o.attempts)*BigInt(t.maxTimeoutPermille))
            error('timeout-over-budget',p,'往返超时超过项目千分比门槛，不能用成功样本的RTT掩盖失败。');
          if(successful<t.minimumSuccessfulSamples)missing(p,'成功样本不足，不能比较该分位RTT。');
          else if(o.rttMs>t.maxRttMs)error('rtt-over-limit',p,'连接 '+row.linkId+' 的 P'+t.percentile+' RTT '+o.rttMs+' ms 超过项目 '+t.maxRttMs+' ms 门槛；复核链路和确认路径。');
        }
        const entry={linkId:row.linkId,groupId:binding?.groupId??null,percentile:o.percentile??null,rttMs:o.rttMs??null,maxRttMs:t.maxRttMs??null,
          successful,attempts:o.attempts??null,timeouts:o.timeouts??null,confirmationPolicy:binding?.confirmation?.policyId??null,
          status:result.issues.length!==start?status(start):metroReady?status(start):status(metroStart)};
        result.metro.push(entry);
        result.rows.push({category:'metro-rtt',label:metroLabel+' / '+row.linkId,status:entry.status,
          detail:'P'+(entry.percentile??'待补')+' RTT '+(entry.rttMs??'待补')+' ms / 项目 '+(entry.maxRttMs??'待补')+' ms；成功 '+(successful??'待补')+
            ' / 尝试 '+(entry.attempts??'待补')+'；确认策略 '+(entry.confirmationPolicy??'待补')+'，写确认延迟、RPO、RTO未评估。'});
      }
      for(const id of catalog.links.keys())if(!seen.has(id))missing('$.metro.items','同城复制连接 '+id+' 缺观测；不能只挑已过连接。');
    }
  }
  if(!result.metro.length&&isMetroPossible){
    if(catalog.absent&&text(input.metro?.scopeSource)&&result.issues.length===metroStart){
      result.rows.push({category:'metro-rtt',label:metroLabel,status:'不适用（声明范围）',
        detail:'当前已分类的同组DN复制连接中未列跨机房同城路径；未声明的路径和异地时延需另核。'});
    }else empty('metro-rtt',metroLabel,'当前缺少匹配城市、选路、确认策略和项目门槛的RTT观测。');
  }
  return result;
}

function withdraw(report){
  const downgrade=row=>row.status==='声明条件满足，待独立核验'?{...row,status:'未评估（上层已阻断）'}:row;
  return {...report,rows:report.rows.map(downgrade),tables:report.tables.map(downgrade),metro:report.metro.map(downgrade)};
}
const api={SCHEMA,LIMITS,template,evaluate,withdraw};
root.GoldenDBScenarioConstraints=api;
if(node)module.exports=api;
})(globalThis);
