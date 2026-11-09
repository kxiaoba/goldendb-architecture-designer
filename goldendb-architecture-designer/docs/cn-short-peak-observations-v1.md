# 短区间与设备队列高水位取证

在故障情景 `cnEnvelope.failover.cases[n].shortPeakObservations` 中填写。版本为 `goldendb-cn-short-peak-observations-v1`。此节可选。回填模板保留已有填报。

## 对象与同步

| 字段 | 填写方法 |
| --- | --- |
| `run` | 原样复制本情景 `sharedLinkObservations.run`。 |
| `evidenceIds` | 引用双端计数中已有的网络、容量证据。证据须包含实际采集时间基准、误差估计、原始计数、硬件型号及软件版本、队列标识、清理与读取操作和输出。 |
| `windows[n]` | `cableId`、`fromPortId` 对应已核对的物理发送端，`windowStartMs`、`windowEndMs` 选该端两个相邻的原始申报边界。可只提交需要复核的区间和队列，覆盖结论限于所列对象。 |
| `maxIntervalUs` | 填本次允许的最大细采样间隔，须小于所选原始实采区间。至少拆为两个短区间。 |
| `maxTimingErrorUs`、`timeErrorUs` | 前者是项目允许的每点偏差预算，后者是实采时刻与真实时刻的绝对误差上界。误差估计应涵盖时钟、采集延迟和时间戳精度。 |
| `binding` | 核对原始记录后用 `GoldenDBCnShortPeakObservations.binding(caseData, material)` 生成绑定。 |

`boundaryUs` 与 `observedUs` 均从所选原始窗口的**发送端首个实采时刻**起算。首尾必须分别为 0 和该端原始实采跨度，且首尾 TX 累计八位组精确相等。所有采样使用与原始计数相同的物理计数和 `epoch`。使用无符号 64 位十进制字符串。禁止用粗粒度平均值插值生成细采样。

每点满足 `|实采偏移 − 申报偏移| + timeErrorUs ≤ maxTimingErrorUs`。相邻申报边界大于两倍偏差预算，相邻实际间隔大于两倍实采误差，两类间隔都在申报上限内。缺测点只填写 `boundaryUs`、`state: "missing"` 和 `reason`。缺口、重置及对时不足会撤销该窗口的速率读数。

```json
{"boundaryUs":5000,"observedUs":5000,"state":"observed","epoch":"switch-epoch-12","txOctets":"9007199254803493"}
```

- 短区间平均 TX Gbps = `Δ八位组 × 8 ÷ (实采微秒差 × 1000)`。
- 时间误差下的保守均值下界 = `Δ八位组 × 8 ÷ ((实采微秒差 + 2 × timeErrorUs) × 1000)`。各区间取最大值，仍然是区间平均的下界。若该下界已高于协商线速，复核计数和时间基准。
- 例中 20 ms 原窗口内有四段 5 ms 细采样。原窗口平均 0.4 Gbps，细采样的最大平均为 0.6 Gbps。两值可以同时正确。

## 设备队列高水位

每个 `watermarks` 项填写对应的 `queueId` 和 `basis: "reset-scoped-hardware-watermark-bytes"`。先核对该端口的出口队列采样和设备支持。使用设备提供的原始清理、读取记录建立 `beforeEpoch`、`clearEpoch`、`readEpoch`，清理前后的世代须不同，终点读数须属于清理开启的世代。

`clearOffsetUs` 为 0，`readOffsetUs` 为所选原始实采跨度。二者使用同一设备时间基准，证据须交代读、清和边界快照的顺序，排除中途的重启、重配及额外读取或清理。对于读取后清零的设备，末端填**读取结果所属的世代**。开窗操作返回的上一窗口峰值不能当作 `afterClearBytes`。无法证实作用范围或清理后基准时留作待补。OpenConfig 的 `max-queue-len` 给出最大观测队列长度，清理方式和采集窗口需要具体平台资料。 [OpenConfig QoS 模型](https://github.com/openconfig/public/blob/master/release/models/qos/openconfig-qos-interfaces.yang) · [Juniper 队列峰值读取语义](https://www.juniper.net/documentation/us/en/software/junos/cli-reference/topics/ref/command/show-interfaces-queue.html)

`afterClearBytes` 和 `highWaterBytes` 均为 64 位字节字符串。硬件高水位低于清理后基准或同口径边界采样即冲突。高于二者时，仅报告“高于边界采样及清理基准”。微突发起止、持续时间、真实丢包与生产能力需要另有设备事件、阈值、时间戳、有效覆盖及现场验证。 [Cisco NX-OS 微突发事件模型及平台限制](https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus9000/103x/configuration/qos/cisco-nexus-9000-nx-os-quality-of-service-configuration-guide-103x/m-configuring-microburst-monitoring.html)
