# V2 G0/R1d：声明压测能力档案与产品绑定 v1

2026-11-02。当前为高级技术材料接口；没有替换首屏或原求解器。档案是可检查的声明，不是经认证的容量库，不自动推荐规格，也不批准生产。完整V2的简版输入、候选求解和生产验证仍待后续阶段。

## 本批解决的问题

同样24核384GB的实例，CPU型号、NUMA/虚拟化、盘网、SQL和事务模型、数据规模、并发、延迟目标、混跑及故障条件不同，能力不能互相套用。为后续计算保存可追溯、可失效的记录；保留原始和安全能力口径，防止重复扣减或暗含线性扩展。

复用既有九项版本支持声明（deployment、dn、gtm、management、cn、cohosting、operations、platform、network），额外绑定明确产品身份。没有根据通用经验填入厂商最大副本数、管理组件数或每核吞吐表。

|design.productId|本工具含义|本批边界|
|---|---|---|
|goldendb-v6|GoldenDB V6产品系列|不推断指定小版本支持何种形态、副本、Team或混布，仍须九项支持资料|
|goldendb-v7|GoldenDB V7产品系列|单分片不自动识别为Lite，也不自动转换组件模型|
|goldendb-lite-v7|GoldenDB Lite V7独立产品|当前适配器没有独立组件/部署模型，明确阻断；这是工具未实现，不是厂商不支持|

准确版本/补丁逐字匹配，已识别主号与产品矛盾时阻断；不能解析的版本写法标未评估，不猜版本，也不要为通过校验而擅自改写真实版本。旧材料productId缺省/null保持兼容，但不能形成完整新能力档案。

官方将GoldenDB V7与GoldenDB Lite V7列为不同产品，产品页明确Lite集中式定位：[中兴官方公告](https://www.zte.com.cn/china/about/news/20260527C2.html)、[官方产品页](https://www.zte.com.cn/china/solutions_latest/goldendb.html)。它们不能证明任意目标补丁、硬件、混布或副本拓扑受支持。

## 下载、填写、导入

1. 在对应业务/反推/固定入口生成当前规划。高级材料区“下载当前能力档案模板”下载完整评审JSON，通过原“导入评审JSON”入口检查。已有材料仅复制到下载文件，原内存材料不改写。
2. 完整填写design的产品、准确版本/补丁、设计ID/修订和环境；补齐实际库存/平台、物理故障域、网络连接及证据。productId填写后，deployment支持声明configuration也须包含同一productId，重新核验九项声明。更新绑定不代表支持已核验。
3. capacityProfiles.productId和targetVersion必须与design一致。configuration应取当前工具模板，不用空对象替代，也不能仅为消除错误覆盖旧配置。未登记产品/版本时模板保留null；这是待补材料，不是有效标定。
4. records按真实测量结果填写，每次测量单独一条；引用外层evidence中capacity（正常及故障容量）类别的证据ID，不能写虚构performance类别。外层继续检查设计/修订/环境、摘要、日期、有效期、失败结论等。
5. 规划、组件清单、设计修订/环境、硬件/OS、物理映射、网络变化会使旧configuration失效。重新测试或独立评估适用性后才更新，不能把旧档案机械套到新设计。

模板保守绑定当前整个设计，包含entry、design标识/修订/环境、snapshot、capabilityFacts、components、infrastructure、topology、connectivity。它不是可跨机型复用的候选规格档案；后续需独立版本化候选模型及应用接口。若当前材料本来过时，下载档案模板不会悄悄修复外层旧快照或旧支持声明，导入时仍报错。

## records字段与采集方法

以下为结构示意，不能作为真实厂商标定：

```json
{
  "id": "CAPACITY-1",
  "component": "online-cn",
  "scope": "single-instance",
  "scenario": "normal",
  "measurement": {"instanceId": "当前CN实例ID", "unavailableHostIds": []},
  "workload": {"sqlModelId": "脚本/业务模型文件及版本", "dataValue": 3, "dataUnit": "TB", "concurrency": 64, "durationSeconds": 1800},
  "rate": {"unit": "db-tps", "basis": "raw", "value": 10000, "factor": 0.7},
  "observed": {"p95Ms": 5, "p99Ms": 10, "errorRatio": 0},
  "acceptance": {"maxP99Ms": 20, "maxErrorRatio": 0.01, "minDurationSeconds": 600},
  "evidenceIds": ["外层真实capacity证据ID"],
  "limitations": "SQL/事务/混跑、统计区间、预热、重试、故障注入与测量限制及失效条件"
}
```

所有示例数字仅是自动化合成测试数据，不是生产建议。

|字段|填什么、如何收集|主要约束|
|---|---|---|
|id|本次测量唯一标识|非空、不重复|
|component|online-cn联机、batch-cn批处理、dn、mixed混合|批处理不自动等同分析型，mixed仅能整体范围|
|scope|single-instance单实例；whole-design当前完整配置下的组件层/混合测量|单实例必须引用当前对应CN/DN；整体instanceId为null，不能由单实例乘N得出|
|measurement.instanceId|从当前组件目录复制真实测量实例ID|类型匹配、ID唯一，不能在失效主机上；不能代表所有异构实例|
|scenario / unavailableHostIds|normal、host-loss、site-loss、city-loss；按注入记录填失效主机|正常为空；host-loss本协议恰好一台；site-loss须为拓扑同一DC全部主机。城市域尚无独立映射，city-loss标未评估，region不自动当城市|
|sqlModelId|脚本仓库、SQL样本、业务模型的明确版本定位|附件应含SQL/事务混合、读写比、热点/分片键、跨片、参数/驱动、重试和混跑定义；只填名称无法认证正文|
|dataValue/dataUnit|测量时数据规模，明确TB或TiB|不自动换算为索引、日志、备份空间；DN容量净口径另行评估|
|concurrency|测量并发会话/执行器数量；在SQL模型中说明定义|正的安全整数，连接池上限不自动等于实测并发|
|durationSeconds|预热后本次统计区间秒数|正数且不小于声明最小时长；预热/故障恢复过程另在证据说明|
|rate|同统计区间内成功完成吞吐；单位明确|online-cn只接受db-tps/sql-qps；DN另可group-work/s；batch/mixed另可business-work/s、bytes/s。业务笔数不自动等于数据库事务|
|basis/factor|raw原始测量能力；safe已含安全余量|raw必须提供0<factor≤1；safe的factor必须null，防止重复扣减|
|p95Ms/p99Ms|负载发生器记录的成功请求延迟分位|0≤P95≤P99；注明含重试/排队与采样方式。TPS本身不能推导P99|
|errorRatio|同区间失败率，按统一分母计算|0到1小数，0.01表示1%；失败/超时/重试统计定义在证据中固定|
|acceptance|业务目标最大P99、最大失败率、最小时长|目标为人工声明，尚未自动绑定业务SLO；不能证明目标合理。任何已知超限均阻断，不被另一通过项抵消|
|evidenceIds / limitations|真实报告/原始日志/脚本、摘要和适用边界|引用存在且唯一，同版本，capacity类别；失败/不支持阻断；未确认保留未评估|

必要公式只有：raw安全能力=原始能力×factor；safe安全能力=输入值。发现非有限数、溢出或下溢不得提供可用能力。这里只核对声明记录，未实现N台线性扩展、效率e(N)、业务到DN本地负载映射、热点消除、故障选主或RPO/RTO认证。

## 状态与输出

- 缺项、城市域未建模或支持资料不齐：未评估；已知不匹配、失败或矛盾：阻断。
- 全部声明完整时显示“声明档案完整待核验”；authenticated=false、appliedToPlanner=false、canDeploy=false。任一记录有问题，模块rates清单整体为空，不供后续误选；其他记录可保留各自的声明值供排查，外层阻断不被它们抵消。
- 九项支持声明齐备仍不等于认证。门禁整体最多“待独立核验”，文件正文、签名和真实性未自动读取/认证。
- 页面、固定JSON/HTML和两入口Excel摘要展示同源档案行；SVG保留同源整体门禁摘要与原组网，不把压测明细变成新拓扑。导入不修改原公式、规格、落位或保存草稿。
- 外层JSON4MiB；档案最多100条，每记录最多20个不重复证据ID；完整有限JSON、未知字段、稀疏数组、自报verified/approved均检查。超过限制给出错误，不忽略尾部记录。

## 方法来源与后续任务

GitHub先查[PostgreSQL官方pgbench源码](https://github.com/postgres/postgres/blob/master/src/bin/pgbench/pgbench.c)，并核对[官方pgbench文档](https://www.postgresql.org/docs/current/pgbench.html)：自定义事务脚本、并发、数据规模、时长、失败与重试影响吞吐解释。仅借鉴测量记录方法，未复制代码，未把PostgreSQL指标或TPS移植到GoldenDB。协议的factor、分位目标及记录上限是本工具设计，非厂商标准。

下一阶段：把已审查的声明契约演进为可复用、可信的候选规格档案与适用范围，建立业务TPS/数据库事务/SQL/每Group本地工作量映射；支持分发键热点、CN批处理e(N)、混跑与故障剩余能力，再迁移实际求解。首屏精简/采集、唯一主机BOM、Excel矩阵、真实扩容、Lite和DRSP仍按完整V2计划推进。完整生产交付还需指定版本压测、故障/恢复/回切、网络/备份/安全及独立验收。
