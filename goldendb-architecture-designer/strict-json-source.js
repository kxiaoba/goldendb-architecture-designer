/* Bounded, read-only JSON/JSON Pointer profile. Exact decimal tokens; never executable paths. */
(function(root){'use strict';
 const NUMBER=Symbol('original-json-number'),LIMITS={bytes:2*1024*1024,depth:64,nodes:50000,numberChars:256,pointerChars:4096};
 function problem(code,message){const e=Error(message);e.code=code;return e;}
 function parse(bytes,profile=LIMITS){
  if(bytes?.byteLength>profile.bytes)throw problem('budget','JSON原文超过'+profile.bytes/1024/1024+'MiB工具保护，非产品上限；不截断解析。');
  let s;try{s=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw problem('format','原文不是可解码的UTF-8 JSON；不猜测UTF-16或日志格式。');}
  let i=0,count=0;const ws=()=>{while(i<s.length&&/[\x20\t\r\n]/.test(s[i]))i++;},bad=()=>{throw problem('format','原文不符合本工具严格JSON格式（偏移'+i+'）；不自动修复或改写。');};
  function string(){const start=i++;while(i<s.length){const c=s[i++];if(c==='"'){let v;try{v=JSON.parse(s.slice(start,i));}catch{bad();}if(/[\uD800-\uDFFF]/u.test(v))throw problem('format','原文含未配对Unicode代理字符。');return v;}if(c==='\\')i++;else if(c.charCodeAt(0)<32)bad();}bad();}
  function value(depth){if(depth>LIMITS.depth||++count>profile.nodes)throw problem('budget','JSON超过64层或'+profile.nodes+'节点工具保护，非产品上限；不截断核对。');ws();const c=s[i];if((c==='{'||c==='[')&&depth>=LIMITS.depth)throw problem('budget','JSON容器超过64层工具保护，非产品上限。');
   if(c==='"')return string();
   if(c==='{'){i++;ws();const out=Object.create(null),keys=new Set();if(s[i]==='}'){i++;return out;}for(;;){ws();if(s[i]!=='"')bad();const key=string();if(keys.has(key))throw problem('ambiguous','JSON对象包含重复键：'+key.slice(0,100)+'；不采用最后一项覆盖前项。');keys.add(key);ws();if(s[i++]!==':')bad();out[key]=value(depth+1);ws();if(s[i]==='}'){i++;return out;}if(s[i++]!==',')bad();}}
   if(c==='['){i++;ws();const out=[];if(s[i]===']'){i++;return out;}for(;;){out.push(value(depth+1));ws();if(s[i]===']'){i++;return out;}if(s[i++]!==',')bad();}}
   for(const [token,v]of [['true',true],['false',false],['null',null]])if(s.slice(i,i+token.length)===token){i+=token.length;return v;}
   const m=/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(s.slice(i));if(!m)bad();if(m[0].length>LIMITS.numberChars)throw problem('budget','JSON数值标记超过256字符工具保护，不能舍入后比较。');i+=m[0].length;return {[NUMBER]:true,raw:m[0]};
  }
  const data=value(0);ws();if(i!==s.length)bad();return {data,nodes:count};
 }
 const isNumber=v=>!!v&&typeof v==='object'&&v[NUMBER]===true;
 function pointer(data,path){if(typeof path==='string'&&path.length>LIMITS.pointerChars)throw problem('budget','JSON路径超过4096字符工具保护，非JSON或产品限制。');if(typeof path!=='string'||path.length>LIMITS.pointerChars||path!==''&&!path.startsWith('/')||/~(?:[^01]|$)/.test(path))throw problem('pointer','位置须为RFC6901字符串路径（如/status/runId）；空串为根，不接受JSONPath或非法~转义。');let node=data;if(path==='')return node;for(const encoded of path.slice(1).split('/')){const key=encoded.replace(/~1/g,'/').replace(/~0/g,'~');if(Array.isArray(node)){if(!/^(?:0|[1-9]\d*)$/.test(key)||!Number.isSafeInteger(Number(key))||Number(key)>=node.length)throw problem('pointer','数组路径不存在或索引不是规范非负整数。');node=node[Number(key)];}else if(node&&typeof node==='object'&&!isNumber(node)&&Object.prototype.hasOwnProperty.call(node,key))node=node[key];else throw problem('pointer','原文路径不存在；不查找继承属性或猜同名字段。');}return node;}
 function decimal(raw){const m=/^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);if(!m)throw problem('number','数值标记无效。');let coefficient=(m[2]+(m[3]||'')).replace(/^0+/,'');if(!coefficient)return '0e0';let exponent=BigInt(m[4]||0)-BigInt((m[3]||'').length);const zeros=/0+$/.exec(coefficient)?.[0].length||0;if(zeros){coefficient=coefficient.slice(0,-zeros);exponent+=BigInt(zeros);}return (m[1]?'-':'')+coefficient+'e'+exponent;}
 function kind(v){return isNumber(v)?'number':v===null?'null':Array.isArray(v)?'array':typeof v;}
 function display(v,max=2048){let left=max,truncated=false;const out=[],put=s=>{if(left<=0){truncated=true;return;}if(s.length>left){out.push(s.slice(0,left));left=0;truncated=true;}else{out.push(s);left-=s.length;}};function visit(x){if(left<=0){truncated=true;return;}if(isNumber(x))put(x.raw);else if(typeof x==='string'){const short=x.slice(0,left);put(JSON.stringify(short));if(short.length<x.length)truncated=true;}else if(Array.isArray(x)){put('[');for(let i=0;i<x.length&&left>0;i++){if(i)put(',');visit(x[i]);}if(left<=0&&x.length)truncated=true;put(']');}else if(x&&typeof x==='object'){put('{');let i=0;for(const k of Object.keys(x)){if(left<=0){truncated=true;break;}if(i++)put(',');put(JSON.stringify(k));put(':');visit(x[k]);}put('}');}else put(String(x));}visit(v);return out.join('')+(truncated?' （展示截断，核对使用完整字段）':'');}

 function preview(parsed,max=200){const paths=[];let total=0;function visit(v,p){total++;if(paths.length<max)paths.push({pointer:p,type:kind(v),preview:display(v).slice(0,160)});if(v&&typeof v==='object'&&!isNumber(v))for(const k of Object.keys(v))visit(v[k],p+'/'+k.replace(/~/g,'~0').replace(/\//g,'~1'));}visit(parsed.data,'');return {paths,total,truncated:total>max};}
 const api={LIMITS,parse,pointer,decimal,isNumber,kind,display,preview};root.GoldenDBStrictJsonSource=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
