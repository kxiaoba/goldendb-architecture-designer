/* Versioned business declarations only. No sizing, defaults, plan writes or production approval. */
(function(root){'use strict';
 const source=root.GoldenDBStrictJsonSource||(typeof module==='object'&&module.exports?require('./strict-json-source.js'):null);
 const SCHEMA='goldendb-business-intake-v1',LIMITS={bytes:512*1024,tenants:100,text:2000},own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v),basis=['current','planned','unknown'];
 const dictionary=[
 ['tenantId','稳定业务/租户ID','文本','沿用业务台账唯一ID，不用显示名称代替；本模板不自动合并同名业务。'],
 ['name','业务名称','文本','业务调研名称；同名可存在，按tenantId区分。'],
 ['shape','形态意向','centralized / distributed / unspecified','只是业务意向，不选择GoldenDB产品或推断V6/V7/Lite。'],
 ['capacity.basis','容量时点','current / planned / unknown','current是当前表量；planned是已含增长、索引和随副本日志的目标期总量。'],
 ['capacity.unit','容量单位','TB / TiB','按采集报告原单位填写；当前规划入口TB与TiB不自动互换。'],
 ['capacity.table','当前表数据','按capacity.unit','查数据库对象/空间台账，注明逻辑或物理统计口径；索引和日志分开。'],
 ['capacity.indexPercent','索引/表数据比例','%','索引容量÷表容量×100；可以超过100%，不把索引再重复加到已含索引总量。'],
 ['capacity.replicaLog','随每份副本预留日志','按capacity.unit','按项目日志保留/恢复要求估计单份空间，注明日志范围；不包括独立备份池。'],
 ['capacity.plannedTotal','目标期单份总量','按capacity.unit','目标期表+索引+随副本日志且已含增长；填写后不再按当前表量重复叠加。'],
 ['capacity.externalBackup','独立备份池容量','按capacity.unit','单独备份空间预算，不随DN副本数量乘入DN数据量。'],
 ['capacity.plannedYears','目标期年限','年','相对调研时点的计划年限，0是明确当期，null为未知；不执行增长计算。'],
 ['capacity.source','容量来源','文本','填写容量报告、统计日期、对象范围与口径；来源声明不等于核验。'],
 ['online.basis','联机负载时点','current / planned / unknown','区分当前峰值与已经含增长的目标值，不在本页再乘增长。'],
 ['online.tps','数据库事务峰值','db-tps','事务监控在同一峰段的计数增量÷秒数；注明提交/回滚范围，不能由QPS默认除以20。'],
 ['online.qps','SQL执行峰值','sql-qps','SQL执行计数增量÷秒数；与TPS独立录入，不推定每事务SQL条数。'],
 ['online.dnLocalTps','DN本地事务目标','DN-local-tps','用路由/压测与Group采集说明DN本地执行范围；不可直接把前端TPS均摊。'],
 ['online.dnLocalQps','DN本地SQL目标','DN-local-qps','记录同范围本地SQL/事务模型及峰段；保留跨片放大和热点，缺失填null。'],
 ['online.source','负载来源','文本','监控/压测报告、窗口、数据与SQL范围及日期；本页不证明同窗与适用性。'],
 ['batch.state','是否跑批','none / present / unknown','none须确认没有跑批，不能因为没有调研数据而默认none。'],
 ['batch.basis','跑批工作量时点','current / planned / unknown','是否已经包含目标期增长；仅保存原工作量，不换算联机吞吐。'],
 ['batch.transactionTotal','窗口内事务总量','db-transactions','作业计数/历史批量执行记录的事务总数，和SQL总量分列。'],
 ['batch.sqlTotal','窗口内SQL总量','sql-executions','作业SQL执行计数总量；没有测量不得按固定倍数从事务数推导。'],
 ['batch.totalWindowSeconds','完整跑批窗口','秒','从允许开始到截止的总窗口，尚未扣停顿/效率；作业依赖、重叠和标定后续专项核对。'],
 ['batch.source','跑批来源','文本','作业清单、工作量、总窗口和统计日期；独立作业/截止不同需后续拆分。'],
 ['intent.cnSpec / dnSpec','规格意图（可选）','auto / manual / unspecified；物理核 / 标称GB','手工规格填cores和memoryGB，GB沿用界面标称，不等价于GiB；本页不认证资源。'],
 ['intent.cnCount','CN数量意图（可选）','auto / manual / unspecified；每生产中心','perProductionSite是每生产中心数量，不是两侧合计；0保留并待产品模型判断。'],
 ['intent.dnGroups','分片意图（可选）','auto / manual / unspecified；Group','手工count保留；增加Group不证明热点可拆，自动模式所附数值不作为手工要求。'],
 ['intent.replicas','副本意图（可选）','manual / unspecified；份/Group','count是数据副本含主，非从副本数或选票数；不设置7的产品上限。']
 ];
 function template(){return {schema:SCHEMA,kind:'business-demand',tenants:[{tenantId:'tenant-1',name:'请填写业务名称',shape:'unspecified',capacity:{basis:'unknown',unit:'TB',table:null,indexPercent:null,replicaLog:null,plannedTotal:null,externalBackup:null,plannedYears:null,source:null},online:{basis:'unknown',tps:null,qps:null,dnLocalTps:null,dnLocalQps:null,source:null},batch:{state:'unknown'}}]};}
 function evaluate(raw){const issues=[],tenants=[];let doc=null;const add=(severity,path,message,method)=>issues.push({severity,path,message,method}),error=(p,m)=>add('error',p,m,'按字段说明修正；不会自动转换或丢弃原字段。'),missing=(p,m)=>add('unknown',p,m,dictionary.find(d=>p.endsWith('.'+d[0]))?.[3]||'按字段说明收集数据；未知请保留null或明确unknown，不以0代替。');
 const finish=()=>{const errors=issues.filter(i=>i.severity==='error').length,unknown=issues.filter(i=>i.severity==='unknown').length;return {schema:SCHEMA,status:errors?'输入错误':unknown?'待补调研资料':'调研声明字段已齐（仅预检）',errorCount:errors,unknownCount:unknown,issues,tenants,document:errors?null:doc,valid:errors===0,declarationComplete:errors===0&&unknown===0,canApply:false,canDeploy:false,productionApproved:false,limitation:'只检查业务调研字段，不修改规划，不证明产品/构建、标定、拓扑或生产适用性；不是完整规划备份。'};};
 try{const bytes=typeof raw==='string'?new TextEncoder().encode(raw):raw instanceof Uint8Array?raw:null;if(!bytes)throw Error('请选择UTF-8业务调研JSON原文');if(bytes.byteLength>LIMITS.bytes)throw Error('超过512KiB工具保护，非产品限制；不截断资料');const parsed=source.parse(bytes);function convert(v,path='$'){if(source.isNumber(v)){const n=Number(v.raw);if(!Number.isFinite(n)||source.decimal(v.raw)!==source.decimal(String(n))||Number.isInteger(n)&&!Number.isSafeInteger(n))throw Object.assign(Error('存在超范围或转换后失真的数值；不舍入后导入'),{path});return n;}if(Array.isArray(v))return v.map((x,i)=>convert(x,path+'['+i+']'));if(object(v)){const o=Object.create(null);for(const k of Object.keys(v))o[k]=convert(v[k],path+'.'+k);return o;}return v;}doc=convert(parsed.data);}catch(e){error(e.path||'$',e.message);return finish();}
 const fields=(o,allowed,path,required=[])=>{if(!object(o)){error(path,'应为对象，不能用null或数组代替');return false;}for(const k of Object.keys(o))if(!allowed.includes(k))error(path+'.'+k,'未知字段；不能把安装配置、证据或通过标记混入调研');for(const k of required)if(!own(o,k))error(path+'.'+k,'缺少结构字段');return true;};
 const enumeration=(v,allowed,p)=>{if(v==null){missing(p,'尚未声明字段口径');return;}if(!allowed.includes(v))error(p,'应为 '+allowed.join(' / '));};
 const number=(v,p,{positive=false,integer=false}={})=>{if(v==null){missing(p,'尚未提供数值，未按0处理');return;}if(typeof v!=='number'||!Number.isFinite(v)||v<0||positive&&v===0||integer&&!Number.isSafeInteger(v))error(p,positive?'须为正有限数'+(integer?'且为安全整数':''):'须为非负有限数'+(integer?'且为安全整数':''));};
 const text=(v,p,limit=LIMITS.text,nullable=true)=>{if(v==null&&nullable){missing(p,'尚未提供来源或说明');return;}if(typeof v!=='string'||!v.trim()||v.length>limit){error(p,'须为非空文本且不超过'+limit+'字符');return;}};
 if(!fields(doc,['schema','kind','project','tenants'],'$',['schema','kind','tenants']))return finish();if(doc.schema!==SCHEMA||doc.kind!=='business-demand')error('$','不是受支持的v1业务调研文件；规划包/现网证据不可用此入口导入');
 if(own(doc,'project')&&fields(doc.project,['id','name'],'$.project'))for(const k of Object.keys(doc.project))text(doc.project[k],'$.project.'+k,200);
 if(!Array.isArray(doc.tenants)||doc.tenants.length<1||doc.tenants.length>LIMITS.tenants){error('$.tenants','须有1–100个业务租户（工具规模保护，非GoldenDB产品限制）');return finish();}
 const ids=new Set();
 for(let i=0;i<doc.tenants.length;i++){const t=doc.tenants[i],p='$.tenants['+i+']';if(!fields(t,['tenantId','name','shape','capacity','online','batch','intent'],p,['tenantId','name','capacity','online','batch']))continue;text(t.tenantId,p+'.tenantId',120,false);text(t.name,p+'.name',200,false);if(typeof t.tenantId==='string'){if(t.tenantId.trim()!==t.tenantId)error(p+'.tenantId','ID首尾空白会产生歧义，请明确修正，不自动裁切');if(ids.has(t.tenantId))error(p+'.tenantId','业务/租户ID重复，名称相同可以，但ID必须独立');ids.add(t.tenantId);}enumeration(t.shape,['centralized','distributed','unspecified'],p+'.shape');if(t.shape==='unspecified')missing(p+'.shape','形态意向未确定；不会默认分布式或推断产品');
  const c=t.capacity;if(fields(c,['basis','unit','table','indexPercent','replicaLog','plannedTotal','externalBackup','plannedYears','source'],p+'.capacity')){
   enumeration(c.basis,basis,p+'.capacity.basis');enumeration(c.unit,['TB','TiB'],p+'.capacity.unit');if(c.basis==='unknown')missing(p+'.capacity.basis','容量时点未知，不能套用增长');if(c.unit==='TiB')missing(p+'.capacity.unit','TiB原单位已保留；当前TB计算入口尚未适配，不能直接应用');
   for(const k of ['table','indexPercent','replicaLog','plannedTotal','externalBackup','plannedYears'])if(own(c,k)&&c[k]!=null)number(c[k],p+'.capacity.'+k,{integer:k==='plannedYears'});
   if(c.basis==='current'){for(const k of ['table','indexPercent','replicaLog'])if(c[k]==null)missing(p+'.capacity.'+k,'当前表量、索引比例和随副本日志须分别声明');if(c.plannedTotal!=null)error(p+'.capacity.plannedTotal','当前量与目标总量同时填写，不能猜测采用哪个口径');}
   if(c.basis==='planned'){if(c.plannedTotal==null)missing(p+'.capacity.plannedTotal','目标期总量待补，须已含增长、索引和随副本日志');for(const k of ['table','indexPercent','replicaLog'])if(c[k]!=null)error(p+'.capacity.'+k,'目标总量模式不得再叠加当前表、索引或日志；请只保留采用的口径');if(c.plannedYears==null)missing(p+'.capacity.plannedYears','目标期年限尚未声明');}
   if(c.externalBackup==null)missing(p+'.capacity.externalBackup','独立备份池未声明，不能按0处理');text(c.source,p+'.capacity.source');
  }
  const n=t.online;if(fields(n,['basis','tps','qps','dnLocalTps','dnLocalQps','source'],p+'.online')){enumeration(n.basis,basis,p+'.online.basis');if(n.basis==='unknown')missing(p+'.online.basis','负载时点未知，不能默认已含或未含增长');for(const k of ['tps','qps','dnLocalTps','dnLocalQps'])number(n[k],p+'.online.'+k);text(n.source,p+'.online.source');}
  const b=t.batch;if(fields(b,['state','basis','transactionTotal','sqlTotal','totalWindowSeconds','source'],p+'.batch')){enumeration(b.state,['none','present','unknown'],p+'.batch.state');if(b.state==='unknown')missing(p+'.batch.state','是否跑批未确认，不默认没有');if(b.basis!=null)enumeration(b.basis,basis,p+'.batch.basis');for(const k of ['transactionTotal','sqlTotal','totalWindowSeconds'])if(b[k]!=null)number(b[k],p+'.batch.'+k,{positive:k==='totalWindowSeconds',integer:k!=='totalWindowSeconds'});if(b.state==='none'&&['transactionTotal','sqlTotal','totalWindowSeconds'].some(k=>b[k]!=null))error(p+'.batch','声明没有跑批却带有工作量或窗口，不能静默忽略');if(b.state==='present'){if(b.basis==null||b.basis==='unknown')missing(p+'.batch.basis','跑批工作量时点待确认');for(const k of ['transactionTotal','sqlTotal','totalWindowSeconds'])if(b[k]==null)missing(p+'.batch.'+k,'总事务、SQL和完整窗口分别采集，不互相推算');text(b.source,p+'.batch.source');}else if(b.source!=null)text(b.source,p+'.batch.source');}
  if(own(t,'intent')&&fields(t.intent,['cnSpec','cnCount','dnSpec','dnGroups','replicas'],p+'.intent'))for(const [key,v]of Object.entries(t.intent)){const path=p+'.intent.'+key,spec=key.endsWith('Spec'),countKey=key==='cnCount'?'perProductionSite':'count',keys=spec?['mode','cores','memoryGB']:['mode',countKey];if(!fields(v,keys,path))continue;enumeration(v.mode,key==='replicas'?['manual','unspecified']:['auto','manual','unspecified'],path+'.mode');for(const k of keys.filter(k=>k!=='mode')){if(v[k]!=null)number(v[k],path+'.'+k,{positive:spec||key!=='cnCount',integer:k!=='memoryGB'});else if(v.mode==='manual')missing(path+'.'+k,'手工意图尚缺明确数值，不自动改为自动建议');}if(key==='cnCount'&&v.mode==='manual'&&v.perProductionSite===0)missing(path+'.perProductionSite','手工CN为0已保留，后续必须按准确产品组件模型核验；不据此取消CN');if(v.mode!=='manual'&&keys.some(k=>k!=='mode'&&v[k]!=null))missing(path,'非手工模式带有数值，原值保留但不得视为手工要求；应用前确认意图');}
  const show=v=>v==null?'待补':String(v);tenants.push({tenantId:t.tenantId??'待补',name:t.name??'待补',shape:t.shape??'待补',capacity:object(c)?(c.basis??'待补')+' / '+show(c.basis==='planned'?c.plannedTotal:c.table)+' '+(c.unit??'待补'):'待补',online:object(n)?show(n.tps)+' db-tps / '+show(n.qps)+' sql-qps':'待补',dnLocal:object(n)?show(n.dnLocalTps)+' DN-local-tps / '+show(n.dnLocalQps)+' DN-local-qps':'待补',batch:object(b)?b.state??'待补':'待补',intent:own(t,'intent')?'已保留原始意图；未应用':'未提供；不默认为自动'});
 }
 return finish();
 }
 const api={SCHEMA,LIMITS,dictionary,template,evaluate};root.GoldenDBBusinessIntake=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
