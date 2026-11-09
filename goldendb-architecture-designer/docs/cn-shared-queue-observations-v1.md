# 共享线缆物理端口与出口队列观测

在故障情景 `cnEnvelope.failover.cases[n].sharedQueueObservations` 填报，版本填 `goldendb-cn-shared-queue-observations-v1`。本节可选，原故障回填模板会保留已有数据。

## 采集对象和填法

先完成本次共享线缆的双端字节计数核对。端口和队列使用同一物理端口的同步快照。若设备无法提供与字节计数完全相同的申报边界和实采时刻，保留缺测或另行采集，禁止用重写时间戳对齐独立采集。

| 字段 | 怎么填 |
| --- | --- |
| `run` | 原样复制 `sharedLinkObservations.run`。 |
| `evidenceIds` | 引用双端字节计数已关联且通过的网络及容量证据。材料中保存真实设备端口对应、出队列目录、采集时刻、计数清理与字段映射。 |
| `links[n]` | 填已经核对的 `cableId`。`a`、`b` 分别填写该线缆两个物理端口。端口填 `portId`、`basis: "openconfig-physical-interface"`、`expectedQueueIds`、`samples` 和 `queues`。 |
| `expectedQueueIds` | 从本次运行的设备出口 QoS 配置或状态清单登记。ID 在同一物理端口下唯一，两个端口可各自有同名队列。保持队列配置和身份在观测窗口内一致。 |
| `queues[n]` | 填 `id`、`basis: "openconfig-egress-queue"`、`occupancyBasis: "sampled-occupancy-bytes"` 及 `samples`。仅录本端出口队列。 |
| `binding` | 核对证据、端口与队列采样后用 `GoldenDBCnSharedQueueObservations.binding(caseData, material)` 生成快照。 |

每条观测点复制该端口同步快照的 `boundaryMs` 和 `observedMs`，填写 `state: "observed"` 和 `epoch`。端口与每个队列各有自己的计数世代，按设备启动、清理记录和实际身份维护。重启、回退或队列重建后重新取证。以下指标使用无符号 64 位十进制字符串，避免大整数精度丢失。

| 位置 | 指标 | 口径 |
| --- | --- | --- |
| 物理端口 | `txPkts`、`rxPkts` | 使用 OpenConfig 物理接口 `out-pkts`、`in-pkts`，包括单播、多播、广播和模型定义的坏包。现场确认设备支持及字段映射，避免用仅单播或包含请求但未发送的字段替代。 |
| 物理端口 | `txDiscards`、`rxDiscards` | 对应 `out-discards`、`in-discards`，记录接口层丢弃。误包、子接口丢弃和应用失败各自有独立口径。 |
| 出口队列 | `droppedPkts` | 使用队列 `dropped-pkts`，覆盖该模型的队列超限或主动队列管理丢弃。聚合计数无法判定尾丢、RED/WRED 各自占比。 |
| 出口队列 | `occupancyBytes` | 填设备在该次快照测得的瞬时队列占用字节。源只提供历史最大水位、平均值或单位不明确时留作缺测。 |

OpenConfig 把接口包数、接口丢弃及 QoS 队列丢弃分别定义。接口丢弃与队列丢弃可能覆盖同一批包。各层分别统计，不能相加，双端包数差也不能直接用作链路丢包。 [OpenConfig 接口计数](https://openconfig.net/projects/models/schemadocs/yangdoc/openconfig-interfaces.html) · [OpenConfig QoS 队列模型](https://github.com/openconfig/public/blob/master/release/models/qos/openconfig-qos-interfaces.yang)

出口队列观测点示例

```json
{"boundaryMs":1000,"observedMs":1002,"state":"observed","epoch":"bootA-q7-generation1","droppedPkts":"9007199254740995","occupancyBytes":"8192"}
```

缺测时保留 `boundaryMs`，填 `state: "missing"` 和 `reason`，其余留空。缺测或计数世代变化会留空本序列，同时保留其他有效序列。错端口、错队列、跨运行或实采时刻与边界不一致的材料触发阻断或撤销。

## 计算与使用

- 区间平均包速率（pps）为包计数差 × 1,000 ÷ 本端实采间隔毫秒。每个端口分别取 TX、RX 的最大区间平均值。
- 接口 TX、接口 RX、出口队列丢弃分别为对应末次与首次数值之差。JSON 还保留每区间差分。
- 队列采样占用峰值为所列快照的最大值。采样间的微突发、高水位实际持续时间、丢弃原因、端到端损失、业务归因和生产放行需另行核实。

网页显示状态和异常，Excel 按物理端口和出口队列分行，JSON 保留窗口、分区间结果与原始申报。数值用于定位和补证。
