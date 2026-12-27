# 闹钟 · 三源核查与证据边界

[结论](RESEARCH.md) · [战斗](COMBAT.md) · [空间](GEOMETRY.md) · [原始读数](MEASUREMENTS.md) · [复核约定](../REPRODUCE.md) · [Q1–Q19 定案](../CONFIRMED-RULES.md) · [补证与实测清单](../PRE-INTEGRATION-VERIFICATION.md) · [首测参数与验收](../FIRST-RELEASE-RECOMMENDATIONS.md)

**最强证据是机关所需物品、三张主模板的引用关系以及各自动作。** 生成坐标来自外部事件定义。原版的精确复活延迟、飞速计算和无框判定仍有证据缺口。BB 的转段、首版动作与数值已按 [Q5–Q7](../CONFIRMED-RULES.md#L75-L129) 确定。下表的“可采纳”表示有足够依据进入 BB 设计。

| 问题 | CMS079 | GMS062 | OpenMS | 可采纳与保留项 |
|---|---|---|---|---|
| 怎么进场 | st00 与 sp，life 只有机械装置 | 未锁定时间塔专属入口 | Populatus00 → 副本，另有任务分支 | BB 用已有 in03，不继承组队条件 |
| 谁生成球 | 机关说明、状态、道具吻合，地图没有球 | 无本图专属触发时序证据 | 机关脚本点名 8500000 | 原版精确出球时刻待证。Q2 已定可操作后 2 秒自动触发，播完 1,700 ms 出球 |
| 三段与胜利 | 两跳 revive，末段无后继 | 未证明复活延迟 | 事件只查最后模板的击杀 | Q5 三段依次播放 die1，飞行本体退场完成才停表 |
| 地面与空中 | 座钟有 move，末段有 fly 和 stand | 排序有移动类型分支 | fly 优先，缺省修正为零 | Q6 末段快速飞行追人，仅接触。[单轴限速 200 px/s](../PRE-INTEGRATION-VERIFICATION.md#L38-L42) 可复算，追击与限界待测 |
| 四招与六个绑定 | 真实范围、消耗和时点 | 方向矩形、调度、技能等级读取线索 | 支持部分 type 0，不能覆盖整组 MobSkill | Q6 保留四招及六绑定。attack3 独立视觉不追加伤害。[062 缺帧与效果排程](../PRE-INTEGRATION-VERIFICATION.md#L44-L99)已补，具体权重与显示效果待核 |
| 两种雷 | 200/39、40 各四个 ID，有自毁字段 | [退场值有分流](../PRE-INTEGRATION-VERIFICATION.md#L129-L140)，与本组 action 的对应未证 | 该固定版未给出可闭环的自毁执行证据 | Q4 接近或残血引爆，直接击杀安全。Q6 小雷上层固定、大雷下层地面追人。Q12、Q13 首测 500 ms 后判 130×100，每类 4 槽 |

## 079 · 从场景到生命链

1. [场景记录](field.json)的来源为 `Map.wz/Map/Map2/220080001.img`。NPC `2041025` 位于 (−782,−558)，cy=−557。机关 `2201004` 名 boss，f=0，reactorTime=−1，位置 (−181,−439)。地图 `fieldLimit=8440`、`lvLimit=15`、`swim=0`，returnMap=220000000，forcedReturn=220080000。BB 的返回路线另见[产品路由](../../../content/routes.json)。
2. `Reactor.wz/2201004.img` 的说明明确提到掉落碎片召唤时间之球。`0/event/0` 的 type=100、state=1、数字键 0/1/2 分别是 4031179/1/1。`String.wz/Etc.img/Etc/4031179` 对应时空裂缝的碎片 D。保留第三个值及 `action=boss2`，没有据此推导延迟、容错范围或消费逻辑。机关动作、地面落点分见[战斗](COMBAT.md)和[空间](GEOMETRY.md)。
3. 从外部脚本指认的[时间球](8500000.json)倒回实包，沿 `info/revive/0` 指向[座钟](8500001.json)再到[帕普拉图斯](8500002.json)。`mbookID` 不是下一条生命。座钟六个绑定沿 `Skill.wz/MobSkill.img/<id>/level/<level>` 取值。只有 200 的数字子键按召唤 ID 解释。大雷另有 100/2，记录在[七个技能等级和两个召唤模板](skills.json)。掉落、稀有物等级和 publicReward 不能确定奖励表。
4. [服务端文件清单的地图](../../../../world-travel/research/result/server-file-manifest.csv#L30062)、[五张怪物表](../../../../world-travel/research/result/server-file-manifest.csv#L33981-L33985)、[机关](../../../../world-travel/research/result/server-file-manifest.csv#L37178)以及 [Populatus00.js](../../../../world-travel/research/result/server-file-manifest.csv#L39711) 和 [2201004.js](../../../../world-travel/research/result/server-file-manifest.csv#L40507)支持定位历史材料。最后两项为 1,380 和 286 字节。清单没有脚本正文。方法表包含[三整数 spawnMonster](../../../../world-travel/research/result/task055-server-methods.csv#L3772)、[自毁读写](../../../../world-travel/research/result/task055-server-methods.csv#L5247-L5250)和[复活方法](../../../../world-travel/research/result/task055-server-methods.csv#L5823)。签名无法证明调用者传了什么数。
5. [079 技能调查](../../../../world-travel/research/result/atlas/MOBSKILL-PIPELINE.md)与[字符串引用](../../../../world-travel/research/result/atlas/FUNCTION-STRING-ANCHORS.csv#L503-L505)给出 affected、tile 的路径。G42–G49 仍须按[项目台账](../../../../world-travel/research/source-of-truth/gaps.csv#L43-L50)保留开放边界，尤其是无框、排序和技能语义。

### 前置地图、任务和图鉴的交叉核对

[079 的前图、任务检查、给付、物品与图鉴](context.json)增加了独立于 OpenMS 的查证点。服务器清单也登记了[前图](../../../../world-travel/research/result/server-file-manifest.csv#L30061)、[任务表](../../../../world-travel/research/result/server-file-manifest.csv#L37021-L37025)、[物品组](../../../../world-travel/research/result/server-file-manifest.csv#L28668)和[图鉴](../../../../world-travel/research/result/server-file-manifest.csv#L37622)。

- **入口归属已定位。** 079 的 [220080000 时间塔的隐秘场所](context.json#L1-L63)在 portal/5 写 in00、pt=8、(−295,−632)、script=Populatus00。这个名字属于外图，战斗图 220080001 仍然只有 sp 与 st00。外图记录可解释门名来源，无法单凭此确认 OpenMS 的监视对象如何解析。
- **碎片的流转。** 7104 的完成动作扣除 4031176、4031177、4031178 各一件，给 4031179 一件。7102 完成又扣一件，7103 开始再给一件。7105、7107、7109 还有补给途径。其中 7105 和 7109 写有 interval=1440，不能据此推导首领刷新。Item.wz 的 A/B/C 均写 quest=1，D 的直接标量只有 price=1。不能从标记缺失就保证任意场景可丢弃。
- **任务检查点与对白不同。** [7103](context.json#L304-L372)开始检查 NPC 2041021、lvmin=80 以及 7102、7104 的 state=2。QuestInfo 文字引用 8500001，Check/7103/1 实际要求 4031172 玩具城奖牌 ×1、**8500002 ×1**。其完成给付含经验 78,000、金钱 150,000、pop=30、1102057 ×1。与 OpenMS 最后生命判胜方向一致。任务条件、地图等级限制、Boss 掉落和 BB 判胜应独立处理。
- **任务分流。** 6361–6363 是带 job=512、lvmin=120 的任务链。6361 检查 4031870 帕普拉图斯的钥匙。它能解释外部门脚本的另一路，不能把该钥匙替代裂缝碎片。
- **图鉴口径。** 在五张模板中查到 8500002 的 MonsterBook 记录，map 为空，reward 有 63 个不同 ID，索引 13 是 4001084。7302 要求交付一件帕普拉图斯的象征。图鉴清单没有掉率，也不能证明哪个死亡事件会发放物品。BB 若只做挑战，无需实现这些任务与奖励。

## 062 · 能落到本场哪些问题

复核固定版 [PROGRESS](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv) 和以下函数。RAW-src 及 RAW-draft 都属于静态线索。本次在 lifted/msmain 直接比较常量中未定位可归因于本图或这五个模板的专属分支。`2201004` 与职业技能号重合，`0x81b322` 还可能是指令地址。只按十进制或十六进制字符串命中不算证据。

| 锚点 | 可观察的数据流 | 对闹钟的约束 |
|---|---|---|
| [005C6499](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c6499.c#L16-L35) · RAW-src | +238 等于 3 时独立取值，其余按两个空间字段计算，另有特定模板覆盖 | 地面座钟、空中末段分别做遮挡检查。扎昆特例不外推 |
| [005C5B12](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c5b12.c#L19-L45) · RAW-src 与 [005C5C52](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c5c52.c) · RAW-draft | 主框按位置偏移，存在前后位置相关路径。附框另有集合 | 移动期间验证扫过的区域。不要把附框包络实心化 |
| [005D5A8E](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d5a8e.c#L29-L86) · RAW-draft | 多道过滤后查附框，再对非空主框做向内裁边并与另一矩形求交 | 适合核对接触，不能直接把裁边施加于玩家的近战选敌。缺主框、仅有 head 的帧要单测 |
| [005CB531](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L141-L184) 与 [005CDF7C](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L280-L328) · RAW-draft | 复制矩形、横向取反并交换边，再做相交测试。计划与到期处置分支分开 | 座钟四招在 x 上对称，附框、head 和受击位置仍随朝向变化。没有直接证明 0 是同拍 |
| [006512C0](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_006512c0.c#L65-L112) · RAW-draft | 逐级读取，至少两个读取结果乘 1000 | 与 interval、time 的秒制候选相容。不能将 effectAfter 或帧 delay 再乘 1000 |

## OpenMS · 任务、机关、事件和客户端要分读

- [任务 7103](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/quest/7103.js#L43-L60)提示填裂缝、必要时交付碎片。对白提到 8500001 和 8500002。任务目标文字与通关代码各有用途。
- [入口 Populatus00](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/portal/Populatus00.js#L25-L55)有 6361/6363 与物品的分支，普通路径需队长并查询事件。[事件设置](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/event/PapulatusBattle.js#L25-L40)写 1–6 人、1–255 级、单场、45 分钟、出口 220080000。[初始化与入场](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/event/PapulatusBattle.js#L114-L141)重置地图、[开计时器](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/event/PapulatusBattle.js#L116-L126)、取第 0 号门。079 的第 0 号门是 sp，BB 到达点是 st00。
- [机关定义](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/reactor/2201004.js#L22-L27)按顺序发提示、换 `Bgm09/TimeAttack`、以 (−410,−400) 生成球、监视 in00。079 确有该曲目资源，但地图初始写 `Bgm07/WhereverYouAre`。079 本图没有 in00。机关命中动画 1,700 ms 和脚本调用时刻之间没有已证实的等号。 [同仓延时召唤与 079 方法表对照](../PRE-INTEGRATION-VERIFICATION.md#L24-L28)可确认该定义没有显式等待，不能由此排除回调前延迟或落地修正。
- [退出与复活回调](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/event/PapulatusBattle.js#L145-L188)依赖团队状态。[通关分支](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/event/PapulatusBattle.js#L210-L235)只查 8500002，清场回调为空，外图三扇门另受管理。这支持最后目标判胜，无法证明必须等水雷全部清空。
- [移动判型](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-movement-metadata.js#L1-L30)按 fly、move+jump、move、静止区分。`flySpeed` 缺省为 0，noFlip 只限制翻转。[攻击读取](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/life-data.js#L391-L412)和[离线结算](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L918-L960)为 type 0 的零延迟、扣蓝和一次性检查提供旁证。[覆盖说明](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L111-L122)列出 8500002，也列出尚未打通的技能、生成区域等行为。收录一张模板不等于跑通整场。

## 补证 · 沿用扎昆报告的 HeavenMS 固定版

仅用于检验同名 API 的解释。脚本有共同来源的可能，不能和 OpenMS 按两份独立证据计票。

- [机关管理器](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/scripting/reactor/ReactorActionManager.java#L254-L273)的数量重载会落地。三个整数对应[父类的重载](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/scripting/AbstractPlayerInteraction.java#L998-L1002)，设置原坐标后走[普通生成](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/maps/MapleMap.java#L2005-L2025)。[落地方法](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/maps/MapleMap.java#L1875-L1880)另有向下找地和减一。因此 BB 首测 −387，保留脚本参数 −400 作对照。不能从方法名断定游戏内最终脚点。
- [延迟复活](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/life/MapleMonster.java#L778-L842)以 die1 时长安排子模板，提供继承位置和平台的先例。[技能处理](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/life/MobSkill.java#L128-L188)把 100 归为物攻增益，123 为眩晕，126 为减速，127 调用驱散。114 的随机治疗公式和 BB 不同，不能混用。
- [两类水雷](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/life/MobSkill.java#L268-L314)分别出现上方 y=−590、FH 1–19 的取样与下方相对 x 随机、地图横向修正，大雷走 fake 分支。非 fake 分支[再次落地](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/maps/MapleMap.java#L2071-L2085)。初始 y 不能直接解释成最终悬浮高度。079 只能独立支持两个垂直区间。
- [自毁读入](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/life/MapleLifeFactory.java#L149-L152)区分 action、removeAfter 与 hp。[受击路径](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/maps/MapleMap.java#L1365-L1378)在扣血后先查 ≤ 阈值，再考虑普通死亡。[击杀形参](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/maps/MapleMap.java#L1423-L1432)为 animation。两种雷只有 attack1，没有 attack3。这条实现本身没有证明范围伤害。对 HP 归零的处理还须与实战记录区分。

## 补充实战记录与 BB 取舍

- **Q1、Q2。** 079 机关原有碎片要求，OpenMS 另有组队与事件上下文。BB 确认单人训练场，无玩家真实扣血扣蓝、失败或奖励。保留原始证据，自动触发，不检查物品。2 秒等待与播完才出球为产品选择。
- **Q3。** [国服冰雷攻略](https://mxd.17173.com/content/2017-05-29/20170529002933354.shtml?_platform=PC)记录了被消盾后重新补增益。OpenMS 的[疾病清单](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-diseases.js#L4-L38)将 126 归入可解除异常。079 给出 x=80 和 10 秒。0.8 倍主动运动、1 秒后主动解除、两种变身和冰破魔兽可驱散属于 [BB 最终规则](../CONFIRMED-RULES.md#L19-L49)。未由 062 证实完整公式或名单。 拳手在驱散后能否接招及是否跨步，见 [Q15 的 079 帧、062 分支与 OpenMS 撤销路径](../CONFIRMED-RULES.md#L245-L253)。
- **Q4。** [国服法师攻略](https://mxd.17173.com/content/2022-02-19/20220219110852412_1.shtml?_platform=PC)记录了靠近诱爆后拉开距离。[旧版闹钟攻略](https://wikiwiki.jp/maplematome/%E7%AB%8B%E3%81%A1%E5%9B%9E%E3%82%8A/%E3%83%93%E3%82%B7%E3%83%A3%E3%82%B9%E3%83%97%E3%83%A9%E3%83%B3%E3%83%88)记载两种雷会因接近或从满血受到 5,000～9,999 伤害引爆。结合 079 残血阈值，BB 明确引爆会产生一次范围攻击，整次请求直接击杀不爆。跨地区伤害数字不直接采用。免控依据和普通攻击区别见 [Q4](../CONFIRMED-RULES.md#L51)。
- **Q5 转段与缩壳。** [079 座钟](8500001.json)的 attack1 在 62 帧中有 17 帧缺主框，skill4 在 15 帧中有 11 帧缺主框，都没有附框可补。按原 delay 累加分别得到 [2,940, 8,040) 和 [210, 980) ms。062 的 005C5B12、005C5C52、005D5A8E 为矩形判定提供线索。[旧版攻略](https://wikiwiki.jp/maplematome/%E7%AB%8B%E3%81%A1%E5%9B%9E%E3%82%8A/%E3%83%93%E3%82%B7%E3%83%A3%E3%82%B9%E3%83%97%E3%83%A9%E3%83%B3%E3%83%88)描述大招之后休息和治疗时短暂无敌，[国服法师记录](https://mxd.17173.com/content/2022-02-19/20220219110852412_1.shtml?_platform=PC)描述休息时处理小怪。这支持两种保护窗口及雷仍活动，不能据此认定精确采样拍或转段必定清雷。
- **Q5 计时与清场。** 079 的 revive、7103 和 OpenMS 末段判胜相符。BB 参考 [扎昆退场与计时](../../../README.md#L46-L56)，用完整死亡动画切段、末段退场停表。为保留末段单独追击的玩法，座钟死亡时回收两类雷，不沿用[扎昆的跨段召唤](../../../README.md#L83)。清理不引爆，训练场不设 45 分钟失败，仍由玩家手动回市场。 [Q17](../CONFIRMED-RULES.md#L265-L274) 的受理即冻结由 BB 确定。OpenMS 的击杀与离图回调无法证明官服同拍优先级。
- **Q6 还原范围。** [079 实测表](MEASUREMENTS.md)中 attack3 的 attackAfter=0 和 effect0 父级 delay=1,100 分属两条轨，矩形上界也不同。保留附加视觉，1,100 ms 先试作起播偏移。200/39 与 200/40 的 y 区间、两类雷的动作集合、上下层实战描述互相印证。小雷固定与大雷地面追人是 BB 取舍。大雷有单帧 jump，但不能推出 AI 何时起跳，见[怪物跳跃 #96](https://github.com/lithdoo-labs/lrss-msc/issues/96)。[国服玩家记录](https://mxd.17173.com/content/2022-02-19/20220219110852412_1.shtml?_platform=PC)与末段 fly、无攻击绑定相符，支持快速移动和接触伤害。
- **Q7 单人平衡。** [079 技能表](skills.json)的 114/4 为 x=30,000、y=10,000，老攻略记载治疗三至四万。[BB 现有治疗](../../../systems/boss-map/boss/spells.mjs#L96-L110)采用含端点的随机增量与向上取整。按目标缩放后座钟每次加 300–400，两类雷保留原尺度。100/2 有 x=130、无范围，参考实现把 100 归为物攻强化，未证明应给全场加成。BB 限大雷自身并保留显示。分段除数、原 pushed 与飘字处理见 [Q7](../CONFIRMED-RULES.md#L113-L129)，不作为官服数值公式。

## 下一条有效证据

优先寻找按清单摘要可核的 079 机关正文与同版本事件时序。原版观察需同时记触发、首个可选敌帧、生成脚点/FH、两次死亡与下一身份出现、缩壳期间选敌/接触、跨 5000 与直接击杀两种结果。仅凭画面无法确认隐藏的碰撞框。后续观测单独记录与[BB 已确认规则](../CONFIRMED-RULES.md)的差异。

## BB 定案如何使用这些证据

| 证据 | 已确认边界与首测输入 |
|---|---|
| [079、062 与 OpenMS 的动作选择](../PRE-INTEGRATION-VERIFICATION.md#L60-L66) | Q11 座钟首次有条件优先 attack1。首测 2,400 ms 取自 BB。时间球与本体没有主动攻击 |
| [079 普攻与死亡同帧、062 退场分流](../PRE-INTEGRATION-VERIFICATION.md#L129-L140) | Q12 另设撤离窗口。首测 28 / 24 px 脚点接近，500 ms 后判 130×100。900 ms 保留给普攻 |
| [200/39、40 和地形](../PRE-INTEGRATION-VERIFICATION.md#L103-L127) | Q13 两类分池、每批四只。首测各 4 槽，预留槽与落点。底层补 1 px 是 BB 的落地处理 |

以上时间、距离和容量均可依照[首测记录](../FIRST-RELEASE-RECOMMENDATIONS.md)调整。官服选招权重、原始自爆时点和同时在场上限仍缺直接证据。

## Q16　旧版中毒记录与无框期的证据边界

[2008 年火毒攻略](https://maplestory4powerleveling.blogspot.com/2008/01/in-depth-analysis.html)的 Myth 5 点名闹钟，认为火毒合击会造成直接伤害，但 Boss 不会持续中毒。[HeavenMS](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/life/MapleMonster.java#L1118-L1128)会拒绝普通中毒。[OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-skill-status.js#L152-L161)则在通常的 Boss 过滤前允许进入中毒判定。上述材料无法证明 CMS079 在入壳时主动清毒。079 帧和 062 矩形判断只提供无框依据。

[BB 定案](../CONFIRMED-RULES.md#L255-L263)保留职业的持续输出，缩壳跳过伤害且不新增或刷新附着，不暂停原计时、不补伤。若要复核原服，应先证明同版座钟能成功附毒，再跟踪进壳、出壳和到期。不能把飞弹直接命中当作已附毒的证据。
