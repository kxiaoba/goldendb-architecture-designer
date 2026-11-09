# A/B/A 受控对照证据

在高级材料 `cnEnvelope.failover.cases[n].controlledComparison` 填报，版本为 `goldendb-cn-controlled-comparison-v1`。可选。回填模板保留已录入的轮次。先选择已完成核对且同时出现目标压力和总积压增长的同窗线索。

## 先登记对照规则

| 字段 | 录入方法 |
| --- | --- |
| `scope` | 原样复制同窗报告行的 `group`、`replicaInstanceId`、`diskAssetId`、`pathUseId`、`cableId`、`fromPortId`、`toPortId`、`startMs`、`endMs`。 |
| `factor` | 选择 `domain`（`network`、`storage` 或 `service`），填写唯一配置键 `id`，以及不同的 `baselineSetting` 和 `treatmentSetting`。控制量中排除这个键，其他配置保持一致。 |
| `outcomeStreamId` | 选本故障场景一个已有业务流。全部阶段的成功请求 P99 只取该流，保留相同测点、样本定义与聚合方式。 |
| `policy` | 事先填写 `maxClockErrorMs`、`settleMs`、最小 P99 改善 `minLatencyImprovementPct`、最小目标压力下降 `minPressureReliefPct`、最大基线漂移 `maxBaselineDriftPct`、最大非目标资源压力增幅 `maxSideEffectPct`。两项改善阈值须大于 0 且小于 100%，两项容差允许 0 且小于 100%。 |
| `rounds` | 至少两轮，每轮唯一 `id`，`phases` 固定为 `baseline`、`change`、`restore`。 |
| `binding` | 核对同窗、对照记录和证据后调用 `GoldenDBCnControlledComparison.binding(caseData, material)`。 |

控制变量和观察结果先登记在实验记录。固定顺序的 A/B/A 可以检查恢复漂移及多轮重复，但仍可能受到时间顺序、残留状态和未记录变量影响。确需排除顺序效应时另设计随机化或分块对照。 [NIST 试验设计与干扰因素](https://www.itl.nist.gov/div898/handbook/pri/section3/pri332.htm) · [Google SRE 对照指标归因](https://sre.google/workbook/canarying-releases/)

## 逐阶段采集

| `phases[n]` 字段 | 口径 |
| --- | --- |
| `stage`、`run`、`clockErrorMs` | 填阶段、独立运行 ID、UTC 起止和时间误差。各阶段时长等于锚定区间。首轮 A 使用当前原始运行 ID 和所选同窗区间。首个 B 必须等原始 A **整次运行**结束，所有后续运行均按时间顺序且在误差下无重叠。 |
| `setting`、`controls` | `setting` 对应本阶段的因素值。`controls` 的八个字段分别填写拓扑 `topology`、故障范围 `failure`、构建版本 `build`、数据 `dataset`、负载轨迹 `workload`、初始状态 `initialState`、采集 `instrumentation`、其他配置 `nonTargetConfig` 的规范化清单 SHA-256。保留原清单和复算方法。初始状态涵盖缓存预热、积压、快照等。 |
| `streams` | 每个当前业务流都填 `streamId`、`offered`、`successful`、`failed`、`initialOutstanding`、`finalOutstanding`，均为 64 位无符号十进制字符串。用去重业务 ID 统计最终结果。失败数使用终态失败，重试仍归原工作项。 |
| `metrics` | 填指定流的 `successP99Ms`、与锚点一致口径和单位的 `signals.network/storage/service`，及 `totalGrowth.minBytes/maxBytes` 两个有符号字节字符串。首轮 A 的三项资源值及积压变化须与已核对同窗结果一致。每次 B 和恢复阶段均保留可复算的原始时序。 |
| `evidenceId` | 填该次运行的独立容量或运维证据，摘要各自唯一，采集时间覆盖窗口末端。摘要声明和原始文件真实性是两项检查。 |
| `transition` | 每个新一轮 A 填 `null`。B 和恢复阶段填 `eventId`、`at`、`clockErrorMs`、`factorId`、`fromSetting`、`toSetting`、运维 `evidenceId`。有效变更须在前次运行结束之后，测量须在稳定等待之后，计入时钟误差。 |

## 判定与边界

- 每流满足“初始未完成＋新业务＝成功＋终态失败＋末尾未完成”。所有阶段新业务量和初始未完成量一致，两侧 A 的成功、失败及末尾未完成也须复现。B 的成功量不得下降，失败或未完成量不得增加。
- 两侧 A 的 P99 与资源读数应在基线漂移容差内，积压增长区间须与首轮 A 重叠。P99 漂移按首轮 A 的 P99 归一。资源漂移和非目标资源上升按各自诊断阈值归一。
- B 相对两侧 A 均达到最小 P99 与目标压力改善，B 的积压变化上界严格低于两侧 A 的下界，非目标资源上升在容差内。逐轮判定，所有所列轮次符合条件才标记“所列轮次重复出现改善”。
- 例如 A／B／恢复 A 的 P99 为 10／8／10 ms，目标 TX 为 40／30／40%，相对两侧 A 分别改善 20% 和 25%。若 B 的积压变化为 −60 至 −20 B，而两个 A 为 +80 至 +120 B，三项均符合相应申报规则。其他资源和负载仍须按上述方式单独核对。

本阶段校验材料中的控制量、账本和读数，对照结果可作为下一步排查依据。文件真实性、实际采集过程、因果、生产容量及放行仍需独立取证。
