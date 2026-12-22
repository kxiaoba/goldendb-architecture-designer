/* Field copies and differences only; no planning execution, commit or approval. */
(function(root){'use strict';const node=typeof module==='object'&&module.exports,intake=root.GoldenDBBusinessIntake||(node?require('./business-intake.js'):null),json=root.GoldenDBDnMatching||(node?require('./dn-capacity-matching.js'):null),cap=root.GoldenDBVersionCapabilities||(node?require('./version-capabilities.js'):null),sources=root.GoldenDBBusinessDemandSources||(node?require('./business-demand-sources.js'):null);
const SCHEMA='goldendb-business-mapping-v1',CONTEXT='goldendb-business-mapping-context-v1',LIMITS={contextBytes:2*1024*1024,tenants:100},obj=v=>!!v&&typeof v==='object'&&!Array.isArray(v),own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),copy=v=>JSON.parse(json.canonical(v));
function isCurrent(report,context){try{return !!report?.binding&&json.canonical(report.binding.context)===json.canonical(context);}catch{return false;}}
const supplementFields=Object.freeze({
 indexPercent:['capacity','indexPercent','索引占业务数据 %','number'],
 replicaLog:['capacity','replicaLog','随副本日志 TB','number'],
 externalBackup:['capacity','externalBackup','独立备份池 TB','number'],
 dnLocalTps:['online','dnLocalTps','同窗 DN 本地事务 TPS','number'],
 dnLocalQps:['online','dnLocalQps','同窗 DN 本地 SQL QPS','number'],
 capacitySource:['capacity','source','容量报告／台账编号','text'],
 onlineSource:['online','source','同窗负载来源','text']
});
function capacityProjection(value,years,factor){
 if(value==null)return {years,factor,power:Math.pow(factor,years),overridden:false};
 const {years:y,growthPercent:g}=value;
 if(!obj(value)||Object.keys(value).length!==2||!Number.isSafeInteger(y)||y<0||y>100||
    !(typeof g==='number'&&Number.isFinite(g)&&g>=0&&g<=1000||y===0&&g===null))throw Error('租户容量增长口径无效');
 const multiplier=g===null?1:1+g/100;
 return {years:y,factor:multiplier,power:Math.pow(multiplier,y),overridden:true};
}
function evaluate(raw,context,bindings=[],handoff=null){const r={schema:SCHEMA,status:'未形成映射',issues:[],rows:[],binding:null,intake:null,bindings:[],candidateSpecs:null,mappingComplete:false,canApply:false,canDeploy:false,productionApproved:false,requiresRecalculation:true,requiresEvidenceRebind:true,limitation:'仅当前输入的字段副本与差异，未执行规划试算、硬件/标定或生产验收；不能采购或应用。'},add=(severity,path,message)=>r.issues.push({severity,path,message}),finish=()=>{r.mappingComplete=!!r.candidateSpecs&&!r.issues.length;r.status=r.issues.some(i=>i.severity==='error')?'对照阻断':r.issues.length?'存在未适配或待补项':r.mappingComplete?'字段映射完成（未试算或应用）':'未形成映射';if(r.issues.length)r.candidateSpecs=null;return r;};let c,doc,choices;
try{const text=json.canonical(context);if(new TextEncoder().encode(text).length>LIMITS.contextBytes)throw Error('当前输入快照超过2MiB工具保护，非产品限制');c=JSON.parse(text);choices=copy(bindings);}catch(e){add('error','$context',e.message||'当前输入不能形成有限快照');return finish();}
if(!obj(c)||c.schema!==CONTEXT||c.entry!=='business'||!obj(c.inputs)||!Array.isArray(c.tenants)||!c.tenants.length||c.tenants.length>LIMITS.tenants){add('error','$context','须使用业务入口当前输入快照，不能用反推、规划输出或外部证据冒充');return finish();}
r.binding={context:c};if(c.validPlan!==true)add('error','$context.validPlan','当前规划参数尚未通过，请先修正当前输入再对照');const assessment=cap.assessPlanningDeployment({key:c.inputs.planningProduct,rawBuild:c.inputs.planningBuild,carrier:c.inputs.planningCarrier,topology:c.inputs.deploymentMode});if(!assessment.canPlan)add('error','$context.product',assessment.issue||'当前产品/构建/部署范围未适配');if(c.inputs.onlineSizingBasis!=='dual')add('unknown','$context.inputs.onlineSizingBasis',c.inputs.onlineSizingBasis==='demand'?'当前为按峰值反推的草案。完整调研映射含 DN 本地负载，请在负载规划方式选择高级实测模式。':'调研为独立TPS/QPS；当前是换算入口，不能自动切模式或用固定SQL条数折算');
let checked=intake.evaluate(raw),project=null;
if(!checked.valid){r.issues.push(...checked.issues);return finish();}
r.intake=checked.document;doc=checked.document;
if(handoff!=null){
 try{
  if(!obj(handoff)||Object.keys(handoff).some(k=>!['file','shape','supplement'].includes(k))||!own(handoff,'shape')||
    !own(handoff,'file')||!['','centralized','distributed'].includes(handoff.shape))throw Error('项目交接确认格式无效');
  const wizard=root.GoldenDBPlanningWizard||(node?require('./planning-wizard.js'):null);
  project=wizard.readProjectHandoff(JSON.stringify(handoff.file));
  if(!project.document||json.canonical(project.document)!==json.canonical(doc)||doc.tenants.length!==1)throw Error('原交接与租户调研不匹配');
  r.handoff=copy(handoff);
  const review=project.result.network.specialReview;
  if(review){
    r.specialReview=review;
    r.limitation=review+' '+r.limitation;
  }
  if(!handoff.shape)add('unknown','$handoff.shape','请确认该项目拟试算的租户形态，不从初筛结论猜测。');
  if(handoff.shape&&['centralized','distributed'].includes(doc.tenants[0].shape)&&doc.tenants[0].shape!==handoff.shape)
    add('unknown','$handoff.shape','确认形态与原调研明确意向冲突；请先重新确认原始需求，不静默覆盖。');
  doc=copy(doc);
  if(handoff.shape)doc.tenants[0].shape=handoff.shape;
  if(handoff.supplement!=null){
   const additions=handoff.supplement,tenant=doc.tenants[0];
   if(!obj(additions)||Object.keys(additions).some(k=>!own(supplementFields,k)))throw Error('专家补充字段无效');
   for(const [key,value] of Object.entries(additions)){
    const [part,field,,type]=supplementFields[key];
    if(tenant[part][field]!=null||part==='capacity'&&tenant.capacity.basis!=='current'&&['indexPercent','replicaLog'].includes(field))
     throw Error('补充只处理当前适用的空值，不能覆盖原字段：'+key);
    if(type==='number'?(typeof value!=='number'||!Number.isFinite(value)||value<0):typeof value!=='string'||!value.trim())throw Error('专家补充值无效：'+key);
    tenant[part][field]=value;
   }
  }
  checked=intake.evaluate(JSON.stringify(doc));
  if(!checked.valid){r.issues.push(...checked.issues);return finish();}
  const {network,data}=project.result,desired=data.topology;
  if(['gap','review','conflict'].includes(network.status))
    add('unknown','$handoff.network',network.title+'。'+network.reason);
  if(network.recommended&&desired==='unknown')
    add('unknown','$handoff.topology','请在向导确认评估组网，不能由专家页现有模式代填。');
  if((data.previousCapacitySource&&!data.capacitySource)||(data.previousOnlineSource&&!data.onlineSource))
    add('unknown','$handoff.source','原来源已失效，请在向导核对并填写新来源后重新交接。');
  if(desired!=='unknown'&&desired!==c.inputs.deploymentMode)add('unknown','$handoff.topology','项目目标组网与专家当前模式不同，请对齐后重试；不自动改全局拓扑。');
 }catch(e){add('error','$handoff',e.message);return finish();}
}
r.issues.push(...checked.issues);const targets=new Map();for(const t of c.tenants){if(!obj(t)||typeof t.tenantId!=='string'||!t.tenantId.trim()||targets.has(t.tenantId)){add('error','$context.tenants','当前租户ID缺失或重复，不能定位写入对象');}else targets.set(t.tenantId,t);const sr=sources.read(t);sr.issues.forEach(m=>add('error','$context.tenants.'+t.tenantId,m));}if(!Array.isArray(choices)||choices.length>LIMITS.tenants){add('error','$bindings','对应关系须为不超过100行的显式列表');return finish();}
const bySource=new Map(),used=new Set();for(const row of choices){if(!obj(row)||Object.keys(row).some(k=>!['sourceTenantId','targetTenantId'].includes(k))||typeof row.sourceTenantId!=='string'||typeof row.targetTenantId!=='string'||!targets.has(row.targetTenantId)||!doc.tenants.some(t=>t.tenantId===row.sourceTenantId)||bySource.has(row.sourceTenantId)||used.has(row.targetTenantId)){add('error','$bindings','对应关系不存在、重复或多业务指向同一租户；不按名称猜测，也不自动合并');continue;}bySource.set(row.sourceTenantId,row.targetTenantId);used.add(row.targetTenantId);r.bindings.push(row);}
let candidates=copy(c.tenants);
for(const t of doc.tenants){const targetId=bySource.get(t.tenantId),base=targets.get(targetId),p='$.tenants['+JSON.stringify(t.tenantId)+']';if(!base){add('unknown',p,'请明确选择该业务对应的现有租户；不会按同名自动绑定、新建或删除租户');continue;}const candidate=candidates.find(v=>v.tenantId===targetId);const set=(key,value,reason)=>{const before=own(base,key)?base[key]:null;r.rows.push({sourceTenantId:t.tenantId,targetTenantId:targetId,field:key,before,after:value,state:json.canonical(before)===json.canonical(value)?'相同':'差异',reason});candidate[key]=copy(value);};
const preserve=(field,reason)=>r.rows.push({sourceTenantId:t.tenantId,targetTenantId:targetId,field,before:base[field]??null,after:base[field]??null,state:'保留',reason});
let textInvalid=false;for(const [key,value] of [['name',t.name],['capacity.source',t.capacity.source],['online.source',t.online.source],['batch.source',t.batch.source]]){if(value==null)continue;for(const ch of value){const n=ch.codePointAt(0);if(n===9||n===10||n===13||(n>=32&&n<=0xD7FF)||(n>=0xE000&&n<=0xFFFD)||(n>=0x10000&&n<=0x10FFFF))continue;add('unknown',p+'.'+key,'包含当前XML/Excel入口不支持的字符U+'+n.toString(16).toUpperCase().padStart(4,'0')+'；原文保留，不自动删除后映射');textInvalid=true;break;}}if(textInvalid)continue;
const effective=assessment.product.mode==='centralized'?'centralized':base.type;if(t.shape!==effective)add('unknown',p+'.shape','调研形态意向与当前租户/产品不同，不能自动切产品或修改租户形态');
if(base.workloadMode==='split'||t.batch.state!=='none')add('unknown',p+'.batch','跑批/分池模式、总窗口与共享DN/GTM尚未映射；完整调研保留，不自动关闭或开启跑批');if(base.dnLoadMode==='local')add('unknown',p+'.online','当前使用逐Group本地负载模型，不能用四项汇总指标覆盖原映射');
const workloadCompatible=base.workloadMode!=='split'&&t.batch.state==='none'&&base.dnLoadMode!=='local'&&c.inputs.onlineSizingBasis==='dual';set('name',t.name,'只提议显示名称；当前租户ID始终保持');const storage=t.capacity;if(storage.unit!=='TB')add('unknown',p+'.capacity.unit','原单位未适配到当前TB输入，不换算后覆盖');
if(storage.unit==='TB'&&['current','planned'].includes(storage.basis)){set('businessDataBasis',storage.basis,'当前量与目标期量区分，不执行增长计算');const n=storage.basis==='planned'?storage.plannedTotal:storage.table;if(typeof n==='number'){if(n<.1)add('unknown',p+'.capacity','当前容量输入下限为0.1TB；原业务量保留，不自动抬高');else set(storage.basis==='planned'?'businessPlannedDataTb':'dataTb',n,'保留原容量，不重加增长/索引/日志');}if(storage.basis==='current'){for(const [from,to]of [['indexPercent','dnIndexPercent'],['replicaLog','dnTenantLogTb']])if(storage[from]!=null)set(to,storage[from],'当前表量的独立容量分项');if(project){
 const {years,growthPercent}=project.result.data;
 const override={years,growthPercent};
 try{capacityProjection(override,null,null);
  set('businessCapacityProjection',override,'仅该租户采用交接年限和年增长率；不改全局参数。');
 }catch{add('unknown','$handoff.growth','当前量须确认该租户的增长率与规划年限后才能试算；明确 0 年时不需增长率。');}
}else {
 if(base.businessCapacityProjection!=null)add('unknown',p+'.capacity','该租户已有专属增长口径；请用完整项目交接核对更新，或先明确恢复全局口径。');
 if(storage.plannedYears!=null&&storage.plannedYears!==Number(c.inputs.years))add('unknown',p+'.capacity.plannedYears','调研当前量的目标年限与现有全局年限不同，不改写全部业务的全局设置');
}}else if(storage.plannedYears!=null){if(base.businessCapacityProjection!=null)set('businessCapacityProjection',null,'目标量已经包含增长，不延用当前量预测。');if(storage.plannedYears>100)add('unknown',p+'.capacity.plannedYears','当前目标期输入仅支持0–100年工具范围，不静默压缩年限');else set('businessPlannedDataYears',storage.plannedYears,'目标期覆盖年限，0和未知不混淆');}}
if(storage.unit==='TB'&&storage.externalBackup!=null)set('dnExternalBackupTb',storage.externalBackup,'独立备份池，不乘入DN单份数据');if(workloadCompatible){if(['current','planned'].includes(t.online.basis))set('businessOnlineLoadBasis',t.online.basis,'已含目标增长的负载不再增长');for(const [from,to]of [['tps','transactionTps'],['qps','qps'],['dnLocalTps','dnLocalTxnTps'],['dnLocalQps','dnLocalQps']]){const v=t.online[from];if(v==null)continue;if(v<=0||from==='qps'&&!Number.isSafeInteger(v))add('unknown',p+'.online.'+from,'原值不符合当前入口正数/整数QPS规则，不抬高或舍入后覆盖');else set(to,v,'独立指标，不用QPS/TPS互推或均摊DN工作量');}
}
for(const [key,v]of Object.entries(workloadCompatible?t.intent??{}:{})){const path=p+'.intent.'+key;if(v.mode!=='manual'){preserve(key==='cnSpec'?'cnSizingMode':key==='dnSpec'?'dnSizingMode':key==='cnCount'?'cnPerAzManual':key==='dnGroups'?'minShardsManual':'replicaCount','自动/未指定意图未覆盖当前数值或手工标记；原声明另存');continue;}if(key==='cnSpec'||key==='dnSpec'){if(v.cores>2000||v.memoryGB<1)add('unknown',path,'手工规格超出当前入口范围，不自动选档');else if(v.cores!=null&&v.memoryGB!=null){const role=key==='cnSpec'?'cn':'dn';set(role+'SizingMode','manual','规格意图独立于数量');set(role+'Cores',v.cores,'物理核，不是逻辑线程');set(role+'MemoryGb',v.memoryGB,'沿用标称GB，不换算GiB或证明主机可放入');}}else if(key==='cnCount'){if(v.perProductionSite>2000)add('unknown',path,'数量超过当前2000实例工具保护，非产品上限');else if(v.perProductionSite===0)add('unknown',path,'当前V6模型不能采用0个业务CN，不静默提升为1');else if(v.perProductionSite!=null){set('cnPerAzManual',true,'显式手工数量');set('cnPerAz',v.perProductionSite,'每生产中心数量，不是两侧合计');}}else if(key==='dnGroups'){if(v.count>2000)add('unknown',path,'数量超过当前2000实例工具保护，非产品上限');else if(effective==='centralized'&&v.count!==1)add('unknown',path,'集中式当前模型固定1 Group，不能丢弃手工分片要求');else if(v.count!=null){set('minShardsManual',true,'显式手工Group数');set('minShards',v.count,'不证明热点可拆或实际容量足够');}}else if(key==='replicas'&&v.count!=null){if(v.count>2000)add('unknown',path,'副本数量超过当前2000实例工具保护，非产品上限');else {set('replicaCount',v.count,'数据副本含主，需独立核验选主');if(base.followReplicaRecommendation===true)set('followReplicaRecommendation',false,'明确手工副本数需退出跟随，确认后生效');}}}
set('businessDemandSources',{capacity:storage.source??null,online:t.online.source??null,batch:t.batch.source??null},'三类来源分别保留；null不由旧共用来源覆盖');preserve('businessDemandSource','原共用来源原样保留，不用新来源拼接覆盖');set('businessIntakeOrigin',{schema:doc.schema,sourceTenantId:t.tenantId,project:doc.project??null,...(project?{handoffRevision:project.result.data.revision}:{}),record:t},'保留完整原声明和来源ID；不覆盖目标租户ID');
}
if(!r.issues.length)r.candidateSpecs=candidates;return finish();
}
const api={SCHEMA,CONTEXT,LIMITS,evaluate,isCurrent,capacityProjection,supplementFields};root.GoldenDBBusinessIntakeMapping=api;if(node)module.exports=api;
})(globalThis);
