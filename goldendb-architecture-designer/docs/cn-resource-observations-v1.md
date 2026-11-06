# 同次联合资源观测 v1（G2b2c3d）

2026-11-06。适用当前方案的一次明确主机/整DC故障声明。普通业务表单无新增必填，不改变CN/DN容量公式、物理台数、落位或主分散。新增的是资源观测资料的条件核对，不是GoldenDB厂商性能参数、自动扩容器或生产认证。

## 填什么、怎么收集

高级“故障追赶/服务模板”的每个用例可补resourceObservations。保留旧材料；未知用null/空数组，不能填0冒充已测。先完成同次CN数量点、DN/GTM联合服务、联机追赶和跑批账本，再生成binding；同次资料变更后旧绑定失效，需要重新演练，不能只改绑定借用旧结果。

运行程序接口：`GoldenDBCnResourceObservations.binding(context, material, case)`。绑定当前方案/版本/基础设施、完整故障集合/分流/联合工作负载、选定请求/数量点/能力档案、环境运行、证据元数据和恢复账本；不含自身resourceObservations避免递归。绑定只是防误用快照，不是数字签名或报告真实性认证。

每个幸存规划主机七项，每个选定服务DN两项，须恰好覆盖，不允许遗漏、重复、失效主机或其他租户代替。管理/备用主机也在幸存主机范围内。资源极值需要实际物理主机库存，不能以规划规格代替实物。

| 指标/单位 | 填写含义 | 收集/计算方法及限制 |
|---|---|---|
| cpuNonIdlePct / % | 每个区间主机平均非idle占比最高值，上限 | 使用同一CPU集合的CPU计数器增量：100×(1−Δidle/Δtotal)，CPU计数口径须排除重复的guest记账并在采集器侧验证；包含iowait等非idle时间，不叫纯计算利用率。多核结果0—100%，不累加成N×100%。|
| memoryAvailableGiB / GiB | 区间MemAvailable最低值，下限>0 | Linux实际MemAvailable字节/2^30，不用多个进程RSS相加，也不把MemFree等同MemAvailable；缺指标须标未评估。值及下限不得超过真实物理内存。|
| ioTotalIOPS / IOPS | 区间同时间读写合计速率峰值，上限 | 在明确同一物理设备集合上算Δ(read completed+write completed)/Δt，再取区间峰值；不把逻辑卷和底层盘重复相加，不相加各自不同时刻的读峰/写峰。阈值来自匹配读写比例/块大小/队列深度/延迟的实测混合能力。|
| ioTotalMiBps / MiB/s | 区间读写合计吞吐峰值，上限 | Δ(read bytes+write bytes)/Δt/2^20；与上项使用相同设备集合与同时采样，不用MB/s冒充MiB/s。|
| ioP99Ms / ms | 每区间IO延迟P99的最高值，上限 | 使用经确认的IO时延直方图/追踪工具；不能由diskstats平均await推算P99，不能平均各盘或各区间P99。无可靠P99时留空。|
| networkTxGbps / Gbps | 区间实际TX速率峰值，上限 | Δ发送字节×8/Δt/10^9，明确有效物理口/bond/VLAN统计层，避免叠加重复。上限来自路径/共享负载实测可用能力，不能直接用名义NIC带宽。|
| networkRxGbps / Gbps | 区间实际RX速率峰值，上限 | 同上按接收字节算。全双工TX/RX分别比较，不相加后与单向带宽比较；交换机上联/共享链路/丢包重传仍需额外验证。|
| replicationLagSeconds / s | 所选服务DN所属Group的最坏复制延迟峰值，上限 | 从对应GoldenDB具体版本的官方监控/运维接口采集，附Group、所有应采副本及端点清单、采样口径和原始日志。不能移植MySQL/PostgreSQL字段当GoldenDB接口，单副本数值不代表全组；0秒观测不等于RPO=0。|
| lockWaitP99Ms / ms | 所选服务DN区间锁等待P99最高值，上限 | 从匹配版本的真实锁等待事件/直方图采集，记录事务/SQL混合、重试、阻塞链与应用超时口径。无等待的0必须来自真实计数，缺采样不是0。|

每行`limit`是验收阈值，`policyEvidenceIds`引用本案完成状态capacity证据；不默认CPU70%、IO水位或锁/复制延迟阈值。最大类允许有依据的0，内存下限必须正数。来源还须记录版本、硬件、采集集合、并发、SQL、数据规模、块大小/队列深度、时间和负责人；本工具仅核对引用元数据，尚不解析/认证原始报告。不能通过放宽阈值或降低输入负载掩盖故障能力不足。

## 最小结构

```json
{
  "binding": null,
  "run": {"id": null, "start": null, "end": null},
  "evidenceIds": [],
  "maxSampleGapSeconds": null,
  "metrics": [{
    "targetType": "host",
    "targetId": "填写模板给出的实际主机ID",
    "metric": "cpuNonIdlePct",
    "unit": "%",
    "limit": null,
    "policyEvidenceIds": [],
    "samples": [
      {"startSeconds": 0, "endSeconds": 30, "value": null},
      {"startSeconds": 30, "endSeconds": 60, "value": null}
    ]
  }]
}
```

这是字段说明，不是完整可通过材料，主机/DN行数及时间以模板和真实run为准。run必须与全部CN/DN/GTM联合测量完全同ID/UTC起止；每行2—1000个严格连续区间，首段从0开始、末段恰好完整run时长，无重叠/缺口/重置；各区间值是对应时段最大值或内存最低值，不能用区间末瞬时值冒充。`maxSampleGapSeconds`明确最大聚合区间，须有演练依据；更细采样才能发现瞬态，声明区间连续仍不能证明底层原始采集无缺口。

同一用例最多1000指标行/10000区间，全部用例合计10000区间及原4MiB材料上限；超限不给部分正向值。元数据有效不代表设备/链路/副本完整性或报告真实。

## 核对与输出

逐指标：max(区间峰值)≤上限；MemAvailable用min(区间最低值)≥下限，边界包含等号。不插值，不平均P99，不由CPU百分比线性缩放核数。一个指标缺失/超限则本用例全部资源正向极值撤销，保留异常及修正建议。已知错误进一步按原上层机制撤销故障能力和原始JSON正向结果；结构未知也撤销嵌套观测。

页面显示每个用例摘要和前三条缺口，Excel“联合资源观测”列全部指标和全部异常，JSON同源。普通无故障用例不加空表。`declarationsMatched=true`只指明确范围声明条件满足；`resourcesValidated/authenticated/canDeploy/canRecover/appliedToSizing`始终false，覆盖矩阵resourcesStatus仍未评估。不得写成“联合资源容量已验证”或“可以直接生产上线”。

还需真实设备/链路/全副本清单完整性、原始报告/日志真实性、复制积压/重传/共享路径/热点压力与业务SLO关联验证，逐GTID/DN-app-外部副作用一致性、机架/电源/城市/组合故障与实地演练。后续再处理跨规格复用及候选应用前验证。无真实测量，不能承诺CN或DN规格足以直接上生产。

## 本轮核对的主要依据

- [Prometheus node_exporter 官方GitHub](https://github.com/prometheus/node_exporter)：cpu、meminfo、diskstats、netdev采集器及设备筛选。只借鉴公开采集分类，不将其视为GoldenDB监控插件或延迟P99来源。
- [Google SRE：Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/)：延迟、流量、错误、饱和度共同观测，以及尾部延迟/资源压力原则。未从该资料移植统一硬件阈值。

本工具契约和预算是本地实现约束；合成测试证明核对器行为，不是厂商实测或生产验收。
