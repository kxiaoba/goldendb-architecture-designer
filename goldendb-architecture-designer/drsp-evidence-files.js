/* Actual byte digests only. No file execution, decoding as native logs or source authentication. */
(function(root){'use strict';
 const json=root.GoldenDBDnMatching||(typeof module==='object'&&module.exports?require('./dn-capacity-matching.js'):null),subtle=root.crypto?.subtle||(typeof module==='object'&&module.exports?require('node:crypto').webcrypto.subtle:null);
 const SCHEMA='goldendb-drsp-original-files-v1',LIMITS={fileBytes:2*1024*1024,totalBytes:4*1024*1024,bundleBytes:6*1024*1024,files:200};
 const obj=v=>!!v&&typeof v==='object'&&!Array.isArray(v),text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=5000,hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v),copy=v=>JSON.parse(json.canonical(v));
 function bytes(v){if(v instanceof ArrayBuffer)return new Uint8Array(v);if(ArrayBuffer.isView(v))return new Uint8Array(v.buffer,v.byteOffset,v.byteLength);throw Error('需要原始二进制字节，不接受文本摘要或文件路径。');}
 async function hashBytes(v){if(!subtle)throw Error('当前环境没有Web Crypto，无法实算SHA-256。');const data=bytes(v).slice();return [...new Uint8Array(await subtle.digest('SHA-256',data))].map(v=>v.toString(16).padStart(2,'0')).join('');}
 const linkageHash=v=>hashBytes(new TextEncoder().encode(json.canonical(v)));
 function encode(v){const b=bytes(v),parts=[];for(let i=0;i<b.length;i+=16384)parts.push(String.fromCharCode(...b.subarray(i,i+16384)));return root.btoa(parts.join(''));}
 function decode(v){if(typeof v!=='string'||v.length>Math.ceil(LIMITS.fileBytes/3)*4||(v.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(v)))throw Error('原文件字节编码无效或超过单文件2MiB工具保护。');const s=root.atob(v);if(root.btoa(s)!==v||s.length>LIMITS.fileBytes)throw Error('原文件须使用规范Base64，不能带Data URL或截断内容。');return Uint8Array.from(s,c=>c.charCodeAt(0));}
 function empty(message='尚未选择原文件；已有证据元数据不代表原文已核对。'){return {schema:SCHEMA,status:'未评估',issues:[{severity:'unknown',code:'file-missing',path:'$',message}],rows:[],matchedCount:0,expectedCount:null,totalBytes:0,uniqueFileCount:0,allMatched:false,authenticated:false,nativeParsed:false,canDeploy:false};}
 async function audit(raw,linkage){
  const r=empty();r.issues=[];const add=(severity,code,path,message)=>r.issues.push({severity,code:'file-'+code,path,message});
  const finish=()=>{r.matchedCount=r.rows.filter(v=>v.status==='字节匹配').length;r.allMatched=!!r.expectedCount&&r.matchedCount===r.expectedCount&&!r.issues.some(i=>i.severity==='error');r.status=r.issues.some(i=>i.severity==='error')?'阻断':r.allMatched?'原文字节与记录一致；来源及原生语义未认证':'未评估';return r;};
  if(raw==null)return empty();
  let input,proof;try{const s=json.canonical(raw),p=json.canonical(linkage);if(new TextEncoder().encode(s).length>LIMITS.bundleBytes||new TextEncoder().encode(p).length>4*1024*1024)throw Error();input=JSON.parse(s);proof=JSON.parse(p);}catch{add('error','budget','$','原文包须为有限JSON且不超过6MiB，关联资料不超过4MiB；工具保护非产品上限。');return finish();}
  const fields=(v,keys,p)=>{if(!obj(v)){add('error','type',p,'须为对象。');return false;}for(const k of Object.keys(v))if(!keys.includes(k))add('error','field',p+'.'+k,'未知字段，不接受保存的通过/认证结果。');return true;};
  if(!fields(input,['schema','binding','blobs','files'],'$'))return finish();if(input.schema!==SCHEMA)add('error','schema','$','请选择本工具原文件包，而不是规划包或摘要结果。');
  if(!fields(input.binding,['algorithm','linkageSha256'],'$.binding')||input.binding.algorithm!=='SHA-256'||!hex(input.binding.linkageSha256))add('error','binding','$.binding','缺少当前关联资料的SHA-256绑定。');
  for(const key of ['files','blobs'])if(!Array.isArray(input[key])||input[key].length>LIMITS.files)add('error','budget','$.'+key,'目录须为数组且不超过200项工具保护。');
  if(!obj(proof)||proof.schema!=='goldendb-drsp-evidence-linkage-v1'||!Array.isArray(proof.evidence)||proof.evidence.length>200)add('error','linkage','$','先导入有效的当前证据关联资料；不能只凭文件名猜证据身份。');
  if(r.issues.some(i=>i.severity==='error'))return finish();
  if(!subtle){add('unknown','crypto','$','当前环境没有Web Crypto，不能核对摘要；不接受预填的verified/通过结果。');return finish();}
  let expectedBinding;try{expectedBinding=await linkageHash(proof);}catch{add('unknown','crypto','$','当前环境无法实算SHA-256，不能确认原文件绑定。');return finish();}
  if(expectedBinding!==input.binding.linkageSha256){add('error','binding','$.binding','当前证据关联资料已经改变；原文件包仍绑定旧资料，请逐项重新选择原文，不自动改绑。');return finish();}
  const expected=new Map(),blobs=new Map(),links=new Map(),used=new Set();
  for(const e of proof.evidence){if(!obj(e)||!text(e.id)||expected.has(e.id)){add('error','evidence-id','$','证据元数据ID缺失或重复。');continue;}expected.set(e.id,e);}
  r.expectedCount=expected.size;if(!expected.size)add('unknown','evidence-empty','$','当前没有证据目录。');
  for(const b of input.blobs){if(!fields(b,['sha256','base64'],'$.blobs'))continue;if(!hex(b.sha256)||blobs.has(b.sha256)){add('error','blob-id','$.blobs','字节目录摘要缺失或重复。');continue;}try{const data=decode(b.base64);r.totalBytes+=data.byteLength;if(r.totalBytes>LIMITS.totalBytes){add('error','budget','$.blobs','原始字节合计超过4MiB工具保护；不能截断原文。');return finish();}blobs.set(b.sha256,{data,actual:null});}catch(e){add('error','encoding','$.blobs',e.message);}}
  for(const f of input.files){if(!fields(f,['evidenceId','name','sha256'],'$.files'))continue;if(!text(f.evidenceId)||links.has(f.evidenceId)||!expected.has(f.evidenceId)||!text(f.name)||!hex(f.sha256)||!blobs.has(f.sha256)){add('error','file-reference','$.files','文件须唯一关联当前证据ID及存在的字节摘要；文件名仅作展示。');continue;}links.set(f.evidenceId,f);used.add(f.sha256);}
  if([...blobs.keys()].some(h=>!used.has(h)))add('error','orphan','$.blobs','存在未关联证据的原文字节，请清理后重新导入。');
  if(r.issues.some(i=>i.severity==='error'))return finish();
  try{await Promise.all([...blobs.entries()].map(async([id,b])=>{b.actual=await hashBytes(b.data);if(b.actual!==id)add('error','blob-hash','$.blobs','原文字节与字节目录摘要冲突；文件内容已改变或索引不正确。');}));}catch{add('unknown','crypto','$','当前环境无法完成原文件摘要计算，不能确认字节匹配。');return finish();}
  r.uniqueFileCount=new Set([...blobs.values()].map(b=>b.actual)).size;
  for(const [id,e]of expected){const f=links.get(id),b=f?blobs.get(f.sha256):null;let status='待补原文',advice='选择此证据对应的原文件。';if(f){if(!hex(e.sha256)){status='待补元数据摘要';advice='按原文件补录合法SHA-256，再重新核对绑定。';add('unknown','metadata-hash','$.files.'+id,'证据元数据尚无合法SHA-256。');}else if(b.actual!==f.sha256||b.actual!==e.sha256){status='摘要冲突';advice='核对证据ID、原文件及元数据来源，不要自动改写预期摘要。';add('error','mismatch','$.files.'+id,'原文件实算SHA-256与证据记录不一致。');}else{status='字节匹配';advice='继续核验来源及指定构建的原生语义。';}}r.rows.push({evidenceId:id,name:f?.name??'',bytes:b?.data.byteLength??null,expectedSha256:hex(e.sha256)?e.sha256:null,actualSha256:b?.actual??null,status,advice});}
  if(r.rows.some(v=>v.status==='待补原文'))add('unknown','incomplete','$.files','部分证据尚未提供原文；不将缺文件计为匹配。');
  add('unknown','native','$','SHA-256只证明所选字节与记录一致；签发者、来源、目录/位置含义和实际执行仍未认证。没有指定构建原生格式适配器。');return finish();
 }
 async function attach(raw,linkage,evidenceId,name,value){
  const proof=copy(linkage);if(proof.schema!=='goldendb-drsp-evidence-linkage-v1'||!Array.isArray(proof.evidence)||proof.evidence.filter(e=>e?.id===evidenceId).length!==1||!text(name))throw Error('请选择当前唯一证据ID和原文件。');const data=bytes(value).slice();if(data.byteLength>LIMITS.fileBytes)throw Error('原文件超过2MiB工具保护；不截断文件。');const hash=await linkageHash(proof);let out;
  if(raw!=null){out=copy(raw);const report=await audit(out,proof);if(report.issues.some(i=>i.severity==='error'&&!['file-mismatch','file-blob-hash'].includes(i.code)))throw Error('原文件包结构或绑定有红线；先清空原文包，再逐项重新关联。');if(out.binding.linkageSha256!==hash)throw Error('原文件包属于旧关联资料；不能自动改绑。');out=remove(out,evidenceId);}else out={schema:SCHEMA,binding:{algorithm:'SHA-256',linkageSha256:hash},blobs:[],files:[]};
  const actual=await hashBytes(data);const stored=out.blobs.find(b=>b.sha256===actual);if(stored)stored.base64=encode(data);else out.blobs.push({sha256:actual,base64:encode(data)});out.files.push({evidenceId,name,sha256:actual});const checked=await audit(out,proof);if(checked.issues.some(i=>i.severity==='error'&&!['file-mismatch','file-blob-hash'].includes(i.code)))throw Error('原文件包超出工具保护或结构有误，未保存本次选择。');return out;
 }
 function remove(raw,id){const out=copy(raw);if(!Array.isArray(out.files)||!Array.isArray(out.blobs))throw Error('原文件包目录无效；请清空后重选。');out.files=out.files.filter(f=>f?.evidenceId!==id);const used=new Set(out.files.map(f=>f.sha256));out.blobs=out.blobs.filter(b=>used.has(b?.sha256));return out;}
 const headers=['证据ID','原文件名','字节数','元数据SHA-256','实算SHA-256','字节核对','建议'];
 const tableRows=r=>(r?.rows||[]).map(v=>[v.evidenceId,v.name,v.bytes??'未提供',v.expectedSha256??'未提供',v.actualSha256??'未提供',v.status,v.advice]);
 function csv(r){const cell=v=>'"'+(/^[=+@\-\t\r\n]/.test(String(v))?"'":'')+String(v).replace(/"/g,'""')+'"';return '\ufeff'+[['不可采购草稿：原文件字节核对，未认证来源或原生语义'],headers,...tableRows(r)].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';}
 const api={SCHEMA,LIMITS,hashBytes,linkageHash,encode,decode,empty,audit,attach,remove,headers,tableRows,csv};root.GoldenDBDrspEvidenceFiles=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
