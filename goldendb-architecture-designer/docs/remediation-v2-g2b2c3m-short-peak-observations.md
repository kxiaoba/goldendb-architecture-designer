# G2b2c3m 短区间与设备高水位修改记录与验收

2026-11-08。开发前核对本地 HEAD `7be3065`，364 个源码文件与 G2b2c3l 验收快照逐项一致。

## 实现

- 选择已核对的物理发送端相邻原始区间，细采样首末计数精确对账。检查采样间隔、时钟误差、缺测和计数世代，分别显示最大短区间平均值及时间误差下的保守下界。
- 将同口径队列硬件高水位绑定到清理与读取窗口，核对计数世代、清理后基准、边界占用及水位。历史水位及跨窗读取不能支撑当前结论。设备支持和读取后是否清零必须查具体平台资料。 [OpenConfig QoS 模型](https://github.com/openconfig/public/blob/master/release/models/qos/openconfig-qos-interfaces.yang) · [Juniper 队列峰值读取](https://www.juniper.net/documentation/us/en/software/junos/cli-reference/topics/ref/command/show-interfaces-queue.html)
- 细采样缺测与高水位缺测分别处理。材料冲突及上层失效撤销对应结论。网页、Excel 和 JSON 同源，回填模板保留填报。
- 更高水位仅说明清理窗口的申报峰值高于边界采样及清理基准。微突发事件起止、阈值、丢包和生产能力需分别取证。 [Cisco 微突发事件与平台限制](https://www.cisco.com/c/en/us/td/docs/dcn/nx-os/nexus9000/103x/configuration/qos/cisco-nexus-9000-nx-os-quality-of-service-configuration-guide-103x/m-configuring-microburst-monitoring.html)

## 验收

- 5825 项检查通过，204 个 JavaScript 文件语法检查通过。新增 34 项专项检查，故障页 158 项检查覆盖采样缺口、清理与边界冲突、实际下载、上层撤销及 390/875/1600 像素宽度。
- 9 个前后组网模型一致。60 台用例为 212 个组件，既有验收口径下分片主分布最大差值为 1。实际部署矩阵合并、样式及行高检查通过。
- 102 份实际 Excel 完成 ZIP 与错误单元格检查。新增 3 份 Excel 共 14026 格逐格一致。对下载 JSON 用独立分数运算复算区间均值、下界及水位边界。原生 Office/WPS 全页渲染仍为开放项。
- 本次使用合成数据。现场时钟精度、设备高水位清理、真实微突发事件及生产运行能力需现场取证。

## 续接

继续 G2b2c3 的复制积压证据，先绑定同次源端与各幸存副本的生成/接收/应用进度，区分延迟、积压量、速率及缺测，随后核对网络、存储、服务与复制的共同瓶颈。设备事件阈值、微突发起止、真实丢包及原因、流量归因、实际线速占用、LACP 实际分发、隧道封装与切换仍需现场证据。纯共享卷宿主机、直连单路径 LUN、RAID、thin 池、共享容量和吞吐待实测。现场原始材料真实性、GTM 厂商版本指标、逐事务 GTID、DN-app-外部副作用一致性及真实演练仍待核对。机架/电源/城市/组合故障、跨设计/规格复用、受控候选、应用前核验保留。全部 16 项及 G1/G2-G4/c2a3/c2b/网络/R18/V4/S03/Office/P05/P06 保留，银行分级暂缓。上次推送具体目标确认仍待处理。使用当前本地 HEAD 7be3065，勿重跑已完成批次或覆盖后续变更。
