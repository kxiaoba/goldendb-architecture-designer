let businessTrialReadScope = null;
const $ = (id) => (businessTrialReadScope?.document ?? document).getElementById(id);
function getBusinessPlanningSpecs(){return businessTrialReadScope?.specs ?? businessTenantSpecs;}
const instanceCoreTiers = [8, 16, 32, 64, 96, 128, 256];
const cnMemoryPerCoreGb = 4;

const componentServerDefinitions = [
  { key: "cn", label: "CN 计算节点", purpose: "CPU 与内存优先，承载 SQL 解析、路由和执行", sockets: 2, cores: 64, memoryGb: 256, dataDiskTb: 1.92, dataDiskCount: 1, maxInstances: 2 },
  { key: "dn", label: "DN 数据节点", purpose: "磁盘容量、IOPS 与内存优先，承载分片及副本", sockets: 2, cores: 64, memoryGb: 512, dataDiskTb: 3.82, dataDiskCount: 4, maxInstances: 2 },
  { key: "gtm", label: "GTM 事务节点", purpose: "低时延与高可用优先，承载全局事务管理", sockets: 2, cores: 32, memoryGb: 128, dataDiskTb: 1.92, dataDiskCount: 1, maxInstances: 2 },
  { key: "management", label: "管理节点", purpose: "稳定性优先，承载 CM/PM/MDS/Insight 等管理组件", sockets: 2, cores: 32, memoryGb: 128, dataDiskTb: 1.92, dataDiskCount: 1, maxInstances: 1 }
];

function componentInputId(key, field) {
  return `customer${key.charAt(0).toUpperCase()}${key.slice(1)}${field}`;
}

const componentServerInputIds = componentServerDefinitions.flatMap(({ key }) => [
  componentInputId(key, "Enabled"),
  componentInputId(key, "Model"),
  componentInputId(key, "CpuModel"),
  componentInputId(key, "Arch"),
  componentInputId(key, "Os"),
  componentInputId(key, "Sockets"),
  componentInputId(key, "Cores"),
  componentInputId(key, "MemoryGb"),
  componentInputId(key, "Network"),
  componentInputId(key, "SystemDisk"),
  componentInputId(key, "DataDiskTb"),
  componentInputId(key, "DataDiskCount"),
  componentInputId(key, "MaxInstances")
]);

const controlResourceIds=["gtm","management"].flatMap(k=>["Cores","Memory","Source"].map(f=>k+"Instance"+f));
const controlResourceFallback=Object.freeze({gtm:Object.freeze({cpu:4,memory:16,declared:false}),management:Object.freeze({cpu:4,memory:8,declared:false})});
function getControlResources(){
  return Object.fromEntries(Object.entries(controlResourceFallback).map(([k,f])=>{
    const cpu=$(k+"InstanceCores").value.trim(), memory=$(k+"InstanceMemory").value.trim(), source=$(k+"InstanceSource").value.trim();
    return [k,{cpu:cpu===""?f.cpu:Number(cpu),memory:memory===""?f.memory:Number(memory),source,declared:cpu!==""&&memory!==""&&source!==""}];
  }));
}
function controlDemand(config,key){return config?.controlResources?.[key]??controlResourceFallback[key];}

const inputs = [
  ...controlResourceIds,
  "planningProduct", "planningBuild", "planningCarrier", "reverseDrCapacityRatio", "cnCalibrationWaterMode", "cnCalibrationSource", "businessProductionTenantCnLimit", "reverseProductionTenantCnLimit",
  "designModule",
  "environmentType",
  "deploymentMode",
  "dbShape",
  "gtmBindMode",
  "sqlPerTxn","sqlPerTxnSource","onlineSizingBasis","cnReferenceQpsPerCore","dnReferenceQps",
  "singleCoreTps",
  "cpuCores",
  "cpuLimit",
  "years",
  "growthFactor",
  "transactionGrowthFactor",
  "maxShardTb",
  "safeShardTps",
  "dnReferenceCores",
  "dnReferenceMemoryGb",
  "dnReferenceTps",
  "dnCalibrationUnit", "dnCoreQps", "dnCalibrationSqlPerTxn", "dnCalibrationWaterMode", "dnCalibrationCpuLimit", "dnCalibrationSource",
  "forceEven",
  "forceEvenShards",
  "businessServerProfile",
  "businessReductionPreset",
  "businessComponentLayout",
  "businessManagementNodes",
  "businessGtmReplicasPerGroup",
  "businessGtmAffinity",
  "businessMaxTenantDnPerServer",
  "businessCnTenantPlacement",
  "businessDnTenantPlacement",
  "businessAllowShardColocation",
  "businessAllowCnDnMixed",
  "businessAllowGtmManagementMixed",
  "businessAllowGtmGroupColocation",
  "businessAllowAllMixed",
  "businessServerConfigMode",
  "businessReserveRatio",
  "businessDrCapacityRatio",
  "reverseDeploymentMode",
  "reverseGoal",
  "reverseServerCount",
  "reverseServerType",
  "reverseCpuCores",
  "reverseMemoryGb",
  "reverseDiskTb",
  "reverseReserveRatio",
  "reverseMaxDnPerServer",
  "reverseMaxCnPerServer",
  "reverseGtmBindMode",
  "reverseReductionPreset",
  "reverseComponentLayout",
  "reverseManagementNodes",
  "reverseGtmReplicasPerGroup",
  "reverseGtmAffinity",
  "reverseMaxTenantDnPerServer",
  "reverseCnTenantPlacement",
  "reverseDnTenantPlacement",
  "reverseAllowShardColocation",
  "reverseAllowCnDnMixed",
  "reverseAllowGtmManagementMixed",
  "reverseAllowGtmGroupColocation",
  "reverseAllowAllMixed",
  ...componentServerInputIds
];

const modeLabels = {
  local1az: "本地单机房（POC）",
  local2az: "同城本地两机房",
  twoSiteThreeDc: "同城异地两地三中心",
  threeSiteFiveDc: "三地五中心"
};

const modeSubtitles = {
  local1az: "适合功能验证和演示，不能覆盖机房失效。",
  local2az: "同城双机房拓扑；复制确认、仲裁与故障接管能力待核验。",
  twoSiteThreeDc: "同城两个生产中心和一个异地灾备中心；复制与接管能力待核验。",
  threeSiteFiveDc: "请核对集群划分、仲裁位置和接管范围。图中连线仅作示意。"
};

const shapeLabels = {
  distributed: "分布式",
  centralized: "集中式"
};

const environmentLabels = {
  poc: "POC测试环境",
  production: "生产环境"
};

const goalLabels = {
  balanced: "均等权重",
  performance: "计算数量项优先",
  availability: "副本/共宿项优先"
};

const serverProfileLabels = {
  balanced: "均衡推荐",
  performance: "性能优先",
  storage: "容量优先"
};

const componentLayoutLabels = {
  auto: "自动推荐",
  dedicated: "独立部署",
  gtmMgrMixed: "GTM + 管理节点合设",
  cnDnMixed: "CN + DN 混合部署",
  cnDnGtmMgrMixed: "CN + DN、GTM + 管理分组混部",
  allMixed: "CN + DN + GTM + 管理全混布"
};

const gtmAffinityLabels = {
  auto: "自动推荐",
  dedicated: "GTM 独立服务器部署",
  management: "GTM 与管理节点混部",
  tenantPool: "GTM 随租户组件全混布（仅 POC）"
};

const reductionPresetLabels = {
  current: "默认稳健规则",
  safe: "稳健缩减",
  balanced: "均衡缩减",
  maximum: "最大缩减",
  custom: "自定义"
};

const cnTenantPlacementLabels = {
  isolated: "租户独立 CN 服务器",
  shared: "不同租户 CN 共享服务器"
};

const dnTenantPlacementLabels = {
  isolated: "租户独立 DN 服务器",
  shared: "不同租户 DN 共享服务器"
};

const defaults = {
  ...Object.fromEntries(controlResourceIds.map(id=>[id,""])),
  planningProduct: "", planningBuild: "", planningCarrier: "physical", reverseDrCapacityRatio: 0.5, cnCalibrationWaterMode:"raw", cnCalibrationSource:"", businessProductionTenantCnLimit:1, reverseProductionTenantCnLimit:1,
  designModule: "business",
  environmentType: "production",
  deploymentMode: "twoSiteThreeDc",
  dbShape: "distributed",
  gtmBindMode: "auto",
  sqlPerTxn:"",sqlPerTxnSource:"",onlineSizingBasis:"demand",cnReferenceQpsPerCore:"",dnReferenceQps:"",
  singleCoreTps: 50,
  cpuCores: 64,
  cpuLimit: 0.7,
  years: 1,
  growthFactor: 1,
  transactionGrowthFactor: 1,
  maxShardTb: 2,
  safeShardTps: 2000,
  dnReferenceCores: 16,
  dnReferenceMemoryGb: 64,
  dnReferenceTps: 2000,
  dnCalibrationUnit: "instanceTps",
  dnCoreQps: 1000,
  dnCalibrationSqlPerTxn: "",
  dnCalibrationWaterMode: "safe",
  dnCalibrationCpuLimit: 0.7,
  dnCalibrationSource: "",
  forceEven: true,
  forceEvenShards: false,
  businessServerProfile: "balanced",
  businessReductionPreset: "current",
  businessComponentLayout: "auto",
  businessManagementNodes: 0,
  businessGtmReplicasPerGroup: 0,
  businessGtmAffinity: "auto",
  businessMaxTenantDnPerServer: 2,
  businessCnTenantPlacement: "auto",
  businessDnTenantPlacement: "auto",
  businessAllowShardColocation: true,
  businessAllowCnDnMixed: false,
  businessAllowGtmManagementMixed: true,
  businessAllowGtmGroupColocation: true,
  businessAllowAllMixed: false,
  businessServerConfigMode: "recommended",
  businessReserveRatio: 0.35,
  businessDrCapacityRatio: 0.5,
  reverseDeploymentMode: "twoSiteThreeDc",
  reverseGoal: "balanced",
  reverseServerCount: 20,
  reverseServerType: "general",
  reverseCpuCores: 64,
  reverseMemoryGb: 256,
  reverseDiskTb: 8,
  reverseReserveRatio: 0.35,
  reverseMaxDnPerServer: 2,
  reverseMaxCnPerServer: 2,
  reverseGtmBindMode: "auto",
  reverseReductionPreset: "current",
  reverseComponentLayout: "auto",
  reverseManagementNodes: 0,
  reverseGtmReplicasPerGroup: 0,
  reverseGtmAffinity: "auto",
  reverseMaxTenantDnPerServer: 2,
  reverseCnTenantPlacement: "auto",
  reverseDnTenantPlacement: "auto",
  reverseAllowShardColocation: true,
  reverseAllowCnDnMixed: false,
  reverseAllowGtmManagementMixed: true,
  reverseAllowGtmGroupColocation: true,
  reverseAllowAllMixed: false
};

componentServerDefinitions.forEach((definition) => {
  defaults[componentInputId(definition.key, "Enabled")] = false;
  defaults[componentInputId(definition.key, "Model")] = "";
  defaults[componentInputId(definition.key, "CpuModel")] = "国产 x86/ARM 处理器";
  defaults[componentInputId(definition.key, "Arch")] = "x86_64";
  defaults[componentInputId(definition.key, "Os")] = "kylin";
  defaults[componentInputId(definition.key, "Sockets")] = definition.sockets;
  defaults[componentInputId(definition.key, "Cores")] = definition.cores;
  defaults[componentInputId(definition.key, "MemoryGb")] = definition.memoryGb;
  defaults[componentInputId(definition.key, "Network")] = "2 x 10GbE";
  defaults[componentInputId(definition.key, "SystemDisk")] = "2 x 480GB SATA RAID1";
  defaults[componentInputId(definition.key, "DataDiskTb")] = definition.dataDiskTb;
  defaults[componentInputId(definition.key, "DataDiskCount")] = definition.dataDiskCount;
  defaults[componentInputId(definition.key, "MaxInstances")] = definition.maxInstances;
});

const defaultBusinessTenants = [
  { name: "租户1", type: "distributed", deploymentStrategy: "shared", qps: 100000, dataTb: 3, cnPerAz: 2, cnPerAzManual: false, minShards: 2, minShardsManual: false, replicaCount: 4, cnCores: 8, cnMemoryGb: 32, dnCores: 16, dnMemoryGb: 64 }
];

const defaultReverseTenants = [
  { name: "租户1", type: "distributed", deploymentStrategy: "shared", cnPerAz: 2, shardCount: 4, replicaCount: 4, cnCores: 8, cnMemoryGb: 16, dnCores: 16, dnMemoryGb: 64 },
  { name: "租户2", type: "distributed", deploymentStrategy: "dedicated", cnPerAz: 2, shardCount: 2, replicaCount: 4, cnCores: 8, cnMemoryGb: 16, dnCores: 16, dnMemoryGb: 64 }
];

let nextTenantIdentity = 1;
let businessTenantSpecs = cloneTenantSpecs(defaultBusinessTenants);
let reverseTenantSpecs = cloneTenantSpecs(defaultReverseTenants);
let latestDesignData = null;
let businessDemandApplicationRevision=0,businessDemandWriteBusy=false;
let baselineContractSequence=0,latestBaselineContractReport=null;
let incrementalPlacementInput=null,incrementalPlacementReport=null;
const gtmPlanningContexts = {business:{intent:"new",baseline:null},reverse:{intent:"new",baseline:null}};
const preparedExcelPlans = new Map();
const excelFeedbackTimers = new Map();
const planActionIds = ["exportClusterPackage", "copyBtn", "downloadConciseExcelBtn", "downloadExcelBtn", "downloadTopologyBtn", "downloadServerTopologyBtn"];
const planningLimits = Object.freeze({ tenants: 100, instances: 2000, servers: 2000 });

class PlanningInputError extends Error {
  constructor(message, fieldTargets = []) { super(message); this.name='PlanningInputError'; this.fieldTargets=fieldTargets; }
}

function xmlTextError(raw, label = "文本") {
  // XML 1.0 permits paired supplementary Unicode, but not lone surrogates.
  for (const character of String(raw ?? "")) {
    const code = character.codePointAt(0);
    if (code === 9 || code === 10 || code === 13
      || (code >= 0x20 && code <= 0xD7FF)
      || (code >= 0xE000 && code <= 0xFFFD)
      || (code >= 0x10000 && code <= 0x10FFFF)) continue;
    return `${label}含不支持的字符 U+${code.toString(16).toUpperCase().padStart(4, "0")}，请删除或替换该字符后重新计算。`;
  }
  return null;
}

function numericInputError(raw, label, { min = 1, max = Number.MAX_SAFE_INTEGER, integer = false } = {}) {
  if (raw === null || raw === undefined || String(raw).trim() === "") return `${label}不能为空`;
  const value = Number(raw);
  if (!Number.isFinite(value)) return `${label}必须是有限数值`;
  if (value < min) return `${label}不得小于 ${min}`;
  if (value > max) return `${label}不得大于 ${max}`;
  if (integer && !Number.isSafeInteger(value)) return `${label}必须是整数`;
  return null;
}

function capacityInputStateIssues(spec) {const found=[],split=spec.workloadMode==='split';
  for(const prefix of (split?["online","batch"]:["online"])){
    const state=spec[prefix+"EvidenceState"];
    if(state!=null&&!['provided','unknown'].includes(state))found.push(new PlanningInputError('能力资料状态无效',[tenantFieldTarget(spec,prefix+'EvidenceState')]));
    if(state==='unknown')found.push(new PlanningInputError((prefix==='batch'?'跑批':'在线')+'能力标定待采集：请提供同版本、规格、SQL模型、数据和并发条件的吞吐及安全余量口径。现有输入已保留；资料补齐前不生成规格或导出组网。',[tenantFieldTarget(spec,prefix+'EvidenceState')]));
  }
return found;}

function getPlanningProduct() {
  const product=GoldenDBVersionCapabilities.resolvePlanningProduct($("planningProduct").value,$("planningBuild").value,"planning-draft");
  if(product.issue)return product;
  const {key,productId,targetVersion,label,mode,buildAlias}=product;
  return {key,productId,targetVersion,label,mode,...(buildAlias?{buildAlias}:{})};
}

function getReverseTenantType(tenant, productMode) {
  return productMode === "centralized" || productMode === "distributed" ? productMode : tenant.type;
}

function getPlanningDeploymentAssessment(module) {
  const topologyField=module==="reverse"?"reverseDeploymentMode":"deploymentMode";
  const assessment=GoldenDBVersionCapabilities.assessPlanningDeployment({
    entry:"planning-draft",key:$("planningProduct").value,rawBuild:$("planningBuild").value,
    carrier:$("planningCarrier").value,topology:$(topologyField).value
  });
  return {...assessment,field:assessment.field==="topology"?topologyField:assessment.field};
}

function getDeploymentEvidenceRow(report) {
  const item=report.rows.find(row=>row.category==="version-capability"&&row.label==="部署模式与规模");
  const status=report.status==="阻断"&&item?"评审存在阻断":item?.status==="已声明支持待核验"
    ?"已声明支持，待独立核验":"未评估";
  const detail=status==="已声明支持，待独立核验"
    ?"导入声明与当前配置绑定，仍需核对原始资料和适用条件。"
    :"在生产评审中补齐同构建、当前配置的部署模式与规模证据。";
  return ["部署能力证据",status,detail];
}

function renderPlanningDeploymentMatrix(assessment,report=null) {
  const note=assessment.issue || (report
    ?"当前物理机结果为诊断草稿，生产部署需核对目标构建证据。"
    :"现有物理机模型覆盖此范围，补齐计算参数后生成诊断草稿。");
  $("planningDeploymentStatus").textContent=`${assessment.canPlan&&!report?"诊断范围已选":assessment.status} · ${note}`;
  const rows=report?[...assessment.rows,getDeploymentEvidenceRow(report)]:assessment.rows;
  $("planningDeploymentRows").replaceChildren(...rows.map(row=>{
    const item=document.createElement("li");
    item.textContent=row.join(" · ");
    return item;
  }));
  $("planningDeploymentSources").replaceChildren(...assessment.sources.flatMap((source,index)=>{
    const link=document.createElement("a");
    link.href=source.url;link.target="_blank";link.rel="noopener noreferrer";link.textContent=source.label;
    return index?[document.createTextNode(" · "),link]:[link];
  }));
}

function demandMode(){return $("onlineSizingBasis").value==="demand";}
const advancedRates=["singleCoreTps","cpuLimit","cnCalibrationWaterMode","cnCalibrationSource",
  "dnCalibrationUnit","dnCalibrationWaterMode","dnCalibrationSource","dnReferenceCores","dnReferenceMemoryGb","dnReferenceTps"];
function syncDemandMode(){
  const simple=demandMode();
  $("businessParams").classList.toggle("demand-mode",simple);
  $("demandGuide").hidden=!simple;
  $("cnBasisHeading").textContent=simple?"宿主机与业务增长":"CN 实测依据与业务增长";
  for(const id of advancedRates){
    const node=$(id);
    if(simple) node.disabled=true;
    else if(!["cpuLimit","dnCalibrationUnit","dnReferenceTps"].includes(id))node.disabled=false;
    node.closest("label").hidden=simple||(node.disabled&&id!=="dnCalibrationUnit");
  }
  if(simple)for(const id of ["dnCoreQps","dnCalibrationSqlPerTxn","dnCalibrationCpuLimit"]){
    $(id).disabled=true;$(id).closest("label").hidden=true;
  }
  $("cpuCores").closest("label").querySelector("span").textContent=simple?"推荐 CN 宿主机物理核数":"单个 CN 物理核上限（装入量另算）";
}
function getPlanningInputIssues(module = $("designModule").value) {
  const businessTenantSpecs = getBusinessPlanningSpecs();
  const issues = [], details=[];
  Object.defineProperty(issues,'details',{value:details});
  const add=(message,fields=[])=>{issues.push(message);details.push({code:'input',message,fields});};
  const deployment=getPlanningDeploymentAssessment(module);
  if(deployment.issue){add(deployment.issue,[{id:deployment.field}]);return issues;}
  const product=deployment.product;
  const panel = $(module === "reverse" ? "reverseParams" : "businessParams");
  for(const id of controlResourceIds){
    const field=$(id); if(field.value.trim()==="")continue;
    const label=field.closest("label").querySelector("span").textContent;
    const error=field.type==="number"?numericInputError(field.value,label,{min:1,integer:true}):xmlTextError(field.value,label);
    if(error)add(error,[{id}]);
  }
  if(module==="business"){
    const sourceError=xmlTextError($("cnCalibrationSource").value,"CN 标定来源");
    if($("onlineSizingBasis").value==="converted"){
      if(!$("sqlPerTxnSource").value.trim())add("口径待确认：请填写 SQL/事务采样来源，或使用独立 TPS 与 QPS。",[{id:"sqlPerTxnSource"}]);
      else{const err=xmlTextError($("sqlPerTxnSource").value,"SQL/事务采样来源");if(err)add(err,[{id:"sqlPerTxnSource"}]);}
    }
    if(!demandMode()&&sourceError)add(sourceError,[{id:"cnCalibrationSource"}]);
  }
  const onlySplit = module === "business" && businessTenantSpecs.every(t=>t.workloadMode==="split");
  panel.querySelectorAll('input[type="number"][id]').forEach((field) => {
    // Handoff supplements are validated by the mapping preview, not the active plan.
    if (field.readOnly || field.disabled || field.id.startsWith("handoffSupplement-")) return;
    if (onlySplit && field.id==="dnReferenceQps" && field.value.trim()==="") return;
    const label = field.closest("label")?.querySelector("span")?.textContent || field.id;
    const error = numericInputError(field.value, label, {
      min: field.min === "" ? 1 : Number(field.min),
      // The density ceiling is a deployment redline, not a malformed input.
      max: field.id.endsWith("MaxTenantDnPerServer") || field.max === "" ? Number.MAX_SAFE_INTEGER : Number(field.max),
      integer: field.step === "" || field.step === "1"
    });
    if (error) add(error,[{id:field.id}]);
  });
  const specs = module === "reverse" ? reverseTenantSpecs : businessTenantSpecs;
  if(module==="business"&&$("dbShape").value!==(product.mode==="centralized"?"centralized":"distributed"))
    add("数据库形态与所选产品模板不符，请修正形态或切换模板。",[{id:"dbShape"},{id:"planningProduct"}]);
  if(module==="business"&&product.mode==="distributed")specs.forEach(spec=>{
    if(spec.type!==product.mode)add("租户形态与所选产品模板不符；请修正租户或改用 V6 混合模板。",[tenantFieldTarget(spec,"type",module)]);
  });
  try {
    ensureTenantIdentities(specs);
  } catch (error) {
    if (!(error instanceof PlanningInputError)) throw error;
    add(error.message,error.fieldTargets||[]);
  }
  if (!specs.length || specs.length > planningLimits.tenants) add(`本地规划支持 1 至 ${planningLimits.tenants} 个租户（浏览器规模保护，非产品限制）`);
  specs.forEach((tenant, index) => {
    const textError = xmlTextError(tenant.name, `租户 ${index + 1} 名称`);
    if (textError) add(textError,[tenantFieldTarget(tenant,'name',module)]);
    if (module === "business") {
      if(demandMode()){
        if(tenant.workloadMode==="split")add("在线与跑批独立部署请使用高级负载规划方式。",[{id:"onlineSizingBasis"}]);
        const error=numericInputError(tenant.transactionTps,"租户 "+(index+1)+" 峰值 TPS",{min:0.001});
        if(error)add(!String(tenant.transactionTps??"").trim()?"请填写租户 "+(index+1)+" 每秒成功提交的数据库事务数（峰值 TPS）。":error,[tenantFieldTarget(tenant,"transactionTps",module)]);
      }else if($("onlineSizingBasis").value==="dual"){
        const tpsError=numericInputError(tenant.transactionTps,"峰值数据库事务 TPS",{min:Number.MIN_VALUE});
        const dnTpsError=numericInputError(tenant.dnLocalTxnTps,"单租户峰值 DN 本地事务 TPS",{min:Number.MIN_VALUE});
        if(tenant.workloadMode!=="split"&&dnTpsError)add("口径待确认："+dnTpsError,[tenantFieldTarget(tenant,"dnLocalTxnTps",module)]);
        const dnQpsError=numericInputError(tenant.dnLocalQps,"单租户峰值 DN 本地 SQL QPS",{min:Number.MIN_VALUE});
        if(tpsError)add("口径待确认："+tpsError,[tenantFieldTarget(tenant,"transactionTps",module)]);
        if(tenant.workloadMode!=="split"&&dnQpsError)add("口径待确认："+dnQpsError,[tenantFieldTarget(tenant,"dnLocalQps",module)]);
      }
      const timingFields = [["businessDataBasis","数据容量"],["businessOnlineLoadBasis","联机负载"]];
      if (tenant.workloadMode === "split") timingFields.push(["businessBatchLoadBasis","跑批负载"]);
      for (const [key,label] of timingFields) {
        if (!["current","planned"].includes(tenant[key] ?? "current")) {
          add(label+"时点无效。请选择当前量或目标期量。",[tenantFieldTarget(tenant,key,module)]);
        }
      }
      const plannedData = tenant.businessDataBasis === "planned";
      if (!plannedData && tenant.businessCapacityProjection!=null) {
        try { GoldenDBBusinessIntakeMapping.capacityProjection(tenant.businessCapacityProjection,0,1); }
        catch(error){ add(error.message,[tenantFieldTarget(tenant,"dataTb",module)]); }
      }
      const yearsError = plannedData && String(tenant.businessPlannedDataYears ?? "").trim() !== ""
        ? numericInputError(tenant.businessPlannedDataYears,"目标期容量覆盖年限",{min:0,max:100,integer:true}) : null;
      if (yearsError) add(yearsError,[tenantFieldTarget(tenant,"businessPlannedDataYears",module)]);
      const sourceError = xmlTextError(tenant.businessDemandSource ?? "", "需求数据来源");
      if (sourceError) add(sourceError,[tenantFieldTarget(tenant,"businessDemandSource",module)]);
      const sourceParts=GoldenDBBusinessDemandSources.read(tenant);
      sourceParts.issues.forEach(message=>add(message,[tenantFieldTarget(tenant,"businessDemandSource",module)]));
      if(sourceParts.structured)Object.entries(sourceParts.values).forEach(([kind,value])=>{if(value!==null){const issue=xmlTextError(value,"分项需求来源 / "+kind);if(issue)add(issue,[tenantFieldTarget(tenant,"businessDemandSource",module)]);}});
      for(const [key,label] of [["dnIndexPercent","索引占表数据百分比"],["dnTenantLogTb","随副本部署的日志容量"],["dnExternalBackupTb","独立备份池净容量"]]){
        if((plannedData && key!=="dnExternalBackupTb") || String(tenant[key]??"").trim()==="")continue;
        const error=numericInputError(tenant[key],label,{min:0});if(error)add(error,[tenantFieldTarget(tenant,key,module)]);
      }
      if(!demandMode())for(const issue of capacityInputStateIssues(tenant))add(issue.message,issue.fieldTargets);
      const error = numericInputError(tenant.dnHotspotFactor ?? 1, `租户 ${index + 1} DN 热点压力倍数`, {min:1});
      if (error && tenant.dnLoadMode!=='local') add(error,[tenantFieldTarget(tenant,'dnHotspotFactor',module)]);
      if(!['transaction-share','local'].includes(tenant.dnLoadMode??'transaction-share')) add('DN负载口径无效',[tenantFieldTarget(tenant,'dnLoadMode',module)]);
      const dataError = numericInputError(tenant.dnDataSkewFactor ?? 1, `租户 ${index + 1} DN 数据倾斜倍数`, {min:1});
      if (dataError) add(dataError,[tenantFieldTarget(tenant,'dnDataSkewFactor',module)]);
    }
    const rules = module === "reverse"
      ? { cnPerAz: [1, true], cnCores: [1, true], cnMemoryGb: [1, true], dnCores: [1, true], dnMemoryGb: [1, true] }
      : { qps: [1, true], [tenant.businessDataBasis === "planned" ? "businessPlannedDataTb" : "dataTb"]: [0.1, false] };
    const minDistributedGroups=GoldenDBVersionCapabilities.v6TenantGroupBounds("distributed").min;
    if (module === "reverse" && getReverseTenantType(tenant,product.mode) !== "centralized") rules.shardCount = [minDistributedGroups, true];
    if (module === "reverse") {
      const storageMode = tenant.storageDemandMode ?? "unknown";
      if (!["unknown", "explicit"].includes(storageMode)) add(`租户 ${index + 1} 数据需求口径无效`,[tenantFieldTarget(tenant,'storageDemandMode',module)]);
      if (storageMode === "explicit") {
        try { readReverseDataTime(tenant); }
        catch(error) { if (!(error instanceof PlanningInputError)) throw error; add(error.message,error.fieldTargets||[]); }
      }
    }
    if (module === "business" && tenant.cnPerAzManual && tenant.workloadMode !== "split") rules.cnPerAz = [1, true];
    if (module === "business" && tenant.minShardsManual && $("dbShape").value === "distributed" && tenant.type === "distributed") rules.minShards = [minDistributedGroups, true];
    if (!tenant.followReplicaRecommendation) rules.replicaCount = [1, true];
    const labels = { qps: "SQL QPS", dataTb: "当前表数据 TB", businessPlannedDataTb: "目标期单份数据 TB", cnPerAz: "CN/AZ", minShards: "DN Group", shardCount: "DN Group", replicaCount: "每分片副本数", cnCores: "CN 核数", cnMemoryGb: "CN 内存", dnCores: "DN 核数", dnMemoryGb: "DN 内存" };
    Object.entries(rules).forEach(([key, [min, integer, max]]) => {
      const error = numericInputError(tenant[key], `租户 ${index + 1} ${labels[key]}`, { min, integer, max });
      if (error) add(error,[tenantFieldTarget(tenant,key,module)]);
    });
  });
  if (module === "business" && $("businessServerConfigMode").value === "customer") {
    componentServerDefinitions.forEach(({ key, label }) => {
      if (!$(componentInputId(key, "Enabled")).checked) return;
      ["Model", "CpuModel", "Network", "SystemDisk"].forEach((field) => {
        const input = $(componentInputId(key, field));
        const error = xmlTextError(input.value, `${label} ${input.closest("label")?.querySelector("span")?.textContent || field}`);
        if (error) add(error,[{id:input.id}]);
      });
    });
  }
  return issues;
}

function assertPlanningInputs(module) {
  const issues = getPlanningInputIssues(module);
  if (issues.length) throw new PlanningInputError(issues.join("；"),issues.details.flatMap(i=>i.fields));
}

function assertPlanningScale(count, kind) {
  if (!Number.isSafeInteger(count) || count < 0 || count > planningLimits[kind]) {
    throw new PlanningInputError(`方案超出本地浏览器规模保护范围：${kind === "servers" ? "服务器" : "组件实例"}最多 ${planningLimits[kind]} 个。请缩小单次规划范围；这不是 GoldenDB 产品容量限制。`);
  }
}

const DRAFT_PLAN_LABEL = "不可采购草稿";
function planExportDisposition(data, report = getProductionReport(data)) {
  return !data.demandOnly && !!data.product?.targetVersion && report.canDeploy===true && !getResourceReductionRedlines(data).length
    && (()=>{const r=getDnRebuildSummary(data);return r.gaps===0&&r.unknown===0;})()
    ? {draft:false,label:"实施方案"} : {draft:true,label:DRAFT_PLAN_LABEL};
}

function syncPlanActionAvailability({resetDownloads=false}={}) {
  // A new plan can be ready before the previous download feedback expires.
  for (const [button, { plan, timer }] of excelFeedbackTimers) {
    if (!resetDownloads && plan === latestDesignData) continue;
    clearTimeout(timer);
    excelFeedbackTimers.delete(button);
    delete button.dataset.busy;
    button.removeAttribute("title");
  }
  for (const [link, plan] of preparedExcelPlans) {
    if (resetDownloads || plan !== latestDesignData) clearPreparedExcel(link);
  }
  const draft=latestDesignData&&planExportDisposition(latestDesignData).draft;
  planActionIds.forEach((id) => {
    const button=$(id);
    button.disabled = !latestDesignData || button.dataset.busy === "true";
    if(button.dataset.busy!=="true"){
      button.dataset.normalLabel ||= button.textContent;
      const draftLabel={exportClusterPackage:"导出本集群规划包（诊断草稿）",copyBtn:"复制诊断草稿摘要",downloadConciseExcelBtn:"下载精简规划 Excel（诊断草稿）",downloadExcelBtn:"下载完整审计 Excel（诊断草稿）",downloadTopologyBtn:"下载诊断组网 PNG",downloadServerTopologyBtn:"下载诊断服务器 PNG"}[id];
      button.textContent=draft?draftLabel:button.dataset.normalLabel;
    }
  });
}

function invalidatePlanningResult(messages, details = messages.details || []) {
  clearInputFeedback();
  $("captureGtmBaselineBtn").disabled=true;$("exportGtmComparisonBtn").disabled=true;
  latestDesignData = null;
  window.GoldenDBProjectReleaseView?.update(null);
  updatePhysicalCalibrationView(null);
  updateTenantIsolationView(null);
  updateGtmWindowView(null);
  updateJointRecoveryView(null);
  GoldenDBProductionView.update(null,()=>render());
  const message = messages.length===1 ? messages[0] : `请核对 ${messages.length} 项输入，调整后自动更新规划。`;
  $("planningInputStatus").hidden = false;
  $("planningInputStatus").textContent = message;
  ["topology", "serverTopology", "relationGraph", "formulaOutput", "essentialFormulaOutput", "placementDetails", "businessServerPlan", "reversePlan", "reductionPlan", "haGuide"].forEach((id) => { $(id).textContent = "参数未通过，暂无有效方案。"; });
  $("nodePlan").replaceChildren();
  const risk = document.createElement("li");
  risk.className = "risk-high";
  risk.textContent = message;
  $("riskList").replaceChildren(risk);
  ["summaryCn", "summaryShard", "cnPerAz", "tenantCount", "shardCount", "replicasPerShard", "dnInstances"].forEach((id) => { $(id).textContent = "—"; });
  renderPlanReview(null);
  $("summaryDeliveryStage").textContent = "阻断";
  $("summaryMode").textContent = "参数未通过";
  $("summaryShape").textContent = "方案已失效";
  $("excelExportStats").textContent = "参数未通过，无法导出。";
  $("excelExportSubtitle").textContent = "暂无有效规划数据。";
  $("topologySubtitle").textContent = "参数未通过，暂无有效规划数据。";
  syncPlanActionAvailability();
  showInputFeedback(messages, details);
}

function getCurrentPlanForAction() {
  const issues = getPlanningInputIssues();
  if (issues.length) invalidatePlanningResult(issues);
  return issues.length ? null : latestDesignData;
}

function cloneTenantSpecs(specs) {
  const cloned = specs.map((item) => ({ ...item }));
  ensureTenantIdentities(cloned);
  return cloned;
}

function createTenantIdentity() {
  return `TID${nextTenantIdentity++}`;
}

function ensureTenantIdentities(specs) {
  const seen = new Set();
  specs.forEach((spec) => {
    if (!spec.tenantId) return;
    const ordinal = Number(String(spec.tenantId).slice(3));
    if (!/^TID[1-9]\d*$/.test(spec.tenantId) || !Number.isSafeInteger(ordinal + 1) || seen.has(spec.tenantId)) {
      throw new PlanningInputError("租户内部标识无效或重复，请重新创建该租户。");
    }
    seen.add(spec.tenantId);
    nextTenantIdentity = Math.max(nextTenantIdentity, ordinal + 1);
  });
  specs.forEach((spec) => {
    if (!spec.tenantId) spec.tenantId = createTenantIdentity();
  });
}

function getTenantKey(tenant) {
  return tenant.tenantId || tenant.name;
}

function displayTenantKey(key, tenants = latestDesignData?.tenantPlans || []) {
  const tenant = tenants.find((item) => getTenantKey(item) === key);
  if (!tenant) return key;
  return tenants.filter((item) => item.name === tenant.name).length > 1
    ? `${tenant.name} [${tenant.tenantId}]` : tenant.name;
}

function displayRole(role, tenants = latestDesignData?.tenantPlans || []) {
  const match = /^(TID\d+)(-(?:CN\d+|DN-G\d+(?:-(?:Master|Slave\d*|M|S\d*))?|GTM\d*))$/.exec(role);
  const cn = /^(TID\d+)-CN(\d+)$/.exec(role);
  if (cn) {
    const tenant = tenants.find(t=>getTenantKey(t)===cn[1]);
    const item = tenant?.cnRoleSpecs?.[Number(cn[2])-1];
    if (item && tenant.workloadMode === "split") return `${displayTenantKey(cn[1],tenants)}-${item.label}-CN${cn[2]}`;
  }
  return match ? `${displayTenantKey(match[1], tenants)}${match[2]}` : role;
}

function displayRoles(roles, tenants = latestDesignData?.tenantPlans || []) {
  return roles.map((role) => displayRole(role, tenants));
}

const tenantDeploymentStrategyLabels = {
  shared: "复用现有服务器资源池",
  dedicated: "新增独立服务器资源池"
};

function getTenantDeploymentStrategy(spec, index) {
  if (!spec.deploymentStrategy && index === 0) return "shared";
  return spec.deploymentStrategy === "shared" ? "shared" : "dedicated";
}

function getTenantResourcePoolKey(tenant) {
  return tenant.deploymentStrategy === "dedicated" ? `tenant-${getTenantKey(tenant)}` : "shared";
}

function getTenantResourcePoolLabel(tenant, tenants = [tenant]) {
  return tenant.deploymentStrategy === "dedicated"
    ? `${displayTenantKey(getTenantKey(tenant), tenants)}新增独立服务器`
    : "现有集群共享服务器";
}

function numberValue(id) {
  const raw = $(id).value;
  if (raw.trim() === "" || !Number.isFinite(Number(raw))) {
    throw new PlanningInputError(`${$(id).closest("label")?.querySelector("span")?.textContent || id}不能为空且必须是有限数值`,[{id}]);
  }
  return Number(raw);
}

function integerValue(id, min = 0) {
  return Math.max(min, Math.floor(numberValue(id)));
}

function evenUp(value) {
  const n = Math.ceil(value);
  return n % 2 === 0 ? n : n + 1;
}

function maybeEven(value, forceEven) {
  return forceEven ? evenUp(value) : Math.ceil(value);
}

function getResourceReductionConfig(prefix, environment, maxDnPerServer) {
  const preset = $(`${prefix}ReductionPreset`).value;
  const configuredCnTenantPlacement = $(`${prefix}CnTenantPlacement`).value;
  const cnTenantPlacement = configuredCnTenantPlacement === "auto"
    ? (environment === "production" ? "isolated" : "shared")
    : configuredCnTenantPlacement;
  const configuredDnTenantPlacement = $(`${prefix}DnTenantPlacement`).value;
  const dnTenantPlacement = configuredDnTenantPlacement === "auto"
    ? (environment === "production" ? "isolated" : "shared")
    : configuredDnTenantPlacement;
  const allowShardColocation = $(`${prefix}AllowShardColocation`).checked;
  const allowCnDnMixed = $(`${prefix}AllowCnDnMixed`).checked;
  const allowGtmManagementMixed = $(`${prefix}AllowGtmManagementMixed`).checked;
  const allowGtmGroupColocation = $(`${prefix}AllowGtmGroupColocation`).checked;
  const allowAllMixed = $(`${prefix}AllowAllMixed`).checked;
  const densityEnabled = environment !== "poc" || $(`${prefix}DensityEnabled`).checked;
  const configuredTenantLimit = allowShardColocation
    ? (densityEnabled ? integerValue(`${prefix}MaxTenantDnPerServer`, 1) : planningLimits.instances) : 1;
  let requestedComponentLayout = "dedicated";
  let requestedGtmAffinity = "dedicated";
  if (allowAllMixed) {
    requestedComponentLayout = "allMixed";
    requestedGtmAffinity = "auto";
  } else {
    if (allowCnDnMixed) requestedComponentLayout = "cnDnMixed";
    if (allowGtmManagementMixed) requestedGtmAffinity = "management";
  }
  const effectiveTenantLimit = allowShardColocation
    ? Math.min(maxDnPerServer, configuredTenantLimit)
    : 1;
  const productionMaximumRedline = environment === "production" && allowAllMixed;

  return {
    preset,
    presetLabel: reductionPresetLabels[preset] || reductionPresetLabels.custom,
    requestedComponentLayout,
    requestedGtmAffinity,
    configuredCnTenantPlacement,
    cnTenantPlacement,
    cnTenantPlacementLabel: cnTenantPlacementLabels[cnTenantPlacement],
    allowCnTenantColocation: cnTenantPlacement === "shared",
    configuredDnTenantPlacement,
    dnTenantPlacement,
    dnTenantPlacementLabel: dnTenantPlacementLabels[dnTenantPlacement],
    allowDnTenantColocation: dnTenantPlacement === "shared",
    allowShardColocation,
    allowCnDnMixed,
    allowGtmManagementMixed,
    allowGtmGroupColocation,
    allowAllMixed,
    configuredTenantLimit,
    maxDnPerServer,
    maxTenantDnPerServer: effectiveTenantLimit,
    maxTenantCnPerServer: environment === "production" ? integerValue(`${prefix}ProductionTenantCnLimit`,1)
      : densityEnabled ? (integerValue(`${prefix}PocTenantCnLimit`, 0) || planningLimits.instances) : planningLimits.instances,
    densityEnabled,
    densityCapped: allowShardColocation && configuredTenantLimit > maxDnPerServer,
    productionMaximumRedline,
    note: productionMaximumRedline
      ? "生产环境触发全混布红线，请取消全组件混部或切换为 POC 环境。"
      : "资源缩减只调整物理服务器装箱，不改变 CN、分片和副本的业务计算结果。"
  };
}

function getDnPlacementFloors(tenantPlans, maxTenantDnPerServer, dnTenantPlacement) {
  const perTenantFloors = tenantPlans.map((tenant) =>
    Math.ceil(tenant.dnInstances / Math.max(1, maxTenantDnPerServer))
  );
  return {
    antiAffinityFloor: Math.max(0, ...tenantPlans.map((tenant) => tenant.replicasPerShard)),
    tenantHostFloor: dnTenantPlacement === "isolated"
      ? perTenantFloors.reduce((sum, count) => sum + count, 0)
      : Math.max(0, ...perTenantFloors)
  };
}

function getCnSiteHostFloor(n,limit,production){return Math.max(Math.ceil(n/Math.max(1,limit)),production&&n>=2?2:0);}

function getCnPlacementFloors(tenantPlans, azCount, maxCnPerServer, cnTenantPlacement, environment, tenantLimit=1) {
  const tenantTotals = tenantPlans.map((tenant) => tenant.cnByAz
    ? tenant.cnByAz.reduce((sum, count) => sum + count, 0)
    : tenant.cnPerAz * azCount);
  if (environment === "production") {
    const limit=Math.min(maxCnPerServer,tenantLimit);
    const floors=tenantPlans.map((t,i)=>t.cnByAz?t.cnByAz.reduce((sum,n)=>sum+getCnSiteHostFloor(n,limit,true),0):Math.ceil(tenantTotals[i]/limit));
    return {
      isolationFloor: cnTenantPlacement === "isolated"
        ? floors.reduce((sum, count) => sum + count, 0)
        : Math.max(0, ...floors)
    };
  }
  if (cnTenantPlacement !== "isolated") return {};
  return {
    isolationFloor: tenantPlans.reduce(
      (sum, tenant) => sum + Math.ceil(tenant.cnPerAz / Math.max(1, maxCnPerServer)) * azCount,
      0
    )
  };
}

function getCnWaterMultiplier(){
  return $("cnCalibrationWaterMode").value==="safe"?1:numberValue("cpuLimit");
}

function calculate(options = {}) {
  const businessTenantSpecs = getBusinessPlanningSpecs();
  assertPlanningInputs("business");
  const environment = $("environmentType").value;
  const mode = $("deploymentMode").value;
  const shape = $("dbShape").value;
  const product=getPlanningProduct();
  const gtmBindMode = $("gtmBindMode").value;
  const demandOnly=demandMode(),dualSizing=demandOnly||$("onlineSizingBasis").value==="dual";
  const sqlPerTxn = dualSizing?null:numberValue("sqlPerTxn");
  const sqlPerTxnSource=dualSizing?null:$("sqlPerTxnSource").value.trim();
  const singleCoreTps = demandOnly?null:numberValue("singleCoreTps");
  const cpuCores = numberValue("cpuCores");
  const cpuLimit = demandOnly?null:getCnWaterMultiplier();
  const cnCalibrationWaterMode=$("cnCalibrationWaterMode").value;
  const cnCalibrationSource=demandOnly?"":$("cnCalibrationSource").value.trim();
  const years = numberValue("years");
  const growthFactor = numberValue("growthFactor");
  const transactionGrowthFactor = numberValue("transactionGrowthFactor");
  const maxShardTb = numberValue("maxShardTb");
  const dnReferenceCores = demandOnly?null:Math.max(1, numberValue("dnReferenceCores"));
  const dnReferenceMemoryGb = demandOnly?null:Math.max(1, numberValue("dnReferenceMemoryGb"));
  const dnCalibration = demandOnly?{unit:"未标定",effectiveTps:null,description:"仅按数据量和单主 DN 容量水位规划分片。DN 吞吐、跨片放大和热点待压测。"}:getDnCalibration();
  const dnReferenceTps = dnCalibration.effectiveTps;
  const dnSingleCoreTps = demandOnly?null:dnReferenceTps / dnReferenceCores;
  const safeShardTps = dnReferenceTps;
  if(!demandOnly)syncDnPlanningOutputs({ dnSingleCoreTps, safeShardTps });
  $("dnCalibrationDescription").textContent = dnCalibration.description;
  const forceEven = $("forceEven").checked;
  const forceEvenShards = $("forceEvenShards").checked;
  const serverProfile = $("businessServerProfile").value;
  const serverConfigMode = $("businessServerConfigMode").value;
  const reserveRatio = Math.min(0.8, Math.max(0, numberValue("businessReserveRatio")));
  const drCapacityRatio = Math.min(1, Math.max(0.25, numberValue("businessDrCapacityRatio")));
  const componentSpecs = getBusinessComponentSpecs({ serverConfigMode, cpuCores, serverProfile });
  const resourceReduction = getResourceReductionConfig("business", environment, componentSpecs.dn.maxInstances);
  const requestedComponentLayout = resourceReduction.requestedComponentLayout;
  const requestedGtmAffinity = resourceReduction.requestedGtmAffinity;

  const growthPower = Math.pow(growthFactor, years);
  const transactionGrowthPower = Math.pow(transactionGrowthFactor, years);
  const allCnSpecsManual = businessTenantSpecs.every(tenant => tenant.cnSizingMode === "manual"
    && (tenant.workloadMode !== "split" || tenant.batchSizingMode === "manual"));
  // Manual sizes retain their own memory budget; automatic sizes use the configured planning ratio.
  const cnPlanningCores = demandOnly||allCnSpecsManual ? cpuCores : getCnFittingCores(componentSpecs.cn, reserveRatio, cpuCores);
  const cnSingleNodeTps = demandOnly?null:singleCoreTps * cnPlanningCores * cpuLimit;
  const needsGlobalCnQps = !demandOnly && dualSizing && businessTenantSpecs.some(spec=>spec.workloadMode!=="split");
  const cnCoreSafeQps = needsGlobalCnQps ? numberValue("cnReferenceQpsPerCore") * cpuLimit : null;
  const dnSafeQps = !demandOnly && dualSizing && $("dnReferenceQps").value.trim()!==""
    ? numberValue("dnReferenceQps") * dnCalibration.water : null;
  const azCount = getAzCount(mode);
  const siteCapacityFactors = getSiteCapacityFactors(mode, drCapacityRatio);
  const configuredManagementNodes = integerValue("businessManagementNodes", 0);
  const recommendedManagementNodes = getRecommendedManagementNodes(environment, mode);
  const managementNodes = configuredManagementNodes || recommendedManagementNodes;
  const tenantPlans = buildBusinessTenantPlans({
    shape,
    specs: businessTenantSpecs,
    sqlPerTxn,dualSizing,cnCoreSafeQps,dnSafeQps,...(demandOnly?{demandOnly}:{}),
    cnSingleNodeTps,
    singleCoreTps,
    cpuCores: cnPlanningCores,
    cpuLimit,
    cnCalibrationWaterMode,
    growthPower,
    transactionGrowthPower,
    maxShardTb,
    safeShardTps,
    dnSingleCoreTps,
    dnReferenceCores,
    dnReferenceMemoryGb,
    dnReferenceTps,
    mode,
    environment,
    azCount,
    siteCapacityFactors,
    forceEven,
    forceEvenShards,
    localTemplateOnly:options.localTemplateOnly===true
  });
  if(options.previewTenantPlans)return {tenantPlans};
  const businessTenants = tenantPlans.length;
  const distributedTenants = tenantPlans.filter((tenant) => tenant.isDistributed).length;
  const totalQps = tenantPlans.reduce((sum, tenant) => sum + tenant.qps, 0);
  const businessTxnTps = tenantPlans.reduce((sum, tenant) => sum + tenant.businessTxnTps, 0);
  const dataTb = tenantPlans.reduce((sum, tenant) => sum + tenant.dataTb, 0);
  const futureDataTb = tenantPlans.reduce((sum, tenant) => sum + tenant.futureDataTb, 0);
  const cnPerAz = tenantPlans.reduce((sum, tenant) => sum + tenant.cnPerAz, 0);
  const shardCount = tenantPlans.reduce((sum, tenant) => sum + tenant.shardCount, 0);
  const dnInstances = tenantPlans.reduce((sum, tenant) => sum + tenant.dnInstances, 0);
  const replicasPerShard = Math.max(...tenantPlans.map((tenant) => tenant.replicasPerShard));
  const totalCn = tenantPlans.reduce((sum, tenant) => sum + tenant.totalCn, 0);
  const shardByCapacity = tenantPlans.reduce((sum, tenant) => sum + tenant.shardByCapacity, 0);
  const shardByTps = tenantPlans.every(tenant=>Number.isFinite(tenant.shardByTps)) ? tenantPlans.reduce((sum, tenant) => sum + tenant.shardByTps, 0) : null;
  const minShards = tenantPlans.every(t=>Number.isFinite(t.minShards))?tenantPlans.reduce((sum, tenant) => sum + tenant.minShards, 0):null;
  const cnRaw = tenantPlans.reduce((sum, tenant) => sum + tenant.cnRaw, 0);
  const hasDedicatedDistributedTenant = tenantPlans.some((tenant) => tenant.isDistributed && tenant.deploymentStrategy === "dedicated");
  const effectiveGtmBindMode = gtmBindMode === "auto" && hasDedicatedDistributedTenant ? "dedicated" : gtmBindMode;
  const gtmBinding = getGtmBinding(shape, distributedTenants, effectiveGtmBindMode);
  const recommendedGtmReplicasPerGroup = getRecommendedBusinessGtmReplicas(environment, mode);
  const configuredGtmReplicasPerGroup = integerValue("businessGtmReplicasPerGroup", 0);
  const gtmReplicasPerGroup = configuredGtmReplicasPerGroup || recommendedGtmReplicasPerGroup;
  const gtmNodes = shape === "distributed" && gtmBinding.kind !== "none"
    ? gtmBinding.groupCount * gtmReplicasPerGroup
    : 0;
  assertPlanningScale(totalCn + dnInstances + gtmNodes + managementNodes, "instances");
  applyGtmLabels(tenantPlans, gtmBinding, gtmNodes);
  const controlResources=getControlResources();
  const businessServerPlan = buildBusinessServerSizing({
    controlResources,environment,
    mode,
    shape,
    serverProfile,
    requestedComponentLayout,
    requestedGtmAffinity,
    serverConfigMode,
    componentSpecs,
    reserveRatio,
    drCapacityRatio,
    siteCapacityFactors,
    azCount,
    totalCn,
    dnInstances,
    gtmNodes,
    gtmReplicasPerGroup,
    gtmBinding,
    managementNodes,
    futureDataTb,
    maxShardTb,
    tenantPlans,
    resourceReduction
  });

  return {
    product,controlResources,environment,
    mode,
    shape,
    gtmBindMode,
    deploymentShape: GoldenDBVersionCapabilities.effectiveDeploymentShape(distributedTenants,businessTenants),
    qps: totalQps,
    sqlPerTxn,sqlPerTxnSource,dualSizing,cnCoreSafeQps,dnSafeQps,...(demandOnly?{demandOnly}:{}),
    singleCoreTps,
    cpuCores,
    cnPlanningCores,
    cpuLimit,cnCalibrationWaterMode,cnCalibrationSource,
    years,
    growthFactor,
    growthPower,
    transactionGrowthFactor,
    transactionGrowthPower,
    dataTb,
    maxShardTb,
    minShards,
    safeShardTps,
    dnSingleCoreTps,
    dnReferenceCores,
    dnReferenceMemoryGb,
    dnReferenceTps,
    businessTenants,
    dnCalibration,
    requestedDistributedTenants: distributedTenants,
    distributedTenants,
    forceEven,
    forceEvenShards,
    businessTxnTps,
    cnSingleNodeTps,
    cnRaw,
    cnPerAz,
    futureDataTb,
    shardByCapacity,
    shardByTps,
    shardCount,
    replicasPerShard,
    dnInstances,
    azCount,
    managementNodes,
    recommendedManagementNodes,
    configuredManagementNodes,
    requestedGtmAffinity,
    totalCn,
    gtmBinding,
    gtmNodes,
    gtmReplicasPerGroup,
    configuredGtmReplicasPerGroup,
    recommendedGtmReplicasPerGroup,
    tenantPlans,
    serverProfile,
    serverConfigMode,
    componentSpecs,
    reserveRatio,
    drCapacityRatio,
    siteCapacityFactors,
    resourceReduction,
    serverSizing: businessServerPlan
  };
}

function calculateReverse() {
  assertPlanningInputs("reverse");
  const product=getPlanningProduct();
  const controlResources=getControlResources();
  const environment = $("environmentType").value;
  const mode = $("reverseDeploymentMode").value;
  const goal = $("reverseGoal").value;
  const serverCount = integerValue("reverseServerCount", 1);
  const serverType = $("reverseServerType").value;
  const cpuCores = numberValue("reverseCpuCores");
  const memoryGb = numberValue("reverseMemoryGb");
  const diskTb = numberValue("reverseDiskTb");
  const storage = readStorageProfile(field => $("reverseStorage" + field).value);
  const dataDiskCount = storage.mode === "net" ? workloadNumber($("reverseStorageDiskCount").value, "数据盘总数量", 1, true, 2000) : 1;
  const dataDiskTb = storage.mode === "net" ? workloadNumber($("reverseStorageDiskTb").value, "单盘容量TB", Number.MIN_VALUE) : diskTb;
  const reserveRatio = Math.min(0.8, Math.max(0, numberValue("reverseReserveRatio")));
  const maxDnPerServer = getPocInstanceLimit("reverse", "dn", integerValue("reverseMaxDnPerServer", 1));
  const maxCnPerServer = getPocInstanceLimit("reverse", "cn", integerValue("reverseMaxCnPerServer", 1));
  const azCount = getAzCount(mode);
  const drCapacityRatio=numberValue("reverseDrCapacityRatio");
  const siteCapacityFactors=getSiteCapacityFactors(mode,drCapacityRatio);
  const tenantPlans = buildReverseTenantPlans({
    specs: reverseTenantSpecs, productMode:product.mode, mode,
    environment,
    azCount,siteCapacityFactors
  });
  const businessTenants = tenantPlans.length;
  const distributedTenants = tenantPlans.filter((tenant) => tenant.isDistributed).length;
  const requestedDistributedTenants = distributedTenants;
  const requestedReplicas = Math.min(...tenantPlans.map((tenant) => tenant.requestedReplicas));
  const replicasPerShard = Math.max(...tenantPlans.map((tenant) => tenant.replicasPerShard));
  const shardCount = tenantPlans.reduce((sum, tenant) => sum + tenant.shardCount, 0);
  const actualDnInstances = tenantPlans.reduce((sum, tenant) => sum + tenant.dnInstances, 0);
  const configuredManagementNodes = integerValue("reverseManagementNodes", 0);
  const recommendedManagementNodes = getRecommendedManagementNodes(environment, mode);
  const managementNodes = configuredManagementNodes || recommendedManagementNodes;
  const configuredGtmBindMode = $("reverseGtmBindMode").value;
  const hasDedicatedDistributedTenant = tenantPlans.some((tenant) => tenant.isDistributed && tenant.deploymentStrategy === "dedicated");
  const effectiveGtmBindMode = configuredGtmBindMode === "auto" && hasDedicatedDistributedTenant ? "dedicated" : configuredGtmBindMode;
  const shape = distributedTenants ? "distributed" : "centralized";
  const gtmBinding = getGtmBinding(shape, distributedTenants, effectiveGtmBindMode);
  const recommendedGtmReplicasPerGroup = getRecommendedReverseGtmReplicas(environment, mode);
  const configuredGtmReplicasPerGroup = integerValue("reverseGtmReplicasPerGroup", 0);
  const gtmReplicasPerGroup = configuredGtmReplicasPerGroup || recommendedGtmReplicasPerGroup;
  const gtmNodes = gtmBinding.kind === "none" ? 0 : gtmBinding.groupCount * gtmReplicasPerGroup;
  assertPlanningScale(tenantPlans.reduce((sum, tenant) => sum + tenant.totalCn + tenant.dnInstances, 0) + gtmNodes + managementNodes, "instances");
  applyGtmLabels(tenantPlans, gtmBinding, gtmNodes);
  const cnPerAz = tenantPlans.reduce((sum, tenant) => sum + tenant.cnPerAz, 0);
  const totalCn = tenantPlans.reduce((sum,tenant)=>sum+tenant.totalCn,0);
  const usedSlots = totalCn + actualDnInstances + gtmNodes + managementNodes;
  const usableServerCount = Math.max(1, Math.floor(serverCount * (1 - reserveRatio)));
  const cpuDemandCores = tenantPlans.reduce(
    (sum, tenant) => sum + tenant.cnCpuDemand + tenant.dnCpuDemand,
    0
  ) + gtmNodes * controlResources.gtm.cpu + managementNodes * controlResources.management.cpu;
  const memoryDemandGb = tenantPlans.reduce(
    (sum, tenant) => sum + tenant.cnMemoryDemand + tenant.dnMemoryDemand,
    0
  ) + gtmNodes * controlResources.gtm.memory + managementNodes * controlResources.management.memory;
  const reverseComponentSpecs = Object.fromEntries(componentServerDefinitions.map(({ key, label, purpose }) => [key, {
    key,
    label,
    purpose,
    source: "customer",
    sourceLabel: "资源约束机型",
    model: getServerTypeLabel(serverType),
    arch: "other",
    archLabel: "客户服务器平台",
    os: "other",
    osLabel: "按版本兼容清单复核",
    sockets: 1,
    cores: cpuCores,
    memoryGb,
    network: "按客户资源池配置",
    systemDisk: "系统盘与数据盘隔离",
    dataDiskTb,
    dataDiskCount,
    diskTb,
    storage,
    maxInstances: key === "cn" ? maxCnPerServer : key === "dn" ? maxDnPerServer : key === "gtm" ? 2 : 1
  }]));
  getDiskCapacity(reverseComponentSpecs.dn, reserveRatio);
  const resourceReduction = getResourceReductionConfig("reverse", environment, maxDnPerServer);
  const requestedComponentLayout = resourceReduction.requestedComponentLayout;
  const requestedGtmAffinity = resourceReduction.requestedGtmAffinity;
  const dnPlacementFloors = getDnPlacementFloors(
    tenantPlans,
    resourceReduction.maxTenantDnPerServer,
    resourceReduction.dnTenantPlacement
  );
  const cnPlacementFloors = getCnPlacementFloors(
    tenantPlans,
    azCount,
    maxCnPerServer,
    resourceReduction.cnTenantPlacement,
    environment,resourceReduction.maxTenantCnPerServer
  );
  const reverseComponentDemands = {
    cn: {
      instances: totalCn,
      cpuCores: tenantPlans.reduce((sum, tenant) => sum + tenant.cnCpuDemand, 0),
      memoryGb: tenantPlans.reduce((sum, tenant) => sum + tenant.cnMemoryDemand, 0),
      diskTb: 0,
      ...cnPlacementFloors
    },
    dn: {
      instances: actualDnInstances,
      cpuCores: tenantPlans.reduce((sum, tenant) => sum + tenant.dnCpuDemand, 0),
      memoryGb: tenantPlans.reduce((sum, tenant) => sum + tenant.dnMemoryDemand, 0),
      diskTb: tenantPlans.reduce((sum, tenant) => sum + tenant.futureDataTb * tenant.replicasPerShard, 0),
      ...dnPlacementFloors
    },
    gtm: {
      instances: gtmNodes,
      cpuCores: gtmNodes * controlResources.gtm.cpu,
      memoryGb: gtmNodes * controlResources.gtm.memory,
      diskTb: 0,
      antiAffinityFloor: resourceReduction.allowGtmGroupColocation && gtmBinding.groupCount
        ? Math.ceil(gtmNodes / gtmBinding.groupCount)
        : gtmNodes
    },
    management: { instances: managementNodes, cpuCores: managementNodes * controlResources.management.cpu, memoryGb: managementNodes * controlResources.management.memory, diskTb: 0 }
  };
  const reverseLayoutResolution = resolveBusinessComponentLayout(
    requestedComponentLayout,
    requestedGtmAffinity,
    environment,
    reverseComponentSpecs,
    "customer"
  );
  const effectiveReverseLayout = reverseLayoutResolution.effectiveLayout;
  const baseComponentSizing = calculateComponentServerCounts({
    environment,
    effectiveLayout: effectiveReverseLayout,
    layoutResolution: reverseLayoutResolution,
    azCount,
    componentSpecs: reverseComponentSpecs,
    componentDemands: reverseComponentDemands,
    reserveRatio
  });
  const reverseResourcePools = buildTenantResourcePools({ tenantPlans, managementNodes, gtmNodes, gtmBinding, azCount });
  const poolSizings = reverseResourcePools.map((pool) => {
    const poolDemands = buildReversePoolDemands(pool, {
      controlResources,azCount,
      maxCnPerServer,
      environment,
      resourceReduction
    });
    const sizing = calculateComponentServerCounts({
      environment,
      effectiveLayout: effectiveReverseLayout,
      layoutResolution: reverseLayoutResolution,
      azCount,
      componentSpecs: reverseComponentSpecs,
      componentDemands: poolDemands,
      reserveRatio
    });
    // Reuse the same site CN and DN demands as actual placement.
    const siteComponentDemands = buildBusinessSiteDemands({
      mode, azCount, environment, resourceReduction, componentSpecs: reverseComponentSpecs,
      siteCapacityFactors,controlResources,
      tenantPlans: pool.tenantPlans,
      managementNodes: pool.managementNodes, gtmPlacements: pool.gtmPlacements
    });
    const siteSizing = siteComponentDemands.map(componentDemands => calculateComponentServerCounts({
      environment, effectiveLayout: effectiveReverseLayout, layoutResolution: reverseLayoutResolution,
      azCount: 1, componentSpecs: reverseComponentSpecs, componentDemands, reserveRatio
    }));
    return { ...pool, componentDemands: poolDemands, siteComponentDemands, siteSizing,
      sizing: aggregateSiteComponentSizing(sizing, siteSizing) };
  });
  const componentSizing = aggregateSiteComponentSizing(baseComponentSizing, poolSizings.map((pool) => pool.sizing));
  componentSizing.poolSizings = poolSizings;
  const allowColocation = componentSizing.effectiveLayout !== "dedicated" && componentSizing.effectiveLayout !== "gtmMgrMixed";
  const requiredDedicatedServers = componentSizing.dedicatedServers;
  const siteHostRequirements = Array.from({ length: azCount }, (_, azIndex) =>
    poolSizings.reduce((sum, pool) => sum + pool.siteSizing[azIndex].recommendedServers, 0));
  // The current reverse inventory assigns host i to AZ i % azCount. Invert that contract.
  const requiredServerCount = Math.max(componentSizing.recommendedServers,
    ...siteHostRequirements.map((count, index) => count ? (count - 1) * azCount + index + 1 : 0));
  let resourceState = getResourceState(serverCount, requiredServerCount, usableServerCount, environment);
  const serverPlan = buildServerPlan({
    controlResources,serverCount,
    azCount,
    mode,
    environment,
    allowColocation,
    componentLayout: componentSizing.effectiveLayout,
    componentSizing,
    componentSpecs: reverseComponentSpecs,
    reserveRatio,
    totalCn,
    dnInstances: actualDnInstances,
    tenantPlans,
    gtmNodes,
    gtmBinding,
    managementNodes,
    maxDnPerServer,
    maxCnPerServer,
    maxTenantDnPerServer: resourceReduction.maxTenantDnPerServer,
    maxTenantCnPerServer: resourceReduction.maxTenantCnPerServer,
    allowShardColocation: resourceReduction.allowShardColocation,
    allowGtmGroupColocation: resourceReduction.allowGtmGroupColocation,
    cnTenantPlacement: resourceReduction.cnTenantPlacement,
    dnTenantPlacement: resourceReduction.dnTenantPlacement
  });
  const cnTenantIsolationViolations = getCnTenantIsolationViolations(serverPlan, resourceReduction.cnTenantPlacement);
  const centerQuotaAudit = siteHostRequirements.map((required, azIndex) => {
    const local = serverPlan.filter(server => server.azIndex === azIndex);
    const assigned = local.filter(server => server.componentKeys.length > 0).length;
    return { azIndex, az: getAzNames(mode, azCount)[azIndex], required, available: local.length,
      assigned, missing: Math.max(0, required - assigned) };
  });
  if (centerQuotaAudit.some(site => site.missing)) resourceState = "不足";
  const cnSameTenantHostViolations = getCnSameTenantHostViolations(serverPlan,resourceReduction.maxTenantCnPerServer);
  const cnPlacementAudit = getCnPlacementAudit(serverPlan, tenantPlans, azCount);
  const dnTenantIsolationViolations = getDnTenantIsolationViolations(serverPlan, resourceReduction.dnTenantPlacement);
  const dnReplicaHostViolations = getDnReplicaHostViolations(serverPlan);
  const gtmReplicaHostViolations = getGtmReplicaHostViolations(serverPlan);
  const managementHostViolations = getManagementHostViolations(serverPlan);
  const controlPlaneAudit = getControlPlanePlacementAudit(serverPlan, managementNodes, gtmNodes);
  const tenantResourcePoolAudit = getTenantResourcePoolAudit(serverPlan, tenantPlans);
  const gtmGroupPlacementAudit = getGtmGroupPlacementAudit(serverPlan, { tenantPlans, gtmNodes, gtmBinding, azCount });
  const capacityViolations = serverPlan.filter((server) => server.resourceAudit && !server.resourceAudit.withinWatermark);
  const dnCenterDistribution = getDnCenterDistribution(serverPlan, mode, azCount);
  if (!cnPlacementAudit.complete || !controlPlaneAudit.complete || capacityViolations.length) resourceState = "不足";
  // Equal counts cannot establish valid instance identity or placement.
  if (!getPlanRoleIdentityAudit({ reverse: true, serverPlan, tenantPlans, mode, azCount,
    gtmBinding, gtmNodes, gtmReplicasPerGroup, managementNodes }).complete) resourceState = "不足";
  if (getDnPlacementIssues({ reverse: true, serverPlan, tenantPlans, mode, azCount }).length) resourceState = "不足";
  const scores = scoreReversePlan({
    environment,
    goal,
    resourceState,
    serverCount,
    requiredServerCount,
    allowColocation,
    cnPerAz,
    shardCount,
    replicasPerShard,
    serverPlan
  });
  const futureDataTb = tenantPlans.reduce((sum, tenant) => sum + tenant.futureDataTb, 0);
  const storedDataTb = tenantPlans.reduce((sum, tenant) => sum + tenant.futureDataTb * tenant.replicasPerShard, 0);
  if (![futureDataTb, storedDataTb].every(Number.isFinite)) throw new PlanningInputError("反推规划数据总量或副本容量超出数值范围");

  return {
    reverse: true,
    environment,
    goal,
    serverCount,
    serverType,
    cpuCores,
    memoryGb,
    diskTb,
    reserveRatio,
    cpuDemandCores,
    memoryDemandGb,
    requestedComponentLayout,
    componentLayout: componentSizing.effectiveLayout,
    componentLayoutLabel: componentSizing.effectiveLabel,
    requestedGtmAffinity,
    gtmAffinity: componentSizing.gtmAffinity,
    gtmAffinityLabel: componentSizing.gtmAffinityLabel,
    componentSizing,
    componentSpecs: reverseComponentSpecs,
    centerQuotaAudit,
    maxDnPerServer,
    maxCnPerServer,
    resourceReduction,
    cnTenantIsolationViolations,
    cnSameTenantHostViolations,
    cnPlacementAudit,
    dnTenantIsolationViolations,
    dnReplicaHostViolations,
    gtmReplicaHostViolations,
    managementHostViolations,
    controlPlaneAudit,
    tenantResourcePoolAudit,
    gtmGroupPlacementAudit,
    capacityViolations,
    dnCenterDistribution,
    allowColocation,
    requestedReplicas,
    requestedDistributedTenants,
    mode,
    shape,product,siteCapacityFactors,drCapacityRatio,controlResources,
    deploymentShape: GoldenDBVersionCapabilities.effectiveDeploymentShape(distributedTenants,businessTenants),
    businessTenants,
    distributedTenants,
    cnPerAz,
    shardCount,
    replicasPerShard,
    dnInstances: actualDnInstances,
    azCount,
    managementNodes,
    recommendedManagementNodes,
    configuredManagementNodes,
    totalCn,
    gtmBinding,
    gtmNodes,
    gtmReplicasPerGroup,
    configuredGtmReplicasPerGroup,
    recommendedGtmReplicasPerGroup,
    tenantPlans,
    requiredServerCount,
    requiredDedicatedServers,
    usableServerCount,
    usedSlots,
    resourceState,
    scores,
    serverPlan,
    primaryBalance: serverPlan.primaryBalance,
    futureDataTb,
    storedDataTb,
    storageDemandComplete: tenantPlans.every(tenant => tenant.storageDemandKnown),
    maxShardTb: 2,
    minShards: 2
  };
}

function getReverseDefaultShardCount(goal, businessTenants, distributedTenants, azCount) {
  const base = Math.max(2, distributedTenants || businessTenants);
  if (goal === "performance") return maybeEven(Math.max(base, azCount * 2), true);
  if (goal === "availability") return maybeEven(Math.max(base, azCount), true);
  return maybeEven(Math.max(base, azCount + 1), true);
}

function getManagementPlanningFloor(environment, mode) {
  if (mode === "local1az" && environment === "poc") return 1;
  return mode === "threeSiteFiveDc" ? 5 : 3;
}

function getRecommendedManagementNodes(environment, mode) {
  return environment === "production" && mode === "twoSiteThreeDc"
    ? 5
    : getManagementPlanningFloor(environment, mode);
}

function getRecommendedReverseGtmReplicas(environment, mode) {
  return getRecommendedBusinessGtmReplicas(environment, mode);
}

function getReverseGtmNodes(environment, mode, binding) {
  if (binding.kind === "none") return 0;
  return binding.groupCount * getRecommendedReverseGtmReplicas(environment, mode);
}

function getReverseCnPerAz(environment, goal, serverCount, azCount) {
  const base = environment === "poc" ? 1 : 2;
  if (goal === "performance") return Math.max(base, Math.ceil(serverCount * 0.28 / azCount));
  if (goal === "availability") return base;
  return Math.max(base, Math.ceil(serverCount * 0.2 / azCount));
}

function getResourceState(serverCount, requiredServerCount, usableServerCount, environment) {
  if (serverCount < requiredServerCount) return "不足";
  if (environment === "production" && usableServerCount < requiredServerCount) return "临界";
  return "充足";
}

const componentArchLabels = {
  x86_64: "x86_64 国产平台",
  arm64: "ARM64 国产平台",
  other: "其他 / 待确认"
};

const componentOsLabels = {
  kylin: "银河麒麟",
  bclinux: "BC-Linux for Euler",
  uos: "统信 UOS",
  newstart: "中兴新支点",
  other: "其他 / 待确认"
};

function getBusinessComponentSpecs(config) {
  const profileAdjust = getBusinessProfileAdjust(config.serverProfile);
  const specs = Object.fromEntries(componentServerDefinitions.map((definition) => {
    const customEnabled = config.serverConfigMode === "customer" && $(componentInputId(definition.key, "Enabled")).checked;
    const recommendedMax = definition.key === "cn"
      ? Math.max(1, Math.floor(definition.maxInstances * profileAdjust.cn))
      : definition.key === "dn"
        ? Math.max(1, Math.floor(definition.maxInstances * profileAdjust.dn))
        : definition.maxInstances;
    const recommended = {
      model: `推荐${definition.label}国产服务器`,
      cpuModel: "以 GoldenDB 版本兼容清单及客户信创目录为准",
      arch: "other",
      os: "other",
      sockets: definition.sockets,
      cores: definition.key === "cn" ? config.cpuCores : definition.cores,
      memoryGb: definition.memoryGb,
      network: "至少双业务/管理冗余链路，带宽按压测复核",
      systemDisk: "系统盘 RAID1，与数据盘隔离",
      dataDiskTb: definition.dataDiskTb,
      dataDiskCount: definition.dataDiskCount,
      diskTb: definition.dataDiskTb * definition.dataDiskCount,
      maxInstances: recommendedMax
    };
    const spec = customEnabled ? {
      model: $(componentInputId(definition.key, "Model")).value.trim() || "客户机型未填写",
      cpuModel: $(componentInputId(definition.key, "CpuModel")).value.trim() || "CPU 型号未填写",
      arch: $(componentInputId(definition.key, "Arch")).value,
      os: $(componentInputId(definition.key, "Os")).value,
      sockets: integerValue(componentInputId(definition.key, "Sockets"), 1),
      cores: integerValue(componentInputId(definition.key, "Cores"), 1),
      memoryGb: numberValue(componentInputId(definition.key, "MemoryGb")),
      network: $(componentInputId(definition.key, "Network")).value.trim() || "网络规格未填写",
      systemDisk: $(componentInputId(definition.key, "SystemDisk")).value.trim() || "系统盘规格未填写",
      dataDiskTb: numberValue(componentInputId(definition.key, "DataDiskTb")),
      dataDiskCount: integerValue(componentInputId(definition.key, "DataDiskCount"), 1),
      maxInstances: integerValue(componentInputId(definition.key, "MaxInstances"), 1)
    } : recommended;
    if (customEnabled) spec.diskTb = spec.dataDiskTb * spec.dataDiskCount;

    return [definition.key, {
      key: definition.key,
      label: definition.label,
      purpose: definition.purpose,
      source: customEnabled ? "customer" : "recommended",
      sourceLabel: customEnabled ? "客户机型" : "推荐规格",
      ...spec,
      archLabel: componentArchLabels[spec.arch],
      osLabel: componentOsLabels[spec.os]
    }];
  }));
  const source = $("businessHostModelSource").value;
  if (source !== "component") {
    if (!Object.hasOwn(specs, source)) throw new PlanningInputError("统一宿主机型选项无效");
    const hardware = specs[source];
    Object.keys(specs).forEach(key => {
      const { key: componentKey, label, purpose, maxInstances } = specs[key];
      specs[key] = { ...hardware, key: componentKey, label, purpose, maxInstances,
        sourceLabel: `${hardware.sourceLabel} · 统一采用${componentServerDefinitions.find(d => d.key === source).label}机型` };
    });
  }
  for (const key of Object.keys(specs)) {
    specs[key].storage = readBusinessStorageProfile(source === "component" ? key : source);
    if (specs[key].storage.mode === "net") getDiskCapacity(specs[key],0);
  }
  for (const key of ["cn", "dn"]) specs[key].maxInstances = getPocInstanceLimit("business", key, specs[key].maxInstances);
  return specs;
}

function getPocInstanceLimit(prefix, key, fallback) {
  if ($("environmentType").value !== "poc") return fallback;
  if (!$(`${prefix}DensityEnabled`).checked) return planningLimits.instances;
  return integerValue(`${prefix}Poc${key === "cn" ? "Cn" : "Dn"}Limit`, 0) || fallback;
}

const dnPrimaryLabels = { balanced: "生产中心均衡", centerA: "主分片集中中心 A", centerB: "主分片集中中心 B" };

function getDnReplicaAz(tenant, group, replica, config) {
  const policy = tenant.primaryStrategy || "balanced";
  if (!Object.hasOwn(dnPrimaryLabels, policy)) throw new PlanningInputError("租户主分布策略无效，请重新选择。");
  const production = Array.from({ length: config.azCount }, (_, index) => index).filter(index => !isDisasterSite(config.mode, index));
  const primary=GoldenDBLeaderBalance.choosePrimarySite(policy,production,group-1);
  if (primary==null || primary>=config.azCount) throw new PlanningInputError("当前只有一个机房，不能选择中心 B 作为主中心；请修改租户主分布策略。");
  // Reserve one data copy per available site before allocating extra copies.
  // For 5 replicas in 3 centers this gives 2+2+1, independent of the primary site.
  const alternateProduction=production.filter(az=>az!==primary);
  const remote=Array.from({length:config.azCount},(_,az)=>az).filter(az=>!production.includes(az));
  const firstCycle=[primary,...alternateProduction,...remote];
  return firstCycle[(replica-1)%firstCycle.length];
}

function renderPrimarySelector(tenant, index, mode) {
  return `<label class="field compact-field"><span>正常运行主分布策略</span><select class="tenant-input" data-mode="${mode}" data-index="${index}" data-key="primaryStrategy">${Object.entries(dnPrimaryLabels).map(([key, label]) => `<option value="${key}" ${(tenant.primaryStrategy || "balanced") === key ? "selected" : ""}>${label}</option>`).join("")}</select></label>`;
}

function getDnPlacementIssues(data) {
  const servers = getPlanServers(data);
  const issues = [];
  data.tenantPlans.forEach(tenant => {
    let missing = 0, wrongSite = 0;
    for (let group = 1; group <= tenant.shardCount; group++) {
      for (let replica = 1; replica <= tenant.replicasPerShard; replica++) {
        const role = `${getTenantKey(tenant)}-DN-G${group}-${replica === 1 ? "Master" : `Slave${replica - 1}`}`;
        const hosts = servers.filter(server => server.roles.includes(role));
        if (hosts.length !== 1) missing++;
        else if (hosts[0].azIndex !== getDnReplicaAz(tenant, group, replica, data)) wrongSite++;
      }
    }
    if (missing || wrongSite) issues.push(`${displayTenantKey(getTenantKey(tenant), data.tenantPlans)} DN 副本未完整落位或重复 ${missing} 个、目标中心不符 ${wrongSite} 个；请增加目标中心可用资源或调整分片/副本，不能跨中心兜底。`);
  });
  return issues;
}

function getDnFailureCoverage(data) {
  const servers = getPlanServers(data);
  const identity = getPlanRoleIdentityAudit(data);
  const azNames = getAzNames(data.mode, data.azCount);
  return data.tenantPlans.flatMap(tenant => {
    const key = getTenantKey(tenant);
    const roles = new Map();
    servers.forEach((host, hostIndex) => host.roles.forEach(role => {
      const parsed = parseDnPlacementRole(role);
      if (parsed?.tenant !== key) return;
      const canonical = role.replace(/-Slave$/, "-Slave1");
      if (!roles.has(canonical)) roles.set(canonical, []);
      roles.get(canonical).push({host,hostIndex});
    }));
    // Only uniquely placed, expected replicas on resource-valid hosts are evidence.
    const groups = Array.from({length:tenant.shardCount}, (_,i) => {
      const copies = [];
      for (let replica=1; replica<=tenant.replicasPerShard; replica++) {
        const role = `${key}-DN-G${i+1}-${replica===1?"Master":`Slave${replica-1}`}`;
        const placed = roles.get(role) || [];
        const demand = getRoleResourceDemand(role,data.tenantPlans,data);
        if (placed.length===1 && identity.validRoleHosts.get(role) === placed[0].host
          && !demand.unknown && Number.isFinite(demand.disk)
          && placed[0].host.resourceAudit?.withinWatermark) copies.push(placed[0]);
      }
      return {group:i+1,copies};
    });
    const describe = ids => ids.length ? `${ids.slice(0,12).map(n=>`G${n}`).join("、")}${ids.length>12?`等${ids.length}个Group`:""}` : "无";
    const name = displayTenantKey(key,data.tenantPlans);
    const scope = "只检查预期副本唯一落位、目标中心/资源池/组件类型及服务器水位；存活不等于可提升为主，gSync配置、复制追平、仲裁、接管性能和RPO/RTO未验证，不累加从副本TPS。";
    const normalMissing = groups.filter(g=>!g.copies.length).map(g=>g.group);
    const rows = [{tenant:key,scenario:"normal",missing:normalMissing,error:normalMissing.length>0,
      text:`${name} DN 正常副本覆盖：无有效副本Group ${describe(normalMissing)}。${scope}`}];
    const hostFailures = [];
    const usedHosts = new Set(groups.flatMap(g=>g.copies.map(c=>c.hostIndex)));
    usedHosts.forEach(hostIndex=>{
      const missing = groups.filter(g=>!g.copies.some(c=>c.hostIndex!==hostIndex)).map(g=>g.group);
      if(missing.length) hostFailures.push({host:servers[hostIndex].id,missing});
    });
    const hostMissing = [...new Set([...normalMissing,...hostFailures.flatMap(h=>h.missing)])].sort((a,b)=>a-b);
    rows.push({tenant:key,scenario:"host",missing:hostMissing,hostFailures,error:data.environment==="production"&&hostMissing.length>0,
      text:`${name} DN 单机故障副本覆盖：逐一模拟 ${usedHosts.size} 台有效DN宿主机失效，至少一种单机故障下无有效副本Group ${describe(hostMissing)}；${hostFailures.length} 个宿主机失效场景存在缺口。${data.environment==="production"?"生产必要条件检查":"POC故障余量仅提示"}。${scope}`});
    azNames.forEach((az,azIndex)=>{
      const missing = groups.filter(g=>!g.copies.some(c=>c.host.azIndex!==azIndex)).map(g=>g.group);
      // A local-only topology does not promise survival of its only data center.
      const required = data.environment==="production" && data.azCount>1 && !isDisasterSite(data.mode,azIndex);
      rows.push({tenant:key,scenario:"az",az,missing,error:required&&missing.length>0,
        text:`${name} DN ${az} 整中心故障副本覆盖：其余中心无有效副本Group ${describe(missing)}。${required?"生产中心容灾必要条件检查":"单中心/POC/灾备故障参考"}。${scope}`});
    });
    return rows;
  });
}

// V3b3b2: read-only, bounded DN replica rebuild placement. This is not recovery certification.
const dnRebuildCache = new WeakMap();

function getDnRebuildAudits(data, limits = {}) {
  const signature = JSON.stringify([data, limits]);
  const cached = dnRebuildCache.get(data);
  if (cached?.signature === signature) return cached.rows;
  const scope = "仅模拟单台DN宿主机失效后，在既有幸存主机上补回原AZ/池的DN副本；不迁移现存副本，不增加库存，不扣第二次恢复工作区。源候选不等于实际可读/复制追平；恢复策略、并发IO、控制面、RPO/RTO未验证。";
  const save = rows => { dnRebuildCache.set(data, {signature, rows}); return rows; };
  const unknown = reason => save([{host:null,status:"未评估",placementStatus:"未评估",placementError:false,error:false,
    lost:[],assignments:[],reason,text:`DN整机重建：未评估。${reason}。${scope}`}]);
  const hosts = getPlanServers(data);
  const sizing = data.reverse ? data : data.serverSizing;
  const reduction = data.resourceReduction;
  if (Object.values(limits).some(v=>!Number.isSafeInteger(v)||v<0)) return unknown("检查预算非法，不能绕过规模保护");
  const maxHosts = Math.min(200, Math.max(0, Math.floor(limits.maxHosts ?? 200)));
  const maxScenarios = Math.min(80, Math.max(0, Math.floor(limits.maxScenarios ?? 80)));
  const maxRoles = Math.min(1000, Math.max(0, Math.floor(limits.maxRoles ?? 1000)));
  const maxVisits = Math.min(20000, Math.max(0, Math.floor(limits.maxVisits ?? 20000)));
  const dnHosts = hosts.filter(h=>h.roles.some(isDnRole));
  const roleCount = hosts.reduce((sum,h)=>sum+h.roles.length,0);
  if (hosts.length>maxHosts || dnHosts.length>maxScenarios || roleCount>maxRoles) return unknown("超过本次结构审计预算（200台库存/80个故障场景/1000实例），不能用总空闲空间推断可行");
  if (!dnHosts.length) return unknown("没有已落位DN宿主机");
  if (hosts.some(h=>typeof h.id!=="string" || !h.id.trim() || h.id!==h.id.trim()) || new Set(hosts.map(h=>h.id)).size!==hosts.length)
    return unknown("物理主机ID缺失或重复，无法定义单机故障与反亲和");
  if (hosts.some(h=>!Array.isArray(h.componentKeys))) return unknown("主机组件类型清单缺失");
  const identity = getPlanRoleIdentityAudit(data);
  if (!identity.complete || getDnReplicaHostViolations(hosts).length) return unknown("当前实例身份、目标AZ/池或DN副本跨机不完整，不能作为重建基线");
  if (![sizing?.maxDnPerServer,reduction?.maxTenantDnPerServer].every(v=>Number.isSafeInteger(v)&&v>0)
      || !["shared","isolated"].includes(reduction?.dnTenantPlacement)) return unknown("DN密度/隔离策略缺失或非法");
  const config = {...data,reserveRatio:data.reverse?data.reserveRatio:data.serverSizing.reserveRatio};
  const tenants = new Map(data.tenantPlans.map(t=>[getTenantKey(t),t]));
  const canonical = role=>role.replace(/-Slave$/,"-Slave1");
  const liveAudits = new Map();
  for (const h of hosts) {
    try { liveAudits.set(h.id,getServerResourceAudit(h,config)); }
    catch(e) { if (!(e instanceof PlanningInputError)) throw e; liveAudits.set(h.id,null); }
  }
  // Reconcile the planning ledger with the fresh calculation. Empty hosts need an explicit zero ledger.
  const eligibility = new Map(hosts.map(h=>{
    const a=liveAudits.get(h.id),saved=h.resourceAudit;
    if (saved?.withinWatermark===false || a?.withinWatermark===false) return [h.id,"blocked"];
    if (!a || a.diskDemandUnknown || a.controlResourceUnknown || !saved || saved.controlResourceUnknown ||
        !["cpu","memory","disk"].every(k=>withinResourceBudget(saved.used?.[k],saved.usable?.[k]))) return [h.id,"unknown"];
    const status=getServerAuditStatus(h);
    return [h.id,(h.roles.length ? status.severity==="pass" : status.status==="空闲预留")?"eligible":"unknown"];
  }));
  // Readability is NOT asserted: these are expected, uniquely placed and budget-valid source candidates only.
  const copies = [...identity.validRoleHosts].filter(([role,h])=>isDnRole(role)
    && eligibility.get(h.id)==="eligible");
  let totalVisits = 0;
  const rows = dnHosts.map(failed=>{
    const lost = failed.roles.filter(isDnRole).map(canonical);
    const base = {host:failed.id,az:failed.az,status:"未评估",placementStatus:"未评估",placementError:false,error:false,
      lost,assignments:[],sourceCandidates:[],visits:0};
    const finish = (placementStatus,reason,assignments=[]) => ({...base,placementStatus,
      placementError:placementStatus==="存在缺口",reason,assignments,
      text:`DN整机重建 / ${failed.id}（${failed.az}）：${placementStatus}，待补${lost.length}个DN，试排${assignments.length}个。${reason}。${scope}`});
    if (lost.length>32) return finish("未评估","单台故障待补超过32个DN，超过有界搜索深度");
    const jobs=[];
    for (const role of lost) {
      const parsed=parseDnPlacementRole(role),tenant=tenants.get(parsed.tenant),need=getRoleResourceDemand(role,data.tenantPlans,data);
      if (need.unknown || need.diskUnknown || ![need.cpu,need.memory,need.disk].every(v=>Number.isFinite(v)&&v>=0)) return finish("未评估","故障DN的数据需求或实例规格未知/非法");
      const replica=parsed.role==="M"?1:Number(parsed.role.slice(1))+1;
      const sourceCandidates=copies.filter(([r,h])=>h.id!==failed.id
        && parseDnPlacementRole(r).tenant===parsed.tenant && parseDnPlacementRole(r).group===parsed.group)
        .map(([r,h])=>({role:r,host:h.id,az:h.az}));
      base.sourceCandidates.push({role,candidates:sourceCandidates});
      if (!sourceCandidates.length) {
        const uncertain=hosts.some(h=>h.id!==failed.id && h.roles.some(r=>{
          const p=parseDnPlacementRole(r);return p?.tenant===parsed.tenant&&p.group===parsed.group;
        }) && eligibility.get(h.id)==="unknown");
        return finish(uncertain?"未评估":"存在缺口",uncertain?`${displayRole(role,data.tenantPlans)}源候选缺少可核对的资源/数据预算`:`${displayRole(role,data.tenantPlans)}没有幸存且身份/资源有效的源候选，不能用RAID热备或新补副本代替源`);
      }
      jobs.push({role,parsed,need,azIndex:getDnReplicaAz(tenant,parsed.group,replica,data),pool:getTenantResourcePoolKey(tenant),sourceCandidates});
    }
    const targets=hosts.filter(h=>h.id!==failed.id).map(h=>({...h,roles:[...h.roles]}));
    const poolFits=(h,job)=>!hasDnGroupRole(h,job.parsed.tenant,job.parsed.group)
      && h.roles.filter(isDnRole).length<sizing.maxDnPerServer
      && countTenantDnRoles(h,job.parsed.tenant)<reduction.maxTenantDnPerServer
      && (reduction.dnTenantPlacement==="shared"||getServerDnTenants(h).every(t=>t===job.parsed.tenant));
    const outstanding=new Set();
    const staticCandidates=new Map(jobs.map(job=>[job.role,targets.filter(h=>{
      if(h.azIndex!==job.azIndex || h.tenantPool!==job.pool || !h.componentKeys.includes("dn") || !poolFits(h,job))return false;
      if(eligibility.get(h.id)==="unknown")outstanding.add(job.role);
      return eligibility.get(h.id)==="eligible";
    })]));
    const fits=(h,job)=>poolFits(h,job) && canPlaceRoleWithinWatermark(h,job.role,config);
    const unavailable=jobs.filter(j=>!staticCandidates.get(j.role).some(h=>fits(h,j)));
    const zero=unavailable.find(j=>!outstanding.has(j.role))||unavailable[0];
    if(zero){
      const pending=outstanding.has(zero.role);
      return finish(pending?"未评估":"存在缺口",`${displayRole(zero.role,data.tenantPlans)}在幸存同AZ/池中没有满足组件类型、反亲和、密度、隔离及单机CPU/内存/磁盘预算的目标${pending?"。部分候选的规格、数据或资源审计待核":""}`);
    }
    const uncertainTargets=outstanding.size>0;
    let exceeded=false;
    const assignments=[];
    function search(remaining) {
      if (!remaining.length) return true;
      const choices=remaining.map(job=>({job,hosts:staticCandidates.get(job.role).filter(h=>fits(h,job))}))
        .sort((a,b)=>a.hosts.length-b.hosts.length||b.job.need.disk-a.job.need.disk);
      const {job,hosts:eligible}=choices[0];
      const rest=remaining.filter(j=>j!==job);
      for(const h of eligible) {
        if(totalVisits>=maxVisits){exceeded=true;return false;}
        totalVisits++;base.visits++;
        h.roles.push(job.role);
        assignments.push({role:job.role,target:h.id,azIndex:h.azIndex,pool:h.tenantPool,demand:job.need,
          sourceCandidates:job.sourceCandidates});
        if(search(rest))return true;
        assignments.pop();h.roles.pop();
        if(exceeded)return false;
      }
      return false;
    }
    if(!search(jobs))return finish(exceeded||uncertainTargets?"未评估":"存在缺口",exceeded?"有界搜索预算耗尽，未确认可行/不可行，不输出部分试排为成功":uncertainTargets?"已知目标未能联合装下全部待补副本，且仍有规格、数据或资源审计待核的潜在目标":"已穷尽当前受约束目标组合，联合CPU/内存/磁盘与密度不足；全池剩余容量之和不能替代逐主机落位");
    // Recheck the final shared ledger, including all rebuilt replicas on each target.
    if(targets.some(h=>assignments.some(a=>a.target===h.id)&&!getServerResourceAudit(h,config)?.withinWatermark))return finish("未评估","联合试排后的共享资源复核未通过");
    return finish("预算内可排布（仅必要条件）","幸存源候选及联合目标落位已列出；依据当前数据量/实例配额和旧或净磁盘预算初算，实际源可读性与重建策略仍未评估",assignments);
  });
  return save(rows);
}

function getDnRebuildSummary(data) {
  const rows=getDnRebuildAudits(data),placed=rows.filter(r=>r.assignments.length&&r.assignments.length===r.lost.length).length;
  const gaps=rows.filter(r=>r.placementError).length,unknown=rows.length-placed-gaps;
  return {rows,status:"未评估",placed,gaps,unknown,
    text:`DN整机重建必要条件：${rows.filter(r=>r.host).length}个单机失效场景，预算内可排布${placed}、存在缺口${gaps}、未评估${unknown}。恢复策略/源可读性、复制与IO及RPO/RTO未评估；仅在既有幸存同AZ/池补回副本。空闲机须有零用量审计，共用电源影响、业务接管及实际恢复待单独核实。`};
}

function renderDnRebuildAudit(data) {
  const summary=getDnRebuildSummary(data);
  return `<div class="dn-rebuild-summary"><h4>DN整机重建必要条件</h4><p>${escapeAttr(summary.text)}</p><details><summary>展开单机失效、源候选及联合目标检查</summary>${summary.rows.map(row=>`<p class="${row.placementError?"cn-placement-error":""}">${escapeAttr(row.text)}${row.assignments.length?`<br>${escapeAttr(row.assignments.map(a=>`${displayRole(a.role,data.tenantPlans)} → ${a.target}；源候选 ${a.sourceCandidates.map(s=>s.host).join("/")}`).join("；"))}`:""}</p>`).join("")}</details></div>`;
}

function getDnTakeoverCapacity(data) {
  const coverage = getDnFailureCoverage(data);
  return data.tenantPlans.map(tenant => {
    const key = getTenantKey(tenant), name = displayTenantKey(key,data.tenantPlans);
    const scope = "按每Group单个提升后的主副本承载，不累加主从吞吐；选主、复制、IOPS、网络和RPO/RTO仍须实测。";
    if (data.reverse) {
      return {tenant:key,evaluated:false,error:false,status:"未评估",
        text:`${name} DN 单副本接管容量：未评估，资源反推没有业务吞吐目标与匹配标定。${scope}`};
    }
    const dataSkewFactor = tenant.dnDataSkewFactor ?? 1;
    const effectiveDataSkewFactor = Math.min(dataSkewFactor, tenant.shardCount);
    const averageDataTb = tenant.futureDataTb / tenant.shardCount;
    const hasGroupData = Array.isArray(tenant.dnGroupDataTb);
    const dataTb = hasGroupData
      ? Number.isFinite(getDnGroupDataTb(tenant,1)) ? Math.max(...tenant.dnGroupDataTb) : NaN
      : getDnGroupDataTb(tenant,1);
    const storageEnough = Number.isFinite(dataTb)&&dataTb>=0
      ? GoldenDBShardCandidateReview.capacityFits(dataTb,data.maxShardTb) : null;
    const capacityLabel = storageEnough===null ? "容量未评估" : storageEnough ? "项目容量水位算式满足" : "超过容量水位";
    const dataDescription = hasGroupData
      ? `逐Group规划数据 ${tenant.dnGroupDataTb.map((value,i)=>`G${i+1}=${round(value)}TB`).join("、")}；最大分片 ${round(dataTb)}/${data.maxShardTb}TB（${capacityLabel}）；各副本按对应Group容量计入服务器磁盘，忽略数据倾斜倍数`
      : `规划数据 ${round(tenant.futureDataTb)}TB / ${tenant.shardCount} Group = 平均 ${round(averageDataTb)}TB，× min(数据倾斜倍数 ${dataSkewFactor}, Group数 ${tenant.shardCount}) = 最大分片 ${round(dataTb)}/${data.maxShardTb}TB（${capacityLabel}）；以 G1 为热点候选，其余组分摊剩余容量。生产须用实际逐组容量替换`;
    const local=tenant.dnLocalWorkload;
    const referenceTps=tenant.plannedDnTxnTps??tenant.plannedTxnTps;
    const baseKnown=!local&&!tenant.dnJointUnknown&&[referenceTps,tenant.shardCount,tenant.dnCores,tenant.dnMemoryGb,
      data.dnReferenceCores,data.dnReferenceMemoryGb,data.dnReferenceTps].every(v=>Number.isFinite(v)&&v>0);
    const ratio = baseKnown ? Math.min(1,tenant.dnCores/data.dnReferenceCores) : null;
    const requiredMemory = ratio===null ? null : data.dnReferenceMemoryGb*ratio;
    const memoryEnough = requiredMemory!==null && withinResourceBudget(requiredMemory,tenant.dnMemoryGb);
    const hotspotFactor = tenant.dnHotspotFactor ?? 1;
    const effectiveHotspotFactor = Math.min(hotspotFactor, tenant.shardCount);
    const hasGroupTps = Array.isArray(tenant.dnGroupTps);
    const target = !baseKnown ? null : hasGroupTps ? Math.max(...tenant.dnGroupTps)
      : referenceTps/tenant.shardCount * effectiveHotspotFactor;
    const targetDescription = local ? GoldenDBDnLocalWorkload.summary(local) : target===null ?
      (tenant.dnJointUnknown ? "未提供匹配的联机与跑批重叠负载，混合吞吐未评估" : "业务负载或匹配标定未提供，吞吐未评估") :
      hasGroupTps ? `逐Group规划等效TPS ${tenant.dnGroupTps.map((value,i)=>`G${i+1}=${round(value)}`).join("、")}；最热Group ${round(target)}TPS。客户分摊假设，不再次乘增长`
      : `完整规划 ${round(referenceTps)}TPS / ${tenant.shardCount} Group × min(热点倍数 ${hotspotFactor}, Group数 ${tenant.shardCount}) = 最热Group ${round(target)}TPS（规划负载假设，非实测）`;
    // The effective reference already includes the declared watermark.
    const perReplicaTps = memoryEnough ? data.dnReferenceTps*ratio : null;
    const qpsAverage = data.dualSizing && baseKnown && Number.isFinite(tenant.plannedDnQps)
      ? tenant.plannedDnQps / tenant.shardCount : null;
    const qpsLimit = qpsAverage !== null && memoryEnough && Number.isFinite(data.dnSafeQps) && data.dnSafeQps > 0
      ? data.dnSafeQps * ratio : null;
    const qpsInsufficient = qpsLimit !== null && !withinResourceBudget(qpsAverage,qpsLimit);
    const qpsDescription = qpsLimit !== null
      ? `。本地 QPS：每 Group 平均需求 ${round(qpsAverage)}，当前单副本安全初算 ${round(qpsLimit)} QPS${qpsInsufficient ? `，缺口 ${round(qpsAverage-qpsLimit)} QPS` : "，平均需求未超出初算能力"}。逐 Group 热点及接管待实测`
      : qpsAverage !== null ? "。缺少适用标定或规格条件，QPS 未评估" : "";
    const evaluated = perReplicaTps!==null && (!data.dualSizing || qpsLimit!==null);
    const tpsInsufficient = perReplicaTps!==null && !withinResourceBudget(target,perReplicaTps);
    const performanceEnough = tpsInsufficient||qpsInsufficient ? false : evaluated ? true : null;
    const physicalGaps = coverage.filter(row=>row.tenant===key&&row.error).length;
    const error = storageEnough===false || performanceEnough===false || physicalGaps>0;
    const status = error ? "必要条件不足" : !evaluated || storageEnough===null ? "性能或容量未评估" :
      data.dualSizing ? "实际逐组 QPS 与接管未评估" : "容量算式满足，接管未验证";
    const calibration = memoryEnough
      ? `，有效标定 ${data.dnReferenceTps}TPS × min(1, ${tenant.dnCores}/${data.dnReferenceCores}) = ${round(perReplicaTps)}TPS，不再次扣减水位、不向上外推`
      : requiredMemory!==null ? `，内存低于按标定比例需要的 ${round(requiredMemory)}GB，性能不推算` : "";
    return {tenant:key,evaluated,error,status,target,dataTb,requiredMemory,perReplicaTps,hotspotFactor,effectiveHotspotFactor,
      performanceEnough,storageEnough,physicalGaps,averageDataTb,dataSkewFactor,effectiveDataSkewFactor,qpsAverage,qpsLimit,qpsInsufficient,
      text:`${name} DN 单副本接管容量：${status}。${targetDescription}；单DN ${tenant.dnCores}C/${tenant.dnMemoryGb}GB${calibration}${qpsDescription}；${dataDescription}。项目水位、主机净盘与 I/O 分别核对。物理副本覆盖错误场景 ${physicalGaps} 项。${scope}`};
  });
}

function getPerformanceEvidence(data) {
  if (data.reverse) return [{component:"CN/DN/GTM",status:"未评估",verified:false,
    text:"性能证据：资源反推仅提供资源容量，未提供匹配业务负载和实测标定，不能由资源充足判定性能已验证。"}];
  const rows = [];
  data.tenantPlans.forEach(tenant=>{
    const name = displayTenantKey(getTenantKey(tenant),data.tenantPlans);
    const workloads = tenant.cnWorkloads?.length ? tenant.cnWorkloads : [{label:"业务",benchmarkSource:""}];
    workloads.forEach(workload=>{
      const source = String(workload.benchmarkSource || (tenant.workloadMode!=="split" ? data.cnCalibrationSource : "") || "").trim();
      const status = source ? "来源已填写，待核验" : "未提供客户证据";
      rows.push({component:`${name} ${workload.label} CN`,status,verified:false,
        text:`${name} ${workload.label} CN 性能证据：${status}。${source?`来源声明：${source}。`:tenant.workloadMode!=="split"?"默认单核 50 TPS 与原始标定折减系数 0.7 是历史初算输入，须按项目替换。":""}标定机型、数据库版本、SQL/事务模型、并发与延迟、水位口径及规划规格适用性尚未经本工具核验，容量算式通过不等于实测性能通过。`});
    });
    const source = String(data.dnCalibration?.source ?? "").trim();
    const status = source ? "来源已填写，待核验" : data.dnCalibration?.requiresEvidence===false ? "参考示例，非客户实测" : "未提供客户证据";
    rows.push({component:`${name} DN`,status,verified:false,
      text:`${name} DN 性能证据：${status}。${source?`全局来源声明：${source}。`:""}全局标定对本租户SQL模型的适用性未核验；热点、逐Group TPS及数据清单为客户规划输入，不作为已验证证据。`});
  });
  rows.push({component:"联合负载",status:"未评估",verified:false,
    text:"联合性能证据：未评估IOPS、网络、日志回放、DN/GTM瓶颈及多租户峰值干扰。需要同版本、同规格、同业务模型联合压测；不能以CPU/内存/磁盘容量算式替代。"});
  return rows;
}

function getDnHostPressure(data) {
  const servers = getPlanServers(data);
  const identity = getPlanRoleIdentityAudit(data);
  const capacities = new Map(getDnTakeoverCapacity(data).map(item=>[item.tenant,item]));
  const tenants = new Map(data.tenantPlans.map(t=>[getTenantKey(t),t]));
  const roleCounts = new Map();
  servers.forEach(h=>h.roles.filter(isDnRole).forEach(r=>roleCounts.set(r,(roleCounts.get(r)||0)+1)));
  return servers.filter(h=>h.roles.some(isDnRole)).map(host=>{
    const audit = host.resourceAudit;
    let extraCpu = 0, groupCount = 0;
    const reasons = new Set(), groups = new Set(), details = [];
    if (!audit) reasons.add("缺少服务器资源审计");
    host.roles.filter(isDnRole).forEach(role=>{
      const parsed = parseDnPlacementRole(role), tenant = tenants.get(parsed?.tenant), capacity = capacities.get(parsed?.tenant);
      if (!parsed || !tenant || parsed.group<1 || parsed.group>tenant.shardCount
        || (parsed.role!=="M" && (!/^S[1-9]\d*$/.test(parsed.role) || Number(parsed.role.slice(1))>=tenant.replicasPerShard))) {
        reasons.add("存在非预期DN角色");return;
      }
      const groupKey = `${parsed.tenant}/G${parsed.group}`;
      if (roleCounts.get(role)!==1 || groups.has(groupKey)) {reasons.add("重复角色或同Group副本同机");return;}
      if (identity.validRoleHosts.get(role.replace(/-Slave$/, "-Slave1")) !== host) {
        reasons.add("DN实例身份未通过：重复、目标中心、资源池或组件主机类型不符");return;
      }
      groups.add(groupKey);
      if (!capacity?.evaluated || !(capacity.perReplicaTps>0)) {reasons.add("部分租户缺少可用吞吐标定");return;}
      const targetTps = tenant.dnGroupTps?.[parsed.group-1] ?? capacity.target;
      const requiredTpsCpu = Math.ceil(targetTps / capacity.perReplicaTps * tenant.dnCores);
      const requiredQpsCpu = capacity.qpsLimit===null ? null
        : Math.ceil(capacity.qpsAverage / capacity.qpsLimit * tenant.dnCores);
      const requiredCpu = Math.max(requiredTpsCpu,requiredQpsCpu??0);
      extraCpu += Math.max(0,requiredCpu-tenant.dnCores);
      groupCount++;
      details.push({tenant:parsed.tenant,group:parsed.group,allocatedCpu:tenant.dnCores,requiredCpu,requiredTpsCpu,requiredQpsCpu,targetTps});
    });
    const evaluated = reasons.size===0;
    const pressureCpu = evaluated ? audit.used.cpu+extraCpu : null;
    const exceeds = evaluated && !withinResourceBudget(pressureCpu,audit.usable.cpu);
    const error = Boolean(audit&&!audit.withinWatermark) || exceeds;
    const status = !evaluated ? "压力未评估" : exceeds ? "压力假设超过CPU水位" : error ? "现有配置超过资源水位" : "压力算式未超水位，性能未验证";
    return {host:host.id,az:host.az,evaluated,error,status,pressureCpu,groupCount,details,
      usedCpu:audit?.used.cpu,usableCpu:audit?.usable.cpu,
      text:`${host.id} / ${host.az} DN宿主机接管压力上界：${status}。${evaluated?`配置额度 ${round(audit.used.cpu)}核（含CN/GTM/管理等） + 本机 ${groupCount} 个Group单副本完整目标所需额外 ${round(extraCpu)}核 = ${round(pressureCpu)}/${round(audit.usable.cpu)} 可用核；原配置CPU/内存/磁盘水位${audit.withinWatermark?"算式满足":"不满足"}`:[...reasons].join("；")}。各组按 TPS 和本地平均 QPS 分别折算 CPU 并取较大值，只加超过已配额的部分；不按备副本半核计正常配额。实际逐组 QPS、故障路由及同窗 I/O 另验。本机各不同Group同时承担完整负载仅为保守压力假设，不是已验证选主结果；热点、IOPS/网络、回放开销及共享DN/GTM实测性能仍未评估。`};
  });
}

function buildBusinessSiteDemands(config) {
  const sites = Array.from({ length: config.azCount }, (_, azIndex) => ({
    azIndex,
    factor: config.siteCapacityFactors[azIndex] || 1,
    cn: { instances: 0, cpuCores: 0, memoryGb: 0, diskTb: 0 },
    dn: { instances: 0, cpuCores: 0, memoryGb: 0, diskTb: 0 },
    gtm: { instances: 0, cpuCores: 0, memoryGb: 0, diskTb: 0 },
    management: { instances: 0, cpuCores: 0, memoryGb: 0, diskTb: 0 }
  }));

  config.tenantPlans.forEach((tenant) => {
    tenant.cnByAz.forEach((count, azIndex) => {
      const demand = sites[azIndex].cn;
      demand.instances += count;
      const roles = tenant.cnRoleSpecs?.filter(r=>r.azIndex===azIndex);
      demand.cpuCores += roles ? roles.reduce((n,r)=>n+r.cores,0) : count * tenant.cnCores;
      demand.memoryGb += roles ? roles.reduce((n,r)=>n+r.memoryGb,0) : count * tenant.cnMemoryGb;
    });
    for (let group = 1; group <= tenant.shardCount; group += 1) {
      for (let replica = 1; replica <= tenant.replicasPerShard; replica += 1) {
        const azIndex = getDnReplicaAz(tenant, group, replica, config);
        const demand = sites[azIndex].dn;
        demand.instances += 1;
        demand.cpuCores += tenant.dnCores;
        demand.memoryGb += tenant.dnMemoryGb;
        demand.diskTb += getDnGroupDataTb(tenant, group);
      }
    }
  });

  const gtmPlacements = config.gtmPlacements || getGtmRolePlacements(config);
  gtmPlacements.forEach((placement) => {
    const demand = sites[placement.azIndex].gtm;
    demand.instances += 1;
    demand.cpuCores += controlDemand(config,"gtm").cpu;
    demand.memoryGb += controlDemand(config,"gtm").memory;
  });
  for (let index = 0; index < config.managementNodes; index += 1) {
    const demand = sites[index % config.azCount].management;
    demand.instances += 1;
    demand.cpuCores += controlDemand(config,"management").cpu;
    demand.memoryGb += controlDemand(config,"management").memory;
  }

  sites.forEach((site) => {
    const localCnByTenant = config.tenantPlans.map((tenant) => tenant.cnByAz[site.azIndex] || 0);
    {
      const limit = Math.min(config.componentSpecs.cn.maxInstances, config.resourceReduction.maxTenantCnPerServer);
      const floors = localCnByTenant.map(count=>getCnSiteHostFloor(count,limit,config.environment==="production"));
      site.cn.isolationFloor = config.resourceReduction.cnTenantPlacement === "isolated"
        ? floors.reduce((sum, count) => sum + count, 0) : Math.max(0, ...floors);
    }
    const localDnByTenant = config.tenantPlans.map((tenant) => {
      let count = 0;
      let maxSameGroup = 0;
      for (let group = 1; group <= tenant.shardCount; group += 1) {
        let sameGroup = 0;
        for (let replica = 1; replica <= tenant.replicasPerShard; replica += 1) {
          if (getDnReplicaAz(tenant, group, replica, config) === site.azIndex) {
            count += 1;
            sameGroup += 1;
          }
        }
        maxSameGroup = Math.max(maxSameGroup, sameGroup);
      }
      return { count, maxSameGroup };
    });
    site.dn.antiAffinityFloor = Math.max(0, ...localDnByTenant.map((item) => item.maxSameGroup));
    site.dn.tenantHostFloor = config.resourceReduction.dnTenantPlacement === "isolated"
      ? localDnByTenant.reduce((sum, item) => sum + Math.ceil(item.count / Math.max(1, config.resourceReduction.maxTenantDnPerServer)), 0)
      : Math.max(0, ...localDnByTenant.map((item) => Math.ceil(item.count / Math.max(1, config.resourceReduction.maxTenantDnPerServer))));
    const localGtmGroupCounts = new Map();
    gtmPlacements
      .filter((placement) => placement.azIndex === site.azIndex)
      .forEach((placement) => localGtmGroupCounts.set(
        placement.groupKey,
        (localGtmGroupCounts.get(placement.groupKey) || 0) + 1
      ));
    site.gtm.antiAffinityFloor = config.resourceReduction.allowGtmGroupColocation
      ? Math.max(0, ...localGtmGroupCounts.values())
      : site.gtm.instances;
    site.management.antiAffinityFloor = site.management.instances;
  });
  return sites;
}

function buildTenantResourcePools(config) {
  const gtmPlacements = getGtmRolePlacements(config);
  const sharedTenants = config.tenantPlans.filter((tenant) => getTenantResourcePoolKey(tenant) === "shared");
  const pools = [{
    key: "shared",
    label: "现有集群共享服务器",
    tenantPlans: sharedTenants,
    managementNodes: config.managementNodes,
    gtmPlacements: gtmPlacements.filter((placement) => placement.resourcePoolKey === "shared")
  }];

  config.tenantPlans
    .filter((tenant) => getTenantResourcePoolKey(tenant) !== "shared")
    .forEach((tenant) => {
      const key = getTenantResourcePoolKey(tenant);
      pools.push({
        key,
        label: getTenantResourcePoolLabel(tenant, config.tenantPlans),
        tenantPlans: [tenant],
        managementNodes: 0,
        gtmPlacements: gtmPlacements.filter((placement) => placement.resourcePoolKey === key)
      });
    });
  return pools;
}

function getGtmAntiAffinityFloor(placements, allowGroupColocation) {
  if (!placements.length) return 0;
  if (!allowGroupColocation) return placements.length;
  const groups = new Map();
  placements.forEach((placement) => groups.set(placement.groupKey, (groups.get(placement.groupKey) || 0) + 1));
  return Math.max(0, ...groups.values());
}

function buildReversePoolDemands(pool, config) {
  const tenantPlans = pool.tenantPlans;
  const totalCn = tenantPlans.reduce((sum, tenant) => sum + tenant.totalCn, 0);
  const totalDn = tenantPlans.reduce((sum, tenant) => sum + tenant.dnInstances, 0);
  const cnFloors = getCnPlacementFloors(
    tenantPlans,
    config.azCount,
    config.maxCnPerServer,
    config.resourceReduction.cnTenantPlacement,
    config.environment,config.resourceReduction.maxTenantCnPerServer
  );
  const dnFloors = getDnPlacementFloors(
    tenantPlans,
    config.resourceReduction.maxTenantDnPerServer,
    config.resourceReduction.dnTenantPlacement
  );
  return {
    cn: {
      instances: totalCn,
      cpuCores: tenantPlans.reduce((sum, tenant) => sum + tenant.cnCpuDemand, 0),
      memoryGb: tenantPlans.reduce((sum, tenant) => sum + tenant.cnMemoryDemand, 0),
      diskTb: 0,
      ...cnFloors
    },
    dn: {
      instances: totalDn,
      cpuCores: tenantPlans.reduce((sum, tenant) => sum + tenant.dnCpuDemand, 0),
      memoryGb: tenantPlans.reduce((sum, tenant) => sum + tenant.dnMemoryDemand, 0),
      diskTb: tenantPlans.reduce((sum, tenant) => sum + tenant.futureDataTb * tenant.replicasPerShard, 0),
      ...dnFloors
    },
    gtm: {
      instances: pool.gtmPlacements.length,
      cpuCores: pool.gtmPlacements.length * controlDemand(config,"gtm").cpu,
      memoryGb: pool.gtmPlacements.length * controlDemand(config,"gtm").memory,
      diskTb: 0,
      antiAffinityFloor: getGtmAntiAffinityFloor(pool.gtmPlacements, config.resourceReduction.allowGtmGroupColocation)
    },
    management: {
      instances: pool.managementNodes,
      cpuCores: pool.managementNodes * controlDemand(config,"management").cpu,
      memoryGb: pool.managementNodes * controlDemand(config,"management").memory,
      diskTb: 0,
      antiAffinityFloor: pool.managementNodes
    }
  };
}

function aggregateSiteComponentSizing(base, siteSizing) {
  const countFields = [
    "cnServers", "dnServers", "dnServersByDensity", "dnServersByCapacity", "gtmServers",
    "managementServers", "gtmManagementHostServers", "cnDnHostServers", "allComponentHostServers",
    "dedicatedServers", "strictBaselineServers", "gtmMgrMixedServers", "cnDnMixedServers",
    "cnDnGtmMgrMixedServers", "allMixedServers", "layoutServers", "cpuServers", "memoryServers"
  ];
  const result = { ...base, siteSizing };
  countFields.forEach((field) => {
    result[field] = siteSizing.reduce((sum, site) => sum + (site[field] || 0), 0);
  });
  result.requirements = Object.fromEntries(componentServerDefinitions.map(({ key }) => {
    const first = siteSizing[0].requirements[key];
    const summed = { ...first };
    ["servers", "byInstances", "byCpu", "byMemory", "byDisk", "byAffinity", "resourceLowerBoundServers"].forEach((field) => {
      summed[field] = siteSizing.reduce((sum, site) => sum + site.requirements[key][field], 0);
    });
    return [key, summed];
  }));
  result.recommendedServers = result.layoutServers;
  result.resourceLowerBounds = Object.fromEntries(Object.keys(base.resourceLowerBounds).map(layout => [
    layout, siteSizing.reduce((sum, site) => sum + site.resourceLowerBounds[layout], 0)
  ]));
  result.savedServers = Math.max(0, result.strictBaselineServers - result.recommendedServers);
  result.savingRatio = result.strictBaselineServers ? result.savedServers / result.strictBaselineServers : 0;
  result.mixedServers = result.allMixedServers;
  result.mixedAnalyses = {
    gtmManagement: { ...base.mixedAnalyses.gtmManagement, servers: result.gtmManagementHostServers, bottleneck: "逐中心容量水位", detail: `逐中心独立计算后合计 ${result.gtmManagementHostServers} 台。` },
    cnDn: { ...base.mixedAnalyses.cnDn, servers: result.cnDnHostServers, bottleneck: "逐中心容量水位", detail: `逐中心独立计算后合计 ${result.cnDnHostServers} 台。` },
    all: { ...base.mixedAnalyses.all, servers: result.allMixedServers, bottleneck: "逐中心容量水位", detail: `逐中心独立计算后合计 ${result.allMixedServers} 台。` }
  };
  return result;
}

function buildBusinessServerSizing(config) {
  const storedDataTb = config.tenantPlans.reduce(
    (sum, tenant) => sum + tenant.futureDataTb * tenant.replicasPerShard,
    0
  );
  const dnPlacementFloors = getDnPlacementFloors(
    config.tenantPlans,
    config.resourceReduction.maxTenantDnPerServer,
    config.resourceReduction.dnTenantPlacement
  );
  const maxCnPerServer = config.componentSpecs.cn.maxInstances;
  const maxDnPerServer = config.componentSpecs.dn.maxInstances;
  const cnPlacementFloors = getCnPlacementFloors(
    config.tenantPlans,
    config.azCount,
    maxCnPerServer,
    config.resourceReduction.cnTenantPlacement,
    config.environment,config.resourceReduction.maxTenantCnPerServer
  );
  const componentDemands = {
    cn: {
      instances: config.totalCn,
      cpuCores: config.tenantPlans.reduce((sum, tenant) => sum + tenant.cnCpuDemand, 0),
      memoryGb: config.tenantPlans.reduce((sum, tenant) => sum + tenant.cnMemoryDemand, 0),
      diskTb: 0,
      ...cnPlacementFloors
    },
    dn: {
      instances: config.dnInstances,
      cpuCores: config.tenantPlans.reduce((sum, tenant) => sum + tenant.dnCpuDemand, 0),
      memoryGb: config.tenantPlans.reduce((sum, tenant) => sum + tenant.dnMemoryDemand, 0),
      diskTb: storedDataTb,
      ...dnPlacementFloors
    },
    gtm: {
      instances: config.gtmNodes,
      cpuCores: config.gtmNodes * controlDemand(config,"gtm").cpu,
      memoryGb: config.gtmNodes * controlDemand(config,"gtm").memory,
      diskTb: 0,
      antiAffinityFloor: config.resourceReduction.allowGtmGroupColocation && config.gtmBinding.groupCount
        ? Math.ceil(config.gtmNodes / config.gtmBinding.groupCount)
        : config.gtmNodes
    },
    management: { instances: config.managementNodes, cpuCores: config.managementNodes * controlDemand(config,"management").cpu, memoryGb: config.managementNodes * controlDemand(config,"management").memory, diskTb: 0 }
  };
  const layoutResolution = resolveBusinessComponentLayout(
    config.requestedComponentLayout,
    config.requestedGtmAffinity,
    config.environment,
    config.componentSpecs,
    config.serverConfigMode
  );
  const resourcePools = buildTenantResourcePools(config);
  const siteComponentDemands = buildBusinessSiteDemands(config);
  const baseComponentSizing = calculateComponentServerCounts({
    environment: config.environment,
    effectiveLayout: layoutResolution.effectiveLayout,
    layoutResolution,
    azCount: config.azCount,
    componentSpecs: config.componentSpecs,
    componentDemands,
    reserveRatio: config.reserveRatio
  });
  const poolSizings = resourcePools.map((pool) => {
    const poolConfig = {
      ...config,
      tenantPlans: pool.tenantPlans,
      managementNodes: pool.managementNodes,
      gtmNodes: pool.gtmPlacements.length,
      gtmPlacements: pool.gtmPlacements
    };
    const poolSiteDemands = buildBusinessSiteDemands(poolConfig);
    const poolSiteSizing = poolSiteDemands.map((site) => calculateComponentServerCounts({
      environment: config.environment,
      effectiveLayout: layoutResolution.effectiveLayout,
      layoutResolution,
      azCount: 1,
      componentSpecs: config.componentSpecs,
      componentDemands: site,
      reserveRatio: config.reserveRatio
    }));
    return { ...pool, siteComponentDemands: poolSiteDemands, siteSizing: poolSiteSizing };
  });
  const componentSizing = aggregateSiteComponentSizing(
    baseComponentSizing,
    poolSizings.flatMap((pool) => pool.siteSizing)
  );
  componentSizing.poolSizings = poolSizings;
  const serverPlan = buildBusinessPhysicalServerPlan({
    controlResources:config.controlResources,azCount: config.azCount,
    mode: config.mode,
    environment: config.environment,
    componentLayout: componentSizing.effectiveLayout,
    componentSizing,
    componentSpecs: config.componentSpecs,
    totalCn: config.totalCn,
    dnInstances: config.dnInstances,
    tenantPlans: config.tenantPlans,
    gtmNodes: config.gtmNodes,
    gtmBinding: config.gtmBinding,
    managementNodes: config.managementNodes,
    maxDnPerServer,
    maxCnPerServer,
    maxTenantDnPerServer: config.resourceReduction.maxTenantDnPerServer,
    maxTenantCnPerServer: config.resourceReduction.maxTenantCnPerServer,
    reserveRatio: config.reserveRatio,
    allowShardColocation: config.resourceReduction.allowShardColocation,
    allowGtmGroupColocation: config.resourceReduction.allowGtmGroupColocation,
    cnTenantPlacement: config.resourceReduction.cnTenantPlacement,
    dnTenantPlacement: config.resourceReduction.dnTenantPlacement
  });
  const cnTenantIsolationViolations = getCnTenantIsolationViolations(serverPlan, config.resourceReduction.cnTenantPlacement);
  const cnSameTenantHostViolations = getCnSameTenantHostViolations(serverPlan,config.resourceReduction.maxTenantCnPerServer);
  const cnPlacementAudit = getCnPlacementAudit(serverPlan, config.tenantPlans, config.azCount);
  const dnTenantIsolationViolations = getDnTenantIsolationViolations(serverPlan, config.resourceReduction.dnTenantPlacement);
  const dnReplicaHostViolations = getDnReplicaHostViolations(serverPlan);
  const gtmReplicaHostViolations = getGtmReplicaHostViolations(serverPlan);
  const managementHostViolations = getManagementHostViolations(serverPlan);
  const controlPlaneAudit = getControlPlanePlacementAudit(serverPlan, config.managementNodes, config.gtmNodes);
  const tenantResourcePoolAudit = getTenantResourcePoolAudit(serverPlan, config.tenantPlans);
  const gtmGroupPlacementAudit = getGtmGroupPlacementAudit(serverPlan, config);
  const dnCenterDistribution = getDnCenterDistribution(serverPlan, config.mode, config.azCount);
  const capacityViolations = serverPlan.filter((server) => server.resourceAudit && !server.resourceAudit.withinWatermark);

  return {
    profile: config.serverProfile,
    profileLabel: serverProfileLabels[config.serverProfile],
    serverConfigMode: config.serverConfigMode,
    componentSpecs: config.componentSpecs,
    componentDemands,
    siteComponentDemands,
    requestedComponentLayout: config.requestedComponentLayout,
    requestedGtmAffinity: config.requestedGtmAffinity,
    resourceReduction: config.resourceReduction,
    componentLayout: componentSizing.effectiveLayout,
    componentLayoutLabel: componentSizing.effectiveLabel,
    componentLayoutNote: componentSizing.note,
    gtmAffinity: componentSizing.gtmAffinity,
    gtmAffinityLabel: componentSizing.gtmAffinityLabel,
    serverSpec: config.serverConfigMode === "customer" ? "客户机型与推荐规格混合" : "按组件推荐规格",
    usableSpec: "各组件规格扣除统一预留比例后分别计算",
    reserveRatio: config.reserveRatio,
    maxCnPerServer,
    maxDnPerServer,
    storedDataTb,
    cpuDemandCores: Object.values(componentDemands).reduce((sum, demand) => sum + demand.cpuCores, 0),
    memoryDemandGb: Object.values(componentDemands).reduce((sum, demand) => sum + demand.memoryGb, 0),
    ...componentSizing,
    serverPlan,
    primaryBalance: serverPlan.primaryBalance,
    cnTenantIsolationViolations,
    cnSameTenantHostViolations,
    cnPlacementAudit,
    dnTenantIsolationViolations,
    dnReplicaHostViolations,
    gtmReplicaHostViolations,
    managementHostViolations,
    controlPlaneAudit,
    tenantResourcePoolAudit,
    gtmGroupPlacementAudit,
    dnCenterDistribution,
    capacityViolations,
    perAzServers: getServerCountByAz(serverPlan, config.mode, config.azCount),
    deploymentStyle: componentSizing.effectiveLabel
  };
}

function calculateComponentServerCounts(config) {
  const requirements = Object.fromEntries(componentServerDefinitions.map(({ key }) => [
    key,
    calculateComponentRequirement(config.componentDemands[key], config.componentSpecs[key], config.reserveRatio)
  ]));
  const effectiveLayout = config.effectiveLayout;
  const cnServers = requirements.cn.servers;
  const dnServersByDensity = requirements.dn.byInstances;
  const dnServersByCapacity = requirements.dn.byDisk;
  const dnServers = requirements.dn.servers;
  const gtmServers = requirements.gtm.servers;
  const managementServers = requirements.management.servers;
  const dedicatedServers = cnServers + dnServers + gtmServers + managementServers;
  const strictDnRequirement = calculateComponentRequirement(
    config.componentDemands.dn,
    { ...config.componentSpecs.dn, maxInstances: 1 },
    config.reserveRatio
  );
  const strictBaselineServers = Math.max(
    config.azCount,
    cnServers + strictDnRequirement.servers + gtmServers + managementServers
  );
  const gtmManagementAnalysis = calculateMixedServerAnalysis(["gtm", "management"], config);
  const cnDnAnalysis = calculateMixedServerAnalysis(["cn", "dn"], config);
  const allComponentAnalysis = calculateMixedServerAnalysis(["cn", "dn", "gtm", "management"], config);
  const gtmManagementHostServers = gtmManagementAnalysis.servers;
  const cnDnHostServers = cnDnAnalysis.servers;
  const allComponentHostServers = allComponentAnalysis.servers;
  const gtmMgrMixedServers = cnServers + dnServers + gtmManagementHostServers;
  const cnDnMixedServers = cnDnHostServers + gtmServers + managementServers;
  const cnDnGtmMgrMixedServers = cnDnHostServers + gtmManagementHostServers;
  const allMixedServers = allComponentHostServers;
  const layoutServers = {
    dedicated: dedicatedServers,
    gtmMgrMixed: gtmMgrMixedServers,
    cnDnMixed: cnDnMixedServers,
    cnDnGtmMgrMixed: cnDnGtmMgrMixedServers,
    allMixed: allMixedServers
  }[effectiveLayout];
  const recommendedServers = Math.max(config.azCount, layoutServers);
  const lower = Object.fromEntries(Object.entries(requirements).map(([key, value])=>[key,value.resourceLowerBoundServers]));
  const resourceLowerBounds = {
    dedicated: lower.cn + lower.dn + lower.gtm + lower.management,
    gtmMgrMixed: lower.cn + lower.dn + gtmManagementAnalysis.resourceLowerBoundServers,
    cnDnMixed: cnDnAnalysis.resourceLowerBoundServers + lower.gtm + lower.management,
    cnDnGtmMgrMixed: cnDnAnalysis.resourceLowerBoundServers + gtmManagementAnalysis.resourceLowerBoundServers,
    allMixed: allComponentAnalysis.resourceLowerBoundServers
  };
  const savedServers = Math.max(0, strictBaselineServers - recommendedServers);
  const savingRatio = strictBaselineServers ? savedServers / strictBaselineServers : 0;

  return {
    effectiveLayout,
    effectiveLabel: componentLayoutLabels[effectiveLayout],
    note: config.layoutResolution.note,
    gtmAffinity: getEffectiveGtmAffinity(effectiveLayout),
    gtmAffinityLabel: gtmAffinityLabels[getEffectiveGtmAffinity(effectiveLayout)],
    requirements,
    resourceLowerBounds,
    cnServers,
    dnServers,
    dnServersByDensity,
    dnServersByCapacity,
    gtmServers,
    managementServers,
    gtmManagementHostServers,
    cnDnHostServers,
    allComponentHostServers,
    dedicatedServers,
    strictBaselineServers,
    savedServers,
    savingRatio,
    gtmMgrMixedServers,
    cnDnMixedServers,
    cnDnGtmMgrMixedServers,
    allMixedServers,
    mixedAnalyses: {
      gtmManagement: gtmManagementAnalysis,
      cnDn: cnDnAnalysis,
      all: allComponentAnalysis
    },
    mixedServers: allMixedServers,
    layoutServers,
    cpuServers: requirements.cn.byCpu + requirements.dn.byCpu + requirements.gtm.byCpu + requirements.management.byCpu,
    memoryServers: requirements.cn.byMemory + requirements.dn.byMemory + requirements.gtm.byMemory + requirements.management.byMemory,
    recommendedServers
  };
}

function getUsableServerResources(spec, reserveRatio = 0) {
  const reserve = workloadNumber(reserveRatio, "服务器资源预留比例", 0, false, 0.8);
  const usable = {
    cpu: workloadField(spec, 'cores', "服务器物理核数", Number.MIN_VALUE) * (1-reserve),
    memory: workloadField(spec, 'memoryGb', "服务器内存GB", Number.MIN_VALUE) * (1-reserve),
    disk: getDiskCapacity(spec,reserve).usableTb
  };
  if (!Object.values(usable).every(value=>Number.isFinite(value)&&value>0)) {
    throw new PlanningInputError("扣除预留后的服务器资源超出有效数值范围。");
  }
  return usable;
}

function getDiskCapacity(spec, reserveRatio = 0) {
  const rawTb = workloadField(spec, 'diskTb',"服务器原始磁盘TB",Number.MIN_VALUE);
  const p = spec.storage || {mode:"legacy"};
  if (p.mode === "legacy") {
    const watermark = 1-workloadNumber(reserveRatio,"服务器资源预留比例",0,false,.8);
    const usableTb = rawTb*watermark;
    if (!(usableTb>0) || !Number.isFinite(usableTb)) throw new PlanningInputError("旧口径磁盘可用容量超出有效数值范围");
    return {mode:"legacy",rawTb,watermark,dataTb:rawTb,usableTb};
  }
  if (p.mode !== "net") throw new PlanningInputError("磁盘容量口径无效");
  const disks=workloadField(spec, 'dataDiskCount',"数据盘总数量",1,true,2000);
  const spare=workloadNumber(p.spareDisks,"独立热备盘数",0,true,2000);
  const active=disks-spare;
  if(active<1) throw new PlanningInputError("热备盘数必须少于数据盘总数");
  const size=workloadField(spec, 'dataDiskTb',"单盘容量TB",Number.MIN_VALUE);
  if(Math.abs(size*disks-rawTb)>Math.max(rawTb,1)*1e-10) throw new PlanningInputError("单盘容量乘盘数与原始磁盘总量不一致");
  let capacityDisks;
  if(p.raid==="raid0") {
    if(spare) throw new PlanningInputError("RAID0/单盘模型不支持热备盘");
    capacityDisks=active;
  } else if(p.raid==="raid5") {
    if(active<3) throw new PlanningInputError("本模型RAID5至少需要3块有效盘（不含热备）");
    capacityDisks=active-1;
  } else if(p.raid==="raid10") {
    if(active<4||active%2) throw new PlanningInputError("本模型仅支持经典双副本成对RAID10：有效盘不少于4且为偶数（不含热备）");
    capacityDisks=active/2;
  } else throw new PlanningInputError("净容量模式须明确选择数据盘RAID，不能从系统盘RAID推断");
  const fsRatio=workloadNumber(p.fsReserveRatio,"文件系统预留比例",0,false,.8);
  const logTb=workloadNumber(p.logTb,"每主机日志预留TB",0);
  const indexTb=workloadNumber(p.indexTb,"每主机额外索引预留TB",0);
  const tempTb=workloadNumber(p.tempTb,"每主机临时空间预留TB",0);
  const watermark=workloadNumber(p.watermark,"独立磁盘水位",.01,false,1);
  const recoveryMode=p.recoveryMode ?? "unknown";
  if(!["unknown","none","included","extra"].includes(recoveryMode)) throw new PlanningInputError("恢复工作区预算口径无效");
  const recoveryTb=["included","extra"].includes(recoveryMode)?workloadNumber(p.recoveryTb,"每主机恢复工作区TB",Number.MIN_VALUE):0;
  const recoverySource=recoveryMode==="unknown"?"":String(p.recoverySource??"").trim();
  if(recoveryMode!=="unknown") {
    const error=xmlTextError(recoverySource,"恢复工作区预算依据");
    if(error||!recoverySource) throw new PlanningInputError(error||"请填写恢复工作区预算依据；文字仅为用户声明，非实测已核验");
  }
  if(recoveryMode==="included"&&recoveryTb>tempTb) throw new PlanningInputError("已含恢复工作区不能超过每主机临时空间预算；不得重复扣减");
  const recoveryExtraTb=recoveryMode==="extra"?recoveryTb:0;
  const arrayTb=capacityDisks*size,fsTb=arrayTb*(1-fsRatio),reservedTb=logTb+indexTb+tempTb+recoveryExtraTb;
  const dataTb=fsTb-reservedTb,usableTb=dataTb*watermark;
  if(![arrayTb,fsTb,reservedTb,dataTb,usableTb].every(Number.isFinite)||!(usableTb>0)) throw new PlanningInputError("RAID和空间预算扣除后无正可用数据容量，请复核磁盘与预留；不能靠增加同规格主机容纳过大的单实例");
  return {mode:"net",raid:p.raid,rawTb,disks,spare,active,arrayTb,fsRatio,fsTb,logTb,indexTb,tempTb,reservedTb,dataTb,watermark,usableTb,recoveryMode,recoveryTb,recoverySource,recoveryExtraTb};
}

function formatDiskCapacity(spec, reserveRatio) {
  const d=getDiskCapacity(spec,reserveRatio);
  if(d.mode==="legacy") return `旧磁盘口径：原始 ${round(d.rawTb)}TB × ${round(d.watermark*100)}% = ${round(d.usableTb)}TB；RAID、日志等净空间未评估。`;
  return `净磁盘口径：原始 ${round(d.rawTb)}TB，${d.active}有效盘/${d.spare}热备，${d.raid.toUpperCase()}阵列 ${round(d.arrayTb)}TB；文件系统预留 ${round(d.fsRatio*100)}% 后 ${round(d.fsTb)}TB，减日志 ${round(d.logTb)}/额外索引 ${round(d.indexTb)}/临时 ${round(d.tempTb)}TB${d.recoveryExtraTb?`/额外恢复工作区 ${round(d.recoveryExtraTb)}TB`:""}，数据空间 ${round(d.dataTb)}TB × 独立水位 ${round(d.watermark*100)}% = ${round(d.usableTb)}TB。不再扣统一磁盘预留；预算为每主机，不能与数据量重复计入，未验证实际空间开销。`;
}

function formatHostDiskCapacity(server) {
  const spec=server.spec;
  const raw=`原始数据盘${spec.dataDiskTb}TB×${spec.dataDiskCount}`;
  return spec.storage?.mode==="net" ? `${raw} · 净可用${server.resourceAudit?round(server.resourceAudit.usable.disk)+"TB":"未评估"}` : raw;
}

function getStorageCapacityAudits(data) {
  if(data.reverse) {
    const known=data.tenantPlans.filter(tenant=>tenant.storageDemandKnown);
    const d=getDiskCapacity(data.componentSpecs.dn,data.reserveRatio);
    const error=data.environment==="production"&&d.mode==="net"&&(d.raid==="raid0"||d.watermark>.8);
    const policy=`${d.raid==="raid0"?" RAID0/单盘无磁盘冗余，不能判定满足生产磁盘保护要求。":""}${d.mode==="net"&&d.watermark>.8?" 独立磁盘水位高于本工具80%空间预算策略。":""}`;
    const details=data.tenantPlans.map(tenant=>`${tenant.name}：${tenant.storageDemandKnown?`单份 ${round(tenant.futureDataTb)}TB / ${tenant.shardCount} Group，${tenant.dnGroupDataTb?"按逐Group录入":"按均匀假设"}，${tenant.replicasPerShard}副本共 ${round(tenant.futureDataTb*tenant.replicasPerShard)}TB`:"数据需求未评估"}`).join("；");
    const status=error?"生产磁盘策略未通过":known.length===data.tenantPlans.length?(d.mode==="net"?"净容量工程初算 / 已录入需求":"已录入需求 / 净容量未评估"):(d.mode==="net"?"净容量初算 / 需求未评估":"旧口径 / 需求未评估");
    return [{component:"资源反推磁盘",status,error,
      text:`${formatDiskCapacity(data.componentSpecs.dn,data.reserveRatio)}${policy} ${details}。已录入单份合计 ${round(data.futureDataTb)}TB，副本落盘 ${round(data.storedDataTb)}TB；${known.length===data.tenantPlans.length?`仅校验已录入数据与${d.mode==="net"?"净磁盘":"旧磁盘"}空间预算，不代表生产承载已通过`:"尚未提供全部业务数据量，当前磁盘用量只计已录入部分，不能代表实际承载已通过"}；当前量只增长一次，已含增长的规划量不重复增长。整机失效重建已另做源候选与联合目标预算必要条件检查，实际恢复策略、源可读性及IO仍未评估。`}];
  }
  const specs=data.componentSpecs,reserve=data.serverSizing.reserveRatio;
  return componentServerDefinitions.map(({key,label})=>{
    const d=getDiskCapacity(specs[key],reserve);
    const error=data.environment==="production"&&d.mode==="net"&&(d.raid==="raid0"||d.watermark>.8);
    return {component:label,status:d.mode==="legacy"?"旧口径 / 净容量未评估":error?"生产磁盘策略未通过":"净容量工程初算",error,
      text:`${label}：${formatDiskCapacity(specs[key],reserve)}${d.raid==="raid0"?" RAID0/单盘无磁盘冗余，不能判定满足生产磁盘保护要求。":""}${d.mode==="net"&&d.watermark>.8?" 独立磁盘水位高于本工具80%空间预算策略。":""}`};
  });
}

function renderStorageCapacity(data) {
  return `<div class="storage-capacity-summary"><h4>磁盘容量核对</h4>${getStorageCapacityAudits(data).map(item=>`<p class="${item.error?"cn-placement-error":""}">${escapeAttr(item.text)}</p>`).join("")}<h4>恢复工作区预算</h4>${getRecoveryWorkspaceAudits(data).map(item=>`<p>${escapeAttr(item.text)}</p>`).join("")}<h4>数据时点与三年参考目标</h4>${getDataHorizonAudits(data).map(item=>`<p>${escapeAttr(item.text)}</p>`).join("")}</div>`;
}

function getRecoveryWorkspaceAudits(data) {
  const entries=data.reverse?[{key:"dn",label:"反推同构主机"}]:componentServerDefinitions;
  return entries.map(({key,label})=>{
    const d=getDiskCapacity(data.componentSpecs[key],data.reverse?data.reserveRatio:data.serverSizing.reserveRatio);
    if(d.mode!=="net"||d.recoveryMode==="unknown") return {component:label,status:"恢复工作区未评估",text:`${label}：恢复工作区预算未评估；未从RAID热备或数据库副本推定工作区需求。每主机工作区仍未评估；整机重建另见源候选/联合目标预算必要条件，真实恢复及RPO/RTO未评估。`};
    const description=d.recoveryMode==="none"?"声明无需额外工作区，新增扣减0TB":d.recoveryMode==="included"?`声明 ${round(d.recoveryTb)}TB 已含在临时预算 ${round(d.tempTb)}TB内，不重复扣减`:`每主机独立额外 ${round(d.recoveryTb)}TB，在文件系统后、水位前扣一次`;
    return {component:label,status:"工作区预算初算 / 恢复策略未验证",text:`${label}：${description}；净可用 ${round(d.usableTb)}TB。依据：${d.recoverySource}（用户声明，未核验）。仅计每主机工作区，不验证整机失效后的副本重建目标、并发开销、IO、恢复时长或RPO/RTO；不等于恢复可行。`};
  });
}

function getDataHorizonAudits(data) {
  return data.tenantPlans.map(tenant=>{
    const name=tenant.name;
    if(data.reverse && !tenant.storageDemandKnown) return {component:name,status:"未评估",text:`${name}：数据需求未提供，三年覆盖未评估。`};
    const current=tenant.storageDataBasis!=="planned";
    const years=data.reverse||!current||tenant.capacityProjection?tenant.dataHorizonYears:data.years;
    const prefix=`${name}：${current?"当前量+增长":"已含增长的规划量"}，单份规划 ${round(tenant.futureDataTb)}TB`;
    if(years==null) return {component:name,status:"年限未评估",text:`${prefix}；未声明覆盖年限，三年覆盖未评估，不从规划量反推当前量或增长，不重复增长。`};
    const covered=years>=3;
    const suffix=`${years}年口径${covered?"达到":"短于"}本工具三年参考目标；不自动改年限、分片或库存，不代表容量/性能认证。`;
    if(!current) return {component:name,status:covered?"年限声明达到参考目标":"年限短于参考目标",text:`${prefix}；${suffix}未提供当前量/增长，三年数据差额未评估；规划量不再乘增长。`};
    const growth=data.reverse?tenant.dataGrowthFactor:tenant.capacityProjection?.factor??data.growthFactor;
    const target=tenant.dataTb*Math.pow(growth,3);
    if(!Number.isFinite(target)||target>Number.MAX_SAFE_INTEGER) return {component:name,status:"三年外推未评估",text:`${prefix}；${suffix}三年参考外推超出本工具数值范围，未改动当前有效方案。`};
    return {component:name,status:covered?"年限达到参考目标":"年限短于参考目标",targetTb:target,gapTb:Math.max(0,target-tenant.futureDataTb),
      text:`${prefix} = 当前 ${round(tenant.dataTb)}TB × POWER(${growth}, ${years})；${suffix}三年参考单份 ${round(target)}TB，较当前方案还差 ${round(Math.max(0,target-tenant.futureDataTb))}TB（不含副本）；${growth===1?"增长倍数1是输入假设，未验证三年需求。":"增长为用户假设，非实测预测。"}`};
  });
}

function calculateComponentRequirement(demand, spec, reserveRatio) {
  if (!demand.instances) {
    return { servers: 0, resourceLowerBoundServers: 0, feasibleServers: null, assessment: "aggregate-only", byInstances: 0, byCpu: 0, byMemory: 0, byDisk: 0, byAffinity: 0, usableCores: 0, usableMemoryGb: 0, usableDiskTb: 0 };
  }
  const {cpu:usableCores, memory:usableMemoryGb, disk:usableDiskTb} = getUsableServerResources(spec,reserveRatio);
  const cpuPerInstance = demand.cpuCores / Math.max(1, demand.instances);
  const memoryPerInstance = demand.memoryGb / Math.max(1, demand.instances);
  const diskPerInstance = demand.diskTb / Math.max(1, demand.instances);
  const effectiveMaxInstances = Math.max(1, Math.min(
    spec.maxInstances,
    cpuPerInstance ? Math.floor(usableCores / cpuPerInstance) : spec.maxInstances,
    memoryPerInstance ? Math.floor(usableMemoryGb / memoryPerInstance) : spec.maxInstances,
    diskPerInstance ? Math.floor(usableDiskTb / diskPerInstance) : spec.maxInstances
  ));
  const byInstances = Math.ceil(demand.instances / effectiveMaxInstances);
  const byCpu = Math.ceil(demand.cpuCores / usableCores);
  const byMemory = Math.ceil(demand.memoryGb / usableMemoryGb);
  const byDisk = demand.diskTb ? Math.ceil(demand.diskTb / usableDiskTb) : 0;
  const byAffinity = Math.max(
    demand.antiAffinityFloor || 0,
    demand.tenantHostFloor || 0,
    demand.isolationFloor || 0
  );
  return {
    servers: Math.max(byInstances, byCpu, byMemory, byDisk, byAffinity),
    resourceLowerBoundServers: Math.max(Math.ceil(demand.instances / spec.maxInstances), byCpu, byMemory, byDisk, byAffinity),
    feasibleServers: null,
    assessment: "aggregate-only",
    averageInstanceFits: cpuPerInstance <= usableCores && memoryPerInstance <= usableMemoryGb && diskPerInstance <= usableDiskTb,
    byInstances,
    byCpu,
    byMemory,
    byDisk,
    byAffinity,
    usableCores,
    usableMemoryGb,
    usableDiskTb,
    effectiveMaxInstances
  };
}

function calculateMixedServerCount(keys, config) {
  return calculateMixedServerAnalysis(keys, config).servers;
}

function calculateMixedServerAnalysis(keys, config) {
  if (!areComponentSpecsCompatible(config.componentSpecs, keys)) {
    const requirements = keys.map(key => calculateComponentRequirement(
      config.componentDemands[key],
      config.componentSpecs[key],
      config.reserveRatio
    ));
    const servers = requirements.reduce((sum, item)=>sum+item.servers,0);
    return {
      servers,
      resourceLowerBoundServers: requirements.reduce((sum,item)=>sum+item.resourceLowerBoundServers,0),
      feasibleServers: null,
      assessment: "aggregate-only",
      compatible: false,
      bottleneck: "机型不兼容",
      detail: "组件录入的机型/架构/资源规格不同，不能按同一物理服务器装箱，台数等于分层部署之和。"
    };
  }
  const hostSpec = keys
    .map((key) => config.componentSpecs[key])
    .sort((a, b) => (b.cores + b.memoryGb + b.diskTb) - (a.cores + a.memoryGb + a.diskTb))[0];
  const demand = keys.reduce((total, key) => ({
    cpuCores: total.cpuCores + config.componentDemands[key].cpuCores,
    memoryGb: total.memoryGb + config.componentDemands[key].memoryGb,
    diskTb: total.diskTb + config.componentDemands[key].diskTb
  }), { cpuCores: 0, memoryGb: 0, diskTb: 0 });
  const {cpu:usableCores, memory:usableMemoryGb, disk:usableDiskTb} = getUsableServerResources(hostSpec,config.reserveRatio);
  const densityFloor = Math.max(...keys.map((key) => Math.ceil(config.componentDemands[key].instances / config.componentSpecs[key].maxInstances)));
  const affinityFloor = Math.max(...keys.map((key) => Math.max(
    config.componentDemands[key].antiAffinityFloor || 0,
    config.componentDemands[key].tenantHostFloor || 0,
    config.componentDemands[key].isolationFloor || 0
  )));
  const byCpu = Math.ceil(demand.cpuCores / usableCores);
  const byMemory = Math.ceil(demand.memoryGb / usableMemoryGb);
  const byDisk = demand.diskTb ? Math.ceil(demand.diskTb / usableDiskTb) : 0;
  const dimensions = [
    ["实例密度", densityFloor],
    ["副本反亲和/租户隔离", affinityFloor],
    ["CPU", byCpu],
    ["内存", byMemory],
    ["磁盘", byDisk]
  ];
  const servers = Math.max(...dimensions.map(([, count]) => count));
  const bottlenecks = dimensions.filter(([, count]) => count === servers && count > 0).map(([name]) => name);
  return {
    servers,
    resourceLowerBoundServers: servers,
    feasibleServers: null,
    assessment: "aggregate-only",
    compatible: true,
    bottleneck: bottlenecks.join("+") || "无实例",
    detail: `共享主机按 Max(实例密度 ${densityFloor}, 反亲和/隔离 ${affinityFloor}, CPU ${byCpu}, 内存 ${byMemory}, 磁盘 ${byDisk}) = ${servers} 台；混部只在不同组件的剩余资源可互补时减少台数。`
  };
}

function resolveBusinessComponentLayout(requested, requestedGtmAffinity, environment, specs, serverConfigMode) {
  const baseLayout = resolveComponentLayout(requested, environment);
  const affinity = requestedGtmAffinity === "auto" ? "auto" : requestedGtmAffinity;
  let preferred = baseLayout;
  let affinityNote = "";

  if (affinity === "dedicated") {
    if (baseLayout === "gtmMgrMixed") preferred = "dedicated";
    if (baseLayout === "allMixed") preferred = "cnDnMixed";
    affinityNote = "已按 GTM 独立部署优先级拆分 GTM 与管理节点。";
  } else if (affinity === "management") {
    preferred = ["cnDnMixed", "allMixed"].includes(baseLayout) ? "cnDnGtmMgrMixed" : "gtmMgrMixed";
    affinityNote = "已按 GTM 亲和策略建立 GTM + 管理节点主机组。";
  }

  const needsCnDnMix = ["cnDnMixed", "cnDnGtmMgrMixed", "allMixed"].includes(preferred);
  const needsGtmManagementMix = ["gtmMgrMixed", "cnDnGtmMgrMixed", "allMixed"].includes(preferred);
  const cnDnCompatible = !needsCnDnMix || areComponentSpecsCompatible(specs, ["cn", "dn"]);
  const gtmManagementCompatible = !needsGtmManagementMix || areComponentSpecsCompatible(specs, ["gtm", "management"]);
  const allComponentsCompatible = preferred !== "allMixed" || areComponentSpecsCompatible(specs, ["cn", "dn", "gtm", "management"]);

  if (serverConfigMode === "customer" && (!cnDnCompatible || !gtmManagementCompatible || !allComponentsCompatible)) {
    if (cnDnCompatible && gtmManagementCompatible) preferred = "cnDnGtmMgrMixed";
    if (cnDnCompatible && !gtmManagementCompatible) preferred = needsCnDnMix ? "cnDnMixed" : "dedicated";
    if (!cnDnCompatible && gtmManagementCompatible) preferred = needsGtmManagementMix ? "gtmMgrMixed" : "dedicated";
    if (!cnDnCompatible && !gtmManagementCompatible) preferred = "dedicated";
    affinityNote += " 客户机型不兼容的混部组已自动拆分。";
  }

  return {
    effectiveLayout: preferred,
    note: `${affinityNote} ${getComponentLayoutNote(preferred, environment)}`.trim()
  };
}

function getEffectiveGtmAffinity(layout) {
  if (["gtmMgrMixed", "cnDnGtmMgrMixed"].includes(layout)) return "management";
  if (layout === "allMixed") return "tenantPool";
  return "dedicated";
}

function areComponentSpecsCompatible(specs, keys) {
  const selected = keys.map((key) => specs[key]).filter(Boolean);
  if(selected.some(spec=>spec.storage?.mode==="net")) {
    const fingerprint=spec=>JSON.stringify({storage:spec.storage||{mode:"legacy"},diskTb:spec.diskTb,dataDiskTb:spec.dataDiskTb,dataDiskCount:spec.dataDiskCount});
    if(selected.some(spec=>fingerprint(spec)!==fingerprint(selected[0]))) return false;
  }
  if (selected.every((spec) => spec.source === "recommended")) return true;
  if (!selected.length || selected.some((spec) => spec.source !== "customer")) return false;
  const first = selected[0];
  return selected.every((spec) =>
    spec.model === first.model &&
    spec.arch === first.arch &&
    spec.os === first.os &&
    spec.cpuModel === first.cpuModel &&
    spec.sockets === first.sockets &&
    spec.cores === first.cores &&
    spec.memoryGb === first.memoryGb &&
    spec.network === first.network &&
    spec.systemDisk === first.systemDisk &&
    spec.diskTb === first.diskTb
  );
}

function resolveComponentLayout(requested, environment) {
  if (requested && requested !== "auto") return requested;
  return environment === "poc" ? "allMixed" : "gtmMgrMixed";
}

function getComponentLayoutNote(layout, environment) {
  if (layout === "dedicated") return "CN、DN、GTM、管理节点分别部署，隔离性最好，服务器成本最高。";
  if (layout === "gtmMgrMixed") return "参考公开核心系统案例，GTM 可与管理节点合设，CN 与 DN 仍保持分层。";
  if (layout === "cnDnMixed") return "CN 与 DN 合设可降低服务器数量，但计算、存储和 IO 会互相影响，生产需压测确认。";
  if (layout === "cnDnGtmMgrMixed") return "CN+DN 与 GTM+管理分成两个混部主机组，分别计算资源并隔离故障域。";
  if (layout === "allMixed") return environment === "poc"
    ? "适合 POC、功能验证或非核心库，公开案例中非核心库存在管理/GTM 与 CN/DN 合设方式。"
    : "全混布会放大故障域，核心生产不建议直接采用。";
  return "自动按环境推荐组件组合方式。";
}

function getBusinessProfileAdjust(profile) {
  if (profile === "performance") return { cn: 1.25, dn: 0.8 };
  if (profile === "storage") return { cn: 0.8, dn: 1.25 };
  return { cn: 1, dn: 1 };
}

function distributeCount(total, buckets) {
  return Array.from({ length: buckets }, (_, index) => {
    const base = Math.floor(total / buckets);
    return base + (index < total % buckets ? 1 : 0);
  });
}

function distributeHostGroupCount(total, buckets, mode, componentKeys) {
  if (mode !== "twoSiteThreeDc" || buckets !== 3 || !componentKeys.includes("dn") || total < 3) {
    return distributeCount(total, buckets);
  }
  const candidates = [];
  for (let disasterCount = 1; disasterCount <= total - 2; disasterCount += 1) {
    const primaryTotal = total - disasterCount;
    if (primaryTotal % 2 !== 0) continue;
    candidates.push({
      disasterCount,
      primaryCount: primaryTotal / 2,
      distance: Math.abs(disasterCount - total / 3)
    });
  }
  const selected = candidates.sort((a, b) => a.distance - b.distance || a.disasterCount - b.disasterCount)[0];
  return selected
    ? [selected.primaryCount, selected.primaryCount, selected.disasterCount]
    : distributeCount(total, buckets);
}

function buildBusinessPhysicalServerPlan(config) {
  assertPlanningScale(config.componentSizing.recommendedServers, "servers");
  const azNames = getAzNames(config.mode, config.azCount);
  const groupedByAz = azNames.map(() => []);

  const poolSizings = config.componentSizing.poolSizings || [{
    key: "shared",
    label: "现有集群共享服务器",
    siteSizing: config.componentSizing.siteSizing
  }];
  poolSizings.forEach((pool) => {
    pool.siteSizing.forEach((siteSizing, azIndex) => {
      getBusinessHostGroups(config.componentLayout, siteSizing).forEach((group) => {
        assertPlanningScale(groupedByAz.reduce((sum, sites) => sum + sites.length, 0) + group.count, "servers");
        for (let index = 0; index < group.count; index += 1) {
          groupedByAz[azIndex].push({
            ...group,
            tenantPool: pool.key,
            tenantPoolLabel: pool.label
          });
        }
      });
    });
  });

  const allocated = groupedByAz.reduce((sum, list) => sum + list.length, 0);
  distributeCount(Math.max(0, config.componentSizing.recommendedServers - allocated), config.azCount)
    .forEach((count, azIndex) => {
      for (let index = 0; index < count; index += 1) {
        groupedByAz[azIndex].push({ key: "reserve", label: "故障接管预留", componentKeys: [], count: 1, tenantPool: "shared", tenantPoolLabel: "现有集群共享服务器" });
      }
    });

  let serverNo = 0;
  const servers = groupedByAz.flatMap((groupsInAz, azIndex) => groupsInAz.map((group, localIndex) => {
    serverNo += 1;
    const spec = getHostSpecForKeys(group.componentKeys, config.componentSpecs);
    return {
      id: `Server-${String(serverNo).padStart(2, "0")}`,
      az: azNames[azIndex],
      azIndex,
      rack: `机柜${azIndex + 1}-${Math.floor(localIndex / 3) + 1}`,
      hostGroup: group.label,
      tenantPool: group.tenantPool || "shared",
      tenantPoolLabel: group.tenantPoolLabel || "现有集群共享服务器",
      componentKeys: group.componentKeys,
      spec,
      roles: [],
      dnCount: 0,
      cnCount: 0
    };
  }));

  placeTenantCnRolesByPool(servers, config);
  placeDnRolesByPool(servers, config);
  placeGtmRolesByPool(servers, config);
  placeManagementRolesByPool(servers, config);
  const primaryBalance = balanceDnPrimaryRoles(servers, config);

  const result = servers.map((server) => {
    const resourceAudit = getServerResourceAudit(server, config);
    return {
      ...server,
      resourceAudit,
      cpuLoad: resourceAudit ? resourceAudit.cpuPercent : estimateServerCpu(server, config.environment),
      diskLoad: resourceAudit ? resourceAudit.diskPercent : estimateServerDisk(server, config)
    };
  });
  result.primaryBalance = primaryBalance;
  return result;
}

function getBusinessHostGroups(layout, sizing) {
  if (layout === "gtmMgrMixed") {
    return [
      { key: "cn", label: "CN 计算服务器", componentKeys: ["cn"], count: sizing.cnServers },
      { key: "dn", label: "DN 存储服务器", componentKeys: ["dn"], count: sizing.dnServers },
      { key: "gtmManagement", label: "GTM + 管理服务器", componentKeys: ["gtm", "management"], count: sizing.gtmManagementHostServers }
    ];
  }
  if (layout === "cnDnMixed") {
    return [
      { key: "cnDn", label: "CN + DN 混合服务器", componentKeys: ["cn", "dn"], count: sizing.cnDnHostServers },
      { key: "gtm", label: "GTM 事务服务器", componentKeys: ["gtm"], count: sizing.gtmServers },
      { key: "management", label: "管理服务器", componentKeys: ["management"], count: sizing.managementServers }
    ];
  }
  if (layout === "cnDnGtmMgrMixed") {
    return [
      { key: "cnDn", label: "CN + DN 混合服务器", componentKeys: ["cn", "dn"], count: sizing.cnDnHostServers },
      { key: "gtmManagement", label: "GTM + 管理服务器", componentKeys: ["gtm", "management"], count: sizing.gtmManagementHostServers }
    ];
  }
  if (layout === "allMixed") {
    return [{
      key: "all",
      label: "CN + DN + GTM + 管理混合服务器",
      componentKeys: ["cn", "dn", "gtm", "management"],
      count: sizing.allComponentHostServers
    }];
  }
  return [
    { key: "cn", label: "CN 计算服务器", componentKeys: ["cn"], count: sizing.cnServers },
    { key: "dn", label: "DN 存储服务器", componentKeys: ["dn"], count: sizing.dnServers },
    { key: "gtm", label: "GTM 事务服务器", componentKeys: ["gtm"], count: sizing.gtmServers },
    { key: "management", label: "管理服务器", componentKeys: ["management"], count: sizing.managementServers }
  ];
}

function getHostSpecForKeys(keys, specs) {
  if (!keys.length) return null;
  return keys
    .map((key) => specs[key])
    .filter(Boolean)
    .sort((a, b) => (b.cores + b.memoryGb + b.diskTb) - (a.cores + a.memoryGb + a.diskTb))[0] || null;
}

function getEligibleServers(servers, componentKey, azIndex, tenantPool = null) {
  return servers.filter((server) =>
    server.azIndex === azIndex && server.componentKeys.includes(componentKey)
      && (!tenantPool || server.tenantPool === tenantPool)
  );
}

function countTenantDnRoles(server, tenantName) {
  return server.roles.filter((role) => role.startsWith(`${tenantName}-DN-G`)).length;
}

function getServerDnTenants(server) {
  return [...new Set(server.roles.map(parseDnPlacementRole).filter(Boolean).map((item) => item.tenant))];
}

function hasDnGroupRole(server, tenantName, group) {
  return server.roles.some((role) => role.startsWith(`${tenantName}-DN-G${group}-`));
}

function parseCnTenant(role) {
  const match = role.match(/^(.*)-CN\d+$/);
  return match ? match[1] : null;
}

function getServerCnTenants(server) {
  return [...new Set(server.roles.map(parseCnTenant).filter(Boolean))];
}

// Isolated template computation: reuse the current target calculation without accepting missing local evidence.
function createDnLocalTemplate(index) {
  const errors=getPlanningInputIssues('business');
  if(errors.length)throw new PlanningInputError('先修正其他输入后再生成模板：'+errors.join('；'));
  if(!globalThis.GoldenDBDnLocalWorkload)throw new PlanningInputError('本地工作量模块未加载，请重新打开完整工具');
  const candidate=calculate({localTemplateOnly:true}).tenantPlans[index];
  if(!candidate)throw new PlanningInputError('当前租户不存在，请重新选择');
  return GoldenDBDnLocalWorkload.template({groupCount:candidate.shardCount,businessDbTps:candidate.plannedTxnTps});
}

function parseDnGroupTps(raw, tenant) {
  if (raw == null || String(raw).trim() === "") return null;
  let values;
  try { values = JSON.parse(raw); } catch {
    throw new PlanningInputError("逐Group规划TPS必须是JSON数字数组。");
  }
  if (!Array.isArray(values) || values.length !== tenant.shardCount
    || !values.every(value=>typeof value === "number" && Number.isFinite(value) && value>=0)) {
    throw new PlanningInputError(`逐Group规划TPS必须包含 ${tenant.shardCount} 个非负有限数字。`);
  }
  const total = values.reduce((sum,value)=>sum+value,0);
  if (!Number.isFinite(total) || !(tenant.plannedTxnTps>0)
    || Math.abs(total-tenant.plannedTxnTps)>Math.max(1e-9,tenant.plannedTxnTps*1e-9)) {
    throw new PlanningInputError(`事务分摊假设的合计必须等于租户规划TPS；跨片事务的本地实测负载不适用此字段。当前要求 ${tenant.plannedTxnTps}，须使用同一规划期与事务口径。`);
  }
  return values;
}

function parseDnGroupData(raw, tenant) {
  if (raw == null || String(raw).trim() === "") return null;
  let values;
  try { values = JSON.parse(raw); } catch {
    throw new PlanningInputError("逐Group数据必须是JSON数字数组，例如 [1, 0.5, 0.5]。");
  }
  if (!Array.isArray(values) || values.length !== tenant.shardCount
    || !values.every(value => typeof value === "number" && Number.isFinite(value) && value >= 0)) {
    throw new PlanningInputError(`逐Group数据必须包含 ${tenant.shardCount} 个非负有限数字，按G1至G${tenant.shardCount}顺序。`);
  }
  const targetPeriod = tenant.storageDataBasis === "planned";
  const total = values.reduce((sum,value)=>sum+value,0);
  if (tenant.dataTb===0 && values.some(value=>value!==0)) {
    throw new PlanningInputError("单份数据明确为0TB时，各Group数据也必须均为0，不能以求和容差计入正数据量。");
  }
  if (!Number.isFinite(total) || Math.abs(total-tenant.dataTb)>Math.max(1e-9,tenant.dataTb*1e-9)) {
    throw new PlanningInputError(targetPeriod
      ? `逐Group规划数据合计必须等于租户单份规划数据量 ${tenant.dataTb}TB，不能填写副本总容量。`
      : `逐Group当前数据合计必须等于租户当前数据量 ${tenant.dataTb}TB，不能填写副本总容量或增长后容量。`);
  }
  const planned = targetPeriod ? values
    : values.map(value => value * (tenant.dataTb===0?1:tenant.futureDataTb/tenant.dataTb));
  if (!planned.every(Number.isFinite)) throw new PlanningInputError("逐Group增长后容量超出数值范围。");
  return planned;
}

function getDnGroupDataTb(tenant, group) {
  if (tenant.dnGroupDataTb != null) {
    const values = tenant.dnGroupDataTb;
    // An explicit per-Group plan is authoritative; holes must never become uniform estimates.
    if (!Array.isArray(values) || values.length !== tenant.shardCount
      || !Array.from(values).every(value=>Number.isFinite(value)&&value>=0)) return NaN;
    return values[group-1];
  }
  const n=Math.max(1,tenant.shardCount);
  const average=tenant.futureDataTb/n;
  const factor=Math.min(tenant.dnDataSkewFactor??1,n);
  if(n===1||factor===1)return average;
  const hot=average*factor;
  return group===1?hot:Math.max(0,tenant.futureDataTb-hot)/(n-1);
}

function getRoleResourceDemand(role, tenantPlans, config = null) {
  const unknown = { cpu: 0, memory: 0, disk: 0, unknown: true };
  const cnTenant = parseCnTenant(role);
  const dnRole = parseDnPlacementRole(role);
  const tenantName = cnTenant || dnRole?.tenant;
  const tenant = tenantPlans.find((item) => getTenantKey(item) === tenantName);
  if (cnTenant && tenant) {
    const ordinal = /-CN([1-9]\d*)$/.exec(role);
    const count = tenant.cnByAz?.reduce((sum, value) => sum + value, 0) ?? tenant.totalCn;
    const index = ordinal ? Number(ordinal[1]) - 1 : -1;
    if (!Number.isSafeInteger(count) || index < 0 || index >= count) return unknown;
    const spec = tenant.cnRoleSpecs?.[index];
    // A present per-role plan is authoritative; do not hide missing entries with defaults.
    if (tenant.cnRoleSpecs && !spec) return unknown;
    return { cpu: spec?.cores ?? tenant.cnCores, memory: spec?.memoryGb ?? tenant.cnMemoryGb, disk: 0 };
  }
  if (dnRole && tenant) {
    const canonical = /-DN-G([1-9]\d*)-(Master|Slave(?:[1-9]\d*)?)$/.test(role);
    const replica = dnRole.role === "M" ? 0 : Number(dnRole.role.slice(1));
    if (!canonical || !Number.isSafeInteger(tenant.shardCount) || dnRole.group > tenant.shardCount
      || !Number.isSafeInteger(tenant.replicasPerShard) || !Number.isSafeInteger(replica)
      || replica >= tenant.replicasPerShard) return unknown;
    const disk = getDnGroupDataTb(tenant, dnRole.group);
    if (!Number.isFinite(disk) || disk < 0) return {...unknown, diskUnknown:true};
    return { cpu: tenant.dnCores, memory: tenant.dnMemoryGb, disk, diskUnknown: tenant.storageDemandKnown === false };
  }
  if (isGtmRole(role)) return config && getGtmRolePlacements(config).some(item => item.label === role)
    ? {...controlDemand(config,"gtm"),disk:0} : unknown;
  if (role === "管理节点") return Number.isSafeInteger(config?.managementNodes) && config.managementNodes > 0
    ? {...controlDemand(config,"management"),disk:0} : unknown;
  return unknown;
}

function withinResourceBudget(used, budget) {
  if (![used,budget].every(value=>Number.isFinite(value)&&value>=0)) return false;
  return used <= budget || used-budget <= 8*Number.EPSILON*Math.max(used,budget);
}

function resourceUsagePercent(used, capacity){return capacity>0?Math.round(used/capacity*1000)/10:used===0?0:"无可用容量";}

function getServerResourceAudit(server, config, extraDemand = null) {
  if (!server.spec) return null;
  const issues = [];
  const identities = new Set();
  const validDemand = demand => !demand.unknown && [demand.cpu,demand.memory,demand.disk].every(value=>Number.isFinite(value)&&value>=0);
  const compensation = {cpu:0,memory:0,disk:0};
  const addDemand = (total,demand) => {
    for (const key of ["cpu","memory","disk"]) {
      const adjusted = demand[key]-compensation[key];
      const next = total[key]+adjusted;
      compensation[key] = (next-total[key])-adjusted;
      total[key] = next;
    }
    return total;
  };
  const used = server.roles.reduce((total, role) => {
    const identity = role.replace(/-Slave$/, "-Slave1");
    if (identities.has(identity)) issues.push(`组件 ${role} 在同一服务器重复部署`);
    identities.add(identity);
    const demand = getRoleResourceDemand(role, config.tenantPlans, config);
    if (!validDemand(demand)) {
      issues.push(`组件 ${role} 的资源需求未知或非法`);
      return total;
    }
    return addDemand(total,demand);
  }, { cpu: 0, memory: 0, disk: 0 });
  if (extraDemand) {
    if (!validDemand(extraDemand)) issues.push("待部署组件的资源需求未知或非法");
    else {
      addDemand(used,extraDemand);
    }
  }
  const usable = getUsableServerResources(server.spec,config.reserveRatio);
  const diskDemandUnknown = server.roles.some(role => {
    const dn = parseDnPlacementRole(role);
    return dn && config.tenantPlans.some(tenant => getTenantKey(tenant) === dn.tenant && tenant.storageDemandKnown === false);
  });
  return {
    used,
    usable,
    diskDemandUnknown,
    controlResourceUnknown:server.roles.some(r=>isGtmRole(r)?!controlDemand(config,"gtm").declared:r==="管理节点"&&!controlDemand(config,"management").declared),
    physicalPercent:{cpu:resourceUsagePercent(used.cpu,server.spec.cores),memory:resourceUsagePercent(used.memory,server.spec.memoryGb),disk:resourceUsagePercent(used.disk,getDiskCapacity(server.spec,config.reserveRatio).rawTb??server.spec.diskTb)},
    usablePercent:Object.fromEntries(Object.keys(used).map(k=>[k,resourceUsagePercent(used[k],usable[k])])),
    cpuPercent: Math.round((used.cpu / server.spec.cores) * 100),
    memoryPercent: Math.round((used.memory / server.spec.memoryGb) * 100),
    diskPercent: Math.round((used.disk / getDiskCapacity(server.spec,config.reserveRatio).dataTb) * 100),
    issues,
    withinWatermark: issues.length===0 && ["cpu","memory","disk"].every(key=>withinResourceBudget(used[key],usable[key]))
  };
}

function canPlaceRoleWithinWatermark(server, role, config) {
  if (server.roles.some(existing => existing.replace(/-Slave$/, "-Slave1") === role.replace(/-Slave$/, "-Slave1"))) return false;
  const audit = getServerResourceAudit(server, config, getRoleResourceDemand(role, config.tenantPlans, config));
  return audit?.withinWatermark === true;
}

// One lost instance is a sizing check. The host audit separately subtracts all co-located instances.
function getCnInstanceLossGap(load) {
  if (load.failurePolicy!=="required" || !(load.sizingReserve>0) || load.windowSizing) return "";
  const remaining=Math.max(0,load.count-1);
  const reasons=[];
  function check(rate,target,unit) {
    const available=remaining*rate;
    if (Number.isFinite(target) && !withinResourceBudget(target,available))
      reasons.push(`剩余 ${available}，目标 ${target} ${unit}`);
  }
  check(load.cores*load.k*load.water,load.target,load.unit);
  check(load.safeQpsPerNode,load.targetQps,"QPS");
  return reasons.length ? `${load.label} CN 每生产 AZ ${load.count} 个，损失 1 个实例后${reasons.join("，")}` : "";
}

// Tool planning policy only: replica floors and linear DN limits are not vendor certification.
// The sizing engine owns the lower-bound flags. Explain only the failed dimensions
// here so the diagram, risk list and workbook cannot disagree after a manual edit.
function getTenantSizingGaps(tenant, maxShardTb) {
  const gaps=[];
  if (tenant.cnBelowMinimum) {
    const loads=tenant.cnWorkloads ?? [{
      label:"联机",count:tenant.cnPerAz,capacity:tenant.cnSafeTpsPerAz,target:tenant.cnTargetTps,unit:"TPS",
      safeQpsPerNode:tenant.cnSafeQpsPerNode,targetQps:tenant.cnTargetQps
    }];
    const failures=[];
    for (const load of loads) {
      const reasons=[];
      if (load.count<2) reasons.push("至少需要 2 个实例");
      if (Number.isFinite(load.target) && Number.isFinite(load.capacity) && load.capacity<load.target)
        reasons.push(`单 AZ 初算 ${load.capacity}，目标 ${load.target} ${load.unit}`);
      const qps=load.safeQpsPerNode*load.count;
      if (Number.isFinite(load.targetQps) && Number.isFinite(qps) && qps<load.targetQps)
        reasons.push(`单 AZ 初算 ${qps}，目标 ${load.targetQps} QPS`);
      if (reasons.length) failures.push(`${load.label} CN ${load.count} 个/生产 AZ，${reasons.join("，")}`);
    }
    gaps.push({kind:"CN 单 AZ 下限",detail:failures.join("。")||"当前 CN 未达到单 AZ 负载或冗余下限",
      action:"请分别核对每个生产 AZ 的实例数、规格和同口径标定。"});
  }
  const reserveGaps=(tenant.cnWorkloads || []).filter(w=>w.count>=2 && w.capacity>=w.target && !w.qpsShortfall)
    .map(getCnInstanceLossGap).filter(Boolean);
  if (reserveGaps.length) gaps.push({kind:"CN N+1 实例余量",detail:reserveGaps.join("。"),
    action:"请增加单个生产 AZ 的 CN 数量或复核规格，并另验整台宿主机失效。"});
  if (tenant.isDistributed && tenant.shardBelowMinimum) {
    const reasons=[], count=tenant.shardCount;
    const check=(label,required)=>{
      if (Number.isFinite(required) && required>count) reasons.push(`${label}至少需要 ${required} 个 Group`);
    };
    check("总容量",tenant.shardByCapacity);
    if (Number.isFinite(tenant.dnPerShardTb) && Number.isFinite(maxShardTb)
        && !GoldenDBShardCandidateReview.capacityFits(tenant.dnPerShardTb,maxShardTb))
      reasons.push(`单组容量 ${tenant.dnPerShardTb} TB 超过 ${maxShardTb} TB 上限`);
    if (tenant.dnLocalWorkload || tenant.dnJointUnknown) {
      reasons.push(tenant.dnLocalWorkload?"本地吞吐未评估，调整分片后须重新映射，单键热点需另验":"共享 DN 混合吞吐未评估");
    } else {
      check("事务 TPS",tenant.dnCountByTps ?? tenant.shardByTps);
      check("SQL QPS",tenant.dnCountByQps);
    }
    gaps.push({kind:"DN Group 下限",detail:`当前 ${count} 个 Group，${reasons.join("，") || "分片容量或性能未达到下限"}`,
      action:"请核对分片数、各组负载和单组规格，调整后重新计算。"});
  }
  return gaps;
}

function getTenantPlanningAudits(data) {
  const audits = [];
  for (const tenant of data.tenantPlans) {
    const key = getTenantKey(tenant), name = displayTenantKey(key, data.tenantPlans);
    const baseline = tenant.recommendedReplicas ??
      getReplicaCount(data.mode, tenant.isDistributed ? "distributed" : "centralized", data.environment);
    const low = tenant.replicasPerShard < baseline;
    const missesCenter = tenant.replicasPerShard < data.azCount;
    const error = data.environment === "production" && (tenant.replicasPerShard < 2 || missesCenter);
    const policy = tenant.followReplicaRecommendation ? `跟随部署模式，手工草稿 ${tenant.manualReplicaDraft ?? "未填"} 已保留。`
      : "按手工数量计算。";
    const coverage = missesCenter ? `每组 ${tenant.replicasPerShard} 个副本无法覆盖 ${data.azCount} 个规划中心。`
      : tenant.replicasPerShard < 2 ? "只有 1 个在线副本，任一 DN 宿主机故障会失去该组全部在线副本。" : "";
    audits.push({tenant:key,kind:"副本规划",error,status:error?"未通过":low?(data.environment==="production"?"未评估":"提示"):missesCenter?"提示":"通过",
      text:`${name} 副本规划：输入 ${tenant.requestedReplicas} / 实际 ${tenant.replicasPerShard} / 工具建议 ${baseline}。${policy}${coverage}${low?"低于工具建议，需核验故障域、版本及恢复方案。":""}建议值为规划参考，选主、RPO 和 RTO 仍需专项验收。`});
    if (!data.reverse) {
      for (const gap of getTenantSizingGaps(tenant,data.maxShardTb)) {
        audits.push({tenant:key,kind:gap.kind,error:true,sizingGap:true,status:"未通过",action:gap.action,
          text:`${name} ${gap.kind}未满足。${gap.detail}。${gap.action}`});
      }
    }
    if(tenant.dnLocalWorkload)audits.push({tenant:key,kind:'DN本地工作量',error:false,status:'未评估',text:name+'：'+GoldenDBDnLocalWorkload.summary(tenant.dnLocalWorkload)});
    if (tenant.shapeAdvice) {
      const {result,dataTb,tps,qps}=tenant.shapeAdvice;
      audits.push({tenant:key,kind:"形态建议",error:false,status:"提示",
        text:`${name}：${result}。目标期单份 ${round(dataTb)} TB，联机 ${tps===null?"待补":round(tps)} TPS / ${qps===null?"待补":round(qps)} QPS。指南 §2.2 用于初筛，当前按${tenant.type}计算。`});
    }
    if (!tenant.isDistributed) {
      const known = !data.reverse && [tenant.shardByCapacity,tenant.shardByTps].every(Number.isFinite);
      const over = tenant.dnLocalWorkload||tenant.peakDemand ? Number.isFinite(tenant.shardByCapacity)&&tenant.shardByCapacity>1 : known && (tenant.shardByCapacity > 1 || tenant.shardByTps > 1);
      const error = data.environment === "production" && over;
      audits.push({tenant:key,kind:"集中式单分片",error,status:error?"未通过":!known?"未评估":over?"提示":"通过",
        text:tenant.peakDemand?`${name} 集中式固定 1 Group，容量需要 ${tenant.shardByCapacity} Group，${over?"超出单分片容量水位，":""}性能待压测。`:`${name} 集中式单分片：${known?`容量初算需要 ${tenant.shardByCapacity} Group，性能初算需要 ${tenant.shardByTps} Group，当前固定 1 Group。${over?(error?"超出当前单分片初算边界，不能作为可用生产部署；请调整架构/需求或补充匹配机型、版本、SQL与并发模型的有效标定后重新计算。":"超出初算边界，仅可作为POC待验证目标，不能承诺实际承载。") : "未超过当前单分片初算边界，仍需匹配环境压测。"}`:tenant.dnLocalWorkload?`本地工作量模型：容量初算 ${tenant.shardByCapacity} Group，当前固定1 Group；${over?"容量必要条件不足，请调整容量/规格或架构并重新映射。":"容量模型与实际磁盘另验。"}本地性能未评估，不能借旧TPS补齐。`:"反推未录入业务吞吐目标和匹配DN性能标定，不能从服务器充足推断集中式性能满足；已录入磁盘需求与落位另验。"}线性模型不是实测性能或生产认证。`});
    }
  }
  return audits;
}

function getTenantPlanningSummary(data) {
  const audits=getTenantPlanningAudits(data);
  return `租户规划门禁：阻断 ${audits.filter(a=>a.error).length} 项，未评估 ${audits.filter(a=>a.status==="未评估").length} 项，提示 ${audits.filter(a=>a.status==="提示").length} 项；数量基线和性能初算均不代表生产认证。`;
}

function renderTenantPlanningAudits(data) {
  return `<div class="tenant-planning-summary"><h4>租户规划门禁</h4>${getTenantPlanningAudits(data).map(a=>`<div class="${a.error?"cn-placement-error":""}">${escapeAttr(a.status+"："+a.text)}</div>`).join("")}</div>`;
}

function getServerAuditStatus(server) {
  const audit = server.resourceAudit;
  const occupied = Boolean(server.roles?.length);
  const state = (status,detail,severity="note") => ({status,detail,severity,blocksDeployment:severity==="blocking"});
  const metricsKnown = audit && [audit.cpuPercent,audit.memoryPercent,audit.diskPercent].every(Number.isFinite);
  if (!occupied) {
    if (!server.spec) return state("预留待配置","当前无组件、规格未配置；不能计入已确认的备用或重建容量，需另核目标机房/资源池及适配。");
    if (!audit || !metricsKnown || audit.issues?.length || audit.withinWatermark!==true
      || audit.diskDemandUnknown || ![audit.cpuPercent,audit.memoryPercent,audit.diskPercent].every(value=>value===0)
      || !audit.used || ![audit.used.cpu,audit.used.memory,audit.used.disk].every(value=>value===0)) {
      return state("预留未评估","当前无组件，但资源审计缺失、无效或与空闲状态不符；不能确认备用或重建容量。");
    }
    return state("空闲预留","已配置规格且当前无组件，零水位仅为规划账本；接管/重建仍需核验机房、资源池、反亲和和联合资源预算。");
  }
  if (!server.spec || !audit) return state("未评估","缺少服务器规格或资源审计，不能确认可用容量","blocking");
  if (audit.issues?.length) return state("未通过",audit.issues.join("；"),"blocking");
  if (audit.withinWatermark === false) return state("未通过","资源水位未通过，请核对单机容量及组件需求","blocking");
  if (audit.withinWatermark !== true || !metricsKnown) return state("未评估","资源审计或水位数值不完整，不能确认部署通过","blocking");
  if(audit.controlResourceUnknown)return state("未评估","GTM 或管理实例配额及来源未齐；当前资源仅用于占位诊断，不能确认水位。");
  if (audit.diskDemandUnknown) return state("部分未评估","已录入资源水位未超限，但存在未提供数据需求的DN，不能确认完整磁盘承载");
  return state("通过","资源水位算式通过，非性能或高可用认证","pass");
}

function getServerResourceDisplay(server) {
  const state = getServerAuditStatus(server), audit = server.resourceAudit;
  const known = Boolean(server.spec && audit && !audit.issues?.length
    && (server.roles?.length || state.status==="空闲预留"));
  const value = key => known && Number.isFinite(audit[key]) ? audit[key] : "未评估";
  return {state,cpu:value("cpuPercent"),memory:value("memoryPercent"),
    disk:known && audit.diskDemandUnknown ? "未评估（仅计已录入部分）" : value("diskPercent")};
}

function formatResourcePercent(value) {
  return typeof value === "number" ? `${value}%` : value;
}

function formatServerCpuLoad(server) {
  return formatResourcePercent(getServerResourceDisplay(server).cpu);
}

function formatServerDiskLoad(server) {
  return formatResourcePercent(getServerResourceDisplay(server).disk);
}

function formatServerResourceSummary(server) {
  const view=getServerResourceDisplay(server);
  return `CPU ${formatResourcePercent(view.cpu)} · 磁盘 ${formatResourcePercent(view.disk)} · ${view.state.status}`;
}

function getReserveHostSummary(data) {
  const empty=getPlanServers(data).filter(server=>!server.roles.length);
  const counts=Object.fromEntries(["预留待配置","预留未评估","空闲预留"].map(status=>[status,empty.filter(h=>getServerAuditStatus(h).status===status).length]));
  return {count:empty.length,counts,text:`预留主机状态：无组件${empty.length}台，其中规格待配置${counts["预留待配置"]}、审计未评估${counts["预留未评估"]}、已配置空闲${counts["空闲预留"]}。未配置/未评估主机不计入已确认备用或重建容量；已配置空闲也不保证可接管，仍需目标机房/资源池、反亲和、联合预算和真实恢复验证。`};
}

function renderReserveHostSummary(data) {
  const summary=getReserveHostSummary(data);
  return summary.count ? `<div class="reserve-host-summary"><h4>预留主机状态</h4><p>${escapeAttr(summary.text)}</p></div>` : "";
}

function getInstanceFitIssues(data) {
  return getInstanceFitAssessments(data).filter(item=>item.status==='blocked');
}

// Necessary empty-host fit only: not remaining capacity, placement or failover approval.
function getInstanceFitAssessments(data) {
  const servers = getPlanServers(data);
  const config = {...data, reserveRatio:data.reverse ? data.reserveRatio : data.serverSizing.reserveRatio};
  const assessments = [], cache = new Map();
  const check = (tenant, role, component, azIndex, pool = getTenantResourcePoolKey(tenant)) => {
    const demand = getRoleResourceDemand(role, data.tenantPlans, data);
    const key = JSON.stringify([component,azIndex,pool,demand]);
    if(!cache.has(key)) {
      const candidates=servers.filter(server=>server.azIndex===azIndex&&server.tenantPool===pool&&server.componentKeys.includes(component));
      const knownDemand=!demand.unknown&&[demand.cpu,demand.memory,demand.disk].every(value=>Number.isFinite(value)&&value>=0);
      const budgets=[];
      for(const server of candidates) {
        if(!server.spec||!knownDemand){budgets.push({hostId:server.id,status:'unknown',reason:!server.spec?'主机规格缺失':'实例需求未知'});continue;}
        const audit=getServerResourceAudit({...server,roles:[]},config,demand);
        if(!audit||audit.issues.length){budgets.push({hostId:server.id,status:'unknown',reason:'资源预算未评估'});continue;}
        const deficits=Object.fromEntries(['cpu','memory','disk'].map(k=>[k,k==='disk'&&demand.diskUnknown?null:withinResourceBudget(demand[k],audit.usable[k])?0:Math.max(0,demand[k]-audit.usable[k])]));
        const status=Object.values(deficits).some(x=>typeof x==='number'&&x>0)?'blocked':demand.diskUnknown?'unknown':audit.withinWatermark?'fits':'unknown';
        budgets.push({hostId:server.id,status,reason:demand.diskUnknown?'磁盘需求未知；已知CPU/内存缺口仍保留':undefined,usable:{...audit.usable},deficits});
      }
      const status=budgets.some(x=>x.status==='fits')?'fits':!knownDemand||!budgets.length||budgets.some(x=>x.status==='unknown')?'unknown':'blocked';
      cache.set(key,{component,azIndex,pool,demand,status,candidates:budgets,reserveRatio:config.reserveRatio});
    }
    const base=cache.get(key),az=getAzNames(data.mode,data.azCount)[azIndex];
    assessments.push({...base,role,text:base.status==='blocked'
      ?`${displayRole(role,data.tenantPlans)} / ${az} 单实例无法适配：需要 ${round(demand.cpu)}核/${round(demand.memory)}GB/${demand.diskUnknown?'未知':round(demand.disk)}TB；目标中心当前资源池没有任何一台候选主机在扣除预留后同时满足CPU、内存和磁盘要求。单实例不可跨服务器拆分，仅增加同规格服务器不能解决；请调整主机或实例规格，DN容量问题可重新规划分片后复算。`
      :base.status==='unknown'?`${displayRole(role,data.tenantPlans)} / ${az} 单实例适配未评估：候选主机或实例需求不完整；请补齐同中心、同资源池的主机规格。`
      :`${displayRole(role,data.tenantPlans)} / ${az} 至少一台候选空主机预算可容纳；未证明当前落位、故障接管或生产性能。`});
  };
  data.tenantPlans.forEach(tenant => {
    let index = 0;
    const cnByAz = tenant.cnByAz || Array.from({length:data.azCount},()=>tenant.cnPerAz);
    cnByAz.forEach((count,azIndex)=>{
      for(let i=0;i<count;i++) check(tenant,`${getTenantKey(tenant)}-CN${++index}`,"cn",azIndex);
    });
    for(let group=1;group<=tenant.shardCount;group++) {
      for(let replica=1;replica<=tenant.replicasPerShard;replica++) {
        const role = `${getTenantKey(tenant)}-DN-G${group}-${replica===1?"Master":`Slave${replica-1}`}`;
        check(tenant,role,"dn",getDnReplicaAz(tenant,group,replica,data));
      }
    }
  });
  getGtmRolePlacements(data).forEach(placement =>
    check(null,placement.label,"gtm",placement.azIndex,placement.resourcePoolKey));
  for(let index=0;index<data.managementNodes;index++) {
    check(null,"管理节点","management",index % data.azCount,"shared");
  }
  return assessments;
}

function placeTenantCnRolesByPool(servers, config) {
  config.tenantPlans.forEach((tenant) => {
    let roleIndex = 0;
    const cnByAz = tenant.cnByAz || Array.from({ length: config.azCount }, () => tenant.cnPerAz);
    cnByAz.forEach((siteCount, azIndex) => {
      for (let index = 0; index < siteCount; index += 1) {
        roleIndex += 1;
      const candidates = getEligibleServers(servers, "cn", azIndex, getTenantResourcePoolKey(tenant));
      const comparePlacement = (a, b) => {
        const aTenants = getServerCnTenants(a);
        const bTenants = getServerCnTenants(b);
        const sameTenantDelta = a.roles.filter((role) => parseCnTenant(role) === getTenantKey(tenant)).length
          - b.roles.filter((role) => parseCnTenant(role) === getTenantKey(tenant)).length;
        if (config.cnTenantPlacement === "isolated") {
          const existingTenantDelta = Number(!aTenants.includes(getTenantKey(tenant))) - Number(!bTenants.includes(getTenantKey(tenant)));
          return existingTenantDelta || sameTenantDelta || a.cnCount - b.cnCount || a.roles.length - b.roles.length || a.id.localeCompare(b.id);
        }
        const tenantVarietyDelta = aTenants.length - bTenants.length;
        return sameTenantDelta || a.cnCount - b.cnCount || tenantVarietyDelta || a.roles.length - b.roles.length || a.id.localeCompare(b.id);
      };
      const roleName = `${getTenantKey(tenant)}-CN${roleIndex}`;
      const capacityCandidates = candidates
        .filter((server) => server.cnCount < config.maxCnPerServer
          && server.roles.filter(role => parseCnTenant(role) === getTenantKey(tenant)).length < (config.maxTenantCnPerServer || config.maxCnPerServer)
          && canPlaceRoleWithinWatermark(server, roleName, config));
      const policyCandidates = capacityCandidates
        .filter((server) => config.cnTenantPlacement === "shared"
          || getServerCnTenants(server).every((name) => name === getTenantKey(tenant)))
        .sort(comparePlacement);
      const target = policyCandidates[0];
      if (!target) continue;
      target.roles.push(roleName);
      target.cnCount += 1;
      }
    });
  });
}

function getCnTenantIsolationViolations(serverPlan, cnTenantPlacement) {
  if (cnTenantPlacement !== "isolated") return [];
  return serverPlan
    .map((server) => ({ serverId: server.id, tenants: getServerCnTenants(server) }))
    .filter((item) => item.tenants.length > 1);
}

function getCnSameTenantHostViolations(serverPlan,limit=1) {
  const violations = [];
  serverPlan.forEach((server) => {
    const counts = new Map();
    server.roles.map(parseCnTenant).filter(Boolean).forEach((tenant) => {
      counts.set(tenant, (counts.get(tenant) || 0) + 1);
    });
    counts.forEach((count, tenant) => {
      if (count > limit) violations.push({ serverId: server.id, tenant, count });
    });
  });
  return violations;
}

function getCnPlacementAudit(serverPlan, tenantPlans, azCount) {
  const tenants = tenantPlans.map((tenant) => {
    const requested = tenant.cnByAz
      ? tenant.cnByAz.reduce((sum, count) => sum + count, 0)
      : tenant.cnPerAz * azCount;
    const actual = serverPlan.reduce((sum, server) =>
      sum + server.roles.filter((role) => parseCnTenant(role) === getTenantKey(tenant)).length, 0);
    return { tenant: getTenantKey(tenant), requested, actual, complete: actual === requested };
  });
  return {
    requested: tenants.reduce((sum, tenant) => sum + tenant.requested, 0),
    actual: tenants.reduce((sum, tenant) => sum + tenant.actual, 0),
    tenants,
    complete: tenants.every((tenant) => tenant.complete)
  };
}

function placeDnRolesByPool(servers, config) {
  const dnHosts = servers.filter(server => server.componentKeys.includes("dn"));
  for (const tenant of config.tenantPlans) {
    const tenantKey = getTenantKey(tenant);
    const tenantPool = getTenantResourcePoolKey(tenant);
    const placementsBySite = Array.from({ length: config.azCount }, () => []);
    for (let group = 1; group <= tenant.shardCount; group += 1) {
      for (let replica = 1; replica <= tenant.replicasPerShard; replica += 1) {
        const azIndex = getDnReplicaAz(tenant, group, replica, config);
        const role = replica === 1 ? "Master" : `Slave${replica - 1}`;
        placementsBySite[azIndex].push({ group, role: `${tenantKey}-DN-G${group}-${role}` });
      }
    }
    const isolated = config.dnTenantPlacement === "isolated";
    for (const [azIndex, placements] of placementsBySite.entries()) {
      if (!placements.length) continue;
      const candidates = dnHosts.filter(server => server.tenantPool === tenantPool && server.azIndex === azIndex);
      if (config.allowShardColocation && isolated) {
        const groupCounts = new Map();
        for (const { group } of placements) groupCounts.set(group, (groupCounts.get(group) || 0) + 1);
        placements.sort((a, b) => groupCounts.get(b.group) - groupCounts.get(a.group) || a.group - b.group);
      }
      const comparePlacement = (a, b, spread) => {
        const aTenantDn = countTenantDnRoles(a, tenantKey);
        const bTenantDn = countTenantDnRoles(b, tenantKey);
        if (spread || (config.environment === "poc" && !isolated)) {
          return aTenantDn - bTenantDn || a.dnCount - b.dnCount || a.roles.length - b.roles.length || a.id.localeCompare(b.id);
        }
        if (!isolated) {
          const aCrossTenant = getServerDnTenants(a).some(name => name !== tenantKey);
          const bCrossTenant = getServerDnTenants(b).some(name => name !== tenantKey);
          const crossTenantDelta = Number(bCrossTenant) - Number(aCrossTenant);
          if (crossTenantDelta) return crossTenantDelta;
        }
        if (config.allowShardColocation && aTenantDn !== bTenantDn) {
          if (isolated) {
            return config.environment === "poc"
              ? Number(aTenantDn === 0) - Number(bTenantDn === 0) || aTenantDn - bTenantDn
              : bTenantDn - aTenantDn;
          }
          if (config.environment === "production") return aTenantDn - bTenantDn;
          return Number(bTenantDn > 0) - Number(aTenantDn > 0) || bTenantDn - aTenantDn;
        }
        return a.dnCount - b.dnCount || a.roles.length - b.roles.length;
      };
      const place = (spread) => {
        const placed = [];
        for (const { group, role } of placements) {
          const eligible = candidates.filter(server =>
            !hasDnGroupRole(server, tenantKey, group)
            && server.dnCount < config.maxDnPerServer
            && countTenantDnRoles(server, tenantKey) < config.maxTenantDnPerServer
            && canPlaceRoleWithinWatermark(server, role, config)
            && (!isolated || getServerDnTenants(server).every(name => name === tenantKey))
          ).sort((a, b) => comparePlacement(a, b, spread));
          if (!eligible.length) continue;
          const server = eligible[0];
          server.roles.push(role);
          server.dnCount += 1;
          placed.push({ server, role });
        }
        return placed;
      };
      const remove = placed => {
        for (const { server, role } of placed) {
          server.roles.splice(server.roles.lastIndexOf(role), 1);
          server.dnCount -= 1;
        }
      };
      const packed = place(false);
      // Retry within this tenant and site when compact packing strands same-group replicas.
      if (!config.allowShardColocation || packed.length === placements.length) continue;
      remove(packed);
      const spread = place(true);
      if (spread.length <= packed.length) {
        remove(spread);
        for (const { server, role } of packed) {
          server.roles.push(role);
          server.dnCount += 1;
        }
      }
    }
  }
}

function getDnTenantIsolationViolations(serverPlan, dnTenantPlacement) {
  if (dnTenantPlacement !== "isolated") return [];
  return serverPlan
    .map((server) => ({ serverId: server.id, tenants: getServerDnTenants(server) }))
    .filter((item) => item.tenants.length > 1);
}

function getDnLeaderScopeHosts(servers, tenant, config, azIndex) {
  const key=getTenantKey(tenant),policy=config.dnTenantPlacement??config.resourceReduction?.dnTenantPlacement;
  return servers.filter(h=>h.azIndex===azIndex&&h.tenantPool===getTenantResourcePoolKey(tenant)
    &&h.componentKeys.includes("dn")&&(policy!=="isolated"||getServerDnTenants(h).every(t=>t===key)));
}

function balanceDnPrimaryRoles(servers, config) {
  const validHost = server => {
    const dn = server.roles.map(parseDnPlacementRole).filter(Boolean);
    const tenants = [...new Set(dn.map(role => role.tenant))];
    return server.componentKeys.includes("dn") && dn.length <= config.maxDnPerServer
      && new Set(dn.map(role => `${role.tenant}:${role.group}`)).size === dn.length
      && (config.dnTenantPlacement !== "isolated" || tenants.length <= 1)
      && tenants.every(key => dn.filter(role => role.tenant === key).length <= config.maxTenantDnPerServer)
      && getServerResourceAudit(server, config)?.withinWatermark === true;
  };
  const eligible = config.tenantPlans.filter(tenant => {
    const key = getTenantKey(tenant);
    return !getDnPlacementIssues({ ...config, reverse: true, serverPlan: servers, tenantPlans: [tenant] }).length
      && servers.filter(server => countTenantDnRoles(server, key)).every(server =>
        server.tenantPool === getTenantResourcePoolKey(tenant) && validHost(server));
  });
  const skippedTenants = config.tenantPlans.filter(t=>!eligible.includes(t)).map(getTenantKey);
  const groups = [], tenantScopes = [], hostIds = new Set();
  const domain = h => JSON.stringify([h.azIndex,h.tenantPool]);
  for (const tenant of eligible) {
    const key = getTenantKey(tenant), domainHosts = new Map();
    for (let g=1;g<=tenant.shardCount;g++) {
      const replicas = servers.flatMap(h=>h.roles.map((role,index)=>({host:h,role,index,parsed:parseDnPlacementRole(role)})))
        .filter(r=>r.parsed?.tenant===key&&r.parsed.group===g);
      const primary = replicas.find(r=>r.parsed.role==="M");
      if (!primary) continue;
      const d=domain(primary.host), candidates=replicas.filter(r=>domain(r.host)===d);
      groups.push({id:JSON.stringify([key,g]),tenantId:key,domainId:d,currentHostId:primary.host.id,
        candidateHostIds:candidates.map(r=>r.host.id)});
      if(!domainHosts.has(d))domainHosts.set(d,getDnLeaderScopeHosts(servers,tenant,config,primary.host.azIndex).map(h=>h.id));
    }
    for(const [domainId,ids] of domainHosts){tenantScopes.push({tenantId:key,domainId,hostIds:ids});ids.forEach(id=>hostIds.add(id));}
  }
  if(!globalThis.GoldenDBLeaderBalance)return {status:"unavailable",applied:false,skippedTenants};
  const included=new Set(groups.map(g=>g.id));
  const hosts=servers.filter(h=>hostIds.has(h.id)).map(h=>({id:h.id,domainId:domain(h),baseLeaders:h.roles
    .map(parseDnPlacementRole).filter(r=>r?.role==="M"&&!included.has(JSON.stringify([r.tenant,r.group]))).length}));
  const report=GoldenDBLeaderBalance.solve({hosts,groups,tenantScopes});
  report.skippedTenants=skippedTenants;
  if(!report.optimal)return report;
  const original=servers.map(h=>h.roles.slice());
  // Only exchange the initial M/S design labels within the SAME Group and AZ.
  // Replica host sets, per-host tenant count and demand remain unchanged.
  for(const change of report.changes){
    const [tenant,group]=JSON.parse(change.groupId),source=servers.find(h=>h.id===change.fromHostId),target=servers.find(h=>h.id===change.toHostId);
    const i=source.roles.findIndex(role=>{const r=parseDnPlacementRole(role);return r?.tenant===tenant&&r.group===group&&r.role==="M";});
    const j=target.roles.findIndex(role=>{const r=parseDnPlacementRole(role);return r?.tenant===tenant&&r.group===group&&r.role!=="M";});
    if(i<0||j<0){servers.forEach((h,k)=>{h.roles=original[k];});return {...report,status:"rejected",applied:false};}
    [source.roles[i],target.roles[j]]=[target.roles[j],source.roles[i]];
  }
  if(eligible.some(t=>getDnPlacementIssues({...config,reverse:true,serverPlan:servers,tenantPlans:[t]}).length)
    || servers.filter(h=>report.changes.some(c=>c.fromHostId===h.id||c.toHostId===h.id)).some(h=>!validHost(h))){
    servers.forEach((h,k)=>{h.roles=original[k];});return {...report,status:"rejected",applied:false};
  }
  report.applied=true;return report;
}

function getDnPrimaryDistribution(data) {
  const servers = getPlanServers(data);
  const balance = data.reverse ? data.primaryBalance : data.serverSizing?.primaryBalance;
  return data.tenantPlans.flatMap(tenant => {
    const key = getTenantKey(tenant);
    const incomplete = getDnPlacementIssues({ ...data, tenantPlans: [tenant] }).length > 0;
    return getAzNames(data.mode, data.azCount).flatMap((az, azIndex) => {
      const hosts = getDnLeaderScopeHosts(servers, tenant, data, azIndex)
        .map(server => {
          const roles = server.roles.map(parseDnPlacementRole).filter(role => role?.tenant === key);
          return { id: server.id, totalMasters: server.roles.filter(role => parseDnPlacementRole(role)?.role === "M").length,
            masters: roles.filter(role => role.role === "M").length,
            slaves: roles.filter(role => role.role !== "M").length };
        });
      if (!hosts.length) return [];
      const spread = Math.max(...hosts.map(host => host.masters)) - Math.min(...hosts.map(host => host.masters));
      const solverUnknown = !balance || ["budget-exceeded","unavailable","invalid","rejected","infeasible"].includes(balance.status)
        || balance.skippedTenants?.includes(key);
      const aggregateSpread = balance?.after?.domains.find(d=>d.domainId===JSON.stringify([azIndex,getTenantResourcePoolKey(tenant)]))?.spread ?? null;
      const evaluationStatus = incomplete || solverUnknown ? "未评估" : spread > 1 || aggregateSpread > 1 ? "提示" : "通过";
      const solverState = !balance ? "均衡求解状态未记录；" : balance.status === "budget-exceeded" ? "均衡求解预算已用尽，原方案保留；"
        : ["unavailable","invalid","rejected","infeasible"].includes(balance?.status) ? "均衡检查未完成，原方案保留；"
        : balance?.skippedTenants?.includes(key) ? "资源或结构条件不足，未执行均衡；"
        : aggregateSpread > 1 ? `同AZ/池全租户主数差${aggregateSpread}，合计仍偏斜；` : "";
      const status = solverState + (incomplete ? "未评估：副本落位不完整或目标中心不符"
        : spread > 1 ? "主角色仍偏斜：同区同Group候选未达到计数目标，需评审副本布局与均衡检查状态"
        : "同AZ允许DN池主机间 M 数差不超过 1（含0主，仅计数，不代表负载均衡）");
      return [{ tenant: key, az, hosts, spread, incomplete, status, evaluationStatus, aggregateSpread,
        text: `${displayTenantKey(key, data.tenantPlans)} / ${az}：${hosts.map(host => `${host.id} ${host.masters}M/${host.slaves}S（全租户合计 ${host.totalMasters}M）`).join("；")}。${status}` }];
    });
  });
}

function getControlPlanePlacementAudit(serverPlan, managementNodes, gtmNodes) {
  const actualManagementNodes = serverPlan.reduce(
    (sum, server) => sum + server.roles.filter((role) => role === "管理节点").length,
    0
  );
  const actualGtmNodes = serverPlan.reduce(
    (sum, server) => sum + server.roles.filter(isGtmRole).length,
    0
  );
  return {
    requestedManagementNodes: managementNodes,
    actualManagementNodes,
    requestedGtmNodes: gtmNodes,
    actualGtmNodes,
    complete: actualManagementNodes === managementNodes && actualGtmNodes === gtmNodes
  };
}

function getTenantResourcePoolAudit(serverPlan, tenantPlans) {
  const tenantByName = new Map(tenantPlans.map((tenant) => [getTenantKey(tenant), tenant]));
  const violations = [];
  serverPlan.forEach((server) => {
    server.roles.forEach((role) => {
      const tenantName = parseCnTenant(role)
        || parseDnPlacementRole(role)?.tenant
        || (/^(.*)-GTM\d+$/.exec(role)?.[1]);
      const tenant = tenantByName.get(tenantName);
      const expectedPool = tenant ? getTenantResourcePoolKey(tenant) : "shared";
      if (server.tenantPool !== expectedPool) {
        violations.push({ serverId: server.id, role, expectedPool, actualPool: server.tenantPool || "shared" });
      }
    });
  });
  return {
    complete: violations.length === 0,
    violations,
    dedicatedPools: tenantPlans
      .filter((tenant) => tenant.deploymentStrategy === "dedicated")
      .map((tenant) => ({
        tenant: getTenantKey(tenant),
        poolKey: getTenantResourcePoolKey(tenant),
        servers: serverPlan.filter((server) => server.tenantPool === getTenantResourcePoolKey(tenant)).length
      }))
  };
}

function getGtmGroupPlacementAudit(serverPlan, config) {
  const expected = new Map();
  getGtmRolePlacements(config).forEach((placement) => {
    expected.set(placement.groupKey, (expected.get(placement.groupKey) || 0) + 1);
  });
  const actual = new Map();
  serverPlan.forEach((server) => server.roles.forEach((role) => {
    const groupKey = getGtmRoleGroupKey(role);
    if (groupKey) actual.set(groupKey, (actual.get(groupKey) || 0) + 1);
  }));
  const groups = [...new Set([...expected.keys(), ...actual.keys()])].map((groupKey) => ({
    groupKey,
    expected: expected.get(groupKey) || 0,
    actual: actual.get(groupKey) || 0
  }));
  return { groups, complete: groups.every((group) => group.actual === group.expected) };
}

function getPlanRoleIdentityIssues(data) {
  return getPlanRoleIdentityAudit(data).issues;
}

function getPlanRoleIdentitySummary(data) {
  const audit = getPlanRoleIdentityAudit(data);
  return {
    complete: audit.complete,
    text: `实例身份完整性：${audit.complete ? "通过" : `未通过（${audit.issues.length}项）`}。数量统计不等于有效部署；按唯一实例、目标中心、资源池、组件类型及控制面规划核对。资源水位、故障容量和性能证据另行校验。`
  };
}

function getPlanRoleIdentityAudit(data) {
  const issues = [];
  const expected = new Map();
  const actual = new Map();
  const azNames = getAzNames(data.mode, data.azCount);
  const canonical = role => role.replace(/-Slave$/, "-Slave1");
  const add = (role, azIndex, pool, component) => {
    if (expected.has(role)) issues.push(`规划实例身份重复：${role}，请核对租户ID及绑定配置。`);
    expected.set(role, {azIndex, pool, component});
  };
  data.tenantPlans.forEach(tenant => {
    const key = getTenantKey(tenant), pool = getTenantResourcePoolKey(tenant);
    let ordinal = 0;
    const counts = tenant.cnByAz || Array.from({length:data.azCount}, () => tenant.cnPerAz);
    counts.forEach((count, azIndex) => {
      for (let i = 0; i < count; i++) add(`${key}-CN${++ordinal}`, azIndex, pool, "cn");
    });
    for (let group = 1; group <= tenant.shardCount; group++) {
      for (let replica = 1; replica <= tenant.replicasPerShard; replica++) {
        add(`${key}-DN-G${group}-${replica === 1 ? "Master" : `Slave${replica-1}`}`,
          getDnReplicaAz(tenant, group, replica, data), pool, "dn");
      }
    }
  });
  const distributed = data.tenantPlans.filter(tenant => tenant.isDistributed).length;
  const binding = data.gtmBinding;
  const groups = binding?.kind === "dedicated" ? distributed : binding?.kind === "shared" ? 1 : 0;
  const validBinding = binding && ["none", "shared", "dedicated"].includes(binding.kind)
    && binding.groupCount === groups && (distributed > 0 ? groups > 0 : binding.kind === "none")
    && Number.isSafeInteger(data.gtmNodes) && data.gtmNodes >= 0
    && (groups === 0 ? data.gtmNodes === 0 : Number.isSafeInteger(data.gtmReplicasPerGroup)
      && data.gtmReplicasPerGroup > 0 && data.gtmNodes === groups * data.gtmReplicasPerGroup);
  if (!validBinding) issues.push("GTM绑定结构不一致：请核对共享/专属模式、分布式租户数、Group数、每Group副本数与GTM总数；不能以总实例数相等替代逐副本校验。");
  else getGtmRolePlacements(data).forEach(item => add(item.label, item.azIndex, item.resourcePoolKey, "gtm"));

  const managementByAz = Array(data.azCount).fill(0);
  getPlanServers(data).forEach(server => {
    const managementCount = server.roles.filter(role => role === "管理节点").length;
    if (managementCount > 1) issues.push(`${server.id} 管理节点重复落位${managementCount}次：每台物理服务器最多1个管理节点，不能以同机重复抵消其他主机缺失。`);
    server.roles.forEach(role => {
      if (role === "管理节点") {
        if (Number.isInteger(server.azIndex) && server.azIndex >= 0 && server.azIndex < data.azCount) managementByAz[server.azIndex]++;
        else issues.push(`${server.id} 管理节点目标中心无效。`);
        if (server.tenantPool !== "shared" || !server.componentKeys.includes("management")) {
          issues.push(`${server.id} 管理节点资源池或组件类型不符：应为共享资源池管理主机。`);
        }
        return;
      }
      const identity = canonical(role);
      if (!actual.has(identity)) actual.set(identity, []);
      actual.get(identity).push(server);
      const target = expected.get(identity);
      if (!target) issues.push(`${server.id} 非预期实例：${role}，未纳入当前租户/Group规划。`);
      else {
        if (server.azIndex !== target.azIndex) issues.push(`${role} 目标中心不符：${server.id}，应在${azNames[target.azIndex]}。`);
        if (server.tenantPool !== target.pool) issues.push(`${role} 资源池不符：${server.id}，应属于${target.pool}。`);
        if (!server.componentKeys.includes(target.component)) issues.push(`${role} 组件主机类型不符：${server.id}未承载${target.component.toUpperCase()}。`);
      }
    });
  });
  const validRoleHosts = new Map();
  expected.forEach((target, role) => {
    const hosts = actual.get(role) || [];
    if (hosts.length !== 1) issues.push(`实例身份校验未通过：${role} 实际落位${hosts.length}次（应为1次）${hosts.length ? `，服务器${hosts.map(host=>host.id).join("、")}` : ""}；不能用重复实例抵消缺失实例。`);
    else if (hosts[0].azIndex === target.azIndex && hosts[0].tenantPool === target.pool
      && hosts[0].componentKeys.includes(target.component)) validRoleHosts.set(role, hosts[0]);
  });
  if (!Number.isSafeInteger(data.managementNodes) || data.managementNodes < 0) issues.push("管理节点规划总数非法，无法校验逐中心分布。");
  else distributeCount(data.managementNodes, data.azCount).forEach((count, index) => {
    if (managementByAz[index] !== count) issues.push(`${azNames[index]} 管理节点数量不符：实际${managementByAz[index]}，规划${count}；不能跨中心补数。`);
  });
  return {issues, validRoleHosts, expected, complete: issues.length === 0};
}

function getDnCenterDistribution(serverPlan, mode, azCount) {
  const centers = getAzNames(mode, azCount).map((az) => {
    const servers = serverPlan.filter((server) => server.az === az);
    return {
      az,
      instances: servers.reduce((sum, server) => sum + server.roles.filter(isDnRole).length, 0),
      hosts: servers.filter((server) => server.roles.some(isDnRole)).length
    };
  });
  const primaryDelta = centers.length >= 2 ? Math.abs(centers[0].hosts - centers[1].hosts) : 0;
  return {
    centers,
    primaryDelta,
    balanced: primaryDelta <= 1,
    explanation: primaryDelta
      ? "DN 副本和物理服务器均为整数；总 DN 主机数无法整除生产中心数时，A/B 会出现 1 台取整差。Group 角色按中心轮转，应同时核对副本实例分布与反亲和。"
      : "同城生产中心 A/B 的 DN 物理主机数已对称；异地中心按灾备副本和接管能力单独规划。"
  };
}

function getDnReplicaHostViolations(serverPlan) {
  const groupHosts = new Map();
  serverPlan.forEach((server) => {
    server.roles.forEach((role) => {
      const match = role.match(/^(.*)-DN-G(\d+)-/);
      if (!match) return;
      const key = `${match[1]}-G${match[2]}`;
      if (!groupHosts.has(key)) groupHosts.set(key, []);
      groupHosts.get(key).push(server.id);
    });
  });
  return [...groupHosts.entries()]
    .filter(([, hosts]) => new Set(hosts).size !== hosts.length)
    .map(([group, hosts]) => ({ group, hosts }));
}

function placeGtmRolesByPool(servers, config) {
  const allowGroupColocation = Boolean(config.allowGtmGroupColocation);
  const maxPerServer = Math.max(1, config.componentSpecs?.gtm?.maxInstances || 2);
  getGtmRolePlacements(config).forEach((placement) => {
    const candidates = servers
      .filter((server) => server.componentKeys.includes("gtm") && server.tenantPool === placement.resourcePoolKey && server.azIndex === placement.azIndex);
    const withoutSameGroup = candidates.filter((server) =>
      !server.roles.some((role) => getGtmRoleGroupKey(role) === placement.groupKey)
    );
    const policyCandidates = withoutSameGroup
      .filter((server) => allowGroupColocation || countMatchingRole(server, isGtmRole) === 0)
      .sort((a, b) => {
        const azDelta = Number(b.azIndex === placement.azIndex) - Number(a.azIndex === placement.azIndex);
        if (azDelta) return azDelta;
        const aCount = countMatchingRole(a, isGtmRole);
        const bCount = countMatchingRole(b, isGtmRole);
        const packingDelta = allowGroupColocation
          ? Number(aCount === 0) - Number(bCount === 0) || bCount - aCount
          : aCount - bCount;
        return packingDelta || a.roles.length - b.roles.length || a.id.localeCompare(b.id);
      });
    const target = policyCandidates.find((server) =>
      countMatchingRole(server, isGtmRole) < maxPerServer &&
      canPlaceRoleWithinWatermark(server, placement.label, config)
    );
    if (target) target.roles.push(placement.label);
    else if (allowGroupColocation) tryRepackGtmRole(candidates, placement, config, maxPerServer);
  });
}

function tryRepackGtmRole(candidates, placement, config, maxPerServer) {
  const expected = new Map(getGtmRolePlacements(config).map(item => [item.label, item]));
  const eligible = host => host.azIndex === placement.azIndex && host.tenantPool === placement.resourcePoolKey
    && host.componentKeys.includes("gtm");
  const fits = (host, role) => countMatchingRole(host, isGtmRole) < maxPerServer
    && !host.roles.some(r => getGtmRoleGroupKey(r) === getGtmRoleGroupKey(role))
    && canPlaceRoleWithinWatermark(host, role, config);
  let attempts = 0;
  // One relocation only; trial copies keep unsuccessful searches atomic.
  for (const source of candidates) {
    if (!eligible(source)) continue;
    for (const role of source.roles.filter(isGtmRole)) {
      const planned = expected.get(role);
      if (!planned || planned.azIndex !== placement.azIndex || planned.resourcePoolKey !== placement.resourcePoolKey) continue;
      const trial = {...source, roles: source.roles.filter(r => r !== role)};
      if (!fits(trial, placement.label)) continue;
      for (const destination of candidates) {
        if (++attempts > 2000) return false;
        if (source === destination || !eligible(destination) || !fits(destination, role)) continue;
        source.roles = [...trial.roles, placement.label];
        destination.roles.push(role);
        return true;
      }
    }
  }
  return false;
}

function getGtmRolePlacements(config) {
  if (!config.gtmNodes) return [];
  const binding = config.gtmBinding || { kind: "shared", groupCount: 1 };
  const groupCount = Math.max(1, binding.groupCount || 1);
  const distributedTenants = (config.tenantPlans || []).filter((tenant) => tenant.isDistributed);
  const baseCount = Math.floor(config.gtmNodes / groupCount);
  const remainder = config.gtmNodes % groupCount;
  const placements = [];
  for (let groupIndex = 0; groupIndex < groupCount; groupIndex += 1) {
    const replicas = baseCount + (groupIndex < remainder ? 1 : 0);
    const tenant = distributedTenants[groupIndex];
    const groupKey = binding.kind === "dedicated" && tenant ? `${getTenantKey(tenant)}-GTM` : "GTM-SYS";
    for (let replica = 1; replica <= replicas; replica += 1) {
      placements.push({
        groupKey,
        label: groupKey === "GTM-SYS" ? `GTM-SYS${replica}` : `${getTenantKey(tenant)}-GTM${replica}`,
        tenantName: binding.kind === "dedicated" && tenant ? getTenantKey(tenant) : null,
        resourcePoolKey: binding.kind === "dedicated" && tenant
          ? getTenantResourcePoolKey(tenant)
          : "shared",
        azIndex: (replica - 1) % config.azCount
      });
    }
  }
  return placements;
}

function getGtmRoleGroupKey(role) {
  if (/^GTM-SYS\d+$/.test(role)) return "GTM-SYS";
  const tenantMatch = role.match(/^(.*)-GTM\d+$/);
  return tenantMatch ? `${tenantMatch[1]}-GTM` : null;
}

function getGtmReplicaHostViolations(serverPlan) {
  const groupHosts = new Map();
  serverPlan.forEach((server) => {
    server.roles.forEach((role) => {
      const groupKey = getGtmRoleGroupKey(role);
      if (!groupKey) return;
      if (!groupHosts.has(groupKey)) groupHosts.set(groupKey, []);
      groupHosts.get(groupKey).push(server.id);
    });
  });
  return [...groupHosts.entries()]
    .filter(([, hosts]) => new Set(hosts).size !== hosts.length)
    .map(([group, hosts]) => ({ group, hosts }));
}

function getManagementHostViolations(serverPlan) {
  return serverPlan
    .filter((server) => server.roles.filter((role) => role === "管理节点").length > 1)
    .map((server) => server.id);
}

function placeManagementRolesByPool(servers, config) {
  for (let index = 0; index < config.managementNodes; index += 1) {
    const azIndex = index % config.azCount;
    const candidates = getEligibleServers(servers, "management", azIndex, "shared")
      .filter(server => server.azIndex === azIndex)
      .sort((a, b) => {
        const managementDelta = countRole(a, "管理节点") - countRole(b, "管理节点");
        if (managementDelta) return managementDelta;
        const aMixedWithGtm = a.componentKeys.includes("gtm") && a.roles.some(isGtmRole);
        const bMixedWithGtm = b.componentKeys.includes("gtm") && b.roles.some(isGtmRole);
        return Number(bMixedWithGtm) - Number(aMixedWithGtm) || a.roles.length - b.roles.length || a.id.localeCompare(b.id);
      });
    const target = candidates.find((server) => countRole(server, "管理节点") < 1 && canPlaceRoleWithinWatermark(server, "管理节点", config));
    if (target) target.roles.push("管理节点");
  }
}

function getServerCountByAz(serverPlan, mode, azCount) {
  const azNames = getAzNames(mode, azCount);
  return azNames.map((az) => serverPlan.filter((server) => server.az === az).length);
}

function buildServerPlan(config) {
  assertPlanningScale(config.serverCount, "servers");
  const azNames = getAzNames(config.mode, config.azCount);
  const servers = Array.from({ length: config.serverCount }, (_, index) => ({
    id: `Server-${String(index + 1).padStart(2, "0")}`,
    az: azNames[index % azNames.length],
    azIndex: index % azNames.length,
    rack: `机柜${(index % azNames.length) + 1}-${Math.floor(index / Math.max(1, azNames.length * 3)) + 1}`,
    hostGroup: "故障接管预留",
    tenantPool: "shared",
    tenantPoolLabel: "现有集群共享服务器",
    componentKeys: [],
    roles: [],
    dnCount: 0,
    cnCount: 0
  }));

  assignReverseHostGroups(servers, config.componentLayout, config.componentSizing, config.mode, config.azCount);
  servers.forEach((server) => {
    server.spec = getHostSpecForKeys(server.componentKeys, config.componentSpecs || {});
  });
  placeTenantCnRolesByPool(servers, config);
  placeDnRolesByPool(servers, config);
  placeGtmRolesByPool(servers, config);
  placeManagementRolesByPool(servers, config);
  const primaryBalance = balanceDnPrimaryRoles(servers, config);

  const result = servers.map((server) => {
    const resourceAudit = getServerResourceAudit(server, config);
    return {
      ...server,
      resourceAudit,
      cpuLoad: resourceAudit ? resourceAudit.cpuPercent : estimateServerCpu(server, config.environment),
      diskLoad: resourceAudit ? resourceAudit.diskPercent : estimateServerDisk(server, config)
    };
  });
  result.primaryBalance = primaryBalance;
  return result;
}

function assignReverseHostGroups(servers, layout, sizing, mode, azCount) {
  if (sizing.poolSizings?.every(pool => pool.siteSizing)) {
    for (let azIndex = 0; azIndex < azCount; azIndex++) {
      const groups = sizing.poolSizings.flatMap(pool => getBusinessHostGroups(layout, pool.siteSizing[azIndex])
        .filter(group => group.count > 0)
        .map(group => ({ ...group, tenantPool: pool.key, tenantPoolLabel: pool.label })));
      const local = servers.filter(server => server.azIndex === azIndex && !server.componentKeys.length);
      const counts = allocateReverseHostGroupCounts(groups, local.length);
      let cursor = 0;
      groups.forEach((group, groupIndex) => {
        for (let index = 0; index < counts[groupIndex]; index++) {
          const server = local[cursor++];
          server.hostGroup = group.label;
          server.componentKeys = [...group.componentKeys];
          server.tenantPool = group.tenantPool;
          server.tenantPoolLabel = group.tenantPoolLabel;
        }
      });
    }
    return;
  }
  const groups = sizing.poolSizings
    ? sizing.poolSizings.flatMap((pool) => getBusinessHostGroups(layout, pool.sizing)
      .filter((group) => group.count > 0)
      .map((group) => ({ ...group, tenantPool: pool.key, tenantPoolLabel: pool.label })))
    : getBusinessHostGroups(layout, sizing)
      .filter((group) => group.count > 0)
      .map((group) => ({ ...group, tenantPool: "shared", tenantPoolLabel: "现有集群共享服务器" }));
  const counts = allocateReverseHostGroupCounts(groups, servers.length);
  groups.forEach((group, groupIndex) => {
    const byAz = distributeHostGroupCount(counts[groupIndex], azCount, mode, group.componentKeys);
    byAz.forEach((count, azIndex) => {
      for (let index = 0; index < count; index += 1) {
        const server = servers.find((item) => !item.componentKeys.length && item.azIndex === azIndex)
          || servers.find((item) => !item.componentKeys.length);
        if (!server) return;
        server.hostGroup = group.label;
        server.componentKeys = [...group.componentKeys];
        server.tenantPool = group.tenantPool;
        server.tenantPoolLabel = group.tenantPoolLabel;
      }
    });
  });
}

function allocateReverseHostGroupCounts(groups, serverCount) {
  const desired = groups.map((group) => group.count);
  const desiredTotal = desired.reduce((sum, count) => sum + count, 0);
  if (desiredTotal <= serverCount) return desired;

  const allocated = desired.map(() => 0);
  for (let index = 0; index < Math.min(serverCount, groups.length); index += 1) {
    allocated[index] = 1;
  }
  while (allocated.reduce((sum, count) => sum + count, 0) < serverCount) {
    const next = desired
      .map((count, index) => ({ index, gap: count - allocated[index], ratio: allocated[index] / count }))
      .filter((item) => item.gap > 0)
      .sort((a, b) => a.ratio - b.ratio || b.gap - a.gap)[0];
    if (!next) break;
    allocated[next.index] += 1;
  }
  return allocated;
}

function placeGtmManagementMixed(servers, config) {
  const pairs = Math.max(config.managementNodes, Math.ceil(config.gtmNodes / 2));
  for (let i = 0; i < pairs; i += 1) {
    const target = servers
      .slice()
      .sort((a, b) => a.roles.length - b.roles.length || a.dnCount - b.dnCount)[0];
    if (!target) return;
    if (i < config.managementNodes) target.roles.push("管理节点");
    const remainingGtm = config.gtmNodes - countAllMatchingRoles(servers, isGtmRole);
    const gtmToPlace = Math.min(2, Math.max(0, remainingGtm));
    for (let j = 0; j < gtmToPlace; j += 1) {
      target.roles.push(getNextGtmRoleLabel(config, countAllMatchingRoles(servers, isGtmRole)));
    }
  }
}

function placeCnDnMixed(servers, config) {
  placeTenantCnRoles(servers, config);
  placeDnRoles(servers, config);
}

function placeTenantCnRoles(servers, config) {
  const tenants = config.tenantPlans && config.tenantPlans.length
    ? config.tenantPlans
    : [{ name: "租户", cnPerAz: Math.ceil(config.totalCn / config.azCount) }];

  tenants.forEach((tenant) => {
    const totalTenantCn = tenant.cnPerAz * config.azCount;
    for (let i = 0; i < totalTenantCn; i += 1) {
      const azOffset = i % config.azCount;
      const candidates = servers
        .filter((server, index) => index % config.azCount === azOffset)
        .sort((a, b) => a.cnCount - b.cnCount || a.roles.length - b.roles.length);
      const target = candidates.find((server) => server.cnCount < config.maxCnPerServer) || candidates[0] || servers[0];
      if (!target) return;
      target.roles.push(`${getTenantKey(tenant)}-CN${i + 1}`);
      target.cnCount += 1;
    }
  });
}

function placeTenantGtmRoles(servers, config, maxPerServer) {
  for (let i = 0; i < config.gtmNodes; i += 1) {
    const label = getNextGtmRoleLabel(config, i);
    const target = servers
      .slice()
      .sort((a, b) => countMatchingRole(a, isGtmRole) - countMatchingRole(b, isGtmRole) || a.roles.length - b.roles.length)[0];
    if (!target) return;
    if (countMatchingRole(target, isGtmRole) >= maxPerServer) {
      const fallback = servers.find((server) => countMatchingRole(server, isGtmRole) < maxPerServer) || target;
      fallback.roles.push(label);
    } else {
      target.roles.push(label);
    }
  }
}

function getNextGtmRoleLabel(config, index) {
  const distributedTenants = (config.tenantPlans || []).filter((tenant) => tenant.isDistributed);
  if (!distributedTenants.length) return `GTM${index + 1}`;
  if (distributedTenants.length > 1) return `GTM-SYS${index + 1}`;
  return `${getTenantKey(distributedTenants[0])}-GTM${index + 1}`;
}

function getAzNames(mode, azCount) {
  if (mode === "local1az") return ["本地机房"];
  if (mode === "local2az") return ["中心A", "中心B"];
  if (mode === "twoSiteThreeDc") return ["中心A", "中心B", "中心C"];
  return Array.from({ length: azCount }, (_, index) => `中心${index + 1}`);
}

function placeRoles(servers, role, count, maxPerServer) {
  for (let i = 0; i < count; i += 1) {
    const target = servers
      .slice()
      .sort((a, b) => countRole(a, role) - countRole(b, role) || a.roles.length - b.roles.length)[0];
    if (!target) return;
    if (role === "CN" && countRole(target, "CN") >= maxPerServer) {
      const fallback = servers.find((server) => countRole(server, "CN") < maxPerServer) || target;
      fallback.roles.push(role);
      fallback.cnCount += 1;
    } else {
      target.roles.push(role);
      if (role === "CN") target.cnCount += 1;
    }
  }
}

function placeDnRoles(servers, config) {
  const tenants = config.tenantPlans && config.tenantPlans.length
    ? config.tenantPlans
    : [{ name: "租户", shardCount: config.shardCount || 0, replicasPerShard: config.replicasPerShard || 0 }];

  tenants.forEach((tenant) => {
    for (let group = 1; group <= tenant.shardCount; group += 1) {
      for (let replica = 1; replica <= tenant.replicasPerShard; replica += 1) {
        const role = replica === 1 ? "Master" : "Slave";
        const label = `${getTenantKey(tenant)}-DN-G${group}-${role}`;
        const azOffset = (group + replica - 2) % config.azCount;
        const candidates = servers
          .filter((server, index) => index % config.azCount === azOffset)
          .sort((a, b) => a.dnCount - b.dnCount || a.roles.length - b.roles.length);
        const target = candidates.find((server) => server.dnCount < config.maxDnPerServer) || candidates[0] || servers[0];
        if (!target) return;
        target.roles.push(label);
        target.dnCount += 1;
      }
    }
  });
}

function countRole(server, role) {
  return server.roles.filter((item) => item === role).length;
}

function countAllRoles(servers, role) {
  return servers.reduce((sum, server) => sum + countRole(server, role), 0);
}

function countMatchingRole(server, predicate) {
  return server.roles.filter(predicate).length;
}

function countAllMatchingRoles(servers, predicate) {
  return servers.reduce((sum, server) => sum + countMatchingRole(server, predicate), 0);
}

function isCnRole(role) {
  return role === "CN" || /-CN\d+$/.test(role);
}

function isGtmRole(role) {
  return role === "GTM" || role.startsWith("GTM-") || /-GTM\d+$/.test(role);
}

function isDnRole(role) {
  return role.startsWith("DN") || /-DN-G\d+-(Master|Slave\d*|Slave)$/.test(role);
}

function estimateServerCpu(server, environment) {
  const roleWeight = server.roles.reduce((sum, role) => {
    if (isCnRole(role)) return sum + 18;
    if (isDnRole(role)) return sum + 16;
    if (isGtmRole(role)) return sum + 8;
    return sum + 5;
  }, 0);
  const envReserve = environment === "production" ? 8 : 0;
  return Math.min(96, roleWeight + envReserve);
}

function estimateServerDisk(server, config) {
  const dnWeight = server.dnCount * Math.min(42, 100 / Math.max(1, config.maxDnPerServer + 0.5));
  return Math.min(96, Math.round(dnWeight));
}

function scoreReversePlan(data) {
  const availabilityBase = data.serverPlan.some((server) => server.dnCount > 1 && data.environment === "production") ? 72 : 88;
  const performance = clampScore(65 + data.cnPerAz * 6 + data.shardCount * 2 - (data.resourceState === "不足" ? 30 : 0));
  const availability = clampScore(availabilityBase + data.replicasPerShard * 4 - (data.allowColocation && data.environment === "production" ? 18 : 0));
  const capacity = clampScore(80 + Math.min(12, data.serverCount - data.requiredServerCount) * 2 - (data.resourceState === "临界" ? 12 : 0));
  const weighted = data.goal === "performance"
    ? Math.round(performance * 0.5 + availability * 0.25 + capacity * 0.25)
    : data.goal === "availability"
      ? Math.round(performance * 0.25 + availability * 0.5 + capacity * 0.25)
      : Math.round((performance + availability + capacity) / 3);

  return { performance, availability, capacity, weighted };
}

// Existing score formulas are heuristic preference indicators, not acceptance or measured metrics.
function getReverseScoreSummary(data) {
  const weights=data.goal==="performance"?[0.5,0.25,0.25]:data.goal==="availability"?[0.25,0.5,0.25]:[1/3,1/3,1/3];
  const weightText=data.goal==="balanced"?"三项各1/3":"计算数量/副本共宿/库存余量权重 "+weights.map(w=>`${w*100}%`).join(" / ");
  const redlineCount=getResourceReductionRedlines(data).length;
  const status=redlineCount?"仅供诊断":"仅供偏好比较";
  if(redlineCount){
    const label=`部署红线 ${redlineCount} 项`;
    return {weights,weightText,redlineCount,blocked:true,status,label,text:`${label}；请先修正，当前不显示参考分。`};
  }
  const label=`启发式参考分 ${data.scores.weighted}/100 · 部署红线 ${redlineCount} 项 · ${status}`;
  return {weights,weightText,redlineCount,blocked:redlineCount>0,status,label,
    text:`${label}；${weightText}。评分偏好只改变加权显示，不自动调整数量、规格或落位，也未搜索全局最优。计算数量项 ${data.scores.performance}、副本/共宿项 ${data.scores.availability}、库存余量项 ${data.scores.capacity}；不是实测TPS、可用率或容量认证，不能抵销红线，未触发红线也不代表生产已验证。`};
}

function getReverseScoreFormula(data) {
  if(getResourceReductionRedlines(data).length)return "存在部署红线，暂不展示评分计算。";
  const base=data.serverPlan.some(s=>s.dnCount>1&&data.environment==="production")?72:88;
  const pPenalty=data.resourceState==="不足"?30:0,aPenalty=data.allowColocation&&data.environment==="production"?18:0,cPenalty=data.resourceState==="临界"?12:0;
  return `旧启发式计算式（保留原数值）：P=截断0..100(ROUND(65+${data.cnPerAz}×6+${data.shardCount}×2-${pPenalty}))=${data.scores.performance}；A=截断0..100(ROUND(${base}+最大副本${data.replicasPerShard}×4-${aPenalty}))=${data.scores.availability}；C=截断0..100(ROUND(80+MIN(12,${data.serverCount}-${data.requiredServerCount})×2-${cPenalty}))=${data.scores.capacity}；按评分偏好加权后ROUND=${data.scores.weighted}。这些数量规则不验证实际性能、选主或恢复能力。`;
}

function clampScore(value) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function resetBaselineContractAudit() {
  baselineContractSequence++;latestBaselineContractReport=null;
  resetIncrementalPlacement();
  if($("baselineContractFile")) $("baselineContractFile").value="";
  if($("baselineContractResult")) $("baselineContractResult").textContent="尚未选择基线文件；此处仅做独立检查，不载入当前方案。";
  if($("downloadBaselineReportBtn")) $("downloadBaselineReportBtn").disabled=true;
}

async function checkBaselineContractFile(file) {
  const token=++baselineContractSequence;latestBaselineContractReport=null;$("downloadBaselineReportBtn").disabled=true;
  resetIncrementalPlacement();
  if(!file){$("baselineContractResult").textContent="尚未选择基线文件。";return null;}
  $("baselineContractResult").textContent="正在核对基线结构与录入预算……";
  let report,raw,bytes;
  try {
    if(typeof file.size!=="number"||!Number.isFinite(file.size)||file.size<0||file.size>2*1024*1024) throw new Error("size");
    bytes=new Uint8Array(await file.arrayBuffer());
    GoldenDBStrictJsonSource.parse(bytes,{bytes:2*1024*1024,nodes:220000});
    raw=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
    report=raw?.schema==="goldendb-incremental-constraints-v1"?GoldenDBIncremental.validate(raw):GoldenDBBaseline.validate(raw);
  } catch(error) {
    report={valid:false,structuralStatus:"未通过",capacityStatus:"未评估",productionStatus:"未评估",errors:[{code:"file",path:"$",message:error.message==="size"?"文件应不超过2MiB":error.code?error.message:"文件读取或JSON解析失败"}],unknowns:[],errorCount:1,unknownCount:0,counts:{},limitation:"未载入当前规划，不能作为现网或生产认证。"};
  }
  if(token!==baselineContractSequence)return null;
  if(report.valid&&report.unplacedInstances?.length){
    incrementalPlacementInput=raw;
    GoldenDBIncrementalDeliveryView.setOriginal(bytes);
    $("incrementalPlacementPanel").hidden=false;
    $("runIncrementalPlacementBtn").disabled=false;
    $("incrementalPlacementStatus").textContent="待试排 "+report.unplacedInstances.length+" 个新增实例。";
  }
  report={...report,fileName:String(file.name||"未命名文件"),readOnly:true};latestBaselineContractReport=report;
  const counts=report.counts||{};
  $("baselineContractResult").textContent=[`结构：${report.structuralStatus}；资源预算：${report.capacityStatus}；生产：${report.productionStatus}`,
    ...(report.existingLockStatus?[`既有角色：${report.existingLockStatus}；${report.mappingStatus}；${report.placementStatus}`]:[]),
    `主机 ${counts.hosts??"—"} / 租户 ${counts.tenants??"—"} / 组 ${counts.groups??"—"} / 实例 ${counts.instances??"—"}`,
    `错误 ${report.errorCount}，未评估项 ${report.unknownCount}。下方仅展示前20条错误及前10条未评估，完整记录可下载。`,
    ...report.errors.slice(0,20).map(e=>`${e.path}：${e.message}`),...report.unknowns.slice(0,10).map(e=>`${e.path}：${e.message}`),report.limitation].join("\n");
  $("downloadBaselineReportBtn").disabled=false;return report;
}

function downloadBaselineContractReport() {
  if(!latestBaselineContractReport)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(latestBaselineContractReport,null,2)],{type:"application/json"})),link=document.createElement("a");
  link.href=url;link.download="GoldenDB-基线结构校验报告.json";document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function resetIncrementalPlacement() {
  incrementalPlacementInput=incrementalPlacementReport=null;
  GoldenDBIncrementalDeliveryView.clear();
  $("incrementalPlacementPanel").hidden=true;
  $("runIncrementalPlacementBtn").disabled=$("downloadIncrementalPlacementBtn").disabled=true;
  $("incrementalPlacementStatus").textContent="";
  $("incrementalPlacementResult").replaceChildren();
}

function runIncrementalPlacement() {
  if(!incrementalPlacementInput)return;
  const report=GoldenDBIncrementalPlacement.solve(incrementalPlacementInput);
  incrementalPlacementReport=report;
  GoldenDBIncrementalDeliveryView.setTrial(report);
  const panel=$("incrementalPlacementResult");
  panel.replaceChildren();
  $("incrementalPlacementStatus").textContent=report.label+"。"+report.detail;
  const line=(text,parent=panel,tag="p")=>{
    const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
  };
  line(`待试排 ${report.pending} 个，生成落位 ${report.assignments.length} 个。生产状态待核验。`);
  for(const note of report.notes)line(note);
  const shown=report.assignments.length?report.assignments.slice(0,16).map(a=>a.instanceId+" → "+a.hostId+"（"+a.siteId+" / "+a.poolId+"）"):
    report.diagnostics.filter(r=>r.message||r.eligibleHosts===0).slice(0,12).map(r=>r.message||
      r.instanceId+" · "+r.reasons.map(v=>v.message+" "+v.hostCount+" 台").join("，"));
  if(shown.length){
    const list=document.createElement("ul");panel.append(list);
    for(const row of shown)line(row,list,"li");
  }
  line("下载可查看完整落位或主机筛查记录。");
  $("downloadIncrementalPlacementBtn").disabled=false;
}

function downloadIncrementalPlacement() {
  if(!incrementalPlacementReport)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(incrementalPlacementReport,null,2)],{type:"application/json"}));
  const link=document.createElement("a");
  link.href=url;link.download="不可采购草稿-GoldenDB-新增租户增量试排.json";link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function getGtmPlanningModule(data) { return data.reverse ? "reverse" : "business"; }

function takeGtmPlanningSnapshot(data) {
  return {schemaVersion:1,module:getGtmPlanningModule(data),source:"当前工具规划快照，未经现网核验",environment:data.environment,mode:data.mode,
    kind:data.gtmBinding.kind,groupCount:data.gtmBinding.groupCount,gtmNodes:data.gtmNodes,
    tenants:data.tenantPlans.map(t=>({tenantId:getTenantKey(t),name:t.name,
      binding:!t.isDistributed||data.gtmBinding.kind==="none"?"不在GTM主路径":data.gtmBinding.kind==="dedicated"?`专属:${getTenantKey(t)}`:"共享:GTM-SYS",
      replicas:t.isDistributed&&data.gtmBinding.kind!=="none"?data.gtmReplicasPerGroup:0,pool:getTenantResourcePoolKey(t)})),
    placements:getPlanServers(data).flatMap(h=>h.roles.filter(isGtmRole).map(role=>({role,serverId:h.id,az:h.az,pool:h.tenantPool})))};
}

function getGtmExpansionAudit(data) {
  const context=gtmPlanningContexts[getGtmPlanningModule(data)];
  if (context.intent==="new") return {enabled:false,blocking:false,status:"新建重算",rows:[],text:"当前按新建方案重新规划，不表示保留现网绑定或落位。"};
  const baseline=context.baseline;
  const limit="仅比较工具快照，未核验现网配置，也未锁定已有组件物理落位；不能作为可直接实施的现网增量扩容方案。";
  if (!baseline || baseline.module!==getGtmPlanningModule(data)) return {enabled:true,blocking:true,status:"未评估",rows:[],text:`扩容对比未评估：缺少本模块有效规划基线。请先保存原方案的工具快照再比较；${limit}`};
  const current=takeGtmPlanningSnapshot(data),old=new Map(baseline.tenants.map(t=>[t.tenantId,t])),now=new Map(current.tenants.map(t=>[t.tenantId,t]));
  const rows=[...new Set([...old.keys(),...now.keys()])].map(id=>{
    const before=old.get(id),after=now.get(id),fields=before&&after?[...["binding","replicas","pool"].filter(k=>before[k]!==after[k])]:[];
    return {tenantId:id,name:after?.name||before?.name,beforeBinding:before?.binding??"无（新增）",afterBinding:after?.binding??"无（移除）",
      beforeReplicas:before?.replicas??0,afterReplicas:after?.replicas??0,beforePool:before?.pool??"无",afterPool:after?.pool??"无",
      status:!before?"新增":!after?"移除":fields.length?"既有配置变化":"绑定/资源池未变",changed:!!before&&(!after||fields.length>0),fields};
  });
  const currentPlacements=new Map(current.placements.map(p=>[p.role,p]));
  const moves=baseline.placements.filter(p=>{const after=currentPlacements.get(p.role);return after&&(after.serverId!==p.serverId||after.az!==p.az||after.pool!==p.pool);});
  const changed=rows.filter(r=>r.changed).length,added=rows.filter(r=>r.status==="新增").length,removed=rows.filter(r=>r.status==="移除").length;
  const topology=baseline.mode!==current.mode||baseline.environment!==current.environment?"环境或拓扑发生变化。":"";
  return {enabled:true,blocking:true,status:changed?"检测到既有配置变化":"仅供扩容诊断",rows,changed,added,removed,movedRoles:moves.length,
    baselineSource:baseline.source,text:`扩容对比（诊断）：已有配置变化/移除 ${changed} 个租户，新增 ${added}，移除 ${removed}；GTM Group ${baseline.groupCount}→${current.groupCount}，实例 ${baseline.gtmNodes}→${current.gtmNodes}；相同GTM角色的工具Server编号/中心/池落位差异 ${moves.length} 个（编号不是现网主机证明）。${topology}${limit}`};
}

function getGtmExpansionLines(data) {
  const audit=getGtmExpansionAudit(data);
  return audit.enabled?[audit.text,...audit.rows.map(r=>`${r.name} [${r.tenantId}] ${r.status}：${r.beforeBinding}→${r.afterBinding}；副本 ${r.beforeReplicas}→${r.afterReplicas}；资源池 ${r.beforePool}→${r.afterPool}`)]:["规划用途：新建／重新规划，按全体租户重算；不表示保留现网绑定或物理落位。"];
}

function renderGtmExpansionAudit(data) {
  const audit=getGtmExpansionAudit(data);
  return audit.enabled?`<div class="gtm-expansion-summary"><h4>GTM扩容对比（诊断）</h4>${getGtmExpansionLines(data).map(line=>`<div class="cn-placement-error">${escapeAttr(line)}</div>`).join("")}</div>`:"";
}

function syncGtmComparisonControls() {
  const module=$("designModule").value,context=gtmPlanningContexts[module];
  $("planningPurpose").value=context.intent;
  $("gtmBaselineStatus").textContent=context.baseline?`已有本模块工具基线：${context.baseline.tenants.length}租户 / ${context.baseline.groupCount} GTM Group；未经现网核验。`:"尚未保存本模块工具基线。";
  const valid=latestDesignData&&getGtmPlanningModule(latestDesignData)===module;
  $("captureGtmBaselineBtn").disabled=!valid||(context.intent!=="new"&&!!context.baseline);$("exportGtmComparisonBtn").disabled=!valid;$("clearGtmBaselineBtn").disabled=!context.baseline;
  $("captureGtmBaselineBtn").textContent=context.baseline?(context.intent!=="new"?"扩容对比中基线已锁定":"用当前方案替换工具基线"):"保存当前方案为工具基线";
}

function captureGtmComparisonBaseline() {
  const data=getCurrentPlanForAction();if(!data)return;
  const context=gtmPlanningContexts[getGtmPlanningModule(data)];
  if(context.intent!=="new"&&context.baseline)return;
  const snapshot=takeGtmPlanningSnapshot(data);snapshot.capturedAt=new Date().toISOString();
  gtmPlanningContexts[getGtmPlanningModule(data)].baseline=snapshot;render();
}

function exportGtmComparisonRecord() {
  const data=getCurrentPlanForAction();if(!data)return;
  const module=getGtmPlanningModule(data),context=gtmPlanningContexts[module];
  const record={schemaVersion:1,module,purpose:context.intent,source:"工具会话规划记录；仅存档，不是现网配置或可执行迁移方案",baseline:context.baseline,current:takeGtmPlanningSnapshot(data),audit:getGtmExpansionAudit(data)};
  const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:"application/json"})),link=document.createElement("a");
  link.href=url;link.download=`GoldenDB-GTM扩容对比-${module}.json`;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function getGtmBinding(shape, distributedTenants, mode) {
  if (shape !== "distributed" || distributedTenants === 0) {
    return {
      kind: "none",
      groupCount: 0,
      label: "集中式或单分片租户通常不配置专属 GTM",
      note: "CN 可直连单分片 DN，GTM 不在主路径"
    };
  }

  const effectiveMode = mode === "auto"
    ? (distributedTenants <= 1 ? "dedicated" : "shared")
    : mode;
  const groupCount = effectiveMode === "dedicated" ? distributedTenants : 1;

  return {
    kind: effectiveMode,
    groupCount,
    label: effectiveMode === "dedicated"
      ? `租户专属 GTM：${distributedTenants} 个租户绑定 ${groupCount} 个 GTM Group`
      : `系统级共享 GTM：${distributedTenants} 个租户共享 ${groupCount} 个 GTM Group`,
    note: effectiveMode === "dedicated"
      ? "适合强隔离、核心系统、独立变更窗口"
      : "适合多租户资源池，统一管控全局事务资源"
  };
}

function getRecommendedBusinessGtmReplicas(environment, mode) {
  return environment === "poc"
    ? (mode === "local1az" ? 1 : 2)
    : mode === "local1az"
      ? 3
      : mode === "local2az"
        ? 4
        : mode === "twoSiteThreeDc"
          ? 5
          : 5;
}

function getBusinessGtmNodes(shape, mode, binding, environment) {
  if (shape !== "distributed" || binding.kind === "none") return 0;
  return binding.groupCount * getRecommendedBusinessGtmReplicas(environment, mode);
}

// Evaluate demand for a chosen physical allocation. Never invent a benchmark.
function buildPeakDemand(spec,n,tps,qps,groups,tb){
  const instance=(key,label,c,m)=>{
    const cores=spec[key+"Cores"]==null?c:workloadField(spec,key+"Cores",label+" 核数",1,true,2000);
    const memoryGb=spec[key+"MemoryGb"]==null?m:workloadField(spec,key+"MemoryGb",label+" 内存",1);
    return {cores,memoryGb,label:cores+"C/"+memoryGb+"GB"};
  };
  const cn=instance("cn","CN",8,32),dn=instance("dn","DN",16,64);
  const cores=n*cn.cores;
  if(![tps,qps,cores].every(v=>Number.isFinite(v)&&v>0&&v<=Number.MAX_SAFE_INTEGER))
    throw new PlanningInputError("负载或核数超出有效范围，请核对峰值和增长系数。");
  const metrics={cores,tps:tps/cores,qps:qps/cores};
  cn.safeTps=null;
  cn.reason=peakRequirement(tps,qps,n,cn.cores);
  dn.tpsPerCore=dn.perShardTps=null;dn.perShardTb=tb/groups;
  dn.formula=dn.reason="单份 "+round(tb)+" TB ÷ "+groups+" 个 Group。仅按容量排布，DN 本地负载与热点待压测。";
  return {cn,dn,metrics};
}
function peakRequirement(tps,qps,n,cores){
  const fmt=x=>Number.isInteger(x)?String(x):String(Number(x.toPrecision(6)));
  return "每生产 AZ "+n+" 个 CN × "+cores+" 核，目标 "+fmt(tps)+" TPS、"+fmt(qps)+" QPS。均衡分担时每核最低需求约 "+
    fmt(tps/(n*cores))+" TPS、"+fmt(qps/(n*cores))+" QPS · 待压测";
}
function buildBusinessTenantPlans(data) {
  ensureTenantIdentities(data.specs);
  const hasSingle = data.specs.some(spec=>spec.workloadMode!=="split");
  const loadKeys = data.dualSizing ? hasSingle ? ["cnCoreSafeQps","dnSafeQps"] : [] : ["sqlPerTxn"];
  [...(data.demandOnly?[]:[...loadKeys,"cnSingleNodeTps","safeShardTps"]), "growthPower", "transactionGrowthPower", "maxShardTb"].forEach((key) => {
    const error = numericInputError(data[key], key, { min: Number.MIN_VALUE });
    if (error) throw new PlanningInputError(error);
  });
  const plans = data.specs.map((spec, index) => {
    const tenantNo = index + 1;
    const deploymentStrategy = getTenantDeploymentStrategy(spec, index);
    const isDistributed = data.shape === "distributed" && spec.type === "distributed";
    const qps = Math.max(1, Number(spec.qps) || 1);
    const plannedData = spec.businessDataBasis === "planned";
    const onlinePlanned = spec.businessOnlineLoadBasis === "planned";
    const batchPlanned = spec.workloadMode === "split" && spec.businessBatchLoadBasis === "planned";
    const source = String(spec.businessDemandSource ?? "").trim();
    const tableDataTb = plannedData ? null : Math.max(0.1,Number(spec.dataTb)||0.1);
    const indexRatio = plannedData ? null : Number(spec.dnIndexPercent || 0) / 100;
    const logDataTb = plannedData ? null : Number(spec.dnTenantLogTb || 0);
    const backupDataTb=workloadNumber(spec.dnExternalBackupTb==null||spec.dnExternalBackupTb===""?0:spec.dnExternalBackupTb,"独立备份池净容量 TB",0);
    const dataTb = plannedData ? Number(spec.businessPlannedDataTb) : tableDataTb * (1 + indexRatio) + logDataTb;
    const capacityInputs={tableDataTb,indexRatio,logDataTb,backupDataTb};
    const configuredMinShards = Math.max(1, Math.floor(Number(spec.minShards) || 1));
    const capacityProjection = !plannedData&&spec.businessCapacityProjection!=null
      ? GoldenDBBusinessIntakeMapping.capacityProjection(spec.businessCapacityProjection,0,1) : null;
    const futureDataTb = plannedData ? dataTb : dataTb * (capacityProjection?.power??data.growthPower);
    const dataKey = plannedData ? "businessPlannedDataTb" : "dataTb";
    if (!(futureDataTb > 0 && futureDataTb <= Number.MAX_SAFE_INTEGER)) {
      throw new PlanningInputError("规划数据容量超出数值范围，请核对数据量、增长与年限。",[tenantFieldTarget(spec,dataKey)]);
    }
    const onlineGrowth = onlinePlanned ? 1 : data.transactionGrowthPower;
    const businessTxnTps = data.dualSizing?Number(spec.transactionTps):qps/data.sqlPerTxn;
    const singleDual = data.dualSizing && spec.workloadMode !== "split";
    const plannedQps = singleDual ? qps * onlineGrowth : null;
    const plannedDnQps = singleDual && !data.demandOnly ? Number(spec.dnLocalQps) * onlineGrowth : null;
    const plannedDnTxnTps = singleDual && !data.demandOnly ? Number(spec.dnLocalTxnTps) * onlineGrowth : null;
    const plannedTxnTps = businessTxnTps * onlineGrowth;
    const cnCountByTps=data.demandOnly?null:Math.ceil(plannedTxnTps/data.cnSingleNodeTps);
    const cnCountByQps = singleDual && !data.demandOnly ? Math.ceil(plannedQps / (data.cnCoreSafeQps * data.cpuCores)) : null;
    const cnRaw = Math.max(cnCountByTps,cnCountByQps??0);
    const recommendedCnPerAz = maybeEven(Math.max(2, cnRaw), data.forceEven);
    const cnPerAz = spec.cnPerAzManual && spec.workloadMode !== "split"
      ? Math.max(1, Math.floor(Number(spec.cnPerAz) || 1))
      : recommendedCnPerAz;
    const shardByCapacity = GoldenDBShardCandidateReview.capacityLowerBound(futureDataTb,data.maxShardTb);
    const dnCountByTps=data.demandOnly?null:Math.ceil((plannedDnTxnTps??plannedTxnTps)/data.safeShardTps);
    const dnCountByQps = singleDual && !data.demandOnly ? Math.ceil(plannedDnQps / data.dnSafeQps) : null;
    const shardByTps=data.demandOnly?null:Math.max(dnCountByTps,dnCountByQps??0);
    const recommendedShardCount = isDistributed
      ? maybeEven(Math.max(2, shardByCapacity, shardByTps), data.forceEvenShards)
      : 1;
    const shardCount = isDistributed && spec.minShardsManual
      ? configuredMinShards
      : recommendedShardCount;
    const minShards = recommendedShardCount;
    const recommendedReplicas = getReplicaCount(data.mode, isDistributed ? "distributed" : "centralized", data.environment);
    const requestedReplicas = spec.followReplicaRecommendation ? recommendedReplicas : Number(spec.replicaCount);
    const replicasPerShard = requestedReplicas;
    const dnInstances = shardCount * replicasPerShard;
    const cnByAz = getCnCountsBySite(cnPerAz,data.siteCapacityFactors);
    const totalTenantCn = cnByAz.reduce((sum, count) => sum + count, 0);
    const demand=data.demandOnly?buildPeakDemand(spec,cnPerAz,plannedTxnTps,plannedQps,shardCount,futureDataTb):null;
    const cnSpec = demand?.cn ?? recommendCnNodeSpec({
      tenantTxnTps: plannedTxnTps,tenantQps:plannedQps,coreSafeQps:data.cnCoreSafeQps,
      cnPerAz,
      singleCoreTps: data.singleCoreTps,
      maxCores: data.cpuCores,
      cpuLimit: data.cpuLimit
    });
    const dnSpec = demand?.dn ?? recommendDnNodeSpec({
      tenantTxnTps: plannedDnTxnTps??plannedTxnTps,
      tenantQps: spec.dnLoadMode === "local" ? null : plannedDnQps,
      referenceQps: data.dnSafeQps,
      futureDataTb,
      shardCount,
      safeShardTps: data.safeShardTps,
      maxShardTb: data.maxShardTb,
      referenceCores: data.dnReferenceCores,
      referenceMemoryGb: data.dnReferenceMemoryGb,
      referenceTps: data.dnReferenceTps
    });

    const plan = {
      tenantNo,
      tenantId: spec.tenantId,
      name: normalizeTenantName(spec.name, tenantNo),
      primaryStrategy: spec.primaryStrategy || "balanced",
      deploymentStrategy,
      deploymentStrategyLabel: tenantDeploymentStrategyLabels[deploymentStrategy],
      isDistributed,
      type: isDistributed ? "分布式租户" : "集中式/单分片租户",
      qps,
      dataTb,capacityInputs,containerReferenceGroups:GoldenDBShardCandidateReview.capacityLowerBound(futureDataTb,0.5),
      futureDataTb,
      ...(capacityProjection ? {capacityProjection,dataHorizonYears:capacityProjection.years} : {}),
      ...(plannedData ? {storageDataBasis:"planned",dataHorizonYears:String(spec.businessPlannedDataYears ?? "").trim() === ""
        ? null : Number(spec.businessPlannedDataYears)} : {}),
      ...(onlinePlanned ? {onlineLoadBasis:"planned"} : {}),
      ...(batchPlanned ? {batchLoadBasis:"planned"} : {}),
      ...(source ? {businessDemandSource:source} : {}),
      // Keep the project reference for frozen exports without copying the intake record.
      ...(spec.businessIntakeOrigin?.project?.id!=null||spec.businessIntakeOrigin?.handoffRevision!=null
        ? {businessIntakeOrigin:{
            project:spec.businessIntakeOrigin.project?.id==null?null:{id:spec.businessIntakeOrigin.project.id},
            handoffRevision:spec.businessIntakeOrigin.handoffRevision??null
          }} : {}),
      ...(Object.prototype.hasOwnProperty.call(spec,"businessDemandSources")?{businessDemandSources:JSON.parse(JSON.stringify(spec.businessDemandSources))}:{}),
      minShards,
      businessTxnTps,
      plannedTxnTps,
      dnHotspotFactor: spec.dnLoadMode==='local' ? 1 : workloadNumber(spec.dnHotspotFactor ?? 1, "DN 热点压力倍数", 1),
      dnDataSkewFactor: workloadNumber(spec.dnDataSkewFactor ?? 1, "DN 数据倾斜倍数", 1),
      cnRaw,
      recommendedCnPerAz,
      cnPerAz,
      cnByAz,
      cnManual: Boolean(spec.cnPerAzManual),
      cnBelowMinimum: cnPerAz < 2 || cnSpec.safeTps * cnPerAz < plannedTxnTps || (data.dualSizing&&cnSpec.cores*data.cnCoreSafeQps*cnPerAz<plannedQps),
      ...(singleDual?{cnCountByTps,cnCountByQps,dnCountByTps,dnCountByQps,cnTargetQps:plannedQps,cnSafeQpsPerNode:cnSpec.cores*data.cnCoreSafeQps,plannedDnQps,plannedDnTxnTps}:{}),
      cnSafeTpsPerNode: cnSpec.safeTps,
      cnSafeTpsPerAz: cnSpec.safeTps * cnPerAz,
      cnTargetTps: plannedTxnTps,
      totalCn: totalTenantCn,
      cnCores: cnSpec.cores,
      cnMemoryGb: cnSpec.memoryGb,
      cnSpecLabel: cnSpec.label,
      cnSpecReason: cnSpec.reason,
      cnCpuDemand: totalTenantCn * cnSpec.cores,
      cnMemoryDemand: totalTenantCn * cnSpec.memoryGb,
      shardByCapacity,
      shardByTps,
      recommendedShardCount,
      shardCount,
      shardManual: Boolean(spec.minShardsManual),
      shardBelowMinimum: isDistributed && shardCount < Math.max(shardByCapacity,shardByTps),
      requestedReplicas,
      recommendedReplicas,
      followReplicaRecommendation: spec.followReplicaRecommendation === true,
      ...(spec.followReplicaRecommendation ? { manualReplicaDraft:spec.replicaCount ?? null } : {}),
      replicasPerShard,
      dnInstances,
      dnCores: dnSpec.cores,
      dnMemoryGb: dnSpec.memoryGb,
      dnSpecLabel: dnSpec.label,
      dnSpecReason: dnSpec.reason,
      dnTpsPerCore: dnSpec.tpsPerCore,
      dnPerShardTps: dnSpec.perShardTps,
      dnPerShardTb: dnSpec.perShardTb,
      dnSpecFormula: dnSpec.formula,
      dnCpuDemand: dnInstances * dnSpec.cores,
      dnMemoryDemand: dnInstances * dnSpec.memoryGb,
      masterCount: shardCount,
      slaveCount: shardCount * Math.max(0, replicasPerShard - 1),
      gtmLabel: "待绑定",
      gtmGroupText: "待绑定"
    };
    if(demand)Object.assign(plan,{peakDemand:demand.metrics,cnSafeTpsPerAz:null,cnSafeQpsPerNode:null,
      cnBelowMinimum:cnPerAz<2,workloadIssues:["单核需求为均衡分担下限，CN 和 DN 能力待压测。"]});
    const finalPlan = !demand && hasWorkloadSettings(spec) ? applyWorkloadSettings(plan, spec, data) : plan;
    finalPlan.shapeAdvice = GoldenDBVersionCapabilities.adviseV6Shape({dataTb:futureDataTb,
      tps:data.dualSizing?finalPlan.cnTargetTps:null,
      qps:data.dualSizing?finalPlan.cnTargetQps:spec.workloadMode!=="split"?qps*onlineGrowth:null});
    if(singleDual&&!demand){
      const cn=finalPlan.cnWorkloads?.[0]?.cores??finalPlan.cnCores;
      finalPlan.cnSafeQpsPerNode=cn*data.cnCoreSafeQps;
      finalPlan.cnBelowMinimum ||= finalPlan.cnSafeQpsPerNode*finalPlan.cnPerAz<plannedQps;
    }
    const groupDataKey = plannedData ? "businessPlannedDnGroupDataInput" : "dnGroupDataInput";
    const groupData = withInputTargets([tenantFieldTarget(spec,groupDataKey)],()=>parseDnGroupData(spec[groupDataKey], finalPlan));
    if(!groupData&&finalPlan.dnDataSkewFactor>1){
      finalPlan.dnPerShardTb=getDnGroupDataTb(finalPlan,1);
      finalPlan.shardBelowMinimum ||= !GoldenDBShardCandidateReview.capacityFits(finalPlan.dnPerShardTb,data.maxShardTb);
      finalPlan.dnSpecFormula+=` 倾斜候选 G1 每副本 ${round(finalPlan.dnPerShardTb)}TB；其余 Group 分摊剩余容量。生产须替换为实测逐组容量。`;
    }
    if (groupData) {
      finalPlan.dnGroupDataTb = groupData;
      finalPlan.dnPerShardTb = Math.max(...groupData);
      finalPlan.shardBelowMinimum ||= !GoldenDBShardCandidateReview.capacityFits(finalPlan.dnPerShardTb,data.maxShardTb);
      finalPlan.dnSpecFormula += ` 逐Group容量覆盖平均容量：${groupData.map((value,i)=>`G${i+1}=${round(value)}TB`).join("、")}，最大 ${round(finalPlan.dnPerShardTb)}TB。`;
    }
    if(spec.dnLoadMode==='local'&&data.localTemplateOnly===true)return finalPlan;
    if(spec.dnLoadMode==='local') {
      withInputTargets([tenantFieldTarget(spec,'dnLocalWorkloadInput')],()=>{
        if(!spec.minShardsManual&&isDistributed)throw new PlanningInputError('DN本地模型须固定当前候选Group数；修改分片后必须重做映射。',[tenantFieldTarget(spec,'dnLocalWorkloadInput'),tenantFieldTarget(spec,'minShards')]);
        if(!globalThis.GoldenDBDnLocalWorkload)throw new PlanningInputError('本地工作量模块未加载，请重新打开完整工具后再试。');
        const result=GoldenDBDnLocalWorkload.parse(spec.dnLocalWorkloadInput,{groupCount:finalPlan.shardCount,businessDbTps:finalPlan.plannedTxnTps});
        if(result.status==='invalid')throw new PlanningInputError(result.issues.filter(i=>i.severity==='error').map(i=>i.path+'：'+i.message).join('；'),result.issues.some(i=>['local-group-binding','local-candidate'].includes(i.code))?[tenantFieldTarget(spec,'dnLocalWorkloadInput'),tenantFieldTarget(spec,'minShards')]:[tenantFieldTarget(spec,'dnLocalWorkloadInput')]);
        finalPlan.dnLocalWorkload=result;
        if(spec.workloadMode==='split'){finalPlan.dnLocalWorkload.demandScope='当前工具DN参考事务目标；联机与跑批重叠及完整峰值覆盖未核验';}
        finalPlan.dnLegacyReference={shardByTps:finalPlan.shardByTps,recommendedShardCount:finalPlan.recommendedShardCount,cores:finalPlan.dnCores,memoryGb:finalPlan.dnMemoryGb};
        finalPlan.minShards=null;finalPlan.shardByTps=null;finalPlan.recommendedShardCount=null;finalPlan.dnPerShardTps=null;finalPlan.dnTpsPerCore=null;
        finalPlan.shardBelowMinimum=finalPlan.shardCount<finalPlan.shardByCapacity||!GoldenDBShardCandidateReview.capacityFits(finalPlan.dnPerShardTb,data.maxShardTb);
        finalPlan.dnSpecLabel+='（资源暂定）';finalPlan.dnSpecFormula=GoldenDBDnLocalWorkload.summary(result);
        finalPlan.dnSpecReason='DN规格/台数只保留旧初算或手动资源配额，尚未按本地工作量求解；不得作为当前业务性能建议。分片增多须重映射，不保证解除单键热点。';
      });
    } else {
      const groupTps = withInputTargets([tenantFieldTarget(spec,'dnGroupTpsInput')],()=>parseDnGroupTps(spec.dnGroupTpsInput, {...finalPlan,plannedTxnTps:finalPlan.plannedDnTxnTps??finalPlan.plannedTxnTps}));
      if (groupTps) finalPlan.dnGroupTps = groupTps;
    }
    return finalPlan;
  });
  assertPlanningScale(plans.reduce((sum, tenant) => sum + tenant.totalCn + tenant.dnInstances, 0), "instances");
  return plans;
}

function readReverseDataTime(spec) {
  const basis=spec.dataTimeBasis ?? "planned";
  if(!["planned","current"].includes(basis)) throw new PlanningInputError("反推数据时点口径无效");
  if(basis==="planned") {
    const dataTb=workloadField(spec, 'plannedDataTb',"反推单份规划数据TB",0);
    const raw=spec.plannedDataYears;
    const years=raw==null||String(raw).trim()===""?null:workloadNumber(raw,"规划量覆盖年限",0,true,100);
    return {storageDataBasis:basis,dataTb,futureDataTb:dataTb,dataHorizonYears:years,dataGrowthFactor:null};
  }
  const dataTb=workloadNumber(spec.currentDataTb ?? 1,"反推单份当前数据TB",0);
  const growth=workloadNumber(spec.dataGrowthFactor ?? 1,"数据年增长倍数",1);
  const years=workloadNumber(spec.dataYears ?? 3,"数据规划年限",0,true,100);
  const power=Math.pow(growth,years),futureDataTb=dataTb*power;
  if(!Number.isFinite(power)||!Number.isFinite(futureDataTb)||futureDataTb>Number.MAX_SAFE_INTEGER) throw new PlanningInputError("数据增长后容量超出本工具数值范围");
  return {storageDataBasis:basis,dataTb,futureDataTb,dataHorizonYears:years,dataGrowthFactor:growth};
}

function buildReverseTenantPlans(data) {
  ensureTenantIdentities(data.specs);
  const plans = data.specs.map((spec, index) => {
    const tenantNo = index + 1;
    const deploymentStrategy = getTenantDeploymentStrategy(spec, index);
    const isDistributed = getReverseTenantType(spec,data.productMode) !== "centralized";
    const recommendedReplicas = getReplicaCount(data.mode, isDistributed ? "distributed" : "centralized", data.environment);
    const requestedReplicas = spec.followReplicaRecommendation ? recommendedReplicas : Number(spec.replicaCount);
    const replicasPerShard = requestedReplicas;
    const shardCount = isDistributed
      ? Math.max(1, Math.floor(Number(spec.shardCount) || 1))
      : 1;
    const cnPerAz = Math.max(1, Math.floor(Number(spec.cnPerAz) || 1));
    const dnInstances = shardCount * replicasPerShard;
    const cnCores = Math.max(1, Number(spec.cnCores) || 8);
    const cnMemoryGb = Math.max(1, Number(spec.cnMemoryGb) || 16);
    const dnCores = Math.max(1, Number(spec.dnCores) || 16);
    const dnMemoryGb = Math.max(1, Number(spec.dnMemoryGb) || 64);
    const cnByAz=getCnCountsBySite(cnPerAz,data.siteCapacityFactors??Array(data.azCount).fill(1));
    const totalTenantCn = cnByAz.reduce((sum,count)=>sum+count,0);
    const demandMode = spec.storageDemandMode ?? "unknown";
    if (!["unknown", "explicit"].includes(demandMode)) throw new PlanningInputError("反推数据需求口径无效");
    const storageDemandKnown = demandMode === "explicit";
    const time=storageDemandKnown?readReverseDataTime(spec):{dataTb:0,futureDataTb:0,dataHorizonYears:null};
    if (!Number.isFinite(time.futureDataTb * replicasPerShard)) throw new PlanningInputError("反推数据副本容量超出数值范围");
    const dnGroupDataTb = storageDemandKnown
      ? parseDnGroupData(time.storageDataBasis==="current"?spec.currentDnGroupDataInput:spec.dnGroupDataInput, {...time,shardCount,storageDemandKnown}) : null;

    return {
      tenantNo,
      tenantId: spec.tenantId,
      name: normalizeTenantName(spec.name, tenantNo),
      primaryStrategy: spec.primaryStrategy || "balanced",
      deploymentStrategy,
      deploymentStrategyLabel: tenantDeploymentStrategyLabels[deploymentStrategy],
      isDistributed,
      type: isDistributed ? "分布式租户" : "集中式/单分片租户",
      qps: 0,
      cnByAz,
      ...time,
      storageDemandKnown,
      dnGroupDataTb,
      requestedReplicas,
      recommendedReplicas,
      followReplicaRecommendation: spec.followReplicaRecommendation === true,
      ...(spec.followReplicaRecommendation ? { manualReplicaDraft:spec.replicaCount ?? null } : {}),
      cnPerAz,
      totalCn: totalTenantCn,
      cnCores,
      cnMemoryGb,
      cnCpuDemand: totalTenantCn * cnCores,
      cnMemoryDemand: totalTenantCn * cnMemoryGb,
      shardCount,
      replicasPerShard,
      dnInstances,
      dnCores,
      dnMemoryGb,
      dnCpuDemand: dnInstances * dnCores,
      dnMemoryDemand: dnInstances * dnMemoryGb,
      masterCount: shardCount,
      slaveCount: shardCount * Math.max(0, replicasPerShard - 1),
      gtmLabel: "待绑定",
      gtmGroupText: "待绑定"
    };
  });
  if (!Number.isFinite(plans.reduce((sum, tenant) => sum + tenant.futureDataTb * tenant.replicasPerShard, 0))) {
    throw new PlanningInputError("反推租户副本数据合计超出数值范围");
  }
  assertPlanningScale(plans.reduce((sum, tenant) => sum + tenant.totalCn + tenant.dnInstances, 0), "instances");
  return plans;
}

function getCnFittingCores(spec, reserveRatio, requestedCores) {
  const limit = Math.floor(Math.min(requestedCores, spec.cores * (1 - reserveRatio), spec.memoryGb * (1 - reserveRatio) / cnMemoryPerCoreGb));
  if (limit < 1) throw new PlanningInputError("CN 服务器扣除预留后不足 1 物理核或 4GB 内存，无法放入自动 CN 实例；请调整机型或预留。");
  return [...instanceCoreTiers].reverse().find((cores) => cores <= limit) || limit;
}

function hasWorkloadSettings(spec) {
  return spec.workloadMode === "split" || spec.cnSizingMode === "manual" || spec.dnSizingMode === "manual" || (spec.cnFailurePolicy != null && spec.cnFailurePolicy !== "audit");
}

function workloadNumber(value, label, min = 0, integer = false, max = Number.MAX_SAFE_INTEGER) {
  const error = numericInputError(value, label, { min, max, integer });
  if (error) throw new PlanningInputError(error);
  return Number(value);
}

function readBatchWindowParameters(spec, windowKey = "batchWindow") {
  const efficiency = workloadField(spec, 'batchEfficiency', "跑批并行效率", Number.MIN_VALUE, false, 1);
  const lost = workloadField(spec, 'batchLostCn', "跑批不可用CN数", 0, true, 2000);
  const pauseSeconds = workloadField(spec, 'batchPauseMinutes', "跑批停顿分钟", 0) * 60;
  const retryRatio = workloadField(spec, 'batchRetryRatio', "跑批额外重试工作量比例", 0);
  const windowSeconds = workloadField(spec, windowKey, "跑批总窗口小时", Number.MIN_VALUE) * 3600;
  if (![pauseSeconds,windowSeconds].every(Number.isFinite)) throw new PlanningInputError("跑批窗口计算超出有效数值范围");
  return {efficiency,lost,pauseSeconds,retryRatio,windowSeconds};
}

function getDualBatchBasis(spec) {
  const basis = spec.batchDualBasis ?? (["work","sqlWindow"].includes(spec.batchRateMode) ? "volume" : "peak");
  if (!["peak","volume"].includes(basis)) throw new PlanningInputError("跑批双维口径无效", [tenantFieldTarget(spec,"batchDualBasis")]);
  return basis;
}

function batchWindowEstimate(work, perNode, remaining, pauseSeconds, workQps, perNodeQps) {
  if (remaining <= 0) return null;
  const duration = work / (remaining * perNode);
  const sqlDuration = workQps == null ? 0 : workQps / (remaining * perNodeQps);
  return Math.max(duration, sqlDuration) + pauseSeconds;
}

function assessBatchWindow(batch, spec, dualTotals) {
  const {efficiency,lost,pauseSeconds,retryRatio,windowSeconds} = readBatchWindowParameters(spec, dualTotals ? "batchDualWindow" : "batchWindow");
  const work = (dualTotals?.transactions ?? batch.target * windowSeconds) * (1 + retryRatio);
  const workQps = dualTotals ? dualTotals.sql * (1 + retryRatio) : null;
  const perNodeQps = dualTotals ? batch.safeQpsPerNode * efficiency : null;
  if (![work, pauseSeconds, windowSeconds].every(Number.isFinite)) throw new PlanningInputError("跑批窗口计算超出有效数值范围");
  const perNode = batch.cores * batch.k * batch.water * efficiency;
  const remaining = Math.max(0, batch.count - lost);
  const availableSeconds = Math.max(0, windowSeconds - pauseSeconds);
  const throughput = remaining * perNode;
  const seconds = batchWindowEstimate(work, perNode, remaining, pauseSeconds, workQps, perNodeQps);
  const requiredCount = availableSeconds > 0
    ? Math.max(Math.ceil(work / availableSeconds / perNode), workQps == null ? 0 : Math.ceil(workQps / availableSeconds / perNodeQps)) + lost
    : null;
  if (!(perNode > 0) || (dualTotals && (!Number.isFinite(workQps) || !(perNodeQps > 0))) || !Number.isFinite(throughput) || (seconds !== null && !Number.isFinite(seconds))
    || (requiredCount !== null && !Number.isSafeInteger(requiredCount))) throw new PlanningInputError("跑批窗口估算超出有效数值范围，请复核效率、窗口和工作量");
  const withinWindow = seconds !== null && withinResourceBudget(seconds,windowSeconds);
  const sizingNote = batch.windowSizing ? `推荐已纳入窗口反算，预留 ${batch.sizingReserve} CN；手动数量仍保留` : "不自动改变规划数量";
  return {efficiency, lost, pauseSeconds, retryRatio, windowSeconds, work, throughput, seconds, requiredCount, withinWindow,
    ...(dualTotals ? {workQps, perNodeQps, nominalTransactions:dualTotals.transactions, nominalSql:dualTotals.sql} : {}),
    reason:`跑批窗口校验（每生产AZ，当前规格固定）：${batch.count} CN，整个窗口持续不可用 ${lost} CN；并行效率 ${efficiency}，额外重试工作量 ${round(retryRatio * 100)}%，停顿 ${round(pauseSeconds / 60)} 分钟。剩余吞吐 ${round(throughput)} ${batch.unit}，估计完成 ${seconds === null ? "无法完成（无剩余吞吐）" : `${round(seconds / 3600)}小时`} / 窗口 ${round(windowSeconds / 3600)}小时；按此假设所需CN ${requiredCount === null ? "无法估计（无可用窗口）" : requiredCount} 个，${sizingNote}。${withinWindow ? "仅此窗口算式满足" : "窗口不足"}。${dualTotals ? ` 按 ${round(work)} 次事务及 ${round(workQps)} 次 SQL 分别求时长，取较长值，停顿只计一次。` : ""}线性工程估算需复测，效率不得重复计入同类折减，任务依赖及共享DN/GTM另需验证。`};
}

function applyWorkloadSettings(plan, spec, data) {
  const split = spec.workloadMode === "split";
  const capacityIssues=capacityInputStateIssues(spec);if(capacityIssues.length)throw capacityIssues[0];
  const failurePolicy = spec.cnFailurePolicy ?? "audit";
  if (!["audit", "required", "normal"].includes(failurePolicy)) throw new PlanningInputError("CN故障规划策略无效");
  const issues = [];
  const splitDual = split && data.dualSizing;
  // Sum the per-workload lower bounds before HA reserve, rounding policy and manual count overrides.
  let cnRaw=0;
  const makeCn = (key, target, unit, k, water, growth, manual, cores, memory, count, dual) => {
    const label = key === "batch" ? "跑批" : split ? "在线" : "业务";
    const basis = split ? (spec[`${key}BenchmarkMode`] ?? "perCore") : "perCore";
    if (!["perCore", "instance"].includes(basis)) throw new PlanningInputError(`${label}标定输入方式无效`);
    let benchmarkCores, benchmarkMemory, benchmarkRate;
    if (basis === "instance") {
      benchmarkCores = workloadField(spec, `${key}BenchmarkCores`, `${label}标定实例物理核`, 1, true, 2000);
      benchmarkMemory = workloadField(spec, `${key}BenchmarkMemoryGb`, `${label}标定实例内存GB`, 1);
      benchmarkRate = workloadField(spec, `${key}BenchmarkRate`, `${label}标定实例吞吐`, Number.MIN_VALUE);
      k = benchmarkRate / benchmarkCores;
    }
    k = withInputTargets(split?[tenantFieldTarget(spec,`${key}CoreTps`)]:[{id:'singleCoreTps'}],()=>workloadNumber(k, `${label}单核吞吐标定`, Number.MIN_VALUE));
    const calibrationMode = split ? (spec[`${key}CalibrationMode`] ?? "raw") : data.cnCalibrationWaterMode;
    if (!["raw", "safe"].includes(calibrationMode)) throw new PlanningInputError(`${label}标定口径无效`);
    water = calibrationMode === "safe" ? 1 : withInputTargets(split?[tenantFieldTarget(spec,`${key}CpuLimit`)]:[{id:'cpuLimit'}],()=>workloadNumber(water, `${label}CPU水位`, 0.01, false, 1));
    target = splitDual ? workloadNumber(target * growth, `${label}目标期 TPS`, Number.MIN_VALUE) : target * growth;
    const planningCores = manual ? workloadField(spec,key==='batch'?'batchCores':'cnCores',`${label}CN物理核`,1,true,2000) : data.cpuCores;
    let reserve = failurePolicy === "required" && data.environment === "production" ? 1 : 0;
    const targetQps = dual ? workloadNumber(dual.qps * growth, `${label}目标期 QPS`, Number.MIN_VALUE)
      : key === "online" && data.dualSizing ? plan.cnTargetQps : null;
    const qpsPerCore = splitDual ? workloadField(spec, basis === "instance" ? `${key}BenchmarkQps` : `${key}CoreQps`,
      `${label}SQL QPS 标定`, Number.MIN_VALUE) / (benchmarkCores ?? 1) * water : data.cnCoreSafeQps;
    let sizingTarget = target;
    let sizingTargetQps = targetQps;
    const windowSizing = Boolean(dual?.window) ||
      (key === "batch" && reserve > 0 && spec.batchWindowCheck === true && ["work","sqlWindow"].includes(spec.batchRateMode));
    if (windowSizing) {
      const a = readBatchWindowParameters(dual?.window ? spec
        : spec.batchRateMode === "sqlWindow" ? {...spec,batchWindow:spec.batchSqlWindow} : spec,
        dual?.window ? "batchDualWindow" : "batchWindow");
      const available = a.windowSeconds - a.pauseSeconds;
      if (!(available > 0)) throw new PlanningInputError("跑批停顿已用尽有效窗口。请缩短停顿或增加窗口。",
        [tenantFieldTarget(spec,"batchPauseMinutes"),tenantFieldTarget(spec,dual?.window ? "batchDualWindow" : spec.batchRateMode === "sqlWindow" ? "batchSqlWindow" : "batchWindow")]);
      const scale = a.windowSeconds * (1 + a.retryRatio) / available / a.efficiency;
      sizingTarget = dual?.window ? target * scale : target * a.windowSeconds * (1 + a.retryRatio) / available / a.efficiency;
      if (dual?.window) sizingTargetQps = workloadNumber(targetQps * scale, "跑批有效窗口 QPS", Number.MIN_VALUE);
      if (!Number.isFinite(sizingTarget) || !(sizingTarget > 0)) throw new PlanningInputError("N+1跑批窗口反算超出有效数值范围，请复核效率、重试及窗口。");
      reserve = Math.max(reserve,a.lost);
    }
    const countByTps=Math.ceil(sizingTarget/(k*water*planningCores));
    const countByQps = sizingTargetQps ? Math.ceil(sizingTargetQps / (qpsPerCore * planningCores)) : 0;
    const raw=Math.max(countByTps,countByQps);
    cnRaw+=raw;
    const recommended = maybeEven(Math.max(2,raw+reserve),data.forceEven);
    const n = count || recommended;
    assertPlanningScale(n, "instances");
    const auto = recommendCnNodeSpec({tenantTxnTps: sizingTarget,tenantQps:sizingTargetQps,coreSafeQps:qpsPerCore, cnPerAz: Math.max(1, n - reserve), singleCoreTps: k, cpuLimit: water, maxCores: planningCores});
    const c = manual ? planningCores : auto.cores;
    const m = manual ? workloadField(spec,key==='batch'?'batchMemoryGb':'cnMemoryGb',`${label}CN内存`,1) : auto.memoryGb;
    const capacity = c * k * water * n;
    const safeQpsPerNode = targetQps == null ? null : c * qpsPerCore;
    const qpsShortfall = safeQpsPerNode !== null && n * safeQpsPerNode < targetQps;
    if (splitDual && qpsShortfall) issues.push(`${label} CN SQL 容量不足：安全初算 ${round(n * safeQpsPerNode)}/${round(targetQps)} QPS。`);
    if (windowSizing && (Math.max(0,n-reserve) * c * k * water < sizingTarget ||
      (sizingTargetQps !== null && Math.max(0,n-reserve) * safeQpsPerNode < sizingTargetQps))) issues.push(`${label} CN 窗口余量不足：预留 ${reserve} CN 后不能满足窗口反算需求，请复核数量、规格和窗口。`);
    if (windowSizing && reserve && ((n - 1) * c * k * water < target || (splitDual && (n - 1) * safeQpsPerNode < targetQps))) issues.push(`${label} CN N+1实例余量不足：损失1个CN后不能承载完整目标，需增加数量或规格。`);
    const source = split ? String(spec[`${key}BenchmarkSource`] ?? "").trim() : "";
    const qpsReason = targetQps !== null ? ` SQL 目标 ${round(targetQps)} QPS，单 CN 安全初算 ${round(safeQpsPerNode)} QPS；按${manual ? "手动规格" : "候选核数"}的性能下限取 max(${countByTps} TPS所需台数, ${countByQps} QPS所需台数)。` : "";
    if (split && !source) issues.push(`${label} CN 标定来源未填写，性能依据未验证；当前仅作工程初算。`);
    if (basis === "instance" && (c !== benchmarkCores || m !== benchmarkMemory)) issues.push(`${label} CN 规划规格 ${c}C/${m}GB 不同于标定 ${benchmarkCores}C/${benchmarkMemory}GB，跨规格线性折算未验证，需同规格压测。`);
    if (capacity < target || n < 2) issues.push(`${label} CN ${n} 个/生产AZ，安全初算 ${round(capacity)}/${round(target)} ${unit}；性能或至少两实例规则不满足。`);
    return {key, label, unit, target, k, water, failurePolicy, windowSizing, sizingTarget, sizingReserve:reserve, calibrationMode, benchmarkMode:basis, benchmarkCores, benchmarkMemory, benchmarkRate, benchmarkSource:source, cores:c, memoryGb:m, count:n, manualCount:count > 0, recommended, capacity,
      ...(targetQps !== null ? {targetQps, safeQpsPerNode, countByTps, countByQps, qpsShortfall} : {}),
      cnByAz:data.siteCapacityFactors.map(f=>Math.max(1,Math.ceil(n*f))),
      reason:`${label}：每个生产AZ独立承载目标 ${round(target)} ${unit}，不按AZ数均摊；单核标定 ${k} ${calibrationMode === "safe" ? "（输入声明已含安全水位，不重复折减；系数1不表示CPU使用率100%，须有匹配实测依据）" : `× 水位 ${water}`}；每生产AZ ${n} × ${c}物理核/${m}GB，安全初算 ${round(capacity)} ${unit}。${manual ? "手动规格不自动抬高。" : "内存按4GB/物理核初算，需压测。"}${basis === "instance" ? ` 标定 ${benchmarkCores}C/${benchmarkMemory}GB：${benchmarkRate} ${unit} / ${benchmarkCores}物理核 = ${k} ${unit}/核，仅平均折算，不代表单核上限或线性扩展保证。` : ""}${split ? ` 标定来源：${source || "未填写"}（用户声明，未经工具验证）。` : ""}${qpsReason}`};
  };
  const onlineT = split && !splitDual ? workloadField(spec, 'onlineSqlPerTxn', "在线每事务SQL数", 1) : data.sqlPerTxn;
  const onlineGrowth = plan.onlineLoadBasis === "planned" ? 1
    : split ? Math.pow(workloadField(spec, "onlineGrowth", "在线增长系数", 1), numberValue("years")) : data.transactionGrowthPower;
  const online = makeCn("online", data.dualSizing?plan.businessTxnTps:spec.qps/onlineT, "TPS",
    split ? spec.onlineCoreTps : data.singleCoreTps, split ? spec.onlineCpuLimit : data.cpuLimit,
    onlineGrowth, spec.cnSizingMode === "manual", spec.cnCores, spec.cnMemoryGb,
    split ? workloadField(spec, 'onlineCount', "在线CN数量", 0, true, 2000) : spec.cnPerAzManual ? Number(spec.cnPerAz) : 0,
    splitDual ? {qps:plan.qps} : null);
  const workloads = [online];
  const batchGrowth = !split || plan.batchLoadBasis === "planned" ? 1
    : Math.pow(workloadField(spec,"batchGrowth","跑批增长系数",1), numberValue("years"));
  if (splitDual) {
    const volume = getDualBatchBasis(spec) === "volume";
    let tps, qps, totals;
    if (volume) {
      const {windowSeconds} = readBatchWindowParameters(spec,"batchDualWindow");
      const transactions = workloadField(spec,"batchTransactionTotal","跑批事务总次数",1,true);
      const sql = workloadField(spec,"batchDualSqlTotal","跑批 SQL 总次数",1,true);
      totals = {transactions:transactions * batchGrowth, sql:sql * batchGrowth};
      tps = transactions / windowSeconds;
      qps = sql / windowSeconds;
    } else {
      tps = workloadField(spec,"batchTargetTps","跑批峰值事务 TPS",Number.MIN_VALUE);
      qps = workloadField(spec,"batchTargetQps","跑批峰值 SQL QPS",Number.MIN_VALUE);
    }
    const batch = makeCn("batch", tps, "TPS", spec.batchCoreTps, spec.batchCpuLimit, batchGrowth,
      spec.batchSizingMode === "manual", spec.batchCores, spec.batchMemoryGb,
      workloadField(spec,"batchCount","跑批CN数量",0,true,2000), {qps,window:volume});
    if (volume) {
      batch.windowAudit = assessBatchWindow(batch, spec, totals);
      batch.reason += ` 总窗口口径的 TPS、QPS 为平均需求。${batch.windowAudit.reason}`;
      if (!batch.windowAudit.withinWindow) issues.push(batch.windowAudit.reason);
    }
    workloads.push(batch);
    issues.push("在线与跑批独立定容。共享 DN/GTM 的重叠峰值、延迟和故障窗口需要联合压测。");
  } else if (split) {
    const mode = spec.batchRateMode || "qps";
    if (!["qps", "tps", "work", "sqlWindow"].includes(mode)) throw new PlanningInputError("跑批性能单位无效");
    let target;
    let sqlWindowReason = "";
    if (mode === "work") target = workloadField(spec, 'batchAmount', "跑批处理量", 1) / (workloadField(spec, 'batchWindow', "有效跑批窗口小时", Number.MIN_VALUE) * 3600);
    else if (mode === "sqlWindow") {
      const total = workloadField(spec, 'batchSqlTotal', "跑批SQL执行总次数", 1);
      const seconds = workloadField(spec, 'batchSqlWindow', "SQL总窗口小时", Number.MIN_VALUE) * 3600;
      const t = workloadField(spec, 'batchSqlPerTxn', "跑批每数据库事务平均SQL执行次数", 1);
      target = total / seconds / t;
      sqlWindowReason = ` SQL执行总次数 ${total} / ${seconds}秒 = ${round(total / seconds)} 平均QPS（非峰值） / 每事务 ${t}次SQL = ${round(target)} TPS，${plan.batchLoadBasis === "planned" ? "按目标期工作量直接规划" : "再按跑批增长倍数规划"}。`;
    }
    else target = workloadField(spec, 'batchRate', "跑批吞吐目标", Number.MIN_VALUE) / (mode === "qps" ? workloadField(spec, 'batchSqlPerTxn', "跑批每事务SQL数", 1) : 1);
    const batch = makeCn("batch", target, mode === "work" ? "业务单位/秒" : "TPS", spec.batchCoreTps, spec.batchCpuLimit,
      batchGrowth,
      spec.batchSizingMode === "manual", spec.batchCores, spec.batchMemoryGb,
      workloadField(spec, 'batchCount', "跑批CN数量", 0, true, 2000));
    batch.reason += sqlWindowReason;
    if (["work", "sqlWindow"].includes(mode) && spec.batchWindowCheck === true) {
      batch.windowAudit = assessBatchWindow(batch, mode === "sqlWindow" ? {...spec, batchWindow:spec.batchSqlWindow} : spec);
      batch.reason += ` ${batch.windowAudit.reason}`;
      if (!batch.windowAudit.withinWindow) issues.push(batch.windowAudit.reason);
    }
    workloads.push(batch);
    issues.push("在线/跑批 CN 为独立计算组但共享 DN/GTM：线性吞吐尚需同SQL、同并发、多CN压测及故障重试窗口验证，不能据此承诺跑批完成时限。");
  }
  workloads.forEach(w => {
    w.reason += failurePolicy === "required" ? ` N+1：生产至少按损失1个CN预留${w.windowSizing?`；窗口反算持续吞吐需求 ${round(w.sizingTarget)} ${w.unit}，预留 max(1, 输入不可用数) = ${w.sizingReserve} CN，不叠加同一故障`:""}；手动数量保持。实际单物理机损失可能超过1个CN，仍须通过落位故障校验。` : failurePolicy === "normal" ? " 仅正常峰值：单机故障余量仅提示，不作为CN生产红线。" : " 原方案：正常吞吐推荐数量，生产单机故障容量仍作为红线。";
  });
  const joint = split && !splitDual && String(spec.jointDnTps??"").trim()!=="" ? workloadField(spec, 'jointDnTps', "共享DN混合负载等效规划TPS", 0) : 0;
  const jointTps = splitDual && String(spec.jointDnLocalTps ?? "").trim() !== ""
    ? workloadField(spec, "jointDnLocalTps", "重叠窗口 DN 本地事务 TPS", Number.MIN_VALUE) : null;
  const jointQps = splitDual && String(spec.jointDnLocalQps ?? "").trim() !== ""
    ? workloadField(spec, "jointDnLocalQps", "重叠窗口 DN 本地 SQL QPS", Number.MIN_VALUE) : null;
  const jointSource = splitDual ? String(spec.jointDnSource ?? "").trim() : "";
  const jointSourceError = splitDual ? xmlTextError(jointSource,"共享 DN 重叠采样来源") : null;
  if (jointSourceError) throw new PlanningInputError(jointSourceError,[tenantFieldTarget(spec,"jointDnSource")]);
  const dualJointKnown = jointTps !== null && jointQps !== null && Boolean(jointSource) && data.dnSafeQps > 0;
  const dnJointUnknown = splitDual ? !dualJointKnown : split && (!joint || joint < online.target);
  const dnTarget = splitDual ? dualJointKnown ? jointTps : null : Math.max(joint, online.target);
  if (split && joint > 0 && joint < online.target) issues.push("共享 DN 等效规划TPS低于在线需求；性能分片未评估，请核对混合窗口与标定。");
  if (splitDual && !dualJointKnown) issues.push("共享 DN 混合性能未评估：请填写目标期同一重叠窗口的 DN 本地 TPS、QPS、来源及对应的 DN QPS 标定。当前仅按容量排布。");
  if (split && !splitDual && !joint) issues.push(spec.dnLoadMode==='local'?"共享DN/GTM本地负载覆盖未核验：模板事务目标沿用当前DN参考目标；须核验联机/跑批重叠与完整峰值，不能把此模型当作混合容量已验证。":"共享 DN/GTM 混合性能未评估：请提供混合负载等效规划TPS及匹配标定；仅给出容量下界供排布诊断，性能分片与联合规格未评估。");
  const manualDn = spec.dnSizingMode === "manual";
  const dnCores = manualDn ? workloadField(spec, 'dnCores', "DN物理核", 1, true, 2000) : data.dnReferenceCores;
  const dnMemory = manualDn ? workloadField(spec, 'dnMemoryGb', "DN内存", 1) : data.dnReferenceMemoryGb;
  const dnScale = Math.min(1, dnCores / data.dnReferenceCores);
  const dnLimit = data.safeShardTps * dnScale;
  const dnQpsLimit = data.dualSizing ? data.dnSafeQps * dnScale : null;
  const targetDnTps = plan.plannedDnTxnTps ?? dnTarget;
  const targetDnQps = splitDual ? dualJointKnown ? jointQps : null : plan.plannedDnQps;
  const byCapacity = GoldenDBShardCandidateReview.capacityLowerBound(plan.futureDataTb,data.maxShardTb);
  const countByDnTps = dnJointUnknown ? null : Math.ceil(targetDnTps / dnLimit);
  const countByDnQps = targetDnQps == null ? null : Math.ceil(targetDnQps / dnQpsLimit);
  const byTps = dnJointUnknown ? null : Math.max(countByDnTps,countByDnQps ?? 0);
  const recommendedShards = plan.isDistributed ? maybeEven(Math.max(2, byCapacity, byTps), data.forceEvenShards) : 1;
  const groups = plan.isDistributed && spec.minShardsManual ? Number(spec.minShards) : recommendedShards;
  const dn = recommendDnNodeSpec({tenantTxnTps:dnJointUnknown ? 0 : targetDnTps,
    tenantQps:spec.dnLoadMode === "local" ? null : targetDnQps,
    referenceQps:data.dnSafeQps, futureDataTb:plan.futureDataTb, shardCount:groups,
    safeShardTps:dnLimit, maxShardTb:data.maxShardTb, referenceCores:data.dnReferenceCores,
    referenceMemoryGb:data.dnReferenceMemoryGb, referenceTps:data.dnReferenceTps});
  if (spec.dnLoadMode!=='local' && manualDn && (dnCores > data.dnReferenceCores || dnMemory < data.dnReferenceMemoryGb * Math.min(1,dnCores/data.dnReferenceCores))) {
    issues.push("手动 DN 规格超出标定核数范围或低于标定内存比例：性能未验证，不能按比例保证吞吐。");
  }
  const exceedsDnPlan = (!dnJointUnknown && (targetDnTps / groups > dnLimit || (targetDnQps !== null && targetDnQps !== undefined && targetDnQps / groups > dnQpsLimit)))
    || !GoldenDBShardCandidateReview.capacityFits(plan.futureDataTb/groups,data.maxShardTb);
  if (spec.dnLoadMode!=='local' && exceedsDnPlan) issues.push("DN 单分片性能或容量超过规划水位，请增加 Group 或复核规格与标定。");
  const mixedDnReason = splitDual && dualJointKnown
    ? `重叠窗口：${round(jointTps)} DN 本地 TPS、${round(jointQps)} DN 本地 QPS，目标期口径已含增长；分别需 ${countByDnTps}/${countByDnQps} 个 Group。来源：${jointSource}。分片热点和混合标定适用性待核验。` : "";
  const hasGtm = plan.isDistributed;
  if (splitDual && hasGtm) issues.push("共享 GTM 性能未评估：需按实际 GTM Group 汇总绑定租户的同窗操作量，并匹配联合压测、角色和故障场景。");
  for (const workload of workloads) {
    const gap=getCnInstanceLossGap(workload);
    if (gap) issues.push("CN N+1实例余量不足："+gap+"。请增加数量或复核规格。");
  }
  const cnByAz = data.siteCapacityFactors.map((_,az)=>workloads.reduce((n,w)=>n+w.cnByAz[az],0));
  const cnRoleSpecs = [];
  assertPlanningScale(cnByAz.reduce((a,b)=>a+b,0), "instances");
  cnByAz.forEach((_,azIndex)=>workloads.forEach(w=>{
    for(let i=0;i<w.cnByAz[azIndex];i++) cnRoleSpecs.push({azIndex,key:w.key,label:w.label,cores:w.cores,memoryGb:w.memoryGb});
  }));
  const c = manualDn ? dnCores : dn.cores, m = manualDn ? dnMemory : dn.memoryGb;
  const ordinaryDual = data.dualSizing && !split && spec.dnLoadMode !== "local";
  const ordinaryDnFormula = manualDn
    ? `手动 ${c}C/${m}GB。每 Group 平均需求 ${round(targetDnTps/groups)} TPS、${round(targetDnQps/groups)} QPS。`
    : dn.formula + "。";
  return {...plan, cnRaw, cnFailurePolicy:failurePolicy, cnWorkloads:workloads, cnRoleSpecs, workloadIssues:issues, workloadMode:split?"split":"single",
    cnManual:workloads.some(w=>w.manualCount),
    cnPerAz:workloads.reduce((n,w)=>n+w.count,0), recommendedCnPerAz:workloads.reduce((n,w)=>n+w.recommended,0),
    cnByAz,totalCn:cnRoleSpecs.length,cnCores:online.cores,cnMemoryGb:online.memoryGb,
    cnCpuDemand:cnRoleSpecs.reduce((n,r)=>n+r.cores,0),cnMemoryDemand:cnRoleSpecs.reduce((n,r)=>n+r.memoryGb,0),
    cnSpecLabel:workloads.map(w=>`${w.label} ${w.cores}C/${w.memoryGb}GB`).join("；"),cnSpecReason:workloads.map(w=>w.reason).join("；"),
    ...(data.dualSizing ? {cnCountByTps:online.countByTps,cnCountByQps:online.countByQps,
      dnCountByTps:countByDnTps,dnCountByQps:countByDnQps} : {}),
    ...(splitDual ? {cnTargetQps:online.targetQps,cnSafeQpsPerNode:online.safeQpsPerNode,
      plannedDnTxnTps:jointTps !== null && dualJointKnown ? jointTps : null,
      plannedDnQps:targetDnQps} : {}),
    cnBelowMinimum:workloads.some(w=>w.capacity<w.target||w.count<2||w.qpsShortfall),cnTargetTps:online.target,cnSafeTpsPerAz:online.capacity,
    cnSafeTpsPerNode:online.capacity/online.count,businessTxnTps:data.dualSizing?plan.businessTxnTps:Number(spec.qps)/onlineT,
    plannedTxnTps:dnJointUnknown ? spec.dnLoadMode==="local" ? online.target : null : dnTarget,shardByCapacity:byCapacity,shardByTps:byTps,recommendedShardCount:dnJointUnknown?null:recommendedShards,dnJointUnknown,
    minShards:recommendedShards,shardCount:groups,dnInstances:groups*plan.replicasPerShard,
    masterCount:groups,slaveCount:groups*(plan.replicasPerShard-1),
    shardBelowMinimum:(plan.isDistributed&&groups<Math.max(byCapacity,byTps))||exceedsDnPlan,
    dnCores:c,dnMemoryGb:m,dnCpuDemand:groups*plan.replicasPerShard*c,dnMemoryDemand:groups*plan.replicasPerShard*m,
    dnSpecLabel:`${c}C/${m}GB${dnJointUnknown?"（暂定）":""}`,dnPerShardTps:dnJointUnknown?null:targetDnTps/groups,dnPerShardTb:plan.futureDataTb/groups,
    dnSpecFormula:dnJointUnknown ? `共享 DN 性能未评估；当前 ${groups} 个 Group 只作为容量落位候选。`
      : ordinaryDual ? ordinaryDnFormula
      : `${manualDn?"手动":"自动"} ${c}物理核/${m}GB；每Group目标 ${round(targetDnTps/groups)} TPS，规划性能上限 ${round(dnLimit)} TPS；数据 ${round(plan.futureDataTb/groups)}TB。${mixedDnReason}`,
    dnSpecReason:dnJointUnknown?"当前 DN 规格仅为容量候选，不能视为混合负载性能建议。":manualDn?"手动规格保留；CPU缩小时按标定比例初算，超标定范围不外推性能。":dn.reason};
}

function recommendCnNodeSpec(data) {
  const perCnTps = data.tenantTxnTps / Math.max(1, data.cnPerAz);
  ["singleCoreTps", "cpuLimit", "maxCores"].forEach((key) => {
    const error = numericInputError(data[key], key, { min: Number.MIN_VALUE });
    if (error) throw new PlanningInputError(error);
  });
  const safePerCore = data.singleCoreTps * data.cpuLimit;
  const requiredCores = Math.max(Math.ceil(perCnTps/safePerCore),data.tenantQps>0?Math.ceil(data.tenantQps/data.cnPerAz/data.coreSafeQps):0);
  const cores = instanceCoreTiers.find((value) => value >= requiredCores && value <= data.maxCores)
    || data.maxCores;
  const safeTps = cores * safePerCore;
  return {
    cores,
    memoryGb: cores * cnMemoryPerCoreGb,
    safeTps,
    label: `${cores}C / ${cores * cnMemoryPerCoreGb}GB`,
    reason: `每个生产 AZ 独立需求 ${round(data.tenantTxnTps)} TPS，不按 AZ 数均摊；本 AZ 内 ${data.cnPerAz} 个 CN 分担，每个目标 ${round(perCnTps)} TPS。所需物理核 = CEIL(${round(perCnTps)} / (${data.singleCoreTps} × ${data.cpuLimit}))${data.tenantQps>0?`，再与 QPS 所需核数 ${Math.ceil(data.tenantQps/data.cnPerAz/data.coreSafeQps)} 取较大值`:""} = ${requiredCores}；配置 ${cores} 核/${cores * cnMemoryPerCoreGb}GB，单 CN 安全初算 ${round(safeTps)} TPS。内存按 4GB/物理核估算，须压测确认。`
  };
}

function recommendDnNodeSpec(data) {
  const perShardTps = data.tenantTxnTps / Math.max(1, data.shardCount);
  const perShardTb = data.futureDataTb / Math.max(1, data.shardCount);
  const referenceCores = Math.max(1, data.referenceCores || 16);
  const referenceMemoryGb = Math.max(1, data.referenceMemoryGb || 64);
  const referenceTps = data.referenceTps;
  const tpsPerCore = referenceTps / referenceCores;
  const memoryPerCore = referenceMemoryGb / referenceCores;
  const minimumCores = Math.min(8, referenceCores);
  const perShardQps = data.tenantQps > 0 ? data.tenantQps / Math.max(1,data.shardCount) : null;
  const requiredQpsCores = perShardQps === null ? 0 : Math.ceil(perShardQps / (data.referenceQps / referenceCores));
  const rawCores = Math.max(minimumCores, Math.ceil(perShardTps / tpsPerCore), requiredQpsCores);
  const supportedCoreTiers = [...new Set([...instanceCoreTiers, referenceCores])]
    .filter((cores) => cores >= minimumCores && cores <= referenceCores)
    .sort((a, b) => a - b);
  const standardCores = supportedCoreTiers.find((cores) => cores >= rawCores) || referenceCores;
  const minimumMemoryGb = Math.min(32, referenceMemoryGb);
  const memoryGb = Math.min(referenceMemoryGb, Math.max(minimumMemoryGb, Math.ceil((standardCores * memoryPerCore) / 16) * 16));
  const exceedsCalibrationRange = rawCores > referenceCores || !GoldenDBShardCandidateReview.capacityFits(perShardTb,Math.max(0.1, data.maxShardTb || 2));
  return {
    cores: standardCores,
    memoryGb,
    label: `${standardCores}C / ${memoryGb}GB`,
    tpsPerCore,
    perShardTps,
    perShardTb,
    formula: `单核TPS=${referenceTps}/${referenceCores}=${round(tpsPerCore)}；CEIL(${round(perShardTps)}TPS / ${round(tpsPerCore)}TPS/物理核) = ${Math.ceil(perShardTps / tpsPerCore)} 核${requiredQpsCores ? `；CEIL(${round(perShardQps)} 本地 QPS / ${round(data.referenceQps / referenceCores)} QPS/物理核) = ${requiredQpsCores} 核，取较大值` : ""}，向上取不超过标定范围的档位 ${standardCores}C；内存按 ${round(memoryPerCore)}GB/核初算为 ${memoryGb}GB${perShardQps !== null && rawCores > referenceCores ? `。初算需要 ${rawCores}C，超过标定范围，${standardCores}C 仅保留为落位候选` : ""}`,
    reason: exceedsCalibrationRange
      ? `单 Group 约 ${round(perShardTps)} TPS / ${round(perShardTb)}TB，超出当前 ${referenceCores}C/${referenceMemoryGb}GB=${referenceTps}TPS 标定范围，建议增加分片并做同机型 POC`
      : `单 Group 约 ${round(perShardTps)} TPS / ${round(perShardTb)}TB；规格由 ${referenceCores}C/${referenceMemoryGb}GB=${referenceTps}TPS 标定点反推`
  };
}

function applyGtmLabels(tenantPlans, binding, totalGtmNodes = 0) {
  const perGroupReplicas = binding.groupCount > 0
    ? Math.max(1, Math.ceil(totalGtmNodes / binding.groupCount))
    : 0;
  tenantPlans.forEach((tenant) => {
    tenant.gtmLabel = getTenantGtmLabel(getTenantKey(tenant), tenant.isDistributed, binding);
    tenant.gtmGroupText = getTenantGtmGroupText(getTenantKey(tenant), tenant.isDistributed, binding, perGroupReplicas);
  });
}

function getTenantGtmLabel(tenantNo, isDistributed, binding) {
  if (!isDistributed) return "无租户 GTM";
  if (binding.kind === "dedicated") return `GTM-${tenantNo} 专属`;
  return "GTM-SYS 共享";
}

function getTenantGtmGroupText(tenantNo, isDistributed, binding, replicas) {
  if (!isDistributed) return "无专属 GTM Group";
  const groupName = binding.kind === "dedicated" ? `GTM Group ${tenantNo}` : "GTM-SYS Group";
  return `${groupName} · ${replicas} 实例副本`;
}

function normalizeTenantName(name, tenantNo) {
  const text = String(name || "").trim();
  return text || `租户${tenantNo}`;
}

function escapeAttr(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function getAzCount(mode) {
  if (mode === "local1az") return 1;
  if (mode === "threeSiteFiveDc") return 5;
  if (mode === "twoSiteThreeDc") return 3;
  return 2;
}

function getCnCountsBySite(productionCount,factors){return factors.map(f=>Math.max(1,Math.ceil(productionCount*f)));}

function getSiteCapacityFactors(mode, drCapacityRatio = 0.5) {
  const drRatio = Math.min(1, Math.max(0.25, Number(drCapacityRatio) || 0.5));
  if (mode === "local1az") return [1];
  if (mode === "local2az") return [1, 1];
  if (mode === "twoSiteThreeDc") return [1, 1, drRatio];
  return [1, 1, drRatio, drRatio, drRatio];
}

function getReplicaCount(mode, shape, environment = "production") {
  // V6 planning candidates. Counts describe data copies and do not determine TEAM or failover.
  if (mode === "local1az") return environment === "poc" ? 1 : 3;
  if (mode === "threeSiteFiveDc") return 5;
  if (environment === "poc" && shape === "centralized") return mode === "local2az" ? 2 : 3;
  return mode === "local2az" ? 4 : 5;
}

const layoutFeasibilityCache = new WeakMap();

function buildLayoutCandidate(data, layout) {
  const sizing = data.reverse ? data.componentSizing : data.serverSizing;
  const componentSpecs = data.componentSpecs;
  const base = {...sizing, effectiveLayout:layout, effectiveLabel:componentLayoutLabels[layout],
    gtmAffinity:getEffectiveGtmAffinity(layout), gtmAffinityLabel:gtmAffinityLabels[getEffectiveGtmAffinity(layout)]};
  const poolSizings = sizing.poolSizings.map(pool => {
    const siteSizing = pool.siteComponentDemands.map(componentDemands=>calculateComponentServerCounts({
      environment:data.environment, effectiveLayout:layout, layoutResolution:{note:getComponentLayoutNote(layout,data.environment)},
      azCount:1, componentSpecs, componentDemands, reserveRatio:data.reserveRatio
    }));
    return {...pool, siteSizing, sizing:aggregateSiteComponentSizing(base,siteSizing)};
  });
  const componentSizing = {...aggregateSiteComponentSizing(base,poolSizings.flatMap(pool=>pool.siteSizing)),poolSizings};
  const reduction = data.resourceReduction;
  const config = {...data, componentSizing, componentSpecs, componentLayout:layout,
    maxCnPerServer: data.reverse ? data.maxCnPerServer : sizing.maxCnPerServer,
    maxDnPerServer: data.reverse ? data.maxDnPerServer : sizing.maxDnPerServer,
    maxTenantCnPerServer:reduction.maxTenantCnPerServer, maxTenantDnPerServer:reduction.maxTenantDnPerServer,
    allowShardColocation:reduction.allowShardColocation, allowGtmGroupColocation:reduction.allowGtmGroupColocation,
    cnTenantPlacement:reduction.cnTenantPlacement, dnTenantPlacement:reduction.dnTenantPlacement};
  const serverPlan = data.reverse ? buildServerPlan(config) : buildBusinessPhysicalServerPlan(config);
  return data.reverse ? {...data,componentLayout:layout,componentSizing,serverPlan,primaryBalance:serverPlan.primaryBalance}
    : {...data,serverSizing:{...sizing,...componentSizing,componentLayout:layout,serverPlan,primaryBalance:serverPlan.primaryBalance}};
}

function assessLayoutPlacement(data) {
  const servers = getPlanServers(data);
  const identity = getPlanRoleIdentityAudit(data);
  const fit = getInstanceFitIssues(data);
  const reduction = data.resourceReduction;
  const issues = [...identity.issues, ...fit.map(item=>item.text)];
  const specs = data.componentSpecs;
  const config = {...data,reserveRatio:data.reverse?data.reserveRatio:data.serverSizing.reserveRatio};
  for (const host of servers.filter(host=>host.roles.length)) {
    const audit = getServerResourceAudit(host,config);
    if (!audit?.withinWatermark) issues.push(`${host.id} 资源水位未通过或未评估`);
    if (specs && componentServerDefinitions.some(({key})=>host.roles.filter(role=>key==="cn"?isCnRole(role):key==="dn"?isDnRole(role):key==="gtm"?isGtmRole(role):role==="管理节点").length>specs[key].maxInstances)) issues.push(`${host.id} 实例密度超限`);
  }
  if (getCnTenantIsolationViolations(servers,reduction.cnTenantPlacement).length
    || getDnTenantIsolationViolations(servers,reduction.dnTenantPlacement).length) issues.push("租户隔离未通过");
  if (getDnReplicaHostViolations(servers).length || getGtmReplicaHostViolations(servers).length
    || getManagementHostViolations(servers).length
    || (data.environment==="production"&&getCnSameTenantHostViolations(servers,reduction.maxTenantCnPerServer).length)) issues.push("副本或CN反亲和未通过");
  for (const host of servers) {
    const cnCounts = new Map(), dnCounts = new Map();
    host.roles.forEach(role=>{
      const cn=parseCnTenant(role), dn=parseDnPlacementRole(role);
      if(cn) cnCounts.set(cn,(cnCounts.get(cn)||0)+1);
      if(dn) dnCounts.set(dn.tenant,(dnCounts.get(dn.tenant)||0)+1);
    });
    if ([...cnCounts.values()].some(count=>count>reduction.maxTenantCnPerServer)
      || [...dnCounts.values()].some(count=>count>reduction.maxTenantDnPerServer)) issues.push(`${host.id} 同租户实例密度超限`);
  }
  return {status:fit.length?"单实例不适配":issues.length?"当前装箱未通过":"落位检查通过",
    feasibleServers:issues.length?null:servers.length, testedServers:servers.length,
    reason:fit[0]?.text || issues[0] || (data.reverse && data.tenantPlans.some(tenant=>tenant.storageDemandKnown===false)
      ? "实例身份、中心/资源池、反亲和及密度通过；资源水位只检查已录入部分，部分租户数据需求未评估，不能确认完整磁盘承载；未验证性能、故障接管或生产可用性。"
      : "实例身份、中心/资源池、反亲和、密度及资源水位通过；未验证性能、故障接管或生产可用性。")};
}

function getLayoutFeasibilityAudits(data) {
  const sizing = data.reverse ? data.componentSizing : data.serverSizing;
  if (!sizing?.poolSizings || !data.componentSpecs) return [];
  const signature = JSON.stringify(data);
  const cached = layoutFeasibilityCache.get(data);
  if (cached?.signature === signature) return cached.rows;
  const current = sizing.effectiveLayout;
  const estimated = {dedicated:sizing.dedicatedServers,gtmMgrMixed:sizing.gtmMgrMixedServers,
    cnDnMixed:sizing.cnDnMixedServers,cnDnGtmMgrMixed:sizing.cnDnGtmMgrMixedServers,allMixed:sizing.allMixedServers};
  const roles = data.totalCn + data.dnInstances + data.gtmNodes + data.managementNodes;
  const rows = Object.keys(estimated).map(layout=>{
    const row = {layout,label:componentLayoutLabels[layout],selected:layout===current,
      estimatedServers:estimated[layout],resourceLowerBoundServers:sizing.resourceLowerBounds[layout],
      status:"未评估",feasibleServers:null,testedServers:null,reason:"尚未执行此候选布局的实际装箱。"};
    const resolution=resolveBusinessComponentLayout(layout,"auto",data.environment,data.componentSpecs,"customer");
    if(resolution.effectiveLayout!==layout) return {...row,status:"机型不兼容",reason:"此布局所需的混部机型不兼容；拆分后的布局必须另行核验。"};
    if(layout==="allMixed"&&data.environment==="production") return {...row,status:"生产策略不允许",reason:"全组件混部不作为生产候选方案。"};
    if(layout!==current && (roles>600 || estimated[layout]>600 || (data.reverse&&data.serverCount>600))) return {...row,reason:"比较规模上限：超过600个实例或600台候选服务器，仅保留数量估算；当前方案仍独立校验。"};
    try {
      const candidate=layout===current?data:buildLayoutCandidate(data,layout);
      return {...row,...assessLayoutPlacement(candidate),rebuild:getDnRebuildSummary(candidate),joint:GoldenDBCurrentCandidateAdapter.structural(candidate)};
    } catch(error) {
      if (!(error instanceof PlanningInputError)) throw error;
      return {...row,reason:`候选计算未完成：${error.message}`};
    }
  });
  layoutFeasibilityCache.set(data,{signature,rows});
  return rows;
}

function formatLayoutFeasibility(item) {
  return `${item.label}${item.selected?"（当前）":""}：${item.feasibleServers===null?"未形成完整落位；":`数量估算 ${item.estimatedServers} 台；`}资源总量下界 ${item.resourceLowerBoundServers} 台；${item.status}，${item.feasibleServers===null?"可行台数未确认":`已检查落位 ${item.feasibleServers} 台`}。${item.reason}${item.rebuild?` ${item.rebuild.text}`:""}`;
}

function renderLayoutFeasibility(data) {
  return `<div class="layout-feasibility"><h4>组件组合与落位核验</h4><p>数量估算与资源总量下界均不保证实例能放入单台服务器；落位检查不代表性能或容灾验证。</p>${getLayoutFeasibilityAudits(data).map(item=>`<p class="${item.status==="落位检查通过"?"":item.selected?"cn-placement-error":""}">${escapeAttr(formatLayoutFeasibility(item))}</p>`).join("")}</div>`;
}

function getShardCandidateContext(data, tenant) {
  const plannedTb=tenant.futureDataTb, limitTb=data.maxShardTb;
  const binding=JSON.stringify([getTenantKey(tenant),data.product.productId,data.product.targetVersion,
    data.environment,data.mode,tenant.isDistributed,tenant.shardCount,plannedTb,limitTb,
    tenant.plannedTxnTps,tenant.plannedDnTxnTps,tenant.plannedDnQps,tenant.dnLocalWorkload?.partitionModelId]);
  return {binding,groups:tenant.shardCount,distributed:tenant.isDistributed,plannedTb,limitTb};
}

function getShardReviewRows(data) {
  if (data.reverse) return [];
  return data.tenantPlans.flatMap(tenant=>{
    const sizes=tenant.dnGroupDataTb;
    const max=Array.isArray(sizes)?Math.max(...sizes):getDnGroupDataTb(tenant,1);
    const group=Array.isArray(sizes)?sizes.indexOf(max)+1:1;
    const source=Array.isArray(sizes)?"按逐组申报量":tenant.dnDataSkewFactor>1?"按倾斜假设":"按均匀假设";
    const local=tenant.dnLocalWorkload;
    const workload=Array.isArray(local?.loads)
      ? `本地负载申报峰值 G${local.loads.indexOf(local.maxGroupLoad)+1} = ${local.maxGroupLoad} ${local.unit}${local.hotKeyFloor===null?"；单键负载未量化":`；已列单键负载下界 ${local.hotKeyFloor} ${local.unit}`}`
      : "热点负载未评估，旧等效 TPS 或平均 QPS 不能代替逐组实测";
    const name=displayTenantKey(getTenantKey(tenant),data.tenantPlans);
    const capacity=`${tenant.shardCount} Group，容量下界 ${tenant.shardByCapacity} Group；${source}的最大组 G${group} = ${Number(max.toPrecision(12))} / ${data.maxShardTb} TB；${workload}。`;
    const note=tenant.isDistributed && tenant.shardCount===1 ? "当前分布式模板仅 1 Group，无跨 Group 分布。" : "";
    const current=[name+" 当前分片",GoldenDBShardCandidateReview.capacityFits(max,data.maxShardTb)?"容量口径初核":"存在容量缺口",capacity+note];
    const tenantKey=getTenantKey(tenant);
    const candidate=data.shardCandidateReviews && Object.hasOwn(data.shardCandidateReviews,tenantKey)
      ? data.shardCandidateReviews[tenantKey] : null;
    return candidate?[current,[name+" 分片候选",candidate.status,candidate.detail]]:[current];
  });
}

function renderShardCandidateReviews(data) {
  const rows=getShardReviewRows(data);
  if (!rows.length) return "";
  const previous=$("shardCandidateReview"), hasCandidates=Boolean(data.shardCandidateReviews);
  const open=previous?.open || (hasCandidates && previous?.dataset.hasCandidates!=="true");
  return `<details id="shardCandidateReview" data-has-candidates="${hasCandidates}" ${open?"open":""}><summary>当前分片与候选核对</summary>
    <p>项目容量和行数水位仅用于必要条件。最热容量与最热负载可以位于不同 Group。候选不会应用到当前方案。</p>
    <ul>${rows.map(row=>`<li>${row.map(escapeAttr).join(" · ")}</li>`).join("")}</ul>
  </details>`;
}

function getTenantIsolationContext(data) {
  const tenants=data.tenantPlans.map(t=>({
    id:getTenantKey(t),name:t.name,pool:getTenantResourcePoolKey(t),shape:t.type,groups:t.shardCount,replicas:t.replicasPerShard,
    tps:t.cnTargetTps,qps:t.cnTargetQps,cnHosts:new Set(),dnHosts:new Set(),allocations:[],
    scope:[t.futureDataTb,t.plannedDnTxnTps,t.plannedDnQps,t.cnWorkloads?.map(w=>[w.key,w.target,w.targetQps])]
  }));
  const byId=new Map(tenants.map(t=>[t.id,t])),hostFacts=new Map();
  for (const [role,host] of getPlanRoleIdentityAudit(data).validRoleHosts) {
    const cn=parseCnTenant(role),dn=parseDnPlacementRole(role),tenant=byId.get(cn||dn?.tenant);
    if (!tenant) continue;
    (cn?tenant.cnHosts:tenant.dnHosts).add(host.id);
    const demand=getRoleResourceDemand(role,data.tenantPlans,data);
    tenant.allocations.push([role,host.id,demand.cpu,demand.memory,demand.disk]);
    if (!hostFacts.has(host.id)) {
      const spec=host.spec;
      hostFacts.set(host.id,[host.azIndex,host.tenantPool,[...host.roles].sort(),
        spec?[spec.model,spec.cpuModel,spec.arch,spec.os,spec.cores,spec.memoryGb,spec.network,spec.storage]:null]);
    }
  }
  return {plan:{product:data.product.productId,build:data.product.targetVersion,environment:data.environment,
      mode:data.mode,shape:data.shape,deploymentShape:data.deploymentShape,gtm:data.gtmBinding.kind,gtmReplicas:data.gtmReplicasPerGroup,
      management:data.managementNodes,reserve:data.serverSizing.reserveRatio},
    cnPolicy:data.resourceReduction.cnTenantPlacement,dnPolicy:data.resourceReduction.dnTenantPlacement,hostFacts,
    tenants:tenants.map(t=>({...t,allocations:t.allocations.sort((a,b)=>a[0].localeCompare(b[0])),
      cnHosts:[...t.cnHosts].sort(),dnHosts:[...t.dnHosts].sort()}))};
}

let tenantIsolationReviewed=false;

function syncTenantIsolationButtons() {
  const count=$("tenantIsolationMembers").selectedOptions.length;
  $("tenantIsolationTemplate").disabled=count<2 || count>16;
  $("tenantIsolationCheck").disabled=!$("tenantIsolationInput").value.trim();
}

function updateTenantIsolationView(data) {
  const panel=$("tenantIsolationPanel");
  panel.hidden=!data || data.reverse || data.tenantPlans.length<2;
  if (panel.hidden || !panel.open) return;
  const select=$("tenantIsolationMembers"), previous=new Set(Array.from(select.selectedOptions,o=>o.value));
  select.replaceChildren(...data.tenantPlans.map((t,i)=>{
    const id=getTenantKey(t);
    return new Option(t.name+" / "+id,id,false,previous.size?previous.has(id):i<2);
  }));
  syncTenantIsolationButtons();
  const report=data.tenantIsolationReview;
  $("tenantIsolationStatus").textContent=report?report.status+"。"+report.detail:"未评估。请载入当前租户的候选模板。";
  const primary=["候选范围","兼容与字符集","当前跨租户共同落位","联机 CN 需求"];
  const main=[],evidence=[];
  for (const row of report?.rows??[]) {
    const item=document.createElement("li");
    item.textContent=row.join(" · ");
    (primary.includes(row[0])?main:evidence).push(item);
  }
  $("tenantIsolationRows").replaceChildren(...main);
  $("tenantIsolationEvidenceRows").replaceChildren(...evidence);
  $("tenantIsolationEvidence").hidden=!evidence.length;
}

function bindTenantIsolationEvents() {
  const editor=$("tenantIsolationInput");
  const revoke=()=>{
    syncTenantIsolationButtons();
    if (!tenantIsolationReviewed) return;
    tenantIsolationReviewed=false;
    render({tenantEditors:false});
  };
  $("tenantIsolationPanel").addEventListener("toggle",()=>updateTenantIsolationView(latestDesignData));
  $("tenantIsolationMembers").addEventListener("change",syncTenantIsolationButtons);
  $("tenantIsolationTemplate").addEventListener("click",()=>{
    if (!latestDesignData || latestDesignData.reverse) return;
    const ids=Array.from($("tenantIsolationMembers").selectedOptions,o=>o.value);
    const draft=GoldenDBTenantIsolationReview.template(getTenantIsolationContext(latestDesignData),ids,$("tenantIsolationKind").value);
    if (!draft) return;
    editor.value=JSON.stringify(draft,null,2);
    revoke();
  });
  editor.addEventListener("input",revoke);
  $("tenantIsolationCheck").addEventListener("click",()=>{
    tenantIsolationReviewed=true;
    render({tenantEditors:false});
  });
}

function getGtmWindowGroups(data) {
  if (!data || data.reverse || !data.gtmNodes) return [];
  const valid=getPlanRoleIdentityAudit(data).validRoleHosts;
  const groups=new Map();
  for (const placement of getGtmRolePlacements(data)) {
    if (!groups.has(placement.groupKey)) groups.set(placement.groupKey,[]);
    groups.get(placement.groupKey).push(placement);
  }
  return [...groups].map(([id,placements])=>{
    const members=data.tenantPlans.filter(t=>t.isDistributed
      && (data.gtmBinding.kind!=="dedicated" || getTenantKey(t)===placements[0].tenantName));
    const streams=members.flatMap(t=>(t.workloadMode==="split"?["online","batch"]:["online"])
      .map(workload=>({tenantId:getTenantKey(t),workload})));
    const hosts=[],instances=[],resources=[];
    for (const p of placements) {
      const host=valid.get(p.label);
      if (!host) continue;
      const instanceId=JSON.stringify([host.id,p.label]),demand=getRoleResourceDemand(p.label,data.tenantPlans,data);
      instances.push(instanceId);hosts.push(host.id);
      resources.push([instanceId,host.azIndex,host.tenantPool,demand,
        host.spec?[host.spec.model,host.spec.cpuModel,host.spec.arch,host.spec.os,host.spec.cores,
          host.spec.memoryGb,host.spec.network,host.spec.storage]:null]);
    }
    const tenants=members.map(getTenantKey);
    const binding=JSON.stringify([data.product.productId,data.product.targetVersion,data.environment,data.mode,
      data.gtmBinding.kind,id,placements.map(p=>[p.label,p.azIndex,p.resourcePoolKey]),resources,
      data.serverSizing.reserveRatio,members.map(t=>[getTenantKey(t),t.workloadMode,t.futureDataTb,
        t.cnTargetTps,t.cnTargetQps,t.plannedDnTxnTps,t.plannedDnQps,
        t.cnWorkloads?.map(w=>[w.key,w.target,w.targetQps,w.windowAudit])])]);
    return {id,tenants,streams,instances,binding,complete:members.length>0
      && instances.length===placements.length && new Set(hosts).size===hosts.length};
  });
}

const gtmWindowDrafts=new Map();

function getGtmNormalCapacityReviews(data) {
  if (!data || data.reverse || !data.gtmWindowReviews) return {};
  const context=getProductionContext(data),material=GoldenDBProductionView.material(context);
  const parent=getProductionReport(data);
  return Object.fromEntries(getGtmWindowGroups(data)
    .filter(group=>gtmWindowDrafts.get(group.id)?.reviewed)
    .map(group=>[group.id,GoldenDBGtmNormalCapacity.evaluate(
      gtmWindowDrafts.get(group.id).raw,group,context,material,undefined,parent)]));
}

function getGtmFaultWindowReviews(data) {
  if (!data || data.reverse || !data.gtmWindowReviews) return {};
  const context=getProductionContext(data),material=GoldenDBProductionView.material(context),parent=getProductionReport(data);
  return Object.fromEntries(getGtmWindowGroups(data).filter(group=>gtmWindowDrafts.get(group.id)?.reviewed)
    .map(group=>[group.id,GoldenDBGtmFaultWindow.evaluate(
      gtmWindowDrafts.get(group.id).raw,group,context,material,parent)]));
}

function getGtmFaultCapacityReviews(data) {
  if (!data || data.reverse || !data.gtmWindowReviews) return {};
  const context=getProductionContext(data),material=GoldenDBProductionView.material(context),parent=getProductionReport(data);
  return Object.fromEntries(getGtmWindowGroups(data).filter(group=>gtmWindowDrafts.get(group.id)?.reviewed)
    .map(group=>[group.id,GoldenDBGtmFaultCapacity.evaluate(
      gtmWindowDrafts.get(group.id).raw,group,context,material,parent)]));
}

function getJointRecoveryReview(data) {
  if (!data || data.reverse || !data.gtmNodes) return {cases:[]};
  const context=getProductionContext(data),material=GoldenDBProductionView.material(context),parent=getProductionReport(data);
  const capacity=getGtmFaultCapacityReviews(data),groups=getGtmWindowGroups(data);
  const reviewed=groups.flatMap(group=>{
    const draft=gtmWindowDrafts.get(group.id);
    if (!draft?.reviewed) return [];
    try { return [{groupId:group.id,caseId:JSON.parse(draft.raw).faultReview?.caseId,report:capacity[group.id]}]; }
    catch { return []; }
  });
  return GoldenDBJointRecoveryReview.evaluate(context,material,parent,reviewed);
}

function updateJointRecoveryView(data) {
  const report=getJointRecoveryReview(data),panel=$("jointRecoveryPanel");
  panel.hidden=!report.cases.length;
  if (panel.hidden) return;
  const pending=report.cases.flatMap(c=>c.pending.map(p=>[c.caseId,p.label,p.action]));
  $("jointRecoveryStatus").textContent=report.cases.map(c=>c.caseId+"："+c.status).join("；")+"。"+(pending.length?"待处理 "+pending.length+" 项，优先显示 "+Math.min(5,pending.length)+" 项。":"")+"原始证据、实际时序与目标对齐及RPO/RTO仍须独立核验。";
  const list=rows=>rows.map(row=>{const li=document.createElement("li");li.textContent=row.join(" · ");return li;});
  $("jointRecoveryPending").replaceChildren(...list(pending.slice(0,5)));
  $("jointRecoveryAll").replaceChildren(...list(report.cases.flatMap(c=>c.checks.map(k=>[c.caseId,k.label,k.status,k.action]))));
}

function updateGtmWindowView(data) {
  const panel=$("gtmWindowPanel"),groups=getGtmWindowGroups(data);
  panel.hidden=!groups.length;
  if (panel.hidden || !panel.open) return;
  const select=$("gtmWindowGroup"),previous=select.value;
  select.replaceChildren(...groups.map(g=>new Option(g.id+" / "+g.tenants.join("、"),g.id)));
  if (groups.some(g=>g.id===previous)) select.value=previous;
  const group=groups.find(g=>g.id===select.value),editor=$("gtmWindowInput");
  if (editor.dataset.group!==group.id) {
    editor.dataset.group=group.id;
    editor.value=gtmWindowDrafts.get(group.id)?.raw??"";
  }
  $("gtmWindowTargetInfo").textContent="全部绑定流："+group.streams
    .map(s=>s.tenantId+" / "+(s.workload==="batch"?"跑批":"联机")).join("、")
    +"。组内实例 "+group.instances.length+" 个"+(group.complete?"。":"，请先补齐有效落位。");
  $("gtmWindowTemplate").disabled=false;
  $("gtmWindowCheck").disabled=!editor.value.trim();
  const report=data.gtmWindowReviews?.[group.id];
  $("gtmWindowStatus").textContent=report?report.status+"。"+report.detail:"未评估。各操作需要同一时间窗的独立计数。";
  const main=[],details=[];
  for (const row of report?.rows??[]) {
    const item=document.createElement("li");
    item.textContent=row.join(" · ");
    (row[0]==="组总操作量"||row[0].startsWith("操作 ")?main:details).push(item);
  }
  const capacity=getGtmNormalCapacityReviews(data)[group.id];
  if (capacity?.safeRate!=null) $("gtmWindowStatus").textContent="同窗需求账本已汇总，正常能力核对见下；原始采集、主角色与计数定义仍待独立核验。";
  $("gtmNormalCapacityStatus").textContent=capacity?capacity.status+"。"+capacity.detail:"正常能力未评估。填写模板的 normalCapacity 并导入匹配的压测档案后核对。";
  $("gtmNormalCapacityRows").replaceChildren(...(capacity?.rows??[]).map(row=>{
    const li=document.createElement("li");li.textContent=row.join(" · ");return li;
  }));
  const fault=getGtmFaultWindowReviews(data)[group.id];
  $("gtmFaultWindowStatus").textContent=fault?fault.status+"。"+fault.detail:"故障衔接未评估。可补充故障衔接字段，再导入同次故障材料核对。";
  $("gtmFaultWindowRows").replaceChildren(...(fault?.rows??[]).map(row=>{
    const li=document.createElement("li");li.textContent=row.join(" · ");return li;
  }));
  const faultCapacity=getGtmFaultCapacityReviews(data)[group.id];
  $("gtmFaultCapacityStatus").textContent=faultCapacity?faultCapacity.status+"。"+faultCapacity.detail:"故障操作能力未评估。需同次故障档案、显式GTM范围和背景率，不借用正常能力。";
  const capacityMain=[],capacityEvidence=[];
  for (const row of faultCapacity?.rows??[]) {
    const li=document.createElement("li");li.textContent=row.join(" · ");
    (["故障GTM范围","故障容量必要条件","完整故障恢复"].includes(row[0])?capacityMain:capacityEvidence).push(li);
  }
  $("gtmFaultCapacityRows").replaceChildren(...capacityMain);
  $("gtmFaultCapacityEvidenceRows").replaceChildren(...capacityEvidence);
  $("gtmFaultCapacityEvidence").hidden=!capacityEvidence.length;
  $("gtmWindowRows").replaceChildren(...main);
  $("gtmWindowEvidenceRows").replaceChildren(...details);
  $("gtmWindowEvidence").hidden=!details.length;
}

function bindGtmWindowEvents() {
  const editor=$("gtmWindowInput");
  const saveDraft=()=>{
    const id=editor.dataset.group;
    if (!id) return;
    const old=gtmWindowDrafts.get(id);
    gtmWindowDrafts.set(id,{raw:editor.value,reviewed:false});
    $("gtmWindowCheck").disabled=!editor.value.trim();
    if (old?.reviewed) render({tenantEditors:false});
  };
  $("gtmWindowPanel").addEventListener("toggle",()=>updateGtmWindowView(latestDesignData));
  $("gtmWindowGroup").addEventListener("change",()=>updateGtmWindowView(latestDesignData));
  editor.addEventListener("input",saveDraft);
  $("gtmWindowTemplate").addEventListener("click",()=>{
    const group=getGtmWindowGroups(latestDesignData).find(g=>g.id===$("gtmWindowGroup").value);
    if (!group) return;
    editor.dataset.group=group.id;
    editor.value=JSON.stringify(GoldenDBGtmWindowLedger.template(group),null,2);
    saveDraft();
  });
  $("gtmFaultWindowTemplate").addEventListener("click",()=>{
    const group=getGtmWindowGroups(latestDesignData).find(g=>g.id===$("gtmWindowGroup").value);
    if (!group) return;
    let value;
    try { value=JSON.parse(editor.value); }
    catch { $("gtmFaultWindowStatus").textContent="先载入并填写当前组的正常账本，修正 JSON 后再补充故障衔接字段。";return; }
    if (!value || typeof value!=="object" || Array.isArray(value) || value.groupId!==group.id || value.binding!==group.binding) {
      $("gtmFaultWindowStatus").textContent="正常账本不是当前组的有效模板，请先重新绑定。";return;
    }
    value.faultReview=GoldenDBGtmFaultWindow.template(group);
    editor.value=JSON.stringify(value,null,2);
    saveDraft();
  });
  $("jointRecoveryTemplate").addEventListener("click",()=>{
    if (!latestDesignData || latestDesignData.reverse) return;
    const context=getProductionContext(latestDesignData),material=GoldenDBProductionView.material(context);
    if (!material || material.schema!=="goldendb-production-review-v1" || !Array.isArray(material.cnEnvelope?.failover?.cases) || !material.cnEnvelope.failover.cases.length || material.cnEnvelope.failover.cases.some(c=>!c || typeof c!=="object" || Array.isArray(c))) {
      $("jointRecoveryStatus").textContent="先导入结构可读取的当前设计故障材料，再下载逐GTID模板；模板保留原有其他材料，错误仍须修正。";return;
    }
    const value=GoldenDBTransactionResultLedger.template(context,material);
    const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
    const link=document.createElement("a");link.href=url;link.download="不可采购草稿-GoldenDB-逐GTID对账模板.json";link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  $("gtmWindowCheck").addEventListener("click",()=>{
    if (!editor.dataset.group) return;
    gtmWindowDrafts.set(editor.dataset.group,{raw:editor.value,reviewed:true});
    render({tenantEditors:false});
  });
}

function getPhysicalCalibrationTargets(data) {
  if (!data || data.reverse) return [];
  const validHosts = getPlanRoleIdentityAudit(data).validRoleHosts;
  const tenants = new Map(data.tenantPlans.map(t=>[getTenantKey(t),t]));
  return getPlanServers(data).flatMap(host=>host.roles.flatMap(role=>{
    const cn = parseCnTenant(role);
    const dn = parseDnPlacementRole(role);
    const tenant = tenants.get(cn || dn?.tenant);
    if (!tenant || validHosts.get(role)!==host || (!cn && dn?.role!=="M") || !host.spec) return [];
    const resources = getRoleResourceDemand(role,data.tenantPlans,data);
    if (resources.unknown) return [];
    const cnRole = cn ? tenant.cnRoleSpecs?.[Number(/-CN(\d+)$/.exec(role)?.[1])-1] : null;
    const component = cn ? cnRole?.key==="batch" ? "batch-cn" : "online-cn" : "dn";
    const load = cn ? tenant.cnWorkloads?.find(item=>item.key===(cnRole?.key??"online")) : null;
    const {model,cpuModel,arch,os,source,sockets,cores,memoryGb,dataDiskCount,dataDiskTb} = host.spec;
    const machine = {model,cpuModel,arch,os,sockets,cores,memoryGb,dataDiskCount,dataDiskTb};
    const hostDeclared = source==="customer" && !["客户机型未填写",""].includes(model)
      && !["CPU 型号未填写",""].includes(cpuModel) && arch!=="other" && os!=="other";
    const build = data.product.targetVersion;
    const budgetBlocked = getServerAuditStatus(host).severity!=="pass";
    const local = dn ? tenant.dnLocalWorkload : null;
    const localScope = local ? [local.unit,local.declaration?.sqlModelId,local.declaration?.partitionModelId,local.loads?.[dn.group-1]] : null;
    const id = JSON.stringify([host.id,role]);
    const label = `${tenant.name} · ${component==="batch-cn"?"跑批 CN":component==="online-cn"?"联机 CN":"主 DN"} · ${host.id} / ${role}`;
    // Reusing the same capacity total does not imply the same hardware or deployment.
    const binding = JSON.stringify([data.product.key,data.product.productId,build,data.mode,data.environment,
      tenant.isDistributed,tenant.shardCount,tenant.replicasPerShard,tenant.cnByAz,
      host.azIndex,machine,hostDeclared,host.spec.systemDisk,host.spec.network,host.spec.storage,[...host.roles].sort(),
      component,resources.cpu,resources.memory,resources.disk,tenant.futureDataTb,tenant.plannedTxnTps,
      tenant.plannedDnQps,load?.target??tenant.cnTargetTps,load?.targetQps??tenant.cnTargetQps,
      localScope,budgetBlocked]);
    return [{id,label,binding,productId:data.product.productId,build,component,host:machine,hostDeclared,budgetBlocked,
      cores:resources.cpu,memory:resources.memory,sqlModelId:local?.declaration?.sqlModelId}];
  }));
}

let physicalCalibrationReviewed = false;

function getPhysicalCalibrationRows(data) {
  if (data.reverse) return [];
  return (data.physicalCalibration?.rows??[]).map(row=>[
    row.label,row.status,
    (row.safeRate?`单实例初筛 ${row.safeRate.tps} TPS / ${row.safeRate.qps} QPS；`:"")+row.detail
  ]);
}

function updatePhysicalCalibrationView(data) {
  const panel = $("physicalCalibrationPanel");
  panel.hidden = !data || data.reverse;
  if (panel.hidden || !panel.open) return;
  const select = $("physicalCalibrationTarget"), previous = select.value;
  const targets = getPhysicalCalibrationTargets(data);
  select.replaceChildren(...targets.map(t=>new Option(t.label,t.id)));
  if (targets.some(t=>t.id===previous)) select.value=previous;
  describePhysicalCalibrationTarget(targets);
  $("physicalCalibrationCheck").disabled = !$("physicalCalibrationInput").value.trim();
  const report = data.physicalCalibration;
  $("physicalCalibrationStatus").textContent = report
    ? [report.status,...report.issues].join(" · ")
    : "未评估。现有规格和台数为工程初算。";
  $("physicalCalibrationRows").replaceChildren(...getPhysicalCalibrationRows(data).map(values=>{
    const item=document.createElement("li");
    item.textContent=values.join(" · ");
    return item;
  }));
}

function describePhysicalCalibrationTarget(targets) {
  const selected = targets.find(t=>t.id===$("physicalCalibrationTarget").value);
  $("physicalCalibrationTemplate").disabled = !selected;
  const h=selected?.host;
  $("physicalCalibrationTargetInfo").textContent = selected
    ? `${selected.label} · ${selected.build} · ${h.model} / ${h.cpuModel} / ${h.arch} / ${h.os} · 整机 ${h.sockets} 路 / ${h.cores} 核 / ${h.memoryGb} GB / 数据盘 ${h.dataDiskCount} × ${h.dataDiskTb} TB · 实例 ${selected.cores} 物理核 / ${selected.memory} GB${selected.hostDeclared?"":" · 请先配置具体客户机型、CPU、架构及操作系统"}`
    : "暂无身份通过的 CN 或主 DN。";
  return selected;
}

function bindPhysicalCalibrationEvents() {
  const editor = $("physicalCalibrationInput");
  const clearReview = ()=>{
    if (!physicalCalibrationReviewed) {
      $("physicalCalibrationCheck").disabled = !editor.value.trim();
      return;
    }
    physicalCalibrationReviewed=false;
    render({tenantEditors:false});
  };
  $("physicalCalibrationPanel").addEventListener("toggle",()=>updatePhysicalCalibrationView(latestDesignData));
  $("physicalCalibrationTarget").addEventListener("change",()=>describePhysicalCalibrationTarget(getPhysicalCalibrationTargets(latestDesignData)));
  editor.addEventListener("input",clearReview);
  $("physicalCalibrationTemplate").addEventListener("click",()=>{
    const target=describePhysicalCalibrationTarget(getPhysicalCalibrationTargets(latestDesignData));
    if (!target) return;
    editor.value=JSON.stringify(GoldenDBPhysicalCalibration.template(target),null,2);
    clearReview();
  });
  $("physicalCalibrationCheck").addEventListener("click",()=>{
    physicalCalibrationReviewed=true;
    render({tenantEditors:false});
  });
}

function getProductionComponents(data,servers){
 const gtms=new Map(getGtmRolePlacements(data).map(g=>[g.label,g]));
 return servers.flatMap(h=>h.roles.map(role=>{
  const dn=parseDnPlacementRole(role),cn=parseCnTenant(role),gtm=gtms.get(role);
  return {id:JSON.stringify([h.id,role]),type:dn?"DN":cn?"CN":gtm?"GTM":role==="管理节点"?"MGR":"UNKNOWN",tenantId:dn?.tenant??cn??gtm?.tenantName??null,
   group:dn?dn.tenant+"-DN-G"+dn.group:cn?cn+"-CN":gtm?gtm.groupKey:"MGR",role:dn?.role??role,hostId:h.id,zone:String(h.azIndex)};
 }));
}

function getProductionCapabilityFacts(data,servers) {
  const placements=filter=>servers.flatMap(h=>h.roles.filter(filter).map(role=>({role,hostId:h.id,zone:h.azIndex})));
  return {
    deployment:{entry:data.reverse?"reverse":"business",environment:data.environment,mode:data.mode,hostCount:servers.length,zones:[...new Set(servers.map(h=>h.azIndex))]},
    dn:{tenants:data.tenantPlans.map(t=>({id:getTenantKey(t),distributed:t.isDistributed,shards:t.shardCount,replicas:t.replicasPerShard})),placements:placements(isDnRole)},
    gtm:{kind:data.gtmBinding.kind,groupCount:data.gtmBinding.groupCount,replicasPerGroup:data.gtmReplicasPerGroup,tenantBindings:takeGtmPlanningSnapshot(data).tenants,placements:placements(isGtmRole)},
    management:{count:data.managementNodes,roleModel:"管理子组件及选主需按目标版本核验",placements:placements(role=>role==="管理节点")},
    cn:{tenants:data.tenantPlans.map(t=>({id:getTenantKey(t),count:t.totalCn})),placements:placements(isCnRole)},
    cohosting:{policy:data.resourceReduction,hosts:servers.map(h=>({id:h.id,roles:[...h.roles].sort()}))},
    operations:{dedicatedOpsCnCount:0,scope:"此入口未单独规划运维CN；需核验实际运维接入与授权方式"}
  };
}

function getProductionCnPools(data,servers) {
 if(data.reverse)return [];
 const identity=getPlanRoleIdentityAudit(data),productionSites=data.mode==="local1az"?1:2;
 return data.tenantPlans.flatMap(t=>(t.cnWorkloads||[{key:"online",unit:"TPS",target:t.cnTargetTps,cnByAz:t.cnByAz}]).flatMap(w=>w.cnByAz.map((expected,azIndex)=>{
  const members=servers.filter(h=>h.azIndex===azIndex).flatMap(h=>h.roles.filter(role=>{
   if(parseCnTenant(role)!==getTenantKey(t)||identity.validRoleHosts.get(role)!==h)return false;
   const ordinal=Number(/-CN(\d+)$/.exec(role)?.[1])-1,spec=t.cnRoleSpecs?.[ordinal];
   return !t.cnRoleSpecs||(spec?.key===w.key&&spec.azIndex===azIndex);
  }).map(role=>JSON.stringify([h.id,role])));
  const a=w.windowAudit;
  return {id:JSON.stringify([getTenantKey(t),w.key,String(azIndex)]),tenantId:getTenantKey(t),workloadKey:w.key,az:String(azIndex),memberIds:members,
   complete:identity.complete&&members.length===expected&&new Set(members).size===expected,required:azIndex<productionSites,
   unit:w.unit==="TPS"?"db-tps":w.unit==="业务单位/秒"?"business-work/s":null,targetRate:w.target,dataTb:t.futureDataTb,
   window:a?{nominalWork:a.nominalTransactions??w.target*a.windowSeconds,retryRatio:a.retryRatio,totalSeconds:a.windowSeconds,pauseSeconds:a.pauseSeconds}:null};
 })));
}

const productionContexts = new WeakMap();
function getProductionContext(data) {
  const serialized=JSON.stringify(data);
  if (productionContexts.get(data)?.serialized!==serialized) {
    const servers=getPlanServers(data);
    const blocked=data.demandOnly||!data.product?.targetVersion||Boolean(GoldenDBVersionCapabilities.productionSiteIssue(data))
      || !getPlanRoleIdentityAudit(data).complete || getDnPlacementIssues(data).length>0
      || servers.some(h=>getServerAuditStatus(h).blocksDeployment)
      || getCnTenantIsolationViolations(servers,data.resourceReduction.cnTenantPlacement).length>0
      || getDnTenantIsolationViolations(servers,data.resourceReduction.dnTenantPlacement).length>0
      || getDnReplicaHostViolations(servers).length>0 || getGtmReplicaHostViolations(servers).length>0
      || getManagementHostViolations(servers).length>0
      || (data.environment==="production"&&getCnSameTenantHostViolations(servers,data.resourceReduction.maxTenantCnPerServer).length>0)
      || getTenantPlanningAudits(data).some(a=>a.error)
      || getGtmExpansionAudit(data).enabled
      || (data.reverse && getResourceReductionRedlines(data).length>0);
    productionContexts.set(data,{serialized,context:{entry:data.reverse?"reverse":"business",structuralStatus:blocked?"blocked":"passed",
      cnFailoverStructureStatus:GoldenDBCurrentCandidateAdapter.structural(data).structureStatus,cnPools:getProductionCnPools(data,servers),performanceInstances:servers.flatMap(h=>h.roles.map(role=>{const r=getRoleResourceDemand(role,data.tenantPlans,data);return {instanceId:JSON.stringify([h.id,role]),cpuPhysicalCores:r.cpu,memoryGb:r.memory,diskTb:r.disk,diskKnown:r.diskUnknown!==true,known:r.unknown!==true&&r.declared!==false};})),
      replicaGroups:getReplicaGroupCatalog(data),components:getProductionComponents(data,servers),capabilityFacts:getProductionCapabilityFacts(data,servers),hostIds:servers.map(h=>h.id),demands:servers.map(h=>({id:h.id,complete:h.resourceAudit?.issues?.length===0&&!h.resourceAudit?.controlResourceUnknown,cpuPhysicalCores:h.resourceAudit?.used?.cpu??null,memoryValue:h.resourceAudit?.used?.memory??null,diskValue:h.resourceAudit?.used?.disk??null,diskKnown:h.resourceAudit?.diskDemandUnknown===false})),hostZones:servers.map(h=>({id:h.id,zone:String(h.azIndex)})),snapshot:JSON.parse(serialized)}});
  }
  return productionContexts.get(data).context;
}
function getClusterPlanningPackage(data){const c=getProductionContext(data);return GoldenDBDrspBoundary.createPackage(c,getPlanServers(data),GoldenDBProductionView.material(c),getProductionReport(data));}
function downloadClusterPlanningPackage(){if(!latestDesignData)return;try{const p=getClusterPlanningPackage(latestDesignData),a=document.createElement("a"),url=URL.createObjectURL(new Blob([JSON.stringify(p,null,2)],{type:"application/json"}));a.href=url;a.download="不可采购草稿-GoldenDB-本集群规划包.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(error){window.alert("集群规划包导出失败："+error.message);}}
function getProductionReport(data) { return GoldenDBProductionView.report(getProductionContext(data)); }
function getProductionSummary(data) { return GoldenDBProductionContract.summary(getProductionReport(data)); }

function render(options = {}) {
  window.GoldenDBBusinessMappingView?.invalidate();
  clearInputFeedback();
  document.querySelectorAll("[data-core-need]").forEach(el=>{el.hidden=true;el.textContent="";});
  syncGtmComparisonControls();
  const shouldRenderTenantEditors = options.tenantEditors !== false;
  syncParameterPanels();
  const reverseDr=["twoSiteThreeDc","threeSiteFiveDc"].includes($("reverseDeploymentMode").value);
  $("reverseDrCapacityField").hidden=!reverseDr; $("reverseDrCapacityRatio").disabled=!reverseDr;
  const dual=$("onlineSizingBasis").value==="dual",convert=$("onlineSizingBasis").value==="converted";
  const needsGlobalCnQps = dual && businessTenantSpecs.some(t=>t.workloadMode!=="split");
  for(const [id,visible] of [["sqlPerTxn",convert],["sqlPerTxnSource",convert],["cnReferenceQpsPerCore",needsGlobalCnQps],["dnReferenceQps",dual]]){const field=$(id);field.disabled=!visible;field.closest("label").hidden=!visible;}
  if(dual)$("dnCalibrationUnit").value="instanceTps";
  $("dnCalibrationUnit").disabled=dual;
  const safeCn=$("cnCalibrationWaterMode").value==="safe";
  $("cpuLimit").disabled=safeCn; $("cpuLimit").closest("label").hidden=safeCn;
  for(const prefix of ["business","reverse"]){const field=$(`${prefix}ProductionTenantCnLimit`);field.disabled=$("environmentType").value!=="production";field.closest("label").hidden=field.disabled;}
  syncDnCalibrationFields();
  syncDemandMode();
  syncBusinessStorageFields();
  syncReverseStorageFields();
  const deployment=getPlanningDeploymentAssessment($("designModule").value);
  const issues = getPlanningInputIssues();
  const issueDetails = [...issues.details];
  if (!issues.length && $("designModule").value === "business") {
    try { syncBusinessTenantAutoValues(); }
    catch(error) { if (!(error instanceof PlanningInputError)) throw error; issues.push(error.message); issueDetails.push({code:'calculation',message:error.message,fields:error.fieldTargets||[]}); }
  }
  if (shouldRenderTenantEditors) {
    renderTenantEditors();
  } else {
    document.querySelectorAll("tbody[data-cn-performance]").forEach(body => {
      const spec = businessTenantSpecs[Number(body.dataset.index)];
      if (spec) body.innerHTML = renderCnPerformanceRows(spec, body.dataset.cnPerformance);
    });
  }
  document.querySelectorAll("[data-peak-spec]").forEach(el=>{
    const t=businessTenantSpecs[Number(el.dataset.peakSpec)];
    if(t)el.querySelector("summary").textContent="实例规格 · CN "+t.cnCores+"C / "+t.cnMemoryGb+" GB · DN "+t.dnCores+"C / "+t.dnMemoryGb+" GB";
  });
  GoldenDBTenantInputView.update(businessTenantSpecs);
  syncGlobalPlanningOptions();
  decoratePlanningFields();
  if (issues.length) {
    renderPlanningDeploymentMatrix(deployment);
    invalidatePlanningResult(issues,issueDetails);
    return;
  }
  const isReverse = $("designModule").value === "reverse";
  let data;
  try {
    data = isReverse ? calculateReverse() : calculate();
  } catch (error) {
    if (!(error instanceof PlanningInputError)) throw error;
    renderPlanningDeploymentMatrix(deployment);
    invalidatePlanningResult([error.message],[{code:'calculation',message:error.message,fields:error.fieldTargets||[]}]);
    return;
  }
  if(!isReverse&&businessDemandApplicationRevision)data.businessDemandApplicationRevision=businessDemandApplicationRevision;
  if (!isReverse) {
    const candidates=new Map(businessTenantSpecs.filter(spec=>spec.shardCandidateInput?.trim()).map(spec=>[spec.tenantId,spec.shardCandidateInput]));
    if (candidates.size) data.shardCandidateReviews=Object.fromEntries(data.tenantPlans
      .filter(tenant=>candidates.has(getTenantKey(tenant))).map(tenant=>[
        getTenantKey(tenant),
        GoldenDBShardCandidateReview.evaluate(candidates.get(getTenantKey(tenant)),getShardCandidateContext(data,tenant))
      ]));
  }
  if (physicalCalibrationReviewed && !isReverse) {
    data.physicalCalibration = GoldenDBPhysicalCalibration.evaluate($("physicalCalibrationInput").value,getPhysicalCalibrationTargets(data));
  }
  if (tenantIsolationReviewed && !isReverse && data.tenantPlans.length>=2) {
    data.tenantIsolationReview=GoldenDBTenantIsolationReview.evaluate($("tenantIsolationInput").value,getTenantIsolationContext(data));
  }
  if (!isReverse && [...gtmWindowDrafts.values()].some(draft=>draft.reviewed)) {
    const reviewed=getGtmWindowGroups(data).filter(group=>gtmWindowDrafts.get(group.id)?.reviewed);
    if (reviewed.length) data.gtmWindowReviews=Object.fromEntries(reviewed.map(group=>[
      group.id,GoldenDBGtmWindowLedger.evaluate(gtmWindowDrafts.get(group.id).raw,group)
    ]));
  }
  latestDesignData = data;
  updateGtmWindowView(data);
  updateJointRecoveryView(data);
  updatePhysicalCalibrationView(data);
  updateTenantIsolationView(data);
  const production=GoldenDBProductionView.update(getProductionContext(data),()=>render({tenantEditors:false}));
  window.GoldenDBProjectReleaseView?.update(data,()=>{
    const context=getProductionContext(data), {gaps,unknown}=getDnRebuildSummary(data);
    return {context,hosts:getPlanServers(data),material:GoldenDBProductionView.material(context),
      production:getProductionReport(data),redlines:getResourceReductionRedlines(data).length,rebuild:{gaps,unknown},
      makeDelivery: frozen=>buildFrozenDeliveryWorkbooks(data,frozen), deliveryZip: parts=>createZipBlob(parts,'application/zip')};
  });
  renderPlanningDeploymentMatrix(deployment,production);
  syncGtmComparisonControls();
  $("planningInputStatus").hidden = true;
  $("planningInputStatus").textContent = "";
  syncPlanActionAvailability();
  renderCalculationFeedback(data);
  renderSummary(data);
  renderMetrics(data);
  renderNodePlan(data);
  renderReductionPlan(data);
  renderRisks(data);
  renderHaGuide(data);
  if (isReverse) {
    renderReverseFormula(data);
    renderReversePlan(data);
    $("businessServerBlock").classList.add("hidden");
  } else {
    renderFormula(data);
    renderBusinessServerPlan(data);
    $("reversePlanBlock").classList.add("hidden");
    $("businessServerBlock").classList.remove("hidden");
  }
  renderTopology(data);
  const identitySummary = getPlanRoleIdentitySummary(data);
  $("placementDetails").innerHTML = `<div class="${identitySummary.complete ? "cn-placement-ok" : "cn-placement-error"}">${escapeAttr(identitySummary.text)}</div>` + renderCnPlacementSummary(data) + renderDnRebuildAudit(data) + renderReserveHostSummary(data) + renderTenantPlanningAudits(data) + renderGtmExpansionAudit(data)
    + `<div class="dn-failure-summary">${[...getDnFailureCoverage(data),...getDnTakeoverCapacity(data),...getDnHostPressure(data),...getPerformanceEvidence(data)].map(item=>`<div class="${item.error?"cn-placement-error":""}">${escapeAttr(item.text)}</div>`).join("")}</div>`;
  const fullPlacementHtml=$("placementDetails").innerHTML;
  const cnLoss=getCnHostLossReview(data);
  const failover=getFailoverReview(data);
  $("placementDetails").innerHTML=GoldenDBPlanningResultView.actions(getPlacementActionItems(data))+renderCnHostLossReview(data,cnLoss)+`<details id="fullPlacementDetails"><summary>完整身份、落位与恢复依据</summary>${fullPlacementHtml}</details>` + renderShardCandidateReviews(data) + renderJointCandidateReviews(data) + renderMeasuredCnCandidates(data) + renderFailoverReview(data,failover);
  bindCnPhysicalFilters($("placementDetails"),failover.cases);
  bindCnLossPages($("placementDetails"),cnLoss);
  $("essentialFormulaOutput").textContent=GoldenDBPlanningResultView.formula(data,getPlanServers(data).length)+'\n'+getProductionSummary(data);
  renderExcelExportSummary(data);
  renderRelationGraph(data);
  $("formulaOutput").textContent += "\n"+getProductionSummary(data);
}

function renderTenantEditors() {
  renderBusinessTenantEditor();
  renderReverseTenantEditor();
}

function renderComponentMachineEditor() {
  $("componentMachineGrid").innerHTML = componentServerDefinitions.map((definition) => {
    const prefix = `customer${definition.key.charAt(0).toUpperCase()}${definition.key.slice(1)}`;
    return `
      <article class="component-config-card" data-component-config="${definition.key}">
        <label class="component-config-toggle">
          <input id="${prefix}Enabled" type="checkbox">
          <span><strong>${definition.label}</strong><small>${definition.purpose}</small></span>
        </label>
        <div class="component-config-fields">
          <label class="field compact-field component-model-field">
            <span>国产服务器厂商 / 型号</span>
            <input id="${prefix}Model" placeholder="例如：客户提供的服务器型号">
          </label>
          <label class="field compact-field component-model-field">
            <span>CPU 厂商 / 型号</span>
            <input id="${prefix}CpuModel" value="国产 x86/ARM 处理器" placeholder="例如：海光，两路 32 核">
          </label>
          <label class="field compact-field">
            <span>CPU 架构</span>
            <select id="${prefix}Arch">
              <option value="x86_64">x86_64 国产平台</option>
              <option value="arm64">ARM64 国产平台</option>
              <option value="other">其他 / 待确认</option>
            </select>
          </label>
          <label class="field compact-field">
            <span>国产操作系统</span>
            <select id="${prefix}Os">
              <option value="kylin">银河麒麟</option>
              <option value="bclinux">BC-Linux for Euler</option>
              <option value="uos">统信 UOS</option>
              <option value="newstart">中兴新支点</option>
              <option value="other">其他 / 待确认</option>
            </select>
          </label>
          <label class="field compact-field">
            <span>CPU 路数</span>
            <input id="${prefix}Sockets" type="number" min="1" value="${definition.sockets}">
          </label>
          <label class="field compact-field">
            <span>总物理核</span>
            <input id="${prefix}Cores" type="number" min="1" value="${definition.cores}">
          </label>
          <label class="field compact-field">
            <span>内存 GB</span>
            <input id="${prefix}MemoryGb" type="number" min="1" value="${definition.memoryGb}">
          </label>
          <label class="field compact-field">
            <span>网络配置</span>
            <input id="${prefix}Network" value="2 x 10GbE" placeholder="例如：2 x 10GbE">
          </label>
          <label class="field compact-field">
            <span>系统盘 / RAID</span>
            <input id="${prefix}SystemDisk" value="2 x 480GB SATA RAID1" placeholder="例如：2 x 480GB SATA RAID1">
          </label>
          <label class="field compact-field">
            <span>单块数据盘 TB</span>
            <input id="${prefix}DataDiskTb" type="number" min="0.1" step="0.01" value="${definition.dataDiskTb}">
          </label>
          <label class="field compact-field">
            <span>数据盘数量</span>
            <input id="${prefix}DataDiskCount" type="number" min="1" value="${definition.dataDiskCount}">
          </label>
          <label class="field compact-field">
            <span>单机最大该组件实例</span>
            <input id="${prefix}MaxInstances" type="number" min="1" value="${definition.maxInstances}">
          </label>
        </div>
      </article>
    `;
  }).join("");
}

const storageProfileDefaults = {Mode:"legacy",Raid:"unknown",SpareDisks:0,FsReserveRatio:0,LogTb:0,IndexTb:0,TempTb:0,Watermark:.8,RecoveryMode:"unknown",RecoveryTb:0,RecoverySource:""};
function storageInputId(key,field) { return `businessStorage${key[0].toUpperCase()+key.slice(1)}${field}`; }

function initializeStorageControls() {
  const options = [["unknown","待确认"],["raid0","RAID0 / 单盘（无冗余）"],["raid5","RAID5"],["raid10","经典双副本 RAID10"]];
  const numeric = [["SpareDisks","独立热备盘数",0,2000,1],["FsReserveRatio","文件系统预留比例",0,.8,.01],
    ["LogTb","每主机日志预留 TB",0,"","any"],["IndexTb","每主机额外索引预留 TB",0,"","any"],
    ["TempTb","每主机临时空间预留 TB",0,"","any"],["Watermark","独立磁盘水位（0至1）",.01,1,.01]];
  $("customerServerConfig").insertAdjacentHTML("beforebegin",`<div id="businessStorageEditor"><div class="section-label">磁盘容量口径</div>${componentServerDefinitions.map(({key,label})=>`<details class="workload-options" data-business-storage="${key}"><summary>${label} 数据盘</summary>
    <label class="field"><span>容量口径</span><select id="${storageInputId(key,"Mode")}"><option value="legacy">旧口径（原始盘与统一预留）</option><option value="net">净容量（RAID 与空间预算）</option></select></label>
    <div class="grid-two" data-storage-fields="${key}"><label class="field"><span>数据盘 RAID</span><select id="${storageInputId(key,"Raid")}">${options.map(([v,l])=>`<option value="${v}">${l}</option>`).join("")}</select></label>
    ${numeric.map(([field,label,min,max,step])=>`<label class="field"><span>${label}</span><input id="${storageInputId(key,field)}" type="number" min="${min}" ${max===""?"":`max="${max}"`} step="${step}" value="${storageProfileDefaults[field]}"></label>`).join("")}${renderRecoveryWorkspaceFields(storageInputId(key,""))}</div></details>`).join("")}</div>`);
  componentServerDefinitions.forEach(({key})=>Object.entries(storageProfileDefaults).forEach(([field,value])=>{
    const id=storageInputId(key,field);inputs.push(id);defaults[id]=value;
  }));
}

function syncBusinessStorageFields() {
  const source=$("businessHostModelSource").value;
  componentServerDefinitions.forEach(({key})=>{
    const mode=$(storageInputId(key,"Mode"));
    const inactive=source!=="component"&&source!==key;
    mode.disabled=inactive;
    document.querySelector(`[data-storage-fields="${key}"]`).hidden=inactive||mode.value!=="net";
    for(const field of Object.keys(storageProfileDefaults).filter(f=>f!=="Mode")) $(storageInputId(key,field)).disabled=inactive||mode.value!=="net";
    syncRecoveryWorkspaceFields(storageInputId(key,""),!inactive&&mode.value==="net");
  });
}

function readBusinessStorageProfile(key) {
  return readStorageProfile(field=>$(storageInputId(key,field)).value);
}

function readStorageProfile(value) {
  const mode=value("Mode");
  if(!["legacy","net"].includes(mode)) throw new PlanningInputError("磁盘容量口径无效");
  if(mode==="legacy") return {mode};
  const recoveryMode=value("RecoveryMode");
  return {mode,recoveryMode,recoveryTb:["included","extra"].includes(recoveryMode)?workloadNumber(value("RecoveryTb"),"每主机恢复工作区TB",Number.MIN_VALUE):0,
    recoverySource:recoveryMode==="unknown"?"":String(value("RecoverySource")).trim(),raid:value("Raid"),spareDisks:workloadNumber(value("SpareDisks"),"独立热备盘数",0,true,2000),
    fsReserveRatio:workloadNumber(value("FsReserveRatio"),"文件系统预留比例",0,false,.8),
    logTb:workloadNumber(value("LogTb"),"每主机日志预留TB",0),indexTb:workloadNumber(value("IndexTb"),"每主机额外索引预留TB",0),
    tempTb:workloadNumber(value("TempTb"),"每主机临时空间预留TB",0),watermark:workloadNumber(value("Watermark"),"独立磁盘水位",.01,false,1)};
}

function initializeReverseStorageControls() {
  const numeric=[["DiskCount","数据盘总数（含热备）",1,2000,1,4],["DiskTb","单盘容量 TB",.01,"","any",2],
    ["SpareDisks","独立热备盘数",0,2000,1,0],["FsReserveRatio","文件系统预留比例",0,.8,.01,0],
    ["LogTb","每主机日志预留 TB",0,"","any",0],["IndexTb","每主机额外索引预留 TB",0,"","any",0],
    ["TempTb","每主机临时空间预留 TB",0,"","any",0],["Watermark","独立磁盘水位（0至1）",.01,1,.01,.8]];
  $("reverseDiskTb").closest("label").querySelector("span").textContent="每台原始数据盘总量 TB";
  $("reverseDiskTb").closest(".grid-two").insertAdjacentHTML("afterend",`<details id="reverseStorageEditor" class="workload-options"><summary>数据盘容量口径</summary>
    <label class="field"><span>容量口径</span><select id="reverseStorageMode"><option value="legacy">旧口径（原始盘与统一预留）</option><option value="net">净容量（RAID 与空间预算）</option></select></label>
    <div id="reverseStorageFields" class="grid-two"><label class="field"><span>数据盘 RAID</span><select id="reverseStorageRaid"><option value="unknown">待确认</option><option value="raid0">RAID0 / 单盘（无冗余）</option><option value="raid5">RAID5</option><option value="raid10">经典双副本 RAID10</option></select></label>
    ${numeric.map(([field,label,min,max,step,value])=>`<label class="field"><span>${label}</span><input id="reverseStorage${field}" type="number" min="${min}" ${max===""?"":`max="${max}"`} step="${step}" value="${value}"></label>`).join("")}${renderRecoveryWorkspaceFields("reverseStorage")}</div></details>`);
  const values={...storageProfileDefaults,...Object.fromEntries(numeric.map(([field,,,,,value])=>[field,value]))};
  Object.entries(values).forEach(([field,value])=>{const id="reverseStorage"+field;inputs.push(id);defaults[id]=value;});
}

function syncReverseStorageFields() {
  const net=$("reverseStorageMode").value==="net";
  $("reverseStorageFields").hidden=!net;
  $("reverseStorageFields").querySelectorAll("input,select").forEach(field=>{field.disabled=!net;});
  syncRecoveryWorkspaceFields("reverseStorage",net);
}

function renderRecoveryWorkspaceFields(prefix) {
  return `<label class="field"><span>每主机恢复工作区口径</span><select id="${prefix}RecoveryMode"><option value="unknown">未评估</option><option value="none">声明无需额外工作区</option><option value="included">已含在临时空间预算</option><option value="extra">独立额外工作区</option></select></label><label class="field"><span>每主机恢复工作区 TB</span><input id="${prefix}RecoveryTb" type="number" min="0" step="any" value="0"></label><label class="field"><span>预算依据（用户声明）</span><input id="${prefix}RecoverySource" value=""></label>`;
}

function syncRecoveryWorkspaceFields(prefix,enabled) {
  const mode=$(prefix+"RecoveryMode").value;
  for(const [field,active]of [["RecoveryTb",["included","extra"].includes(mode)],["RecoverySource",mode!=="unknown"]]) {
    const input=$(prefix+field);input.disabled=!enabled||!active;input.closest("label").classList.toggle("hidden",!enabled||!active);
  }
}

function renderBusinessTimingSelect(tenant, index, key, label) {
  const planned = tenant[key] === "planned";
  return `<label class="field compact-field"><span>${label}</span><select class="tenant-input" data-mode="business" data-index="${index}" data-key="${key}">
    <option value="current" ${planned ? "" : "selected"}>当前量 + 增长</option>
    <option value="planned" ${planned ? "selected" : ""}>目标期量（已含增长）</option>
  </select></label>`;
}

function renderReplicaFields(tenant,index,entry,effectiveType) {
  const reverse=entry==="reverse", environment=$("environmentType").value;
  const mode=$(reverse?"reverseDeploymentMode":"deploymentMode").value;
  const recommended=getReplicaCount(mode,effectiveType,environment);
  const following=tenant.followReplicaRecommendation===true;
  const attrs=`data-mode="${entry}" data-index="${index}"`;
  return `<div>
    <label class="field compact-field"><span>每分片副本数（含主副本）</span>
      <input class="tenant-input" ${attrs} data-key="replicaCount" type="number" min="1" value="${escapeAttr(tenant.replicaCount??"")}" ${following?"disabled":""}>
      <small>${following?"正在使用工具建议。上方保留手工草稿。":"手工方式保留当前输入。"} 当前模式建议 ${recommended} 个。</small>
    </label>
    <label class="toggle"><input class="tenant-input" ${attrs} data-key="followReplicaRecommendation" type="checkbox" ${following?"checked":""}><span>副本数跟随部署模式</span></label>
  </div>`;
}

function renderBusinessTenantEditor() {
  const globalShape = $("dbShape") ? $("dbShape").value : "distributed";
  $("businessTenantEditor").innerHTML = businessTenantSpecs.map((tenant, index) => {
    const effectiveType = globalShape === "centralized" ? "centralized" : tenant.type;
    const plannedData = tenant.businessDataBasis === "planned";
    const dataKey = plannedData ? "businessPlannedDataTb" : "dataTb";
    const groupDataKey = plannedData ? "businessPlannedDnGroupDataInput" : "dnGroupDataInput";
    return `
      <article class="tenant-editor-card" data-tenant-index="${index}" data-tenant-mode="business">
      <div class="tenant-editor-title">
        <strong>${escapeAttr(normalizeTenantName(tenant.name, index + 1))}</strong>
        <button class="ghost-btn icon-btn tenant-remove-btn" type="button" data-action="remove-business-tenant" data-index="${index}" ${businessTenantSpecs.length === 1 ? "disabled" : ""}>删除</button>
      </div>
      <label class="field compact-field">
        <span>租户名称</span>
        <input class="tenant-input" data-mode="business" data-index="${index}" data-key="name" value="${escapeAttr(tenant.name)}">
      </label>
      <label class="field compact-field tenant-deployment-field">
        <span>租户服务器策略</span>
        <select class="tenant-input" data-mode="business" data-index="${index}" data-key="deploymentStrategy">
          <option value="shared" ${getTenantDeploymentStrategy(tenant, index) === "shared" ? "selected" : ""}>复用现有服务器（允许按混部策略装箱）</option>
          <option value="dedicated" ${getTenantDeploymentStrategy(tenant, index) === "dedicated" ? "selected" : ""}>新增独立服务器（不与存量租户混部）</option>
        </select>
        <small>独立模式使用专属物理服务器资源池；共享模式仍受水位、反亲和和组件混部规则约束。</small>
      </label>
      ${renderPrimarySelector(tenant, index, "business")}
      ${renderWorkloadEditor(tenant, index)}
      <div class="grid-two">
        <label class="field compact-field">
          <span>租户形态</span>
          <select class="tenant-input" data-mode="business" data-index="${index}" data-key="type" ${globalShape === "centralized" ? "disabled" : ""}>
            <option value="distributed" ${effectiveType === "distributed" ? "selected" : ""}>分布式租户</option>
            <option value="centralized" ${effectiveType === "centralized" ? "selected" : ""}>集中式/单分片租户${globalShape === "centralized" ? "（全局锁定）" : ""}</option>
          </select>
        </label>
        ${tenant.workloadMode !== "split" ? `<label class="field compact-field">
          <span>峰值 SQL QPS</span>
          <input class="tenant-input" data-mode="business" data-index="${index}" data-key="qps" type="number" min="1" value="${escapeAttr(tenant.qps)}"><small>本租户每秒执行的 SQL 数。取同一峰段的 SQL 总次数 ÷ 秒数。</small>
        </label>` : ""}
        ${$("onlineSizingBasis").value!=="converted"&&tenant.workloadMode!=="split"?`<label class="field compact-field"><span>峰值数据库事务 TPS</span><input class="tenant-input" data-mode="business" data-index="${index}" data-key="transactionTps" type="number" min="0.01" step="any" value="${escapeAttr(tenant.transactionTps??"")}"><small>本租户每秒成功提交的数据库事务数。例：60 秒提交 6 万笔，填 1000。</small></label>`:""}
        ${$("onlineSizingBasis").value==="dual"&&tenant.workloadMode!=="split"?`
        <label class="field compact-field"><span>本租户主分片合计 · 本地 TPS</span><input class="tenant-input" data-mode="business" data-index="${index}" data-key="dnLocalTxnTps" type="number" min="0.01" step="any" value="${escapeAttr(tenant.dnLocalTxnTps??"")}"><small>汇总峰段各主分片的本地事务吞吐，按相同计数口径标定；勿直接复制应用 TPS。</small></label>
        <label class="field compact-field"><span>本租户主分片合计 · 本地 QPS</span><input class="tenant-input" data-mode="business" data-index="${index}" data-key="dnLocalQps" type="number" min="0.01" step="any" value="${escapeAttr(tenant.dnLocalQps??"")}"><small>采集同峰段 DN 执行量；含路由放大，勿直接复制 CN QPS。逐 Group 热点仍需压测。</small></label>`:""}
        ${renderBusinessTimingSelect(tenant,index,"businessDataBasis","数据容量时点")}
        ${!plannedData && tenant.businessCapacityProjection!=null ? `<div class="field compact-field"><small>交接专属口径：${escapeAttr(tenant.businessCapacityProjection.years)} 年，年增长 ${tenant.businessCapacityProjection.growthPercent===null?"不适用":escapeAttr(tenant.businessCapacityProjection.growthPercent)+"%"}。仅用于本租户数据，不改联机负载或其他租户。</small><button type="button" class="ghost-btn compact-btn" data-action="reset-business-capacity-projection" data-index="${index}">恢复本租户使用全局增长口径</button></div>` : ""}
        <label class="field compact-field">
          <span>${plannedData ? "目标期单份数据 TB（含索引、随副本日志）" : "当前表数据 TB"}</span>
          <input class="tenant-input" data-mode="business" data-index="${index}" data-key="${dataKey}" type="number" min="0.1" step="any" value="${escapeAttr(tenant[dataKey] ?? "")}">
          ${plannedData ? "<small>填写规划期单份净需求。副本和独立备份另算。</small>" : ""}
        </label>
        ${plannedData ? `<label class="field compact-field"><span>目标期容量覆盖年限（可空）</span>
          <input class="tenant-input" data-mode="business" data-index="${index}" data-key="businessPlannedDataYears" type="number" min="0" max="100" step="1" value="${escapeAttr(tenant.businessPlannedDataYears ?? "")}">
        </label>` : ""}
        <label class="field compact-field"><span>需求数据来源（可空）</span><input class="tenant-input" data-mode="business" data-index="${index}" data-key="businessDemandSource" maxlength="240" value="${escapeAttr(tenant.businessDemandSource ?? "")}" placeholder="容量表编号、监控时段或批次日志"></label>
        ${Object.prototype.hasOwnProperty.call(tenant,"businessDemandSources")?`<p class="field-help">${escapeAttr(GoldenDBBusinessDemandSources.describe(tenant))}。分项来源保留原归属，修改共用来源不会覆盖它们。</p>`:""}
        <details class="field"><summary>DN 容量细项（索引、日志和备份）</summary>
          ${[["dnIndexPercent","索引占表数据 %"],["dnTenantLogTb","随副本部署的日志 TB"],["dnExternalBackupTb","独立备份池净容量 TB"]].filter(([key])=>!plannedData || key==="dnExternalBackupTb").map(([key,label])=>`<label class="field"><span>${label}</span><input class="tenant-input" data-mode="business" data-index="${index}" data-key="${key}" type="number" min="0" step="any" value="${escapeAttr(tenant[key]??"")}"></label>`).join("")}
          <small>${plannedData ? "索引和随副本日志已含在目标期单份量中。" : "索引和日志留空时只算表数据。已在主机净磁盘预留中扣除的索引或日志不要再录。"}独立备份单列；若与 DN 同机，须在主机净空间另作预留。</small>
        </details>
        <label class="field compact-field"><span>DN负载口径</span><select class="tenant-input" data-mode="business" data-index="${index}" data-key="dnLoadMode"><option value="transaction-share" ${tenant.dnLoadMode!=='local'?'selected':''}>事务分摊假设（旧初算）</option><option value="local" ${tenant.dnLoadMode==='local'?'selected':''}>逐Group本地工作量（高级）</option></select></label>
        ${tenant.dnLoadMode!=='local'?`<label class="field compact-field">
          <span>DN 热点压力倍数（相对平均，1 为均匀假设）</span>
          <input class="tenant-input" data-mode="business" data-index="${index}" data-key="dnHotspotFactor" type="number" min="1" step="0.1" value="${escapeAttr(tenant.dnHotspotFactor ?? 1)}">
        </label>`:''}
        <label class="field compact-field">
          <span>DN 数据倾斜倍数（最大分片/平均，1 为均匀假设）</span>
          <input class="tenant-input" data-mode="business" data-index="${index}" data-key="dnDataSkewFactor" type="number" min="1" step="0.1" value="${escapeAttr(tenant.dnDataSkewFactor ?? 1)}">
        </label>
        <label class="field compact-field">
          <span>各 Group ${plannedData ? "目标期" : "当前"}数据 TB（可选，按 G1 起填写）</span>
          <input class="tenant-input" data-mode="business" data-index="${index}" data-key="${groupDataKey}" value="${escapeAttr(tenant[groupDataKey] ?? "")}" placeholder="[1.5, 0.5, 0.5, 0.5]">
          <small>各组之和须等于同一时点的单份量，含已录索引和随副本日志。</small>
        </label>
        ${tenant.dnLoadMode==='local'?`<label class="field compact-field"><span>DN本地工作量JSON（目标期，G1起；不用于自动规格求解）</span><input class="tenant-input" data-mode="business" data-index="${index}" data-key="dnLocalWorkloadInput" value="${escapeAttr(tenant.dnLocalWorkloadInput??'')}" placeholder="按填写说明准备groups或transactions映射"><button type="button" class="ghost-btn compact-btn" data-action="download-dn-local-template" data-index="${index}">下载当前租户本地负载模板</button></label>`:`<label class="field compact-field">
          <span>各Group事务分摊假设（可选；非DN本地实测，合计等于租户TPS）</span>
          <input class="tenant-input" data-mode="business" data-index="${index}" data-key="dnGroupTpsInput" value="${escapeAttr(tenant.dnGroupTpsInput ?? '')}" placeholder="[2000, 1000, 1000, 1000]">
        </label>`}
        <label class="field compact-field tenant-node-field ${tenant.workloadMode === "split" ? "hidden" : ""}">
          <span>CN 节点/单生产 AZ（${tenant.cnPerAzManual ? "手工" : "自动"}）</span>
          <div class="tenant-stepper">
            <button type="button" aria-label="减少 CN" data-action="adjust-business-cn" data-index="${index}" data-delta="-1">−</button>
            <input class="tenant-input" data-mode="business" data-index="${index}" data-key="cnPerAz" type="number" min="1" value="${tenant.cnPerAz}">
            <button type="button" aria-label="增加 CN" data-action="adjust-business-cn" data-index="${index}" data-delta="1">+</button>
            <button class="tenant-auto-btn" type="button" data-action="auto-business-cn" data-index="${index}">自动</button>
          </div>
        </label>
        ${effectiveType === "distributed" ? `
          <label class="field compact-field tenant-node-field">
            <span>DN Group 数（${tenant.dnLoadMode==='local'?"固定映射候选":tenant.minShardsManual ? "手工" : "自动"}）</span>
            <div class="tenant-stepper">
              <button type="button" aria-label="减少 DN Group" data-action="adjust-business-shards" data-index="${index}" data-delta="-1">−</button>
              <input class="tenant-input" data-mode="business" data-index="${index}" data-key="minShards" type="number" min="1" value="${tenant.minShards}">
              <button type="button" aria-label="增加 DN Group" data-action="adjust-business-shards" data-index="${index}" data-delta="1">+</button>
              <button class="tenant-auto-btn" type="button" ${tenant.dnLoadMode==='local'?'disabled title="本地映射须固定候选Group数"':''} data-action="auto-business-shards" data-index="${index}">自动</button>
            </div>
          </label>
        ` : ""}
        ${renderReplicaFields(tenant,index,"business",effectiveType)}
      </div>
      ${demandMode()?`<p class="peak-need" data-core-need="${index}" hidden></p>`:""}
      <details data-shard-editor="${index}" ${document.querySelector(`[data-shard-editor="${index}"]`)?.open ? "open" : ""}>
        <summary>大表与分片候选（可选）</summary>
        <p class="workload-help">用当前方案载入候选模板，填候选 Group 数、目标期逐组容量及分片键映射。重点大表可填总行数、逐组行数、不同键数和最大单键行数，水位采用有出处的项目值。详见下方填写说明。</p>
        <button type="button" class="ghost-btn compact-btn" data-action="load-shard-candidate-template" data-index="${index}">载入候选模板（覆盖编辑区）</button>
        <p data-shard-template-message="${index}" class="workload-help" aria-live="polite"></p>
        <label class="field"><span>分片候选资料 JSON</span><textarea class="tenant-input planning-json-input" data-mode="business" data-index="${index}" data-key="shardCandidateInput" rows="6" maxlength="65536" spellcheck="false">${escapeAttr(tenant.shardCandidateInput??"")}</textarea></label>
      </details>
    </article>
    `;
  }).join("");
}

function renderCnPerformanceRows(t, key) {
  const split = t.workloadMode === "split";
  const k = split ? t[`${key}BenchmarkMode`] === "instance" ? Number(t[`${key}BenchmarkRate`]) / Number(t[`${key}BenchmarkCores`]) : Number(t[`${key}CoreTps`]) : numberValue("singleCoreTps");
  const water = split ? t[`${key}CalibrationMode`] === "safe" ? 1 : Number(t[`${key}CpuLimit`]) : getCnWaterMultiplier();
  const safe = k * water;
  const splitDual = split && $("onlineSizingBasis").value==="dual";
  const qps = t[`${key}BenchmarkMode`]==="instance"
    ? Number(t[`${key}BenchmarkQps`]) / Number(t[`${key}BenchmarkCores`]) : Number(t[`${key}CoreQps`]);
  const showRate = rate => Number.isFinite(rate) && rate>0 && water>0 && water<=1 ? round(rate) : "待标定";
  return instanceCoreTiers.map(c=>`<tr><td>${c}C</td><td>${c*cnMemoryPerCoreGb}</td><td>${showRate(c*safe)}</td>${splitDual ? `<td>${showRate(c*qps*water)}</td>` : ""}</tr>`).join("");
}

function renderWorkloadEditor(t, index) {
  const defaults = {workloadMode:"single",cnSizingMode:"auto",dnSizingMode:"auto",cnCores:8,cnMemoryGb:32,dnCores:16,dnMemoryGb:64,onlineSqlPerTxn:$("sqlPerTxn").value||"",
    cnFailurePolicy:"audit",onlineCalibrationMode:"raw",batchCalibrationMode:"raw",
    onlineBenchmarkMode:"perCore",batchBenchmarkMode:"perCore",onlineBenchmarkRate:"",batchBenchmarkRate:"",
    onlineBenchmarkCores:"",batchBenchmarkCores:"",onlineBenchmarkMemoryGb:"",batchBenchmarkMemoryGb:"",
    onlineBenchmarkSource:"",batchBenchmarkSource:"",batchSqlTotal:"",batchSqlWindow:"",
    batchWindowCheck:false,batchEfficiency:"",batchLostCn:0,batchPauseMinutes:0,batchRetryRatio:0,
    onlineCoreTps:Number($("singleCoreTps").value)||50,onlineCpuLimit:Number($("cpuLimit").value)||0.7,onlineGrowth:Number($("transactionGrowthFactor").value)||1,onlineCount:0,
    batchRateMode:"qps",batchRate:"",batchSqlPerTxn:"",batchCoreTps:"",batchCpuLimit:0.7,batchGrowth:1,batchCount:0,
    batchSizingMode:"auto",batchCores:16,batchMemoryGb:64,batchAmount:"",batchWindow:"",jointDnTps:0};
  Object.entries(defaults).forEach(([k,v])=>{if(t[k]===undefined)t[k]=v;});
  const splitDual = $("onlineSizingBasis").value === "dual" && t.workloadMode === "split";
  const batchBasis = ["work", "sqlWindow"].includes(t.batchRateMode) ? "volume" : "peak";
  const dualBatchBasis = t.batchDualBasis ?? batchBasis;
  t.batchInputBasis = batchBasis;
  for (const prefix of ["cn", "batch"]) {
    if (t[`${prefix}Preset`] !== "custom") t[`${prefix}Preset`] = instanceCoreTiers.includes(Number(t[`${prefix}Cores`])) && Number(t[`${prefix}MemoryGb`]) === Number(t[`${prefix}Cores`]) * 4 ? String(t[`${prefix}Cores`]) : "custom";
  }
  const input=(key,label,min=1,step="any")=>`<label class="field"><span>${label}</span><input class="tenant-input" data-mode="business" data-index="${index}" data-key="${key}" type="number" min="${min}" step="${step}" ${["cnCores","dnCores","batchCores"].includes(key)?'list="instanceCoreTiers"':""} value="${escapeAttr(t[key]??"")}"></label>`;
  const select=(key,label,options)=>`<label class="field"><span>${label}</span><select class="tenant-input" data-mode="business" data-index="${index}" data-key="${key}">${options.map(([v,l])=>`<option value="${v}" ${t[key]===v?"selected":""}>${l}</option>`).join("")}</select></label>`;
  if(demandMode()&&t.workloadMode!=="split")return `<div class="workload-settings demand-spec">
    ${renderBusinessTimingSelect(t,index,"businessOnlineLoadBasis","业务峰值时点")}
    <details data-peak-spec="${index}" ${document.querySelector('[data-peak-spec="'+index+'"]')?.open?"open":""}>
      <summary>实例规格 · CN ${escapeAttr(t.cnCores)}C / ${escapeAttr(t.cnMemoryGb)} GB · DN ${escapeAttr(t.dnCores)}C / ${escapeAttr(t.dnMemoryGb)} GB</summary>
      <div class="grid-two">${input("cnCores","单 CN 物理核",1,"1")}${input("cnMemoryGb","单 CN 内存 GB")}
      ${input("dnCores","单 DN 物理核",1,"1")}${input("dnMemoryGb","单 DN 内存 GB")}</div>
      <small>候选规格可编辑。节点初始数量按每个生产 AZ 至少两个 CN、分片按容量计算，均不保证吞吐。</small>
    </details></div>`;
  const modeOptions=[["auto","自动推荐"],["manual","手动指定"]];
  const presets = [["custom","自定义"], ...instanceCoreTiers.map(c=>[String(c),`${c}C / ${c*4}GB`])];
  const calibrationOptions=[["raw","未含安全余量"],["safe","已含安全余量"]];
  const performanceTiers = (key, unit) => {
    return `<details class="workload-options"><summary>CN 规格与性能初算</summary><p class="workload-help">4GB/物理核；按当前标定线性折算，跨规格性能未经验证。超出宿主机可用资源时不能落位。</p><table><thead><tr><th>物理核</th><th>内存 GB</th><th>单 CN 安全初算 ${unit}</th>${splitDual?"<th>单 CN 安全初算 QPS</th>":""}</tr></thead><tbody data-cn-performance="${key}" data-index="${index}">${renderCnPerformanceRows(t,key)}</tbody></table></details>`;
  };
  const advanced = (key, label, content) => {
    const previous = document.querySelector(`details[data-workload-options="${key}"][data-index="${index}"]`);
    return `<details class="workload-options" data-workload-options="${key}" data-index="${index}" ${previous?.open ? "open" : ""}><summary>${label}</summary><div class="grid-two">${content}</div></details>`;
  };
  const calibration = (key, label, unit) => `${select(`${key}BenchmarkMode`,`${label}能力标定输入`,[["perCore","每核标定"],["instance","整实例实测折算"]])}
    ${t[`${key}BenchmarkMode`] === "instance"
      ? input(`${key}BenchmarkRate`,`${label}标定实例吞吐（${unit}）`,0.001)+input(`${key}BenchmarkCores`,`${label}标定实例物理核`,1,"1")+input(`${key}BenchmarkMemoryGb`,`${label}标定实例内存 GB`)
      : input(`${key}CoreTps`,`${label}每核 ${unit}（独立标定）`,0.001)}
    ${splitDual ? t[`${key}BenchmarkMode`] === "instance"
      ? input(`${key}BenchmarkQps`,`${label}同规格单实例 SQL QPS`,0.001)
      : input(`${key}CoreQps`,`${label}每核 SQL QPS（独立标定）`,0.001) : ""}
    <label class="field"><span>${label}标定来源 / 机型 / SQL 模型</span><input class="tenant-input" data-mode="business" data-index="${index}" data-key="${key}BenchmarkSource" value="${escapeAttr(t[`${key}BenchmarkSource`] ?? "")}"></label>`;
  return `<div class="workload-settings">
    ${select("workloadMode","CN 业务场景",[["single","单场景（兼容原方案）"],["split","在线 + 跑批（同租户独立CN）"]])}
    ${renderBusinessTimingSelect(t,index,"businessOnlineLoadBasis","联机负载时点")}
    <small>选择时点后核对同组 TPS 和 SQL QPS。非混跑场景下，DN 本地峰值采用同一时点。</small>
    ${select("onlineEvidenceState","在线能力资料",[["provided","已有输入数值（仍需核验依据）"],["unknown","标定待采集，暂停规格计算"]])}
    ${t.workloadMode==="split"?select("batchEvidenceState","跑批能力资料",[["provided","已有输入数值（仍需核验依据）"],["unknown","标定待采集，暂停规格计算"]]):""}
    ${t.onlineEvidenceState==='unknown'||(t.workloadMode==='split'&&t.batchEvidenceState==='unknown')?'<p class="common-collection">待采集：准确版本/机型、实例核数与内存、SQL/事务模型、数据量、并发、持续时间、P99、错误率、吞吐及是否已含安全余量。可从压测报告和监控获取；业务量不能替代能力标定。已填参数保留，补齐后选择已有数值继续。</p>':''}
    ${select("cnFailurePolicy","生产 CN 故障规划",[["audit","原方案（故障红线校验）"],["required","N+1（故障后完整承载）"],["normal","正常峰值（故障仅提示）"]])}
    <div class="grid-two">${select("cnSizingMode",t.workloadMode==="split"?"在线单CN规格":"单CN规格",modeOptions)}
      ${select("dnSizingMode","单DN实例规格（非整机）",modeOptions)}
      ${t.cnSizingMode==="manual"?select("cnPreset","CN规格档位",presets)+input("cnCores","单CN物理核",1,"1")+input("cnMemoryGb","单CN内存GB"):""}
      ${t.dnSizingMode==="manual"?input("dnCores","单DN物理核",1,"1")+input("dnMemoryGb","单DN内存GB"):""}</div>
    ${performanceTiers("online","TPS")}
    ${t.workloadMode==="split"?`<h4>在线 CN</h4><div class="grid-two">
      ${input("qps","在线峰值 SQL QPS",1,"1")}
      ${splitDual ? input("transactionTps","在线峰值数据库事务 TPS",0.001) : input("onlineSqlPerTxn","在线每数据库事务平均 SQL 执行次数")}
      </div><p class="workload-help">${splitDual ? "从同一峰段采集已提交事务数和 SQL 执行次数，各除采样秒数。每个生产 AZ 独立满足两项需求。"
        : "在线 TPS = 在线 QPS ÷ 在线每事务 SQL 次数；每个生产 AZ 独立满足完整需求。"}</p>
      <h5>在线处理能力（同业务模型压测）</h5><div class="grid-two">
      ${calibration("online","在线","TPS")}
      ${select("onlineCalibrationMode","在线标定口径",calibrationOptions)}
      ${t.onlineCalibrationMode==="safe"?"":input("onlineCpuLimit","在线CPU水位（0至1）",0.01)}</div>
      ${advanced("online","在线增长与数量设置",(t.businessOnlineLoadBasis==="planned" ? "" : input("onlineGrowth","在线年增长倍数（1.5 = 年增50%）"))+input("onlineCount","在线CN/生产AZ（0自动）",0,"1"))}
      <h4>跑批 CN</h4><div class="grid-two">
      ${renderBusinessTimingSelect(t,index,"businessBatchLoadBasis","跑批负载时点")}
      ${splitDual ? `<label class="field"><span>跑批主输入口径</span>
        <select class="tenant-input" data-mode="business" data-index="${index}" data-key="batchDualBasis">
          <option value="peak" ${dualBatchBasis==="peak"?"selected":""}>同峰段 TPS 与 QPS</option>
          <option value="volume" ${dualBatchBasis==="volume"?"selected":""}>总次数与总窗口</option>
        </select></label>
        ${dualBatchBasis==="volume"
          ? input("batchTransactionTotal","窗口内需完成的事务次数",1,"1")+input("batchDualSqlTotal","窗口内需完成的 SQL 次数",1,"1")+input("batchDualWindow","目标总窗口（小时）",0.001)
          : input("batchTargetTps","跑批峰值事务 TPS",0.001)+input("batchTargetQps","跑批峰值 SQL QPS",0.001)}` : `
      ${select("batchInputBasis","跑批主输入口径",[["peak","峰值速率"],["volume","总工作量 + 总窗口"]])}
      ${select("batchRateMode",batchBasis==="peak"?"峰值速率单位":"总工作量单位",batchBasis==="peak"?[["qps","SQL QPS"],["tps","事务 TPS"]]:[["sqlWindow","SQL执行总次数"],["work","业务处理总量"]])}
      ${t.batchRateMode==="sqlWindow"?input("batchSqlTotal","SQL执行总次数（非行数或模板数）")+input("batchSqlWindow","目标总窗口（小时，停顿另计）",0.001):t.batchRateMode==="work"?input("batchAmount","业务处理总量")+input("batchWindow","目标总窗口（小时，停顿另计）",0.001):input("batchRate","跑批目标 "+(t.batchRateMode==="qps"?"SQL QPS":"TPS"))}
      ${["qps","sqlWindow"].includes(t.batchRateMode)?input("batchSqlPerTxn","跑批每数据库事务平均 SQL 执行次数"):""}`}
      </div><p class="workload-help">${splitDual ? "TPS 与 QPS 分别按各自标定计算。总次数按批次和任务日志统计，除以总窗口得到平均需求；窗口校验另计效率、停顿和重试。" : t.batchRateMode==="sqlWindow"?"总执行次数 ÷（总窗口小时 × 3600）得到窗口平均 QPS，再除以跑批每事务 SQL 次数得到 TPS；平均值不代表峰值。":t.batchRateMode==="work"?"处理总量与能力标定必须采用相同业务单位，例如笔或户；总量 ÷（总窗口小时 × 3600）得到每秒处理目标，不能直接当作数据库 TPS。":t.batchRateMode==="tps"?"直接使用跑批数据库事务 TPS，不再除以在线或跑批 SQL 次数。":"跑批 TPS = 跑批 QPS ÷ 跑批每事务 SQL 次数。此事务口径独立于在线，不能直接沿用在线参数。"}</p>
      <h5>跑批处理能力（独立压测，不由业务量推算）</h5><div class="grid-two">
      ${calibration("batch","跑批",splitDual||t.batchRateMode!=="work"?"TPS":"业务单位/秒")}
      ${select("batchCalibrationMode","跑批标定口径",calibrationOptions)}
      ${t.batchCalibrationMode==="safe"?"":input("batchCpuLimit","跑批CPU水位（0至1）",0.01)}</div>
      <p class="workload-help">整实例实测折算：实例吞吐 ÷ 物理核数 = 每核能力。CPU 水位 0.7 表示按 70% 规划；已含安全水位时不再乘 0.7。缺少独立标定时不能可靠推算跑批 CN 数量，来源填写不等于实测已核验。</p>
      ${advanced("batch","跑批增长、规格与数量设置",`${t.businessBatchLoadBasis==="planned" ? "" : input("batchGrowth","跑批年增长倍数（1.5 = 年增50%）")}
      ${input("batchCount","跑批CN/生产AZ（0自动）",0,"1")}${select("batchSizingMode","跑批单CN规格",modeOptions)}
      ${t.batchSizingMode==="manual"?select("batchPreset","跑批CN规格档位",presets)+input("batchCores","跑批单CN物理核",1,"1")+input("batchMemoryGb","跑批单CN内存GB"):""}
      `)}
      ${performanceTiers("batch",splitDual||t.batchRateMode!=="work"?"TPS":"业务单位/秒")}
      <h5>共享 DN 负载</h5>
      ${splitDual ? `<div class="grid-two">${input("jointDnLocalTps","目标期重叠窗口 DN 本地事务 TPS",0.001)}
        ${input("jointDnLocalQps","目标期重叠窗口 DN 本地 SQL QPS",0.001)}
        <label class="field"><span>重叠采样来源（报告与时间段）</span><input class="tenant-input" data-mode="business" data-index="${index}" data-key="jointDnSource" value="${escapeAttr(t.jointDnSource??"")}"></label></div>
        <p class="workload-help">同一重叠窗口内汇总本租户各主 Group 的执行量。填目标期数据，无需再次加增长。缺项时只给容量排布。分布式租户的 GTM 操作量须另按实际 Group 采集。</p>`
        : `<div class="grid-two">${input("jointDnTps","共享DN等效规划TPS（0未评估）",0)}</div>
          <p class="workload-help">填写与混合 SQL 标定口径一致的等效规划 TPS。0 表示共享负载待评估。</p>`}
      ${splitDual && dualBatchBasis==="volume" ? "<h5>跑批窗口与故障余量</h5>"
        : !splitDual && batchBasis==="volume" ? `<label class="toggle"><input type="checkbox" class="tenant-input" data-mode="business" data-index="${index}" data-key="batchWindowCheck" ${t.batchWindowCheck?"checked":""}><span>跑批窗口与故障余量校验</span></label>` : ""}
      ${(splitDual ? dualBatchBasis==="volume" : batchBasis==="volume" && t.batchWindowCheck) ? `<div class="grid-two">${input("batchEfficiency","线性初算折减系数（0至1）",0.001)}${input("batchLostCn","整个窗口不可用CN数",0,"1")}${input("batchPauseMinutes","窗口内总停顿分钟",0)}${input("batchRetryRatio","额外重试工作量比例",0)}</div>` : ""}`:""}
    </div>`;
}

function renderReverseTenantEditor() {
  const template=GoldenDBVersionCapabilities.PLANNING_PRODUCTS[$("planningProduct").value];
  const mode=template?.model?template.mode:null;
  const locked=mode==="centralized"||mode==="distributed";
  $("reverseTenantEditor").innerHTML = reverseTenantSpecs.map((tenant, index) => {
    const effectiveType=getReverseTenantType(tenant,mode);
    return `
    <article class="tenant-editor-card" data-tenant-index="${index}" data-tenant-mode="reverse">
      <div class="tenant-editor-title">
        <strong>${escapeAttr(normalizeTenantName(tenant.name, index + 1))}</strong>
        <button class="ghost-btn icon-btn tenant-remove-btn" type="button" data-action="remove-reverse-tenant" data-index="${index}" ${reverseTenantSpecs.length === 1 ? "disabled" : ""}>删除</button>
      </div>
      <label class="field compact-field">
        <span>租户名称</span>
        <input class="tenant-input" data-mode="reverse" data-index="${index}" data-key="name" value="${escapeAttr(tenant.name)}">
      </label>
      <label class="field compact-field tenant-deployment-field">
        <span>租户服务器策略</span>
        <select class="tenant-input" data-mode="reverse" data-index="${index}" data-key="deploymentStrategy">
          <option value="shared" ${getTenantDeploymentStrategy(tenant, index) === "shared" ? "selected" : ""}>复用现有服务器（允许按混部策略装箱）</option>
          <option value="dedicated" ${getTenantDeploymentStrategy(tenant, index) === "dedicated" ? "selected" : ""}>新增独立服务器（不与存量租户混部）</option>
        </select>
        <small>独立模式仍计入客户服务器总量，并进行资源池容量红线检查。</small>
      </label>
      ${renderPrimarySelector(tenant, index, "reverse")}
      <label class="field compact-field">
        <span>磁盘数据需求</span>
        <select class="tenant-input" data-mode="reverse" data-index="${index}" data-key="storageDemandMode">
          <option value="unknown" ${(tenant.storageDemandMode ?? "unknown") === "unknown" ? "selected" : ""}>未评估</option>
          <option value="explicit" ${tenant.storageDemandMode === "explicit" ? "selected" : ""}>规划单份数据量</option>
        </select>
      </label>
      ${tenant.storageDemandMode === "explicit" ? renderReverseDataTimeFields(tenant,index) : ""}
      <div class="grid-two">
        <label class="field compact-field">
          <span>租户形态</span>
          <select class="tenant-input" data-mode="reverse" data-index="${index}" data-key="type" ${locked?"disabled":""}>
            <option value="distributed" ${effectiveType === "distributed" ? "selected" : ""}>分布式租户</option>
            <option value="centralized" ${effectiveType === "centralized" ? "selected" : ""}>集中式/单分片租户</option>
          </select>
          ${locked?"<small>所选模板固定形态。切回混合模板可继续原租户草稿。</small>":""}
        </label>
        <label class="field compact-field">
          <span>CN/AZ</span>
          <input class="tenant-input" data-mode="reverse" data-index="${index}" data-key="cnPerAz" type="number" min="1" value="${tenant.cnPerAz}">
        </label>
        <label class="field compact-field">
          <span>分片数${effectiveType==="centralized"?"（当前按 1 算）":""}</span>
          <input class="tenant-input" data-mode="reverse" data-index="${index}" data-key="shardCount" type="number" min="1" value="${escapeAttr(tenant.shardCount??"")}" ${effectiveType==="centralized"?"disabled":""}>
        </label>
        ${renderReplicaFields(tenant,index,"reverse",effectiveType)}
        <label class="field compact-field">
          <span>CN规格 CPU核</span>
          <input class="tenant-input" data-mode="reverse" data-index="${index}" data-key="cnCores" type="number" min="1" value="${tenant.cnCores}">
        </label>
        <label class="field compact-field">
          <span>CN规格 内存GB</span>
          <input class="tenant-input" data-mode="reverse" data-index="${index}" data-key="cnMemoryGb" type="number" min="1" value="${tenant.cnMemoryGb}">
        </label>
        <label class="field compact-field">
          <span>DN规格 CPU核</span>
          <input class="tenant-input" data-mode="reverse" data-index="${index}" data-key="dnCores" type="number" min="1" value="${tenant.dnCores}">
        </label>
        <label class="field compact-field">
          <span>DN规格 内存GB</span>
          <input class="tenant-input" data-mode="reverse" data-index="${index}" data-key="dnMemoryGb" type="number" min="1" value="${tenant.dnMemoryGb}">
        </label>
      </div>
    </article>
  `;
  }).join("");
}

function renderReverseDataTimeFields(tenant,index) {
  const basis=tenant.dataTimeBasis??"planned";
  const input=(key,label,value,min=0,step="any",max="")=>`<label class="field compact-field"><span>${label}</span><input class="tenant-input" data-mode="reverse" data-index="${index}" data-key="${key}" type="number" min="${min}" step="${step}" ${max===""?"":`max="${max}"`} value="${escapeAttr(tenant[key]??value)}"></label>`;
  const group=(key,label)=>`<label class="field compact-field"><span>${label}</span><input class="tenant-input" data-mode="reverse" data-index="${index}" data-key="${key}" value="${escapeAttr(tenant[key]??"")}"></label>`;
  return `<label class="field compact-field"><span>数据时点口径</span><select class="tenant-input" data-mode="reverse" data-index="${index}" data-key="dataTimeBasis"><option value="planned" ${basis==="planned"?"selected":""}>规划量（已含增长）</option><option value="current" ${basis==="current"?"selected":""}>当前量 + 年增长 + 年限</option></select></label>${basis==="current"
    ? input("currentDataTb","当前单份数据 TB（不含副本）",1)+input("dataGrowthFactor","数据年增长倍数（1=不增长）",1,1)+input("dataYears","数据规划年限（0至100）",3,0,"1",100)+group("currentDnGroupDataInput","各Group当前数据TB（可选JSON数组，合计等于当前单份数据量）")
    : input("plannedDataTb","规划单份数据 TB（含已规划增长，不含副本）","")+input("plannedDataYears","规划量覆盖年限（可空，0至100）","",0,"1",100)+group("dnGroupDataInput","逐Group规划数据TB（可选JSON数组，合计等于单份数据量）")}`;
}

function syncParameterPanels() {
  const isReverse = $("designModule").value === "reverse";
  $("businessParams").classList.toggle("hidden", isReverse);
  $("reverseParams").classList.toggle("hidden", !isReverse);
  $("reversePlanBlock").classList.toggle("hidden", !isReverse);
  $("businessServerBlock").classList.toggle("hidden", isReverse);
  syncBusinessServerConfigPanel();
  syncResourceReductionControls();
}

function syncResourceReductionControls() {
  ["business", "reverse"].forEach((prefix) => {
    const poc = $("environmentType").value === "poc";
    const densityEnabled = !poc || $(`${prefix}DensityEnabled`).checked;
    $(`${prefix}PocDensitySettings`).classList.toggle("hidden", !poc);
    $(`${prefix}DensityEnabled`).disabled = !poc;
    for (const suffix of ["PocCnLimit", "PocDnLimit", "PocTenantCnLimit"]) {
      $(`${prefix}${suffix}`).disabled = !poc || !densityEnabled;
    }
    const tenantLimitInput = $(`${prefix}MaxTenantDnPerServer`);
    tenantLimitInput.disabled = !$(`${prefix}AllowShardColocation`).checked || !densityEnabled;
    const defaultLimit = prefix === "business"
      ? ($("businessServerConfigMode").value === "customer" && $(componentInputId("dn", "Enabled")).checked
        ? Number($(componentInputId("dn", "MaxInstances")).value)
        : componentServerDefinitions.find((item) => item.key === "dn").maxInstances)
      : Number($("reverseMaxDnPerServer").value);
    const machineLimit = poc ? (densityEnabled ? (Number($(`${prefix}PocDnLimit`).value) || defaultLimit) : planningLimits.instances) : defaultLimit;
    tenantLimitInput.max = String(machineLimit);
    const configured = Number(tenantLimitInput.value);
    const status = $(`${prefix}DnDensityStatus`);
    if (!status) return;
    if (!densityEnabled || !$(`${prefix}AllowShardColocation`).checked) {
      status.className = "density-status valid";
      status.textContent = !densityEnabled
        ? "POC 实例数量限制已关闭；资源水位、租户隔离、同 Group 副本跨机及浏览器规模保护仍生效。"
        : "同租户 DN 共宿已关闭：每台最多 1 个该租户 DN，仍校验资源与副本隔离。";
      return;
    }
    const valid = Number.isSafeInteger(configured) && configured >= 1 && Number.isSafeInteger(machineLimit) && machineLimit >= 1 && configured <= machineLimit;
    status.className = `density-status ${valid ? "valid" : "invalid"}`;
    status.textContent = valid
      ? `密度校验通过：单机同租户 DN 上限 ${configured} ≤ 当前 DN 机型单机总实例上限 ${machineLimit}。`
      : `密度校验不通过：单机同租户 DN 上限 ${configured} > 当前 DN 机型单机总实例上限 ${machineLimit}，请修改后重新计算。`;
  });
}

function syncBusinessServerConfigPanel() {
  const customerMode = $("businessServerConfigMode").value === "customer";
  $("customerServerConfig").classList.toggle("hidden", !customerMode);
  componentServerDefinitions.forEach(({ key }) => {
    const enabled = customerMode && $(componentInputId(key, "Enabled")).checked;
    const card = document.querySelector(`[data-component-config="${key}"]`);
    if (!card) return;
    card.classList.toggle("component-config-inactive", !enabled);
    card.querySelectorAll(".component-config-fields input, .component-config-fields select").forEach((field) => {
      field.disabled = !enabled;
    });
  });
}

function getPlanShapeLabel(data){
  const shape=data.deploymentShape??(Number.isInteger(data.distributedTenants)&&Number.isInteger(data.businessTenants)
    ?GoldenDBVersionCapabilities.effectiveDeploymentShape(data.distributedTenants,data.businessTenants):data.shape);
  return shape==="mixed"?"集中式 + 分布式（混合）":shapeLabels[shape];
}

// The selected professional plan may differ from the earlier quick handoff.
function getPlanReviewSummary(data, production = getProductionReport(data), redlines = getResourceReductionRedlines(data)) {
  const notice = GoldenDBPlanningWizard.specialReviewFor(data.mode);
  const stage = GoldenDBPlanningWizard.deliveryStage({reportStatus:production.status,
    redlines:redlines.length, special:!!notice});
  return {
    stage, notice, gate:production.status, count:redlines.length,
    scopeRows:notice ? [["组网专项", "须专项评审", notice]] : [],
    redlineRow:["红线结论", redlines.length ? "未通过（" + redlines.length + " 项）" : "通过", redlines.length ? redlines[0] : "当前落位未触发硬红线"]
  };
}

function getPlanReviewStage(data, production = getProductionReport(data)) {
  return getPlanReviewSummary(data, production).stage;
}

function renderPlanReview(review) {
  const box = $("summaryReview"), note = $("summarySpecial");
  box.hidden = !review;
  box.dataset.blocked = String(review?.stage === "阻断");
  $("summaryChecks").textContent = review ? "当前方案 · 生产设计门禁 " + review.gate + " · 架构红线 " + review.count + " 项" : "";
  note.hidden = !review?.notice;
  note.textContent = review?.notice || "";
}

function renderSummary(data) {
  const review = getPlanReviewSummary(data);
  renderPlanReview(review);
  $("summaryDeliveryStage").textContent = review.stage;
  $("summaryMode").textContent = modeLabels[data.mode];
  $("summaryShape").textContent = `${data.product.label} · ${data.product.targetVersion||"版本未绑定"} · ${getPlanShapeLabel(data)}`;
  $("summaryCn").textContent = String(data.totalCn);
  $("summaryShard").textContent = String(data.shardCount);
  $("topologySubtitle").textContent = modeLabels[data.mode] + " · " + modeSubtitles[data.mode];
}

function renderMetrics(data) {
  $("cnPerAz").textContent = data.totalCn;
  $("tenantCount").textContent = data.businessTenants;
  $("shardCount").textContent = data.shardCount;
  $("replicasPerShard").textContent = data.replicasPerShard;
  $("dnInstances").textContent = data.dnInstances;
}

function formatComponentMachineLine(sizing, key) {
  const spec = sizing.componentSpecs[key];
  const requirement = sizing.requirements[key];
  const role = getComponentPlacementLabel(sizing.componentLayout, key);
  return `${spec.sourceLabel}：${spec.model}，${spec.cpuModel}，${spec.sockets} 路 / ${spec.cores} 总物理核 / ${spec.memoryGb}GB；${spec.network}；系统盘 ${spec.systemDisk}；原始数据盘 ${spec.dataDiskTb}TB × ${spec.dataDiskCount}（合计 ${round(spec.diskTb)}TB）。单机最多 ${spec.maxInstances} 个实例；独立部署口径 ${requirement.servers} 台，当前为${role}。${formatDiskCapacity(spec,sizing.reserveRatio)}`;
}

function getComponentPlacementLabel(layout, key) {
  if (layout === "gtmMgrMixed" && ["gtm", "management"].includes(key)) return "GTM + 管理节点合设";
  if (layout === "cnDnMixed" && ["cn", "dn"].includes(key)) return "CN + DN 合设";
  if (layout === "cnDnGtmMgrMixed" && ["cn", "dn"].includes(key)) return "CN + DN 合设主机组";
  if (layout === "cnDnGtmMgrMixed" && ["gtm", "management"].includes(key)) return "GTM + 管理节点合设主机组";
  if (layout === "allMixed") return "四类组件混合部署";
  return "独立部署";
}

function getDeploymentArchitectureText(sizing) {
  if (sizing.componentLayout === "gtmMgrMixed") {
    return `CN 独立 ${sizing.cnServers} 台 + DN 独立 ${sizing.dnServers} 台 + GTM/管理合设 ${sizing.gtmManagementHostServers} 台`;
  }
  if (sizing.componentLayout === "cnDnMixed") {
    return `CN/DN 合设 ${sizing.cnDnHostServers} 台 + GTM 独立 ${sizing.gtmServers} 台 + 管理独立 ${sizing.managementServers} 台`;
  }
  if (sizing.componentLayout === "cnDnGtmMgrMixed") {
    return `CN/DN 合设 ${sizing.cnDnHostServers} 台 + GTM/管理合设 ${sizing.gtmManagementHostServers} 台`;
  }
  if (sizing.componentLayout === "allMixed") {
    return `CN/DN/GTM/管理全混布 ${sizing.allComponentHostServers} 台`;
  }
  return `CN ${sizing.cnServers} 台 + DN ${sizing.dnServers} 台 + GTM ${sizing.gtmServers} 台 + 管理 ${sizing.managementServers} 台`;
}

// Aggregate DN instances by tenant; the maximum replica count is only a displayed maximum.
function formatDnInstanceSummary(data) {
  const terms=data.tenantPlans.map(t=>`${displayTenantKey(getTenantKey(t),data.tenantPlans)} ${t.shardCount}×${t.replicasPerShard}`);
  const total=data.tenantPlans.reduce((sum,t)=>sum+t.shardCount*t.replicasPerShard,0);
  return `逐租户 SUM(Group × 副本) = ${terms.join(" + ")} = ${total} 个DN实例`;
}

function renderNodePlan(data) {
  const rows = data.reverse ? [
    ["设计模式", `${environmentLabels[data.environment]} · ${goalLabels[data.goal]} · ${data.componentLayoutLabel}`],
    ["服务器资源", `${data.serverCount} 台 ${getServerTypeLabel(data.serverType)}，每台 ${data.cpuCores}C/${data.memoryGb}GB/${data.diskTb}TB，预留 ${round(data.reserveRatio * 100)}%。`],
    ["CN 计算节点", `各中心规划 ${formatSiteCnCounts(data)}，总计 ${data.totalCn} 个；${data.environment === "production" ? "按项目策略限制同租户单机 CN 数；另验故障余量" : `单机最多 ${data.maxCnPerServer} 个 CN`}。`],
    ["CN 租户部署", `${data.resourceReduction.cnTenantPlacementLabel}；${data.resourceReduction.configuredCnTenantPlacement === "auto" ? "由环境自动选择" : "用户手工指定"}。`],
    ["DN 数据节点", `${formatDnInstanceSummary(data)}；Group总数 ${data.shardCount}，最大每Group副本 ${data.replicasPerShard}（最大值不参与总数相乘）；单机最多 ${data.maxDnPerServer} 个 DN。`],
    ["DN 租户部署", `${data.resourceReduction.dnTenantPlacementLabel}；单机同租户上限 ${data.resourceReduction.maxTenantDnPerServer}，同一 Group 副本强制跨主机。`],
    ["GTM", `${data.gtmBinding.label}；${data.gtmBinding.groupCount} Group × ${data.gtmReplicasPerGroup} 副本 = ${data.gtmNodes} 个 GTM 实例${data.configuredGtmReplicasPerGroup ? "（手工指定）" : "（自动推荐）"}。`],
    ["GTM 部署亲和", `${data.gtmAffinityLabel}；${data.componentSizing.note}`],
    ["管理节点", `${data.managementNodes} 个；当前环境建议 ${data.recommendedManagementNodes} 个。${data.environment === "production" ? "生产按 HA 管理面规划。" : "POC 可简化，建议保留恢复验证能力。"}`],
    ["控制面核对", `管理实际落位 ${data.controlPlaneAudit.actualManagementNodes}/${data.controlPlaneAudit.requestedManagementNodes}；GTM 实际落位 ${data.controlPlaneAudit.actualGtmNodes}/${data.controlPlaneAudit.requestedGtmNodes}。`],
    ["资源结论", `${data.resourceState}：当前组合预计需要 ${data.requiredServerCount} 台，当前 ${data.serverCount} 台，可用口径约 ${data.usableServerCount} 台。`]
  ] : [
    ["CN 计算节点", `按单租户、单 AZ 独立满足性能后汇总：${data.tenantPlans.map((tenant) => `${displayTenantKey(getTenantKey(tenant), data.tenantPlans)} ${tenant.cnPerAz}/生产AZ${tenant.cnManual ? "（手工）" : "（自动）"}`).join("；")}；跨站点总计 ${data.totalCn} 个。${data.environment === "production" ? "按项目策略限制同租户单机 CN 数；另验故障余量。" : ""}`],
    ["CN 租户部署", `${data.resourceReduction.cnTenantPlacementLabel}；${data.resourceReduction.configuredCnTenantPlacement === "auto" ? "由环境自动选择" : "用户手工指定"}。`],
    ["DN 数据节点", `${formatDnInstanceSummary(data)}；租户分片汇总 ${data.shardCount} 个 Group，副本实例合计 ${data.dnInstances} 个 DN；${data.tenantPlans.map((tenant) => `${displayTenantKey(getTenantKey(tenant), data.tenantPlans)} 为 1 主 + ${Math.max(0, tenant.replicasPerShard - 1)} 从`).join("，")}。`],
    ["DN 规格公式", data.tenantPlans.map((tenant) => `${displayTenantKey(getTenantKey(tenant), data.tenantPlans)} ${tenant.dnSpecLabel}：${tenant.dnSpecFormula}`).join("；")],
    ["DN 租户部署", `${data.resourceReduction.dnTenantPlacementLabel}；单机同租户上限 ${data.resourceReduction.maxTenantDnPerServer}，同一 Group 副本强制跨主机。`],
    ["GTM", data.shape === "distributed" ? `${data.gtmBinding.label}；${data.gtmBinding.groupCount} Group × ${data.gtmReplicasPerGroup} 副本 = ${data.gtmNodes} 个 GTM 实例${data.configuredGtmReplicasPerGroup ? "（手工指定）" : "（自动推荐）"}。` : "集中式单分片事务通常不把 GTM 作为主路径。"],
    ["GTM 部署亲和", `${data.serverSizing.gtmAffinityLabel}；${data.serverSizing.componentLayoutNote}`],
    ["管理节点", `${data.managementNodes} 个；当前环境建议 ${data.recommendedManagementNodes} 个，管理网络与业务网络隔离。`],
    ["控制面核对", `管理实际落位 ${data.serverSizing.controlPlaneAudit.actualManagementNodes}/${data.serverSizing.controlPlaneAudit.requestedManagementNodes}；GTM 实际落位 ${data.serverSizing.controlPlaneAudit.actualGtmNodes}/${data.serverSizing.controlPlaneAudit.requestedGtmNodes}。`],
    ["租户", `${data.businessTenants} 个租户实例，其中 ${data.distributedTenants} 个分布式租户；CN、DN 先按租户计算，再按站点容量与组件水位汇总服务器。`],
    ["部署形态", `${data.serverSizing.componentLayoutLabel}：${getDeploymentArchitectureText(data.serverSizing)}，合计 ${data.serverSizing.recommendedServers} 台。`],
    ["CN服务器", formatComponentMachineLine(data.serverSizing, "cn")],
    ["DN服务器", formatComponentMachineLine(data.serverSizing, "dn")],
    ["GTM服务器", formatComponentMachineLine(data.serverSizing, "gtm")],
    ["管理服务器", formatComponentMachineLine(data.serverSizing, "management")],
    ["容灾策略", getDisasterText(data.mode, data.environment)]
  ];

  $("nodePlan").innerHTML = rows
    .map(([key, value]) => `<tr><td>${escapeAttr(key)}</td><td>${escapeAttr(value)}</td></tr>`)
    .join("");
}

function getDisasterText(mode, environment) {
  if (mode === "local1az") {
    if (environment === "production") return "生产单机房，无法覆盖机房级故障。";
    return "本地单机房用于 POC 或演示验证，不具备跨机房容灾能力。";
  }
  if (mode === "local2az") {
    return "同城双机房。未绑定该构建的复制确认与选主策略，不能给出 RPO/RTO 保证值。";
  }
  if (mode === "twoSiteThreeDc") {
    return "同城生产与异地灾备分开核验；须按复制确认策略、故障场景和演练确定 RPO/RTO。";
  }
  return "三地五中心按多集群、多灾备域、多级复制规划，不作为单集群简单拉长。";
}

function renderRisks(data) {
  const risks = getDnPlacementIssues(data).map(issue => ["risk-high", issue]);
  risks.push([getProductionReport(data).status==="阻断"?"risk-high":"risk-mid",getProductionSummary(data)]);
  if(getGtmExpansionAudit(data).enabled) risks.push(["risk-high",getGtmExpansionAudit(data).text]);
  if (data.reverse) risks.push([getReverseScoreSummary(data).blocked?"risk-high":"risk-mid",getReverseScoreSummary(data).text]);
  getTenantPlanningAudits(data).filter(a=>a.status!=="通过").forEach(a=>risks.push([a.error?"risk-high":"risk-mid",a.text]));
  getPerformanceEvidence(data).forEach(item=>risks.push(["risk-mid",item.text]));
  (data.centerQuotaAudit || []).filter(site => site.missing).forEach(site => risks.push([
    "risk-high", `${site.az} 主机配额不足：需要 ${site.required} 台，当前 ${site.available} 台，已分配 ${site.assigned} 台；不能借用其他中心主机抵消缺口。`
  ]));
  getDnPrimaryDistribution(data).filter(item => item.evaluationStatus !== "通过")
    .forEach(item => risks.push(["risk-mid", item.text]));
  if (data.reverse) {
    if (data.mode === "local1az" && data.environment === "production") {
      risks.push(["risk-high", "生产环境选择了本地单机房模式，无法覆盖机房级故障，核心业务不建议采用。"]);
    }
    if (data.mode === "local1az" && data.environment === "poc") {
      risks.push(["risk-ok", "本地单机房模式适合 POC、功能验证和演示环境，可用较少服务器快速搭建。"]);
    }
    if (data.resourceState === "不足") {
      risks.push(["risk-high", `服务器不足：当前 ${data.serverCount} 台，按当前配置与装箱估算至少建议 ${data.requiredServerCount} 台；评分偏好不改变该数量。`]);
    } else if (data.resourceState === "临界") {
      risks.push(["risk-mid", "资源处于临界状态：扣除预留资源后接近最低部署要求，生产建议扩容或降低分片/副本密度。"]);
    } else {
      risks.push(["risk-ok", "服务器数量满足当前反推方案，仍需通过 POC 压测确认真实负载。"]);
    }
    if (data.environment === "production" && data.componentLayout === "allMixed") {
      risks.push(["risk-high", "生产环境选择了全混布，CN/DN/GTM/管理节点可能互相干扰，核心业务不建议直接采用。"]);
    }
    if (data.environment === "production" && data.componentLayout === "cnDnMixed") {
      risks.push(["risk-mid", "生产环境选择 CN+DN 混合部署，计算、存储和 IO 会共享故障域，建议仅用于非核心库或压测确认后采用。"]);
    }
    if (data.componentLayout === "gtmMgrMixed") {
      risks.push(["risk-ok", "GTM 与管理节点合设具备公开核心系统案例参考，适合在保持 CN/DN 分层的前提下降低服务器数量。"]);
    }
    if (data.componentLayout === "cnDnGtmMgrMixed") {
      risks.push(["risk-mid", "当前分为 CN+DN、GTM+管理两个混部主机组；GTM 未与租户计算/存储组件同机，但 CN 与 DN 的资源竞争仍需压测验证。"]);
    }
    if (data.managementNodes < data.recommendedManagementNodes) {
      risks.push(["risk-high", `管理节点仅 ${data.managementNodes} 个，低于当前环境建议的 ${data.recommendedManagementNodes} 个；请补足故障域覆盖或取得厂商方案确认。`]);
    }
    if (data.cnTenantIsolationViolations.length) {
      risks.push(["risk-high", `CN 租户隔离未满足：${data.cnTenantIsolationViolations.map((item) => `${item.serverId}[${item.tenants.map((key) => displayTenantKey(key, data.tenantPlans)).join("+")}]`).join("、")} 同时承载多个租户 CN；请增加 CN 服务器或改为跨租户混部策略。`]);
    } else if (data.environment === "production" && data.resourceReduction.allowCnTenantColocation) {
      risks.push(["risk-mid", "生产环境选择了跨租户 CN 混部，必须使用容器/cgroup 等机制设置 CPU、内存资源边界，并验证单机故障时多个租户的接管余量。"]);
    }
    if (data.environment === "production" && data.cnSameTenantHostViolations.length) {
      risks.push(["risk-high", `生产同租户 CN 反亲和未满足：${data.cnSameTenantHostViolations.map((item) => `${item.serverId}[${displayTenantKey(item.tenant, data.tenantPlans)}×${item.count}]`).join("、")}；同租户单机 CN 超过项目策略上限 ${data.resourceReduction.maxTenantCnPerServer}。`]);
    } else if (data.environment === "production") {
      risks.push(["risk-ok", `已落位 CN 满足项目策略：同租户单机上限 ${data.resourceReduction.maxTenantCnPerServer}；故障后服务能力另验。`]);
    }
    if (!data.cnPlacementAudit.complete) {
      risks.push(["risk-high", `CN 实际落位 ${data.cnPlacementAudit.actual}/${data.cnPlacementAudit.requested}，服务器不足时未突破同租户 CN 反亲和；请增加 CN 主机。`]);
    }
    if (data.dnTenantIsolationViolations.length) {
      risks.push(["risk-high", `DN 租户隔离未满足：${data.dnTenantIsolationViolations.map((item) => `${item.serverId}[${item.tenants.map((key) => displayTenantKey(key, data.tenantPlans)).join("+")}]`).join("、")} 同时承载多个租户 DN；请增加 DN 服务器或选择跨租户 DN 混部。`]);
    } else if (data.environment === "production" && data.resourceReduction.allowDnTenantColocation) {
      risks.push(["risk-mid", "生产环境选择了跨租户 DN 混部；必须设置 CPU、内存、IOPS 配额，并验证多租户峰值与单机故障接管余量。"]);
    }
    if (!data.controlPlaneAudit.complete) {
      risks.push(["risk-high", `控制面实际落位不完整：管理 ${data.controlPlaneAudit.actualManagementNodes}/${data.controlPlaneAudit.requestedManagementNodes}，GTM ${data.controlPlaneAudit.actualGtmNodes}/${data.controlPlaneAudit.requestedGtmNodes}。`]);
    }
    if (data.configuredGtmReplicasPerGroup > 0 && data.gtmReplicasPerGroup < data.recommendedGtmReplicasPerGroup) {
      risks.push(["risk-high", `每个 GTM Group 手工设置 ${data.gtmReplicasPerGroup} 副本，低于当前环境推荐的 ${data.recommendedGtmReplicasPerGroup} 副本；请增加副本或恢复为 0 自动推荐。`]);
    }
    if (data.gtmAffinity === "tenantPool" && data.environment === "production") {
      risks.push(["risk-high", "GTM 随 CN/DN/管理组件全混布会扩大事务控制面的故障影响，生产核心系统不建议采用。"]);
    }

    if (data.serverPlan.some((server) => server.diskLoad >= 90)) {
      risks.push(["risk-mid", "部分服务器 DN 密度较高，磁盘或 IO 可能成为瓶颈，建议降低单机 DN 上限或增加服务器。"]);
    }
    if (data.dnReplicaHostViolations.length) {
      risks.push(["risk-high", `副本反亲和不满足：${data.dnReplicaHostViolations.map((item) => displayRole(item.group, data.tenantPlans)).join("、")} 存在同一 Group 多副本同机，请增加服务器或降低其他组件占用。`]);
    } else {
      risks.push(["risk-ok", "已校验同一 Group 的 Master/Slave 均分布在不同物理服务器。"]);
    }
    if (data.gtmReplicaHostViolations.length) {
      risks.push(["risk-high", `GTM 反亲和不满足：${data.gtmReplicaHostViolations.map((item) => displayRole(item.group, data.tenantPlans)).join("、")} 存在同组实例同机，请增加 GTM 可用主机。`]);
    } else {
      risks.push(["risk-ok", "已校验同一 GTM Group 的实例均跨物理服务器部署。"]);
    }
    if (data.environment === "production" && data.resourceReduction.allowShardColocation) {
      risks.push(["risk-mid", `同租户不同 Group 允许共宿，单机上限 ${data.resourceReduction.maxTenantDnPerServer} 个 DN；生产需设置 CPU、内存、IOPS 和磁盘水位及故障接管余量。`]);
    }
    if (data.resourceReduction.productionMaximumRedline) {
      risks.push(["risk-high", "生产环境触发全组件混部红线，请取消该勾选项后重新计算。"]);
    }
    risks.push(["risk-ok", data.environment === "poc" ? "POC 方案用于功能、兼容性和性能趋势验证，不建议直接照搬生产。" : "生产方案优先副本隔离、管理面 HA、GTM 主备和资源预留。"]);
    renderRiskItems(risks);
    return;
  }

  if (data.shape === "distributed" && data.shardCount < 2) {
    risks.push(["risk-high", "分布式租户分片数过低，建议至少 2 个分片并取偶数。"]);
  }
  if (data.mode === "local1az" && data.environment === "production") {
    risks.push(["risk-high", "生产环境选择了本地单机房模式，缺少跨机房容灾能力，建议改为同城两机房或两地三中心。"]);
  }
  if (data.mode === "local1az" && data.environment === "poc") {
    risks.push(["risk-ok", "本地单机房 POC 模式已按单 AZ、低副本、轻量管理节点口径计算。"]);
  }
  if (data.cnPerAz <= 2 && data.qps > 50000) {
    risks.push(["risk-mid", "CN 计算节点较少且 QPS 较高，建议结合真实 SQL 回放压测。"]);
  }
  if (data.mode === "threeSiteFiveDc") {
    risks.push(["risk-mid", "三地五中心公开细节有限，页面仅提供设计建议，需厂商方案评审。"]);
  }
  getActualCnCapacityAudits(data).filter(item => !item.withinCapacity || !item.oneHostWithinCapacity)
    .forEach(item => risks.push([item.error ? "risk-high" : "risk-mid", item.text]));
  getDnFailureCoverage(data).filter(item => item.missing.length)
    .forEach(item => risks.push([item.error ? "risk-high" : "risk-mid",item.text]));
  if (getReserveHostSummary(data).count) risks.push(["risk-mid",getReserveHostSummary(data).text]);
  risks.push(["risk-mid",getDnRebuildSummary(data).text]);
  getDnTakeoverCapacity(data).forEach(item=>risks.push([item.error?"risk-high":"risk-mid",item.text]));
  getDnHostPressure(data).filter(item=>item.error||!item.evaluated).forEach(item=>risks.push([item.error?"risk-high":"risk-mid",item.text]));
  if (data.growthFactor === 1 && data.years > 1) {
    risks.push(["risk-mid", "规划年限大于 1 但数据增长系数为 1，请确认是否无需容量增长预留。"]);
  }
  if (data.transactionGrowthFactor === 1 && data.years > 1) {
    risks.push(["risk-mid", "规划年限大于 1 但交易峰值增长系数为 1，请确认是否无需性能增长预留。"]);
  }
  if (data.gtmBinding.kind === "shared" && data.distributedTenants > 1) {
    risks.push(["risk-mid", "多个分布式租户共享系统级 GTM 时，需评估 GTM 容量、隔离性和变更窗口。"]);
  }
  if (data.environment === "production" && data.serverSizing.componentLayout === "allMixed") {
    risks.push(["risk-high", "生产环境全混布会放大故障影响面，核心交易建议改为独立部署或 GTM+管理节点合设。"]);
  }
  if (["twoSiteThreeDc", "threeSiteFiveDc"].includes(data.mode) && data.drCapacityRatio < 1) {
    risks.push(["risk-mid", `异地 CN 规划目标按 ${round(data.drCapacityRatio * 100)}% 计算（不调整 DN 数据副本），不能承诺全量业务立即接管；需明确异地降级范围、RTO 和扩容时长。`]);
  }
  if (data.environment === "production" && data.serverSizing.componentLayout === "cnDnMixed") {
    risks.push(["risk-mid", "CN+DN 混合部署可节省服务器，但核心生产需验证 CPU、IO、网络和故障切换互相影响。"]);
  }
  if (data.serverSizing.componentLayout === "gtmMgrMixed") {
    risks.push(["risk-ok", "当前采用 GTM+管理节点合设，符合公开核心账务案例中的管理面部署方式。"]);
  }
  if (data.serverSizing.componentLayout === "cnDnGtmMgrMixed") {
    risks.push(["risk-mid", "当前采用两个混部主机组：CN+DN 与 GTM+管理相互隔离；CN/DN 共享 CPU、内存和 IO，生产需做故障与峰值叠加压测。"]);
  }
  if (data.managementNodes < data.recommendedManagementNodes) {
    risks.push(["risk-high", `管理节点指定为 ${data.managementNodes} 个，低于当前环境建议的 ${data.recommendedManagementNodes} 个；服务器数按输入计算；实际投票与控制面接管需按目标构建和配置另验。`]);
  }
  if (data.serverSizing.cnTenantIsolationViolations.length) {
    risks.push(["risk-high", `CN 租户隔离未满足：${data.serverSizing.cnTenantIsolationViolations.map((item) => `${item.serverId}[${item.tenants.map((key) => displayTenantKey(key, data.tenantPlans)).join("+")}]`).join("、")} 同时承载多个租户 CN；请增加 CN 服务器或改为跨租户混部策略。`]);
  } else if (data.environment === "production" && data.resourceReduction.allowCnTenantColocation) {
    risks.push(["risk-mid", "生产环境选择了跨租户 CN 混部。CN 仍归属各自租户，但共享物理故障域；需设置资源配额并完成多租户峰值叠加与故障接管压测。"]);
  }
  if (data.environment === "production" && data.serverSizing.cnSameTenantHostViolations.length) {
    risks.push(["risk-high", `生产同租户 CN 反亲和未满足：${data.serverSizing.cnSameTenantHostViolations.map((item) => `${item.serverId}[${displayTenantKey(item.tenant, data.tenantPlans)}×${item.count}]`).join("、")}；同租户单机 CN 超过项目策略上限 ${data.resourceReduction.maxTenantCnPerServer}。`]);
  } else if (data.environment === "production") {
    risks.push(["risk-ok", `已落位 CN 满足项目策略：同租户单机上限 ${data.resourceReduction.maxTenantCnPerServer}；故障后服务能力另验。`]);
  }
  if (!data.serverSizing.cnPlacementAudit.complete) {
    risks.push(["risk-high", `CN 实际落位 ${data.serverSizing.cnPlacementAudit.actual}/${data.serverSizing.cnPlacementAudit.requested}，服务器不足时未突破同租户 CN 反亲和；请增加 CN 主机。`]);
  }
  if (data.serverSizing.dnTenantIsolationViolations.length) {
    risks.push(["risk-high", `DN 租户隔离未满足：${data.serverSizing.dnTenantIsolationViolations.map((item) => `${item.serverId}[${item.tenants.map((key) => displayTenantKey(key, data.tenantPlans)).join("+")}]`).join("、")} 同时承载多个租户 DN；请增加 DN 服务器或选择跨租户 DN 混部。`]);
  } else if (data.environment === "production" && data.resourceReduction.allowDnTenantColocation) {
    risks.push(["risk-mid", "生产环境选择跨租户 DN 共宿。租户逻辑归属不变，但共享物理故障域；需设置资源配额并验证多租户峰值、IOPS 和故障接管余量。"]);
  }
  if (!data.serverSizing.controlPlaneAudit.complete) {
    risks.push(["risk-high", `控制面实际落位不完整：管理 ${data.serverSizing.controlPlaneAudit.actualManagementNodes}/${data.serverSizing.controlPlaneAudit.requestedManagementNodes}，GTM ${data.serverSizing.controlPlaneAudit.actualGtmNodes}/${data.serverSizing.controlPlaneAudit.requestedGtmNodes}。`]);
  }
  if (data.shape === "distributed" && data.configuredGtmReplicasPerGroup > 0 && data.gtmReplicasPerGroup < data.recommendedGtmReplicasPerGroup) {
    risks.push(["risk-high", `每个 GTM Group 手工设置 ${data.gtmReplicasPerGroup} 副本，低于当前环境推荐的 ${data.recommendedGtmReplicasPerGroup} 副本；请增加副本或恢复为 0 自动推荐。`]);
  }
  if (data.serverSizing.gtmAffinity === "tenantPool" && data.environment === "production") {
    risks.push(["risk-high", "GTM 与 CN/DN/管理节点全混布只适合 POC 或非核心验证，不应作为核心生产部署基线。"]);
  }
  if (data.serverSizing.dnServersByCapacity > data.serverSizing.dnServersByDensity) {
    risks.push(["risk-mid", `DN 台数由容量决定：副本落盘约 ${round(data.serverSizing.storedDataTb)}TB，高于实例密度口径。`]);
  }
  if (data.serverSizing.dnReplicaHostViolations.length) {
    risks.push(["risk-high", `副本反亲和不满足：${data.serverSizing.dnReplicaHostViolations.map((item) => displayRole(item.group, data.tenantPlans)).join("、")} 存在同一 Group 多副本同机，当前方案不可用于生产。`]);
  } else {
    risks.push(["risk-ok", "已校验同一 Group 的 Master/Slave 均跨物理服务器部署。"]);
  }
  if (data.serverSizing.capacityViolations.length) {
    risks.push(["risk-high", `服务器安全水位未满足：${data.serverSizing.capacityViolations.map((server) => `${server.id}(CPU ${server.resourceAudit.cpuPercent}%/内存 ${server.resourceAudit.memoryPercent}%/磁盘 ${server.resourceAudit.diskPercent}%)`).join("、")} 超过预留后可用容量，请增加对应主机组服务器或降低单机实例数。`]);
  } else {
    risks.push(["risk-ok", `逐台服务器 CPU、内存未超过扣除 ${round(data.serverSizing.reserveRatio * 100)}% 预留后的水位；磁盘按各主机旧/净容量口径独立核算。`]);
  }
  if (data.serverSizing.gtmReplicaHostViolations.length) {
    risks.push(["risk-high", `GTM 反亲和不满足：${data.serverSizing.gtmReplicaHostViolations.map((item) => displayRole(item.group, data.tenantPlans)).join("、")} 存在同组实例同机，当前方案不可用于生产。`]);
  } else {
    risks.push(["risk-ok", "已校验同一 GTM Group 的实例均跨物理服务器部署。"]);
  }
  if (data.environment === "production" && data.resourceReduction.allowShardColocation) {
    risks.push(["risk-mid", `同租户不同 Group 允许共宿，单机上限 ${data.resourceReduction.maxTenantDnPerServer} 个 DN；上线前需完成峰值叠加和单机故障接管压测。`]);
  }
  if (data.resourceReduction.productionMaximumRedline) {
    risks.push(["risk-high", "生产环境触发全组件混部红线，请取消该勾选项并改用 CN+DN、GTM+管理分组混部或独立部署。"]);
  }
  if (data.resourceReduction.densityCapped) {
    risks.push(["risk-high", `单机同租户 DN 上限 ${data.resourceReduction.configuredTenantLimit} 超过该 DN 机型单机总实例上限 ${data.resourceReduction.maxDnPerServer}，请修改后重新计算。`]);
  }
  if (data.environment === "production" && data.serverSizing.dedicatedServers > data.serverSizing.mixedServers) {
    risks.push(["risk-ok", "生产环境按分层隔离口径推荐服务器数，POC 可参考混布口径节省资源。"]);
  }
  risks.push(["risk-ok", "浙江移动公开案例可作为参考：每侧 20 CN、20 分片、核心库 1 主 3 备。"]);
  risks.push(["risk-ok", "Team/Group、高低水位属于版本相关配置，生产实施需回查 GoldenDB 版本手册。"]);

  data.tenantPlans.forEach(t=>(t.workloadIssues||[]).forEach(issue=>risks.push(["risk-high",`${displayTenantKey(getTenantKey(t),data.tenantPlans)}：${issue}`])));
  renderRiskItems(risks);
}

function renderHaGuide(data) {
  const faultAudit=getFaultDomainAudit(data);
  const tenantReplicaText = data.tenantPlans
    .map((tenant) => `${displayTenantKey(getTenantKey(tenant), data.tenantPlans)}：${tenant.replicasPerShard} 副本（1 Master + ${Math.max(0, tenant.replicasPerShard - 1)} Slave）`)
    .join("；");
  const gtmLine = data.shape === "distributed"
    ? `${data.gtmBinding.label}；部署亲和为 ${data.reverse ? data.gtmAffinityLabel : data.serverSizing.gtmAffinityLabel}。GTM 本身按主备多机部署，CN 在跨分片事务中申请/释放全局事务标识。`
    : "集中式/单分片场景通常不配置专属 GTM；如果后续改为多分片租户，再补齐 GTM 绑定。";

  $("haGuide").innerHTML = `
    <article class="ha-item">
      <strong>Group 分片组</strong>
      <span>每个 Group 对应一个数据分片，并由 1 个主 DN 和若干从 DN 组成。${escapeAttr(tenantReplicaText)}。当前共 ${data.shardCount} 个 Group、${data.dnInstances} 个 DN 实例。</span>
    </article>
    <article class="ha-item">
      <strong>Team 同步域</strong>
      <span>当前只核对物理故障域与实际数据副本数。TEAM、参与投票的成员、复制确认、仲裁与提升资格须按所选构建及部署参数另验。</span>
    </article>
    <article class="ha-item">
      <strong>高/低水位</strong>
      <span>未评估；不按拓扑名称推断高低水位。需提供该构建的 TEAM 与同步确认配置。</span>
    </article>
    <article class="ha-item">
      <strong>GTM 关系</strong>
      <span>${escapeAttr(gtmLine)}</span>
    </article>
    <article class="ha-item">
      <strong>二次校验</strong>
      <span>当前只核对布局。实际投票成员和仲裁未配置，选主未评估；仲裁不存数据，不计数据副本或磁盘容量。数据副本、GTM实例与管理部署单元分别计数；不将管理部署单元视为同一种投票成员。</span>
    </article>
    ${GoldenDBFaultDomains.html(faultAudit)}
    ${GoldenDBComponentMembership.html(getMembershipReview(data))}
    ${GoldenDBControlResourceBom.html(getControlBomReview(data))}
    ${GoldenDBControlStorageBom.html(getControlStorageReview(data))}
    ${GoldenDBSharedFaultScopes.html(getSharedScopeReview(data))}
    ${GoldenDBPowerConditions.html(getPowerConditionReview(data))}
    ${GoldenDBNetworkFailureConditions.html(getNetworkFailureReview(data))}
    ${GoldenDBNetworkRoutingSnapshots.html(getRoutingSnapshotReview(data))}
    <button type="button" id="downloadFaultDiagnostics">下载完整故障域诊断草稿 JSON</button>
  `;
  $("downloadFaultDiagnostics").onclick=()=>{
    if(!latestDesignData)return;
    const payload={exportStatus:"不可采购草稿",report:getFaultDomainAudit(latestDesignData),membershipReview:getMembershipReview(latestDesignData),membershipFaults:getMembershipFaultRows(latestDesignData),controlBomReview:getControlBomReview(latestDesignData),controlStorageReview:getControlStorageReview(latestDesignData),routingSnapshotReview:getRoutingSnapshotReview(latestDesignData),networkFailureReview:getNetworkFailureReview(latestDesignData),powerConditionReview:getPowerConditionReview(latestDesignData),sharedScopeReview:getSharedScopeReview(latestDesignData),sharedMemberExposure:getSharedMemberExposure(latestDesignData)};
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"})),link=document.createElement("a");
    link.href=url;link.download="不可采购草稿-GoldenDB-故障域诊断.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
}

function getReplicaGroupCatalog(data) {
  const groups=[];
  for(const t of data.tenantPlans)for(let n=1;n<=t.shardCount;n++)groups.push({
    id:getTenantKey(t)+"-DN-G"+n,type:"DN",label:t.name+" Group "+n,
    expectedKeys:Array.from({length:t.replicasPerShard},(_,i)=>i===0?"M":"S"+i)
  });
  const gtms=new Map();
  for(const p of getGtmRolePlacements(data)){
    if(!gtms.has(p.groupKey))gtms.set(p.groupKey,{id:p.groupKey,type:"GTM",label:p.groupKey,expectedKeys:[]});
    gtms.get(p.groupKey).expectedKeys.push(p.label);
  }
  groups.push(...gtms.values());
  if(data.managementNodes>0)groups.push({id:"MGR",type:"MGR",label:"管理平面部署单元",expectedKeys:Array(data.managementNodes).fill("管理节点")});
  return groups.map(g=>({...g,keyKind:"role"}));
}

function getMembershipReview(data){
  const context=getProductionContext(data),material=GoldenDBProductionView.material(context);
  const parent=getProductionReport(data),r=parent.membershipReport||GoldenDBComponentMembership.evaluate(material?.replicaMembership,context,material);
  return parent.errorCount?GoldenDBComponentMembership.withdraw(r):r;
}

function getSharedScopeReview(data){const c=getProductionContext(data),m=GoldenDBProductionView.material(c),parent=getProductionReport(data),r=parent.sharedScopeReport||GoldenDBSharedFaultScopes.evaluate(m?.sharedFaultScopes,c,m);return parent.errorCount?GoldenDBSharedFaultScopes.withdraw(r):r;}
function getControlStorageReview(data){const c=getProductionContext(data),m=GoldenDBProductionView.material(c),parent=getProductionReport(data),r=parent.controlStorageReport||GoldenDBControlStorageBom.evaluate(m?.controlStorageBom,c,m,getControlBomReview(data));return parent.errorCount?GoldenDBControlStorageBom.withdraw(r):r;}
function getControlStoragePoolRows(data){const r=getControlStorageReview(data);return [...GoldenDBControlStorageBom.poolRows(r),...r.issues.map(i=>[i.path,"缺项",i.severity,"","","","",i.message])];}
function getControlBomReview(data){const c=getProductionContext(data),m=GoldenDBProductionView.material(c),parent=getProductionReport(data),r=parent.controlBomReport||GoldenDBControlResourceBom.evaluate(m?.controlResourceBom,c,m,getMembershipReview(data));return parent.errorCount?GoldenDBControlResourceBom.withdraw(r):r;}
function getControlBomSheetRows(data){const r=getControlBomReview(data);return [...GoldenDBControlResourceBom.tableRows(r),...r.issues.map(i=>[i.path,"缺项",i.severity,"","","","","","",i.message])];}
function getRoutingSnapshotReview(data){const c=getProductionContext(data),m=GoldenDBProductionView.material(c),parent=getProductionReport(data),r=parent.routingSnapshotReport||GoldenDBNetworkRoutingSnapshots.evaluate(m?.networkRoutingSnapshots,c,m,getNetworkFailureReview(data));return parent.errorCount?GoldenDBNetworkRoutingSnapshots.withdraw(r):r;}
function getRoutingSnapshotSheetRows(data){const r=getRoutingSnapshotReview(data);return [...GoldenDBNetworkRoutingSnapshots.tableRows(r),...r.issues.map(i=>[i.path,"缺项",i.severity,"","",i.message])];}
function getNetworkFailureReview(data){const c=getProductionContext(data),m=GoldenDBProductionView.material(c),parent=getProductionReport(data),r=parent.networkFailureReport||GoldenDBNetworkFailureConditions.evaluate(m?.networkFailureConditions,c,m,getSharedScopeReview(data));return parent.errorCount?GoldenDBNetworkFailureConditions.withdraw(r):r;}
function getNetworkFailureSheetRows(data){const r=getNetworkFailureReview(data);return [...GoldenDBNetworkFailureConditions.tableRows(r),...r.issues.map(i=>[i.path,"缺项",i.severity,"","","",i.message])];}
function getPowerConditionReview(data){const c=getProductionContext(data),m=GoldenDBProductionView.material(c),parent=getProductionReport(data),r=parent.powerReport||GoldenDBPowerConditions.evaluate(m?.powerConditions,c,m,getSharedScopeReview(data));return parent.errorCount?GoldenDBPowerConditions.withdraw(r):r;}
function getPowerConditionSheetRows(data){const r=getPowerConditionReview(data);return [...GoldenDBPowerConditions.tableRows(r),...r.issues.map(i=>[i.path,"缺项",i.severity,"","","","",i.message])];}
function getSharedMemberExposure(data){return GoldenDBSharedFaultScopes.projectMembers(getSharedScopeReview(data),getMembershipReview(data));}
function getSharedScopeSheetRows(data){const r=getSharedScopeReview(data);return [...GoldenDBSharedFaultScopes.tableRows(r),...r.issues.map(i=>[i.path,"缺项",i.severity,"","","",i.message])];}
function getMembershipFaultRows(data){return GoldenDBComponentMembership.faultRows(getMembershipReview(data),getFaultDomainAudit(data));}

function getMembershipSheetRows(data){const r=getMembershipReview(data);return [...GoldenDBComponentMembership.tableRows(r),...r.issues.map(i=>[i.path,"缺项","","","","","",i.severity==="error"?"阻断":"未评估",i.message,"","","",""])];}

function getFaultDomainAudit(data) {
  const context=getProductionContext(data),groups=context.replicaGroups;
  const material=GoldenDBProductionView.material(context);let bound=false;
  try{bound=!!material&&GoldenDBProductionContract.canonical(material.design?.snapshot)===GoldenDBProductionContract.canonical(context.snapshot);}catch{}
  return GoldenDBFaultDomains.evaluate({groups,hosts:context.hostZones.map(h=>({...h,zoneLabel:getAzNames(data.mode,data.azCount)[Number(h.zone)]})),components:context.components.map(c=>({...c,memberKey:c.role}))},material?.topology,bound);
}

function getReplicaSiteAudit(data){
  const report=getFaultDomainAudit(data),names=getAzNames(data.mode,data.azCount);
  return report.rows.filter(r=>r.type==="DN"&&r.domainKind==="planned-zone").map(r=>({
    label:r.label,lostSite:names[Number(r.domainId)]??r.domainId,
    distribution:report.groups.find(g=>g.id===r.groupId).distribution.map(x=>x.count).join("+"),remaining:r.remaining,
    expected:r.expected,referenceMajority:r.referenceMajority,electionStatus:"未评估（未绑定实际投票/TEAM/仲裁）",arbitratorDataTb:0
  }));
}

function getBusinessDemandTimingRows(data) {
  if (data.reverse) return [];
  const basis = value => value === "planned" ? "目标期量（已含增长）" : "当前量 + 增长";
  return data.tenantPlans.filter(t=>t.storageDataBasis || t.onlineLoadBasis || t.batchLoadBasis || t.businessDemandSource || t.businessDemandSources).map(t=>[
    t.name + " 需求时点",
    `容量：${basis(t.storageDataBasis)}；联机：${basis(t.onlineLoadBasis)}${t.workloadMode === "split" ? `；跑批：${basis(t.batchLoadBasis)}` : ""}`,
    GoldenDBBusinessDemandSources.describe(t)
  ]);
}

function renderFormula(data) {
  if(data.demandOnly){
    $("formulaOutput").textContent=GoldenDBPlanningResultView.formula(data,getPlanServers(data).length);
    return;
  }
  const timingLines = getBusinessDemandTimingRows(data).map(row=>row.join(" · "));
  if(data.tenantPlans.some(t=>t.dnLocalWorkload)) {
    $('formulaOutput').textContent=[...timingLines,'本地DN负载：已含增长的目标期工作量，不与租户TPS强行守恒；按当前分片键/Group数绑定。',...data.tenantPlans.map(t=>displayTenantKey(getTenantKey(t),data.tenantPlans)+'：'+(t.dnLocalWorkload?GoldenDBDnLocalWorkload.summary(t.dnLocalWorkload):t.dnSpecFormula)), '事务类别映射：每Group工作量 = SUM(类别数据库TPS × 该Group每事务本地工作量)。单键下界不按Group数量相除。', '当前DN规格/台数仅资源暂定，旧TPS分片推荐停用；未匹配压测、IO/网络、混跑或故障容量，不能作为生产建议。CN及其他租户仍按各自原工程模型，物理配额/反亲和另验。'].join('\n');return;
  }
  if (data.tenantPlans.some(t=>t.cnWorkloads)) {
    $("formulaOutput").textContent = [
      "逐租户、逐场景 CN 规划（线性工程估算，非厂商性能保证）：",
      data.dualSizing
        ? "TPS 与 QPS 独立计算，分别求所需 CN 并取较大值。总窗口模式以两维完成时长的较大值核对时限。"
        : "换算诊断按独立 SQL/事务口径计算。SQL 总次数除以总秒数得到平均 QPS，业务处理量使用原业务单位。",
      "能力口径：每核能力来自独立标定，或由整实例实测吞吐 ÷ 标定物理核数折算。未含余量的能力乘CPU水位，已含安全水位不重复折减。当前负载按年增长和年限计算，已录目标期负载直接使用；每个生产AZ独立满足完整目标，不按AZ数均摊。",
      "数量口径：当前规格下，性能所需CN数向上取整（场景规划目标 ÷ 单CN安全能力），并叠加现有高可用与装箱约束；数量填0使用自动值，手动覆盖仍需通过容量、故障余量和资源水位校验。共享DN等效TPS为0时仍未评估，非零也需混合SQL实测支持。",
      ...timingLines,
      data.dnCalibration.description,
      ...data.tenantPlans.flatMap(t=>[
        `${displayTenantKey(getTenantKey(t),data.tenantPlans)}：${t.cnSpecReason}`,
        `各中心 CN：${t.cnByAz.join(" / ")}；总实例 ${t.totalCn}，CPU合计 ${t.cnCpuDemand} 核、内存合计 ${t.cnMemoryDemand}GB。`,
        `DN：容量维度 ${t.shardByCapacity} / 性能维度 ${t.shardByTps==null?"未评估":t.shardByTps+" Group"}，当前 ${t.shardCount} × ${t.replicasPerShard} 副本 = ${t.dnInstances} 实例。${t.dnSpecFormula}`,
        ...(t.workloadIssues||[])
      ]),
      `租户 ${data.businessTenants}，GTM ${data.gtmNodes} 实例（${data.gtmBinding.groupCount} Group），管理节点 ${data.managementNodes}；未因场景拆分增加租户或复制DN数据。`,
      `实际物理服务器 ${getPlanServers(data).length} 台；同租户生产 CN 仍跨物理机；每实例规格参与 CPU/内存/磁盘水位校验。`,
      data.dualSizing ? "共享 DN 按同窗本地 TPS、QPS 初筛。分布式租户的 GTM 需按实际 Group 提供同窗操作量和标定。"
        : "共享 DN 等效规划 TPS 需匹配混合 SQL 标定，0 表示待评估。",
      ...getLayoutFeasibilityAudits(data).map(formatLayoutFeasibility),
      ...getStorageCapacityAudits(data).map(item=>item.text),
      ...getRecoveryWorkspaceAudits(data).map(item=>item.text),
      getDnRebuildSummary(data).text,
      getReserveHostSummary(data).text,
      ...getTenantPlanningAudits(data).map(a=>a.status+"："+a.text),
      ...getGtmExpansionLines(data),
      ...getDataHorizonAudits(data).map(item=>item.text)
    ].join("\n");
    return;
  }
  const evenNote = data.forceEven ? "，取偶数" : "";
  const hasPlannedOnline = data.tenantPlans.some(t=>t.onlineLoadBasis === "planned");
  const hasPlannedStorage = data.tenantPlans.some(t=>t.storageDataBasis === "planned");
  const text = [
    ...timingLines,
    "CN 计算节点公式：",
    data.dualSizing?"每租户每生产 AZ CN：分别向上取整（规划 TPS ÷ 单 CN TPS、规划 SQL QPS ÷ 单 CN QPS），取较大值，再应用 HA 下限和取偶策略。":`每租户每 AZ CN = Max(2, ROUNDUP((QPS / T) × ${hasPlannedOnline ? "本租户适用增长倍数" : "POWER(交易峰值年增长系数, 年限)"} / (K × 单实例可装入核数 × 标定水位乘数)))${evenNote}`,
    data.dualSizing?`独立输入合计：${data.qps} SQL QPS，${round(data.businessTxnTps)} 数据库 TPS；不互相换算。`:`诊断换算：${data.qps} / ${data.sqlPerTxn} = ${round(data.businessTxnTps)} TPS；采样来源：${data.sqlPerTxnSource}。非独立 TPS/QPS 指南估算。`,
    `标定来源：${data.cnCalibrationSource||"未提供（仅工程初算）"}；${data.cnCalibrationWaterMode==="safe"?"已含水位，乘数=1":"原始标定，另乘目标水位"}。`,
    `可装入单 CN 核数 = ${data.cnPlanningCores}（输入上限 ${data.cpuCores}，同时受宿主机 CPU/内存预留约束）；基准安全能力 = ${data.singleCoreTps} × ${data.cnPlanningCores} × ${data.cpuLimit} = ${round(data.cnSingleNodeTps)} TPS`,
    ...(data.dualSizing?data.tenantPlans.map(t=>`${t.name}：CN 性能 max(TPS ${t.cnCountByTps}, QPS ${t.cnCountByQps})；DN 性能 max(TPS ${t.dnCountByTps}, 本地 QPS ${t.dnCountByQps})。实际单实例规格及故障余量另验。`):[]),
    `交易峰值增长倍数 = POWER(${data.transactionGrowthFactor}, ${data.years}) = ${round(data.transactionGrowthPower)}${hasPlannedOnline ? "（仅当前负载；目标期量乘数为 1）" : ""}。`,
    ...data.tenantPlans.map((tenant) => `${displayTenantKey(getTenantKey(tenant), data.tenantPlans)} CN规格：${tenant.cnSpecReason}；单生产 AZ ${tenant.cnPerAz} × ${round(tenant.cnSafeTpsPerNode)} = ${round(tenant.cnSafeTpsPerAz)} TPS，目标 ${round(tenant.cnTargetTps)} TPS（线性规划，非实测）。`),
    `生产中心 CN = ${data.cnPerAz} / 单 AZ；各站点 = ${getAzNames(data.mode, data.azCount).map((az, index) => `${az}:${data.tenantPlans.reduce((sum, tenant) => sum + tenant.cnByAz[index], 0)}`).join("，")}；总计 ${data.totalCn}`,
    `CN 租户部署 = ${data.resourceReduction.cnTenantPlacementLabel}${data.resourceReduction.configuredCnTenantPlacement === "auto" ? "（环境自动）" : "（手工指定）"}`,
    "",
    "DN 分片规划（按租户分别计算后汇总）：",
    data.tenantPlans.some(t=>t.capacityProjection) ? `规划总数据量 = SUM(各租户单份容量) = ${round(data.futureDataTb)}TB；交接租户按各自年限和增长率，目标期量不重复增长。`
      : hasPlannedStorage ? `规划总数据量 = SUM(各租户目标期单份数据) = ${round(data.futureDataTb)}TB；仅当前量按 POWER(${data.growthFactor}, ${data.years}) 增长。`
      : `规划总数据量 = ${data.dataTb}TB × POWER(${data.growthFactor}, ${data.years}) = ${round(data.futureDataTb)}TB`,
    `容量维度分片 = SUM(ROUNDUP(租户规划数据量 / 单主分片 ${data.maxShardTb}TB)) = ${data.shardByCapacity}；规划数据含已录表、索引和随副本日志。`,
    ...data.tenantPlans.map(t=>`${t.name}：当前容量下界 ${t.shardByCapacity} Group，指南容器 0.5 TB 对照 ${t.containerReferenceGroups} Group${data.maxShardTb>0.5?"（当前水位高于该容器建议）":""}；独立备份池另算。`),
    data.dnCalibration.description,
    `DN 单核 TPS 工程值 = 有效整实例 ${data.dnReferenceTps} / ${data.dnReferenceCores} = ${round(data.dnSingleCoreTps)} TPS/物理核`,
    `单主 DN 性能规划上限 = 水位处理后 ${data.safeShardTps} TPS`,
    `性能维度分片 = ${data.shardByTps??"未评估"}；${data.dualSizing?"逐租户分别计算 TPS 与 DN 本地 QPS，取较大值":"诊断 TPS 换算"}。`,
    `自动建议：分布式按 Max(容量分片, 性能分片, 2)，集中式按 1${data.forceEvenShards?"，分布式再取偶":""}；手工数量按容量和性能下界核对；当前 Group 合计 ${data.shardCount}`,
    ...data.tenantPlans.map((tenant) => `${displayTenantKey(getTenantKey(tenant), data.tenantPlans)}：容量 ${tenant.shardByCapacity} Group，性能 ${tenant.shardByTps} Group，${data.forceEvenShards ? "按取偶策略" : "按自然取整"}建议 ${tenant.recommendedShardCount} Group；当前 ${tenant.shardCount} Group × ${tenant.replicasPerShard} 副本 = ${tenant.dnInstances} DN 实例（不是服务器台数）。`),
    `DN 标定点 = ${data.dnReferenceCores}物理核 / ${data.dnReferenceMemoryGb}GB / ${data.dnReferenceTps}TPS；性能分片与 DN 规格均引用该标定点`,
    ...data.tenantPlans.map((tenant) => `${displayTenantKey(getTenantKey(tenant), data.tenantPlans)} DN规格：${tenant.dnSpecFormula}；${tenant.dnSpecReason}`),
    `说明：官方指南按总 TPS/QPS 与单节点经验性能、数据量共同确定分片数。页面的单核线性折算仅用于规格初算；SQL 复杂度、热点、日志同步、存储延迟会破坏线性关系，生产必须 POC 校准。`,
    `DN 实例 = ${formatDnInstanceSummary(data)}`,
    `DN 跨租户部署 = ${data.resourceReduction.dnTenantPlacementLabel}${data.resourceReduction.configuredDnTenantPlacement === "auto" ? "（环境自动）" : "（手工指定）"}`,
    `副本角色 = ${data.tenantPlans.map((tenant) => `${displayTenantKey(getTenantKey(tenant), data.tenantPlans)} ${tenant.replicasPerShard}副本（1主+${Math.max(0, tenant.replicasPerShard - 1)}从）`).join("；")}`,
    `GTM 实例 = ${data.gtmBinding.groupCount} Group × ${data.gtmReplicasPerGroup} 副本 = ${data.gtmNodes}${data.configuredGtmReplicasPerGroup ? "（手工指定）" : "（自动推荐）"}；当前环境推荐每 Group ${data.recommendedGtmReplicasPerGroup} 副本`,
    `管理节点 = ${data.managementNodes} 个；当前环境建议 ${data.recommendedManagementNodes} 个`,
    `控制面实际落位 = 管理 ${data.serverSizing.controlPlaneAudit.actualManagementNodes}/${data.serverSizing.controlPlaneAudit.requestedManagementNodes}，GTM ${data.serverSizing.controlPlaneAudit.actualGtmNodes}/${data.serverSizing.controlPlaneAudit.requestedGtmNodes}`,
    "",
    "服务器配置与个数推算：",
    `规格来源 = ${data.serverSizing.serverSpec}；统一预留 ${round(data.serverSizing.reserveRatio * 100)}% 后，按“单站点、单租户”需求分别计算再汇总`,
    `站点容量系数 = ${getAzNames(data.mode, data.azCount).map((az, index) => `${az}:${round(data.siteCapacityFactors[index] * 100)}%`).join("，")}；同城生产中心固定对等，异地比例 ${round(data.drCapacityRatio * 100)}%`,
    `组件总量 = ${data.totalCn} CN + ${data.dnInstances} DN + ${data.gtmNodes} GTM + ${data.managementNodes} 管理节点`,
    `副本落盘容量 = SUM(租户规划数据量 × 副本数) = ${round(data.serverSizing.storedDataTb)}TB`,
    ...componentServerDefinitions.map(({ key, label }) => {
      const spec = data.serverSizing.componentSpecs[key];
      const requirement = data.serverSizing.requirements[key];
      return `${label} = ${spec.model} ${spec.sockets}路/${spec.cores}总物理核/${spec.memoryGb}GB/数据盘${spec.dataDiskTb}TB×${spec.dataDiskCount}，Max(实例 ${requirement.byInstances}, CPU ${requirement.byCpu}, 内存 ${requirement.byMemory}, 数据盘 ${requirement.byDisk}, 反亲和/租户密度 ${requirement.byAffinity}) = ${requirement.servers} 台`;
    }),
    `严格隔离基线（组件分层、单机 1 DN）= ${data.serverSizing.strictBaselineServers} 台；当前装箱估算缩减 ${data.serverSizing.savedServers} 台（${round(data.serverSizing.savingRatio * 100)}%）`,
    `独立部署 = ${data.serverSizing.dedicatedServers} 台；GTM+管理合设 = ${data.serverSizing.gtmMgrMixedServers} 台；CN+DN混合 = ${data.serverSizing.cnDnMixedServers} 台；全混布 = ${data.serverSizing.allMixedServers} 台`,
    `CN+DN混部判定：${data.serverSizing.mixedAnalyses.cnDn.detail}`,
    `GTM+管理混部判定：${data.serverSizing.mixedAnalyses.gtmManagement.detail}`,
    `双主机组混部 = CN+DN、GTM+管理 ${data.serverSizing.cnDnGtmMgrMixedServers} 台；GTM 亲和结果 = ${data.serverSizing.gtmAffinityLabel}`,
    `当前组件组合 = ${data.serverSizing.componentLayoutLabel}；${getDeploymentArchitectureText(data.serverSizing)}；数量估算 = ${data.serverSizing.recommendedServers} 台`,
    ...getLayoutFeasibilityAudits(data).map(formatLayoutFeasibility),
    ...getStorageCapacityAudits(data).map(item=>item.text),
    ...getRecoveryWorkspaceAudits(data).map(item=>item.text),
      getDnRebuildSummary(data).text,
      getReserveHostSummary(data).text,
      ...getTenantPlanningAudits(data).map(a=>a.status+"："+a.text),
      ...getGtmExpansionLines(data),
    ...getDataHorizonAudits(data).map(item=>item.text)
  ].join("\n");
  $("formulaOutput").textContent = text;
}

function formatSiteCnCounts(data){
  return getAzNames(data.mode,data.azCount).map((az,i)=>az+":"+data.tenantPlans.reduce((sum,t)=>sum+(t.cnByAz?.[i]??t.cnPerAz),0)).join(" / ");
}
function renderReverseFormula(data) {
  const text = [
    "资源约束反推公式：",
    `环境类型 = ${environmentLabels[data.environment]}，评分偏好 = ${goalLabels[data.goal]}`,
    `可用服务器口径 = FLOOR(${data.serverCount} × (1 - ${data.reserveRatio})) = ${data.usableServerCount} 台`,
    `CN 实例 = ${formatSiteCnCounts(data)}；总计 ${data.totalCn}。仅异地 CN 按各租户生产 AZ 目标 × 灾备比例向上取整。`,
    `CN 租户部署 = ${data.resourceReduction.cnTenantPlacementLabel}${data.resourceReduction.configuredCnTenantPlacement === "auto" ? "（环境自动）" : "（手工指定）"}`,
    `DN 租户部署 = ${data.resourceReduction.dnTenantPlacementLabel}${data.resourceReduction.configuredDnTenantPlacement === "auto" ? "（环境自动）" : "（手工指定）"}`,
    `DN 实例 = ${formatDnInstanceSummary(data)}；最大每Group副本 ${data.replicasPerShard}，不是所有租户统一副本数`,
    `GTM 实例 = ${data.gtmBinding.groupCount} Group × ${data.gtmReplicasPerGroup} 副本 = ${data.gtmNodes}${data.configuredGtmReplicasPerGroup ? "（手工指定）" : "（自动推荐）"}，管理节点 = ${data.managementNodes}`,
    `独立部署服务器估算 = CN ${data.componentSizing.cnServers} + DN ${data.componentSizing.dnServers} + GTM ${data.componentSizing.gtmServers} + 管理 ${data.componentSizing.managementServers} = ${data.requiredDedicatedServers} 台（总量及隔离约束估算，逐实例落位另验）`,
    `组件组合对比 = 独立 ${data.componentSizing.dedicatedServers} 台 / GTM+管理 ${data.componentSizing.gtmMgrMixedServers} 台 / CN+DN ${data.componentSizing.cnDnMixedServers} 台 / 双主机组 ${data.componentSizing.cnDnGtmMgrMixedServers} 台 / 全混布 ${data.componentSizing.allMixedServers} 台`,
    `严格隔离基线（组件分层、单机 1 DN）= ${data.componentSizing.strictBaselineServers} 台；当前组合估算缩减 ${data.componentSizing.savedServers} 台（${round(data.componentSizing.savingRatio * 100)}%）`,
    `GTM 部署亲和 = ${data.gtmAffinityLabel}；每 Group 副本推荐值 = ${data.recommendedGtmReplicasPerGroup}，当前采用 = ${data.gtmReplicasPerGroup}；管理节点建议值 = ${data.recommendedManagementNodes}，当前输入 = ${data.managementNodes}`,
    `控制面实际落位 = 管理 ${data.controlPlaneAudit.actualManagementNodes}/${data.controlPlaneAudit.requestedManagementNodes}，GTM ${data.controlPlaneAudit.actualGtmNodes}/${data.controlPlaneAudit.requestedGtmNodes}`,
    `CN+DN混部判定：${data.componentSizing.mixedAnalyses.cnDn.detail}`,
    `当前组件组合 = ${data.componentLayoutLabel}，按中心配额估算服务器 = ${data.requiredServerCount}`,
    ...getLayoutFeasibilityAudits(data).map(formatLayoutFeasibility),
    ...getStorageCapacityAudits(data).map(item=>item.text),
    ...getRecoveryWorkspaceAudits(data).map(item=>item.text),
      getDnRebuildSummary(data).text,
      getReserveHostSummary(data).text,
      ...getTenantPlanningAudits(data).map(a=>a.status+"："+a.text),
      ...getGtmExpansionLines(data),
    ...getDataHorizonAudits(data).map(item=>item.text),
    ...(data.centerQuotaAudit || []).map(site => `${site.az} 配额：需求 ${site.required} / 现有 ${site.available} / 已分配 ${site.assigned} / 缺口 ${site.missing} 台`),
    `当前按服务器序号轮转到各中心；满足上述中心配额需要总数至少 ${data.requiredServerCount} 台，未自动增加客户输入机器。`,
    `资源状态 = ${data.resourceState}`,
    "",
    "评分：",
    getReverseScoreSummary(data).text,
    getReverseScoreFormula(data)
  ].join("\n");
  $("formulaOutput").textContent = text;
}

function renderReversePlan(data) {
  const conclusion = getReverseConclusion(data);
  const cards = [
    ["评分偏好", `${environmentLabels[data.environment]} · ${goalLabels[data.goal]}（仅改变权重）`],
    ["资源状态", `${data.resourceState}，${conclusion}`],
    ["组件组合", `${data.componentLayoutLabel} · ${data.componentSizing.note}`],
    ["资源缩减", `${data.resourceReduction.presetLabel} · 基线 ${data.componentSizing.strictBaselineServers} 台，估算缩减 ${data.componentSizing.savedServers} 台`],
    ["GTM 部署亲和", data.gtmAffinityLabel],
    ["新增租户服务器策略", data.tenantPlans.map((tenant) => `${displayTenantKey(getTenantKey(tenant), data.tenantPlans)}: ${tenant.deploymentStrategyLabel}`).join("；")],
    ["CN 租户部署", data.resourceReduction.cnTenantPlacementLabel],
    ["CN 反亲和核对", data.environment === "production"
      ? `项目策略：同租户单机最多 ${data.resourceReduction.maxTenantCnPerServer} CN；实际落位 ${data.cnPlacementAudit.actual}/${data.cnPlacementAudit.requested}`
      : `POC 按机型密度部署；实际落位 ${data.cnPlacementAudit.actual}/${data.cnPlacementAudit.requested}`],
    ["DN 租户部署", data.resourceReduction.dnTenantPlacementLabel],
    ["GTM Group 副本", `${data.gtmBinding.groupCount} Group × ${data.gtmReplicasPerGroup} 副本 = ${data.gtmNodes} 实例（推荐每组 ${data.recommendedGtmReplicasPerGroup}）`],
    ["GTM 逐组核对", data.gtmGroupPlacementAudit.groups.map((group) => `${displayRole(group.groupKey, data.tenantPlans)} ${group.actual}/${group.expected}`).join("；") || "无 GTM Group"],
    ["控制面落位核对", `管理 ${data.controlPlaneAudit.actualManagementNodes}/${data.controlPlaneAudit.requestedManagementNodes}；GTM ${data.controlPlaneAudit.actualGtmNodes}/${data.controlPlaneAudit.requestedGtmNodes}`],
    ["服务器使用", `${data.serverPlan.filter((server) => server.roles.length > 0).length}/${data.serverCount} 台有部署组件`],
    ["推荐资源总量", `${data.totalCn} CN / ${data.businessTenants} 租户 / ${data.dnInstances} DN / ${data.gtmNodes} GTM / ${data.managementNodes} 管理`],
    ["租户分片与副本", data.tenantPlans.map((tenant) => `${displayTenantKey(getTenantKey(tenant), data.tenantPlans)}: ${tenant.shardCount}分片×${tenant.replicasPerShard}副本`).join("；")],
    ["DN 中心分布", `${data.dnCenterDistribution.centers.map((item) => `${item.az} ${item.instances}实例/${item.hosts}机`).join("；")}。${data.dnCenterDistribution.explanation}`],
    ["启发式参考分", getReverseScoreSummary(data).text]
  ];
  $("reversePlan").innerHTML = `${renderPlannedHostBom(data)}<p class="reverse-current-conclusion">${escapeAttr(conclusion)}</p><details id="reversePlanDetails"><summary>完整反推依据与逐台配置</summary>
    <div class="reverse-card-grid">
      ${cards.map(([key, value]) => `<div class="reverse-card"><span>${escapeAttr(key)}</span><strong>${escapeAttr(value)}</strong></div>`).join("")}
    </div>
    <div class="server-plan-list">
      ${data.serverPlan.map(renderServerPlanRow).join("")}
    </div></details>
  `;
}

function renderReductionPlan(data) {
  const reduction = data.resourceReduction;
  const sizing = data.reverse ? data.componentSizing : data.serverSizing;
  const selectedServers = data.reverse ? data.requiredServerCount : sizing.recommendedServers;
  const redlines = getResourceReductionRedlines(data);
  const statusClass = redlines.length ? "risk-high" : "risk-ok";
  const statusText = redlines.length
    ? `不通过：触发 ${redlines.length} 项红线，请修改勾选项或补充资源后重新计算`
      : "通过：当前多项缩减组合未触达硬红线";
  const selectedMeasures = getSelectedReductionMeasures(reduction);
  const colocation = getShardColocationState(data);
  const cnColocation = getCnTenantColocationState(data);
  const dnTenantColocation = getDnTenantColocationState(data);
  const gtmGroupColocation = getGtmGroupColocationState(data);
  const gtmManagementColocation = getGtmManagementColocationState(data);
  const advice = [
    reduction.allowCnTenantColocation
      ? cnColocation.serverCount
        ? `跨租户 CN 共宿已实际命中 ${cnColocation.serverCount} 台服务器：${cnColocation.hits.slice(0, 6).map((item) => `${item.serverId}[${item.tenants.map((key) => displayTenantKey(key, data.tenantPlans)).join("+")}]`).join("；")}。`
        : "跨租户 CN 混部已启用，但当前租户数量、CN 密度或服务器数量未产生实际共宿。"
      : "CN 按租户独立服务器落位，降低单机故障同时影响多个租户的范围。",
    reduction.allowDnTenantColocation
      ? dnTenantColocation.serverCount
        ? `跨租户 DN 共宿已实际命中 ${dnTenantColocation.serverCount} 台服务器：${dnTenantColocation.hits.slice(0, 6).map((item) => `${item.serverId}[${item.tenants.map((key) => displayTenantKey(key, data.tenantPlans)).join("+")}]`).join("；")}。同一 Group 副本反亲和仍是硬约束。`
        : "跨租户 DN 混部已启用，但当前租户数量、DN 密度或服务器数量未产生实际共宿。"
      : "DN 按租户独立物理服务器落位，避免单机故障同时影响多个租户。",
    reduction.allowShardColocation
      ? colocation.serverCount
        ? `不同 Group 共宿已实际命中 ${colocation.serverCount} 台服务器：${colocation.hits.slice(0, 6).map((item) => `${item.serverId} ${displayTenantKey(item.tenant, data.tenantPlans)}[${item.groups.map((group) => `G${group}`).join("+")}]`).join("；")}。`
        : `不同 Group 共宿策略已启用，但当前参数未产生实际共宿；单机同租户 DN 上限为 ${reduction.maxTenantDnPerServer}。`
      : "不同 Group 也按单机单 DN 隔离，服务器节省较少但故障域最清晰。",
    ["cnDnMixed", "cnDnGtmMgrMixed"].includes(sizing.effectiveLayout)
      ? "CN 与 DN 共享主机：适合 POC、非核心或已完成峰值叠加及故障切换压测的资源池。"
      : "CN 与 DN 当前保持主机隔离，计算和存储资源边界更清晰。",
    sizing.gtmAffinity === "management"
      ? gtmManagementColocation.serverCount
        ? `GTM 与管理节点合设已实际命中 ${gtmManagementColocation.serverCount} 台服务器：${gtmManagementColocation.hits.slice(0, 6).map((item) => `${item.serverId}[${displayRoles(item.gtmRoles).join("+")}+管理]`).join("；")}。各副本仍按站点和物理服务器分散。`
        : "已选择 GTM 与管理节点合设，但当前服务器水位或站点约束未形成实际共宿，请检查控制面服务器规格与数量。"
      : sizing.gtmAffinity === "tenantPool"
        ? "GTM 随租户组件全混布：仅限 POC，不作为核心生产基线。"
        : "GTM 独立部署：事务控制面隔离性最高。",
    reduction.allowGtmGroupColocation
      ? gtmGroupColocation.serverCount
        ? `不同 GTM Group 共宿已实际命中 ${gtmGroupColocation.serverCount} 台服务器：${gtmGroupColocation.hits.slice(0, 6).map((item) => `${item.serverId}[${displayRoles(item.groups).join("+")}]`).join("；")}。同一 GTM Group 副本仍保持物理服务器反亲和。`
        : "不同 GTM Group 共宿已启用；当前仅有一个 GTM Group，或资源与站点约束未产生实际共宿。"
      : "不同 GTM Group 按物理服务器隔离部署。",
    "可继续缩减的前提是单机 CPU、内存、数据盘、IOPS 和网络均低于规划水位；页面结果是初步装箱估算，最终以版本兼容清单、实测和厂商评审为准。"
  ];

  $("reductionPlan").innerHTML = `
    <div class="reduction-summary">
      <div class="reduction-stat"><span>已选缩减措施</span><strong>${selectedMeasures.join(" + ") || "独立部署"}</strong></div>
      <div class="reduction-stat"><span>严格隔离基线</span><strong>${sizing.strictBaselineServers} 台</strong></div>
      <div class="reduction-stat"><span>当前规划口径</span><strong>${selectedServers} 台</strong></div>
      <div class="reduction-stat"><span>估算缩减</span><strong>${sizing.savedServers} 台 / ${round(sizing.savingRatio * 100)}%</strong></div>
    </div>
    <p class="reduction-status ${statusClass}">${statusText}</p>
    ${renderLayoutFeasibility(data)}
    ${renderStorageCapacity(data)}
    ${redlines.length ? `<div class="redline-output"><strong>必须修改</strong><ul>${redlines.map((item) => `<li>${escapeAttr(item)}</li>`).join("")}</ul></div>` : ""}
    <ul class="reduction-advice">${advice.map((item) => `<li>${escapeAttr(item)}</li>`).join("")}</ul>
  `;
}

function getSelectedReductionMeasures(reduction) {
  const measures = [];
  if (reduction.allowCnTenantColocation) measures.push("跨租户 CN 共宿");
  if (reduction.allowDnTenantColocation) measures.push("跨租户 DN 共宿");
  if (reduction.allowShardColocation) measures.push("不同 Group 共宿");
  if (reduction.allowCnDnMixed) measures.push("CN/DN 混部");
  if (reduction.allowGtmManagementMixed) measures.push("GTM/管理混部");
  if (reduction.allowGtmGroupColocation) measures.push("不同 GTM Group 共宿");
  if (reduction.allowAllMixed) measures.push("全组件混部");
  return measures;
}

function getResourceReductionRedlines(data) {
  const storageRedlines=getStorageCapacityAudits(data).filter(item=>item.error).map(item=>item.text);
  if(getGtmExpansionAudit(data).blocking) storageRedlines.push(getGtmExpansionAudit(data).text);
  const redlines = [...getDnPlacementIssues(data),...storageRedlines,
    ...getTenantPlanningAudits(data).filter(a=>a.error).map(a=>a.text)];
  redlines.push(...getPlanRoleIdentityIssues(data));
  getInstanceFitIssues(data).forEach(issue => redlines.push(issue.text));
  getPlanServers(data).forEach(server => {
    const state = getServerAuditStatus(server);
    if (state.blocksDeployment) {
      redlines.push(`${server.id} 资源水位${state.status}：${state.detail}。请补全或修正资源信息，不能按零占用或校验通过处理。`);
    }
  });
  getDnFailureCoverage(data).filter(item=>item.error).forEach(item=>redlines.push(item.text));
  getDnTakeoverCapacity(data).filter(item=>item.error).forEach(item=>redlines.push(item.text));
  getDnHostPressure(data).filter(item=>item.error).forEach(item=>redlines.push(item.text));
  if (!data.reverse && data.dnCalibration?.requiresEvidence && !data.dnCalibration.source) {
    redlines.push("DN 自定义标定来源未填写：请补充机型、版本、SQL模型及压测记录；当前仅为工程估算，不能承诺生产性能。");
  }
  getActualBatchWindowAudits(data).filter(item => item.error)
    .forEach(item => redlines.push(item.text));
  getActualCnCapacityAudits(data).filter(item => item.error).forEach(item => redlines.push(item.text));
  data.tenantPlans.forEach(t=>(t.workloadIssues||[]).forEach(issue=>redlines.push(`${displayTenantKey(getTenantKey(t),data.tenantPlans)}：${issue}`)));
  (data.centerQuotaAudit || []).filter(site => site.missing).forEach(site => redlines.push(
    `${site.az} 主机配额不足：需求 ${site.required} 台，现有 ${site.available} 台，缺口 ${site.missing} 台；请补足目标中心资源。`
  ));
  const sizing = data.reverse ? data : data.serverSizing;
  const dnViolations = data.reverse ? data.dnReplicaHostViolations : data.serverSizing.dnReplicaHostViolations;
  const gtmViolations = data.reverse ? data.gtmReplicaHostViolations : data.serverSizing.gtmReplicaHostViolations;
  const managementViolations = data.reverse ? data.managementHostViolations : data.serverSizing.managementHostViolations;
  const cnTenantIsolationViolations = data.reverse ? data.cnTenantIsolationViolations : data.serverSizing.cnTenantIsolationViolations;
  const cnSameTenantHostViolations = data.reverse ? data.cnSameTenantHostViolations : data.serverSizing.cnSameTenantHostViolations;
  const cnPlacementAudit = data.reverse ? data.cnPlacementAudit : data.serverSizing.cnPlacementAudit;
  const dnTenantIsolationViolations = data.reverse ? data.dnTenantIsolationViolations : data.serverSizing.dnTenantIsolationViolations;
  const controlPlaneAudit = data.reverse ? data.controlPlaneAudit : data.serverSizing.controlPlaneAudit;
  const tenantResourcePoolAudit = data.reverse ? data.tenantResourcePoolAudit : data.serverSizing.tenantResourcePoolAudit;
  const gtmGroupPlacementAudit = data.reverse ? data.gtmGroupPlacementAudit : data.serverSizing.gtmGroupPlacementAudit;
  if (cnTenantIsolationViolations.length) {
    redlines.push(`CN 租户隔离冲突：${cnTenantIsolationViolations.map((item) => `${item.serverId}[${item.tenants.map((key) => displayTenantKey(key, data.tenantPlans)).join("+")}]`).join("、")}；请增加 CN 服务器或选择跨租户 CN 混部。`);
  }
  if (data.environment === "production" && cnSameTenantHostViolations.length) {
    redlines.push(`生产 CN 同租户同机：${cnSameTenantHostViolations.map((item) => `${item.serverId}[${displayTenantKey(item.tenant, data.tenantPlans)}×${item.count}]`).join("、")}；超过项目设定的同租户单机 CN 上限 ${data.resourceReduction.maxTenantCnPerServer}。`);
  }
  if (!cnPlacementAudit.complete) {
    redlines.push(`CN 落位不完整：实际 ${cnPlacementAudit.actual}/${cnPlacementAudit.requested}；${cnPlacementAudit.tenants.filter((tenant) => !tenant.complete).map((tenant) => `${displayTenantKey(tenant.tenant, data.tenantPlans)} ${tenant.actual}/${tenant.requested}`).join("、")}。请增加可用服务器，或核对已录密度、资源水位和故障余量。`);
  }
  if (dnTenantIsolationViolations.length) {
    redlines.push(`DN 租户隔离冲突：${dnTenantIsolationViolations.map((item) => `${item.serverId}[${item.tenants.map((key) => displayTenantKey(key, data.tenantPlans)).join("+")}]`).join("、")}；请增加 DN 服务器或明确选择跨租户 DN 混部。`);
  }
  if (!controlPlaneAudit.complete) {
    redlines.push(`控制面落位不完整：管理节点 ${controlPlaneAudit.actualManagementNodes}/${controlPlaneAudit.requestedManagementNodes}，GTM ${controlPlaneAudit.actualGtmNodes}/${controlPlaneAudit.requestedGtmNodes}；请增加可用主机或调整组件组合。`);
  }
  if (gtmGroupPlacementAudit && !gtmGroupPlacementAudit.complete) {
    redlines.push(`GTM Group 副本不完整：${gtmGroupPlacementAudit.groups.filter((group) => group.actual !== group.expected).map((group) => `${displayRole(group.groupKey, data.tenantPlans)} ${group.actual}/${group.expected}`).join("、")}；必须按每 Group 副本数补齐实例并保持副本反亲和。`);
  }
  if (tenantResourcePoolAudit && !tenantResourcePoolAudit.complete) {
    redlines.push(`新增租户资源池隔离冲突：${tenantResourcePoolAudit.violations.slice(0, 8).map((item) => `${item.serverId}[${displayRole(item.role, data.tenantPlans)}]`).join("、")}；独立部署租户的 CN、DN、专属 GTM 不得落入现有集群服务器。`);
  }
  const dedicatedDistributedTenants = data.tenantPlans.filter((tenant) => tenant.isDistributed && tenant.deploymentStrategy === "dedicated");
  if (dedicatedDistributedTenants.length && data.gtmBinding.kind === "shared") {
    redlines.push(`${dedicatedDistributedTenants.map((tenant) => displayTenantKey(getTenantKey(tenant), data.tenantPlans)).join("、")}选择新增独立服务器，但当前为系统级共享 GTM；若要求 GTM 也物理隔离，请将 GTM 绑定模式改为“每租户专属”。`);
  }
  if (dnViolations.length) {
    redlines.push(`DN 副本同机：${dnViolations.map((item) => displayRole(item.group, data.tenantPlans)).join("、")}；请增加 DN 可用服务器或降低共宿密度。`);
  }
  if (gtmViolations.length) {
    redlines.push(`GTM 副本同机：${gtmViolations.map((item) => displayRole(item.group, data.tenantPlans)).join("、")}；请增加 GTM/管理主机或改为 GTM 独立部署。`);
  }
  if (managementViolations.length) {
    redlines.push(`管理节点同机：${managementViolations.join("、")} 承载多个管理节点副本；请增加管理主机并保持一机一副本。`);
  }
  const capacityViolations = (data.reverse ? data.capacityViolations : sizing.capacityViolations)
    .filter(server => !server.resourceAudit?.issues?.length);
  if (capacityViolations.length) {
    redlines.push(`服务器安全水位超限：${capacityViolations.map((server) => server.id).join("、")}；请增加服务器或下调单机组件密度。`);
  }
  if (data.resourceReduction.productionMaximumRedline) {
    redlines.push("生产环境禁止 CN、DN、GTM、管理节点全混布；请取消“全组件混部”，改用分组混部或独立部署。");
  }
  if (data.resourceReduction.densityCapped) {
    redlines.push(`单机同租户 DN 上限 ${data.resourceReduction.configuredTenantLimit} 超过该 DN 机型的单机总实例上限 ${data.resourceReduction.maxDnPerServer}；请下调输入或修改服务器规格。`);
  }
  const managementFloor = getManagementPlanningFloor(data.environment, data.mode);
  if (data.managementNodes < managementFloor) {
    redlines.push(`管理节点 ${data.managementNodes} 个低于工具结构检查阈值 ${managementFloor} 个；请增加管理节点。`);
  }
  if (data.gtmNodes > 0 && data.configuredGtmReplicasPerGroup > 0 && data.gtmReplicasPerGroup < data.recommendedGtmReplicasPerGroup) {
    redlines.push(`每个 GTM Group 设置 ${data.gtmReplicasPerGroup} 副本，低于当前环境推荐的 ${data.recommendedGtmReplicasPerGroup} 副本；请增加副本或输入 0 恢复自动推荐。`);
  }
  const siteIssue=GoldenDBVersionCapabilities.productionSiteIssue(data);
  if (siteIssue) redlines.push(siteIssue);
  if (data.reverse && data.resourceState === "不足") {
    redlines.push(`当前 ${data.serverCount} 台服务器少于组件装箱所需 ${data.requiredServerCount} 台；请增加服务器或降低非高可用资源需求。`);
  }
  if (!data.reverse && sizing.serverPlan.filter((server) => server.roles.length).length > sizing.recommendedServers) {
    redlines.push("物理落位数量超过推荐服务器数，请增加服务器并重新生成拓扑。");
  }
  return redlines;
}

function getPlannedHostBom(data) {
 return GoldenDBPlannedHostBom.evaluate(getPlanServers(data).map(h=>({id:h.id,zone:h.az,
  types:h.roles.map(r=>isCnRole(r)?"CN":isDnRole(r)?"DN":isGtmRole(r)?"GTM":r==="管理节点"?"管理":"未知组件"),
  spec:h.spec?JSON.parse(JSON.stringify(h.spec)):null})));
}
function plannedBomRows(data) {
 const b=getPlannedHostBom(data);
 if(b.issues.length)return b.issues.map(i=>["清单异常",i,"",""]);
 return b.rows.map(r=>[r.zone,r.kind,r.spec?`${r.spec.model} / ${r.spec.cpuModel || "CPU型号待确认"} / ${r.spec.cores}物理核 / ${r.spec.memoryGb}GB / ${r.spec.diskTb}TB / ${r.spec.network} / ${r.spec.archLabel} / ${r.spec.osLabel}`:"规格待配置",r.count]);
}
function renderPlannedHostBom(data) {
 const b=getPlannedHostBom(data);
 return `<div class="planned-bom"><h4>当前规划服务器清单</h4><p>${b.total==null?"主机身份异常，暂不提供台数合计":`合计 ${b.total} 台；每个规划主机仅计一次，混布主机按组合归类。`}规划编号尚未核对实物资产；空闲主机不自动视为可用备机，采购前须核实型号、硬件、网络与库存。</p><div class="bom-scroll"><table><thead><tr><th>中心/AZ</th><th>承载类型</th><th>物理服务器配置</th><th>台数</th></tr></thead><tbody>${plannedBomRows(data).map(r=>`<tr>${r.map(v=>`<td>${escapeAttr(String(v))}</td>`).join("")}</tr>`).join("")}</tbody></table></div></div>`;
}

function renderBusinessServerPlan(data) {
  const sizing = data.serverSizing;
  const azNames = getAzNames(data.mode, data.azCount);
  const cards = [
    ["服务器规格来源", `${sizing.serverSpec} · ${sizing.profileLabel}`],
    ["组件组合方式", `${sizing.componentLayoutLabel} · ${sizing.componentLayoutNote}`],
    ["CN 租户部署", data.resourceReduction.cnTenantPlacementLabel],
    ["CN 反亲和核对", data.environment === "production"
      ? `项目策略：同租户单机最多 ${data.resourceReduction.maxTenantCnPerServer} CN；实际落位 ${sizing.cnPlacementAudit.actual}/${sizing.cnPlacementAudit.requested}`
      : `POC 按机型密度部署；实际落位 ${sizing.cnPlacementAudit.actual}/${sizing.cnPlacementAudit.requested}`],
    ["DN 租户部署", data.resourceReduction.dnTenantPlacementLabel],
    ["GTM 部署亲和", sizing.gtmAffinityLabel],
    ["新增租户服务器策略", data.tenantPlans.map((tenant) => `${displayTenantKey(getTenantKey(tenant), data.tenantPlans)}: ${tenant.deploymentStrategyLabel}`).join("；")],
    ["GTM Group 副本", `${data.gtmBinding.groupCount} Group × ${data.gtmReplicasPerGroup} 副本 = ${data.gtmNodes} 实例（推荐每组 ${data.recommendedGtmReplicasPerGroup}）`],
    ["GTM 逐组核对", sizing.gtmGroupPlacementAudit.groups.map((group) => `${displayRole(group.groupKey, data.tenantPlans)} ${group.actual}/${group.expected}`).join("；") || "无 GTM Group"],
    ["控制面落位核对", `管理 ${sizing.controlPlaneAudit.actualManagementNodes}/${sizing.controlPlaneAudit.requestedManagementNodes}；GTM ${sizing.controlPlaneAudit.actualGtmNodes}/${sizing.controlPlaneAudit.requestedGtmNodes}`],
    ["推荐资源总量", `${data.totalCn} CN / ${data.businessTenants} 租户 / ${data.dnInstances} DN / ${data.gtmNodes} GTM / ${data.managementNodes} 管理`],
    ["站点容量关系", `${azNames.map((az, index) => `${az} ${round(data.siteCapacityFactors[index] * 100)}%`).join("；")}。同城生产侧按对等容量，异地侧按显式灾备比例。`],
    ["租户分片与副本", data.tenantPlans.map((tenant) => `${displayTenantKey(getTenantKey(tenant), data.tenantPlans)}: ${tenant.shardCount}分片×${tenant.replicasPerShard}副本`).join("；")],
    ["资源预留后可用", `${sizing.usableSpec}，预留 ${round(sizing.reserveRatio * 100)}%`],
    ["服务器数量估算", `${sizing.recommendedServers} 台 · ${sizing.deploymentStyle}；实际可落位性见组件组合核验`],
    ["资源缩减对比", `严格隔离 ${sizing.strictBaselineServers} 台 → 当前 ${sizing.recommendedServers} 台，估算减少 ${sizing.savedServers} 台`],
    ["最终部署组成", getDeploymentArchitectureText(sizing)],
    ["独立部署口径", `${sizing.dedicatedServers} 台：CN ${sizing.cnServers} / DN ${sizing.dnServers} / GTM ${sizing.gtmServers} / 管理 ${sizing.managementServers}`],
    ["候选混布数量估算", `GTM+管理 ${sizing.gtmMgrMixedServers} 台 / CN+DN ${sizing.cnDnMixedServers} 台 / 双主机组 ${sizing.cnDnGtmMgrMixedServers} 台 / 全混布 ${sizing.allMixedServers} 台；估算不代表可落位`],
    ["混部台数判定", `CN+DN：${sizing.mixedAnalyses.cnDn.bottleneck}，${sizing.mixedAnalyses.cnDn.detail} GTM+管理：${sizing.mixedAnalyses.gtmManagement.bottleneck}，${sizing.mixedAnalyses.gtmManagement.detail}`],
    ["DN 中心分布", `${sizing.dnCenterDistribution.centers.map((item) => `${item.az} ${item.instances}实例/${item.hosts}机`).join("；")}。${sizing.dnCenterDistribution.explanation}`],
    ["副本落盘容量", `${round(sizing.storedDataTb)}TB，DN 容量口径需 ${sizing.dnServersByCapacity} 台`]
  ];

  $("businessServerPlan").innerHTML = `${renderPlannedHostBom(data)}<details><summary>展开估算依据与逐台配置（独立部署口径不相加）</summary>
    <div class="reverse-card-grid">
      ${cards.map(([key, value]) => `<div class="reverse-card"><span>${escapeAttr(key)}</span><strong>${escapeAttr(value)}</strong></div>`).join("")}
    </div>
    <div class="component-spec-output">
      ${componentServerDefinitions.map(({ key, label }) => {
        const spec = sizing.componentSpecs[key];
        const requirement = sizing.requirements[key];
        return `
          <article class="component-spec-row">
            <div><strong>${label}</strong><span>${spec.sourceLabel} · ${getComponentPlacementLabel(sizing.componentLayout, key)}</span></div>
            <b>${requirement.servers} 台</b>
            <small>${escapeAttr(spec.model)} · ${escapeAttr(spec.cpuModel)} · ${escapeAttr(spec.archLabel)} · ${escapeAttr(spec.osLabel)}</small>
            <i>${spec.sockets}路 / ${spec.cores}总物理核 / ${spec.memoryGb}GB · 数据盘 ${spec.dataDiskTb}TB×${spec.dataDiskCount}=${round(spec.diskTb)}TB · 单机≤${spec.maxInstances}实例</i>
            <i>网络 ${escapeAttr(spec.network)} · 系统盘 ${escapeAttr(spec.systemDisk)}</i>
            <em>独立口径 Max(实例 ${requirement.byInstances}, CPU ${requirement.byCpu}, 内存 ${requirement.byMemory}, 磁盘 ${requirement.byDisk}, 反亲和/租户密度 ${requirement.byAffinity})</em>
          </article>
        `;
      }).join("")}
    </div>
    <div class="server-plan-list">
      ${sizing.perAzServers.map((count, index) => `
        <article class="server-row">
          <strong>${azNames[index] || `AZ-${index + 1}`}</strong>
          <span>${count} 台</span>
          <small>${data.environment === "poc" ? "CN/DN/GTM/管理节点可混布验证" : "生产建议 CN、DN、GTM、管理节点分层隔离"}</small>
          <i>${data.mode === "twoSiteThreeDc" && index === 2 ? "异地灾备侧按接管能力预留" : "承载本中心租户资源与副本"}</i>
        </article>
      `).join("")}
    </div>
    <div class="physical-server-output">
      <div class="tenant-board-head">
        <strong>物理服务器配置及个数</strong>
        <span>按机房、主机组和组件实例逐台展开</span>
      </div>
      <div class="server-plan-list">${sizing.serverPlan.map(renderBusinessPhysicalServerRow).join("")}</div>
    </div></details>
  `;
}

function renderBusinessPhysicalServerRow(server) {
  const spec = server.spec;
  const audit = server.resourceAudit;
  const state = getServerAuditStatus(server);
  const specText = spec
    ? `${spec.model} · ${spec.sockets}路/${spec.cores}物理核 · ${spec.memoryGb}GB · ${formatHostDiskCapacity(server)} · 水位 CPU ${formatServerCpuLoad(server)} / 内存 ${formatResourcePercent(getServerResourceDisplay(server).memory)} / ${spec.storage?.mode==="net"?"净空间":"磁盘"} ${formatServerDiskLoad(server)}`
    : "预留机型待确认";
  return `
    <article class="server-row physical-output-row">
      <strong>${server.id}</strong>
      <span>${server.az} / ${server.rack}</span>
      <small>${escapeAttr(server.tenantPoolLabel || "现有集群共享服务器")} / ${escapeAttr(server.hostGroup)}：${escapeAttr(server.roles.length ? displayRoles(server.roles).join(" / ") : "故障接管与扩容预留")}</small>
      <i>${escapeAttr(specText)} · ${escapeAttr(state.status)}：${escapeAttr(state.detail)}</i>
    </article>
  `;
}

function renderServerPlanRow(server) {
  const roleText = server.roles.length ? displayRoles(server.roles).join(" / ") : "预留";
  return `
    <article class="server-row">
      <strong>${server.id}</strong>
      <span>${server.az}</span>
      <small>${escapeAttr(server.tenantPoolLabel || "现有集群共享服务器")}：${escapeAttr(roleText)}</small>
      <i>${escapeAttr(formatServerResourceSummary(server))} · ${escapeAttr(getServerAuditStatus(server).detail)}</i>
    </article>
  `;
}

function getReverseConclusion(data) {
  if(getGtmExpansionAudit(data).enabled) return "当前仅为扩容对比诊断，不能作为可直接实施的增量扩容方案；请核验现网基线并锁定既有绑定与物理落位";
  if (getTenantPlanningAudits(data).some(a=>a.error)) return "租户规划门禁未通过；当前不可作为可用部署方案，请先处理副本或集中式单分片初算缺口";
  if (getPlanServers(data).some(server=>getServerAuditStatus(server).blocksDeployment)) return "已部署主机资源未通过或未评估，请补全规格/审计并处理超限；当前不可作为可用部署方案";
  if (!getPlanRoleIdentityAudit(data).complete) return "实例身份或落位未通过，请先核对缺失、重复、中心与资源池，再评估扩容；当前不可作为可用部署方案";
  if (data.resourceState === "不足") return "需增加服务器或降低分片/副本/隔离要求；当前不可作为可用部署方案";
  if (getResourceReductionRedlines(data).length) return "仍存在未解决部署红线，当前不可作为可用部署方案；启发式参考分不能替代准入验证";
  if (data.storageDemandComplete === false) return "已录入资源可作初算，部分租户数据需求未评估，不能确认完整磁盘承载";
  if (data.environment === "poc") return "可用于 POC 验证，生产需重新按隔离规则评审";
  if (getTenantPlanningAudits(data).some(a=>a.status==="未评估")) return "资源仅供初算，集中式业务性能未评估，不能确认生产承载";
  if (data.resourceState === "临界") return "可做生产初评，建议扩容后上线";
  return "可作为生产架构初稿，仍需厂商评审和压测确认";
}

function getServerTypeLabel(type) {
  if (type === "compute") return "计算型";
  if (type === "storage") return "存储型";
  return "通用型";
}

function round(value) {
  return Number(value).toFixed(value >= 100 ? 0 : 2).replace(/\.00$/, "");
}

function renderTopology(data) {
  $("topology").classList.toggle("business-topology", !data.reverse);
  $("topology").classList.toggle("reverse-topology", data.reverse);
  const placement = getDeliverySitePlacement(data);
  const gaps=getTenantPlanningAudits(data).filter(a=>a.sizingGap);
  const notice=gaps.length
    ? `<div class="tenant-planning-summary" data-sizing-warning><div class="cn-placement-error">${escapeAttr(
      gaps.slice(0,2).map(a=>a.text).join(" ")+(gaps.length>2?` 另有 ${gaps.length-2} 项，请查看租户规划门禁。`:"")
    )}</div></div>` : "";
  const open=$("topology").querySelector?.(".architecture-detail")?.open;
  $("topology").innerHTML = notice + renderPptNetworkPlan(data, placement);
  if(open)$("topology").querySelector(".architecture-detail").open=true;
  if(data.demandOnly)document.querySelectorAll("[data-core-need]").forEach(el=>{
    const t=data.tenantPlans[Number(el.dataset.coreNeed)];
    if(t){el.textContent=t.cnSpecReason;el.hidden=false;}
  });
  $("serverTopology").innerHTML = notice + renderPptServerTopology(data, placement);
}

function renderExcelExportSummary(data) {
  $("excelExportSubtitle").textContent="两版 Excel 的「组网架构图」与页面共用三层视图。「组网规划」保留机柜和逐机明细。";
  const servers = getPlanServers(data);
  const dedicatedServers = servers.filter((server) => server.tenantPool && server.tenantPool !== "shared").length;
  $("excelExportStats").innerHTML = [
    `${data.azCount} 个中心 / AZ`,
    `${servers.length} 台规划主机`,
    `${data.businessTenants} 个租户`,
    ...(data.reverse ? [`库存 ${data.serverCount} 台`] : []),
    `${servers.filter(server => !server.roles.length).length} 台无实例落位`,
    dedicatedServers ? `${dedicatedServers} 台划入租户专用池` : "共享规划资源池"
  ].map((item) => `<span>${item}</span>`).join("");
}

function getPlanServers(data) {
  return data.reverse ? data.serverPlan : data.serverSizing.serverPlan;
}

// Delivery projection. Count host records and role entries independently of the identity verdict.
function getDeliverySitePlacement(data, servers = getPlanServers(data)) {
  const emptyCounts = () => ({ cn: 0, dn: 0, gtm: 0, management: 0 });
  const tenantCounts = () => ({ cn: 0, dn: 0, groups: 0 });
  const managementTargets = distributeCount(data.managementNodes, data.azCount);
  const sites = getAzNames(data.mode, data.azCount).map((name, index) => ({
    name, index, role: getSiteRole(data.mode, index, data.environment),
    hosts: [], unused: 0, dnPrimary: 0, dnGroups: new Set(), cnTenants: new Set(),
    missing: tenantCounts(), targetGroups: 0,
    tenants: new Map(data.tenantPlans.map(t => [getTenantKey(t), { target: tenantCounts(), valid: tenantCounts() }])),
    actual: emptyCounts(), target: { ...emptyCounts(), management: managementTargets[index] }
  }));
  const identity = getPlanRoleIdentityAudit(data);
  // Raw host entries stay visible. Only a unique role at the expected site, pool and host type earns credit.
  const targetGroups = new Set(), validGroups = new Set();
  for (const [role, { azIndex, component }] of identity.expected) {
    const site = sites[azIndex];
    if (!site) continue;
    site.target[component]++;
    if (component !== "cn" && component !== "dn") continue;
    const dn = component === "dn" ? parseDnPlacementRole(role) : null;
    const tenant = site.tenants.get(dn ? dn.tenant : parseCnTenant(role));
    const valid = identity.validRoleHosts.has(role);
    tenant.target[component]++;
    if (valid) tenant.valid[component]++;
    else site.missing[component]++;
    if (dn) {
      const key = JSON.stringify([azIndex, dn.tenant, dn.group]);
      if (!targetGroups.has(key)) {
        targetGroups.add(key);
        site.targetGroups++;
        tenant.target.groups++;
        site.missing.groups++;
      }
      if (valid && !validGroups.has(key)) {
        validGroups.add(key);
        tenant.valid.groups++;
        site.missing.groups--;
      }
    }
  }
  for (const host of servers) {
    const site = sites[host.azIndex];
    if (!site) continue;
    site.hosts.push(host);
    if (!host.roles.length) site.unused++;
    for (const role of host.roles) {
      const dn = parseDnPlacementRole(role);
      if (dn) {
        site.actual.dn++;
        site.dnGroups.add(JSON.stringify([dn.tenant, dn.group]));
        if (dn.role === "M") site.dnPrimary++;
      } else if (isCnRole(role)) {
        site.actual.cn++;
        site.cnTenants.add(parseCnTenant(role));
      } else if (isGtmRole(role)) {
        site.actual.gtm++;
      } else if (role === "管理节点") {
        site.actual.management++;
      }
    }
  }
  return { sites, identityComplete: identity.complete, unassignedHosts: servers.length - sites.reduce((n, site) => n + site.hosts.length, 0) };
}

function deliverySiteLines(data, site) {
  const { actual, target } = site;
  const cnFactor = round((data.siteCapacityFactors?.[site.index] ?? 1) * 100);
  return [
    `规划主机 ${site.hosts.length} 台（${site.unused} 台无实例落位）`,
    `落位 / 目标：CN ${actual.cn}/${target.cn} · DN ${actual.dn}/${target.dn}`,
    `落位 / 目标：GTM ${actual.gtm}/${target.gtm} · 管理 ${actual.management}/${target.management}`,
    `DN 主 ${site.dnPrimary} 个 · 覆盖 ${site.dnGroups.size}/${data.shardCount} Group`,
    `仅 CN 规划目标按 ${cnFactor}%`,
    `有效落位缺口：CN ${site.missing.cn} · DN 副本 ${site.missing.dn} · Group ${site.missing.groups}`,
    ...(site.targetGroups < data.shardCount ? [`本中心未安排副本：${data.shardCount - site.targetGroups} 个 Group`] : [])
  ];
}

function tenantSitePlacementLines(placement, tenantKey) {
  return placement.sites.map(site => {
    const { valid, target } = site.tenants.get(tenantKey);
    return `${site.name}  CN ${valid.cn}/${target.cn} · DN 副本 ${valid.dn}/${target.dn} · Group ${valid.groups}/${target.groups}`;
  });
}

function deliveryPoolLabel(server, data) {
  if (!server.tenantPool || server.tenantPool === "shared") return "共享规划资源池";
  const tenantKey = server.tenantPool.replace(/^tenant-/, "");
  return `${displayTenantKey(tenantKey, data.tenantPlans)}专用规划资源池`;
}

function renderDeliverySiteMetrics(data, site) {
  return `<div class="delivery-site-metrics" aria-label="中心落位摘要">${deliverySiteLines(data, site).map(line => `<span>${escapeAttr(line)}</span>`).join("")}</div>`;
}

function parseDnPlacementRole(role) {
  const match = role.match(/^(.*)-DN-G(\d+)-(Master|Slave\d*|Slave)$/);
  if (!match) return null;
  return {
    tenant: match[1],
    group: Number(match[2]),
    role: match[3] === "Master" ? "M" : `S${match[3].replace("Slave", "") || "1"}`
  };
}

function getTenantDnPlacements(server, tenantName) {
  return server.roles
    .map(parseDnPlacementRole)
    .filter((item) => item && item.tenant === tenantName)
    .sort((a, b) => a.group - b.group || a.role.localeCompare(b.role));
}

function getShardColocationState(data) {
  const servers = getPlanServers(data);
  const hits = [];
  servers.forEach((server) => {
    data.tenantPlans.forEach((tenant) => {
      const placements = getTenantDnPlacements(server, getTenantKey(tenant));
      const groups = [...new Set(placements.map((item) => item.group))];
      if (groups.length > 1) hits.push({ serverId: server.id, tenant: getTenantKey(tenant), groups });
    });
  });
  return {
    enabled: data.resourceReduction.allowShardColocation,
    hits,
    serverCount: new Set(hits.map((item) => item.serverId)).size
  };
}

function getCnTenantColocationState(data) {
  const hits = getPlanServers(data)
    .map((server) => ({ serverId: server.id, tenants: getServerCnTenants(server) }))
    .filter((item) => item.tenants.length > 1);
  return {
    enabled: data.resourceReduction.allowCnTenantColocation,
    hits,
    serverCount: hits.length
  };
}

function getDnTenantColocationState(data) {
  const hits = getPlanServers(data)
    .map((server) => ({ serverId: server.id, tenants: getServerDnTenants(server) }))
    .filter((item) => item.tenants.length > 1);
  return {
    enabled: data.resourceReduction.allowDnTenantColocation,
    hits,
    serverCount: hits.length
  };
}

function getGtmGroupColocationState(data) {
  const hits = getPlanServers(data)
    .map((server) => ({
      serverId: server.id,
      groups: [...new Set(server.roles.map(getGtmRoleGroupKey).filter(Boolean))]
    }))
    .filter((item) => item.groups.length > 1);
  return {
    enabled: data.resourceReduction.allowGtmGroupColocation,
    hits,
    serverCount: hits.length
  };
}

function getGtmManagementColocationState(data) {
  const hits = getPlanServers(data)
    .filter((server) => server.roles.some(isGtmRole) && server.roles.includes("管理节点"))
    .map((server) => ({
      serverId: server.id,
      gtmRoles: server.roles.filter(isGtmRole)
    }));
  return {
    enabled: data.resourceReduction.allowGtmManagementMixed,
    hits,
    serverCount: hits.length
  };
}

function renderTenantDnPlacement(placements) {
  if (!placements.length) return "";
  const uniqueGroups = [...new Set(placements.map((item) => item.group))];
  return `
    <div class="ppt-dn-placement ${uniqueGroups.length > 1 ? "is-colocated" : ""}">
      ${uniqueGroups.length > 1 ? `<span class="group-colocation-badge">同租户多 Group 共宿 · ${uniqueGroups.map((group) => `G${group}`).join(" + ")}</span>` : ""}
      <div class="ppt-dn-group-list">
        ${placements.map((item) => `<span class="ppt-dn-group-token">${escapeAttr(displayTenantKey(item.tenant))}-DN-G${item.group}-${escapeAttr(item.role)}<small class="role-spec">${escapeAttr(getRoleSpecLabel(`${item.tenant}-DN-G${item.group}-Master`))}</small></span>`).join("")}
      </div>
    </div>
  `;
}

// One row model for the professional page, PNG and both XLSX variants.
// Classify by role, not by host: a mixed host can legitimately serve several layers.
// One grid for the page, PNG and editable Excel. A host may appear in several
// layers, but each role is listed once and the inventory counts unique hosts.
function architectureView(data,placement){
  const {sites}=placement,tenants=data.tenantPlans,ids=new Set();
  const layers=[
    {name:"管理层",style:excelStyles.managementLayer},
    {name:"计算层",style:excelStyles.computeLayer},
    {name:"存储层",style:excelStyles.dataLayer}
  ];
  let vacant=0;
  const inventories=sites.map(site=>{
    const byLayer=layers.map(()=>new Map());
    for(const host of site.hosts){
      ids.add(host.id);
      if(!host.roles.length)vacant++;
      const rack=host.rack||"机柜待规划";
      const groups=layers.map(()=>[]);
      for(const role of host.roles){
        const item=deploymentInstance(role,tenants);
        const index=item.type==="management"?0:item.type==="dn"?2:1;
        const name=item.scope.length>48?item.name.replace(item.scope,item.key+"（见租户资源）"):item.name;
        groups[index].push({role,host:host.id,text:name+" · "+item.duty,primary:item.primary});
      }
      groups.forEach((instances,i)=>{
        if(!instances.length)return;
        const racks=byLayer[i];
        if(!racks.has(rack))racks.set(rack,[]);
        instances.forEach((instance,j)=>racks.get(rack).push({instance,
          server:j===0?{text:host.id+"\nIP："+(host.ip||"待规划"),span:instances.length}:null}));
      });
    }
    return byLayer.map(map=>Array.from(map,([name,lines])=>({name,lines})));
  });
  // Wrap large racks in batches without widening a city indefinitely.
  const slots= Math.min(3,Math.max(1,...inventories.flatMap(site=>site.map(racks=>racks.length))));
  const width=1+sites.length*slots*2;
  const rows=[];
  function line(){
    const cells=Array(width).fill(null);
    rows.push(cells);
    return cells;
  }
  const header=line();
  header[0]={text:"层级",kind:"corner",style:excelStyles.header};
  sites.forEach((site,i)=>{
    header[1+i*slots*2]={text:site.name+" · "+site.role+"（AZ"+(i+1)+"）  "+site.hosts.length+" 台",
      kind:"site",cols:slots*2,style:excelStyles.header};
  });
  layers.forEach((layer,k)=>{
    const first=rows.length;
    const racks=inventories.map(site=>site[k]);
    const max=Math.max(1,...racks.map(group=>group.length));
    for(let offset=0;offset<max;offset+=slots){
      const band=line();
      const columns=racks.flatMap(group=>Array.from({length:slots},(_,j)=>group[offset+j]));
      const height=Math.max(1,...columns.map(c=>c?.lines.length||0));
      columns.forEach((rack,i)=>{
        band[1+i*2]={text:rack?.name||"—",kind:"rack",cols:2,style:excelStyles.managementComponent};
      });
      for(let n=0;n<height;n++){
        const row=line();
        columns.forEach((rack,i)=>{
          const entry=rack?.lines[n],col=1+i*2;
          if(!entry){
            if(n===(rack?.lines.length||0))row[col]={text:rack?"":"—",kind:"empty",cols:2,span:height-n,style:excelStyles.reserve};
            return;
          }
          const {server,instance}=entry;
          if(server)row[col]={...server,kind:"host",style:excelStyles.sharedServer};
          row[col+1]={...instance,kind:instance.primary?"primary":"role",style:instance.primary?excelStyles.pass:excelStyles.body};
        });
      }
    }
    rows[first][0]={text:layer.name,kind:"band",layer:["management","compute","storage"][k],span:rows.length-first,style:layer.style};
  });
  const incomplete=!placement.identityComplete||placement.unassignedHosts||sites.some(s=>Object.values(s.missing).some(Boolean));
  const title="组网架构图 · "+ids.size+" 台主机 · "+tenants.length+" 个租户 · "+vacant+" 台空闲"+
      (incomplete?" · 落位待核":"")+(data.demandOnly?" · 待压测":"")+" · "+planExportDisposition(data).label;
  const shared=tenants.filter(t=>t.gtmLabel==="GTM-SYS 共享").map(t=>displayTenantKey(getTenantKey(t),tenants));
  const names=shared.join("、");
  const guide="左列为服务器与 IP，右列为租户、实例和角色。绿色标出 DN 主副本，G 表示分片组。跨层同编号为同一台主机。"+
    (shared.length?" 共享 GTM 服务于"+(names.length>50?shared.length+" 个租户，见租户资源":names)+"。":"")+
    (vacant?" 空闲主机见组网规划明细。":"");
  return {title,guide,slots,rows,width};
}

function architectureSheet(view){
  const widths=Array.from({length:view.width},(_,j)=>j===0?12:j%2?19:31);
  const rows=[],styles=[],merges=[],rowHeights={};
  const cells=[[{text:view.title,cols:view.width,style:excelStyles.header}],
    [{text:view.guide,cols:view.width,style:excelStyles.info}],...view.rows];
  cells.forEach((line,i)=>{
    const values=Array(view.width).fill(""),formats=Array(view.width).fill(excelStyles.body);
    let height=i<2?42:26;
    line.forEach((cell,col)=>{
      if(!cell)return;
      const {text,span=1,cols=1,style}=cell;
      values[col]=text;
      formats.fill(style,col,col+cols);
      if(span>1||cols>1)merges.push(excelColumnName(col)+(i+1)+":"+excelColumnName(col+cols-1)+(i+span));
      const available=widths.slice(col,col+cols).reduce((a,b)=>a+b,0)-4;
      const count=text.split("\n").reduce((n,part)=>n+Math.max(1,Math.ceil([...part].reduce((a,c)=>a+(c.codePointAt(0)>255?2:1),0)/available)),0);
      height=Math.max(height,Math.ceil((8+18*count)/span));
    });
    rows.push(values);styles.push(formats);rowHeights[i+1]=Math.min(409,height);
  });
  return {name:"组网架构图",rows,styles,merges,widths,rowHeights,freezeRows:3,freezeColumns:1,landscape:true,fitToPage:true};
}

function renderArchitecture(view){
  function line(cells){
    return '<tr>'+cells.map((cell,j)=>{
      if(!cell)return "";
      const {kind,text,cols=1,span=1}=cell;
      const tag=["corner","site","rack","band"].includes(kind)?"th":"td";
      const scope=tag==="td"?"":kind==="band"?' scope="rowgroup"':' scope="colgroup"';
      const border=cell.layer?' arch-'+cell.layer:j>0&&(j-1)%(view.slots*2)===0?" arch-divider":"";
      const instance=cell.role?' data-instance="'+escapeAttr(cell.role)+'" data-server="'+escapeAttr(cell.host)+'"':"";
      return '<'+tag+' class="arch-'+kind+border+'"'+scope+' colspan="'+cols+'" rowspan="'+span+'"'+instance+'>'+escapeAttr(text)+'</'+tag+'>';
    }).join("")+'</tr>';
  }
  const min=62+((view.width-1)/2)*240;
  return '<section class="architecture-map"><h3>'+escapeAttr(view.title)+'</h3><p>'+escapeAttr(view.guide)+'</p>'+
    '<div class="architecture-scroll" tabindex="0" role="region" aria-label="按机房和机柜对照部署">'+
    '<table data-min-width="'+min+'" style="min-width:'+min+'px"><colgroup><col style="width:60px">'+
    '<col style="width:94px"><col>'.repeat((view.width-1)/2)+'</colgroup><thead>'+line(view.rows[0])+
    '</thead><tbody>'+view.rows.slice(1).map(line).join("")+'</tbody></table></div></section>';
}
function renderPptNetworkPlan(data, placement = getDeliverySitePlacement(data)) {
  const colocation = getShardColocationState(data);
  const { layerDefinitions, siteLayerEntries } = buildDeploymentMatrix(placement);
  const siteColumns = placement.sites.map(site => {
    const { name: az, index: azIndex } = site;
    const entries = siteLayerEntries[azIndex];
    return `
      <section class="ppt-site-column ${isDisasterSite(data.mode, azIndex) ? "disaster" : ""}">
        <header><strong>${escapeAttr(az)}</strong><span>${escapeAttr(site.role)}</span></header>
        ${renderDeliverySiteMetrics(data, site)}
        <div class="ppt-host-groups">
          ${layerDefinitions.map(layer => entries[layer.key].map(entry => `
            <section class="ppt-host-group" data-layer="${layer.key}">
              <div class="ppt-host-group-title"><strong>${layer.label} · ${escapeAttr(entry.rackLabel)}</strong><span>${entry.servers.length} 台</span></div>
              <div class="ppt-logical-server-grid">
                ${entry.servers.map(server => renderPptLogicalServer(server, data)).join("")}
              </div>
            </section>`).join("")).join("") || `<div class="ppt-empty-site">本中心无规划主机记录</div>`}
        </div>
      </section>
    `;
  }).join("");

  return `
    ${renderArchitecture(architectureView(data,placement))}
    <details class="architecture-detail"><summary>查看机柜、IP、主机明细与落位校验</summary>
    <div class="cn-plan-overview">${renderTopologyOverview(data)}</div>
    <div class="ppt-network-board" style="--site-count:${data.azCount}">
      <div class="ppt-workload-row">
        <strong>业务需求租户</strong>
        ${data.tenantPlans.map((tenant) => `<span>${escapeAttr(displayTenantKey(getTenantKey(tenant), data.tenantPlans))} · ${escapeAttr(tenant.type)}</span>`).join("")}
      </div>
      ${!placement.identityComplete || placement.unassignedHosts ? '<p class="delivery-placement-note">落位清单存在待修正项，数量见各中心，详细原因见实例身份校验。</p>' : ""}
      <div class="deployment-guide">${escapeAttr(deploymentGuide(data))}</div>
      <div class="ppt-site-grid">${siteColumns}</div>
      <div class="ppt-link-band ${data.mode === "local1az" ? "single" : ""}">
        <i></i><span>${getNetworkLinkText(data.mode)}</span><i></i>
      </div>
      <div class="ppt-plan-note">
        <strong>${data.reverse ? data.componentLayoutLabel : data.serverSizing.componentLayoutLabel}</strong>
        <span>同一台服务器只列一次，跨层混布归入融合层。${colocation.enabled ? `同租户多 Group 共宿实际命中 ${colocation.serverCount} 台。` : "同租户不同 Group 未启用共宿。"}</span>
      </div>
    </div></details>
  `;
}

function renderDeploymentHost(server, data, specText = "") {
  const physical = !!specText;
  const kind = physical ? "physical-server" : "ppt-logical-server";
  const vacancy = server.roles.length ? "" : deploymentVacancy(server, data);
  const rack = server.rack || "机柜待核";
  const items = server.roles.map(role => {
    const item = deploymentInstance(role, data.tenantPlans);
    const detail = physical && getRoleSpecLabel(role, data);
    return `<div class="deployment-instance ${item.primary ? "primary" : item.type}" data-role="${escapeAttr(role)}">
      <span class="ppt-role-pill ${item.type} ${item.type === "dn" ? "ppt-dn-group-token" : ""}" title="${escapeAttr(item.title)}">${escapeAttr(item.name)}</span>
      <b>${item.duty}</b>${detail ? `<small>${escapeAttr(detail)}</small>` : ""}
    </div>`;
  }).join("");
  return `<article class="${kind} deployment-host ${vacancy ? (vacancy.startsWith("CN") ? "placement-error" : "reserve") : ""}"
      data-host-id="${escapeAttr(server.id)}" data-rack="${escapeAttr(rack)}">
    <div class="deployment-id"><strong>${escapeAttr(server.id)}</strong><span>IP：待规划</span></div>
    <div class="deployment-pool">${escapeAttr(deliveryPoolLabel(server, data))} · ${escapeAttr(server.hostGroup || "通用资源池")}${physical ? ` · ${escapeAttr(specText)}` : ""}</div>
    ${items || `<p>${vacancy}</p>`}
  </article>`;
}

function renderPptLogicalServer(server, data) {
  return renderDeploymentHost(server, data);
}

function renderPptRolePill(role) {
  const type = isCnRole(role) ? "cn" : isDnRole(role) ? "dn" : isGtmRole(role) ? "gtm" : "management";
  const label = displayRole(role)
    .replace(/-Master$/, "-M")
    .replace(/-Slave(\d*)$/, (_, no) => `-S${no || "1"}`);
  const detail = getRoleSpecLabel(role);
  return `<span class="ppt-role-pill ${type}" title="${escapeAttr(displayRole(role))}">${escapeAttr(label)}${detail?`<small class="role-spec">${escapeAttr(detail)}</small>`:""}</span>`;
}

function getRoleSpecLabel(role, data = latestDesignData) {
  if (!data || (!isCnRole(role) && !isDnRole(role))) return "";
  const d = getRoleResourceDemand(role, data.tenantPlans, data);
  if (d.unknown) return "规格未评估（角色身份非法或未知）";
  return `${d.cpu}物理核 / ${d.memory}GB${isDnRole(role) ? (d.diskUnknown ? " / 数据未评估" : ` / 数据${formatFitValue(d.disk)}TB`) : ""}`;
}

function renderPptServerTopology(data, placement = getDeliverySitePlacement(data)) {
  return `
    <div class="physical-topology-board" style="--site-count:${data.azCount}">
      <div class="deployment-guide">${escapeAttr(deploymentGuide(data))}</div>
      <div class="physical-site-grid">
        ${placement.sites.map(site => {
          const { name: az, index: azIndex } = site;
          const racks = groupServersByRack(site.hosts);
          return `
            <section class="physical-site ${isDisasterSite(data.mode, azIndex) ? "disaster" : ""}">
              <header><strong>${escapeAttr(az)}</strong><span>${escapeAttr(site.role)}</span></header>
              ${renderDeliverySiteMetrics(data, site)}
              <div class="rack-grid">
                ${racks.map(([rack, rackServers]) => `
                  <section class="rack-group">
                    <div class="rack-title"><strong>${escapeAttr(rack)}</strong><span>${rackServers.length} 台</span></div>
                    <div class="physical-server-grid">${rackServers.map((server) => renderPhysicalServer(server, data)).join("")}</div>
                  </section>
                `).join("") || `<div class="ppt-empty-site">本中心无规划主机记录</div>`}
              </div>
            </section>
          `;
        }).join("")}
      </div>
      <div class="physical-link-row"><span>${getNetworkLinkText(data.mode)}</span></div>
    </div>
  `;
}

function renderPhysicalServer(server, data) {
  const spec = server.spec;
  const specText = spec
    ? `${spec.model} · ${spec.sockets}路/${spec.cores}物理核 · ${spec.memoryGb}GB · ${formatHostDiskCapacity(server)}`
    : `${data.cpuCores || "-"}核 · ${data.memoryGb || "-"}GB · ${data.diskTb || "-"}TB`;
  return renderDeploymentHost(server, data, specText);
}

function groupServersByHostGroup(servers) {
  const groups = new Map();
  servers.forEach((server) => {
    const key = server.hostGroup || "通用服务器";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(server);
  });
  return [...groups.entries()];
}

function groupServersByRack(servers) {
  const groups = new Map();
  servers.forEach((server) => {
    const key = server.rack || "机柜待核";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(server);
  });
  return [...groups.entries()];
}

function getSiteRole(mode, index, environment) {
  if (mode === "local1az") return environment === "production" ? "生产机房（单机房）" : "POC / 本地验证中心";
  if (mode === "local2az") return index === 0 ? "生产机房" : "同城高可用机房";
  if (mode === "twoSiteThreeDc") return ["生产中心", "同城中心", "异地灾备中心"][index] || "灾备中心";
  return ["生产中心", "生产同城中心", "异地中心", "异地同城中心", "远程兜底中心"][index] || "容灾中心";
}

function isDisasterSite(mode, index) {
  if (mode === "twoSiteThreeDc") return index === 2;
  if (mode === "threeSiteFiveDc") return index >= 2;
  return false;
}

function getNetworkLinkText(mode) {
  if (mode === "local1az") return "单机房内部业务网 / 管理网 / 存储网隔离";
  return "示意站点链路。未绑定目标构建、实际复制确认策略与故障演练，不能保证 RPO/RTO。";
}

function renderBusinessTopology(data) {
  const layout = getBusinessLayout(data.mode);
  const svg = renderLinks(layout.links);
  const overview = renderTopologyOverview(data);
  const sites = layout.sites.map((site,i) => renderBusinessSite(site, data,i)).join("");
  const haMatrix = renderBusinessHaMatrix(data);

  return `${svg}${overview}${sites}${haMatrix}`;
}

function getBusinessLayout(mode) {
  if (mode === "local1az") {
    return {
      sites: [
        { id: "local", name: "本地机房", role: "POC/验证中心", x: 18, y: 12, w: 64, h: 38 }
      ],
      links: []
    };
  }
  if (mode === "local2az") {
    return {
      sites: [
        { id: "a", name: "AZ-A", role: "生产机房", x: 5, y: 12, w: 42, h: 42 },
        { id: "b", name: "AZ-B", role: "同城机房", x: 53, y: 12, w: 42, h: 42 }
      ],
      links: [["a", "b", "sync"]]
    };
  }
  if (mode === "twoSiteThreeDc") {
    return {
      sites: [
        { id: "a", name: "中心 A", role: "生产中心", x: 4, y: 10, w: 29, h: 43 },
        { id: "b", name: "中心 B", role: "同城中心", x: 36, y: 10, w: 29, h: 43 },
        { id: "c", name: "中心 C", role: "异地灾备", x: 69, y: 16, w: 27, h: 37, disaster: true }
      ],
      links: [
        ["a", "b", "sync"],
        ["b", "c", "async"],
        ["a", "c", "async"]
      ]
    };
  }
  return {
    sites: [
      { id: "a1", name: "A1", role: "生产中心", x: 3, y: 9, w: 27, h: 25 },
      { id: "a2", name: "A2", role: "同城中心", x: 3, y: 39, w: 27, h: 23 },
      { id: "b1", name: "B1", role: "异地热备", x: 37, y: 9, w: 27, h: 25 },
      { id: "b2", name: "B2", role: "异地同城备", x: 37, y: 39, w: 27, h: 23 },
      { id: "c1", name: "C1", role: "远程兜底", x: 71, y: 24, w: 26, h: 28, disaster: true }
    ],
    links: [
      ["a1", "a2", "sync"],
      ["b1", "b2", "sync"],
      ["a1", "b1", "async"],
      ["a2", "b2", "async"],
      ["b1", "c1", "async"]
    ]
  };
}

function renderBusinessSite(site, data, azIndex) {
  const roles=getSitePlacedRoles(data,azIndex);
  const cnText = `${roles.filter(isCnRole).length} CN`;
  const dnText = site.disaster && data.mode !== "threeSiteFiveDc"
    ? "灾备副本"
    : `${data.shardCount} Group`;
  const gtmText = `${roles.filter(isGtmRole).length} GTM`;
  const mgrText = site.disaster ? "管理备" : "管理节点";
  const tenantBrief = data.tenantPlans
    .slice(0, 3)
    .map((tenant) => `<span>${escapeAttr(displayTenantKey(getTenantKey(tenant)))}: CN ${tenant.cnPerAz}/AZ · DN ${tenant.shardCount}G×${tenant.replicasPerShard}</span>`)
    .join("");

  return `
    <section class="site business-site ${site.disaster ? "disaster-site" : ""}" style="left:${site.x}%;top:${site.y}%;width:${site.w}%;height:${site.h}%">
      <div class="site-title"><span>${site.name}</span><small>${site.role}</small></div>
      <div class="node-grid">
        <div class="node cn"><strong>${cnText}</strong><small>租户计算入口，多 CN 负载均衡</small></div>
        <div class="node dn"><strong>${dnText}</strong><small>${getDnRoleText(site, data)}</small></div>
        <div class="node gtm"><strong>${gtmText}</strong><small>${data.gtmBinding.kind === "shared" ? "共享事务域" : "租户事务域"}</small></div>
        <div class="node mgr"><strong>${mgrText}</strong><small>OMM/Insight 管理面 HA</small></div>
      </div>
      <div class="site-tenant-strip">${tenantBrief}</div>
    </section>
  `;
}

function renderBusinessHaMatrix(data) {
  const tenantCards = data.tenantPlans
    .slice(0, 4)
    .map((tenant) => `
      <article class="business-ha-tenant">
        <div>
          <strong>${escapeAttr(displayTenantKey(getTenantKey(tenant), data.tenantPlans))}</strong>
          <span>${escapeAttr(tenant.type)}</span>
        </div>
        <p>CN：${tenant.cnPerAz}/AZ，单 CN 推荐 ${tenant.cnSpecLabel || `${tenant.cnCores}C/${tenant.cnMemoryGb}GB`}；DN：${tenant.shardCount} Group，单 DN 推荐 ${tenant.dnSpecLabel || `${tenant.dnCores}C/${tenant.dnMemoryGb}GB`}。</p>
        <small>GTM：${tenant.gtmGroupText}；管理节点：${data.managementNodes} 个实例管控租户拓扑、监控、切换。</small>
      </article>
    `)
    .join("");

  return `
    <section class="business-ha-matrix">
      <div class="business-ha-head">
        <strong>地域 / 租户 / 组件高可用架构</strong>
        <span>${modeLabels[data.mode]} · ${data.serverSizing.recommendedServers} 台服务器建议 · ${data.serverSizing.componentLayoutLabel}</span>
      </div>
      <div class="business-ha-grid">${tenantCards}</div>
    </section>
  `;
}

function renderReverseTopology(data) {
  const servers = data.serverPlan.slice(0, 24);
  const hiddenServerCount = Math.max(0, data.serverPlan.length - servers.length);
  const tenantMap = data.tenantPlans
    .slice(0, 8)
    .map((tenant) => `
      <article class="reverse-tenant-map-card">
        <strong>${escapeAttr(displayTenantKey(getTenantKey(tenant), data.tenantPlans))}</strong>
        <span>${escapeAttr(tenant.type)}</span>
        <small>CN ${tenant.cnPerAz}/AZ · DN ${tenant.shardCount} Group × ${tenant.replicasPerShard} 副本 = ${tenant.dnInstances} 实例</small>
        <small>${tenant.gtmGroupText}</small>
      </article>
    `)
    .join("");
  const tenantRelationChains = data.tenantPlans
    .slice(0, 6)
    .map((tenant) => renderTenantComponentChain(tenant, data.serverPlan))
    .join("");
  const serverTiles = renderTopologyServerTiles(servers);

  return `
    ${renderTopologyOverview(data)}
    <div class="reverse-topology-board">
      <section class="reverse-cluster-summary">
        <div class="reverse-summary-card cluster">
          <strong>${data.serverCount}</strong>
          <span>服务器节点</span>
          <small>${data.resourceState} · 当前组合至少 ${data.requiredServerCount} 台</small>
        </div>
        <div class="reverse-summary-card tenant">
          <strong>${data.businessTenants}</strong>
          <span>租户实例</span>
          <small>${data.distributedTenants} 个分布式租户</small>
        </div>
        <div class="reverse-summary-card cn">
          <strong>${data.totalCn}</strong>
          <span>CN 总实例</span>
          <small>${data.cnPerAz}/AZ</small>
        </div>
        <div class="reverse-summary-card dn">
          <strong>${data.dnInstances}</strong>
          <span>DN 副本实例</span>
          <small>${data.shardCount} Group · ${data.replicasPerShard} 最大副本</small>
        </div>
        <div class="reverse-summary-card gtm">
          <strong>${data.gtmNodes}</strong>
          <span>GTM 实例</span>
          <small>${data.gtmBinding.groupCount} 个 GTM Group</small>
        </div>
        <div class="reverse-summary-card mgr">
          <strong>${data.managementNodes}</strong>
          <span>管理节点</span>
          <small>OMM / Insight</small>
        </div>
      </section>

      <section class="reverse-server-section">
        <div class="reverse-section-title">
          <strong>服务器节点与组件分布</strong>
          <span>${data.componentLayoutLabel} · ${modeLabels[data.mode]}</span>
        </div>
        <div class="reverse-server-grid">${serverTiles}</div>
        ${hiddenServerCount ? `<div class="tenant-overflow">其余 ${hiddenServerCount} 台服务器按同一规则继续分布</div>` : ""}
      </section>

      <section class="reverse-tenant-map">
        <div class="reverse-section-title">
          <strong>租户资源映射</strong>
          <span>租户包含 CN、DN Group、副本与 GTM 绑定</span>
        </div>
        <div class="reverse-tenant-map-grid">${tenantMap}</div>
      </section>

      <section class="reverse-tenant-chain-section">
        <div class="reverse-section-title">
          <strong>租户 / CN / DN / GTM 关系链</strong>
          <span>按租户命名组件，明确租户资源归属与访问路径</span>
        </div>
        <div class="tenant-chain-list">${tenantRelationChains}</div>
      </section>
    </div>
  `;
}

function renderTopologyServerTiles(servers) {
  return servers.map((server) => {
    const roleGroups = summarizeServerRoles(server.roles);
    return `
      <article class="reverse-server-node ${server.roles.length ? "" : "reserve"}">
        <div>
          <strong>${server.id}</strong>
          <span>${server.az}</span>
        </div>
        <p>${escapeAttr(roleGroups)}</p>
        <small class="reverse-server-detail">${escapeAttr(renderServerRoleDetail(server.roles))}</small>
        <small>${escapeAttr(formatServerResourceSummary(server))} · ${server.roles.length ? `${server.roles.length} 组件实例` : "预留节点"}</small>
      </article>
    `;
  }).join("");
}

function renderTenantComponentChain(tenant, serverPlan) {
  const tenantCnRoles = getTenantRolesFromServers(getTenantKey(tenant), serverPlan, isCnRole);
  const cnNodes = (tenantCnRoles.length
    ? tenantCnRoles
    : Array.from({ length: tenant.cnPerAz }, (_, index) => `${getTenantKey(tenant)}-CN${index + 1}`))
    .slice(0, 8);
  const dnNodes = [];
  for (let group = 1; group <= Math.min(tenant.shardCount, 4); group += 1) {
    dnNodes.push(`${getTenantKey(tenant)}-DN-G${group}-Master`);
    const slaveCount = Math.min(Math.max(0, tenant.replicasPerShard - 1), 2);
    for (let slave = 1; slave <= slaveCount; slave += 1) {
      dnNodes.push(`${getTenantKey(tenant)}-DN-G${group}-Slave${slave}`);
    }
  }
  const hiddenDn = tenant.shardCount > 4 || tenant.replicasPerShard > 3
    ? `<span class="tenant-chain-more">其余 DN：${tenant.shardCount} Group × ${tenant.replicasPerShard} 副本继续展开</span>`
    : "";
  const tenantGtmRoles = getTenantGtmRolesFromServers(tenant, serverPlan);
  const gtmNodes = tenantGtmRoles.length ? tenantGtmRoles : tenant.isDistributed
    ? [tenant.gtmLabel.includes("共享") ? "GTM-SYS" : `${getTenantKey(tenant)}-GTM1`]
    : ["GTM 可选"];
  const cnServerText = renderComponentServerMap(cnNodes, serverPlan, "cn");
  const dnServerText = renderComponentServerMap(dnNodes, serverPlan, "dn");
  const gtmServerText = renderComponentServerMap(gtmNodes, serverPlan, "gtm");

  return `
    <article class="tenant-chain-card">
      <div class="tenant-chain-root">
        <strong>${escapeAttr(displayTenantKey(getTenantKey(tenant)))}</strong>
        <small>${escapeAttr(tenant.type)}</small>
      </div>
      <div class="tenant-chain-arrow">应用连接</div>
      <div class="tenant-chain-group cn">
        <b>CN 计算入口</b>
        <div>${cnNodes.map((node) => `<span>${escapeAttr(displayRole(node))}</span>`).join("")}</div>
        <small class="tenant-chain-server-map">${escapeAttr(cnServerText)}</small>
      </div>
      <div class="tenant-chain-arrow">路由访问</div>
      <div class="tenant-chain-group dn">
        <b>DN 分片与副本</b>
        <div>${dnNodes.map((node) => `<span>${escapeAttr(displayRole(node))}</span>`).join("")}${hiddenDn}</div>
        <small class="tenant-chain-server-map">${escapeAttr(dnServerText)}</small>
      </div>
      <div class="tenant-chain-arrow">全局事务</div>
      <div class="tenant-chain-group gtm">
        <b>GTM 绑定</b>
        <div>${gtmNodes.map((node) => `<span>${escapeAttr(displayRole(node))}</span>`).join("")}<small>${escapeAttr(tenant.gtmGroupText)}</small></div>
        <small class="tenant-chain-server-map">${escapeAttr(gtmServerText)}</small>
      </div>
    </article>
  `;
}

function getTenantRolesFromServers(tenantName, serverPlan, predicate) {
  const roles = [];
  serverPlan.forEach((server) => {
    server.roles.forEach((role) => {
      if (role.startsWith(`${tenantName}-`) && predicate(role) && !roles.includes(role)) {
        roles.push(role);
      }
    });
  });
  return roles;
}

function getTenantGtmRolesFromServers(tenant, serverPlan) {
  const roles = [];
  serverPlan.forEach((server) => {
    server.roles.forEach((role) => {
      const matchesDedicated = role.startsWith(`${getTenantKey(tenant)}-GTM`);
      const matchesShared = tenant.gtmLabel.includes("共享") && role.startsWith("GTM-SYS");
      if ((matchesDedicated || matchesShared) && !roles.includes(role)) {
        roles.push(role);
      }
    });
  });
  return roles.slice(0, 4);
}

function renderComponentServerMap(nodes, serverPlan, type) {
  const pairs = nodes
    .map((node) => {
      const server = findServerForComponent(node, serverPlan, type);
      return server ? `${displayRole(node)}@${server.id}` : `${displayRole(node)}@待分配`;
    })
    .slice(0, 5);
  const more = nodes.length > 5 ? ` / +${nodes.length - 5} 项` : "";
  return `服务器关联：${pairs.join(" / ")}${more}`;
}

function findServerForComponent(node, serverPlan, type) {
  if (type === "gtm" && node === "GTM-SYS") {
    return serverPlan.find((server) => server.roles.some((role) => role.startsWith("GTM-SYS") || role === "GTM"));
  }
  return serverPlan.find((server) => server.roles.some((role) => {
    if (type === "dn") return role === `DN ${node}` || role.includes(node);
    return role === node || role.includes(node);
  }));
}

function summarizeServerRoles(roles) {
  if (!roles.length) return "预留资源";
  const cn = roles.filter(isCnRole).length;
  const gtm = roles.filter(isGtmRole).length;
  const mgr = roles.filter((role) => role === "管理节点").length;
  const dnMaster = roles.filter((role) => isDnRole(role) && /-Master$/.test(role)).length;
  const dnSlave = roles.filter((role) => isDnRole(role) && /-Slave\d*$/.test(role)).length;
  const parts = [];
  if (cn) parts.push(`CN×${cn}`);
  if (dnMaster) parts.push(`DN-M×${dnMaster}`);
  if (dnSlave) parts.push(`DN-S×${dnSlave}`);
  if (gtm) parts.push(`GTM×${gtm}`);
  if (mgr) parts.push(`管理×${mgr}`);
  return parts.join(" / ") || roles.join(" / ");
}

function renderServerDnGroupMap(roles) {
  const tenants = new Map();
  roles.map(parseDnPlacementRole).filter(Boolean).forEach((item) => {
    if (!tenants.has(item.tenant)) tenants.set(item.tenant, []);
    tenants.get(item.tenant).push(item);
  });
  if (!tenants.size) return "";
  return `
    <div class="physical-dn-group-map">
      ${[...tenants.entries()].map(([tenant, placements]) => {
        const groups = [...new Set(placements.map((item) => item.group))];
        return `<span class="${groups.length > 1 ? "is-colocated" : ""}">${placements
          .sort((a, b) => a.group - b.group || a.role.localeCompare(b.role))
          .map((item) => `${escapeAttr(displayTenantKey(tenant))}-DN-G${item.group}-${escapeAttr(item.role)}`)
          .join(" + ")}${groups.length > 1 ? " · 多Group共宿" : ""}</span>`;
      }).join("")}
    </div>
  `;
}

function renderServerCnTenantMap(roles) {
  const tenants = [...new Set(roles.map(parseCnTenant).filter(Boolean))];
  if (!tenants.length) return "";
  return `<div class="physical-cn-tenant-map ${tenants.length > 1 ? "is-shared" : ""}"><b>CN 租户</b><span>${escapeAttr(tenants.map((key) => displayTenantKey(key)).join(" + "))}${tenants.length > 1 ? " · 跨租户共宿" : " · 独立"}</span></div>`;
}

function renderServerGtmGroupMap(roles) {
  const groups = [...new Set(roles.map(getGtmRoleGroupKey).filter(Boolean))];
  if (groups.length < 2) return "";
  return `<div class="physical-gtm-group-map"><b>GTM Group</b><span>${escapeAttr(displayRoles(groups).join(" + "))} · 跨组共宿</span></div>`;
}

function renderServerRoleDetail(roles) {
  if (!roles.length) return "无组件，作为扩容或故障接管预留";
  const visible = displayRoles(roles.slice(0, 4)).join(" / ");
  const hidden = roles.length > 4 ? ` / +${roles.length - 4} 项` : "";
  return `${visible}${hidden}`;
}

// Index once per review. Role identity, site, pool and resource checks precede
// counting. Losing one physical host removes all of its eligible roles together.
function getCnHostInventory(data) {
  const servers=getPlanServers(data), identity=getPlanRoleIdentityAudit(data);
  const hosts=[], buckets=new Map(), ids=new Map();
  const tenants=new Map(data.tenantPlans.map(t=>[getTenantKey(t),t]));
  const key=(tenant,workload,site)=>JSON.stringify([tenant,workload,site]);
  for (const host of servers) ids.set(host.id,(ids.get(host.id)??0)+1);
  for (const host of servers) {
    const validId=typeof host.id==="string" && !!host.id.trim() && host.id===host.id.trim() && ids.get(host.id)===1;
    let status=getServerAuditStatus(host);
    const audit=host.resourceAudit;
    if (status.severity==="pass" && !["cpu","memory","disk"].every(key=>
        withinResourceBudget(audit.used?.[key],audit.usable?.[key]))) {
      status={status:"预算待核",severity:"blocking",detail:"缺少有效的逐机用量或超过可用预算。"};
    }
    const item={host,validId,status,tenants:new Set(),excludedByTenant:new Map(),placed:0,eligible:0};
    hosts.push(item);
    for (const role of host.roles) {
      if (!isCnRole(role)) continue;
      item.placed++;
      const id=parseCnTenant(role), tenant=tenants.get(id);
      if (tenant) item.tenants.add(id);
      const ordinal=Number(/-CN(\d+)$/.exec(role)?.[1])-1;
      const spec=tenant?.cnRoleSpecs?.[ordinal];
      if (!tenant || !validId || status.severity!=="pass" || identity.validRoleHosts.get(role)!==host ||
          (tenant.cnRoleSpecs && spec?.azIndex!==host.azIndex)) {
        const key=tenant?id:null;
        item.excludedByTenant.set(key,(item.excludedByTenant.get(key)??0)+1);
        continue;
      }
      const pool=key(id,spec?.key??"online",host.azIndex);
      if (!buckets.has(pool)) buckets.set(pool,new Map());
      const byHost=buckets.get(pool);
      byHost.set(host.id,(byHost.get(host.id)??0)+1);
      item.eligible++;
    }
  }
  return {hosts,counts:(tenant,workload,site)=>buckets.get(key(getTenantKey(tenant),workload,site))??new Map()};
}

function getActualCnCapacityAudits(data, inventory=null) {
  if (data.reverse) return [];
  inventory ??= getCnHostInventory(data);
  const productionSites = data.mode === "local1az" ? 1 : 2;
  return data.tenantPlans.flatMap(tenant => {
    const workloads = tenant.cnWorkloads || [{key:"online", label:"业务", unit:"TPS",
      target:tenant.cnTargetTps, perNode:tenant.cnSafeTpsPerNode, cnByAz:tenant.cnByAz}];
    // Window-enabled batch has its own duration/failure audit, not an average-rate substitute.
    const byQps = workloads[0]?.targetQps != null
      ? workloads.filter(w=>w.targetQps != null && !w.windowAudit).map(w=>({...w,label:w.label+" SQL",unit:"QPS",target:w.targetQps,perNode:w.safeQpsPerNode}))
      : Number.isFinite(tenant.cnTargetQps) ? [{key:"online",label:"业务 SQL",unit:"QPS",target:tenant.cnTargetQps,perNode:tenant.cnSafeQpsPerNode,cnByAz:tenant.cnByAz,failurePolicy:tenant.cnFailurePolicy}] : [];
    return [...workloads,...byQps].filter(w => !w.windowAudit).flatMap(w => getAzNames(data.mode, data.azCount).map((az, azIndex) => {
      const byHost=inventory.counts(tenant,w.key,azIndex);
      const hostCounts=Array.from(byHost.values());
      const actual = hostCounts.reduce((sum,n) => sum+n,0);
      const largestHost = Math.max(0,...hostCounts);
      if(tenant.peakDemand){
        const demand=n=>n?Number((w.target/(n*tenant.cnCores)).toPrecision(6))+" "+w.unit+"/核":"无有效 CN";
        const planned=w.cnByAz[azIndex],required=azIndex<productionSites;
        return {tenant:getTenantKey(tenant),key:w.key,az,azIndex,actual,planned,largestHost,required,
          target:w.target,unit:w.unit,capacity:null,failureCapacity:null,withinCapacity:null,oneHostWithinCapacity:null,
          error:required&&actual<planned,failureRequired:true,
          losses:Array.from(byHost,([hostId,lost])=>({hostId,lost,remaining:actual-lost,value:null})),
          text:displayTenantKey(getTenantKey(tenant),data.tenantPlans)+" / "+az+" · 有效 CN "+actual+"/"+planned+
            "，按完整峰值每核需 "+demand(actual)+"，失去承载最多 CN 的一台主机后 "+demand(actual-largestHost)+
            "。"+(required?"单生产 AZ":"灾备接管参考")+" · 待压测。"};
      }
      const perNode = w.perNode ?? w.cores * w.k * w.water;
      const capacity = actual * perNode;
      const afterLoss=lost=>Math.max(0,actual-lost)*perNode;
      const failureCapacity = afterLoss(largestHost);
      const withinCapacity = withinResourceBudget(w.target,capacity);
      const oneHostWithinCapacity = withinResourceBudget(w.target,failureCapacity);
      const required = azIndex < productionSites;
      const failureRequired = (w.failurePolicy ?? tenant.cnFailurePolicy) !== "normal";
      const error = required && (!withinCapacity || (data.environment === "production" && failureRequired && !oneHostWithinCapacity));
      const name = displayTenantKey(getTenantKey(tenant),data.tenantPlans) + (failureRequired ? "" : "（仅正常峰值，故障余量仅提示）");
      return {tenant:getTenantKey(tenant), key:w.key, az, azIndex, actual,
        losses:Array.from(byHost,([hostId,lost])=>({hostId,lost,remaining:actual-lost,value:afterLoss(lost)})), planned:w.cnByAz[azIndex], largestHost,
        target:w.target, unit:w.unit, capacity, failureCapacity, withinCapacity, oneHostWithinCapacity, required, error, failureRequired,
        text:`${name} / ${az} ${w.label} CN 实际容量：有效 ${actual}/${w.cnByAz[azIndex]} 实例，正常 ${round(capacity)}/${round(w.target)} ${w.unit}（${withinCapacity?"容量算式满足":"正常容量不足"}）；损失本场景CN最多的一台服务器（${largestHost}实例）后 ${round(failureCapacity)}/${round(w.target)} ${w.unit}（${oneHostWithinCapacity?"单机故障容量算式满足":"单机故障容量不足"}）。${required?"单生产AZ完整目标":"灾备中心全量接管参考，非默认生产红线"}；只计已落位且水位通过的实例，不跨AZ合并能力。${data.environment === "production"?"":"POC故障余量仅提示。"}线性初算非实测，不代表共享DN/GTM、故障切换时延或跑批时限已验证。`};
    }));
  });
}

function getActualBatchWindowAudits(data, inventory=null) {
  if (data.reverse) return [];
  inventory ??= getCnHostInventory(data);
  const azNames = getAzNames(data.mode, data.azCount);
  const productionSites = data.mode === "local1az" ? 1 : 2;
  return data.tenantPlans.flatMap(tenant => (tenant.cnWorkloads || [])
    .filter(w => w.key === "batch" && w.windowAudit)
    .flatMap(w => azNames.map((az, azIndex) => {
      const a = w.windowAudit;
      const byHost=inventory.counts(tenant,w.key,azIndex);
      const hostCounts=Array.from(byHost.values());
      const actual = hostCounts.reduce((sum, count) => sum + count, 0);
      const planned = w.cnByAz[azIndex];
      const largestHost = Math.max(0, ...hostCounts);
      const perNode = w.cores * w.k * w.water * a.efficiency;
      const duration = lost => {
        return batchWindowEstimate(a.work, perNode, Math.max(0, actual-lost), a.pauseSeconds, a.workQps, a.perNodeQps);
      };
      const seconds = duration(a.lost);
      // Compare independent failure scenarios, avoiding double-counting the same outage.
      const afterLoss=lost=>duration(Math.max(a.lost,lost));
      const oneHostSeconds = afterLoss(largestHost);
      const withinWindow = seconds !== null && withinResourceBudget(seconds,a.windowSeconds);
      const oneHostWithinWindow = oneHostSeconds !== null && withinResourceBudget(oneHostSeconds,a.windowSeconds);
      const required = azIndex < productionSites;
      const hours = value => value === null ? "无法完成" : `${round(value / 3600)}小时`;
      const failureRequired = (w.failurePolicy ?? tenant.cnFailurePolicy) !== "normal";
      const error = required && (!withinWindow || (data.environment === "production" && failureRequired && !oneHostWithinWindow));
      const name = displayTenantKey(getTenantKey(tenant), data.tenantPlans) + (data.environment === "poc" ? "（POC单机故障余量仅提示）" : failureRequired ? "" : "（仅正常峰值，故障余量仅提示）");
      return {tenant:getTenantKey(tenant), az, azIndex, planned, actual, largestHost, required, failureRequired, error,
        key:w.key,unit:"秒",target:a.windowSeconds,window:true,
        losses:Array.from(byHost,([hostId,lost])=>({hostId,lost,remaining:Math.max(0,actual-Math.max(a.lost,lost)),value:afterLoss(lost)})),
        seconds, oneHostSeconds, withinWindow, oneHostWithinWindow,
        text:`${name} / ${az} 跑批实际落位窗口：有效 CN ${actual}/${planned}；按输入不可用 ${a.lost} CN，预计 ${hours(seconds)} / ${round(a.windowSeconds/3600)}小时，${withinWindow?"窗口算式满足":"窗口不足"}。单台物理机最多承载 ${largestHost} 个本场景 CN；按损失 max(输入不可用数, 单机CN数) 的独立故障场景，预计 ${hours(oneHostSeconds)}，${oneHostWithinWindow?"单机故障窗口算式满足":"单机故障窗口不足"}。${required?"生产容量中心":"灾备中心：仅评估全量接管，不替代容灾目标确认"}；${a.workQps == null ? "" : "完成时长取事务与 SQL 两个维度的较长值。"}只计已落位且水位通过的实例，线性估算需实测。`};
    })));
}

// Only show matched, single-host observations for the current design. Do not
// combine independent runs, opposing directions, or peak values from different hosts.
function cnDeviceIssueStatus({code,message}) {
  if (code==="device-identity") return "设备不符";
  if (code==="device-interval") return "区间不符";
  if (code==="device-total") return "汇总不符";
  if (code==="device-missing") return "缺少记录";
  if (["net-observation-threshold","storage-over-limit"].includes(code)) return "超过阈值";
  if (["net-observation-host-ledger","storage-host-lower-bound"].includes(code)) return "汇总不符";
  if (["net-observation-alignment","net-observation-horizon","net-observation-aggregate","net-observation-run",
       "net-observation-samples","storage-sample-count","storage-host-windows","storage-run"].includes(code)
      || (code==="storage-sample" && message.includes("边界"))) return "区间不符";
  if (["net-observation-reset","net-observation-counter","net-observation-time","storage-reset","storage-sample"].includes(code)) return "计数异常";
  if (["net-observation-coverage","storage-device-coverage"].includes(code) && /重复|身份/.test(message)) return "设备不符";
  if (["net-observation-coverage","net-observation-missing","net-observation-catalogue","storage-device-coverage",
       "storage-missing","storage-inventory","storage-inventory-coverage","storage-observations-missing"].includes(code)) return "缺少记录";
  return "未评估";
}

// Reconcile a device family against its matched physical rows within this trial.
// Device aliases are host-local, while ports, interface IDs and disk assets are global.
function cnDeviceDetails(kind,child,grid) {
  const net=kind==="网卡", hosts=new Map(), seen=new Set(), issues=[];
  const bad=(hostId,code,message,slot={})=>issues.push({hostId,code,message,...slot});
  const key=(a,b)=>JSON.stringify([a,b]);
  for (const row of grid) {
    const host=row[2], start=row[6], end=row[7];
    if (!hosts.has(host)) hosts.set(host,{ids:[],slots:new Map()});
    hosts.get(host).slots.set(key(start,end),{start,end,readings:[]});
  }
  const source=child.rows;
  if (!Array.isArray(source) || !source.length) {
    bad(null,"device-missing","缺少逐设备明细，不能仅凭主机汇总计算。");
    return {issues};
  }
  for (const d of source) {
    const hostId=d?.hostId, host=hosts.get(hostId);
    const names=net?["portId","interfaceId","nic","portName"]:["assetId","kernelName","majorMinor"];
    if (!host || d.matched!==true || (!net&&d.kind!=="local-whole-disk") ||
        names.some(k=>typeof d[k]!=="string"||!d[k].trim())) {
      bad(host?hostId:null,"device-identity","逐设备记录与幸存主机不符、标识缺失或尚未核实。");
      continue;
    }
    const id=net?d.portId:d.assetId;
    const keys=names.map(k=>JSON.stringify([k,["portId","interfaceId","assetId"].includes(k)?null:hostId,
      k==="assetId"?d[k].toLowerCase():d[k]]));
    if (keys.some(k=>seen.has(k))) {
      bad(hostId,"device-identity",kind+" "+id+" 的物理标识或同机别名重复。");
      continue;
    }
    keys.forEach(k=>seen.add(k));
    host.ids.push(id);
    const covered=new Set();
    for (const interval of Array.isArray(d.intervals)?d.intervals:[]) {
      const slot=host.slots.get(key(interval?.startSeconds,interval?.endSeconds));
      if (!slot || covered.has(slot)) {
        bad(hostId,"device-interval",kind+" "+id+" 区间重复或与主机分段不符。",
          slot?{start:slot.start,end:slot.end}:{});
        continue;
      }
      covered.add(slot);
      slot.readings.push(interval);
    }
    for (const slot of host.slots.values()) if (!covered.has(slot)) {
      bad(hostId,"device-missing",kind+" "+id+" 缺少该时段明细。",{start:slot.start,end:slot.end});
      break;
    }
  }
  if (issues.length) return {issues};
  const [expected,observed]=net?[child.expectedInterfaces,child.observedInterfaces]:[child.expectedDevices,child.observedDevices];
  if (expected!==source.length || observed!==source.length)
    bad(null,"device-identity","目录、观测和逐设备明细的数量不一致。");
  for (const [hostId,host] of hosts) {
    if (!host.ids.length) bad(hostId,"device-missing","该幸存主机缺少逐设备明细。");
    host.label=host.ids.slice(0,3).join("、")+(host.ids.length>3?" 等 "+host.ids.length+" 个":"");
  }
  return {issues,hosts,key};
}

// The host review has already checked the run, survivors and seven synchronized metrics.
// Only publish a device family if every (host, interval, metric) matches exactly once.
function cnDeviceGridIssues(kind,windows,grid,detail) {
  const columns=kind==="网卡"?[["TX Gbps",13,"txExact","txAverageGbps"],["RX Gbps",14,"rxExact","rxAverageGbps"]]:
    [["IOPS",10,"iopsExact","averageIops"],["吞吐 MiB/s",11,"mibpsExact","averageMiBps"]];
  const key=(host,start,end,metric)=>JSON.stringify([host,start,end,metric]);
  const pending=new Map(), seen=new Set(), issues=[];
  const survivors=new Set(grid.map(row=>row[2]));
  for (const row of grid) for (const [metric,index] of columns) {
    const hostId=row[2], start=row[6], end=row[7];
    pending.set(key(hostId,start,end,metric),{hostId,start,end,metric,peak:row[index]});
  }
  const coverage="device-identity", alignment="device-interval";
  for (const w of windows) {
    const {hostId,start,end,metric,count,peak,average}=w??{};
    if (typeof hostId!=="string" || typeof metric!=="string" || !Number.isFinite(start) || !Number.isFinite(end)) {
      issues.push({code:coverage,message:"设备主机、区间或指标缺失。"});
      continue;
    }
    const id=key(hostId,start,end,metric);
    const expected=pending.get(id);
    if (seen.has(id)) {
      issues.push({hostId,start,end,metric,code:alignment,message:"同一主机、区间和指标重复。"});
      continue;
    }
    seen.add(id);
    if (!expected) {
      const foreign=!columns.some(([name])=>name===metric) || !survivors.has(hostId);
      issues.push(foreign?{code:coverage,message:"含计划外主机、失效主机或未知指标，请复核设备身份。"}:
        {hostId,metric,code:alignment,message:"设备区间与主机分段不符，请按主机边界重新核对。"});
      continue;
    }
    pending.delete(id);
    const host=detail.hosts.get(hostId);
    const slot=host.slots.get(detail.key(start,end));
    const [,,exactField,valueField]=columns.find(([name])=>name===metric);
    const sum=GoldenDBCnRecoveryAudit.checkedIntervalSum(slot.readings.map(r=>[r[exactField],r[valueField]]),expected.peak);
    if (count!==host.ids.length)
      issues.push({...expected,code:coverage,message:"汇总设备数与逐设备明细不符，应为 "+host.ids.length+"。请核对 "+host.label+"。"});
    else if (peak!==expected.peak || sum===null || average!==sum || average>peak)
      issues.push({...expected,code:"device-total",message:"设备明细与汇总均值或主机峰值不符，请核对 "+host.label+"。"});
  }
  for (const slot of pending.values()) issues.push({...slot,code:"device-missing",message:"缺少该主机本时段的设备汇总。"});
  return issues;
}

function getCnDeviceRows(failover,inventory,evidence,diskByHost=new Map(),affectedByHost=new Map()) {
  const rows=[], seen=new Set(), grids=new Map();
  for (const row of evidence.windows??[]) {
    if (!grids.has(row[0])) grids.set(row[0],[]);
    grids.get(row[0]).push(row);
  }
  const hosts=new Set(inventory.hosts.filter(x=>x.validId).map(x=>x.host.id));
  function explain(id,failed,kind,issue) {
    const located=id!=="编号待核" && failed!=="—" && hosts.has(issue.hostId) && issue.hostId!==failed;
    const host=located?issue.hostId:"—";
    const timed=located && Number.isFinite(issue.start) && Number.isFinite(issue.end) && issue.start>=0 && issue.start<issue.end;
    const context=[];
    if (located) context.push("幸存机规划净盘（用量 / 可用量，TB）"+(diskByHost.get(host)??"未评估"));
    if (affectedByHost.get(failed)) context.push("失效机影响租户 "+affectedByHost.get(failed));
    const row=[id,failed,host,kind,"—",timed?issue.start:"—",timed?issue.end:"—",located&&issue.metric||"—",
      "—","—",cnDeviceIssueStatus(issue),[issue.message,...context].join(" · ")];
    const key=JSON.stringify(row);
    if (!seen.has(key)) rows.push(row);
    seen.add(key);
  }
  // A blocked envelope has no trusted scenario or host identities.
  for (const issue of failover.deviceIssues??[]) {
    explain("—","—",issue.code.startsWith("storage-")?"整盘":"网卡",{...issue,message:issue.path+" "+issue.message});
  }
  const accepted=new Map(evidence.checks.filter(r=>r[4]==="有匹配记录").map(r=>[r[0],r[1]]));
  const placed=new Set(inventory.hosts.filter(x=>x.validId&&x.placed).map(x=>x.host.id));
  for (const trial of failover.cases) {
    const lost=trial.unavailableHostIds;
    if (trial.scenario!=="host-loss" || !Array.isArray(lost) || lost.length!==1 || !placed.has(lost[0])) continue;
    const failed=lost[0], id=trial.id, parent=trial.resourceReport;
    const grid=accepted.get(id)===failed?grids.get(id):null;
    const label=grid || evidence.checks.some(r=>r[0]===id&&r[1]===failed) ? id : "编号待核";
    for (const [kind,child] of [["网卡",parent?.networkReport],["整盘",parent?.storageReport]]) {
      if (child?.issues?.length) {
        for (const issue of child.issues) explain(label,failed,kind,issue);
      } else if (grid?.length && child?.declarationsMatched===true) {
        const windows=Array.isArray(child.hostWindows)?child.hostWindows:[];
        const detail=cnDeviceDetails(kind,child,grid);
        const issues=detail.issues.length?detail.issues:cnDeviceGridIssues(kind,windows,grid,detail);
        if (issues.length) {
          for (const issue of issues) explain(label,failed,kind,issue);
          continue;
        }
        for (const w of windows) rows.push([id,failed,w.hostId,kind,w.count,w.start,w.end,w.metric,w.average,w.peak,
          "下界满足",kind+" "+detail.hosts.get(w.hostId).label+" · 失效机影响租户 "+(affectedByHost.get(failed)||"待核")+" · 瞬时峰值待验证。"]);
      } else {
        explain(label,failed,kind,{message:grid?"请补齐全部幸存主机的同次设备记录。":"请先核对「CN观测核对」中的主机记录。"});
      }
    }
  }
  return rows;
}

function cnAlignedHostWindows(run, byHost, metrics, hosts) {
  const reject=(reason,host="—")=>({reason,host});
  if (!run?.id || !Number.isFinite(run.duration) || run.duration<=0 ||
      (Date.parse(run.end)-Date.parse(run.start))/1000!==run.duration) {
    return reject("同次运行编号或起止时间待核。");
  }
  const reference=byHost.get(hosts[0]).get(metrics[0][0]).intervals;
  if (!Array.isArray(reference) || reference.length<2 || reference.length>1000)
    return reject("CPU 采样区间不完整。",hosts[0]);
  const rows=[];
  for (const host of hosts) {
    const group=byHost.get(host);
    const windows=reference.map(()=>[]);
    for (const [key,label] of metrics) {
      const {intervals,observed}=group.get(key);
      if (!Array.isArray(intervals) || intervals.length!==reference.length)
        return reject(label+" 采样段数与 "+hosts[0]+" 的 CPU 不同。",host);
      let end=0, extreme=null;
      for (let i=0;i<intervals.length;i++) {
        const sample=intervals[i];
        if (!Array.isArray(sample) || sample.length!==3 || !sample.every(Number.isFinite) ||
            sample[0]!==end || sample[1]<=end || sample[2]<0)
          return reject(label+" 第 "+(i+1)+" 段缺测或时间不连续。",host);
        const [start,stop,value]=sample;
        if (start!==reference[i][0] || stop!==reference[i][1])
          return reject(label+" 第 "+(i+1)+" 段为 "+start+"–"+stop+" 秒，与 "+hosts[0]+
            " 的 CPU 区间 "+reference[i][0]+"–"+reference[i][1]+" 秒不同。",host);
        end=stop;
        extreme=extreme===null?value:(key==="memoryAvailableGiB"?Math.min:Math.max)(extreme,value);
        windows[i].push(value);
      }
      if (end!==run.duration || extreme!==observed)
        return reject(label+" 未完整覆盖演练或分段极值与汇总不符。",host);
    }
    windows.forEach((values,i)=>rows.push([host,run.id,run.start,run.end,reference[i][0],reference[i][1],...values]));
  }
  return {rows,reference};
}

// The survivor table and the physical resource review must use the same seven checks.
function cnCheckedHostWindows(report,hosts,failed,id,pending) {
  const metrics=[
    ["cpuNonIdlePct","CPU","%"],["memoryAvailableGiB","可用内存","GiB"],["ioTotalIOPS","IOPS","IOPS"],
    ["ioTotalMiBps","吞吐","MiB/s"],["ioP99Ms","IO P99","ms"],["networkTxGbps","TX","Gbps"],["networkRxGbps","RX","Gbps"]
  ];
  const byHost=new Map();
  let foreign=false;
  for (const m of report.rows??[]) {
    if (m?.targetType!=="host") continue;
    if (!hosts.has(m.targetId) || m.targetId===failed || !metrics.some(([key])=>key===m.metric)) {foreign=true;continue;}
    if (!byHost.has(m.targetId)) byHost.set(m.targetId,new Map());
    const group=byHost.get(m.targetId);
    group.set(m.metric,group.has(m.metric)?null:m);
  }
  if (foreign) {pending("观测中含失效主机、计划外主机或未知指标，请核对采集范围。");return null;}
  const accepted=[];
  for (const host of hosts.keys()) {
    if (host===failed) continue;
    const group=byHost.get(host), values=[], gaps=[];
    for (const [key,label,unit] of metrics) {
      const m=group?.get(key);
      if (!m) gaps.push(label+(m===null?"重复":"缺失"));
      else if (m.matched!==true || m.unit!==unit || ![m.limit,m.observed].every(x=>Number.isFinite(x)&&x>=0)
        || (key==="cpuNonIdlePct" && m.limit>100)
        || (key==="memoryAvailableGiB"?m.limit<=0 || m.observed<m.limit:m.observed>m.limit)) gaps.push(label+"待核");
      else values.push(m.observed+" / "+m.limit);
    }
    if (gaps.length) pending(gaps.join("、"),host);
    else accepted.push([id,failed,host,...values]);
  }
  // Each scenario stands alone. Never combine partial runs, even for the same failed host.
  if (accepted.length!==hosts.size-1) return null;
  const aligned=cnAlignedHostWindows(report.hostWindowRun,byHost,metrics,accepted.map(row=>row[2]));
  if (aligned.reason) {pending(aligned.reason,aligned.host);return null;}
  return {accepted,aligned};
}

function getCnFailureObservations(cases, inventory) {
  const hosts=new Map(inventory.hosts.filter(x=>x.validId).map(x=>[x.host.id,x]));
  const rows=[], checks=[], windows=[], observed=new Set(), covered=new Set(), ids=new Map();
  const expected=inventory.hosts.length-1;
  for (const trial of cases) ids.set(trial.id,(ids.get(trial.id)??0)+1);
  for (const trial of cases) {
    const lost=trial.unavailableHostIds, report=trial.resourceReport;
    if (trial.scenario!=="host-loss" || !Array.isArray(lost) || lost.length!==1 || !hosts.get(lost[0])?.placed) continue;
    const failed=lost[0], id=trial.id;
    covered.add(failed);
    const valid=typeof id==="string" && id.trim() && id===id.trim() && ids.get(id)===1;
    const pending=(reason,host="—")=>checks.push([valid?id:"编号待核",failed,expected,0,"未评估",host,reason]);
    if (!valid) {pending("情景编号缺失或重复，请核对故障路由清单。");continue;}
    if (!expected || hosts.size!==inventory.hosts.length) {pending("无幸存主机或主机编号不唯一，请核对规划清单。");continue;}
    if (trial.cnMatched!==true || report?.declarationsMatched!==true) {
      // Withdrawn evidence can explain gaps, but must never supply measurements.
      const problems=new Map();
      for (const issue of report?.hostMetricIssues??[]) {
        if (!hosts.has(issue.hostId) || issue.hostId===failed) continue;
        if (!problems.has(issue.hostId)) problems.set(issue.hostId,[]);
        problems.get(issue.hostId).push(issue.message);
      }
      for (const [host,reasons] of problems) pending(reasons.join("；"),host);
      if (!problems.size) pending(report?.issues?.[0]?.message || (trial.cnMatched!==true?
        "CN 路由或上层校验未通过，请复核失效情景。":"资源观测未匹配，请核对同次运行和阈值依据。"));
      continue;
    }
    const checked=cnCheckedHostWindows(report,hosts,failed,id,pending);
    if (!checked) continue;
    const {accepted,aligned}=checked;
    for (const row of aligned.rows) windows.push([id,failed,...row]);
    rows.push(...accepted);
    observed.add(failed);
    checks.push([id,failed,expected,expected,"有匹配记录","—","全部幸存主机七项指标分段一致，原始记录待核验。"]);
  }
  for (const item of inventory.hosts) {
    if (!item.placed || (item.validId && covered.has(item.host.id))) continue;
    checks.push(["—",item.host.id||"缺少编号",expected,0,item.validId?"缺少情景":"未评估","—",
      item.validId?"请补充该主机单独失效的路由和同次资源观测。":"主机编号缺失或重复，请先核对规划清单。"]);
  }
  return {rows,observed,checks,windows};
}

function getCnHostLossReview(data) {
  if (data.reverse) return null;
  const inventory=getCnHostInventory(data), zones=getAzNames(data.mode,data.azCount);
  const impacts=new Map(), lossRows=[], budgets=[], warnings=[];
  const metrics=[...getActualCnCapacityAudits(data,inventory),...getActualBatchWindowAudits(data,inventory)];
  for (const metric of metrics) {
    for (const loss of metric.losses) {
      if (!impacts.has(loss.hostId)) impacts.set(loss.hostId,[]);
      impacts.get(loss.hostId).push({metric,loss});
    }
  }
  const failover=getFailoverReview(data);
  const evidence=getCnFailureObservations(failover.cases,inventory);
  let shared=0, maxAffected=0, count=0, excluded=0, shortage=0;
  const label=id=>displayTenantKey(id,data.tenantPlans);
  for (const item of inventory.hosts) {
    const {host,placed,eligible,tenants,validId,status}=item;
    const zone=zones[host.azIndex]??"未知中心", audit=host.resourceAudit;
    const hostId=host.id||"缺少编号";
    const budget=key=>{
      const used=audit?.used?.[key], usable=audit?.usable?.[key];
      if (!validId || !host.spec || audit?.issues?.length || (key==="disk" && audit?.diskDemandUnknown)
          || (key!=="disk" && audit?.controlResourceUnknown) || ![used,usable].every(x=>Number.isFinite(x)&&x>=0)) return "未评估";
      return used+" / "+usable;
    };
    const observation=validId && evidence.observed.has(hostId)?"有匹配记录":"未评估";
    budgets.push([zone,hostId,placed,eligible,budget("cpu"),budget("memory"),budget("disk"),
      host.spec?.storage?.mode==="net"?"净盘":"旧口径，净盘待核",validId?status.status:"编号缺失或重复",placed?observation:"—"]);
    if (!placed) continue;
    count++;
    maxAffected=Math.max(maxAffected,tenants.size);
    const names=Array.from(tenants,label).join("、")||"身份待核";
    if (tenants.size>1) {
      shared++;
      warnings.push([zone+" / "+hostId,`单机失效同时影响 ${tenants.size} 个租户（${names}）。请核对同中心剩余 CN 与共享资源。`]);
    }
    if (eligible<placed) {
      excluded+=placed-eligible;
      const reason=!validId?"主机编号缺失或重复":status.severity!=="pass"?status.detail:"实例身份、工作负载或中心不符";
      warnings.push([zone+" / "+hostId,`${placed-eligible} 个 CN 未计入有效容量。${reason}`]);
      for (const [id,n] of item.excludedByTenant) {
        lossRows.push([zone,hostId,tenants.size,id===null?"身份待核":label(id),"排除项","—","—","—","—","—","—","—",
          `未评估。排除 ${n} 个 CN。${reason}`,id??"身份待核",observation]);
      }
    }
    if (!validId) continue;
    for (const {metric:m,loss:x} of impacts.get(host.id)??[]) {
      const known=Number.isFinite(x.value) && Number.isFinite(m.target);
      const ok=known && (m.window?withinResourceBudget(x.value,m.target):withinResourceBudget(m.target,x.value));
      const blocking=m.required && data.environment==="production" && m.failureRequired;
      const shortfall=known?(ok?0:Math.max(0,m.window?x.value-m.target:m.target-x.value)):"未评估";
      const state=ok?"算式满足":m.window && !x.remaining?"无可用 CN":known?(m.window?"超时":"不足"):"未评估";
      if (!ok) shortage++;
      lossRows.push([zone,hostId,tenants.size,label(m.tenant),m.key==="batch"?"跑批":"联机",m.actual,x.lost,x.remaining,
        m.unit,known?x.value:"未评估",Number.isFinite(m.target)?m.target:"未评估",shortfall,state+(blocking?"":"（参考）"),m.tenant,observation]);
    }
  }
  const summary=`业务 CN 主机 ${count} 台，其中 ${shared} 台跨租户共享。单台失效最多涉及 ${maxAffected} 个租户。未计入容量的 CN 共 ${excluded} 个，${shortage} 项失效指标不足或待核。`;
  const note="按每个中心独立计算，失去同机全部有效 CN。跑批窗口取申报不可用数与该机损失数的较大值，缺口按超时秒数列示。灾备中心、POC 和仅正常峰值策略的故障结果供参考。线性初算不代表实际接管。";
  const obsNote=`业务 CN 主机共 ${count} 台，其中 ${evidence.observed.size} 台有匹配记录，${count-evidence.observed.size} 台未评估。仅统计同次运行中全部幸存主机七项指标分段一致且符合声明阈值的记录。分段读数见「CN同窗明细」。缺项见「CN观测核对」，网卡和整盘明细见「CN设备核对」。实际接管与共享链路仍需验证。`;
  const diskByHost=new Map(budgets.map(row=>[row[1],row[7]==="净盘"?row[6]:"口径待核"]));
  const affectedByHost=new Map(inventory.hosts.map(item=>[item.host.id,
    [...item.tenants,...(item.excludedByTenant.has(null)?["身份待核"]:[])].join("、")]));
  const tables=[
    {name:"CN逐机失效",title:note+" 观测记录按失效主机匹配，详见「CN失效观测」。",
      headers:["中心","失效主机","涉及租户数","租户","负载","原有效 CN","同机损失","按情景剩余","单位","失效后初算","目标或时限","缺口","状态","租户 ID","失效观测"],
      widths:[14,21,14,28,13,14,14,15,16,19,19,17,46,18,18],dataRows:lossRows},
    {name:"主机资源复核",title:"规划用量 / 扣除预留后的可用量。按现有落位核对，故障实测另见失效观测。旧磁盘口径需另核 RAID 与净盘。",
      headers:["中心","规划主机","业务 CN","计入 CN","CPU（核）","内存（GB）","数据盘（TB）","磁盘口径","资源核对","CN 失效观测"],
      widths:[14,22,12,12,23,23,28,24,26,19],dataRows:budgets},
    {name:"CN失效观测",title:"同次区间声明值 / 阈值，内存为可用量下限，其余为上限。"+obsNote,
      headers:["情景","失效主机","幸存主机","CPU %","可用内存 GiB","IOPS","吞吐 MiB/s","IO P99 ms","TX Gbps","RX Gbps"],
      widths:[26,19,19,18,20,19,19,19,19,19],dataRows:evidence.rows},
    {name:"CN观测核对",title:"每个情景独立核对全部幸存主机。缺项按主机列出，不合并不同情景的记录。整组未通过时匹配数记为 0，原始观测值不计入。设备另见「CN设备核对」。",
      headers:["情景","失效主机","应核幸存主机数","匹配主机数","核对结果","待核幸存主机","核对说明"],
      widths:[26,20,20,16,20,22,62],dataRows:evidence.checks},
    {name:"CN设备核对",title:"按情景、幸存主机、区间和指标核对，每台设备只计一次，均值之和不高于主机峰值。缺项不按零计算。同类设备有异常时只列问题，起止秒用于定位。净盘为规划值，租户按失效机统计，实际接管待验证。",
      headers:["情景","失效主机","幸存主机","设备类型","设备数","起始秒","结束秒","指标","设备均值之和","主机区间峰值","核对结果","核对说明"],
      widths:[26,20,20,14,12,14,14,18,22,22,17,60],dataRows:getCnDeviceRows(failover,inventory,evidence,diskByHost,affectedByHost)},
    {name:"CN同窗明细",title:"单机失效后，每台幸存主机每段只列一次。起止秒相对运行开始，内存取最低值，其余取区间峰值。净盘仅列规划用量 / 可用量，现场余量待核。按失效主机和租户 ID 在「CN逐机失效」查看剩余承载。无匹配记录时见「CN观测核对」。",
      headers:["情景","失效主机","幸存主机","运行 ID","运行开始 UTC","运行结束 UTC","起始秒","结束秒","CPU %","可用内存 GiB","IOPS","吞吐 MiB/s","IO P99 ms","TX Gbps","RX Gbps","规划净盘 TB","受影响租户 ID"],
      widths:[24,19,19,24,30,30,14,14,14,19,16,17,16,15,15,22,38],
      dataRows:evidence.windows.map(row=>[...row,diskByHost.get(row[2]),affectedByHost.get(row[1])])}
  ];
  return {summary,note,obsNote,tables,warnings,canDeploy:false};
}

const cnLossPageSize=80;
function cnLossPageRows(table,start) {
  return table.dataRows.slice(start,start+cnLossPageSize).map(row=>
    '<tr>'+row.map(v=>'<td>'+escapeAttr(v)+'</td>').join('')+'</tr>').join('');
}

function bindCnLossPages(root,review) {
  if (!review) return;
  root.querySelectorAll("[data-cn-loss-page]").forEach(nav=>{
    const table=review.tables[Number(nav.dataset.cnLossPage)];
    const scroll=nav.nextElementSibling, total=table.dataRows.length;
    const [prev,next]=nav.querySelectorAll("button");
    let start=0;
    function move(delta) {
      start+=delta*cnLossPageSize;
      scroll.querySelector("tbody").innerHTML=cnLossPageRows(table,start);
      scroll.scrollTop=0;
      prev.disabled=start===0;
      next.disabled=start+cnLossPageSize>=total;
      nav.querySelector("span").textContent=cnLossRange(start,total);
    }
    prev.onclick=()=>move(-1);
    next.onclick=()=>move(1);
  });
}

function cnLossRange(start,total) {
  return `第 ${start+1}–${Math.min(total,start+cnLossPageSize)} 条，共 ${total} 条`;
}

function renderCnHostLossReview(data,review=getCnHostLossReview(data)) {
  if (!review) return "";
  const table=(t,index)=>{
    const total=t.dataRows.length;
    const pager=total<=cnLossPageSize?"":`<div class="cn-loss-pages" data-cn-loss-page="${index}">
      <button type="button" disabled>上一页</button><span aria-live="polite">${cnLossRange(0,total)}</span>
      <button type="button">下一页</button></div>`;
    return '<details><summary>'+escapeAttr(t.name)+'（'+total+' 条）</summary><p>'+escapeAttr(t.title)+'</p>'+pager+
      (total?'<div class="cn-loss-scroll" tabindex="0" role="region" aria-label="'+escapeAttr(t.name)+'"><table><thead><tr>'+
       t.headers.map(v=>'<th scope="col">'+escapeAttr(v)+'</th>').join('')+'</tr></thead><tbody>'+cnLossPageRows(t,0)+'</tbody></table></div>':'')+'</details>';
  };
  return '<div class="cn-host-loss"><h4>CN 单机失效影响</h4><p>'+escapeAttr(review.summary)+'</p>'+
    (review.obsNote?'<p>'+escapeAttr(review.obsNote)+'</p>':'')+review.tables.map(table).join('')+'</div>';
}

function renderCnPlacementSummary(data) {
  const servers = getPlanServers(data);
  const identity = getPlanRoleIdentityAudit(data);
  return `<div class="cn-placement-summary">${getActualCnCapacityAudits(data).map(item => `<div class="${item.error ? "cn-placement-error" : item.withinCapacity && item.oneHostWithinCapacity ? "cn-placement-ok" : ""}">${escapeAttr(item.text)}</div>`).join("")}${getActualBatchWindowAudits(data).map(item => `<div class="${item.error ? "cn-placement-error" : item.withinWindow && item.oneHostWithinWindow ? "cn-placement-ok" : ""}">${escapeAttr(item.text)}</div>`).join("")}${getDnPrimaryDistribution(data).map(item => `<div class="dn-primary-distribution">${escapeAttr(item.text)}</div>`).join("")}${getAzNames(data.mode, data.azCount).map((az, index) => {
    const hosts = servers.filter((server) => server.azIndex === index && server.roles.some(isCnRole));
    const actual = hosts.reduce((sum, server) => sum + server.roles.filter(isCnRole).length, 0);
    const valid = hosts.reduce((sum, server) => sum + server.roles.filter(role => isCnRole(role) && identity.validRoleHosts.get(role) === server).length, 0);
    const expected = data.tenantPlans.reduce((sum, tenant) => sum + (tenant.cnByAz?.[index] ?? tenant.cnPerAz), 0);
    return `<div class="${actual === expected && valid === expected ? "cn-placement-ok" : "cn-placement-error"}"><strong>${escapeAttr(az)}</strong> CN 实例 ${actual}/${expected} · 身份有效 ${valid}/${expected} · CN 承载服务器 ${hosts.length} 台（数量统计，水位与性能另行校验）${valid !== expected ? ` · 有效实例缺口 ${Math.max(0, expected - valid)}` : ""}</div>`;
  }).join("")}${data.tenantPlans.map(tenant => `<div><strong>${escapeAttr(displayTenantKey(getTenantKey(tenant), data.tenantPlans))}</strong> · ${dnPrimaryLabels[tenant.primaryStrategy || "balanced"]} · ${tenant.shardCount} 分片 × ${tenant.replicasPerShard} 副本 = ${tenant.dnInstances} DN 实例 · 实际承载 ${servers.filter(server => server.roles.some(role => isDnRole(role) && role.startsWith(`${getTenantKey(tenant)}-`))).length} 台服务器</div>`).join("")}${getDnPlacementIssues(data).map(issue => `<div class="cn-placement-error">${escapeAttr(issue)}</div>`).join("")}</div>`;
}

function renderTopologyOverview(data) {
  const tenantText = data.reverse
    ? `${data.businessTenants} 租户 / 库存 ${data.serverCount} 台`
    : data.shape === "distributed"
    ? `${data.businessTenants} 业务租户 / ${data.distributedTenants} 分布式租户`
    : `${data.businessTenants} 业务租户 / 集中式租户为主`;
  const shapeText = data.reverse ? goalLabels[data.goal] : getPlanShapeLabel(data);

  return `
    <div class="topology-ribbon">
      <span class="topology-chip cluster">集群：${modeLabels[data.mode]}</span>
      <span class="topology-chip tenant">租户：${tenantText}</span>
      <span class="topology-chip shape">${data.reverse ? "目标" : "形态"}：${shapeText}</span>
    </div>
  `;
}

function renderRelationGraph(data) {
  const tenantCards = data.tenantPlans
    .slice(0, 8)
    .map(renderTenantCard)
    .join("");
  const overflow = data.tenantPlans.length > 8
    ? `<div class="tenant-overflow">其余 ${data.tenantPlans.length - 8} 个租户按同一规格继续规划</div>`
    : "";
  const gtmText = data.shape === "distributed"
    ? `${data.gtmBinding.groupCount} 个 GTM Group · ${data.gtmBinding.kind === "dedicated" ? "1:1" : "1:n"}`
    : "集中式/单分片租户可不配置专属 GTM";
  const serverBoard = data.reverse ? renderServerBoard(data) : renderBusinessServerBoard(data);

  $("relationGraph").innerHTML = `
    <div class="relation-line">
      <div class="relation-node cluster">
        <strong>GoldenDB 集群</strong>
        <small>${modeLabels[data.mode]} · ${getPlanShapeLabel(data)}<br>${data.azCount} 个中心/AZ，管理 ${data.businessTenants} 个业务租户</small>
      </div>
      <div class="relation-arrow">管控</div>
      <div class="relation-node mgr">
        <strong>管理节点 / OMM / Insight</strong>
        <small>${data.managementNodes} 个实例，维护元数据、拓扑、监控告警、扩缩容、主备切换</small>
      </div>
      <div class="relation-arrow">分配资源</div>
      <div class="relation-node gtm">
        <strong>GTM 全局事务域</strong>
        <small>${gtmText} · ${data.gtmNodes || 0} 个 GTM 实例副本<br>${data.gtmBinding.note}</small>
      </div>
    </div>

      <div class="tenant-board">
        <div class="tenant-board-head">
          <strong>租户资源视图</strong>
        <span>按总指标等比例估算租户份额，生产可按 SLA 权重调整</span>
        </div>
      <div class="tenant-grid">${tenantCards}${overflow}</div>
    </div>

    <div class="relation-notes">
      <span>应用连接 CN，CN 负责 SQL 解析、路由、优化与分布式执行。</span>
      <span>CN 访问租户内 DN Group，DN Group 内保持 1 主多备副本。</span>
      <span>管理节点管控租户、CN、DN、GTM、拓扑元数据和故障切换。</span>
    </div>

    ${serverBoard}
  `;
}

function renderServerBoard(data) {
  return `
      <div class="tenant-board server-board">
        <div class="tenant-board-head">
          <strong>服务器部署视图</strong>
        <span>${data.resourceState} · ${data.componentLayoutLabel} · ${getReverseScoreSummary(data).label}</span>
        </div>
      <div class="server-board-grid">
        ${data.serverPlan.map((server) => `
          <article class="server-tile">
            <div><strong>${server.id}</strong><span>${server.az}</span></div>
            <p>${escapeAttr(server.roles.length ? displayRoles(server.roles).join(" / ") : "预留资源")}</p>
            <small>${escapeAttr(formatServerResourceSummary(server))}</small>
          </article>
        `).join("")}
      </div>
    </div>
  `;
}

function renderBusinessServerBoard(data) {
  const sizing = data.serverSizing;
  const azNames = getAzNames(data.mode, data.azCount);
  return `
    <div class="tenant-board server-board">
      <div class="tenant-board-head">
        <strong>服务器资源汇总视图</strong>
        <span>${sizing.serverSpec} · 推荐 ${sizing.recommendedServers} 台 · ${sizing.deploymentStyle}</span>
      </div>
      <div class="server-board-grid">
        ${sizing.perAzServers.map((count, index) => `
          <article class="server-tile">
            <div><strong>${azNames[index] || `AZ-${index + 1}`}</strong><span>${count} 台</span></div>
            <p>CN、DN、GTM、管理节点按租户资源汇总后部署；${data.environment === "production" ? "生产建议分层隔离。" : "POC 可按混布验证。"}</p>
            <small>可用规格 ${sizing.usableSpec}</small>
          </article>
        `).join("")}
      </div>
    </div>
  `;
}

function renderTenantCard(tenant) {
  return `
    <article class="tenant-card">
      <div class="tenant-title">
        <strong>${escapeAttr(displayTenantKey(getTenantKey(tenant)))}</strong>
        <span>${escapeAttr(tenant.type)}</span>
      </div>
      <div class="tenant-resource-grid">
        <div class="tenant-resource cn"><b>CN</b><span>${tenant.cnPerAz}/生产AZ · ${tenant.totalCn} 总实例${tenant.cnManual ? " · 手工" : ""}</span></div>
        <div class="tenant-resource dn"><b>DN</b><span>${tenant.shardCount} Group · ${tenant.dnInstances} 实例${tenant.shardManual ? " · 手工" : ""}</span></div>
        <div class="tenant-resource gtm"><b>GTM</b><span>${tenant.gtmLabel}</span></div>
      </div>
      <div class="replica-strip spec-strip">
        <b>节点规格</b>
        <span>CN ${tenant.cnSpecLabel || `${tenant.cnCores}C/${tenant.cnMemoryGb}GB`}</span>
        <span>DN ${tenant.dnSpecLabel || `${tenant.dnCores}C/${tenant.dnMemoryGb}GB`}</span>
      </div>
      <div class="replica-strip">
        <b>DN副本</b>
        <span class="master">M × ${tenant.masterCount}</span>
        <span>S × ${tenant.slaveCount}</span>
        <small>${tenant.replicasPerShard} 副本/Group</small>
        <small>${round(tenant.dataTb)}TB 份额</small>
      </div>
      <div class="replica-strip gtm-replica-strip">
        <b>GTM副本</b>
        <span>${tenant.gtmGroupText}</span>
      </div>
    </article>
  `;
}

function getLayout(mode) {
  if (mode === "local1az") {
    return {
      sites: [
        { id: "local", name: "本地机房", role: "POC/验证中心", x: 18, y: 18, w: 64, h: 58 }
      ],
      links: []
    };
  }
  if (mode === "local2az") {
    return {
      sites: [
        { id: "a", name: "AZ-A", role: "生产机房", x: 6, y: 14, w: 40, h: 66 },
        { id: "b", name: "AZ-B", role: "同城机房", x: 54, y: 14, w: 40, h: 66 }
      ],
      links: [
        ["a", "b", "sync"]
      ]
    };
  }
  if (mode === "twoSiteThreeDc") {
    return {
      sites: [
        { id: "a", name: "中心 A", role: "生产中心", x: 4, y: 12, w: 29, h: 66 },
        { id: "b", name: "中心 B", role: "同城中心", x: 36, y: 12, w: 29, h: 66 },
        { id: "c", name: "中心 C", role: "异地灾备", x: 69, y: 20, w: 27, h: 52, disaster: true }
      ],
      links: [
        ["a", "b", "sync"],
        ["b", "c", "async"],
        ["a", "c", "async"]
      ]
    };
  }
  return {
    sites: [
      { id: "a1", name: "A1", role: "生产中心", x: 3, y: 10, w: 27, h: 38 },
      { id: "a2", name: "A2", role: "同城中心", x: 3, y: 55, w: 27, h: 36 },
      { id: "b1", name: "B1", role: "异地热备", x: 37, y: 10, w: 27, h: 38 },
      { id: "b2", name: "B2", role: "异地同城备", x: 37, y: 55, w: 27, h: 36 },
      { id: "c1", name: "C1", role: "远程兜底", x: 71, y: 31, w: 26, h: 40, disaster: true }
    ],
    links: [
      ["a1", "a2", "sync"],
      ["b1", "b2", "sync"],
      ["a1", "b1", "async"],
      ["a2", "b2", "async"],
      ["b1", "c1", "async"]
    ]
  };
}

function getSitePlacedRoles(data,i){return getPlanServers(data).filter(h=>h.azIndex===i).flatMap(h=>h.roles);}

function renderSite(site, data, azIndex) {
  const roles=getSitePlacedRoles(data,azIndex);
  const cn = `${roles.filter(isCnRole).length} CN`;
  const dn = site.disaster && data.mode !== "threeSiteFiveDc"
    ? "灾备副本"
    : `${data.shardCount} Group`;
  const dnRole = getDnRoleText(site, data);
  const gtm = `${roles.filter(isGtmRole).length} GTM`;
  const mgr = site.disaster ? "管理备" : "管理节点";

  return `
    <section class="site ${site.disaster ? "disaster-site" : ""}" style="left:${site.x}%;top:${site.y}%;width:${site.w}%;height:${site.h}%">
      <div class="site-title"><span>${site.name}</span><small>${site.role}</small></div>
      <div class="node-grid">
        <div class="node cn"><strong>${cn}</strong><small>计算入口</small></div>
        <div class="node dn"><strong>${dn}</strong><small>${dnRole}</small></div>
        <div class="node gtm"><strong>${gtm}</strong><small>事务控制</small></div>
        <div class="node mgr"><strong>${mgr}</strong><small>OMM/Insight</small></div>
      </div>
    </section>
  `;
}

function getDnRoleText(site, data) {
  if (data.tenantPlans?.length > 1) return `各租户副本分别为 ${data.tenantPlans.map(t=>t.replicasPerShard).join(" / ")}；本站主从角色以逐实例落位为准，不由最大副本数推导`;
  const slaveCount = Math.max(0, data.replicasPerShard - 1);
  if (site.id === "local") {
    return `Master × ${data.shardCount}${slaveCount ? ` / 本地备副本 × ${slaveCount}` : ""}`;
  }
  if (site.disaster && data.mode !== "threeSiteFiveDc") {
    return `L/S 灾备 · ${data.replicasPerShard}副本`;
  }
  if (site.id === "a" || site.id === "a1") {
    return `Master × ${data.shardCount} / Slave × ${slaveCount}`;
  }
  if (site.id === "b" || site.id === "a2") {
    return `同城 Slave · ${data.replicasPerShard}副本`;
  }
  return `备域副本 · ${data.replicasPerShard}副本`;
}

function renderLinks(links) {
  const positions = {
    local: [50, 48],
    a: [26, 47],
    b: [74, 47],
    c: [82, 46],
    a1: [16, 30],
    a2: [16, 73],
    b1: [50, 30],
    b2: [50, 73],
    c1: [84, 52]
  };

  const lines = links.map(([from, to, type]) => {
    const [x1, y1] = positions[from];
    const [x2, y2] = positions[to];
    const color = type === "sync" ? "#42e8c4" : "#ffc857";
    const dash = type === "sync" ? "" : "stroke-dasharray=\"8 8\"";
    return `<line x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%" stroke="${color}" stroke-width="2.5" ${dash} />`;
  }).join("");

  return `
    <svg class="link-layer" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      ${lines}
    </svg>
  `;
}

function copySummary() {
  const data = getCurrentPlanForAction();
  if (!data) return;
  const isReverse = $("designModule").value === "reverse";
  const summary = isReverse ? [
    `GoldenDB 资源约束反推架构`,
    `环境/评分偏好：${environmentLabels[data.environment]} · ${goalLabels[data.goal]}`,
    `部署方式：${modeLabels[data.mode]}`,
    `服务器：${data.serverCount} 台，资源状态：${data.resourceState}`,
    `CN：${formatSiteCnCounts(data)}，总计 ${data.totalCn}`,
    `CN 租户部署：${data.resourceReduction.cnTenantPlacementLabel}`,
    `DN：${formatDnInstanceSummary(data)}`,
    `GTM：${data.gtmBinding.groupCount} Group × ${data.gtmReplicasPerGroup} 副本 = ${data.gtmNodes} 实例，${data.gtmBinding.label}`,
    `GTM 部署亲和：${data.gtmAffinityLabel}`,
    `管理节点：${data.managementNodes} 个（建议 ${data.recommendedManagementNodes} 个）`,
    getReverseScoreSummary(data).text,
    getReverseScoreFormula(data),
    `结论：${getReverseConclusion(data)}`
  ].join("\n") : [
    `GoldenDB ${modeLabels[data.mode]} ${getPlanShapeLabel(data)} 部署建议`,
    `每 AZ CN：${data.cnPerAz}`,
    `CN 租户部署：${data.resourceReduction.cnTenantPlacementLabel}`,
    `当前分片汇总：${data.shardCount}`,
    `最大每分片副本：${data.replicasPerShard}；各租户分别配置`,
    `DN 实例数：${formatDnInstanceSummary(data)}`,
    `GTM：${data.shape === "distributed" ? `${data.gtmBinding.groupCount} Group × ${data.gtmReplicasPerGroup} 副本 = ${data.gtmNodes} 实例，${data.gtmBinding.label}` : "集中式场景可选"}`,
    `GTM 部署亲和：${data.serverSizing.gtmAffinityLabel}`,
    `管理节点：${data.managementNodes} 个（建议 ${data.recommendedManagementNodes} 个）`,
    `租户关系：租户实例包含 CN 与 DN；分布式租户绑定 GTM，支持 1:1 或 1:n。`,
    `说明：该结果为预评估建议，生产需结合版本手册、厂商评审和 POC 压测。`
  ].join("\n");

  navigator.clipboard?.writeText(`${planExportDisposition(data).label} · ${data.product.label} / ${data.product.targetVersion}\n${summary}\n${getProductionSummary(data)}\n${getGtmExpansionLines(data).join("\n")}\n${getDnPrimaryDistribution(data).map(item => item.text).join("\n")}`).then(() => {
    $("copyBtn").textContent = "已复制";
    setTimeout(() => {
      syncPlanActionAvailability();
    }, 1200);
  });
}

const excelStyles = Object.freeze({
  default: 0,
  title: 1,
  site: 2,
  info: 3,
  header: 4,
  body: 5,
  rack: 6,
  managementLayer: 7,
  computeLayer: 8,
  dataLayer: 9,
  mixedLayer: 10,
  managementComponent: 11,
  cnComponent: 12,
  dnComponent: 13,
  gtmComponent: 14,
  risk: 15,
  pass: 16,
  note: 17,
  dedicatedServer: 18,
  sharedServer: 19,
  reserve: 20
});

function deploymentGuide(data) {
  const shared = data.tenantPlans.filter(t => t.gtmLabel === "GTM-SYS 共享");
  const names = shared.map(t => displayTenantKey(getTenantKey(t), data.tenantPlans)).join("、");
  const binding = shared.length ? ` 共享 GTM 服务于${names.length > 58 ? shared.length + " 个租户，详见租户资源" : names}。` : "";
  return "每台服务器下列出租户、组件实例和职责。DN 的 G 为分片组，M 为主副本，S 为备副本。IP 待规划。" + binding;
}

function deploymentInstance(role, tenants) {
  const dn = parseDnPlacementRole(role);
  const key = dn?.tenant || parseCnTenant(role) || /^(.*)-GTM\d+$/.exec(role)?.[1];
  const shared = /^GTM-SYS\d+$/.test(role);
  const scope = key ? displayTenantKey(key, tenants) : shared ? "共享域" : "集群管理域";
  const title = displayRole(role, tenants);
  const type = dn ? "dn" : isCnRole(role) ? "cn" : isGtmRole(role) ? "gtm" : "management";
  const duty = dn ? (dn.role === "M" ? "主副本" : "备副本")
    : type === "cn" ? "计算接入" : type === "gtm" ? "全局事务" : role === "管理节点" ? "管理节点" : "角色待核";
  const name = role === "管理节点" ? "集群管理域-MGR" : shared ? `共享域-${title}`
    : title.replace(/-Master$/, "-M").replace(/-Slave(\d*)$/, (_, no) => `-S${no || "1"}`);
  return { type, key, scope, title, name, duty, label: `${name} · ${duty}`, primary: dn?.role === "M" };
}

function formatExcelRole(role, tenants = latestDesignData?.tenantPlans || []) {
  const item = deploymentInstance(role, tenants);
  // Keep unbound legacy role strings usable outside a plan.
  return arguments.length === 1 && item.key && !tenants.some(t => getTenantKey(t) === item.key)
    ? item.name : item.label;
}

function deploymentVacancy(server, data) {
  return server.componentKeys?.includes("cn") && !(data.reverse ? data.cnPlacementAudit : data.serverSizing.cnPlacementAudit)?.complete
    ? "CN 未落位，请检查机型、水位与隔离约束" : "空闲规划主机（非已确认备机）";
}

function getDeploymentLayer(server) {
  const hasManagement = server.roles.includes("管理节点");
  const hasCn = server.roles.some(isCnRole);
  const hasDn = server.roles.some(isDnRole);
  const hasGtm = server.roles.some(isGtmRole);
  if (hasManagement) return hasCn || hasDn || hasGtm ? "mixed" : "management";
  if (hasDn && (hasCn || hasGtm)) return "mixed";
  if (hasDn) return "data";
  if (hasCn || hasGtm) return "compute";
  return "reserve";
}

function getExcelComponentStyle(server) {
  const hasManagement = server.roles.includes("管理节点");
  const hasCn = server.roles.some(isCnRole);
  const hasDn = server.roles.some(isDnRole);
  const hasGtm = server.roles.some(isGtmRole);
  if (hasDn && (hasCn || hasGtm)) return excelStyles.mixedLayer;
  if (hasDn) return excelStyles.dnComponent;
  if (hasManagement) return excelStyles.managementComponent;
  if (hasCn) return excelStyles.cnComponent;
  if (hasGtm) return excelStyles.gtmComponent;
  return excelStyles.reserve;
}

function chunkExcelItems(items, size) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
}

function buildDeploymentMatrix(placement) {
  const layerDefinitions = [
    { key: "management", label: "管理层", style: excelStyles.managementLayer },
    { key: "compute", label: "计算层", style: excelStyles.computeLayer },
    { key: "data", label: "存储层", style: excelStyles.dataLayer },
    { key: "mixed", label: "融合层", style: excelStyles.mixedLayer },
    { key: "reserve", label: "预留层", style: excelStyles.reserve }
  ];

  const siteLayerEntries = placement.sites.map(({ hosts: siteServers }) => {
    const entries = {};
    layerDefinitions.forEach((layer) => {
      entries[layer.key] = [];
      const layerServers = siteServers.filter((server) => getDeploymentLayer(server) === layer.key);
      groupServersByRack(layerServers).forEach(([rackName, rackServers]) => {
        const chunks = chunkExcelItems(rackServers, 3);
        chunks.forEach((serverChunk, chunkIndex) => entries[layer.key].push({
          rackLabel: chunks.length > 1 ? `${rackName}（${chunkIndex + 1}/${chunks.length}）` : rackName,
          servers: serverChunk
        }));
      });
    });
    return entries;
  });

  return { layerDefinitions, siteLayerEntries };
}

function buildNetworkPlanningSheet(data, servers, azNames, placement = getDeliverySitePlacement(data, servers)) {
  const rows = [];
  const styles = [];
  const merges = [];
  const rowHeights = {};
  const visualUnits = value => Array.from(String(value)).reduce((n, c) => n + (c.codePointAt(0) > 255 ? 2 : 1), 0);
  const siteWidth = 6;
  const width = 1 + azNames.length * siteWidth;
  const siteStartColumn = (azIndex) => 1 + azIndex * siteWidth;
  const addRow = (values, style = excelStyles.body, height = 22) => {
    const row = Array.from({ length: width }, (_, index) => values[index] ?? "");
    rows.push(row);
    styles.push(Array.from({ length: width }, () => style));
    rowHeights[rows.length] = height;
    return rows.length;
  };
  const styleRow = (rowNumber, style) => {
    styles[rowNumber - 1] = Array.from({ length: width }, () => style);
  };
  const setCell = (rowNumber, column, value, style) => {
    rows[rowNumber - 1][column] = value;
    if (style !== undefined) styles[rowNumber - 1][column] = style;
  };
  const mergeColumns = (rowNumber, startColumn, endColumn) => {
    if (endColumn > startColumn) {
      merges.push(`${excelColumnName(startColumn)}${rowNumber}:${excelColumnName(endColumn)}${rowNumber}`);
    }
  };

  let row = addRow([`GoldenDB ${planExportDisposition(data).label} · 架构及组网规划`]);
  styleRow(row, excelStyles.title);
  merges.push(`A${row}:${excelColumnName(width - 1)}${row}`);
  rowHeights[row] = 32;
  row = addRow(["规划口径", `${environmentLabels[data.environment]} · ${modeLabels[data.mode]} · ${data.reverse ? "资源约束反推" : getPlanShapeLabel(data)} · ${data.businessTenants} 个租户 · ${servers.length} 台服务器`], excelStyles.info, 28);
  merges.push(`B${row}:${excelColumnName(width - 1)}${row}`);

  const { layerDefinitions, siteLayerEntries } = buildDeploymentMatrix(placement);
  row = addRow(["读图", deploymentGuide(data)], excelStyles.note, 36);
  mergeColumns(row, 1, width - 1);
  row = addRow(["中心 / AZ"]);
  setCell(row, 0, "中心 / AZ", excelStyles.header);
  azNames.forEach((az, azIndex) => {
    const start = siteStartColumn(azIndex);
    const end = start + siteWidth - 1;
    for (let column = start; column <= end; column += 1) styles[row - 1][column] = excelStyles.site;
    setCell(row, start, `${az} · ${getSiteRole(data.mode, azIndex, data.environment)}`, excelStyles.site);
    mergeColumns(row, start, end);
  });
  rowHeights[row] = 30;

  const hasUncoveredGroups = placement.sites.some(site => site.targetGroups < data.shardCount);
  row = addRow(["中心摘要"], excelStyles.info, hasUncoveredGroups ? 132 : 112);
  setCell(row, 0, "中心摘要", excelStyles.header);
  placement.sites.forEach(site => {
    const azIndex = site.index;
    const summary = deliverySiteLines(data, site).join("\n");
    const start = siteStartColumn(azIndex);
    const end = start + siteWidth - 1;
    setCell(row, start, summary, excelStyles.info);
    for (let column = start; column <= end; column += 1) styles[row - 1][column] = excelStyles.info;
    mergeColumns(row, start, end);
  });

  row = addRow(["层级"]);
  styleRow(row, excelStyles.header);
  azNames.forEach((_, azIndex) => {
    const start = siteStartColumn(azIndex);
    Array(3).fill(["服务器 / IP", "租户 · 组件实例 · 职责"]).flat()
      .forEach((label, offset) => setCell(row, start + offset, label, excelStyles.header));
  });
  rowHeights[row] = 28;

  layerDefinitions.forEach((layer) => {
    const maxEntries = Math.max(0, ...siteLayerEntries.map((entries) => entries[layer.key].length));
    if (!maxEntries) return;
    const layerStart = rows.length + 1;
    for (let entryIndex = 0; entryIndex < maxEntries; entryIndex += 1) {
      const rackRow = addRow([""], excelStyles.body, 22);
      azNames.forEach((_, azIndex) => {
        const start = siteStartColumn(azIndex);
        const end = start + siteWidth - 1;
        const entry = siteLayerEntries[azIndex][layer.key][entryIndex];
        for (let column = start; column <= end; column += 1) styles[rackRow - 1][column] = entry ? excelStyles.rack : excelStyles.reserve;
        setCell(rackRow, start, entry ? entry.rackLabel : "—", entry ? excelStyles.rack : excelStyles.reserve);
        mergeColumns(rackRow, start, end);
      });

      // One component per cell/row: no capped multiline role list that can clip.
      const entries=azNames.map((_,azIndex)=>siteLayerEntries[azIndex][layer.key][entryIndex]);
      const count=Math.max(3,...entries.flatMap(entry=>(entry?.servers||[]).map(h=>h.roles.length)));
      const firstRow=rows.length+1;
      for(let roleIndex=0;roleIndex<count;roleIndex++){
        const dataRow=addRow([""],excelStyles.body,24);
        azNames.forEach((_,azIndex)=>{
          const entry=entries[azIndex],start=siteStartColumn(azIndex);
          for(let slot=0;slot<3;slot++){
            const server=entry?.servers[slot],serverColumn=start+slot*2,roleColumn=serverColumn+1;
            if(roleIndex===0){
              const label=server?`${server.id}\nIP：待规划\n${server.spec?`${server.spec.cores}C / ${server.spec.memoryGb}GB`:"规格待配置"}`:"无规划主机";
              setCell(dataRow,serverColumn,label,server?excelStyles.sharedServer:excelStyles.note);
            }
            const role=server?.roles[roleIndex];
            let value = "", style = excelStyles.body;
            if (role) {
              const item = deploymentInstance(role, data.tenantPlans);
              value = item.label;
              if (visualUnits(value) > 600) {
                const index = data.tenantPlans.findIndex(t => getTenantKey(t) === item.key);
                const ref = index < 0 ? "" : `，租户资源第${index + 3}行`;
                value = `${role} · ${item.duty}（长别名见组件实例${ref}）`;
              }
              style = item.primary ? excelStyles.pass : excelStyles[item.type + "Component"];
            } else if (!roleIndex && server && !server.roles.length) {
              value = deploymentVacancy(server, data);
            }
            setCell(dataRow,roleColumn,value,style);
            if(value)rowHeights[dataRow]=Math.min(409,Math.max(rowHeights[dataRow],Math.ceil(visualUnits(value)/24)*15+12));
          }
        });
      }
      // One host header is merged beside all of its component rows; unused slots are not inventory.
      const lastRow=rows.length;
      azNames.forEach((_,azIndex)=>{for(let slot=0;slot<3;slot++){
        const c=excelColumnName(siteStartColumn(azIndex)+slot*2);merges.push(`${c}${firstRow}:${c}${lastRow}`);
      }});
    }
    const layerEnd = rows.length;
    setCell(layerStart, 0, layer.label, layer.style);
    for (let layerRow = layerStart; layerRow <= layerEnd; layerRow += 1) styles[layerRow - 1][0] = layer.style;
    if (layerEnd > layerStart) merges.push(`A${layerStart}:A${layerEnd}`);
  });

  row = addRow(["部署说明", "各中心横向并排，同一层级、机柜批次和服务器槽位纵向对齐；组件逐行列出，DN主副本-M用绿色；无规划主机只是版式空位，不计库存。IP 未读取现网，请在完整审计版的部署地址台账补填并另行核验。超长别名可按行号查租户资源。"], excelStyles.note, 32);
  merges.push(`B${row}:${excelColumnName(width - 1)}${row}`);

  return {
    name: "组网规划",
    rows,
    styles,
    merges,
    widths: [12, ...azNames.flatMap(() => [20, 34, 20, 34, 20, 34])],
    rowHeights,
    freezeRows: 6,
    freezeColumns: 1,
    landscape: true
  };
}

function buildExcelTableSheet({ name, title, headers, dataRows, widths, rowStyle }) {
  const rows = [[title, ...Array(Math.max(0, headers.length - 1)).fill("")], headers, ...dataRows];
  const styles = rows.map((values, rowIndex) => {
    if (rowIndex === 0) return values.map(() => excelStyles.title);
    if (rowIndex === 1) return values.map(() => excelStyles.header);
    const defaultStyles = values.map(() => excelStyles.body);
    return rowStyle ? rowStyle(values, rowIndex - 2, defaultStyles) : defaultStyles;
  });
  const rowHeights = {1:30,2:28};
  if (["CN逐机失效","主机资源复核","CN失效观测","CN观测核对","CN设备核对","CN同窗明细","多资源同窗核对","受控对照证据","共享资源去重","资源关联明细"].includes(name)) {
    rowHeights[1]=54;
    dataRows.forEach((row,i)=>{
      const lines=row.map((value,col)=>{
        const units=[...String(value)].reduce((n,c)=>n+(c.charCodeAt(0)>255?2:1),0);
        return Math.ceil(units/(widths[col]-3));
      });
      rowHeights[i+3]=Math.min(400,18*Math.max(1,...lines)+8);
    });
  }
  if (name === "方案摘要" || name === "规划概览") {
    rows.forEach((row,i) => {
      if (!["每核最低需求","组网专项","组网范围","红线结论"].includes(row[0])) return;
      const units = [...String(row[2])].reduce((n,c) => n + (c.charCodeAt(0)>255 ? 2 : 1), 0);
      rowHeights[i+1] = Math.min(400, 18*Math.ceil(units/(widths[2]-5))+10);
      if (row[0] === "组网专项") styles[i][1] = excelStyles.note;
    });
  }
  return {
    name,
    rows,
    styles,
    merges: [`A1:${excelColumnName(headers.length - 1)}1`],
    widths,
    rowHeights,
    freezeRows: 2,
    autoFilter: `A2:${excelColumnName(headers.length - 1)}${Math.max(2, rows.length)}`,
    landscape: headers.length > 8
  };
}

function buildExcelSheets(data) {
  const servers = getPlanServers(data);
  const azNames = getAzNames(data.mode, data.azCount);
  const sizing = data.reverse ? data : data.serverSizing;
  const redlines = getResourceReductionRedlines(data);
  const identitySummary = getPlanRoleIdentitySummary(data);
  const matrix=GoldenDBVersionCapabilities.assessPlanningDeployment({
    entry:"planning-draft",key:data.product?.key,rawBuild:data.product?.targetVersion,carrier:"physical",topology:data.mode
  });
  const production=getProductionReport(data);
  const review=getPlanReviewSummary(data,production,redlines);
  const summaryRows = [
    ["交付状态",planExportDisposition(data,production).label,"诊断草稿仅供评审，不得用于采购或生产实施"],
    ["产品与构建",data.product?.label??"未登记",data.product?.targetVersion||"版本未绑定"],
    ...(data.product?.buildAlias?[["构建号速记原文",data.product.buildAlias.raw,data.product.buildAlias.source]]:[]),
    ["生产设计门禁",production.status,GoldenDBProductionContract.summary(production)],
    ["交付阶段",review.stage,"缺现场验证或项目签审时，不能用于采购或上线。"],
    ...review.scopeRows,
    ...matrix.rows.filter(row=>row[0]!=="部署载体"),
    ...matrix.sources.map(source=>["架构资料出处","产品族参考",source.label+" "+source.url]),
    getDeploymentEvidenceRow(production),
    ...Object.entries(data.controlResources??{}).map(([k,r])=>[k==="gtm"?"GTM 单实例配额":"管理单实例配额",`${r.cpu}C/${r.memory}GB${r.declared?"（项目声明）":"（仅占位，水位未评估）"}`,r.source|| (k==="gtm"?"4C/16GB 仅为指南容器参考，未提供 TPS；物理主机规格见主机清单。":"工具占位；请补管理进程范围、配额及版本来源。")]),
    ["实例身份完整性", identitySummary.complete ? "通过" : "未通过", identitySummary.text],
    ["设计模块", data.reverse ? "资源约束反推架构" : "业务场景性能测算", "与当前页面选择一致"],
    ["环境类型", environmentLabels[data.environment], data.environment === "production" ? "按生产反亲和和资源水位校验" : "POC 规则不等同生产上线标准"],
    ["部署载体", "物理机", "主机和资源清单按物理机模板生成"],
    ...(!data.reverse ? [["CN / DN 物理机标定",data.physicalCalibration?.status??"未评估",
      data.physicalCalibration?.issues.join("；") || "仅同配置正常场景资料初筛。规格和台数仍是工程初算，生产按现场证据评审。"]] : []),
    ...getPhysicalCalibrationRows(data),
    ["部署方式", modeLabels[data.mode], getNetworkLinkText(data.mode)],
    ...getShardReviewRows(data),
    ...Object.entries(data.gtmWindowReviews??{}).flatMap(([id,report])=>[
      ["GTM 同窗账本 / "+id,report.status,report.detail],...report.rows
    ]),
    ...Object.entries(getGtmNormalCapacityReviews(data)).flatMap(([id,report])=>[
      ["GTM 正常能力 / "+id,report.status,report.detail],...report.rows
    ]),
    ...Object.entries(getGtmFaultWindowReviews(data)).flatMap(([id,report])=>[
      ["GTM 故障衔接 / "+id,report.status,report.detail],...report.rows
    ]),
    ...Object.entries(getGtmFaultCapacityReviews(data)).flatMap(([id,report])=>[
      ["GTM 故障操作能力 / "+id,report.status,report.detail],...report.rows
    ]),
    ...getJointRecoveryReview(data).cases.flatMap(c=>[
      ["联合恢复 / "+c.caseId,c.status,c.detail],...c.checks.map(k=>[k.label,k.status,k.action])
    ]),
    ...(data.tenantIsolationReview?[["租户隔离与合并候选",data.tenantIsolationReview.status,data.tenantIsolationReview.detail],
      ...data.tenantIsolationReview.rows]:[]),
    ...getBusinessDemandTimingRows(data),
    ["数据库形态", getPlanShapeLabel(data), "租户资源包含 CN、DN，分布式租户绑定 GTM"],
    ["租户数量", data.businessTenants, "租户资源按当前参数逐项生成"],
    ["CN 总实例", data.totalCn, "各中心规划目标合计；实际落位及差异见组网规划"],
    ["DN Group 总数", data.shardCount, data.demandOnly ? "分布式按单份容量、分片下限和取偶策略排布，集中式固定 1 Group。保留手工数量，性能待压测。" : data.reverse ? "按各租户输入的固定Group数汇总；集中式固定1 Group" : data.dualSizing ? "按各租户采用的 Group 数汇总。自动建议核对单份容量、DN 本地 TPS 和 QPS，再应用取偶策略。手动数量保留，缺口另列。未评估的性能不计为达标。" : "按各租户实际采用Group数汇总；自动由容量/TPS及取偶策略推荐，手动数量保持"],
    ["DN 副本实例", data.dnInstances, formatDnInstanceSummary(data)],
    ["GTM 实例", data.gtmNodes, `${data.gtmBinding.groupCount} Group × ${data.gtmReplicasPerGroup} 副本`],
    ["管理节点", data.managementNodes, `${data.configuredManagementNodes===0?"跟随部署模式":"手工配置"}。当前环境建议 ${data.recommendedManagementNodes}。`],
    ...(!data.reverse?[["DN 分片取偶",data.forceEvenShards?"启用":"关闭","只影响 DN Group 建议数及自动取值。"]]:[]),
    ["实际服务器", servers.length, "以组网落位后的 Server 清单为准"],
    ["组件组合", data.reverse ? data.componentLayoutLabel : data.serverSizing.componentLayoutLabel, "以当前资源缩减与组件融合配置为准"],
    ["资源预留比例", `${round((data.reverse ? data.reserveRatio : data.serverSizing.reserveRatio) * 100)}%`, "CPU/内存按此比例；磁盘按各主机旧/净容量口径，详见磁盘容量核对"],
    ...data.tenantPlans.filter(t=>t.capacityInputs).map(t=>[`${t.name} DN 容量对照`,`${t.shardByCapacity} Group（物理机容量下界） / ${t.containerReferenceGroups} Group（容器 0.5 TB 对照）`,`${t.storageDataBasis==="planned" ? "采用已含索引与随副本日志的目标期单份量，乘数为 1" : "按表数据×(1+索引比例)+随副本日志，沿用数据增长因子"}；独立备份池 ${t.capacityInputs.backupDataTb} TB 另核，不计入 DN。0.5 TB 为指南容器建议，非物理机硬限制。`]),
    review.redlineRow
  ];
  if(data.demandOnly)for(const t of data.tenantPlans)summaryRows.push(["每核最低需求",displayTenantKey(getTenantKey(t),data.tenantPlans),t.cnSpecReason]);
  if (data.dnCalibration) summaryRows.push(["DN 性能标定", data.dnCalibration.unit, data.dnCalibration.description]);
  production.rows.filter(r=>["inventory-capacity","version-capability","component-network","service-listener","network-path","network-fabric","network-hop","network-physical","network-mtu","network-physical-alternative","network-path-selection","network-shared-risk","network-asset-identity","network-identities","capacity-profile","dn-local-workload","dn-capacity-match","cn-envelope","table-distribution","metro-rtt"].includes(r.category)).forEach(r=>summaryRows.push([r.label,r.status,r.detail]));
  getLayoutFeasibilityAudits(data).forEach(item=>summaryRows.push(["组件组合落位核验",item.status,formatLayoutFeasibility(item)]));
  getStorageCapacityAudits(data).forEach(item=>summaryRows.push(["磁盘容量核对 / "+item.component,item.status,item.text]));
  getRecoveryWorkspaceAudits(data).forEach(item=>summaryRows.push(["恢复工作区预算 / "+item.component,item.status,item.text]));
  summaryRows.push(["预留主机状态", "仅说明当前库存，不保证备用容量", getReserveHostSummary(data).text]);
  summaryRows.push(["DN整机重建必要条件", "未评估", getDnRebuildSummary(data).text]);
  getDnRebuildAudits(data).forEach(item=>summaryRows.push(["DN整机重建逐故障",item.placementStatus,item.text]));
  getDataHorizonAudits(data).forEach(item=>summaryRows.push(["数据时点与三年参考 / "+item.component,item.status,item.text]));
  if (data.environment === "poc") {
    summaryRows.push(["POC 实例密度", data.resourceReduction.densityEnabled ? "启用" : "关闭",
      data.resourceReduction.densityEnabled
        ? `单机 CN 总上限 ${sizing.maxCnPerServer}，同租户 CN 有效上限 ${Math.min(sizing.maxCnPerServer, data.resourceReduction.maxTenantCnPerServer)}；DN 总上限 ${sizing.maxDnPerServer}，同租户 DN 有效上限 ${data.resourceReduction.maxTenantDnPerServer}。`
        : "关闭实例数量策略限制，仍执行资源水位、租户隔离、同 Group 副本跨机及浏览器规模保护。"]);
  }
  data.tenantPlans.forEach(t=>(t.cnWorkloads||[]).forEach(w=>summaryRows.push([
    `${displayTenantKey(getTenantKey(t),data.tenantPlans)} ${w.label} CN`,
    `${w.count}/生产AZ；${w.cores}物理核/${w.memoryGb}GB`,w.reason
  ])));
  getDnPrimaryDistribution(data).forEach(item => summaryRows.push(["中心内主分布", `${displayTenantKey(item.tenant, data.tenantPlans)} / ${item.az}`, item.text]));
  getActualBatchWindowAudits(data).forEach(item => summaryRows.push(["跑批实际落位窗口", item.az, item.text]));
  const hostLossReview=getCnHostLossReview(data);
  if (hostLossReview) summaryRows.push(["CN 单机失效影响",hostLossReview.summary,hostLossReview.obsNote]);
  getActualCnCapacityAudits(data).forEach(item => summaryRows.push(["CN实际容量与单机故障", item.az, item.text]));
  getDnFailureCoverage(data).forEach(item => summaryRows.push(["DN故障副本覆盖", item.az || item.scenario, item.text]));
  const dnTakeoverAudits = getDnTakeoverCapacity(data);
  dnTakeoverAudits.forEach(item => summaryRows.push(["DN单副本接管容量", item.status, item.text]));
  data.tenantPlans.filter(t=>!data.reverse && !t.dnLocalWorkload && t.workloadMode!=="split" && Number.isFinite(t.plannedDnQps))
    .forEach(t=>summaryRows.push(["DN 双维规格 / "+displayTenantKey(getTenantKey(t),data.tenantPlans),t.dnSpecLabel,t.dnSpecFormula]));
  getDnHostPressure(data).forEach(item => summaryRows.push(["DN宿主机接管压力上界", item.host, item.text]));
  getPerformanceEvidence(data).forEach(item=>summaryRows.push(["性能证据 / "+item.component,item.status,item.text]));
  (data.centerQuotaAudit || []).forEach(site => summaryRows.push(["中心主机配额", site.az,
    `需求 ${site.required} / 现有 ${site.available} / 已分配 ${site.assigned} / 缺口 ${site.missing} 台`]));
  getTenantPlanningAudits(data).forEach(a=>summaryRows.push(["租户规划门禁 / "+a.kind,a.status,a.text]));
  if (data.reverse) {
    summaryRows.push(["启发式参考分",data.scores.weighted,getReverseScoreSummary(data).text]);
    summaryRows.push(["评分偏好",goalLabels[data.goal],getReverseScoreSummary(data).weightText]);
    summaryRows.push(["评分计算式","启发式",getReverseScoreFormula(data)]);
  }
  summaryRows.push(["规划用途",getGtmExpansionAudit(data).enabled?"扩容对比（仅诊断）":"新建／重新规划",getGtmExpansionLines(data)[0]]);
  if(getGtmExpansionAudit(data).enabled) {
    summaryRows.push(["GTM扩容对比（诊断）",getGtmExpansionAudit(data).status,getGtmExpansionAudit(data).text]);
    getGtmExpansionAudit(data).rows.forEach(r=>summaryRows.push(["GTM既有/新增租户 / "+r.tenantId,r.status,`${r.name}：${r.beforeBinding}→${r.afterBinding}；副本 ${r.beforeReplicas}→${r.afterReplicas}；资源池 ${r.beforePool}→${r.afterPool}`]));
  }
  const summarySheet = buildExcelTableSheet({
    name: "方案摘要",
    title: `GoldenDB ${planExportDisposition(data).label} · 方案摘要`,
    headers: ["规划字段", "结果", "说明"],
    dataRows: summaryRows,
    widths: [24, 32, 72],
    rowStyle(values, index, defaultStyles) {
      if (values[0] === "红线结论") defaultStyles[1] = redlines.length ? excelStyles.risk : excelStyles.pass;
      if (values[0] === "实例身份完整性") defaultStyles[1] = identitySummary.complete ? excelStyles.pass : excelStyles.risk;
      return defaultStyles;
    }
  });

  const placement = getDeliverySitePlacement(data, servers);
  const tenantHeaders = [
    "租户", "服务器策略", "形态", "QPS", "事务TPS", "CN/生产AZ", "CN自动建议", "CN手工",
    "各站点CN", "CN总数", "DN Group", "Group建议", "Group手工", "副本/Group", "DN实例",
    "规划数据TB", "GTM绑定", "CN规格", "DN规格", "容量校验", "租户ID", "规划事务TPS", "主分布策略", "各中心有效落位 / 目标（按实例身份核对）"
  ];
  const dnTakeoverByTenant = new Map(dnTakeoverAudits.map(audit=>[audit.tenant,audit]));
  const tenantRows = data.tenantPlans.map((tenant) => {
    const dnAudit = tenant.workloadMode!=="split" && Number.isFinite(tenant.plannedDnQps)
      ? dnTakeoverByTenant.get(getTenantKey(tenant)) : null;
    const tenantAudits = getTenantPlanningAudits(data).filter(audit=>audit.tenant===getTenantKey(tenant));
    const capacityState = tenant.cnBelowMinimum || (tenant.shardBelowMinimum && tenant.isDistributed)
      || dnAudit?.error || tenantAudits.some(audit=>audit.error) ? "未通过"
      : tenantAudits.some(audit=>audit.status!=="通过") || dnAudit?.performanceEnough===null ? "需复核"
      : data.reverse ? (tenant.storageDemandKnown ? "已计入数据，落位另验" : "数据需求未评估")
      : tenant.workloadIssues?.length ? "需复核" : "通过";
    return [
      tenant.name,
      tenant.deploymentStrategyLabel || tenantDeploymentStrategyLabels[tenant.deploymentStrategy],
      tenant.type,
      tenant.qps,
      Number(round(tenant.businessTxnTps || 0)),
      tenant.cnPerAz,
      tenant.recommendedCnPerAz || tenant.cnPerAz,
      tenant.cnManual ? "是" : "否",
      (tenant.cnByAz || []).map((count, index) => `${azNames[index]}:${count}`).join(" / "),
      tenant.totalCn,
      tenant.shardCount,
      tenant.dnLocalWorkload ? "未评估" : tenant.recommendedShardCount || tenant.shardCount,
      tenant.shardManual ? "是" : "否",
      tenant.replicasPerShard,
      tenant.dnInstances,
      data.reverse && !tenant.storageDemandKnown ? "未评估" : Number(round(tenant.futureDataTb || 0)),
      tenant.gtmGroupText,
      tenant.cnSpecLabel || `${tenant.cnCores}C/${tenant.cnMemoryGb}GB`,
      tenant.dnSpecLabel || `${tenant.dnCores}C/${tenant.dnMemoryGb}GB`,
      capacityState,
      tenant.tenantId,
      tenant.plannedTxnTps == null ? "未评估" : Number(round(tenant.plannedTxnTps)),
      dnPrimaryLabels[tenant.primaryStrategy || "balanced"],
      tenantSitePlacementLines(placement, getTenantKey(tenant)).join("\n")
    ];
  });
  const tenantSheet = buildExcelTableSheet({
    name: "租户资源",
    title: "租户 CN / DN / GTM 资源规划",
    headers: tenantHeaders,
    dataRows: tenantRows,
    widths: [14, 24, 20, 14, 14, 14, 14, 10, 42, 12, 13, 13, 10, 13, 12, 14, 28, 18, 18, 14, 16, 18, 24, 68],
    rowStyle(values, index, defaultStyles) {
      defaultStyles[1] = data.tenantPlans[index]?.deploymentStrategy === "dedicated" ? excelStyles.dedicatedServer : excelStyles.sharedServer;
      defaultStyles[19] = values[19] === "通过" ? excelStyles.pass : values[19] === "未通过" ? excelStyles.risk : excelStyles.note;
      return defaultStyles;
    }
  });

  tenantRows.forEach((_, index) => {
    tenantSheet.rowHeights[index + 3] = 18 * placement.sites.length + 10;
  });

  const serverHeaders = [
    "服务器", "中心/AZ", "中心角色", "机柜", "资源池", "主机组", "组件组合", "CN数", "DN数", "GTM数",
    "管理节点数", "实例明细", "CPU占物理总量%", "内存占物理总量%", "磁盘占原口径%", "水位校验", "服务器规格",
    "CPU占预留后可用量%", "内存占预留后可用量%", "磁盘占可用量%", "磁盘占原始盘%"
  ];
  const serverRows = servers.map((server) => {
    const display = getServerResourceDisplay(server);
    const state = display.state;
    return [
      server.id,
      server.az,
      getSiteRole(data.mode, server.azIndex, data.environment),
      server.rack,
      deliveryPoolLabel(server, data),
      server.hostGroup,
      server.componentKeys.join("+"),
      server.roles.filter(isCnRole).length,
      server.roles.filter(isDnRole).length,
      server.roles.filter(isGtmRole).length,
      server.roles.filter((role) => role === "管理节点").length,
      server.roles.map((role) => formatExcelRole(role, data.tenantPlans)).join(" / ") || "无实例落位",
      display.cpu,
      display.memory,
      typeof display.disk === "number" ? display.disk : "未评估",
      state.status,
      server.spec
        ? `${server.spec.model}；${server.spec.sockets}路/${server.spec.cores}物理核；${server.spec.memoryGb}GB；${formatHostDiskCapacity(server)}；${server.spec.network}`
        : "资源反推机型 / 待客户确认",
      typeof display.cpu==="number"?server.resourceAudit.usablePercent?.cpu??"未评估":"未评估",
      typeof display.memory==="number"?server.resourceAudit.usablePercent?.memory??"未评估":"未评估",
      typeof display.disk==="number"?server.resourceAudit.usablePercent?.disk??"未评估":"未评估",
      typeof display.disk==="number"?server.resourceAudit.physicalPercent?.disk??"未评估":"未评估"
    ];
  });
  const serverSheet = buildExcelTableSheet({
    name: "服务器清单",
    title: "机房 / 机柜 / Server / 组件物理落位",
    headers: serverHeaders,
    dataRows: serverRows,
    widths: [13, 14, 18, 14, 26, 22, 18, 10, 10, 10, 12, 62, 22, 23, 22, 14, 66, 26, 26, 22, 21],
    rowStyle(values, index, defaultStyles) {
      defaultStyles[4] = servers[index]?.tenantPool && servers[index]?.tenantPool !== "shared"
        ? excelStyles.dedicatedServer
        : excelStyles.sharedServer;
      const severity = getServerAuditStatus(servers[index]).severity;
      defaultStyles[15] = severity === "pass" ? excelStyles.pass : severity === "blocking" ? excelStyles.risk : excelStyles.note;
      return defaultStyles;
    }
  });

  const instanceRows = [];
  servers.forEach((server) => server.roles.forEach((role) => instanceRows.push([
    server.id,
    server.az,
    server.rack || "机柜待核",
    deliveryPoolLabel(server, data),
    deploymentInstance(role, data.tenantPlans).scope,
    isCnRole(role) ? "CN" : isDnRole(role) ? "DN" : isGtmRole(role) ? "GTM" : "管理节点",
    formatExcelRole(role, data.tenantPlans),
    role,
    ...["cpu", "memory", "disk"].map(key => {
      const demand = getRoleResourceDemand(role, data.tenantPlans, data);
      return demand.unknown || (key === "disk" && demand.diskUnknown) ? "未评估" : demand[key];
    })
  ])));
  const instanceSheet = buildExcelTableSheet({
    name: "组件实例",
    title: "GoldenDB 组件实例明细",
    headers: ["服务器", "中心/AZ", "机柜", "资源池", "租户/系统域", "组件类型", "实例名称", "实例ID", "实例物理核", "实例内存GB", "规划数据TB"],
    dataRows: instanceRows,
    widths: [14, 14, 14, 28, 20, 14, 30, 28, 16, 16, 16],
    rowStyle(values, index, defaultStyles) {
      const componentStyle = values[5] === "CN" ? excelStyles.cnComponent
        : values[5] === "DN" ? excelStyles.dnComponent
          : values[5] === "GTM" ? excelStyles.gtmComponent
            : excelStyles.managementComponent;
      defaultStyles[5] = componentStyle;
      defaultStyles[6] = componentStyle;
      return defaultStyles;
    }
  });

  const riskRows = [];
  if (hostLossReview) {
    hostLossReview.warnings.forEach(([host,text])=>riskRows.push(["CN 单机失效","待核对",host,text]));
    riskRows.push(["CN 故障资源","未评估","生产接管",hostLossReview.obsNote]);
  }
  if(getGtmExpansionAudit(data).enabled) riskRows.push(["扩容用途边界","高风险","整体方案",getGtmExpansionAudit(data).text]);
  if (data.reverse) riskRows.push(["评分边界",getReverseScoreSummary(data).blocked?"高风险":"提示","整体方案",getReverseScoreSummary(data).text]);
  getTenantPlanningAudits(data).forEach(a=>riskRows.push(["租户规划门禁 / "+a.kind,a.error?"高风险":a.status==="通过"?"通过":a.status==="未评估"?"未评估":"提示",displayTenantKey(a.tenant,data.tenantPlans),a.text]));
  getDnPrimaryDistribution(data).forEach(item => riskRows.push([
    "主角色分布", item.evaluationStatus,
    `${displayTenantKey(item.tenant, data.tenantPlans)} / ${item.az}`, item.text
  ]));
  const displayedRisks = [...document.querySelectorAll("#riskList li")].flatMap((item) => {
    const level = item.classList.contains("risk-high") ? "高风险" : item.classList.contains("risk-mid") ? "提示" : "通过";
    const detail = item.querySelector('details[data-normal-risks]');
    return detail ? [...detail.querySelectorAll('p')].map(p=>({level,text:p.textContent.trim()})) : [{level,text:item.textContent.trim()}];
  });
  const uniqueRiskText = new Set();
  redlines.forEach((text) => {
    uniqueRiskText.add(text);
    riskRows.push(["架构红线", "高风险", "整体方案", text]);
  });
  displayedRisks.forEach((item) => {
    if (uniqueRiskText.has(item.text)) return;
    riskRows.push(["页面校验", item.level, "整体方案", item.text]);
  });
  if (!riskRows.length) riskRows.push(["架构红线", "通过", "整体方案", "当前方案未触发硬红线"]);
  servers.forEach((server) => {
    const audit = server.resourceAudit;
    const state = getServerAuditStatus(server);
    riskRows.push([
      "服务器水位",
      state.severity === "pass" ? "通过" : state.blocksDeployment ? "高风险" : state.status === "空闲预留" ? "提示" : "未评估",
      `${server.id} / ${server.az}`,
      `${state.status}：${state.detail} ${formatServerResourceSummary(server)}；内存 ${formatResourcePercent(getServerResourceDisplay(server).memory)}。`
    ]);
  });
  const validGtmRoles = [...getPlanRoleIdentityAudit(data).validRoleHosts.keys()].filter(isGtmRole);
  (sizing.gtmGroupPlacementAudit?.groups || []).forEach((group) => {
    const valid = validGtmRoles.filter(role => getGtmRoleGroupKey(role) === group.groupKey).length;
    riskRows.push([
      "GTM副本",
      group.actual === group.expected && valid === group.expected ? "通过" : "高风险",
      displayRole(group.groupKey, data.tenantPlans),
      `实际 ${group.actual} / 应有 ${group.expected}；身份有效 ${valid} / ${group.expected}；仅核对数量与身份，水位另行校验；同 Group 副本必须跨物理服务器`
    ]);
  });
  getDnRebuildAudits(data).forEach(item=>riskRows.push(["DN整机重建",item.placementError?"提示":"未评估",item.host||"整体方案",item.text]));
  const riskSheet = buildExcelTableSheet({
    name: "风险水位",
    title: "生产红线、资源水位与副本完整性",
    headers: ["检查类型", "状态", "对象", "检查结果"],
    dataRows: riskRows,
    widths: [18, 14, 24, 96],
    rowStyle(values, index, defaultStyles) {
      defaultStyles[1] = values[1] === "高风险" ? excelStyles.risk : values[1] === "通过" ? excelStyles.pass : excelStyles.note;
      return defaultStyles;
    }
  });

  return [
    summarySheet,
    architectureSheet(architectureView(data,placement)),
    buildNetworkPlanningSheet(data, servers, azNames, placement),
    buildExcelTableSheet({name:"控制存储容量池",title:"不可采购草稿：容量根池不按路径/主机重复计；只核对声明容量必要条件",headers:GoldenDBControlStorageBom.poolHeaders,dataRows:getControlStoragePoolRows(data),widths:[36,50,30,26,32,28,24,110]}),
    buildExcelTableSheet({name:"控制存储需求映射",title:"不可采购草稿：同一进程需求分摊到卷；已计预留不重复加、不静默缩减",headers:GoldenDBControlStorageBom.claimHeaders,dataRows:GoldenDBControlStorageBom.claimTableRows(getControlStorageReview(data)),widths:[36,36,36,30,36,24,30,34,38]}),
    buildExcelTableSheet({name:"控制系统与日志卷",title:"不可采购草稿：冻结数据减已计控制预留，再加控制有效需求；原采购清单不自动改变",headers:GoldenDBControlStorageBom.volumeHeaders,dataRows:GoldenDBControlStorageBom.volumeRows(getControlStorageReview(data)),widths:[36,36,50,26,26,32,32,28,34,90]}),
    buildExcelTableSheet({name:"控制实例资源核对",title:"不可采购草稿：进程只计一次；只核对CPU/内存，存储及完整BOM待核",headers:GoldenDBControlResourceBom.headers,dataRows:getControlBomSheetRows(data),widths:[36,20,28,20,24,24,24,24,38,110]}),
    buildExcelTableSheet({name:"控制宿主机必要预算",title:"不可采购草稿：原规划总需求加控制资源正差额，不静默减少或重复加整机预算",headers:["主机","修正必要物理核","修正必要内存GiB","状态","原生库存核对"],dataRows:getControlBomReview(data).hostRows.map(v=>[v.hostId,v.cpuRequired??"未评估",v.memoryRequiredGiB??"未评估",v.status,v.detail]),widths:[32,28,30,60,110]}),
    buildExcelTableSheet({name:"故障后选路对照",title:"不可采购草稿：同一故障投影前后对照，条件解除非业务恢复证明",headers:GoldenDBNetworkRoutingSnapshots.headers,dataRows:getRoutingSnapshotSheetRows(data),widths:[32,28,28,28,28,110]}),
    buildExcelTableSheet({name:"故障后选路方向",title:"不可采购草稿：解除、新增、仍命中分别核对；不证明收敛/实际可达",headers:GoldenDBNetworkRoutingSnapshots.directionHeaders,dataRows:GoldenDBNetworkRoutingSnapshots.directionTableRows(getRoutingSnapshotReview(data)),widths:[32,28,28,20,24,24,20,50,50,110]}),
    buildExcelTableSheet({name:"选路快照变更",title:"不可采购草稿：逐项声明与实际差异对应，不改库存/端点/故障标签",headers:["快照","场景","选择区","对象ID","变更","来源"],dataRows:getRoutingSnapshotReview(data).changes.map(v=>[v.snapshotId,v.scenarioId,v.section,v.id,v.action,v.source??"未评估"]),widths:[32,28,32,32,20,110]}),
    buildExcelTableSheet({name:"选定网络往返中断",title:"不可采购草稿：固定当前选择；未列中断非可达，中断非节点/选票丢失",headers:GoldenDBNetworkFailureConditions.headers,dataRows:getNetworkFailureSheetRows(data),widths:[32,28,20,28,28,28,110]}),
    buildExcelTableSheet({name:"选定网络中断方向",title:"不可采购草稿：仅当前选定路径与命中域；不证明故障后重选路、全局分区或业务可达",headers:GoldenDBNetworkFailureConditions.directionHeaders,dataRows:GoldenDBNetworkFailureConditions.directionTableRows(getNetworkFailureReview(data)),widths:[32,28,20,20,45,50,45,28,110]}),
    buildExcelTableSheet({name:"供电必要条件",title:"不可采购草稿：供电必要条件不等于连续运行、选主或可用性认证",headers:GoldenDBPowerConditions.headers,dataRows:getPowerConditionSheetRows(data),widths:[32,22,38,24,22,32,24,110]}),
    buildExcelTableSheet({name:"共享场景风险暴露",title:"不可采购草稿：曝险不是失效，域外不是可用；重叠按主机/组件去重",headers:GoldenDBSharedFaultScopes.headers,dataRows:getSharedScopeSheetRows(data),widths:[38,38,18,20,30,30,110]}),
    buildExcelTableSheet({name:"声明投票成员曝险",title:"只投影当前有效声明目录的风险暴露；不计算选主/可写/投票权重",headers:["场景","声明组/管理子服务","类型","已声明曝险投票成员下界","域外声明投票成员（非可用票数）","已声明曝险仲裁下界","域外声明仲裁","状态"],dataRows:getSharedMemberExposure(data).map(v=>[v.caseId,v.groupId,v.type,v.exposedVoters??"未评估",v.outsideVoters??"未评估",v.exposedArbiters??"未评估",v.outsideArbiters??"未评估",v.status]),widths:[38,38,18,38,44,32,28,110]}),
    buildExcelTableSheet({name:"成员声明与规则",title:"不可采购草稿：绑定构建和来源的声明目录；真实配置、选主与确认尚未认证",headers:GoldenDBComponentMembership.headers,dataRows:getMembershipSheetRows(data),widths:[40,18,12,16,20,18,20,40,90,90,90,90,90]}),
    buildExcelTableSheet({name:"声明成员故障幸存",title:"声明成员在故障域失效后的计数；未计算实际选主、可写或RPO/RTO",headers:["声明组/管理子服务","类型","失效域","剩余数据副本","剩余声明投票成员","剩余声明仲裁","剩余声明提升资格","状态"],dataRows:getMembershipFaultRows(data).map(r=>[r.groupId,r.type,r.domain,r.data??"未评估",r.voters??"未评估",r.arbiters??"未评估",r.eligible??"未评估",r.status]),widths:[40,14,32,24,28,24,28,70]}),
    buildExcelTableSheet({name:"分组件故障域",title:"不可采购草稿：按实际落位计数；等权投票仅是假设，实际选主未评估",headers:GoldenDBFaultDomains.headers,dataRows:GoldenDBFaultDomains.tableRows(getFaultDomainAudit(data)),widths:[30,28,30,42,14,14,14,14,16,30,36,20,70]}),
    buildExcelTableSheet({name:"故障域边界与缺项",title:"故障诊断依据、输入异常与未建模范围",headers:["类别","说明"],dataRows:(()=>{const r=getFaultDomainAudit(data);return [["状态",r.status],["物理映射",r.physicalStatus],["数量假设",r.hypothesis],...r.issues.map(x=>[x.groupId||x.code,x.detail]),...r.pending.map(x=>["继续核验",x])];})(),widths:[36,140]}),
    buildExcelTableSheet({name:"单中心副本幸存",title:"真实落位的数据副本计数；普通多数仅作条件对照，实际选主未评估",headers:["租户 / Group","失效中心","实际分布（中心顺序）","剩余数据副本","期望副本","简单多数参考","实际选主","仲裁数据 TB（不计入副本）"],dataRows:getReplicaSiteAudit(data).map(r=>[r.label,r.lostSite,r.distribution,r.remaining,r.expected,r.referenceMajority,r.electionStatus,r.arbitratorDataTb]),widths:[26,18,24,18,18,20,45,28]}),
    buildExcelTableSheet({name:"追赶与服务角色",title:"恒定流体必要条件及服务角色声明（实际追赶/联合容量/RPO/RTO未验证）",headers:["情景/类别/池或组","成功工作积压B","到达速率λ","故障服务速率μ","余量μ−λ","最短清空秒","清空预算秒T","必要速率λ+B/T","模型/服务状态","服务实例/角色","DN目标/安全能力/单位","依据/待补充"],dataRows:recoveryReviewRows(data),widths:[52,22,20,22,20,20,20,24,50,60,50,100]}),
    ...(getFailoverReview(data).cases.length ? [buildExcelTableSheet({
      name: "块设备区间观测", title: "同次本地整盘 I/O 计数及区间均值",
      headers: ["情景", "宿主机", "整盘资产", "内核设备 / major:minor", "区间数", "最大区间平均 IOPS", "最大区间平均 MiB/s", "声明状态", "核对依据"],
      dataRows: storageObservationRows(data), widths: [30, 30, 36, 30, 14, 26, 27, 52, 94]
    }), ...(getFailoverReview(data).cases.some(scenario => scenario.resourceReport?.storageReport?.mappingReport) ? [buildExcelTableSheet({
      name: "存储设备映射", title: "同次设备层次、底层身份与计数范围",
      headers: ["情景", "宿主机", "节点或 WWID", "层次", "内核设备", "设备号", "直接依赖或路径数", "底层身份", "本地整盘计数", "声明状态"],
      dataRows: storageMappingRows(data), widths: [26, 26, 38, 24, 25, 17, 46, 65, 23, 46]
    })] : []),buildExcelTableSheet({name:"物理网卡区间观测",title:"同次64位计数算区间平均（非瞬时峰值/共享链路/生产认证）",headers:["情景","宿主机/网卡","物理口","区间数","TX最大区间平均Gbps","RX最大区间平均Gbps","声明状态","公式/问题/依据"],dataRows:networkObservationRows(data),widths:[40,50,55,18,30,30,65,110]}),buildExcelTableSheet({name:"DN副本采集核对",title:"全部幸存非服务DN区间与组max核对（原始采集/状态未认证）",headers:["情景","DN组","参考服务DN","幸存副本/主机","区间数","最大延迟秒","声明状态","问题/依据"],dataRows:replicaObservationRows(data),widths:[40,45,45,60,20,24,65,110]}),buildExcelTableSheet({name:"联合资源观测",title:"同次分区间资源极值声明（设备/链路完整性与原始数据未认证）",headers:["情景","主机/服务DN","指标","阈值方向","阈值","观测极值","单位/状态","依据/修正建议"],dataRows:resourceObservationRows(data),widths:[40,50,45,20,20,20,65,110]}),buildExcelTableSheet({name:"故障覆盖矩阵",title:"显式物理主机/整DC场景声明（不等于资源/一致性或生产认证）",headers:["故障类型","物理资产/机房","完整失效主机集合","已列用例","声明状态","容量条件","恢复观测","边界/待办"],dataRows:failureCoverageRows(data),widths:[20,40,80,45,55,25,25,110]}),buildExcelTableSheet({name:"跑批全窗口观测",title:"去重任务全窗口截止账本（非平均速率或短测外推）",headers:["情景/业务池","原始接收任务数","总窗口秒","截止成功","截止剩余","观测状态","问题/边界"],dataRows:batchObservationRows(data),widths:[55,26,24,24,24,55,110]})] : []),
    ...(getFailoverReview(data).cases.some(scenario => scenario.resourceReport?.controlledComparisonReport) ? [buildExcelTableSheet({
      name: "受控对照证据", title: "A/B/A 单因素对照与重复改善声明",
      headers: ["情景", "轮次", "因素", "A / B / A 运行", "成功请求 P99 ms", "目标资源读数", "总积压变化范围 B", "P99 改善 %", "目标压力下降 %", "状态或待办", "对照对象与原区间"],
      dataRows: controlledComparisonRows(data), widths: [25, 25, 30, 54, 24, 30, 56, 23, 24, 80, 68]
    })] : []),
    ...cnPhysicalSheets(data),
    ...(getFailoverReview(data).cases.some(scenario => scenario.resourceReport?.bottleneckReport) ? [buildExcelTableSheet({
      name: "多资源同窗核对", title: "资源信号与复制积压的同窗线索。端口与队列丢弃不相加，缺测留空或标记待补。因果待验证。",
      headers: ["情景", "DN 组", "服务源端", "幸存副本", "线缆方向 / 整盘", "区间 ms", "TX 占比 / 阈值 %", "整盘均值 / 阈值", "锁等待 P99 / 阈值 ms", "接收变化 B", "应用变化 B", "总积压变化 B", "状态或待办", "路径使用 ID", "发送端丢弃（包）", "出口队列丢弃与采样占用", "本区间受控对照"],
      dataRows: bottleneckObservationRows(data), widths: [24, 25, 39, 39, 55, 25, 23, 29, 26, 23, 23, 24, 58, 24, 25, 65, 52]
    })] : []),
    ...(getFailoverReview(data).cases.some(scenario => scenario.resourceReport?.replicationBacklogReport) ? [buildExcelTableSheet({
      name: "DN复制积压核对", title: "同次连续日志字节位置与接收、应用进度",
      headers: ["情景", "DN 组", "服务源端", "幸存副本", "末点接收积压区间 B", "末点应用积压 B", "末点总积压区间 B", "最大采样总积压上界 B", "末段生成速率区间 B/s", "末段接收 B/s", "末段应用 B/s", "状态或待办"],
      dataRows: replicationBacklogRows(data), widths: [26, 25, 42, 42, 28, 23, 28, 28, 34, 22, 22, 80]
    })] : []),
    ...(getFailoverReview(data).cases.some(scenario => scenario.resourceReport?.shortPeakReport) ? [buildExcelTableSheet({
      name: "短区间与设备高水位", title: "所列短区间 TX 平均与清理窗口队列水位",
      headers: ["情景", "线缆 / 发送端", "原区间 ms", "短区间数", "最大短区间均值 Gbps", "最大均值下界 Gbps", "出口队列", "边界样本峰值 B", "硬件高水位 B", "状态或待办", "原区间发送端 TX 丢弃（包）", "原区间出口队列丢弃（包）"],
      dataRows: shortPeakObservationRows(data), widths: [26, 42, 26, 16, 30, 30, 22, 25, 25, 82, 32, 32]
    })] : []),
    ...(getFailoverReview(data).cases.some(scenario => scenario.resourceReport?.sharedQueueReport) ? [buildExcelTableSheet({
      name: "端口与出口队列", title: "物理端口包速率、分层丢弃和队列采样占用",
      headers: ["情景", "物理线缆", "物理端口", "出口队列", "区间最大 TX pps", "区间最大 RX pps", "端口 TX 丢弃", "端口 RX 丢弃", "队列丢弃", "采样占用峰值 B", "状态或待办"],
      dataRows: sharedQueueObservationRows(data), widths: [26, 26, 32, 28, 22, 22, 22, 22, 22, 25, 80]
    })] : []),
    ...(getFailoverReview(data).cases.some(scenario => scenario.resourceReport?.sharedLinkReport) ? [buildExcelTableSheet({
      name: "共享链路区间计数", title: "交换线缆双端声明及分方向 TX 计数占比",
      headers: ["情景", "物理线缆", "传输方向", "路径声明", "线速 Mbps", "区间最大 TX Gbps", "对端区间最大 RX Gbps", "TX 计数占比 %", "方向上限 %", "状态或待办", "路径 ID（完整清单见 JSON）"],
      dataRows: sharedLinkObservationRows(data), widths: [26, 29, 39, 26, 20, 28, 32, 26, 22, 78, 60]
    })] : []),
    ...(getFailoverReview(data).cases.some(scenario => scenario.resourceReport?.fieldCollectionReport) ? [buildExcelTableSheet({
      name: "现场采集核对", title: "同次观测范围与 GTM 进程采集声明",
      headers: ["情景", "范围或实例", "采集对象或所属组", "宿主机 / 角色", "区间数", "最大区间平均 CPU 核当量", "采样 RSS 峰值 MiB", "状态或待办"],
      dataRows: fieldCollectionRows(data), widths: [27, 45, 46, 34, 15, 29, 27, 80]
    })] : []),
    ...(getFailoverReview(data).cases.some(scenario => scenario.resourceReport?.networkMappingReport) ? [buildExcelTableSheet({
      name: "网络接口与共享链路", title: "故障情景下的接口映射和同向物理线缆声明",
      headers: ["情景", "记录类型", "对象", "宿主机或路径", "直接下层或使用项", "物理口或有向端口", "可用出口", "状态或待办"],
      dataRows: networkMappingRows(data), widths: [26, 22, 34, 32, 52, 52, 52, 72]
    })] : []),
    ...(jointServiceRows(data).length ? [buildExcelTableSheet({name:"联合服务负载",title:"同次窗口的显式混合工作映射（未认证，不是完整故障联合容量）",headers:["情景/类型/组","服务实例/角色","混合档案","复合工作目标","声明安全能力","单位","目标/能力比","状态","问题/边界"],dataRows:jointServiceRows(data),widths:[50,65,32,24,24,24,22,50,110]}),buildExcelTableSheet({name:"未决事务核对",title:"固定GTID集合计数声明（不认证逐事务/DN/app/外部副作用一致性）",headers:["情景/组","固定集合ID","初始未决","已提交","已回滚","剩余未决","重复提交","缺失提交","状态","边界"],dataRows:jointTransactionRows(data),widths:[50,35,20,20,20,20,20,20,50,100]})] : []),
    ...(recoveryObservationRows(data).length ? [
    buildExcelTableSheet({name:"恢复观测",title:"同次业务账本与采样清空核对（声明未认证，不代表RPO/RTO）",headers:["情景/业务池","观测状态","采样清空上界秒","零积压采样保持秒","样本数","问题/边界"],dataRows:recoveryObservationRows(data),widths:[55,50,24,26,16,110]}),
    buildExcelTableSheet({name:"追赶曲线",title:"去重业务累计计数：B+新增=成功+未完成+丢弃；原始观测声明未认证",headers:["情景/业务池","切流后秒","累计新业务","累计成功","未完成业务","累计丢弃/失败","端到端P99毫秒","观测状态"],dataRows:recoveryCurveRows(data),widths:[55,20,24,24,24,24,26,55]})
    ] : []),
    buildExcelTableSheet({name:"故障负载转移",title:"单份业务守恒及故障CN声明核对（接管/积压恢复/RPO/RTO未评估）",headers:["情景/池","接收原业务份额","目标成功速率","目标原始工作量","测量点","声明安全能力","单位","处理秒/可用秒","CN条件","DN/GTM必要幸存配置","依据/待办"],dataRows:failoverReviewRows(data),widths:[50,20,22,24,30,22,24,26,40,80,100]}),
    buildExcelTableSheet({name:"CN测量环境",title:"测量环境及同次运行声明（未认证，不代表故障接管或生产批准）",headers:["运行ID / 区间","环境条件","保留实例","活动CN","空闲CN","失效主机","后台任务数","同次必需CN池覆盖","问题/待补充"],dataRows:measuredCnEnvironmentRows(data),widths:[60,30,14,14,14,40,16,36,100]}),
    buildExcelTableSheet({name:"实测CN活动池候选",title:"已测活动CN选择（当前环境保持，不是减节点/采购或生产方案）",headers:["请求/CN池","测量点/记录","活动CN数","已测实例规格组合","本池条件","声明安全速率","速率单位","处理秒/可用秒","保留结构 / 同次CN覆盖","边界/补充资料"],dataRows:measuredCnCandidateRows(data),widths:[34,32,16,42,28,20,22,24,28,100]}),
    buildExcelTableSheet({name:"候选联合核对",title:"现有部署组合只读核对（固定规格/数量/落位；未自动应用，未生产批准）",headers:["部署组合","是否当前","规划主机数","结构与上层门禁","逻辑落位见证主机数","主分布计数","实物身份材料","版本/能力材料","生产准入","问题与边界"],dataRows:getJointCandidateReviews(data).map(r=>[r.label,r.selected?"当前":"备选组合",r.structureStatus==="阻断"?"未形成完整落位":r.testedServers??"未评估",r.structureStatus,r.structureStatus==="阻断"?"未形成完整落位":r.logicalHostCount??"未评估",r.primaryStatus,r.physicalStatus,r.capacityStatus,r.productionStatus,r.detail]),widths:[24,16,16,22,22,22,30,30,18,100]}),
    buildExcelTableSheet({name:"部署地址台账",title:"规划主机地址台账（空白待采集；不代表地址已配置或通过校验）",headers:["中心/AZ","规划机柜","规划主机ID","实物资产ID（待核对）","业务IP（待采集）","复制IP（待采集）","管理IP（待采集）","备份IP（待采集）","规划资源池ID","组件实例索引"],dataRows:servers.map(h=>[h.az,h.rack,h.id,"","","","","",h.tenantPool||"shared",`${h.roles.length} 个；逐实例见组件实例表`]),widths:[18,18,18,24,22,22,22,22,30,36]}),
    buildExcelTableSheet({name:"规划主机清单",title:"当前规划主机（规划编号去重，未核实实物资产；非采购批准）",headers:["中心/AZ","承载类型","物理服务器配置","台数"],dataRows:plannedBomRows(data),widths:[20,24,100,12]}),
    tenantSheet,
    serverSheet,
    instanceSheet,
    ...(hostLossReview?.tables??[]).map(t=>buildExcelTableSheet(t)),
    riskSheet,
    buildInstanceFitSheet(data)
  ];
}

function excelColumnName(index) {
  let value = index + 1;
  let name = "";
  while (value > 0) {
    value -= 1;
    name = String.fromCharCode(65 + (value % 26)) + name;
    value = Math.floor(value / 26);
  }
  return name;
}

function xmlEscape(value) {
  const error = xmlTextError(value, "导出文本");
  if (error) throw new PlanningInputError(error);
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function excelTextEscape(value) {
  // Protect literal ST_Xstring escapes before adding the CR escape ourselves.
  return xmlEscape(String(value ?? "")
    .replace(/_(?=x[0-9a-fA-F]{4}_)/g, "_x005F_")
    .replace(/\r/g, "_x000D_"));
}

function buildWorksheetXml(sheet) {
  const rows = sheet.rows;
  const columnCount = Math.max(1, ...rows.map((row) => row.length));
  const widths = sheet.widths || Array.from({ length: columnCount }, (_, column) =>
    Math.min(45, Math.max(10, ...rows.map((row) => String(row[column] ?? "").length + 2))));
  const cols = widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("");
  const freezeRows = sheet.freezeRows || 0;
  const freezeColumns = sheet.freezeColumns || 0;
  const pane = freezeRows || freezeColumns
    ? `<pane${freezeColumns ? ` xSplit="${freezeColumns}"` : ""}${freezeRows ? ` ySplit="${freezeRows}"` : ""} topLeftCell="${excelColumnName(freezeColumns)}${freezeRows + 1}" activePane="${freezeRows && freezeColumns ? "bottomRight" : freezeRows ? "bottomLeft" : "topRight"}" state="frozen"/>`
    : "";
  const sheetRows = rows.map((row, rowIndex) => {
    const rowNumber = rowIndex + 1;
    const height = sheet.rowHeights?.[rowNumber];
    const rowAttributes = height ? ` ht="${height}" customHeight="1"` : "";
    const cells = Array.from({ length: Math.max(row.length, sheet.styles?.[rowIndex]?.length || 0) }, (_, columnIndex) => {
      const value = row[columnIndex] ?? "";
      const ref = `${excelColumnName(columnIndex)}${rowNumber}`;
      const styleId = sheet.styles?.[rowIndex]?.[columnIndex] ?? excelStyles.default;
      const styleAttribute = styleId ? ` s="${styleId}"` : "";
      if (typeof value === "number" && Number.isFinite(value)) return `<c r="${ref}"${styleAttribute}><v>${value}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${styleAttribute}><is><t xml:space="preserve">${excelTextEscape(value)}</t></is></c>`;
    }).join("");
    return `<row r="${rowNumber}"${rowAttributes}>${cells}</row>`;
  }).join("");
  const merges = sheet.merges?.length
    ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((ref) => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>`
    : "";
  const autoFilter = sheet.autoFilter ? `<autoFilter ref="${sheet.autoFilter}"/>` : "";
  const pageSetup = sheet.landscape
    ? `<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0" paperSize="9"/>`
    : `<pageSetup orientation="portrait" fitToWidth="1" fitToHeight="0" paperSize="9"/>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sheet.fitToPage ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : ""}<sheetViews><sheetView workbookViewId="0" showGridLines="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols>${cols}</cols><sheetData>${sheetRows}</sheetData>${autoFilter}${merges}<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>${pageSetup}</worksheet>`;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concatBytes(parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  parts.forEach((part) => { result.set(part, offset); offset += part.length; });
  return result;
}

function createZipBlob(files, mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  files.forEach(({ path, content }) => {
    const name = encoder.encode(path);
    const data = typeof content === "string" ? encoder.encode(content) : content;
    const checksum = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);
    localParts.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);
    centralParts.push(central);
    offset += local.length + data.length;
  });
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  return new Blob([concatBytes([...localParts, ...centralParts, end])], { type: mime });
}

function createExcelWorkbook(sheets) {
  const sheetEntries = sheets.map((sheet, index) => ({ path: `xl/worksheets/sheet${index + 1}.xml`, content: buildWorksheetXml(sheet) }));
  const overrides = sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("");
  const workbookSheets = sheets.map((sheet, index) => `<sheet name="${xmlEscape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("");
  const workbookRels = sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("");
  const styleRelId = sheets.length + 1;
  const createdAt = new Date().toISOString();
  const sheetTitles = sheets.map((sheet) => `<vt:lpstr>${xmlEscape(sheet.name)}</vt:lpstr>`).join("");
  return createZipBlob([
    { path: "[Content_Types].xml", content: `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${overrides}</Types>` },
    { path: "_rels/.rels", content: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>` },
    { path: "docProps/core.xml", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>GoldenDB 架构及组网规划</dc:title><dc:creator>GoldenDB Architecture Designer</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${createdAt}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${createdAt}</dcterms:modified></cp:coreProperties>` },
    { path: "docProps/app.xml", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>GoldenDB Architecture Designer</Application><HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>工作表</vt:lpstr></vt:variant><vt:variant><vt:i4>${sheets.length}</vt:i4></vt:variant></vt:vector></HeadingPairs><TitlesOfParts><vt:vector size="${sheets.length}" baseType="lpstr">${sheetTitles}</vt:vector></TitlesOfParts></Properties>` },
    { path: "xl/workbook.xml", content: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="14000"/></bookViews><sheets>${workbookSheets}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { path: "xl/_rels/workbook.xml.rels", content: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${workbookRels}<Relationship Id="rId${styleRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { path: "xl/styles.xml", content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="6"><font><sz val="10"/><name val="Microsoft YaHei"/><family val="2"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="10"/><name val="Microsoft YaHei"/></font><font><b/><color rgb="FF102A43"/><sz val="16"/><name val="Microsoft YaHei"/></font><font><b/><color rgb="FF102A43"/><sz val="10"/><name val="Microsoft YaHei"/></font><font><b/><color rgb="FFC62828"/><sz val="10"/><name val="Microsoft YaHei"/></font><font><b/><color rgb="FF167A45"/><sz val="10"/><name val="Microsoft YaHei"/></font></fonts><fills count="20"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCE6F1"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F4E78"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEAF2F8"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2F75B5"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9E1F2"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFD966"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF8497B0"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2A9D8F"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFC6E0B4"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDEBF7"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFCE4D6"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF4CCCC"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2F0D9"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFE699"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9EAF7"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9EAD3"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF7F8C8D"/></left><right style="thin"><color rgb="FF7F8C8D"/></right><top style="thin"><color rgb="FF7F8C8D"/></top><bottom style="thin"><color rgb="FF7F8C8D"/></bottom><diagonal/></border><border><left style="medium"><color rgb="FF1F4E78"/></left><right style="medium"><color rgb="FF1F4E78"/></right><top style="medium"><color rgb="FF1F4E78"/></top><bottom style="medium"><color rgb="FF1F4E78"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="21"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="2" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="1" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="3" fillId="6" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" textRotation="255" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="7" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" textRotation="255" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="8" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" textRotation="255" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="9" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" textRotation="255" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="10" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="11" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="12" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="13" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="4" fillId="14" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="5" fillId="15" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="16" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="17" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="18" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="19" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` },
    ...sheetEntries
  ]);
}

// A read-only delivery view: all shared tables and checks come from the current full result.
function getDeliveryActionRows(data, fullSheets, production = getProductionReport(data)) {
  const rows = [], seen = new Set();
  const add = (level, source, object, problem, action) => {
    const row = [level, source, object || "整体方案", problem || "待核对", action];
    const key = JSON.stringify(row);
    if (!seen.has(key)) { seen.add(key); rows.push(row); }
  };
  const redlines = new Set(getResourceReductionRedlines(data));
  redlines.forEach(text => add("阻断", "架构红线", "整体方案", text, "按缺口修正输入、规格或落位并重新计算；不得仅删去告警。"));
  GoldenDBPlanningResultView.pending(getPlacementActionItems(data)).forEach(r => add(r.status === "error" ? "阻断" : "待核对", "页面落位与容量", r.source, r.text, r.advice));
  const risk = fullSheets.find(sheet => sheet.name === "风险水位");
  if (!risk) throw new Error("完整风险表缺失，不能生成省略风险的精简版。");
  // The full risk sheet repeats the very same redlines. Keep independent checks even if their text matches.
  risk.rows.slice(2).filter(row => row[1] !== "通过" &&
    !(row[0] === "架构红线" && row[1] === "高风险" && row[2] === "整体方案" && redlines.has(row[3]))).forEach(row => add(row[1] === "高风险" ? "阻断" : "待核对", "风险水位 / " + row[0], row[2], row[3], "按本行缺项处理；详细计算和逐实例依据见完整审计Excel。"));
  production.issues.forEach(r => add(r.severity === "error" ? "阻断" : "待核对", "生产门禁 / " + r.code, r.path, r.message, "补齐当前设计、构建与场景匹配资料并独立核验，重新评审；填写通过不能代替实证。"));
  production.rows.filter(r => r.status !== "通过").forEach(r => add(r.status === "阻断" ? "阻断" : "待核对", "生产材料 / " + r.category, r.label || r.id, [r.status, r.detail || r.source].filter(Boolean).join("；"), "核对完整审计资料及当前冻结设计的适用性；待独立核验不表示已生产批准。"));
  return rows.sort((a,b) => (a[0] === "阻断" ? 0 : 1) - (b[0] === "阻断" ? 0 : 1));
}

function buildConciseExcelSheets(data, full = buildExcelSheets(data)) {
  const production = getProductionReport(data);
  const take = name => { const sheet = full.find(s => s.name === name); if (!sheet) throw new Error("缺少共享表：" + name); return sheet; };
  const actions = getDeliveryActionRows(data, full, production);
  const keys = new Set(["每核最低需求","交付状态", "产品与构建", "构建号速记原文", "生产设计门禁", "交付阶段", "组网专项", "组网范围", "设计模块", "环境类型", "部署载体", "部署方式", "数据库形态", "租户数量", "CN 总实例", "DN Group 总数", "DN 分片取偶", "DN 副本实例", "GTM 实例", "管理节点", "实际服务器", "组件组合", "资源预留比例", "红线结论", "规划用途"]);
  const rows = take("方案摘要").rows.slice(2).filter(row => keys.has(row[0]));
  rows.push(["文件范围", "精简规划 v1", "用于方案沟通与缺口定位；不是完整实施资料。完整审计Excel保留证据、故障、重建和实例适配。"],
    ["待办条目", actions.length, "问题与待办收录全部当前非通过项，未截断；相同问题在不同检查范围可能分别列出。"],
    ["主机身份口径", getPlannedHostBom(data).total ?? "未评估", "按规划主机编号去重，混布主机只计一次；未认证实物资产，空闲主机不自动视为备机。"],
    ["接管与恢复", "未完成独立生产验收", getDnRebuildSummary(data).text],
    ["生产适用性", production.canDeploy === true ? "按生产评审状态继续核验" : "未获生产批准", "精简不解除任一生产门禁；不得将草稿用于采购或生产实施。"],
    ["阅读顺序", "概览 → 组网与主机 → 租户 → 必要计算 → 待办", "各表来自当前同一次计算；详细证据使用同参数的完整审计Excel。"]);
  const deliveryTable = options => ({...buildExcelTableSheet(options), landscape:true, fitToPage:true});
  return [
    deliveryTable({name:"规划概览",title:`GoldenDB ${planExportDisposition(data,production).label} · 精简规划`,headers:["项目","结果","口径与边界"],dataRows:rows,widths:[24,28,84]}),
    ...full.filter(s=>s.name==="组网架构图"),take("组网规划"), take("规划主机清单"), take("服务器清单"), take("租户资源"),
    deliveryTable({name:"必要计算",title:`${planExportDisposition(data,production).label} · 与页面必要计算同源`,headers:["序号","公式及口径"],dataRows:(GoldenDBPlanningResultView.formula(data,getPlanServers(data).length)+'\n'+getProductionSummary(data)).split('\n').filter(Boolean).map((line,i)=>[i+1,line]),widths:[10,140]}),
    deliveryTable({name:"问题与待办",title:`${planExportDisposition(data,production).label} · 全部当前非通过项，优先处理阻断`,headers:["状态","检查来源","对象/字段","问题及依据","处理方向"],dataRows:actions.length?actions:[["待独立核验","生产验收","整体方案","当前未列出待办不表示生产已通过","完成目标构建、实际部署、故障与恢复的独立生产验收。"]],widths:[14,26,30,65,60],rowStyle(values,index,styles){styles[0]=values[0]==="阻断"?excelStyles.risk:excelStyles.note;return styles;}})
  ];
}

function buildFrozenDeliveryWorkbooks(data,frozen) {
  if(data!==getCurrentPlanForAction()||!frozen?.payload?.criteria)throw Error("当前方案已改变，不能给旧冻结生成 Excel。");
  const delivery=GoldenDBProjectDelivery;
  delivery.assertCurrentDesign(data,frozen);
  const header=kind=>delivery.workbookTables(frozen,kind).map(table=>{
    const sheet=buildExcelTableSheet(table);
    const heights=sheet.rowHeights;
    sheet.rows.slice(2).forEach((row,i)=>{
      const lines=Math.max(...row.map((v,j)=>Math.ceil([...String(v??'')].reduce((n,c)=>n+(c.charCodeAt(0)>255?2:1),0)/Math.max(1,sheet.widths[j]-3))));
      if(lines>1)heights[i+3]=Math.min(400,18*lines+8);
    });
    return sheet;
  });
  const full=buildExcelSheets(data),concise=buildConciseExcelSheets(data,full);
  const sheet=full.find(s=>s.name==='组件实例');
  const records=frozen.payload.components;
  if(!sheet||sheet.rows.length!==records.length+2||sheet.widths.length!==11)throw Error('完整表的组件实例数量或列不一致。');
  sheet.rows.forEach((row,i)=>{
    const c=records[i-2];
    if(c&&row[0]!==c.hostId)throw Error('组件宿主与冻结不一致，请重新计算。');
    row.push(i===0?'':i===1?'冻结实例 ID':c.id);
    sheet.styles[i].push(sheet.styles[i][7]);
    if(c)sheet.rowHeights[i+1]=Math.min(400,Math.max(sheet.rowHeights[i+1]||20,18*Math.ceil(c.id.length/26)+8));
  });
  sheet.widths.push(48);
  sheet.merges=['A1:L1'];
  sheet.autoFilter='A2:L'+sheet.rows.length;
  return {full:createExcelWorkbook([...header('full'),...full]),concise:createExcelWorkbook([...header('concise'),...concise])};
}

function clearPreparedExcel(link) {
  const url = link.getAttribute("href");
  link.hidden = true;
  link.removeAttribute("href");
  link.removeAttribute("download");
  preparedExcelPlans.delete(link);
  if (url) setTimeout(() => URL.revokeObjectURL(url), 15000);
}

function downloadConciseExcelPlan() { downloadExcelPlan("concise"); }

function downloadExcelPlan(view = "full") {
  const data = getCurrentPlanForAction();
  if (!data) return;
  const concise = view === "concise";
  const button = $(concise ? "downloadConciseExcelBtn" : "downloadExcelBtn");
  const link = $(concise ? "preparedConciseExcel" : "preparedFullExcel");
  button.removeAttribute("title");
  button.disabled = true;
  button.dataset.busy = "true";
  button.textContent = "正在生成 Excel...";
  clearPreparedExcel(link);
  try {
    const blob = createExcelWorkbook(concise ? buildConciseExcelSheets(data) : buildExcelSheets(data));
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    link.download = `${planExportDisposition(data).label}-GoldenDB-${concise ? "精简规划-" : ""}${data.mode}-${date}.xlsx`;
    link.href = URL.createObjectURL(blob);
    preparedExcelPlans.set(link, data);
    link.hidden = false;
    button.textContent = "Excel 已生成";
    // The browser controls download delivery. Keep a direct link for the current plan.
    if (navigator.userActivation?.isActive !== false) link.click();
  } catch (error) {
    clearPreparedExcel(link);
    console.error("Excel 生成失败", error);
    button.title = error?.message || "Excel 生成失败";
    button.textContent = "生成失败，请重试";
  } finally {
    const timer = setTimeout(() => {
      if (excelFeedbackTimers.get(button)?.timer !== timer) return;
      excelFeedbackTimers.delete(button);
      delete button.dataset.busy;
      syncPlanActionAvailability();
    }, 1400);
    excelFeedbackTimers.set(button, { plan: data, timer });
  }
}

async function downloadTopologyImage(targetId, buttonId, filePrefix) {
  const data = getCurrentPlanForAction();
  if (!data) return;
  const target = $(targetId);
  const button = $(buttonId);
  if (!target || !button) return;

  button.disabled = true;
  button.dataset.busy = "true";
  button.textContent = "正在生成 PNG...";
  try {
    const blob = await renderElementToPng(target);
    if (latestDesignData !== data) {
      button.textContent = "参数已改变，请重新下载";
      return;
    }
    const link = document.createElement("a");
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const mode = latestDesignData?.mode || ($("designModule").value === "reverse"
      ? $("reverseDeploymentMode").value
      : $("deploymentMode").value);
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = `${planExportDisposition(data).label}-${filePrefix}-${mode}-${date}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
    button.textContent = "PNG 已下载";
  } catch (error) {
    console.error("组网图片生成失败", error);
    window.__lastTopologyExportError = error?.stack || error?.message || String(error);
    button.title = error?.message || "组网图片生成失败";
    button.textContent = "生成失败，请重试";
  } finally {
    setTimeout(() => {
      delete button.dataset.busy;
      syncPlanActionAvailability();
          }, 1600);
  }
}

function topologyRasterSize(width, height) {
  // Clamp both dimensions and total pixel allocation, even for very tall plans.
  if (![width, height].every(n => Number.isFinite(n) && n > 0)) throw Error("组网图尺寸无效");
  const scale = Math.min(2, 16384 / width, 16384 / height, Math.sqrt(48000000 / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

async function renderElementToPng(target) {
  await document.fonts?.ready;
  const padding = 12;
  const siteCount = Math.max(1, latestDesignData?.azCount || 1);
  // Export all rack columns, independent of the on-screen scroll position.
  const largestSite = Math.max(0, ...Array.from(target.querySelectorAll(".ppt-site-column, .physical-site"),
    site => site.querySelectorAll(".deployment-host").length));
  const architecture=target.querySelector(".architecture-map table");
  const preferredWidth = architecture?Math.max(1060,Number(architecture.dataset.minWidth)+100):Math.max(1040, 40 + siteCount * (largestSite > 9 ? 960 : 660));
  const staging = document.createElement("div");
  staging.style.cssText = "position:fixed;left:-100000px;top:0;z-index:-1;pointer-events:none;background:#08110f;";
  const layoutClone = target.cloneNode(true);
  layoutClone.querySelector(".architecture-detail")?.remove();
  if (latestDesignData && (!getPlanRoleIdentityAudit(latestDesignData).complete
    || getPlanServers(latestDesignData).some(server=>getServerAuditStatus(server).blocksDeployment)
    || getTenantPlanningAudits(latestDesignData).some(a=>a.error)
    || getGtmExpansionAudit(latestDesignData).enabled
    || (latestDesignData.reverse && getResourceReductionRedlines(latestDesignData).length))) {
    const warning = document.createElement("div");
    warning.textContent = "实例身份、资源或部署红线未通过：本图仅供排查，不可作为可用部署方案。详见计算过程与风险校验。";
    warning.style.cssText = "color:#ffb4b4;background:#341c1c;border-left:4px solid #ff6262;padding:12px;margin-bottom:12px;font-size:16px;line-height:1.6;white-space:normal;overflow-wrap:anywhere;";
    layoutClone.prepend(warning);
  }
  if (latestDesignData) {
    const note = document.createElement("div");
    note.textContent = getDnRebuildSummary(latestDesignData).text;
    note.style.cssText = "color:#ead6a4;background:#24271c;padding:10px;margin-bottom:10px;font-size:14px;line-height:1.6;white-space:normal;overflow-wrap:anywhere;";
    layoutClone.prepend(note);
  }
  if (latestDesignData && getReserveHostSummary(latestDesignData).count) {
    const reserveNote = document.createElement("div");
    reserveNote.textContent = getReserveHostSummary(latestDesignData).text;
    reserveNote.style.cssText = "color:#ead6a4;background:#24271c;padding:10px;margin-bottom:10px;font-size:14px;line-height:1.6;white-space:normal;overflow-wrap:anywhere;";
    layoutClone.prepend(reserveNote);
  }
  if (latestDesignData && getTenantPlanningAudits(latestDesignData).some(a=>a.status!=="通过")) {
    const policyNote=document.createElement("div");
    policyNote.textContent=getTenantPlanningSummary(latestDesignData)+" "+getTenantPlanningAudits(latestDesignData).filter(a=>a.status!=="通过").map(a=>a.status+"："+a.text).join("；");
    policyNote.style.cssText="color:#ead6a4;background:#24271c;padding:10px;margin-bottom:10px;font-size:14px;line-height:1.6;white-space:normal;overflow-wrap:anywhere;";
    // The exported policy note includes every tenant, replacing the on-screen preview.
    layoutClone.querySelector("[data-sizing-warning]")?.remove();
    layoutClone.prepend(policyNote);
  }
  if (latestDesignData && new Set(latestDesignData.tenantPlans.map(t=>t.replicasPerShard)).size>1) {
    const dnTotalsNote=document.createElement("div");
    dnTotalsNote.textContent=formatDnInstanceSummary(latestDesignData)+"；这是规划实例数，实际落位另验，不等于物理服务器台数。";
    dnTotalsNote.style.cssText="color:#ead6a4;background:#24271c;padding:10px;margin-bottom:10px;font-size:14px;line-height:1.6;white-space:normal;overflow-wrap:anywhere;";
    layoutClone.prepend(dnTotalsNote);
  }
  if (latestDesignData?.reverse) {
    const scoreNote=document.createElement("div");
    scoreNote.textContent=getReverseScoreSummary(latestDesignData).text;
    scoreNote.style.cssText="color:#ead6a4;background:#24271c;padding:10px;margin-bottom:10px;font-size:14px;line-height:1.6;white-space:normal;overflow-wrap:anywhere;";
    layoutClone.prepend(scoreNote);
  }
  if (latestDesignData) {
    const expansionNote=document.createElement("div");
    expansionNote.textContent=getGtmExpansionLines(latestDesignData).join("；");
    expansionNote.style.cssText="color:#ead6a4;background:#24271c;padding:10px;margin-bottom:10px;font-size:14px;line-height:1.6;white-space:normal;overflow-wrap:anywhere;";
    layoutClone.prepend(expansionNote);
  }
  if (latestDesignData) {
    const gateNote=document.createElement("div");
    gateNote.textContent=planExportDisposition(latestDesignData).label+" · "+getProductionSummary(latestDesignData);
    gateNote.style.cssText="padding:12px;color:#ffe2a8;background:#382b18;border-left:4px solid #efb953;line-height:1.6;overflow-wrap:anywhere";
    layoutClone.prepend(gateNote);
  }
  layoutClone.style.width = `${preferredWidth}px`;
  layoutClone.style.minWidth = `${preferredWidth}px`;
  layoutClone.style.maxWidth = "none";
  layoutClone.style.height = "auto";
  layoutClone.style.maxHeight = "none";
  layoutClone.style.overflow = "visible";
  staging.appendChild(layoutClone);
  let contentWidth;
  let contentHeight;
  let clone;
  try {
    document.body.appendChild(staging);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    contentWidth = Math.ceil(Math.max(preferredWidth, layoutClone.scrollWidth));
    layoutClone.style.width = `${contentWidth}px`;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    contentHeight = Math.ceil(Math.max(layoutClone.scrollHeight, layoutClone.getBoundingClientRect().height));
    clone = layoutClone.cloneNode(true);
    inlineExportStyles(layoutClone, clone);
  } finally {
    staging.remove();
  }
  const width = contentWidth + padding * 2;
  const height = contentHeight + padding * 2;
  const raster = topologyRasterSize(width, height);

  clone.style.width = `${contentWidth}px`;
  clone.style.height = `${contentHeight}px`;
  clone.style.minWidth = `${contentWidth}px`;
  clone.style.maxWidth = "none";
  clone.style.overflow = "visible";
  clone.style.margin = "0";
  clone.style.animation = "none";
  clone.style.transition = "none";

  const serialized = new XMLSerializer().serializeToString(clone);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${raster.width}" height="${raster.height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><foreignObject x="${padding}" y="${padding}" width="${contentWidth}" height="${contentHeight}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${contentWidth}px;height:${contentHeight}px;background:#08110f;color:#eef6ea;overflow:visible">${serialized}</div></foreignObject></svg>`;
  const image = await loadExportImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const canvas = document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw Error("浏览器无法分配组网图画布，请关闭占用内存的页面后重试");
  context.fillStyle = "#08110f";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return await new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("浏览器未生成 PNG 数据")), "image/png", 1);
  });
}

function inlineExportStyles(source, clone) {
  const properties = [
    "align-content", "align-items", "align-self", "background", "background-color", "background-image",
    "background-position", "background-repeat", "background-size", "border", "border-color", "border-radius",
    "border-style", "border-width", "bottom", "box-shadow", "box-sizing", "color", "column-gap", "display",
    "flex", "flex-basis", "flex-direction", "flex-grow", "flex-shrink", "flex-wrap", "font-family", "font-size",
    "font-style", "font-weight", "gap", "grid-auto-columns", "grid-auto-flow", "grid-auto-rows", "grid-column",
    "grid-row", "grid-template-columns", "grid-template-rows", "height", "inset", "justify-content", "justify-items",
    "justify-self", "left", "letter-spacing", "line-height", "margin", "max-height", "max-width", "min-height",
    "min-width", "object-fit", "opacity", "overflow", "overflow-wrap", "padding", "position", "right", "row-gap",
    "table-layout", "border-collapse", "border-spacing", "text-align", "text-decoration", "text-overflow", "text-rendering", "text-transform", "top", "transform",
    "transform-origin", "vertical-align", "visibility", "white-space", "width", "word-break", "z-index"
  ];
  const sourceNodes = [source, ...source.querySelectorAll("*")];
  const cloneNodes = [clone, ...clone.querySelectorAll("*")];
  sourceNodes.forEach((node, index) => {
    const computed = getComputedStyle(node);
    properties.forEach((property) => {
      const value = computed.getPropertyValue(property);
      if (value) cloneNodes[index].style.setProperty(property, value);
    });
    cloneNodes[index].style.setProperty("animation", "none");
    cloneNodes[index].style.setProperty("transition", "none");
  });
}

function loadExportImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("浏览器无法渲染组网快照"));
    image.src = source;
  });
}

function getPresetDnLimit(prefix) {
  if (prefix === "reverse") return integerValue("reverseMaxDnPerServer", 1);
  const customDnEnabled = $("businessServerConfigMode").value === "customer" && $("customerDnEnabled").checked;
  return customDnEnabled ? integerValue("customerDnMaxInstances", 1) : 2;
}

function applyReductionPreset(prefix) {
  const preset = $(`${prefix}ReductionPreset`).value;
  if (preset === "custom") return;
  const maxDnPerServer = getPresetDnLimit(prefix);
  const layout = $(`${prefix}ComponentLayout`);
  const affinity = $(`${prefix}GtmAffinity`);
  const allowShard = $(`${prefix}AllowShardColocation`);
  const allowCnDn = $(`${prefix}AllowCnDnMixed`);
  const allowGtmManagement = $(`${prefix}AllowGtmManagementMixed`);
  const allowGtmGroupColocation = $(`${prefix}AllowGtmGroupColocation`);
  const allowAll = $(`${prefix}AllowAllMixed`);
  const tenantLimit = $(`${prefix}MaxTenantDnPerServer`);
  const cnTenantPlacement = $(`${prefix}CnTenantPlacement`);
  const dnTenantPlacement = $(`${prefix}DnTenantPlacement`);

  if (preset === "current") {
    layout.value = "auto";
    affinity.value = "auto";
    allowShard.checked = true;
    allowCnDn.checked = false;
    allowGtmManagement.checked = true;
    allowGtmGroupColocation.checked = true;
    allowAll.checked = false;
    tenantLimit.value = Math.min(2, maxDnPerServer);
    cnTenantPlacement.value = "auto";
    dnTenantPlacement.value = "auto";
  } else if (preset === "safe") {
    layout.value = "gtmMgrMixed";
    affinity.value = "management";
    allowShard.checked = true;
    allowCnDn.checked = false;
    allowGtmManagement.checked = true;
    allowGtmGroupColocation.checked = true;
    allowAll.checked = false;
    tenantLimit.value = Math.min(2, maxDnPerServer);
    cnTenantPlacement.value = "isolated";
    dnTenantPlacement.value = "isolated";
  } else if (preset === "balanced") {
    layout.value = "cnDnMixed";
    affinity.value = "management";
    allowShard.checked = true;
    allowCnDn.checked = true;
    allowGtmManagement.checked = true;
    allowGtmGroupColocation.checked = true;
    allowAll.checked = false;
    tenantLimit.value = maxDnPerServer;
    cnTenantPlacement.value = "shared";
    dnTenantPlacement.value = "shared";
  } else if (preset === "maximum") {
    layout.value = "allMixed";
    affinity.value = "auto";
    allowShard.checked = true;
    allowCnDn.checked = true;
    allowGtmManagement.checked = true;
    allowGtmGroupColocation.checked = true;
    allowAll.checked = true;
    tenantLimit.value = maxDnPerServer;
    cnTenantPlacement.value = "shared";
    dnTenantPlacement.value = "shared";
  }
  syncResourceReductionControls();
}

function markReductionPresetCustom(target) {
  const prefix = target.id.startsWith("reverse") ? "reverse" : "business";
  const reductionIds = new Set([
    `${prefix}ComponentLayout`,
    `${prefix}GtmAffinity`,
    `${prefix}AllowShardColocation`,
    `${prefix}AllowCnDnMixed`,
    `${prefix}AllowGtmManagementMixed`,
    `${prefix}AllowGtmGroupColocation`,
    `${prefix}AllowAllMixed`,
    `${prefix}MaxTenantDnPerServer`,
    `${prefix}CnTenantPlacement`,
    `${prefix}DnTenantPlacement`
  ]);
  if (reductionIds.has(target.id)) $(`${prefix}ReductionPreset`).value = "custom";
}

function resetForm() {
  businessDemandApplicationRevision=0;
  physicalCalibrationReviewed=false;
  $("physicalCalibrationInput").value="";
  tenantIsolationReviewed=false;
  $("tenantIsolationInput").value="";
  gtmWindowDrafts.clear();
  $("gtmWindowInput").value="";
  delete $("gtmWindowInput").dataset.group;
  resetBaselineContractAudit();
  window.GoldenDBExpansionEvidenceView?.clear();
  for(const module of ["business","reverse"]) gtmPlanningContexts[module]={intent:"new",baseline:null};
  businessTenantSpecs = cloneTenantSpecs(defaultBusinessTenants);
  reverseTenantSpecs = cloneTenantSpecs(defaultReverseTenants);
  Object.entries(defaults).forEach(([key, value]) => {
    const el = $(key);
    if (!el) return;
    if (el.type === "checkbox") {
      el.checked = value;
    } else {
      el.value = value;
    }
  });
  render();
}

function bindParameterEvents() {
  const inputPanel = document.querySelector(".input-panel");
  const handleParameterChange = (event) => {
    if(event.target.closest("#businessMappingPanel, #expansionEvidencePanel, #incrementalDeliveryPanel"))return;
    if(event.target.id==="baselineContractFile")return;
    if(event.target.id==="planningProduct"){
      const template=GoldenDBVersionCapabilities.PLANNING_PRODUCTS[event.target.value];
      if(template?.model){
        $("dbShape").value=template.mode==="centralized"?"centralized":"distributed";
      }
      render();return;
    }
    if(event.target.id==="planningPurpose") {gtmPlanningContexts[$("designModule").value].intent=event.target.value==="new"?"new":"expansion";render();return;}
    // A hidden field can emit its final change event after switching modules.
    const section = event.target.closest(".parameter-section");
    const activeSection = $("designModule").value === "reverse" ? "reverseParams" : "businessParams";
    if (section && section.id !== activeSection) return;
    // Text/number edits already update on input; a later blur must not rebuild a new field under the cursor.
    if (event.type === "change" && event.target.matches('input:not([type="checkbox"])')) return;
    if (event.target.matches("#businessReductionPreset, #reverseReductionPreset")) {
      applyReductionPreset(event.target.id.startsWith("reverse") ? "reverse" : "business");
      render();
      return;
    }
    if (event.target.matches(".tenant-input")) {
      const update = updateTenantSpec(event.target);
      if (!update) return;
      if (["type", "followReplicaRecommendation", "deploymentStrategy", "storageDemandMode", "dataTimeBasis", "businessDataBasis", "businessOnlineLoadBasis", "businessBatchLoadBasis", "workloadMode", "cnSizingMode", "dnSizingMode", "batchSizingMode", "batchRateMode", "batchInputBasis", "batchDualBasis", "cnFailurePolicy", "cnPreset", "batchPreset", "onlineCalibrationMode", "batchCalibrationMode", "onlineBenchmarkMode", "batchBenchmarkMode", "batchWindowCheck", "dnLoadMode", "onlineEvidenceState", "batchEvidenceState"].includes(update.key)) {
        render();
        return;
      }
      render({ tenantEditors: false });
      return;
    }
    if (event.target.matches("#maxShardTb, #dnReferenceCores, #dnReferenceMemoryGb, #dnReferenceTps, #growthFactor, #transactionGrowthFactor, #years, #forceEven, #forceEvenShards, #sqlPerTxn, #singleCoreTps, #cpuCores, #cpuLimit")) {
      render();
      return;
    }
    if (event.target.matches("input, select")) {
      markReductionPresetCustom(event.target);
      render();
    }
  };

  inputPanel.addEventListener("input", handleParameterChange);
  inputPanel.addEventListener("change", handleParameterChange);
  inputPanel.addEventListener("click", (event) => {
    const action = event.target.dataset.action;
    if (!action) return;
    const index = Number(event.target.dataset.index);
    if (action==="load-shard-candidate-template") {
      const data=latestDesignData, spec=businessTenantSpecs[index];
      const tenant=data?.reverse?null:data?.tenantPlans.find(item=>getTenantKey(item)===spec?.tenantId);
      const message=document.querySelector(`[data-shard-template-message="${index}"]`);
      if (!tenant) { message.textContent="请先修正正向方案参数，再载入当前模板。"; return; }
      const editor=document.querySelector(`[data-index="${index}"][data-key="shardCandidateInput"]`);
      editor.value=JSON.stringify(GoldenDBShardCandidateReview.template(getShardCandidateContext(data,tenant)),null,2);
      updateTenantSpec(editor);
      message.textContent="已载入当前绑定。空白项可按填写说明补齐，核对结果见节点落位区。";
      render({tenantEditors:false});
      return;
    }
    if(action==='download-dn-local-template') {
      try{const value=createDnLocalTemplate(index),url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='GoldenDB-DN本地负载模板.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
      catch(error){if(!(error instanceof PlanningInputError))throw error;invalidatePlanningResult([error.message],[{code:'local-template',message:error.message,fields:error.fieldTargets||[]}]);}return;
    }
    if (action === "remove-business-tenant" && businessTenantSpecs.length > 1) {
      businessTenantSpecs.splice(index, 1);
      normalizeTenantOrder(businessTenantSpecs);
      render();
    }
    if (action === "remove-reverse-tenant" && reverseTenantSpecs.length > 1) {
      reverseTenantSpecs.splice(index, 1);
      normalizeTenantOrder(reverseTenantSpecs);
      render();
    }
    if(action==="reset-business-capacity-projection"){
      const tenant=businessTenantSpecs[index];
      if(tenant){delete tenant.businessCapacityProjection;render();}
      return;
    }
    if (action === "adjust-business-cn" || action === "adjust-business-shards") {
      const tenant = businessTenantSpecs[index];
      if (!tenant) return;
      const key = action === "adjust-business-cn" ? "cnPerAz" : "minShards";
      const manualKey = action === "adjust-business-cn" ? "cnPerAzManual" : "minShardsManual";
      tenant[key] = Math.max(1, Math.floor(Number(tenant[key]) || 1) + Number(event.target.dataset.delta || 0));
      tenant[manualKey] = true;
      render();
    }
    if (action === "auto-business-cn" || action === "auto-business-shards") {
      const tenant = businessTenantSpecs[index];
      if (!tenant) return;
      if (action === "auto-business-cn") tenant.cnPerAzManual = false;
      if (action === "auto-business-shards") {if(tenant.dnLoadMode==='local')return;tenant.minShardsManual = false;}
      render();
    }
  });

  $("addBusinessTenantBtn").addEventListener("click", () => {
    businessTenantSpecs.push(createBusinessTenantSpec(businessTenantSpecs.length + 1));
    render();
  });

  $("addReverseTenantBtn").addEventListener("click", () => {
    reverseTenantSpecs.push(createReverseTenantSpec(reverseTenantSpecs.length + 1));
    render();
  });

  inputs.forEach((id) => {
    const el = $(id);
    if (!el) {
      console.warn(`参数控件缺失：${id}`);
    }
  });
}

function updateTenantSpec(input) {
  const mode = input.dataset.mode;
  const index = Number(input.dataset.index);
  const list = mode === "reverse" ? reverseTenantSpecs : businessTenantSpecs;
  const target = list[index];
  if (!target) return;
  const key = input.dataset.key;
  if(mode==="business"&&demandMode()&&["cnCores","cnMemoryGb","dnCores","dnMemoryGb"].includes(key)){
    target[key.slice(0,2)+"SizingMode"]="manual";
  }
  const numericKeys = new Set(["qps", "dataTb", "businessPlannedDataTb", "businessPlannedDataYears", "plannedDataTb", "currentDataTb", "dataGrowthFactor", "dataYears", "plannedDataYears", "minShards", "replicaCount", "cnPerAz", "shardCount", "cnCores", "cnMemoryGb", "dnCores", "dnMemoryGb"]);
  target[key] = input.type === "checkbox" ? input.checked : numericKeys.has(key) && input.value.trim() !== "" ? Number(input.value) : input.value;
  if (mode === "business" && key === "batchInputBasis") {
    const volume = ["work", "sqlWindow"].includes(target.batchRateMode);
    if (volume) target.batchVolumeMode = target.batchRateMode;
    else target.batchPeakMode = target.batchRateMode;
    target.batchRateMode = input.value === "volume" ? target.batchVolumeMode || "sqlWindow" : target.batchPeakMode || "qps";
  }
  if (mode === "business" && ["cnPreset", "batchPreset"].includes(key) && input.value !== "custom") {
    const cores = Number(input.value);
    if (instanceCoreTiers.includes(cores)) {
      const prefix = key === "cnPreset" ? "cn" : "batch";
      target[`${prefix}Cores`] = cores;
      target[`${prefix}MemoryGb`] = cores * cnMemoryPerCoreGb;
    }
  }
  if (mode === "business" && ["cnCores", "cnMemoryGb", "batchCores", "batchMemoryGb"].includes(key)) {
    const prefix = key.startsWith("cn") ? "cn" : "batch";
    const cores = Number(target[`${prefix}Cores`]);
    target[`${prefix}Preset`] = instanceCoreTiers.includes(cores) && Number(target[`${prefix}MemoryGb`]) === cores * 4 ? String(cores) : "custom";
    const preset = document.querySelector(`.tenant-input[data-mode="business"][data-index="${index}"][data-key="${prefix}Preset"]`);
    if (preset) preset.value = target[`${prefix}Preset`];
  }
  if(mode==='business'&&key==='dnLoadMode'&&target.dnLoadMode==='local')target.minShardsManual=true;
  if (mode === "business" && key === "minShards") {
    target.minShardsManual = true;
  }
  if (mode === "business" && key === "cnPerAz") {
    target.cnPerAzManual = true;
  }
  return { mode, index, key };
}

function syncBusinessTenantAutoValues(index = null) {
  if (getPlanningInputIssues("business").length) return;
  const enhanced = calculate({previewTenantPlans:true}).tenantPlans;
  const tenants = index === null
    ? businessTenantSpecs.map((tenant, tenantIndex) => ({ tenant, tenantIndex }))
    : [{ tenant: businessTenantSpecs[index], tenantIndex: index }];
  tenants.forEach(({ tenant, tenantIndex }) => {
    if (!tenant) return;
    if (!tenant.cnPerAzManual) {
      tenant.cnPerAz = enhanced[tenantIndex].cnPerAz;
      const cnField = document.querySelector(`.tenant-input[data-mode="business"][data-index="${tenantIndex}"][data-key="cnPerAz"]`);
      if (cnField && document.activeElement !== cnField) cnField.value = tenant.cnPerAz;
    }
    if (!tenant.minShardsManual) {
      tenant.minShards = enhanced[tenantIndex].shardCount;
      const shardField = document.querySelector(`.tenant-input[data-mode="business"][data-index="${tenantIndex}"][data-key="minShards"]`);
      if (shardField && document.activeElement !== shardField) shardField.value = tenant.minShards;
    }
  });
}

function syncBusinessTenantMinShards(index = null, options = {}) {
  const force = Boolean(options.force);
  const tenants = index === null
    ? businessTenantSpecs.map((tenant, tenantIndex) => ({ tenant, tenantIndex }))
    : [{ tenant: businessTenantSpecs[index], tenantIndex: index }];

  tenants.forEach(({ tenant, tenantIndex }) => {
    if (!tenant || tenant.dnLoadMode==='local' || (tenant.minShardsManual && !force)) return;
    tenant.minShards = calculateSuggestedMinShards(tenant);
    tenant.minShardsManual = false;
    const field = document.querySelector(`.tenant-input[data-mode="business"][data-index="${tenantIndex}"][data-key="minShards"]`);
    if (field && document.activeElement !== field) {
      field.value = tenant.minShards;
    }
  });
}

function calculateSuggestedMinShards(tenant) {
  if(demandMode())return Math.max(2,Number(tenant.minShards)||2);
  const dataTb = Math.max(0.1, Number(tenant.dataTb) || 0.1);
  const qps = Math.max(1, Number(tenant.qps) || 1);
  const growthPower = Math.pow(numberValue("growthFactor"), numberValue("years"));
  const maxShardTb = Math.max(0.1, numberValue("maxShardTb"));
  const safeShardTps = getDnCalibration().effectiveTps;
  const sqlPerTxn = Math.max(1, numberValue("sqlPerTxn"));
  const override=tenant.businessCapacityProjection==null?null:GoldenDBBusinessIntakeMapping.capacityProjection(tenant.businessCapacityProjection,0,1);
  const capacityTb=tenant.businessDataBasis==="planned"?Number(tenant.businessPlannedDataTb):
    override?(dataTb*(1+Number(tenant.dnIndexPercent||0)/100)+Number(tenant.dnTenantLogTb||0))*override.power:dataTb*growthPower;
  const byCapacity = GoldenDBShardCandidateReview.capacityLowerBound(capacityTb,maxShardTb);
  const transactionGrowthPower = Math.pow(numberValue("transactionGrowthFactor"), numberValue("years"));
  const byPerformance = Math.ceil((qps / sqlPerTxn) * transactionGrowthPower / safeShardTps);
  return maybeEven(Math.max(2, byCapacity, byPerformance), $("forceEvenShards").checked);
}

function calculateSuggestedCnPerAz(tenant) {
  if(demandMode())return 2;
  const qps = Math.max(1, Number(tenant.qps) || 1);
  const sqlPerTxn = Math.max(1, numberValue("sqlPerTxn"));
  const singleCoreTps = Math.max(1, numberValue("singleCoreTps"));
  const specs = getBusinessComponentSpecs({ serverConfigMode: $("businessServerConfigMode").value, cpuCores: numberValue("cpuCores"), serverProfile: $("businessServerProfile").value });
  const physicalCores = getCnFittingCores(specs.cn, numberValue("businessReserveRatio"), numberValue("cpuCores"));
  const cpuLimit = getCnWaterMultiplier();
  const transactionGrowthPower = Math.pow(numberValue("transactionGrowthFactor"), numberValue("years"));
  const raw = Math.ceil((qps / sqlPerTxn) * transactionGrowthPower / (singleCoreTps * physicalCores * cpuLimit));
  return maybeEven(Math.max(2, raw), $("forceEven").checked);
}

function syncDnCalibrationFields() {
  const qps = $("dnCalibrationUnit").value === "coreQps";
  for (const id of ["dnCoreQps", "dnCalibrationSqlPerTxn"]) {
    $(id).disabled = !qps;
    $(id).closest("label").hidden = !qps;
  }
  $("dnReferenceTps").disabled = qps;
  $("dnReferenceTps").closest("label").hidden = qps;
  const safe = $("dnCalibrationWaterMode").value === "safe";
  $("dnCalibrationCpuLimit").disabled = safe;
  $("dnCalibrationCpuLimit").closest("label").hidden = safe;
}

function getDnCalibration() {
  const unit = $("dnCalibrationUnit").value;
  const waterMode = $("dnCalibrationWaterMode").value;
  if (!["instanceTps", "coreQps"].includes(unit) || !["safe", "raw"].includes(waterMode)) {
    throw new PlanningInputError("DN 标定单位或水位口径无效");
  }
  const cores = workloadNumber($("dnReferenceCores").value, "DN 标定物理核", 1, true);
  const source = $("dnCalibrationSource").value.trim();
  const textError = xmlTextError(source, "DN 标定来源");
  if (textError) throw new PlanningInputError(textError);
  const water = waterMode === "safe" ? 1 : workloadNumber($("dnCalibrationCpuLimit").value, "DN 标定CPU水位", 0.01, false, 1);
  const rawTps = unit === "instanceTps"
    ? workloadNumber($("dnReferenceTps").value, "DN 整实例TPS", Number.MIN_VALUE)
    : workloadNumber($("dnCoreQps").value, "DN 单核QPS", Number.MIN_VALUE) * cores
      / workloadNumber($("dnCalibrationSqlPerTxn").value, "DN 标定每事务SQL数", 1);
  const effectiveTps = rawTps * water;
  if (!Number.isFinite(effectiveTps) || effectiveTps <= 0) throw new PlanningInputError("DN 标定换算超出有效范围");
  const requiresEvidence = unit === "coreQps" || rawTps !== 2000 || cores !== 16
    || Number($("dnReferenceMemoryGb").value) !== 64 || waterMode !== "safe";
  const formula = unit === "instanceTps" ? `整实例 ${rawTps} TPS`
    : `${$("dnCoreQps").value} QPS/核 × ${cores} 核 ÷ ${$("dnCalibrationSqlPerTxn").value} SQL/事务 = ${round(rawTps)} TPS`;
  return {unit, waterMode, water, source, rawTps, effectiveTps, requiresEvidence,
    description:`DN 标定：${formula}；${waterMode === "safe" ? "输入声明已含水位，不再折减" : `再乘CPU水位 ${water}`}，有效整实例 ${round(effectiveTps)} TPS。来源：${source || (requiresEvidence ? "未提供，待验证" : "金融应用指南表9参考示例，非客户实测")}。QPS换算仅适用于匹配事务/SQL模型；按核折算是工程初算，不是单核实测或产品上限。`};
}

function syncDnPlanningOutputs({ dnSingleCoreTps, safeShardTps }) {
  const singleCoreField = $("dnSingleCoreTps");
  const planningLimitField = $("safeShardTps");
  if (singleCoreField) singleCoreField.value = Number(dnSingleCoreTps.toFixed(2));
  if (planningLimitField) planningLimitField.value = Number(safeShardTps.toFixed(2));
}

function createBusinessTenantSpec(index) {
  const tenant = {
    tenantId: createTenantIdentity(),
    name: `租户${index}`,
    type: $("dbShape").value === "centralized" ? "centralized" : "distributed",
    deploymentStrategy: index === 1 ? "shared" : "dedicated",
    qps: 50000,
    dataTb: 1,
    cnPerAz: 2,
    cnPerAzManual: false,
    minShards: 2,
    minShardsManual: false,
    replicaCount: getReplicaCount($("deploymentMode").value, $("dbShape").value, $("environmentType").value)
  };
  return {
    ...tenant
  };
}

function createReverseTenantSpec(index) {
  const type = getPlanningProduct().mode === "centralized" ? "centralized" : "distributed";
  return {
    tenantId: createTenantIdentity(),
    name: `租户${index}`,
    type,
    deploymentStrategy: index === 1 ? "shared" : "dedicated",
    cnPerAz: $("environmentType").value === "poc" ? 1 : 2,
    shardCount: 2,
    replicaCount: getReplicaCount($("reverseDeploymentMode").value, type, $("environmentType").value),
    cnCores: 8,
    cnMemoryGb: 16,
    dnCores: 16,
    dnMemoryGb: 64
  };
}

function normalizeTenantOrder(specs) {
  specs.forEach((tenant, index) => {
    tenant.deploymentStrategy = getTenantDeploymentStrategy(tenant, index);
    if (!String(tenant.name || "").trim()) {
      tenant.name = `租户${index + 1}`;
    }
  });
}

$("copyBtn").addEventListener("click", copySummary);
$("resetBtn").addEventListener("click", resetForm);
$("baselineContractFile").addEventListener("change",event=>checkBaselineContractFile(event.target.files[0]));
$("runIncrementalPlacementBtn").addEventListener("click",runIncrementalPlacement);
$("downloadIncrementalPlacementBtn").addEventListener("click",downloadIncrementalPlacement);
$("downloadBaselineReportBtn").addEventListener("click",downloadBaselineContractReport);
$("captureGtmBaselineBtn").addEventListener("click",captureGtmComparisonBaseline);
$("clearGtmBaselineBtn").addEventListener("click",()=>{gtmPlanningContexts[$("designModule").value].baseline=null;render();});
$("exportGtmComparisonBtn").addEventListener("click",exportGtmComparisonRecord);
$("exportClusterPackage").addEventListener("click",downloadClusterPlanningPackage);
$("downloadConciseExcelBtn").addEventListener("click", downloadConciseExcelPlan);
$("downloadExcelBtn").addEventListener("click", () => downloadExcelPlan());
for (const id of ["preparedConciseExcel", "preparedFullExcel"]) {
  const link = $(id);
  link.addEventListener("click", event => {
    const prepared = preparedExcelPlans.get(link);
    if (!prepared || getCurrentPlanForAction() !== prepared) {
      event.preventDefault();
      clearPreparedExcel(link);
    }
  });
}
$("downloadTopologyBtn").addEventListener("click", () => downloadTopologyImage("topology", "downloadTopologyBtn", "goldendb-network-plan"));
$("downloadServerTopologyBtn").addEventListener("click", () => downloadTopologyImage("serverTopology", "downloadServerTopologyBtn", "goldendb-server-plan"));

function initializePocControls() {
  for (const prefix of ["business", "reverse"]) {
    const status = $(`${prefix}DnDensityStatus`);
    status.insertAdjacentHTML("beforebegin", `<div id="${prefix}PocDensitySettings" class="hidden">
      <h3>POC 实例密度</h3>
      <label class="toggle"><input id="${prefix}DensityEnabled" type="checkbox" checked><span>启用实例数量上限（不替代资源水位）</span></label>
      <div class="grid-two">
        <label class="field"><span>单机 CN 总上限（所有租户，0 跟随机型）</span><input id="${prefix}PocCnLimit" type="number" min="0" max="2000" step="1" value="0"></label>
        <label class="field"><span>单机 DN 总上限（所有租户，0 跟随机型）</span><input id="${prefix}PocDnLimit" type="number" min="0" max="2000" step="1" value="0"></label>
        <label class="field"><span>单机同租户 CN 上限（0 跟随总上限）</span><input id="${prefix}PocTenantCnLimit" type="number" min="0" max="2000" step="1" value="0"></label>
      </div></div>`);
    for (const suffix of ["DensityEnabled", "PocCnLimit", "PocDnLimit", "PocTenantCnLimit"]) {
      const id = `${prefix}${suffix}`;
      inputs.push(id);
      defaults[id] = suffix === "DensityEnabled" ? true : 0;
    }
  }
  $("businessServerConfigMode").closest("label").insertAdjacentHTML("afterend", `<label class="field"><span>宿主机型来源</span><select id="businessHostModelSource">
    <option value="component">各组件分别选型</option>
    ${componentServerDefinitions.map(d => `<option value="${d.key}">统一采用 ${d.label} 机型</option>`).join("")}
    </select></label>`);
  inputs.push("businessHostModelSource");
  defaults.businessHostModelSource = "component";
}

renderComponentMachineEditor();
initializePocControls();
initializeStorageControls();
initializeReverseStorageControls();
bindParameterEvents();
bindPhysicalCalibrationEvents();
bindTenantIsolationEvents();
bindGtmWindowEvents();
render();


// V2 G0/R1: action-oriented feedback over the existing calculation source.
function tenantFieldTarget(spec,key,mode){
 if(!mode){const active=$('designModule').value,list=active==='reverse'?reverseTenantSpecs:businessTenantSpecs;mode=list.some(t=>t.tenantId===spec.tenantId)?active:businessTenantSpecs.some(t=>t.tenantId===spec.tenantId)?'business':'reverse';}
 return {mode,tenantId:spec.tenantId,key};
}
function withInputTargets(targets,fn){try{return fn();}catch(error){if(error instanceof PlanningInputError&&!error.fieldTargets.length)error.fieldTargets=targets;throw error;}}
function workloadField(spec,key,...args){
 const targetKey=key==='batchWindow'&&spec.batchRateMode==='sqlWindow'?'batchSqlWindow':key;
 return withInputTargets([tenantFieldTarget(spec,targetKey)],()=>workloadNumber(spec[key],...args));
}
function resolvePlanningField(target){
 if(!target)return null;
 if(target.id){const e=$(target.id);return e&&!e.disabled&&(!e.closest('.parameter-section')||e.closest('.parameter-section').id===($('designModule').value==='reverse'?'reverseParams':'businessParams'))?e:null;}
 if(target.mode!==$('designModule').value)return null;
 const list=target.mode==='reverse'?reverseTenantSpecs:businessTenantSpecs,matches=list.map((t,i)=>({t,i})).filter(v=>v.t.tenantId===target.tenantId);if(matches.length!==1)return null;
 return [...document.querySelectorAll('.tenant-input')].find(e=>e.dataset.mode===target.mode&&Number(e.dataset.index)===matches[0].i&&e.dataset.key===target.key&&!e.disabled&&!e.closest('.hidden,[hidden]'))||null;
}
function revealPlanningField(field){
 globalThis.GoldenDBProfessionalView?.reveal(field);
 GoldenDBTenantInputView.reveal(field);
 for(let e=field.parentElement;e;e=e.parentElement)if(e.tagName==='DETAILS')e.open=true;
 field.scrollIntoView({block:'center',behavior:'smooth'});field.focus();
}
function clearInputFeedback(){
 document.querySelectorAll('[data-planning-feedback]').forEach(e=>e.remove());
 document.querySelectorAll('[data-planning-invalid]').forEach(e=>{e.removeAttribute('aria-invalid');e.removeAttribute('aria-errormessage');e.removeAttribute('data-planning-invalid');});
}
function showInputFeedback(messages,details=[]){
 const located=[];
 for(const issue of details){
  const fields=[...new Set((issue.fields||[]).map(resolvePlanningField).filter(Boolean))];
  for(const field of fields){
   field.setAttribute('aria-invalid','true');field.setAttribute('data-planning-invalid','true');
   const help=document.createElement('small');help.dataset.planningFeedback='true';help.className='planning-field-error';showInputFeedback.sequence=(showInputFeedback.sequence||0)+1;help.id='planning-error-'+showInputFeedback.sequence;
   help.textContent=issue.message;field.closest('label')?.append(help);field.setAttribute('aria-errormessage',[field.getAttribute('aria-errormessage'),help.id].filter(Boolean).join(' '));located.push({field,message:issue.message});
  }
 }
 for(const item of located){const button=document.createElement('button');button.type='button';button.className='ghost-btn';button.dataset.planningFeedback='true';button.textContent=located.length===1?'定位需修改的输入':'定位：'+item.message;button.onclick=()=>revealPlanningField(item.field);$('planningInputStatus').append(button);}
 if(messages.length>1){
   const shown=new Set(located.map(x=>x.message));
   for(const message of messages)if(!shown.has(message)){
     const detail=document.createElement("div");detail.textContent=message;$("planningInputStatus").append(detail);
   }
 }
 if(!located.length){const note=document.createElement('small');note.dataset.planningFeedback='true';note.textContent='本项涉及多个设置或整体约束，请按错误说明核对；不会猜测并标错其他输入。';$('planningInputStatus').append(note);}
 const panel=$('calculationFeedback');if(panel)panel.hidden=true;
}
function decoratePlanningFields(){
 for(const field of document.querySelectorAll('.input-panel input,.input-panel select,.input-panel textarea')){
  if(field.type==='file'||field.type==='checkbox'||field.readOnly||field.closest('#incrementalDeliveryPanel'))continue;
  const label=field.closest('label');if(!label||label.querySelector('[data-planning-guide]'))continue;
  const key=field.dataset.key||field.id;if(!key)continue;
  const title=label.querySelector('span')?.textContent||key,guide=GoldenDBFieldGuide.guide(key,title,{type:field.type,min:field.min,max:field.max,step:field.step});
  const box=document.createElement('details');box.dataset.planningGuide=guide.specific?'specific':'general';box.className='planning-field-guide';const summary=document.createElement('summary');summary.textContent='填写说明';box.append(summary);
  for(const [heading,value]of[['含义',guide.meaning],['单位',guide.unit],['收集/计算',guide.collect],['示例/边界',guide.example]]){const line=document.createElement('p');line.textContent=heading+'：'+value;box.append(line);}label.append(box);
 }
}

function getInstanceFitGroups(data){
 const groups=new Map();
 for(const row of getInstanceFitAssessments(data)){
  const key=JSON.stringify([row.component,row.azIndex,row.pool,row.demand,row.status]);
  if(!groups.has(key))groups.set(key,{...row,roles:[]});groups.get(key).roles.push(row.role);
 }
 return [...groups.values()];
}
function formatFitValue(value){return typeof value==='number'&&Number.isFinite(value)?Number(value.toPrecision(8)).toString():'未知';}
function describeFitCandidate(candidate){
 if(candidate.status==='unknown'&&!candidate.usable)return `${candidate.hostId}：未评估（${candidate.reason}）`;
 const u=candidate.usable,d=candidate.deficits;
 return `${candidate.hostId}：可用 ${formatFitValue(u.cpu)}核 / ${formatFitValue(u.memory)}GB / ${formatFitValue(u.disk)}TB；缺口 ${formatFitValue(d.cpu)}核 / ${formatFitValue(d.memory)}GB / ${formatFitValue(d.disk)}TB${candidate.reason?'；'+candidate.reason:''}`;
}
function renderCalculationFeedback(data){
 let panel=$('calculationFeedback');if(!panel){panel=document.createElement('section');panel.id='calculationFeedback';panel.className='calculation-feedback';$('planningInputStatus').after(panel);}panel.hidden=false;
 const groups=getInstanceFitGroups(data).filter(x=>x.status!=='fits'),blocked=groups.filter(x=>x.status==='blocked'),azNames=getAzNames(data.mode,data.azCount);
 const rows=groups.map(x=>`<li><b>${x.roles.length}个${escapeAttr(x.component.toUpperCase())} / ${escapeAttr(azNames[x.azIndex])}：${x.status==='blocked'?'单实例无法适配':'单实例适配未评估'}</b><p>资源池 ${escapeAttr(x.pool)}；实例需要 ${formatFitValue(x.demand.cpu)}核 / ${formatFitValue(x.demand.memory)}GB / ${x.demand.unknown||x.demand.diskUnknown?'待确认':formatFitValue(x.demand.disk)}TB。</p>${x.candidates.length?`<details><summary>查看${x.candidates.length}台候选主机预算及缺口</summary><ul>${x.candidates.map(c=>`<li>${escapeAttr(describeFitCandidate(c))}</li>`).join('')}</ul></details>`:'<p>尚无同中心、同资源池的候选主机，请补充库存或调整可选资源池。</p>'}<details><summary>查看受影响实例</summary>${x.roles.map(v=>escapeAttr(displayRole(v,data.tenantPlans))).join('、')}</details></li>`);
 const specs=data.tenantPlans.flatMap(t=>(t.cnWorkloads||[]).filter(w=>w.cores&&w.memoryGb).map(w=>`${displayTenantKey(getTenantKey(t),data.tenantPlans)} ${w.label} ${w.cores}C/${w.memoryGb}GB`));
 panel.innerHTML=`<strong>${blocked.length?'规格已采用，但存在落位缺口':groups.length?'实例适配资料待补齐':'计算与规格状态'}</strong><p>${escapeAttr(specs.join('；')||'当前按所选实例规格规划')}。</p>${blocked.length?'<p>建议调整主机规格或实例规格；增加同规格主机不能解决单实例超限。逐台缺口不能跨主机抵消。</p>':''}${rows.length?'<ul>'+rows.join('')+'</ul>':''}<details><summary>查看计算适用条件</summary><p>以上是空主机扣除预留后的必要预算检查，不是当前剩余容量或可落位证明。内存与CPU按服务器预留比例；净磁盘沿用RAID/日志/工作区/独立水位预算，不重复扣同一预留。CN/DN吞吐及自动规格仍为初算，匹配版本、业务压测和故障恢复完成前结果为规划初稿。</p></details>`;
}
function buildInstanceFitSheet(data){
 const rows=[],groups=getInstanceFitGroups(data).filter(x=>x.status!=='fits'),azNames=getAzNames(data.mode,data.azCount);
 for(const x of groups){
  const scope=`${azNames[x.azIndex]} / ${x.pool} / ${x.component.toUpperCase()} × ${x.roles.length}`;
  for(const c of x.candidates.length?x.candidates:[{hostId:'无候选主机',status:'unknown',reason:'补充同中心同资源池主机'}]){
   rows.push([scope,x.status==='blocked'?'无法适配':'未评估',c.hostId,x.demand.unknown?'未知':`${formatFitValue(x.demand.cpu)}核/${formatFitValue(x.demand.memory)}GB/${x.demand.diskUnknown?'未知':formatFitValue(x.demand.disk)}TB`,c.usable?`${formatFitValue(c.usable.cpu)}核/${formatFitValue(c.usable.memory)}GB/${formatFitValue(c.usable.disk)}TB`:'未知',c.deficits?`${formatFitValue(c.deficits.cpu)}核/${formatFitValue(c.deficits.memory)}GB/${formatFitValue(c.deficits.disk)}TB`:'未知',x.status==='blocked'?'调整主机或实例规格；同规格加机无法解决单实例超限':c.reason||'补充候选主机规格','空主机必要预算，不代表当前剩余容量/落位/性能']);
  }
 }
 if(!rows.length)rows.push(['当前实例','必要条件满足','至少一台候选主机','—','—','—','仍需落位、反亲和、故障和性能检查','不构成生产批准']);
 return {...buildExcelTableSheet({name:'实例主机适配',title:'实例主机预算与缺口（逐台核对，不跨主机拼资源）',headers:['中心/池/组件','实例适配状态','候选主机','实例需求','空主机可用预算','逐维缺口','修改建议','结论边界'],dataRows:rows,widths:[32,16,20,30,30,30,48,48]}),landscape:true};
}

function renderRiskItems(risks){
 const passed=risks.filter(([cls])=>cls==='risk-ok'),active=risks.filter(([cls])=>cls!=='risk-ok');
 const fragment=active.map(([cls,text])=>`<li class="${escapeAttr(cls)}">${escapeAttr(text)}</li>`).join('');
 $('riskList').innerHTML=fragment+(passed.length?`<li class="risk-ok"><details data-normal-risks><summary>${passed.length}项正常说明（展开查看）</summary>${passed.map(([,text])=>`<p>${escapeAttr(text)}</p>`).join('')}</details></li>`:'');
}

// Read-only global disclosures: summaries expose active counts and cohosting choices.
function syncGlobalPlanningOptions(){
 const all=new URLSearchParams(location.search).get('inputs')==='all';
 document.querySelectorAll('[data-global-options]').forEach(d=>{
  if(all)d.open=true;
  const reverse=Boolean(d.closest('#reverseParams')),prefix=reverse?'reverse':'business';
  if(d.dataset.globalOptions==='control'){
   const mgr=$(prefix+'ManagementNodes').value,gtm=$(prefix+'GtmReplicasPerGroup').value;
   d.querySelector('summary').textContent=`管理 ${mgr} 节点；每GTM组 ${gtm==='0'?'跟随工具参考值':gtm+'副本'}（展开核对）`;
  }else{
   const text=id=>$(id).selectedOptions[0].textContent;
   const mixes=[['businessAllowCnDnMixed','CN+DN'],['businessAllowGtmManagementMixed','GTM+管理'],['businessAllowAllMixed','全混布']].filter(([id])=>$(id).checked).map(([,label])=>label).join(' / ')||'组件分层';
   d.querySelector('summary').textContent=`隔离与混布：CN ${text('businessCnTenantPlacement')}；DN ${text('businessDnTenantPlacement')}；${mixes}（展开核对）`;
  }
 });
}

function getPlacementActionItems(data){
 const items=[],add=(source,status,text,advice)=>items.push({source,status,text,advice});
 const identity=getPlanRoleIdentityAudit(data);
 identity.issues.forEach(text=>add('实例身份','error',text,'核对唯一实例、宿主机、目标中心与资源池，补齐缺失并消除重复后重算。'));
 if(identity.complete||!identity.issues.length)add('实例身份',identity.complete?'pass':'error',getPlanRoleIdentitySummary(data).text,'先修正实例身份与落位，数量相等不能代替身份完整。');
 getDnPlacementIssues(data).forEach(text=>add('DN落位','error',text,'补齐目标中心与独立副本主机，复核同组反亲和及资源预算。'));
 const label=r=>[r.tenant?displayTenantKey(r.tenant,data.tenantPlans):'',r.az,r.host,r.component,r.key?(r.key==='batch'?'跑批':r.key==='online'?'在线':r.key):''].filter(Boolean).join(' / ');
 getActualCnCapacityAudits(data).forEach(r=>add(label(r)+' CN容量',r.error?'error':r.withinCapacity&&r.oneHostWithinCapacity?'pass':'unknown',r.text,'核对实际有效CN数、实例规格、每中心完整目标和单机故障余量；用同条件压测复核能力。'));
 getActualBatchWindowAudits(data).forEach(r=>add(label(r)+' 跑批窗口',r.error?'error':r.withinWindow&&r.oneHostWithinWindow?'pass':'unknown',r.text,'核对工作量、净窗口、重试、不可用CN及实际单机损失；复核端到端跑批测试。'));
 getTenantPlanningAudits(data).forEach(r=>add(label(r)+' '+r.kind,r.error?'error':r.status==='通过'?'pass':'unknown',r.text,r.action??'按当前产品版本与故障域核验副本和单分片边界；超限时调整规格、容量或架构。'));
 getDnFailureCoverage(data).filter(r=>r.error).forEach(r=>add(label(r)+' '+r.scenario,'error',r.text,'补齐该失效场景的有效副本；存活副本仍需另验仲裁、复制追平和提升为主。'));
 const rebuild=getDnRebuildSummary(data);
 rebuild.rows.filter(r=>r.placementError).forEach(r=>add((r.host||'未指定主机')+' 重建目标','error',r.text,'增加幸存同中心/资源池可用主机或调整配额，满足反亲和和联合CPU、内存、磁盘预算。'));
 add('DN恢复验证','unknown',rebuild.text,'确认恢复策略和幸存源可读性，演练整机失效后的补副本、业务接管及RPO/RTO。');
 getDnTakeoverCapacity(data).forEach(r=>add(label(r)+' DN接管',r.error?'error':'unknown',r.text,r.error?'补足最热Group单副本的容量、性能和有效副本；不能累加从副本TPS。':'以热点/混合SQL、IO、复制和故障切换实测核验；容量算式满足仍不代表接管已验证。'));
 getDnHostPressure(data).forEach(r=>add(label(r)+' DN宿主机压力',r.error?'error':r.evaluated?'pass':'unknown',r.text,'核对本机所有组件、热点及同时接管需求，用匹配条件压测验证共享宿主机。'));
 getPerformanceEvidence(data).forEach(r=>add(r.component+' 性能证据',r.verified?'pass':'unknown',r.text,'补齐匹配版本、硬件、SQL/事务、并发、数据量、延迟与故障状态的实测记录。'));
 const reserve=getReserveHostSummary(data);
 if(reserve.count&&(reserve.counts['预留待配置']||reserve.counts['预留未评估']))add('预留主机','unknown',reserve.text,'补齐主机规格和资源审计，核验目标机房/资源池、反亲和与联合预算，再评估能否重建。');
 return items;
}

function getJointCandidateReviews(data){
 const context=getProductionContext(data),material=GoldenDBProductionView.material(context);
 const report=getProductionReport(data);
 let matches=false;
 try{matches=material?.design?.entry===(data.reverse?'reverse':'business')&&GoldenDBProductionContract.canonical(material?.design?.snapshot)===GoldenDBProductionContract.canonical(context.snapshot);}catch{}
 return getLayoutFeasibilityAudits(data).map(row=>{
  const base=row.joint||{structureStatus:['生产策略不允许','机型不兼容'].includes(row.status)?'阻断':'未评估',logicalHostCount:null,issues:['生产策略不允许','机型不兼容'].includes(row.status)?[row.reason]:[],unknown:row.joint?[]:[row.reason],primaryStatus:'未评估',primaryDetails:[]};
  return {layout:row.layout,label:row.label,selected:row.selected,testedServers:row.testedServers??null,estimatedServers:row.estimatedServers,...GoldenDBCurrentCandidateReview.combine(base,{selected:row.selected,bindingMatches:row.selected&&matches,hostIds:getPlanServers(data).map(h=>h.id),material:row.selected?material:null,report:row.selected?report:null})};
 });
}
function renderJointCandidateReviews(data){
 const rows=getJointCandidateReviews(data),current=rows.find(r=>r.selected);
 return `<details class="candidate-review"><summary>现有组合只读核对：当前${escapeAttr(current?.structureStatus||'未评估')}；生产准入${escapeAttr(current?.productionStatus||'未评估')}</summary><p>固定各组合已有规格、数量与落位，不重选规格或实施迁移；备选组合须重新绑定版本/库存/能力材料。</p><div class="candidate-scroll"><table><thead><tr><th>组合</th><th>结构</th><th>主分布计数</th><th>材料适用性</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${escapeAttr(r.label+(r.selected?'（当前）':''))}</td><td>${escapeAttr(r.structureStatus)}</td><td>${escapeAttr(r.primaryStatus)}</td><td>${escapeAttr('实物：'+r.physicalStatus+'；版本/能力：'+r.capacityStatus)}</td></tr>`).join('')}</tbody></table></div>${rows.map(r=>`<details><summary>${escapeAttr(r.label)}：问题与边界</summary><p>${escapeAttr(r.detail)}</p>${(r.primaryDetails||[]).map(s=>`<p>${escapeAttr(s)}</p>`).join('')}</details>`).join('')}</details>`;
}

function getMeasuredCnCandidates(data){
 const context=getProductionContext(data),r=GoldenDBCnMeasuredCandidates.evaluate(context,GoldenDBProductionView.material(context),getProductionReport(data)),zones=getAzNames(data.mode,data.azCount);
 const structural=GoldenDBCurrentCandidateAdapter.structural(data);
 for(const row of r.rows){row.structureStatus=structural.structureStatus;if(row.structureStatus!=='结构算式满足'){row.matched=false;row.safeRate=null;row.unit=null;row.window=null;row.measurementCoverageStatus='未评估';row.status='结构条件不足/未评估';row.detail='当前保留配置的结构核对：'+row.structureStatus+'；'+[...structural.issues,...structural.unknown].join('；')+'。'+row.detail;}const pool=context.cnPools.find(p=>p.id===row.poolId),tenant=data.tenantPlans.find(t=>getTenantKey(t)===pool?.tenantId);row.poolLabel=pool?[tenant?.name||pool.tenantId,pool.workloadKey==='batch'?'跑批CN':'联机CN',zones[Number(pool.az)]||'中心待核'].join(' / '):row.poolId;}
 if(structural.structureStatus!=='结构算式满足')r.coverageRuns=[];
 return r;
}
function measuredCnCandidateRows(data){const r=getMeasuredCnCandidates(data);return r.rows.length?r.rows.map(x=>[x.poolLabel,x.pointId+' / '+x.profileId,x.activeCount,x.specText,x.status,x.safeRate??'未评估',x.unit??'未评估',x.window?x.window.processingSeconds+' / '+x.window.availableSeconds:'不适用',x.structureStatus+' / '+x.measurementCoverageStatus,x.detail]):[['当前设计',r.status,'','','','未评估','','','未评估',r.issues.join('；')]];}
function measuredCnEnvironmentRows(data){const r=getMeasuredCnCandidates(data);return r.environmentRuns.length?r.environmentRuns.map(x=>[x.run?.id+' / '+x.run?.start+'—'+x.run?.end,x.status,x.keptCount??'未评估',x.activeCnCount??'未评估',x.idleCnCount??'未评估',Array.isArray(x.lostHostIds)?x.lostHostIds.join(',')||'无':'未评估',x.backgroundCount??'未评估',r.coverageRuns.some(c=>c.runKey===x.runKey)?'声明覆盖，未认证':'未评估',x.detail]):[['待补充','未评估','','','','','','未评估',r.issues.join('；')]];}
function renderMeasuredCnCandidates(data){const r=getMeasuredCnCandidates(data);return `<details class="measured-cn"><summary>实测CN活动池候选：${r.rows.filter(x=>x.matched).length}项本池条件满足；整案未评估</summary><p>仅列已测数量与原实例规格，其他环境保持不变；不能据此减少总CN/物理机，不插值、不外推、不应用方案。</p><p>同次必需CN池声明覆盖：正常 ${r.coverageRuns.filter(x=>x.scenario==='normal').length} 轮，主机故障 ${r.coverageRuns.filter(x=>x.scenario==='host-loss').length} 轮；中心接管、完整故障容量及RPO/RTO未评估。</p>${r.issues.map(x=>`<p>${escapeAttr(x)}</p>`).join('')}${r.rows.map(x=>`<details><summary>${escapeAttr(x.poolLabel+' / '+x.pointId+'：'+x.activeCount+' CN，'+x.status)}</summary><p>${escapeAttr(x.specText)}</p><p>${escapeAttr(x.safeRate==null?'安全能力未评估':'声明安全速率 '+x.safeRate+' '+x.unit+'（未认证）')}</p><p>${escapeAttr(x.window?'处理 '+x.window.processingSeconds+' 秒 / 可用 '+x.window.availableSeconds+' 秒；':'')}${escapeAttr(x.environmentStatus+'；'+x.structureStatus+'；'+x.measurementCoverageStatus+'。')}${escapeAttr(x.detail)}</p></details>`).join('')}${r.excluded?.length?`<details><summary>${r.excluded.length}个数量点未列为候选</summary>${r.excluded.map(x=>`<p>${escapeAttr(x.pointId+'：'+x.reason)}</p>`).join('')}</details>`:''}</details>`;}

function getFailoverReview(data){
 const report=getProductionReport(data),r=report.cnFailoverReport?JSON.parse(JSON.stringify(report.cnFailoverReport)):{status:report.status==='阻断'?'阻断':'未评估',rows:[],cases:[],issues:[{message:report.status==='阻断'?'上层材料或当前设计已阻断，先修正后再评估故障路由':'请先导入测量点/环境，再补充故障负载转移模板；不默认均分或接管路径'}],canDeploy:false,canRecover:false};
 if (!report.cnFailoverReport) r.deviceIssues=(report.issues||[]).filter(x=>/^(net-observation-|storage-)/.test(x.code) && x.path?.startsWith('$.cnEnvelope.'));
 const structure=GoldenDBCurrentCandidateAdapter.structural(data),context=getProductionContext(data),zones=getAzNames(data.mode,data.azCount);
 for(const row of r.rows){const pool=context.cnPools.find(x=>x.id===row.poolId),tenant=data.tenantPlans.find(t=>getTenantKey(t)===pool?.tenantId);row.poolLabel=pool?[tenant?.name||pool.tenantId,pool.workloadKey==='batch'?'跑批CN':'联机CN',zones[Number(pool.az)]||'中心待核'].join(' / '):row.poolId;if(structure.structureStatus!=='结构算式满足'){row.matched=false;row.safeRate=null;row.window=null;row.status='保留结构未确认';row.detail=structure.structureStatus+'；'+row.detail;}}
 for(const c of r.cases){for(const x of c.recoveryRows||[])x.poolLabel=r.rows.find(row=>row.poolId===x.poolId)?.poolLabel||x.poolId;for(const x of c.services||[]){const target=context.components.find(n=>n.id===x.instanceId),member=target||context.components.find(n=>n.type===x.type&&n.group===x.group),tenant=data.tenantPlans.find(t=>getTenantKey(t)===member?.tenantId),tid=tenant&&getTenantKey(tenant);x.groupLabel=tid&&x.group.startsWith(tid+'-')?tenant.name+x.group.slice(tid.length):x.group;x.instanceLabel=target?target.hostId+' / '+x.groupLabel:'待选择';x.roleLabel=({primary:'存活原主声明','promoted-primary':'提升主声明','gtm-serving':'GTM服务声明'})[x.role]||'待选择';}}
 for(const c of r.cases){for(const x of c.jointReport?.rows||[]){const a=(c.services||[]).find(a=>a.type===x.type&&a.group===x.group);x.groupLabel=a?.groupLabel||x.group;x.instanceLabel=a?.instanceLabel||'待选择';x.roleLabel=a?.roleLabel||'待选择';}for(const x of c.jointReport?.transactions||[])x.groupLabel=c.jointReport.rows.find(a=>a.group===x.group&&a.type==='GTM')?.groupLabel||x.group;}
 if(structure.structureStatus!=='结构算式满足')for(const c of r.cases){c.cnMatched=false;c.backlogModelStatus='未评估';GoldenDBCnResourceObservations.withdraw(c.resourceReport,'保留结构未确认');GoldenDBCnLifecycleAudit.withdrawBatch(c.batchReport,'保留结构未确认');GoldenDBCnJointServices.withdraw(c.jointReport,'保留结构未确认');for(const x of c.recoveryRows||[]){x.modelPassed=false;x.serviceRate=null;x.spareRate=null;x.drainSeconds=null;x.status='保留结构未确认';GoldenDBCnRecoveryAudit.withdrawObservation(x.observation,'保留结构未确认');}for(const x of c.services||[])x.localSafeRate=null;}
 if(structure.structureStatus!=='结构算式满足')GoldenDBCnLifecycleAudit.withdrawCoverage(r.failureCoverage,'保留结构未确认');
 return r;
}
function failoverReviewRows(data){const r=getFailoverReview(data);return r.rows.length?r.rows.map(x=>[x.caseId+' / '+x.poolLabel,x.routedFraction,x.targetRate??'未评估',x.numWork??'不适用',x.pointId??'未评估',x.safeRate??'未评估',x.unit??'未评估',x.window?x.window.processingSeconds+' / '+x.window.availableSeconds:'未评估',x.status,r.cases.find(c=>c.id===x.caseId)?.dependencyGroups.map(g=>g.type+' '+g.group+' '+g.survivors+'/'+g.total).join('；')||'未评估',x.detail]):[['当前设计','','','','','未评估','','',r.status,'未评估',r.issues.map(x=>x.message).join('；')]];}
function renderFailoverReview(data,r=getFailoverReview(data)){const notes=[...new Map(r.issues.map(x=>[x.code+'|'+x.message,x])).values()];return `<details class="failover-review"><summary>故障负载转移：${r.cases.length}个已列情景；完整接管未评估</summary><p>每份业务只计一次，来源路由必须守恒；在线仅检查稳态速率，跑批新增切流时间从原窗口扣除一次。DN/GTM仅列必要幸存配置，仲裁、联合性能及RPO/RTO仍待验证。</p>${notes.slice(0,5).map(x=>`<p>${escapeAttr(x.message)}</p>`).join('')}${notes.length>5?`<details><summary>全部缺口（${notes.length}类）</summary>${notes.map(x=>`<p>${escapeAttr(x.path+'：'+x.message)}</p>`).join('')}</details>`:''}${renderLifecycle(r,data)}${renderResourceObservations(r)}${r.rows.map(x=>`<details><summary>${escapeAttr(x.caseId+' / '+x.poolLabel+'：'+x.status)}</summary><p>${escapeAttr('接收业务份额 '+x.routedFraction+'；目标成功速率 '+(x.targetRate??'未评估')+'；声明安全能力 '+(x.safeRate??'未评估')+' '+(x.unit??''))}</p><p>${escapeAttr(x.window?'处理 '+x.window.processingSeconds+' 秒 / 可用 '+x.window.availableSeconds+' 秒':'')}</p><p>${escapeAttr(x.detail)}</p></details>`).join('')}${r.cases.map(c=>`<details><summary>${escapeAttr(c.id+'：依赖配置、追赶与服务角色')}</summary><p>${escapeAttr(c.dependencyGroups.map(g=>g.type+' '+g.group+'：'+g.survivors+'/'+g.total).join('；'))}</p><p>${escapeAttr(c.dependencyStatus)}</p>${renderRecoveryDetails(c,data)}${renderJointServices(c)}</details>`).join('')}</details>`;}

function controlledComparisonRows(data) {
  const rows = [];
  const displayPercent = value => value == null ? '' : value.toFixed(2);
  for (const scenario of getFailoverReview(data).cases) {
    const report = scenario.resourceReport?.controlledComparisonReport;
    if (!report) continue;
    for (const row of report.rows) rows.push([scenario.id, row.roundId, row.factorId, row.runIds.join(' / '),
      row.latencyMs.join(' / '), row.targetValues.join(' / ') + ' ' + row.targetUnit,
      row.growth.map(x => x.minBytes + ' 至 ' + x.maxBytes).join(' / '), displayPercent(row.latencyImprovementPct),
      displayPercent(row.pressureReliefPct), row.matched ? '本轮改善声明满足' : '本轮待补或未复现',comparisonAnchorText(report.anchor)]);
    for (const issue of report.issues) rows.push([scenario.id, '', '', '', '', '', '', '', '', issue.path + ' / ' + issue.message,'']);
  }
  return rows;
}
function renderControlledComparison(scenario) {
  const report = scenario.resourceReport?.controlledComparisonReport;
  if (!report) return '';
  return `<details class="controlled-comparison"><summary>${escapeAttr(scenario.id + ' / 受控对照：' + report.status)}</summary>
    ${report.anchor ? '<p>对照对象与原区间 '+escapeAttr(comparisonAnchorText(report.anchor))+'</p>' : ''}
    <p>${report.matchedRounds} 个 A/B/A 轮次满足申报的负载、恢复和改善条件。原始证据和现场因果需独立核验。轮次明细见 Excel 与 JSON。</p>
    ${report.issues.slice(0, 4).map(issue => `<p>${escapeAttr(issue.path + ' / ' + issue.message)}</p>`).join('')}</details>`;
}
// Only group checked observations. Keep per-replica diagnostic rows and sizing untouched.
// One registry per case. Never add ratios, different windows, or queue and port counters.
function cnPhysicalWindows(scenario) {
  const report = scenario?.resourceReport?.bottleneckReport;
  if (!report || !Array.isArray(report.rows) || !report.rows.length) return null;
  const inventory = new Map(), ids = new Map(), assets = new Map(), peers = new Set(), slots = new Set();
  const goodId = v => typeof v === 'string' && v.trim() === v && v.length > 0;
  const key = JSON.stringify;
  const count = n => typeof n === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(n) &&
    BigInt(n) <= 18446744073709551615n ? n : null;
  const signal = (row,domain,unit) => {
    const found = Array.isArray(row.signals) ? row.signals.filter(s=>s?.domain===domain && s.unit===unit) : [];
    const v = found.length===1 ? found[0].value : null;
    return Number.isFinite(v) && v>=0 ? v : null;
  };
  const invalid = reason => ({rows:[],assets:0,peers:0,slots:0,conflicts:0,pending:0,reason});
  if (!goodId(scenario.id) || report.issues?.some(i=>i.severity==='error')) return invalid('情景编号无效或上游已撤销，无法核对。');
  if (report.rows.length>5000) return invalid('超出原始同窗记录上限，未提供部分汇总。');
  // Missing scopes can hide other tenants sharing the same physical asset.
  const incomplete=report.declarationsMatched!==true || !!report.issues?.length;
  const types = ['线缆方向','出口队列','本地整盘'];
  const units = [['TX %','发送端丢弃 包'],['队列丢弃 包','采样最大占用 B'],['IOPS','MiB/s']];
  function add(type, parts, row, metrics) {
    const physical = key([type,...parts]);
    const slot = key([row.startMs,row.endMs]);
    const peer = key([row.group,row.replicaInstanceId]);
    const id = key([physical,slot]);
    slots.add(slot); peers.add(peer);
    if (!ids.has(id)) {
      const item={type,parts,start:row.startMs,end:row.endMs,
        peers:new Set(),paths:new Set(),links:new Map(),values:[new Set(),new Set()],missing:false};
      ids.set(id,item);
      if (!assets.has(physical)) assets.set(physical,[]);
      assets.get(physical).push(item);
    }
    const item=ids.get(id);
    item.peers.add(peer);
    item.paths.add(row.pathUseId);
    const service = goodId(row.serviceInstanceId) ? row.serviceInstanceId : '';
    const ref = key([row.group,service,row.replicaInstanceId,row.pathUseId]);
    const path = goodId(row.pathId) ? row.pathId : '';
    const tenant = service && goodId(row.owner?.tenantId) && !row.owner.reason ? row.owner.tenantId : '';
    const prev = item.links.get(ref);
    if (!prev) {
      item.links.set(ref,{group:row.group,service,replica:row.replicaInstanceId,use:row.pathUseId,
        path,tenant,reason:tenant?'':row.owner?.reason || '缺少已核实的组件或租户 ID'});
    } else {
      if (prev.path!==path) prev.path='';
      if (prev.tenant!==tenant) {
        prev.tenant='';
        prev.reason='同一关联的租户信息不一致';
      }
    }
    for (const [n,v] of metrics) {
      if (v===null) item.missing=true;
      else item.values[n].add(v);
    }
    return item;
  }
  for (const r of report.rows) {
    if (!r || ![r.group,r.replicaInstanceId,r.pathUseId,r.cableId,r.fromPortId,r.toPortId,r.diskAssetId].every(goodId) ||
        r.fromPortId===r.toPortId || !Number.isSafeInteger(r.startMs) || !Number.isSafeInteger(r.endMs) ||
        r.startMs<0 || r.endMs<=r.startMs) return invalid('资源身份或区间不完整，未提供部分汇总。');
    const wire=[r.cableId,r.fromPortId,r.toPortId];
    const e=r.egress;
    const link=add(0,wire,r,[[0,signal(r,'network','%')],[1,count(e?.txDiscards)]]);
    if (!e?.queues?.length) link.missing=true;
    const diskUnits=new Set((Array.isArray(r.signals)?r.signals:[]).filter(x=>x?.domain==='storage').map(x=>x.unit));
    if (!diskUnits.size || [...diskUnits].some(unit=>!units[2].includes(unit))) return invalid('整盘量纲缺失，无法核对。');
    // Only selected metrics are required. Keep both when the source supplies both.
    add(2,[r.diskAssetId],r,[...diskUnits].map(unit=>[units[2].indexOf(unit),signal(r,'storage',unit)]));
    const scope=key([wire,r.startMs,r.endMs]);
    if (!inventory.has(scope)) inventory.set(scope,new Set());
    if (e==null) {inventory.get(scope).add('missing');continue;}
    if (!Array.isArray(e.queues) || e.queues.length>128) return invalid('队列目录无效，未提供部分汇总。');
    const names=new Set();
    for (const queue of e.queues) {
      if (!goodId(queue?.id) || names.has(queue.id)) return invalid('同一发送端队列编号缺失或重复，未提供部分汇总。');
      names.add(queue.id);
      add(1,[...wire,queue.id],r,[[0,count(queue.droppedPkts)],[1,count(queue.samplePeakBytes)]]);
    }
    inventory.get(scope).add(key([...names].sort()));
    if (ids.size>50000) return invalid('超过物理资源明细上限，未提供部分汇总。');
  }
  // A path-use ID resolves to one physical path in this trial, even when different
  // tenants reference it through separate links. A replica cannot have two owners.
  const grid=cnPhysicalHostGrid(scenario);
  const paths=new Map(), owners=new Map();
  const remember=(map,id,value)=>{
    if (!map.has(id)) map.set(id,value);
    else if (map.get(id)!==value) map.set(id,null);
  };
  if (grid) for (const r of report.rows) {
    remember(paths,r.pathUseId,r.pathId);
    if (goodId(r.owner?.tenantId)&&!r.owner.reason) remember(owners,key([r.group,r.replicaInstanceId]),r.owner.tenantId);
  }
  for (const series of assets.values()) {
    let reason=cnPhysicalWindowIssue(series,grid);
    if (grid&&!reason) for (const link of series[0].links.values()) {
      if (!paths.get(link.use)) reason='物理路径待核 · '+link.use+' 指向不同路径';
      else if (!owners.get(key([link.group,link.replica]))) reason='租户归属待核 · '+link.replica+' 对应多个租户';
      if (reason) break;
    }
    if (reason) for (const item of series) item.windowIssue=reason;
  }
  let pending=0, conflicts=0;
  const rows=[], associations=[];
  for (const item of ids.values()) {
    const {type,parts,start,end,values}=item;
    const layouts = type===2 ? null : inventory.get(key([parts.slice(0,3),start,end]));
    const mismatch = layouts && layouts.size>1;
    const clash=mismatch || values.some(set=>set.size>1);
    if (clash) conflicts++;
    else if (item.missing || incomplete || item.windowIssue) pending++;
    const status=mismatch?'队列目录不一致，已撤下关联网络读数':clash?'同一物理资源读数冲突，已撤下本行数值':
      [item.windowIssue,item.missing?'采集待补':incomplete?'同窗覆盖待核':''].filter(Boolean).join('，') || '已核对';
    const line = [scenario.id,start,end,types[type],parts[0],parts[1]??'',parts[2]??'',parts[3]??'',
      item.peers.size,item.paths.size];
    for (let i=0;i<2;i++) {
      const [value]=values[i];
      line.push(units[type][i],clash?'':value??'');
    }
    rows.push([...line,status]);
    const links=Array.from(item.links.values());
    const tenantCount=!incomplete && !item.windowIssue && links.every(x=>x.tenant) ? new Set(links.map(x=>x.tenant)).size : '';
    associations.push(links.map(x=>{
      const reason=[item.windowIssue,x.reason,x.path?'':'物理路径缺失或冲突'].filter(Boolean).join('，');
      return [x.group,x.service,x.replica,x.use,x.path,x.tenant,tenantCount,reason?'待核 · '+reason:'已核对'];
    }));
  }
  return {rows,associations,assets:assets.size,peers:peers.size,slots:slots.size,conflicts,pending,reason:''};
}

// Compare nominal boundaries, not device clock jitter. A finer counter trace
// may still support a diagnostic bucket but is not a separate host measurement.
function cnPhysicalHostGrid(scenario) {
  if (scenario.scenario!=='host-loss' || scenario.unavailableHostIds?.length!==1) return null;
  const report=scenario.resourceReport, run=report.hostWindowRun, source=report.bottleneckReport.run;
  if (!run || !source || !['id','start','end'].every(k=>run[k]===source[k]))
    return {reason:'运行编号或起止时间待核'};
  const failed=scenario.unavailableHostIds[0], survivors=run.survivors;
  if (scenario.cnMatched!==true || report.declarationsMatched!==true || !Array.isArray(report.rows) ||
      !Array.isArray(survivors) || !survivors.length || survivors.includes(failed) ||
      new Set(survivors).size!==survivors.length) return {reason:'幸存主机清单待核'};
  let issue;
  const checked=cnCheckedHostWindows(report,new Set([failed,...survivors]),failed,scenario.id,
    (message,host)=>{if (!issue) issue=(host?host+' ':'')+message;});
  if (!checked) return {reason:'主机区间待核 · '+issue};
  return {windows:checked.aligned.reference};
}

function cnPhysicalWindowIssue(series,grid) {
  // Sort only the per-asset index. Keep original display order and exact duplicates merged.
  series.sort((a,b)=>a.start-b.start || a.end-b.end);
  for (let i=1;i<series.length;i++) {
    const a=series[i-1], b=series[i];
    if (b.start<a.end) return '区间重叠待核 · '+a.start+'–'+a.end+' 与 '+b.start+'–'+b.end+' ms';
  }
  if (!grid) return '';
  if (grid.reason) return grid.reason;
  const windows=grid.windows;
  if (series.length!==windows.length) return '主机区间待核 · 资源与主机分段数不同';
  const first=series[0].links;
  for (const [i,item] of series.entries()) {
    const [start,end]=windows[i];
    // Convert the integer milliseconds in the same direction as the upstream audit.
    if (item.start/1000!==start || item.end/1000!==end)
      return '主机区间待核 · 第 '+(i+1)+' 段应为 '+start+'–'+end+' 秒';
    if (item.links.size!==first.size || [...item.links.keys()].some(k=>!first.has(k)))
      return '关联缺段待核 · 各段副本或路径引用不一致';
    for (const [key,link] of item.links) {
      const origin=first.get(key);
      const where=' · '+link.use+' 第 '+(i+1)+' 段';
      if (!link.path || origin.path!==link.path) return '物理路径待核'+where;
      if (!link.tenant || origin.tenant!==link.tenant) return '租户归属待核'+where;
    }
  }
  return '';
}

function cnDuplicateScenarioIds(cases) {
  const seen=new Set();
  const duplicates=new Set();
  for (const s of cases) {
    if (seen.has(s.id)) duplicates.add(s.id);
    seen.add(s.id);
  }
  return duplicates;
}

function cnPhysicalTable(cases) {
  const dataRows=[], associationRows=[], duplicates=cnDuplicateScenarioIds(cases);
  for (const scenario of cases) {
    const result=cnPhysicalWindows(scenario);
    if (!result) continue;
    if (duplicates.has(scenario.id)) dataRows.push([scenario.id??'',...Array(13).fill(''),'情景编号重复，已撤下数值']);
    else if (result.reason) dataRows.push([scenario.id??'',...Array(13).fill(''),result.reason]);
    else for (const [i,row] of result.rows.entries()) {
      dataRows.push(row);
      for (const link of result.associations[i]) associationRows.push([...row.slice(0,8),...link]);
    }
  }
  if (!dataRows.length) return null;
  return {name:'共享资源去重',title:'同一情景和起止时间内，每条线缆方向、每个发送端队列、每块整盘各列一次。单机失效时对照幸存主机区间，错位时保留读数并标记待核。不同区间与不同层级不可直接相加。副本数按 DN 组和副本编号去重。整盘只列所选指标，缺测标记待补。',
    headers:['情景','起始 ms','结束 ms','资源类型','线缆或整盘 ID','发送端','接收端','队列 ID','关联副本数','关联路径使用数','指标一','读数一','指标二','读数二','核对状态'],
    widths:[22,16,16,18,32,22,22,22,16,21,22,24,25,24,44],dataRows,associationRows};
}
function cnPhysicalSheets(data) {
  const table=cnPhysicalTable(getFailoverReview(data).cases);
  if (!table) return [];
  const sheets=[buildExcelTableSheet(table)];
  if (table.associationRows.length) sheets.push(buildExcelTableSheet({
    name:'资源关联明细',title:'前八列对应「共享资源去重」的同一资源和时间区间。每行是一条副本与路径的关联。租户数按本资源区间内的租户 ID 去重，归属待核时留空，不能跨行相加。',
    headers:[...table.headers.slice(0,8),'DN 组','服务 DN ID','副本 ID','路径使用 ID','物理路径 ID','租户 ID','去重租户数','关联状态'],
    widths:[...table.widths.slice(0,8),28,42,42,28,28,24,18,46],dataRows:table.associationRows
  }));
  return sheets;
}

function cnOwnerPage(links,start=0) {
  const cnOwnerPageSize=8;
  const stop=Math.min(start+cnOwnerPageSize,links.length);
  const html=links.slice(start,stop).map(([group,service,replica,use,path,tenant,,status])=>
    '<li>'+escapeAttr(['租户 '+(tenant||'待核'),'DN 组 '+group,'服务 DN '+(service||'待核'),
      '副本 '+replica,'路径使用 '+use,'物理路径 '+(path||'待核'),status].join(' · '))+'</li>').join('');
  return {html,previous:Math.max(0,start-cnOwnerPageSize),next:stop,range:'第 '+(start+1)+'–'+stop+' 条，共 '+links.length+' 条关联',first:start===0,last:stop===links.length};
}

function renderCnOwners(links,filtered=false) {
  const count=links[0][6];
  const summary='资源关联明细 · '+(count===''?'租户数待核':(filtered?'资源共 ':'')+count+' 个租户')+
    ' · '+(filtered?'筛选命中 ':'')+links.length+' 条关联';
  const page=cnOwnerPage(links);
  const pager=page.last?'':'<div class="cn-owner-pages"><span role="status">'+page.range+'</span>'+
    '<button type="button" disabled>上一组关联</button><button type="button">下一组关联</button></div>';
  return '<details class="cn-resource-owners"><summary>'+summary+'</summary>'+pager+'<ul>'+page.html+'</ul></details>';
}

// Filter associations before paging. A matched resource retains its original shared readings.
function cnPhysicalSelection(result,tenant=null,peer=null,interval=null) {
  const items=[];
  let matches=0;
  for (const [index,links] of result.associations.entries()) {
    const row=result.rows[index];
    if (interval && (row[1]!==interval.start || row[2]!==interval.end)) continue;
    const selected=tenant===null && !peer ? links : links.filter(link=>
      (tenant===null || link[5]===tenant) && (!peer || (link[2]===peer.id && link[0]===peer.group)));
    if (!selected.length) continue;
    items.push({row,links:selected});
    matches+=selected.length;
  }
  return {items,matches,filtered:tenant!==null || peer!==null || interval!==null};
}

function cnPhysicalPage(selection,start=0) {
  const {items,matches,filtered}=selection;
  const page=items.slice(start,start+12);
  const html=page.map(({row:r,links})=>{
    const target=r[3]+' '+r[4]+(r[5]?' '+r[5]+' → '+r[6]:'')+(r[7]?' / '+r[7]:'');
    const values=[10,12].filter(i=>r[i+1]!=='').map(i=>r[i]+' '+r[i+1]).join('，');
    const text=[r[1]+'–'+r[2]+' ms',target,(filtered?'资源共 ':'')+r[8]+' 个副本',
      r[9]+' 条路径引用',values,r[14]].filter(Boolean).join(' · ');
    return '<p>'+escapeAttr(text)+'</p>'+renderCnOwners(links,filtered);
  }).join('');
  const range=page.length?'第 '+(start+1)+'–'+(start+page.length)+' 条，共 '+items.length+' 条资源记录，'+matches+' 条关联':'没有匹配的关联';
  return {html,range,first:start===0,last:start+page.length>=items.length};
}

function cnPhysicalFilters(result) {
  const tenants=new Set();
  for (const links of result.associations) for (const link of links) tenants.add(link[5]);
  // Use generated option values so literal IDs can never collide with the two special choices.
  const pending=tenants.delete('');
  return [null,...(pending?['']:[]),...Array.from(tenants).sort()];
}

function cnReplicaChoices(selection) {
  const peers=new Map();
  for (const {links} of selection.items) for (const [group,,id] of links) {
    const key=JSON.stringify([group,id]);
    if (!peers.has(key)) peers.set(key,{id,group});
  }
  return [null,...Array.from(peers.values()).sort((a,b)=>a.id.localeCompare(b.id)||a.group.localeCompare(b.group))];
}

function cnIntervalChoices(selection) {
  const windows=new Map();
  for (const {row} of selection.items) {
    const [,start,end]=row;
    windows.set(start+'-'+end,{start,end});
  }
  return [null,...Array.from(windows.values()).sort((a,b)=>a.start-b.start||a.end-b.end)];
}

function cnChoiceOptions(choices,label) {
  return choices.map((item,i)=>'<option value="'+i+'">'+escapeAttr(label(item))+'</option>').join('');
}
function cnReplicaLabel(peer) {return peer ? peer.id+' · DN 组 '+peer.group : '全部副本';}
function cnIntervalLabel(slot) {return slot ? slot.start+'–'+slot.end+' ms' : '全部时间区间';}

function renderCnPhysicalWindows(scenario,index=0,duplicate=false) {
  const result=cnPhysicalWindows(scenario);
  if (!result) return '';
  if (duplicate) return '<p>情景编号重复，已撤下共享资源和租户关联。</p>';
  if (result.reason) return '<p>'+escapeAttr(result.reason)+'</p>';
  const {rows,assets,peers,slots,pending,conflicts}=result;
  const selection=cnPhysicalSelection(result);
  const page=cnPhysicalPage(selection);
  const options=cnChoiceOptions(cnPhysicalFilters(result),id=>
    id===null?'全部关联':id===''?'租户归属待核':'租户 ID · '+id);
  const replicas=cnChoiceOptions(cnReplicaChoices(selection),cnReplicaLabel);
  const intervals=cnChoiceOptions(cnIntervalChoices(selection),cnIntervalLabel);
  return '<details class="cn-physical-windows" data-cn-scenario="'+index+'"><summary>共享资源去重 · '+assets+' 个资源对象 · '+peers+' 个关联副本</summary>'+
    '<p>'+slots+' 个时间区间，共 '+rows.length+' 条记录，待补 '+pending+' 条，冲突 '+conflicts+' 条。筛选仅改变关联明细。读数、副本数与路径引用数仍属于整个资源，不能分摊或相加。完整审计 Excel 保留全部关联。</p>'+
    '<div class="cn-physical-tools"><label>按租户筛选<select>'+options+'</select></label>'+
    '<label>按副本 ID 定位<select data-cn-replica>'+replicas+'</select></label>'+
    '<label>时间区间<select data-cn-interval>'+intervals+'</select></label>'+
    '<span role="status">'+page.range+'</span>'+
    (rows.length>12?'<button type="button" disabled>上一页</button><button type="button">下一页</button>':'')+
    '</div><div class="cn-physical-list">'+page.html+'</div></details>';
}

function bindCnPhysicalFilters(root,cases) {
  root.querySelectorAll('.cn-physical-windows[data-cn-scenario]').forEach(panel=>{
    const scenario=cases[Number(panel.dataset.cnScenario)];
    const tools=panel.querySelector('.cn-physical-tools');
    const [tenant,replica,interval]=tools.querySelectorAll('select');
    const [prev,next]=tools.querySelectorAll('button');
    const list=panel.querySelector('.cn-physical-list');
    let result,tenants,peers,slots,selection,start=0;
    // Materialize the matched records only if the user interacts with this scenario.
    function initialize() {
      if (selection) return;
      result=cnPhysicalWindows(scenario);
      tenants=cnPhysicalFilters(result);
      selection=cnPhysicalSelection(result);
      peers=cnReplicaChoices(selection);
      slots=cnIntervalChoices(selection);
    }
    function display(offset) {
      start=offset;
      const page=cnPhysicalPage(selection,start);
      list.innerHTML=page.html;
      tools.querySelector('[role=status]').textContent=page.range;
      if (prev) {prev.disabled=page.first;next.disabled=page.last;}
      bindOwners();
    }
    function choose(event) {
      initialize();
      const id=tenants[tenant.selectedIndex];
      if (event.target===tenant) {
        peers=cnReplicaChoices(cnPhysicalSelection(result,id));
        replica.innerHTML=cnChoiceOptions(peers,cnReplicaLabel);
        replica.selectedIndex=0;
      }
      const peer=peers[replica.selectedIndex];
      if (event.target!==interval) {
        selection=cnPhysicalSelection(result,id,peer);
        slots=cnIntervalChoices(selection);
        interval.innerHTML=cnChoiceOptions(slots,cnIntervalLabel);
        interval.selectedIndex=0;
      } else {
        selection=cnPhysicalSelection(result,id,peer,slots[interval.selectedIndex]);
      }
      display(0);
    }
    function bindOwners() {
      list.querySelectorAll('.cn-resource-owners').forEach((box,index)=>{
        const nav=box.querySelector('.cn-owner-pages');
        if (!nav) return;
        const [back,forward]=nav.querySelectorAll('button');
        let page;
        function turn(forwardStep) {
          initialize();
          const links=selection.items[start+index].links;
          page??=cnOwnerPage(links);
          page=cnOwnerPage(links,forwardStep?page.next:page.previous);
          box.querySelector('ul').innerHTML=page.html;
          nav.querySelector('[role=status]').textContent=page.range;
          back.disabled=page.first;
          forward.disabled=page.last;
        }
        back.onclick=()=>turn(false);
        forward.onclick=()=>turn(true);
      });
    }
    tenant.onchange=replica.onchange=interval.onchange=choose;
    if (prev) {
      prev.onclick=()=>{initialize();display(start-12);};
      next.onclick=()=>{initialize();display(start+12);};
    }
    bindOwners();
  });
}

function comparisonAnchorText(anchor) {
  if (!anchor) return '';
  return [anchor.group,anchor.replicaInstanceId,anchor.diskAssetId,anchor.pathUseId,
    anchor.cableId+' '+anchor.fromPortId+' → '+anchor.toPortId,anchor.startMs+'–'+anchor.endMs+' ms'].join(' / ');
}
function bucketComparison(row, report) {
  const anchor=report?.anchor;
  if (!anchor || !report.rows.length || !Object.keys(anchor).every(key=>row[key]===anchor[key])) return '';
  return 'A/B/A '+report.matchedRounds+'/'+report.rows.length+' 轮满足条件，'+report.status;
}
function egressText(egress) {
  if (!egress?.queues.length) return '出口队列待补';
  return egress.queues.map(q=>q.id+' '+(q.droppedPkts===null ? '待补' :
    q.droppedPkts+' 包，采样最大占用 '+q.samplePeakBytes+' B')).join('；');
}
function bottleneckScenarioRows(scenario) {
  const report = scenario.resourceReport?.bottleneckReport;
  if (!report) return [];
  const rows = [];
  const delta = item => item.minBytes + ' 至 ' + item.maxBytes;
  const pressure = signal => signal.value + ' / ' + signal.limit + ' ' + signal.unit + (signal.atOrAbove ? '（达阈值）' : '');
  const trend = {growing:'总积压增长',draining:'总积压减少',flat:'总积压不变',uncertain:'总积压变化方向不确定'};
  for (const row of report.rows) rows.push([scenario.id, row.group, row.serviceInstanceId, row.replicaInstanceId,
    row.cableId + ' ' + row.fromPortId + ' → ' + row.toPortId + ' / ' + row.diskAssetId, row.startMs + '–' + row.endMs,
    ...row.signals.map(pressure), delta(row.receiveGrowth), delta(row.applyGrowth), delta(row.totalGrowth),
    row.coincident ? '压力与明确增长同窗，需独立验证' : trend[row.totalGrowth.state],
    row.pathUseId,row.egress?.txDiscards ?? '',egressText(row.egress),
    bucketComparison(row,scenario.resourceReport.controlledComparisonReport)]);
  for (const issue of report.issues) rows.push([scenario.id, ...Array(11).fill(''), issue.path + ' / ' + issue.message, '', '', '', '']);
  return rows;
}
function bottleneckObservationRows(data) {
  return getFailoverReview(data).cases.flatMap(bottleneckScenarioRows);
}
function renderCnBottlenecks(cases) {
  const duplicates=cnDuplicateScenarioIds(cases);
  return cases.map((scenario,index)=>renderBottleneckReview(scenario,{index,duplicate:duplicates.has(scenario.id)})).join('');
}

function renderBottleneckReview(scenario,{index=0,duplicate=false}={}) {
  const report = scenario.resourceReport?.bottleneckReport;
  if (!report) return '';
  const rows=bottleneckScenarioRows(scenario);
  const describe = row => !row[5] ? row[12] : [
    row[1]+' 组 '+row[2]+' → '+row[3],row[5]+' ms',row[4], '路径 '+row[13],
    'TX '+row[6], '整盘 '+row[7], '锁等待 P99 '+row[8], '总积压变化 '+row[11]+' B',row[12],
    row[14]==='' ? '发送端丢弃待补' : '发送端丢弃 '+row[14]+' 包',row[15],row[16]
  ].filter(Boolean).join(' · ');
  return `<details class="bottleneck-review"><summary>${escapeAttr(scenario.id + ' / 多资源同窗：' + report.status)}</summary>
    ${renderCnPhysicalWindows(scenario,index,duplicate)}
    <p>已对齐 ${report.rows.length} 个所列区间，${report.coincidentBuckets} 个区间出现资源达诊断阈值与总积压明确增长。因果需受控对照，端口与队列丢弃分别列示，不相加。队列占用仅覆盖采样点。</p>
    ${rows.slice(0,12).map(row=>'<p>'+escapeAttr(describe(row))+'</p>').join('')}
    ${rows.length>12 ? '<p>其余记录见完整审计 Excel 与 JSON。</p>' : ''}</details>`;
}

function replicationBacklogRows(data) {
  const rows = [];
  const range = (min, max) => min == null || max == null ? '' : min + '–' + max;
  for (const scenario of getFailoverReview(data).cases) {
    const report = scenario.resourceReport?.replicationBacklogReport;
    if (!report) continue;
    for (const row of report.rows) {
      const point = row.metrics?.observations.at(-1), interval = row.metrics?.intervals.at(-1);
      rows.push([scenario.id, row.group, row.referenceInstanceId, row.replicaInstanceId,
        range(point?.receiveBacklogMinBytes, point?.receiveBacklogMaxBytes), point?.applyBacklogBytes ?? '',
        range(point?.totalBacklogMinBytes, point?.totalBacklogMaxBytes), row.metrics?.maxTotalBacklogBytes ?? '',
        range(interval?.generationMinBytesPerSecond, interval?.generationMaxBytesPerSecond),
        interval?.receiveObservedBytesPerSecond ?? '', interval?.applyObservedBytesPerSecond ?? '',
        row.matched ? '日志进度声明齐备' : '待补采集']);
    }
    for (const issue of report.issues) rows.push([scenario.id, '', '', '', '', '', '', '', '', '', '', issue.path + ' / ' + issue.message]);
  }
  return rows;
}
function renderReplicationBacklog(scenario) {
  const report = scenario.resourceReport?.replicationBacklogReport;
  if (!report) return '';
  return `<details class="replication-backlog"><summary>${escapeAttr(scenario.id + ' / DN 复制积压：' + report.status)}</summary>
    <p>接收积压和总积压使用源端双读上下界，应用积压使用同一副本快照差值。已有延迟秒数单列，业务一致性及恢复时间需独立验证。</p>
    ${report.issues.slice(0, 4).map(issue => `<p>${escapeAttr(issue.path + ' / ' + issue.message)}</p>`).join('')}</details>`;
}
function shortPeakScenarioRows(scenario) {
  const report = scenario.resourceReport?.shortPeakReport;
  if (!report) return [];
  const rows = [];
  for (const row of report.rows) {
    const identity = [scenario.id, row.cableId + ' / ' + row.fromPortId, row.windowStartMs + '–' + row.windowEndMs];
    rows.push([...identity, row.rates?.intervals.length ?? '', row.rates?.maxObservedAverageGbps ?? '',
      row.rates?.maxAverageLowerBoundGbps ?? '', '', '', '', row.rates ? '短区间平均声明' : '短区间均值待补', '', '']);
    rows.push([...identity, '', '', '', '', '', '', row.portWindow ? '原区间发送端 TX 丢弃' : '同窗发送端丢弃待补',
      row.portWindow?.txDiscards ?? '', '']);
    const marks = new Map(row.watermarks.map(mark => [mark.queueId, mark]));
    const intervals = new Map((row.queueWindows || []).map(q => [q.queueId,q]));
    for (const id of new Set([...intervals.keys(), ...marks.keys()])) {
      const mark = marks.get(id), interval = intervals.get(id);
      rows.push([...identity, '', '', '', id, interval?.boundarySamplePeakBytes ?? mark?.boundarySamplePeakBytes ?? '',
        mark?.highWaterBytes ?? '', mark?.aboveBoundarySamples ? '硬件高水位高于边界样本及清理基准' :
          mark ? '清理窗口硬件高水位' : '硬件高水位未核验', '', interval?.droppedPkts ?? '']);
    }
    for (const id of row.missingQueueIds || []) rows.push([...identity, '', '', '', id, '', '', '同窗出口队列采样待补', '', '']);
    if (!intervals.size && !marks.size && !row.missingQueueIds?.length) rows.push([...identity, '', '', '', '', '', '', '同窗出口队列材料待补', '', '']);
  }
  for (const issue of report.issues) rows.push([scenario.id, '', '', '', '', '', '', '', '', issue.path + ' / ' + issue.message, '', '']);
  return rows;
}
function shortPeakObservationRows(data) {
  return getFailoverReview(data).cases.flatMap(shortPeakScenarioRows);
}
function renderShortPeakObservations(scenario) {
  const report = scenario.resourceReport?.shortPeakReport;
  if (!report) return '';
  const rows = shortPeakScenarioRows(scenario);
  const text = row => [
    row[1], row[2] ? row[2] + ' ms' : '', row[6] ? '队列 ' + row[6] : '',
    row[4] === '' ? '' : '短区间最大均值 ' + row[4] + ' Gbps（保守下界 ' + row[5] + '）',
    row[7] === '' ? '' : '边界样本 ' + row[7] + ' B',
    row[8] === '' ? '' : '硬件高水位 ' + row[8] + ' B',
    row[10] === '' ? '' : '发送端 TX 丢弃 ' + row[10] + ' 包',
    row[11] === '' ? '' : '出口队列丢弃 ' + row[11] + ' 包', row[9]
  ].filter(Boolean).join(' / ');
  return `<details class="short-peak-observations"><summary>${escapeAttr(scenario.id + ' / 短区间：' + report.status)}</summary>
    <p>仅对照同一线缆、发送端和原区间。端口与队列丢弃范围不同，不相加；同窗不代表因果。短区间均值和设备水位不证明瞬时峰值或端到端丢包；微突发起止需设备事件证据。</p>
    ${rows.slice(0, 12).map(row => `<p>${escapeAttr(text(row))}</p>`).join('')}
    ${rows.length > 12 ? '<p>其余记录见完整审计 Excel 和 JSON。</p>' : ''}</details>`;
}
function sharedQueueObservationRows(data) {
  const rows = [];
  for (const scenario of getFailoverReview(data).cases) {
    const report = scenario.resourceReport?.sharedQueueReport;
    if (!report) continue;
    for (const port of report.portRows) rows.push([scenario.id, port.cableId, port.portId, '',
      port.metrics?.maxTxPps ?? '', port.metrics?.maxRxPps ?? '', port.metrics?.txDiscards ?? '',
      port.metrics?.rxDiscards ?? '', '', '', port.status]);
    for (const queue of report.queueRows) rows.push([scenario.id, queue.cableId, queue.portId, queue.queueId,
      '', '', '', '', queue.metrics?.droppedPkts ?? '', queue.metrics?.sampledPeakOccupancyBytes ?? '', queue.status]);
    for (const issue of report.issues) rows.push([scenario.id, '', '', '', '', '', '', '', '', '', issue.path + ' / ' + issue.message]);
    if (!report.portRows.length && !report.queueRows.length && !report.issues.length) {
      rows.push([scenario.id, '', '', '', '', '', '', '', '', '', report.status]);
    }
  }
  return rows;
}
function renderSharedQueueObservations(scenario) {
  const report = scenario.resourceReport?.sharedQueueReport;
  if (!report) return '';
  const pending = report.issues.slice(0, 4).map(issue => `<p>${escapeAttr(issue.path + ' / ' + issue.message)}</p>`).join('');
  return `<details class="shared-queue-observations"><summary>${escapeAttr(scenario.id + ' / 端口与队列：' + report.status)}</summary>
    <p>端口包速率按实采间隔计算。端口丢弃与出口队列丢弃分开列示，队列峰值仅覆盖采样点。逐项结果见 Excel 和 JSON。</p>
    ${pending}</details>`;
}
function sharedLinkScenarioRows(scenario) {
  const report = scenario.resourceReport?.sharedLinkReport;
  if (!report) return [];
  const key = link => JSON.stringify([link.cableId, link.fromPortId, link.toPortId]);
  const measured = new Map(report.rows.map(row => [key(row), row]));
  const rows = (report.coverage || []).map(link => {
    const value = report.countersMatched ? measured.get(key(link)) : null;
    const paths = link.pathIds || [];
    const hasOwnIssue = report.issues.some(issue =>
      issue.path === 'case ' + scenario.id + ' / sharedLinkObservations / ' + link.cableId);
    return [scenario.id, link.cableId, link.fromPortId + ' → ' + link.toPortId,
      link.sharedDirection ? '所列路径同向共享' : '同线缆反向核对', value?.speedMbps ?? '',
      value?.maxTxGbps ?? '', value?.maxPeerRxGbps ?? '', value?.maxCounterRatioPct ?? '',
      value?.txLimitPct ?? '', value?.status ?? (hasOwnIssue ? '本线缆待补或待核' : report.status),
      paths.slice(0, 5).join('、') + (paths.length > 5 ? ' 等 ' + paths.length + ' 项' : '')];
  });
  for (const issue of report.issues) rows.push([scenario.id, '', '', '', '', '', '', '', '', issue.path + ' / ' + issue.message, '']);
  if (!rows.length) rows.push([scenario.id, '', '', '', '', '', '', '', '', report.status, '']);
  return rows;
}
function sharedLinkObservationRows(data) {
  return getFailoverReview(data).cases.flatMap(sharedLinkScenarioRows);
}
function renderSharedLinkObservations(scenario) {
  const report = scenario.resourceReport?.sharedLinkReport;
  if (!report) return '';
  const rows = sharedLinkScenarioRows(scenario);
  const text = row => row[1] ? [row[1], row[2], row[3], row[10] ? '路径 ' + row[10] : '',
    row[5] === '' ? row[9] : 'TX ' + row[5] + ' Gbps / 对端 RX ' + row[6] + ' Gbps；TX ' + row[7] + '% / 上限 ' + row[8] + '%；' + row[9]]
    .filter(Boolean).join(' / ') : row[9];
  return `<details class="shared-link-observations"><summary>${escapeAttr(scenario.id + ' / 共享链路：' + report.status)}</summary>
    <p>每条物理线缆仅列两个方向。发送端 TX 与对端 RX 按各自实采区间单列，不相加、不以差额推断丢包。未齐时不填零。</p>
    ${rows.slice(0, 12).map(row => `<p>${escapeAttr(text(row))}</p>`).join('')}
    ${rows.length > 12 ? '<p>其余记录见完整审计 Excel 和 JSON。</p>' : ''}</details>`;
}
function fieldCollectionRows(data) {
  const rows = [];
  for (const scenario of getFailoverReview(data).cases) {
    const field = scenario.resourceReport?.fieldCollectionReport;
    if (!field) continue;
    for (const scope of field.scopes) rows.push([scenario.id, scope.label, scope.scope, '', '', '', '',
      scope.matched ? '本范围声明齐备，未认证' : '待补采集']);
    for (const member of field.members) rows.push([scenario.id, member.instanceId, member.group,
      member.hostId + ' / ' + (member.selectedService ? '所选服务实例' : '其他幸存实例'),
      member.bucketCount ?? '', member.cpuPeakAverageCores ?? '', member.sampledRssPeakMiB ?? '',
      field.gtmMatched ? '声明齐备，未认证' : '未评估']);
    for (const issue of field.issues) rows.push([scenario.id, issue.code, issue.path, '', '', '', '', issue.message]);
  }
  return rows;
}
function renderFieldCollection(scenario) {
  const field = scenario.resourceReport?.fieldCollectionReport;
  if (!field) return '';
  return `<details class="field-collection"><summary>${escapeAttr(scenario.id + ' / 现场采集：' + field.status)}</summary>
    <p>GTM 同次完整声明 ${field.observedMembers} / ${field.expectedMembers ?? '目录未齐'}。进程采样用于诊断，详细范围与数据见 Excel 和 JSON。</p>
    ${field.scopes.map(scope => `<p>${escapeAttr(scope.label + '：' + (scope.matched ? '声明齐备' : '待补采集'))}</p>`).join('')}
    ${field.issues.slice(0, 3).map(issue => `<p>${escapeAttr(issue.path + '：' + issue.message)}</p>`).join('')}</details>`;
}
function networkMappingRows(data) {
  const rows = [];
  const summary = values => values.slice(0, 8).join('、') + (values.length > 8 ? ' 等 ' + values.length + ' 项，完整清单见 JSON' : '');
  for (const scenario of getFailoverReview(data).cases) {
    const mapping = scenario.resourceReport?.networkMappingReport;
    if (!mapping) continue;
    rows.push([scenario.id, '范围摘要', '', '', '', '', '', mapping.status +
      (mapping.sharedDirectionCount === null ? '' : '；所列使用项共享方向 ' + mapping.sharedDirectionCount)]);
    for (const item of mapping.interfaces) rows.push([scenario.id, '接口 / ' + item.kind, item.id,
      item.hostId, summary(item.lowerIds), summary(item.portIds), summary(item.egressPortIds), mapping.status]);
    for (const use of mapping.uses) rows.push([scenario.id, '路径使用', use.id, use.pathId,
      use.interfaceId, use.sourcePortId, '', mapping.status]);
    for (const link of mapping.sharedLinks) rows.push([scenario.id, '同向共享', link.cableId, '',
      summary(link.useIds), link.fromPortId + ' → ' + link.toPortId, '', mapping.status]);
    for (const issue of mapping.issues) rows.push([scenario.id, '异常/待办', issue.code, '', '', '', '', issue.message]);
  }
  return rows;
}
function renderNetworkMapping(scenario) {
  const mapping = scenario.resourceReport?.networkMappingReport;
  if (!mapping) return '';
  const summary = scenario.id + '：' + mapping.status + (mapping.sharedDirectionCount === null ? '' :
    '；所列使用项共享方向 ' + mapping.sharedDirectionCount + ' 个');
  return `<details class="network-mapping"><summary>${escapeAttr(summary)}</summary><p>Excel 和 JSON 可查看接口下层、物理出口及共享线缆方向。路径清单需与现场采集核对，带宽、切换和生产验收待实测。</p>${mapping.issues.map(issue => `<p>${escapeAttr(issue.message)}</p>`).join('')}</details>`;
}
function storageMappingRows(data) {
  const rows = [];
  const displayList = items => items.slice(0, 8).join('、') +
    (items.length > 8 ? ' 等 ' + items.length + ' 项，完整清单见 JSON' : '');
  for (const scenario of getFailoverReview(data).cases) {
    const mapping = scenario.resourceReport?.storageReport?.mappingReport;
    if (!mapping) continue;
    for (const node of mapping.nodes) {
      rows.push([scenario.id, node.hostId, node.id, node.kind, node.kernelName, node.majorMinor,
        displayList(node.backingIds), displayList(node.physicalResources), node.countsForHostIo ? '纳入' : '排除', mapping.status]);
    }
    for (const lun of mapping.lunGroups) {
      rows.push([scenario.id, displayList(lun.attachments.map(item => item.hostId)), lun.wwid,
        lun.shared ? '跨主机同一 LUN' : '单主机 LUN', '', '',
        displayList(lun.attachments.map(item => item.hostId + ' × ' + item.pathCount)), 'lun:' + lun.wwid, '排除', mapping.status]);
    }
    for (const issue of mapping.issues) rows.push([scenario.id, '', '', '', '', '', '', '', '', issue.message]);
    if (!mapping.nodes.length && !mapping.issues.length) rows.push([scenario.id, '', '', '', '', '', '', '', '', mapping.status]);
  }
  return rows;
}
function storageObservationRows(data) {
  const rows = [];
  for (const scenario of getFailoverReview(data).cases) {
    const report = scenario.resourceReport?.storageReport;
    for (const disk of report?.rows || []) {
      rows.push([scenario.id, disk.hostId, disk.assetId, disk.kernelName + ' / ' + disk.majorMinor,
        disk.intervalCount, disk.maxAverageIops ?? '未评估', disk.maxAverageMiBps ?? '未评估', disk.status, disk.detail]);
    }
    if (!report?.rows?.length) rows.push([scenario.id, '', '', '', '', '', '', '未评估', report?.detail || '缺少设备观测']);
    for (const issue of report?.issues || []) rows.push([scenario.id, '', '', '', '', '', '', '异常/待办', issue.message]);
  }
  return rows;
}
function networkObservationRows(data){const out=[];for(const c of getFailoverReview(data).cases){const r=c.resourceReport?.networkReport;for(const x of r?.rows||[])out.push([c.id,x.hostId+' / '+x.nic,x.portName+' / '+x.portId,x.intervalCount,x.maxTxIntervalAverageGbps??'未评估',x.maxRxIntervalAverageGbps??'未评估',x.status,x.detail]);if(!r?.rows?.length)out.push([c.id,'','','','','','未评估','应采接口 '+(r?.expectedInterfaces??'未知')+'；'+(r?.detail||'材料未齐')]);for(const x of r?.issues||[])out.push([c.id,'异常/待办','','','','','未评估',x.message]);}return out;}
function replicaObservationRows(data){const out=[],context=getProductionContext(data);for(const c of getFailoverReview(data).cases){const r=c.resourceReport?.replicaReport;for(const x of r?.rows||[]){const group=(c.services||[]).find(v=>v.type==='DN'&&v.group===x.group)?.groupLabel||x.group,reference=context.components.find(v=>v.id===x.referenceInstanceId);out.push([c.id,group,(reference?.hostId||'主机待核')+' / '+group+' / 服务DN',x.hostId+' / '+group+' / 副本',x.intervals,x.maxLagSeconds??'未评估',x.status,x.detail]);}if(!r?.rows?.length)out.push([c.id,'','','','','','未评估','待核副本 '+(r?.expectedMembers??'未知')+'；'+(r?.detail||'材料未齐')]);for(const x of r?.issues||[])out.push([c.id,'异常/待办','','','','','未评估',x.message]);}return out;}
function resourceObservationRows(data){const r=getFailoverReview(data),out=[];for(const c of r.cases){const rr=c.resourceReport;if(!rr?.rows?.length)out.push([c.id,'待补充','','','','','未评估',(rr?.issues||[]).map(x=>x.message).join('；')]);for(const x of rr?.rows||[])out.push([c.id,x.targetType+' / '+x.targetId,x.label,x.direction==='min'?'下限':'上限',x.limit??'未评估',x.observed??'未评估',x.unit+' / '+x.status,x.detail]);for(const x of rr?.issues||[])out.push([c.id,'异常/待办','','','','','未评估',x.message]);}return out;}
function renderResourceObservations(r){return `<details class="resource-observations"><summary>联合资源观测：${r.cases.filter(c=>c.resourceReport?.declarationsMatched).length} / ${r.cases.length}个声明条件满足；未认证</summary><p>逐区间峰值与MemAvailable最低值；TX/RX分别核对。阈值须附依据。设备/链路/全副本采集完整性和原始数据仍待认证，不据此修改规格。</p>${r.cases.map(c=>`<p>${escapeAttr(c.id+'：'+(c.resourceReport?.status||'未评估')+'；DN副本明细：'+(c.resourceReport?.replicaReport?.status||'未评估')+'；物理网卡：'+(c.resourceReport?.networkReport?.status||'未评估')+'；块设备：'+(c.resourceReport?.storageReport?.status||'未评估')+(c.resourceReport?.storageReport?.mappingReport ? '，'+c.resourceReport.storageReport.mappingReport.status : ''))}</p>${[...(c.resourceReport?.issues||[]),...(c.resourceReport?.replicaReport?.issues||[]),...(c.resourceReport?.networkReport?.issues||[]),...(c.resourceReport?.storageReport?.issues||[])].slice(0,3).map(x=>`<p>${escapeAttr(x.message)}</p>`).join('')}`).join('')}<p>异常及全量指标见Excel“联合资源观测”“DN副本采集核对”“物理网卡区间观测”“块设备区间观测”；无阈值或测量时长不足须补充同次演练资料。</p>${r.cases.map(renderNetworkMapping).join('')}${r.cases.map(renderFieldCollection).join('')}${r.cases.map(renderSharedLinkObservations).join('')}${r.cases.map(renderSharedQueueObservations).join('')}${r.cases.map(renderShortPeakObservations).join('')}${r.cases.map(renderReplicationBacklog).join('')}${renderCnBottlenecks(r.cases)}${r.cases.map(renderControlledComparison).join('')}</details>`;}
function failureCoverageRows(data){const f=getFailoverReview(data).failureCoverage,notes=(f?.issues||[]).map(x=>['目录/基线提示','','','','未评估','','',x.message]),rows=(f?.rows||[]).map(x=>[x.scenario==='host-loss'?'单物理主机':'整机房DC',x.targetId,x.hostIds.join('、'),x.caseIds.join('、')||'未列',x.status,x.capacityMatched?'声明条件满足':'未齐',x.recoveryMatched?'观测声明满足':'未齐',x.detail]);return [...notes,...rows].length?[...notes,...rows]:[['未评估','','','','目录/身份未齐','','','材料未齐']];}
function batchObservationRows(data){const out=[];for(const c of getFailoverReview(data).cases)for(const x of c.batchReport?.rows||[]){const pool=getProductionContext(data).cnPools.find(p=>p.id===x.poolId),tenant=data.tenantPlans.find(t=>getTenantKey(t)===pool?.tenantId);out.push([c.id+' / '+(tenant?.name||'租户待核')+' / 跑批 / '+(getAzNames(data.mode,data.azCount)[Number(pool?.az)]||'中心待核'),x.assignedWork??'未评估',x.totalSeconds??'未评估',x.completedWork??'未评估',x.remainingWork??'未评估',x.status,x.detail]);}return out;}
function renderLifecycle(r,data){const f=r.failureCoverage;return `<details class="lifecycle-review"><summary>${escapeAttr('故障覆盖：容量声明 '+(f?.capacityCovered??0)+' / '+(f?.expectedHostScenarios!=null&&f?.expectedDcScenarios!=null?f.rows.length:'目录未齐')+'，恢复观测 '+(f?.recoveryObserved??0)+'；未认证')}</summary><p>${escapeAttr(f?.detail||'目录/材料未齐')}</p>${(f?.issues||[]).map(x=>`<p>${escapeAttr(x.message)}</p>`).join('')}${(f?.rows||[]).filter(x=>!x.recoveryMatched).slice(0,5).map(x=>`<p>${escapeAttr((x.scenario==='host-loss'?'物理机 ':'机房 ')+x.targetId+'：'+x.status)}</p>`).join('')}<p>完整场景清单见Excel；资源瓶颈、逐事务及外部副作用一致性仍未认证。</p>${r.cases.map(c=>`<p>${escapeAttr(c.id+'：跑批全窗口 '+(c.batchReport?.status||'未评估'))}</p>`).join('')}</details>`;}
function jointServiceRows(data){const rows=[];for(const c of getFailoverReview(data).cases)for(const x of c.jointReport?.rows||[])rows.push([c.id+' / '+x.type+' / '+(x.groupLabel||x.group),x.instanceLabel+' / '+x.roleLabel,x.profileId??'未选择',x.targetRate??'未评估',x.safeRate??'未评估',x.unit??'待明确',x.pressure??'未评估',x.status,x.detail]);return rows;}
function jointTransactionRows(data){const rows=[];for(const c of getFailoverReview(data).cases)for(const x of c.jointReport?.transactions||[])rows.push([c.id+' / '+(x.groupLabel||x.group),x.cohortId??'待明确',x.before??'未评估',x.resolvedCommit??'未评估',x.resolvedRollback??'未评估',x.after??'未评估',x.duplicateCommitCount??'未评估',x.missingCommitCount??'未评估',x.status,x.detail]);return rows;}
function renderJointServices(c){const j=c.jointReport;if(!j)return '';return `<details class="joint-services-review"><summary>${escapeAttr('DN/GTM混合服务：'+j.status)}</summary><p>${escapeAttr(j.detail)}</p>${(j.rows||[]).map(x=>`<p>${escapeAttr(x.type+' / '+(x.groupLabel||x.group)+'：目标 '+(x.targetRate??'未评估')+'，能力 '+(x.safeRate??'未评估')+' '+(x.unit??'待明确')+'；'+x.status+'；'+x.detail)}</p>`).join('')}${(j.transactions||[]).map(x=>`<p>${escapeAttr('固定未决集合 '+(x.cohortId??'待明确')+'：'+x.status+'；剩余 '+(x.after??'未评估')+'，重复 '+(x.duplicateCommitCount??'未评估')+'，缺失 '+(x.missingCommitCount??'未评估')+'；'+x.detail)}</p>`).join('')}${(j.issues||[]).slice(0,5).map(x=>`<p>${escapeAttr(x.message)}</p>`).join('')}</details>`;}
function recoveryObservationRows(data){const r=getFailoverReview(data),rows=[];for(const c of r.cases)for(const x of c.recoveryRows||[]){const o=x.observation;rows.push([c.id+' / '+(x.poolLabel||x.poolId),o?.status||'未评估',o?.clearBySeconds??'未评估',o?.heldSeconds??'未评估',o?.sampleCount??0,(o?.issues||[]).map(i=>i.message).join('；')||o?.detail||'待采集同次观测']);}return rows;}
function recoveryCurveRows(data){const r=getFailoverReview(data),rows=[];for(const c of r.cases)for(const x of c.recoveryRows||[])for(const v of x.observation?.samples||[])rows.push([c.id+' / '+(x.poolLabel||x.poolId),v.tSeconds,v.newWork,v.completedWork,v.outstandingWork,v.abandonedWork,v.endToEndP99Ms??'不适用',x.observation.status]);return rows;}
function renderObservation(x){const o=x.observation;return `<p class="recovery-observation">${escapeAttr('共同观测：'+(o?.status||'未评估')+'；采样清空上界 '+(o?.clearBySeconds??'未评估')+' 秒，零积压采样保持 '+(o?.heldSeconds??'未评估')+' 秒；'+((o?.issues||[]).map(i=>i.message).join('；')||o?.detail||'待采集'))}</p>`;}
function recoveryReviewRows(data){const r=getFailoverReview(data),rows=[];for(const c of r.cases){for(const x of c.recoveryRows||[])rows.push([c.id+' / 积压 / '+(x.poolLabel||x.poolId),x.backlogWork??'未评估',x.arrivalRate??'未评估',x.serviceRate??'未评估',x.spareRate??'未评估',x.drainSeconds??'未评估',x.deadlineSeconds??'未评估',x.requiredRate??'未评估',x.status,'','',x.detail]);for(const x of c.services||[])rows.push([c.id+' / '+x.type+' / '+(x.groupLabel||x.group),'','','','','','','',x.status,x.instanceLabel+' / '+x.roleLabel,(x.localTarget??'未评估')+' / '+(x.localSafeRate??'未评估')+' / '+(x.localUnit??'未评估'),x.capacityStatus+'；'+x.detail]);}return rows.length?rows:[['当前设计','','','未评估','','','','','未评估','','',r.issues.map(x=>x.message).join('；')]];}
function renderRecoveryDetails(c,data){return `<details><summary>积压追赶模型与服务角色（实际恢复未验证）</summary><p>${escapeAttr(c.backlogModelStatus??'未评估')}；${escapeAttr(c.dependencyServiceStatus??'未评估')}</p>${(c.recoveryRows||[]).map(x=>`<p>${escapeAttr((x.poolLabel||x.poolId)+'：'+x.status+'；B='+(x.backlogWork??'未评估')+'，λ='+(x.arrivalRate??'未评估')+'，μ='+(x.serviceRate??'未评估')+'；清空时间下界='+(x.drainSeconds??'未评估')+' 秒，预算 '+(x.deadlineSeconds??'未评估')+' 秒，所需μ='+(x.requiredRate??'未评估'))}</p><p>${escapeAttr(x.detail)}</p>${renderObservation(x)}`).join('')}${(c.services||[]).map(x=>`<p>${escapeAttr(x.type+' '+(x.groupLabel||x.group)+'：'+x.instanceLabel+' / '+x.roleLabel+'；'+x.status+'；'+x.capacityStatus+'；'+x.detail)}</p>`).join('')}</details>`;}

// Exact current inputs for a read-only field mapping; not a production attestation.
function getBusinessMappingContext(){
 return JSON.parse(JSON.stringify({schema:GoldenDBBusinessIntakeMapping.CONTEXT,entry:$("designModule").value,
  validPlan:!!latestDesignData&&!latestDesignData.reverse,
  inputs:Object.fromEntries(inputs.map(id=>[id,$(id)?.type==="checkbox"?$(id).checked:$(id)?.value??null])),
  tenants:businessTenantSpecs,planningIntent:gtmPlanningContexts.business,applicationRevision:businessDemandApplicationRevision}));
}

function runBusinessMappingTrial(mapping){
 const trial=GoldenDBBusinessIntakeTrial;
 if(businessTrialReadScope)return trial.failure(mapping,"不允许嵌套或异步占用试算读取上下文");
 try{
  const context=getBusinessMappingContext(),checked=trial.prepare(mapping,context);
  const detached=document.cloneNode(true),originalFields=[...document.querySelectorAll("input,select,textarea")],copies=[...detached.querySelectorAll("input,select,textarea")];
  if(originalFields.length!==copies.length)throw Error("输入副本不完整，未执行试算");
  originalFields.forEach((field,i)=>{if(field.type!=="file")copies[i].value=field.value;copies[i].checked=field.checked;copies[i].disabled=field.disabled;});
  detached.querySelectorAll("script").forEach(node=>node.remove());
  const specs=JSON.parse(GoldenDBDnMatching.canonical(checked.candidateSpecs));
  businessTrialReadScope={document:detached,specs};
  try{
   const data=calculate();if(data?.schema===trial.SCHEMA&&data.computed===false)throw Error(data.checks?.[0]?.detail||"嵌套试算未完成");if(data&&typeof data.then==="function")throw Error("试算引擎必须同步结束，不能保留异步读取作用域");
   const hosts=getPlanServers(data),identity=getPlanRoleIdentitySummary(data),checks=[];
   getResourceReductionRedlines(data).forEach(detail=>checks.push({severity:"blocking",category:"现有约束",object:"候选方案",detail}));
   const rebuild=getDnRebuildSummary(data);
   checks.push({severity:rebuild.gaps>0?"blocking":"unknown",category:"单机重建",object:"DN",detail:rebuild.text});
   getPerformanceEvidence(data).forEach(v=>checks.push({severity:"unknown",category:"性能依据",object:v.component,detail:v.text}));
   getDnPrimaryDistribution(data).forEach(v=>checks.push({severity:v.incomplete?"blocking":"unknown",category:"主分布计数",object:v.tenant+" / "+v.az,detail:v.text}));
   checks.push({severity:"unknown",category:"高级材料与生产验收",object:"全部候选",detail:"旧高级材料和证据原文保留，但未自动继承核验状态；原生选主、IO、接管、RPO/RTO仍需独立核验。"});
   const effects=[];const effect=(object,requested,actual)=>effects.push({object,requested,actual});
   for(const spec of specs){const t=data.tenantPlans.find(t=>getTenantKey(t)===spec.tenantId);if(!t)throw Error("试算缺少对应租户："+spec.tenantId);
    if(spec.businessDataBasis==="current"&&spec.businessCapacityProjection){
      const expected=GoldenDBBusinessIntakeMapping.capacityProjection(spec.businessCapacityProjection,0,1);
      effect(t.name+" 数据容量口径",[expected.years,expected.factor],[t.capacityProjection?.years??null,t.capacityProjection?.factor??null]);
    }
    if(spec.cnSizingMode==="manual")effect(t.name+" CN规格",[spec.cnCores,spec.cnMemoryGb],[t.cnCores,t.cnMemoryGb]);
    if(spec.dnSizingMode==="manual")effect(t.name+" DN规格",[spec.dnCores,spec.dnMemoryGb],[t.dnCores,t.dnMemoryGb]);
    if(spec.cnPerAzManual)effect(t.name+" CN/生产中心",Array(data.siteCapacityFactors.filter(v=>v===1).length).fill(spec.cnPerAz),t.cnByAz.filter((v,i)=>data.siteCapacityFactors[i]===1));
    if(spec.minShardsManual&&t.isDistributed)effect(t.name+" DN Group",spec.minShards,t.shardCount);
    if (!spec.followReplicaRecommendation) effect(t.name+" 每Group副本",spec.replicaCount,t.replicasPerShard);
    for(const [key,value]of Object.entries(spec))if(/Input$/.test(key)&&typeof value==="string"&&value.trim())checks.push({severity:"unknown",category:"原高级输入重核",object:spec.tenantId+" / "+key,detail:"原文保留；基础引擎使用的手工分布仍参与初算，独立高级评审/证据未自动重新核验。"});
   }
   const roleType=role=>isCnRole(role)?"CN":isDnRole(role)?"DN":isGtmRole(role)?"GTM":role==="管理节点"?"MGR":"UNKNOWN";
   const observation={expected:{CN:data.totalCn,DN:data.dnInstances,GTM:data.gtmNodes,MGR:data.managementNodes},identityComplete:identity.complete,
    product:data.product.label+" / "+data.product.targetVersion,topology:modeLabels[data.mode],groups:data.shardCount,effects,checks,
    tenants:data.tenantPlans.map(t=>({id:getTenantKey(t),name:t.name,cnCores:t.cnCores,cnMemoryGB:t.cnMemoryGb,dnCores:t.dnCores,dnMemoryGB:t.dnMemoryGb,cnBySite:t.cnByAz,groups:t.shardCount,replicas:t.replicasPerShard,plannedSingleCopyTB:t.futureDataTb,plannedTps:t.cnTargetTps??t.plannedTxnTps,plannedQps:t.cnTargetQps??null,plannedDnTps:t.plannedDnTxnTps??null,plannedDnQps:t.plannedDnQps??null,sources:t.businessDemandSources??null,legacySource:t.businessDemandSource??null})),
    hosts:hosts.map(h=>({id:h.id,zone:h.az,roles:h.roles.map(roleType),roleNames:[...h.roles],spec:h.spec?{model:h.spec.model,cores:h.spec.cores,memoryGB:h.spec.memoryGb,disk:formatHostDiskCapacity(h)}:null,audit:getServerAuditStatus(h).status,used:{cpu:h.resourceAudit?.controlResourceUnknown?null:h.resourceAudit?.used?.cpu??null,memoryGB:h.resourceAudit?.controlResourceUnknown?null:h.resourceAudit?.used?.memory??null,diskTB:h.resourceAudit?.diskDemandUnknown?null:h.resourceAudit?.used?.disk??null}})),
    bomRows:plannedBomRows(data)};
   return trial.evaluate(checked,observation);
  }finally{businessTrialReadScope=null;}
 }catch(error){return trial.failure(mapping,error.message||"试算未完成");}
}

// Commit only a freshly recomputed demand copy. Failed rendering restores inputs or withdraws outputs.
function applyBusinessMappingDemand(mapping,trial,ack){
 const api=GoldenDBBusinessDemandApply;if(businessDemandWriteBusy)return api.record(null,{message:"另一次需求应用正在执行，未重复写入"});
 businessDemandWriteBusy=true;let plan=null,saved=null;
 const restoreControls=()=>{for(const x of saved.controls){const e=x.id?document.getElementById(x.id):x.node;if(!e||e.type==="file")continue;e.value=x.value;e.checked=x.checked;e.disabled=x.disabled;}};
 const restore=()=>{businessTenantSpecs=saved.specs;for(let i=0;i<saved.specs.length;i++){const t=saved.specs[i];for(const k of Object.keys(t))delete t[k];Object.assign(t,JSON.parse(JSON.stringify(saved.values[i])));}physicalCalibrationReviewed=saved.physical;tenantIsolationReviewed=saved.isolation;businessDemandApplicationRevision=saved.revision;gtmWindowDrafts.clear();for(const [key,value]of saved.drafts)gtmWindowDrafts.set(key,value);restoreControls();};
 try{
  const context=getBusinessMappingContext(),reviewed=api.review(mapping,trial,context);
  // A failed preflight has no confirmed binding or write plan. Retain only the verified review notice.
  if(reviewed.specialReview)plan={specialReview:reviewed.specialReview};
  const fresh=runBusinessMappingTrial(mapping);if(!fresh.computed)throw Error("最终预检失败："+(fresh.checks?.[0]?.detail||"试算未完成")+"；请重新对照并试算");plan=api.prepare(mapping,trial,getBusinessMappingContext(),ack,fresh);
  const next=JSON.parse(GoldenDBDnMatching.canonical(plan.nextSpecs));
  saved={specs:businessTenantSpecs,values:JSON.parse(JSON.stringify(businessTenantSpecs)),physical:physicalCalibrationReviewed,isolation:tenantIsolationReviewed,revision:businessDemandApplicationRevision,drafts:[...gtmWindowDrafts],controls:[...document.querySelectorAll('input,select,textarea')].filter(e=>e.type!=="file").map(e=>({node:e,id:e.id,value:e.value,checked:e.checked,disabled:e.disabled}))};
  businessTenantSpecs=next;businessDemandApplicationRevision++;
  physicalCalibrationReviewed=false;tenantIsolationReviewed=false;
  for(const [key,value]of gtmWindowDrafts)gtmWindowDrafts.set(key,{...value,reviewed:false});
  render();
  const data=latestDesignData,expected=fresh.summary.expected;
  if(!data||data.reverse||data.totalCn!==expected.CN||data.dnInstances!==expected.DN||data.gtmNodes!==expected.GTM||data.managementNodes!==expected.MGR||getPlanServers(data).length!==fresh.summary.diagnosticHosts||!getPlanRoleIdentitySummary(data).complete)throw Error("重算结果或实际落位与已确认试算不一致");
  for(const t of fresh.tenants){const actual=data.tenantPlans.find(v=>getTenantKey(v)===t.id);if(!actual||actual.cnCores!==t.cnCores||actual.cnMemoryGb!==t.cnMemoryGB||actual.dnCores!==t.dnCores||actual.dnMemoryGb!==t.dnMemoryGB||actual.shardCount!==t.groups||actual.replicasPerShard!==t.replicas||actual.futureDataTb!==t.plannedSingleCopyTB||GoldenDBDnMatching.canonical(actual.cnByAz)!==GoldenDBDnMatching.canonical(t.cnBySite)||(actual.cnTargetTps??actual.plannedTxnTps)!==t.plannedTps||(actual.cnTargetQps??null)!==t.plannedQps||(actual.plannedDnTxnTps??null)!==t.plannedDnTps||(actual.plannedDnQps??null)!==t.plannedDnQps)throw Error("重算后的租户规格/容量与已确认试算不一致");}
  return api.record(plan,{applied:true,revision:businessDemandApplicationRevision,message:"需求已一次性写入并重算。原高级材料保留，旧核验标记已撤销，请重新核验；方案缺口仍须处理。"});
 }catch(error){
  if(!saved)return api.record(plan,{message:error.message||"预检未通过，原参数保持不变"});
  restore();let withdrawn=false;
  try{render();if(!latestDesignData)throw Error("原方案恢复重算未成功");}
  catch{restore();withdrawn=true;invalidatePlanningResult(["需求应用失败，已恢复原参数；原方案重绘仍失败，请修正后重新计算"]);}
  restore();
  return api.record(plan,{parametersRestored:true,resultWithdrawn:withdrawn,message:(error.message||"应用失败")+"；原需求已整体恢复。"+(withdrawn?"当前结果和导出已撤销。":"原方案已恢复重绘。")});
 }finally{businessDemandWriteBusy=false;}
}
