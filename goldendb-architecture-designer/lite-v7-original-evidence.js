/* Offline comparison of evidence bytes to the checksum index for a Lite V7 assessment. */
(function(root){
'use strict';
const planner=root.GoldenDBLiteV7Planner||(typeof module==='object'&&module.exports?require('./lite-v7-planner.js'):null);
const files=root.GoldenDBDrspEvidenceFiles||(typeof module==='object'&&module.exports?require('./drsp-evidence-files.js'):null);
const strict=root.GoldenDBStrictJsonSource||(typeof module==='object'&&module.exports?require('./strict-json-source.js'):null);
const BYTE_INDEX='goldendb-lite-v7-original-index-v2';
const SCHEMA='goldendb-lite-v7-original-index-v1',REPORT='goldendb-lite-v7-original-check-v1';
const limits={...files.LIMITS,indexBytes:planner.LIMIT};
const text=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const record=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
const indexKeys=['schema','assessmentSha256','checksumSource','records'];
const rowKeys=['id','scope','reference','sha256'];

// Preserve JSON number semantics before comparing measured rates, counts or thresholds.
function readAssessment(bytes){
  if(bytes.byteLength>planner.LIMIT)throw Error('资料超过 256 KiB 工具保护。');
  function convert(v){
    if(strict.isNumber(v)){
      const n=Number(v.raw);
      if(!Number.isFinite(n)||strict.decimal(v.raw)!==strict.decimal(String(n))||
         Number.isInteger(n)&&!Number.isSafeInteger(n)){
        throw Error('PoC 数值 '+v.raw+' 无法原样用于测算。请核对测量精度与原始记录。');
      }
      return n;
    }
    if(Array.isArray(v))return v.map(convert);
    if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,value])=>[k,convert(value)]));
    return v;
  }
  return convert(strict.parse(bytes).data);
}

async function template(project,evidence,assessmentBytes=null){
  if(!planner.assess(project,evidence).candidate)return null;
  const records=[];
  const add=(id,scope,reference)=>records.push({id,scope,reference,sha256:null});
  add('build-support','厂商构建与部署支持',evidence.supportRef);
  add('replication-config','复制确认配置',evidence.execution.replicationConfigRef);
  for(const [i,t] of evidence.instances.entries()){
    const prefix='instance-'+(i+1);
    add(prefix+'-poc',t.name+' 正常与故障 PoC',t.pocRef);
    for(const row of t.failures)add(prefix+'-write-'+row.id,t.name+' 写入恢复 '+row.id,row.writeRecovery.sourceRef);
    add(prefix+'-restore',t.name+' 备份恢复演练',t.restore.sourceRef);
    add(prefix+'-backup',t.name+' 备份目录',t.restore.backupId);
    add(prefix+'-restore-target',t.name+' 隔离恢复目标记录',t.restore.restoreTargetRef);
    if(t.restore.method==='pitr')add(prefix+'-archive',t.name+' PITR 归档覆盖证明',t.restore.archiveRef);
  }
  if(evidence.binding.purpose==='replacement'){
    for(const phase of ['before','after']){
      const row=evidence.rollback[phase];
      const label=phase==='before'?'首次目标写入或副作用前':'首次目标写入或副作用后';
      add('rollback-'+phase,label+'演练',row.sourceRef);
      add('rollback-'+phase+'-approval',label+'批准窗口',row.window.approvalRef);
    }
  }
  const assessmentSha256=await files.linkageHash(evidence);
  const index={schema:SCHEMA,assessmentSha256,checksumSource:null,records};
  if(assessmentBytes!==null){
    if(await files.linkageHash(readAssessment(assessmentBytes))!==assessmentSha256)return null;
    index.schema=BYTE_INDEX;
    index.assessmentFileSha256=await files.hashBytes(assessmentBytes);
  }
  return index;
}
async function audit(project,evidence,index,selected=[],assessmentBytes=null){
  const out={schema:REPORT,status:'待核验原件',assessmentSha256:null,indexSha256:null,checksumSource:null,rows:[],
    matchedCount:0,expectedCount:0,extraFileCount:0,allMatched:false,authenticated:false,canDeploy:false,issues:[]};
  const refuse=msg=>{out.status='原件核对未通过';out.issues.push(msg);return out;};
  const bindsFile=index?.schema===BYTE_INDEX;
  if(bindsFile&&assessmentBytes===null)return refuse('此索引需与已导入的 PoC 原文件核对。');
  let expected;
  try{expected=await template(project,evidence,bindsFile?assessmentBytes:null);}
  catch{return refuse('当前浏览器无法实算 SHA-256。请使用支持本地 Web Crypto 的浏览器。');}
  if(!expected)return refuse('先通过当前 Lite V7 的配置及 PoC 声明检查。');
  out.assessmentSha256=expected.assessmentSha256;
  out.expectedCount=expected.records.length;
  if(!record(index,bindsFile?[...indexKeys,'assessmentFileSha256']:indexKeys)||index.schema!==expected.schema||!Array.isArray(index.records)||index.records.length!==out.expectedCount){
    return refuse('请选择当前生成并补齐的原件索引，索引须覆盖全部记录。');
  }
  if(index.assessmentSha256!==expected.assessmentSha256){
    return refuse('原件索引绑定另一份 PoC。当前方案或观测已变化，请重新下载索引并核对来源。');
  }
  if(bindsFile&&index.assessmentFileSha256!==expected.assessmentFileSha256){
    return refuse('PoC 文件字节与此索引不一致。请选回登记的原文件，或为新文件重新登记索引。');
  }
  out.assessmentFileSha256=bindsFile?expected.assessmentFileSha256:null;
  if(!text(index.checksumSource,240))return refuse('请填写与项目原件对应的校验清单出处。');
  const expectedRows=new Map(expected.records.map(row=>[row.id,row]));
  const hashes=new Map();
  for(const row of index.records){
    if(!record(row,rowKeys)||!expectedRows.has(row.id)||hashes.has(row.id))return refuse('原件索引含未知或重复记录 ID。');
    const item=expectedRows.get(row.id);
    if(item.scope!==row.scope||item.reference!==row.reference)return refuse('索引的范围或引用发生改变，请重新下载当前索引。');
    if(!digest(row.sha256))return refuse(row.scope+'：填写 64 位小写 SHA-256。');
    hashes.set(row.id,row.sha256);
  }
  try{out.indexSha256=await files.linkageHash(index);}
  catch{return refuse('无法实算索引摘要。');}
  out.checksumSource=index.checksumSource;
  if(!Array.isArray(selected)||selected.length>limits.files)return refuse('一次最多核对 '+limits.files+' 个文件。');
  let size=0;
  for(const file of selected){
    if(!text(file?.name,255)||typeof file.arrayBuffer!=='function'||!Number.isSafeInteger(file.size)||file.size<1||file.size>limits.fileBytes){
      return refuse('请选择可读的原件，每个文件须为 1 字节至 2 MiB。');
    }
    size+=file.size;
  }
  if(size>limits.totalBytes)return refuse('本次选择的原件合计超过 4 MiB。请使用可追溯的日志或目录导出。');
  const declared=new Set(hashes.values()),read=new Map();
  try{
    for(const file of selected){
      const bytes=await file.arrayBuffer();
      if(bytes.byteLength!==file.size)return refuse('原文件字节数与所选文件不一致，请重新选择。');
      const sha256=await files.hashBytes(bytes);
      if(!declared.has(sha256)){out.extraFileCount++;continue;}
      if(!read.has(sha256))read.set(sha256,{name:file.name,bytes:file.size});
    }
  }catch{return refuse('所选原件无法完整读取或计算摘要，请重新选择。');}
  out.rows=expected.records.map(({id,scope,reference})=>{
    const sha256=hashes.get(id),file=read.get(sha256);
    return {id,scope,reference,sha256,matched:!!file,name:file?.name??null,bytes:file?.bytes??null};
  });
  out.matchedCount=out.rows.filter(row=>row.matched).length;
  out.allMatched=out.matchedCount===out.expectedCount;
  out.status=out.allMatched?'原件字节一致，来源与内容待独立核验':'原件待补或摘要不匹配';
  if(!bindsFile)out.status+='（旧版索引仅绑定 PoC 声明内容）';
  if(!out.allMatched)out.issues.push('补齐下列原件。文件名相同也需要字节摘要一致。');
  if(out.extraFileCount)out.issues.push('未列入索引的文件 '+out.extraFileCount+' 个，已忽略。');
  return out;
}
const api={limits,readAssessment,template,audit};
root.GoldenDBLiteV7OriginalEvidence=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
