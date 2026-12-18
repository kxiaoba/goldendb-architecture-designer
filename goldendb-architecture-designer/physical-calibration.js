/* Declared single-instance benchmark point for physical planning. No extrapolation or approval. */
(function(root) {
  'use strict';
  const inventory = root.GoldenDBInventoryCapacity || (typeof module === 'object' && module.exports
    ? require('./inventory-capacity.js') : null);
  const node = typeof module === 'object' && module.exports;
  const versions = root.GoldenDBVersionCapabilities || (node ? require('./version-capabilities.js') : null);
  const LEGACY_SCHEMA = 'goldendb-physical-calibration-v1';
  const SCHEMA = 'goldendb-physical-calibration-v2';
  const LIMIT = 128 * 1024;
  const MAX_RECORDS = 32;
  const HOST_KEYS = ['model','cpuModel','arch','os'];
  const HARDWARE_KEYS = ['sockets','cores','memoryGb','dataDiskCount','dataDiskTb'];
  const fullHost = target => HARDWARE_KEYS.some(key=>Object.hasOwn(target.host??{},key));
  const validText = value => typeof value === 'string' && value.length <= 240
    && value.trim() === value && value.length > 0 && !/[\x00-\x1f\x7f\ud800-\udfff\ufffe\uffff]/u.test(value);
  const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
  const positiveInt = value => Number.isSafeInteger(value) && value > 0;
  const shape = (object,keys) => !!object && typeof object === 'object' && !Array.isArray(object)
    && Object.keys(object).every(key=>keys.includes(key));

  function template(target) {
    const detailed=fullHost(target);
    const fields=detailed ? [...HOST_KEYS,...HARDWARE_KEYS] : HOST_KEYS;
    return {schema:detailed?SCHEMA:LEGACY_SCHEMA,records:[{
      targetId:target.id,binding:target.binding,
      measurement:{
        productId:null,build:null,carrier:null,host:Object.fromEntries(fields.map(key=>[key,null])),
        cores:null,cpuUnit:null,memory:null,memoryUnit:null,component:target.component,scope:"single-instance",scenario:"normal",
        sqlModelId:null,dataValue:null,dataUnit:null,concurrency:null,durationSeconds:null,
        rate:{tps:null,qps:null,basis:null,factor:null},source:null
      }
    }]};
  }

  function readCalibration(raw) {
    // The browser loads the shared JSON reader before the first review, after this module.
    const strict=root.GoldenDBStrictJsonSource || (node ? require('./strict-json-source.js') : null);
    if (!strict) throw Error('未加载 JSON 核对模块，请检查离线包。');
    function unpack(value) {
      if (strict.isNumber(value)) {
        const n=Number(value.raw);
        // Exact binary fractions (for example a GiB value) can have more decimal digits
        // than the shortest round-tripping representation. Never round a count into range.
        const token=strict.decimal(value.raw);
        // At |n| >= 2^-48 a binary64 fraction needs at most 100 decimal places.
        const inRange=Number.isFinite(n) && Math.abs(n)<=Number.MAX_SAFE_INTEGER;
        if (!inRange || (token!==strict.decimal(String(n)) &&
            (Math.abs(n)<2**-48 || token!==strict.decimal(n.toFixed(100))))) {
          throw Error('标定数值超出范围或精度不足，不能舍入后核对。');
        }
        return n;
      }
      if (Array.isArray(value)) return value.map(unpack);
      if (value && typeof value==='object') return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,unpack(v)]));
      return value;
    }
    return unpack(strict.parse(new TextEncoder().encode(raw)).data);
  }

  function evaluate(raw, targets) {
    const finish = (status, issues=[], rows=[]) => ({status,issues,rows,canDeploy:false});
    if (typeof raw !== 'string') return finish('资料需修正',['标定资料须为 JSON 文本。']);
    if (!raw.trim()) return finish('未评估',['未提交结构化标定资料，现有规格与台数为工程初算。']);
    if (raw.length > LIMIT || new TextEncoder().encode(raw).length > LIMIT) {
      return finish('资料需修正',['资料超过 128 KiB，请只保留需要核对的实例。']);
    }
    let input;
    try { input = readCalibration(raw); }
    catch (error) { return finish('资料需修正',['JSON 无法读取。'+error.message]); }
    if (!shape(input,['schema','records']) || ![SCHEMA,LEGACY_SCHEMA].includes(input.schema) || !Array.isArray(input.records)
      || !input.records.length || input.records.length > MAX_RECORDS) {
      return finish('资料需修正',['须使用当前模板，且包含 1 至 32 条记录。']);
    }
    const targetIndex = new Map();
    for (const target of targets) {
      if (!target?.id) continue;
      targetIndex.set(target.id,targetIndex.has(target.id)?null:target);
    }
    const counts = new Map();
    for (const record of input.records) counts.set(record?.targetId,(counts.get(record?.targetId)??0)+1);
    const rows = input.records.map((record,index)=>{
      const label = '记录 ' + (index+1);
      const target = targetIndex.get(record?.targetId);
      const failure = message => ({label:target?.label??label,status:'待复核',detail:message,safeRate:null});
      if (!shape(record,['targetId','binding','measurement'])) return failure('记录结构无效或含未支持字段。');
      if (target===null) return failure('规划中有重复的目标实例编号，请先核对主机和角色。');
      if (!target) return failure('目标实例已不存在或落位未通过身份检查，请重新生成当前模板。');
      if (counts.get(record.targetId)!==1) return failure('同一目标实例有多条标定，不自动择优。');
      if (fullHost(target)!==(input.schema===SCHEMA))
        return failure('标定模板与当前主机字段不一致，请载入新模板，按原始报告补齐整机规格。');
      if (!target.binding || record.binding!==target.binding) return failure('当前构建、规格、共宿或需求已变化，请用当前模板重新核对。');
      return checkMeasurement(record.measurement,target,failure);
    });
    return finish(rows.some(row=>!row.safeRate)?'有资料待复核':'同配置口径初筛',[],rows);
  }

  function checkMeasurement(m,target,failure) {
    const detailed=fullHost(target);
    if (!shape(m,['productId','build','carrier','host','cores','cpuUnit','memory','memoryUnit',
      'component','scope','scenario','sqlModelId','dataValue','dataUnit','concurrency','durationSeconds','rate','source'])
      || !shape(m.host,detailed?[...HOST_KEYS,...HARDWARE_KEYS]:HOST_KEYS) || !shape(m.rate,['tps','qps','basis','factor'])) {
      return failure('标定结构无效或含未支持字段。');
    }
    const issues=[];
    if (target.budgetBlocked) issues.push('当前宿主机资源水位未通过，先修正落位或配置');
    const build=versions?.assessBuild(target.productId,target.build);
    if (target.productId!=='goldendb-v6' || build?.status!=='exact' || build.targetVersion!==target.build ||
        m.productId!==target.productId || m.build!==target.build)
      issues.push('产品或完整构建不一致，当前物理机组件模型仅用于明确构建的 GoldenDB V6');
    if (detailed) {
      const different=HARDWARE_KEYS.filter(key=>{
        const valid=['memoryGb','dataDiskTb'].includes(key)?positive:positiveInt;
        return !valid(m.host[key]) || m.host[key]!==target.host[key];
      });
      if (different.length) issues.push('整机规格未填或不一致（'+different.join('、')+'）');
      if ((positiveInt(m.cores)&&m.cores>target.host.cores) || target.memory>target.host.memoryGb) issues.push('实例核数或内存超出整机规格');
    }
    if (m.carrier!=='physical' || m.cpuUnit!=='physicalCores') issues.push('需物理机及物理核口径，容器和 vCPU 不能直接套用');
    if (!['online-cn','batch-cn','dn'].includes(target.component) || m.component!==target.component || m.scope!=='single-instance' || m.scenario!=='normal') {
      issues.push('仅接受同角色的正常场景单实例标定');
    }
    if (!target.hostDeclared || !target.host || ['other',''].includes(m.host.arch) || ['other',''].includes(m.host.os) ||
        !HOST_KEYS.every(key=>validText(m.host[key]) && m.host[key]===target.host[key])) {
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
    const hardware=detailed ? `整机 ${m.host.sockets} 路 / ${m.host.cores} 核 / ${m.host.memoryGb} GB / 数据盘 ${m.host.dataDiskCount} × ${m.host.dataDiskTb} TB；` : '';
    return {label:target.label,status:'同配置声明，待验证',safeRate,
      detail:`${target.build} · ${m.host.model} / ${m.host.cpuModel} / ${m.host.arch} / ${m.host.os} · ${hardware}实例 ${m.cores} 物理核 / ${m.memory} ${m.memoryUnit}；${m.sqlModelId} / ${m.dataValue} ${m.dataUnit} / 并发 ${m.concurrency} / ${m.durationSeconds}s；${tps} TPS / ${qps} QPS × ${multiplier}；来源 ${m.source}`};
  }

  const api={template,evaluate};
  root.GoldenDBPhysicalCalibration=api;
  if (typeof module==='object' && module.exports) module.exports=api;
})(globalThis);
