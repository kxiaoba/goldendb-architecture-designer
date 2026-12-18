/* Offline HTAP normalized telemetry: recompute summary values from every synchronized sample. */
'use strict';
const {createHash}=require('node:crypto');
const planner=require('./htap-capacity-review.js');
const d1=require('./storage-specialty.js');
const SCHEMA='goldendb-htap-telemetry-tsv-v1', MODES=['mixed','sync-fault','mixed-fault'];
const own=(o,k)=>Object.hasOwn(o,k), hash=b=>createHash('sha256').update(b).digest('hex');
const need=(cond,msg)=>{if(!cond)throw Error(msg);};
const token=s=>typeof s==='string'&&s.length>0&&s.length<=200&&s===s.trim()&&!/[\x00-\x1f\x7f\u2028\u2029]/.test(s);
const amount=x=>/^(0|[1-9]\d{0,12})$/.test(x)?Number(x):NaN;
const timestamp=s=>{
 const x=typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(s)?Date.parse(s):NaN;
 return Number.isFinite(x)&&new Date(x).toISOString()===s.replace(/(?<!\.\d{3})Z$/,'.000Z')?x:NaN;
};
function columns(mode){
 const cols=[];
 for(const kind of ['host','io','link'])for(const asset of Object.keys(mode[kind]).sort())
  for(const field of Object.keys(mode[kind][asset]).sort())cols.push([kind,asset,field]);
 return cols;
}
function metadata(base,mode,ref){
 const v=base.rows[mode];
 return [SCHEMA,mode,base.capacitySha256,base.environmentSha256,v.runId,v.d1RunSha256,v.start,v.end,v.lostObject??'-',ref].join('\t');
}
const header=v=>['atUtc',...columns(v).map(f=>f.join('/'))].join('\t');
function template(base,mode){
 const v=base.rows[mode];need(v&&token(v.runId),'需要已绑定运行编号的 D1 证据索引。');
 return [metadata(base,mode,''),...Object.keys(v.placement).sort().map(k=>['placement',k,''].join('\t')),header(v),''].join('\n');
}
function readOne(base,mode,source,intervalSeconds){
 const v=base.rows[mode],cols=columns(v);
 need(source instanceof Uint8Array&&source.length>0&&source.length<=d1.MAX_TOTAL,'资源源文件为空或过大。');
 let s;try{s=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(source);}catch{throw Error('资源源文件不是 UTF-8。');}
 need(!s.startsWith('\uFEFF'),'TSV 必须是无 BOM 的 UTF-8。');
 s=s.replace(/\r\n/g,'\n');
 need(!s.includes('\r'),'不接受混入字段的回车。');
 const lines=s.split('\n');
 if(lines.at(-1)==='')lines.pop();
 const parts=lines[0].split('\t'),ref=parts[9];
 need(token(ref)&&lines[0]===metadata(base,mode,ref),'遥测元数据与 D1 运行、容量冻结、环境、窗口或具体故障对象不符。');
 const observed={},units=Object.keys(v.placement).sort();
 for(let i=0;i<units.length;i++){
  const [type,unit,host,...tail]=(lines[i+1]??'').split('\t');
  need(type==='placement'&&unit===units[i]&&host===v.placement[unit]&&!tail.length,'窗口末的实际落点与候选不符，或工作单元缺测。');
  observed[unit]=host;
 }
 need(lines[1+units.length]===header(v),'遥测列与已冻结的资产/指标不符，不能缺列、重复或用总数替代。');
 const offset=2+units.length;
 const start=timestamp(v.start),end=timestamp(v.end);
 need(Number.isFinite(start)&&Number.isFinite(end)&&end>start&&lines.length-offset>=2,'时窗非法或实际采样不足。');
 need((lines.length-offset)*(cols.length+1)<=2_000_000,'采样单元超过工具上限，未截断。');
 let prev=null,maxGap=0;
 const peaks=Array(cols.length).fill(0),peakAt=Array(cols.length).fill(null);
 for(let i=offset;i<lines.length;i++){
  const row=lines[i].split('\t'),at=timestamp(row[0]);
  need(row.length===cols.length+1&&Number.isFinite(at)&&at>=start&&at<=end&&
   (prev===null?at===start:at>prev),'样本必须逐列齐全、时间严格递增，并以同一窗口开始。');
  if(prev!==null)maxGap=Math.max(maxGap,at-prev);
  for(let j=0;j<cols.length;j++){
   const a=amount(row[j+1]);
   need(Number.isSafeInteger(a)&&a>=0&&a<=1e12,'每个采样时刻的所有指标均须是无损非负整数，不能填空或小数。');
   if(peakAt[j]===null||a>peaks[j]){peaks[j]=a;peakAt[j]=row[0];}
  }
  prev=at;
 }
 need(prev===end,'末条采样必须命中 D1 窗口结束。');
 need(maxGap<=intervalSeconds*1000,'实际采样间隔超过冻结上限。');
 const row={...v,placement:observed,sourceRef:ref,sourceFile:mode+'.tsv',sourceSha256:hash(source),
  samples:lines.length-offset,maxGapSeconds:Math.ceil(maxGap/1000)};
 const maxima=[];
 for(let j=0;j<cols.length;j++){
  const [kind,asset,metric]=cols[j];row[kind][asset][metric]=peaks[j];
  maxima.push({mode,kind,asset,metric,peak:peaks[j],atUtc:peakAt[j]});
 }
 return {row,maxima};
}
async function compile(f,c,e,d1Originals,files,now,expected){
 const base=planner.obsTemplate(f,c,e);
 need(files&&Object.keys(files).length===MODES.length&&MODES.every(k=>own(files,k)),'需要且只接受三类资源遥测。');
 need(MODES.every(k=>files[k] instanceof Uint8Array)&&MODES.reduce((sum,k)=>sum+files[k].length,0)<=d1.MAX_TOTAL,
  '三份遥测文件合计不得超过 16 MiB。');
 const fresh=await planner.freeze(f,c.plan);
 need(c.schema===planner.FREEZE&&c.sha256===fresh.sha256&&c.canDeploy===false&&Object.keys(c).length===4,'容量候选冻结无效。');
 const first=await d1.evaluate(f,e,d1Originals,now);
 need(!first.issues.length,'D1 证据未通过或已过期：'+first.issues.map(x=>x.id+' '+x.message).slice(0,4).join('；'));
 const maxima=[],sources=[];
 for(const mode of MODES){
  let x;try{x=readOne(base,mode,files[mode],c.plan.collection.intervalSeconds);}catch(e){throw Error(mode+'：'+e.message);}
  base.rows[mode]=x.row;maxima.push(...x.maxima);
  sources.push({name:x.row.sourceFile,bytes:files[mode]});
 }
 if(expected!==undefined){
  const sorted=x=>Array.isArray(x)?x.map(sorted):x!==null&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,sorted(x[k])])):x;
  need(JSON.stringify(sorted(expected))===JSON.stringify(sorted(base)),'既有观测与逐采样重算结果不符。');
 }
 const report=await planner.evaluate(f,c,e,d1Originals,base,sources,now);
 return {observation:base,report:{
  schema:'goldendb-htap-telemetry-review-v1',sourceSchema:SCHEMA,capacityReport:report,maxima,
  scope:'仅核对规范化遥测字节和提交的窗口末落点，不认证现场/计数器真实性，也不自动批准容量或上线。',
  authenticated:false,canSize:false,canDeploy:false}};
}
module.exports={MODES,SCHEMA,template,compile};
