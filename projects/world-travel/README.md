# World Travel（原 Adventure Island 游戏目录）

正式 source-build 与 Pages 发布采用 M10.4，包含 271 张地图（180 张基础地图和 91 张扩展地图）。本地复核历史版本时，构建和验证都可显式传入 `--m10 0` 选择 180 张基础地图。历史 classic 路线保留 123 图。路线与音频分别见 [M9 计划](design/roadmap/M9-HELIOS-ELEVATOR-PLAN.md)和[音频改造记录](../../docs/architecture/world-travel-audio-plan.md)。

**M11 金银岛扩展**　使用仓库固定的 LoomRealm beta.10 和 271 图基线，分六批新增 234 图。505 图本地候选已生成，默认构建和 Pages 仍为 271 图。两种候选均使用 [V3 安装与更新流程](../../docs/architecture/loomrealm-beta10.md)。见[实施记录](design/roadmap/M11-DELIVERY-STATUS.md)、[分阶段计划](design/roadmap/M11-DESIGN-AND-DELIVERY.md#stages)和[性能标准](design/roadmap/M11-PERFORMANCE-PLAN.md)。

使用下文的 source-build 环境，在构建和独立验证命令后同时追加 `--m11 6` 可选择完整候选。批次 1 至 6 分别对应 282、319、412、443、485 和 505 图。只复查旧版时使用原命令。M11 候选生成到 `dist/m11/native-N/adventure-island/`，不覆盖默认 staging。构建中间件为 `<out>/m11-payload.json` 及同级 `m11-payload.objects/`，必须一同保留。在本目录运行 `node scripts/m11/verify-capacity.mjs <out>/m11-payload.json` 可只读复核容量。

### 暂停菜单

按 Start 或 Enter 暂停，默认选中左侧「角色配置」，右侧为「地图导航」。左右选择，South（Z）确认，East（X）、Esc 或点击遮罩取消。也可以直接点击按钮。关闭功能页直接回到游戏，确认传送后前往目标地图。

地图导航优先定位当前场景，没有匹配点时默认显示「冰峰雪域」。按 RB（E）依次查看「时间停止之湖」「时间塔最底层」「水下世界」并循环回到第一项。LB（Q）反向切换，也可以点选标签。M11 候选会按已安装内容追加「金银岛」「诺特勒斯号」「林中之城与地下区域」。方向键选点，按住 South（Z）600 毫秒传送或切换子图。按 East（X）或点右上角关闭。

### 角色配置

从暂停菜单选择「角色配置」，或点击游戏右上角的按钮直接进入。上下选择配置行，左右切换档位，也可以点击箭头。按 Start、Enter、Esc、点 × 或遮罩均保存。自由市场内立即应用，在其他地图修改时等下次回到自由市场再生效。

- 角色默认选择拳手。左右切换 15 个职业，预览会同步显示装备和技能图标。
- 移动速度可选 100%、110%、120%、130%、140%。跳跃力可选 100%、105%、110%、115%、120%、123%。变身沿用所选数值。
- [角色配置](../../docs/architecture/settings-split.md)保存在当前浏览器中，与 Boss Battle 分开。职业配置见 [WT2](../../docs/architecture/avatar-configuration.md#wt2-龙骑士普通地图战斗)，双游戏同源预览和 Android 真机验收见 [WT3](../../docs/architecture/avatar-configuration.md#wt3-双游戏回归)。

### 操作与变形

拳手从 [skills.json](content/skills.json) 读取三种形态的技能，修改后需要重新构建。South（键盘 Z）固定跳跃，West（键盘 C）优先解除异常，没有可解除的异常时拾取附近一件物品。标准手柄使用 LB、RB 肩键攻击，LT、RT 和键盘左 Shift、左 Ctrl 预留。

封印、黑暗、虚弱、眩晕、诅咒、中毒、减速分别计时。任一异常生效满 **1 秒**，画面顶部会提示“按 C 键解除异常”。新按一次会同时解除所有已满 1 秒的异常，刚中的异常继续计时。提前按住不会自动解除。解除不会恢复已被驱散的增益，也不会撤销驱逐或清除地图上的雾区。 虚弱生效期间不能起跳或下跳，已经离地的动作继续，解除或到期当步恢复跳跃。

[侠盗](../../docs/architecture/chief-bandit-plan.md)用 North（键盘 V）开启敛财术，落叶斩和回旋斩命中时逐段判定掉落。等财物落地，面向它们再按 V 即可关闭敛财并引爆。普通击杀不额外掉落。也可在仓库根目录用 `npm run preview:drops` 进入[自由市场掉落测试场景](../../docs/architecture/msc-field-drops.md)。

侠盗按 East（键盘 X）隐身，再按一次现身。现身时，当前面向的[暗杀判定框](../../docs/architecture/chief-bandit-plan.md#暗杀)内有可攻击的怪物就对一只施放暗杀，框内无目标就直接解除。隐士仍只切换隐身。

隐士使用多重飞镖（RB / E）时，前方 0～400 px 内最多命中六个目标。飞镖仍从身前 65 px 飞出，受击框伸入这段近身范围的目标在出镖时结算，其余按飞行时间结算。三连环光击破（LB / Q）遇到近身目标仍改为普通刺击。趴下时两招都使用趴刺。

[船长](../../docs/architecture/captain-plan.md)在地面和水中都能按 X 武装，换图后继续保持，手动再按一次 X 解除。两种形态都能按住 V 蓄力，松开时向当前面向投弹。蓄力一秒达到最远距离，继续按住不会自动投出。蓄力只影响弹道，炸弹碰到地形时才选取爆炸范围内的怪物。

下表与角色面板使用控件组件的逻辑键名，N 和 E 分别表示上面键和右面键。

| 当前形态 | E | N | LB | RB |
|---|---|---|---|---|
| 龙骑士 | 突进 | 龙咆哮 | 无双枪 | 枪连击 |
| 拳手 · 普通 | 半月踢 | 超人变形 | 百裂拳 | 升龙连击 |
| 拳手 · 超人变形 | 贯骨击 | 超级变身 | 碎石乱击 | 光速拳 |
| 拳手 · 超级变身 | 潜龙出渊 | 恢复普通 | 索命 | 金手指 |
| 奇袭者 · 普通 | 贯骨击 | 开启能量 | 回马 | 升龙连击 |
| 奇袭者 · 能量 | 鲨鱼波 | 关闭能量 | 能量爆破 | 超能量 |
| 冰雷巫师 | 快速移动 | 冰破魔兽（开关） | 落雷枪 | 冰咆哮 |
| 火毒巫师 | 快速移动 | 致命毒雾 | 末日烈焰 | 火毒合击 |
| 炎术士 | 快速移动 | 火牢术屏障 | 火柱 | 火风暴 |
| 主教（无圣龙） | 快速移动 | 召唤强化圣龙 | 圣箭术 | 群体治愈 |
| 主教（圣龙生效） | 快速移动 | 取消强化圣龙 | 光芒飞箭 | 圣光 |
| 神射手 | 暴风箭雨（按住） | 飞龙冲击波 | 箭雨 | 箭扫射 |
| 箭神 | 穿透箭（按住蓄力，松开发射） | 冰凤凰（开关） | 升龙弩 | 寒冰箭 |
| 隐士 | 隐身术（开关） | 影分身 | 三连环光击破 | 多重飞镖 |
| 侠盗 | 隐身术 → 暗杀 | 敛财术 → 金钱炸弹 | 落叶斩 | 回旋斩 |
| 船长 | 武装 | 投弹攻击 | 迷惑射击 | 三连射杀 |
| 船长武装 | 解除武装 | 投弹攻击 | 急速射 | 重量炮击 |
| 魂骑士 | 虎咆哮 | 斗气集中 | 群体攻击 | 强力攻击 |
| 魂骑士开启斗气 | 灵魂突刺 | 零球解除，有球施放恐慌并关闭 | 灵魂之刃 | 轻舞飞扬 |
| 圣骑士 | 磁石 | 烈焰钝器 | 群体攻击 | 强力攻击 |
| 圣骑士附魔 | 磁石 | 切换附魔或解除 | 属性攻击 | 连环环破 |
| 英雄 | 开关终极斧 | 斗气集中 | 群体攻击 | 强力攻击 |
| 英雄开启斗气 | 稳如泰山 | 解除斗气 | 气绝斧 | 狂乱之斧 |

魂骑士与英雄的斗气都不会倒计时，开启后即使零球也会切换技能。英雄开启斗气会关闭终极斧。稳如泰山消耗全部斗气，每球换取 5 秒、最多 50 秒的抗击退效果，解除斗气后继续计时。圣骑士按 V 在火、冰、雷、圣与无附魔之间循环，附魔持续到切换、解除或被驱散。两种状态都能按住 X 蓄力，松开使用磁石。

[神射手](../../docs/architecture/archer-research.md)可在地面或水中射箭。箭雨攻击身边最多六只怪。箭扫射的四行伤害合计一次有效攻击。飞龙冲击波可推开普通怪，受地图限制。按住 X 时角色锁定朝向，松开后可以立即移动，已发出的箭继续飞行。近身时除箭雨外会改用弓挥击。

[箭神](../../docs/architecture/crossbow-research.md)用 Q 发动升龙弩，攻击身前身后最多六只怪。寒冰箭命中后向附近扩散，最多攻击六只。按一次 V 召唤冰凤凰，再按一次取消。凤凰跟随换图，每轮独立攻击最多四只怪。寒冰箭和凤凰可分别冻结符合条件的普通怪 3 秒和 2 秒。穿透箭轻点可打一只，每蓄力 0.4 秒增加一只，满 2 秒可贯穿六只，继续按住会等到松手才发射。贴身使用寒冰箭或穿透箭时可能改为近击。

[主教](../../docs/architecture/bishop-research.md)按一次 V 开启强化圣龙，松开保持，再按一次取消。圣龙不会自动到期，换图继续跟随。切换时，已施放的技能继续，需松开肩键再按才能发动另一招。群体治愈可空中施放，单人模式保留自疗动画，最多攻击五只亡灵。

拳手每按一次 N 前进一档，按普通 → 超人变形（1100）→ 超级变身（1101）→ 普通循环。奇袭者用同一键直接开关能量。两种状态均无倒计时，同职业换图保留，被驱散或换职业后清除。换图清掉蓄力、攻击和选敌，保留剩余冷却。旧里程碑回放保留旧按键。

贯骨击按住 E 蓄力，能走动和转身。1 秒蓄满后继续按住，松开才向当前方向出拳。选中目标时贯骨击前冲、回马后滑，两招共用位移恢复期。空挥不移动。升龙连击的 1140 ms 动作结束即可再次施放。

正式包支持按住肩键重复施放。松开、换图或变形结束后需要重新按下。拳手普通状态允许跳跃时出招，变形攻击限地面。枪炮起手时锁定目标，后续不补选。各职业按技能的目标与段数限制同时显示的伤害数字，伤害和死亡计数独立结算。

龙骑士可在空中使用无双枪和枪连击。无双枪最多攻击 6 个目标。枪连击最多攻击 3 个目标，每个目标显示 3 段伤害。龙咆哮和突进限地面，最多攻击 15 个目标。龙咆哮从起手起使角色眩晕 2 秒。突进命中并造成正伤害时才会带动角色前进，推动可移动的普通怪物。地图禁止移动技能时无法突进。

| 技能 | 攻速 6 的时间表（ms） | 行为 |
|---|---|---|
| 半月踢、百裂拳 | 360、240 | 分别最多 6 个、1 个目标 |
| 升龙连击 | 420、780 | 两拳锁定同一目标，合计一次有效施法，额外冷却为 0 |
| 回马 | 480 | 攻击身后最多 3 个目标，符合条件的普通怪眩晕 1 秒 |
| 贯骨击 | 松开后首个模拟步 | 前方最多 3 个目标，蓄力时间不改变位移距离 |
| 潜龙出渊 | 840、960、1080 | 最多 6 个目标，按距离分组，每人一次 |
| 能量爆破 | 180 | 近身最多 3 个目标 |
| 超能量、鲨鱼波 | 分别为 810、540 | 发出连锁弹或直线贯穿波，到达时判定，最多各 6 个目标 |
| 碎石乱击 | 1380、1450、1520、1590、1660、1660 | 按方向排列，每个目标一击。每步探测 55 px，最多五步 |
| 光速拳 | 450、720、990、1260、1620、2070 | 需要目标，角色短距离前移。三条受击特效从首拳开始，动作后再等 800 ms |
| 索命 | 270 | 命中后牵引可移动目标，停靠距离按怪物帧原点加 45 px 估算 |
| 金手指 | 0、300、690、1080、1380、1590、1800、2010 | 首段由首次模拟步消费，八段合计一次有效施法 |

事件在第一个到达期限的 20 ms 模拟步生效。索命和金手指对每个目标的首次正伤害触发 1 秒眩晕。光速拳末两拳沿用项目推演值，碎石乱击和金手指的时间表参考 GMS062。空中准入、特殊位移和控制效果仍待 CMS079 实机核对。变身切换及攻击判定的资料见[拳手与奇袭者取证](../../docs/architecture/brawler-striker-research.md)。

两个项目构建完成后，可在仓库根目录运行 `npm run test:skills`。见[12 个技能的实战记录、复现步骤和证据边界](../../docs/acceptance/msc-skill-feel.md)。

### 默认角色

正式构建从 [initial-avatar.json](content/initial-avatar.json) 读取 World Travel 的角色和装备，在所有地图使用同一套外观。修改后需重新构建。连身衣占用上下装，透明指节 `1702190` 无可见图层。披风为粉红郊游包 `1102073`，手套为爱心手套 `1082162`。构建报告的 `steps.initial-avatar` 列出已生成和透明的部件。

### 音频构建与检查

根目录的 `npm run build` 会先构建共享组件和 Travel，再生成 Battle。需要固定版 WZ 解析器和 `source-assets/cms079` 归档。源构建根据最终地图与模板自动生成音乐及音效清单。浏览器限制自动播放时，可按键或触摸激活。换图时同曲续播，另一首曲目从头开始播放。

- 默认 `WORLD_TRAVEL_AUDIO=full`。设置为 `music` 仅打包 BGM，`off` 关闭声音并恢复明文地图。关闭声音后仍可用 `WORLD_TRAVEL_COMPRESS=1` 单独验证压缩。每次改变设置均需重新构建。
- 在本产品目录运行 `node --test test/audio-assets.e2e.test.mjs` 检查 full 包的所有声音与 PCM 成本。运行 `node scripts/m9/verify-browser.mjs --audio` 验证同曲往返，`--audio-combat` 验证实际受击音效。两个独立起点测试的产物位于 dist，正式 staging 不受影响。
- `.work/source-build/out/` 中的 `audio-coverage.json` 列出每个资源和静音原因，`audio-budget.json` 与 `field-codec-audit.json` 记录包体成本。

### 运行入口

原游戏现在是默认入口：从仓库根执行 `npm run build`、`npm run dev`，打开 `http://127.0.0.1:4173/`。初始自由市场移除了左侧五幅相框，保留其余 6 个 NPC 和原规则；没有增加 HP、固定伤害、替代怪物或自动复活玩法。

组件源码、测试与 classic 产物位于 `src/presentation/components/`。原主循环接入 `src/simulation/` 的 Handler，复用原地面、水域和绳梯算法。新旧代码共用原内容的对照脚本为根目录 `tools/verification/compare-original-game.mjs`。详见 [修复与验证记录](../../lrss-msc/REPAIR-20261212.md) 和 [组件归属](../../msc/README.md)。

正式构建读取 `content/test-hub/baseline/` 的校验快照与 FSDB；不再要求 `.work/m87-dr07/...` 归档。被否决的双图试验已封存到根目录 `archive/rejected-lrss-pilot/`，原 `/play`、`/lrss` 入口停用。包名、appId 和发布路径仍为 `adventure-island`。

当前共享子模块位于仓库根目录下的 `frameworks/loom-realm/`，版本以 `HEAD:frameworks/loom-realm` 为准。从产品目录执行 `npm ci --prefix ../../frameworks/loom-realm` 安装框架依赖。

以下内容是原游戏历次实现资料，日期、阶段数字和旧相对目录属于当时记录，不代表本次改造完成度。

# Adventure Island 游戏资料

> **2026-12-11 当前测试入口：自由市场。** 最下排1/2/3号门分别双向连接天空之城、雪域集市、水下世界，左侧旧入口已移除；完整包123图，保留M8.7 NPC与M8.6战斗能力。运行`npm run pwa:staging`、`npm run pwa:verify`、`npm run pwa:serve`，打开`http://127.0.0.1:4173/pwa/adventure-island/`。构建依赖已验收本地M8.7归档，详见[实施与验证](design/architecture/FREE-MARKET-TEST-HUB.md)。下文阶段说明保留历史时点。

> **2026-12-10 M8.6 本地 CLOSED，未发布。** DR-07、DR-08 已在同一安装包验收。 122/122 张地图已正式准入，最终本地包的 7,503 个组合全部通过预算。召唤采用四帧、每帧 100 ms 的项目规则。各阶段正文保留当时结论，最新状态、回归和同包 PWA 证据见 [M8.6 最终验收](design/architecture/M8.6-FINAL-ACCEPTANCE.md)。

Adventure Island 是基于 LoomRealm 的 CMS079 风格客户端项目。当前正式入口位于游戏项目目录：`game.json`、`launch.*.json` 和 `presentation.json`；`base → adventure-map` Subsystem 负责输入、Field、Movement、Camera 和 Portal，Renderer 通过 `ms-*` Custom Elements 呈现地图与人物。`cms-actor` 仍注册用于历史兼容回归。

2026-12-09 阶段进展：M8.5 已完成范围内验收；M8.6 分支 `codex/m8.6-design-implementation`、基线 `9841bfea`，前三步合同、[DR-01 源 staging](./design/architecture/M8.6-SOURCE-CONTENT-IMPLEMENTATION.md)及[DR-02 隔离派生/兼容/资源闭包](./design/architecture/M8.6-DERIVED-PLAN-AND-CLOSURE-IMPLEMENTATION.md)子工作已核对。候选覆盖 122 图/68 模板，[九条技能已完成隔离实现](./design/architecture/M8.6-REFERENCE-SKILL-IMPLEMENTATION.md)，v2 为 14 采用、8 禁用。完整隔离候选已合并 15 条绑定，122 图均通过每图源图像预算。DR-01 仍待召唤效果原版映射；DR-01/02 仍 OPEN，[DR-03 隔离选技、控制和返图快照已验证](./design/architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr03-implementation)，[DR-04 已验证控制移动和三类入伤仲裁](./design/architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr04-implementation)，[DR-05 已验证技能 Canvas 绘制与资源准备](./design/architecture/M8.6-RENDER-AND-IMPLEMENTATION-CONTRACT.md#dr05-implementation)，DR-06 已在正式 Controls 验证 [126/1 减速](./design/architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-slow)、[123/1 眩晕](./design/architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-stun)和 [120/1 封印、起手特效与移动](./design/architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-seal)。[126/2 水中减速与 123/8 眩晕](./design/architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-water-controls)也已验证，五条控制绑定全部通过正式 Controls，[水图 140/4 物理免疫和 127/3 驱散](./design/architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-water-support)已通过正式 Controls，[其余八条主动绑定](./design/architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-remaining-bindings)也已验证，DR-06 主动绑定进度为 15/15，[跨状态组合总验收](./design/architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-combinations)已完成，DR-06 正式主循环与地图事务 CLOSED。2026-12-10 已推进 [DR-07 安装包与本地 staging 回归](./design/architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr07-installation-regression)。 [v5 全图成本核算](design/architecture/M8.6-DR07-PUBLICATION-COSTS.md)已完成，[320 张交接候选](design/architecture/M8.6-DR07-PUBLICATION-COSTS.md#handoff-320)已验证双向提交与回滚，7,503 组共享技能缓存均在限额内，DR-07 仍 OPEN。**M8.7 NPC 地图渲染（含头顶状态，不含交互）**仍为计划；见[M8 路线图](./docs/roadmap/M8-FIVE-PHASE-PLAN.md)与[接续计划](./design/architecture/M8.6-M8.7-EXTENSION-PLAN.md)。

## 当前实现（2026-11-29）

- PWA 从 `scripts/wz_fsdb/village-walk-map-ids.txt` 读取发布地图清单，当前共有 **122 图**，构建时逐图生成 FieldPlan；M7.8 文档中的四图是 2026-11-28 的验收集，不是当前发布总数。
- 已实现地图 Back type 0–7、统一世界排序、局部 Canvas、纸娃娃、权威移动和 Camera、Portal 往返，以及 PWA 全屏安装和 Android TWA 发布配置。
- 已知边界：Obj `flow=2/3` 的独立视觉模式仍不支持；村庄地图发布门允许带明确诊断发布。原版 CMS079 `+0x98` 方法体、完整像素等价性与组件 ABI 均未获批准或取证。
- 用户已手动验证当前产品体验。历史 M7.8 测试、预算和 30 分钟 soak 只证明对应日期与范围；最新 HEAD 的自动化发布资格应以该提交的 CI/测试结果为准。

当前状态与证据边界见 [设计入口](./design/README.md) 和 [路线图](./design/roadmap/IMPLEMENTATION-ROADMAP.md)。LoomRealm 的版本以当前 `HEAD:loom-realm` gitlink 为准；本次文档更新时为 `a772970705edaf428a11d45f1c294bc57fab2bc6`。

## 目录与验证

| 路径 | 用途 |
| --- | --- |
| `design/` | 当前设计入口、路线图、候选契约和有日期的验收证据 |
| `systems/adventure-map/`、`components/ms-*/` | 正式 Field 业务与视觉实现 |
| `scripts/pwa/`、`../../delivery/android/twa/` | PWA 构建、安装壳和 TWA 配置 |
| `components/cms-*/`、`apps/pwa/`、`apps/hostra/` | 旧组件与隔离的 smoke 夹具 |
| `research/` | CMS079 研究证据；不自动成为产品接口或批准记录 |

```powershell
npm.cmd ci --prefix ../.. --no-audit --no-fund
npm.cmd ci --prefix loom-realm --no-audit --no-fund
npm.cmd test
npm.cmd run pwa:bundle
npm.cmd run pwa:staging
```

根测试包含正式 `ms-*` 路径及旧兼容回归；Chromium 和 PWA 端到端门见 `.github/workflows/pwa-ci.yml`。以上命令是复现入口，不表示当前环境已全部通过。
