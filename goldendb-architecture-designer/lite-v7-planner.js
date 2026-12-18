/* GoldenDB Lite V7 physical HA candidate. Uses project declarations, never a deployment approval. */
(function(root){
'use strict';
const version=root.GoldenDBVersionCapabilities||(typeof module==='object'&&module.exports?require('./version-capabilities.js'):null);
const {canonical}=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null);
const recovery=root.GoldenDBLiteV7WriteRecovery||(typeof module==='object'&&module.exports?require('./lite-v7-write-recovery.js'):null);
const continuity=root.GoldenDBLiteV7Continuity||(typeof module==='object'&&module.exports?require('./lite-v7-continuity.js'):null);
const PRODUCT='goldendb-lite-v7',SCHEMA='goldendb-lite-v7-assessment-v4',LIMIT=256*1024,MAX_TENANTS=12;
const TOPOLOGIES=Object.freeze({local1az:Object.freeze(['A']),local2az:Object.freeze(['A','B']),twoSiteThreeDc:Object.freeze(['A','B','C'])});
const text=(v,max=240)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
const number=(v,zero=false)=>typeof v==='number'&&Number.isFinite(v)&&v<=Number.MAX_SAFE_INTEGER&&(zero?v>=0:v>0);
const count=(v,zero=false)=>Number.isSafeInteger(v)&&v<=100&&(zero?v>=0:v>0);
const record=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
const boundedRows=(v,max)=>Array.isArray(v)&&v.length<=max;

function readProject(project){
  const issues=[];
  if(!project||typeof project!=='object')return {issues:['缺少项目输入。']};
  const build=version.assessBuild(PRODUCT,project.build);
  if(!build.targetVersion)issues.push(build.message??'从 Lite V7 安装包清单或现网版本页填写完整构建号。');
  const centers=Object.hasOwn(TOPOLOGIES,project.topology)?TOPOLOGIES[project.topology]:null;
  if(!centers)issues.push('选择单机房、同城双中心或两地三中心。');
  if(!['standalone','managed'].includes(project.mode))issues.push('选择独立存储或带管理面的多租户部署。');
  if(!number(project.p99Ms)||!number(project.rpoSeconds,true)||!number(project.rtoSeconds,true)){
    issues.push('请填写业务 P99（毫秒）、RPO（秒，可为 0）与 RTO（秒）目标。');
  }
  const purpose=project.purpose??'new',restoreTargets=project.restoreTargets;
  if(!['new','replacement'].includes(purpose))issues.push('选择新建部署或数据库替换。');
  if(!record(restoreTargets,['rpoSeconds','rtoSeconds'])||!number(restoreTargets.rpoSeconds,true)||!number(restoreTargets.rtoSeconds,true)){
    issues.push('填写备份恢复单独使用的 RPO 与 RTO（秒）。');
  }
  const rows=project.tenants;
  if(!boundedRows(rows,MAX_TENANTS)||!rows.length){
    issues.push('填写 1 至 '+MAX_TENANTS+' 个业务实例。');
    return {issues};
  }
  if(project.mode==='standalone'&&rows.length!==1)issues.push('独立存储方案仅规划一个业务实例。多租户请切换带管理面方案。');
  const names=new Set(),tenants=[];
  for(const [i,row] of rows.entries()){
    const label='第 '+(i+1)+' 个业务实例';
    if(!row||!text(row.name,60)||names.has(row.name.trim())){
      issues.push(label+'的名称为空、重复或过长。');continue;
    }
    const name=row.name.trim();
    names.add(name);
    if(!number(row.tps)||!number(row.qps)||!number(row.netTb))issues.push(name+'：填写正数 TPS、SQL QPS 和规划净盘需求（TB）。');
    tenants.push({name,tps:row.tps,qps:row.qps,netTb:row.netTb});
  }
  return issues.length?{issues}:{issues,binding:{productId:PRODUCT,build:build.targetVersion,mode:project.mode,
    topology:project.topology,centers,purpose,restoreTargets:{rpoSeconds:restoreTargets.rpoSeconds,rtoSeconds:restoreTargets.rtoSeconds},
    p99Ms:project.p99Ms,rpoSeconds:project.rpoSeconds,rtoSeconds:project.rtoSeconds,tenants}};
}
function failureCases(binding,withArbiter=false){
  return ['dn-host',...(withArbiter?['arbiter-host']:[]),...(binding.mode==='managed'?['management-host']:[]),
    ...(binding.centers.length>1?binding.centers.map(c=>'center-'+c):[])];
}
function scenarioName(id){
  if(id==='dn-host')return '当前写入 DN 主机故障';
  if(id==='arbiter-host')return '任一仲裁主机故障（最不利业务结果）';
  if(id==='management-host')return '任一管理主机故障（最不利业务结果）';
  return '机房 '+id.slice(7)+' 故障';
}
const specKeys=['model','cores','memoryGb','usableTb'];
const rateKeys=['tps','qps','p99Ms'];
const executionKeys=['environmentId','driverVersion','replicationConfigRef'];
const measured=()=>({tps:null,qps:null,p99Ms:null});
const failureTemplate=(binding,withArbiter)=>failureCases(binding,withArbiter)
  .map(id=>({id,...measured(),rpoSeconds:null,rtoSeconds:null,writeRecovery:recovery.template()}));
const emptySpec=()=>Object.fromEntries(specKeys.map(key=>[key,null]));
function template(project){
  const {binding}=readProject(project);
  if(!binding)return null;
  const management=binding.mode==='managed'?[{center:null,count:null,spec:emptySpec()}]:[];
  return {schema:SCHEMA,binding,supportRef:null,execution:Object.fromEntries(executionKeys.map(key=>[key,null])),
    testedConfiguration:null,management,rollback:binding.purpose==='replacement'?continuity.rollbackTemplate():null,
    instances:binding.tenants.map(t=>({
    name:t.name,pocRef:null,primaryCenter:null,
    layout:binding.centers.map(center=>({center,dn:null,arbiter:0})),
    dnSpec:emptySpec(),arbiterSpec:emptySpec(),
    normal:measured(),restore:continuity.restoreTemplate(),
    failures:failureTemplate(binding,false)
  }))};
}
function shapeSpec(spec){
  return record(spec,specKeys)&&text(spec.model,100)&&Number.isSafeInteger(spec.cores)&&number(spec.cores)&&
    number(spec.memoryGb)&&number(spec.usableTb)?spec:null;
}
function assess(project,evidence){
  const parsed=readProject(project);
  const result={schema:SCHEMA,status:'待补输入',issues:parsed.issues,quorumChecks:[],checks:[],writeChecks:[],restoreChecks:[],rollbackChecks:[],expectedPocConfiguration:null,
    candidate:null,canDeploy:false,productionStatus:'未评估'};
  if(!parsed.binding)return result;
  const b=parsed.binding;
  const error=message=>result.issues.push(message);
  if(evidence==null){
    result.status='待补版本与 PoC 资料';error('下载当前模板。填写对应 Lite V7 构建的拓扑支持、硬件与 PoC 记录后导入。');return result;
  }
  result.status='资料或候选未通过';
  try{
    if(new TextEncoder().encode(canonical(evidence)).length>LIMIT)throw Error();
    if(evidence?.schema==='goldendb-lite-v7-assessment-v1'){
      error('旧版资料缺少 PoC 配置绑定。请下载新版模板，复制已核实的布局和规格后重新复核观测。');return result;
    }
    if(evidence?.schema==='goldendb-lite-v7-assessment-v2'){
      error('旧版资料缺少故障写入和事务对账，请用新版模板复核。');return result;
    }
    if(evidence?.schema==='goldendb-lite-v7-assessment-v3'){
      error('旧版资料缺少备份恢复目标和回退资料字段，请用新版模板。');return result;
    }
    if(!record(evidence,['schema','binding','supportRef','execution','testedConfiguration','management','instances','rollback'])||evidence.schema!==SCHEMA){
      error('资料格式不匹配，请下载 Lite V7 当前模板。');return result;
    }
    if(canonical(evidence.binding)!==canonical(b)){
      error('构建、模式、拓扑、负载或目标已改变。请下载当前模板，核对资料后重新导入。');return result;
    }
  }catch{
    error('资料应为 256 KiB 以内的完整 JSON。');return result;
  }
  if(!text(evidence.supportRef))error('缺少当前 Lite 构建、驱动、节点数、仲裁和机房组合的厂商支持记录。');
  if(!record(evidence.execution,executionKeys)||!executionKeys.every(key=>text(evidence.execution[key]))){
    error('在 execution 填写验证环境 ID、完整应用驱动版本和复制／确认配置记录。');
  }
  if(!boundedRows(evidence.instances,MAX_TENANTS)||evidence.instances.length!==b.tenants.length){
    error('PoC 资料须逐一覆盖当前业务实例。');return result;
  }
  const pools=[],work=[];
  const add=(center,role,instance,quantity,spec)=>{
    if(quantity>0&&spec)pools.push({center,role,instance,quantity,spec:Object.fromEntries(specKeys.map(key=>[key,spec[key]])),
      replicaDemandTb:role==='DN'?b.tenants.find(t=>t.name===instance).netTb:0});
  };
  function compare(label,actual,demand){
    if(!rateKeys.every(k=>number(actual[k]))){
      error(label+'：填写同一负载、延迟目标与安全口径下同时观测的 TPS、QPS、P99。');return;
    }
    const failures=Object.hasOwn(actual,'id');
    if(failures&&(!number(actual.rpoSeconds,true)||!number(actual.rtoSeconds,true))){
      error(label+'：填写实测 RPO 和从中断至业务恢复的实测 RTO。');return;
    }
    const fits=actual.tps>=demand.tps&&actual.qps>=demand.qps&&actual.p99Ms<=b.p99Ms&&
      (!failures||(actual.rpoSeconds<=b.rpoSeconds&&actual.rtoSeconds<=b.rtoSeconds));
    result.checks.push({label,fits,tps:actual.tps,qps:actual.qps,p99Ms:actual.p99Ms,
      ...(failures?{rpoSeconds:actual.rpoSeconds,rtoSeconds:actual.rtoSeconds}:{})});
    if(!fits)error(label+' 未达到 TPS、QPS、P99、RPO 或 RTO 目标。按单写 DN 实测复核业务负载或更换规格。');
  }

  for(const [i,t] of b.tenants.entries()){
    const v=evidence.instances[i],prefix=t.name+'：';
    if(!record(v,['name','pocRef','primaryCenter','layout','dnSpec','arbiterSpec','normal','failures','restore'])||v.name!==t.name){
      error(prefix+'PoC 条目与模板顺序或业务实例名称不匹配。');continue;
    }
    const dnSpec=shapeSpec(v.dnSpec);
    if(!dnSpec)error(prefix+'缺少 PoC 所用 DN 机型、物理核、内存或可用净盘。');
    else if(dnSpec.usableTb<t.netTb)error(prefix+'每份 DN 数据副本容量不足。请调整单 DN 规格或评估其他产品形态。');
    if(!boundedRows(v.layout,b.centers.length)||v.layout.length!==b.centers.length){
      error(prefix+'须逐一填写所选机房的 DN 和仲裁数量。');continue;
    }
    const sites=new Set(),layout=[];
    for(const row of v.layout){
      if(!record(row,['center','dn','arbiter'])||!b.centers.includes(row.center)||sites.has(row.center)||!count(row.dn,true)||!count(row.arbiter,true)){
        error(prefix+'机房须唯一，DN 与仲裁填非负整数，每项上限 100 为工具保护。');continue;
      }
      sites.add(row.center);layout.push(row);
    }
    if(layout.length!==b.centers.length)continue;
    const totalDn=layout.reduce((sum,row)=>sum+row.dn,0);
    if(totalDn<2||!layout.some(row=>row.center===v.primaryCenter&&row.dn>0)){
      error(prefix+'本页核对故障接管候选，须有至少两个数据副本且正常写入中心须有 DN。');
    }
    const totalArbiters=layout.reduce((sum,row)=>sum+row.arbiter,0);
    if(totalDn>=2&&totalDn%2===0&&totalArbiters!==1){
      error(prefix+'偶数数据副本候选须填写 1 个独立仲裁节点，使用独立主机，且不计入数据副本。');
    }
    if(totalArbiters>1&&totalDn%2!==0)error(prefix+'当前候选最多建模 1 个仲裁节点。多仲裁组合须单独复核。');
    const arbiterSpec=shapeSpec(v.arbiterSpec);
    if(totalArbiters>0&&!arbiterSpec)error(prefix+'提供独立仲裁节点的 CPU、内存和系统盘规格。');
    if(b.centers.length>1){
      // Equal-weight model to screen candidate layouts. Actual voters and recovery require build-specific evidence.
      const needed=Math.floor((totalDn+totalArbiters)/2)+1;
      for(const row of layout){
        const data=totalDn-row.dn,arbiters=totalArbiters-row.arbiter,possibleVotes=data+arbiters;
        const meetsReference=data>0&&possibleVotes>=needed;
        result.quorumChecks.push({instance:t.name,lostCenter:row.center,data,arbiters,possibleVotes,needed,meetsReference});
        if(data===0)error(prefix+'失去机房 '+row.center+' 后无数据副本，仲裁不能保存业务数据。');
        else if(!meetsReference)error(prefix+'失去机房 '+row.center+' 后按等权模型只剩 '+possibleVotes+
          ' 票，参考多数需 '+needed+' 票。请重新分布数据副本和仲裁，或增加独立故障域。');
      }
    }
    for(const row of layout){
      add(row.center,'DN',t.name,row.dn,dnSpec);
      add(row.center,'仲裁',t.name,row.arbiter,arbiterSpec);
    }
    work.push({t,v,layout,withArbiter:totalArbiters>0});
  }

  if(!boundedRows(evidence.management,b.centers.length)){
    error('管理面须按机房列出，独立存储部署填写空数组。');
  }else if(b.mode==='standalone'){
    if(evidence.management.length)error('独立存储方案不使用管理节点。');
  }else{
    const used=new Set();
    if(!evidence.management.length)error('带管理面的多租户方案须提供管理节点数量和规格。');
    for(const row of evidence.management){
      if(!record(row,['center','count','spec'])||!b.centers.includes(row.center)||used.has(row.center)||!count(row.count)||!shapeSpec(row.spec)){
        error('管理面机房重复、数量无效或缺少单机规格。');continue;
      }
      used.add(row.center);
      add(row.center,'管理',null,row.count,row.spec);
    }
  }
  for(const center of b.centers)if(!pools.some(p=>p.center===center))error('机房 '+center+' 无组件落位，请核对所选拓扑。');
  const hosts=pools.reduce((sum,row)=>sum+row.quantity,0);
  if(hosts>500)error('候选超过本页 500 台工具保护。请拆分规划；此限额与产品能力无关。');
  if(result.issues.length)return result;
  const primaryCenters=work.map(({t,v})=>({instance:t.name,center:v.primaryCenter}));
  const sortedPools=[...pools].sort((a,b)=>{
    const key=row=>JSON.stringify([row.center,row.role,row.instance]);
    const ak=key(a),bk=key(b);
    return ak<bk?-1:ak>bk?1:0;
  });
  const configuration={project:b,supportRef:evidence.supportRef,execution:evidence.execution,primaryCenters,pools:sortedPools};
  result.expectedPocConfiguration=configuration;
  if(evidence.testedConfiguration==null){
    result.status='等待绑定的 PoC 观测';
    error('下载当前配置的 PoC 观测模板，按已核实的实际运行配置和测量结果填写后导入。');return result;
  }
  if(canonical(evidence.testedConfiguration)!==canonical(configuration)){
    error('PoC 所测配置与当前方案不一致。请核对驱动、复制确认、写入中心、节点机型和落位后重新取证。');return result;
  }
  for(const {t,v,layout,withArbiter} of work){
    const prefix=t.name+'：';
    if(!text(v.pocRef))error(prefix+'请填写与当前配置一致的 PoC 记录编号。');
    if(record(v.normal,rateKeys))compare(t.name+' 正常写入',v.normal,t);
    else error(prefix+'缺少正常写入 PoC。');
    const restored=continuity.restore(v.restore,b.restoreTargets);
    for(const issue of restored.issues)error(prefix+issue);
    result.restoreChecks.push({instance:t.name,fits:restored.issues.length===0,...restored.summary});
    const expected=failureCases(b,withArbiter),covered=new Set();
    if(!boundedRows(v.failures,expected.length)){error(prefix+'故障 PoC 必须使用模板场景。');continue;}
    for(const measurement of v.failures){
      if(!record(measurement,['id',...rateKeys,'rpoSeconds','rtoSeconds','writeRecovery'])||!expected.includes(measurement.id)||covered.has(measurement.id)){
        error(prefix+'故障场景重复或超出模板。');continue;
      }
      covered.add(measurement.id);
      const label=t.name+' '+scenarioName(measurement.id);
      compare(label,measurement,t);
      const checked=recovery.evaluate(measurement.writeRecovery,{scenario:measurement.id,primaryCenter:v.primaryCenter,
        layout,rtoSeconds:measurement.rtoSeconds});
      for(const issue of checked.issues)error(label+'：'+issue);
      result.writeChecks.push({label,scenario:measurement.id,fits:checked.issues.length===0,
        route:checked.route,observedWriteRtoSeconds:checked.observedWriteRtoSeconds,transactions:checked.transactions});
    }
    for(const id of expected)if(!covered.has(id))error(prefix+'缺少 '+scenarioName(id)+' 的 PoC。');
  }

  if(b.purpose==='replacement'){
    const rollback=continuity.rollback(evidence.rollback,b.tenants.map(t=>t.name));
    for(const issue of rollback.issues)error(issue);
    result.rollbackChecks=rollback.summaries;
  }else if(evidence.rollback!=null){
    error('新建部署无需旧系统回退。请移除数据库替换演练记录或更正项目用途。');
  }
  if(result.issues.length)return result;
  result.status='候选声明满足 · 待独立核验';
  result.candidate={productId:PRODUCT,build:b.build,mode:b.mode,topology:b.topology,access:'官方驱动直连 DN',
    cn:0,gtm:0,hosts,pools,primaryCenters,purpose:b.purpose,
    supportRef:evidence.supportRef,pocRefs:evidence.instances.map(t=>({instance:t.name,reference:t.pocRef})),
    basis:'每个 DN、管理或仲裁组件各用一台物理机。该隔离方式是本页建模口径。'};
  return result;
}
function pocTemplate(project,evidence){
  const report=assess(project,evidence);
  if(!report.expectedPocConfiguration)return null;
  const draft=JSON.parse(canonical(evidence));
  draft.testedConfiguration=report.expectedPocConfiguration;
  draft.rollback=draft.binding.purpose==='replacement'?continuity.rollbackTemplate():null;
  for(const row of draft.instances){
    row.pocRef=null;
    row.normal=measured();
    row.restore=continuity.restoreTemplate();
    row.failures=failureTemplate(draft.binding,row.layout.some(site=>site.arbiter>0));
  }
  return draft;
}
const api={LIMIT,MAX_TENANTS,readProject,template,assess,pocTemplate};
root.GoldenDBLiteV7Planner=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
