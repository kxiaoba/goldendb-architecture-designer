/* Version claims bound to the exact current design facts; never a vendor certification. */
(function(root){'use strict';
const SCHEMA='goldendb-version-capabilities-v1';
const RULES=Object.freeze({deployment:{label:'部署模式与规模',categories:['versionSupport']},dn:{label:'DN分片、副本与分布',categories:['versionSupport','ha']},gtm:{label:'GTM归属、副本与分布',categories:['versionSupport','ha']},management:{label:'管理组件数量与高可用',categories:['versionSupport','ha']},cn:{label:'业务CN与租户分布',categories:['versionSupport']},cohosting:{label:'实际共宿组合与密度',categories:['versionSupport']},operations:{label:'运维CN与跨租户授权',categories:['versionSupport','security']},platform:{label:'硬件与操作系统适配',categories:['versionSupport','inventory']},network:{label:'地址族与网络配置适配',categories:['versionSupport','network']}});
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x),text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=2048;
function canonical(x){if(x===null||typeof x==='string'||typeof x==='boolean')return JSON.stringify(x);if(typeof x==='number'&&Number.isFinite(x))return JSON.stringify(x);if(Array.isArray(x)){if(Object.keys(x).length!==x.length)throw Error('sparse');return '['+x.map(canonical).join(',')+']';}if(object(x))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';throw Error('invalid JSON');}
const copy=x=>JSON.parse(canonical(x));
function known(x,key){if(x===null&&key==='tenantId')return true;if(x===null||x===undefined)return false;if(typeof x==='string')return text(x);if(Array.isArray(x))return Object.keys(x).length===x.length&&x.every(known);if(object(x))return Object.keys(x).length>0&&Object.entries(x).every(([k,v])=>known(v,k));return typeof x==='boolean'||typeof x==='number'&&Number.isFinite(x);}
function requirements(context,infra,topology,connectivity,productId){return Object.entries(RULES).map(([id,r])=>({id,label:r.label,categories:r.categories,configuration:id==='deployment'?{design:context?.capabilityFacts?.deployment??null,topology:topology??null,...(productId?{productId}:{})}:id==='platform'?(Array.isArray(infra?.hosts)&&infra.hosts.length?{hosts:infra.hosts,planUnits:infra.planUnits??null}:null):id==='network'?(Array.isArray(infra?.networks)&&infra.networks.length?{networks:infra.networks,interfaces:infra.interfaces??null,acl:infra.acl??null,flows:infra.flows??null,connectivity:connectivity??null}:null):context?.capabilityFacts?.[id]??null}));}
function template(context,infra,topology,connectivity,productId){return {schema:SCHEMA,targetVersion:null,claims:requirements(context,infra,topology,connectivity,productId).map(r=>({id:r.id,configuration:copy(r.configuration),decision:'unknown',evidenceIds:[],conditions:null}))};}
// Product family and deployment template are separate from build-specific support evidence.
const PRODUCT_MAJORS = Object.freeze({'goldendb-v6':6,'goldendb-v7':7,'goldendb-lite-v7':7});
const BUILD_LIMIT = 96;
// Reviewed aliases belong to the deployment of this tool. Imported material cannot add aliases.
const BUILD_ALIASES = Object.freeze([]);

function parseBuild(raw) {
  if (raw == null) return {raw:"",status:"missing"};
  if (typeof raw !== "string" || raw.length > BUILD_LIMIT || /[\x00-\x1f\x7f]/.test(raw)) return {raw,status:"invalid"};
  const value = raw.trim();
  if (!value) return {raw,status:"missing"};
  const match = /^(?:(GoldenDB(?: +Lite)?) +)?(v)?([0-9])((?:\.[0-9]+){0,5})(?:([-+_][a-z0-9][a-z0-9._+-]*|\.[a-z][a-z0-9._+-]*))?$/i.exec(value);
  if (!match) return {raw,status:"opaque"};
  const [,prefix,versionPrefix,major,dots,suffix] = match;
  // A bare compact token with a suffix (e.g. 6-xxx) is not a dotted build.
  if (!dots && !prefix && !versionPrefix && (suffix || !["6","7"].includes(major))) return {raw,status:"opaque"};
  const minorSegments = dots ? dots.split(".").length - 1 : 0;
  const complete = minorSegments >= 2 || (minorSegments === 1 && Boolean(suffix));
  return {raw,value,status:complete?"exact":"incomplete",major:Number(major),namedProduct:prefix?(/lite$/i.test(prefix)?"lite":"full"):null,lite:/lite$/i.test(prefix ?? "")};
}

function buildConflict(build, productId) {
  if (build.lite && productId !== "goldendb-lite-v7") return "Lite 产品标识与所选产品不符。";
  if (build.major !== undefined && build.major !== PRODUCT_MAJORS[productId]) return "所选产品系列与版本主号不符。";
  if (build.namedProduct === "full" && productId === "goldendb-lite-v7") {
    return "构建中的产品名为 GoldenDB，与所选 GoldenDB Lite 不符。请核对安装包发行清单中的产品全称和构建号。";
  }
  return null;
}

function assessBuild(productId, raw, aliases = []) {
  const build = parseBuild(raw);
  if (typeof productId !== "string" || !Object.hasOwn(PRODUCT_MAJORS,productId)) return {...build,status:"unknown-product"};
  const conflict = buildConflict(build,productId);
  if (conflict) return {...build,status:"conflict",message:conflict};
  if (build.status === "exact") return {...build,targetVersion:build.value};
  if (build.status !== "opaque" || !/^[a-z0-9][a-z0-9._+-]*$/i.test(raw.trim())) return build;

  const matches = aliases.filter(entry=>entry.productId===productId && entry.alias===raw.trim());
  if (matches.length === 0) return build;
  if (matches.length !== 1) return {...build,status:"alias-conflict",message:"该版本速记存在多条登记，请核对登记表。"};
  const {targetVersion,source} = matches[0];
  const target = parseBuild(targetVersion);
  if (target.status !== "exact" || target.value !== targetVersion || buildConflict(target,productId) || !text(source)) {
    return {...build,status:"alias-conflict",message:"该版本速记的登记缺少同产品的完整构建或可追溯出处。"};
  }
  return {...build,status:"alias",targetVersion,source};
}

const PLANNING_PRODUCTS=Object.freeze({
  'v6-distributed':Object.freeze({productId:'goldendb-v6',mode:'distributed',major:6,label:'GoldenDB V6 分布式',model:true}),
  'v6-centralized':Object.freeze({productId:'goldendb-v6',mode:'centralized',major:6,label:'GoldenDB V6 集中式',model:true}),
  'v6-mixed':Object.freeze({productId:'goldendb-v6',mode:'mixed',major:6,label:'GoldenDB V6 混合部署',model:true}),
  'v7-distributed':Object.freeze({productId:'goldendb-v7',mode:'distributed',major:7,label:'GoldenDB V7 分布式',model:false}),
  'lite-v7':Object.freeze({productId:'goldendb-lite-v7',mode:'centralized',major:7,label:'GoldenDB Lite V7 集中式',model:false})
});
const PUBLIC_DEPLOYMENT_SOURCES=Object.freeze({
  v6:Object.freeze({label:"V6 白皮书 §3.2–3.3",url:"https://www.zte.com.cn/content/dam/zte-site/res-www-zte-com-cn/goldendb/260423-%E5%86%85%E5%AE%B9%E6%9B%B4%E6%96%B0%E7%B4%A0%E6%9D%90/%E4%B8%AD%E5%85%B4%E9%80%9A%E8%AE%AFGoldenDB%E6%95%B0%E6%8D%AE%E5%BA%93V6%E6%8A%80%E6%9C%AF%E7%99%BD%E7%9A%AE%E4%B9%A6.pdf"}),
  v7:Object.freeze({label:"V7 / Lite V7 产品公告",url:"https://www.zte.com.cn/china/about/news/20260527C2.html"}),
  lite:Object.freeze({label:"Lite V7 白皮书 §3.1–3.3",url:"https://www.zte.com.cn/content/dam/zte-site/res-www-zte-com-cn/goldendb/260709/%E4%B8%AD%E5%85%B4%E9%80%9A%E8%AE%AFGoldenDB%E6%95%B0%E6%8D%AE%E5%BA%93LiteV7%E6%8A%80%E6%9C%AF%E7%99%BD%E7%9A%AE%E4%B9%A6_20260629.pdf"}),
  opencloudos:Object.freeze({label:"OpenCloudOS 商业软件适配清单",url:"https://docs.opencloudos.org/en/adaptation/adaptation_sw/"}),
  tencentos:Object.freeze({label:"TencentOS 商业软件兼容清单",url:"https://cloud.tencent.com/document/product/1397/81055"}),
  drsp:Object.freeze({label:"V6 白皮书 DRSP 说明",url:"https://www.zte.com.cn/content/dam/zte-site/res-www-zte-com-cn/goldendb/260403%E5%86%85%E5%AE%B9%E6%9B%B4%E6%96%B0%E7%B4%A0%E6%9D%90/%E4%B8%AD%E5%85%B4%E9%80%9A%E8%AE%AFGoldenDB%E6%95%B0%E6%8D%AE%E5%BA%93V6%E6%8A%80%E6%9C%AF%E7%99%BD%E7%9A%AE%E4%B9%A6.pdf"})
});
const PRODUCT_ARCHITECTURE=Object.freeze({
  "v6-distributed":"V6 典型多分片租户使用 CN、DN 与 GTM。",
  "v6-centralized":"V6 集中式保留 CN 和单分片 DN，租户事务主路径无 GTM。",
  "v6-mixed":"V6 混合形态允许单分片与多分片租户共存；按租户核对 GTM。",
  "v7-distributed":"完整 V7 的公开产品定位为分布式；具体组件、部署约束与构建支持待查。",
  "lite-v7":"Lite V7 使用存储节点，驱动可直连 DN，无 CN/GTM；白皮书描述独立存储实例和带管理面的多租户部署。"
});
const TOPOLOGY_MATRIX=Object.freeze({
  local1az:Object.freeze({label:"本地单机房",model:true}),
  local2az:Object.freeze({label:"同城双中心",model:true}),
  twoSiteThreeDc:Object.freeze({label:"两地三中心",model:true}),
  threeSiteFiveDc:Object.freeze({label:"三地五中心",model:true}),
  twoSiteFourDc:Object.freeze({label:"两地四中心（单集群多 AZ 候选）",model:false,
    detail:"按单集群跨四个 AZ 做概念核对。工具缺少独立四中心落位和故障模型。请补各中心副本与仲裁、复制确认策略、切换和回切条件。"}),
  twoSiteFourDcDrsp:Object.freeze({label:"两地四中心（DRSP 双集群候选）",model:false,
    detail:"概念示例为地点 A 两中心的生产集群，向地点 B 两中心的独立灾备集群复制。请核对两侧构建组合、DRSP 版本及复制范围、两套管理面和各自故障域、接管路由、回切与实测 RPO/RTO。"})
});

function productModelIssue(productId){
 if(typeof productId!=='string'||!Object.hasOwn(PRODUCT_MAJORS,productId))return '请选择明确的 GoldenDB 产品和部署模板。';
 if(productId==='goldendb-lite-v7')return 'Lite V7 没有 CN/GTM。请使用 GoldenDB Lite V7 集中式规划入口；当前计算页不生成 Lite 实例或服务器清单。';
 return null;
}
function resolvePlanningProduct(key,rawBuild,entry){
 const p=typeof key==="string"&&Object.hasOwn(PLANNING_PRODUCTS,key)?PLANNING_PRODUCTS[key]:null;
 if(!p)return {issue:productModelIssue(null),field:'planningProduct'};
 const modelIssue=productModelIssue(p.productId);
 const build=assessBuild(p.productId,rawBuild,BUILD_ALIASES);
 if(modelIssue||!p.model){
   const boundary=modelIssue||'完整 V7 不能套用 V6 模板。当前尚无按构建验证的完整 V7 部署模板，不生成实例或服务器清单。';
   if(build.status==="conflict")return {...p,issue:build.message+" "+boundary,field:'planningBuild'};
   return {...p,issue:boundary,field:'planningProduct'};
 }
 // Only the interactive planner can create an unbound draft.
 if(entry==="planning-draft"&&build.status==="missing")return {...p,key,targetVersion:"",issue:null};
 if(build.targetVersion) {
   return {...p,targetVersion:build.targetVersion,key,issue:null,
     ...(build.status==="alias"?{buildAlias:{raw:build.raw,source:build.source}}:{})};
 }
 const guidance = {
   missing:"请从安装包清单或现网版本页复制完整版本和补丁/构建号。",
   incomplete:"版本只标识产品系列或次版本。请补充完整版本和补丁/构建号。",
   opaque:"构建号写法未识别或速记尚未登记，输入已保留。请从安装包清单或现网版本页复制完整构建号。",
   invalid:"构建号须为 96 字符以内的单行文本，不得含控制字符。"
 };
 return {...p,issue:build.message ?? guidance[build.status],field:'planningBuild'};
}
function v6TenantGroupBounds(type){
  return type==="centralized"?{min:1,max:1}:{min:2,max:Number.MAX_SAFE_INTEGER};
}
function effectiveDeploymentShape(distributed,total){
  if(!distributed)return "centralized";
  return distributed===total?"distributed":"mixed";
}
function assessPlanningDeployment({key,rawBuild,carrier,topology,entry}) {
  const product=resolvePlanningProduct(key,rawBuild,entry);
  const mode=typeof topology==="string"&&Object.hasOwn(TOPOLOGY_MATRIX,topology)?TOPOLOGY_MATRIX[topology]:null;
  const source=product.productId==="goldendb-v6"?"v6":product.productId==="goldendb-v7"?"v7":
    product.productId==="goldendb-lite-v7"?"lite":null;
  const build=source?assessBuild(product.productId,rawBuild,BUILD_ALIASES):null;
  const sources=source?[PUBLIC_DEPLOYMENT_SOURCES[source]]:[];
  const rows=[];
  if (source) rows.push(["产品架构","公开资料（产品族）",PRODUCT_ARCHITECTURE[key]]);
  const carrierNote=carrier==="physical" ? source==="v6"||source==="lite" ? "公开白皮书描述物理机。":"当前产品的具体物理机部署支持待核对。"
    : carrier==="container" ? source==="v6" ? "V6 白皮书描述容器化；所选构建与 Operator 组合待核对。":"容器支持范围未核验。"
    : "从项目部署标准确认物理机或容器。";
  rows.push(["部署载体",carrier==="physical"?"物理机":carrier==="container"?"容器":"待确认",carrierNote]);
  if (mode) {
    const familyKnown=source==="v6"&&topology!=="twoSiteFourDcDrsp"
      || source==="lite"&&["local2az","twoSiteThreeDc"].includes(topology);
    let detail=familyKnown?"公开白皮书有该场景说明；精确构建和部署参数待核验。":"该产品与此拓扑的适用条件待核验。";
    if (topology==="twoSiteFourDcDrsp"&&source==="v6") {
      sources.push(PUBLIC_DEPLOYMENT_SOURCES.drsp);
      detail="V6 公开资料描述 DRSP 集群间复制。此两地四中心组合需项目核验。";
    }
    rows.push(["组网范围",mode.label,mode.detail?detail+mode.detail:detail]);
  }
  if (source==="lite"||source==="v7") {
    const family=source==="lite"?"GoldenDB Lite V7":"GoldenDB V7";
    rows.push(["操作系统适配","公开清单（产品族）",family+" 在 x86 平台的适配记录示例：OpenCloudOS 9、TencentOS 4。项目需核对数据库补丁、操作系统小版本、CPU 型号和部署方式。"]);
    sources.push(PUBLIC_DEPLOYMENT_SOURCES.opencloudos,PUBLIC_DEPLOYMENT_SOURCES.tencentos);
  }
  const buildStatus=build?.targetVersion?"完整构建已填写":build?.status==="conflict"?"产品与版本冲突":entry==="planning-draft"&&build?.status==="missing"?"未绑定版本 · 仅规划":"完整构建待补";
  const buildDetail=build?.targetVersion?`${build.targetVersion}。公开架构资料不等于该构建的部署支持证明；需提供绑定当前方案的证据。`
    :build?.message??"从安装包或现网版本页复制完整构建，材料逐字匹配。";
  rows.push(["构建与支持证据",buildStatus,buildDetail]);

  let issue=product.issue,field=product.field;
  if (!issue && entry==="fixed" && topology!=="local2az") {
    field="topology";
    issue="固定数量入口只支持同城双中心物理机拓扑。";
  }
  if (!issue && carrier!=="physical") {
    field="planningCarrier";
    issue=carrier==="container"
      ?"容器部署需独立核对资源配额、节点池及反亲和。当前工具只计算物理机模板，此处仅供概念核对。"
      :"部署载体待确认。请先从项目部署标准确认物理机或容器。";
  }
  if (!issue && !mode?.model) {
    field="topology";
    issue=mode?`${mode.label}仅供概念核对。请补部署资料；工具暂无此拓扑的落位模型。`
      :"部署方案待确认，请选择有效的组网拓扑。";
  }
  return {product,mode,rows,sources,issue,field,
    status:!issue?"诊断草稿":field==="planningBuild"||!source||carrier==="unknown"?"待补输入":"仅概念核对",
    canPlan:!issue,canDeploy:false};
}

function evaluate(input,context,infra,targetVersion,evidence,topology,connectivity,productId){
 const issues=[],rows=[],add=(severity,code,path,message)=>issues.push({severity,code,path,message});
 const done=()=>({status:issues.some(i=>i.severity==='error')?'阻断':issues.length?'未评估':'声明完整待核验',canDeploy:false,issues,rows});
 const fields=(x,keys,path)=>{if(!object(x)){add('error','capability-type',path,'应为对象');return false;}for(const k of Object.keys(x))if(!keys.includes(k))add('error','capability-field',path+'.'+k,'未支持字段，不能据此声明已验证');return true;};
 let expected;
 try{expected=requirements(context,infra,topology,connectivity,productId);canonical(expected);if(input!=null&&new TextEncoder().encode(canonical(input)).length>4*1024*1024){add('error','capability-size','$','能力资料超过4MiB');return done();}}catch{add('error','capability-json','$','能力资料或当前事实不是完整有限JSON');return done();}
 if(productId&&productModelIssue(productId))add('error',productId==='goldendb-lite-v7'?'capability-product-model':'capability-product','$productId',productModelIssue(productId));
 const profile=context?.capabilityFacts;
 if(!object(profile)||Object.keys(profile).some(k=>!Object.hasOwn(RULES,k)||['platform','network'].includes(k)))add('unknown','capability-context','$context','当前适配器缺少完整版本能力事实或含未支持类别');
 if(input==null){for(const r of expected){add('unknown','capability-missing',r.id,'缺少'+r.label+'的指定版本支持结论');rows.push({category:'version-capability',label:r.label,status:'未评估',detail:'待补指定版本支持范围及证据定位'});}return done();}
 if(!fields(input,['schema','targetVersion','claims'],'$'))return done();
 if(input.schema!==SCHEMA)add('error','capability-schema','$','不支持此能力资料版本');
 if(!text(input.targetVersion))add('unknown','capability-version','$.targetVersion','缺少目标版本/补丁');
 else if(text(targetVersion)&&input.targetVersion!==targetVersion)add('error','capability-version','$.targetVersion','能力资料与当前设计目标版本不符');
 if(!Array.isArray(input.claims)||input.claims.length>100){add('error','capability-list','$.claims','能力结论须为不超过100条的清单');return done();}
 if(!text(targetVersion))add('unknown','capability-version','$.targetVersion','当前设计尚未指定目标版本，无法核对适用范围');
 const claims=new Map(),evidenceMap=new Map();
 if(Array.isArray(evidence))for(const e of evidence){if(!object(e))continue;if(evidenceMap.has(e.id))add('error','capability-evidence-duplicate','evidence '+e.id,'证据ID不唯一');else evidenceMap.set(e.id,e);}
 for(const [i,c]of input.claims.entries()){
  const p='claims['+i+']';if(!fields(c,['id','configuration','decision','evidenceIds','conditions'],p))continue;
  if(!Object.hasOwn(RULES,c.id)){add('error','capability-id',p,'未知能力项；不能用自定义项替代必需项');continue;}
  if(claims.has(c.id)){add('error','capability-duplicate',p,'能力项重复，不能用通过覆盖否定结论');continue;}claims.set(c.id,c);
 }
 for(const r of expected){
  const start=issues.length,c=claims.get(r.id),p='capability '+r.id;
  if(!known(r.configuration))add('unknown','capability-facts',p,'当前设计或库存事实缺项，不能判定适用范围');
  if(!c)add('unknown','capability-missing',p,'缺少'+r.label+'的指定版本支持结论');
  else{
   if(c.configuration===undefined)add('unknown','capability-configuration-missing',p,'缺少绑定的配置事实');
   else if(canonical(c.configuration)!==canonical(r.configuration))add('error','capability-configuration',p,'支持结论绑定的数量/副本/落位/库存或网络已不匹配，请重新核验');
   if(!['unknown','supported','unsupported'].includes(c.decision))add('error','capability-decision',p,'仅接受unknown/supported/unsupported；不接受自报verified或批准');
   if(c.decision==='unknown')add('unknown','capability-unknown',p,'尚无指定版本支持结论');
   if(c.decision==='unsupported')add('error','capability-unsupported',p,'声明此配置不受目标版本支持，必须修订方案或取得适用的新证据');
   if(!text(c.conditions))add('unknown','capability-conditions',p,'缺少适用条件、限制及证据章节/页码；笼统通过不足');
   const cats=new Set();
   if(!Array.isArray(c.evidenceIds)||c.evidenceIds.length>30||c.evidenceIds.some(v=>!text(v))||new Set(c.evidenceIds).size!==c.evidenceIds.length)add('error','capability-evidence-list',p,'证据引用须为不重复且不超过30个ID的清单');
   else for(const id of c.evidenceIds){const e=evidenceMap.get(id);if(!e){add('error','capability-evidence-reference',p,'引用证据不存在：'+id);continue;}cats.add(e.category);if(text(targetVersion)&&e.targetVersion!==targetVersion)add('error','capability-evidence-version',p,'引用证据目标版本不符');if(e.result==='fail'||e.result==='unsupported')add('error','capability-negative-evidence',p,'引用证据存在失败/不支持结论');else if(e.result!=='pass')add('unknown','capability-evidence-result',p,'引用证据尚未声明通过');}
   for(const cat of r.categories)if(!cats.has(cat))add('unknown','capability-evidence-category',p,'缺少'+cat+'类别证据引用');
  }
  const local=issues.slice(start);rows.push({category:'version-capability',label:r.label,status:local.some(i=>i.severity==='error')?'阻断':local.length?'未评估':'已声明支持待核验',detail:c?.conditions??'未填写指定版本适用条件'});
 }
 return done();
}
// This is an availability policy of the designer, separate from product support.
function productionSiteIssue({ environment, mode }) {
 return environment==='production'&&mode==='local1az'
  ? '生产环境仅部署本地单机房，无法覆盖机房级故障。需要机房级保障时请改用同城双机房或更高容灾模式。仅要求本地恢复的项目，须线下核验故障范围、RPO/RTO、备份恢复演练及风险接受审批。'
  : null;
}
// Guide §2.2 supplies review thresholds, not the selection of a product template.
function adviseV6Shape({dataTb,tps,qps}) {
 const usable=value=>Number.isFinite(value)&&value>=0?value:null;
 const values=[dataTb,tps,qps].map(usable);
 const above=(value,limit)=>value!==null&&value-limit>8*Number.EPSILON*Math.max(value,limit);
 const result=values.some((value,i)=>above(value,[2,4000,40000][i]))?"优先评估分布式"
  :values.some(value=>value===null)?"补齐容量和独立联机口径后评估"
  :values.some((value,i)=>above(value,[1,2000,20000][i]))?"集中式与分布式均需评审":"可评估集中式";
 return {dataTb:values[0],tps:values[1],qps:values[2],result};
}
const api={SCHEMA,RULES,requirements,template,evaluate,PLANNING_PRODUCTS,resolvePlanningProduct,PRODUCT_MAJORS,assessBuild,assessPlanningDeployment,v6TenantGroupBounds,effectiveDeploymentShape,productionSiteIssue,adviseV6Shape};root.GoldenDBVersionCapabilities=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
