/* Bounded initial screens with explicit units and applicability. Never production approval. */
(function(root){'use strict';
const pos=x=>typeof x==='number'&&Number.isFinite(x)&&x>0,integer=x=>Number.isSafeInteger(x)&&x>=0;
function result(issues,values={}){return {status:issues.some(x=>x.severity==='error')?'invalid':issues.length?'unknown':'conditional',issues,...values,productionApproved:false};}
function screen(input){
 const issues=[],add=(severity,code,message)=>issues.push({severity,code,message});
 if(!input||typeof input!=='object'||Array.isArray(input))return result([{severity:'error',code:'input',message:'计算输入应为对象'}]);
 const requirePositive=names=>{for(const n of names)if(!pos(input[n]))add('error',n,n+'须为正有限数');};
 let values={};
 if(input.kind==='online'||input.kind==='batch'){if(input.capacityUnit!==input.unit)add('error','capacityUnit','需求与能力单位必须完全一致，不能隐式换算业务TPS、SQL或字节');}
 if(input.kind==='dn'){if(!['TB','TiB'].includes(input.dataUnit)||input.capacityDataUnit!==input.dataUnit)add('error','dataUnit','数据需求与单片容量单位必须一致且明确为TB/TiB');if(!input.loadUnit||input.capacityLoadUnit!==input.loadUnit)add('error','loadUnit','DN需求与标定负载单位须一致');}
 if(input.kind==='online'){
  requirePositive(['target','safePerCn']);if(!integer(input.lost))add('error','lost','故障损失CN数须为非负整数');
  if(input.unit!=='db-tps'&&input.unit!=='sql-qps')add('error','unit','联机需求与能力须用相同明确数据库单位');
  if(input.distribution!=='uniform-validated')add('unknown','distribution','尚未验证CN分流及共享瓶颈，不能据单CN能力线性求数量');
  if(!issues.some(x=>x.severity==='error')){const count=Math.ceil(input.target/input.safePerCn)+input.lost;if(!Number.isSafeInteger(count))add('error','range','数量超出安全整数范围');else values={count};}
 }else if(input.kind==='batch'){
  requirePositive(['work','safePerCn','windowSeconds','efficiency']);
  if(!integer(input.lost))add('error','lost','故障损失CN数须为非负整数');
  if(!Number.isFinite(input.pauseSeconds)||input.pauseSeconds<0||!Number.isFinite(input.retryRatio)||input.retryRatio<0||input.efficiency>1)add('error','window','停顿/重试/效率范围无效');
  if(input.windowBasis!=='total'||input.windowSeconds<=input.pauseSeconds)add('error','windowBasis','须输入未扣本次停顿的总窗口，且窗口大于停顿；净窗口不能再次扣停顿');
  if(!['business-work','sql-executions','db-transactions','bytes'].includes(input.unit))add('error','unit','工作量与能力须用相同明确单位');
  if(input.efficiencyBasis!=='validated-in-range')add('unknown','efficiencyBasis','并行效率尚无适用数量/数据范围验证，初算不能证明跑批时限');
  if(!issues.some(x=>x.severity==='error')){const count=Math.ceil(input.work*(1+input.retryRatio)/(input.safePerCn*input.efficiency*(input.windowSeconds-input.pauseSeconds)))+input.lost;if(!Number.isSafeInteger(count))add('error','range','数量超出安全整数范围');else values={count};}
 }else if(input.kind==='dn'){
  requirePositive(['data','safeDataPerGroup','load','safeLoadPerGroup','dataSkew','loadSkew']);
  if(input.dataSkew<1||input.loadSkew<1)add('error','skew','倾斜倍数不得小于1');
  if(input.loadBasis!=='matching-group-workload')add('unknown','loadBasis','租户TPS不能自动分摊为DN本地负载，需匹配分片/事务模型');
  if(input.partitionModel!=='candidate-validated')add('unknown','partitionModel','候选分片键/热点分布未验证；增加分片不一定解除单键热点');
  if(!issues.some(x=>x.severity==='error')){const byData=Math.ceil(input.data*input.dataSkew/input.safeDataPerGroup),byLoad=Math.ceil(input.load*input.loadSkew/input.safeLoadPerGroup),count=Math.max(byData,byLoad);if(!Number.isSafeInteger(count))add('error','range','分片数超出安全整数范围');else values={count,byData,byLoad};}
 }else add('error','kind','未支持的计算类型');
 // Unknown applicability must not return an actionable recommendation.
 if(issues.length)values={};return result(issues,values);
}
root.GoldenDBPlanningContract={screen};if(typeof module==='object'&&module.exports)module.exports=root.GoldenDBPlanningContract;
})(globalThis);
