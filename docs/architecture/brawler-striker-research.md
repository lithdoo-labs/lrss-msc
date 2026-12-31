# 拳手三形态与奇袭者双状态取证

**阶段一 · 资料核对与隔离试验。** 基线为仓库 `6d7709e65` 及[本地双安装包](../acceptance/evidence/brawler-striker/baseline.json)。当时两款游戏各有 14 个职业，拳手配备 8 个技能，奇袭者尚未上架。本文保留当时的取证结果。改造后的两款游戏各有 15 个职业，见[实施与验收记录](../acceptance/brawler-striker.md)。

**升龙连击额外冷却确定为 0 ms。** 保留 1140 ms 的双拳动作和 1260 ms 的施放特效。世界旅行与 Boss 战的现有计时模块都能在 1140 ms 开始下一轮，旧特效再播 120 ms。有关命中帧、位移距离和状态音效的建议单独标出。

## 1. 确定的操作

| 职业与当前状态 | LB | RB | N 的下一步 | E |
|---|---|---|---|---|
| 拳手 · 普通 | 百裂拳 | 升龙连击 | 超人变形 | 半月踢 |
| 拳手 · 超人变形 1100 | 碎石乱击 | 光速拳 | 超级变身 | 贯骨击 |
| 拳手 · 超级变身 1101 | 索命 | 金手指 | 恢复普通 | 潜龙出渊 |
| 奇袭者 · 普通 | 回马 | 升龙连击 | 开启能量 | 贯骨击 |
| 奇袭者 · 能量 | 能量爆破 | 超能量 | 关闭能量 | 鲨鱼波 |

- N 为 North，E 为 East。技能图标、说明和状态提示使用控件组件的逻辑键名。参照[圣骑士的循环选择](../../src/simulation/skills/paladin.mjs#L10-L16)，每次有效按下前进一档，长按不轮转。拳手从 1100 直接进入 1101。两档保留各自的进入技能、外观和图标。
- 奇袭者始终使用普通身体。N 直接开关能量，保持到手动关闭、被驱散或职业重置。取消攻击累积、能量消耗和原版 50 秒倒计时。**贯骨击的按键蓄力独立保留**，两种能量状态之间不需要蓄力。
- 同职业换图保留形态或能量开关，清掉旧场景的蓄力、选敌与连发。被驱散恢复普通。变身维持角色配置的移速与跳跃档位。
- LB、RB 支持按住连发。换招后松开再按才能启动新招。建议 E 上的半月踢、潜龙出渊、鲨鱼波按一次放一次，贯骨击点按短蓄，长按后松开出拳。切换忙时不排队。若蓄力期间同一拍松 E 和按 N，建议先处理原技能松键，当拍不换形。

[20 格绑定表](../acceptance/evidence/brawler-striker/bindings.csv)逐格列出技能 ID、身体、动作和输入形式。`off` 代表解除指令，不能当成技能 ID 导入。三形态与两状态共 **15 个攻击槽、14 个攻击 ID、13 种攻击名称**。两套普通状态共用升龙连击，两个贯骨击使用不同 ID。加上两种变身及能量开关对应的原始技能，共引用 17 个 ID。

### 资料范围与取舍

[079 目录](../acceptance/evidence/brawler-striker/skills.csv)覆盖海盗、拳手、斗士、冲锋队长 29 项，奇袭者一至三转 20 项，1512 技能栏为空。两线同名 15 项，合计 34 个不同名称。比对了 [19 个重点与对照技能的 480 条等级记录](../acceptance/evidence/brawler-striker/levels.csv)，已配备技能保留当前等级，新增技能按满级取证。原始倍率、消耗、攻击力增益和满能碰撞效果仅供对照，不引入新的伤害公式。

| 新增攻击 | 选用的原始 ID | 选择依据 |
|---|---|---|
| 升龙连击 | `5101003` | 两个职业共用冒险家的双拳，普通状态固定 RB |
| 回马 | `5101002` | 奇袭者借用冒险家的后方攻击，保留后滑和眩晕 |
| 贯骨击 | `5101004`、`15101003` | 拳手和奇袭者各自使用原版动画，共享蓄力规则 |
| 潜龙出渊 | `5121001` | 冲锋队长的龙形范围攻击，产品限定在 1101 使用 |
| 能量爆破 | `15101005` | 取奇袭者原生版，最多 3 个目标。冒险家 `5111002` 可打 4 个 |
| 超能量 | `5121002` | 借用冲锋队长连锁攻击，产品以能量开关代替原技能对 `5110001` 的前置 |
| 鲨鱼波 | `15111007` | 奇袭者原生远程攻击，产品放在能量页 |

**版本选择。** 奇袭者使用 `15100004` 代表能量，`5110001` 和 `5111002` 是对照项。两版能量爆破的图像、时序、音效签名均相同，目标上限仍取所选 ID。两版贯骨击三种音效相同，蓄力、施放、六组命中特效都不同。详见[逐轨比较](../acceptance/evidence/brawler-striker/cms079.json#L33-L73)。雷精灵、雷鸣、闪光击、能量耗转和其他被动不占本轮按键。

## 2. 升龙连击的计时与判定

[079 的 20 级记录](../acceptance/evidence/brawler-striker/levels.csv#L62-L81)均有字符串型 `attackCount="2"` 与 `time="1"`，未列 `cooltime`。不能用 `time` 推出额外冷却。指节和徒手的 [afterimage](../acceptance/evidence/brawler-striker/skills.csv#L10) 都给出左向矩形 (−70, −58) 至 (−2, 10)。等级行没有矩形或目标数，建议显式单体，锁定同一目标，两段各自重验存活与实例，第二拳不补选。

| 证据 | 能确认的内容 |
|---|---|
| [普通身体 8 帧](../acceptance/evidence/brawler-striker/actions.csv#L18-L25) | 原始延时 −300、−120、120、120、120、240、120、0 ms。绝对值合计 1140 ms，前两帧的负延时合计 420 ms |
| [声画](../acceptance/evidence/brawler-striker/tracks.csv#L10-L13) | 施放首帧为 1×1 占位 420 ms，整段 1260 ms。两组命中特效分别 450、360 ms。[Use 与 Hit](../acceptance/evidence/brawler-striker/sounds.csv#L8-L9) 分别为 1133、515 ms |
| [旧客户端条件分支](../acceptance/evidence/brawler-striker/gms062.csv#L9-L12)与[附加时间](../acceptance/evidence/brawler-striker/gms062.csv#L24-L26) | GMS062 在选敌计数非零的路径取 1000 ms 附加值，另有动作时间。国服 079 的服务端期限没有直接实测 |
| [同期拳手实战记录](https://mxd.17173.com/content/2008-06-30/20080630155824639.shtml) | 玩家报告连续使用升龙间隔较长，常用百裂拳或半月踢穿插。仅用来核对操作体验 |
| [OpenMS 控制试验](../acceptance/evidence/brawler-striker/experiments.json#L334-L360) | 该实现把回马与升龙都归入眩晕。给定原始满级字段，普通目标 1000 ms，Boss 0 ms。产品已明确保留回马眩晕，升龙是否加控制单独评估 |

### 两款产品的准入试验

把实际编译的 `doubleupper` 身体动作装入[单技能临时配置](../acceptance/evidence/brawler-striker/probe.mjs)，以 20 ms 步长在空场反复尝试出招。世界旅行调用表现层准入和动作推进，Boss 战调用技能准入和技能步进。两边逐拍核对是否接受、施放特效在场数量，另核对 Boss 战生成的两个攻击请求。

| 附加等待 | 连续三次获准开始的时间（ms） | 每次起手时的施放特效数 |
|---|---|---|
| **0 ms，已定** | **0、1140、2280** | **1、2、2** |
| 1000 ms，对照组 | 0、2140、4280 | 1、1、1 |

[实验记录](../acceptance/evidence/brawler-striker/experiments.json#L49-L90)支持把动作、特效和再次施放分开计时。对照组刻意固定增加 1000 ms，不能视为国服原版实测周期。试验取 **420、780 ms** 为两个候选攻击点，第一点对应首次可见拳光，第二点对应第 4 张非占位图。旧版[本地与另一显示路径](../acceptance/evidence/brawler-striker/gms062.csv#L17)存在不同的分段常量，仍需实机核对。未把空场请求当成真实目标命中或整套手柄连发测试。

## 3. 回马和贯骨击

### 几何、后滑与冲刺

以下本地坐标均以身体朝左为准，朝右时水平镜像。回马的正 X 框在背后，不能把边界取绝对值后统一放在前方。

| 技能 | 079 受击目标范围 | 身体与画面 | 旧客户端位移候选 |
|---|---|---|---|
| 回马 | (0, −50) 至 (140, 0)，最多 3 名 | [身体 960 ms](../acceptance/evidence/brawler-striker/actions.csv#L13-L17)，前导 480 ms。主效果 1080 ms，后层 `effect0` 在 480 ms 后显现 | [先等 480 ms，后退 120、6、2、1](../acceptance/evidence/brawler-striker/gms062.csv#L21-L23)，合计 129，恢复期限从起手算 1960 ms |
| 贯骨击 | (−200, −50) 至 (0, 0)，最多 3 名 | 释放身体 `screw` 在普通和 1100 下均为 600 + 240 ms。释放特效 720 ms，六个 `hit` 分支各 240 ms | [前移 109、9、6、4、2](../acceptance/evidence/brawler-striker/gms062.csv#L18-L20)，合计 130，恢复期限从释放算 1450 ms |

- [062 的地图限制与共用期限](../acceptance/evidence/brawler-striker/gms062.csv#L6-L9)把回马和贯骨击放在同一移动技能检查中。移动队列有目标数门槛，不能由此推断必须正伤害。**建议优先试验有目标才移动、空挥只播动作、两招共用移动恢复期，升龙不受影响。** 时限按起手或释放的绝对时刻计算，再叠加一次完整身体时长会产生额外空档。回马接贯骨击是检验共用限制是否过重的关键组合。
- [OpenMS 试验](../acceptance/evidence/brawler-striker/experiments.json#L361)分别对两个 ID 传入按住 0、500、1500 ms 和预设命中数，得到有效蓄力 30、500、1000 ms。平地正反方向实际移动绝对值均为 130。空挥时位移和恢复值均为 0，平台只延伸到 115 时停在 109。固定命中数的试验只能验证释放后的移动与时钟。
- [双产品选敌试验](../acceptance/evidence/brawler-striker/experiments.json#L91-L202)用了前后共 14 个窄目标。6 个矩形技能 ID 各测两种朝向，两个宿主的结果完全一致，回马命中身后 30、65、95 处，贯骨击命中前方 30、65、95 处，升龙只选前方 30 处。数字为试验目标位置。
- [共享地面试验](../acceptance/evidence/brawler-striker/experiments.json#L203-L300)将两组候选增量交给 [advanceOnGround](../../src/simulation/skills/ground-motion.mjs#L22)，测两个方向各四种地形。平地得到预期总位移，墙、断台、离地时在首步终止。仍需单独验证斜坡、地图禁止移动、固定怪及首领、受击打断、移动过程跨帧结算。不要把身体帧的 `move` 再加到世界坐标上。

### 蓄力、音效与状态切换

**修正早期设想。** 目前证据支持蓄力到顶后等松键、冲刺走固定序列。没有充分证据支持把蓄力时长换成位移倍率。本轮先保留蓄力过程、光效、声音与出拳时机，距离采用固定候选，伤害倍率不参与设计。

1. 两版 `prepare` 都指向 `dash`，时间字段为 0。普通身体的 [dash](../acceptance/evidence/brawler-striker/actions.csv#L26) 是 1 ms 走路重定向。1100 具有 [screw](../acceptance/evidence/brawler-striker/actions.csv#L90-L91)、`alert` 和 `walk`，缺 `dash`。变身蓄力时用本体待机或行走，不切回普通纸娃娃。参照[按住技能研究](charge-skills-research.md)，允许地面横移、转向，松键按当前面向出拳。
2. 拳手 [8 帧 960 ms](../acceptance/evidence/brawler-striker/tracks.csv#L14-L21)，奇袭者 [16 帧 1440 ms](../acceptance/evidence/brawler-striker/tracks.csv#L62-L69)。持续按住各自循环。两者 [Loop](../acceptance/evidence/brawler-striker/sounds.csv#L10-L12) 均为 1000 ms。蓄力上限、光效和音效三个时钟分别处理，循环播放完不自动攻击。
3. 采用 `KeyDownBar1` 的 [72×12 蓝条和 68 档填充](../acceptance/evidence/brawler-striker/cms079.json#L74)，拳手 1 秒有 [062 依据](../acceptance/evidence/brawler-striker/gms062.csv#L2-L5)，奇袭者共用上限参考 OpenMS。[现成控件对照](../acceptance/evidence/brawler-striker/experiments.json#L301-L333)显示 1000 ms 时穿透箭进度索引 33、磁石 66，磁石到 1005 ms 才显示索引 67。计满 1000 ms 可立即松键出手。
4. 普通攻击默认可连发，两个贯骨击 ID 在当前规则下也会返回可连发。必须显式排除。按住期间切换、驱散、失焦、传送、换职业或中断实际生效时，清理蓄力和循环音。只有有效松键能出拳。若 Y 在蓄力期间被拒绝，仍要保留原技能松键事件。

## 4. 潜龙出渊和三个能量攻击

| 技能 | 可复核的素材与范围 | 首轮接入建议 |
|---|---|---|
| 潜龙出渊 `5121001` | 1101 的 [dragonstrike](../acceptance/evidence/brawler-striker/actions.csv#L191-L202) 共 12 帧 1440 ms，(−400, −100) 至 (25, 20)，最多 6 名。主效果 1920 ms，`tile` 四组，`effectDistance=200`，三组命中特效的 `hitAfter` 分别为 840、960、1080 ms | 把三种命中特效视为候选分支，不能当成每人三次伤害。先验证距离分组和场地铺图。最晚一组 `tile` 到 2160 ms，身体结束后保留尾效。062 有条件附加 800 ms，未定为产品参数 |
| 能量爆破 `15101005` | [原始范围](../acceptance/evidence/brawler-striker/skills.csv#L41) (−100, −80) 至 (5, 30)，最多 3 名。身体 720 ms，施放图 570 ms，命中图 720 ms | 近身以前方为主，身后只有 5 个单位。062 冒险家版 `5111002` 有 400 ms 追加值，不能直接套给奇袭者 |
| 超能量 `5121002` | 身体 1170 ms，负延时合计 810 ms，`range=200`，最多 6 名。[主效果、后层、弹体、命中](../acceptance/evidence/brawler-striker/tracks.csv#L43-L46)相互独立 | 暂取 810 ms 出球。首目标与后续搜索分开。每跳选不同目标，按前一目标位置连接，不重复击中同一实体。单首领场景只命中一次 |
| 鲨鱼波 `15111007` | 武器类别 48，身体 1050 ms，负延时合计 540 ms，`range=600`，最多 6 名。[施放 990 ms，弹体 5 帧 300 ms，命中 270 ms](../acceptance/evidence/brawler-striker/tracks.csv#L72-L74) | 暂取 540 ms 出波，直线向前贯穿。用实际弹体到达时刻处理命中。300 ms 是动画周期，飞行速度和上下容差需实测 |

**超能量的连锁证据。** [GMS062 的发射入口和后续搜索](../acceptance/evidence/brawler-striker/gms062.csv#L27-L32)指向 [005d5682 的候选筛选](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L2442-L2552)。从前一目标向前取 150，竖直上下各 150，水平累计受首目标前方 400 的边界限制。每次最多查询 10 个候选，排除已选者，按距离平方取最近者。以上是跨版本候选。原始 `range=200` 与这些后续搜索参数分开。固定版本 [OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L582-L591) 只把 `2221006` 分派给专用连锁选敌，不能用于证明超能量也走该路径。

**能量状态的可见反馈。** 两版能量获得的 [effect/0、effect/1、special、affected、hit/0](../acceptance/evidence/brawler-striker/tracks.csv#L57-L61) 对应签名一致，前两组分别为 1350 和 1500 ms。建议试播两组以确定常驻层次，开关时只产生一次切换反馈。奇袭者版没有独立音频项，冒险家有 [Use、Use2](../acceptance/evidence/brawler-striker/sounds.csv#L13-L14)，可显式借用或静音。没有证据能把两个音频直接命名为开启和关闭。

**缺失的帧时长。** 回马 `hit/0` 五帧、超能量 `hit/0` 末帧和单帧 `ball` 都没有 `delay`。在[特效清单](../acceptance/evidence/brawler-striker/tracks.csv)以 `null` 保留。静态弹体建议由飞行生命周期控制，超能量命中末帧先按相邻 60 ms 试播，回马命中特效需按画面对齐。仅对确切路径加兼容逻辑，保留其他资源的校验。

## 5. 两款产品接入时要改哪些地方

### 已有动作和当前冷却

[世界旅行攻击定义](../../projects/world-travel/systems/adventure-map/avatar/form-skills.mjs#L8-L19)与 [Boss 战安装记录](../acceptance/evidence/brawler-striker/baseline.json)一致。保留以下六项的当前时序，只移动普通形态的按键。数值均为毫秒。

| 攻击 | 身体占用 | 额外等待 | 当前判定点 |
|---|---:|---:|---|
| 百裂拳 | 600 | 0 | 240 |
| 半月踢 | 840 | 160 | 360 |
| 碎石乱击 | 1980 | 0 | 1380、1450、1520、1590、1660、1660，按目标顺序 |
| 光速拳 | 2430 | 800 | 450、720、990、1260、1620、2070 |
| 索命 | 990 | 500 | 270 |
| 金手指 | 3120 | 900 | 0、300、690、1080、1380、1590、1800、2010 |

当前[世界旅行原生配置](../../projects/world-travel/content/skills.json)仍为 B 进入超人变形、Y 进入超级变身、原键解除。超级变身沿用已装配的 1 级。079 等级行中的 120 秒与冷却留在源记录，当前正式形态的[进入逻辑](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L376-L390)设为常驻，旧兼容路径另有时钟。

### 接入顺序与已定位的问题

| 顺序 | 涉及模块 | 实施要点 |
|---|---|---|
| 1. 装配资源 | [普通身体](../../projects/world-travel/scripts/test-hub/extract-avatar.py)、[变身提取](../../projects/world-travel/scripts/test-hub/extract-form-skills.py)、[共享资源](../../projects/shared/avatar-presets/skill-content.mjs#L47-L75) | 扩展动作及姿势依赖。旧提取器按前三位找技能书，奇袭者需要四位。分开处理两套贯骨击、缺时长路径和能量无独立音频 |
| 2. 绑定和状态 | [技能集](../../src/simulation/skills/player-skill-set.mjs#L165-L203)、[形态校验](../../projects/world-travel/systems/adventure-map/avatar/form-skills.mjs#L23-L47)、[WT 进入](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L376-L390)、[BB 进入](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L103-L116) | 当前强制普通形态进入、原键取消。增加一次切到下一档的指令，1100→1101 只更换一次身体，避免闪回普通、双烟雾、双音效。奇袭者用独立状态换键，不创建新身体 |
| 3. 按键与蓄力 | [WT 输入](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L1227-L1258)、[BB 输入](../../projects/boss-battle/systems/boss-map/runtime.mjs#L235-L321)、[连发条件](../../src/simulation/skills/cast-admission.mjs)、[进度条](../../src/presentation/projection/charge-bar.mjs) | WT 原有 Y+B 同按拦截可能吞掉松键。BB 目前会把 `chargeMs` 送给穿透箭。按技能区分准备、松键、取消、蓝条和年龄。切能量不换身体也要清连发 |
| 4. 声画 | [WT 循环音](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L457-L469)、[BB 循环音](../../projects/boss-battle/systems/boss-map/audio.mjs#L49-L57)、[动作计划](../../projects/world-travel/systems/adventure-map/presentation/combat/form-plan.mjs#L63-L84) | 原循环音写死穿透箭的 700 ms。升龙需要规范化数字字段、补单体矩形。现有 `super` 分支跳过新施放图，潜龙需独立导入主图、铺图和命中分支 |
| 5. 结算与场景 | [WT 选敌与结算](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L88-L151)、[BB 锁定与段数](../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs#L29-L68)、[共享地面移动](../../src/simulation/skills/ground-motion.mjs) | WT 继续按技能、目标汇总有效命中。BB 保留逐段结算。升龙用两个单段事件，防止两个事件各再乘两段。控制和位移分别判断，首领、固定目标与普通怪分开测 |
| 6. 职业列表与显示 | [共享预设](../../projects/shared/avatar-presets/loadouts.mjs#L95-L139)、[角色配置](../../projects/shared/game-settings/avatar-settings.mjs#L19-L36)、[面板](../../src/presentation/settings/loadout-preview.mjs#L84-L111) | 两产品保留 `brawler` 老存档，加 `striker` 后各 15 职业。面板增加能量状态，用当前状态和 Y 的下一步分别标识，不能跳过解除或为解除查图标。检查三行四列、两行四列的窄屏显示 |

**普通身体试编译通过。** 用当前 12 项装备试装所有普通形态所需的 9 个动作，读取 22 个重定向姿势。[装备表](../acceptance/evidence/brawler-striker/gear.csv)列出了透明拳套 1702190 的空 48 分支，手套缺 4 个精确姿势、眼饰缺 1 个。沿用项目适配器，[普通和受击计划](../acceptance/evidence/brawler-striker/experiments.json#L6-L48)分别占 398560、398557 字节，均低于单项 524288 字节上限。试编译仅证明现有穿搭能生成计划。外观差异、实际叠图、总包体和渲染负载仍需核对。

## 6. 接入验收清单

以下为后续产品验收项。已有实验证据和基线测试见[取证目录与复核方式](../acceptance/evidence/brawler-striker/README.md)。

| 场景 | 通过条件 |
|---|---|
| 两职业五状态 | 手柄与键盘逐一核对 20 格。按住 N 只前进一档，连续按三次或两次正确回到普通。拳手无中间闪回，奇袭者装备不变，开关立即换招 |
| 升龙连击 | 两个普通状态各测按住与点按、空挥与真实目标、第二拳前目标消失。完整动作后可再出拳，尾效不覆盖或截断，单目标最多两段，WT 每次至多累计一次有效攻击 |
| 回马与贯骨击 | 面向两侧各测前后同时有怪、空挥、横移转向、点按、半蓄、满蓄后继续按住、回马接贯骨击、墙、斜坡、台边、禁位移地图和首领。核实后滑、眩晕与共享恢复时间 |
| 状态边界 | N 和 E 同拍，按住肩键换形、换图、菜单暂停、失焦、驱散、死亡、切职业。无幽灵出拳、错误技能连发或残余循环音。验证升龙可在移动技恢复期起手 |
| 能量与弹体 | 进图直接开关，不要求命中。单只、六只、七只、重复碰撞框、目标中途死亡、目标在后方。超能量无回跳重复命中，鲨鱼波不穿越换图边界，潜龙不因铺图重复结算 |
| 双产品回归 | 核对所有旧存档、原 14 个职业、面板图标和 HUD。保留圣骑士磁石、穿透箭和船长投弹的计时。实机看手套、眼饰、烟雾、攻击图层、数字容量、音画同步与结算帧 |
