/* Field collection brief derived from the current, replayed expansion evidence template. */
(function(root){
  'use strict';
  const node=typeof module==='object'&&module.exports;
  const evidence=root.GoldenDBExpansionChangeEvidence||(node?require('./expansion-change-evidence.js'):null);
  const GUIDE={
    'change-order':['正式变更单','变更经理／业务负责人',
      '从变更系统导出审批流水、批准窗口、UTC 最晚回退决策点、责任人和批准范围。附候选变更编号及签核来源，单列未关闭项。'],
    'rollback-before':['写入前回退','DBA／应用负责人',
      '保留同次演练的写入口隔离、目标写入核查、消息与外部副作用检查、路由恢复、原租户巡检和实际耗时。'],
    'rollback-after':['写入后处置','DBA／业务负责人',
      '保留首次目标写入或外部副作用、决定处置、反向同步或受控恢复或前向修复、业务与数据对账、处置完成的 UTC 时间。附事务或位点、幂等及外部副作用记录。'],
    'capacity-fault':['容量与接管','性能、运维、DBA 与网络负责人',
      '保留同口径正常和失效压测、发生故障到业务恢复的时序、可恢复位点、业务对账及接管后容量。按业务批准的 RPO/RTO、TPS/QPS、延迟、错误率和批窗判定。'],
    'r8-tables':['R8 表级分布与热点','DBA／业务数据负责人',
      '在同一数据快照或同一截止时间，按候选分片规则导出 Group 行数与热点。记录数据窗口、查询口径、脱敏方式、目标和取数来源。'],
    'r9-network':['R9 跨站点链路','网络／DBA',
      '逐组对照 CMDB 的真实城市与中心。有关联的同城链路时提供往返路径、采样窗口、RTT、丢包、复制写确认策略及项目阈值。无同城链路时交付拓扑证据。'],
    'shared-gtm':['共享 GTM 联合负载','性能／DBA',
      '使用同一窗口的新旧租户业务混压，提供 GTM 资源、尾时延、连接及队列观测、共享依赖、故障和恢复期间的承载记录。']
  };
  const literal=v=>String(v).replace(/[\r\n\t]/g,' ').replace(/[\\\[\]*_#|~]/g,'\\$&')
    .replace(/[&<>"'`]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','`':'&#96;'}[c]));
  const ids=a=>a.length?a.map(x=>'`'+x+'`').join('、'):'—';

  function markdown(packet,environmentId){
    const {binding,entries}=evidence.template(packet,environmentId);
    const name=k=>GUIDE[k]?.[0]??k;
    const counts=packet.difference.counts;
    const scope=entries.map(record=>{
      const [title,owner,method]=GUIDE[record.id]??[record.id,'项目指定负责人','参照该类证据的项目验收口径归档。'];
      const s=record.scope;
      return [
        '### '+title+'（'+record.id+'）',
        '', '- 责任角色 '+owner,
        '- 租户 '+ids(s.tenantIds),
        '- 组 '+ids(s.groupIds),
        '- 实例 '+ids(s.instanceIds),
        '- 收集方法 '+method,
        '- 证据编号 / 来源 / 采集 UTC / 有效截止 / SHA-256 / 经办人与复核人：待填写'
      ].join('\n');
    }).join('\n\n');
    return [
      '# GoldenDB 扩容现场验收取证清单',
      '',
      '生产状态未评估。先冻结候选，再从授权项目系统收集原件并独立复核。',
      '',
      '## 当前候选',
      '',
      '- 目标环境 '+literal(binding.environmentId),
      '- 目标构建 '+literal(binding.targetVersion),
      '- 原约束 SHA-256 `'+binding.originalSha256+'`',
      '- 候选 SHA-256 `'+binding.candidateSha256+'`',
      '- 主机 '+counts.hosts.before+' → '+counts.hosts.after+' 台。实例 '+counts.instances.before+' → '+counts.instances.after+' 个。',
      '- 正式变更编号 / 取证负责人 / 预定验收时间：待填写',
      '',
      '## 现场资料先行核对',
      '',
      '- 从厂商版本与授权记录取得产品形态、准确构建、补丁、安装介质摘要、许可覆盖环境及功能。对照候选所需组件、混布、复制确认、选主与仲裁。异地灾备适用时同时核对 DRSP。',
      '- 从 CMDB、网络台账和节点只读导出对齐主机原生 ID、集群、站点、机柜、电源、交换链路、可用资源及实际实例落位。核对入口和副本链路方向。用一致的脱敏 ID 贯穿所有文件。',
      '- 先约定数据规模、SQL 指纹、读写比、联机高峰、跑批重叠、并发、P99 和错误率。按同一构建和目标资源规格给出吞吐、时延、故障容量、批窗、备份恢复与逐笔业务对账原件。',
      '- 演练记录须含故障触发、写侧隔离、恢复位点、首次目标写入或外部副作用、业务恢复时点和对账。RPO 用恢复点与业务认可基准的差核对。RTO 从批准的服务中断计时起点算至业务达到恢复标准。',
      '',
      '## 证据分派与覆盖范围',
      '',
      '本候选要求 '+entries.length+' 项。'+entries.map(r=>name(r.id)).join('、')+'。',
      '',
      scope,
      '',
      '## 提交与验收',
      '',
      '先校准目标版本、环境和日期，再按同一变更编号填写模板。原件用文件字节计算 SHA-256，勿把展示用截图或旧测试摘要填作现测原件。禁止归档口令、令牌、许可证密钥和未脱敏业务数据。',
      '',
      '将原约束、评审包、证据目录、脱敏原件、范围差异说明和独立复核结论一并保存。写入状态不明时冻结并保全位点。已有写入或外部副作用时，按有证据的处置路径完成对账后再决定流量去向。',
      '',
      '签核记录：变更经理 ____，业务 ____，DBA ____，网络 ____，性能 ____，最终 Go／No-Go ____。',
      ''
    ].join('\n');
  }

  const api={markdown};
  root.GoldenDBExpansionFieldChecklist=api;
  if(node)module.exports=api;
})(globalThis);
