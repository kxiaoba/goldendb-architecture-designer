/* Empirical count-point, window and overlap audit; never a sizing solver or production approval. */
(function(root){'use strict';
const profiles=root.GoldenDBCapacityProfiles||(typeof module==='object'&&module.exports?require('./capacity-profiles.js'):null),inventory=root.GoldenDBInventoryCapacity||(typeof module==='object'&&module.exports?require('./inventory-capacity.js'):null),jsonApi=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null);
const SCHEMA='goldendb-cn-envelope-v1',object=x=>!!x&&typeof x==='object'&&!Array.isArray(x),text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=2048,token=x=>text(x)&&x.length<=160,num=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0,dense=x=>Array.isArray(x)&&Object.keys(x).length===x.length&&Object.keys(x).every((k,i)=>k===String(i)),near=(a,b)=>num(a)&&num(b)&&Math.abs(a-b)<=Math.max(Math.abs(b)*1e-9,16*Number.EPSILON*Math.max(a,b)),same=(a,b)=>jsonApi.canonical(a)===jsonApi.canonical(b),setEqual=(a,b)=>dense(a)&&dense(b)&&a.every(token)&&b.every(token)&&same([...a].sort(),[...b].sort());
const UNITS={'db-tps':{work:'db-transactions',attempts:'db-attempts',rate:'db-attempts/s'},'business-work/s':{work:'business-work',attempts:'business-attempts',rate:'business-attempts/s'}};
function instant(s){if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(s))return NaN;const n=Date.parse(s);return Number.isFinite(n)&&new Date(n).toISOString()===(s.length===20?s.slice(0,-1)+'.000Z':s)?n:NaN;}
function binding(context,material){return {entry:context?.entry??null,design:{id:material?.design?.id??null,revision:material?.design?.revision??null,environmentId:material?.design?.environmentId??null,productId:material?.design?.productId??null,targetVersion:material?.design?.targetVersion??null},snapshot:context?.snapshot??null,cnPools:context?.cnPools??null,performanceInstances:context?.performanceInstances??null};}
function template(context,material){return {schema:SCHEMA,binding:JSON.parse(jsonApi.canonical(binding(context,material))),points:[],requests:(Array.isArray(context?.cnPools)?context.cnPools:[]).filter(p=>p.required).map(p=>({id:p.id,poolId:p.id,pointId:null,baselinePointId:null,caseId:null,unavailableHostIds:[],constraints:{sqlModelId:null,dataValue:p.dataTb??null,dataUnit:'TB',concurrency:null,maxP99Ms:null,maxErrorRatio:null,minDurationSeconds:null,expectedRetryRatio:p.window?.retryRatio??null},schedule:{startSeconds:null,endSeconds:null},window:p.window?{basis:null,seconds:p.window.totalSeconds,pauseSeconds:p.window.pauseSeconds,work:p.window.nominalWork,workUnit:UNITS[p.unit]?.work??null,retryBasis:null,retryRatio:p.window.retryRatio}:null}))};}
function windowAudit(w,reference,point,rateUnit,safeRate,unit){
 const issues=[],add=(code,message)=>issues.push({severity:'error',code,path:'window',message}),finish=(values={})=>({status:issues.length?'invalid':'conditional',issues,...values,productionApproved:false});
 if(!object(w)||!object(reference)){add('cn-window','缺少当前工作量/窗口或声明对象');return finish();}
 for(const k of Object.keys(w))if(!['basis','seconds','pauseSeconds','work','workUnit','retryBasis','retryRatio'].includes(k))add('cn-window-field','未知窗口字段，不接受额外效率乘子');
 for(const k of ['seconds','pauseSeconds','work','retryRatio'])if(!num(w[k])||(['seconds','work'].includes(k)&&w[k]<=0))add('cn-window-number','窗口/工作量/重试比例须为有效数值');
 if(![reference.totalSeconds,reference.pauseSeconds,reference.nominalWork,reference.retryRatio,point?.retryRatio,safeRate].every(num)||!(safeRate>0)){add('cn-window-source','当前工作量、重试模型或有效实测能力不完整');return finish();}
 if(!(reference.totalSeconds>reference.pauseSeconds))add('cn-window-exhausted','停顿已用尽总窗口，不能靠增加CN解决');
 let available=null;
 if(w.basis==='total'){if(!near(w.seconds,reference.totalSeconds)||!near(w.pauseSeconds,reference.pauseSeconds))add('cn-window-binding','总窗口/停顿与当前输入不符');available=w.seconds-w.pauseSeconds;}
 else if(w.basis==='net'){if(w.pauseSeconds!==0)add('cn-window-double-pause','净窗口pauseSeconds必须为0，不能重复扣停顿');if(!near(w.seconds,reference.totalSeconds-reference.pauseSeconds))add('cn-window-binding','净窗口不等于当前总窗口减停顿');available=w.seconds;}
 else add('cn-window-basis','须明确total总窗口或net已扣停顿的净窗口');
 const u=UNITS[unit];if(!u){add('cn-window-unit','当前窗口尚未适配该工作量单位');return finish();}
 if(!near(point.retryRatio,reference.retryRatio))add('cn-retry-model','压测重试模型与当前目标不符');
 let work=null;
 if(w.retryBasis==='inflate-work'){
  if(point.retryAccounting!=='attempt-rate'||rateUnit!==u.rate||w.workUnit!==u.work||!near(w.work,reference.nominalWork)||!near(w.retryRatio,reference.retryRatio))add('cn-retry-basis','额外重试只在工作量乘一次，且须使用同模型显式尝试速率');
  work=w.work*(1+w.retryRatio);
 }else if(w.retryBasis==='already-in-work'){
  if(point.retryAccounting!=='attempt-rate'||rateUnit!==u.rate||w.workUnit!==u.attempts||w.retryRatio!==0||!near(w.work,reference.nominalWork*(1+reference.retryRatio)))add('cn-retry-double','已含重试工作量须retryRatio=0，并匹配显式尝试速率');work=w.work;
 }else if(w.retryBasis==='already-in-rate'){
  if(point.retryAccounting!=='success-rate'||rateUnit!==unit||w.workUnit!==u.work||w.retryRatio!==0||!near(w.work,reference.nominalWork))add('cn-retry-double','成功工作速率已包含重试成本，不能再次膨胀工作量');work=w.work;
 }else add('cn-retry-basis','须说明重试计入工作量还是成功工作速率');
 const processing=work/safeRate;
 if(!num(available)||available<=0||!num(work)||work<=0||!num(processing)||processing<=0)add('cn-window-range','窗口计算溢出/下溢或无有效处理时间');
 if(issues.length)return finish();
 const within=processing<available||near(processing,available);if(!within)add('cn-window-shortfall','所选实测数量点在声明窗口内无法完成工作量，不外推未测数量');
 return finish({availableSeconds:available,effectiveWork:work,processingSeconds:processing,withinWindow:within});
}
function evaluate(input,context,material,support,now=new Date().toISOString()){
 const issues=[],rows=[],usable=[],routedUsable=[],pointCatalog=[],states=[],add=(severity,code,path,message)=>issues.push({severity,code,path,message}),finish=()=>({schema:SCHEMA,status:issues.some(i=>i.severity==='error')?'阻断':'未评估',issues,rows,usable:issues.some(i=>i.severity==='error')?[]:usable,routedUsable:issues.some(i=>i.severity==='error')?[]:routedUsable,pointCatalog:issues.some(i=>i.severity==='error')?[]:pointCatalog,authenticated:false,appliedToSizing:false,canDeploy:false});
 if(input==null)return finish();
 if(!profiles||!inventory||!jsonApi){add('unknown','cn-module','$','依赖模块未加载');return finish();}
 const fields=(x,keys,p)=>{if(x==null){add('unknown','cn-missing',p,'缺少对象');return false;}if(!object(x)){add('error','cn-type',p,'须为对象');return false;}for(const k of Object.keys(x))if(!keys.includes(k))add('error','cn-field',p+'.'+k,'未知字段，不接受手填已验证/推荐或效率乘子');return true;},need=(v,p)=>{if(v==null||v==='')add('unknown','cn-missing',p,'缺少明确值');else if(!text(v))add('error','cn-text',p,'文本类型或长度无效');},list=(v,p,max)=>{if(!dense(v)||v.length>max){add('error','cn-list',p,'清单不完整、类型无效或超过交互预算');return false;}return true;},numeric=(v,p,positive=false,integer=false,max=Number.MAX_VALUE)=>{if(v==null){add('unknown','cn-number',p,'缺少数值');return false;}if(!num(v)||(positive&&v<=0)||(integer&&!Number.isSafeInteger(v))||v>max){add('error','cn-number',p,'数值类型或范围无效');return false;}return true;};
 try{if(new TextEncoder().encode(jsonApi.canonical(input)).length>4*1024*1024)throw Error('size');jsonApi.canonical(binding(context,material));}catch{add('error','cn-json','$','须为不超过4MiB的完整有限JSON，当前绑定也须有效');return finish();}
 if(!fields(input,['schema','binding','points','requests','environmentRuns','failover'],'$'))return finish();if(input.schema!==SCHEMA)add('error','cn-schema','$','格式版本不支持');
 if(input.binding==null)add('unknown','cn-binding','binding','缺少当前设计绑定');else if(!same(input.binding,binding(context,material)))add('error','cn-binding','binding','设计/产品/版本/环境/CN池/工作量/实例资源已改变');
 const headerBad=issues.length>0;
 if(!list(input.points,'points',100)||!list(input.requests,'requests',500))return finish();
 const pools=Array.isArray(context?.cnPools)?context.cnPools:[],components=Array.isArray(context?.components)?context.components:[],resources=Array.isArray(context?.performanceInstances)?context.performanceInstances:[],hosts=Array.isArray(material?.infrastructure?.hosts)?material.infrastructure.hosts:[];
 if(context?.entry!=='business'||!pools.length)add('unknown','cn-context','$','当前入口没有可审计的业务CN池');if(pools.length>2000||components.length>20000||resources.length>20000){add('unknown','cn-budget','$','当前目录超过交互预算，不能部分覆盖当全集');return finish();}
 const indexes=new WeakMap(),one=(xs,key,id)=>{let d=indexes.get(xs);if(!d){d=new Map();indexes.set(xs,d);}if(!d.has(key)){const m=new Map();for(const x of xs)m.set(x?.[key],m.has(x?.[key])?null:x);d.set(key,m);}return d.get(key).get(id)??null;};
 const recordList=Array.isArray(material?.capacityProfiles?.records)?material.capacityProfiles.records:[],report=profiles.evaluate(material?.capacityProfiles,context,material,support),rates=new Map(report.rates.map(r=>[r.id,r])),pointMap=new Map(),profileIds=new Set();
 const resource=id=>{const r=one(resources,'instanceId',id);return r?.known===true&&r.diskKnown===true&&Number.isSafeInteger(r.cpuPhysicalCores)&&r.cpuPhysicalCores>0&&num(r.memoryGb)&&r.memoryGb>0&&num(r.diskTb)?r:null;},byHost=new Map();for(const c of components){if(!byHost.has(c.hostId))byHost.set(c.hostId,[]);byHost.get(c.hostId).push(c);}
 const demands=hosts.map(h=>{const rs=(byHost.get(h.id)||[]).map(c=>resource(c.id)),known=rs.length>0&&rs.every(Boolean);return {id:h.id,cpuPhysicalCores:known?rs.reduce((n,r)=>n+r.cpuPhysicalCores,0):null,memoryValue:known?rs.reduce((n,r)=>n+r.memoryGb,0):null,diskValue:known?rs.reduce((n,r)=>n+r.diskTb,0):null,diskKnown:known};}),budgets=inventory.evaluate(hosts,{demands},{cpu:'physicalCores',memory:'GB',disk:'TB',source:'当前逐实例原生资源'}).rows;
 const current=instant(now);if(!Number.isFinite(current)){add('error','cn-clock','$','检查时间非法');return finish();}
 for(const point of input.points){const p='point '+(token(point?.id)?point.id:'?'),start=issues.length;
  if(point==null){add('error','cn-type',p,'数量点不能为null');continue;}if(!fields(point,['id','profileId','poolId','activeCnIds','seriesId','platformModelId','sharedModelId','caseId','run','retryAccounting','retryRatio'],p))continue;
  if(!token(point.id)||pointMap.has(point.id)){add('error','cn-point-id',p,'数量点ID无效或重复');continue;}
  const pool=one(pools,'id',point.poolId),record=one(recordList,'id',point.profileId);if(!pool)add('error','cn-pool',p,'CN池不存在或不唯一');
  if(!token(point.profileId)||!record||profileIds.has(point.profileId))add('error','cn-profile-id',p,'压测记录不存在/不唯一或被重复绑定多个数量点');profileIds.add(point.profileId);
  for(const k of ['platformModelId','sharedModelId','caseId'])need(point[k],p+'.'+k);if(point.seriesId!=null&&!token(point.seriesId))add('error','cn-series',p,'系列ID无效');
  numeric(point.retryRatio,p+'.retryRatio');if(!['success-rate','attempt-rate'].includes(point.retryAccounting))add('error','cn-retry-accounting',p,'须明确成功工作速率或尝试速率');
  const active=point.activeCnIds;
  if(list(active,p+'.activeCnIds',5000)){
   if(!active.length||active.some(id=>!token(id))||new Set(active).size!==active.length)add('error','cn-active',p,'活动CN须为非空、不重复的明确实例ID');
   for(const id of active){const c=one(components,'id',id);if(!c||c.type!=='CN'||!pool?.memberIds?.includes(id))add('error','cn-active',p,'活动实例不属于当前唯一CN池');else {if(!resource(id))add('unknown','cn-resource',p,'实例资源未知');const budget=one(budgets,'hostId',c.hostId);if(budget?.status==='阻断')add('error','cn-host-budget',p,'当前宿主机资源预算已不足');else if(budget?.status!=='必要容量通过')add('unknown','cn-host-budget',p,'当前宿主机资源预算未评估');}}
  }
  let startAt=NaN,endAt=NaN;
  if(fields(point.run,['id','start','end'],p+'.run')){need(point.run.id,p+'.run.id');startAt=instant(point.run.start);endAt=instant(point.run.end);if(!Number.isFinite(startAt)||!Number.isFinite(endAt)||endAt<=startAt||endAt>current)add('error','cn-run-time',p,'测量起止须为有效UTC且结束晚于开始、不晚于检查时间');}
  if(record){
   if(record.component!==(pool?.workloadKey==='batch'?'batch-cn':'online-cn'))add('error','cn-component',p,'记录不是该场景CN的独立吞吐，不能拆分混合总吞吐');
   if(record.scope!=='whole-design'&&!(record.scope==='single-instance'&&active?.length===1&&record.measurement?.instanceId===active[0]))add('error','cn-scope',p,'单CN记录不能当多CN数量点，不乘N外推');
   if(!['normal','host-loss','site-loss'].includes(record.scenario))add('error','cn-scenario',p,'当前数量点只适配正常/单机/中心场景');
   const lost=record.measurement?.unavailableHostIds;if(!dense(lost)||!lost.every(token))add('error','cn-loss',p,'压测失效清单无效');else if(dense(active)&&active.some(id=>lost.includes(one(components,'id',id)?.hostId)))add('error','cn-active-lost',p,'活动CN位于失效主机');
   if(record.measurement?.run!=null&&!same(record.measurement.run,point.run))add('error','cn-run-record-binding',p,'能力档案显式运行与CN数量点运行不一致，不能改点借用其他测量');
   if(Number.isFinite(startAt)&&Number.isFinite(endAt)&&!near((endAt-startAt)/1000,record.workload?.durationSeconds))add('error','cn-run-duration',p,'测量起止与记录时长不一致');
  }
  if(!rates.has(point.profileId))add('unknown','cn-profile',p,'压测档案整体未齐备或本记录不适用');
  pointMap.set(point.id,{point,pool,record:rates.has(point.profileId)?record:null,rate:rates.get(point.profileId),ready:issues.length===start,startAt,endAt});
  const ready=!headerBad&&issues.length===start&&rates.has(point.profileId);
  pointCatalog.push({pointId:point.id,profileId:point.profileId,poolId:point.poolId,activeCnIds:Array.isArray(active)?[...active]:[],count:Array.isArray(active)?active.length:null,status:ready?'声明数量点完整，未认证':'未评估',safeRate:ready?rates.get(point.profileId).safeRate:null,unit:ready?rates.get(point.profileId).unit:null,specs:ready?active.map(id=>{const r=resource(id);return {instanceId:id,cpuPhysicalCores:r.cpuPhysicalCores,memoryGb:r.memoryGb}}):[],authenticated:false,appliedToSizing:false});
 }
 function relative(point,baseline,q){
  const a=point,b=baseline;if(!b?.ready||!a?.ready||!a.record||!b.record||b.point.activeCnIds.length!==1)return {value:null,reason:'缺少同条件单CN基点'};
  const x=a.point,y=b.point,r=a.record,s=b.record;
  if(!x.seriesId||x.seriesId!==y.seriesId||x.poolId!==y.poolId||x.platformModelId!==y.platformModelId||x.sharedModelId!==y.sharedModelId||x.caseId!==y.caseId||x.retryAccounting!==y.retryAccounting||!near(x.retryRatio,y.retryRatio)||r.scenario!==s.scenario||!setEqual(r.measurement.unavailableHostIds,s.measurement.unavailableHostIds)||r.rate.unit!==s.rate.unit||!same(r.workload,s.workload))return {value:null,reason:'数量点与单CN基点的SQL/数据/并发/场景等条件不同'};
  if(r.rate.basis!=='raw'||s.rate.basis!=='raw')return {value:null,reason:'未同时保留原始吞吐，不反推e(N)'};
  if(s.observed.p99Ms>q.maxP99Ms||s.observed.errorRatio>q.maxErrorRatio)return {value:null,reason:'单CN基点不满足本次延迟/错误率目标'};
  const shape=id=>{const c=one(components,'id',id),h=c&&one(hosts,'id',c.hostId),v=resource(id);if(!h||!v)return null;const inventory=JSON.parse(jsonApi.canonical(h));delete inventory.id;return {cpu:v.cpuPhysicalCores,memoryGb:v.memoryGb,inventory};},base=shape(y.activeCnIds[0]);
  if(!base||!x.activeCnIds.every(id=>same(shape(id),base)))return {value:null,reason:'实例或宿主机声明规格不相同'};
  const value=(r.rate.value/s.rate.value)/x.activeCnIds.length;return Number.isFinite(value)&&value>0?{value,reason:'原始池吞吐/(N×单CN原始吞吐)，仅此数量点；可大于1，不外推'}:{value:null,reason:'比值溢出/下溢'};
 }
 const requestIds=new Set();
 for(const request of input.requests){const local=[],push=(severity,code,message)=>{const i={severity,code,path:'request '+(token(request?.id)?request.id:'?'),message};issues.push(i);local.push(i);},start=issues.length;
  if(request==null){add('error','cn-type','requests','请求不能为null');continue;}if(!fields(request,['id','poolId','pointId','baselinePointId','caseId','unavailableHostIds','constraints','schedule','window','targetScope'],'request'))continue;
  if(!token(request.id)||requestIds.has(request.id))push('error','cn-request-id','请求ID无效或重复');requestIds.add(request.id);
  const routed=request.targetScope==='routed';if(request.targetScope!=null&&!['pool','routed'].includes(request.targetScope))push('error','cn-target-scope','目标范围只接受pool或routed');
  if(routed){const owners=Array.isArray(input.failover?.cases)?input.failover.cases.filter(c=>Array.isArray(c?.requestIds)&&c.requestIds.includes(request.id)):[];if(owners.length!==1||owners[0].id!==request.caseId)push('unknown','cn-route-owner','路由范围请求须被唯一同情景路由明确引用');}
  const pool=one(pools,'id',request.poolId),selected=pointMap.get(request.pointId),point=selected?.point,record=selected?.record;
  if(!pool)push('error','cn-pool','当前CN池不存在/不唯一');else if(pool.complete!==true)push('unknown','cn-pool-incomplete','当前池的身份/数量未齐，不能拿部分实例当完整池');
  if(request.pointId==null)push('unknown','cn-selection','未选择明确实测数量点，不插值、不外推');else if(!selected)push('error','cn-selection','数量点不存在');else if(!selected.ready)push('unknown','cn-point','所选数量点缺项或已有错误');
  if(!text(request.caseId))push(request.caseId==null?'unknown':'error','cn-case','须明确可同时发生的情景ID；不同case仅为互斥场景声明');
  const lost=request.unavailableHostIds;let expected=[];
  if(!list(lost,'request.unavailableHostIds',5000))local.push(issues[issues.length-1]);else if(lost.some(id=>!token(id)||!one(hosts,'id',id))||new Set(lost).size!==lost.length)push('error','cn-loss','失效主机不存在/不唯一或重复');else if(pool){expected=pool.memberIds.filter(id=>!lost.includes(one(components,'id',id)?.hostId));if(!expected.length)push('error','cn-no-survivors','该池无幸存CN，不借其他AZ补齐');}
  if(selected){if(point.poolId!==request.poolId||point.caseId!==request.caseId)push('error','cn-point-binding','数量点不属于该池/情景');if(!setEqual(point.activeCnIds,expected))push('unknown','cn-count-point','没有覆盖当前幸存实例集合的实测点，不能只按N或N-1推断');if(record&&!setEqual(record.measurement?.unavailableHostIds,lost))push('error','cn-failure-binding','正常/故障集合与实测点不同');}
  const q=request.constraints;let constraintsReady=false;
  if(fields(q,['sqlModelId','dataValue','dataUnit','concurrency','maxP99Ms','maxErrorRatio','minDurationSeconds','expectedRetryRatio'],'constraints')){
   const n=issues.length;need(q.sqlModelId,'constraints.sqlModelId');numeric(q.dataValue,'constraints.dataValue');numeric(q.concurrency,'constraints.concurrency',true,true);numeric(q.maxP99Ms,'constraints.maxP99Ms',true);numeric(q.maxErrorRatio,'constraints.maxErrorRatio',false,false,1);numeric(q.minDurationSeconds,'constraints.minDurationSeconds',true);numeric(q.expectedRetryRatio,'constraints.expectedRetryRatio');if(q.dataUnit!=='TB')push('error','cn-data-unit','当前业务模型原生TB，不隐式转换');constraintsReady=issues.length===n;
   if(record){if(q.sqlModelId!==record.workload?.sqlModelId)push(q.sqlModelId==null?'unknown':'error','cn-sql','SQL/事务模型不同或未明确');if(num(q.dataValue)&&(!near(q.dataValue,pool?.dataTb)||!near(q.dataValue,record.workload?.dataValue)||record.workload?.dataUnit!=='TB'))push('error','cn-data','目标/压测/当前租户数据不同，不假定小数据更快');if(num(q.concurrency)&&q.concurrency!==record.workload?.concurrency)push('error','cn-concurrency','并发不在同一实测点');if(num(q.maxP99Ms)&&record.observed?.p99Ms>q.maxP99Ms)push('error','cn-latency','P99未达到目标');if(num(q.maxErrorRatio)&&record.observed?.errorRatio>q.maxErrorRatio)push('error','cn-errors','错误率未达到目标');if(num(q.minDurationSeconds)&&record.workload?.durationSeconds<q.minDurationSeconds)push('error','cn-duration','测量持续时间不足');if(num(q.expectedRetryRatio)&&point&&!near(q.expectedRetryRatio,point.retryRatio))push('error','cn-retry-model','预期重试与压测模型不同');}
  }
  let schedule=null;
  if(fields(request.schedule,['startSeconds','endSeconds'],'schedule')){const a=request.schedule.startSeconds,z=request.schedule.endSeconds;if(a==null||z==null)push('unknown','cn-schedule','缺少调度起止，不能判定无重叠');else if(!num(a)||!num(z)||z<=a)push('error','cn-schedule','调度区间须为非负起点、正长度的半开区间');else{schedule={start:a,end:z};if(record&&record.workload.durationSeconds<z-a)push('error','cn-duration','测量未覆盖所声明调度持续区间');if(pool?.window&&!near(z-a,pool.window.totalSeconds))push('error','cn-schedule-window','调度包络须覆盖当前总作业窗口，净窗口不能缩小峰值重叠范围');}}
  let window=null,safeRate=selected?.rate?.safeRate??null;
  if(report.status!=='声明档案完整待核验'||safeRate==null)push('unknown','cn-profile','压测档案或版本支持声明未齐备，不使用局部通过值');
  if(pool&&record&&selected){
   if(routed){if(record.scenario==='normal')push('error','cn-route-scenario','路由范围仅适配明确故障测量，不能免除正常池目标');if(request.window!=null)push('error','cn-route-window','路由范围窗口由接收份额推导，请将请求window设为null，不重复填写完整池工作量');if(pool.window&&!near(q?.expectedRetryRatio,pool.window.retryRatio))push('error','cn-retry-model','路由重试模型仍须匹配当前业务');if(!pool.window&&(record.rate.unit!==pool.unit||point.retryAccounting!=='success-rate'))push('error','cn-unit','联机路由须为同单位成功工作速率，不能使用尝试速率');}
   else if(pool.window){if(request.window==null)push('unknown','cn-window','批量任务缺少总/净窗口及重试口径');else if(safeRate!=null){window=windowAudit(request.window,pool.window,point,record.rate.unit,safeRate,pool.unit);for(const i of window.issues)push(i.severity,i.code,i.message);if(!near(q?.expectedRetryRatio,pool.window.retryRatio))push('error','cn-retry-model','目标重试比例不等于当前批任务模型');}}
   else {if(request.window!=null)push('error','cn-window-scope','当前仅速率目标，不用任意工作量代替');if(record.rate.unit!==pool.unit||point.retryAccounting!=='success-rate')push('error','cn-unit','速率目标须用同单位成功工作吞吐，不用尝试速率冒充');if(safeRate!=null&&num(pool.targetRate)&&safeRate<pool.targetRate)push('error','cn-rate-shortfall','当前实测池吞吐不足，不乘CN数或效率再放大');}
  }
  // fields/numeric helpers also emit issues; retain them for this request's gate.
  const allLocal=issues.slice(start);const ratio=constraintsReady&&selected?relative(selected,pointMap.get(request.baselinePointId),q):{value:null,reason:'未指定同条件单CN基点/目标'};
  states.push({request,routed,pool,selected,expected,schedule,window,safeRate,ratio,local:allLocal,headerBad});
 }
 let comparisons=0;
 for(let i=0;i<states.length;i++)for(let j=i+1;j<states.length;j++){
  if(++comparisons>125000){add('unknown','cn-overlap-budget','$','重叠比较超过预算，不提供整体可用结论');for(const s of states)s.headerBad=true;break;}
  const a=states[i],b=states[j];if(!a.schedule||!b.schedule||!text(a.request.caseId)||a.request.caseId!==b.request.caseId||Math.max(a.schedule.start,b.schedule.start)>=Math.min(a.schedule.end,b.schedule.end))continue;
  const attach=(severity,code,message)=>{for(const s of[a,b]){const issue={severity,code,path:'request '+s.request.id,message};issues.push(issue);s.local.push(issue);}};
  if(a.expected.some(id=>b.expected.includes(id))){attach('error','cn-shared-instance','同一CN被同时用于多个请求，不能重复使用池能力');continue;}
  const x=a.selected,y=b.selected;if(!x?.record||!y?.record){attach('unknown','cn-overlap-proof','重叠负载缺少完整测量点');continue;}
  if(x.record.scenario!==y.record.scenario||!setEqual(a.request.unavailableHostIds,b.request.unavailableHostIds)){attach('error','cn-case-conflict','同一同时场景存在矛盾故障集合');continue;}
  const common=x.record.evidenceIds.some(id=>y.record.evidenceIds.includes(id));
  if(x.point.run?.id!==y.point.run?.id||x.startAt!==y.startAt||x.endAt!==y.endAt||x.point.sharedModelId!==y.point.sharedModelId||!common)attach('unknown','cn-overlap-proof','重叠负载须声明同一次联合实测、相同区间/共享DN-GTM模型及共同容量证据；独立测量不能相加');
 }
 const covered=new Set();
 for(const s of states){const good=!s.headerBad&&!s.local.length;
  if(good){(s.routed?routedUsable:usable).push({requestId:s.request.id,poolId:s.pool.id,pointId:s.request.pointId,count:s.expected.length,safeRate:s.safeRate,relativeThroughput:s.ratio.value,window:s.window,authenticated:false,appliedToSizing:false});if(!s.routed&&s.selected.record.scenario==='normal')covered.add(s.pool.id);}
  rows.push({category:'cn-envelope',label:'CN数量/窗口 / '+(token(s.request.id)?s.request.id:'?'),status:s.local.some(i=>i.severity==='error')?'必要条件不足/不适用':good?s.routed?'测量条件待路由目标核对':'声明必要条件满足，未认证':'未评估',detail:`${s.pool?.id??'CN池待核'}；幸存 ${s.expected.length} CN；${good&&!s.routed?'实测池安全吞吐 '+s.safeRate+' '+s.selected.record.rate.unit:'不提供可用吞吐结论'}；e(N) ${s.ratio.value??'未评估'}（${s.ratio.reason}）；${s.window?.processingSeconds!=null?'处理 '+s.window.processingSeconds+' / 可用 '+s.window.availableSeconds+' 秒；':''}不插值、不外推、不将e(N)再乘实测池能力；重叠/故障/证据真实性仍待独立核验`,safeRate:good&&!s.routed?s.safeRate:null,relativeThroughput:good&&!s.routed?s.ratio.value:null,authenticated:false,appliedToSizing:false});
 }
 for(const p of pools.filter(p=>p.required))if(!covered.has(p.id))add('unknown','cn-coverage',p.id,'缺少该生产CN池正常场景的明确有效选择');
 add('unknown','cn-production-boundary','$','仅当前设计声明审计；完整故障覆盖、联合瓶颈、证据真实性和生产准入未验证');
 return {...finish(),coverage:{normalMatched:covered.size,required:pools.filter(p=>p.required).length}};
}
const api={SCHEMA,UNITS,instant,binding,template,windowAudit,evaluate};root.GoldenDBCnEnvelope=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
