/* Product alternatives and local specimen evidence. This module cannot deploy or size nodes. */
(function(root){
'use strict';
const node=typeof module==='object'&&module.exports;
const strict=root.GoldenDBStrictJsonSource||(node?require('./strict-json-source.js'):null);
const hash=(root.GoldenDBDrspEvidenceFiles||(node?require('./drsp-evidence-files.js'):null)).hashBytes;
const PLAN='goldendb-storage-specialty-plan-v1',BASE='goldendb-storage-specialty-freeze-v1',EVIDENCE='goldendb-storage-specialty-evidence-v1',OBS='goldendb-storage-specialty-run-v1';
const MAX_JSON=256*1024,MAX_TOTAL=16*1024*1024,MAX_FILES=10;
const WHITE='https://www.zte.com.cn/content/dam/zte-site/res-www-zte-com-cn/goldendb/260423-%E5%86%85%E5%AE%B9%E6%9B%B4%E6%96%B0%E7%B4%A0%E6%9D%90/%E4%B8%AD%E5%85%B4%E9%80%9A%E8%AE%AFGoldenDB%E6%95%B0%E6%8D%AE%E5%BA%93V6%E6%8A%80%E6%9C%AF%E7%99%BD%E7%9A%AE%E4%B9%A6.pdf#page=18';
const EBASE='https://www.zte.com.cn/china/about/news/20260527C2.html';
const paths=Object.freeze({
 'v6-row':{label:'GoldenDB V6 行存交易',source:WHITE,flow:'应用 → 交易访问 → 行存；不能用联机 TPS 代表 AP 负载。',
  limits:'只做专项负载对照，实施评审继续走 A/B/C。',
  cases:[['tp-normal','TP 单独正常峰值','tp'],['tp-batch','TP 联机与跑批重叠','tp'],['tp-fault','TP 故障降级与恢复','tp recovery']]},
 'v6-vengine-ap':{label:'GoldenDB V6 VEngine 列存分析',source:WHITE,flow:'分析访问 → VEngine 列存；装载与查询分开验。',
  limits:'VEngine 属 GoldenDB V6 的可选能力，不是独立 EBASE；查目标构建、许可、VEngine 版本及组件尺寸。',
  cases:[['ap-normal','AP 查询窗口','ap'],['ap-ingest','查询与装载并行及追平','ap sync'],['ap-fault','AP 故障降级与恢复','ap recovery']]},
 'ebase-ap':{label:'GoldenDB EBASE V3 独立列存分析',source:EBASE,flow:'上游 → 独立采集/装载接口 → EBASE MPP → 分析访问。',
  limits:'独立分析产品单独审查版本、节点、执行和数据路径，不套 V6/DN 数量或 VEngine 组网。',
  cases:[['ap-normal','独立 AP 查询窗口','ap'],['ap-ingest','独立分析装载并发与追平','ap sync'],['ap-fault','独立 AP 故障降级与恢复','ap recovery']]},
 'v6-vengine-htap':{label:'GoldenDB V6 + VEngine 行列混合（HTAP）',source:WHITE,flow:'TP 行存 → 日志同步 → AP 列存；TP/AP 隔离及同步单独计。',
  limits:'准实时不是零延迟；必须保留 TP 单独、AP 单独、混压、同步中断及故障域演练。不默认同城、异地或跨版本支持。',
  cases:[['tp-normal','TP 单独正常峰值（混压对照）','tp'],['ap-normal','AP 单独查询（混压对照）','ap'],['mixed','同窗 TP/AP 混压','tp ap sync'],
  ['sync-fault','同步中断、积压与追平','tp ap sync'],['mixed-fault','故障域下 TP/AP 降级与恢复','tp ap sync recovery']]}
});
const industry=Object.freeze({
 bank:['银行','账务/支付逐笔核对，日切与联机重叠；主账权威写入仍需交易实施评审。','监管报表、经营统计和查询；核验非联机路径、时效和高峰。'],
 finance:['非银金融','交易/保单峰值、日终清算与去重；实时风控还要验数据可见时延。','持仓统计、精算、分析集市；留意批次回放、审计链和查询窗口。'],
 government:['政务','账务、征缴与审批高峰；核验跨部门访问、数据授权与可追溯。','共享、专题分析与报表；独立核对网区、数据权限和装载时效。'],
 carrier:['运营商','计费、账务、出账窗口叠峰；核验积压、热点和账单幂等。','详单查询及经营分析；核对高峰扫描、装载和分区倾斜。']
});
const faults=Object.freeze({host:'单宿主',rack:'机架/共享电源或链路',site:'整中心',city:'整城市'});
const fields=Object.freeze({
 tp:[['minTpCount','tpCount','TP 窗口成功事务样本（笔）','min'],['minTpTps','tpTps','TP 成功吞吐（笔/秒）','min'],['maxTpP99Ms','tpP99Ms','TP P99（毫秒）','max'],['maxTpErrorPermille','tpErrorPermille','TP 错误率（‰）','max']],
 ap:[['minApCount','apCount','AP 查询样本（次）','min'],['minApConcurrency','apConcurrency','AP 并发（会话）','min'],['maxApP95Ms','apP95Ms','AP P95（毫秒）','max'],
 ['maxApWindowSeconds','apWindowSeconds','批准查询组合完成时长（秒）','max'],['maxFreshnessSeconds','freshnessSeconds','端到端数据可见延迟（秒）','max']],
 sync:[['minIngestMbps','ingestMbps','装载/同步追平有效速率（Mbps）','min'],['maxBacklogMiB','backlogMiB','最大同步积压（MiB）','max'],['maxCatchupSeconds','catchupSeconds','恢复到批准新鲜度的追平时长（秒）','max']],
 recovery:[['maxRecoverySeconds','recoverySeconds','应用入口恢复耗时（秒）','max']]
});
const evidenceRoles=['support','license','approved-method'];
const enc=new TextEncoder(),iso=n=>new Date(n).toISOString();
const own=(o,k)=>Object.hasOwn(o,k), obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,ks)=>obj(x)&&Object.keys(x).length===ks.length&&ks.every(k=>own(x,k));
const text=(x,m=160)=>typeof x==='string'&&x===x.trim()&&x.length>0&&x.length<=m&&!/[\x00-\x1f\x7f\u2028\u2029]/.test(x);
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const fname=x=>text(x,200)&&!/[\\/:]/.test(x)&&x!=='.'&&x!=='..';
const int=(v,min=0,max=1e12)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const dt=x=>{
 if(typeof x!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(x))return NaN;
 const n=Date.parse(x);return Number.isFinite(n)&&iso(n)===x.replace(/(?<!\.\d{3})Z$/,'.000Z')?n:NaN;
};
const need=(ok,m)=>{if(!ok)throw Error(m);};
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':obj(x)?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
function read(bytes){
 need(bytes instanceof Uint8Array&&bytes.length>0&&bytes.length<=MAX_JSON,'仅接受 ≤ 256 KiB 的 UTF-8 JSON。');
 const c=x=>{
  if(strict.isNumber(x)){const n=Number(x.raw);need(Number.isSafeInteger(n)&&strict.decimal(x.raw)===strict.decimal(String(n)),'观测和阈值须为无损整数。');return n;}
  if(Array.isArray(x))return x.map(c);
  if(obj(x))return Object.fromEntries(Object.entries(x).map(([k,v])=>[k,c(v)]));return x;
 };
 return c(strict.parse(bytes,{...strict.LIMITS,bytes:MAX_JSON,nodes:12000}).data);
}
function concept(solution,sector,priority,fault){
 need(own(paths,solution)&&own(industry,sector)&&['core','peripheral'].includes(priority)&&own(faults,fault),'选择有效架构、行业、业务等级和故障域。');
 const p=paths[solution],q=industry[sector];
 const comparisons=solution==='v6-vengine-htap'?['行存 + 独立 EBASE 或其他分析集群','V6 行存 + VEngine 混合'] :
  solution==='v6-row'?['事务行存；如有重分析，将 AP 候选单独验收']:['VEngine 列存路径','独立 EBASE MPP 分析路径'];
 return {label:p.label,flow:p.flow,limits:p.limits,source:p.source,industry:q[0],scenario:priority==='core'?q[1]:q[2],
  warning:priority==='core'&&!['v6-row','v6-vengine-htap'].includes(solution)?'分析候选不可替换权威交易账务；行业核心标签不证明列存可做交易。':
    fault==='city'?'该选择只用于收集整城演练；不据此推断有异地副本、可接管或零丢失。':
    '故障范围是项目的取证需求，不是厂商拓扑承诺。',
  comparison:comparisons,tests:p.cases.map(x=>x[1]),canSize:false,canDeploy:false};
}
function measures(caseSpec){return caseSpec[2].split(' ').flatMap(k=>fields[k]);}
function template(solution,sector,priority,fault,build){
 concept(solution,sector,priority,fault);
 return {schema:PLAN,solution,sector,priority,fault,build:text(build)?build:null,projectRef:null,carrier:null,environmentSha256:null,topologyRef:null,
  bindings:Object.fromEntries(evidenceRoles.map(k=>[k,{reference:null,sha256:null}])),
  maxMixedTpRegressionPermille:solution==='v6-vengine-htap'?null:0,
  cases:paths[solution].cases.map(s=>({id:s[0],workloadRef:null,minWindowSeconds:null,targets:Object.fromEntries(measures(s).map(x=>[x[0],null]))}))};
}
function validPlan(p){
 const t=template(p?.solution,p?.sector,p?.priority,p?.fault,p?.build);
 need(exact(p,Object.keys(t))&&p.schema===PLAN&&text(p.build)&&text(p.projectRef)&&text(p.carrier)&&hex(p.environmentSha256)&&text(p.topologyRef),
  '补齐完整构建、项目编号、部署载体、实际组网参考与环境指纹。');
 need(exact(p.bindings,evidenceRoles)&&evidenceRoles.every(k=>exact(p.bindings[k],['reference','sha256'])&&text(p.bindings[k].reference)&&hex(p.bindings[k].sha256))&&
   new Set(evidenceRoles.map(k=>p.bindings[k].sha256)).size===evidenceRoles.length,'绑定厂商构建支持、许可及批准的方法三个独立原件摘要。');
 need((p.solution==='v6-vengine-htap'?int(p.maxMixedTpRegressionPermille,0,1000):p.maxMixedTpRegressionPermille===0)&&
   Array.isArray(p.cases)&&p.cases.length===t.cases.length,'批准场景或 TP 相对退化限制不完整。');
 const specs=paths[p.solution].cases;
 for(let j=0;j<specs.length;j++){
  const x=p.cases[j],spec=specs[j];
  need(exact(x,['id','workloadRef','minWindowSeconds','targets'])&&x.id===spec[0]&&text(x.workloadRef)&&int(x.minWindowSeconds,1,86400)&&
    exact(x.targets,measures(spec).map(m=>m[0]))&&measures(spec).every(m=>int(x.targets[m[0]],m[3]==='min'?1:0,m[0]==='maxTpErrorPermille'?1000:1e12)),
    '逐场景填写批准工作负载、最少测量秒数和对应阈值，不套其他产品。');
 }
 if(p.solution==='v6-vengine-htap'){
  const normal=p.cases[0], mixed=p.cases.find(s=>s.id==='mixed');
  need(normal.workloadRef===mixed.workloadRef&&normal.targets.minTpTps===mixed.targets.minTpTps,
   'TP 对照与混压须采用同一 TP 负载配置、最低 TP 吞吐目标；AP 组合在方法原件中单列。');
  need(normal.targets.maxTpP99Ms>0,'TP 基线的延迟阈值须大于 0。');
 }
 return p;
}
async function freeze(plan){
 const p=validPlan(plan);return {schema:BASE,sha256:await hash(enc.encode(canonical(p))),plan:JSON.parse(JSON.stringify(p)),canDeploy:false};
}
function evidenceTemplate(f){
 const s=paths[f.plan.solution];
 return {schema:EVIDENCE,freezeSha256:f.sha256,build:f.plan.build,solution:f.plan.solution,environmentSha256:f.plan.environmentSha256,
  references:Object.fromEntries(evidenceRoles.map(k=>[k,null])),
  cases:s.cases.map(v=>({id:v[0],runId:null,workloadRef:f.plan.cases.find(x=>x.id===v[0]).workloadRef,fault:v[2].includes('recovery')?f.plan.fault:v[0]==='sync-fault'?'sync':'none',
   start:null,end:null,validUntil:null,fileName:null,sha256:null,metrics:Object.fromEntries(measures(v).map(m=>[m[1],null]))}))};
}
function caseOriginalTemplate(f,id){
 const row=evidenceTemplate(f).cases.find(x=>x.id===id);
 need(row,'未知专项场景。');
 return {schema:OBS,freezeSha256:f.sha256,build:f.plan.build,solution:f.plan.solution,environmentSha256:f.plan.environmentSha256,
  caseId:id,runId:null,workloadRef:row.workloadRef,fault:row.fault,start:null,end:null,
  collectorReference:null,sourceRunReference:null,metrics:{...row.metrics}};
}
async function evaluate(f,e,files=[],now=new Date().toISOString()){
 const out={status:'待核验',freezeSha256:f?.sha256??null,issues:[],metrics:[],canSize:false,canDeploy:false,authenticated:false};
 const add=(kind,id,message)=>out.issues.push({kind,id,message});
 const stop=m=>{add('block','binding',m);out.status='阻断';return out;};
 const at=dt(now);
 if(!exact(f,['schema','sha256','plan','canDeploy'])||f.schema!==BASE||f.canDeploy!==false||!Number.isFinite(at))return stop('专项冻结或时钟无效。');
 let fresh;try{fresh=await freeze(f.plan);}catch(e){return stop(e.message);}
 if(fresh.sha256!==f.sha256)return stop('冻结内容与摘要不匹配。');
 const spec=paths[f.plan.solution].cases,base=evidenceTemplate(f);
 if(!exact(e,Object.keys(base))||e.schema!==EVIDENCE||['freezeSha256','build','solution','environmentSha256'].some(k=>e[k]!==base[k])||
  !exact(e.references,evidenceRoles)||!Array.isArray(e.cases)||e.cases.length!==spec.length) return stop('证据未对应本冻结、产品、环境及场景。');
 const fileMap=new Map(),uniqueNames=new Set();
 if(!Array.isArray(files)||files.length>MAX_FILES)return stop('原件超过限额。');
 let bytes=0;
 for(const file of files){
  if(!fname(file?.name)||!(file.bytes instanceof Uint8Array)||!file.bytes.length||uniqueNames.has(file.name.normalize('NFC').toLowerCase())||
     (bytes+=file.bytes.length)>MAX_TOTAL)return stop('原件名重复、字节为空或累计超过 16 MiB。');
  fileMap.set(file.name,file.bytes);uniqueNames.add(file.name.normalize('NFC').toLowerCase());
 }
 const used=new Set(),usedHashes=new Set(),runIds=new Set(),passedCases=new Map();
 async function original(id,n,digest){
  if(n===null||digest===null){add('missing',id,'缺原件及摘要。');return false;}
  if(!fname(n)||!hex(digest)||used.has(n)||usedHashes.has(digest)){add('block',id,'原件名／摘要非法或复用于独立场景。');return false;}
  used.add(n);usedHashes.add(digest);
  if(!fileMap.has(n)){add('missing',id,'未选择对应原件。');return false;}
  if(await hash(fileMap.get(n))!==digest){add('block',id,'原件实际 SHA-256 不匹配。');return false;}
  return true;
 }
 for(const key of evidenceRoles)await original(key,e.references[key],f.plan.bindings[key].sha256);
 for(let j=0;j<spec.length;j++){
  const s=spec[j],p=f.plan.cases[j],v=e.cases[j],row=base.cases[j];
  if(!exact(v,Object.keys(row))||v.id!==row.id||v.workloadRef!==row.workloadRef||v.fault!==row.fault||
     !exact(v.metrics,Object.keys(row.metrics))){add('block',s[0],'场景、故障域、批准负载或观测字段不匹配。');continue;}
  if(v.runId===null||v.start===null||v.end===null||v.validUntil===null){add('missing',s[0],'缺运行编号或 UTC 窗口。');continue;}
  const begin=dt(v.start),end=dt(v.end),expire=dt(v.validUntil);
  if(!text(v.runId)||runIds.has(v.runId)||!Number.isFinite(begin)||!Number.isFinite(end)||!Number.isFinite(expire)||end<=begin||end>at||expire<=end){
   add('block',s[0],'运行编号重复或 UTC 时序非法。');continue;
  }
  runIds.add(v.runId);
  const count=out.issues.length;
  if(expire<=at)add('missing',s[0],'演练原件有效期已过。');
  if(end-begin<p.minWindowSeconds*1000)add('missing',s[0],'有效采集窗口小于批准最少时长。');
  if(!await original(s[0],v.fileName,v.sha256))continue;
  let observed;
  try{observed=read(fileMap.get(v.fileName));}catch{add('missing',s[0],'场景原件不是支持的结构化 JSON，不能从索引代填观测。');continue;}
  const stamp=caseOriginalTemplate(f,s[0]);
  const matches=['schema','freezeSha256','build','solution','environmentSha256','caseId'].every(k=>observed?.[k]===stamp[k])&&
    ['runId','workloadRef','fault','start','end'].every(k=>observed?.[k]===v[k]);
  if(!exact(observed,Object.keys(stamp))||!matches||!text(observed.collectorReference,400)||!text(observed.sourceRunReference,400)||
     canonical(observed.metrics)!==canonical(v.metrics)){
    add('block',s[0],'原件和索引的环境、负载、运行或观测值不符。');continue;
  }
  for(const [threshold,key,label,direction] of measures(s)){
   const value=v.metrics[key],target=p.targets[threshold];
   if(value===null){add('missing',s[0],label+'缺测量值。');continue;}
   if(!int(value,0,key==='tpErrorPermille'?1000:1e12)){add('block',s[0],label+'数值或单位非法。');continue;}
   const pass=direction==='min'?value>=target:value<=target;
   out.metrics.push({caseId:s[0],caseLabel:s[1],metric:key,label,value,target,direction,pass});
   if(!pass)add('block',s[0],label+'未达到批准阈值。');
  }
  if(out.issues.length===count)passedCases.set(s[0],v.metrics);
 }
 if(f.plan.solution==='v6-vengine-htap'&&passedCases.has('tp-normal')&&passedCases.has('mixed')){
  const baseP=passedCases.get('tp-normal').tpP99Ms,mix=passedCases.get('mixed').tpP99Ms,cap=f.plan.maxMixedTpRegressionPermille;
  if(baseP===0)add('missing','mixed','零毫秒基线无法量化 TP 相对退化；请提高时延采样精度后再比较。');
  else{
   const pass=BigInt(mix)*1000n<=BigInt(baseP)*BigInt(1000+cap);
   out.metrics.push({caseId:'mixed',caseLabel:'同窗 TP/AP 混压',metric:'tpRelative',label:'混压 TP P99 相对退化（‰，小数向上取整）',value:Math.ceil((mix-baseP)*1000/baseP),target:cap,direction:'max',pass});
   if(!pass)add('block','mixed','混压 TP P99 虽可能满足绝对值，但相对独立基线的退化超过批准限额。');
  }
 }
 if([...fileMap.keys()].some(n=>!used.has(n)))add('block','files','选择了未被当前专项记录引用的原件。');
 out.status=out.issues.some(x=>x.kind==='block')?'阻断':out.issues.length?'待核验':'结构化观测符合，待专项独立复核';
 return out;
}
const api={PLAN,BASE,EVIDENCE,MAX_JSON,MAX_TOTAL,MAX_FILES,paths,industry,faults,concept,template,freeze,evidenceTemplate,caseOriginalTemplate,evaluate,read};
root.GoldenDBStorageSpecialty=api;if(node)module.exports=api;
})(globalThis);
