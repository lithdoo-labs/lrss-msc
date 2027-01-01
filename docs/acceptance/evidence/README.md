# 验收证据索引

[MSC 怪物行为考证](mob-fidelity/README.md)对应[分阶段实施计划](../../architecture/mob-fidelity-plan.md)。含 [079 原档复查](mob-fidelity/probe.py)、[起跳](mob-fidelity/takeoff.md)、[索敌](mob-fidelity/aggro.md)、[跳攻](mob-fidelity/jump-attack.md)、[黑水雷](mob-fidelity/mine.md)、[中毒](mob-fidelity/ailments.md)、[技能与状态](mob-fidelity/status.md)、[八槽三源考证](mob-fidelity/skill-sources.md)、[死亡后继](mob-fidelity/succession.md)、[显示与音效](mob-fidelity/presentation.md)、[旧包兼容检查](mob-fidelity/check-fields.mjs)、[r4](mob-fidelity/candidates.md) 和 [r5 技能候选](mob-fidelity/slots-v3.md)。

[箭神四技能考证与实现](../../architecture/crossbow-research.md)附 [079 原档](crossbow/cms079.json)、[等级](crossbow/levels.csv)、[帧表](crossbow/frames.csv)、[062 指令分析](crossbow/gms062.md)、[寒冰箭缩放与翻转](crossbow/gr2d.md)、[OpenMS 模块对照](crossbow/openms.md)、[接入前基线](crossbow/project.json)、[接入后结果](crossbow/implemented.json)和[候选时序](crossbow/timeline.svg)。[复核脚本](crossbow/verify.py)默认只读。

[神射手四技能考证与双端接入方案](../../architecture/archer-research.md)附 [079 原档](archer/cms079.json)、[全等级](archer/levels.csv)、[画布帧](archer/frames.csv)、[战场模板](archer/mobs.csv)、[062 定位](archer/gms062.csv)、[选敌边界](archer/boundaries.csv)、[模块对照](archer/experiments.json)和[时间图](archer/timeline.svg)。[复核脚本](archer/verify.py)默认只读。[神射手专项回归](../../../tests/regression/archer-skills.test.mjs)用取出的等级参数和弓近攻框检验运行逻辑。

[主教六技能考证与双端接入方案](../../architecture/bishop-research.md)附 [079 资源与场景](bishop/cms079.json)、[全等级表](bishop/levels.csv)、[画布帧表](bishop/frames.csv)、[怪物资格](bishop/mobs.csv)、[062 指令定位](bishop/gms062.csv)和[模块差分](bishop/experiments.json)。[复核脚本](bishop/verify.py)默认只读。主教已由 MSC、世界旅行与 Boss 战共用，安装包测试入口见[产品回归](../../architecture/bishop-research.md#产品回归)。

[MSC 掉落和拾取第一阶段考证](../../architecture/msc-drops-research.md)附 [079 资源摘要](msc-drops/cms079.json)、[OpenMS 样例与 062 边界推演](msc-drops/comparisons.json)、[轨迹表](msc-drops/motion.csv)与[示意图](msc-drops/motion.svg)。[复核脚本](msc-drops/verify.py)默认只读。这组资料不代表 WT 或 BB 已接入掉落系统。

[敛财术与金钱炸弹第二阶段考证](../../architecture/msc-meso-skills-research.md)附 [079 全等级参数](msc-meso-skills/cms079.json)、[画布帧表](msc-meso-skills/frames.csv)、[模块实验与静态推演](msc-meso-skills/experiments.json)、[选物表](msc-meso-skills/selection.csv)、[命中表](msc-meso-skills/hits.csv)及 [MSC 候选时间表](msc-meso-skills/timeline.csv)。[复核脚本](msc-meso-skills/verify.py)默认只读，时间表用于对照未来实现。

[地图传送 MT1–MT7](world-map-travel-mt7.md)汇总目的地校验、调用与异常恢复、桌面和 USB 实测，附[143 个落点](world-map-travel-mt7.csv)、[逐次传送](world-map-travel-rounds.csv)和[暂停恢复采样](world-map-travel-pauses.csv)。

[Start 与大地图 USB 真机回归](game-flow-usb.md)记录两款游戏的菜单、离线、九条市场路线、战斗和异常退出，附[逐轮计数](game-flow-usb.csv)。

[大地图绘制 WM6](world-map-wm6.md)记录四图定位、离线导航和发布回归，附[双产品逐轮计数](world-map-wm6.csv)和[快速切图顺序](world-map-wm6-switches.csv)。

[Start 菜单与地图会话 M7](game-flow-m7.md)记录双产品安装包、100 轮暂停恢复、暂停中退出和发布回归结果。

[MG8 真机性能记录](../mg8-usb-performance.md)及[35 个 USB 采样窗口](mg8-usb-frames.csv)对应版本 `b8afbd68f`。

本轮目录迁移的[最终验收记录](../m1-m8-acceptance.md)和[机器可读 CI 摘要](m1-m8-ci.json)记录提交身份、测试统计、补验及产物 SHA-256。

[历史原件](../../../lrss-msc/evidence/)按原相对路径保存，便于复核旧提交中的哈希、差分脚本和截图。请按记录中的提交和工具版本复验。

- [交付验收表](../../../lrss-msc/DELIVERY-ACCEPTANCE.md)和[交付方案](../../../lrss-msc/DELIVERY-PLAN.md)
- [地图生命周期](../../../lrss-msc/MAP-LIFECYCLE-20261212.md)、[传送准备](../../../lrss-msc/PORTAL-PREPARATION-20261212.md)和[宿主交接](../../../lrss-msc/TRANSFER-HOST-20261212.md)
- [Actor 写入](../../../lrss-msc/ACTOR-WRITES-20261212.md)、[战斗状态](../../../lrss-msc/COMBAT-STATE-20261212.md)和[PWA 启动](../../../lrss-msc/PWA-STARTUP-20261212.md)
- [当前目录迁移进度](../../architecture/migration-progress.md)和[兼容合同](../../architecture/compatibility-contract.md)

[持续区域复测](../mage-area-repair.md)的 [分窗口帧率](mage-area-usb.csv) 与 [72 次输入时间线](mage-area-input.csv) 对应 2026-12-22 工作区构建。ord 为先短按，rev 为先长按。每组页面时钟从采样开始计时，单位为毫秒。crowd 两项目接敌密度不同。
