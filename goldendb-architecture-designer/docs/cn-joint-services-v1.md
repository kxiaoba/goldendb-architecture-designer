# DN/GTM同次混合服务与未决事务核对 v1

2026-11-06续增：单物理机/整DC故障目录与全批窗口账本见 [cn-lifecycle-audit-v1.md](cn-lifecycle-audit-v1.md)。单个窗口或单个用例不等于完整覆盖；仍需资源与一致性认证。

G2b2c3b，2026-11-06。普通业务表单不增加必填项；既有“补充追赶与服务模板”会保留已填内容，为缺少的case.jointServices生成空结构。不是自动切流、生产规格推荐或真实性认证。

## 为什么单看CN TPS不够

一次业务可能访问多个Group，一个Group也会承接联机和批量工作。GTM管理全局事务，其操作次数依赖事务模型及版本，不能默认等于业务TPS。工具采用显式系数和同一混合模型测量，不平均分摊CN TPS、不相加独立负载吞吐、不按核数外推。

本模块只核对**当前设计、当前实例、一个明确共同运行窗口**的声明。模板不生成系数、源速率、档案ID、时间、热点或GTID结果；未知保持null。所有canDeploy/canRecover/authenticated/appliedToSizing继续false。

## 材料怎么填

`cnEnvelope.failover.cases[].jointServices`包含run、evidenceIds、sources、services。父级仍须有完整守恒路由、有效故障CN测量和环境、明确DN/GTM服务选择。JSON不能手填“通过”或单独安全能力。

| 项 | 含义与获取方法 |
|---|---|
| run | id/start/end与全部接收CN点的共同运行完全一致；取演练和采集日志，UTC时间。CN及各服务测量时长须覆盖整个窗口，不拼接独跑 |
| evidenceIds | 至少共同capacity及ha引用；容量引用与所选CN/服务档案有交集且结果声明完成。引用/哈希元数据不等于实际报告已认证 |
| sources[].streamId | 精确覆盖本情景所有租户/联机/跑批流，沿用已生成的流ID |
| sources[].rate、unit | 同一混合窗口内声明的成功业务处理速率/原业务单位，包含需要处理的追赶工作；来自混合回放报告。不能用尝试率、平均各AZ完整目标或只取新增转移量 |

源流按原路由份额分到接收池，须不低于其业务目标，也不能超过该池故障测量能力。联机还须覆盖 `λ+B/T`；跑批须在扣除原停顿及新增切流后的可用窗口完成接收工作。本版本仅接受与原模型一致的成功率；尝试率须有实际转换模型，不能隐式除重试比例。

**范围限制：** 此窗口的源速率一致不证明完整批任务全周期混跑，也不证明桶内突发、失败切换瞬态和所有故障场景都已覆盖。

每个service一项，精确覆盖当前所有DN/GTM组（最多2000组）；贡献矩阵整个材料最多10000项，并受原4MiB材料预算约束。超限不输出部分正向结果。

| service字段 | 获取方法与限制 |
|---|---|
| type/group、instanceId/role | 从当前目录和已明确的dependencyServices选择；实例须存活、归属唯一组。DN原主/提升主区分，提升时旧主隔离条件未齐不通过；GTM用gtm-serving，不按编号猜主 |
| profileId | 引用当前capacityProfiles中的有效**单实例**故障档案：DN为dn，GTM为gtm；实例、故障集合、版本/全配置绑定准确一致。档案measurement.run须记录实际运行ID/UTC起止，与jointServices.run及全部CN点精确一致；缺少则未评估、不同运行阻断。显式起止须与档案持续时长一致。源/目标同一实例，不跨平台或规格外推 |
| mixModelId | 所选档案workload.sqlModelId，必须定位覆盖全部源流、各系数、热点、数据、SQL/操作组合的真实混合报告。相同字符串不证明实际负载一致；工具当前核对标识，不认证报告正文 |
| partitionModelId | DN的分片键/映射版本；如当前DN本地模型已给版本，须一致。GTM填null |
| constraints | dataValue/TB、并发、maxP99Ms、maxErrorRatio；与实际档案及当前数据账本一致。DN必须有显式逐Group数据，不能用平均数/磁盘配额代替；GTM使用其所属租户数据规模作为负载环境，非GTM磁盘存储量 |
| unit | DN为local-txn/s、local-sql/s或group-work/s之一；GTM仅gtm-op/s。单位与档案一致，不能混成业务TPS |
| contributions | 每组逐一列全部源流：streamId与workPerSource。系数来自SQL回放/执行计划/实际参与Group与GTM调用计数；其他租户明确0。不自动猜1、均分或跨租户借服务；共享跨租户GTM需另行适配 |
| hotKeyRate | DN同单位单键热点下界，须明确且不高于Group总量；未评估不填0。混合报告必须覆盖该热点，标识/数值核对不认证实际压测热点。GTM填null |
| transactionState | 只用于GTM，DN填null，详见下节 |

复合工作量：`Group目标 = Σ(各源成功处理速率 × 该源在本组的工作系数)`。系数允许大于1；跨片/多SQL工作不要求各组系数之和等于1。用十进制有理数计算和比较，不能靠显示舍入制造通过。

例（SYNTHETIC ONLY）：联机880笔/秒、跑批150工作/秒。DN G1系数0.6和2，目标828 local-txn/s；G2系数0.4和1，目标502 local-txn/s。GTM系数2和0.5，目标1835 gtm-op/s。**这些系数不是GoldenDB默认值**，也不是对其他业务可复用的性能常数。

每组只采用覆盖该完整混合模型的当前实例安全能力，不能把“单独联机能力+单独跑批能力”加起来。当前CPU/内存/磁盘完整账本及宿主机预算也须满足；DN数据不能超过其磁盘需求账本。记录raw/safe及余量仍按原能力模块处理，不重复乘安全系数。

## GTM固定未决事务集合

transactionState必须用同一固定GTID集合的日志/对账材料，包含：

- cohortId：固定集合标识，不把随后新事务并入；observedAt：窗口内UTC观察时刻。
- before、resolvedCommit、resolvedRollback、after：非负安全整数，精确满足 `before=resolvedCommit+resolvedRollback+after`。
- duplicateCommitCount、missingCommitCount：同集合重复/缺失提交计数；after及这两项非0时，不称事务恢复条件满足。
- evidenceIds：该集合的ha证据引用。存在0个未决事务须有明确0值，缺测不当0。

计数守恒仍不能证明逐GTID原子性、事务结果判定正确、DN提交状态、应用对账及外部扣款/消息等副作用一致。必须在真实演练中核对原始GTID集合、DN/应用日志和外部账本，不能凭本表宣告RPO=0或RTO达标。

## 输出、阻断及下一步

页面新增DN/GTM混合服务详情；Excel仅在有联合服务行时增加“联合服务负载”“未决事务核对”，与检查JSON同源，普通方案不增加空页。目标/能力比只比较**各自相同单位**，最高比表示本声明窗口中较紧的服务条件，不是完整系统瓶颈；CPU、IO、复制、网络、锁等联合资源仍未认证。

材料错误、父结构未知/阻断或预算耗尽同步撤销联合正向结论、可用安全能力及事务匹配；顶层已知错误还撤销能力档案正向值。低容量、未决未清等显示必要条件不足，不改成真实恢复通过。原始材料保留方便定位。

本批不执行客户GoldenDB实测，不关闭完整故障联合资源瓶颈、真实恢复/逐GTID及DN-app-外部副作用一致性、证据正文/签名认证、跨设计规格复用和生产验收。全部16项/G1/G2-G4及旧遗留继续保留。

## 核对资料（2026-11-06）

优先检索[PostgreSQL官方GitHub pgbench实现](https://github.com/postgres/postgres/blob/master/src/bin/pgbench/pgbench.c)，只借鉴成功、失败、重试及延迟统计语义。另核对[GoldenDB V6官方技术白皮书](https://www.zte.com.cn/content/dam/zte-site/res-www-zte-com-cn/goldendb/%E9%87%91%E7%AF%86%E4%BF%A1%E7%A7%91GoldenDB%E6%95%B0%E6%8D%AE%E5%BA%93V6%E6%8A%80%E6%9C%AF%E7%99%BD%E7%9A%AE%E4%B9%A6.pdf)关于计算/数据访问、全局事务及不同部署形态的职责边界。这里只据此拒绝把业务TPS直接等同DN/GTM工作量；没有将V6特性推广为V7/Lite的支持认证。混合映射、窗口和集合账本是本工具明确契约，非厂商验收标准。
