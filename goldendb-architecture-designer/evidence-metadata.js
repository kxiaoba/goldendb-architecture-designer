/* Shared read-only evidence metadata checks. References never authenticate original files. */
(function(root){'use strict';
const arr=v=>Array.isArray(v)&&Object.keys(v).length===v.length;
const text=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=5000&&!/[\x00-\x1f\x7f]/.test(v);
const unique=v=>arr(v)&&v.every(text)&&new Set(v).size===v.length;
function instant(s){if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(s))return NaN;const n=Date.parse(s);return Number.isFinite(n)&&new Date(n).toISOString()===(s.length===20?s.slice(0,-1)+'.000Z':s)?n:NaN;}
function audit(ids,material,now,categories,p){
const issues=[],design=material?.design,evidence=Array.isArray(material?.evidence)?material.evidence:[],time=instant(now);
const unknown=(path,message)=>issues.push({severity:'unknown',code:'missing',path,message}),error=(code,path,message)=>issues.push({severity:'error',code,path,message});
if(!Number.isFinite(time)){error('proof-time',p,'检查时间无效');return issues;}
function check(){
   if(ids==null||arr(ids)&&!ids.length){unknown(p,'引用当前设计所需类别的证据，不能只填“通过”。');return;}
   if(!unique(ids)||ids.length>30){error('proof-list',p,'证据须为不重复且最多30个ID。');return;}
   const cats=new Set();
   for(const id of ids){const found=evidence.filter(e=>e?.id===id);if(found.length!==1){error('proof-reference',p,'证据ID不存在或重复：'+id);continue;}const e=found[0];cats.add(e.category);
    for(const [key,dk]of [['designId','id'],['revision','revision'],['targetVersion','targetVersion'],['environmentId','environmentId']])if(e[key]!==design?.[dk])error('proof-binding',p,'证据不属于当前设计/构建/环境。');
    if(e.result==='fail'||e.result==='unsupported')error('negative-proof',p,'失败或不支持证据不能被其他声明抵消。');else if(e.result!=='pass')unknown(p,'证据尚未声明通过。');
    if(!text(e.source)||/^(?:javascript|data|vbscript):/i.test(e.source)||!text(e.sourceVersion)||!text(e.owner)||!text(e.limitations)||typeof e.sha256!=='string'||!/^[a-f0-9]{64}$/.test(e.sha256))unknown(p,'补充原始出处/版本/负责人/适用限制和SHA-256；填写后也不代表原文已认证。');
    const start=instant(e.collectedAt),end=instant(e.validUntil);if(!Number.isFinite(start)||!Number.isFinite(end)||start>time||end<=time||end<=start)error('proof-time',p,'证据时间无效、未来采集或已过期。');
   }
   for(const cat of categories)if(!cats.has(cat))unknown(p,'缺少'+cat+'类别证据引用。');

}
check();return issues;
}
const api={audit,instant};root.GoldenDBEvidenceMetadata=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
