# 故障情景网络接口与共享链路映射

在高级故障材料 `cnEnvelope.failover.cases[n].networkMapping` 录入本次故障观测所用接口和有向底层路径。缺少这段材料时，原计数、规划和导出保持原口径。新增清单与联合资源观测使用同一运行 ID 和窗口，物理目录与目标版本一致。网络证据须关联到本故障情景。

| 输入 | 录入及核对方法 |
| --- | --- |
| `run` | 原样复制本情景 `resourceObservations.run` 中的 `id`、`start` 和 `end`。 |
| `evidenceIds` | 引用本情景已关联、类别为 `network` 且状态为 `pass` 的资料 ID。保留采集时刻、主机接口状态、交换机端口和路径来源。 |
| `interfaces` | 每行填写唯一 `id`、幸存 `hostId`、`kind`、直接下层 `lowerIds`，以及下表中的类型字段。ID 是本情景引用键。 |
| `uses` | 填写唯一 `id`、`interfaceId` 和 `pathId`。路径来自 `connectivity.routing.physical.paths`，必须从对应底层物理口出发。每接口上同一有向路径只填一次。 |
| `binding` | 核对证据后用 `GoldenDBCnNetworkMapping.binding(caseData, context, material)` 生成快照对象。接口、使用项、物理目录或窗口变化后重新核对和生成。快照用于一致性检查。 |

| `kind` | 直接下层及字段 | 现场收集 |
| --- | --- | --- |
| `physical` | `lowerIds: []`。填与本主机唯一对应的 `portId`。 | 用 `ip -d link show`、物理网卡与 LLDP 记录核对。 |
| `bond` | 至少两个同主机物理成员。填 `mode: "active-backup"` 或 `"802.3ad"`。主备填 `activeMemberId`。 | 保存 `/proc/net/bonding/<接口>` 和交换机端口聚合状态。 |
| `vlan` | 一个物理口或 bond。填 `vlanId` 1–4094。 | 通过 `ip -d link show` 和交换机 VLAN 配置核对下层与标签。 |
| `tunnel` | 一个物理口、bond 或 VLAN 作为底层。填 `tunnelType: "vxlan"` 或 `"gre"`。 | 保存隧道配置和观测路径。检查底层出口与路由。 |

主备 bond 只沿声明的活动成员核对路径。802.3ad 只按清单中状态为 up 的成员判断可申报的物理出口。实际 LACP 分发状态、哈希与单流速率需要分别验证。 [Linux bonding 文档](https://docs.kernel.org/networking/bonding.html)

VLAN 和隧道逐层追溯到同一物理端口集合，避免将多个接口名称当成额外物理出口。路径使用项填写隧道**底层**的单段二层有向路径。跨路由或 ECMP 的多段底层路径、嵌套 VLAN、封装开销及端到端 MTU 留待独立核对。 [Linux VXLAN 文档](https://docs.kernel.org/networking/vxlan.html)

## 可复制结构

```json
{
  "schema": "goldendb-cn-network-mapping-v1",
  "run": {"id":"演练运行ID","start":"运行起始时间","end":"运行结束时间"},
  "evidenceIds": ["同情景网络证据ID"],
  "interfaces": [
    {"id":"nic0","hostId":"主机ID","kind":"physical","lowerIds":[],"portId":"物理口ID"},
    {"id":"app-vlan","hostId":"主机ID","kind":"vlan","lowerIds":["nic0"],"vlanId":220}
  ],
  "uses": [{"id":"用项1","interfaceId":"app-vlan","pathId":"已登记的底层有向路径ID"}],
  "binding": null
}
```

模板导出会保留已录入的映射。源数据未核对前保留 `binding: null`，页面显示待补充。网页显示声明状态、已列共享方向数与异常。Excel 列出物理出口和同向共享线缆，JSON 保留完整引用。两个使用项若分别走同一线缆的相反方向，各方向独立统计。两个或更多使用项在同一方向经过同一根交换机间线缆，输出一个共享方向。使用项数量仅表示申报的路径关系，重叠业务、并发量和可用带宽均需实测。零仅适用于所列使用项。

未完成项包括 LACP 实际成员状态、共享链路利用率、瞬时峰值、队列与丢包、故障后路径切换、全链路容量与现场生产验收。原有一对一物理网卡区间计数单独核对，避免在不同接口层累加同一流量。
