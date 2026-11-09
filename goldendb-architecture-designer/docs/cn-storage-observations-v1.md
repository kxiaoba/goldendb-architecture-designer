# 本地整盘区间观测

高级故障模板中的 `storageObservations` 与 `resourceObservations` 并列。先准备同次演练的宿主机资源观测，再填写整盘清单、计数和阈值。普通业务表单沿用现有输入。

## 设备范围与来源

| 字段 | 填写方法 |
| --- | --- |
| `inventory.sourceEvidenceId` | 引用当前材料中已通过的 `inventory` 证据。现场核对宿主机、持久设备 ID、设备层次和采集映射。 |
| `inventory.devices` | 每个幸存宿主机至少列一盘。使用资产清单的 `hostId` 和拓扑中的 `physicalHostId`。 |
| `assetId` | 使用现场确认的持久物理盘身份，例如带命名空间的 WWN，或厂商、型号、序列号组合。独立物理盘只能登记一次。 |
| `kernelName` 和 `majorMinor` | 同一主机下的 Linux 整盘设备名及设备号。不同宿主机可以使用相同设备号。每次采样同时记录设备号。 |
| `kind` | 本阶段仅支持 `local-whole-disk`。核对采集节点与物理盘一对一。分区、LVM、共享 LUN 与 multipath 可填写可选的库存映射。软件或硬件 RAID 聚合、远端块卷和共享介质上的多个 namespace 需要专项核对。 |

采集人可从 `lsblk`、udev 和资产清单交叉检查映射。内核设备名与 major:minor 会随重挂复用，需对照持久 ID 和计数代次。只要设备类型或范围未明确，按未评估处理。

## 区间采集和核算

- `schema` 填 `goldendb-cn-storage-observations-v1`。顶层 `run` 与宿主机资源及 CN/DN/GTM 联合服务使用相同运行 ID 和 UTC 起止。顶层 `evidenceIds` 至少引用一项资源观测共同的有效 `capacity` 证据。
- `hostBasis` 填 `listed-local-disks-read-write`，表示宿主机 IOPS 和 MiB/s 峰值对应同一份整盘清单、读写口径和时间桶。IOPS 与 MiB/s 使用相同起止和区间边界。
- `observations` 按设备资产 ID 逐一对应目录。每盘填写 `limitIops`、`limitMiBps` 及 `policyEvidenceIds`，阈值来自相符的读写比例、块大小、队列深度和延迟条件下的实测依据。
- 逐个边界采集 `tSeconds`、`majorMinor`、`counterEpoch` 和四项原始累计计数。首点为 0，末点为运行结束，覆盖宿主机全部区间。 `counterEpoch` 由采集端结合启动标识和设备挂接代次生成。代次变化或任一计数回退时，需要重新采集完整运行。不要从已转为浮点的监控序列恢复原始大整数。
- 从 `/sys/block/<dev>/stat` 同行取得读完成、写完成、读扇区、写扇区，分别填 `readCompleted`、`writeCompleted`、`readSectors`、`writeSectors`。用无符号 64 位十进制**字符串**传入。Linux 此处的扇区口径为 512 字节，和设备实际逻辑或物理块大小无关。读写请求数以该层完成计数为准。 [Linux 内核块设备统计](https://docs.kernel.org/block/stat.html)
- 区间平均 IOPS 等于读写完成计数差之和除以区间秒数。区间平均 MiB/s 等于读写扇区计数差之和乘 512，再除以 2²⁰ 和区间秒数。只计算这四项的读写平均。排队、flush、discard、P99 及应用端事务另行核验。 [Linux 内核 I/O 统计说明](https://docs.kernel.org/admin-guide/iostats.html)
- 逐盘核对阈值。在同一宿主机和同一时间桶内加总计数差，得到宿主机同桶峰值的必要下界。各盘在不同桶的最大均值没有同步关系。
- 在当前情景的资源及设备清单填完后，使用 `GoldenDBCnStorageObservations.binding(caseData)` 生成 `storageObservations.binding`。重新绑定须以当前同次测量为依据。支持每情景最多 2000 盘和 10000 个计数点，全部情景计数点合计最多 10000。

例如在 10 秒内，读完成增 300、写完成增 100、读写扇区共增 204800，则结果为 40 IOPS 和 10 MiB/s。若同一台主机在同一桶内有两盘达到该均值，则同桶宿主机声明峰值至少为 80 IOPS 和 20 MiB/s。

页面列出核对状态和处理提示，Excel 的“块设备区间观测”列最大区间平均值，JSON 保留原始计数字符串和精确比值。缺采集、超过阈值、设备重挂和上层失效时撤销正向明细。当前可核对清单内的声明与必要下界。真实库存完整性、瞬时 I/O、共享存储瓶颈和生产验收需要现场证据。

可选库存映射见 [分区、逻辑卷与共享 LUN 映射](cn-storage-mapping-v1.md)。
