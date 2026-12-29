# 隐士考证 · 第一阶段　拳套、飞镖与远程攻击

适用于 World Travel（WT）和 Boss Battle（BB）。项目基线 `b0924f03de266857c95ba7cc395b769db537fee3`。本轮只读资料、编译临时测试角色和运行参考模块，未接入职业或改动游戏逻辑。

**建议的第一套测试配置**为龙之拳 `1472031`、月牙镖 `2070007`、8 级远程暗器 `4000001`，不叠加攻击加速。先在前方 65 px 内用拳套近攻框探测，有合格目标则执行一次普通近攻。否则，三连环光击破按逐渐加宽的窄条索敌，多重飞镖按固定高度的长方形索敌。满射程从人物原点计算到 400 px。站立、走动、正常跳跃上升和下落、水中游泳优先允许，攀爬时阻止。

| 动作 | 身体时长 | 首次出手 | 按 20 ms 步长首次越过出手点 | 依据 |
| --- | ---: | ---: | ---: | --- |
| 三连环光击破 `4121007` | 699 ms | 393 ms | 400 ms | 079 的三套挥臂动作同速。062 普通动作公式与 OpenMS 一致 |
| 多重飞镖 `4111005` | 734 ms | 629 ms | 640 ms | 079 的 `avenger` 引用挥臂姿势，有自己的负延时 |
| 贴身普通攻击 | 699 ms | 305 ms | 320 ms | `stabO1` 或 `stabO2` |
| 趴下普通攻击 | 612 ms | 262 ms | 280 ms | `proneStab`，空挥条件还需验证 |

时间从动作受理后的局部零点算起，出手之后还要计算飞行时间。以上是 **079 帧数据配合跨版本公式的预测**。没有同版实机录像证明屏幕首个可见帧恰好在表列时刻。

[079 原件及帧摘要](../acceptance/evidence/night-lord-ranged/cms079.json) · [全部拳套](../acceptance/evidence/night-lord-ranged/claws.csv) · [28 组攻速样例](../acceptance/evidence/night-lord-ranged/timing.csv) · [36 组左右边界](../acceptance/evidence/night-lord-ranged/boundaries.csv) · [OpenMS 分支实验](../acceptance/evidence/night-lord-ranged/experiments.json) · [复核步骤](#复核步骤)

## 证据范围与产品约定

依据[项目对齐规范](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)。079 优先，资源值与运行行为分开。062 为不同时期的客户端静态证据，OpenMS 用于执行对照和识别分歧。缺失项保留明确的验证办法。

- **本项目的操作约定**沿用肩键 RB/E 多重飞镖、LB/Q 三连环光击破。East/X 暂按隐身术理解，North/V 为影分身，二段跳沿用[独行客的陆地二次按键与水中上浮](chief-bandit-plan.md#二段跳)。这轮没有新增普攻键。
- **待决定的部分**包括测试装备是否作为正式外观、是否默认满远程暗器及是否模拟库存。下文按固定拳套、固定镖种、供应充足的条件比较手感，保留原本的耗镖证据。首版不引入真实补镖、金币或背包系统是建议。
- **CMS079** 用[清单](../../source-assets/cms079/manifest.json)核验 Base、Character、Item、String、Skill、Sound 六份归档，用[解析器清单](../../projects/world-travel/scripts/source-build/reviewed-pins.json#L91)逐文件核验 23 个文件。复查 [C-035、C-039](../../projects/world-travel/research/source-of-truth/claims.csv#L36-L40)、[EV-27](../../projects/world-travel/research/source-of-truth/evidence.csv#L28)、[G04](../../projects/world-travel/research/source-of-truth/gaps.csv#L5)。已验收的攻击变体选择机制支持按随机值取余选姿势，无法单独证明每个技能的选表、出手或命中规则。旧转储未在本工作区及本机主仓库的记录路径找到，沿用已归档的反编译和记录。
- **GMS062** 固定 [e7e4ca7](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be)，按 lifted 源码中的原指令地址查控制流，复核脚本断言 51 个地址。关键的近攻、远攻函数被[进度表](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv#L29714-L29725)标为 RAW-draft。未运行 062 客户端。下文裸地址为十六进制。
- **OpenMS** 固定 [07994de](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8)。在无图形环境中用上述 079 数据调用武器、技能准备、近攻回退、动作时钟及目标选择函数。以运行结果对照静态推断，未运行客户端整局或联网测试。

## 1. 拳套与飞镖

### 1.1 选一套能还原动作和节奏的装备

三个编号各管一件事。拳套 `147xxxx` 对应武器类型 **47**，选择动作的字段为 **attack=7**，投掷耗材为 **207xxxx**。079 的 `412.img/skill/4121007/weapon` 明确为 47。多重飞镖无同名 weapon 字段，仍经过 062 的职业与武器分派。

[归档内 192 个拳套节点](../acceptance/evidence/night-lord-ranged/claws.csv)均标有 `attack=7`、`afterImage=swordOL`、`sfx=tGlove`。速度 3、4、5、6 分别为 21、158、8、3 个，另有 2 个缺字段。此为本地归档清点，不能据此认定每件装备在当年均可获得。

| 拳套 | 等级要求 | 速度 | 物攻 | 用途 |
| --- | ---: | ---: | ---: | --- |
| 拳套 1472000 | 10 | 6 | 10 | 用作慢速对照，三连 450 ms 出手 |
| 龙之拳 1472031 | 80 | 4 | 38 | 首选。三组投掷各有 0、1、2 号武器帧，两组站立近攻和趴下近攻也有对应帧 |
| 枫叶拳 1472032 | 43 | 3 | 23 | 快速对照，三连 364 ms 出手 |
| 碧水落龙拳 1472052 | 110 | 4 | 50 | 同速对照，部分姿势没有独立武器层，不能擅自补画 |
| 永恒大悲赋 1472068 | 120 | 4 | 56 | 同速高等级对照，是否采用取决于外观选择 |

**例外**　[062 的 0073302A](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001cc.c#L4967-L5012)先特判 `0x16763F = 1472063`，进入道具号除以 1000 等于 2060 的弓箭分支。[OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/weapon-usage.js#L51-L60)的兼容检查和实测相同。079 中这件武器名为魔法手套，不用作飞镖样品。

**项目试编译**　用现有独行客的 2000 号身体及衣着作为测试载体，只换成龙之拳。通过现有角色提取、角色计划和渲染树构建，核对 `swingO1/2/3`、`stabO1/2`、`proneStab`、`avenger`、`darksight`、`alert` 九组未调速的身体时长。编译临时目录在验证后自动清理。这项检查不代表已选择隐士最终服装或验证了实机遮挡。

### 1.2 飞镖的画面、声音和消耗

`Item.wz/Consume/0207.img/<8位道具号>/bullet` 有 23 组投掷物，其中 9 组逐帧明确标有 delay。读取 bullet 的原点、尺寸、层级、延时和解码像素摘要，见 [stars](../acceptance/evidence/night-lord-ranged/cms079.json)。[OpenMS 的提取逻辑](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/combat-data.js#L164-L185)也直接读取 bullet。

| 道具 | 079 的飞行动画 | 选择理由 |
| --- | --- | --- |
| 月牙镖 2070007 | 19×19 原点 (9,9)，19×20 原点 (9,10)，两帧各 30 ms | 建议用于三连。70 级、物攻 27、每组 1000。无需猜测帧长 |
| 海星镖 2070000 | 19×19 和 16×17，两帧各 30 ms | 低等级对照 |
| 齿轮镖 2070006 | 两帧均为 27×27，原点 (13,13)，未标 delay | 可做第二套对照。[OpenMS 的通用缺省值](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/extraction-frames.js#L1-L10)为 120 ms，不能直接认定为 079 的镖帧长 |

月牙镖动画每 60 ms 循环。按 20 ms 步长应从累计经过时间取模，避免把每帧都上取整到 40 ms。飞镖旋转、连续投出和每段命中是独立计时。多重飞镖优先取 `Skill.wz/411.img/skill/4111005/ball/0`，72×72、原点 (36,36)，`rotatePeriod=400`。它有专用大镖，无须把三张普通镖图叠在一起。

**耗镖**　[062 的 007A22A3](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e8.c#L3254-L3296)依次检查等级数据的 +118h、+10Ch、缺省 1。后一个字段同时参与弹体生成。状态分支使需求翻倍，再核对[兼容类型、单堆数量及等级](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e8.c#L3468-L3559)。[OpenMS 取量](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-costs.js#L235-L250)和[选堆](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/weapon-usage.js#L73-L88)对应 `bulletConsume || bulletCount || 1`。079 多重飞镖写的是前者为 3，三连写的是后者为 3。无免耗效果时两招都需要 3 枚，开影分身需要 6 枚。实验中按背包槽号选足量的一堆，不跨堆拼凑。各槽剩 2、3、9 枚时，需求 1、3、6、10 分别选第 1、3、7 槽和无可用堆。充足库存可省去对玩家的消耗，但要提供有效的镖种，避免误入缺镖近攻。

**声音边界**　079 的 `Sound.wz/Weapon.img/tGlove` 有 Attack 217 ms、Attack2 926 ms。多重飞镖只见技能 Use 907 ms，三连有 Use 505 ms、Hit 756 ms。时长取 WZ 声音元数据。四类声音要按键与内容区分，长度相近不能证明同源。[OpenMS 普攻近身](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L334-L364)在起手请求武器声，[普通投掷](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L645-L682)在释放时请求武器声，技能另走自己的入口。先保留各资源，第二阶段再核对技能与武器声的优先关系及逐段播放。

## 2. 选姿势和出手时刻

### 2.1 三连的动作有两种参考答案

1. **079** 的 `4121007` 没有独立 action、ball。对照 [4001344 双飞斩及两项技能的中文记录](../../projects/world-travel/research/result/task057-string-data.csv#L22093-L22120)，双飞斩同样为拳套武器、无显式动作，有 2 枚弹体。[079 远攻分派记录](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L189-L208)把攻击类别和武器类型分开传入 `00773491`。[攻击表](../../projects/world-travel/research/result/map/MAP-ATTACK-SELECTION.md#L42-L55)第 7 类两行都列出三种姿势。[动作槽 24–26](../../projects/world-travel/research/result/map/MOTION-SLOT-NAMES.csv#L26-L28)复用 `swingO1/2/3`。旧表把 7 标成“近战”，不能据此将投掷改用近攻框。[另一份记录](../../projects/world-travel/research/result/atlas/ATTACK-TABLE-STRUCTURE.md#L42-L46)对转储时表是否已填充有不同描述，保留此缺口。
2. **062** 的[远攻选动作](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L589-L598)调 [0065400C](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00195.c#L316-L363)。有显式动作时先取技能动作，否则以攻击类别和状态取 16 字节表行，按余数选变体。[近身选择器](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00194.c#L6088-L6135)用另一张表。没有匹配的 062 原始表字节，无法只凭代码给三个槽命名。
3. **OpenMS** 的[普通攻击表](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/weapon-usage.js#L3-L21)也将第 7 类投掷映射到三种挥臂，近攻为两种刺击。但[技能动作回退](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-action-rules.js#L1-L21)固定给拳套 `swingO1`，已在三连测试中重现。

**取舍**　三连优先用三种挥臂，以同一次攻击的可复现变体值取余选一套，固定到收招。预先准备三个动作。每次施放只选一次，不为三枚镖逐一重启动作。此处是强推断，仍需同版三连的多次录像区分固定与随机。多重飞镖明确用 `avenger`，跟随 `swingO3` 的三个基础姿势但保留独立时长。

### 2.2 普通动作和引用动作分别计时

[079 记录](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L586-L605)显示按动作号索引步长 24 字节的表，再计算局部释放时间并与基准相加。具体公式由以下跨版本代码提供。

- [062 的 00406336](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00101.c#L3906-L3917)对引用动作累加负延时绝对值。[00406708–0040671D](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00101.c#L4197-L4246)在普通非往返分支以总时长扣除末帧时长。帧记录步长 32，末帧 delay 位于数组末尾往前 24 字节。循环、往返、坐骑等特殊动作不适用此简化。
- [00653336](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00194.c#L5134-L5153)合并速度修正，限制在 2 到 10。特殊减 2 的 ID 为 `4001334`，不是本次两招。[007AA07F–007AA0DD](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1184-L1227)用调速后的动作长度乘预备时间，再除以原总时长。[0079D0DA](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e7.c#L1582-L1606)的固定时长例外未命中两招。
- [OpenMS 动作时钟](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/weapon-usage.js#L284-L324)和[受理时的实际调用](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L578-L611)给出相同的两种算法。先逐帧取 `floor(abs(delay) × (speed+10) / 16)` 求和得 D，再取 `floor(D × 原预备长度 / 原总长)`。只调速一次。

| 龙之拳速度 4 | 079 原始延时 ms | 缩放后 ms | 释放推导 |
| --- | --- | --- | --- |
| 三连的三种挥臂 | 300、150、350 | 262、131、306 | ⌊699 × 450 / 800⌋ = 393 |
| 多重飞镖 | −720、60、60 | 630、52、52 | ⌊734 × 720 / 840⌋ = 629 |
| 站立近身 | 350、450 | 306、393 | ⌊699 × 350 / 800⌋ = 305 |
| 趴下近身 | 300、400 | 262、350 | ⌊612 × 300 / 700⌋ = 262 |

**差异可复验。** 现有 [MSC castTimeline](../../src/simulation/skills/cast-effects.mjs#L1-L10)只累计负延时，对 `avenger` 返回 629，对三套全正挥臂都返回 0。不能把全正的拳套基础动作直接交给它。普通姿势应显式采用扣末帧规则，避免改变其他职业的全正动作。收招、出手、特效时长分开保存，逐帧明细见[计时表](../acceptance/evidence/night-lord-ranged/timing.csv)。

## 3. 贴脸、射程与起点

### 3.1 先探近攻，再发射

[062 技能入口](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L1955-L1964)将 `4121007` 和包含 `4111005` 的分支送到 [007B9BA6](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L2167-L2171)。[007B9F22 里的普通拳套路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L2519-L2615)先确认拳套与可用弹药，在 007BA0CE 取一个可回写的地址，007BA0D6 调 `007A71F1`。近攻成功就结束这次分派，否则把该地址中的值作为第三参数传给 `007A93EA`。这两项技能均不在跳过探测的例外列表。

- [近攻入口](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4115-L4118)把输出距离初始化为 65。[007A7A90–007A7AA8](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4724-L4753)将左朝向的远边裁到至少 −65，同时保证至少 1 px 宽，向右镜像。再按人物坐标平移并[查找目标](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4878-L4906)。所以 65 是前向裁剪上限。所选动作的原框也会影响结果。
- [OpenMS 回退](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-controller.js#L133-L170)在[技能消耗检查之前](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L287-L298)调用[近攻探测](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L378-L425)。按所选近攻姿势的框判断，有目标就用普通近攻。趴下或可用镖量不足也能走普通近攻。普通近攻不发技能飞镖，不花技能 MP 或飞镖。该参考的[普通近攻命中](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L645-L665)在释放时重新放置完整武器框。062 的探测和后续处理不宜直接假定完全相同。
- 079 下列值来自 `Character.wz/Afterimage/swordOL.img/0`，按 [OpenMS 提取路径](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/combat-data.js#L53-L90)取 lt/rb。表内右向框写成半开区间，表示有面积交集才算重叠。角色坐标取 (0,0)，纵轴向下。

| 近身动作 | 079 左向原框 lt → rb | 向右的近攻探测框 |
| --- | --- | --- |
| stabO1 | (−84,−30) → (−20,−15) | X [20,65)，Y [−30,−15) |
| stabO2 | (−83,−30) → (−12,−16) | X [12,65)，Y [−30,−16) |
| proneStab | (−74,−11) → (−15,1) | 原框镜像 X [15,74)，Y [−11,1)。OpenMS 趴下直接走近攻 |

**避免用中心点距离代替近攻探测。** 在 X [14,18)、Y [−28,−21) 的小目标只触发第二种刺击。X [64,66) 横跨分界且 Y 合适，先近攻。目标从 65 才开始则进入远攻。人物脚边 X [1,10) 的小框也可能两边都够不到。实际判定要使用目标受击框，不能把它们笼统归为 65 px 内必定近攻。

### 3.2 两招共用起点，搜索形状不同

![满级远程暗器下的近攻探测和两招搜索范围](../acceptance/evidence/night-lord-ranged/geometry.svg)

[079 的远程暗器](../../projects/world-travel/research/result/task057-string-data.csv#L22093)每级增加 25 px，1–8 级为 25–200。对照 [062 拳套分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L678-L703)与 [OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/weapon-usage.js#L148-L181)，普通冒险家拳套的总射程为 `200 + 远程暗器.range`。0 级 200、4 级 300、8 级 400。此处不混用同名骑士团技能。079 [远攻记录](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L321-L372)也显示 X 由传入的近端距离和射程分别计算，Y 取脚点减 28。

设面向符号 s 向右为 +1，向左为 −1。按龙之拳正常站立投掷，起点为 (X + 65s, Y − 28)。空挥远端为 (X + 400s, Y − 28)，实际可见水平行程 **335 px**。不能再在发射点上加 400。低级被动只改变远端。

| 项目 | 三连环光击破 | 多重飞镖 |
| --- | --- | --- |
| 查找 | 从近到远每 20 px 一条，半高为条带起距除以 4 取整。限制 1 个目标 | 固定高度的前方矩形，最多 6 个目标 |
| 右向首段 | X [65,85)，Y [−44,−12) | X [65,400)，Y [−64,9)，即整数行 −64 至 +8 |
| 右向末段 | X [385,400)，Y [−124,68) | 与首段同高 |
| 后续 | 选定后再取实际瞄准点，同一目标三枚共用 | 先选目标，再算各目标反馈时间。沿途进入的怪物不临时补选，待同版核实 |

[062 007A9A71–007A9B0C](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L757-L799)构造 Y−28 的一像素基准带，多重飞镖专门在上下各扩展 36 px。[007A9C5F](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L886-L938)将它送到[矩形查询](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1048-L1060)。三连走常规 [005D5804](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L2568-L2663) 指定目标优先、普通回退和逐条查询。选中后再调用 [005C5BBC 取点与地形检查](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L943-L982)，不宜假设总打怪物中心。第七个目标如何优先、地形过滤和多部位去重留在第二阶段。

[OpenMS 默认远攻](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L433-L480)对两招都采用窄条，距离从 [65 起算](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L509-L518)。多重飞镖优先取 062 的技能特例。样例中 X [150,152)、Y [8,9) 的小目标符合 062 矩形候选，OpenMS 未选中。反向反例可以放到最远端、离攻击轴超过 36 px 的位置。

[边界表](../acceptance/evidence/night-lord-ranged/boundaries.csv)每组输入均左右镜像。openTriple0/1 表示固定变体种子 0/1，openMulti0 是 OpenMS 多重飞镖。数值为首条命中带的起距，动作名表示转近身，none 表示未命中。candidateMulti0 为相同探测下按 062 矩形推演的结果。existingMscRay 单独调用现有 50 px 法师射线，没有近攻探测，只用于差异比较。

## 4. 移动、空挥与发射位置

| 输入或状态 | 现有证据 | 两款游戏的建议 |
| --- | --- | --- |
| 站立、行走 | 062 的拳套分支没有静止要求 | 允许，按受理当拍的最终朝向执行 |
| 正常起跳上升、下落 | 079 与 062 均将弓弩的支撑检查和拳套分开。OpenMS 对两种竖直速度均能准备远攻 | 允许。投掷期间继续已有空中运动和碰撞，不重置二段跳资格 |
| 水下游泳 | 游泳检查后的拒绝还需要另一条件，实测 OpenMS 的 swim 状态可准备两招 | 允许投掷。保留已有上浮规则和攻击动作锁 |
| 梯、绳 | 攀爬句柄是最有力的拒绝条件解释，OpenMS 的 ladder 状态以及两个项目现有规则均拒绝 | 禁用两招，离绳后再判断 |
| 趴下 | 062 近攻能选趴刺。OpenMS 直接选 `proneStab` | 优先普通趴刺，单列验证无近处目标时是否仍趴刺 |
| 无目标 | OpenMS 正常受理，0 个目标，有飞行终点 | 允许空挥。只播实际起手和飞行，不凭空产生 Hit 或伤害 |

**水中与梯绳**　[079 远攻记录](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L134-L177)先针对 45/46 判断支撑，47 另查 `004B6ABE`，在 [0070DF65 游泳检查](../../projects/world-travel/research/result/atlas/WAVE6-WATERJUMP-VERDICT.md#L3-L13)为真时也要相应检查非零才拒绝。[既有抓绳研究](../../projects/world-travel/research/result/stage-readiness/forensics/T082-G41-ROPE-SEAT-STATE.md#L39-L46)识别了读取当前绳句柄的同一函数。反编译截面缺失部分实参，所以此处标为强推断。[062 的对应分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L435-L476)在 47 类检查 +11Ch 的对象。[另两处判定](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00185.c#L2443-L2495)对该对象的 +4 字段取相反条件。[OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L460-L474)明确拒绝 ladder。[输入锁](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/physics/simulation.js#L332-L350)会清方向输入但仍继续运动积分。

**出手与目标时点**　062 在动作开始前已经按位置和朝向查目标，随后使用本次局部坐标[创建带起止时间的弹体](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1377-L1423)。[OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L554-L596)在释放时再读取当前人物位置、选目标和[计算飞行参数](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L719-L767)。探针把人物从 X=0 移到 X=100，原目标 X [130,155) 没动，释放时它落入远端起点以内，OpenMS 返回 0 目标，发射点移到 X=165。此为手动更换原点的模块实验，未模拟完整跳跃。

建议优先按 062 在**受理时**记录近远分支、发射原点、朝向和目标身份。伤害时再检查原目标是否有效。对同版录像，重点观察高速跳投时镖从按键位置还是当前手部飞出，检查目标在前摇中移出或死亡的表现。证据不足时把选择时间和显示原点分开保留。OpenMS 空挥 335 px 的飞行时间为 502 ms，来自每像素 1.5 ms 的截断。062 的系数 `8ED708` 仍有[未解决的读取缺口](skill-062-decisions.md)，本次不定稿飞行速度。

## 5. 两款游戏的接入边界

1. **角色内容**　[共享预设](../../projects/shared/avatar-presets/chief-bandit.mjs)可复用角色编译和资源去重。为隐士额外保存拳套类型、动作类别、速度、原始有符号帧、投掷物图与单独的起手规则。保留飞镖每帧原点，静态大镖使用独立旋转时钟。
2. **共享选敌**　[MSC 射线](../../src/simulation/skills/ray.mjs)及[锁定弹道](../../src/simulation/skills/projectile.mjs)的默认起距是 50，需允许拳套传入经近攻探测的实际起距。索敌、瞄准、绘图起点和最大飞行时间都使用同一个值。保留法师默认参数。多重飞镖使用矩形预选，避免复用现有每步动态扫怪的结果。
3. **一次输入一次选择**　WT 的[动作受理](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L188-L202)、[目标锁定](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L60-L75)与 BB 的[技能入口](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L93-L120)应共用姿势、近攻探测和开始时点。一次按键选择普通刺击或远程技能其中一个。尤其不能先播放远攻特效，再检查贴脸。普通刺击如何计入 WT 命中次数须单独对齐产品规则。
4. **下一阶段的验证点**　对 1、6、7 怪分别改变站位与生成顺序，记录受理、首枚出手、目标快照、飞行终点、技能声、武器声、每段命中、伤害数字和收招。测贴脸转身、跳投前摇中移位、原位重生及水下敌人。多重飞镖与三连各测空挥和命中，影分身另做对照。

## 复核步骤

从仓库根目录运行。将 `--references` 指向含两个固定检出的目录，若已在当前检出根目录的 `.work/references` 可省略。读取器默认使用 WT 的 `.work/source-build/parser`，也可通过 `--parser` 指定相同的已审查文件。需要 Node 24、带 Pillow 的 Python 3.11 或更高版本及本地归档。Bun 只用于第二条独立的上游测试。

```powershell
python -B -X utf8 docs/acceptance/evidence/night-lord-ranged/verify.py --references .work/references
bun test --no-install ./.work/references/openms/client/test/weapon-usage.test.js
```

[verify.py](../acceptance/evidence/night-lord-ranged/verify.py) 默认比较五份已保存的证据，加 `--write` 才更新这五份文件。[probe.mjs](../acceptance/evidence/night-lord-ranged/probe.mjs) 直接调用固定模块，绘图类被替换为一旦构造就报错的占位类。控制角色、目标、库存和动作时间，禁用疾病和额外增益，分身库存实验除外。远攻路径分段调用受理、准备、计时与选敌，近攻路径实际调用普通攻击回退。实验不包含完整消耗提交、服务端伤害、网络时序、实际音频或渲染像素。上游 [weapon-usage.test.js](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/test/weapon-usage.test.js) 在本机单独运行，5 项通过，35 次断言。
