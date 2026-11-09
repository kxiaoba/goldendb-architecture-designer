# 共享交换线缆区间计数

在故障情景 `cnEnvelope.failover.cases[n].sharedLinkObservations` 中填报，使用 `schema: "goldendb-cn-shared-link-observations-v1"`。本节可选。回填模板会保留已经填入的数据。

## 对象与输入

先完成有向物理链路映射。使用报告中出现同向共享的物理线缆 ID，每根线缆填一条，双端分别采集。A、B 顺序与物理目录的 `aPortId`、`bPortId` 一致。对端口聚合和 VLAN/VXLAN 等逻辑接口，回到实际物理成员端口，避免重复统计。

| 字段 | 填写及核对 |
| --- | --- |
| `run` | 原样复制同场景的联合服务、资源和映射运行 ID 与 UTC 起止。 |
| `maxSkewMs` | 填允许的最大毫秒偏差。保留设备对时与校时记录、采集读数时间以及采集链路不确定性。 |
| `maxIntervalMs` | 填项目允许的申报边界间隔上限，每个间隔须大于两倍 `maxSkewMs`。采样周期按现场可接受的盲区、设备采集性能与业务变化选取。 |
| `evidenceIds` | 引用该场景映射的已通过网络证据和联合资源的已通过容量证据。证据中留存计数、设备及物理 ifIndex 的对应、线速、双工、对时与两方向阈值。 |
| `links[n].basis` | 本批为 `if-mib-hc-physical`。同一厂商计数域中的可比物理端口使用 IF-MIB `ifHCOutOctets` 和 `ifHCInOctets`，现场先核对设备实现与计数口径。 |
| `links[n].a`、`links[n].b` | 每端填写 `portId`、全窗口一致的 `speedMbps`、`duplex: "full"`、`clockErrorMs`、本端 TX 上限 `txLimitPct` 和 `samples`。协商速率需从双端配置/设备状态核实。 |
| `binding` | 初稿留空，核对原始材料后用 `GoldenDBCnSharedLinkObservations.binding(caseData, material)` 生成一致性快照。 |

IF-MIB 计数器可发生不连续，设备或代理重启也会使已有差分失效。使用代理启动身份、计数中断标记及端口身份生成 `epoch`，变化时重新采集连续窗口。回退也按不连续处理。 [RFC 2863](https://www.rfc-editor.org/rfc/rfc2863.html)

## 采集点与公式

每端至少填写起止两个计数点，推荐按演练节奏加密。两端使用相同的 `boundaryMs`，从 0 到本次窗口毫秒数。实际采集 `observedMs` 以同一起始时刻换算，允许在申报边界附近有经校准的偏差。每端须满足 `|实采时间 − 申报边界| + 本端时钟误差 ≤ 最大容差`。每一双端配对还须满足 `|A 实采 − B 实采| + 两端时钟误差 ≤ 最大容差`。

```json
{"boundaryMs":1000,"observedMs":1002,"state":"observed","epoch":"agent-boot-epoch/ifIndex/counter-discontinuity","txOctets":"9007199304740993","rxOctets":"9007199278740993"}
```

如果缺测，保留 `boundaryMs`，填 `state: "missing"` 与 `reason`，其余留空。缺测、截短、对时不符、世代变化或回退会撤销本情景的共享线缆数值。

- 每个方向的区间平均 TX Gbps = `本端 TX 八位组差 × 8 ÷ 本端实采间隔毫秒 ÷ 10^6`。
- 每个方向的 TX 计数占比 % = `区间平均 TX Gbps ÷ (协商速率 Mbps ÷ 1000) × 100`。按本方向阈值比较，采用精确分数比较后才展示小数。
- 对端 RX 使用对端自己的实采间隔单列，两个方向独立。计数占比用于判断申报阈值，无法把发送和接收采样差直接换成丢包。线缆、速率或计数口径冲突时重新取证。

例如 1,000 Mbps 全双工线缆在 1 秒内 A 端发出 5,000 万八位组，A→B 的 TX 为 0.4 Gbps，计数占比 40%。B 端若发出 2,500 万八位组，B→A 为 20%。方向上限分别核对，不相加为单链路利用率。两个区间最大值也可能来自不同时间。

网页、Excel 和 JSON 分方向显示结果。大于阈值的有效计数保留为定位依据。物理身份、运行窗口和材料冲突触发上层门禁。共享线缆计数包含该端口所统计的全部流量，实际线速占用、瞬时峰值、队列、丢包、GoldenDB 流量归因和故障接管需要现场独立证据。
