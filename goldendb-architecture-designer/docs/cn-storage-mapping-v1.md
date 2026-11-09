# 分区、逻辑卷与共享 LUN 映射

在高级故障材料的 `storageObservations.inventory.mapping` 填写 `schema: "goldendb-cn-storage-mapping-v1"` 和 `nodes`。本阶段从上一阶段已声明的幸存宿主机本地整盘目录出发。整盘资产证据同时需要支持新增的设备层次和连接关系。填写后用 `GoldenDBCnStorageObservations.binding(caseData)` 更新库存与同次观测绑定。旧材料可保留原有整盘观测范围。

## 节点与身份

每条节点提供 `id`、`hostId`、`kind`、`kernelName`、`majorMinor` 及 `backingIds`。ID、设备名和设备号在同一宿主机内各自唯一。直接依赖填同一宿主机的节点 ID。

| kind | 直接依赖 | 额外身份 |
| --- | --- | --- |
| `whole-disk` | 空清单 | `assetId`、主机、设备名和设备号与本地计数目录逐项一致。若可取得整盘 WWID，可填 `wwid` 核对与 LUN 身份的冲突。 |
| `partition` | 一个本地整盘或 multipath 聚合设备 | 底层身份从依赖解析。 |
| `logical-volume` | 一个或多个整盘、分区、multipath 或逻辑卷 | 底层身份对所有分支求并集。 |
| `lun-path` | 空清单 | 填 `wwid`，并加入同一宿主机上的一个 multipath 聚合设备。 |
| `multipath` | 一个或多个 LUN 路径 | 填与所有路径一致的 `wwid`。同一宿主机内一个 WWID 对应一个聚合设备。 |

用 `lsblk`、sysfs、LVM 设备映射和 `multipath -ll` 交叉核对本次现场节点及依赖。各主机使用同一口径的 WWID。审核统一大小写，设备别名、厂商格式与跨命名空间身份需要现场对应证据。Red Hat 将同一 LUN 的多条 SCSI 路径与 DM Multipath 聚合设备区分开。 [Red Hat LVM 多路径设备说明](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/10/html/configuring_and_managing_logical_volumes/troubleshooting-lvm)

同一整盘的两个分区可以同时作为一个逻辑卷的依赖，其底层身份清单只列一次该整盘。同一 WWID 在两台宿主机各登记两条路径时，报告得到一个 LUN、两组主机挂接、每组两条路径。若故障情景只有一条剩余路径，按实际声明记录一条，路径冗余状态仍待验证。 [Red Hat DM Multipath 说明](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/9/html/configuring_device_mapper_multipath/index)

## 观测口径

既有 `observations` 仍须逐项对应本地整盘。分区、LVM、聚合设备和 LUN 路径只参与拓扑核对。在同一层使用本地整盘计数可避免将别名层再次加总。此处沿用 Linux 读写完成计数和扇区统计定义。 [Linux 内核块设备统计](https://docs.kernel.org/block/stat.html)

当前审核要求每个幸存宿主机都有原阶段可核对的本地整盘清单。仅用共享卷启动的宿主机、单路径直连 LUN、RAID、thin 共享池与跨层性能关系需要后续专项口径。映射结果只核对声明的依赖与身份。共享容量、共享吞吐、路径切换和生产验收须补独立证据。

循环、悬空或跨宿主机引用、重号、重复聚合、孤立路径和混入其他 WWID 会触发冲突。输入最多 2000 节点、8000 依赖，底层身份展开最多 20000 项。缺资料、超限或上层观测失效时撤销映射正向结论。

导出的“存储设备映射”列包含层次、底层身份和本地整盘计数范围。Excel 对较长的清单显示前 8 项及总数，完整底层身份和挂接清单保存在 JSON。
