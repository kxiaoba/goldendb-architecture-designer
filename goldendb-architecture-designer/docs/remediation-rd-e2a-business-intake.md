# RD-E2a：业务调研字典、JSON模板与只读预检

日期：2026-11-18。对应完整计划RD-13 / RD-E。本批只完成规范化业务声明、模板和只读预检，**未接入XLSX解析、完整输入映射或确认应用**；整体生产验收不变。

## 如何使用

主工具顶部“业务调研模板与预检”在新页打开，保留当前规划页。下载空白JSON模板，按业务逐个填写；复制租户记录时修改稳定tenantId，同名业务可以保留。示例仅为合成数据，页面提供“合成填写示例（非现场）”。

导入后，先看错误/待补及字段路径；每项含释义与收集方法，最多先显示5项，其余按需展开但全部保留。容量、前端TPS/QPS、DN本地指标和跑批状态分别显示。形态及时点在页面用中文说明，文件保留精确枚举值。保存有效调研JSON可留待下次补齐，预检报告与调研文件使用不同schema，不能互相冒充。

“有效”仅表示本模板结构和当前已填字段未出错；null或unknown仍可保存为待补，未适配的TiB、缺来源或手工意图缺项不会被当作可应用。来源声明也不等于真实采集核验。预检文件不是完整规划备份，不包含全部高级参数、硬件和证据；原规划包仍应单独保存。

## 冻结契约v1

根字段：`schema=goldendb-business-intake-v1`、`kind=business-demand`、`tenants`；可选`project`的id/name仅为元数据。根与每个对象均使用白名单，未知字段不静默忽略。业务租户必要结构为tenantId、name、capacity、online、batch；shape及intent可选。单份声明不执行跨集群拆分或合并。

| 组 | 核心字段 | 规则 |
|---|---|---|
| 身份 | tenantId / name / shape | ID唯一、精确保留，不裁切ID空白、不按显示名称合并；shape只是形态意向，不指定V6/V7/Lite |
| 容量 | basis / unit / table / indexPercent / replicaLog / plannedTotal / externalBackup / plannedYears / source | unit决定容量数值单位；current填当前表、索引比例和随每份副本日志，planned仅填已含增长/索引/日志的目标单份总量，两种口径不叠加；独立备份分列 |
| 联机 | basis / tps / qps / dnLocalTps / dnLocalQps / source | 四种指标独立，不以固定SQL/事务比换算，不把前端事务直接均摊成DN本地负载；QPS<TPS不设无条件错误 |
| 跑批 | state / basis / transactionTotal / sqlTotal / totalWindowSeconds / source | none需明确无跑批；present收集事务和SQL总量及完整窗口，不直接换算在线能力；unknown不能默认none |
| 可选意图 | cnSpec / cnCount / dnSpec / dnGroups / replicas | spec用mode、物理cores、标称memoryGB；数量与规格意图分开；CN数量是每生产中心；自动所附数值、手工0和缺项均保留并提示适用性 |

所有未知量用null或明确unknown；**0不是未知**，0年目标期和0备份等原值可保存，不强行改为0.1或默认20。负数、数值字符串、非有限数、转换后失真的数、重复键/ID、不支持schema/kind与矛盾口径形成错误。索引比例允许超过100%。副本count含主、不等于选票；没有7的产品式上限。

单位TB与TiB不互换，预检保存原单位并标明TiB到现有TB入口未适配。memoryGB沿用当前界面标称GB，不能作为GiB换算或实测资源证据。例中24C/384GB只是手工意图；能否放入主机预留后的可用资源要另算，不能因预检有效就判主机可行。0个CN同样须按准确产品模型重核。

未知时点不套增长；planned保留已含增长的数值，当前表量与目标总量同时填写会阻断，不能猜一个。批量作业的依赖、不同截止/重叠、效率与共享DN/GTM还需后续专项模型，总量字段齐全不证明跑批窗口可达。

页面“字段说明与采集方法”共28行，是本版本字段字典；每个字段均给单位/选项与收集或计算方法。TPS使用相应事务计数增量与窗口，SQL执行计数独立统计；本页不执行增长、容量、性能或主机数量计算。

## 影响与保护

新增business-intake.js、business-intake-ui.js、business-intake.html、两个版本化示例和核心/页面测试；主页面仅增加新页链接，复用现有独立页样式。Sizing、落位、默认值、精简/完整Excel、生产证据与生产门禁代码未改。

严格按原始字节读取UTF-8，不用File.text的替代字符解码；复用严格JSON读取器，拒绝重复键和代理字符问题，按原十进制检查数值转换是否失真。不执行表达式、不使用原型继承查找，不接受通过标记。单文件512KiB、100租户及原解析器深度/节点保护均为工具保护，不是厂商容量限制；超限不截断后继续通过。

错误或重新选文件立即撤销旧预检，保存无效文件按钮禁用；清空、新文件优先于旧异步读取。DOM使用textContent，异常名称和来源原样保存为JSON文本，不执行HTML或公式。数据、输入及localStorage保持不变的主页面已做逐项快照比较。所有canApply、canDeploy、productionApproved固定false。

## 验证与存档

311项语法、74组核心回归（新增38项核心用例）；30组页面341项检查（新增10项），最终复跑预检、精简Excel和生产门禁。实际7份新增JSON下载经独立Python读取，核对空值、四指标、容量分项、TiB/零年限、24C/384GB意图、8 Group/8副本、字面恶意文本与禁止应用标记；保存恢复无字段丢失。

既有45份实际Excel、135,191格保持一致，60台212组件保持。390/875/1440截图和本地长表滚动已检查；稳定字体及绘制后取图，避免重排中的截图片段。完整源码、补丁、证据、前后哈希和续接点保存于本批输出目录，以checkpoint最终状态为准。

## 下一阶段：RD-E2b1

先完成**规范化调研到现有输入的纯映射与差异预检**，再考虑确认应用。不得直接Object.assign整个导入对象或逐项覆盖页面。

1. 准确绑定当前产品/构建、入口、业务ID与当前全局设置。调研文件没有这些依据，不能替用户选产品、增长、硬件或标定。
2. 目标容量只映射到businessPlannedDataTb，当前容量分量分别映射dataTb/dnIndexPercent/dnTenantLogTb；保留原单位，TiB未适配不得写入TB字段。将当前/目标时点传到businessDataBasis与businessOnlineLoadBasis，避免再次增长。
3. TPS/QPS分别映射transactionTps/qps与dnLocalTxnTps/dnLocalQps。**现工具businessDemandSource为一项，新声明有容量/联机/跑批三项来源，须增加来源保留机制，不能互相覆盖或拼接后丢失字段归属。**
4. 当前存在换算/双维及不同跑批模式，不支持的数据只报缺口，不默默切换模式或清空原高级参数。手工数量和规格分别映射对应manual标记，自动/未指定不得强制覆盖现有值。
5. 在副本数据上算预检和差异，列出影响、缺标定/硬件和适用性，检查当前页面版本是否已变；全部成功后才允许后续阶段一次确认应用。错误保留原方案，已有生产证据必须按新设计重新绑定，不能沿用旧通过。

XLSX模板/安全解析另分批：解包尺寸、行列、公式/外链与ID/版本按文本等保护先定，再接同一规范化模型。本批JSON工作不意味着RD-13全部完成。RD-12全场景交付、RD-14三场景金标准、RD-D6d2b的准确构建原生语义、DRSP/BOM/IO/接管/RPO/RTO/回切、RD-D5及所有旧未关项继续开放，未生产验收。

## 调研依据

按用户要求先检索并阅读GitHub [Ajv官方schema文档](https://github.com/ajv-validator/ajv/blob/master/docs/json-schema.md)，对照[JSON Schema官方object说明](https://json-schema.org/understanding-json-schema/reference/object?highlight=additionalproperties)的required、additionalProperties和null与缺失区别。本项目使用显式小型预检器，不声称符合完整JSON Schema标准，未复制Ajv代码，也未新增依赖。以上仅为数据契约依据，不是GoldenDB厂商行为证明。
