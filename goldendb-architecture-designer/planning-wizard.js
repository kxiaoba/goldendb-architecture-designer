/* Business screening and survey hand-off. Cluster design stays in the selected planning entry. */
(function(root){
'use strict';

const node=typeof module==='object'&&module.exports;
const batchWindow=root.GoldenDBBatchWindowReview||(node?require('./batch-window-review.js'):null);
const versions=root.GoldenDBVersionCapabilities||(node?require('./version-capabilities.js'):null);
const intake=root.GoldenDBBusinessIntake||(node?require('./business-intake.js'):null);
const strict=root.GoldenDBStrictJsonSource||(node?require('./strict-json-source.js'):null);
const SCHEMA='goldendb-planning-wizard-v2',LEGACY_SCHEMA='goldendb-planning-wizard-v1';
const HANDOFF='goldendb-project-handoff-v2',LEGACY_HANDOFF='goldendb-project-handoff-v1';
const PROFILE_VERSION='goldendb-review-profiles-20261212-v2';
const TIB_CONVERSION='TiB-to-TB-v1';
const metadata=['capacityConversion','tenantId','tenantName','revision','projectName','previousCapacitySource','previousOnlineSource','previousBatchSource'];
const failureScopes={unknown:'待确认',host:'单台主机故障',site:'整座机房失效',city:'整座城市失效'};
const siteInventories={unknown:'待盘点',single:'一个机房',metro:'同城两个机房',remote:'同城两个机房，另有异地中心',dual:'两地各两个机房',five:'三地五中心（含同城双中心）',custom:'自定义站点（按城市盘点）'};
const customSiteFields=['localSiteCount','remoteSiteCount','plannedSiteCount','siteMemo','remoteCityCount','drspPair'];
function siteQuestions({siteInventory,localSiteCount,remoteSiteCount,remoteCityCount}){
  const cities=siteInventory==='custom'&&Number.isSafeInteger(remoteSiteCount)&&remoteSiteCount>=2;
  return {cities,pair:cities&&localSiteCount===2&&remoteSiteCount===2&&remoteCityCount===1};
}
const GUIDE_URL='https://www.zte.com.cn/content/dam/zte-site/res-www-zte-com-cn/mediares/golden_db/pdf/report2024010303.pdf';
const MATRIX_URL='https://www.zte.com.cn/china/about/news/20260527C2.html';

const scenes={
  unknown:'待确认',bankCore:'银行 · 核心',bankPeripheral:'银行 · 周边',
  financeCore:'非银金融 · 核心',financePeripheral:'非银金融 · 周边',
  governmentCore:'政务 · 核心',governmentPeripheral:'政务 · 周边',
  carrierCore:'运营商 · 核心',carrierPeripheral:'运营商 · 周边'
};
const topologies={
  unknown:'待确认',local1az:'本地单机房',local2az:'同城双中心',
  twoSiteThreeDc:'两地三中心',threeSiteFiveDc:'三地五中心 · 专项评审',twoSiteFourDcDrsp:'两地四中心 · DRSP 双集群'
};
const compatibility={unknown:'待确认',mysql:'MySQL',oracle:'Oracle',postgresql:'PostgreSQL',other:'其他目标兼容需求'};
const referenceMachines={
  lab64:{cores:64,memoryGb:256,diskCount:8,diskTb:3.84},
  lab96:{cores:96,memoryGb:512,diskCount:12,diskTb:3.84}
};
const hosts={unknown:'待盘点'};
for(const [key,m] of Object.entries(referenceMachines)){
  hosts[key]='参考机型 · '+m.cores+' 核 / '+m.memoryGb+' GB / '+m.diskCount+' × '+m.diskTb+' TB';
}
hosts.custom='按实际机型填写';
const labels={distributed:'优先评估分布式',compare:'集中式与分布式均需评审',centralized:'可评估集中式',unknown:'待补容量或负载'};
const projectReference={lowTb:4,upperTb:16,lowQps:50000,upperQps:80000,upperTps:2000};
function empty(){
  return {
    failureScope:'unknown',siteInventory:'unknown',criticalDependency:'unknown',
    localSiteCount:null,remoteSiteCount:null,plannedSiteCount:null,siteMemo:null,remoteCityCount:null,drspPair:null,
    capacityConversion:null,projectId:null,projectName:null,revision:1,previousCapacitySource:null,previousOnlineSource:null,
    scene:'unknown',dataTb:null,indexPercent:null,replicaLog:null,externalBackup:null,growthPercent:null,qps:null,tps:null,topology:'unknown',
    compatibility:'unknown',host:'unknown',years:3,capacityBasis:'current',onlineBasis:'current',policy:'guide',
    policyRef:null,purpose:'unknown',batch:'unknown',capacitySource:null,onlineSource:null,
    batchBasis:'unknown',batchSource:null,batchSamples:null,previousBatchSource:null,
    rpoSeconds:null,rtoSeconds:null,batchTransactions:null,batchSql:null,batchWindowSeconds:null,batchOverlap:'unknown',
    tenantId:null,tenantName:null,cores:null,memoryGb:null,diskCount:null,diskTb:null,raid:'unknown'
  };
}
const capacityDetails=['indexPercent','replicaLog','externalBackup'];
const finite=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER;
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function normalize(raw){
  const issues=[],data=empty();
  const error=(field,message)=>issues.push({field,message});
  if(!record(raw))return {data,issues:[{field:'draft',message:'规划输入应为 JSON 对象。'}]};
  for(const key of Object.keys(raw)){
    if(!Object.hasOwn(data,key))error('draft','输入包含未知字段 '+key+'，请使用当前向导模板。');
    else data[key]=raw[key];
  }
  const allowed={
    failureScope:Object.keys(failureScopes),siteInventory:Object.keys(siteInventories),criticalDependency:['unknown','yes','no'],
    scene:Object.keys(scenes),topology:Object.keys(topologies),compatibility:Object.keys(compatibility),host:Object.keys(hosts),
    capacityBasis:['current','planned','unknown'],onlineBasis:['current','planned','unknown'],
    policy:['guide','comparison','project'],purpose:['unknown','new','replacement','expansion'],
    batch:['unknown','none','present'],batchBasis:['unknown','current','planned'],batchOverlap:['unknown','none','present'],raid:['unknown','raid10','other']
  };
  for(const [key,values] of Object.entries(allowed))if(!values.includes(data[key])){
    error(key,'请选择列表中的选项。');
    data[key]=empty()[key];
  }
  if(data.capacityConversion!==null&&data.capacityConversion!==TIB_CONVERSION)
    error('capacityConversion','不支持该容量换算记录。');
  if(!Number.isSafeInteger(data.revision)||data.revision<1||data.revision>=Number.MAX_SAFE_INTEGER)
    error('revision','项目修订号必须是正整数。');
  if(data.siteInventory!=='custom'&&customSiteFields.some(k=>data[k]!==null))
    error('siteInventory','预设机房不能同时携带自定义盘点，请核对文件中的站点类型。');
  const questions=siteQuestions(data);
  if(data.remoteCityCount!==null&&(!questions.cities||!Number.isSafeInteger(data.remoteCityCount)||
     data.remoteCityCount<1||data.remoteCityCount>data.remoteSiteCount))
    error('remoteCityCount','至少有两个异地机房时才填写城市数，请填 1 到异地现有机房数之间的整数。');
  if(data.drspPair!==null&&(!questions.pair||!['yes','no'].includes(data.drspPair)))
    error('drspPair','仅在两地各两个机房时确认是否按 DRSP 双集群规划。');
  const limits={
    localSiteCount:[true,0,Number.MAX_SAFE_INTEGER],remoteSiteCount:[true,0,Number.MAX_SAFE_INTEGER],
    plannedSiteCount:[true,0,Number.MAX_SAFE_INTEGER],
    indexPercent:[false,0,Number.MAX_SAFE_INTEGER],replicaLog:[false,0,Number.MAX_SAFE_INTEGER],externalBackup:[false,0,Number.MAX_SAFE_INTEGER],
    dataTb:[false,0,1e8],growthPercent:[false,0,1000],qps:[false,0,Number.MAX_SAFE_INTEGER],tps:[false,0,Number.MAX_SAFE_INTEGER],
    rpoSeconds:[true,0,31536000],rtoSeconds:[true,1,31536000],batchTransactions:[true,0,Number.MAX_SAFE_INTEGER],
    batchSql:[true,0,Number.MAX_SAFE_INTEGER],batchWindowSeconds:[true,1,31536000],years:[true,0,100],cores:[true,1,4096],memoryGb:[false,1,1e6],diskCount:[true,1,1024],diskTb:[false,.001,1e4]
  };
  for(const [key,[integer,min,max]] of Object.entries(limits)){
    const value=data[key];
    if(value!==null&&(!finite(value)||value<min||value>max||(integer&&!Number.isSafeInteger(value)))){
      error(key,'填写 '+min+'–'+max+' 的'+(integer?'整数。':'有效数值。'));
    }
  }
  for(const [key,max] of Object.entries({siteMemo:200,projectId:200,projectName:200,previousCapacitySource:400,previousOnlineSource:400,previousBatchSource:400,batchSource:400,policyRef:240,capacitySource:400,onlineSource:400,tenantId:120,tenantName:200})){
    const value=data[key];
    if(value!==null&&(typeof value!=='string'||!value||value!==value.trim()||value.length>max||/[\u0000-\u001f\u007f]/.test(value))){
      error(key,'填写不超过 '+max+' 字符的单行文本。');
    }
  }
  if(data.host==='custom'&&data.raid==='raid10'&&Number.isSafeInteger(data.diskCount)&&(data.diskCount<4||data.diskCount%2)){
    error('diskCount','RAID10 参考口径至少 4 块盘且为偶数。请核对控制器和盘组。');
  }
  if(data.policy==='project'&&!data.policyRef)error('policyRef','填写项目策略的版本及批准记录编号，或切换为仅比较。');
  if(data.capacityBasis==='planned'&&data.growthPercent!==null)error('growthPercent','已含增长的目标期总量无需再填年增长率。');
  if(data.capacityBasis!=='current'&&(data.indexPercent!==null||data.replicaLog!==null))
    error('capacityBasis','只有当前表量可拆分索引和日志。目标期净量已含这两项。');
  return {data,issues};
}
function categoryByPolicy({volume,tps,qps},policy){
  if(policy==='guide'){
    const reference=versions.adviseV6Shape({dataTb:volume,tps,qps});
    return Object.keys(labels).find(key=>labels[key]===reference.result)??'unknown';
  }
  const {lowTb,upperTb,lowQps,upperQps,upperTps}=projectReference;
  if(volume>upperTb||qps>upperQps||tps>upperTps)return 'distributed';
  if([volume,tps,qps].some(value=>value===null))return 'unknown';
  return volume>=lowTb||qps>lowQps?'compare':'centralized';
}
const deploymentReferences=Object.freeze({
  local2az:Object.freeze({
    title:'V6 同城双中心参考模板',
    review:'两生产中心独立满足接管目标；核对同城往返时延、TEAM／投票与写入确认。逐侧失效演练后核对恢复可写、事务对账和降级容量。'
  }),
  twoSiteThreeDc:Object.freeze({
    title:'V6 两地三中心参考模板',
    review:'本地、同城按批准的接管目标对等规划。异地范围与规格另定；分别验证同城接管、异地复制／切换和回切，不共用一套恢复目标。'
  })
});
function deploymentReference(topology){
  const reference=deploymentReferences[topology];
  return reference?{...reference,version:PROFILE_VERSION,source:GUIDE_URL,canDeploy:false}:null;
}
const review = {
  bank:'核对提交结果、账务对账、关键交易首笔恢复以及接管后延迟。',
  finance:'核对交易或清算窗口、提交结果、对账与异常回退。',
  government:'核对应用兼容、网络区划、跨部门依赖和实际接管路径。',
  carrier:'核对联机与跑批重叠、热点分片及故障后的剩余容量。'
};
const acceptanceTasks={
  bankCore:'核查核心账务。逐笔对账、处理未决交易，验证日终批量与接管后的连续可写窗口。',
  bankPeripheral:'验证登录、网关、连接池重连到交易回执。重试不得重复扣款。',
  financeCore:'核查清算截止时间、批量重跑与冲正。核对外部流水及总分一致性。',
  financePeripheral:'验证保单查询时效、降级读取、回源压力和恢复后的追平时间。',
  governmentCore:'核查政务网络区划，实测申报、统一受理、回执和归档。防止重复受理。',
  governmentPeripheral:'核查信息公开范围、缓存重建、备份版本及恢复后的可查询时间。',
  carrierCore:'叠加热号段和话单重放，核对扣费幂等、积压清空时间及接管后 P99。',
  carrierPeripheral:'核查客服工单、消息顺序与开通结果，演练断点续传、补偿和重试。'
};
const projectTasks={
  new:'新建需核对机型与标定，验证空库恢复和首批数据。',
  replacement:'替换需核对 SQL、驱动和增量追平，分别演练首次目标写入前后的回退。',
  expansion:'扩容先冻结现网资产和分片，区分新增、迁移与保留资源。'
};
const specialLayouts={
  threeSiteFiveDc:{name:'三地五中心',check:'核对集群划分、仲裁位置和接管范围。'},
  twoSiteFourDcDrsp:{name:'两地四中心 DRSP 双集群',check:'核实同步对象、方向与反向同步条件。'}
};
function specialReviewFor(topology,pending=''){
  if(!Object.hasOwn(specialLayouts,topology))return '';
  const special=specialLayouts[topology];
  return special.name+'须专项评审。'+pending+special.check+'组网适配和现场验收仍待确认。';
}
function networkAdvice(data){
  const {failureScope:scope,scene,topology}=data;
  let sites=data.siteInventory;
  const peripheral=typeof scene==='string'&&scene.endsWith('Peripheral');
  const dependent=peripheral&&data.criticalDependency==='yes';
  const needsPeer=scope!=='host'||dependent;
  const info={recommended:null,candidates:[],task:acceptanceTasks[scene]||'请确认核心交易和关键依赖。',
    purpose:projectTasks[data.purpose]||'',dependent,canDeploy:false};
  const answer=(status,title,reason,extra={})=>{
    const result={...info,status,title,reason,...extra};
    // A requested layout still needs review when site details are missing or conflict.
    const key=result.evaluated||topology;
    const notice=specialReviewFor(key,status==='unknown'?'请先确认故障范围和可用机房。':'');
    if(notice){
      result.specialReview=notice;
      if(status==='special'||status==='unknown')result.reason+=result.specialReview;
    }
    return result;
  };
  if(sites==='custom'){
    const {localSiteCount:local,remoteSiteCount:remote,plannedSiteCount:planned}=data;
    if([local,remote,planned].some(n=>n!==null&&(!Number.isSafeInteger(n)||n<0)))
      return answer('review','请修正机房数','现有和拟新增的机房数必须是非负整数，未知请留空。');
    const count=n=>n===null?'待盘点':n+' 个';
    info.inventory='生产城市 '+count(local)+' · 异地 '+count(remote)+' · 拟新增 '+count(planned)+'（不计入现有机房）';
    const {cities,pair}=siteQuestions(data);
    const {remoteCityCount,drspPair}=data;
    if(cities)info.inventory+=' · 异地城市 '+(Number.isSafeInteger(remoteCityCount)?remoteCityCount+' 座':'待确认');
    if(pair)info.inventory+=' · DRSP 双集群'+(drspPair==='yes'?'已选':drspPair==='no'?'未采用':'待确认');
    const zero=scope==='city'&&data.rpoSeconds===0?'普通异步复制不能证明城市级零丢失。':'';
    if(scope==='unknown')return answer('review','先确认需要承受的故障','保留自定义盘点，故障范围未确认前不推荐组网。',{checkField:'failureScope'});
    if(local===0)return answer('gap','生产城市没有可用机房','先确认生产城市和可用站点，拟建机房不能接管现有业务。'+zero,{checkField:'localSiteCount'});
    if(scope==='city'&&remote===0)
      return answer('gap','现有站点无法覆盖城市失效','现有异地机房为 0。需补齐独立异地站点并验证链路、接管与回切。'+zero,{checkField:'remoteSiteCount'});
    if(local===null||remote===null)
      return answer('review','自定义站点待盘点','请分别确认生产城市和异地的现有机房数。未盘点的数量留空，确认没有才填 0。'+zero,
        {checkField:local===null?'localSiteCount':'remoteSiteCount'});
    // Counts do not establish how remote sites are grouped into cities or clusters.
    if(local===1&&remote===0)sites='single';
    else if(local===2&&remote===0)sites='metro';
    else if(local===2&&remote===1)sites='remote';
    else if(cities&&remoteCityCount===null)
      return answer('review','异地机房分布待确认','请核对现有异地机房分布在几座城市。不要计入生产城市或拟新增站点。'+zero,{checkField:'remoteCityCount'});
    else if(pair&&drspPair===null)
      return answer('review','两地四中心的集群规划待确认','请确认是否采用 DRSP 双集群。两地各有两个机房不能证明双集群关系。'+zero,{checkField:'drspPair'});
    else if(pair&&drspPair==='yes')sites='dual';
    else if(local===2&&remote===3&&remoteCityCount===2)sites='five';
    else if(pair&&drspPair==='no')
      return answer('review','未采用 DRSP 双集群','请核对实际集群边界、复制关系与切换范围。保留当前选择，不推荐 DRSP 方案。'+zero,{checkField:'drspPair'});
    else return answer('review',zero?'城市级零丢失须专项验证':'自定义布局须专项核对',
      zero+'按城市核对机房分布、生产和接管容量、复制边界及仲裁位置。机房总数无法确定集群边界。'+
      (zero?'需验证跨城写确认及故障隔离。':''),
      {checkField:zero?'rpoSeconds':'siteInventory'});
  }
  if(!Object.hasOwn(failureScopes,scope)||!Object.hasOwn(siteInventories,sites)||scope==='unknown'||sites==='unknown')
    return answer('unknown','待确认故障范围与可用机房','先说明业务需要承受的故障，再盘点实际站点。未确认前不默认选择机房或副本数。');
  if(scope==='city'&&['single','metro'].includes(sites))
    return answer('gap','现有站点无法覆盖城市失效','同城机房可能同时不可用。可评估补齐同城双站和异地中心，形成两地三中心。单列城市级恢复时限和允许损失，核实异地资源、链路与回切。'+(data.rpoSeconds===0?'普通异步复制不能证明城市级零丢失。':''));
  if(needsPeer&&sites==='single')
    return answer('gap','缺少独立的第二机房',dependent?'该周边系统阻断核心交易。请对齐核心恢复目标并补齐同城站点。':'单机房无法覆盖整机房失效。请补齐同城独立机房、链路和可接管资源。');
  if(scope==='city'&&data.rpoSeconds===0)
    return answer('review','城市级零丢失须专项验证','排除普通异步灾备示例。核对跨城写确认、仲裁、链路时延、故障隔离和实测事务对账。');
  if(sites==='single')
    return answer('review','单中心仅作专项评估','单机房仅能讨论主机故障与备份恢复，不能覆盖机房失效。生产单机房受当前策略限制，不能自动进入实施。');
  const remote=sites==='dual'?'twoSiteFourDcDrsp':sites==='five'?'threeSiteFiveDc':sites==='remote'?'twoSiteThreeDc':null;
  const candidates=scope==='city'?[remote]:['local2az',...(remote?[remote]:[])];
  const recommended=candidates[0];
  const reason=scope==='city'?'排除仅同城方案。异地需独立核对接管业务范围、数据损失窗口、复制积压与回切。':
    '本地、同城各自按批准的接管负载测算。需逐侧演练机房失效、网络分区和恢复可写；同城不能覆盖城市失效。';
  const selected=candidates.includes(topology);
  const conflict=topology!=='unknown'&&!selected;
  if(conflict)return answer('conflict','指定组网与现有条件不符',
    '请重新确认指定组网。可比较'+topologies[recommended]+'。'+reason,{recommended,candidates});
  // The default stays available even when the operator evaluates another eligible layout.
  const evaluated=selected?topology:recommended;
  const special=specialLayouts[evaluated];
  const choice={recommended,candidates,evaluated};
  if(special){
    const distribution=data.siteInventory==='custom'&&sites==='five'?'两座异地城市分别有 2 个和 1 个机房。':'';
    return answer('special','专项比较 · '+special.name,reason+distribution,choice);
  }
  return answer('candidate',(selected?'已选评估 · ':'建议评估 · ')+topologies[evaluated],reason,choice);
}
function profile(data,network){
  if(data.scene==='unknown'||!Object.hasOwn(scenes,data.scene))return null;
  const industry=data.scene.replace(/(Core|Peripheral)$/,'');
  const core=data.scene.endsWith('Core');
  const notes=[review[industry],core?'完成整中心故障、网络分区和业务恢复演练。':
    '按中断容忍度审核同城备选，验证备份恢复；关键依赖按核心级验收。'];
  const selected=data.topology;
  if(selected==='twoSiteThreeDc')notes.push('分开确认同城与异地的复制、切换、恢复目标及异地接管范围。');
  if(selected==='local1az')notes.push('单机房不覆盖整机房失效；只在业务批准的故障范围内专项评估。');
  const candidates=network.candidates;
  return {id:data.scene,version:PROFILE_VERSION,candidates,selected,notes,reference:GUIDE_URL};
}
function assess(raw){
  const {data,issues}=normalize(raw),pending=[];
  const missing=(field,message)=>pending.push({field,message});
  const network=networkAdvice(data);
  if(['gap','review','conflict'].includes(network.status))missing(network.checkField||'topology',network.title+'。'+network.reason);
  if(data.failureScope==='unknown')missing('failureScope','请确认业务需要承受的故障。');
  if(data.siteInventory==='unknown')missing('siteInventory','请核对实际可用机房。');
  if(data.scene.endsWith('Peripheral')&&data.criticalDependency==='unknown')missing('criticalDependency','核实周边中断是否会阻断核心业务。');
  if(network.dependent)missing('criticalDependency','该系统影响核心业务，恢复目标须与核心交易链路核对。');
  let volume=null;
  if(data.capacityBasis==='planned'&&finite(data.dataTb))volume=data.dataTb;
  if(data.capacityBasis==='current'&&finite(data.dataTb)&&Number.isSafeInteger(data.years)&&
    (data.years===0||finite(data.growthPercent))){
    // Mirror buildBusinessTenantPlans. Only known components contribute to a partial lower bound.
    const known=data.dataTb*(1+(finite(data.indexPercent)?data.indexPercent/100:0))+
      (finite(data.replicaLog)?data.replicaLog:0);
    const projected=data.years===0?known:known*(1+data.growthPercent/100)**data.years;
    if(finite(projected))volume=projected;
    else issues.push({field:'growthPercent',message:'推算容量超过安全计算范围，请核对增长率或年限。'});
  }
  const missingParts=data.capacityBasis==='current'?
    [data.indexPercent===null?'索引占比':'',data.replicaLog===null?'随副本日志':''].filter(Boolean):[];
  const volumeComplete=volume!==null&&!missingParts.length;
  if(missingParts.length&&volume!==null)missing('dataTb','暂按已知项给出容量下界，待补'+missingParts.join('、')+'。');
  if(data.externalBackup===null&&data.dataTb!==null)missing('externalBackup','请单独核对独立备份池。未知留空，确认无需独立备份可填 0。');
  if(data.capacityBasis==='planned'&&data.years===null)missing('years','补充目标期年限，已含增长的总量不再重复增长。');
  if([data.dataTb,data.qps,data.tps].includes(0))missing('dataTb','已保留零值，请确认空库、只读业务或峰值采样范围，不能据此确认容量和性能。');
  if(data.host==='custom'&&finite(data.diskCount)&&finite(data.diskTb)&&volume!==null&&volume>data.diskCount*data.diskTb)
    missing('host','单份数据量超过单机裸盘总量，请核对分片、可用盘及各主机水位。');
  if(volume===null)missing('dataTb','补齐容量口径、数据量与增长，或直接填写已测算的目标期单份净量。');
  if(data.tps===null||data.onlineBasis==='unknown')missing('tps','同一峰值窗口的事务计数增量 ÷ 秒数，记录提交与回滚范围。');
  if(data.qps===null||data.onlineBasis==='unknown')missing('qps','同一峰值窗口的 SQL 执行次数增量 ÷ 秒数，记录统计范围。');
  if(data.scene==='unknown')missing('scene','从业务台账确认行业与系统重要性。');
  if(data.topology==='unknown')missing('topology','请确认评估组网，选择候选不会批准部署。');
  if(data.rpoSeconds===null||data.rtoSeconds===null)missing(data.rpoSeconds===null?'rpoSeconds':'rtoSeconds','登记该故障范围对应的业务 RPO、RTO；缺项不得视为达标。');
  if(Object.hasOwn(specialLayouts,data.topology))missing('topology','此范围走独立专项评审，不生成标准实施模板。');
  if(data.topology==='local1az')missing('topology','单机房无法覆盖整机房故障；确认项目允许的恢复目标与适用范围。');
  if(data.host==='unknown')missing('host','从资产清单取得单机物理核、内存、数据盘和 RAID 口径。');
  if(data.host==='custom'&&[data.cores,data.memoryGb,data.diskCount,data.diskTb].includes(null)){
    missing('host','补齐实际机型的物理核、内存、数据盘块数和每盘容量。');
  }
  if(data.compatibility==='postgresql'||data.compatibility==='other'){
    missing('compatibility','按目标构建核对协议、驱动和关键 SQL。迁移工具支持源库不能证明目标库兼容。');
  }else if(data.compatibility==='unknown')missing('compatibility','确认必须保留的驱动、SQL 语义与常用工具。');
  if(!data.capacitySource)missing('capacitySource','补充容量报告的采集出处。');
  if(!data.onlineSource)missing('onlineSource','补充同窗 TPS/QPS 的采集出处。');
  if(data.batch==='unknown')missing('batch','确认是否跑批，未确认时继续保留未知。');
  if(!data.projectId)missing('projectId','交接前请确认项目编号。');
  if(data.purpose==='unknown')missing('purpose','先确认新建、替换还是扩容，再定现场和验收范围。');
  if(data.purpose==='expansion')missing('purpose','先冻结现网租户、分片、主机与版本清单，再在专家模式做增量评审。');

  let batchReview=null;
  if(data.batch==='present'){
    try{batchReview=batchWindow.evaluate(data);}
    catch(error){issues.push({field:'batchSamples',message:error.message});}
    if(batchReview){
      missing('batch',batchReview.title+'。联机和容量初筛未覆盖批量承载，须在专业页独立复核。');
      if(!data.batchSource)missing('batchSource','登记跑批工作量、窗口和采样来源。');
      if(data.batchBasis==='unknown')missing('batchBasis','确认跑批工作量时点。');
    }
  }else if(data.batchSamples!==null||data.batchOverlap!=='unknown'||
    [data.batchTransactions,data.batchSql,data.batchWindowSeconds].some(v=>v!==null)){
    issues.push({field:'batch',message:'存在跑批工作量或采样，请选择有跑批，或核对后清除。'});
  }
  const batchRates=batchReview?.rates??null;
  if(data.topology==='twoSiteThreeDc'&&data.rpoSeconds===0)
    missing('topology','若零丢失目标包含城市失效，默认异地异步示例不能满足承诺；须提供目标构建写确认机制及实测，不推荐标准实施拓扑。');
  const observed={volume,tps:data.onlineBasis==='unknown'?null:data.tps,qps:data.onlineBasis==='unknown'?null:data.qps};
  const valid=!issues.length;
  const zeroLoad=Object.values(observed).every(value=>value===0);
  const key=valid&&!zeroLoad?categoryByPolicy(observed,data.policy):'unknown';
  const reasons=Object.entries(observed).map(([field,value])=>{
    const signal=value===null?'unknown':categoryByPolicy({volume:0,tps:0,qps:0,[field]:value},data.policy);
    return {field,value,label:value===0?'零值待核':labels[signal]};
  });
  const candidates=[];
  if(valid&&key!=='unknown'){
    if(key!=='distributed')candidates.push('v6-centralized','lite-v7');
    if(key!=='centralized')candidates.push('v6-distributed','v7-distributed');
  }
  const policy={
    mode:data.policy,
    label:data.policy==='guide'?'金融应用指南 §2.2 · 2023 参考筛选':data.policy==='comparison'?
      '4/16 TB 项目矩阵 · 待裁定比较':'4/16 TB 项目矩阵 · 用户声明（未核验实际规则）',
    source:data.policy==='guide'?GUIDE_URL:data.policy==='project'?data.policyRef:null,
    thresholds:data.policy==='guide'?null:{...projectReference}
  };
  return {valid,issues,pending,data,observed,policy,key,reasons,conclusion:!valid?'请修正输入':zeroLoad?'全零输入待核实':labels[key],
    candidates:candidates.map(id=>({id,label:versions.PLANNING_PRODUCTS[id].label})),
    network,batchRates,batchReview,volumeComplete:valid&&volumeComplete,profile:profile(data,network),
    deploymentReference:['gap','conflict','review'].includes(network.status)?null:deploymentReference(data.topology),stage:!valid?'阻断':key==='unknown'?'待补输入':pending.length?'初筛方向／待核验':'规划候选',canDeploy:false,productionApproved:false};
}
function savedInputs(data){
  // Keep standard v2 exports readable by earlier builds with strict field validation.
  const inputs={...data};
  if(data.siteInventory!=='custom')for(const key of customSiteFields)delete inputs[key];
  // Custom projects with no new facts still round-trip through the previous reader.
  for(const key of ['remoteCityCount','drspPair'])if(inputs[key]===null)delete inputs[key];
  return inputs;
}
function draft(result){
  // A draft contains decimal values only. The complete handoff also keeps the source survey.
  return result.valid?{schema:SCHEMA,inputs:{...savedInputs(result.data),capacityConversion:null}}:null;
}
function readDraft(bytes,withOriginal=false){
  const parsed=strict.parse(bytes).data;
  const convert=value=>{
    if(strict.isNumber(value)){
      const number=Number(value.raw);
      if(!finite(number)||strict.decimal(value.raw)!==strict.decimal(String(number)))throw Error('草稿数值超出范围或精度，无法原样恢复。');
      return number;
    }
    return value;
  };
  if(!record(parsed)||![SCHEMA,LEGACY_SCHEMA].includes(parsed.schema)||!record(parsed.inputs)||Object.keys(parsed).length!==2){
    throw Error('请选择向导草稿或业务调研文件。');
  }
  if(parsed.schema===LEGACY_SCHEMA&&['capacityConversion','projectId','projectName','revision','previousCapacitySource','previousOnlineSource','siteInventory','failureScope','criticalDependency','batchBasis','batchSource','batchSamples','previousBatchSource',...capacityDetails,...customSiteFields].some(k=>Object.hasOwn(parsed.inputs,k)))
    throw Error('旧版草稿含新版字段，请确认文件版本。');
  const inputs=Object.fromEntries(Object.entries(parsed.inputs).map(([key,value])=>[key,convert(value)]));
  if(!withOriginal&&inputs.capacityConversion!=null)throw Error('TiB 换算记录须与原调研一起从完整项目交接导入。');
  if(parsed.schema===LEGACY_SCHEMA){
    // Legacy files could retain citations after a value or its time basis changed.
    for(const [field,history] of [['capacitySource','previousCapacitySource'],['onlineSource','previousOnlineSource']]){
      if(inputs[field]!=null){inputs[history]=inputs[field];inputs[field]=null;}
    }
  }
  return assess(inputs);
}
const sizeFields={table:'当前表量',plannedTotal:'目标期单份',replicaLog:'随副本日志',externalBackup:'独立备份池'};
function reviewTiB(tenant){
  if(tenant.capacity.unit!=='TiB')throw Error('请选择以 TiB 计量的调研业务。');
  const capacity={...tenant.capacity,unit:'TB'},lines=[];
  for(const [key,label] of Object.entries(sizeFields)){
    const value=capacity[key];
    if(value==null)continue;
    if(!finite(value))throw Error(label+' 超出换算范围。');
    // Multiply the decimal coefficient exactly, then round only once to the planner's Number.
    const [mantissa,power='0']=String(value).split('e');
    const [whole,fraction='']=mantissa.split('.');
    const converted=Number(String(BigInt(whole+fraction)*1099511627776n)+'e'+(Number(power)-fraction.length-12));
    if(!finite(converted))throw Error(label+' 换算后超过安全计算范围。');
    capacity[key]=converted;
    lines.push(label+'　'+value+' TiB → '+converted+' TB');
  }
  return {tenant:{...tenant,capacity},lines};
}
function normalizedTenant(tenant,conversion){
  if(tenant?.capacity.unit==='TiB'&&conversion===TIB_CONVERSION)return reviewTiB(tenant).tenant;
  if(conversion!=null||tenant?.capacity.unit==='TiB')throw Error('TiB 原调研与换算确认记录不一致，请从调研文件重新确认。');
  return tenant;
}
function fromIntake(tenant){
  const {capacity,online,batch}=tenant;
  if(capacity.unit==='TiB')throw Error('原文件以 TiB 计，请先核对原值并确认换算。');
  if(capacity.unit!=='TB'&&Object.keys(sizeFields).some(key=>capacity[key]!=null))
    throw Error('调研含容量数值但单位未确认，请先明确 TB 或 TiB。');
  return {
    tenantId:tenant.tenantId,tenantName:tenant.name,
    capacityBasis:capacity.basis??'unknown',
    dataTb:capacity.basis==='planned'?capacity.plannedTotal??null:
      capacity.basis==='current'?capacity.table??null:null,
    years:capacity.plannedYears??null,growthPercent:null,
    indexPercent:capacity.basis==='current'?capacity.indexPercent??null:null,
    replicaLog:capacity.basis==='current'?capacity.replicaLog??null:null,
    externalBackup:capacity.externalBackup??null,
    onlineBasis:online.basis??'unknown',tps:online.tps??null,qps:online.qps??null,
    batchBasis:batch.basis??'unknown',batchSource:batch.source??null,
    batch:batch.state??'unknown',batchTransactions:batch.transactionTotal??null,batchSql:batch.sqlTotal??null,
    batchWindowSeconds:batch.totalWindowSeconds??null,batchOverlap:'unknown',capacitySource:capacity.source??null,onlineSource:online.source??null
  };
}
function handoff(result,originalTenant=null){
  const {data,valid}=result;
  if(!valid||data.batch!=='present'&&[data.dataTb,data.tps,data.qps].every(value=>value===null))return null;
  const file=intake.template(),tenant=file.tenants[0];
  if(data.projectId||data.projectName)file.project={...(data.projectId?{id:data.projectId}:{}),...(data.projectName?{name:data.projectName}:{})};
  const source=normalizedTenant(originalTenant,data.capacityConversion);
  tenant.tenantId=data.tenantId??'tenant-1';
  tenant.name=data.tenantName??'待确认业务';
  Object.assign(tenant.capacity,{
    basis:data.dataTb===null?'unknown':data.capacityBasis,
    table:data.capacityBasis==='current'?data.dataTb:null,
    plannedTotal:data.capacityBasis==='planned'?data.dataTb:null,
    indexPercent:data.indexPercent,replicaLog:data.replicaLog,externalBackup:data.externalBackup,
    plannedYears:data.years,source:data.capacitySource
  });
  Object.assign(tenant.online,{basis:data.onlineBasis,tps:data.tps,qps:data.qps,source:data.onlineSource});
  tenant.batch.state=data.batch;
  if(data.batchBasis!=='unknown')tenant.batch.basis=data.batchBasis;
  if(data.batchSource)tenant.batch.source=data.batchSource;
  if(data.batch==='present'){
    tenant.batch.transactionTotal=data.batchTransactions;
    tenant.batch.sqlTotal=data.batchSql;
    tenant.batch.totalWindowSeconds=data.batchWindowSeconds;
  }
  // The basic survey and the expert projection use the same per-section comparison.
  // A change to online rates must not bring back obsolete DN-local measurements.
  if(source){
    if(source.tenantId!==tenant.tenantId||source.name!==tenant.name)throw Error('原始调研的业务身份与交接输入不一致。');
    const before=fromIntake(source);
    const unchanged=fields=>fields.every(key=>before[key]===data[key]);
    if(unchanged(['dataTb','capacityBasis','years','capacitySource',...capacityDetails]))tenant.capacity=source.capacity;
    if(unchanged(['onlineBasis','tps','qps','onlineSource']))tenant.online=source.online;
    if(unchanged(['batch','batchTransactions','batchSql','batchWindowSeconds','batchBasis','batchSource']))tenant.batch=source.batch;
    if(source.intent)tenant.intent=source.intent;
    if(source.shape)tenant.shape=source.shape;
  }
  const checked=intake.evaluate(JSON.stringify(file));
  return checked.valid?checked.document:null;
}
function projectHandoff(result,originalTenant=null){
  if(!result.valid)return null;
  const original=originalTenant==null?null:checkedOriginal(originalTenant);
  normalizedTenant(original,result.data.capacityConversion);
  return {schema:HANDOFF,inputs:savedInputs(result.data),originalTenant:original};
}
function checkedOriginal(tenant){
  const file=intake.template();
  file.tenants[0]=tenant;
  const checked=intake.evaluate(JSON.stringify(file));
  if(!checked.valid)throw Error('交接中的原始调研业务不合法。');
  return checked.document.tenants[0];
}
function readProjectHandoff(bytes){
  const raw=strict.parse(typeof bytes==='string'?new TextEncoder().encode(bytes):bytes).data;
  if(!record(raw)||![HANDOFF,LEGACY_HANDOFF].includes(raw.schema)||Object.keys(raw).length!==3||!Object.hasOwn(raw,'originalTenant'))throw Error('请选择受支持的项目交接文件。');
  let result=readDraft(new TextEncoder().encode(JSON.stringify({schema:raw.schema===LEGACY_HANDOFF?LEGACY_SCHEMA:SCHEMA,inputs:rawToValue(raw.inputs)})),true);
  if(!result.valid)throw Error(result.issues[0].message);
  const original=raw.originalTenant===null?null:checkedOriginal(rawToValue(raw.originalTenant));
  if(original&&(original.tenantId!==result.data.tenantId||original.name!==result.data.tenantName))
    throw Error('原始调研的业务身份与交接输入不一致。');
  const source=normalizedTenant(original,result.data.capacityConversion);
  // Early v2 handoffs could keep the breakdown only inside the original survey.
  // Explicit nulls in a newly edited form must stay unknown.
  if(source&&!result.data.capacityConversion&&raw.schema===HANDOFF&&capacityDetails.every(k=>!Object.hasOwn(raw.inputs,k))){
    const before=fromIntake(source);
    if(['dataTb','capacityBasis','years','capacitySource'].every(k=>before[k]===result.data[k])){
      result=assess({...result.data,...Object.fromEntries(capacityDetails.map(k=>[k,before[k]]))});
      if(!result.valid)throw Error(result.issues[0].message);
    }
  }
  // Earlier v2 projects carried batch provenance only in an unchanged source survey.
  if(source&&!result.data.capacityConversion&&raw.schema===HANDOFF&&!['batchBasis','batchSource','batchSamples','previousBatchSource'].some(k=>Object.hasOwn(raw.inputs,k))){
    const before=fromIntake(source);
    if(['batch','batchTransactions','batchSql','batchWindowSeconds'].every(k=>before[k]===result.data[k])){
      result=assess({...result.data,batchBasis:before.batchBasis,batchSource:before.batchSource});
      if(!result.valid)throw Error(result.issues[0].message);
    }
  }
  const document=handoff(result,original);
  return {result,original,document};
}
function rawToValue(v){
  if(strict.isNumber(v)){
    const n=Number(v.raw);
    if(!Number.isFinite(n)||strict.decimal(v.raw)!==strict.decimal(String(n))||Math.abs(n)>Number.MAX_SAFE_INTEGER)throw Error('交接数值精度不足或超出范围。');
    return n;
  }
  if(Array.isArray(v))return v.map(rawToValue);
  if(record(v))return Object.fromEntries(Object.entries(v).map(([key,value])=>[key,rawToValue(value)]));
  return v;
}
function deliveryStage({reportStatus,redlines=0,special=false,rebuildGap=0,requiresRebuild=false}){
  if(reportStatus==='阻断'||redlines>0||(requiresRebuild&&rebuildGap>0))return '阻断';
  return special?'专项评审，仅供参考':'待现场验证';
}
const api={TIB_CONVERSION,reviewTiB,SCHEMA,HANDOFF,LEGACY_SCHEMA,LEGACY_HANDOFF,metadata,failureScopes,siteInventories,customSiteFields,siteQuestions,referenceMachines,PROFILE_VERSION,MATRIX_URL,scenes,topologies,compatibility,hosts,empty,assess,draft,readDraft,fromIntake,handoff,projectHandoff,readProjectHandoff,deliveryStage,specialReviewFor};
root.GoldenDBPlanningWizard=api;
if(node)module.exports=api;
})(globalThis);
