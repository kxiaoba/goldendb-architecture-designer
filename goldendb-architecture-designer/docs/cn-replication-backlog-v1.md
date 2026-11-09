# DN 复制进度与积压取证

在高级材料的 `cnEnvelope.failover.cases[n].replicationBacklog` 填报，版本为 `goldendb-cn-replication-backlog-v1`。本节可选，回填模板保留已录入资料。先完成同一场景的服务 DN、幸存非服务 DN 及既有复制延迟核对。范围由当前拓扑和故障集合决定，每组填一个源端及所有幸存非服务副本。

## 来源和字段

| 字段 | 录入及核对 |
| --- | --- |
| `run` | 原样复制联合服务、资源和副本观测的运行 ID 与 UTC 起止。 |
| `sources[n]` | 填 `group`、`referenceInstanceId`、组内同一连续日志坐标的 `streamId`、`basis: "contiguous-source-log-bytes"`、`clockErrorMs`、`evidenceIds` 和 `samples`。证据包括资源观测同次容量依据与本组角色 HA 依据。 |
| `members[n]` | 填相同 `group`、`referenceInstanceId`、`streamId`，以及唯一幸存 `replicaInstanceId`、副本自身 `clockErrorMs` 和 `samples`。 |
| `maxBracketMs` | 填允许的单侧最大取证间隔，须大于零且短于演练窗口。根据采集周期、可容忍的采样不确定性和现场校时记录确定。 |
| `binding` | 核对原始记录后用 `GoldenDBCnReplicationBacklog.binding(caseData, material)` 生成绑定。 |

`streamId` 须按实际集群、组、通道和日志世代唯一标识。同组的生成、连续接收、连续应用位置转换到同一有序源日志的绝对字节坐标，录入无符号 64 位十进制字符串。滚动文件要有连续映射依据。位置以已连续完成的前沿为准。并行应用有空洞时，只能使用空洞之前的连续位置。压缩后的网络字节、独立 relay 文件偏移、不同 GTID 集合的计数和应用行数各有自己的口径。源角色、通道或日志世代改变后另建窗口。级联复制时，参考源端用于对齐逻辑坐标，实际复制路径仍须现场确认。MySQL 文档区分源日志位置、relay 日志位置和已接收/已执行的 GTID 集合。GoldenDB 的可用观测字段仍按现场版本验证。 [MySQL 副本状态字段](https://dev.mysql.com/doc/refman/8.4/en/show-replica-status.html) · [MySQL GTID 格式与存储](https://dev.mysql.com/doc/refman/8.4/en/replication-gtids-concepts.html)

## 采样与时序

采样边界严格对齐既有副本区间（毫秒），每个边界填一组读数。实采时间相对本次运行起点，允许为边界夹读而略早于起点或略晚于终点。采样点分别保留实际时间。源端 `beforeAtMs`、`afterAtMs` 两次读数须在计入两端时间误差后夹住副本 `sampledAtMs`，两侧都须在 `maxBracketMs` 以内。相邻读组也须有明确先后。

源端点

```json
{"boundaryMs":1000,"beforeAtMs":995,"afterAtMs":1005,"state":"observed","epoch":"source-capture-1","generatedBeforeBytes":"9007199254742193","generatedAfterBytes":"9007199254742213"}
```

副本点

```json
{"boundaryMs":1000,"sampledAtMs":1001,"state":"observed","epoch":"peer-capture-1","receivedBytes":"9007199254742153","appliedBytes":"9007199254742133"}
```

副本的接收和应用位置来自同一可靠快照。每个采集序列独立记录 `epoch`，窗口内稳定。缺测时只填 `boundaryMs`、`state: "missing"` 和 `reason`。停采、回退、换源或时序不确定不代填零。已验证的其他副本读数仍可查看。应用位置超出接收、接收超出源端后读、错组或跨运行属于材料冲突。

## 结果和边界

记源端前读、后读为 `Glo`、`Ghi`，副本接收和应用为 `R`、`A`。源位置在副本时刻的区间是 `[max(Glo,R), Ghi]`。可在夹读窗口内出现 `R > Glo`，此时接收积压下界为 0，上界仍保留。

- 接收积压为源位置减 `R` 的上下界，应用积压为 `R−A`，总积压为源位置减 `A` 的上下界。
- 接收、应用速率为相邻位置差除以实采间隔。源端生成速率由相邻源位置区间推得，并在分母计入副本两次采样的时间误差。
- Excel 显示每副本末点积压、采样总积压最大上界与末段速率。JSON 保留逐点和分区间结果。现有复制延迟秒数仍单列。

复制延迟、日志字节积压、逐事务一致性和追赶时长须分别验证。各副本共享同一源日志时，不把副本字节积压相加当作源日志量。本文模型不确认日志真实性、事务结果、角色切换或生产能力。PostgreSQL 文档同样把位置与延迟指标分别定义，并说明延迟值不能预测追赶时间。 [PostgreSQL 复制统计](https://www.postgresql.org/docs/current/monitoring-stats.html)
