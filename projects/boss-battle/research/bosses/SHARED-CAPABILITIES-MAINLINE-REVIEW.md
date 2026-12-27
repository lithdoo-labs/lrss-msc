# 闹钟与鱼王公共能力复审 · 主线会话、独行客与掉落

[实施方案](SHARED-CAPABILITIES-PLAN.md) · [27 项任务](SHARED-CAPABILITIES-TASKS.md) · [Q1–Q19 定案](CONFIRMED-RULES.md) · [上轮开工复审](SHARED-CAPABILITIES-READINESS-REVIEW.md) · [本轮代码基线 fc046e467](https://github.com/lithdoo-labs/lrss-msc/commit/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1)

**已具备从第 0 阶段 T01 开工的条件。T01 还没有通过，暂不能启动公共代码改造或闹钟专属开发。** 主线已具备可复用的会话、独行客、掉落和拾取实现。新战斗类型会跳过独行客的飘字扩容，现有首次选敌、敛财和回城时序也不能直接沿用。建议把以下补验分配给原任务，不增加阶段或第 28 项任务。

本轮核对了 GitHub 的 `main`、本地 `main` 和独行客工作树，三者均为 `fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1`。这与上次更新方案时记录的主线相同，本轮补充了代码路径和实测证据。文档工作树仍在 `4eede47a2`。源码链接固定到复审提交。没有修改运行代码、测试代码、原方案、任务表或产品规则。

## 1. 开工判断与处理顺序

| 优先级 | 影响范围 | 复审判断 | 最迟处理时点 |
|---|---|---|---|
| 先处理 | T01 | 两个工作树的提交相同，已有产物不同。六职业包可验证新宿主，所在工作树缺少 Boss 素材审计输入。需有一套能从来源重建到回归的记录 | T01 通过前。之后 BB 做 T02，MSC 可并行做 T12 |
| 高 | T03、T09、T25 | 新类型跳过独行客飘字扩容，实测 7 个输出位无法显示 30 行，会抛错 | T03 明确配置入口，T09 验真实结算，T25 复核上限 |
| 高 | T05、T08–T10、T18 | 三种独行客攻击的首次受理、跨生命锁定、空框与正伤害派生存在遗漏。敛财发生在最终扣血之前 | T02 记录反例，T10 前打通生命与结算。T18 用真实待爆状态复验 |
| 高 | T06、T10、T21–T24 | 合法回城受理到全黑之间仍可推进。敛财图标通知异常可使已提交的会话退出，或把已生效的切换报成失败 | T06 定义冻结范围，T10 验提交边界，T22、T24 补真实会话和提示 |
| 中 | T13–T15、T19、T23–T27 | 拾取和解除优先级已有实现。仍需覆盖同拍技能、增益到期、隐身、掉落归属、金钱炸弹和动态节点压力 | 各责任项先验，T27 联合复跑 |
| 产品范围 | Q1、Q3、Q7、Q9、Q10 | 五职业调校样本和六职业可玩性需分开。Q3 现有白名单不含独行客，Q9 缺少该职业的鱼王分类 | 不阻塞 T01。若扩大驱散清单，在 T14–T15 前明确。鱼王分类最迟 G6 前明确 |

[六个阶段与 34 项能力](SHARED-CAPABILITIES-PLAN.md#L181-L192)归属完整。[任务图](SHARED-CAPABILITIES-TASKS.md#L18-L28)无环、无遗漏节点，T27 可追溯到其余 26 项。**T26 仍等 T19、T22、T23，T27 仍等 T19、T24、T25、T26。** 闹钟第 3 阶段须有 G5 清单和 T27 实测。鱼王 G6、G7、双侧资源和时长不前移。跳跃与扎昆物魔分类仍独立跟踪。

## 2. 同一提交下的产物与测试入口

| 检查项 | 主工作树 | 独行客工作树 `722c` |
|---|---|---|
| 源码和子模块 | `fc046e467`，Loom `64631a656` | 相同，受审代码未发现未提交改动 |
| 已有安装包 SHA-256 | `905f77bd162e32eee5ee3b5a39f30032446c1e643d08fbc81a65d8f9ab5bbb49` | `ff4e1beefb5cf8c800922d387b85dcf23a10ef77814fec034950aa3170bb5acb` |
| 构建报告 | 2,651 条内容，非音频 69,683,109 字节，符合[旧包记录](baseline.json#L1-L16) | 2,771 条内容，非音频 70,558,619 字节。技能缓存配置 135,442,736 字节、751 项 |
| 包内代码及内容 | 仍为旧宿主。缺 `game-session.mjs`、`pickpocketMs`、`banditLanes` 等标记 | 包内有会话、敛财、散落、金钱炸弹和飘字扩容。五图均有掉落资源且无预设掉落批次，时间塔和洞穴仍为空场 |
| Boss 素材单测 | 有既存 `.work/boss-assets/boss.json`，两项通过 | 直接运行时报 `ENOENT`。现有包与其他测试可用，不能据此认定素材审计已经通过 |

[新版宿主与第 13.7 节](SHARED-CAPABILITIES-TASKS.md#L385-L396)对本次目标提交**已经适用**。T01 应在选定树的 `projects/boss-battle` 下按[脚本](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/package.json#L7-L18)分别执行 `npm run test:boss`、`npm run test:skills` 和 `npm run build`，再以同轮包跑 BB、会话、共享流程、掉落及浏览器回归。缺文件发生在单独调用测试文件时，不能据此断言正常的 `npm run test:boss` 会失败。检查包内模块、行为和内容清单，保留输入与摘要。T27 再以交付候选重建并对照 T01。

[安装预算](SHARED-CAPABILITIES-PLAN.md#L194-L200)中的 66.455 MiB 是旧基线。六职业已有包约 67.290 MiB，增加约 0.835 MiB。若只沿用两场 PNG 增量 14.093 MiB，粗估约 81.38 MiB。需重算跨包去重，72 MiB 仍为提示线。这一估算不能替代合包或设备峰值。

## 3. 直接影响接入的代码与实测

### 3.1 新类型没有分配独行客所需飘字位

[构建](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/scripts/boss-plan.mjs#L211-L222)默认最多给 7 个输出位并单独保留 1 个入伤位。[configureEncounter](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/game-settings/encounters.mjs#L48-L69)只处理甲板和祭台，其他类型会在 `banditLanes` 之前返回。[预算审计](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/scripts/skill-budget.mjs#L21-L42)也只在甲板核对这套职业容量。原计划已区分 [首拍 9 行、下一拍再排 1 行](SHARED-CAPABILITIES-TASKS.md#L225)和独行客 30 行用例，遗漏的是**新场配置如何进入扩容分支**。

复用六职业包甲板模板，将两组都固定为 8 槽和独行客配置，以现有隔离控制器 `formation` 模拟新类型，与甲板对照。给 6 个目标各 15 段，每段 4,000。调用 [settle 和 displayDamage](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/boss/combat.mjs#L286-L411) 计算。

| 输入 | 输出位 | 实测 |
|---|---:|---|
| 已登记甲板，8 槽 | 42 | 合并为 30 行，正常结算 |
| 测试类型 `formation`，8 槽 | 7 | 抛出 `insufficient bomb damage lanes` |
| 42 个输出位加 1 个入伤位，另试第 44 个节点 | 43 个节点合法 | [MSC 整树校验](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/presentation/components/ms-field/src/validate.mjs#L1272-L1299)拒绝第 44 个 |

建议 BB 在 T03 把关卡配置和职业容量分开。对已注册且带数字声明的战斗，在绑定场景代次前按可用槽位计算 `5 × min(6, 槽数) + 12`，普通职业仍走各自策略。T09 用隔离类型实测 1、2、4、6 及更多槽，对应独行客输出位 17、22、32、42、42。加 1 个入伤位仍不超过 43。另测 30 行与两组六段残留并存、显示尾波、入伤、切图及拒绝重放。T25 对照真实节点数与预算，不提高 MSC 上限。关卡正式登记仍推迟到第 3–5 阶段。

### 3.2 首次锁定需要覆盖三条独行客路径

[现有循环](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/runtime.mjs#L189-L276)受理后才执行玩家移动和怪物步进。[技能入口](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L55-L124)对落叶斩检查目标与落点，对金钱炸弹另存锁定掩码。第 13.4 节仅用拳手光速拳不足以覆盖这三条路径。

在甲板隔离样例把首只怪物放到 `(310,166)`，2,000 ms 出生，玩家在 `(240,161)` 附近落地并面向右。金钱炸弹另给一件已落地财物和有效敛财术。两组分别在出生当拍和后一拍新按，结果如下。

| 技能 | 2,000 ms | 2,020 ms | 新场验收 |
|---|---|---|---|
| 落叶斩 `4211002` | 未受理，位移 0 | 锁 1 个，前移约 200 px | 有当拍目标且落点合法才受理。目标空、无支撑或落点受限时不得穿越。受理后目标失效不回滚已完成的位移 |
| 回旋斩 `4201005` | 已出招，锁 0 个 | 锁 1 个 | 可空挥。出生、出壳首拍用有效几何。旧锁失效不得改指后继 |
| 金钱炸弹 `4211006` | 财物已预留，锁 0 个 | 财物已预留，锁 1 个 | 财物预留和目标锁定分别判断。同拍转向用新方向，无财物也允许空放，释放时不能重选 |

以上是旧场时序对照。新场按[当拍规则](SHARED-CAPABILITIES-TASKS.md#L210-L216)检查出生、入壳、出壳、死亡及同槽替换。T08 需要保存玩家受理起点、转向、落点与怪物有效帧。移动、AI、预留和随机抽样都只执行一次。旧场行为保持不变。

**生命键必须贯穿金钱炸弹的独立锁定。** [bombTargets](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/simulation/skills/meso-skills.mjs#L52-L77)只保存键、出生时间和掩码，[resolveTargets](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/skill/attack-targets.mjs#L44-L59)按键与时间复查。在隔离输入中，新目标与旧目标同键且出生时间相同，旧锁仍会命中。改变出生时间后旧锁失效。将无框的存活者以 `active: true`、`body: null` 且无附框传入，首次选敌会读空框报错，已有掩码在释放时仍可造成伤害。现有 [BB 列表](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/boss/combat.mjs#L267-L283)会过滤无框者，风险出现在 T08 为追踪和附着保留存活列表之后。

T05、T08–T09 先由 BB 区分存活查询、空间选敌与释放资格。保留原生命的掩码，不把仅用于计时的无框对象交给选敌。用 21 件本人财物实测，玩家在 (200,166) 朝右，第 16 件中心为 (400,154)，其他中心为 (230,154)。预留 20 件。首个目标只覆盖第 16 件，掩码为 32,768，占一个锁定位但不抽伤害。其余 6 个目标都只覆盖前 15 件，只有前 5 个各抽 15 段，共 75 段，第 7 个目标不递补。保留 20 件可引爆、前 15 个位置可贡献伤害、最多 6 个目标和每目标最多 5 行的不同限制。无有效伤害位、免疫零伤和目标失效分开断言。

### 3.3 敛财按有效原始段结算，财物爆炸与水雷自爆分开

[当前宿主](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/runtime.mjs#L266-L289)在 `settle` 前用目标键、正 HP 和 `hit` 调用敛财。当前旧场可运行，但未来的正 HP 待爆、后笔取消和同槽换代不能靠这三个条件排除。把调用简单移到扣血之后也会漏掉致死一击。**T09 应先确认本笔实际受理的生命和原始段，再从同一个结算结果派生敛财、反馈和控制。** 留下结算位置与有效原始段，整笔完成后再调用阶段钩子。掉落和随机状态随候选提交，提交后才发声。

- [敛财](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/simulation/skills/meso-skills.mjs#L7-L32)仅对落叶斩与回旋斩的正伤害段判定。用甲板单目标、固定 100 伤害、测试概率 100% 的回旋斩，在 320 ms 结算。普通目标与只剩 1 HP 的目标都产生 6 件。物免、锁定生命失效或结算拍敛财已到期均为 0 件。提交前拒绝不改原状态，显式重放只生成一次。正式配置仍为 60%。
- T02、T10 记录 `drops.timeMs`、序号、状态、`chanceSeed`、`artSeed`、`scatterSeed`、`blastSeed` 和声音节流时刻。空列表时[宿主未调用 stepDrops](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/runtime.mjs#L165-L179)，掉落局部时间不能直接代替战斗时间。合法未触发允许概率抽样，免疫、取消或无效后笔不能多抽。外观、散落与爆炸变体分别复核。
- T16、T18 用原始段判断硬直阈值和整笔归零。10,000 HP 水雷收到回旋斩或金钱炸弹时，先把同一目标该笔所有段结清。显示分成几行不影响伤害与残血判断。落叶斩的[眩晕分支](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/boss/combat.mjs#L314-L349)也必须受免控资格限制。被拒绝的控制不应产生图标或多抽控制概率。玩家位移、怪物免控、有效伤害和敛财分别判。
- T09、T23 的“取消无声画”限定在取消的目标反馈。[财物爆炸](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/simulation/drops/field-drops.mjs#L88-L108)由已预留财物独立驱动。实测 611 ms 请求在 620 ms 结算，严格超过 655 ms 后于 660 ms 出现爆点和一次 `hit4211006`，1,180 ms 已回收。目标消失、换代或本来为空时仍可爆物，但不补伤。若唯一财物先被拾取，则可空放，只有拾取声和起手声，没有爆点声。玩家财物不走 T19 的怪物爆区，不共用 Q12 的 500 ms 前摇或 Q13 敌方槽位。

### 3.4 新版宿主还有两个提交边界

**回城受理后，所有战斗关联状态都要冻结。** [定时器](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/game-session.mjs#L261-L282)只在受理当次返回。[遮罩](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/presentation/components/ms-viewport/src/map-transition.mjs#L25-L32)全黑前仍可能 `running`。用[现有会话测试夹具](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/test/map-session-resume.test.mjs#L28-L190)进入甲板，在出口放一件地面财物，开启敛财，合法回城后推进 80 ms，再令市场读取失败。

| 采样点 | 战斗时间 | 敛财剩余 | 掉落局部时间 |
|---|---:|---:|---:|
| 受理前与受理当次 | 1,580 ms | 179,020 ms | 1,580 ms |
| 180 ms 遮罩中的第 80 ms | 1,660 ms | 178,940 ms | 1,660 ms |
| 读取失败，旧场恢复 | 1,660 ms | 178,940 ms | 1,660 ms |

这组结果揭示了移植旧流程的风险。[Q17](SHARED-CAPABILITIES-TASKS.md#L201)的验收范围是新场。T06、T10 对新场应在三行都保留第一行数值。加测最后退场剩 20 ms、财物已预留且离 620 或 660 ms 只余一拍、物品将落地或到期、隐身即将结束和准备回复到达。失败恢复只在下一有效拍继续，成功离图不补爆、不补扣、不补判胜。设置暂停另测，旧键不复用。不能全局改慢遮罩或改变甲板、扎昆原有行为。

**敛财图标属于提交后通知。** [战斗提交](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/runtime.mjs#L387-L407)后还有[独立图标通知](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/presentation/settings/pickpocket.mjs#L1-L13)。[换图与市场换装](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/game-session.mjs#L140-L173)在替换宿主后、更新设置和关闭旧宿主前调用该通知。向测试夹具的 `settings.pickpocket` 单独注入抛错，普通战斗帧得到 `BOSS_BATTLE_MAP_FAILED`。另在市场由独行客换拳手、清图标时持续抛错，已看到普通身体和一次 `settings.retry`，下一拍会话失败。这是故障注入结果，未发现正常浏览器必然抛错。

T10、T24 把图标通知、声音、BGM 结果和真正的场景提交拒绝分开。已接管后即使通知失败也须保证旧宿主清理、设置与新场一致，不能再进入旧场准备失败分支。建议仅重试最新提示或记录失败，不重放战斗。T22 的回复需按[首个有效布尔终态](SHARED-CAPABILITIES-TASKS.md#L365-L376)处理，[主线仍只保存成功令牌或空值](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/game-session.mjs#L219-L242)，该缺口已列入任务。

### 3.5 解除、拾取、隐身与跨图

[输入](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/game-session.mjs#L251-L279)已经允许有掉落计划的地图接收 West。新场要继续按能力识别可解除的异常，不能以存在掉落计划替代异常容器。当前每拍先判可解除项，推进掉落并处理拾取，再执行 North。用祭台、两件可拾取且向右可引爆的本地财物、有效敛财和隐身，反序传入 North、West，结果如下。

| 该拍状态 | West 结果 | North 结果 |
|---|---|---|
| 封印已过 980 ms，尚不能解除 | 拾取 1 件 | 仍受封印，另 1 件留地，敛财继续 |
| 封印满 1,000 ms 且仍生效 | 解除，不拾取 | 两件均预留 |
| 封印恰在此拍到期 | 拾取 1 件 | 只预留余下 1 件 |
| 无异常，敛财在拍初余 20 ms | 拾取 1 件 | 旧增益先到期，重新开启敛财，拍末余 179,980 ms |
| 无异常，敛财在拍初余 40 ms | 拾取 1 件 | 关闭敛财并引爆剩余 1 件 |

- T13 复用这套顺序，补 126 的 980/1,000 ms、续期、自然到期、多状态与按住跨暂停。按得早只能保证不解除，附近有财物时仍可能拾取。拾取按[本地归属、已落地、非展示物、半开脚点范围](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/simulation/drops/field-drops.mjs#L79-L129)选择一件。以物品中心减玩家移动前的脚点，横差为 `[−25,25)`，纵差为 `[−50,10)`。已收取或预留的不重复参加，落地拍和到期拍分别测。
- T19 维持[隐身只过滤接触候选](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/boss/incoming.mjs#L34-L75)。甲板重叠样例中，隐身在拍初余 20 ms 时本拍接触成立，余 40 ms 时本拍无接触、下一拍成立。另测隐身时普攻和已释放爆区仍参与，Q12 仍按脚点检查接近。旧入口[按活体键查找受击表现来源](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/boss/incoming.mjs#L64-L73)，独立爆区必须读取原事件，避免来源已退场时报错或将表现挂到同槽新生命。保留驱散、攻击和入伤的既定先后。
- T06、T15、T22–T25 分开验[跨地图与市场原地换装](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/travel.mjs#L50-L122)。换图按 [initialSkills](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L30-L46) 处理。同职业且技能版本一致时保留隐身和敛财的剩余时间，地面财物和已预留爆点不跨图。原地换职业仍在同一场景，实测预留物仍在，换拳手后沿用旧爆炸贴图、播放一次爆点声。不要把职业增益清理误用为场景掉落清理。T24 验敛财图标与 Boss HUD 同时显示、遮挡、恢复及离图清理。

### 3.6 动态节点与持续掉落

按真实[配置和首次发布](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/runtime.mjs#L336-L377)，五图六职业共 30 组，各用独立宿主分别首次推进 0 拍、8 拍并改变视口做 0 拍重绘，全部通过整树校验，重绘未推进时钟。排序前有 25 组中间态未通过，与上轮的五职业观察一致。当前排序仍取[静态怪物槽的排序键](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/runtime.mjs#L52-L70)，掉落增删本身会触发重排。T07 必须在玩家、随从和掉落节点都不变时另测怪物独立换层，不能让掉落变化掩盖缺口。

**持续掉落压力。** 市场隔离目标持续按回旋斩，观察到 320、1,160、2,000、2,840 ms 的请求。用共享模拟每 20 ms 步进，首个 320 ms 起每 840 ms 输入 6 段正伤害，甲板来源 `(310,166)`，概率 60%，种子入参 42，不拾取、不引爆。60 秒 265 件，120 秒 531 件。将该终态投给甲板宿主，整树 652 个直接子节点，含 531 个掉落节点，0、1、8 拍结构通过。此为持续有效命中的合成负载，不能推算真实 Boss 战斗时长或设备帧率。

T25 另测 180 秒过期、连续拾取、20 件同时预留、爆炸新旧节点替换、8 拍合并、换身、切图和退出。记录节点数与帧耗时、实际驻留与临时解码、音频节流、引用释放和缓存。重复图像可共享，节点和排序仍逐件发生。现阶段没有依据增加掉落硬上限。

### 3.7 用主线的两张空图复测近战、掉落与拾取

复用[原五职业走绳输入](baseline.mjs#L31-L72)，改用六职业包里的独行客。对[时间球 B](papulatus/GEOMETRY.md#L28-L47)和[左右鱼站立首帧](pianus/GEOMETRY.md#L11-L20)仅注入受击框，未加入正式怪物。两图的 `fieldLimit` 分别为 8,440 和 8,312，均未设置限制位 2，`swim` 均为假。[甲板的例外](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/deck.mjs#L43-L46)不用移植。下列数据可用作 T02、T07–T09 的固定输入，实战可达性留到第 3–5 阶段。

| 条件 | 本轮结果 | 对验收的影响 |
|---|---|---|
| 时间球在 (−410,−387)。按原脚本停在 FH6 (−524.335,−584)，面向右，分两次重新进场 | 回旋斩在起手时锁定，六段请求在第 16 拍（320 ms）到达。落叶斩未受理，右移 200 px 对应的 x=−324.335 缺少可用支撑 | 能攻击不代表能落脚。另一次在松开前多向右走 3 拍，停在 FH7 (−516.126,−584)，落叶斩第一拍到 FH8 (−316.126,−586)，第 27 拍即 540 ms 请求命中。复核[落点与墙检测](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/simulation/skills/ground-motion.mjs#L13-L21)，不需要加宽时间球或强制位移 |
| 时间球与座钟脚点均取 B。逐个枚举敛财横移 −50 至 +49 px 和物品中心高度 12、15 px | 100 个横移均落在 y=−386。两种高度下，均有 0 个爆点碰到时间球首帧，100 个碰到座钟站立首帧主框。FH6 朝右不能预留正下层 x=−410 的财物，玩家下到底层并保持原 x 时朝右可以 | 掉落来源沿用目标脚点。球体受击位置在高处，不能据此把财物移到高台。第 3 阶段验打球生财、下层拾取、留到座钟阶段再锁定。此前已起手的旧锁不会转移给座钟 |
| [飞行本体首测范围](SHARED-CAPABILITIES-PLAN.md#L144-L151)内固定 x=−410，单次 6 个正段、100% 判定、种子 42。只调用掉落模拟 | y=−301 产生 6 件，y=−300 或 −235 产生 0 件。三组的概率、外观和散落随机状态相同。[找落点](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/simulation/drops/field-drops.mjs#L18-L29)只接受 y 不小于来源 y−85 的支撑，偏移和原点都失败时无物品 | 这是[飞行边界](papulatus/GEOMETRY.md#L54)内的合成条件，未证明实战会到达。T09 要区分未抽中、抽中但无支撑、命中已取消。建议保留共享算法，接入后记录实际出现频率 |
| 左鱼 (−459,138)、右鱼 (568,138)，同样枚举 100 个横移 | 左鱼 93 个落点在 y=138，7 个在 y=168。右鱼 100 个在 y=138。两种中心高度的爆区均与对应鱼首帧相交 | 左鱼取 x=−416 的下层财物，人物 x=−421 朝右。上层 y=138 按 West 拾不到，敛财期间按 North 可预留。下层 y=168 可拾取。两者分测，不能共用脚点拾取范围和[朝向引爆范围](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/simulation/skills/meso-skills.mjs#L34-L70) |

上述枚举计数表示几何覆盖，未假设 100 件同时出现。爆区与目标相交还须经过本人归属、是否落地、技能资格、起手范围、生命身份与实际释放时免疫判定。

## 4. 已定规则、建议与需要确认的范围

[第 13.7 节](SHARED-CAPABILITIES-TASKS.md#L385-L396)保留原五职业调校和三项驱散清单，同时要求六职业兼容。应把产品范围写在对应关卡验收里，避免开发时从共享代码反推产品规则。以下建议未写回定案。

| 事项 | 主线依据 | 建议和确认时点 |
|---|---|---|
| Q1 训练与掉落 | [原文](CONFIRMED-RULES.md#L7-L11)写不引入掉落。[新任务](SHARED-CAPABILITIES-TASKS.md#L178)已限定为不新增 Boss 击杀掉落，主线[普通死亡不产物](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/simulation/drops/field-drops.mjs#L70-L77) | 按现任务执行。允许独行客从已结算正伤害段产生战斗用财物，包括致死段。不给 Boss 或召唤物另加击杀奖励，保留五张正式地图无预置批次。不需要新玩法决策 |
| Q3 驱散 | [BB 定案](CONFIRMED-RULES.md#L32-L39)仅含拳手两种变身和冰雷冰破魔兽。World Travel 在[驱散生效](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/world-travel/systems/adventure-map/combat/map-combat-phases.mjs#L53-L60)后[清除隐身和敛财](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/world-travel/systems/adventure-map/avatar/actor-tick.mjs#L48-L54)。两产品已有边界不同 | **默认保留 BB 三项白名单。** 把隐身术 `4001003`、敛财术 `4211003` 写成明确的保留用例。若要改为与 World Travel 一致，需在 T14–T15 前确认扩表。即便扩表，也只清后续增益，不删除已掉落财物、已预留爆点或已接受攻击，T23、T24 同步验透明度和图标 |
| Q9 独行客物魔分类 | [定案表](CONFIRMED-RULES.md#L152-L164)只有五职业。[BB 请求](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L127-L139)未给这三招写魔法标识。[旧接收器](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/boss/combat.mjs#L267-L283)按 `request.magic` 分流 | **建议鱼王将落叶斩、回旋斩和金钱炸弹均显式列为物理，G6 前确认。** 隐身和开启敛财本身无伤害。固定 3,000 的旧入口注入 140 时三笔均为 0，141 时按 1、6、6 段得到 3,000、18,000、18,000。该结果是旧入口行为，不能当作原版证明。双鱼逐目标分判，物免无正段不生财，已有物品仍可爆。扎昆不改 |
| Q7、Q10 职业样本 | [闹钟与鱼王验收](SHARED-CAPABILITIES-PLAN.md#L144-L179)的调校目标仍按旧五职业，独行客已可在现有市场选择 | 五职业继续作为原定时长对照。建议第 3、4、5 阶段另验独行客能否完成关卡，记录空场起手、预开增益、掉落累积、引爆、转段和用时。是否把独行客纳入同一调校目标可在关卡试打后决定，不影响 T01–T27 |

**MSC 与 BB 的分工**沿用原方案。MSC 必做 T12 通用倍率和 T19 已释放事件、冲量及上下文。BB 负责版本、会话、职业容量、首次受理、最终伤害与掉落触发、输入、场景所有权和提示。复用 MSC 的掉落、拾取、金钱炸弹、角色移动和资源服务。地图生命周期继续用 `projects/shared/game-flow` 的共享会话。T05、T08 在出现无法适配的通用接口反例后才扩共享层。T24 先由 BB 分离图标通知并验证音频，播放结果不足时再由 MSC 补通用能力。World Travel 仅作对照，不新增运行时依赖。

## 5. 27 项任务逐项复核

依赖列保留原任务表的直接依赖。“沿用”表示职责和验收方向足够，所有开发与交付验收仍待执行。

| 任务及负责人 | 直接依赖 | 主线复核意见 |
|---|---|---|
| [T01](SHARED-CAPABILITIES-TASKS.md#L34) BB 基线与规则索引 | 无 | **先做。** 选定同一树，补素材审计、六职业构建与会话、共享流程和掉落回归。不能用两树产物拼成一次通过。 |
| [T02](SHARED-CAPABILITIES-TASKS.md#L35) BB 公共测试场景与故障注入 | T01 | **补输入。** 设置复用、遮罩中间拍、图标抛错、独行客三招、掉落四个随机字段、掉落局部时间及物品状态都需可重放。 |
| [T03](SHARED-CAPABILITIES-TASKS.md#L48) BB 战斗登记与构建分派 | T02 | **补配置分派。** [地图构建](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/scripts/map-input.mjs#L39-L75)、控制器、职业容量、资源审计同时检查。隔离类型也要走独行客扩容，不能只验旧两场。 |
| [T04](SHARED-CAPABILITIES-TASKS.md#L49) BB 模板、绑定和资源准入 | T03 | 沿用模板和资源闭包。保留旧包掉落图像与声音、技能爆点变体。区分地图掉落声明和怪物击杀奖励，拒绝测试批次进入正式图。 |
| [T05](SHARED-CAPABILITIES-TASKS.md#L50) BB 槽、生命身份和能力 | T03 | 补金钱炸弹 `key / spawnedAt / mask`、落叶斩和回旋斩的生命传递。地图财物由场景持有，怪物换代不回收既有财物。 |
| [T06](SHARED-CAPABILITIES-TASKS.md#L51) BB 退场、换代和计时 | T05 | **补冻结清单。** 新场合法回城受理即停止战斗、技能与物品计时，分测成功、旧场仍在时失败、接管后失败。换代与切图分别验。 |
| [T07](SHARED-CAPABILITIES-TASKS.md#L52) BB 运动、朝向与层次 | T04、T05 | 把[动态掉落排序](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/presentation/projection/field-drops.mjs#L8-L29)与怪物层级一起验。保留落叶斩落点、墙边、无支撑和跨平台判定。 |
| [T08](SHARED-CAPABILITIES-TASKS.md#L53) BB 逐帧几何和资格 | T07 | **补三种首次受理。** 分开必须有目标、可空挥、先按财物锁定。存活列表不可直接输入爆点相交。按入壳与恢复首拍复测。 |
| [T09](SHARED-CAPABILITIES-TASKS.md#L54) BB 延迟请求到最终结算 | T06、T08 | **补最终结算驱动敛财。** 旧生命、无框、取消和免疫无正段不生财。保留致死笔原始正段，对照掩码、30 行与 9+1。财物声与目标命中声分开。 |
| [T10](SHARED-CAPABILITIES-TASKS.md#L55) BB 第 1 阶段联调与回滚 | T09 | 补拒绝后随机、道具、预留、技能序号、角色落点、图标和事件的一致性。分别注入提交前失败、提交后通知失败和场景替换失败。 |
| [T11](SHARED-CAPABILITIES-TASKS.md#L63) BB 选招、起手与释放 | T10 | 沿用计划与起手分离。[现分派](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/boss/spells.mjs#L81-L110)须显式补 126、127，保留旧绑定与首次优先，不将玩家 North 当成怪物召唤。 |
| [T12](SHARED-CAPABILITIES-TASKS.md#L64) MSC 限时主动移动倍率 | T01 | **MSC 沿用原范围。** [五类异常](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/simulation/actor/ailments.mjs#L2-L28)尚无倍率。只改主动运动，不能缩放物品飞行、收取、爆炸和技能时钟。 |
| [T13](SHARED-CAPABILITIES-TASKS.md#L65) BB 减速与解除输入 | T11、T12 | 补 126 与 West 解除、拾取、North 的同拍优先级。原[拾取回归](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/tests/regression/drop-hosts.test.mjs#L130-L153)只覆盖已有异常，需用新减速复验。 |
| [T14](SHARED-CAPABILITIES-TASKS.md#L66) BB 一次驱散与拳手形态 | T11 | 保留 Q15。按 Q3 白名单分测隐身、敛财以及两者同时激活，避免从 World Travel 隐式继承驱散范围。 |
| [T15](SHARED-CAPABILITIES-TASKS.md#L67) BB 冰破魔兽与跨图清理 | T14 | 保留冰破魔兽三种出手边界。区分召唤开关、独行客增益与地面物品的归属，离图清理不能共用一次全量清空。 |
| [T16](SHARED-CAPABILITIES-TASKS.md#L75) BB 数值、治疗与自身强化 | T11 | 沿用按受益者缩放。硬直查原始段，金钱炸弹聚合显示数值不能代替阈值。按[原始伤害与画面分离](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/boss/combat.mjs#L294-L348)回归。 |
| [T17](SHARED-CAPABILITIES-TASKS.md#L76) BB 整批预留、生成与撤销 | T11 | 沿用整批槽与点。敌方召唤预留和财物 `reserved` 分开，父体退场不误清玩家财物。提交拒绝后分别复核。 |
| [T18](SHARED-CAPABILITIES-TASKS.md#L77) BB 免控与自爆事件 | T17 | 补落叶斩眩晕免控、回旋斩多段与金钱炸弹掩码。待爆者正 HP 也不能被第二笔命中、敛财、治疗或重复引爆。 |
| [T19](SHARED-CAPABILITIES-TASKS.md#L78) MSC + BB 爆区与统一入伤 | T18 | **两层联合。** BB 分开接触、普攻、已释放怪物爆区及玩家财物。MSC 只扩已释放入伤与一次选择。隐身、同槽同序、0/200 及下一拍必须通过。 |
| [T20](SHARED-CAPABILITIES-TASKS.md#L104) BB 拆分身体、姿势与效果资源 | T10 | 沿用按招拆分。区别[职业常驻爆点图](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/game-session.mjs#L29-L45)、掉落资源与 Boss 专用键，不能因名称重合误报预读。 |
| [T21](SHARED-CAPABILITIES-TASKS.md#L105) BB 选招计划与回复处理 | T11、T17、T20 | 沿用计划号、合格组与失败组。等招式资源且正常推进时，敛财、拾取、落地、已预留爆点继续，取消 Boss 计划不撤销玩家技能。 |
| [T22](SHARED-CAPABILITIES-TASKS.md#L106) BB 复用现有预加载与租约 | T21 | 沿用首个合法布尔结果。补暂停或回城同时有图标、拾取、旧回复和 0 拍重绘。只有战斗提交成功才消费。 |
| [T23](SHARED-CAPABILITIES-TASKS.md#L107) BB 身体切换、效果与图标 | T13、T15、T16、T18、T20 | 补[回旋斩延迟轨与落叶斩眩晕](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/projects/boss-battle/systems/boss-map/skill/skill-presentation.mjs#L13-L54)、隐身透明度、掉落替换、引爆和怪物提示并存。按生命与财物 ID 分开回收。 |
| [T24](SHARED-CAPABILITIES-TASKS.md#L108) BB 单血条、计时、输入提示与声音 | T13 | **补提交后图标失败。** [独立敛财倒计时](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/src/presentation/settings/pickpocket.mjs#L1-L13)不能阻断战斗或旧宿主清理。按原计划另测 HUD、换曲和拒播。 |
| [T25](SHARED-CAPABILITIES-TASKS.md#L109) BB 组件准入与并存预算 | T22、T23 | **补新类型 42+1 上限与持续压力。** 以六职业包重算。记录物品动态节点、爆点、尾段、音轨、峰值和实际释放。保留 44 个数字节点拒绝样例。 |
| [T26](SHARED-CAPABILITIES-TASKS.md#L129) BB 交付 G5 兼容清单 | T19、T22、T23 | 仍待 T19、T22、T23。沿用 5 模板、6 普攻、7 绑定、7 等级。G5 增列独行客跨缩壳、诱雷、直杀和退场的隔离结果与实图待测栏。 |
| [T27](SHARED-CAPABILITIES-TASKS.md#L130) BB 牵头，MSC 复核共享改动 | T19、T24、T25、T26 | **未放行。** 旧场、隔离新类型、六职业、T26 清单及共享层分开记录。下节列出的最小串联路径不能仅靠现有分散测试代替。 |

## 6. 建议补到 T27 的四组串联验收

保留[现有联合用例](SHARED-CAPABILITIES-TASKS.md#L144-L156)和[第 11–13 节](SHARED-CAPABILITIES-TASKS.md#L206-L396)。下列用例均使用 T02 隔离场景。按职业和技能占用分轮运行，不能让一个角色同时施放不相容的技能。需要超出正常输入上限时，标记为合成负载。

| 组合与责任项 | 固定条件 | 必须观察到的结果 |
|---|---|---|
| 出生、解除、拾取与锁定 · T05、T07–T10、T13、T23 | 出生、出壳首拍向另一侧转身。分测落叶斩、回旋斩、敛财中 West 与 North 同拍。分别用无异常、封印满 1,000 ms 可解除两组。地面放 21 件在引爆范围内的本人财物，至少 1 件可拾。另加已预留物品和他人物品。在 620 ms 前令一只目标入壳或同槽同拍换代 | 先判断解除。若拾取，该件退出选物，预留余下 20 件。若解除，预留前 20 件，余 1 件留地。只锁起手可选者，释放不递补。失效者无命中派生，仍在场景内的预留财物于 660 ms 独立爆炸。在输入变化处拆批，对比逐拍和每批最多 8 拍，重放保持预留、外观、音效和序号 |
| 正伤害、驱散和自爆 · T09、T14–T19、T23 | 回旋斩分轮打出归零、残血待爆、免疫与旧生命失效。另用落叶斩打免控者。隐身时分测 127 和水雷接近，爆区 480 / 500 ms 清场。把同槽旧爆区与新来源倒序输入 | 只对有效正段判敛财。残血待爆立即停止受击，后笔无掉落。受控失败不取消有效伤害。Q3 按清单执行，隐身不删主动攻击和已释放爆区。480 ms 撤销待爆，500 ms 参与一次选择。下一拍保护、冲量、来源和抽值一致，玩家财物不参与入伤 |
| 暂停、回城、回复与通知 · T06、T10、T21–T24 | 分轮停在末段退场余 20 ms、拾取归身途中、金钱炸弹结算或爆点前一拍。菜单或回城期间先后注入布尔结果和 0 拍重绘。分测场景发布被拒、旧场仍在时准备失败、接管后图标通知失败 | 不重复读键、补扣、补爆、消费回复或判胜。接管前保留最后提交状态，恢复后首个有效拍复查。接管后新场保持所有权，旧计划作废。图标或音频异常有独立记录，已提交的战斗不重算。与市场原地换装保留财物分别验 |
| 容量、层次与回收 · T03、T07、T20、T23–T25 | 复跑旧场 9+1 对照。隔离新类型测试 6 个以上槽、30 行与两组六段尾波、1 个入伤位。另做持续掉落、重排、切招与切图 | 42+1 以内无抛错或串位，44 个数字节点被拒。输出行与实际总伤害一致。掉落静止时怪物换层仍正确。按图像、场景节点、实际租约和缓存分列峰值。旧图退出后无残留爆点、旧状态通知或重复播放 |

**保留原依赖的做法。** T09 先用模拟的失效目标与原始伤害验证，T18 再带入真实待爆状态。T24 先验独立 HUD 和图标故障，T25 用可控输入验证并存预算，T27 用完成的模块联验。这样保留现有依赖，避免让前置项等待尚未开发的功能。T26 只要求 G5 静态清单和公共机制实证，实图掉落位置、职业实战和调校留给相应关卡。

## 7. 本轮验证范围与限制

在 Node `v24.19.0` 下按组执行 `node --test --test-isolation=none --test-reporter=tap`，后接各组测试文件。以下为按文件去重的通过项。两树同提交，合计 **308 项**。不与上轮 278 项相加。

| 运行位置 | 测试文件或范围 | 通过 |
|---|---|---:|
| `722c` | BB 的 `initialization`、`settings`、`skill-content` | 126 |
| `722c` | BB 的 `map-session-resume` 和共享 `game-flow` | 41 |
| `722c` | `field-drops`、`meso-skills`、`drop-hosts` | 18 |
| `722c` | `mage-skills`、`avatar-configuration` | 62 |
| `722c` | `incoming-hit-state`、`contact-impulse`、`contact-geometry`、`contact-state`、`map-transition`、`ms-audio` 的 `audio` 和 `scene` | 56 |
| `722c` | Chromium 下 BB 的 `core-preload.browser`、`hud.browser`、`settings-release.browser` | 3 |
| 主工作树 | BB 的 `boss-content`，读取该树既有的审计文件。`722c` 缺同一输入，未在该树通过 | 2 |

**另做的浏览器检查。** 在 `722c` 用既有 `.work/drop-scenes/boss-battle/staging` 预览，内存中替换场景重建步骤，只运行[浏览器测试](https://github.com/lithdoo-labs/lrss-msc/blob/fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1/tests/regression/drop-scenes.browser.test.mjs#L9-L144)的 BB 分支，保留原断言。键盘 C、模拟手柄 West、市场换装、长按 North、敛财图标、暂停、拾取、爆炸与过图通过。该项不计入 308。未执行两个产品完整的 `npm run test:drops:browser`。

**结论的适用范围。** 第 3 节根据现有包、源码、会话夹具和内存输入复查。旧场时序、合成反例、故障注入与真实浏览器结果分开列出。第 5–6 节是开发时应补的验收。未重建来源、完整安装包或预览，未跑全部发布脚本、掌机或实体手柄，未接入两个新 Boss。不能据此断言空图已有正式战斗、真实战斗时长或性能达标。按[原验收记录要求](SHARED-CAPABILITIES-TASKS.md#L158-L170)，**下一步仅放行 T01 的同版基线工作**。
