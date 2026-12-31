# 主教考证与接入方案

适用于 MSC、世界旅行（WT）与 Boss 战（BB）。基线 `05708a34b149bdddcc2481d47c410dba56f43c28`。主教现已接入共享技能、角色配置和两款产品。下文区分资源原值、跨版本推断和本项目的取舍。

## 结论与四个键位

**已确认按冰魔兽的方式操作强化圣龙，按一下开启，松开保持，再按一下取消，不自动到期。** 同一角色共六招，随时只有四个操作。圣龙攻击和跟随不占用人物的下一次施法。即使没有敌人，已生效的圣龙也保持第二套肩键。

| 强化圣龙 | LT 所指的左技能 | RT 所指的右技能 | 共用召唤位 | 共用移动位 |
| --- | --- | --- | --- | --- |
| 未生效 | 圣箭术 `2301005` | 群体治愈 `2301002` | 强化圣龙 `2321003` | 快速移动 `2301001` |
| 生效 | 光芒飞箭 `2321007` | 圣光 `2311004` | 强化圣龙 `2321003` | 快速移动 `2301001` |

**键位实现。** 沿用[法师绑定](../../projects/shared/avatar-presets/mages.mjs#L156-L171)，左、右分别落在 LB / Q 和 RB / E，North / V 召唤，East / X 移动。[现行操作表](../../projects/world-travel/README.md#L19-L34)仍预留实体 LT、RT。这里用 LT、RT 表示用户所说的左右技能位，未改扳机、跳跃或拾取绑定。

**名称核实。** 对读 [079 文本导出](../../projects/world-travel/research/result/task057-string-data.csv#L22010-L22032)和 [WZ 摘要中的 skills、controls](../acceptance/evidence/bishop/cms079.json)。按“强化飞龙”指强化圣龙处理。该技能要求圣龙召唤 `2311006` 达 15 级。后者满级消耗召回石 `4006001` 一颗，持续 140 秒，`type=1`、`attackAfter=500`，两龙不能共用攻击定义。“孙剑移动”按瞬间移动理解，079 本职业名为快速移动。“圣光”取 `2311004`。圣光普照 `2321008` 的动作是 `genesis`，上限 15 体且 `hitAfter=1800`，不在四键内。

**实现范围。** MSC、WT 与 BB 已接入六个技能、双态操作、独立圣龙与两端结算。外观采用已有法师部件组合，武器为 `1372034`。治疗的对怪范围和人数、飞行参数等仍为跨版本推断。当前单人产品没有可扣减的玩家 HP 和实际队伍，恢复量可在模块中验证，游戏内先保留自疗表现及对亡灵的攻击。真实扣血、组队回血与 079 同版逐帧一致性另行验证。

**首版取值**

1. 两箭均为单体一段，先做 450 ms 前摇再飞行。群体治愈保留友方范围和等级参数，单人模式按自己占一名、最多五只亡灵执行。
2. 强化圣龙每轮先按三体。079 满级表独写六体，攻击节点、说明、062 的取数路径与 OpenMS 的实验都支持三体。圣龙需要自己的 `fly`，沿用冰魔兽的地面 `move` 会缺帧。
3. 以现有召唤开关决定肩键。换键只影响下一次受理。079 的 160 秒仅作资源考证，不建倒计时、不显示剩余时间。手动取消时立即回普通组，已受理的人物技能继续，圣龙尚未打出的那一击作废。详见[接入方案](#六msc-与两款游戏的接入方案)。

[079 原件与交叉统计](../acceptance/evidence/bishop/cms079.json) · [170 条等级数据](../acceptance/evidence/bishop/levels.csv) · [150 张画布](../acceptance/evidence/bishop/frames.csv) · [怪物与场景](../acceptance/evidence/bishop/mobs.csv) · [062 指令定位](../acceptance/evidence/bishop/gms062.csv) · [模块差分](../acceptance/evidence/bishop/experiments.json) · [复核步骤](#复核步骤)

## 证据口径

按[原版对齐规范](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)、[三法师行为规格](skill-062-spec.md)和[隐士考证](night-lord-ranged-research.md)区分各类依据。下文裸地址均为 062 十六进制地址，时间单位为 ms，距离单位为 px，以人物或召唤物脚点为局部原点，向右、向下为正。

| 来源 | 本轮复核内容与边界 |
| --- | --- |
| CMS079 直接证据 | 对照[归档清单](../../source-assets/cms079/manifest.json)校验 Skill、String、Character、Effect、Sound、Mob、Map 七份 WZ 和[解析器](../../projects/world-travel/scripts/source-build/reviewed-pins.json)的 23 个文件。只直接认定原文、原值、资源结构与图像内容。[C-035、C-039](../../projects/world-travel/research/source-of-truth/claims.csv#L36-L40)及 [EV-27](../../projects/world-travel/research/source-of-truth/evidence.csv#L28)涉及攻击选择，不能证明主教命中与伤害。[G47、G48](../../projects/world-travel/research/source-of-truth/gaps.csv#L48-L49)仍保留。未新增 `CMS079-PROVEN` 行为 |
| GMS062-RECOMP-REFERENCE | 固定 [e7e4ca7](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be)。保存 227 处地址、文件行、所属函数、进度状态和指令。其中包括 13 处数据区反汇编。`7AB174`、`67C6CA` 等为 RAW-draft，`7BAC94`、`5D5575` 等为 RAW-src。以调用、访存和条件跳转推断，未运行同版程序 |
| OPENMS-REFERENCE | 固定 [07994de](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8)。将 079 参数传入该实现的技能、离线场、组队及召唤模块。用合成目标与模拟时钟记录输出，未运行完整客户端或服务器。跨版本实现只能作为对照 |
| PRODUCT-DECISION | 用户指定双态四键、再次按键取消且无自动到期。保留[现行法师准入](mage-runtime-policy.md)、[既有结算和手动开关](skill-062-decisions.md)作为兼容基线。主教的候选战斗数值、同一步输入顺序与具体物理键位为首版实现选择，待原版与真机复核 |

旧版资料库也将治愈描述为按队员分配、可打亡灵，将圣光描述为群攻，将光芒飞箭描述为单体攻击，强化圣龙满级持续 160 秒。可对读 [Hidden Street 牧师](https://bbb.hidden-street.net/character/class/cleric)、[祭司](https://bbb.hidden-street.net/character/class/priest)和[主教](https://bbb.hidden-street.net/character/class/bishop)。版本差异以本地 079 字段和下述分歧为准。

## 一、技能输入、动作与释放

### 1.1 079 满级参数

测试建议取最高等级，无额外加速。以下直接取 [Skill.wz 和 String.wz 全等级表](../acceptance/evidence/bishop/levels.csv)。`mad` 是资源里的魔法攻击参数，`hp` 是恢复参数。它们都不能当成屏幕上应出现的伤害。空白字段保留缺失含义。

| 技能 | 等级 / MP | 动作 | 元素、威力与范围 |
| --- | --- | --- | --- |
| 圣箭术 | 30 / 24 | `shoot1` | `h`，`mad=80`。说明攻击一个敌人。没有 lt/rb |
| 光芒飞箭 | 30 / 25 | `shoot1` | `h`，`mad=240`。说明单体圣属性。没有 lt/rb |
| 圣光 | 30 / 50 | `magic2` | `h`，`mad=105`，六体，(−170,−50) 至 (170,50)。1、11、21 级起水平半宽依次 150、160、170 |
| 群体治愈 | 30 / 24 | `alert2` | `hp=300`，文字 300%，六名额，缺 `mad` 和 `elemAttr`。1～15 级 (−250,−150) 至 (250,150)，16 级起 (−300,−200) 至 (300,200) |
| 强化圣龙 | 30 / 100 | `alert2` | `h`，`mad=230`，1 级 15 秒，每级加 5 秒至 160 秒。攻击用自身独立矩形 |
| 快速移动 | 20 / 13 | 无独立身体动作 | 前十级 `range=130`，之后每级加 2 至 150，四方向 |

两箭、圣光、圣龙的满级 `mastery=10`。两箭与圣光文字标示熟练度 60%。圣箭术有系统性差值，1 级表为 22、文本为 12，30 级表为 80、文本为 70。群体治愈第 16 级的 `mpCon` 仍为 12，说明已写 24，第 17 级起两者均为 24。证据同时保留两列，数值对照使用表，文字原样保留。强化圣龙与光芒飞箭有 `invisible=1`，单凭该字段不能推断隐藏人物或省略技能图。

六招全部等级都没有显式 `attackCount` 或 `bulletCount`。两箭的单体描述、062 默认段数下限与 [OpenMS 的段数回退](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L44-L69)共同支持每个有效目标一段。圣龙每轮独立计一次，治疗友方不产生攻击段。没有依据为光芒飞箭附加贯穿、治疗或多段，也不按画布数量计段。

### 1.2 分派、支撑与动作时钟

[062 手动技能分派](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L1774-L1829)中，`7B9514` 比较圣箭术，`7B9550` 减 `23435A` 后两次递减选中圣光，`7B95B7～7B95C9` 的区间 `(236A6E,236A70]` 包含光芒飞箭。三者到 `7B95CF → 7BA2E6 → 7BA30E → 7AB174`。治愈从 `7B94F4 → 7B952E → 7BAC94` 先处理队友再进同一魔法路径。圣龙经 `7B9598 → 7B9B40 → 7BB5EB`，移动经 `7B94E8 → 7B9C3C → 7ACDE7`。

- **两箭和圣光**建议沿用 `support`。`7AB37E` 检查支撑，特殊运动分支 `614C6F` 的覆盖范围待证。**治愈**命中 `7AB388` 的例外，但 `7BAD4E/5D` 另查 `6158E9/615923`。建议允许普通跳起和下落，梯、绳均拦。死亡、封印和正在施法仍检查。
- **圣龙**按 `7BB613` 只在落地时新开。主动撤销单独判断。**移动**按 `7ACE9C` 走既有落点求解。保留 WT 从姿势判断与 BB 从实际支撑、水域判断的区别，坐姿、同一步跳跃和攻击、水域特例各端分别回归。[OpenMS 的 actorError](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L269-L286)单独看只拦死亡、攀爬、忙碌和无效动作，不能据此放开所有空中技能。

| 技能 | 079 身体帧，保留正负 | 动作总长 | 候选局部事件 | 20 ms 步首次覆盖 |
| --- | --- | ---: | ---: | ---: |
| 圣箭术、光芒飞箭 | 直接帧 300、150、350 | 800 | 450 发射 | 460 |
| 圣光 | 引用 `alert` 0～2，−350、350、350 | 1050 | 350 判定 | 360 |
| 群体治愈 | 引用 `alert` 0～2，200、200、200 | 600 | 0 恢复与范围攻击 | 首步一次 |
| 强化圣龙 | 同 `alert2` | 600 | 0 创建，攻击另起时钟 | 首步一次 |
| 快速移动 | 无 | — | 成功落点提交 | 当次移动步 |

[062 动作表](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00101.c#L3912-L3917)的引用动作累加负帧绝对值，普通动作 `406719` 用总长减末帧。`7AB405` 从 6 加速度修正，`7AB548/54D` 按时长比例换算。前者边界和 [OpenMS 时钟](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L578-L618)的限制不同。本轮输入武器速度 4、无增益，OpenMS 魔法仍取 6，四个攻击节点实际为 450、450、350、0。圣龙的 0 取自项目召唤惯例。表中时间自成功受理算起，0 表示出生步消费一次，实验第一步从 0 推进到 20。身体解锁、效果末帧、声音结束各用自己的时钟。

**动作释放点。** 基线的 [castTimeline](../../src/simulation/skills/cast-effects.mjs)仅累加负延时，两箭会算出 0，[法师构建](../../projects/shared/avatar-presets/mages.mjs#L78-L113)原先要求普通攻击节点大于 0。现按[已有普通动作取点](../../projects/shared/avatar-presets/skill-plan.mjs)区分直接帧与引用帧，保持魔法速度来源。只为经校验的零时刻动作开放出生节点，复用 [executionNodeDue](../../src/simulation/skills/skill-execution.mjs#L5)，不把治愈推迟到动作末尾。

## 二、两种箭和圣光怎样打中目标

### 2.1 圣箭术与光芒飞箭

**062 预测。** 两箭走 [`7AB5DE～7ABAFF`](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L2825-L3227) 的带球单目标分支。对照[既有射线](../../src/simulation/skills/ray.mjs)和[锁定弹体](../../src/simulation/skills/projectile.mjs)分成四步。

1. 从脚点沿面向在 50～300 内查找。中心线 Y=−28，每次前进 20，最后一条截在 300。`5D5804` 以每条起点距除 4 向零取整作半高。第一条 X=[50,70)、Y=[−40,−16)，最后一条 X=[290,300)、Y=[−100,44)。只碰边不算相交。`7AB6EA/707` 有优先查询和回退。建议先沿用产品已有目标资格，找最先有交集的一条，平局按各端稳定顺序。近身空档不额外触发拳套近攻。
2. `7AB72A → 5C5BBC` 用前方 50～300、Y=[−28,−27) 的窄带取点。按轴与已选受击框求交，分离的轴延至框内一像素，中心向零截断。`7AB955 → 86156F` 另有从人物侧起算的有向地形检测，可清锁。正式场景未提供完整合格线段前保留现有地形策略。[已有地形差分](mage-n1-n5-evidence.md#L73-L101)可用只在前 50 内的一段障碍复验。
3. 发射点 S=(±50,−28)，无目标终点 E=(±300,−28)。`7AB965～994` 对两轴距离求模、乘 `8ED708` 后经 `87AC9C` 截断。候选飞行时长为 `trunc(hypot(E−S) × 1.5)`。`7ABA74` 建弹，`7ABA92` 无目标时跳过目标反馈，`7ABAAF` 加飞行用时，`7ABAF9` 写一个目标。空放仍有飞行，水平路程 250，用时 375，动作后第 825 到达，20 ms 步首次覆盖为 840。
4. `7AB9A6` 的父位置与建弹调用支持目标相对轨迹。建议使用[合击现行规则](skill-062-decisions.md)的目标位移法。受理冻结实例、代次、P0、S、E。显示位置为 `S + (E−S) × 进度 + P(t)−P0`。前摇移动也累计，生命期固定。目标移动、越过发射点或中途另一怪挡路都不换人，改变姿势框不漂移。到达仅同图同代存活且允许受击的原目标能结算。死亡重生、部件关闭或场景失效不把攻击转移给别人。插值、方向旋转和遮挡边界待同版实测。

**OpenMS 差分。** [目标选择](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L433-L564)在释放阶段选取，[reserveShot](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L719-L792)从同样的 S 飞向当时整框中心，时长取距离的 1.5 倍向零截断，最小 1，有死亡代次。项目建议仍在受理时锁定。两个技能、左右方向共 28 个样例在 [rays 与 drift](../acceptance/evidence/bishop/experiments.json) 中可查。

| 右向样例，脚点 (0,0) | 模块实测或推演 |
| --- | --- |
| Y=[−30,−26)，X=[48,50)、[49,51)、[300,302) | MSC 与 OpenMS 顺次为不选、选、不选。首条 Y 上沿只贴 −40 也不选 |
| 框 X=[151,160)，Y=[−55,−48) | 首条命中起点 150。OpenMS 终点 (155.5,−51.5)，162 ms。MSC 取 (155,−48)，现行 800 px/s 按步飞 140 ms。062 候选同取点飞 160 ms，450+160 后首次覆盖为 620 |
| X=[249,251)，Y=[−30,−26) | MSC 取 (250,−27)。125 ms 时原目标不动与横移 40 的弹体 X 为 149、189。窄带中点 −27.5 向零截断造成细微差异。相同坐标换代仍为零命中 |

**需要保留动作结束后的弹体。** 两箭后摇 350。20 ms 下现行速度的寿命上界 340，候选 1.5 ms/px 的上界 400。用后者时，基线的[构建约束](../../projects/shared/avatar-presets/mages.mjs#L144-L155)对下一招的 0 节点也会报重叠。[WT 动作收尾](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L149-L159)原先还会取走当前弹体。现只在两次实际发射之间核算弹体槽位，让在途弹独立于身体，按地图实例、施法序号和目标代次推进。首版沿用两端的 20 ms 逻辑步，从发射步后开始累计飞行时间。这与原版连续时钟的理论到达时间可能差一逻辑步。远箭发射后手动取消召唤，800 时按治愈，旧箭仍应到达。保留合击等旧技能原速度。

**WT 可区分样例。** 在光芒飞箭发射后按 V 取消强化圣龙。序号 n 的箭锁定 X=[299,301)、Y=[−29,−27) 的远怪，近处另放 X=[28,32) 的亡灵。按 [delayedArrow](../acceptance/evidence/bishop/experiments.json) 推演，身体 800 解锁，序号 n+1 的治愈可在 820 先结算，箭的截止为 450+373=823，840 才结算。若二者都有效，[反馈检查](../../projects/world-travel/systems/adventure-map/combat/player/attack-feedback.mjs)仅允许与当前在途弹的技能 ID 和序号一致的旧来源登记一次，事件号继续递增。同一步有两种来源时，[飞行与持续攻击合批](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L249-L314)保留先前直击的结果，按来源分别提交。安装包用例已覆盖两种时序，包括先撤销再发射的情形。

### 2.2 圣光、范围结算与数字

`7AB605/626` 分出治愈与圣光。`7ABB05` 起读取范围，圣光走 `7ABD13 → 5D528B`。按人物原点同时查左右两侧的 340×100 矩形，合计最多六个目标，每个一段，无飞行。按受击框的正面积相交，不能按画布外沿、怪物脚点或整屏选人。样例 X=[169,171) 命中，[170,172) 不命中。Y=[50,52) 不命中，[−51,−49) 命中。OpenMS 与 BB 选框函数在这些输入上一致。

[062 魔法目标记录](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L3395-L3508)在选完之后有余数与交换 `7ABD40/54`，接着 `7ABD6E → 7ABDFD → 7ABE3F/4B` 将下一目标的延时增加 `0x32`。`7AC068/8D` 加入反馈队列。`2321008` 特判跳过增量，圣光 `2311004` 不在豁免内。召唤 `67CF23 → 67D06C` 也有相似路径。

| 一个动作内的受击反馈候选时刻 | 起算点 |
| --- | --- |
| 圣光 350、400、450、500、550、600 | 人物动作开始，满六体 |
| 单人治愈 0、50、100、150、200 | 人物动作开始，五只合格亡灵 |
| 圣龙 990、1040、1090 | 本轮 `attack1` 开始，三体 |

**50 ms 分隔的是不同目标的反馈。** 没有相应的多段攻击或服务器逐次扣血证据。建议仍按产品稳定序选敌并在释放或到达步一次提交每个目标的结果，按上表错开命中图和对应数字，保留已提交的数值和定位信息。延迟反馈不再掷骰、改变仇恨、补扣 HP 或再次击杀。误差分别记录相对逻辑步和第一张实际显示帧。原随机换序、数字与受击动作是否同帧待核。

### 2.3 三个常量如何复算

[062 数据区甲](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0023b.c#L242-L245)和[数据区乙](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0023b.c#L2036-L2044)在 lifted 文件中被显示为 x86 指令。[复核函数](../acceptance/evidence/bishop/verify.py)按相邻地址、操作数和指令长度推回候选字节，再解为小端 double。例如连续三条 `xor esi,[ebx]` 对应六个 `33`，紧接的 `jecxz` 从 `8ECB68` 跳到 `8ECBA7`，位移为 `3F`。这组推导未直接读取原程序常量段。数值属于较强的跨版推断。

| 位置 | 候选小端字节 | 数值与使用点 |
| --- | --- | --- |
| `8ECB60` | `33 33 33 33 33 33 E3 3F` | 0.6，治愈对怪物的四条边，`7ABB3B～6B` |
| `8ED700` | `33 33 33 33 33 33 D3 3F` | 0.3，治愈攻击公式中与人数相关的项，`66EB5F` |
| `8ED708` | `00 00 00 00 00 00 F8 3F` | 1.5，`7AB98C` 距离转飞行时间，另见 `66EB54`。[此前 079 同形分支对照](mage-n1-n5-evidence.md#L105-L115)和 OpenMS 均支持飞行候选值 |

## 三、群体治愈、圣属性和 Boss

### 3.1 同一次施法的两类接收者

**079 原文**说恢复周围成员 HP，恢复量随人数变化，也能伤害周围黑暗属性怪物。技能自己没有 `elemAttr`。满级 `hp=300`、`mobCount=6` 和一个大矩形都直接可见。仅凭这些值不能确定是否给每个人回 300%、能伤害哪些怪物、对怪是否也用整个矩形。

**062 的优先候选。**

1. [队友处理](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L3715-L3771)于 `7BADA7` 调 [`7BD3C9`](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ef.c#L1818-L1901)。循环六个成员槽，自己计入，其他人要能在场内解析、通过状态和位置点检查。`0x12` 对应的死亡状态由复活技能例外分支旁证。单人 `7BD4F9～50A` 回传 1。`7BADE0/7BADF6` 在 `7BAE05` 魔法调用之前走完队友路径，调用时把人数传入。
2. `7AB429～458` 将上限限制到 1～15 后减人数。满级建议用 `max(0,6−合格友方人数)`，单人五怪，六人零怪。满血仍占友方名额，缺血决定实际恢复量。`5D565F～66E` 在写入候选后才比较数量，满队时原路径是否有额外保护仍待测。产品应在零名额时跳过怪物扫描。
3. `7ABB30～6B` 仅在治愈分支将矩形四边分别乘 `8ECB60`。先按 0.6 试验。满级友方横纵半宽 300 / 200，怪物 **180 / 120**。低等级怪物为 150 / 90。x87 与宿主浮点中间精度有别，整数边界再测内外各一像素。
4. [怪物专用筛选](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L2371-L2411) `7ABCF1 → 5D5575` 要求模板 `+140` 的布尔值为真，排除 `+1D8` 非零及若干不可用状态，再取 `5C5B12` 的框求交。[模板读取](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00176.c#L3340-L3370)可追到字符串池 `483`、取整转布尔、写 `+140/+148`，尚未读到该键原文。结合 OpenMS 和样本，推荐用 `Mob.info.undead === 1`。保留无敌、禁用技能、不可选部件等前置检查。`+1D8` 的精确语义未定。

**OpenMS 的不同做法。** [eligible 和 impact](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L539-L564)明确单独检查 `undead === 1`，用全矩形独立选怪。七只亡灵样例选六只，X=180 或 Y=120 外仍可能选中。空场也执行 [heal](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L866-L878)。离线治疗取缺血量与 `trunc(自身最大HP × hp / 100)` 的较小值，满血不发恢复事件，权威组队治疗开启时本地跳过。[服务器筛人](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/server/src/party-skills.js#L26-L92)要求同场、存活、有效队伍，脚点左上含、右下不含。[组队算法](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/server/src/party-skills.js#L198-L206)把施法者最大 HP 形成的池均分，只按合格友方数除并截断，以各自缺口封顶。

| 施法者和每位同伴均为 100 / 1000 HP，满级 | 1 人 | 2 人 | 3 人 | 4 人 | 5 人 | 6 人 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| OpenMS 每位实回，实调服务器函数 | 900 | 900 | 900 | 750 | 600 | 500 |
| OpenMS 独立怪物上限 | 6 | 6 | 6 | 6 | 6 | 6 |
| 062 共享名额推演，零以下截断 | 5 | 4 | 3 | 2 | 1 | 0 |

[实验明细](../acceptance/evidence/bishop/experiments.json)中 `party` 记录的 `changes[].hp` 是增量。另将四人中的最后一人改为满血，`fullFourthMember` 实回依次为 750、750、750、0，满血者仍参与均分。`limits` 的 `bb` 使用原范围，`candidateBB` 只替换几何范围，实测 [179,181) 和 [119,120) 各有交集，[180,181) 和 [120,121) 各自落在右、下边缘之外。对照组不代表 BB 已经实现治疗或亡灵过滤。

**对产品的建议。** MSC 用一次施法快照产出友方名单和可受击怪物名单。现有单人 WT、BB 没有玩家 HP 损耗与真实队伍回复流程，保留自己一个活人名额和施法表现。没有可写的 HP 或实回为 0 时，不造回血数、无敌、复活、解异常或额外伤害。以后若引入玩家生命值，实回大于 0 才显示恢复数字，离线和权威回复只能提交一次。治疗分支不依赖是否选到怪。敌方分支先查资格再扣名额、再走现有结算。无合格敌人时不为普通怪显示 MISS，不消耗其命中随机数。这样未开龙时，大多数 Boss 场景的右键只有施法表现，单体输出仍可用圣箭术。

### 3.2 原版伤害资料能证明到哪里

- **062。** `7ABECC/CF` 合并友方人数与敌方命中数，再经 `7ABF17～5B` 传到 [`66E687`](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L6130-L6220)。治愈在 `66EA82` 分流，读等级不同偏移，见随机区间、人数相关系数与 `66EB81` 除法。普通魔法走 `66EB90` 的 `+34`。因此不能拿友方实际回复或 300% 直接充当怪物伤害。魔法 `66EC71` 和召唤 `67CF89 → 66F203 → 66F48B` 都能追到 `66E37D → 66E4A0` 的属性分支。`66EE24` 后局部下界与 `7AC033` 后置清零分支共存，不能保证每击至少 1。尚缺同版服务端属性、命中和最终核算。
- **OpenMS。** [伤害实现](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L44-L112)把有 `mad` 的技能以及治愈归为魔法，用 `mad` 或治愈的 `hp` 作为百分比输入，还经过武器、Boss 加成、防御、暴击和等级等现代公式。[属性读取](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-skill-status.js#L138-L151)和[倍率](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/shared/combat-formulas.js#L150-L155)在忽略抗性为 0 时，将假设基础 100 的圣攻击按无 H、H1、H2、H3 分别算为 100、0、50、150。本轮治愈元素参数显式传空值，29 个记录样例中此单项均为 100。该实验只比较属性函数。
- **产品。** 分开保存能否被治愈攻击、技能元素、攻击来源是否魔法、当前是否能受击。圣光描述提到对亡灵和恶魔更强，未见足以还原独立叠加倍率的依据。建议保持现有数值政策，不加属性倍率、职业魔攻、MP 或额外 Boss 增伤。即使两箭沿用同一伤害区间，仍保留原技能身份、特效、声音与锁定事件。

### 3.3 哪些怪物能验证差异

[逐模板清单](../acceptance/evidence/bishop/mobs.csv)以 079 Mob.wz 各模板自身的 `info` 为准，保留 `link` 供检查，缺值不从外观共用模板补齐。1614 个含 info 的模板中有 151 个 `undead=1`，其中 H3 有 79 个，无 H 有 67 个，H2 有 3 个，H1 有 2 个。另有 67 个 H3 明确为 `undead=0`。例如 `9300086` 黑甲凶灵是亡灵但有 H1，且链接 `8170000`。**只查圣弱点会同时漏选和误选。**

按 [WT 地图范围](../../projects/world-travel/scripts/m10/scope.mjs)核对 271 张地图，16 张的 Map.wz/life 含亡灵，共 14 种亡灵模板。下表为原始放置记录。是否已生成、是否为可战斗实例、是否同处一个判定框，仍要在实际版本验证。

| WT 场景 | 样本与预期 |
| --- | --- |
| `222010300` | 书生鬼 `6090003` 一处，boss=1、undead=1、无 H。三尾狐 `5100004` 21 处，undead=0、F3H3。同图测试治愈只选书生鬼，两箭和圣光都可选三尾狐 |
| `220070200` | 死灵 `7130010` 29 处。用六只以上聚集样本区分单人治愈五名额与圣光六体，分开测纵向高度 |
| `230040000`、`230040100` | 骨骸鱼 `8140600` 分别 16、10 处，undead=1、F2H3。两图 `swim=1`，同测水域施法与移动限制 |

按 [BB 当前配置](../../projects/boss-battle/content/project.json#L22-L35)和各战斗的部件、召唤物、雷种类共核对 26 个模板。**按亡灵标记只有时间球通过。** 实际攻击仍须过当前阶段、存活、范围、免疫和可选性判断。

| BB 场景 | 079 字段与建议回归 |
| --- | --- |
| 甲板 `200090010` | 蝙蝠魔 `8150000` 是 S1H3，非亡灵。治愈不选。检查两箭、圣光与飞龙在移动目标和船舷遮挡下的表现 |
| 扎昆 `280030000` | `8800000～8800010` 及六个召唤模板均非亡灵。召唤物中除 `6230101` 外五种含 H2。多框手臂只计一个部件，检查同次最多六个部件、转阶段无补选与物免魔免 |
| 闹钟 `220080001` | [时间球是首个可受击槽](../../projects/boss-battle/scripts/clock.mjs#L26-L39)，`8500000`，boss=1、undead=1。[3700 ms 出现](../../projects/boss-battle/test/clock.test.mjs#L57-L69)后可测治愈。`8500001～4` 两个后续形态和两种雷均非亡灵，换代即停止资格 |
| 双鱼王 `230040420` | `8510000`、`8520000` 仅 F3，`8510100` 为 F1L1，均非亡灵。检查两条血栏、左右独立免疫、隐藏或关闭受击框、同槽重生和数字分流 |

## 四、强化圣龙的独立生命周期

### 4.1 原版资源与攻击人数

[079 攻击节点](../acceptance/evidence/bishop/cms079.json#L261-L340)是 `232.img/skill/2321003/summon/attack1/info`。`type=0`，`attackAfter=990`，`mobCount=3`，左向范围 (−200,−150) 至 (0,30)，右向镜像。没有 `priority`、半径 `r`、偏移 `sp`、`bulletSpeed` 或独立球图。建议从龙的位置做一次矩形打击。龙的吐息由攻击帧自身绘制，不另外发射追踪球，不复制冰魔兽的优先来源或冰冻。

**为何选三体。** 079 等级 1～29 的 `mobCount` 为 3，30 级突变 6。中文描述上限和 `attack1/info` 都为 3。062 [攻击表读取](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019f.c#L3642-L3661)与 `67F046～80` 分别写攻击对象的 `+24` 和 `+70`。[攻击入口](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019f.c#L303-L336)在 `67C7B7` 调该读取器，`67C7DE` 取 `+24` 作两侧查询的上限，`67CC9A` 取 `+70` 作时间。字段名称仍含反推成分。OpenMS 同时持有等级 6 和攻击 3，本轮以六个同侧有效目标实调外部攻击，选中三只。原表保留 6，运行建议另取攻击上限 3。

### 4.2 创建、跟随、选边、出手、退场

| 环节 | 062 线索 | OpenMS 与 MSC 的区别 | 主教建议 |
| --- | --- | --- | --- |
| 创建 | `67AE01/11` 读取的两个字节进入 `+AC/+B0`，`67AF57` 调运动初始化，`67B17F` 写时间。缺对应服务端模式值 | [OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-summons.js#L67-L132)从主人坐标播入场，按 `time` 倒计时。[MSC](../../src/simulation/skills/player-summon.mjs#L86-L126)从脚下可用地面旁建实体 | 人物 `alert2` 600，龙 `summoned` 720，两条时钟并行。开关成功提交即换键，入场不攻击。无效操作不生成序号、声音或虚假生效状态 |
| 跟随 | 有模式分派，未锁定本技能的实际飞行速度、停距与跨层方式 | [OpenMS 分派](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-world-rules.js)将强化圣龙归为 follow，基础龙为 circle。空闲时以 180 px/s 追主人身后 60，同脚点 Y。100 ms 向左移动 18，缺 move 会退到 stand。MSC 冰魔兽偏移 64，地面每步 3，距离超 300、高差超 80、换层或主人一步横移至少 120 有重定位逻辑 | 复用实体身份和回收流程，增加飞行跟随，移动播 `fly`，停下播 `stand`。初测用 OpenMS 停距与速度，身体高度按帧原点。大位移用现有重定位阈值做对照，越平台、绳梯、瞬移、船舷分别复验 |
| 选边 | `67C807 → 67C819 → 67CA46` 明确单列 `2321003`。`2311006` 走另一支。以龙为原点，`67CA9A` 原框、`67CB16` 水平翻转框分别查，[比较两侧](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019f.c#L512-L653) | [OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-summon-targets.js#L49-L81)用怪物坐标点和含两端的矩形计数。MSC 用有效受击框、同实例去重、距离与稳定键排序。冰魔兽同分保留当前朝向 | 每侧先限三体再比数量，最多打其中一侧。多框不重复。原版列表顺序待测。建议保留 MSC 的严格框相交与稳定次序，平手单列圣龙策略 |
| 出手 | `67CC9A` 读延时，`67CF04～2B` 的矩形分支加目标序号 × 50，再经 `67D06C` 发送受击反馈 | [OpenMS 外部攻击](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L1166-L1234)到点重查范围。MSC 起手锁名单，出手时复核范围、身份和出生代次，不补选 | 攻击时暂停普通跟随。按起手方向在 990 跨点复核一次，位移出框、死亡换代或失去资格均不补。主人可独立施法与转向。瞬移重定位若打断攻击，清待处理目标，保留已消耗的间隔 |
| 结束 | 079 有 `die`，仅有帧不能裁定哪些退出原因播放 | OpenMS 试验到期直接 stop，未播 die。[跨图继承](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-world-controller.js#L480-L519)携带剩余时间。MSC 撤销后只播退场 | 按键撤销或按既有规则清除时，先换回普通组并禁止圣龙新命中。无自然到期。仍在本图时播 890 的退场，20 ms 步首次到 900 隐藏。场景销毁直接清。新召唤使用新序号，旧退场不能清掉新龙 |

**同分方向有可复测分歧。** `67CB5C` 比较主人 X 与龙 X，`67CB5F～73` 仅对强化圣龙翻转布尔值，`67CB83` 真时取第一组。若按 079 原框朝左，推得同分倾向主人一侧，同 X 时向右。龙在 0、两怪在 ±30，主人依次在 −20、0、20，062 候选目标为 −30、30、30。OpenMS 实调为 30、−30、−30。建议优先测 062 候选，固定龙的原朝向后单独交换主人侧，再反转原朝向，区分三种策略。

### 4.3 两种攻击节奏如何区分

[062 本地主动分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019e.c#L5284-L5307)要求 `+BC` 非零、`+D0` 取值不大于 −1、`+B0=1`。`653317` 仅对两个其他编号把 3000 缩到 1500。`67BA26～33` 要求 `now−last > 3000`，`67CBC7` 无目标退出，`67D20F` 在成功发起时更新时间。**该门槛本身可追踪，强化圣龙是否一定收到该模式仍待证。**

- **建议的第一版**沿用 MSC 按创建和上次起手计时，入场也计入。持续有目标时，3000 不起手，3020、6040 起手。每轮 990 到点，20 ms 步跨点为 4020、7040，动画 1620 独立结束。无目标继续等，不能空耗下一个三秒。若在 4000 之后、首次命中步之前撤销，该轮为零。
- **对照样例**见 [dragon](../acceptance/evidence/bishop/experiments.json)。把 079 时长、范围和优先级 0 输入现有 MSC，在同一地面静止运行，得到上述 3020 / 4020 和 6040 / 7040。此实验未让冰魔兽分支实际飞行。OpenMS 用模拟播放槽每步先扣 20，720、2340、3960 开攻，1700、3320 命中。它在起手步已经累计 20，差一模拟步来自计时顺序。原版录像应同时采创建、入场末帧、首次起手、第一击和第二次起手，单看吐息长度不能判定间隔。

## 五、快速移动、画面与声音

### 5.1 快速移动复用边界

`2301001` 在 079 只有图标与等级参数。[Effect.wz 的 BasicEff.img/Teleport](../acceptance/evidence/bishop/frames.csv)为 4×80，四帧原点依次为 (34,122)、(25,105)、(20,94)、(17,61)。[Use 哈希](../acceptance/evidence/bishop/cms079.json)与 `2101002`、`2201002`、`12101003` 完全相同。保留独立技能 ID 和图标，复用同内容页及脚点特效。公共图与此 ID 的关联由现有法师和分派支持。

- 062 `7AD273` 写待移动，`7A5D59～6B` 在提交时加 `0x258` 即 600。[OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-world-controller.js#L281-L287)在提交前后各播一次并写 90。建议沿用 [MSC 落点求解](../../src/simulation/movement/teleport.mjs)，成功才产生一个落点闪光、一次声音和 600 ms 锁。
- 需地面支撑、有效方向与落点，左右优先。水平候选高差绝对值小于 80。上下排除当前段，向下无近候选时才查两倍距离以内的下一层。站立、坐姿、绳梯、无方向、越界、斜坡、向上与进门争用分别验。正式路径不直接启用未完成的有向线段探针。
- 模块样例从 X=64 向右落于 214。599 受锁，600 可用，`swim` 或 `fieldLimit & 2` 阻止。BB 四图原始 swim 均为 0，含海底双鱼王。甲板 fieldLimit=401530 命中禁用位，其余 74364、8440、8312 不命中。[甲板例外](../../projects/boss-battle/systems/boss-map/deck.mjs#L43-L47)和[移动调用](../../projects/boss-battle/systems/boss-map/runtime.mjs#L215-L224)没有为本技能解除禁用。两套肩键共用同一移动锁。

### 5.2 079 特效轨道

[逐帧明细](../acceptance/evidence/bishop/frames.csv)含帧号、相对起点、原延时、宽高、原点、透明度和 RGBA 摘要。人物施法效果建议从受理起播，随人物位置和本次方向，球从发射起播，命中图在目标的反馈点播。独立尾效可与下轮动作并存。

| 技能 | 施法 / 召唤帧 | 弹体与命中帧 |
| --- | --- | --- |
| 圣箭术 | `effect` 7×100=700 | `ball` 三张 83、79、81×11，原点 (41,5)，三张都缺 delay。`hit/0` 3×80=240 |
| 光芒飞箭 | 15×60=900，身体解锁后还剩 100 | 单张 90×19，原点 (47,10)，delay=100，建议飞行期间保持。`hit/0` 7×60=420 |
| 圣光 | 11×95=1045，`z=−1`，排人物后方 | `hit/0` 2×200=400，第二张 255→0 |
| 群体治愈 | 10 帧 1170，最后 300 渐隐。友方 `affected` 为 6×100+300=900 | 敌方 `hit/0` 同为 900，`pos=2`，末帧渐隐。敌我逐帧 RGBA 相同，友方原点 Y 大 70，首帧分别 (26,66) 与 (26,−4) |
| 强化圣龙 | 无独立 `effect`。`summoned` 6×120=720，`stand` 12×150=1800，`fly` 6×150=900，`attack1` 18×90=1620，`die` 六帧 890，末帧淡出 300 | 第 11 号帧从 990 开始，帧号自 0 起。技能根 `hit/0` 7×120=840，`pos=3`。没有 `summon/move` |
| 快速移动 | 公共图 320 | 无攻击与命中图 |

圣箭术缺延时，先用 [OpenMS 提取器缺省值](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/extraction-frames.js#L3-L10)每帧 120、周期 360 做对照，只为此分支补表现参数，证据列保持空白。球图循环时长不控制飞行和伤害。治愈的 `affected` 与 `hit` 可共享纹理，但要保留两个轨道、接收者和原点。先对施法者播 `effect`，同一人是否还叠 `affected` 用自疗与队友两组画面复核，防止同一处重复闪光。

[062 命中挂点](mage-n1-n5-evidence.md#L145-L164)的 `5CA3B4` 对 2 取 `+F4`，疑似随帧变化的特征点，对 3 取非空框中心挂 `+EC`。尚无全局位置字典。建议先沿用各目标主框中心，保存 pos 与每帧原点供差分。用偏头、翻转和多框 Boss 分辨头点与中心，不能合并整只 Boss 的全部部位。

### 5.3 声音

079 的 `Sound.wz/Skill.img/<id>` 六项均只有 `Use`。下表由[同一复核过程](../acceptance/evidence/bishop/verify.py)直接解码，按单声道 24 kHz 每 10 ms 算能量，记录相对峰值 −30 dB 以上窗口的开始时间。长度为原节点标称值。这些窗口描述音频内容，不据此剪头或推迟事件。

| 技能 | Use 长度 | 首窗 / 峰值窗 / 末窗 |
| --- | ---: | --- |
| 圣箭术 | 2007 | 80 / 630 / 1360 |
| 光芒飞箭 | 1206 | 70 / 520 / 910 |
| 圣光 | 2455 | 80 / 670 / 2040 |
| 群体治愈 | 2636 | 80 / 430 / 1520 |
| 强化圣龙 | 1999 | 60 / 300 / 1470 |
| 快速移动 | 1844 | 100 / 390 / 870 |

参考 [OpenMS 的 publishCast 与 hit](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L389-L442)。建议一次成功施法按提交序号播一次 Use，空放也播。拒绝、撤销、跨图恢复、发布回滚及重试均不得多播。未见六招独立 Hit 或圣龙每轮吐息音源，不为每个目标重播 Use。怪物受击或死亡音仍随产品实际结果独立处理。真机叠音、音轨与出手首帧差还需录屏同步验证。

## 六、MSC 与两款游戏的接入方案

原版提供技能和画面参数。用户指定的手动开关和两套肩键覆盖 079 的限时召唤行为。实现沿用一个法师角色、一份技能集和冰魔兽的召唤开关。圣龙独立飞行与攻击，换键时保持人物外观、身体键、装备、姿势、移速和跳跃值。

### 6.1 一个开关如何控制两套技能

[冰魔兽的动作受理](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L162-L170)和 [BB 召唤受理](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L104-L108)已有 `summon = {id, serial}`。WT 由人物状态持有，BB 由技能状态持有。只要当前主教会话已提交的 `summon?.id === '2321003'`，就用强化组。`serial` 用于区分先后两次召唤。地图上的 `companion` 可以尚在入场、暂时不可见或还在退场，不能用它判断当前键位。禁止从 `level.time` 建立截止时刻，也无需额外保存一个布尔开关。

在[法师预设](../../projects/shared/avatar-presets/mages.mjs)保留 `buttons` 作为默认四键，增加只含两个替换项的可选字段。编译后的绑定如下。

```js
{
  buttons: {
    leftBumper: '2301005', rightBumper: '2301002',
    north: '2321003', east: '2301001'
  },
  summonBindings: {
    summonId: '2321003',
    leftBumper: '2321007', rightBumper: '2311004'
  }
}
```

1. [注册与绑定](../../src/simulation/skills/player-skill-set.mjs)保留 `normal`，注册四个手动攻击和一个召唤，瞬移仍由独立描述提供。预先解析默认四键，再只替换两条肩键命令，共用 V 和 X 的命令对象。现有 `used` 覆盖性检查取两组技能的并集，仍拒绝漏绑、无关职业、缺动作、跨槽重复和不匹配的召唤 ID。[拳手变身](world-travel-form-skills.md)另有 `morphId`、换身体和取消位，保持原路径。
2. [共享准入](../../src/simulation/skills/cast-admission.mjs)补六项规则，两组四键都验证。两箭、圣光按支撑起手，治愈可在普通跳落时用，禁止梯绳。新召唤需落地，取消走已有 `dismiss`，移动复用落点准入。校验两组配对关系，单独检查职业和槽位还会放过“光芒飞箭配群体治愈”的错误组合。覆盖表参与[修订计算](../../projects/shared/avatar-presets/skill-plan.mjs#L5-L7)。
3. 绑定查询扩展为 `command(form, button, summon)`，省略第三参时保持旧行为。预检、受理、长按重试都取同一状态。缓存不可变命令表，活动开关每次从本次提交的状态读取。已受理的动作、投射物、命中图和声音始终用受理时保存的技能 ID 与序号。
4. 只有绑定会随召唤改变的职业才需要重置肩键重复。以[现有 repeatAttack](../../src/simulation/skills/skill-timing.mjs)加上当前技能 ID 与召唤序号校验。成功开关、驱散或切图时清连放及待重试的旧肩键。松开后新按才可启动另一招。旧命令在重试前再校验一次，避免同批模拟步先取消后又开启时复用上一轮按住的键。

| 事件 | 预期行为 |
| --- | --- |
| 第一次有效按 V | 接受时写入召唤序号，当次提交就启用光芒飞箭、圣光。人物 600 ms 解锁，龙 720 ms 入场结束，二者独立。失败不换键、不播音、不生成虚假召唤 |
| 松开 V、按住 V、超过 160 秒、无敌人 | 同一召唤继续生效。没有持续时间或自动续期。主教只有两侧肩键上的技能参与长按连放，V、X 只响应新按下 |
| 再次有效按 V | 接受撤销立即回圣箭术、群体治愈。即使圣龙仍有 890 ms 的退场图，也不得再选敌、出手或延迟换键。撤销不播第二次 Use，不追加施法锁，也不缩短已有动作锁 |
| V 与肩键同批输入 | 优先处理有效开关。同批尚未受理的肩键不顺带发招。较早已经受理的动作继续，禁止追溯改招。V 被拒绝时不切换 |
| 人物施法途中撤销 | 光芒飞箭受理后第 200 ms 撤销，仍以原 ID 在 450 发射。圣光在 340 撤销仍按 350 判定。继续使用原方向、原点、目标、节点和尾效。下一次新按才使用普通组 |
| 圣龙出手当步撤销或被驱散 | 手动撤销先于该步尚未提交的龙击。BB 的怪物驱散在玩家释放之后处理，保留本步已结算的结果，再停止后续攻击。新龙序号必须不同，旧退场或旧目标不能作用于新龙 |
| 暂停、失败重试、同图传送 | 暂停冻结动作和攻击时钟。发布失败不改变按键、随机流、序号与轮次。重试用原序号。快速移动保留开关和攻击间隔。同图上下文重建按既有规则接续随从，清旧输入和飞弹 |
| 同职业切图 | 成功提交时清旧地图的攻击、弹体、目标和表现。传递开关 ID 和序号，在新图创建一只，从创建时重新计攻击间隔，不重播 Use，不补发旧图攻击。切图失败保留原状态 |
| 死亡、重生、换职业、新游戏 | 若宿主提供玩家死亡事件，死亡时清召唤、连放、动作和相关反馈，重生用普通组。真正换职业或新游戏清理。单改移动档或在外图保存待生效职业时保留当前状态。开关不写永久存档 |

### 6.2 MSC 和共享构建

| 改动位置 | 实现与验收要点 |
| --- | --- |
| [提取器](../../projects/shared/avatar-presets/extract_mages.py)、[技能编译](../../projects/shared/avatar-presets/skill-content.mjs)、[法师构建](../../projects/shared/avatar-presets/mages.mjs) | 统一枚举两组并集，增加 `affected` 和 `fly`。重建法师证据时从 12 招校验到 18 招。圣箭术只给三张缺延时的球图补候选 120 ms。区分直接帧与引用帧，确保两箭 450、圣光 350、治愈 0。召唤仍是 0 创建。`affected` 与 `effect` 用不同轨道 ID。原始 MP、mad、time 和等级人数只留在原值层 |
| [施法和执行](../../src/simulation/skills/skill-execution.mjs)、[弹体](../../src/simulation/skills/projectile.mjs) | 复用出生步零节点和原目标相对轨迹。两箭按 1.5 ms/px 候选单列，旧职业速度不变。只比较两次发射是否会争用同一槽。两箭间最短发射间隔 800 ms，大于 400 ms 上界，保留一个独立飞行槽即可。要允许在途时新开治愈或召唤，见第二节的 820 / 840 样例 |
| [召唤逻辑](../../src/simulation/skills/player-summon.mjs)、[召唤投影](../../src/presentation/projection/player-summon.mjs) | 复用入场、严格大于 3000 的攻击间隔、三体选边、锁定复核、序号与退场。增加飞行跟随分支，初值为身后 60、180 px/s，使用 `fly`。冰魔兽保留地面 `move`。跨层时为龙提供有效 `layer/platform` 排序依据，空中沿用上次有效层，重定位时同步更新。攻击延时 990，动作 1620，优先来源 0 |
| [现有怪物提取](../../projects/shared/avatar-presets/extract_mage_mobs.py)、[冰属性索引范例](../../src/simulation/skills/ice-affinity.mjs) | 同源生成按本模板 ID 查询的亡灵标记，依据 `info.undead===1`，保留来源哈希和只读校验。不要通过图像 link 继承。两端共同调用同一资格函数，不扩写所有地图的受击模板。未知模板禁止治愈伤害。圣属性 H 值留作对照，当前无需倍率表 |
| 治愈的友方与敌方处理 | 共用施法原点与人数快照。单人先记自己一名，敌方上限 `max(0,6−人数)`，采用 062 推断的 ±180 / ±120 范围，友方 ±300 / ±200。按技能过滤后再限数，释放时复查。无合格敌人也正常施法。没有实际 HP 变化时不造恢复数字，不给普通怪 MISS，不复活或解除异常 |
| [职业选项](../../projects/shared/game-settings/avatar-settings.mjs)、[预览](../../src/presentation/settings/loadout-preview.mjs#L53-L99) | 增加主教，预览列出“无圣龙”“圣龙生效”两行肩键，V 和 X 各显示一次，说明“再按取消”。设置面板并列展示两组图标，战斗中可通过圣龙的出现与退场辨别状态，没有倒计时。职业与移动档按原市场规则生效。装备未指定，首版使用已审核的法师部件。可逐帧核对 `shoot1/magic2/alert2` 手位、镜像和遮挡 |

### 6.3 世界旅行

1. **装配与资源。** [设置构建](../../projects/world-travel/scripts/test-hub/settings-content.mjs#L65-L136)更新职业清单。[计划组装](../../projects/world-travel/systems/adventure-map/presentation/combat/form-plan.mjs#L111-L194)带入六招及覆盖表，分开保存治愈原始名额 6、单人最多 5 和龙攻击上限 3。[资源准备](../../projects/world-travel/systems/adventure-map/presentation/combat/attack-feedback-projection.mjs#L24-L33)在 `forms.*.bindings` 之外并入备用肩键的弹体、命中图和共用轨道，首次开龙无需临时读包。
2. **同一命令贯穿所有入口。** [命令解析](../../projects/world-travel/systems/adventure-map/avatar/form-skills.mjs#L65-L96)、[逻辑宿主](../../projects/world-travel/systems/adventure-map/hosts/logical-host.mjs#L85-L86)、[现场预检](../../projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs#L38-L55)和[动作受理](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L162-L171)都传入同一份召唤状态。[长按](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L698-L715)同时比对身体键、按住状态和召唤序号。沿用冰魔兽在 WT 的控制准入，封印时不能主动撤销。[现有驱散](../../projects/world-travel/systems/adventure-map/avatar/actor-tick.mjs#L53-L56)未清冰魔兽，建议圣龙也保留。切图复用 [prepareBodyArrival](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L78-L88)。
3. **目标与结算。** 在[起手选择和节点复核](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs)里沿用 `template.attack.eligible` 和有效主框。只有治愈额外按 `mob.templateId` 查亡灵。继续执行 [0～200、0 为 MISS、普通怪第三次有效攻击死亡](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-policy.mjs)。治疗不计次，龙每轮单独计。不能把整个技能设为“没有怪就拒绝”。
4. **在途弹与反馈。** [动作收尾和合批](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L149-L222)需保留已发射弹及前一个来源的结果。[反馈提交](../../projects/world-travel/systems/adventure-map/combat/player/attack-feedback.mjs#L129-L157)仅允许已登记、尚未核销的飞弹晚到，并保持事件号单调。保持 WT 直击、旧弹、召唤的顺序。以圣光六体、龙三体及前一招尾效重叠测[数字和命中容量](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-content-plan.mjs#L33-L34)，防止现有普通预设下限 8 裁掉有效反馈。显示容量不能改变伤害结算。

### 6.4 Boss 战

1. **装配与输入。** [共享装配](../../projects/shared/avatar-presets/loadouts.mjs#L96-L123)补覆盖表、图标、等级和修订一致性校验。[技能绑定](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L18-L30)传入覆盖表。[战斗输入](../../projects/boss-battle/systems/boss-map/runtime.mjs#L165-L247)有连放资格、取消检测、实际执行三次查键，全部传 `skills.summon`。换键时在本步清掉 `repeatButton`，同一批后续模拟步也不能偷放另一招。保留封印时可主动撤销的 BB 规则。
2. **撤销与驱散。** [dispelPlayer](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L55-L70)已将 `2321003` 与冰魔兽 `2121005` 列入相同的可驱散集合。沿用[战斗顺序](../../projects/boss-battle/systems/boss-map/runtime.mjs#L295-L332)，本步已提交的龙击保留，之后清开关、进退场、恢复普通组。`initialSkills` 可直接传递开关。保持普通人物身体，避免调用换身或重置受击保护。
3. **目标与免疫。** 在[锁定与结算](../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs)中给治愈加相同的亡灵筛选，沿用多框去重、存活、代次与闭框复核。[双鱼王来源表](../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs)已补齐主教的五个攻击 ID。两箭、圣光、治愈的敌方部分、圣龙都登记为魔法。移动没有伤害来源。[战斗入口](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L322-L350)仅双鱼王自动分类，其他战场读取 `request.magic`。在[旧弹、直击、召唤三条请求路径](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L213-L307)只为主教显式传魔法来源，走现有 141 魔免、140 物免和黑暗逻辑，保留其他职业政策。
4. **战斗与表现。** 保持现有 BB 先推进在途弹、再处理本步施法、再处理召唤的顺序。各次结算后刷新可受击对象，避免重复击杀。沿用配置每段 2000～4000，按部件独立扣血。复核[固定显示槽](../../projects/boss-battle/systems/boss-map/skill/loadout.mjs)、[命中投影](../../projects/boss-battle/systems/boss-map/skill/skill-presentation.mjs)与[峰值预算](../../projects/boss-battle/scripts/skill-budget.mjs)。甲板、祭台、闹钟和双鱼王的差分见第三节。治疗须测时间球在场前、受击期、消失后三种结果。

### 6.5 证据是否足够

| 结论 | 覆盖范围 |
| --- | --- |
| 足够直接实现 | 技能身份、资源、两套肩键、无时限召唤、固定步时钟、单体和群攻、独立攻击与撤销、移动复用、两产品原有结算及测试入口 |
| 可以带候选值实现，保留独立测试 | 箭速与缺帧延时、治愈的对怪范围与名额、圣龙飞行停距与同分选边、每目标 50 ms 的反馈错开。将候选集中在主教定义或共享行为参数中，不改其他职业缺省值 |
| 不能据此宣称已还原 | 079 同版服务器伤害和队伍恢复公式、原版逐帧时序、真机叠音与输入手感。若要让玩家 HP 真正变化，还需单独确定生命值来源、上限、扣血、死亡和 HUD。这些不妨碍按现有单人规则接入 |

[新增的 180 秒模块实验](../acceptance/evidence/bishop/experiments.json)见 `dragon.manualSummon`。用 079 的圣龙参数和最小召唤命令，分别调用 WT 的受理、动作和到达函数，BB 的受理、技能步进、`advanceBossAreas` 和到达函数，以及 MSC 静止随从逻辑。两端在 159980、160000、160020、180000 ms 均保留序号 1。BB 使用固定存活目标与每次 3000 的测试值，没有接入实际扣血和免疫。180 秒内共收到 59 次圣龙攻击请求，最后一次在 179180 ms，与 MSC 的独立记录一致。撤销后 MSC 进入 `die`，重开改为序号 2。同一记录中 `bbDispelClearsSummon` 已为真。单靠 `repeatAttack` 仍可保留旧左肩键，所以两端在开关切换时另行清理。完整预设、飞行与实际结算由下列回归补充。

## 七、分阶段实施和验收

下表列出验收目标。自动检查见[共享主教用例](../../tests/regression/bishop-skills.test.mjs)、[WT 安装包用例](../../projects/world-travel/test/avatar-presets.test.mjs)、[BB 安装包用例](../../projects/boss-battle/test/initialization.test.mjs)和[双端浏览器操作](../../projects/shared/avatar-presets/bishop-browser.mjs)。原版客户端逐帧对照、真机性能、手柄与叠音仍需现场验证。

| 阶段 | 实施内容 | 通过条件 |
| --- | --- | --- |
| 1 资源与只读预览 | 定外观，提取六招、双态键表、成员与亡灵元数据。区分 079 原值与候选运行值 | 两端六个 ID 和修订一致。缺图、缺动作、错误角色、重复技能或缺一组肩键都拒绝构建。只允许已记录的三帧缺 delay。旧预设绑定与资源引用不变 |
| 2 共享命令与生命周期 | 实现单一召唤状态、无时限手动开关，接输入、UI、暂停、切图、驱散和重建 | 两端逐步核对状态表。覆盖一直按 Q/E、V 同步按、按住 V、开关失败、跨过 160 秒继续攻击、前摇 200 / 340 撤销、龙击同刻取消、发布失败重试。没有隐式新施法、双实体或残留键图 |
| 3 四个手动法术与移动 | 两箭锁定、独立飞行、圣光矩形、治愈两类接收者、移动复用 | 复用 [28 组箭、16 组矩形、六组人数和五个移动样例](../acceptance/evidence/bishop/experiments.json)。补远箭接零节点、目标换代、前摇换侧、贴边、无目标、满血、满队、首步重复、左右和上下落点、599 / 600 以及门口冲突 |
| 4 圣龙战斗与双端结算 | 实现入场、飞行、攻击、跟随、退场，接五类魔法来源、数字与音效 | 检查四只同侧最多三只、两侧平局、无目标后补入、3020 / 4020、6040 / 7040、990 前离开和同刻取消。WT 第三击来自龙时只死亡一次。BB 四图逐个核查 `undead`、140 / 141、闭框、转阶段和双鱼王两条独立血栏 |
| 5 回归与现场 | 以[共享法师回归](../../tests/regression/mage-skills.test.mjs)、[WT 验证](../../projects/world-travel/scripts/test-hub/verify-form-skills.mjs)、[BB 预设回归](../../projects/boss-battle/test/avatar-loadout.mjs)为起点，再做实机输入和性能抽样 | 回归拳手变身、三法师、隐士和独行客。验证暂停设置、外图延迟换装、地图切换回滚、离线重开、键盘与手柄、层级和连放声音。记录峰值槽、P95 / P99、超过 40 ms 次数和图像成本，将可见首帧与逻辑时刻分列 |

**最有区分力的 079 补测。** 固定同装备和速度，先测单人治愈在第五、第六只亡灵以及横距 179～181、纵距 119～121 的结果，再用满血同伴与伤员互换位置，记录恢复量和怪物名额。随后以已知距离的两箭测出手、球帧切换、到达、目标横移和墙前后样本。最后固定满级龙，记录创建、四怪同侧、等量换边、长距离瞬移、第二轮攻击和手动撤销。原版实录用来裁定战斗与表现，产品换键另在双端验证。

## 复核步骤

本轮新工作树 HEAD 与本地 main 同为 `05708a34b`，包括 `951d0024b` 隐士与 `05708a34b` 双鱼王血栏。对照本地跟踪引用 `origin/main=006895f35` 正好多两笔，未联网刷新 Git 引用。参考归档、解析器与固定版本代码均从主仓只读访问。

在本工作树仓库根目录执行。需要 Python 3.12、Pillow、Node.js 24（使用 `module.registerHooks`）、Git 和 FFmpeg。若当前工作树已有完整资源与两份参考仓库，可省略 `--source-root`。

```powershell
python -B -X utf8 docs/acceptance/evidence/bishop/verify.py --source-root .
```

[verify.py](../acceptance/evidence/bishop/verify.py)检查引用版本和干净状态，复用现有读取器校验归档、解析器、中文名和对照技能，重算六份证据逐份比对。默认只读，显式 `--write` 才会替换脚本旁的六份表。[probe.mjs](../acceptance/evidence/bishop/probe.mjs)用内存样本调用实际 OpenMS、MSC、WT 和 BB 模块，图形构造器禁止实例化。`predicted062` 为推演，`mscStationary` 为现有召唤函数的静止样例，`missingPianus` 记录双鱼王缺少的攻击来源。当前五个主教来源都已登记，列表为空。

以下两项分别覆盖共享法师技能与主教专项，以及世界旅行的形态受理、取消和跨图。

```powershell
npm run test:mage
node --test projects/world-travel/systems/adventure-map/test/form-skills.test.mjs
```

本轮复核范围为六份表、170 条等级、150 张画布（含 18 个图标和四张公共移动图）、314 条筛选后怪物记录、227 个 062 地址以及无图形模块断言。这些属于考证数据的检查，不含原版客户端和真机的音画同步验收。

## 产品回归

本次世界旅行从 WZ 生成的两份安装数据逐字节相同，资源审计覆盖 271 张地图与 36,856 组组合。Boss 战正式包覆盖自由市场和四张战场，非音频 76,343,817 字节（72.81 MiB），触发原有 72 MiB 提示。两款游戏的 `bishop` 预设逐项相同，包括角色、技能、六个音效引用和修订号 `sha256:cb02414286ead331353337700b56abfeca22609b8f912ee264a299155d90abb8`。

两款游戏共用同一套主教资源。先完成世界旅行从 WZ 构建，再独立复编预设和构建 Boss 战。如果工作树仅有 Git LFS 指针，可把环境变量 `CMS079_ROOT` 指向具有相同 `manifest.json` 的完整 CMS079 目录，仍会逐项核对归档哈希。世界旅行从源构建使用 `--wz-root`，另由 `WZ_PYTHON_CHECKOUT` 指向已锁定的解析器版本。

```powershell
if (-not $env:CMS079_ROOT) { $env:CMS079_ROOT = (Resolve-Path 'source-assets/cms079').Path }
node tools/components/build.mjs
node --max-old-space-size=6144 projects/world-travel/scripts/source-build/build.mjs --wz-root $env:CMS079_ROOT --cache-helios
node projects/world-travel/scripts/build-avatar-presets.mjs
node projects/boss-battle/scripts/build.mjs
node projects/boss-battle/scripts/build.mjs --pianus
node --test projects/world-travel/test/avatar-presets.test.mjs
node --test projects/boss-battle/test/initialization.test.mjs projects/boss-battle/test/settings.test.mjs projects/boss-battle/test/clock.test.mjs projects/boss-battle/test/pair.test.mjs projects/boss-battle/test/pianus.test.mjs
node --test --test-concurrency=1 projects/world-travel/test/settings.browser.test.mjs projects/boss-battle/test/settings.browser.test.mjs
```

- WT 以地图 `220070200` 的死灵测试两种时间差。在光芒飞箭前摇中撤销圣龙，800 ms 重新按右肩，820 ms 治愈命中五只，前一发飞箭在 820 或 840 ms 命中第六只。按事件号核对独立计次、迟到弹体、数字和命中特效。
- BB 以时间球和座钟区分亡灵条件，分别验 140 与 141 免疫。市场换装测试覆盖同批按键、长按时撤销与松开后重按。跨图时验证失败回滚、原召唤序号和更换职业后的清理。
- 浏览器回归使用模拟的标准手柄与键盘，覆盖设置面板、两组肩键、召唤、随行、移动与退场。
