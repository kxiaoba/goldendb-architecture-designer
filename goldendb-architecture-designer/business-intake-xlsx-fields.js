(function (root) {
  'use strict';
  const VERSION = 'goldendb-business-intake-xlsx-v1';
  const INFO = '项目信息', DEMAND = '业务调研', INTENT = '可选规划意图';
  // Column order is part of the v1 contract. Text columns use Excel text format.
  const demand = [
    ['tenantId', '业务ID', 'text'],
    ['name', '业务名称', 'text'],
    ['shape', '形态意向', 'text'],
    ['capacity.basis', '容量时点', 'text'],
    ['capacity.unit', '容量单位', 'text'],
    ['capacity.table', '当前表数据', 'number'],
    ['capacity.indexPercent', '索引/表数据比例 (%)', 'number'],
    ['capacity.replicaLog', '单副本日志预留', 'number'],
    ['capacity.plannedTotal', '目标期单份总量', 'number'],
    ['capacity.externalBackup', '独立备份容量', 'number'],
    ['capacity.plannedYears', '目标年限 (年)', 'number'],
    ['capacity.source', '容量来源', 'text'],
    ['online.basis', '联机负载时点', 'text'],
    ['online.tps', '数据库事务 TPS', 'number'],
    ['online.qps', 'SQL QPS', 'number'],
    ['online.dnLocalTps', 'DN 本地事务 TPS', 'number'],
    ['online.dnLocalQps', 'DN 本地 SQL QPS', 'number'],
    ['online.source', '联机来源', 'text'],
    ['batch.state', '跑批状态', 'text'],
    ['batch.basis', '跑批工作量时点', 'text'],
    ['batch.transactionTotal', '窗口事务总量', 'number'],
    ['batch.sqlTotal', '窗口 SQL 总量', 'number'],
    ['batch.totalWindowSeconds', '完整跑批窗口 (秒)', 'number'],
    ['batch.source', '跑批来源', 'text']
  ];
  const intent = [
    demand[0],
    ['intent.cnSpec.mode', 'CN 规格方式', 'text'],
    ['intent.cnSpec.cores', 'CN 物理核', 'number'],
    ['intent.cnSpec.memoryGB', 'CN 内存 (GB)', 'number'],
    ['intent.cnCount.mode', 'CN 数量方式', 'text'],
    ['intent.cnCount.perProductionSite', '每生产中心 CN 数', 'number'],
    ['intent.dnSpec.mode', 'DN 规格方式', 'text'],
    ['intent.dnSpec.cores', 'DN 物理核', 'number'],
    ['intent.dnSpec.memoryGB', 'DN 内存 (GB)', 'number'],
    ['intent.dnGroups.mode', '分片数量方式', 'text'],
    ['intent.dnGroups.count', 'DN Group 数', 'number'],
    ['intent.replicas.mode', '副本数量方式', 'text'],
    ['intent.replicas.count', '每 Group 数据副本数 (含主)', 'number']
  ];
  const api = { VERSION, INFO, DEMAND, INTENT, demand, intent };
  root.GoldenDBIntakeXlsxFields = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(globalThis);
