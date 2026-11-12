/* Declared benchmark profiles. Configuration-bound, never authenticated or auto-applied. */
(function(root){'use strict';
const versions=root.GoldenDBVersionCapabilities||(typeof module==='object'&&module.exports?require('./version-capabilities.js'):null);
const gtmScope=root.GoldenDBGtmServiceScope||(typeof module==='object'&&module.exports?require('./gtm-service-scope.js'):null);
const SCHEMA='goldendb-capacity-profiles-v1',PRODUCTS=versions?.PRODUCT_MAJORS??Object.freeze({}),obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x),text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=2048,token=x=>text(x)&&x.length<=160;
function canonical(x){if(x===null||typeof x==='string'||typeof x==='boolean')return JSON.stringify(x);if(typeof x==='number'&&Number.isFinite(x))return JSON.stringify(x);if(Array.isArray(x)&&Object.keys(x).length===x.length)return '['+x.map(canonical).join(',')+']';if(obj(x))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';throw Error('invalid JSON');}
function productVersionIssues(productId,targetVersion){
 const issues=[],add=(severity,code,message)=>issues.push({severity,code,path:'targetVersion',message});
 if(productId==null)return issues;
 if(!versions){add('error','profile-version-format','构建识别模块未加载，不能匹配证据。');return issues;}
 const build=versions.assessBuild(productId,targetVersion);
 if(build.status==='unknown-product')add('error','profile-product','产品身份未知');
 else if(build.status==='conflict')add('error','profile-product-version',build.message);
 else if(build.status==='missing')add('unknown','profile-version','缺少准确版本/补丁');
 else if(build.status==='invalid'||(build.status==='exact'&&build.targetVersion!==targetVersion)){
   add('error','profile-version-format','材料须使用规划所绑定的完整构建号，且不得包含首尾空白或控制字符。');
 }else if(build.status!=='exact')add('unknown','profile-version-format','版本不完整或写法未识别，请填写完整构建号。材料按精确值匹配，不解析速记。');
 return issues;
}
function configuration(context,material){return {entry:context?.entry??null,design:{id:material?.design?.id??null,revision:material?.design?.revision??null,environmentId:material?.design?.environmentId??null},snapshot:context?.snapshot??null,capabilityFacts:context?.capabilityFacts??null,components:context?.components??null,infrastructure:material?.infrastructure??null,topology:material?.topology??null,connectivity:material?.connectivity??null};}
function template(context,material){return {schema:SCHEMA,productId:material?.design?.productId??null,targetVersion:material?.design?.targetVersion??null,configuration:JSON.parse(canonical(configuration(context,material))),records:[{id:'CAPACITY-1',component:'online-cn',scope:'single-instance',scenario:'normal',measurement:{instanceId:null,unavailableHostIds:[]},workload:{sqlModelId:null,dataValue:null,dataUnit:'TB',concurrency:null,durationSeconds:null},rate:{unit:'db-tps',basis:'raw',value:null,factor:null},observed:{p95Ms:null,p99Ms:null,errorRatio:null},acceptance:{maxP99Ms:null,maxErrorRatio:null,minDurationSeconds:null},evidenceIds:[],limitations:null}]};}
function evaluate(input,context,material,support){
 const issues=[],rows=[],rates=[],add=(severity,code,path,message)=>issues.push({severity,code,path,message});
 const finish=()=>({status:issues.some(i=>i.severity==='error')?'阻断':input==null||issues.length?'未评估':'声明档案完整待核验',issues,rows,rates:issues.length?[]:rates,authenticated:false,appliedToPlanner:false,canDeploy:false});
 if(input==null){rows.push({category:'capacity-profile',label:'业务压测能力档案',status:'未评估',detail:'未提供与当前产品/配置匹配的档案；旧线性初算不构成生产能力证据'});return finish();}
 const fields=(x,allowed,p)=>{if(!obj(x)){add('error','profile-type',p,'须为对象');return false;}for(const k of Object.keys(x))if(!allowed.includes(k))add('error','profile-field',p+'.'+k,'不接受未建模字段或手填已验证/批准结果');return true;};
 const number=(v,p,{zero=false,max=Number.MAX_VALUE}={})=>{if(v==null){add('unknown','profile-number',p,'缺少测量/验收数值');return false;}if(typeof v!=='number'||!Number.isFinite(v)||v<(zero?0:Number.MIN_VALUE)||v>max){add('error','profile-number',p,'数值范围或类型无效');return false;}return true;};
 try{if(new TextEncoder().encode(canonical(input)).length>4*1024*1024)throw Error('size');canonical(configuration(context,material));}catch{add('error','profile-json','$','档案/当前配置须为不超过4MiB的完整有限JSON');return finish();}
 if(!fields(input,['schema','productId','targetVersion','configuration','records'],'$'))return finish();
 if(input.schema!==SCHEMA)add('error','profile-schema','$','档案格式版本不支持');
 const design=material?.design||{};
 if(!support||support.status!=='声明完整待核验')add(support?.status==='阻断'?'error':'unknown','profile-support','support','九项指定版本支持声明未齐备或有阻断；档案不能替代产品支持矩阵');
 if(input.productId==null||design.productId==null)add('unknown','profile-product','productId','档案和设计须明确产品身份，不能由单分片推断Lite');
 else if(typeof input.productId!=='string'||!Object.hasOwn(PRODUCTS,input.productId)||input.productId!==design.productId)add('error','profile-product','productId','产品未知或档案与设计产品不匹配');
 if(!text(input.targetVersion)||!text(design.targetVersion))add('unknown','profile-version','targetVersion','缺少准确版本/补丁');
 else if(input.targetVersion!==design.targetVersion)add('error','profile-version','targetVersion','档案与当前设计版本不匹配');
 else issues.push(...productVersionIssues(input.productId,input.targetVersion));
 if(input.configuration==null)add('unknown','profile-binding','configuration','缺少绑定的当前配置');
 else if(canonical(input.configuration)!==canonical(configuration(context,material)))add('error','profile-binding','configuration','规划、库存、SQL/规格输入或网络已改变；档案不再匹配，须重新评估');
 if(!Array.isArray(input.records)||input.records.length>100){add('error','profile-list','records','记录应为最多100项清单');return finish();}
 if(!input.records.length)add('unknown','profile-empty','records','尚无压测记录');
 const refs=new Map();if(!Array.isArray(material?.evidence)||material.evidence.length>1000)add('error','profile-evidence-catalog','evidence','证据目录无效或超限');else for(const e of material.evidence){if(!refs.has(e?.id))refs.set(e?.id,[]);refs.get(e?.id).push(e);}
 const ids=new Set(),headerIssues=issues.length;
 for(const [index,r]of input.records.entries()){
  const start=issues.length,p='records['+index+']';if(!fields(r,['id','component','scope','scenario','measurement','workload','rate','observed','acceptance','evidenceIds','limitations'],p))continue;
  if(!token(r.id)||ids.has(r.id))add('error','profile-id',p,'记录ID无效或重复');ids.add(r.id);
  if(!['online-cn','batch-cn','dn','gtm','mixed'].includes(r.component))add('error','profile-component',p,'组件类型不支持');
  if(!['single-instance','whole-design'].includes(r.scope))add('error','profile-scope',p,'只接受单实例或当前整体配置测量范围，不推断线性扩展');
  if(r.component==='gtm'&&r.scope!=='single-instance')add('error','profile-gtm-scope',p,'GTM操作能力只接受当前单实例，不将整体能力外推');
  if(!['normal','host-loss','site-loss','city-loss'].includes(r.scenario))add('error','profile-scenario',p,'须明确正常/主机/中心/城市故障场景');
  if(fields(r.measurement,['instanceId','unavailableHostIds','run','gtm','gtmFault'],p+'.measurement')){
   const measured=r.measurement,components=context?.components;
   if(!Array.isArray(components)||!components.length)add('unknown','profile-instance-catalog',p,'缺少当前组件实例清单，不能确定测量对象');
   if(r.scope==='single-instance'){
    if(!text(measured.instanceId))add('unknown','profile-instance',p,'单实例档案必须指定当前实例ID');
    else if(Array.isArray(components)){
     const matches=components.filter(c=>c?.id===measured.instanceId),expected=r.component==='dn'?'DN':r.component==='gtm'?'GTM':r.component==='online-cn'||r.component==='batch-cn'?'CN':null;
     if(matches.length!==1||!expected||matches[0].type!==expected)add('error','profile-instance',p,'测量实例不存在、不唯一或与组件类型不符；混合档案仅接受whole-design范围');
     else if(Array.isArray(measured.unavailableHostIds)&&measured.unavailableHostIds.includes(matches[0].hostId))add('error','profile-instance-unavailable',p,'单实例测量对象不能位于声明失效的主机');
    }
   }else if(measured.instanceId!==null)add('error','profile-instance-scope',p,'整体配置档案instanceId必须为null，不能将单实例能力冒充整体能力');
   const lost=measured.unavailableHostIds,hosts=material?.topology?.hosts;
   if(!Array.isArray(lost)||lost.length>5000||lost.some(h=>!token(h))||new Set(lost).size!==lost.length)add('error','profile-loss-hosts',p,'失效主机须为不重复且不超过5000个ID的清单');
   else{
    if(lost.some(h=>!Array.isArray(hosts)||hosts.filter(v=>v?.id===h).length!==1))add('error','profile-loss-hosts',p,'声明失效的主机不在当前唯一拓扑清单中');
    if(r.scenario==='normal'&&lost.length)add('error','profile-loss-normal',p,'正常场景不能包含失效主机');
    if(r.scenario==='host-loss'&&lost.length!==1)add('error','profile-loss-count',p,'本协议host-loss须明确恰好一台失效主机');
    if(r.scenario==='site-loss'){
     const azs=Array.isArray(material?.topology?.azs)?material.topology.azs:[],safeHosts=Array.isArray(hosts)?hosts:[],dcIds=lost.map(h=>{const host=safeHosts.find(v=>v?.id===h);return azs.find(a=>a?.id===host?.azId)?.dcId;});
     const dc=dcIds[0],siteHosts=Array.isArray(hosts)&&Array.isArray(azs)?hosts.filter(h=>h&&azs.find(a=>a?.id===h.azId)?.dcId===dc).map(h=>h.id):[];
     if(!dc||!lost.length||dcIds.some(id=>id!==dc)||siteHosts.length!==lost.length||siteHosts.some(h=>!lost.includes(h)))add('error','profile-loss-site',p,'中心故障必须覆盖当前拓扑同一DC的全部主机，不能把部分失效称为中心故障');
    }
    if(r.scenario==='city-loss')add('unknown','profile-city-unmodelled',p,'当前拓扑仅有region/DC，尚无明确城市故障域；不能将region自动当城市，须后续独立适配');
   }
  }
  if(r.measurement?.gtm!=null){
   const g=r.measurement.gtm;
   if(fields(g,['serviceRole','roleStable','roleSource','operationModelId','operations','countSource'],p+'.measurement.gtm')){
    if(r.component!=='gtm'||r.scope!=='single-instance'||r.scenario!=='normal')add('error','profile-gtm-normal-scope',p,'GTM操作构成扩展目前只接受正常单实例主服务角色');
    if(g.serviceRole!=='primary'||g.roleStable!==true||!text(g.roleSource)||!text(g.countSource))add('error','profile-gtm-role',p,'须声明正常主服务角色、全窗口稳定及角色/计数出处');
    if(!token(g.operationModelId)||g.operationModelId!==r.workload?.sqlModelId)add('error','profile-gtm-model',p,'GTM操作模型须与档案业务模型一致');
    if(!Array.isArray(g.operations)||g.operations.length<1||g.operations.length>8||new Set(g.operations.map(o=>o?.id)).size!==g.operations.length)add('error','profile-gtm-operations',p,'须提供1—8种唯一操作');
    else for(const op of g.operations){
     if(fields(op,['id','definition','rate'],p+'.measurement.gtm.operations')){
      if(!token(op.id)||!text(op.definition))add('error','profile-gtm-operation',p,'操作ID及计数定义须明确');
      number(op.rate,p+'.measurement.gtm.operations.rate',{zero:true,max:Number.MAX_SAFE_INTEGER});
     }
    }
    if(r.measurement.run==null)add('unknown','profile-gtm-run',p,'操作构成须绑定完整UTC测量窗口及运行ID');
   }
  }
  if(r.measurement?.gtmFault!=null){
   const g=r.measurement.gtmFault;
   if(fields(g,['serviceRole','roleStable','roleSource','operationModelId','operations','countSource','scope'],p+'.measurement.gtmFault')){
    if(r.component!=='gtm'||r.scope!=='single-instance'||!['host-loss','site-loss'].includes(r.scenario)||r.measurement.gtm!=null)add('error','profile-gtm-fault-scope',p,'GTM故障扩展仅接受主机/中心故障单实例，不能与正常扩展混用');
    if(!['primary','promoted-primary'].includes(g.serviceRole)||g.roleStable!==true||!text(g.roleSource)||!text(g.countSource))add('error','profile-gtm-fault-role',p,'故障记录须明确稳定原主/提升角色与角色/计数出处');
    if(!token(g.operationModelId)||g.operationModelId!==r.workload?.sqlModelId)add('error','profile-gtm-fault-model',p,'故障操作模型须与所选档案工作负载ID一致');
    const target=(context.components||[]).find(c=>c?.id===r.measurement.instanceId);
    if(!gtmScope)add('unknown','profile-gtm-fault-module',p,'GTM范围检查模块未加载');
    else for(const issue of gtmScope.validate(g.scope,context,target?.group).issues)add(issue.severity,'profile-gtm-fault-scope',p,issue.message);
    let operationsReady=true;
    if(!Array.isArray(g.operations)||g.operations.length<1||g.operations.length>8||new Set(g.operations.map(o=>o?.id)).size!==g.operations.length){operationsReady=false;add('error','profile-gtm-fault-operations',p,'故障操作须为1—8种唯一计数');}
    else for(const op of g.operations){
     if(!fields(op,['id','definition','rate'],p+'.measurement.gtmFault.operations')){operationsReady=false;continue;}
     if(!token(op.id)||!text(op.definition)){operationsReady=false;add('error','profile-gtm-fault-operation',p,'故障操作ID和定义缺失');}
     if(!number(op.rate,p+'.measurement.gtmFault.operations.rate',{zero:true,max:Number.MAX_SAFE_INTEGER}))operationsReady=false;
    }
    if(r.measurement.run==null)add('unknown','profile-gtm-fault-run',p,'故障操作须绑定同次运行及完整UTC起止');
    if(operationsReady&&gtmScope&&typeof r.rate?.value==='number'&&Number.isFinite(r.rate.value)&&r.rate.value>0){
     const total=gtmScope.sum(g.operations.map(o=>o.rate)),declared=gtmScope.exact(r.rate.value);
     if(total.n===0n||r.rate.basis==='raw'&&gtmScope.cmp(total,declared)!==0n||r.rate.basis==='safe'&&gtmScope.cmp(total,declared)<0n)add('error','profile-gtm-fault-total',p,'故障分操作合计须对应raw实测总量，safe不能高于实测合计');
    }
   }
  }
  if(r.measurement?.run!=null){const run=r.measurement.run,stamp=v=>{if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v))return NaN;const n=Date.parse(v);return Number.isFinite(n)&&new Date(n).toISOString()===(v.length===20?v.slice(0,-1)+'.000Z':v)?n:NaN;};if(!fields(run,['id','start','end'],p+'.measurement.run')||!token(run?.id)||!Number.isFinite(stamp(run?.start))||!Number.isFinite(stamp(run?.end))||stamp(run.end)<=stamp(run.start))add('error','profile-run',p,'显式运行ID/UTC起止无效');else if(typeof r.workload?.durationSeconds==='number'&&Number.isFinite(r.workload.durationSeconds)&&(stamp(run.end)-stamp(run.start))/1000!==r.workload.durationSeconds)add('error','profile-run-duration',p,'档案显式运行起止与测量持续时长不一致');}
  if(fields(r.workload,['sqlModelId','dataValue','dataUnit','concurrency','durationSeconds'],p+'.workload')){
   if(!text(r.workload.sqlModelId))add('unknown','profile-workload',p,'缺少SQL/业务模型资料标识');number(r.workload.dataValue,p+'.dataValue',{zero:true});if(!['TB','TiB'].includes(r.workload.dataUnit))add('error','profile-data-unit',p,'数据规模单位须明确为TB/TiB');if(number(r.workload.concurrency,p+'.concurrency')&&!Number.isSafeInteger(r.workload.concurrency))add('error','profile-concurrency',p,'并发数须为安全整数');number(r.workload.durationSeconds,p+'.durationSeconds');
  }
  let safeRate=null;
  if(fields(r.rate,['unit','basis','value','factor'],p+'.rate')){
   const units=r.component==='gtm'?['gtm-op/s']:r.component==='online-cn'?['db-tps','sql-qps']:r.component==='dn'?['group-work/s','db-tps','sql-qps','local-txn/s','local-sql/s']:['db-tps','sql-qps','business-work/s','bytes/s','db-attempts/s','business-attempts/s'];if(!units.includes(r.rate.unit))add('error','profile-rate-unit',p,'组件/吞吐单位不适用；业务笔数不隐式当数据库事务');
   const valid=number(r.rate.value,p+'.rate.value');
   if(r.rate.basis==='raw'){const factor=number(r.rate.factor,p+'.rate.factor',{max:1});if(valid&&factor)safeRate=r.measurement?.gtmFault&&gtmScope?(gtmScope.number(gtmScope.mul(gtmScope.exact(r.rate.value),gtmScope.exact(r.rate.factor)))??0):r.rate.value*r.rate.factor;}
   else if(r.rate.basis==='safe'){if(r.rate.factor!==null)add('error','profile-double-margin',p,'已含安全余量的能力factor必须为null，避免重复扣减');if(valid)safeRate=r.rate.value;}
   else add('error','profile-rate-basis',p,'须明确raw或safe口径');
   if(safeRate!==null&&(!Number.isFinite(safeRate)||safeRate<=0))add('error','profile-rate-range',p,'安全能力计算溢出或下溢');
  }
  if(fields(r.observed,['p95Ms','p99Ms','errorRatio'],p+'.observed')){number(r.observed.p95Ms,p+'.p95Ms',{zero:true});number(r.observed.p99Ms,p+'.p99Ms',{zero:true});number(r.observed.errorRatio,p+'.errorRatio',{zero:true,max:1});if(Number.isFinite(r.observed.p95Ms)&&Number.isFinite(r.observed.p99Ms)&&r.observed.p95Ms>r.observed.p99Ms)add('error','profile-latency-order',p,'P95不能大于P99');}
  if(fields(r.acceptance,['maxP99Ms','maxErrorRatio','minDurationSeconds'],p+'.acceptance')){number(r.acceptance.maxP99Ms,p+'.maxP99Ms');number(r.acceptance.maxErrorRatio,p+'.maxErrorRatio',{zero:true,max:1});number(r.acceptance.minDurationSeconds,p+'.minDurationSeconds');}
  const pairs=[[r.observed?.p99Ms,r.acceptance?.maxP99Ms,'latency'],[r.observed?.errorRatio,r.acceptance?.maxErrorRatio,'errors']];for(const [actual,limit,kind]of pairs)if(typeof actual==='number'&&Number.isFinite(actual)&&typeof limit==='number'&&Number.isFinite(limit)&&actual>limit)add('error','profile-acceptance-'+kind,p,'测量值未达到所声明验收目标');
  if(typeof r.workload?.durationSeconds==='number'&&typeof r.acceptance?.minDurationSeconds==='number'&&r.workload.durationSeconds<r.acceptance.minDurationSeconds)add('error','profile-duration',p,'测量时长短于声明的最小时长');
  if(!Array.isArray(r.evidenceIds)||!r.evidenceIds.length)add('unknown','profile-evidence-missing',p,'缺少压测证据引用');else if(r.evidenceIds.length>20||r.evidenceIds.some(x=>!token(x))||new Set(r.evidenceIds).size!==r.evidenceIds.length)add('error','profile-evidence-list',p,'证据引用无效、重复或超限');else for(const id of r.evidenceIds){const e=refs.get(id);if(e?.length!==1||e[0].category!=='capacity')add('error','profile-evidence-reference',p,'引用证据不存在、不唯一或非capacity（正常及故障容量）类别');else if(e[0].targetVersion!==design.targetVersion||['fail','unsupported'].includes(e[0].result))add('error','profile-evidence-invalid',p,'证据版本不符或已有失败结论');else if(e[0].result!=='pass')add('unknown','profile-evidence-unknown',p,'证据结果未确认');}
  if(!text(r.limitations))add('unknown','profile-limitations',p,'缺少适用限制与失效条件');
  const local=issues.slice(start),blocked=issues.slice(0,headerIssues).some(i=>i.severity==='error')||local.some(i=>i.severity==='error'),complete=headerIssues===0&&!local.length;
  if(complete)rates.push({id:r.id,component:r.component,scope:r.scope,scenario:r.scenario,unit:r.rate.unit,safeRate});
  rows.push({category:'capacity-profile',label:'压测档案 / '+(token(r.id)?r.id:index),status:blocked?'阻断':complete?'声明记录完整，待独立核验':'未评估',detail:`${text(r.component)?r.component:'组件待填'} / ${text(r.scope)?r.scope:'范围待填'} / ${text(r.scenario)?r.scenario:'场景待填'}；测量对象 ${text(r.measurement?.instanceId)?r.measurement.instanceId:'当前整体配置/待填'}，失效主机 ${Array.isArray(r.measurement?.unavailableHostIds)&&r.measurement.unavailableHostIds.every(token)?r.measurement.unavailableHostIds.join(',')||'无':'待填'}；${complete?'声明安全吞吐 '+safeRate+' '+r.rate.unit:'安全能力不可用'}；产品与准确版本、当前配置绑定；来源结果不等于认证，不自动用于求解或生产批准`,safeRate:complete?safeRate:null,authenticated:false,appliedToPlanner:false});
 }
 return finish();
}
const api={SCHEMA,PRODUCTS,productVersionIssues,configuration,template,evaluate};root.GoldenDBCapacityProfiles=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
