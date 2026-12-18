/* Exact-build, evidence-bound screening of an explicit HTAP candidate, never a sizing solver. */
(function(root){
'use strict';
const node=typeof module==='object'&&module.exports;
const d1=root.GoldenDBStorageSpecialty||(node?require('./storage-specialty.js'):null);
const hash=(root.GoldenDBDrspEvidenceFiles||(node?require('./drsp-evidence-files.js'):null)).hashBytes;
const PLAN='goldendb-htap-capacity-plan-v1',FREEZE='goldendb-htap-capacity-freeze-v1',
 OBS='goldendb-htap-capacity-observation-v1',REPORT='goldendb-htap-capacity-report-v1';
const MODES=Object.freeze(['mixed','sync-fault','mixed-fault']);
const METRICS=Object.freeze({
 host:Object.freeze({cpuMillicores:'CPU（millicores）',memoryMiB:'内存（MiB）',spillMiB:'临时盘占用（MiB）',dataMiB:'数据盘占用（MiB）'}),
 io:Object.freeze({occupiedMiB:'存储池合计占用（MiB）',readIops:'读 IOPS',writeIops:'写 IOPS',readMiBps:'读吞吐（MiB/s）',writeMiBps:'写吞吐（MiB/s）'}),
 link:Object.freeze({forwardMbps:'正向（Mbps）',reverseMbps:'反向（Mbps）'})
});
const assetKinds=['host','io','link'],roles=['TP','AP','SYNC'],MAX_ITEMS=64,MAX_UNITS=128;
const own=(o,k)=>Object.hasOwn(o,k),obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const exact=(o,ks)=>obj(o)&&Object.keys(o).length===ks.length&&ks.every(k=>own(o,k));
const ref=s=>typeof s==='string'&&s.length>=1&&s.length<=200&&s===s.trim()&&!/[\x00-\x1f\x7f\u2028\u2029]/.test(s);
const filename=s=>ref(s)&&s!=='.'&&s!=='..'&&!/[\\/:]/.test(s);
const id=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(s)&&!['constructor','prototype'].includes(s);
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const int=(n,min=0,max=1e12)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const requireThat=(b,s)=>{if(!b)throw Error(s);};
const enc=new TextEncoder();
const canonical=o=>Array.isArray(o)?'['+o.map(canonical).join(',')+']':obj(o)?'{'+Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+canonical(o[k])).join(',')+'}':JSON.stringify(o);
const same=(a,b)=>canonical(a)===canonical(b);
const digest=o=>hash(enc.encode(canonical(o)));
const applicable=f=>f?.plan?.solution==='v6-vengine-htap'&&['host','site'].includes(f.plan.fault);
const limits=k=>Object.fromEntries(Object.keys(METRICS[k]).map(x=>[x,{ceiling:null,reserve:null}]));
function template(f){
 requireThat(applicable(f),'D2 仅对 V6 + VEngine HTAP、单宿主或整中心的专项冻结开放。');
 return {schema:PLAN,d1Sha256:f.sha256,candidateRef:null,inventoryRef:null,
  collection:{methodSha256:null,measurementRef:null,intervalSeconds:null},
  hosts:[{id:null,site:null,limits:limits('host')}],
  io:[{id:null,assetRef:null,memberHosts:[],limits:limits('io')}],
  links:[{id:null,assetRef:null,memberHosts:[],limits:limits('link')}],
  units:roles.map(role=>({id:null,role,scopeRef:null})),lossRef:null,
  normalPlacement:{},faultPlacement:{}};
}
function inventory(p){
 const {hosts,io,links}=p;
 const maps={host:new Map(),io:new Map(),link:new Map()};
 for(const [kind,rows] of Object.entries({host:hosts,io,link:links})){
  const m=maps[kind], usedRefs=new Set();
  requireThat(Array.isArray(rows)&&rows.length>0&&rows.length<=MAX_ITEMS,'主机、I/O 资源及链路分别须有 1–64 个资产。');
  for(const a of rows){
   requireThat(exact(a,kind==='host'?['id','site','limits']:['id','assetRef','memberHosts','limits'])&&id(a.id)&&!m.has(a.id),
    '同类资产编号不合法或重复。');
   const keys=Object.keys(METRICS[kind]);
   requireThat(exact(a.limits,keys)&&keys.every(k=>{const x=a.limits[k];return exact(x,['ceiling','reserve'])&&int(x.ceiling,1)&&int(x.reserve)&&x.reserve<x.ceiling;}),
    '每项资源必须提供批准可持续上限和非负硬预留，且预留小于上限。');
   if(kind==='host')requireThat(id(a.site),'主机必须绑定唯一申报的中心编号。');
   else{
    requireThat(ref(a.assetRef)&&!usedRefs.has(a.assetRef)&&Array.isArray(a.memberHosts)&&a.memberHosts.length>0&&a.memberHosts.length<=MAX_ITEMS&&
      new Set(a.memberHosts).size===a.memberHosts.length&&a.memberHosts.every(h=>maps.host.has(h)),
     'I/O 或链路的实物引用不能重复，使用方必须逐一关联已知主机。');
    usedRefs.add(a.assetRef);
   }
   m.set(a.id,a);
  }
 }
 for(const h of maps.host.keys())for(const k of ['io','link']){
  requireThat([...maps[k].values()].some(a=>a.memberHosts.includes(h)),'每台主机至少绑定一个 I/O 资源和一个链路资源。');
 }
 return maps;
}
function extract(f,p){
 const t=template(f);
 requireThat(exact(p,Object.keys(t))&&p.schema===PLAN&&hex(p.d1Sha256)&&p.d1Sha256===f.sha256&&ref(p.candidateRef)&&ref(p.inventoryRef)&&
   exact(p.collection,['methodSha256','measurementRef','intervalSeconds'])&&hex(p.collection.methodSha256)&&
   p.collection.methodSha256===f.plan.bindings['approved-method'].sha256&&ref(p.collection.measurementRef)&&int(p.collection.intervalSeconds,1,60),
  '同一 D1 冻结、候选、资产清单及批准的测量方法（整数采样秒数 1–60）是必填项。');
 const maps=inventory(p), loss=p.lossRef;
 requireThat(id(loss),'必须填写本次批准演练的故障对象编号。');
 const failed=new Set(p.hosts.filter(h=>(f.plan.fault==='host'?h.id:h.site)===loss).map(h=>h.id));
 requireThat(failed.size>0&&failed.size<maps.host.size,'故障对象必须存在，且必须声明幸存主机。');
 requireThat(Array.isArray(p.units)&&p.units.length>=3&&p.units.length<=MAX_UNITS,'必须声明 TP、AP、同步的最小工作单元目录（最多 128 个）。');
 const unitIds=new Set();
 for(const u of p.units){
  requireThat(exact(u,['id','role','scopeRef'])&&id(u.id)&&!unitIds.has(u.id)&&roles.includes(u.role)&&ref(u.scopeRef),'工作单元编号、角色或口径无效。');
  unitIds.add(u.id);
 }
 requireThat(roles.every(role=>p.units.some(u=>u.role===role)),'TP、AP、同步均须至少有一个已声明工作单元。');
 for(const [isFault,placement] of [[false,p.normalPlacement],[true,p.faultPlacement]]){
  requireThat(exact(placement,[...unitIds])&&Object.values(placement).every(h=>maps.host.has(h)&&(!isFault||!failed.has(h))),
   '每个声明工作单元必须有且仅有一个落点；故障落点不得留在失效主机。');
 }
 requireThat(Object.values(p.normalPlacement).some(h=>failed.has(h)),'故障对象未触及任何正常落点，不可用空演练代替接管。');
 return {maps,failed};
}
async function freeze(f,p){
 requireThat(f?.canDeploy===false&&f.schema===d1.BASE,'需要原始 D1 专项冻结。');
 const fresh=await d1.freeze(f.plan);
 requireThat(f.sha256===fresh.sha256,'D1 冻结摘要不匹配。');
 extract(f,p);
 return {schema:FREEZE,sha256:await digest(p),plan:JSON.parse(JSON.stringify(p)),canDeploy:false};
}
function obsTemplate(f,c,e){
 const p=c.plan,{maps,failed}=extract(f,p);
 return {schema:OBS,d1Sha256:f.sha256,capacitySha256:c.sha256,build:f.plan.build,environmentSha256:f.plan.environmentSha256,
  rows:Object.fromEntries(MODES.map(k=>{
   const incident=k==='mixed-fault', prior=e?.cases?.find(v=>v?.id===k);
   const keys=kind=>Object.fromEntries([...maps[kind]].filter(([id,a])=>!incident||(kind==='host'?!failed.has(id):a.memberHosts.some(h=>!failed.has(h))))
     .map(([id])=>[id,Object.fromEntries(Object.keys(METRICS[kind]).map(m=>[m,null]))]));
   return [k,{runId:prior?.runId??null,d1RunSha256:prior?.sha256??null,start:prior?.start??null,end:prior?.end??null,
    lostObject:incident?p.lossRef:null,sourceRef:null,sourceFile:null,sourceSha256:null,samples:null,maxGapSeconds:null,
    placement:{...(incident?p.faultPlacement:p.normalPlacement)},host:keys('host'),io:keys('io'),link:keys('link')}];
  }))};
}
async function evaluate(f,c,e,originals,o,sources,now=new Date().toISOString()){
 const r={schema:REPORT,status:'待核验',d1Sha256:f?.sha256??null,capacitySha256:c?.sha256??null,observationSha256:null,
  projectRef:f?.plan?.projectRef??null,build:f?.plan?.build??null,candidateRef:null,inventoryRef:null,checkedAt:now,
  issues:[],resources:[],placements:[],canSize:false,canDeploy:false,authenticated:false};
 const issue=(severity,context,message)=>r.issues.push({severity,context,message});
 const finish=()=>{r.status=r.issues.some(x=>x.severity==='block')?'阻断':r.issues.length?'待核验':'声明候选符合本轮水位，待独立复核';return r;};
 if(!exact(c,['schema','sha256','plan','canDeploy'])||c.schema!==FREEZE||c.canDeploy!==false||!hex(c.sha256)){
  issue('block','freeze','容量冻结无效。');return finish();
 }
 let expected,maps;
 try{
  const fresh=await freeze(f,c.plan);requireThat(fresh.sha256===c.sha256,'容量冻结或批准预算已变化。');
  ({maps}=extract(f,c.plan));expected=obsTemplate(f,c,e);
 }catch(err){issue('block','freeze',err.message);return finish();}
 Object.assign(r,{candidateRef:c.plan.candidateRef,inventoryRef:c.plan.inventoryRef});
 const prior=await d1.evaluate(f,e,originals,now);
 if(prior.issues.length){
  for(const x of prior.issues)issue(x.kind,'D1/'+x.id,x.message);
  return finish();
 }
 if(!exact(o,Object.keys(expected))||['schema','d1Sha256','capacitySha256','build','environmentSha256'].some(k=>o[k]!==expected[k])||
    !exact(o.rows,MODES)){
  issue('block','binding','资源记录未绑定同一容量冻结、原专项、构建、环境或场景全集。');return finish();
 }
 const seen=new Set(),names=new Set(),hashes=new Set(e.cases.map(x=>x.sha256)),files=new Map(),used=new Set();
 let total=0;
 if(!Array.isArray(sources)||sources.length>MODES.length){
  issue('block','files','每个 D2 场景最多一份独立原件。');return finish();
 }
 for(const file of sources){
  if(!filename(file?.name)||names.has(file.name.normalize('NFC').toLowerCase())||!(file.bytes instanceof Uint8Array)||
     !file.bytes.length||(total+=file.bytes.length)>d1.MAX_TOTAL){
   issue('block','files','资源原件名重复或非法、字节为空，或合计超过 16 MiB。');return finish();
  }
  names.add(file.name.normalize('NFC').toLowerCase());files.set(file.name,file.bytes);
 }
 for(const mode of MODES){
  const v=o.rows[mode],t=expected.rows[mode];
  if(v===null){issue('missing',mode,'缺该场景的资源观测。');continue;}
  if(!exact(v,Object.keys(t))||['runId','d1RunSha256','start','end','lostObject','placement'].some(k=>!same(v[k],t[k]))){
   issue('block',mode,'资源观测必须对应 D1 的原运行摘要和同始终窗口，以及批准的故障对象和落位。');continue;
  }
  const duration=(Date.parse(v.end)-Date.parse(v.start))/1000, step=c.plan.collection.intervalSeconds;
  if(v.sourceRef===null||v.sourceFile===null||v.sourceSha256===null||v.samples===null||v.maxGapSeconds===null){
   issue('missing',mode,'缺采集记录引用或完整窗口覆盖信息。');continue;
  }
  if(!ref(v.sourceRef)||seen.has(v.sourceRef)||!filename(v.sourceFile)||used.has(v.sourceFile)||!hex(v.sourceSha256)||hashes.has(v.sourceSha256)||!int(v.samples,2,1e7)||!int(v.maxGapSeconds,1,86400)){
   issue('block',mode,'原始资源采集记录引用复用，或采样信息非法。');continue;
  }
  seen.add(v.sourceRef);used.add(v.sourceFile);hashes.add(v.sourceSha256);
  if(!files.has(v.sourceFile)){issue('missing',mode,'未选择该场景的资源采集原件。');continue;}
  if(await hash(files.get(v.sourceFile))!==v.sourceSha256){issue('block',mode,'资源采集原件实际摘要不匹配。');continue;}
  if(v.samples<Math.ceil(duration/step)+1||v.maxGapSeconds>step){
   issue('missing',mode,'声明采样覆盖不足；单个水位值不能替代完整同次窗口。');continue;
  }
  r.placements.push({mode,lostObject:t.lostObject,placement:t.placement,sourceRef:v.sourceRef,sourceFile:v.sourceFile,sourceSha256:v.sourceSha256});
  for(const kind of assetKinds){
   const keys=Object.keys(t[kind]), metrics=Object.keys(METRICS[kind]);
   if(!exact(v[kind],keys)){
    issue('block',mode+'/'+kind,'必须逐一覆盖候选的幸存资产；不接受总和、缺项或故障资产代替。');continue;
   }
   for(const k of keys){
    const row=v[kind][k], a=maps[kind].get(k);
    if(!exact(row,metrics)){issue('block',mode+'/'+k,'资产观测字段或单位缺失。');continue;}
    for(const m of metrics){
     const n=row[m],{ceiling,reserve}=a.limits[m], budget=ceiling-reserve, context=mode+'/'+kind+'/'+k;
     if(n===null){issue('missing',context,METRICS[kind][m]+'缺实测；不能默认零。');continue;}
     if(!int(n)){issue('block',context,METRICS[kind][m]+'必须为无损非负整数。');continue;}
     r.resources.push({mode,kind,asset:k,metric:m,label:METRICS[kind][m],observed:n,ceiling,reserve,budget,margin:budget-n,pass:n<=budget});
     if(n>budget)issue('block',context,METRICS[kind][m]+'超过扣除预留后的批准水位。');
    }
   }
  }
 }
 if([...files.keys()].some(k=>!used.has(k)))issue('missing','files','选择了未关联到当前有效场景的资源原件。');
 if(!r.issues.some(x=>x.severity==='block'))r.observationSha256=await digest(o);
 return finish();
}
const api={PLAN,FREEZE,OBS,REPORT,applicable,template,freeze,obsTemplate,evaluate,read:d1.read,MAX_JSON:d1.MAX_JSON,MAX_TOTAL:d1.MAX_TOTAL};
root.GoldenDBHtapCapacityReview=api;if(node)module.exports=api;
})(globalThis);
