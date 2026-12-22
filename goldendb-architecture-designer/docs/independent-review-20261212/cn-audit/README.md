# 第十八轮 CN 失效核对

2026-12-18 已把 R18B 的双表核对、三张失效审计表和单元测试放入项目。运行时依赖 Python 3.10+ 和 openpyxl 3.1。核对程序只读输入文件，不覆盖旧结果。

从本目录执行以下命令。

    python3 -m unittest discover -s tests -v
    python3 cn_host_review.py 完整.xlsx 精简.xlsx 核对结果.xlsx --policy shared --browser shared.json

独占用 isolated。没有网页 JSON 时省略 --browser 和文件名。仅按清单复算时可省略全部选项。--audit、--policy、--browser 任一选项会开启联机 TPS 和 QPS 双指标严格核对。含排除项、跑批或不明确的实例身份时须另行核对。结果不证明现场容量、切换或生产放行。

## 第二十一轮设备核对

完整审计工作簿的「CN设备核对」按情景和主机分别核对网卡与整盘。独立程序检查设备数、区间连续性、收发或读写汇总指标是否成对、设备均值之和与同区间主机峰值的关系，并与「CN失效观测」中的最大值交叉核对。每类设备须覆盖全部幸存主机，或列明未评估原因且不带数值。没有单机失效情景时保留空表。旧版三表和四表按原范围复查。

工作簿不含完整原始计数器，无法仅靠导出反算现场数据或证明最后一个区间确实到达采集终点。样例包中的 cn-host-loss.xlsx 仅含五张专项表。命令行核对完整交付时，请使用 exports 下成对的完整、精简文件。

## 第二十轮观测核对

2026-12-19 起，完整审计表新增「CN观测核对」。按情景核对失效主机与全部幸存主机的对应关系，不允许跨情景拼接观测。一个情景的任意主机缺项时，整组匹配数为 0。若核对表引用存在但表被删除，程序拒绝通过。第十八、十九轮三表导出仍按旧版范围复查，结果标注“旧版未提供”。合成样例只验证程序逻辑。

## 重跑四租户用例

从项目根目录执行。需要 Node 22、jsdom 和上述 Python 环境。若 jsdom 位于其他目录，可将环境变量 JSDOM_PATH 设为已安装模块的绝对路径。历史样例只使用第十七轮归档及仓库自带测试数据。每次使用新目录，避免覆盖原件。

    audit=docs/independent-review-20261212/cn-audit
    work=$(mktemp -d)
    python3 "$audit/prepare-history.py" "$work/history"
    node "$audit/run-dom.cjs" . "$work/exports" "$work/history"
    python3 "$audit/check-exports.py" "$work/exports"

第二条测试命令中的点可换成已解压的离线包根目录。省略最后的历史样例目录时只核对分页、调节和两种导出。模拟页面读取应用生成的工作簿字节，未测量排版或系统下载。历史包用例用改名的完整原件、精简原件及修改了风险水位表 B3 的副本作对照。合成数据只检验识别逻辑。

## 实际浏览器

在可启动 Chrome 的环境用 Playwright 运行 tests/rd-12a-delivery-sites-ui.mjs，将 REMEDIATION_TEST_OUTPUT 指向新目录。通过后，分别将 390、875、1440 传给下面命令。每次都对照独占和共享两组工作簿，要求页面宽度记录有效且没有横向溢出。

    python3 "$audit/check-exports.py" "$REMEDIATION_TEST_OUTPUT" --width 390

此处的 44 条不足和 96 条指标仅适用于上述同城双中心、每中心四租户 6、6、5、7 个 CN 的测试样例。其他项目请使用 cn_host_review.py。

## 第四十六轮逐机同窗复核

在专业页的「校验与交付」展开「CN 单机失效影响」。完整工作簿新增「CN同窗明细」。双表复核时仍从服务器清单复算每台主机失效后的同中心承载，兼容带「计算接入」的实例名称。完整表含「组件实例」时，另按主机、中心、显示名和实例 ID 核对 CN 归属。

同窗明细按情景、失效主机、幸存主机和运行范围核对，逐项重算区间极值。内存取最低值。独立程序同时对比设备分段、主机峰值、受影响租户和规划净盘。旧版未提供该表时，报告会写明缺项。没有演练记录时，明细只显示表头，未测量的值不计为零。净盘的规划预算、IOPS、吞吐和现场净盘余量不能互相替代。

在项目根目录复测。使用安装了 openpyxl 的 Python 3.10 以上环境，并配置 JSDOM_PATH。

```sh
D=docs/independent-review-20261212
W=$(mktemp -d)
unzip -q "$D/GoldenDB-双页组网设计-第四十六轮-20261221.zip" -d "$W/release"
REMEDIATION_TEST_OUTPUT="$W/focused" node tests/cn-host-loss.cjs
node "$D/cn-audit/run-dom.cjs" "$W/release" "$W/exports"
python3 "$D/cn-audit/check-exports.py" "$W/exports"
(cd "$D/cn-audit" && python3 -m unittest discover -s tests)
node "$D/cn-audit/host-windows-browser.cjs" "$W/release" "$W/focused/window-checks.json"
echo "file://$W/release/check-cn.html?inputs=all"
```

最后一条输出的是临时检查页。用 Chrome 打开后核对两种策略、10 行合成读数和四种容器宽度。检查页只使用本次测试生成的 JSON，不能导入客户数据。用例不依赖第十七轮历史文件。旧版 prepare-history.py 需搭配旧版 rd-21-frozen-delivery.cjs，当前版测试中有第十七轮尚未支持的恢复窗口断言。
