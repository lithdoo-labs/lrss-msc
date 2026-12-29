# 隐士考证 · 第二阶段　多重飞镖与三连环光击破

面向 World Travel（WT）和 Boss Battle（BB）。延续[第一阶段](night-lord-ranged-research.md)的基线 `b0924f03de266857c95ba7cc395b769db537fee3`。本轮只增加资料、对照实验和复核脚本，未修改游戏逻辑。下表以无分身、满级、有足量月牙镖、已经通过近身回退判定为前提。

| 要点 | RB / E　多重飞镖 `4111005` | LB / Q　三连环光击破 `4121007` |
| --- | --- | --- |
| 一次受理 | `avenger`，734 ms 收招，629 ms 出手 | 一次挥臂，699 ms 收招，393、513、633 ms 出手 |
| 飞行 | 一枚水平旋转大镖，飞到射程末端。沿途最多 6 个预选目标，每目标一段 | 一名预选目标，三枚同源，终点相对准星的 Y 偏移 −14、0、+14 px |
| 数字 | 每目标按水平距离定时。同距可以同拍 | 首行 T，后两行 T+120、T+240 ms。三个出生锚点相隔 30 px |
| 正伤害的建议 | 目标到期时出字、走通用受击反馈。无专属 Hit，优先考虑该怪物的 Damage | 每段到期时同时出字、启动一份完整 `hit/0`、请求一次技能 Hit。该段不叠加怪物 Damage |
| 起手与出手声 | 受理播一次 Use。武器声另见[声音分层](#4-声音分层) | 受理播一次 Use。每枚飞镖有独立的武器声候选 |

**最影响手感的是两处独立的 120 ms。** 发射从首枚出手计时，数字、命中特效和命中声从该目标的首段反馈计时。水平静止时两条时间线相差一次飞行时间。第 2、3 枚各加一次发射偏移即可。若从各自的到达时刻再延迟行号 × 120 ms，玩家会听到 240 ms 的间隔。

![两种投掷的受理、收招、出手和逐段反馈](../acceptance/evidence/night-lord-projectiles/timeline.svg)

图中毫秒数由 079 动作、062 流程和候选系数推算。人物脚点 (0,100)，向右，龙之拳 `1472031` 速度 4，月牙镖 `2070007`，远程暗器 8 级，未加速。第一阶段的[攻速表](../acceptance/evidence/night-lord-ranged/timing.csv)给出出手点。技能按键与测试装备沿用前一阶段的产品假设。没有同版录屏或分轨录音可直接证明这张图的全部时间与声部。

[079 原件核验与音量包络](../acceptance/evidence/night-lord-projectiles/cms079.json) · [图像帧表](../acceptance/evidence/night-lord-projectiles/frames.csv) · [062 指令索引](../acceptance/evidence/night-lord-projectiles/gms062.csv) · [左右向时间表](../acceptance/evidence/night-lord-projectiles/timeline.csv) · [OpenMS 实验](../acceptance/evidence/night-lord-projectiles/experiments.json) · [复核方法](#7-复核方法)

## 1. 证据与适用范围

按[项目对齐参考](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)区分资源、客户端流程和重实现。下文标注“建议”的部分是两个游戏可以先试的方案。

- **CMS079**　直接核验 [WZ 清单](../../source-assets/cms079/manifest.json)中的 Character、Item、Skill、String、Effect、Sound，按[解析器清单](../../projects/world-travel/scripts/source-build/reviewed-pins.json)核对 23 个文件。另查已归档的 [0095C5B2 远攻记录](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L321-L372)及[武器声记录](../../projects/world-travel/research/result/map/MAP-MOTION-REVERSE.md#L153-L155)。反编译摘录丢失部分实参、浮点运算及被调函数内部，不能由它独立断言具体弹速、全套技能特例或每段听感。
- **GMS062**　固定 [e7e4ca7](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be)，复核 187 条指令。关键[远攻](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv#L29725-L29726)、[怪物反馈](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv#L16246-L16258)含 RAW-draft。地址均为十六进制，按分支、传参和读写位置判断，没有执行旧客户端。062 的字符串表、浮点常量及虚表读数有缺口。
- **OpenMS**　固定 [07994de](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8)，以 079 的字段调用真实模块。13 组离线对照单独验证选敌、发射、逐帧位置、伤害请求、出字和声音请求。这里的“播放”至多证明到达音频入口，未启动声卡或测得玩家听到的时间。

### 079 的字段决定哪些事

| 原始路径 | 读取结果 | 使用边界 |
| --- | --- | --- |
| `Skill.wz/411.img/skill/4111005/level` | 等级 1、11、21 起目标上限为 4、5、6。全 30 级 `bulletConsume=3`，无 `bulletCount` 或 `attackCount`。满级 180%、MP 30 | 3 表示消耗。按默认弹数 1 和默认攻击数 1 计算 |
| `Skill.wz/412.img/skill/4121007/level` | 全 30 级 `bulletCount=3`，无 `mobCount` 或 `attackCount`。满级 150%、MP 20 | 对一个目标产生三行。每行独立保留数值和暴击标记 |
| `4111005/effect` 与 `ball` | 起手 14×60 = 840 ms。ball 只有 0 号图，72×72，原点 (36,36)，`rotatePeriod=400` | 大镖按经过时间每 400 ms 一圈。原图只有一帧，不能靠切帧表现旋转。方向与相位需实拍 |
| `4121007/effect` 与 `hit/0` | 起手帧长 360、150、120、150、120、100 ms，共 1000 ms。头帧 1×1，最大 alpha 为 17。命中只有 0 号序列 | 起手层第 360 ms 才出现第一张大图，510、630 ms 换帧，与后两枚出手很近。保留头帧，避免特效整体提前 |
| `Item.wz/Consume/0207.img/02070007/bullet` | 月牙镖两帧 19×19、19×20，原点 (9,9)、(9,10)，各 30 ms | 三连无技能 ball。每枚从自己的发射点开始按 60 ms 循环，保留每帧原点。无须附加大镖的 400 ms 自转 |

完整帧尺寸、透明度上限、原点、延时及解码摘要见[帧表](../acceptance/evidence/night-lord-projectiles/frames.csv)。三连的 `invisible` 字段不构成隐藏飞镖的证据。[OpenMS 的资源优先顺序](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-controller.js#L101-L125)也先看技能 ball，缺少时才调用道具弹体。062 的[资源选择](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L2442-L2489)先查等级再查技能，普通投掷记录可以[同时带道具号、技能资源及武器号](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00109.c#L5650-L5668)。大镖是否还合成一层小镖像素未能确认，首版优先保留专属图形，不另发一条小镖轨迹。

## 2. 弹道与时间

### 2.1 谁会被打中

沿用[第一阶段的近身探测与攻击带](night-lord-ranged-research.md)。以人物脚点 (X,Y)、朝向 d=±1、有效射程 R 表示。以下样例 R=400，发射点 S=(X+65d,Y−28)。先接受一次输入并固定本次朝向和目标身份。贴脸转普通刺击时整组远攻事件均不建立。

**多重飞镖**　062 [构造矩形](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L761-L799)后，用 `3EBA9D` [跳过单目标分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L886-L926)，直接调用 [005D528B](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1048-L1060)。右向攻击区为 [X+65,X+R) × [Y−64,Y+9)，左向镜像。对照 079 的[矩形与单体分支](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L371-L451)及[矩形查询出口](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L505-L512)，同版片段没有展开这里的技能分类器。采用 062 特例的依据最强。

- [062 查询](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L2062-L2196)按容器次序检查资格和交框，达到上限即停。未见距离排序，外层容器次序是否等于出生顺序未知。建议两个游戏都按稳定的候选次序取前六名，选中后按各自时间显示。相同目标的几块受击框只占一个名额。BB 中有独立血量的手臂和本体仍为不同目标。
- 反例用 X=365、165、315、115、265、215、90 的七只怪。按上述次序排除 90，倒序排除 365。[OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L483-L519)按射线条带距离排序，实测留下 90 至 315。**第七只怪的取舍与反馈的先后顺序要分开验证。** 途中才闯入的怪不追加，原目标死亡或原地重生不转移伤害。
- 一枚大镖沿 Y−28 飞到 X+Rd。取点和反馈在弹体创建循环之后才逐目标进行。既不在首怪处消失，也不为六只怪同时画六枚。没有目标仍飞完整程。此处没有走下述单体地形调用，未据此推广为所有墙体均可穿越。

**三连环光击破**　[062 的单体查询](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L913-L956)从前方 65 px 起按 [20 px 宽、半高为段起距除 4 取整](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L2568-L2663)查找，保留指定目标优先和普通回退。只选一次。选中后用原来 Y−28 起的一像素高基准带[求实际准星](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00171.c#L1651-L1717)。某轴不交时先调至只重叠 1 px，再取交集中心并向零截断。多重飞镖对各怪用自身的高矩形[另取命中点](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1536-L1554)。

单体的[地形检查和目标引用](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L957-L985)从 (X,Y−28) 向准星测线，失败会清除锁定。079 [对应片段](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L451-L476)也有测线与清锁。建议截断时只画到截点，空挥则飞到射程末端，保留三枚的发射偏移。地形过滤条件尚未完全还原，沿用项目[已有地形边界](../../src/simulation/skills/projectile.mjs#L23-L40)，不要直接把每条可站立平台都当成墙。

### 2.2 从出手到逐段反馈

079 先[确定基础弹数、第二组起点](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L615-L643)，再[算每枚终点](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L683-L724)，将同一间隔乘序号加到[起飞和结束](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L741-L754)与[另一条构造路径](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L814-L829)。后面[另建目标记录](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L858-L913)，最终把[行号、点位](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L1098-L1108)和[目标时间、伤害](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L1211-L1223)交给 `0069960D`。这里能看出计时结构。`00949552` 在摘录中只有调用，不能靠它直接读出 120。

062 的[弹数与出手时间](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1189-L1282)、[投掷循环](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1330-L1362)和[循环递增](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1465-L1482)补齐变量。[0079D11C](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e7.c#L1610-L1644)在道具号整除 10000 为 207 时返回 `78h`，即 120 ms。下面 i 是从 0 开始的弹序号，j 是目标序号，N 为基础弹数，A 为第一阶段出手点。两招普通状态都是每镖一行。

| 项目 | 候选算法 | 证据 |
| --- | --- | --- |
| 计划发射 | A + 120i | 使用飞镖道具号，和动作速度分别计算 |
| 终点 | 基准终点的 Y 加 `7 × (2i + 1 − N)` | N=1 偏移 0。N=3 时为 −14、0、+14，竖直向下为正。起点不分叉 |
| 视觉飞行时长 | `trunc(C × hypot(E.x−S.x, E.y−S.y))` | [062 先算两轴长度](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1163-L1179)，[在循环外乘常量](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1330-L1359)。E 是未加散开偏移的基准终点。三枚共用时长 |
| 目标 j 的首段反馈 Tⱼ | `A + trunc(C × abs(Hⱼ.x−S.x))` | [062 的普通分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1554-L1614)只取水平差。Hⱼ 为该怪的命中点。循环里的目标序号 ×30 ms 属于其他技能分支 |
| 第 i 行反馈 | `Tⱼ + 120i` | [逐行位置](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1916-L1937)、[逐行入队](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L2012-L2050)、[怪物队列 005CBF42](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L5343-L5369)。另有 60 ms 及特殊技能分支，两招均不命中这些例外 |

**C 暂取 1.5 ms/px。** 062 两处都用 `008ED708`，未读到原始数值。[既有常量交叉推断](mage-n1-n5-evidence.md#L113)与 [OpenMS 计算](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L743-L766)支持 1.5。时间表用原始受理时刻加上整条时间线，最后一次向上对齐 20 ms。模拟步长与原客户端刷新率无关。[062 弹体更新候选](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010b.c#L4215-L4237)还要求当前时刻严格晚于预定起点才首次建层，因此时间表中 tick 一栏只表示项目第一次达到期限的时刻。

**移动目标**　普通投掷通过 [00427B7D](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1377-L1423)存起止点、父引用，构造时[从两点同时扣除父坐标](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00109.c#L5625-L5725)。[0042EE26 候选更新函数](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010b.c#L4260-L4407)在设置父向量后提交局部起点及带结束时刻的终点。虚表对应仍属强推断。建议三连在原锁定目标的局部坐标系做直线插值，固定到期时间。例中 S.x=65、E.x=265，半程目标右移 40，随父整体平移为 205，只偏移终点为 185，固定世界终点为 165。OpenMS 测得 165。大镖走固定世界轨迹，目标点位的相对偏移单独保存。

### 2.3 可以用录像区分的样例

| 场景 | 以受理为 0 的候选时刻，单位 ms | 应观察的差异 |
| --- | --- | --- |
| 三连，水平 200 px | 发射 393 / 513 / 633，反馈 693 / 813 / 933，按 20 ms 步长为 700 / 820 / 940 | 目标 (265,72)。三枚的中点分别为 (165,65)、(165,72)、(165,79)，终点 Y 为 58、72、86 |
| 三连，斜上方 | 反馈仍为 693 / 813 / 933，画面终点 702 / 822 / 942 | 目标框 [255,275) × [2,22)，准星 (265,21)。视觉 309 ms，水平反馈 300 ms，首段对应项目第 700、720 ms 两拍。OpenMS 取框中心 (265,12)，313 ms 后一起结算 |
| 大镖，列表顺序 365、115、215 | 629 出手，704 / 854 / 1079 反馈，1131 飞完 | 显示顺序 115、215、365。三目标各一行。数字间距由位置决定 |
| 大镖，两目标 X=265，高度不同 | 都在 929 反馈 | 每名目标单独计算第 0 行，不能套用多目标固定错峰 |
| 两招空挥 | 大镖末端 1131，三连末端 895 / 1015 / 1135 | 允许出手，不生成目标数字、命中闪光或受击声。三连仍可显示散开的三枚 |

见[时间表](../acceptance/evidence/night-lord-projectiles/timeline.csv)，含 10 组场景各两个朝向，共 168 条预测事件。`listSlot0` 为选中列表下标，`ordinal0` 为本次发射或目标内行号。`feedback` 的坐标是命中特效点，`numberDy` 是数字相对头部的偏移。`durationMs` 表示该行对应的画面持续时间。`soundPolicy` 和 `weaponCandidate` 分开列出，便于试听时独立静音。

## 3. 命中特效、伤害数字与伤害结算

**三连每个正伤害点启动一份完整的闪光。** 079 `hit/0` 是同一段动画的三帧，尺寸和原点依次为 34×35 (17,17)、51×50 (25,25)、40×44 (20,22)，各 120 ms。第一段从 693 播到 1053，第二段 813 到 1173，第三段 933 到 1293。933 至 1053 有三份同时存在，分别在第 3、2、1 帧。不能用回旋斩的“按段轮换变体”解释这里的三个帧号。

- [062 取命中资源](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00192.c#L4889-L4896)时优先检查技能的[等级或通用序列](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L3189-L3238)。[目标的数值队列](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L5394-L5412)会保存相对目标的命中点。[另一条特效队列](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L5452-L5479)检查正伤害、非空路径和有效坐标，首行限制只针对其他技能。其时间取自同一行的到期值，且有[减去资源读取值](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L5509-L5551)的路径。三连 `hit/0` 容器只有图帧，未见独立提前量。先用 0 提前量，[按到期点播放](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L1158-L1273)，后续用逐帧录像校正。帧长 120 ms 不充当提前量。
- **大镖**　`4111005` 缺专属 hit，月牙镖也没有道具 hit。079 的 23 个镖种中只有 `02070020` 具有该分支。[062 的空路径回退](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00192.c#L5088-L5101)按[武器类型 47 进入 6C0h 组](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00192.c#L5185-L5244)，后续按[动作特例或两种常规后缀](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00192.c#L5265-L5294)选资源。079 `Character.wz/Afterimage/hit.img` 的 `mace1/2/F` 与 `sword1/2/F` 是候选。同组包含钝器、弓弩和拳套，优先试 mace 组。尚未取到字符串 6C0h 的原文或 avenger 在该表的后缀，不锁定变体。`mace1/2` 首帧明确 20 ms，末帧缺 delay，表内留空。保留怪物自身受击反应，不借用三连特效或另做爆炸。
- **数字独立定位**　[005CA219](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L2276-L2326)按头部位置向上 15 px，再向上偏移行号 ×30 px。特殊技能才改为 15 px。[OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/combat-presentation.js#L464-L481)相同，且[显示当拍重新读取头顶](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/combat-presentation.js#L528-L544)。三段出生点为头顶 −15、−45、−75。已出的数字不跟随移动，后出的数字重新定位。普通数字、暴击、MISS 分别核对 `Effect.wz/BasicEff.img` 的 NoRed0/1、NoCri0/1、NoRed0/Miss。数字锚点不随飞镖的 ±14 px 移动。
- **生命周期**　[OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/combat-presentation.js#L600-L613)每行独立上浮 30 px，前 400 ms 不透明，之后 600 ms 淡出，1000 ms 回收。按此模型静止目标第二行出现时，第一行已经上浮 3.6 px，实际相邻锚点距离为 26.4 px。不要为了保持截图中的 30 px 再拉大出生间隔。这组淡出值只经 OpenMS 对照。两游戏已有的字形和显示时钟应单独比对。

**扣血和反馈分开。** 079 与 062 这里证明的是客户端显示队列。062 [按攻击数、弹数、分身倍数算行数](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1483-L1509)，上限 15。三连和双飞斩进入[同一物理公式分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L1993-L1996)，[读取同项属性、插值再乘常量](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2185-L2238)，接[公共倍率段](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2423-L2424)。现有资料不足以把全部常量与角色属性准确映射。[OpenMS 明示采用现代伤害公式](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L70-L111)。建议保留 180%、每行 150% 的资料字段，沿用产品原有伤害来源，避免再乘一次或把三连总伤当一行。样例中的 101、206、315 是注入值。

## 4. 声音分层

建议分别记录施放、武器、技能命中、怪物受击与死亡的事件。**三连全中优先试三次技能 Hit，大镖优先试每个受击目标一次怪物 Damage。** 两招各有一次 Use。技能 Hit 与怪物 Damage 在同一段只选一个来源，武器声由发射事件驱动。下表按证据强弱区分可用规则与试听候选。

| 层 | 时间与次数 | 依据和未决项 |
| --- | --- | --- |
| `Sound.wz/Skill.img/<id>/Use` | 成功受理一次，空挥也有 | [062 技能分发成功](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L2167-L2171)转[公共出口](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L1596-L1598)，两技能走[默认选择值 1Eh](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L2223-L2315)。[OpenMS 发布](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L389-L396)调用 Use 一次，并启动施放层。未见按三枚重播 Use 的依据 |
| `Weapon.img/tGlove/Attack` | 候选为首枚出手一次 | 079 的[名称与两个调用点](../../projects/world-travel/research/result/map/MAP-MOTION-REVERSE.md#L155)明确区分 Attack 和 Attack2。062 [在循环前写入出手期限和武器](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1199-L1227)，[队列保留武器声音标记](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L1536-L1586)，[到期且标记存在时传 1Bh](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L4393-L4443) |
| `Weapon.img/tGlove/Attack2` | 候选为每枚弹体首次建层一次，大镖一次，三连三次 | [062 普通弹体记录](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00109.c#L5662-L5668)的 +24h 来自[武器 ID](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1377-L1422)。[建层条件](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010b.c#L4222-L4236)和[末端调用 1Ch](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010b.c#L5303-L5343)支持按弹体触发。两种选择值进入[同一武器声入口](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001f5.c#L604-L657)。按调用位置与 079 对应，编号不可直接跨版照搬 |
| `Skill.img/4121007/Hit` | 三段正伤害分别在 T、T+120、T+240 ms 起音 | 079 有此资源。[062 到期消费](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L1009-L1157)逐行调用 005C9D88。常规镖种走[技能音路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L2104-L2140)。只保留首段的几个特殊判断不含本技能。优先采用这个逐行行为 |
| `Mob.img/<模板>/Damage` | 大镖按各目标的 T 分别请求。同一目标同一行不重复 | 079 `4111005` 无 Hit。062 [检查另一个道具来源并显式排除 3EBA9D](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L1995-L2015)，之后检查[技能资源与缺失回退](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L2207-L2248)。路径有效调 `00433C19`，空路径调 `007D4267`，传怪物模板、选择值 0 和音量。其[回调同一播放入口](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001f5.c#L523-L546)支持怪物音解释。字符串缺失，故回退到 Damage 属于强推断 |
| `Mob.img/<模板>/Die` | 每个死亡实例一次 | 保留两游戏的死亡规则。[OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/audio/audiovisual-system.js#L498-L515)区分存活受击和死亡。大镖致死优先 Die，三连已确认的 Hit 依原行号排时，不能再从受击动作额外触发 Damage |

**武器声先单独对照。** [062 的选镖函数](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e8.c#L3544-L3611)先写普通弹药，再按条件查另一库存，第五参数命中才写另一个 ID。普通镖号驱动节奏，后一个 ID 还能影响音效路径。样品不带外观覆盖。079 归档中 `Sound.wz/Item.img` 未查到以 0207 为道具前缀的直接条目。079 的两处武器声调用没有完整的逐技能运行轨迹，062 还有人物状态、资源存在和首次建层条件。建议以表内两层为有声对照，分别关掉 Attack、Attack2 做空挥差分。OpenMS 的[普通投掷](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L645-L681)会请求[武器 Attack](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/audio/audiovisual-system.js#L493-L498)，本次技能探针没有经过该普攻入口，不能据此断言技能释放时静音。

**MISS 仍有分歧。** 062 的正伤害门槛明确限制特效，普通技能选声分支没有读到覆盖这两招的统一零伤害静音条件。即使看见 MISS 也不能由此推断游戏端一定消音。OpenMS 全 MISS 不请求技能 Hit，混合结果只在合计为正时请求一次。时间表先按两项目回旋斩已有的“保留行号、零伤害不闪不响”作为试听基线。`101 / MISS / 315` 仍在 693、813、933 出字，仅 693、933 请求 Hit。若实录有中间一声，只调整声音策略。空挥没有目标记录，应和三次 MISS 区分。

### 素材时长与真实起音

用本地 FFmpeg 把五个短音效解码到内存。以 24 kHz 单声道每 10 ms 的均方能量相对自身最响窗口计，第一列时间取自 WZ 头，后两列取自解码窗口，单位均为 ms。

| 资源 | WZ 标记时长 | 首次达到 −30 dB | 最响窗口起点 |
| --- | ---: | ---: | ---: |
| 多重飞镖 Use | 907 | 110 | 810 |
| 三连 Use | 505 | 70 | 170 |
| 三连 Hit | 756 | 50 | 60 |
| tGlove Attack | 217 | 80 | 150 |
| tGlove Attack2 | 926 | 90 | 110 |

[原始摘要和逐窗数据](../acceptance/evidence/night-lord-projectiles/cms079.json)保留解码前导与尾部填充，未做剪裁。例中 Attack2 标记 926 ms，最后达到阈值的窗口从 160 ms 开始。三连 Hit 的主峰靠前，连续三次相隔 120 ms 会有重叠的尾音。不能用标记时长计出手间隔，也不能由单个文件的波峰数认定命中次数。先把音频请求与对应事件同拍提交，允许同一音源重叠播放。解码器前导、设备延迟和原客户端并发抑制均未实测，不预先把 Hit 提前 50 ms。

## 5. OpenMS 对照与取舍

[实验脚本](../acceptance/evidence/night-lord-projectiles/probe.mjs)把发布与出手分开调用。下表除发布外均以**首枚释放为 0 ms**。固定每 1 ms 推进一次，时间精度只用于对齐模块边界。详细输出见[实验记录](../acceptance/evidence/night-lord-projectiles/experiments.json)。

| 输入 | OpenMS 实际输出 | 两游戏建议 |
| --- | --- | --- |
| 水平 200 px 三连 | 一份目标记录。道具镖延迟 0 / 120 / 240，到达 300 / 420 / 540。三行伤害调用都在 300，数字在 300 / 420 / 540。只有 300 请求一次技能 Hit 和一次 `hit/0` | 采用投掷和出字节奏，按 062 将闪光和技能 Hit 也排到各行。单次目标结算与三次反馈分开 |
| 中段 MISS、全 MISS | 混合时仍有三行，但只有一次 Hit。全 MISS 有三行，零次 Hit | 保留三行和空档。零伤害音效单独验证 |
| 移动、死亡、原位重生 | 150 ms 时怪物原点右移 40，350 ms 再移 20。镖仍到 X=265，三行数字出生 X=305 / 325 / 325。另两组在 150 ms 死亡或改变死亡代次，都没有伤害、数字或技能 Hit | 采用代次检查和数字重取锚点，弹道优先试 062 的父坐标模型。锁丢失后不转射另一目标 |
| 大镖三目标 | 3 份指向不同目标的记录和 3 次 ball 请求。生成时间均为 0，各在 75 / 225 / 450 到期。3 次目标回调，但无可播放的技能 Hit 或 hit 序列 | 采用 062 的一枚大镖和多个目标期限，不能逐目标复制大镖 |
| 空挥 | 大镖一份、三连三枚，均飞 502 ms。没有伤害或命中回调 | 沿用 |
| 分身开关对照 | 大镖一目标 2 行，三连 6 行。所测可见请求仍为 1 枚和 3 枚 | 不能据此决定分身弹数。079 与 062 的第二组起点后移 30 px，循环上限乘 2，Y 仍按基础弹数推移。三连追加组候选为 +28、+42、+56。留到第三阶段验证 |

关键路径为 [选敌](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L577-L596)、[逐目标建记录](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L643-L661)、[道具镖发射](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/combat-presentation.js#L242-L275)、[逐帧直线插值](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/combat-presentation.js#L318-L344)、[一次解析整个目标](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L787-L820)、[逐行数字](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/combat-presentation.js#L702-L722)和[单次命中回调](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L437-L443)。[资源层](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-resources.js#L242-L271)对缺失的声音或画面直接返回，探针分别统计回调和实际到达模拟播放入口的请求。[离线伤害](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L803-L813)与[在线预测受击音](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/online/local-hits.js#L299-L326)走不同路径，不把两边的结果叠加成原版播放次数。

## 6. WT、BB 以后如何共用

本节是后续实现建议。未写入预设、技能配置、运行时或打包产物。

1. **一次输入固定一次攻击。** 共用场景代次、施放序号、受理时刻、原点、朝向、动作和有效目标快照。目标身份带出生代次。三连共享一个准星，大镖保存多个目标及相对命中点。扩展 [MSC 选敌](../../src/simulation/skills/ray.mjs)时显式给拳套传 65，保留法师 50。三连在近处狭带边缘测试，避免直接用施放技能替代普通刺击。
2. **飞行表现与目标结果分别保留。** [当前共享弹道](../../src/simulation/skills/projectile.mjs)已有父坐标和代次检查，可沿用。大镖只画一个旋转层，独立消费已选中的目标期限。三连只生成一次该目标三行结果。不要对三枚各跑一次三段伤害，也不要让飞过的替补怪改变名单。施放层、飞行、命中层和字形分别到期，解除动作锁时不能清除它们。
3. **WT 按既有产品次数计。** [当前投掷状态](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L178-L208)在发射时清 cast 并保存单个 projectile。[结算与数字锚点](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L79-L136)按目标统计技能命中，三次有效技能命中致死。建议按同一次受理、同一目标至少一段有效只加 1 次。零伤不加。一次三连不触发三次击杀计数。出生代次在命中前失效则整份作废。
4. **BB 保留 HP 与部位。** [当前远程入口](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L151-L165)为 `lines:1`。建议三连为 3，大镖每目标 1。[部位矩形与伤害](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L267-L308)继续按物理免疫、失明和各目标 HP 判定。按目标首段到期一次扣除本次有效行之和，死亡只记一次。已提交的非零数字及已确认的 Hit 可以延续，后续反应不挂到尸体或新出生实例。
5. **反馈去重。** [公共节奏](../../src/simulation/skills/skill-timing.mjs)已有 120 ms 和 30 px。WT 默认行距 15，BB 默认 40，建议三连显式共用 30。使用场景代次、施放序号、目标代次、行号和事件类型区分反馈。武器声只用发射序号，免得大镖音量随目标数增加。检查 [WT 音频](../../projects/world-travel/systems/adventure-map/presentation/audio/combat-audio.mjs#L19-L42)、[BB 音频](../../projects/boss-battle/systems/boss-map/audio.mjs#L62-L85)及 [BB 命中层](../../projects/boss-battle/systems/boss-map/skill/skill-presentation.mjs#L18-L47)对回旋斩的特判。复用节奏，单独处理三连的完整 hit 序列与大镖的怪物声。
6. **容量和切图。** 速度 4 下三连 699 ms 收招，首轮最后一枚空镖 1135 ms 才结束。若第二轮 699 ms 开始，首枚在 1092 ms 发射，有 43 ms 的跨施放重叠。大镖 734 ms 收招，第一轮飞行可到 1131 ms。两游戏用同一组连按输入检查旧事件不被新序号覆盖。三连至少能同时显示三份命中动画，数字、音频和影分身需按各自寿命另算容量。切图清理上一场全部未到期事件。

**优先复验顺序**　先录两招空挥，确认 Use、拳套声、飞镖首次可见帧和旋向。再录水平近远两档和高低差较大的目标，用距离差估算 C，区分水平计时和斜线计时。最后录同一怪三连全中、混合 MISS、全 MISS、首击致死与大镖同距双怪、七怪逆序。画面逐帧对齐出手、打点、闪光首帧、数字、怪物动作与收招。音频以空挥为对照，对齐每次起音和尾音，避免把 Attack2 误认成 Hit。两游戏另测左右转身、跳投、水中、反复施放、扎昆多框部位、途中死亡、原位重生和换图中断。

## 7. 复核方法

在仓库根目录运行，`--references` 指向包含 `maplestory-v62-decomp` 和 `openms` 两个固定检出的上级目录。需要第一阶段的证据文件、本机 079 归档、审查过的解析器、Python 3.11 以上和 Pillow、Node 24、FFmpeg。可用 `--parser` 指向同一版本的解析器。

```powershell
python -B -X utf8 docs/acceptance/evidence/night-lord-projectiles/verify.py --references .work/references
```

[verify.py](../acceptance/evidence/night-lord-projectiles/verify.py)默认检查两份参考检出、[指令索引](../acceptance/evidence/night-lord-projectiles/gms062.csv)中的地址与原指令、079 分派摘录和四份生成结果。加 `--write` 才会更新旁边的 `cms079.json`、`frames.csv`、`timeline.csv` 和 `experiments.json`。`timeline.svg` 为时间表的标注图。指令索引中的操作数用十六进制，去掉了 `0x` 和部分宽度前缀。地址检查用于发现证据漂移，不能代替客户端执行。

[probe.mjs](../acceptance/evidence/night-lord-projectiles/probe.mjs)保留 OpenMS 的选敌、按行生成、投掷、插值、到期判定、技能音资源查找和数字排程。固定角色上下文和伤害，模拟扣血入口、图层申请、文字排版与音频输出。`shots` 每项为起点 XY、基准终点 XY、飞行时长和行数。`stars` 为发射延迟、时长、终点 XY。`calls` 为时间、目标 X、行号、数值。`numbers` 为时间、行号、数值、字形族、锚点 XY。`requests` 为目标回调，`audio` 为模拟声音启动，`visuals` 为资源请求。死亡和移动是直接改变测试对象的状态。`modelCases` 是列表顺序与部位去重的推演。没有启动两款游戏、执行服务端战斗或进行实机听感验收。
