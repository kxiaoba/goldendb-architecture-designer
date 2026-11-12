/* Same-window GTM event declarations, bound to the current group. No service-capacity inference. */
(function(root){
  'use strict';
  const joint=root.GoldenDBCnJointServices||(typeof module==='object'&&module.exports?require('./cn-joint-services.js'):null);
  const SCHEMA='goldendb-gtm-window-v1';
  const LIMIT=256*1024;
  const text=v=>typeof v==='string' && v.trim()===v && v.length>0 && v.length<=240
    && !/[\x00-\x1f\x7f\ud800-\udfff\ufffe\uffff]/u.test(v);
  const token=v=>text(v) && /^[a-zA-Z0-9_.-]{1,80}$/.test(v);
  const object=(v,keys)=>v!==null && typeof v==='object' && !Array.isArray(v)
    && Object.keys(v).every(key=>keys.includes(key));
  const rate=v=>typeof v==='number' && Number.isFinite(v) && v>=0 && v<=Number.MAX_SAFE_INTEGER;
  const streamKey=s=>JSON.stringify([s.tenantId,s.workload]);
  const sum=values=>{
    const result=joint?.derive(values,values.map(()=>1));
    return result&&rate(result.value)?result.value:null;
  };
  const show=value=>Number(value.toPrecision(12));

  function template(group){
    return {schema:SCHEMA,groupId:group.id,binding:group.binding,instances:[...group.instances],unit:'gtm-op/s',basis:'planned',
      operationModelId:null,operations:[{id:null,definition:null}],
      run:{id:null,start:null,seconds:null,serviceInstanceId:null,serviceRole:null,roleSource:null,roleStable:null},
      streams:group.streams.map(s=>({...s,source:null,values:[{operationId:null,rates:null}]})),
      background:{state:'unknown',source:null,values:null},
      normalCapacity:{profileId:null,requirements:{dataValue:null,dataUnit:'TB',concurrency:null,maxP99Ms:null,
        maxErrorRatio:null,minDurationSeconds:null,source:null}},faultReview:null};
  }

  function evaluate(raw,group,options={}){
    const finish=(status,detail,rows=[],totals=null)=>({status,detail,rows,totals,canDeploy:false,capacityAssessed:false});
    if (typeof raw!=='string'||!raw.trim()) return finish('未评估','未提交 GTM 同窗账本。');
    if (raw.length>LIMIT || new TextEncoder().encode(raw).length>LIMIT) return finish('资料需修正','账本超过 256 KiB，请缩小窗口。');
    let input;
    try{input=JSON.parse(raw);}
    catch{return finish('资料需修正','JSON 无法读取，请从当前 GTM Group 模板开始填写。');}
    if (!object(input,['schema','groupId','binding','instances','unit','basis','operationModelId','operations','run','streams','background','normalCapacity','faultReview'])
      || input.schema!==SCHEMA) return finish('资料需修正','请使用当前 GTM 同窗模板。');
    if (input.groupId!==group.id || input.binding!==group.binding || !Array.isArray(input.instances)
      || input.instances.length!==group.instances.length || input.instances.some((id,i)=>id!==group.instances[i])) return finish('待重新绑定','GTM Group、绑定租户、业务场景、构建或落位已变化，请重新采集并绑定。');
    if (!group.complete) return finish('组落位未完整','当前组的唯一实例和反亲和尚未确认，暂停账本汇总。');
    if (input.unit!=='gtm-op/s' || input.basis!=='planned') {
      return finish('资料需修正','只接受目标期逻辑 GTM 操作/秒；不从 CN TPS、DN TPS、原始累计计数换算。');
    }
    if (!token(input.operationModelId) || !Array.isArray(input.operations) || input.operations.length<1 || input.operations.length>8
      || input.operations.some(op=>!object(op,['id','definition']) || !token(op.id) || !text(op.definition))
      || new Set(input.operations.map(op=>op.id)).size!==input.operations.length) {
      return finish('资料需修正','须明确操作模型 ID，列出 1–8 种互不重叠操作的 ID 和计数定义。');
    }
    const run=input.run;
    if (!object(run,['id','start','seconds','serviceInstanceId','serviceRole','roleSource','roleStable']) || !token(run.id)
      || typeof run.start!=='string' || !/^\d{4}-/.test(run.start) || !Number.isFinite(Date.parse(run.start))
      || new Date(run.start).toISOString()!==run.start || !Number.isInteger(run.seconds) || run.seconds<1 || run.seconds>86400) {
      return finish('资料需修正','填写本次运行 ID、统一 UTC 起点（含毫秒）和 1–86400 秒桶宽。');
    }
    if (run.serviceRole!=='primary' || !group.instances.includes(run.serviceInstanceId) || !text(run.roleSource) || run.roleStable!==true) {
      return finish('资料需修正','正常场景须从模板 instances 选择当前组内唯一实例，填写主服务角色、确认出处并声明窗口内角色稳定；发生主备切换应拆分窗口。');
    }
    const expected=new Set(group.streams.map(streamKey));
    if (!Array.isArray(input.streams) || input.streams.length!==expected.size
      || input.streams.some(s=>!object(s,['tenantId','workload','source','values']) || !expected.has(streamKey(s)))
      || new Set(input.streams.map(streamKey)).size!==expected.size) {
      return finish('资料需修正','逐流须恰好覆盖该组全部绑定租户的联机与跑批，不能遗漏、重复或计入其他组。');
    }
    if (input.streams.some(s=>!text(s.source))) return finish('资料待补','请为每条租户业务流填写同次采集出处，停跑也须显式申报零值。');
    const opIds=input.operations.map(op=>op.id);
    let count=null;
    const parseValues=(values,label)=>{
      if (!Array.isArray(values) || values.length!==opIds.length || new Set(values.map(v=>v?.operationId)).size!==opIds.length
        || values.some(v=>!object(v,['operationId','rates']) || !opIds.includes(v.operationId))) {
        return {issue:label+'须覆盖全部操作种类，不能遗漏或重复'};
      }
      const entries=new Map();
      for (const v of values) {
        if (count===null && Array.isArray(v.rates)) count=v.rates.length;
        if (!(count>0 && count<=288) || !Array.isArray(v.rates) || v.rates.length!==count || !v.rates.every(rate)) {
          return {issue:label+'的各操作须按同一时间桶等长填写非负操作/秒，最多 288 桶，缺测不能填零'};
        }
        entries.set(v.operationId,v.rates);
      }
      return {entries};
    };
    const streams=[];
    for (const s of input.streams) {
      const value=parseValues(s.values,s.tenantId+' / '+s.workload);
      if (value.issue) return finish('资料需修正',value.issue+'。');
      streams.push({...s,entries:value.entries});
    }
    const background=input.background;
    if (!object(background,['state','source','values']) || !['unknown','none','recorded'].includes(background.state)) {
      return finish('资料需修正','背景流须明确 unknown、none 或 recorded。');
    }
    if (background.state==='unknown' || !text(background.source)) {
      return finish('资料待补','背景 GTM 操作是否存在尚未确认，暂停汇总；不得把未知流默认为零。');
    }
    if (background.state==='none') {
      if (background.values!==null) return finish('资料需修正','声明无背景流时 values 保持 null，并记录计数范围依据。');
    } else {
      const value=parseValues(background.values,'背景流');
      if (value.issue) return finish('资料需修正',value.issue+'。');
      streams.push({tenantId:null,workload:'background',source:background.source,entries:value.entries});
    }
    const end=Date.parse(run.start)+count*run.seconds*1000;
    if (!Number.isFinite(end) || !Number.isFinite(new Date(end).getTime())) return finish('资料需修正','窗口结束时间超出表示范围。');
    const at=index=>new Date(Date.parse(run.start)+index*run.seconds*1000).toISOString();
    const peak=values=>{
      const maximum=Math.max(...values);
      return {rate:maximum,at:at(values.indexOf(maximum))};
    };
    const totals=Array.from({length:count},(_,i)=>sum(streams.flatMap(s=>opIds.map(id=>s.entries.get(id)[i]))));
    if (totals.some(value=>value===null)) return finish('资料需修正','操作合计超出安全数值范围，暂停汇总。');
    const rows=[
      ['GTM Group','正常场景声明',group.id+'；绑定租户 '+group.tenants.join('、')],
      ['服务实例','主角色待核验',run.serviceInstanceId+'；角色出处 '+run.roleSource+'；实例 '+group.instances.length+' 个，按逻辑操作计一次'],
      ['运行与窗口',run.id,run.start+' 至 '+new Date(end).toISOString()+'；每桶 '+run.seconds+' 秒'],
      ['计数模型',input.operationModelId,input.operations.map(op=>op.id+' = '+op.definition).join('；')]
    ];
    const byOperation=[];
    for (const op of input.operations) {
      const values=Array.from({length:count},(_,i)=>sum(streams.map(s=>s.entries.get(op.id)[i])));
      if (values.some(value=>value===null)) return finish('资料需修正','分操作合计超出数值范围。');
      const p=peak(values);
      byOperation.push({id:op.id,...p});
      rows.push(['操作 '+op.id,'同窗峰值',show(p.rate)+' gtm-op/s；峰值桶 '+p.at]);
    }
    for (const s of streams) {
      const values=Array.from({length:count},(_,i)=>sum(opIds.map(id=>s.entries.get(id)[i])));
      if (values.some(value=>value===null)) return finish('资料需修正','逐流合计超出数值范围。');
      const p=peak(values);
      rows.push([(s.tenantId??'系统')+' / '+s.workload,'全操作峰值',show(p.rate)+' gtm-op/s；峰值桶 '+p.at+'；来源 '+s.source]);
    }
    if (background.state==='none') rows.push(['背景流','项目声明无此流',background.source]);
    const total=peak(totals);
    rows.push(['组总操作量','同窗峰值',show(total.rate)+' gtm-op/s；峰值桶 '+total.at+'；按桶求和后取最大值']);
    const report=finish(total.rate===0?'零操作量声明待核验':'同窗账本齐备，能力未评估',
      '仅汇总目标期逻辑操作声明。主服务角色、计数定义、操作混合比例和原始证据待核验，尚未匹配 GTM 压测或故障接管能力。',
      rows,{...total,byOperation,bucketCount:count});
    if (options.includeDemand===true) report.demand=input;
    return report;
  }

  const api={template,evaluate};
  root.GoldenDBGtmWindowLedger=api;
  if (typeof module==='object'&&module.exports) module.exports=api;
})(globalThis);
