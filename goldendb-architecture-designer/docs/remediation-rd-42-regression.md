# RD-42 回归复验与手工 CN 规格核对

本批修改回归执行器、测试输入和必跑清单。验收日期为 2026-12-07，运行文件沿用 RD-41。

## 可复核结果

- 在浏览器选择 V6 分布式、合成构建和明确的换算依据后，输入单 CN 24 核、384 GB。64 核、256 GB 主机预留 35% 后可用 41.6 核、166.4 GB。单 CN 内存缺口为 217.6 GB。界面及实际下载工作簿均判无法适配。主机适配专项 34 项通过。
- 回归执行器现在将空断言、无效断言和带页面错误的报告记为失败，遇到 JSON 标量仍继续执行后续套件。10 个独立命令行对照用例通过。
- 初跑 232 套，158 套通过、73 套失败、1 套缺历史调研表。补齐旧表与旧解析器后 Excel 兼容性 7 项通过。修复主机预算用例后将它纳入必跑。逐项回读原报告并合并两次补跑，当前必跑 150 套通过，历史探索 10 套通过、72 套待处理。
- 初跑及补跑日志、实际 Excel 和逐套有效状态位于 /Users/xiaoba/Documents/Codex/2026-10-25/referenced-chatgpt-conversation-this-is-an/outputs/GoldenDB-RD42-全量复验-20261206 。逐套有效状态见 effective-results.json 的 batch 和 log。其余失败的根因仍需按用例重现。

## 下一阶段

1. 逐项修复剩余历史回归，先处理 CN 正常负载与中心故障用例的显式产品、构建和标定输入，再核对原断言。
2. 客户 V7 发行清单、同构建厂商支持与 PoC 原件对照。
3. RD-38 真实业务流水和补偿签审。
4. RD-39 已激活桌面 Excel 原生另存回读。

## 待处理的历史用例

| 用例 | 日志初步分类 |
|---|---|
| cn-envelope-ui.mjs | assertion-or-test-execution |
| cn-failover-ui.mjs | assertion-or-test-execution |
| cn-measured-candidates-ui.mjs | assertion-or-test-execution |
| current-candidate-ui.mjs | assertion-or-test-execution |
| deployment-matrix-ui.mjs | assertion-or-test-execution |
| dn-local-ui.mjs | assertion-or-test-execution |
| dn-matching-ui.mjs | assertion-or-test-execution |
| inventory-capacity-ui.mjs | assertion-or-test-execution |
| planned-host-bom-ui.mjs | assertion-or-test-execution |
| planning-feedback-ui.mjs | assertion-or-test-execution |
| planning-field-targets-ui.mjs | browser-wait-or-fixture |
| planning-result-view-ui.mjs | browser-wait-or-fixture |
| rd-e1-delivery-ui.mjs | assertion-or-test-execution |
| rd-e2b2-trial-ui.mjs | assertion-or-test-execution |
| remediation-audit-status.mjs | assertion-or-test-execution |
| remediation-b1.mjs | environment-or-fixture-path |
| remediation-b2-identity.mjs | assertion-or-test-execution |
| remediation-b2-output.mjs | environment-or-fixture-path |
| remediation-b2-topology.mjs | assertion-or-test-execution |
| remediation-b2-xml.mjs | assertion-or-test-execution |
| remediation-b3-cn.mjs | assertion-or-test-execution |
| remediation-b3-growth.mjs | assertion-or-test-execution |
| remediation-b4b-packing.mjs | assertion-or-test-execution |
| remediation-cn-failure.mjs | assertion-or-test-execution |
| remediation-cn-inputs.mjs | assertion-or-test-execution |
| remediation-cn-placement.mjs | assertion-or-test-execution |
| remediation-cn-planning-options.mjs | assertion-or-test-execution |
| remediation-control-fit.mjs | assertion-or-test-execution |
| remediation-data-horizon.mjs | assertion-or-test-execution |
| remediation-dn-data-skew.mjs | assertion-or-test-execution |
| remediation-dn-failure.mjs | assertion-or-test-execution |
| remediation-dn-group-data.mjs | assertion-or-test-execution |
| remediation-dn-group-tps.mjs | assertion-or-test-execution |
| remediation-dn-host-pressure.mjs | assertion-or-test-execution |
| remediation-dn-hotspot.mjs | assertion-or-test-execution |
| remediation-dn-takeover.mjs | assertion-or-test-execution |
| remediation-global-identity.mjs | assertion-or-test-execution |
| remediation-gtm-output.mjs | assertion-or-test-execution |
| remediation-gtm-repack.mjs | assertion-or-test-execution |
| remediation-host-rebuild.mjs | assertion-or-test-execution |
| remediation-identity-capacity.mjs | assertion-or-test-execution |
| remediation-identity-output.mjs | assertion-or-test-execution |
| remediation-input-clarity.mjs | assertion-or-test-execution |
| remediation-instance-fit.mjs | assertion-or-test-execution |
| remediation-layout-feasibility.mjs | assertion-or-test-execution |
| remediation-management-identity.mjs | assertion-or-test-execution |
| remediation-performance-evidence.mjs | assertion-or-test-execution |
| remediation-poc-density.mjs | assertion-or-test-execution |
| remediation-pressure-identity.mjs | assertion-or-test-execution |
| remediation-primary-balance.mjs | assertion-or-test-execution |
| remediation-primary.mjs | assertion-or-test-execution |
| remediation-r07-reserve-status.mjs | assertion-or-test-execution |
| remediation-r08-policy.mjs | assertion-or-test-execution |
| remediation-r13-dn-totals.mjs | assertion-or-test-execution |
| remediation-r14-score.mjs | assertion-or-test-execution |
| remediation-r18a-gtm-expansion.mjs | assertion-or-test-execution |
| remediation-recovery-workspace.mjs | assertion-or-test-execution |
| remediation-resource-boundary.mjs | assertion-or-test-execution |
| remediation-reverse-identity-state.mjs | assertion-or-test-execution |
| remediation-reverse-net-storage.mjs | assertion-or-test-execution |
| remediation-reverse-quota.mjs | assertion-or-test-execution |
| remediation-reverse-storage-demand.mjs | assertion-or-test-execution |
| remediation-role-identity.mjs | assertion-or-test-execution |
| remediation-spec-s01.mjs | assertion-or-test-execution |
| remediation-spec-s01b1.mjs | assertion-or-test-execution |
| remediation-spec-s01b2.mjs | assertion-or-test-execution |
| remediation-storage-capacity.mjs | assertion-or-test-execution |
| remediation-v1-centers.mjs | assertion-or-test-execution |
| remediation-v3c-matrix.mjs | assertion-or-test-execution |
| remediation-w06b.mjs | unclassified |
| review-20260929.mjs | environment-or-fixture-path |
| tenant-input-view-ui.mjs | assertion-or-test-execution |
