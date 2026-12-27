# 闹钟与鱼王 · 接入前能验证到哪一步

[与原版的差异及原因](DESIGN-DIFFERENCES.md#L141) · [Q1–Q19 已确认规则](CONFIRMED-RULES.md) · [版本和复核方法](REPRODUCE.md) · [分阶段实施方案](SHARED-CAPABILITIES-PLAN.md) · [首测参数与验收](FIRST-RELEASE-RECOMMENDATIONS.md)

**原版证据与 BB 决定分列。** 下文保留接入前复核的原始坐标、时间和抽选统计。[Q11–Q14](CONFIRMED-RULES.md#L200-L243) 及 [Q15–Q19](CONFIRMED-RULES.md#L245-L295) 已确认。首次接入采用[参数表](FIRST-RELEASE-RECOMMENDATIONS.md)，从实战记录判断是否需要调参。真实战斗、画面与设备表现仍待验证。

## 1. 结论与验证时机

| 差异文档中的问题 | 本轮能提前确认或排除 | BB 首测值与接入后验证 |
|---|---|---|
| 时间球与换曲 | OpenMS 先请求换曲再请求出球。079 能确定脚下是 FH20。脚点 −400 与 −387 对应的受击框和静态可达性均已核对 | 首测 (−410,−387)，3,700 ms 同拍先请求换曲再出球。第 3 阶段复核接地与首声，不能等待音频 |
| 缺失的帧时长 | 079 同类模板仍缺值，062 身体和通用效果有 120 ms 回退线索，OpenMS 对时长不明的怪物动作冻结预览 | 首测 skill2 每帧 70 ms、主效果首尾各 90 ms，120 ms 作对照。第 3 阶段测锁定、音画与切招，不改伤害拍 |
| 附加视觉 | 062 支持独立排程、沿地形多点选轨。五个变体不能推出一招只播一次或同时恰好五处 | 首测主偏移加父延迟，座钟 1,100、右鱼 2,120、左鱼 960 ms 起。第 3–5 阶段测支撑点、尾段和双侧峰值 |
| 首招与末段追击 | 能区分主动标记与首招标记，能计算 BB 的飞行速度上限。没有同版选技权重 | Q11 座钟、右鱼首招一次优先，左鱼正常选。首测间隔 2,400 ms。座钟 60、大雷 100、飞行单轴 200 px/s，测追击与近战 |
| 召唤点与数量 | 两批各四只、每鱼每批五只已定。能算出合法平台、1 px 落地误差和容量不足的反例 | Q13 限量整批，雷分池各 4、双鱼共享 10 槽首测。第 3、5 阶段测拒绝原因、竞争、回收和路线 |
| 接近和自爆 | 079 有阈值、动作码与普攻数据。062 有按退场值分流到攻击的线索。没有独立的接近半径或爆区记录 | Q12 水雷接近首测横距 ≤28、纵距 ≤24 px。雷和单眼怪均试 500 ms，分别 130×100 和 160×106。验证撤离与一次入伤 |
| 鱼王地面攻击 | 062 可追到列宽、抽选、地形、伤害框和效果调用。079 可穷举多层与越界列 | Q14 确认 B。按 S 有地列右 3–7、左 2–6，裁后右 3–7、左 1–6。第 4 阶段验标线和左缘 46 px，第 5 阶段验双侧重叠 |
| 数值与体验 | 可复算 HP、恢复与理想输出时间，明确哪些等待来自设计 | 第 3、5 阶段实测五职业、免疫空窗、资源与暂停重进。静态秒数不能验收通关目标 |

**还有一类问题不能靠 BB 试打还原。** 原服脚本何时回调、官服生成点是否落地、服务端怎样把自毁字段转成退场消息、首刷与消失算法、精确仇恨及选技权重、[原服两场对各类持续中毒的判定](DESIGN-DIFFERENCES.md#L160-L180)，都需要同版脚本、运行记录或可对时的原版实战材料。接入后只能验证 BB 的实现和体验。下文候选读数用于保留证据和对照，正式取舍以 [Q1–Q19](CONFIRMED-RULES.md) 为准。

## 2. 时间球、换曲与末段移动

### 2.1 出球的位置和声音是两项独立问题

- **079 地图和机关。** [时间塔](papulatus/field.json)初始曲为 `Bgm07/WhereverYouAre`，另有 `Bgm09/TimeAttack` 资源。机关 2201004 有 1,700 ms 触发序列，地图没有时间球放置。079 服务端台账分别列出 [changeMusic](../../../world-travel/research/result/task055-server-methods.csv#L3675)、[三整数 spawnMonster](../../../world-travel/research/result/task055-server-methods.csv#L3771-L3774)、[机关管理器的重载](../../../world-travel/research/result/task055-server-methods.csv#L4250-L4252)、[向下找地](../../../world-travel/research/result/task055-server-methods.csv#L5772)及[落地生成](../../../world-travel/research/result/task055-server-methods.csv#L5813-L5816)和[普通生成](../../../world-travel/research/result/task055-server-methods.csv#L5822-L5825)。仅看方法名无法确定该脚本调用了哪条路径。
- **OpenMS 定义。** [2201004](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/reactor/2201004.js#L22-L27) 在同一个 `act()` 里依次提示、请求换曲、请求于 (−410,−400) 生成 8500000、请求监控。没有显式等待。作为对照，[另一机关](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/reactor/5511000.js#L1-L10)明确调用延时召唤并传 3,200 ms。这个延时不能借给时间塔。调用顺序能确定，动画的哪一帧触发回调、什么时候听到音乐都不能据此确定。
- **不能混用的两处实现。** OpenMS [开发用生成接口](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/server/src/world.js#L906-L912)按操作者和数量调用[开发用放置逻辑](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/server/src/field-development.js#L438-L489)，与机关脚本的三个整数不同。[离线地图放置](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L187-L230)仅对地面巡逻者投影到地形，静止者保留原坐标。这条路径不负责执行闹钟事件。062 本轮也没有找到该机关专用的回调时间。

| 输入 | 可以复算的结果 | 接入时的判据 |
|---|---|---|
| A　沿用脚本参数 (−410,−400) | 球体框 y=−674..−573。向下 14 px 到 FH20，地面 y=−386 | 看时间球消失处与座钟接地后的高度差，记录第一拍、首次移动与接触 |
| B　FH20 地面上移 1 px 至 (−410,−387) | 框 y=−661..−560，较 A 下移 13 px。x 距 FH20 右端仅 1 px | 优先试 B，再对照 A。两者都从 FH6 的同一玩家位置测试，保持框大小和近战距离不变 |
| 首测换曲 | 可操作后 2,000 ms 触发，3,700 ms 出球。按脚本顺序，首测出球时先请求 Bgm09/TimeAttack，再激活球 | 对照机关起动时换曲与出球时换曲。记录请求和实际首声，检查暂停、离场、重进、切回市场。音频未就绪不推迟出球 |

已有[五职业静态实验](papulatus/GEOMETRY.md#L23-L47)证明两种高度都能提交命中请求。FH6 是玩家站的平台，FH20 才在球下方。座钟是否突跳、真身是否遮挡和近战能否稳定输出尚未验证。

### 2.2 末段飞行的可计算部分

[8500002](papulatus/8500002.json) 有 fly、`speed=60`、`noregen=1`，缺 `flySpeed`。079 的 `Map.wz/Physics.img` 给出 `flyForce=120000`、`flySpeed=200`，与[原首拍实验输入](baseline.mjs#L100-L106)一致。74 个直接带 fly 的怪物条目有 4 个缺飞速修正，其中 9500181 也保留 `speed=60`。缺值不能单独证明飞行速度为零或加速 60%。

OpenMS [判型和缺省值](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-movement-metadata.js#L1-L26)按 fly 优先，修正缺省为 0。[离线飞行](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L337-L350)对普通非水域、无额外倍率的目标按 100% 取基础速度。[BB 甲板算法](../../systems/boss-map/boss/motion.mjs#L12-L32)以相同输入得到单轴限速 **200 px/s**，匀速时一拍 4 px，水平主动加速时单拍速度增量上限为 24 px/s。这个上限不等于实际追击速度。随机目标点、加减速与地图边界都会改变路径。原样传入缺字段会产生非有限数，沿用 G5 的局部兼容试值 0，接入后核对转向、近战可达性与镜头边界。

## 3. 缺帧、出招和随机特效

### 3.1 缺失帧有了 120 ms 的跨版本对照

1. **079 重查。** 座钟 [attack2–4](papulatus/COMBAT.md#L24-L35) 主 effect 的 0、14 帧共六处缺 delay，13 个中间帧各 90 ms。六处均为 15×38、仅 4 个非透明像素。9500180 和 9500331 的对应三组序列逐帧比较，像素摘要、时长缺口和非透明范围均一致。它们不能补齐缺值。座钟 skill2 的 15 帧全部缺时长，同模板其余三种施法姿势各 15×70 ms。
2. **062 身体动作。** [0040A66D](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0040a66d.c#L163-L176) 的[指令](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00102.c#L4947-L4965)在读键 `0x474` 前传入 `0x78`。整数转换 [00412550](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00412550.c#L15-L32) 在值为空或转换失败时取回退参数。结果写入帧的 `+0x4c`，随后被[怪物动作播放](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c5f49.c#L73-L103)使用，并由[动作总时长函数](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c6409.c#L19-L37)逐帧相加。这里有直接支持 120 ms 的读值与消费关系。
3. **062 效果帧。** [通用效果构造](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0042e5bf.c#L395-L405)进入[0042EA7D](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0042ea7d.c#L18-L33)，同键同样传 120，再把读数送入[帧参数](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0042ea7d.c#L146-L168)。这为效果帧提供独立对照，未证明所有主效果、静态图标、机关和跳跃都走该路径。
4. **OpenMS。** [读取器](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/life-data.js#L92-L106)的 180 ms 特例属于 NPC。怪物缺 delay 时[保留原始帧信息、仅展示静态首帧](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/life-data.js#L190-L224)，没有给出可移植的 079 缺省播放速度。

| 对象 | 原 BB 试值 | 新增 062 对照 | 需要实际判别 |
|---|---|---|---|
| 座钟 skill2 身体 | 15×70 = 1,050，1,060 ms 结束 | 15×120 = 1,800 ms | 动作占用相差 740 ms，记录下一次可起手时刻、减速图标和音画。126/1 的释放仍按 effectAfter=0 |
| 座钟 attack2–4 主 effect | 两端不占时共 1,170，两端各 90 共 1,350 ms | 两端各 120 共 1,410 ms | 比较首个主体特效出现、尾部停留和切招残影。伤害分别在 820 / 20 / 540 ms 检查一次 |

T26 登记 70 / 90 ms 首测值，120 ms 和主效果首尾零占时作为对照。原始字段继续留空。单帧状态图标按状态寿命、机关终态按状态机处理。大雷跳跃仍由 [#96](https://github.com/lithdoo-labs/lrss-msc/issues/96) 独立跟踪。

### 3.2 首招条件能缩小范围，权重仍未知

079 有 18 条直接写入有效 `doFirst` 的普攻，其中 12 条在 attack1，4 条在 attack2，另有 attack3 和 attack4 各一条。4 条所在模板没有 `firstAttack`。本场座钟和右鱼的 attack1 有 `doFirst=1`，左鱼只有模板 `firstAttack=1`。飞行本体也有 `firstAttack=1` 却没有普攻。**不能用模板标记生成必放的第一招。**

062 [普通攻击选择](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L117-L142)将一个攻击布尔位与实例状态、消耗和几何条件分开，最后[用随机数对候选数取余](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L400-L414)。[布尔位的来源](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005db4cd.c#L372-L383)是键 `0xb0f`，本次没有独立证据把它唯一命名为 doFirst。OpenMS [离线策略](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L913-L960)从当前索引起循环检查可用性、MP 和相交，成功后推进索引。[其覆盖范围](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/server/remaining-work.md#L83-L87)不足以给出这两场的怪物技能权重。

[Q11](CONFIRMED-RULES.md#L200) 座钟与右鱼首次优先检查 attack1 一次，首次不合格、准备失效或最终失败即转正常选择。左鱼直接正常抽选，球与飞行本体无主动招。分开测试玩家在范围内外、MP 不足、资源暂未就绪、有多个合格候选的情况。记录首个合格项、实际起手与连续空转拍数。切换视觉抽样种子不得改变选招顺序。

### 3.3 effect0 的排程与空间分布

**079 对照。** 在直接声明 `effectType=1` 且 `randomPos=1` 的 26 个 effect0 中，父 delay 小于 attackAfter 的有 12 个，相等 8 个，大于 6 个。两者不能共用一个时钟。BB 保留 Q6 的独立视觉、独立随机流和每次攻击只结算一次。

**062 新线索。** 以下按调用和运算交叉识别字段。字符串池键与 079 WZ 名称的对应仍是推断，表内没有把原版每次必播的数量或帧写成定值。

| 路径 | 能确认的运算 | 可用于 BB 的假设 |
|---|---|---|
| [攻击记录](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L43-L72) → [效果遍历](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c775e.c#L58-L90) → [提交效果](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c775e.c#L146-L189) | 先记录起手加偏移，到点后从无编号分支向数字后缀逐个处理 | 附加轨需要同时对照动作起手和主效果调度两个起算点。即使主效果先结束，附加轨也可能尚未开始 |
| [类型 1 的矩形](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ca3b4.c#L293-L334) → [平移与参数](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L3415-L3501) → [独立记录](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010a.c#L928-L988) | `0x474` 读数加到调度时刻，另设相隔 500 ms 的第二个时刻。几何和间距单独传递 | 父 delay 更支持一次相对延迟。没有据此反复施法、覆盖子轨时长或增加伤害的依据 |
| [子轨枚举与步进](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0042ded8.c#L87-L158) → [逐高度取样](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0042ded8.c#L159-L239) | 从左边起按间距向右，基准 x 小于右边。可附加非负横移，按上下界查地，在所得高度列表中[分别选子项](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010b.c#L2975-L3035) | 用 effectDistance 作步长，randomPos 非零时试 `0..floor(步长/3)−1`。按每处支撑点从五个编号中选一个，可重复。纵向另有 [−2..2 的小幅偏移](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0042517f.c#L7-L18)线索 |
| [记录更新](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010a.c#L1579-L1586) → [实际遍历调用](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010d.c#L1405-L1437) → [时间检查](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00431693.c#L21-L60) | 在两个时刻构成的左开右闭区间内处理，[随后清除首个标记](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00431693.c#L140-L148)。另有随机参数 | 不能推断为每隔 500 ms 再播一次，也不将计算出的起点当成第一帧肉眼可见时间 |

**两种时钟对照，单位 ms。** A 直接从起手加父 delay，B 再加主 effectAfter。下表尾点只做“起点加一遍子轨长度”的资源预算，不含实际调度拍、淡入和提前回收。座钟缺 effectAfter 时沿用原试验的 0。

| 动作 | 父 delay / 主偏移 | A 起点 → 尾点 | B 起点 → 尾点 | 伤害拍 / 身体原长 |
|---|---:|---|---|---:|
| [座钟 attack3](papulatus/COMBAT.md#L28-L35) | 1,100 / 缺 | 1,100 → 1,600–1,750 | 同 A | 20 / 1,950 |
| [右鱼 attack1](pianus/COMBAT.md#L37-L46) | 2,000 / 120 | 2,000 → 6,000 | 2,120 → 6,120 | 1,000 / 4,320 |
| 左鱼 attack1 | 840 / 120 | 840 → 3,340 | 960 → 3,460 | 1,000 / 4,320 |

右鱼两种算法都可能超出身体 1,680 或 1,800 ms。重点测换招后的尾段是否被截断、旧生命离场是否还会新开一轮特效。左鱼的两种视觉起点只差 120 ms，需录制模拟时刻和帧号，不能凭伤害数字反推起点。

**用 079 地形预演取点。** 固定下列脚点与原向，按上表候选算法逐个枚举所有整数横移。对每个基准列，统计视觉框内可站立线段穿过该 x 的数量，再分别相加最小值和最大值。右端点不另补一列。碰到两条相连线段的共同端点时，两种口径分别统计。

| 施法者与脚点 | 世界 x 起点至右界 / 步长 | 基准列 / 单列横移 | 逐线段计数 | 同 x、同高度合并后 |
|---|---|---|---:|---:|
| 座钟 (−410,−387) | −1,210 至 390 / 300 | 6 / 0–99 | 6–11 | 6–8 |
| 右鱼 (568,138) | −382 至 508 / 200 | 5 / 0–65 | 5–8 | 5–7 |
| 左鱼 (−459,138) | −399 至 751 / 200 | 6 / 0–65 | 7–12 | 7–9 |

例子是右鱼 x=18 的一列。视觉框的纵向范围包含 y=78 和 168，两层都可能出现效果。这里查的是整块视觉区域，与 attack2 的 ±100 探地、抽列和伤害无关。列数、五条变体、同屏实例数和解码图数要分别记录。表内是固定站位和候选模型的边界，不能用作正式槽位上限。 首测 B，步长 300 / 200 px，横移 0–99 / 0–65，纵向先不抖动。同点同高合并，每处独立五选一。右鱼普通切招保留已播的 1,800 ms 视觉尾段，左鱼尾点为 3,460 ms。

## 4. 召唤物的落点、容量与自爆

### 4.1 哪些落点在几何上成立

按 [079 时间塔平台](papulatus/GEOMETRY.md#L11-L21)与 [200/39、40](papulatus/COMBAT.md#L55-L56) 的原框平移，固定座钟 x=−410。横向均为 −910..90。下表只查平台线是否与闭矩形相交，不作落地修正。

| 座钟候选脚点 y | 小雷上区及命中平台 | 大雷下区及命中平台 |
|---:|---|---|
| −400 | −900..−550，FH1–11 | −550..−400，FH12–13、16–19。底层差 14 px |
| −387 | −887..−537，FH1–11、16–19 | −537..−387，只有 FH12–13。底层差 1 px |
| −386，已贴地对照 | −886..−536，FH1–11、16–19 | −536..−386，FH12–13 及底层 FH25、20–22 |

**只在原框里随机挑平台会选错层。** 例如 B 下大雷可能全掉到右边 y=−504 的小台。BB 应区分召唤采样点、目标层、落地后的脚点。首轮对照用底层连通链 FH25→20→21→22→23 与召唤区的横向交集，分别记录落地前后 y。小雷检查平台合法性、地图边界和 NPC 所在台，不从参考服的初始 y 推出悬浮。Q6 的上层固定和下层追击不变。座钟移动后要重算世界范围。 [BB 首测](FIRST-RELEASE-RECOMMENDATIONS.md#L67-L72)在 x=−720..120 用六个非 NPC 台候选点，y=−387、−386 各枚举 841 个整数横坐标，最少仍有四点。大雷取底层交集的四个分段中点，必要时补 1 px。

鱼王以 [cy=138 与原向](pianus/GEOMETRY.md#L11-L19) 计算，右鱼 200/41、42 为 (−652,−342)..(468,178)，左鱼 200/43、44 为 (−359,−372)..(741,178)。交集包含 FH17、20、23、26 和底层的一部分。**两边都有多个合法平台。** 旧参考服[两组特殊坐标](pianus/SOURCES.md#L58)仅覆盖其中一部分，不能据此指定 079 的抽取分布。接入时比较中台、绳口、低层、近侧边缘，确保单侧退场后仍能打到留下的单眼怪。 [首测十个点](FIRST-RELEASE-RECOMMENDATIONS.md#L74-L83)均在交集内，优先每批一中四下，空点允许重新分配。

### 4.2 能提前验算的容量下限

079 `MobSkill.img/200/level` 共 175 档，20 档写 `limit=5000`。这 20 档里，15 档召 5 只，2 档召 4 只，另有 1、6、12 只各一档。该字段与批量大小没有一一对应关系。[079 方法表](../../../world-travel/research/result/task055-server-methods.csv#L5338-L5362)有召唤列表和上限接口，没有同屏池的实现。OpenMS [开发命令的数量限制](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/server/src/field-development.js#L438-L449)也不属于 Boss 战。

| 不回收任何旧槽的场景 | 仅为接纳这些请求所需的名额 | 如何使用 |
|---|---:|---|
| 一批小雷和一批大雷均在场 | 4 + 4 = 8 | 每类四槽能放第一批。若同类再来一批，验证原子拒绝与释放后重试 |
| 双鱼各放一批 | 5 + 5 = 10 | 比较 9 / 10 个空位，不能截成半批。单杀不能提前释放已生成者 |
| 双鱼均跨过 90% 线，各自两种召唤先后成功，四批均存活 | 4 × 5 = 20 | 这是压力用例。能否再次入选仍受动作和冷却限制，不要求产品无条件放满四批 |

**[Q13](CONFIRMED-RULES.md#L224) 已确认限量整批。** 首测每类雷各 4 槽、双鱼共享 10 槽。起手同时预留槽与落点，缺任一则整批拒绝。预留、存活、待爆、死亡未播毕都占槽。双鱼竞争仅够一批时轮换优先。单类雷 8 槽与单眼怪 15 槽用于密度对照，20 槽只做压力测试。结合阻塞次数、峰值、死亡回收和行走空间调参。

### 4.3 自爆与普攻有什么关系

**079 能补证表现复用。** 1,614 个条目中有 12 个直接声明 selfDestruction，action 为 1 / 3 / 4 / 5 的分别有 4 / 4 / 2 / 2 个。两类雷只有 attack1，却写 action=3。对照 [079 服务端自毁读写](../../../world-travel/research/result/task055-server-methods.csv#L5247-L5250) 与[退场消息方法](../../../world-travel/research/result/task055-server-methods.csv#L7321)仍缺字段到消息的正文。逐帧比较三种怪的 RGBA 摘要与 origin 有如下结果。

| 对象 | die1 帧 → 同像素同锚点的 attack1 帧，索引从 0 起 | 不能混同的时间 |
|---|---|---|
| [小雷与大雷](papulatus/COMBAT.md#L66-L79) | 0–6 → 5–11，7、8 → 13 | die1 共 850 ms。普攻 900 ms 释放，已晚于整段死亡动画 |
| [单眼怪](pianus/COMBAT.md#L87-L94) | 0–7 → 5–12，8 → 12 | die1 共 800 ms。普攻 600 ms 释放，不能由画面相似推导自爆也在该拍 |

**062 有一条值得保留的分流。** [005D634C](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L3645-L3695)读取一个字节并在非零路径保存。[后续处理](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L3277-L3289)比较该值，不大于 1 和大于 1 时分走两个函数。大于 1 时进入 [005C52ED](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00171.c#L976-L987)，以 `0x0c` 调用攻击调度。[调度入口减去 0x0c](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L43-L50) 后为索引 0，[矩形攻击路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L279-L307)再使用该定义的时点与范围。这为“雷退场可能复用第一招”提供了客户端线索。**还没有证据证明 079 将 action 原值传到该字节。** 即使按原值代入，雷的 3 与单眼怪的 1 也不会走同一分支。

**实测分开做。** 水雷以 130×100、900 ms 和单眼怪以 360×106、600 ms 作为各自普攻对照。原始 PADamage 分别为小雷 1,000、大雷 700、单眼怪 1,100，不能直接当作玩家飘字。按 [Q4](CONFIRMED-RULES.md#L51-L73) 分开记录触发、爆区释放和退场时刻。测进入后离开、边缘贴合、接近和残血同拍、0 / 1 / 5,000 / 5,001 HP、保护中、父体归零和回滚。一次引爆至多一次入伤，不另叠普攻。接近距离只对水雷调校。 [Q12](CONFIRMED-RULES.md#L210) 已定触发即停战、固定爆点并提示，到期才查玩家身体。以 500 ms 前摇验证 480 ms 清场撤销和 500 ms 已释放后清场保留一次判定。

## 5. 鱼王 attack2 的 170 px 偏移

### 5.1 062 能追到哪一层

1. **列宽。** [005DB4CD 的类型 3 / 4 分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005db4cd.c#L562-L627)先读三个整数，第二个上限是 32。[后续读取两个向量](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005db4cd.c#L631-L727)，[指令](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00176.c#L7798-L7837)把四个分量送到 `+0x38`，把第二个向量的第一分量减去第一个的第一分量写入 `+0x34`。结合横向步进，`+0x34` 对应宽度的证据已充分。代入 079 为 −110 − (−230) = **120**。这一段没有先把两个端点改成 ±60。
2. **起手。** [005CB531](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L262-L345) 的候选检查用起始格和总格数形成横向粗框。按原向和 079 参数，右鱼 x=−152..1,288，左鱼 x=−1,179..261。随后[无放回取号](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d0ab2.c#L27-L60)、半格采样、上下 100 探地，形成有地列掩码。本场抽数小于 12，没有补抽空列的证据。
3. **探地返回的是列表。** [00861498](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00861498.c#L23-L47)限定从左到右的线段、包含端点、整数插值，命中高度逐个加入。[005CDF7C](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L309-L368)按掩码再次探地，非空时读一个高度并平移矩形。这条路径没有按纵向距离排序的步骤。062 的列表顺序还未与 CMS079 对齐。现有 [MSC](../../../../src/simulation/contact/ground-areas.mjs#L4-L21) 选最近高度，必须保留多层对照。
4. **效果位置。** [平移后的调用](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00173.c#L3246-L3321)使用矩形左边加半宽、矩形底边，并取定义的 `+0x80` 进入[效果构造](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0042b613.c#L20-L42)。它支持以底边中心做第一组预警实验。未把该资源键与所有 079 的 areaWarning 调用逐一对应，也未确认官服最终显示位置。

079 直接声明的 54 条数字 type 3 中有 14 条横向非对称。8510000、8520000、9300294、9500332 的 attack2 都是 −230..−110。扎昆 8800000 的 attack3 是 −60..60。OpenMS [9500332 示例与覆盖范围](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L67-L77)没有实现 type 3 的完整结算。因此不能为对齐鱼王而统一改动对称攻击的采样原点。

### 5.2 预警素材能否自己抵消偏移

两条鱼 [attack2 的 26 帧预警](pianus/COMBAT.md#L41-L52)逐帧像素摘要、时长及相对 origin 的非透明包围框一致。按非透明像素的外接矩形统计，左上边界计入、右下边界不计入。全序列横向包络为 `[−82,83)`。若按[现有 BB 投影](../../systems/boss-map/boss/boss-runtime.mjs#L85-L98)直接在采样点 S 显示，而[原伤害框](../../../../src/simulation/contact/ground-areas.mjs#L45-L51)为 `[S−230,S−110]`，两者之间至少相隔 **28 px**。即使左右镜像，仍至少差 27 px。只换原图不能解决错位。

| 预警时刻 | 帧和相对非透明范围 | 结论 |
|---|---|---|
| 0 ms | 索引 0，`x=[−28,30)`，`y=[−24,6)` | 前期地面提示很窄，应逐列验，不能只看重叠画面 |
| 1,780 ms | 索引 17，`x=[−53,54)`，`y=[−313,−122)` | 命中拍的下落部分仍离地。按现有时钟此时只结算一次 |
| 1,800 ms | 索引 18，`x=[−73,72)`，`y=[−161,2)` | 下落后重新覆盖地面，晚一个模拟拍。不能把释放延后到画面触地或 2,720 ms 预警结束 |

### 5.3 逐列反例与 Q14 验收

沿用[逐列原表](pianus/GEOMETRY.md#L35-L73)的原向、cy=138、从 0 起编号。S 为 `x + 120 × (−6 + i + 0.5)`，C 为 S−170。先在 S 查地，再将原框平移，视觉对齐 C 是方案 B。改在 C 查地且横向只加 ±60 是方案 C。另用地图的 y=133 复算，24 个 S 的有地资格和最近高度均不变。把两条鱼上下移 5 px 无法消除横向错位。以下穷举原始 12 个编号中的 7 个或 6 个，按无序组合计数，不代表原服概率。

| 会遇到的情况 | 右鱼，共 792 组 | 左鱼，共 924 组 |
|---|---|---|
| S 在 ±100 内有两个高度 | i=1、2、3、5、6、7。792 组至少遇到一列 | i=4、5、11。840 组至少遇到一列 |
| S、C 都有地，但按最近高度两边差 30 px | i=3、5、6，756 组 | i=6、7，714 组 |
| S 有地而 C 在 VR 外 | 0 组 | i=4、5，714 组。含 i=4 的 462 组至少有一列整框出界 |

- **右 i=1。** S=28，FH17、28 分别为 y=78、168。按最近取 168，C=−142，伤害 x=−202..−82。放在 S 的预警会完全偏离。另测脚底中心 (−180,168) 的 20×50 玩家框。横向 −190..−170 在起手粗框左端 −152 以外，却完全落在最终危险区内。
- **左 i=4、5。** C=−809、−689，前者整框出界，后者有 46 px 伸入 VR。只抽到编号 0–5 时，前四列在 S 无地，余下两列的中心都在视野边界外。这是唯一一组有地列的中心全部越界的左鱼组合。不能只按中心是否在图内决定保留伤害。
- **验收顺序。** [Q14](CONFIRMED-RULES.md#L234) 已定 B，A 是反例，记录抽号、所有候选高度、取用高度、最终矩形、实际提示和入伤。裁到地图 VR，按图内危险框并集查起手。预警在 C，图内标线到 1,780 ms。左 i=4 去掉，i=5 标线中心 −652。[裁边后统计](pianus/GEOMETRY.md#L67)仍有 7 组只留一列。C 仅作对照。C 使支撑列变为右 9 左 6，左鱼可能抽到全空，须验证不会每拍重试。同一施法不能为修正视觉重新抽列。单列通过后再测同拍双鱼和玩家受击保护。

## 6. 复核范围与交接

- **079。** 按[固定版本与摘要](REPRODUCE.md#L5-L33)用 [audit_pair.py](audit_pair.py#L170-L183) 默认只读方式核验两场材料。额外只读扫描 `Mob.wz` 根下七位数字 IMG，1,614 条中 403 条有 info/link。统计直接声明，保留不同 ID，不展开 link 继承。普通攻击只取 attack 加数字且动作与 info 非 UOL 的直接节点，计 920 条。type 3 / 4 只取有直接 range、类型为数值的记录。召唤批量按 `200/level` 各档的数字子键数统计。跨模板像素对照按原读取器解析 UOL，内存解码并比较 RGBA 摘要、origin 和透明通道，不保存图像。没有写回 WZ、提取表或基线。
- **062。** 统一用 [e7e4ca7 的函数状态](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv)。005C6409、00412550、00428A3E、0042EA7D、00861498 为 RAW-src。005CB531、005CDF7C、005DB4CD、005CA3B4、0042DED8 等为 RAW-draft。涉及参数顺序时同时查 lifted 调用点。尤其 004348E4 在进度表中归为重复函数，按[实际调用](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010d.c#L1427-L1431)核对 00431693。没有运行原客户端，也没有把推测的键名登记为 079 已证事实。
- **OpenMS。** 固定 [07994de](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/ingame-life.md)，分开引用事件定义、提取器、离线策略和开发命令。[元素读取](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-skill-status.js#L138-L161)支持 F3 弱火分类，但这处用来检查状态资格，不能拿 3 作伤害倍率。[离线刷新](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L25-L37)不解释 mobTime 秒数。未找到能替代同版官服的致命攻击、职业免疫例外、治疗取点或慢速公式。沿用 Q1、Q3、Q8–Q10。
- **交接。** [T26](SHARED-CAPABILITIES-TASKS.md#L129-L142) 记录来源、试值、反例与验证方法。T27 不要求新 Boss 已能实战。按[阶段 3–5](SHARED-CAPABILITIES-PLAN.md#L144-L179)记录同版本、同职业、同种子和同一位置下的对照结果。需要对照画面的项目同步记录战斗拍与显示帧。五职业各用同一组 5 个固定种子，分别统计首次命中、存活主目标不可受伤的时长、有效输出、治疗、失败施法和总耗时，另测真实设备峰值。没有新战斗实测前，闹钟 1–2 分钟、鱼王 1–3 分钟均为目标。
