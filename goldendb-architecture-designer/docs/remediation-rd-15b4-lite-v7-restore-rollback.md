# RD-15b4 Lite V7 备份恢复与替换回退

2026-11-28。RD-15b3 已校验正常和故障写入。旧 v3 候选无独立备份恢复验证，也无法区分新建部署与数据库替换。本轮将两项接入 v4 模板，保留已绑定的运行配置及写入恢复检查。

## 备份恢复

在 Lite V7 页面选择规划用途，分别填写故障接管与备份恢复的目标。先导入配置，再下载绑定当前配置的 PoC 模板。各业务实例在 `restore` 中登记独立演练。

| 事项 | 填写口径 |
| --- | --- |
| 原件、备份与隔离恢复位置 | `sourceRef` 引用同一次演练原件，`backupId` 对应实际备份，`restoreTargetRef` 引用隔离恢复目标与规格记录 |
| 恢复方式 | `full` 表示全备恢复，`pitr` 表示按时间点恢复。PITR 同时填写连续归档与覆盖验证记录 `archiveRef` |
| 复算时间 | 按同一时钟录入恢复点、故障、开始恢复、数据核对、首笔业务验证写入。RPO 为故障时间减经核验的业务恢复点，RTO 为首笔业务验证写入减故障时间 |
| 数据验收 | `expectedChecks` 是事先指定的表、校验集或业务对账项数。完成数必须与之相等，差异数为 0。核对范围和断言随原件登记 |

合成例子中，恢复点是 03:59:40，故障在 04:00:00，首笔验证业务写入在 04:05:00，复算为 **RPO 20 秒、RTO 300 秒**。同一算例的节点故障 RTO 目标是 40 秒，备份恢复目标为 600 秒。按各自目标判断。 [AWS 备份恢复演练](https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/rel_backing_up_data_periodic_recovery_testing.html) · [CloudNativePG 恢复流程参考](https://github.com/cloudnative-pg/cloudnative-pg/blob/main/docs/src/recovery.md)

## 数据库替换的两条演练分支

新建部署只需要上述备份恢复演练，数据库替换还要在 `rollback.before` 和 `rollback.after` 中分别记录演练。两份演练编号须不同，分别覆盖所有当前规划业务实例。

| 分支 | 必须核对的事实 |
| --- | --- |
| 首次目标业务写入或外部副作用前 | 确认目标无业务写入且无外部副作用。确认记录、批准窗口、最晚决策点和旧系统恢复业务验证应来自同次演练 |
| 已有目标业务写入或外部副作用 | 记录首次影响、目标写路径隔离、决策、对账和恢复业务验证。决策与隔离均须在对账前。采用项目批准的反向同步、受控恢复或前向修复，并核对未对账写入、外部副作用和数据差异均为 0 |

任一分支晚于批准的最晚决策点才决策，或在窗口结束后才完成业务验证时，撤回候选。后写入时直接恢复旧路由会阻断。工具不推断任一种方法在目标构建上可用，采用的方式须有相应原件。 [Google Cloud 数据库迁移回退设计](https://googlecloudplatform.github.io/cloud-solutions/migrate-from-azure-to-google-cloud/migrate-azure-database-postgresql-to-cloud-sql-and-alloydb-postgresql/)

## 续接

用真实备份目录、归档日志、恢复脚本版本、校验报告与回退变更窗口复核 v4 模板，按项目核对可恢复性、归档保留期和外部副作用。当前仅检查声明字段、配置绑定、时序和数值，生产准入未评估。完整 GoldenDB V7 分布式仍需目标版本适配资料，现场和 Excel 原生回存继续 RD-14l。
