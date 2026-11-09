# GTM 与现场采集核对

在“故障场景回填模板”中填写 `cnEnvelope.failover.cases[n].fieldCollection`。模板按本场景拓扑列出所有幸存 GTM 及其组和宿主机，涵盖所选服务实例及其他幸存实例。其他实例的实际运行角色以现场记录为准。旧材料可继续省略本节。

| 输入 | 填写与核对方法 |
| --- | --- |
| `run` | 原样复制本情景联合服务及资源观测的运行 ID、UTC 起止。采集端应校时并留存偏差、启动时间和采样间隔。工具只核对提交的窗口。 |
| `maxBucketMs` | 填演练约定的最大聚合区间毫秒数。结合监控采样频率、可接受的盲区和业务变化选取，在采集报告记录依据。 |
| `members` | 核对模板中的实例 ID、组和宿主机。每个实例单列，现场停采的幸存实例仍保留。 |
| `evidenceId` | 引用本次联合资源观测已关联、状态为 `pass` 的 `capacity` 证据。证据档案中保留实例与实际进程的映射、完整采集序列、采样时间和计算口径。 |
| `binding` | 核对原始材料后用 `GoldenDBCnFieldCollection.binding(context, material, caseData)` 生成。更换版本、现场来源或采集数据后重新核对并生成。绑定用于一致性检查。 |

## GTM 进程采集

从运行开始计时，`startMs`、`endMs` 以整数毫秒表示。对同一实例的区间按时间顺序填写，从 0 连续覆盖至结束。各实例可以采用不同的区间划分，工具只计算各自的统计值。这里采用通用 Linux 进程采集口径，实例到进程的映射以项目的 GoldenDB 版本和部署资料核实。 [Linux proc 文档](https://docs.kernel.org/filesystems/proc.html)

| 区间状态 | 必填字段与算法 |
| --- | --- |
| `observed` | 填 `processEpoch`、`cpuTimeMs` 和 `sampledRssPeakMiB`。进程世代可由宿主机启动标识、PID 与进程启动时间确定。CPU 时间用同世代区间两端的用户态与内核态累计 CPU 时间之差，按时钟节拍换算为毫秒。累计值回退、PID 被复用或采样不可对齐时填写缺测。 |
| `missing` | 填 `reason`，例如进程重启、采集断连或证据损坏。指标与世代留空。保留本区间的起止时间。 |

`cpuTimeMs ÷ (endMs − startMs)` 为区间平均 CPU 核当量，按实例取最大值。可明确采集到零 CPU 时间。RSS 使用同一进程口径的采样最大值并换算为 MiB，按实例取最大值。保留采样频率与进程身份。RSS 采样峰值可能漏掉采样点之间的峰值。共享页和同进程线程不能按多实例重复累加。 [Linux 进程统计字段](https://man7.org/linux/man-pages/man5/proc_pid_stat.5.html)

区间缺口、超约定长度、显式缺测或世代变化会让整场 GTM 采集声明保持未评估，数值留空。窗口不一致、错对象、重叠区间或给缺测区间填入数值会触发材料阻断。采集断点是未知数据。 [OpenTelemetry 指标数据模型](https://opentelemetry.io/docs/specs/otel/metrics/data-model/)

一个明确缺测区间的示例

```json
{"startMs":0,"endMs":1000,"state":"missing","reason":"采集代理断开"}
```

一个已采集区间的示例

```json
{"startMs":1000,"endMs":2000,"state":"observed","processEpoch":"bootA-pid123-start100","cpuTimeMs":250,"sampledRssPeakMiB":64}
```

## 查看和使用结果

| 显示范围 | 审核对象 |
| --- | --- |
| 主机汇总、服务 DN | 原联合资源观测中的七项主机指标与两项服务 DN 指标。 |
| 其他幸存 DN | 原逐副本复制观测。 |
| 物理网卡 | 原专用一对一物理网卡区间计数。 |
| 本地整盘 | 原计入主机汇总的本地整盘区间计数。 |
| GTM 进程 | 上述同次运行的所有幸存 GTM 实例进程。 |

网页显示六项核对状态和采集缺口，Excel 可筛选对象和问题，JSON 保留完整审核数据。GTM 进程指标只作诊断，不写入规格模型。六项齐备是材料核对结果。真实采集、共享网络和存储瓶颈、GTM 选主、逐事务一致性和生产放行需要各自的现场证据。
