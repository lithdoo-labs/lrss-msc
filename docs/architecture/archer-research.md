# 神射手四技能原版考证与接入方案

MSC、世界旅行（WT）、Boss 战（BB）已接入 `archer`。以下先列当前实现，再保留原版证据和跨版本差异。文中的候选时序、散布与击退幅度仍需同版录像校准。

## 首版落地

- [共享预设](../../projects/shared/avatar-presets/archer.mjs)使用[装备清单](../../projects/shared/avatar-presets/archer.json)中的永恒惊电弓 `1452057` 和绿飞羽套装。四招均为 30 级。079 的动作、近攻框、声音、图标、箭雨特效参数和各级能力由[取档脚本](../../projects/shared/avatar-presets/extract_archer.py)读取，原始资源不随源码提交。
- [弓技能配置](../../src/simulation/skills/bow.mjs)与[飞行队列](../../src/simulation/skills/throwing.mjs)区分了普通射击、贴身挥弓与持续射击。射姿 `shoot1` 为 800 ms，普通射击在 450 ms 放箭。箭雨在 850 ms 结算，20 ms 定步上首次可见是 860 ms。空放不生成落箭。箭扫射共用一次命中结算，四箭和正伤闪光相隔 60 ms，隐士仍按 120 ms。技能本身缺 Hit 的箭扫射借用怪物 Damage。
- 飞龙按 450 ms 出手，冲击波贯穿，按每个目标的水平距离分别结算。成功命中后按朝向推至起点前约 440 px，离散偏移按施放序号和目标次序确定，单次最多移动 450 px，碰撞仍由各产品处理。BB 对帕兹与帕兹王另做抗推判断。
- 暴风按下时准备和持续特效同起。每 120 ms 重新选敌，保持身体姿势和朝向。松开时先停发，280 ms 收招特效不占用身体，空中失去支撑、封印、眩晕均可中断。产品保留独立场景的弹道，换图和换职业不继承长按。专属 Use 只在开始时触发，弓声按出箭事件触发。
- 两端沿用各自伤害规则。WT 每行 0–200，箭扫射至多累计一次有效攻击，暴风每箭独立计次。BB 按战场物理伤害规则结算。没有加入箭矢消耗、MP 消耗或新装备栏。WT 继续限制有地图掩码 2 的飞龙，BB 飞船甲板按本产品惯例开例外。
- 验证入口为 `npm run test:archer`、[WT 实图逻辑校验](../../projects/world-travel/scripts/test-hub/verify-form-skills.mjs)、[BB 结算与五图切换](../../projects/boss-battle/test/initialization.test.mjs)和[双端实机浏览器脚本](../../projects/shared/avatar-presets/archer-browser.mjs)。共享单测读取固定证据，产品构建重新从本地原档取值。长按测试按第 60000 ms 发完第 500 箭再抬键。

## 操作与身份

| 用户指定的位置或顺序 | 项目实际映射 | 079 技能 | 当前玩法 |
| --- | --- | --- | --- |
| LT 左技能 | LB / Q | [箭雨](../../projects/world-travel/research/result/task057-string-data.csv#L22053) `3111004` | 自身周围最多六体，各一行，贴身可用 |
| RT 右技能 | RB / E | [箭扫射](../../projects/world-travel/research/result/task057-string-data.csv#L22055) `3111006` | 前方一体四箭，四行 |
| 剩下的第一招 | North / V | [飞龙冲击波](../../projects/world-travel/research/result/task057-string-data.csv#L22060) `3121003` | 一道横向冲击，最多六体，合格目标被推开 |
| 剩下的第二招 | East / X | [暴风箭雨](../../projects/world-travel/research/result/task057-string-data.csv#L22061) `3121004` | 按住连射，松开收招，每箭重选一体 |

用户确定左右顺序和另外两招。这里沿用[现行操作表](../../projects/world-travel/README.md#L19-L34)对左右技能位的解释，实体 LT / RT 仍预留。V、X 依技能给出的先后顺序安排。跳跃和拾取不变，无需切换形态或再次按键取消连射。

**用书名和武器一起排除同名项。** [079 摘要](../acceptance/evidence/archer/cms079.json)的 `jobBooks` 从 `String.wz/Skill.img/<职业号>/bookName` 直接读取。弓系为 `300 弓箭手 → 310 猎人 → 311 射手 → 312 神射手`。四招的 `weapon` 都是 45。弩系 `321 游侠` 的 [3211006](../../projects/world-travel/research/result/task057-string-data.csv#L22081) 和 `322 弩箭神` 的 [3221003](../../projects/world-travel/research/result/task057-string-data.csv#L22062) 同名但要求 46。[风灵使者的三招](../../projects/world-travel/research/result/task057-string-data.csv#L22301-L22303)为 `13111000/1/2`，也用弓，箭雨和暴风箭雨只到 20 级。两款游戏的选角名均为“神射手”，存档沿用 `archer`，预设包含同一弓系路线的三、四转技能。

## 取证口径

遵循[实现对齐参考](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md#L108-L187)。本文没有新增 `CMS079-PROVEN` 声明。复核材料中输出的只是字段、散列、指令位置、实验记录和推算图，没有生成游戏资源。

- **079 WZ 直接数据**来自本地完整原档。逐包比对清单，校验锁定的解析器文件。主要路径为 `Skill.wz/311.img|312.img/skill/<ID>`、`String.wz/Skill.img`、`Sound.wz/Skill.img`。等级、延时、坐标、像素、声音可复查。WZ 不能独立证明动作调用点、服务端伤害和消耗策略。
- **079 静态记录**指仓库 [WAVE14 远攻函数](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L3-L10)与 [9494E5](../../projects/world-travel/research/result/atlas/MASS-READING-30FNS.txt#L1320-L1357)。表中 `55c5b2` 是相对位置，函数 VA 为 `0095C5B2`。记录缺实参且有不可达块告警。摘要保留经换行规范化后的文档散列。
- **GMS062-RECOMP-REFERENCE** 使用 [v62 客户端静态提升稿](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be)。下文六位十六进制位置省略高位 00，均可在 [gms062.csv](../acceptance/evidence/archer/gms062.csv) 按 `pc` 反查文件、行号、函数入口及 RAW 状态。四个立即数依次为 `2F785C / 2F785E / 2F9F6B / 2F9F6C`。
- **OpenMS 实现对照**固定在 [07994de0](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8)。[探针](../acceptance/evidence/archer/probe.mjs)直接调用选敌、动作、箭体表现和按住控制模块，模拟资源、消费和命中接收端。没有运行原客户端、网络服或完整渲染器。
- **产品建议和待实测**按 `PRODUCT-DECISION` 管理。让时序、贴身、击退和出箭起点可替换，避免向原档写入推断值。下图按速度 6 和满级远程箭演算。普通三招与按住技能分别以受理时刻为零点。

![弓系技能时间表，区分动作、弹体、命中和持续施放](../acceptance/evidence/archer/timeline.svg)

## 一、等级、武器与身体动作

### 079 技能参数

[全等级表](../acceptance/evidence/archer/levels.csv)保留 4 × 30 行实际字段和对应中文提示。空栏表示该字段没有写入。四招都没有顶层 `action` 或等级 `attackCount`。单行默认值参考 062 `7AA479–7AA4A8` 和 [OpenMS 行数](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L44-L49)。

| 技能 | 1 级 → 30 级 MP | 1 级 → 30 级 damage | 其余原始字段和解释 |
| --- | --- | --- | --- |
| 箭雨 | 18 → 28 | 60% → 160% | `mobCount=6`。1–10、11–20、21–30 级三档，X 半宽 170、190、210，Y 始终 ±100。前置贯穿箭 `3110001` 5 级 |
| 箭扫射 | 26 → 32 | 71% → 100% | `bulletCount=4`。文字写明集中于一个怪，满级四行各 100% |
| 飞龙冲击波 | 24 → 36 | 42% → 100% | `range=440`、`prop=100` 全程固定。1–10、11–20、21–30 级分别最多 4、5、6 只 |
| 暴风箭雨 | 6 → 9 | 51% → 100% | 文本明确按住持续发射。每次发射一行是行为推断，等级没有写周期 |

后两招顶层有 `invisible=1`，不据此隐藏技能图标或弹体。所有招式都缺独立的元素属性。以弓、箭和远攻分路作为物理攻击依据。两产品不用额外实现升级、前置检查或背包经济就能做四键预设。

### 建议使用的对照装备

- 主样本为永恒惊电弓 `1452057`，`Character.wz/Weapon/01452057.img/info` 有 `attack=3`、`attackSpeed=6`、`incPAD=107`、`stand=walk=1`、`sfx=afterImage=bow`。`knockback=75` 是武器字段，飞龙的 `prop` 单独读取。副样本为速度 5 的战斗弓 `1452000`。这两把弓是研究选材，未替用户确定最终外观。
- 采用普通弓矢 `2060000` 作兼容性样本。`Item.wz/Consume/0206.img/02060000/bullet/0` 为 29 × 3，原点 (14,1)。它与箭扫射的 68 × 12 专属 `ball` 像素不同。OpenMS 接受该弓矢，拒绝弩矢 `2061000`。在带弹药钩子、无分身的前提下，[数量函数](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-costs.js#L234-L247)按表中顺序算得 1、4、1、1。实际扣箭仍由状态与库存决定。首版建议无限箭，保留消耗参数供复核。
- `Character.wz/00002000.img/shoot1` 直接给出 300、150、350 ms。两把弓都有对应三帧，武器层由 `weaponOverArm` 转为 `weaponBelowArm`。`shootF` 另为 300、150、250 ms，不能仅凭名字选它。暴风箭雨明确有 `prepare/action=shoot1`。其余三招按武器 `attack=3`、[OpenMS 动作表](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/weapon-usage.js#L3-L21)和探针结果首选 `shoot1`。暴风箭雨的持续身体帧另验。

### 动作时钟

062 `406708–40671D` 的普通非往返姿势以原总长减末帧取预备量，`7AA078–7AA0DD` 先算比例，再加基准时刻。`79D0DA` 的固定例外未覆盖这四个 ID。079 [释放计算](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L586-L605)与此相容。[OpenMS 时钟](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/weapon-usage.js#L285-L323)逐帧取整得到 `D = Σ floor(delay × (speed+10)/16)`。对 `shoot1`，`A = floor(D × 450/800)`。[MSC castTimeline](../../src/simulation/skills/cast-effects.mjs#L1-L13)在传入已调速的 D 后给出相同 A。

| 样本 | 身体 D | 出手 A | 20 ms 步首次越过 A | 箭雨 A + 400 | 首次越过箭雨期限 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 速度 6 | 800 | 450 | 460 | 850 | 860 |
| 速度 5 | 749 | 421 | 440 | 821 | 840 |
| 速度 4，速度 6 加快速箭 `3101002` 的 −2 | 699 | 393 | 400 | 793 | 800 |

默认不附加快速箭。全表均以受理时刻为 0。先算绝对期限，最后统一取模拟步，避免每段都向上取整。2008 年 [Southperry 弓速记录第 21 帖](https://www.southperry.net/showthread.php?pid=52450&tid=3043)列出速度 6 的箭扫射和箭雨约 810 ms、速度 4 约 720 ms，与上述 D 上取到 30 ms 网格相符。它只能旁证历史节奏，不能据此把项目步长改为 30 ms。

## 二、共同的射击判定

### 支撑、贴身和射程

1. [079 远攻入口](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L121-L176)和 062 `7A9595–7A961E` 对 45/46 有额外检查。支撑指针为空且游泳检查失败时拒绝，游泳还要过攀爬对象检查。这些指针的语义沿用[既有移动考证](night-lord-ranged-research.md#L130-L143)。建议地面站走可射、普通跳起和下落禁射、游泳可试、梯绳禁射。趴下单测普通趴刺。OpenMS 的 `actorError` 单独测试允许空中，只明确拒绝梯绳，不能覆盖原版支撑条件。
2. 062 `7BA0A7–7BA0F5` 对箭雨跳过普通近攻探测。常规弓射走 `7A71F1`，若近攻成立则结束分派。暴风箭雨在 `7BB2D2–7BB359` 和 `7A3D9D–7A3DD9` 都可见探测。首版建议箭扫射、飞龙和按住起手先探挥弓，触发时只做一次普通近攻。按住中途贴脸优先结束连射并测试是否另有一次挥弓，避免每 120 ms 自动近战。
3. [079 远攻坐标](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L321-L372)分开计算近端和总射程，基线为脚点 −28。062 `7A7245` 先写 65，`7A7A83–7A7AA8` 裁剪所选近攻框并回写距离。对左向原框，候选距离为 `−min(max(lt.x,−65),rb.x−1)`。`Character.wz/Afterimage/bow.img` 的 17 组站立框都得 **30**。朝右 `swingT1` 覆盖 X [0,30)、Y [−81,5)，`swingT3` 覆盖 X [0,30)、Y [−73,14)。`proneStab` 在不同组的左界有 −87、−92 两值。实际动作选择、箭体图像边缘和逻辑起点应分别验证。
4. `7A9958–7A9A2B` 对弓走 `300 + 远程箭 3000002.range`，与 [OpenMS 射程函数](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/weapon-usage.js#L148-L181)一致。079 远程箭 1–8 级各加 15，未学、4 级、8 级分别为 300、360、420。建议预设按 8 级，射程从人物原点算。飞龙在 `7A98D7` 单独跳入技能等级射程分支，取 440。箭雨取本技能矩形。

### 形状对照

世界坐标以人物脚点为 (0,0)，Y 向下，朝左镜像。以下为 30 近端、满级的产品候选。采用严格面积相交，点、边相切不算。062 两次探测中优先目标的条件、超过目标上限时的顺序和移动扫框仍需同版验证。

| 类型 | 索敌路径 | 受击点与到达 |
| --- | --- | --- |
| 箭雨 | 062 `7A9B38–7A9BEA` 读取等级矩形，平移到脚点。`7A9C6B` 转 `7A9EAD` 一次查多体 | 身体左右及上、下均可，距离不改变延时 |
| 箭扫射、暴风箭雨 | `7A9D08–7A9D70` 调 `5D5804`。从 X=30 起每 20 px 一条，截断于 420，半高 `floor(条带起点/4)`。先选最早相交条带的一体 | 按 `5C5BBC` 和 [MSC 窄条瞄准](../../src/simulation/skills/ray.mjs#L20-L41)推断，在基线 [−28,−27) 上取瞄准点。高低错层时夹到目标边界。条带起点不当作命中点 |
| 飞龙冲击波 | `7A9AE2` 转 `7A9C26`，在一像素基线上下各扩 20，再由 `7A9C8F` 转矩形查询 | 前方 X [30,440)、Y [−48,−7)，固定 41 px 高。画一条贯穿波，按每个接收者自己的水平距离结算，不能让高大的龙图扩大命中框 |

[边界实验](../acceptance/evidence/archer/boundaries.csv)逐个注入 17 个小目标。`open*` 取真实 OpenMS `impactTargets`，`strip30/65` 是 MSC 条带距离，`bow*` 将候选参数传给现有 `planThrow` 检查双向镜像。另测七体、死亡、无敌和技能白名单。

- X [29,30) 正前触发挥弓，[30,31) 与 [64,65) 可射。OpenMS 技能从 65 起，[30,65) 的小目标会落空。其[技能近攻回退](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-controller.js#L133-L166)只为拳套 47 开放。
- X [78,79)、Y [−48,−47) 在飞龙矩形内，窄条找不到。X [410,411)、Y [−49,−48) 恰好贴飞龙上边，候选不命中，OpenMS [通用射线](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L509-L519)会命中。440 处结束，末端不可外扩。
- 提议受理时锁人物原点、朝向、目标标识、生命代次、部位框与瞄准点。到期复核存活、可打、免疫及代次。已射出的箭不改射替补。暴风箭雨只在下一箭重新选敌。空射保留动作和适用弹道，不造伤害或命中声。

### 弹体和数字怎样计时

[079 弹体循环](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L683-L755)先算枚数和间隔，再生成每枚起止时间与纵向散布。062 `7AA253` 和 `7AA5E9` 共用 `8ED708`。静态提升稿将该处印为五条指令，按小端双精度重读 `00 00 00 00 00 00 F8 3F` 得 1.5。[OpenMS 飞行时长](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L742-L766)同取这个系数。它属于跨版推断。

从 (30,−28) 出发，候选画面时长为 `floor(1.5 × hypot(Δx,Δy))`。062 `7AA527–7AA53E` 保存每目标坐标，`7AA5D3–7AA601` 的普通命中期限用 `A + floor(1.5 × |Δx|)`。图像可以晚于数字到达。保留出手事件、飞行层、每目标结果与逐行显示四种时刻。062 `7AA479–7AA4A8` 对缺省次数至少取 1，乘弹数和其他倍数后上限 15。四招没有叠加影分身的产品需求。

## 三、逐招结论

### 箭雨 3111004

- 命中走 [079 固定分支](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L880-L912)，对应 062 `7AA586 → 7AA5F9`。各目标的候选期限是 **出手 A 加 400 ms**。速度 6 时为 850 ms。优先在 800 ms 解锁人物，将剩余 50 ms 留给已发的范围事件。空中掉箭数量不增加伤害段数。
- 079 [有目标时生成的附加效果](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L1023-L1054)和 062 `7AA6F0–7AA7A1` 都将效果用矩形上下界同时减 250。此偏移只用于落箭表现，伤害框留在脚点。`special/0/0` 是一张 42 × 96 的图，原点 (21,48)。参数 `x=85, y=230, fall=150, start=0, interval=90, count=8, duration=500`。062 `427EB9` 下游有读取多项数值并生成时限的路径，字符串与字段还未逐项闭合。
- 建议先在命中名单非空时播一次落箭组，无目标仍播起手。以 8、90、500 试配密度和持续时间，单列第八次是否允许晚于 500 ms、锚点及横向随机分布。勿把 `count × interval` 解释为锁身，勿按每个目标复制整屏落箭。

### 箭扫射 3111006

- 062 `79D14D → 79D17B` 为本招返回 `3C`，`7AA267` 读取，`7AA455` 每枚累加。`5CBFA5 → 5CBFB9` 同样按行号乘 60。故首选 **四枚出箭和四行反馈均间隔 60 ms**。顺序索引 i 从 0 开始，`7AA28F–7AA2B5` 和 `7AA451` 推出终点 Y 偏移 `7 × (2i + 1 − 4)`。不把偏移带入索敌。
- OpenMS 实测同样错开数字，但[弹体函数](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-controller.js#L101-L125)只为 207 类飞镖加延时，弓矢四图在同一时刻发出。它从 X=65 到 260 的飞行时间为 292 ms。对照时应同时固定近端和间隔，避免将两种差异混在一起。
- 候选样本取 X=260，飞行 345 ms。先生成一份四行结果，首行到期后依产品规则提交，再按列出的时间播放。不能为每枚箭再创建四行或每次重选四个目标。

| 箭序 | 1 | 2 | 3 | 4 |
| --- | ---: | ---: | ---: | ---: |
| 发射 ms | 450 | 510 | 570 | 630 |
| 终点 Y 偏移 px | −21 | −7 | +7 | +21 |
| 数字与命中候选 ms | 795 | 855 | 915 | 975 |
| 20 ms 步显示 ms | 800 | 860 | 920 | 980 |

### 飞龙冲击波 3121003

- 079 [击退分支](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L1112-L1140)先查本行伤害为正，再过两个目标谓词，取随机数模 100 与等级值比较，写入反应类型 4。目标 X 约为 `人物 X + 朝向 × 440 + (随机数 % 20 − 10)`。这是推向远端，不能让每只怪都再走 440。建议正伤、仍存活、可移动且非 Boss 时才推，按路线和碰撞夹紧，近端怪推得更远，禁止末端随机量将怪向后拖。两个谓词的原版字段含义仍需确认。
- **版本冲突。** 062 `7AAA54–7AAAFB` 同样有两道目标检查、反应 4 和终点扰动。`7AAAA0` 暂存读取值，`7AAAAF` 比较余数，`7AAAB2` 的 `jbe` 在小于等于时跳过。该版本字段是否与 079 的 `prop` 同义未证实。079 记录按小于时进入分支。首选 079 配合各级 `prop=100`，通过资格的目标必推。正伤、资格和位移分别验证，避免把 Boss 抗推变成整招免伤。
- 以 X=260、400 的两只怪为例，距发射点的时间为 345、555 ms，按 A=450 推算在 795、1005 ms 分别到达。`ball/delay=640` 是容器元数据，另有四帧各 100 ms。先按动作 A 发射，以 640 作为替代起点另测。没有证据把 640 加在 A 后或作为每帧时长。`hit/order=1` 保留给层级复验。

### 暴风箭雨 3121004

1. **按下。** 079 `prepare/action=shoot1`，`prepare/time=960`，图帧却是 14 × 70 = 980 ms。另有独立的 `keydown`、`keydownend` 和 `ball`。062 `7BB36F–7BB40A` 设置持续状态，`7BB4CB` 绕过普通动作长度的那次累加。准备时长、图层时长、首箭等待分别保留，不强制等到 960 或 980 才发射。
2. **持续。** 062 `7A3BC9–7A3C59` 对该 ID 比较当前时间与 `+2460` 的差，严格 **大于 100 ms** 才进入本轮。`7A3D36–7A3DE6` 有资源检查、近攻探测、远攻调用并写回时间。`7A17AE` 有时间戳初始化，按下时是否重置此字段仍未闭合。079 [连续远攻分支](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L513-L584)跳过普通重复动作的一部分，无法从这里推出首箭固定时刻。
3. **实际对照。** [OpenMS 持续控制器](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-controller.js#L200-L286)同时开准备和循环层，锁移动，每次出箭重查并消费，仅首次发布施放。松键停止两层、播放收尾并解锁。强制取消不播收尾。下表是 [experiments.json](../acceptance/evidence/archer/experiments.json) 的 `openms.holds`，控制器以外的消费结果和场景由探针注入。

| 输入 | 输出 |
| --- | --- |
| 20 ms 步，100 ms 松开 | 0 箭，仍请求收尾 |
| 20 ms 步，1000 ms 松开 | 120、240、360、480、600、720、840、960，共 8 箭，发布一次 |
| 30 ms 步，600 ms 后松开 | 120 ms 一箭，先处理第 600 ms 的模拟步再松键，共 5 箭 |
| 16 ms 步，480 ms 后松开 | 112、224、336、448。可见间隔取决于步长 |
| 第三次消费失败 | 120、240 两箭，第三次中断，移动解锁 |
| 第 320 ms 后进入梯绳或死亡 | 已发两箭，下一步取消，无收尾请求 |

4. **产品首选。** 20 ms 固定步，以按下后第 120 ms 为首箭，每 6 步发一次，独立于弓速。持续锁朝向和主动行走，不停重力与碰撞。首版可让两层同起，保留顺播对照。松键在本步出箭前处理，恰在 120 ms 送达的抬键应阻止这一箭。已发箭继续，280 ms 收尾只锁画面轨道。按住 1 秒和持续 60 秒分别预期 8、500 次，在后一例先处理 60000 ms 的出箭再松开。同版短按、首箭、贴身转挥弓和技能互斥需要录像核实。

## 四、特效与声音分轨

[画布表](../acceptance/evidence/archer/frames.csv)逐帧给出开始时间、原点、尺寸、非零透明度、层级、挂点和 RGBA 散列。表内 `startMs` 相对各自轨道。缺 delay 的单帧用事件或飞行寿命控制，不能把容器参数加进帧长。武器图层的姿势时长见 `cms079.json.actions`。

| 技能 | 施放 | 空间效果 | 每份受击效果 |
| --- | --- | --- | --- |
| 箭雨 | `effect` 12 × 65 = 780 | `special/0` 单帧，另读参数 | `hit/0` 3 × 120 = 360 |
| 箭扫射 | `effect` 首帧 1 × 1 占 300，再 5 × 100，共 800。保留首帧 | `ball` 单帧 68 × 12，原点 (34,6) | 3 × 120 = 360，四次可重叠 |
| 飞龙冲击波 | `effect` 14 × 80 = 1120，长于身体 | `ball` 4 × 100，首帧 204 × 81，原点 (66,39) | 4 × 100 = 400 |
| 暴风箭雨 | `prepare` 980，`keydown` 6 × 70 = 420，`keydownend` 4 × 70 = 280 | `ball` 10 × 30 = 300，首帧原点 (33,0) | 3 × 100 = 300 |

**声音的证据边界。** 以下数字依次是 WZ 标称时长、首个达到峰值能量 −30 dB 的 10 ms 窗起点和峰窗起点，单位 ms。以 FFmpeg 从内存解码为 24 kHz 单声道。编码前导和末尾填充可能使活动窗口超出标称值。完整散列和最后一个活动窗在 `skills.*.sound` 及 `bowSound`。

| 079 路径 | Use | Hit |
| --- | --- | --- |
| `Skill.img/3111004` | 1584 / 60 / 670 | 1079 / 60 / 80 |
| `Skill.img/3111006` | 1177 / 60 / 70 | 缺此分支 |
| `Skill.img/3121003` | 1392 / 60 / 400 | 724 / 60 / 210 |
| `Skill.img/3121004` | 788 / 50 / 210 | 547 / 60 / 120 |
| `Weapon.img/bow` | `Attack` 为 171 / 70 / 110 | `Attack2` 为 97 / 60 / 80，两者都是武器声 |

普通三招先在受理时请求一次 Use，正伤到期才按目标和有效行请求 Hit。箭扫射有受击图但缺专属 Hit，优先对照怪物 Damage 路径。依[原有远攻音轨研究](night-lord-projectiles-research.md#L98-L111)分别检验出手 Attack、首建弹体 Attack2 和怪物反馈，先保留独立开关供空挥差分。暴风箭雨只有 Use、Hit，OpenMS 会请求 `KeyDown`，原档未见同名叶子。建议先在首次受理时起一次 Use，实测后决定持续声和单箭声的叠加策略。切图、死亡、失焦时清掉持有的循环声句柄。上述触发点是制作建议，声音峰值不参与碰撞和扣血计时。

## 五、MSC 和两款游戏的接入设计

本节保留最初设计的依据。当前代码以文首「首版落地」为准，接入前的差分探针用于解释实现选择。

### 共享构建与 MSC

1. **建立独立预设。** 以[隐士的远攻装配](../../projects/shared/avatar-presets/chief-bandit.mjs#L109-L132)和[共享版本号](../../projects/shared/avatar-presets/skill-plan.mjs#L1-L12)的做法新增弓系定义，角色部件用已有基础装扮配一把 145 弓，验证站走、绳梯、跳跃、趴下和所有战斗姿势。双端共享技能 ID、四键、等级、动作时钟、图标、音源和资源修订。`prepare`、`special`、`keydown` 与 `hit/order` 按路径分别解析。将 079 原始数据、跨版派生参数及产品覆写分层保存。不要用技能位次推断弹种。
2. **选敌与在途队列。** 抽取 [ray](../../src/simulation/skills/ray.mjs) 和 [throwing](../../src/simulation/skills/throwing.mjs#L12-L110) 的单体、贯穿、父坐标、代次与散布逻辑。每次受理冻结选敌参数。单体按条带顺序取第一体，贯穿按框去重并锁各目标的到期点。箭雨独立排延时范围事件。允许持有者动作结束、下次施放和上一轮飞行同时存在。
3. **按武器设置发射和反馈间隔。** [隐士](../../src/simulation/skills/skill-timing.mjs)沿用 120 ms 和 `clawAttack`。直接复用旧参数，510 ms 时只看得到一枚箭。弓系按技能传入发射间隔、每行反馈间隔、武器声、动作、弹体数和伤害行数。箭扫射按 60 ms 间隔，在 510 ms 发出第二箭。当前 `planThrow` 若所选姿势落空还会试下一个近攻框，原版是否并集尚未证实，需专测只落入 `swingT3` 的目标。
4. **修复零时刻风险。** [模块差分](../acceptance/evidence/archer/experiments.json)的 `immediatePulseAtBoundary` 给出具体反例。在 X [30,31) 上瞄准点取整到 30，`dueMs=0`。把暴风单箭按零前摇直接交给 `enqueueThrow`，`row.ageMs < dueMs` 首次就为假，结果为 0 次命中。实际持续射击队列保留发射前一个定步的负年龄，让本步从负数跨过 0。[双向边界测试](../../tests/regression/archer-skills.test.mjs)在第 120 ms 两个朝向各只命中一次。满射程单箭飞 585 ms，120 ms 节奏最多五枚同时在途。加上上一招尾效、六目标冲击波和显示寿命另算表现容量。
5. **按住独立处理。** [普通连按规则](../../src/simulation/skills/cast-admission.mjs#L70-L85)会重新执行完整攻击。为暴风保留单独的持续状态，按键边沿、当前按住集合与定步时钟共同驱动，排除普通重按。每轮一个施放序号，每箭一个子序号与独立快照。攻击松开不删除已发事件，封印、失去支撑、攀爬和死亡先中止持续。暂停或失焦不积攒补发，切图、换职业、战斗重开清理老场景的锁定、队列与声画。恢复要求重新按下。HUD 使用同一份指令定义，保持固定图标，提示按住和禁用状态。

### 世界旅行

- 在[设置与选角](../../projects/world-travel/scripts/test-hub/settings-content.mjs)、[攻击计划](../../projects/world-travel/systems/adventure-map/presentation/combat/form-plan.mjs#L111-L194)和资源准备加入预设及四条轨道。[现有计划校验](../../projects/world-travel/systems/adventure-map/presentation/combat/form-plan.mjs#L150-L168)按 ID 认少数多段，且要求首节点早于身体结束。箭扫射明确四行，箭雨在 A 登记后续事件，避免为满足校验把身体拉长到 850。
- [现场输入](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L1095-L1158)、[合批推进](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L698-L718)及[动作准入](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L162-L213)共享按住状态。检查 `fieldLimit & 2`、游泳、支撑和封印。079 现有 WT 271 张范围图中 9 张有此位，22 张 `swim` 非零，名单在 `environments`。建议只为飞龙增加该限制，另三招仍按原有攻击权限判定。
- [攻击状态](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L90-L125)和[接收者](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L133-L188)继续执行[每行 0–200、0 为 MISS、普通怪第三次有效攻击死亡](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-policy.mjs#L4-L11)。同一目标四箭有正伤计一次，每个暴风子序号独立计次。按到达顺序重新验证生命，禁止过期箭补打重生怪。飞龙可沿用 `1321003` 的地面和自由移动推送，改用飞龙自己的终点，保留地形夹紧。每目标只发一次推送。
- 调整[反馈延时](../../projects/world-travel/systems/adventure-map/combat/player/attack-feedback.mjs#L90-L121)和[音频路由](../../projects/world-travel/systems/adventure-map/presentation/audio/combat-audio.mjs#L17-L42)，解除拳套 ID、三连锚点和 120 ms 的耦合。复核[每拍数字槽校验](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L163-L178)的 8 槽上限，六目标和旧箭重合时不可因显示不足改变击杀、随机数或经验。

### Boss 战

- [战斗输入](../../projects/boss-battle/systems/boss-map/runtime.mjs#L161-L248)在执行重按前处理松键与中断，给[共用技能队列](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L118-L147)传相同的场景、朝向与按住信息。在[旧弹结算](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L190-L221)中保留 `key + spawnedAt` 和多框部位的去重，处理新攻击前刷新存活部位。修正[受击轨道](../../projects/boss-battle/systems/boss-map/skill/skill-presentation.mjs#L21-L39)和[数字延时](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L354-L384)里的飞镖专属间隔。
- 将四个 ID 都登记到[双鱼王物理来源](../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs)，其它战场给直击和在途请求显式传物理来源。按照[现有判定](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L338-L351)，140 物免阻挡、141 魔免不阻挡，黑暗与无敌分开处理。保持[每行 2000–4000](../../projects/boss-battle/content/project.json#L22)和各部件 HP。满级倍率保留供核对，不再次乘入产品数值。物理原版公式、暴击、终极弓等关联被动未在本轮闭合。
- [接收者结算](../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs)区分突进和飞龙。探针给可动、Boss、固定三个目标各注入 1 点正伤，突进得到 `[180,0,0]`，飞龙得到 `[183,0,0]`，代次变化后旧锁为零命中。两招仍由[战场控制权](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L391-L418)执行，死亡不再推。
- [26 个模板](../acceptance/evidence/archer/mobs.csv)中 22 个直接带 `boss=1`。`move/fly` 列仅反映是否有对应资源子树。`speed=0` 也可能有走动帧，实际位移仍受战场可控性与地形约束。
- **扎昆召唤物有两个例外。** [祭台清单](../../projects/boss-battle/scripts/altar.mjs#L25-L30)将六种模板都标为召唤物。[战场接收者](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L318-L328)在缺少能力表时据此给出 `boss=false`。按同样结构注入六种模板，[探针](../acceptance/evidence/archer/experiments.json)的 `existingReceiver.flags` 显示帕兹 `6300004`、帕兹王 `6400004` 与 079 原档标记冲突。飞龙对两者额外否决击退，保留其他技能的控制政策。物理来源单测 `physicalAgainst` 对 140、141 分别返回不可伤、可伤。

| 战场 | 079 地图字段与当前代码 | 首轮验证 |
| --- | --- | --- |
| 飞船甲板 `200090010` | `fieldLimit=401530`，含掩码 2。[甲板白名单](../../projects/boss-battle/systems/boss-map/deck.mjs#L43-L47)对突进和飞龙都返回 401528 | 仅 BB 甲板为飞龙解除该位限制。蝙蝠魔能受伤但不位移。12 只同时在场测上限 6 |
| 扎昆 `280030000` | 74364。手臂和本体均有 Boss 标志，召唤物 `6130104 / 6230101 / 6300003 / 6400003` 未标 Boss | 多框同部位一次、不同手臂分别结算，测阶段切换在途失效。普通召唤物可作为推送候选，帕兹和帕兹王仍按 Boss |
| 闹钟 `220080001` | 8440。时间球、两阶段、水雷都带 Boss 标志 | 形态切换、消失、地雷爆炸后不让旧箭跨代，测试一秒持续射击及四箭交叠 |
| 双鱼王 `230040420` | 8312，`swim=0`。两侧鱼王与嗜血单眼怪均标 Boss | 按实际地图环境检查支撑，分别测 140、141、闭框、重新开放、左右切换和一路击杀。仅下一箭可重新取得目标 |

## 六、实施顺序和验收门槛

| 阶段 | 交付 | 必须通过 |
| --- | --- | --- |
| 1 | 共享弓系角色、四键、图标、武器和轨道 | 两端预设修订相同，左右、站走、跳、游泳、趴、梯绳姿势无缺层。校验近端 29/30/64/65 与远端 419/420/439/440 |
| 2 | 箭雨与箭扫射 | 背后及贴身、七取六、空挥、850 晚于 800、四枚四行不重算、全 MISS、首段击杀、同框重生。隐士仍以 120 ms 发镖 |
| 3 | 飞龙冲击波 | 矩形上下边界、近远不同到达时刻、受伤和抗推分别验证，甲板例外与 WT 受限地图独立。突进和收集类技能不受影响 |
| 4 | 暴风箭雨 | 100/120 ms 释放边界、1 秒与 60 秒、同帧按松、输入丢失、合批追帧、转向、贴身、死亡、切图、暂停、中途改按另一招、零距离和空射容量 |
| 5 | WT / BB 安装包 | 逐步回放结果相同，检查数字、声音和轨道并发。对照隐士、主教、突进、拳手和拾取。用同版录像逐帧标注起手、首次可见箭、出字、松键与收尾 |

**仍需同版实测。** 优先录普通弓速度 6 的空挥与有怪、离人物 30/65/260/400 px 的固定目标、单次短按与长按。对照箭雨末滴与落点随机、箭扫射实际使用的箭图和 60 ms 分离、飞龙按 450 或 640 出手、两个原版抗推条件、暴风首箭是否立即发出或等准备，以及各层声音。缺这些资料影响原版逐帧一致性，首版可先采用本文注明的候选。

## 复核

在当前工作树仓库根目录运行，`--source-root` 指向保有完整 WZ、解析器与两份参考仓库的本地副本。默认只读，不需安装 OpenMS 图形依赖。需要 Python、项目解析依赖、Git、FFmpeg 和支持 `node:module.registerHooks` 的 Node，本次使用 Python 3.12 和 Node 24。

```powershell
python -B -X utf8 docs/acceptance/evidence/archer/verify.py --source-root .
```

[脚本](../acceptance/evidence/archer/verify.py)校验参考提交和干净状态、解析器及原档散列，复算 [等级](../acceptance/evidence/archer/levels.csv)、[图帧](../acceptance/evidence/archer/frames.csv)、[技能与环境](../acceptance/evidence/archer/cms079.json)、[模板](../acceptance/evidence/archer/mobs.csv)、[062 定位](../acceptance/evidence/archer/gms062.csv)、[边界](../acceptance/evidence/archer/boundaries.csv)、[探针结果](../acceptance/evidence/archer/experiments.json)和[时间图](../acceptance/evidence/archer/timeline.svg)。显式 `--write` 仅更新脚本旁这八份材料。`candidate` 中的旧队列实验解释为何需要独立的发射间隔和零距离处理。`existingDeck` 与 `existingReceiver` 直接调用当前产品实现。

### 安装包验收

- WT 从本地 WZ 构建 271 张地图和 9 个职业，二次打包的字节一致。[浏览器用例](../../projects/world-travel/test/settings.browser.test.mjs)覆盖 72 个不同职业间的有序切换、按键与离线恢复。箭雨的 48 支落箭与暴风各发射物使用独立的显示标识，防止已回收的显示节点在下一轮失效。
- BB 从同一份 WT 构建结果取输入，正式包有 5 张地图、9 个职业、81 个技能预载场景。非音频内容 73.66 MiB，超过 72 MiB 临时预警值，安装预算检查通过。角色配置、初始化与闹钟共 205 项通过，另有 2 项浏览器用例通过。
- [双鱼王实战回归](../../projects/boss-battle/test/pair.test.mjs)检查 100 ms 松键、1 秒 8 箭、松键后余箭命中和单步与合批结果一致。[单侧用例](../../projects/boss-battle/test/pianus.test.mjs)在箭离弦后切换 140 和 141，检查四招按照命中时的免疫状态结算。单侧验证包用 `node projects/boss-battle/scripts/build.mjs --pianus` 单独生成。左右独立场景及双鱼王共 63 项通过。
