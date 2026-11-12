/* Declared single-instance benchmark point for physical planning. No extrapolation or approval. */
(function(root) {
  'use strict';
  const inventory = root.GoldenDBInventoryCapacity || (typeof module === 'object' && module.exports
    ? require('./inventory-capacity.js') : null);
  const SCHEMA = 'goldendb-physical-calibration-v1';
  const LIMIT = 128 * 1024;
  const MAX_RECORDS = 32;
  const HOST_KEYS = ['model','cpuModel','arch','os'];
  const validText = value => typeof value === 'string' && value.length <= 240
    && value.trim() === value && value.length > 0 && !/[\x00-\x1f\x7f\ud800-\udfff\ufffe\uffff]/u.test(value);
  const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
  const positiveInt = value => Number.isSafeInteger(value) && value > 0;
  const shape = (object,keys) => !!object && typeof object === 'object' && !Array.isArray(object)
    && Object.keys(object).every(key=>keys.includes(key));

  function template(target) {
    return {schema:SCHEMA,records:[{
      targetId:target.id,binding:target.binding,
      measurement:{
        productId:null,build:null,carrier:null,host:Object.fromEntries(HOST_KEYS.map(key=>[key,null])),
        cores:null,cpuUnit:null,memory:null,memoryUnit:null,component:target.component,scope:"single-instance",scenario:"normal",
        sqlModelId:null,dataValue:null,dataUnit:null,concurrency:null,durationSeconds:null,
        rate:{tps:null,qps:null,basis:null,factor:null},source:null
      }
    }]};
  }

  function evaluate(raw, targets) {
    const finish = (status, issues=[], rows=[]) => ({status,issues,rows,canDeploy:false});
    if (typeof raw !== 'string') return finish('资料需修正',['标定资料须为 JSON 文本。']);
    if (!raw.trim()) return finish('未评估',['未提交结构化标定资料，现有规格与台数为工程初算。']);
    if (raw.length > LIMIT || new TextEncoder().encode(raw).length > LIMIT) {
      return finish('资料需修正',['资料超过 128 KiB，请只保留需要核对的实例。']);
    }
    let input;
    try { input = JSON.parse(raw); }
    catch { return finish('资料需修正',['JSON 无法读取。请从所选实例的模板开始填写。']); }
    if (!shape(input,['schema','records']) || input.schema !== SCHEMA || !Array.isArray(input.records)
      || !input.records.length || input.records.length > MAX_RECORDS) {
      return finish('资料需修正',['须使用当前模板，且包含 1 至 32 条记录。']);
    }
    const targetIndex = new Map(targets.map(target=>[target.id,target]));
    const counts = new Map();
    for (const record of input.records) counts.set(record?.targetId,(counts.get(record?.targetId)??0)+1);
    const rows = input.records.map((record,index)=>{
      const label = '记录 ' + (index+1);
      const target = targetIndex.get(record?.targetId);
      const failure = message => ({label:target?.label??label,status:'待复核',detail:message,safeRate:null});
      if (!shape(record,['targetId','binding','measurement'])) return failure('记录结构无效或含未支持字段。');
      if (!target) return failure('目标实例已不存在或落位未通过身份检查，请重新生成当前模板。');
      if (counts.get(record.targetId)!==1) return failure('同一目标实例有多条标定，不自动择优。');
      if (record.binding!==target.binding) return failure('当前构建、规格、共宿或需求已变化，请用当前模板重新核对。');
      return checkMeasurement(record.measurement,target,failure);
    });
    return finish(rows.some(row=>!row.safeRate)?'有资料待复核':'同配置口径初筛',[],rows);
  }

  function checkMeasurement(m,target,failure) {
    if (!shape(m,['productId','build','carrier','host','cores','cpuUnit','memory','memoryUnit',
      'component','scope','scenario','sqlModelId','dataValue','dataUnit','concurrency','durationSeconds','rate','source'])
      || !shape(m.host,HOST_KEYS) || !shape(m.rate,['tps','qps','basis','factor'])) {
      return failure('标定结构无效或含未支持字段。');
    }
    const issues=[];
    if (target.budgetBlocked) issues.push('当前宿主机资源水位未通过，先修正落位或配置');
    if (m.productId!==target.productId || m.build!==target.build) issues.push('产品或完整构建不一致');
    if (m.carrier!=='physical' || m.cpuUnit!=='physicalCores') issues.push('需物理机及物理核口径，容器和 vCPU 不能直接套用');
    if (m.component!==target.component || m.scope!=='single-instance' || m.scenario!=='normal') {
      issues.push('仅接受同角色的正常场景单实例标定');
    }
    if (!target.hostDeclared || !HOST_KEYS.every(key=>validText(m.host[key]) && m.host[key]===target.host[key])) {
      issues.push('机型、CPU 型号、架构或操作系统未确认或不一致');
    }
    const units=inventory?.UNITS;
    const comparable = units && ['GB','GiB'].includes(m.memoryUnit) && positive(m.memory);
    const measuredBytes = comparable ? m.memory*units[m.memoryUnit] : NaN;
    const targetBytes = units ? target.memory*units.GB : NaN;
    const exactMemory = Number.isFinite(measuredBytes) && measuredBytes<=Number.MAX_SAFE_INTEGER
      && targetBytes<=Number.MAX_SAFE_INTEGER && Math.abs(measuredBytes-targetBytes)<=Number.EPSILON*16*Math.max(measuredBytes,targetBytes);
    if (!positiveInt(m.cores) || m.cores!==target.cores || !exactMemory) issues.push('物理核或内存字节数与当前实例规格不一致');
    if (!validText(m.sqlModelId) || !positive(m.dataValue) || !['TB','TiB'].includes(m.dataUnit)
      || !positiveInt(m.concurrency) || !positive(m.durationSeconds) || !validText(m.source)) {
      issues.push('请补齐 SQL 模型、数据规模与单位、并发、持续秒数和报告出处');
    } else if (target.sqlModelId && m.sqlModelId!==target.sqlModelId) issues.push('SQL 模型与当前 DN 本地负载声明不一致');
    const {tps,qps,basis,factor} = m.rate;
    const multiplier = basis==='safe' && factor===null ? 1 : basis==='raw' && positive(factor) && factor<=1 ? factor : null;
    if (!positive(tps) || !positive(qps)) issues.push('需同一测量窗的两项独立吞吐 TPS 和 QPS');
    if (multiplier===null) issues.push('已含水位时 factor 必须为 null；原始能力须录入一次吞吐折减系数');
    if (issues.length) return failure(issues.join('；')+'。');
    const safeRate={tps:tps*multiplier,qps:qps*multiplier};
    if (!positive(safeRate.tps)||!positive(safeRate.qps)) return failure('安全吞吐折减结果超出数值范围。');
    return {label:target.label,status:'同配置声明，待验证',safeRate,
      detail:`${target.build} · ${m.host.model} / ${m.host.cpuModel} / ${m.host.arch} / ${m.host.os} · ${m.cores} 物理核 / ${m.memory} ${m.memoryUnit}；${m.sqlModelId} / ${m.dataValue} ${m.dataUnit} / 并发 ${m.concurrency} / ${m.durationSeconds}s；${tps} TPS / ${qps} QPS × ${multiplier}；来源 ${m.source}`};
  }

  const api={template,evaluate};
  root.GoldenDBPhysicalCalibration=api;
  if (typeof module==='object' && module.exports) module.exports=api;
})(globalThis);
