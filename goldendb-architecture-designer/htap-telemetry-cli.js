/* Usage: node htap-telemetry-cli.js (template|compile|verify) INPUT NEW_OUTPUT [OBSERVED_JSON] */
'use strict';
const fs=require('node:fs'),path=require('node:path');
const planner=require('./htap-capacity-review.js'),d1=require('./storage-specialty.js');
const t=require('./htap-telemetry.js');
const safe=s=>typeof s==='string'&&s.length>0&&s!=='.'&&s!=='..'&&!/[\\/:\x00-\x1f]/.test(s);
function dir(parent,name){
 const p=path.join(parent,name);if(!fs.lstatSync(p).isDirectory())throw Error('需要真实目录：'+name);return p;
}
function file(parent,name,max){
 if(!safe(name))throw Error('不接受目录穿越、链接或非法本地文件名。');
 const p=path.join(parent,name), st=fs.lstatSync(p);
 if(!st.isFile()||st.size<=0||st.size>max)throw Error('文件须为限额内的普通文件：'+name);
 const b=fs.readFileSync(p);if(b.length>max)throw Error('文件超过读取上限：'+name);
 return b;
}
const json=(parent,name)=>d1.read(file(parent,name,d1.MAX_JSON));
const output=(p,name,value)=>fs.writeFileSync(path.join(p,name),value,{flag:'wx',mode:0o600});
async function main(argv){
 const [cmd,source,out,expected]=argv;
 if(!['template','compile','verify'].includes(cmd)||!source||!out||argv.length!==(cmd==='verify'?4:3))
  throw Error('用法：node htap-telemetry-cli.js (template|compile|verify) INPUT NEW_OUTPUT [OBSERVED_JSON]');
 const sourceRoot=fs.realpathSync(source),dest=path.resolve(out);
 const where=path.join(fs.realpathSync(path.dirname(dest)),path.basename(dest));
 if(where===sourceRoot||where.startsWith(sourceRoot+path.sep))throw Error('输出须位于输入目录之外，不覆盖原件。');
 if(fs.existsSync(where))throw Error('输出目录已存在，不覆盖。');
 const f=json(sourceRoot,'d1-freeze.json'),c=json(sourceRoot,'capacity-freeze.json'),e=json(sourceRoot,'d1-index.json');
 const refs=[...Object.values(e.references??{}),...(e.cases??[]).map(x=>x.fileName)];
 if(refs.length>d1.MAX_FILES||!refs.every(safe))throw Error('D1 证据索引缺少安全原件名。');
 const originalsDir=dir(sourceRoot,'d1-originals');
 let left=d1.MAX_TOTAL;const originals=refs.map(name=>{
  const bytes=file(originalsDir,name,left);left-=bytes.length;return {name,bytes};
 });
 const now=new Date().toISOString();
 const fresh=await planner.freeze(f,c.plan);
 if(c.schema!==planner.FREEZE||fresh.sha256!==c.sha256||c.canDeploy!==false||Object.keys(c).length!==4)throw Error('容量候选冻结无效。');
 if(cmd==='template'){
  const status=await d1.evaluate(f,e,originals,now);
  if(status.issues.length)throw Error('D1 证据未通过或已过期，不创建可冒充正式原件的模板。');
  const base=planner.obsTemplate(f,c,e);fs.mkdirSync(where,{mode:0o700});
  for(const mode of t.MODES)output(where,mode+'.tsv',t.template(base,mode));
  return 0;
 }
 const inbound=dir(sourceRoot,'telemetry');
 if(fs.readdirSync(inbound).sort().join(',')!==t.MODES.map(x=>x+'.tsv').sort().join(','))throw Error('遥测目录恰须包含三个规定的 TSV 文件。');
 left=d1.MAX_TOTAL;
 const files=Object.fromEntries(t.MODES.map(k=>{const b=file(inbound,k+'.tsv',left);left-=b.length;return [k,b];}));
 const exp=expected?json(path.dirname(path.resolve(expected)),path.basename(expected)):undefined;
 const result=await t.compile(f,c,e,originals,files,now,exp);
 fs.mkdirSync(where,{mode:0o700});
 output(where,'resource-observation.json',JSON.stringify(result.observation,null,2)+'\n');
 output(where,'telemetry-review.json',JSON.stringify(result.report,null,2)+'\n');
 console.log(result.report.capacityReport.status+'；不构成生产批准。');
 return result.report.capacityReport.issues.length?2:0;
}
main(process.argv.slice(2)).then(code=>{process.exitCode=code;}).catch(e=>{console.error(e.message);process.exitCode=1;});
