# 有限结构候选求解契约 v1

开始2026-11-03，续做并核验2026-11-04；G2a基础内核。当前业务/反推界面的自动规划**尚未调用此内核**，未新增业务必填项。它从调用者明确列出的有限“规格+实例数量”候选中寻找完整声明主机落位见证；不生成可信吞吐、不自动改变原方案、不批准生产。实际生产规格/数量联立规划仍属G2b及后续。

## 输入与单位

`GoldenDBJointStructuralPlanner.solve(input, {maxNodes, maxChecks})`；浏览器脚本或CommonJS模块可用，当前主页面不自动加载或执行。主机容量须是已经扣好预留的可用预算，不能再次扣相同预留。资源维度为cpu（物理核预算）、memoryGb（GB）、diskTb（TB）；不自动换GiB/TiB或线程/vCPU。

|对象|必要字段与含义|
|---|---|
|根|schema=`goldendb-structural-candidates-v1`、environment=production/poc、candidateSetComplete、hosts、candidates、policy|
|hosts每项|id、zone、pool、capacity={cpu,memoryGb,diskTb}、maxComponents、maxByType={CN,DN,GTM,MGR}；ID只是声明身份，不是已核验物理资产|
|candidates每项|id、instances、expectedCounts={CN,DN,GTM,MGR}；候选可改变实例规格/数量，但必须完整列实例且数量对得上|
|instances每项|id、type、tenantId、groupId、zone、pool、demand={cpu,memoryGb,diskTb}、allowedHostIds；CN可groupId=null，DN/GTM/MGR须有组；CN/DN须有租户|
|policy|tenantIsolation={CN,DN}，每项shared/isolated；maxPerTenant={CN,DN,GTM,MGR}；allowedTypeSets为允许同机的组件类型集合，例如`[["DN"],["CN","GTM"],["MGR"]]`|

所有ID须非空、无前后空格且不重复。组反亲和按类型+租户+组标识；不能把同一Group改成多个ID来规避副本分散。allowedHostIds只允许引用已列主机，空清单表示该实例没有允许目标，不会自动放宽约束。

资源接受0至10^9的有限非负数，CPU/内存需求须大于0。null/缺项是未知。支持最多6位小数，以BigInt的10^6固定精度进行精确预算比较；超过精度返回未评估，不把小缺口四舍五入成0，也不擅自向下取需求。源数据如果是GiB或不同口径，必须先有明确换算依据，不能仅改字段名。

## 有效的纯结构算例

下面为合成资源代数，不是GoldenDB规格/吞吐或生产支持建议。相同租户两个生产CN必须分开到两台声明主机；候选是否有业务能力，另行核验。

```json
{
  "schema":"goldendb-structural-candidates-v1",
  "environment":"production",
  "candidateSetComplete":true,
  "policy":{
    "tenantIsolation":{"CN":"shared","DN":"shared"},
    "maxPerTenant":{"CN":1,"DN":4,"GTM":4,"MGR":1},
    "allowedTypeSets":[["CN","GTM"],["DN"],["MGR"]]
  },
  "hosts":[
    {"id":"H1","zone":"A","pool":"P","capacity":{"cpu":8,"memoryGb":32,"diskTb":2},"maxComponents":4,"maxByType":{"CN":4,"DN":0,"GTM":4,"MGR":0}},
    {"id":"H2","zone":"A","pool":"P","capacity":{"cpu":8,"memoryGb":32,"diskTb":2},"maxComponents":4,"maxByType":{"CN":4,"DN":0,"GTM":4,"MGR":0}}
  ],
  "candidates":[{
    "id":"C1","expectedCounts":{"CN":2,"DN":0,"GTM":0,"MGR":0},
    "instances":[
      {"id":"T1-CN1","type":"CN","tenantId":"T1","groupId":null,"zone":"A","pool":"P","demand":{"cpu":2,"memoryGb":8,"diskTb":0},"allowedHostIds":["H1","H2"]},
      {"id":"T1-CN2","type":"CN","tenantId":"T1","groupId":null,"zone":"A","pool":"P","demand":{"cpu":2,"memoryGb":8,"diskTb":0},"allowedHostIds":["H1","H2"]}
    ]
  }]
}
```

## 约束和算法

每实例恰好一台允许主机；同zone/资源池；CPU、内存、磁盘三维逐主机合计不超可用预算；总组件和分类型密度；同租户密度；声明的CN/DN租户隔离；同DN/GTM组副本跨主机；管理节点一机至多一个；生产同租户一机一个CN；生产禁止CN/DN/GTM/MGR全混布；同机组件组合须在允许集合内。

先建立静态候选域，再按当前可行主机最少的实例优先搜索（MRV），回溯时撤回全部同一主机资源账本。只在全部实例落位且实例ID完整时返回见证；不会把部分试排当作成功。按候选输入顺序返回首个见证，不宣称台数、成本或主负载最优。调用者未提供的规格不被自动插值或外推。

|status|含义|
|---|---|
|structural-feasible|某个完整候选在所给声明资源/约束内有完整落位见证；仍未评估性能/真实故障域/恢复|
|infeasible-within-input|已穷尽所提供的完整有限候选集，未找到见证；不是所有规格/数量/架构全局不可行|
|not-evaluated|资源/候选不完整、精度未支持或搜索预算用尽；不输出部分见证|
|invalid-input|重复ID、错数量、非法数值/字段/引用或超出交互清单限制；先修正接口输入|

任何结果的optimal、authenticated、appliedToSizing、canDeploy均为false，performanceStatus始终not-evaluated。不能通过提交`canDeploy:true`或`verified:true`改变这些结论；未知字段直接拒绝。

本版要求全部声明主机预算已知；即使未知主机可能不使用，也不会用不完整库存证明可行或不可行。candidateSetComplete只说明本次所给集合完整，不能宣称覆盖了GoldenDB所有可用规格。

## 预算与未覆盖内容

最多256台声明主机、每候选256实例、32个候选；默认20,000次放置尝试、200,000次候选检查，上限100,000/1,000,000。数量为交互保护，不是GoldenDB产品规模上限。预算用尽立即保留未评估；节点和检查计数不超用户预算。

未实现：从可信压测档案生成合法规格/数量；现有规划适配/自动应用；主leader差值≤1或按负载均衡；复制副本数量与仲裁完整性；物理别名/城市/电源/交换域认证；版本与机型支持；CPU绑核/NUMA/IO与端口运行条件；网络；故障容量、切换、RPO/RTO与真实恢复。现有主规划的原门禁/主分散继续独立生效，不会被内核结果豁免。

60台212组件用例只用合成的单单位资源账本验证组件槽位、租户/组反亲和及3+3声明中心约束；不使用它证明真实CPU/内存/盘网能力或选主正确性。原真实规划结构回归另行保持。

## 独立依据

先检索[Google OR-Tools官方项目](https://github.com/google/or-tools)，核对[官方装箱建模](https://developers.google.com/optimization/pack/bin_packing)中“每对象恰好一个目标”和“逐容器容量约束”的区分；核验2026-11-04。这里只借鉴约束表达与有界判定思路，未复制代码、引入OR-Tools运行依赖或使用其最优性结论。当前内核为独立JavaScript回溯实现，不是CP-SAT。
