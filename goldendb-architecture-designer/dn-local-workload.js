/* Planned local DN work. Declared mapping only; no calibration or production approval. */
(function(root){'use strict';
const SCHEMA='goldendb-dn-local-workload-v1',LIMIT=256*1024,MAX_GROUPS=5000;
const dense=x=>Array.isArray(x)&&Object.keys(x).length===x.length&&Object.keys(x).every((k,i)=>k===String(i));
const near=(a,b)=>Math.abs(a-b)<=Math.max(Number.EPSILON*16*Math.max(Math.abs(a),Math.abs(b)),Math.abs(b)*1e-9);
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x),text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=2048,finite=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
function evaluate(input,candidate){
 const issues=[],add=(severity,code,path,message)=>issues.push({severity,code,path,message});let loads=null,hotKeyFloor=null;
 const finish=()=>{let invalid=issues.some(i=>i.severity==='error'),total=null,maximum=null;
  if(!invalid&&loads){total=loads.reduce((a,b)=>a+b,0);maximum=Math.max(...loads);if(!Number.isFinite(total)){add('error','local-range','groups','本地工作量合计溢出');invalid=true;total=null;maximum=null;}}
  return {schema:SCHEMA,status:issues.some(i=>i.severity==='error')?'invalid':'unassessed',issues,loads:invalid?null:loads,totalLocalWork:invalid?null:total,maxGroupLoad:invalid?null:maximum,hotKeyFloor:invalid?null:hotKeyFloor,unit:typeof input?.unit==='string'?input.unit:null,groupCount:candidate?.groupCount??null,sqlModelId:text(input?.sqlModelId)?input.sqlModelId:null,partitionModelId:text(input?.partitionModelId)?input.partitionModelId:null,source:text(input?.source)?input.source:null,declaration:invalid?null:JSON.parse(JSON.stringify(input)),authenticated:false,appliedToSizing:false,productionApproved:false};};
 const fields=(x,keys,path)=>{if(!object(x)){add('error','local-object',path,'须为对象');return false;}for(const k of Object.keys(x))if(!keys.includes(k))add('error','local-field',path+'.'+k,'未知字段，不能填verified/approved或隐含转换系数');return true;};
 if(!fields(input,['schema','unit','basis','groupCount','businessDbTps','sqlModelId','partitionModelId','source','groups','transactions','hotKeyAssessment','hotKeys'],'$'))return finish();
 if(input.schema!==SCHEMA)add('error','local-schema','schema','本地工作量格式版本不支持');
 if(!['local-txn/s','local-sql/s','group-work/s'].includes(input.unit))add('error','local-unit','unit','须明确DN本地事务、SQL或模型定义工作单位每秒；不隐式等同租户TPS');
 if(input.basis!=='planned')add('error','local-basis','basis','只接受已含增长的目标规划期，不再乘年增长');
 if(!Number.isSafeInteger(candidate?.groupCount)||candidate.groupCount<1||candidate.groupCount>MAX_GROUPS){add('error','local-candidate','groupCount','当前候选Group数无效或超过交互预算');return finish();}
 if(input.groupCount!==candidate.groupCount)add('error','local-group-binding','groupCount','负载映射与当前候选Group数不符；修改分片后须重做映射，不能平均稀释原负载');
 if(!finite(input.businessDbTps)||input.businessDbTps<=0||!finite(candidate.businessDbTps)||candidate.businessDbTps<=0)add('error','local-business-rate','businessDbTps','缺少正的规划期数据库事务TPS；业务请求/跑批笔数不能直接代入');
 else if(!near(input.businessDbTps,candidate.businessDbTps))add('error','local-business-binding','businessDbTps','租户规划事务目标已变化，旧映射不再匹配；请复核目标时段和SQL模型');
 for(const k of ['sqlModelId','partitionModelId','source'])if(!text(input[k]))add('error','local-description',k,'须说明SQL/事务模型、分片键/映射版本及资料定位，不能只给吞吐数字');
 const vector=(values,path)=>{if(!Array.isArray(values)||values.length!==candidate.groupCount||!dense(values)||!values.every(finite)){add('error','local-vector',path,'须按G1开始填写与当前Group数相同的非负有限数字，不能缺项或留空');return false;}return true;};
 const hasGroups=Object.hasOwn(input,'groups'),hasTransactions=Object.hasOwn(input,'transactions');
 if(hasGroups===hasTransactions)add('error','local-mode','$','groups与transactions必须且只能提供一种；不能混合双计');
 else if(hasGroups){if(vector(input.groups,'groups'))loads=input.groups.slice();}
 else if(!Array.isArray(input.transactions)||!input.transactions.length||input.transactions.length>100||!dense(input.transactions))add('error','local-transactions','transactions','须为1至100类事务的完整清单');
 else{
  loads=Array(candidate.groupCount).fill(0);let total=0;const ids=new Set();
  input.transactions.forEach((t,index)=>{const p='transactions['+index+']';if(!fields(t,['id','dbTps','workPerTxn'],p))return;
   if(!text(t.id)||ids.has(t.id))add('error','local-transaction-id',p,'事务类别ID无效或重复');ids.add(t.id);
   if(!finite(t.dbTps))add('error','local-transaction-rate',p,'类别数据库事务TPS须为非负有限数');
   if(!vector(t.workPerTxn,p+'.workPerTxn')||!finite(t.dbTps))return;total+=t.dbTps;
   t.workPerTxn.forEach((coefficient,g)=>{const term=t.dbTps*coefficient;if(!Number.isFinite(term)||(t.dbTps>0&&coefficient>0&&term===0))add('error','local-range',p,'映射乘积溢出或下溢');else{loads[g]+=term;if(!Number.isFinite(loads[g]))add('error','local-range',p,'逐Group工作量累加溢出');}});
  });
  if(!Number.isFinite(total)||!finite(input.businessDbTps)||!near(total,input.businessDbTps))add('error','local-transaction-total','transactions','事务类别TPS合计须覆盖租户数据库事务目标；此约束不要求DN本地工作量合计等于租户TPS');
 }
 if(!['unknown','listed','none-declared'].includes(input.hotKeyAssessment))add('error','local-hot-assessment','hotKeyAssessment','须明确热点未评估、已列热点或声明无单键热点；声明不等于验证');
 if(!Array.isArray(input.hotKeys)||input.hotKeys.length>1000||!dense(input.hotKeys))add('error','local-hot-list','hotKeys','热点须为完整清单，最多1000项');
 else{
  if(input.hotKeyAssessment==='listed'&&!input.hotKeys.length)add('error','local-hot-missing','hotKeys','已列热点时须给出热点及所在Group');
  if(input.hotKeyAssessment!=='listed'&&input.hotKeys.length)add('error','local-hot-mode','hotKeys','热点清单与热点评估状态矛盾');
  const ids=new Set();hotKeyFloor=input.hotKeyAssessment==='listed'?0:null;
  input.hotKeys.forEach((h,index)=>{const p='hotKeys['+index+']';if(!fields(h,['id','group','rate'],p))return;
   if(!text(h.id)||ids.has(h.id))add('error','local-hot-id',p,'热点ID无效或重复');ids.add(h.id);
   if(!Number.isSafeInteger(h.group)||h.group<1||h.group>candidate.groupCount||!finite(h.rate))add('error','local-hot-rate',p,'热点Group或同单位工作量无效');
   else{if(loads&&h.rate>loads[h.group-1])add('error','local-hot-exceeds-group',p,'同一规划口径的单键工作量不能高于所在Group工作量');hotKeyFloor=Math.max(hotKeyFloor??0,h.rate);}
  });
 }
 if(loads&&loads.every(v=>v===0))add('unknown','local-zero-work','groups','本地工作量全为零，不等于DN无需容量；请核验缓存、计数范围与采集缺项');
 add('unknown','local-capacity-unassessed','$','本地负载映射为用户声明；尚无同SQL/分片键/规格、正常及故障场景的匹配能力，不用于自动规格或分片求解');
 if(input.hotKeyAssessment==='unknown')add('unknown','local-hot-unknown','hotKeys','单键热点未评估，不得据平均值承诺增加分片可消除热点');
 return finish();
}
function parse(raw,candidate){if(typeof raw!=='string'||!raw.trim())return {status:'invalid',issues:[{severity:'error',code:'local-required',path:'$',message:'请填写本地工作量JSON；不能回退旧TPS分摊'}],loads:null,authenticated:false,appliedToSizing:false,productionApproved:false};if(new TextEncoder().encode(raw).length>LIMIT)return {status:'invalid',issues:[{severity:'error',code:'local-size',path:'$',message:'本地工作量JSON超过256KiB交互预算'}],loads:null,authenticated:false,appliedToSizing:false,productionApproved:false};try{return evaluate(JSON.parse(raw),candidate);}catch{return {status:'invalid',issues:[{severity:'error',code:'local-json',path:'$',message:'本地工作量须为有效JSON，检查括号、逗号和数字'}],loads:null,authenticated:false,appliedToSizing:false,productionApproved:false};}}
function template(candidate){if(!Number.isSafeInteger(candidate?.groupCount)||candidate.groupCount<1||candidate.groupCount>MAX_GROUPS||!finite(candidate.businessDbTps)||candidate.businessDbTps<=0)throw Error('候选Group数或规划数据库TPS无效');return {schema:SCHEMA,unit:'local-txn/s',basis:'planned',groupCount:candidate.groupCount,businessDbTps:candidate.businessDbTps,sqlModelId:null,partitionModelId:null,source:null,groups:Array(candidate.groupCount).fill(null),hotKeyAssessment:'unknown',hotKeys:[]};}
function summary(r){if(!r.loads)return 'DN本地工作量无有效映射';return `DN本地工作量（规划期，用户声明）：${r.loads.map((v,i)=>'G'+(i+1)+'='+v).join('、')} ${r.unit}；合计 ${r.totalLocalWork}，最热Group ${r.maxGroupLoad}；单键下界 ${r.hotKeyFloor===null?'未评估/未列出':r.hotKeyFloor}。不要求本地合计等于租户TPS，不重复增长；增加Group须重映射，单键下界不按Group数相除。当前规格仅资源暂定，匹配性能、混跑与故障容量未评估。`;}
const api={SCHEMA,LIMIT,MAX_GROUPS,evaluate,parse,template,summary};root.GoldenDBDnLocalWorkload=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
