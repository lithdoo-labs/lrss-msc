# 闹钟与鱼王公共能力开工复审

[分阶段实施方案](SHARED-CAPABILITIES-PLAN.md) · [27 项开发任务](SHARED-CAPABILITIES-TASKS.md) · [Q1–Q19 定案](CONFIRMED-RULES.md) · [上轮复审](SHARED-CAPABILITIES-REVIEW-Q1-Q19.md) · [旧包基线](baseline.json)

**可以启动第 0 阶段，从 T01 开始。T01 尚未通过验收，也不能直接开发闹钟或鱼王。** 规则和架构已经足够安排公共能力开发。首先需要选定目标工作树，让源码、安装包和回归测试使用同一版本。其余发现可以在现有任务内验证，不需要增加阶段、任务或产品决策。

## 1. 各阶段的开工条件

| 范围 | 结论 | 依据与下一步 |
|---|---|---|
| 产品与任务划分 | 具备开发条件 | [第 0–5 阶段](SHARED-CAPABILITIES-PLAN.md#L11-L32)与 [T01–T27](SHARED-CAPABILITIES-TASKS.md#L18-L28) 衔接一致。34 项能力在阶段矩阵中各有一次归属。27 项的直接依赖无环、无缺号，T27 沿依赖覆盖其余 26 项。Q1–Q19 均已定案 |
| 第 0 阶段 | 可立即开始 T01，尚未过关 | 以选定提交为准，补齐构建输入、重建包、复跑旧场并留证。通过后 BB 做 T02，MSC 可并行做 T12。T02 先重现反例，不要求提前修正 |
| 第 1–2 阶段 | 任务可排期，按前置启动 | T02 后才能开始 T03。先打通生命、命中与提交，再扩施法和表现。MSC 确定交付 T12 及 T19 的共享部分，T05、T08 和 T24 按接口验证结果决定是否扩共享层 |
| 第 3 阶段闹钟 | 未放行 | [开工检查单](SHARED-CAPABILITIES-PLAN.md#L129-L140)要求 T26 的 G5 清单和 T27 公共联合验收。当前未实现该路径，旧场通过不能替代。真实机关、五职业时长、实际设备表现留在关卡阶段 |
| 第 4–5 阶段鱼王 | 未放行，不阻塞闹钟 | [先验单侧再验双侧](SHARED-CAPABILITIES-PLAN.md#L159-L179)。Q8–Q10、Q14、Q18 的专属验收留在 G6、G7。双侧竞争、双血条、两路等待和同拍双杀通过后才可发布 |

本轮只做文档与源码审查、现有测试和内存样例验证。保留原方案、任务和历史报告。下文的“通过”只指所列检查，不代表任何开发任务完工。

## 2. 影响 T01 验收的两项发现

### 2.1 选定一套能复现的源码与安装包

| 检查对象 | 实际情况 | 能证明什么 |
|---|---|---|
| 方案工作树 `4eede47a2` | 当前工作树缺少 Loom 子模块的包文件、根 `node_modules`、World Travel 完整来源报告和本地 BB 安装包 | 可以验证文档、共享逻辑和旧数据。未满足[完整构建前置](../../README.md#L268-L278) |
| 主工作树 `219a5a895` | 比方案基线前进 16 个提交。Loom 实际检出与两版指定的 `64631a656` 一致，已有依赖、来源报告和 BB 产物 | 可验证新宿主源码和已有数据。这里的 `dist` 仍是旧基线包 |
| 已有 `installation-bundle.json` | SHA-256 与 [baseline.json](baseline.json#L1-L16) 完全相同。包内 `subsystems/boss-map.mjs` 有旧入口及 `BOSS_BATTLE_MAP_FAILED`，缺少新入口的 `BOSS_BATTLE_MAP_INVALID_STATE` 和 `game-session.mjs` 模块标记 | 已有初始化用例可用这个包通过。仅检查子系统名称和文件存在无法证明新版宿主已装入包内 |

建议正式集成以已包含[会话拆分的新入口](https://github.com/lithdoo-labs/lrss-msc/blob/219a5a8953b55af5f416fdcee832199782320777/projects/boss-battle/systems/boss-map/subsystem.mjs#L1-L8)为目标，把 `4eede47a2` 和旧包保留作对照。本轮未更换分支或重建。若选择固定在方案版本，先在该版本完成同源验证，迁入新宿主时重跑下节用例。无需为此强制升级旧基线。

**T01 的最小证据**包括目标提交、工作树差异、子模块与依赖版本、来源报告、构建命令、产物摘要、包内实际宿主和旧场结果。按[任务第 8 节](SHARED-CAPABILITIES-TASKS.md#L158-L170)重建，再让安装、宿主、浏览器测试都消费这一批产物。包摘要变化要能解释，不能以复现旧摘要作为新构建的合格条件。

### 2.2 新宿主需要额外覆盖暂停、换图和恢复

两版 `src/simulation`、[20 ms 战斗循环](../../systems/boss-map/runtime.mjs#L146-L252)及 `boss/` 一致。更新影响的是战斗循环外的会话。旧版的[输入与回复入口](../../systems/boss-map/subsystem.mjs#L207-L255)在新版拆到 `game-session.mjs`。主线集成按下表定位。

| 任务 | 新版证据 | 验收补点 |
|---|---|---|
| T02、T06、T10、T24 | [换图和接管](https://github.com/lithdoo-labs/lrss-msc/blob/219a5a8953b55af5f416fdcee832199782320777/projects/boss-battle/systems/boss-map/game-session.mjs#L111-L167)、[定时器](https://github.com/lithdoo-labs/lrss-msc/blob/219a5a8953b55af5f416fdcee832199782320777/projects/boss-battle/systems/boss-map/game-session.mjs#L255-L271)。[遮罩开始后仍可能运行](../../../../src/presentation/components/ms-viewport/src/map-transition.mjs#L25-L32) | 按 Q17 单独测合法受理至全黑这段时间。最后退场剩 20 ms，遮罩中有 8 拍积压也不判胜。准备或替换失败且旧场仍持有时恢复一次，接管后只重试目标场。同时按 Start 与上键时先打开设置，瞬移与上键组合不触发传送 |
| T13–T15 | [控制器绑定与解绑](https://github.com/lithdoo-labs/lrss-msc/blob/219a5a8953b55af5f416fdcee832199782320777/projects/boss-battle/systems/boss-map/game-session.mjs#L238-L282)、[恢复时屏蔽旧键](https://github.com/lithdoo-labs/lrss-msc/blob/219a5a8953b55af5f416fdcee832199782320777/projects/shared/game-flow/session-input.mjs#L1-L22)。`west` 仍特判祭台 | 按战斗能力开放解除。按住解除键跨暂停、驱散时按住原键或占用期间换键、恢复后松开再按分别验。设置恢复不额外触发解除、连招或召唤 |
| T21–T24 | [订阅与视口刷新](https://github.com/lithdoo-labs/lrss-msc/blob/219a5a8953b55af5f416fdcee832199782320777/projects/boss-battle/systems/boss-map/game-session.mjs#L212-L235)跨暂停存活，仍可能收到准备结果和 0 拍重绘 | 匹配的终态在暂停中到达，恢复后在首次有效战斗提交中最多消费一次。回城冻结与菜单暂停分测。退出或换代后旧回复无效，不复活已停招者 |
| T01、T27 | [新版会话回归](https://github.com/lithdoo-labs/lrss-msc/blob/219a5a8953b55af5f416fdcee832199782320777/projects/boss-battle/test/map-session-resume.test.mjs#L193-L366)已含暂停收回复、失败重试及 100 次恢复 | 新版 [BB 的 npm test](https://github.com/lithdoo-labs/lrss-msc/blob/219a5a8953b55af5f416fdcee832199782320777/projects/boss-battle/package.json#L9-L18) 未列该文件。另跑根目录 [test:products 与 test:migration](https://github.com/lithdoo-labs/lrss-msc/blob/219a5a8953b55af5f416fdcee832199782320777/package.json#L52-L61) 中对应的两个文件，命令见第 5 节。不能只凭原工作区脚本签收 |

## 3. 原任务需要补足的验收细节

### 3.1 T02、T10、T19　重放必须保留入伤上下文

[任务 T02](SHARED-CAPABILITIES-TASKS.md#L35) 提到“通过原创建入口恢复”。[随机源](../../../../src/simulation/contact/contact-random.mjs#L6-L23)、[接触状态](../../../../src/simulation/contact/contact-state.mjs#L16-L33)和[入伤上下文](../../../../src/simulation/contact/incoming-hit-state.mjs#L9-L24)分别校验对象归属。`createIncomingHitState` 创建初态时会清零保护、数字和几何版本。用[现有入伤样例](../../../world-travel/systems/adventure-map/test/incoming-hit-state.test.mjs#L10-L35)，结果序列固定为 200、99，连续两拍都提供命中候选。

| 第二拍的起点 | 实测结果 |
|---|---|
| 保留首拍已提交实例 | 首拍保护余 1,480 ms，下一拍余 1,460 ms，无新命中，结果游标仍为 1 |
| 普通克隆或只重建 `createContactState` | 下一拍报 `expected owned incoming state` |
| 以首拍快照、原随机对象和上下文调用 `createIncomingHitState` | 起点保护和数字都归零。下一拍多结算 99，保护余 1,480 ms，游标变成 2 |
| 从合法初态重走首拍再执行第二拍 | 与连续推进一致 |

**进程内回滚**时保留上次已提交的原状态，丢弃本次候选。离线重放从初始种子或序列、目标上下文和有序输入重走前缀。中途快照供比较，不能直接当作恢复参数。T19 还需在已释放爆区后验保护、反馈、冲量、来源、上下文及下一拍。无需增加通用存档接口。

### 3.2 T02、T08–T10　固定输入边界和首次锁定顺序

[宿主](../../systems/boss-map/runtime.mjs#L146-L215)每次发布接收一组按住状态、按键边缘和准备结果。新按键首个子步处理。用旧包市场、拳手变身、前方 55 px 的有效目标，首拍变身，接下来 8 拍的第 4 拍按下并保持光速拳。

| 输入分组 | 末拍模拟时刻 | 动作已过 | 冷却剩余 |
|---|---|---|---|
| 8 次单拍，第 4 拍新按 | 180 ms | 100 ms | 3,130 ms |
| 前 3 拍一组，后 5 拍一组，第二组开始新按 | 180 ms | 100 ms | 3,130 ms |
| 合成 8 拍且把新按提前到首拍 | 180 ms | 160 ms | 3,070 ms |

前两组可直接对照，第三组改变了输入时刻。在新按、松开、回复到达或回城受理的边界拆批。批内输入不变时才直接比较 8 拍合并结果。把[单次最多推进 8 拍](../../../../src/simulation/movement/simulation-scheduler.mjs#L7-L27)的积压处理单列。0 拍允许重绘，不能推进战斗或消费回复。

还有一处顺序约束。[光速拳受理](../../systems/boss-map/skill/skill-runtime.mjs#L61-L90)当场检查目标并登记冷却。旧宿主先受理，施法会改变玩家移动，随后[怪物根据移动结果选行动并刷新身体](../../systems/boss-map/boss/combat.mjs#L190-L205)，[释放时才再次取目标](../../systems/boss-map/runtime.mjs#L231-L242)。样例中传空列表直接拒绝，传有效目标立即锁定并登记 3,230 ms。只在最终扣血处复核无法挽回首拍拒绝。

T02 加一个同拍变向、进出无框或换代并按下 `5121007` 的样例。T08 依[同拍顺序](SHARED-CAPABILITIES-TASKS.md#L210-L216)区分输入意图和最终受理，注明玩家起点、朝向、目标生效帧与锁定拍。拒绝时没有施法占用、冷却、出招声或施法引起的位移。接受时只锁当拍有效生命。不能为重选多走一次移动、怪物 AI 或随机抽样。已受理的旧锁不换目标。

### 3.3 T05、T08–T09、T23　生命键也参与区域概率判定

[补充用例](SHARED-CAPABILITIES-TASKS.md#L249-L260)已要求同槽同拍换代可区分。另有一个容易漏验的后果。[MSC 的 areaRoll](../../../../src/simulation/skills/area-status.mjs#L5-L10)直接使用技能、施法序号、目标键、出生时间和检查时刻。[实际附着](../../../../src/simulation/skills/area-status.mjs#L120-L144)走这条路径，普通随机游标不变也可能改变结果。

用旧包火毒 `2111003` 的 70% 配置，固定 `serial=1`、`spawnedAt=0`、相同覆盖框和 20 ms 步长。取祭台首槽的键，在隔离样例调用 `stepAreas`，只改键的表示。

| 输入键 | 2,500 ms 抽值 | 当次附着 | 3,500 ms 周期请求数 |
|---|---|---|---|
| `boss:8800003:0` | 82 | 否 | 0 |
| `scene1:boss:8800003:0:1` | 52 | 是 | 1 |
| `scene2:boss:8800003:0:1` | 99 | 否 | 0 |

这是更换键的敏感性实验，未修改扎昆。**旧场保留原有判定输入与结果。** 新场保证同一逻辑重放能复建相同身份，记录场景代次、槽、生命、施法序号和检查时刻，另测同槽换代失效。T09 同时验实际概率和 100% 固定成功两组。T23 把模拟身份映回[命中轨与区域投影](../../systems/boss-map/skill/skill-presentation.mjs#L11-L31)，校验[换代与隐藏](../../systems/boss-map/skill/skill-presentation.mjs#L59-L65)，防止旧轨贴到新生命。先在 BB 适配，只有现有接口无法表达时才扩 MSC。

### 3.4 T21–T22　Q19 只统计有效终态

[原组件](../../presentation/core-preload.browser.mjs#L22-L46)只发送布尔结果，第一次失败或超时内部重试一次。以旧祭台有效请求做故障注入，走[来源转换](../../../../src/presentation/components/ms-viewport/src/scene-presentation-gate.mjs#L6-L11)和[匹配函数](../../presentation/core-preload.mjs#L19-L23)。错误所有者、域、节点被拒绝。令牌正确时，缺少 `ready`、`null`、字符串 `"false"`、数字 `0` 与两种布尔值都能通过匹配。现有宿主对除布尔值 `true` 以外的结果都会清空令牌。这些畸形消息来自故障注入。新场若把空令牌视作最终失败，会误触发 Q19。

沿用扎昆预加载器和原通道。BB 先校验来源、当前计划和结果类型，仅首个有效布尔终态可以暂存。只有有效的 `ready: false` 才进入[本轮失败记账](SHARED-CAPABILITIES-TASKS.md#L287-L295)。补测畸形后成功、失败后迟到成功、成功后迟到失败、拒绝提交后重放。无效消息不覆盖已暂存结果，不扣费、不占槽、不触发停招。A 失败、B 越界仍按资格失效处理。扎昆保持原有单招失败策略。

### 3.5 T03、T07、T23、T25　完整场景树的校验时点

使用旧包五张地图、五个职业，以当前宿主调用 [validateFieldTree](../../../../src/presentation/components/ms-field/src/validate.mjs#L1272-L1299)。默认职业直接使用原图，另四个通过 [equipLoadout](../../systems/boss-map/skill/loadout.mjs#L8-L20)替换。25 组中有 20 组在换装刚结束时缺少 `stack-rank`。首轮 0 拍发布后 25 组均有效。重新创建宿主后首轮 8 拍发布，再改变视口做 0 拍重绘，也全部有效，重绘不推进移动或战斗时钟。

T25 保留组件声明的早期校验。整树校验取[补齐排序](../../systems/boss-map/runtime.mjs#L299-L304)后将要发布的完整候选树，发布后再比对可见结果。换装中间态不作为整树失败。旧宿主主要按玩家和随从的位置层变化重排。另测玩家静止、只让怪物换层，断言实际前后关系。结构合法仍可能沿用旧顺序。以上未测浏览器租约、临时解码和设备峰值。

## 4. 逐项复核与分工

下表沿用[原分工](SHARED-CAPABILITIES-PLAN.md#L34-L47)。BB 牵头产品规则、构建、宿主和表现。MSC 只承接通用能力。T12 可在 T01 后并行，T20 可在 T10 后和 T11 并行。直接依赖按任务表抄录，链接指向对应验收标准。

| 任务与负责方 | 直接依赖 | 代码判断与签收重点 |
|---|---|---|
| [T01](SHARED-CAPABILITIES-TASKS.md#L34) BB 基线与规则索引 | 无 | **先做。** [构建脚本](../../scripts/build.mjs#L48-L54)和新旧宿主按第 2 节复核。旧图、五职业、甲板 12 槽、祭台 46 槽、两张空图及 140/141 对照绑定同一产物。 |
| [T02](SHARED-CAPABILITIES-TASKS.md#L35) BB 公共测试场景与故障注入 | T01 | **补重放起点和分组。** 第 3.1–3.2 节的失败样例先可复现，再记录各随机源、键控抽样、按键、回复、提交及 0 拍重绘。隔离输入不进正式包。 |
| [T03](SHARED-CAPABILITIES-TASKS.md#L48) BB 战斗登记与构建分派 | T02 | [构建分派](../../scripts/map-input.mjs#L39-L54)和[控制器](../../systems/boss-map/boss/encounter.mjs#L61-L64)当前只识别旧场。注册、静态排序与控制器要成套校验，正式登记仍为两条。 |
| [T04](SHARED-CAPABILITIES-TASKS.md#L49) BB 模板、绑定和资源准入 | T03 | [模板编译](../../scripts/boss-plan.mjs#L63-L122)与[祭台特例](../../scripts/extract_altar.py#L34-L60)可拆开。缺值白名单、零偏移、无主效果与后继链各有正反例，维持训练反馈。 |
| [T05](SHARED-CAPABILITIES-TASKS.md#L50) BB 槽、生命身份和能力 | T03 | [槽键](../../scripts/boss-plan.mjs#L149-L156)随槽复用。生命身份须贯穿锁定、延迟命中、区域和反馈。补第 3.3 节旧场实际概率对照。 |
| [T06](SHARED-CAPABILITIES-TASKS.md#L51) BB 退场、换代和计时 | T05 | 复用[阶段钩子](../../systems/boss-map/boss/encounter.mjs#L3-L64)。归零、退场完成、换代、判胜分别观测。T06 先验受理冻结和接管，T10 再验发布失败。 |
| [T07](SHARED-CAPABILITIES-TASKS.md#L52) BB 运动、朝向与层次 | T04、T05 | [行走](../../systems/boss-map/boss/spells.mjs#L143-L159)与[地面支撑](../../../../src/simulation/skills/ground-motion.mjs#L4-L22)要对齐。固定、地面、飞行分开，补怪物独立换层。跳跃另案。 |
| [T08](SHARED-CAPABILITIES-TASKS.md#L53) BB 逐帧几何和资格 | T07 | [旧列表](../../systems/boss-map/boss/combat.mjs#L266-L277)同时过滤 HP 与身体。分开存活、受击、接触和排程。补第 3.2 节首次受理、Q16 无框与双区交接。 |
| [T09](SHARED-CAPABILITIES-TASKS.md#L54) BB 延迟请求到最终结算 | T06、T08 | [选敌](../../systems/boss-map/skill/attack-targets.mjs#L25-L54)和[扣血](../../systems/boss-map/boss/combat.mjs#L285-L321)逐笔校验同一生命。后笔取消无声画、控制和附毒。9+1 数字按事件查重，延后显示不重扣。 |
| [T10](SHARED-CAPABILITIES-TASKS.md#L55) BB 第 1 阶段联调与回滚 | T09 | 复用[候选提交](../../systems/boss-map/runtime.mjs#L335-L358)。拒绝前后比对原对象、嵌套队列和游标。提交后发声异常只处理通知，另记外层实际退出行为。 |
| [T11](SHARED-CAPABILITIES-TASKS.md#L63) BB 选招、起手与释放 | T10 | [选招](../../systems/boss-map/boss/combat.mjs#L208-L250)和[技能排程](../../systems/boss-map/boss/spells.mjs#L16-L56)分开验。Q11 优先只消费一次，绑定独立，0 偏移按技能或普攻的既定顺序处理。先用模拟回复。 |
| [T12](SHARED-CAPABILITIES-TASKS.md#L64) MSC 限时主动移动倍率 | T01 | **MSC 明确扩展。** [异常策略](../../../../src/simulation/actor/ailments.mjs#L2-L28)缺主动倍率。[移动](../../../../src/simulation/movement/movement-sim.mjs#L421-L427)和[绳梯](../../../../src/simulation/movement/movement-rope.mjs#L175-L184)已有消费点。默认 1，保留旧五类异常。 |
| [T13](SHARED-CAPABILITIES-TASKS.md#L65) BB 减速与解除输入 | T11、T12 | [运动调用](../../systems/boss-map/runtime.mjs#L205-L211)补传倍率。126/1 的 0.8、10 秒和解除时点由 BB 解释。首按、持续按住、恢复后再按分测，起跳和受击不缩放。 |
| [T14](SHARED-CAPABILITIES-TASKS.md#L66) BB 一次驱散与拳手形态 | T11 | 沿用[技能受理](../../systems/boss-map/skill/skill-runtime.mjs#L39-L90)及[跨步](../../systems/boss-map/runtime.mjs#L205-L215)，分开身体与旧招。按 Q15 验 740/760 ms、两组按键、保护和 2,420/2,440 ms 占用边界。 |
| [T15](SHARED-CAPABILITIES-TASKS.md#L67) BB 冰破魔兽与跨图清理 | T14 | [跨图继承](../../systems/boss-map/skill/skill-runtime.mjs#L28-L36)与[随从出手](../../systems/boss-map/skill/skill-runtime.mjs#L184-L201)一起验。冰雷冰破魔兽 2121005 看玩家脚点，出手前后、同拍及重放至多结算一次。 |
| [T16](SHARED-CAPABILITIES-TASKS.md#L75) BB 数值、治疗与自身强化 | T11 | [自然恢复](../../systems/boss-map/boss/combat.mjs#L165-L169)和[治疗](../../systems/boss-map/boss/spells.mjs#L98-L109)按受益者区分。HP、MP、114、100/2 及单段硬直分测。先用待爆样例，避免倒依赖 T18。 |
| [T17](SHARED-CAPABILITIES-TASKS.md#L76) BB 整批预留、生成与撤销 | T11 | [现生成逻辑](../../systems/boss-map/boss/spells.mjs#L122-L141)按个处理。Q13 等待不占位，起手同时预留槽与点。即时和有消耗延迟两组均验父死、撤销和提交拒绝。 |
| [T18](SHARED-CAPABILITIES-TASKS.md#L77) BB 免控与自爆事件 | T17 | [结算](../../systems/boss-map/boss/combat.mjs#L304-L330)需区分死亡与正 HP 待爆。同一请求中结清单目标各段后判归零或引爆，所有请求完成后再判接近。爆点、释放、退场、槽点回收独立。清场只撤未释放事件。 |
| [T19](SHARED-CAPABILITIES-TASKS.md#L78) MSC + BB 爆区与统一入伤 | T18 | **MSC 与 BB 联合扩展。** [BB 组装](../../systems/boss-map/boss/incoming.mjs#L35-L62)略过零血者，[MSC](../../../../src/simulation/contact/incoming-hit-state.mjs#L48-L89) 要求普攻对应存活来源，来源顺序也不能重复。已释放事件单独传入，旧爆区和同槽新普攻倒序也只选一次。复核冲量与下一拍。 |
| [T20](SHARED-CAPABILITIES-TASKS.md#L104) BB 拆分身体、姿势与效果资源 | T10 | [按招拆分](../../scripts/boss-plan.mjs#L149-L199)仍按祭台核心删动作。按模板声明、按槽替换，验证同模板双槽、固定施法者和专用键差集，不提前读专用图。 |
| [T21](SHARED-CAPABILITIES-TASKS.md#L105) BB 选招计划与回复处理 | T11、T17、T20 | [请求入口](../../systems/boss-map/boss/core-action.mjs#L11-L17)仍限核心。计划序号独立于施法序号，等待不付费。Q11、Q19 分清重选、失去资格和失败停招。 |
| [T22](SHARED-CAPABILITIES-TASKS.md#L106) BB 复用现有预加载与租约 | T21 | 复用原组件及租约。按第 2.2、3.4 节验终态类型、暂存、一次重试、换代、暂停和撤销。提交成功才确认消费，无需第二套加载器。 |
| [T23](SHARED-CAPABILITIES-TASKS.md#L107) BB 身体切换、效果与图标 | T13、T15、T16、T18、T20 | [状态投影](../../systems/boss-map/boss/spells.mjs#L161-L185)按标签建表会合并同名实例。按生命与施法拆分，验八点同轨、四图标、旧尾段和 100 ms 闪光。危险提示不延长。 |
| [T24](SHARED-CAPABILITIES-TASKS.md#L108) BB 单血条、计时、输入提示与声音 | T13 | **BB 先验，MSC 按需协作。** [宿主换曲](https://github.com/lithdoo-labs/lrss-msc/blob/219a5a8953b55af5f416fdcee832199782320777/projects/boss-battle/systems/boss-map/game-session.mjs#L65-L77)和[实际播放](../../../../src/presentation/components/ms-audio/src/ms-audio.mjs#L104-L136)分两步。验 HUD、拒播恢复、迟到及 3,700 ms 意图只提交一次。需浏览器证据。 |
| [T25](SHARED-CAPABILITIES-TASKS.md#L109) BB 组件准入与并存预算 | T22、T23 | [旧审计](../../scripts/skill-budget.mjs#L21-L54)主要枚举单招身体与效果。按第 3.5 节验整树，另交组件限制、实际同时驻留与安装体积三表。自动提高缓存上限不能证明通过。 |
| [T26](SHARED-CAPABILITIES-TASKS.md#L129) BB 交付 G5 兼容清单 | T19、T22、T23 | [G5 清单](SHARED-CAPABILITIES-TASKS.md#L132-L142)可先建表，5 模板、6 普攻、7 绑定、7 等级逐条区分来源、规则、试值与结果。验收需有入伤、实际资源回复和提示的实测记录，实图栏标注待测。 |
| [T27](SHARED-CAPABILITIES-TASKS.md#L130) BB 牵头，MSC 复核共享改动 | T19、T24、T25、T26 | **尚未执行。** [联合用例](SHARED-CAPABILITIES-TASKS.md#L144-L156)、公共反例及补充验收逐项留证。汇合 T19、T24、T25、T26。旧场和隔离场景分列，公共必验项失败或未执行均不得放行。 |

**交接没有循环依赖。** T11 先用模拟准备结果，T16、T17 用可控待爆输入，T23 用 T18 事件验提示。T26 等 T19、T22、T23 交真实证据。T24 的换曲恢复和 T25 的切换峰值在 T27 汇合。鱼王 Q18 已确认，仍按[鱼王附表](SHARED-CAPABILITIES-TASKS.md#L233-L243)留到 G6、G7。怪物跳跃 [#96](https://github.com/lithdoo-labs/lrss-msc/issues/96) 和扎昆物魔分类 [#97](https://github.com/lithdoo-labs/lrss-msc/issues/97) 继续独立跟踪。

## 5. 本轮只读验证与边界

在 Node.js `v24.19.0` 下从各自仓库根目录直接运行表内测试。每行独立执行 `node --test --test-isolation=none --test-reporter=tap` 加该行所有文件。路径前缀缩写见表下。两工作树合计 **278 项通过，0 失败，0 跳过**。本轮未执行整套 npm 脚本。

| 工作树 | 输入文件 | 通过 | 验证范围 |
|---|---|---:|---|
| `4eede47a2` | WT 的 `incoming-hit-state`、`contact-impulse`、`contact-geometry`、`contact-state`，视口的 `map-transition`，音频的 `audio`、`scene` | 56 | 原入伤、冲量、几何、转场及音频组件逻辑 |
| `4eede47a2` | 根回归的 `mage-skills`、`avatar-configuration` | 62 | 区域与职业、角色配置的原行为 |
| `219a5a895` | BB 的 `initialization`、`settings`、`boss-content`、`skill-content` | 119 | 现有内容、安装和宿主用例。涉及产物的部分使用旧包 |
| `219a5a895` | BB 的 `map-session-resume` 和根回归的 `game-flow` | 41 | 新宿主的暂停恢复和共享会话回归，包含 BB 以外的共享测试 |

表中测试文件名统一加 `.test.mjs`。WT 为 `projects/world-travel/systems/adventure-map/test/`，视口和音频分别为 `src/presentation/components/ms-viewport/test/`、`src/presentation/components/ms-audio/test/`。根回归为 `tests/regression/`，BB 为 `projects/boss-battle/test/`。主线补跑的两个入口可直接执行以下命令。

```sh
node --test --test-isolation=none --test-reporter=tap projects/boss-battle/test/map-session-resume.test.mjs tests/regression/game-flow.test.mjs
```

另以方案工作树的 [baseline.mjs](baseline.mjs) 读取主工作树现有 BB `dist`，将 JSON 整体与 [baseline.json](baseline.json) 比较，14 个顶层字段及嵌套值全部相同，另核对文件摘要一致。第 3 节为单独的内存实验，未计入 278 项。跨工作树的通过数只表示本轮测试规模，无法代表单个版本的完整验收。本轮也不与[上轮复审](SHARED-CAPABILITIES-REVIEW-Q1-Q19.md)的 237 项累加。

**尚未验证**的部分包括选定提交的完整重建、浏览器真实超时与播放恢复、资源并存峰值、掌机表现、T02 新测试宿主、T27 联合场景及两张实图战斗。结论限定在可以启动公共能力第 0 阶段。T01 同一版本的基线通过后，按原依赖执行即可。
