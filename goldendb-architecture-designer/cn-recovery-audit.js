/* Exact conditional fluid backlog model + explicit dependency role declarations. No recovery approval. */
(function(root){'use strict';
const json=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null),obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x),text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=2048,token=x=>text(x)&&x.length<=160,num=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0,list=x=>Array.isArray(x)&&Object.keys(x).length===x.length,unique=x=>list(x)&&x.every(token)&&new Set(x).size===x.length,one=(xs,k,id)=>{const a=xs.filter(x=>x?.[k]===id);return a.length===1?a[0]:null;},set=(a,b)=>unique(a)&&unique(b)&&a.length===b.length&&a.every(x=>b.includes(x));
const gcd=(a,b)=>{while(b){const t=a%b;a=b;b=t;}return a<0n?-a:a;},norm=(n,d)=>{if(d<0n){n=-n;d=-d;}const g=gcd(n,d);return {n:n/g,d:d/g};},add=(a,b)=>norm(a.n*b.d+b.n*a.d,a.d*b.d),sub=(a,b)=>norm(a.n*b.d-b.n*a.d,a.d*b.d),div=(a,b)=>norm(a.n*b.d,a.d*b.n),cmp=(a,b)=>a.n*b.d-b.n*a.d;
function exact(v){if(!num(v))return null;const [m,e='0']=String(v).split('e'),parts=m.split('.'),digits=parts.join(''),scale=(parts[1]?.length||0)-Number(e);return scale>=0?norm(BigInt(digits),10n**BigInt(scale)):norm(BigInt(digits)*10n**BigInt(-scale),1n);}
function number(r){if(!r||r.d<=0n)return null;if(r.n===0n)return 0;const negative=r.n<0n,n=negative?-r.n:r.n,shift=32-(n.toString().length-r.d.toString().length),digits=shift>=0?n*10n**BigInt(shift)/r.d:n/(r.d*10n**BigInt(-shift)),v=Number((negative?'-':'')+String(digits)+'e'+(-shift));return Number.isFinite(v)&&v!==0?v:null;}
function readExact(x){try{if(!obj(x)||!['n','d'].every(k=>typeof x[k]==='string'&&/^\d{1,2048}$/.test(x[k]))||BigInt(x.d)===0n)return null;return norm(BigInt(x.n),BigInt(x.d));}catch{return null;}}
// Add the original fractions, not the rounded display values from separate devices.
function checkedIntervalSum(entries,peak){
 const limit=exact(peak);
 if(!limit||!entries.length)return null;
 let sum={n:0n,d:1n};
 for(const [raw,shown] of entries){
  const ratio=readExact(raw);
  if(!ratio||!num(shown)||number(ratio)!==shown)return null;
  sum=add(sum,ratio);
 }
 return cmp(sum,limit)<=0n?number(sum):null;
}
function atLeast(rate,target){const r=exact(rate),t=readExact(target);return r&&t?cmp(r,t)>=0n:null;}
function scaleRate(rate,millionths){const r=exact(rate);if(!r||typeof millionths!=='bigint'||millionths<0n)return {value:null,exact:null};const x=norm(r.n*millionths,r.d*1000000n);return {value:number(x),exact:{n:String(x.n),d:String(x.d)}};}
function fluid(backlog,arrival,service,deadline){
 const B=exact(backlog),L=readExact(arrival),M=exact(service),T=exact(deadline),out={model:'constant-arrival-fluid-bound',modelPassed:false,drainSeconds:null,requiredRate:null,serviceRate:num(service)?service:null,spareRate:null,status:'未评估',actualRecoveryStatus:'未评估',canRecover:false};
 if(!B||!L||!M||!T||T.n<=0n)return out;
 const spare=sub(M,L),required=add(L,div(B,T));out.requiredRate=number(required);out.spareRate=number(spare);
 if(spare.n<0n||spare.n===0n&&B.n>0n){out.status='必要条件不足：没有追赶余量';return out;}
 const duration=B.n===0n?{n:0n,d:1n}:div(B,spare);out.drainSeconds=number(duration);
 if(out.drainSeconds==null||out.requiredRate==null){out.status='数值表示范围不足，未评估';return out;}
 out.modelPassed=cmp(duration,T)<=0n;out.status=out.modelPassed?B.n===0n?'无初始积压；恒定模型不增长，实际恢复未验证':'流体必要条件满足，追赶实测未验证':'必要条件不足：超过清空预算';return out;
}
function observationTemplate(){return {runId:null,startedAt:null,unit:null,workBasis:'distinct-business-work',latencyBasis:'offered-to-success',maxSampleGapSeconds:null,holdSeconds:null,jointPointIds:[],evidenceIds:[],samples:[]};}
function withdrawObservation(o,reason){if(!o)return;o.observationMatched=false;o.clearBySeconds=null;o.heldSeconds=null;o.status='未评估（'+reason+'）';o.samples=[];}
function observe(input,{backlog,deadline,row,request,point,record,points,evidence}){
 const issues=[],out={status:'未评估',observationMatched:false,clearBySeconds:null,heldSeconds:null,sampleCount:0,samples:[],authenticated:false,canRecover:false,detail:'仅核对同次观测声明：采样零值不证明采样间连续无积压；DN/GTM复合容量、一致性及RPO/RTO仍未认证。'},add=(severity,code,message)=>issues.push({severity,code,message}),finish=()=>({issues,...out}),count=v=>Number.isSafeInteger(v)&&v>=0;
 if(input==null){add('unknown','observation-missing','缺少积压与持续新流的同次观测，理论下界不能代替实测清空');return finish();}
 if(!obj(input)){add('error','observation-type','恢复观测须为对象');return finish();}
 const keys=['runId','startedAt','unit','workBasis','latencyBasis','maxSampleGapSeconds','holdSeconds','jointPointIds','evidenceIds','samples'];for(const k of Object.keys(input))if(!keys.includes(k))add('error','observation-field','未知恢复观测字段，不接受自填通过、清空时间或恢复认证');
 if(!count(backlog)||!num(deadline)||deadline<=0||!row?.matched||!readExact(row.targetRateExact)){add('unknown','observation-scope','缺少有效路由目标/整数成功工作积压/清空预算，不能使用观测结论');return finish();}
 if(input.workBasis!=='distinct-business-work'||input.latencyBasis!=='offered-to-success')add('unknown','observation-basis','须按去重业务工作计数，延迟从原始业务发起到成功完成（含排队与重试）；不能只报数据库执行耗时');
 if(input.unit==null)add('unknown','observation-unit','缺少与成功工作速率一致的观测单位');else if(input.unit!==row.unit)add('error','observation-unit','观测单位与该联机池成功业务速率不一致');
 if(input.runId==null||input.startedAt==null)add('unknown','observation-run','缺少同次运行ID和切流完成UTC时刻');else if(input.runId!==point?.run?.id||!Number.isFinite(envelopeInstant(input.startedAt)))add('error','observation-run','运行ID或切流完成UTC时刻无效，不能拿正常/其他运行的曲线代替');
 const cohort=(points||[]).filter(p=>p?.run?.id===point?.run?.id&&p?.run?.start===point?.run?.start&&p?.run?.end===point?.run?.end).map(p=>p.id);
 if(!unique(input.jointPointIds)||!input.jointPointIds.length)add('unknown','observation-joint','须列出同次运行全部CN测量点，不默认其他业务已同时运行');else if(!set(input.jointPointIds,cohort))add('error','observation-joint','同次CN点覆盖不完整、重复或混入其他运行');
 if(!unique(input.evidenceIds)||!input.evidenceIds.length)add('unknown','observation-evidence','缺少共同容量观测证据引用');else if(input.evidenceIds.some(id=>!one(evidence||[],'id',id)))add('error','observation-evidence','观测证据不存在或不唯一');else if(input.evidenceIds.some(id=>one(evidence,'id',id).result!=='pass')||!input.evidenceIds.some(id=>one(evidence,'id',id).category==='capacity'&&record?.evidenceIds?.includes(id)))add('unknown','observation-evidence','观测与所选故障能力尚无共同完成容量证据');
 for(const k of ['maxSampleGapSeconds','holdSeconds'])if(input[k]==null)add('unknown','observation-policy','采样间隔上限/清空后采样保持期由演练方案明确，不默认厂商阈值');else if(!num(input[k])||input[k]<=0)add('error','observation-policy','采样间隔上限和保持期须为正的有限秒数');
 if(!list(input.samples)||input.samples.length<2||input.samples.length>1000){add(input.samples==null||list(input.samples)&&input.samples.length<2?'unknown':'error','observation-samples','每池须2—1000个连续累计样本，空模板不作通过');return finish();}
 const ss=input.samples,fields=['tSeconds','newWork','completedWork','outstandingWork','abandonedWork','endToEndP99Ms'];out.sampleCount=ss.length;
 let shape=true;for(const [i,v] of ss.entries()){
  if(!obj(v)||Object.keys(v).some(k=>!fields.includes(k))||!num(v.tSeconds)||!['newWork','completedWork','outstandingWork','abandonedWork'].every(k=>count(v[k]))){add('error','observation-sample','第'+(i+1)+'个样本含未知字段、非法时间或非安全整数工作计数');shape=false;continue;}
  if(i===0){if(v.tSeconds!==0||v.newWork!==0||v.completedWork!==0||v.abandonedWork!==0||v.outstandingWork!==backlog)add('error','observation-origin','首样本须为切流完成t=0，新增/完成/丢弃累计0，未完成量等于B');}
  else{const a=ss[i-1];if(obj(a)&&num(a.tSeconds)&&v.tSeconds<=a.tSeconds)add('error','observation-time','样本时间须严格递增，不接受重置或重叠');if(obj(a)&&['newWork','completedWork','abandonedWork'].some(k=>count(a[k])&&v[k]<a[k]))add('error','observation-counter-reset','累计计数回退/重置，先分段并按业务ID去重重建账本');}
  if(BigInt(backlog)+BigInt(v.newWork)!==BigInt(v.completedWork)+BigInt(v.outstandingWork)+BigInt(v.abandonedWork))add('error','observation-conservation','第'+(i+1)+'个样本不满足B+新增=成功+未完成+丢弃；重试不是新增业务');
 }
 if(!shape||issues.some(x=>x.severity==='error')){out.status='观测材料阻断';return finish();}
 const start=envelopeInstant(input.startedAt),runStart=envelopeInstant(point?.run?.start),runEnd=envelopeInstant(point?.run?.end),last=ss[ss.length-1];
 if(Number.isFinite(start)&&(!Number.isFinite(runStart)||!Number.isFinite(runEnd)||start<runStart||cmp(exact(last.tSeconds),norm(BigInt(runEnd-start),1000n))>0n||!exact(record?.workload?.durationSeconds)||cmp(exact(last.tSeconds),sub(exact(record.workload.durationSeconds),norm(BigInt(start-runStart),1000n)))>0n))add('error','observation-horizon','曲线不在所选共同运行及有效测量时长内，不外推超出采集期间的恢复');
 if(!num(request?.constraints?.maxP99Ms)||!num(request?.constraints?.maxErrorRatio))add('unknown','observation-slo','缺少已绑定请求的延迟/错误率约束');
 const target=readExact(row.targetRateExact);let insufficient=false;
 for(let i=1;i<ss.length;i++){
  const a=ss[i-1],v=ss[i],dt=sub(exact(v.tSeconds),exact(a.tSeconds));if(dt.n<=0n)continue;
  const offered=BigInt(v.newWork)-BigInt(a.newWork),success=BigInt(v.completedWork)-BigInt(a.completedWork),abandoned=BigInt(v.abandonedWork)-BigInt(a.abandonedWork);
  if(num(input.maxSampleGapSeconds)&&cmp(dt,exact(input.maxSampleGapSeconds))>0n){add('unknown','observation-gap','采样缺口超过方案上限，不能推断缺口中的保持状态');}
  const demand=norm(target.n*dt.n,target.d*dt.d);if(cmp({n:offered,d:1n},demand)<0n){insufficient=true;add('unknown','observation-fresh-load','第'+(i+1)+'个样本间隔持续新流低于路由目标，低负载清空不能证明目标负载下恢复');}
  if(!num(v.endToEndP99Ms)||success===0n)add('unknown','observation-latency','间隔须有成功完成业务及包含排队/重试的端到端P99，不平均多个P99');else if(v.endToEndP99Ms>request?.constraints?.maxP99Ms){insufficient=true;add('unknown','observation-latency-shortfall','观测间隔端到端P99超过业务约束');}
  if(abandoned>0n){insufficient=true;add('unknown','observation-abandoned','存在失败/跳过/丢弃业务，不能把丢工作造成的队列下降称为恢复');}
 }
 let first=ss.length-1;while(first>0&&ss[first-1].outstandingWork===0)first--;
 const cleared=last.outstandingWork===0&&last.abandonedWork===0,clear=ss[first].tSeconds,held=sub(exact(last.tSeconds),exact(clear));
 if(!cleared){insufficient=true;add('unknown','observation-not-clear','末样本仍有未完成或已丢弃工作，未观测到完整清空');}
 else if(clear>deadline){insufficient=true;add('unknown','observation-late','持续采样零积压段首次零样本晚于清空预算');}
 if(cleared&&num(input.holdSeconds)&&cmp(held,exact(input.holdSeconds))<0n){insufficient=true;add('unknown','observation-hold','清空后采样保持期不足，单个零值不作为稳定恢复');}
 out.samples=ss.map(v=>({...v}));
 if(!issues.length&&!insufficient){out.observationMatched=true;out.clearBySeconds=clear;out.heldSeconds=number(held);out.status='观测声明核对满足，未认证';}else out.status=issues.some(x=>x.severity==='error')?'观测材料阻断':'观测未齐/条件不足';
 return finish();
}
function envelopeInstant(s){if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(s))return NaN;const n=Date.parse(s);return Number.isFinite(n)&&new Date(n).toISOString()===(s.length===20?s.slice(0,-1)+'.000Z':s)?n:NaN;}

function templateCases(context,material){const result=JSON.parse(JSON.stringify(material)),cases=result?.cnEnvelope?.failover?.cases;if(!list(cases))throw Error('请先导入有效故障路由情景，再补充追赶与服务模板');const components=context?.components||[],groups=[...new Map(components.filter(x=>['DN','GTM'].includes(x.type)).map(x=>[JSON.stringify([x.type,x.group]),{type:x.type,group:x.group}])).values()];
 for(const c of cases){if(!obj(c)||!list(c.routes))throw Error('请先修正故障路由清单');if(c.onlineRecovery==null)c.onlineRecovery=[...new Set(c.routes.map(r=>r?.toPoolId))].filter(id=>context.cnPools.some(p=>p.id===id&&p.workloadKey==='online')).map(poolId=>({poolId,backlogWork:null,deadlineSeconds:null,evidenceIds:[],observation:observationTemplate()}));if(c.dependencyServices==null)c.dependencyServices=groups.map(g=>({...g,instanceId:null,role:null,dnRequestId:null,evidenceIds:[]}));}
 for(const c of cases)for(const x of c.onlineRecovery||[])if(obj(x)&&x.observation===undefined)x.observation=observationTemplate();
 return result;
}
function auditCase(c,context,material,caseRows,dnMatches=[]){
 let scope='';const issues=[],recoveryRows=[],services=[],add=(severity,code,message)=>issues.push({severity,code,path:'case '+(token(c?.id)?c.id:'?')+scope,message}),components=context?.components||[],evidence=material?.evidence||[],pools=context?.cnPools||[],requests=material?.cnEnvelope?.requests||[],points=material?.cnEnvelope?.points||[],records=material?.capacityProfiles?.records||[];
 const fields=(x,allowed)=>{if(!obj(x)){add('error','recovery-type','追赶/服务项须为对象');return false;}for(const k of Object.keys(x))if(!allowed.includes(k))add('error','recovery-field','未知追赶/服务字段，不能自填通过、服务能力或恢复批准');return true;};
 const proof=(ids,category)=>{if(!unique(ids)||!ids.length){add('unknown','recovery-evidence','缺少'+category+'类测量/服务证据引用');return false;}if(ids.some(id=>!one(evidence,'id',id))){add('error','recovery-evidence','追赶/服务证据引用不存在或不唯一');return false;}if(!ids.some(id=>one(evidence,'id',id).category===category)||ids.some(id=>one(evidence,'id',id).result!=='pass')){add('unknown','recovery-evidence','追赶/服务证据类别不足或尚未声明完成');return false;}return true;};
 if(!obj(c)||![caseRows,components,evidence,pools,requests,points,records,dnMatches].every(list)){add('error','recovery-context','追赶/服务检查缺少完整上下文');return {issues,recoveryRows,services,backlogModelStatus:'未评估',dependencyServiceStatus:'未评估',canRecover:false};}
 const online=caseRows.filter(r=>pools.some(p=>p.id===r.poolId&&p.workloadKey==='online'));
 if(online.length){
  if(c.onlineRecovery==null)add('unknown','recovery-missing','缺少切流完成时成功工作积压与清空预算，不能把稳态速率当恢复能力');
  else if(!list(c.onlineRecovery)||c.onlineRecovery.length>2000)add('error','recovery-list','追赶清单非法或超过2000项本地预算');
  else if(!set(c.onlineRecovery.map(x=>x?.poolId),online.map(x=>x.poolId)))add('error','recovery-coverage','追赶清单须恰好覆盖各联机接收池，不遗漏、重复或套用跑批池');
  else for(const x of c.onlineRecovery){scope=' / onlineRecovery '+(token(x?.poolId)?x.poolId:'?');const start=issues.length;if(!fields(x,['poolId','backlogWork','deadlineSeconds','evidenceIds','observation']))continue;const row=one(online,'poolId',x.poolId),request=one(requests.filter(q=>q.caseId===c.id&&q.poolId===x.poolId),'pointId',row.pointId),point=one(points,'id',row.pointId),record=one(records,'id',point?.profileId); // request selection is checked by routing; point may be reused in mutually exclusive requests.
   if(x.backlogWork==null||x.deadlineSeconds==null)add('unknown','recovery-number','积压/清空秒数待采集，不默认0；预算从切流完成时开始');else if(!num(x.backlogWork)||!num(x.deadlineSeconds)||x.deadlineSeconds<=0)add('error','recovery-number','成功工作积压须非负、清空预算须为正的有限数值');
   const hasProof=proof(x.evidenceIds,'capacity');if(hasProof&&!x.evidenceIds.some(id=>record?.evidenceIds?.includes(id)))add('unknown','recovery-common-proof','积压模型须与所选故障测量引用共同容量证据');
   if(!row.matched||!num(row.safeRate)||!readExact(row.targetRateExact))add('unknown','recovery-capacity','路由目标、故障SLO或结构未通过，不使用局部能力计算追赶');
   if(num(x.deadlineSeconds)&&(!num(record?.workload?.durationSeconds)||record.workload.durationSeconds<x.deadlineSeconds))add('unknown','recovery-horizon','测量持续时间未覆盖所声明清空预算，不能外推持续服务能力');
   const calculation=issues.length===start?fluid(x.backlogWork,row.targetRateExact,row.safeRate,x.deadlineSeconds):{model:'constant-arrival-fluid-bound',status:'未评估',modelPassed:false,drainSeconds:null,requiredRate:null,serviceRate:null,spareRate:null,actualRecoveryStatus:'未评估',canRecover:false};
   const observation=observe(x.observation,{backlog:x.backlogWork,deadline:x.deadlineSeconds,row,request,point,record,points,evidence});for(const i of observation.issues)add(i.severity,i.code,i.message);
   recoveryRows.push({observation,poolId:x.poolId,backlogWork:x.backlogWork??null,deadlineSeconds:x.deadlineSeconds??null,arrivalRate:row.targetRate,...calculation,detail:'恒定到达/恒定处理假设：B>0须μ>λ，才算B/(μ−λ)；B=0只核对μ≥λ；所需μ=λ+B/T。B是切流完成时成功工作积压，重试成本不重复膨胀。排队后的端到端SLO、实际清空和RTO仍未验证。'});
  }
 }else if(c.onlineRecovery!=null&&(!list(c.onlineRecovery)||c.onlineRecovery.length))add('error','recovery-scope','没有联机接收池时不接受追赶清单，跑批继续按总窗口核对');
 scope='';const groups=[...new Map(components.filter(x=>['DN','GTM'].includes(x.type)).map(x=>[JSON.stringify([x.type,x.group]),{type:x.type,group:x.group}])).values()];
 if(c.dependencyServices==null)add('unknown','service-missing','DN/GTM幸存配置尚无明确服务实例、角色和接管证据；不按编号猜主');
 else if(!list(c.dependencyServices)||c.dependencyServices.length>2000)add('error','service-list','服务清单非法或超过2000项本地预算');
 else if(!set(c.dependencyServices.map(x=>JSON.stringify([x?.type,x?.group])),groups.map(g=>JSON.stringify([g.type,g.group]))))add('error','service-coverage','服务选择须逐一覆盖当前DN/GTM组且无重复');
 else for(const x of c.dependencyServices){scope=' / dependencyServices '+JSON.stringify([x?.type,x?.group]);const start=issues.length;if(!fields(x,['type','group','instanceId','role','dnRequestId','evidenceIds']))continue;const target=one(components,'id',x.instanceId),lost=unique(c.unavailableHostIds)?c.unavailableHostIds:[];
  if(x.instanceId==null||x.role==null)add('unknown','service-selection','请选择明确存活服务实例及角色，不自动选择首项或最大规格');
  else if(!target||target.type!==x.type||target.group!==x.group||lost.includes(target.hostId))add('error','service-selection','服务实例不属于该唯一组或已失效');
  if(x.type==='DN'&&target&&x.role!=null){
   if(!['primary','promoted-primary'].includes(x.role)||x.role==='primary'&&target.role!=='M'||x.role==='promoted-primary'&&target.role==='M')add('error','service-role','DN原主/提升主声明与当前身份不符，不能把从副本直接称为原主');
   const old=components.filter(n=>n.type==='DN'&&n.group===x.group&&n.role==='M');if(x.role==='promoted-primary'&&(old.length!==1||!lost.includes(old[0].hostId)))add('unknown','service-fencing','原主未明确失效/隔离，提升角色及防双写尚需证据，不能仅声明新主');
  }else if(x.type==='GTM'&&x.role!=null&&x.role!=='gtm-serving')add('error','service-role','GTM仅接受明确gtm-serving服务声明，不从实例编号推断主从或仲裁');
  if(x.type==='GTM'&&x.dnRequestId!=null)add('error','service-gtm-scope','GTM不能引用DN请求当作其服务容量');
  proof(x.evidenceIds,'ha');
  let capacityStatus=x.type==='GTM'?'GTM事务状态/服务容量未建模':'DN逐Group容量未评估',localTarget=null,localSafeRate=null,localUnit=null;
  if(x.type==='DN'){
   const raw=one(material?.dnMatching?.requests||[],'id',x.dnRequestId),match=one(dnMatches,'requestId',x.dnRequestId);
   if(x.dnRequestId==null)add('unknown','service-dn-capacity','DN服务角色还缺少对应本地工作量匹配请求，不从CN TPS推断单DN负载');
   else if(!raw||raw.instanceId!==x.instanceId||raw.scenario!==c.scenario||!set(raw.unavailableHostIds,c.unavailableHostIds)||raw.serviceRole!==x.role)add('error','service-dn-binding','DN匹配请求与服务实例/角色/失败集合不一致');
   else if(!match)add('unknown','service-dn-capacity','DN本地SQL/分片键/数据/热点/SLO/平台匹配未齐备，不使用局部吞吐');
   else {capacityStatus='DN单组声明匹配，路由复合负载/联合瓶颈未验证';localTarget=match.target;localSafeRate=match.safeRate;localUnit=match.unit;}
  }
  const local=issues.slice(start);if(local.length){localSafeRate=null;capacityStatus='服务角色/证据或DN匹配未齐，不提供关联能力';}services.push({type:x.type,group:x.group,instanceId:token(x.instanceId)?x.instanceId:null,role:text(x.role)?x.role:null,status:local.some(i=>i.severity==='error')?'不适用':local.length?'未评估':'声明服务角色已列示，未认证',capacityStatus,localTarget,localSafeRate,localUnit,detail:local.map(i=>i.message).join('；')||'仅声明角色/引用，未认证选主、仲裁、事务状态、复制/网络及RPO/RTO',canRecover:false});
 }
 if(issues.some(x=>x.severity==='error')){for(const x of recoveryRows){x.modelPassed=false;x.serviceRate=null;x.spareRate=null;x.drainSeconds=null;x.status='未评估（材料阻断）';withdrawObservation(x.observation,'材料阻断');}for(const x of services){x.localSafeRate=null;x.status='未评估（材料阻断）';withdrawObservation(x.observation,'材料阻断');}}
 return {issues,recoveryRows,services,backlogModelStatus:online.length&&recoveryRows.length===online.length&&recoveryRows.every(x=>x.modelPassed)?'流体必要条件满足，追赶实测未验证':online.length?'未评估/必要条件不足':'不适用',dependencyServiceStatus:services.length===groups.length&&services.length&&services.every(x=>x.status==='声明服务角色已列示，未认证')?'声明角色已列示，联合容量未验证':'未评估',canRecover:false};
}
const api={exact,number,checkedIntervalSum,scaleRate,atLeast,fluid,observe,observationTemplate,withdrawObservation,templateCases,auditCase};root.GoldenDBCnRecoveryAudit=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
