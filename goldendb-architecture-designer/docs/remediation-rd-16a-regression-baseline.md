# RD-16a 回归基线、测试入口与续接

2026-11-29。续接 RD-16 完整计划的第 12、13 项，建立可复跑的测试清单，修正历史用例依赖，并重写 TC-03。

## 根因与修订

- **GTM 与故障域正向样例。** RD-C2 的健康路径继承了生产单机房，当前工具按既有项目策略判为阻断。以显式单机房 PoC、3 个 GTM、3 个管理节点复测。四个需要 9 台物理机的共享故障域、供电、选路与控制面样例另显式限制每机 CN，保持原断言的物理失效边界。生产单机房门禁仍由原测试单独验证。RD-C2 等待导入完整资料后再取结果，保留 24 gtm-op/s 及生产准入否的原期望。
- **启动与样本。** 77 个测试从本机写死路径迁移到 Playwright 标准模块或 `PLAYWRIGHT_ENTRY`。已有 `PLAYWRIGHT_MODULE` 的旧入口继续兼容。历史源快照对照可传 `GOLDENDB_HISTORICAL_ROOT`。回归脚本为每个测试保存独立日志与退出结果，并支持归档的 WPS/DRSP 样本及先生成 R9 核心夹具再启动对应浏览器测试。
- **TC-03。** 明确 V6 合成构建、独立 TPS/QPS、两地三中心、2 个 Group 和 5 副本。实际下载的 JSON 和工作簿核对为 10 个 DN，逐组 2+2+1，5 个 GTM、5 个管理节点，生产准入为否。
- **CN 恢复长用例。** 保留逐场景的实际 Excel 下载和内容检查。下载监听先于点击，记录当前文件名、浏览器下载错误与整体耗时，区分单次导出失败和整组时间超限。重复覆盖已有结果的执行方式已取消。 [Playwright 下载文档](https://playwright.dev/docs/downloads)

## 复跑

从工程目录运行。Playwright 可从工程依赖解析，也可通过 `PLAYWRIGHT_ENTRY` 指向已安装的模块。本阶段使用 Chrome。早期脚本通过父目录的固定项目名定位页面，复跑时保持项目目录名为 `goldendb-architecture-designer`。

```sh
python3 tests/run-regressions.py --output /path/to/new-run --fixtures /path/to/archived-fixtures
python3 tests/run-regressions.py --output /path/to/discovery-run --fixtures /path/to/archived-fixtures --scope all
python3 tests/run-regressions.py --output /path/to/gtm-run --suite rd-c2-gtm-capacity-ui.mjs
```

工作簿回存及旧 DRSP 双包取自本批归档的 fixtures，正式现场资料另核。旧调研对照可提供 `GOLDENDB_LEGACY_SURVEY` 与 `GOLDENDB_PREVIOUS_XLSX_PARSER`。历史 Git 和基准文件对照运行在保留对应历史的目录。CN 恢复长用例有独立时间预算，任一单次下载失败按测试失败记录。新运行目录使历史产物无法误计为本次通过。

## 下次续接

先读本批归档中的检查点和逐用例失败清单。RD-16b 建立简化向导的项目数据契约、形态建议与来源标识。历史回归缺口按失败清单并行处理，作为 RD-16e 发布验收的跟踪项。RD-16c 复核 DN 规格候选与历史容量预期的差异。保留 RD-15b5 真实 Lite V7 原件、完整 V7 目标构建及 RD-14l 现场回存验收。
