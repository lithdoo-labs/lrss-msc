# 隐士考证 · 第三阶段　影分身

适用 World Travel（WT）和 Boss Battle（BB），基线 `b0924f03de266857c95ba7cc395b769db537fee3`。承接[拳套、飞镖和远攻基础](night-lord-ranged-research.md)与[多重飞镖、三连环光击破](night-lord-projectiles-research.md)。第 1～6 节保留原版资料与离线实验。两款游戏的开关行为和验收规则见第 7 节。

**分身和本体同时挥臂，追加飞镖接在本体最后一枚之后。** 按一次攻击生成两组投掷记录，共用一次动作、一批目标、一个技能编号。影子跟随人物当前姿势，追加弹体沿用攻击生成时的朝向和起点。转身、收招和下一次起手都可能发生在追加投掷之前。

| 满级、月牙镖、远程攻击成立 | RB / E　多重飞镖 `4111005` | LB / Q　三连环光击破 `4121007` |
| --- | --- | --- |
| 画面 | 两枚大镖飞到射程末端，终点相对轴线 0、+14 px | 六枚飞镖，终点相对准星 −14、0、+14、+28、+42、+56 px |
| 选敌与行数 | 共用最多 6 名预选目标，每目标 1+1 行，最多 12 行 | 共用一名预选目标，3+3 行，前半本体，后半分身 |
| 出手 | 629、749 ms，734 ms 收招 | 393、513、633、753、873、993 ms，699 ms 收招 |
| 分身伤害 | 各目标自己的第一行 ×50%，逐行取整 | 分别读取第 1、2、3 行 ×50%，写入第 4、5、6 行 |
| 全部正伤害时建议 | 每目标两个时点启动通用命中反馈，间隔 120 ms，优先试听怪物 Damage | 六次间隔 120 ms 的出字、完整 `hit/0` 和技能 Hit。每行只发一次命中声请求 |

图表按龙之拳 `1472031`、速度 4、无加速、月牙镖 `2070007`、远程暗器 8 级、攻击受理为 0 ms 推算。延续前两阶段的[出手时间](../acceptance/evidence/night-lord-ranged/timing.csv)和候选飞行系数。没有使用同版录像、分轨录音或原服务器实测。

![向右投掷时六枚飞镖的起点、终点、闪光候选及各自的出手和命中时间](../acceptance/evidence/night-lord-shadow/flight.svg)

[079 数值和动作](../acceptance/evidence/night-lord-shadow/cms079.json) · [125 帧索引](../acceptance/evidence/night-lord-shadow/poses.csv) · [062 指令索引](../acceptance/evidence/night-lord-shadow/gms062.csv) · [左右向事件表](../acceptance/evidence/night-lord-shadow/timeline.csv) · [逐行伤害用例](../acceptance/evidence/night-lord-shadow/damage.csv) · [OpenMS 对照结果](../acceptance/evidence/night-lord-shadow/experiments.json)

## 1. 三份资料各自能确认什么

- **CMS079**　按[项目对齐原则](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)优先使用同版资源。核对 [WZ 清单](../../source-assets/cms079/manifest.json)中的 Skill、Character、String、Sound 与[解析器固定版本](../../projects/world-travel/scripts/source-build/reviewed-pins.json)，复读 30 级、34 组姿势，结合[动作槽名](../../projects/world-travel/research/result/map/MOTION-SLOT-NAMES.csv)和 [0095C5B2 远攻归档](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L631-L643)。归档的栈变量缺少原名，部分实参和浮点运算缺失。
- **GMS062**　固定 [e7e4ca7](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be)，交叉检查 308 条指令。关键的[姿势读取](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv#L463)、[物理伤害](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv#L21508)、[影层更新](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv#L29285)是 RAW-draft。下文地址与内存偏移均为十六进制。按控制流、调用参数、同一字段的读写建立对应，缺失的字符串和常量保留疑点。
- **OpenMS**　固定 [07994de](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8)，在 Node 中调用实际的状态、表现、攻击、资源和数字模块，替换图形和声音输出。可复现某种实现选择，不能直接当作 079 行为。

## 2. 从施放到消失

### 2.1 状态与施法层

`Skill.wz/411.img/skill/4111002` 的 `action/0` 是 `alert`。`String.wz/Skill.img/4111002` 说明分身没有 HP、与角色做相同动作、会自动消失。满级持续 **180 秒**，MP 55、召回石 `4006001` 一颗。文本与 `level` 的 `x`、`y` 对应，等级成长并非线性。

| 等级 | 持续秒数 | MP | x 普攻 | y 技能 |
| --- | ---: | ---: | ---: | ---: |
| 1 | 60 | 200 | 20% | 21% |
| 10 | 60 | 155 | 49% | 24% |
| 11 | 120 | 150 | 52% | 25% |
| 20 | 120 | 105 | 70% | 34% |
| 21 | 180 | 100 | 71% | 35% |
| 30 | 180 | 55 | 80% | 50% |

| 079 资源 | 读数 | 建议 |
| --- | --- | --- |
| `Character.wz/00002000.img/alert` | 500、500、500 ms | 施放时使用本体实际的 alert 时间表。原始总长 1500 ms，具体动作锁需按非攻击施放路径核对 |
| `effect` | 16 帧，前 11 帧各 85，随后 95、130、100、120、120，共 1500 ms | 从受理同时起播，保留原点 |
| `effect0` | `z=-1`，11×85，共 935 ms | 优先试作为背后层与 effect 并行，先结束。两层头 11 帧同拍。079 播放调用尚未直接确定 |
| `special/<姿势>/<帧>` | 98 个帧索引，含 9 个 UOL，按尺寸与 RGBA 去重后 83 张 | 状态存续期使用。保留图像原有透明度、原点和翻转 |
| `Sound.wz/Skill.img/4111002` | 仅 Use，2596 ms | 影分身施放一次请求一次。没有分身专用 Hit，声音长度不控制出手、动作锁或持续时间 |

`special/stand1/0` 的像素中有 680 个不透明黑色像素，另有浅黄半透明边缘。再给整层套固定 50% 透明度会显著变淡。建议直接使用原姿势图，继承人物最终透明度和可见性。OpenMS 的 [Use 选择](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-resources.js#L282-L307)在两个序列都可用时只选 `effect`。离线实验得到同样结果。双层方案需要用头 935 ms 的背后光效做实拍对照。

### 2.2 人物与分身同时切帧

062 在[更新人物后调用 0078C304](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L407-L418)，读[当前动作和状态](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L459-L481)。[0043F90A](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010f.c#L5467-L5485)优先返回当前覆盖动作。[跟随人物翻转、按动作和技能 3EBA9A 取帧](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L673-L715)后走[姿势读取](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00103.c#L6417-L6474)与[常驻层装帧](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L735-L796)。`3EBA9A` 即 `4111002`。

关键在于同一个图层地址。人物内部对象从 `+78` 开始，分身层 `+CC8` 对应外层 `+D40`。它与[本体层相关联](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010f.c#L4235-L4260)，[三层都以参数 1 调用相同的切帧方法](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00110.c#L493-L589)。常驻层装帧在时间参数位传 0。OpenMS 也[保留人物帧的时长，只替换姿势部件](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-shadow-presentation.js#L103-L122)，再[同步 action、playback、actionTimeMs 和翻转](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-shadow-presentation.js#L124-L146)。建议每次渲染先确定本体当前帧，再按原姿势和帧号取分身图，分身不自走第二条动作时间线。

| 本体动作 | 查找分身姿势 | 时间与易错处 |
| --- | --- | --- |
| `avenger` | `swingO3` 的 0、1、2 | 本体动作原始 −720、60、60，保留符号供释放计算。速度 4 显示 630、52、52 ms。直接取 `swingO3` 时长会误用 262、131、306 |
| 三连的拳套动作 | 用本次实际动作和帧，样例 `swingO1` | 速度 4 为 262、131、306 ms。分身和本体各做一次挥臂，不在第 4 枚时重播 |
| `darksight` / `prone` | 前者指向 `alert/0`，后者的分身图引用 `../proneStab/0` | 前者保留 100 ms。两种引用分别在人物动作和分身图层解析 |
| `ladder2` / `rope2` | `ladder` / `rope` 的 0、1 | 停在梯绳上时保持本体当前帧 |
| `walk1` / `stand1` / `jump` / `fly` | 分别 4、3、1、2 帧 | 行走、站立、起跳、下落、水下、二段跳都跟随实际显示姿势，不另播分身投掷动作 |

[实验](../acceptance/evidence/night-lord-shadow/experiments.json)以 079 的 38 组人物动作生成姿势引用。移除 `avenger` 的引用信息会触发 OpenMS 缺帧错误。应在构建期检查所有映射，尤其是技能别名和普通攻击回退。已知的[人物提取逻辑](../../projects/shared/avatar-presets/extract_presets.py#L56-L76)保留了 `action/frame` 引用。

### 2.3 位置过渡与消散

062 [水平位移](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L532-L548)取 `(朝向位 ? 60 : 0) − 30`，另一分支[把 Y 设为 50](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L724-L734)。[提交位置时取层时间加 200](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L616-L648)。[079 动作表](../../projects/world-travel/research/result/map/MAP-MOTION-REGISTRATION.md#L85-L102)确认 `0x24/25/26` 分别是梯子、绳子、死亡。062 同分支还比较了 `0x68/69`，079 对应 [rapidfire、homing](../../projects/world-travel/research/result/map/MOTION-SLOT-NAMES.csv#L106-L107)，不能把这两个编号跨版认作 `ladder2/rope2`。攀爬变体依靠人物姿势引用与 OpenMS 补证。

**推荐常态偏移**为面右 (−30,0)、面左 (+30,0)、梯绳 (0,+50)。跟随人物的实时画面坐标，仅对偏移做 200 ms 线性过渡。曲线取自 [OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-shadow-presentation.js#L149-L169)，062 能支持时长和端点，未证明同一缓动曲线。翻转和动作进度即时跟随。举例说明偏移的变化。

| 操作 | 开始 | 100 ms | 200 ms |
| --- | --- | --- | --- |
| 首次面右出现 | (0,0) | (−15,0) | (−30,0) |
| 原地右转左 | (−30,0) | (0,0) | (+30,0) |
| 面左转攀爬 | (+30,0) | (+15,+25) | (0,+50) |

中途反转从当前偏移重算。OpenMS 实验中不可见时停止推进，原实例重现会沿用旧偏移，角色对象替换会隐藏旧层。[准备新角色](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-shadow-presentation.js#L54-L101)时层级取本体减 1。首次出现、到期重施和换角色应分别验收，避免上一个角色的偏移带到下一个角色。

**消失有独立证据。** 062 [状态为零或动作 26h](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L467-L477)时检查[旧层 alpha 的高字节并隐藏](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L861-L901)，已隐藏就退出。随后[取同技能动作 26h](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L1170-L1176)，[逐帧给出 C8h](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L1196-L1254)，[交给单独的播放对象](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L1310-L1354)。这与位置过渡的 200 ms 是两个调用点。

- 079 人物 `dead` 只有一帧，分身 `special/dead` 是唯一自带延时的姿势组，尺寸依次为 49×65、15×68、3×95。建议在最后可见位置独立播放 **200+120+120 = 440 ms** 后回收。状态收益立即结束。到期、死亡、驱散最多触发一次，刷新不触发。换图卸载直接释放旧画面。
- 062 每帧 200 ms 若配同样三帧会得到 600 ms，062 帧数和运行时播放速率未核实。OpenMS 的 `present` 直接隐藏，未见该收尾。优先试 079 的自有延时。另有[读取 190、193 类别的隐藏条件](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e3.c#L1367-L1390)，无法由此认定隐身术会取消分身。

## 3. 两组弹体怎样飞

### 3.1 只换一次起点，序号持续递增

079 [取状态标记](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L246-L257)后，[复制本体起点，平移第二个 X，倍数置 2](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L631-L643)。062 [读取与影层相同的状态字段并存到局部变量](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L500-L546)，再[以相同条件移动第二组起点](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1251-L1281)。两版都排除 `0x3EE1AB`，即 `4121003`，不影响本次两招。079 的局部变量 `−D1C` 与影分身的对应依靠两版同构分支和 062 的技能号交叉确认。

取脚点 (X,Y)，朝向 d 右为 +1、左为 −1，N 是未开分身的弹数。默认每枚一行，月牙镖间隔 120 ms。以下时间从同一次攻击受理开始算，坐标系的 Y 向下。

```text
N = 1（多重飞镖）或 3（三连）
i = 0 … 2N−1
本体起点 S = (X + 65d, Y − 28)
分身起点 S' = (X + 35d, Y − 28)
第 i 枚起点 = i < N 时取 S，其余取 S'
第 i 枚终点 = (目标基准 X, 目标基准 Y + 7 × (2i + 1 − N))
出手时刻 Lᵢ = 首次出手 + 120i
视觉时长 F = trunc(1.5 × 本体起点至未偏移基准终点的直线距离)
弹体结束 = Lᵢ + F
目标 j 的第 i 行反馈 = Lᵢ + trunc(1.5 × |该目标命中点 X − S.x|)
```

- 079 在[循环外计算距离](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L663-L698)，[循环内仍用基础 N 算纵向偏移](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L698-L724)，在[第一条构造路径](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L741-L755)和[第二条路径](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L794-L829)把同一个序号偏移加到起止时间。062 的[循环前计算与首个偏移](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1330-L1362)、[普通路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1377-L1422)、[另一条路径及每次加 14](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1440-L1482)一致。第二组不会重新以零开始，也不会以六枚为基数对称排成 ±35、±21、±7。
- [062 间隔函数](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e7.c#L1610-L1644)对 `207` 类返回 `78h`。反馈另由[按目标水平距离计算的时间](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1594-L1610)和[每行 120 ms](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L5343-L5369)决定。图中 1.5 ms/px 沿用第二阶段的 OpenMS 候选，062 `008ED708` 的浮点值未直接读到。出手与反馈都从各自首个时刻累计，不能在每枚到达后再加一次 `120i`。
- [079 行数](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L848-L857)与[062 行数](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1483-L1509)均按攻击数、弹数和倍率相乘，上限 15 **按目标**。命中点复用[行号整除每枚攻击数再计算偏移](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L1098-L1108)，[062 一致](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1919-L1937)。两招的每枚攻击数均为 1，故这里行号与全局弹序号相同。`bulletConsume=3` 不参与多重飞镖的弹道数量计算。

**转身反例**　面右攻击生成后，即使分身此时在人物正后方、正在换侧、已经消散，第二组仍取当次的 `X+35`，与本体起点相差 30 px。左向是 `X−65` 和 `X−35`，纵向分布不翻转。不要从当前分身精灵、手部图片或上一帧人物位置再算一次起点。对移动单体，延续[第二阶段的父向量候选](night-lord-projectiles-research.md)，保存发射和终点相对于同一目标的坐标，移动时保持两组之间的差值和到期时间。未锁定时走世界坐标。

### 3.2 六枚小镖

人物脚点 (0,100)，目标框 X 为 255 至 275、Y 为 62 至 82，准星 (265,72)。本体到准星水平距离 200 px，F 取 300 ms。下表给出六段全部通过的例子。按每个时刻向上对齐到 20 ms 列出候选可见首拍，实际运行时要保留原始毫秒值。

| 行 | 起点 | 终点 | 出手 ms | 反馈 ms | 反馈首拍 ms | 闪光 Y 候选 | 数字相对头顶 Y | 示例数值 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 本体 1 | (65,72) | (265,58) | 393 | 693 | 700 | 62 | −15 | 101 |
| 本体 2 | (65,72) | (265,72) | 513 | 813 | 820 | 72 | −45 | 206 |
| 本体 3 | (65,72) | (265,86) | 633 | 933 | 940 | 82 | −75 | 315 |
| 分身 1 | (35,72) | (265,100) | 753 | 1053 | 1060 | 82 | −105 | 50 |
| 分身 2 | (35,72) | (265,114) | 873 | 1173 | 1180 | 82 | −135 | 103 |
| 分身 3 | (35,72) | (265,128) | 993 | 1293 | 1300 | 82 | −165 | 157 |

追加三枚需在同一时长飞过更远距离。按水平分量，本体 200/300，分身 230/300 px/ms。若为第二组另算 230×1.5，会平白延后 45 ms。高处目标的准星改为 (265,21)，F 为 309 ms，第 4 枚视觉终点时刻变为 1062 ms，水平反馈仍为 1053 ms。两条时间线只在水平例中恰好重合。

### 3.3 两枚大镖

射程 400 时，本体从 (65,72) 飞向 (400,72)，分身从 (35,72) 飞向 (400,86)。两枚都飞 502 ms，分别在 1131、1251 ms 结束。每枚沿用 `4111005/ball/0` 的 72×72 图、中心原点和 400 ms 旋转周期。左向镜像两条轨迹。第二枚到达各怪的反馈时间仍按第一枚起点计算。

| 选中目标的 X | 本体反馈 ms | 分身反馈 ms | 数字出生点 |
| ---: | ---: | ---: | --- |
| 115 | 704 | 824 | 该怪头顶 −15、−45 |
| 215 | 854 | 974 | 同上 |
| 365 | 1079 | 1199 | 同上 |

同一批目标可以按 365、115、215 选入，再按各自时刻反馈。两枚都穿过全程。列表为 365、165、315、115、265、215、90 时，按第二阶段的稳定候选顺序只取前六，第二枚不会补打 90。空挥样例仍有两枚大镖或六枚小镖，零命中事件。贴身转普通刺击时，整组远攻事件都不成立。

**旋转方向的补充证据**　062 普通弹体更新[计算方向和角度分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010b.c#L4432-L4540)，[读取 AAEh 对应值并在两个分支传相反的符号](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010b.c#L5216-L5293)。符合按方向翻转旋转周期的做法，未见按本体和分身区分旋向。尚未拿到 AAEh 原文与转换常量，也无每种资源路径的动态轨迹。建议同朝向的两枚同旋向，各从实际出手时刻算自身相位。第一枚已经转过 120/400 圈，即 108° 时第二枚才出现。绝对顺逆时针、初相位和大镖是否走同一旋转入口需实拍。

## 4. 伤害和暴击如何配对

**建议按同一目标的前半组逐行复制。** 先获得本体每行的整数伤害和标记，后半组读取对应结果。技能的 150% 或 180% 已计入本体伤害，分身无需再次乘算。下表为人为输入，省略固定伤害、额外减免和血量上限。

| 输入 | 通过分身行自身判断后 | 依据与边界 |
| --- | --- | --- |
| 三连 `101、206、315` | `50、103、157`，合计 310，全组六行 932 | 逐行向零截断。若先把 622 除二会错误地得到 311 |
| 只有本体第 2 行暴击 | 成功复制时，第 5 行继承该标记 | 不再给分身额外抽一次暴击，也不把全部六行标为暴击 |
| 本体同上，分身第 2 行提前失败 | `50、0、157` | 失败位置保留，第 6 行仍配第 3 行 |
| `0、1、2` | 整数比例中间值为 `0、0、1`，若三行均进入普通末尾保底则为 `1、1、1` | 若分身首行自身也失败则为 `0、1、1`。不能由中间值单独判定 MISS |
| 两个大镖目标本体各 101、315 | 对应目标分别追加 50、157 | 各目标独立配对 |
| 普攻 101 | 80 | 用 x。两招远攻均用 y |

1. 062 [为物理伤害调用传状态、技能和两块相隔 3Ch 的数组](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1848-L1872)。[0066C1D7 入口取 3EBA9A 等级](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L196-L204)。到[复制分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2762-L2822)时判断状态非零、排除 `4121003`、当前行号大于等于总行数的一半。用 `i−总行数/2` 读 `+3C` 指向数组的整数，技能存在走等级记录 `+148`，普攻走 `+13C`，乘后以有符号整数除以 `64h` 即 100。字段含义由 079 文本与 [OpenMS 状态映射](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-state-rules.js#L81-L85)补证。
2. 另一块 `+40` 指向的数组在[增加伤害的路径写 1](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2741-L2751)，在[复制末尾照取原行标记](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2818-L2822)，[提交反馈时和伤害配对](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L2025-L2045)。这强烈支持复制暴击标记。079 [把状态交给伤害调用](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L1274-L1284)，未展开同版被调函数，不能认定每种特殊状态都完全相同。
3. 每行[先清零](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L463-L474)。[比较与提前跳转](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L701-L754)可在复制之前直接到下一行。复制以后仍有[修正和跳过分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2868-L2914)，[普通写回路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2927-L2947)先把低于 1 的值托到 1，再限上界。[远攻提交前](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1998-L2011)还能替换正值或否决。不能从 50% 推出分身一定命中、本体 MISS 一定复制 MISS、或所有零伤一律加 1。
4. 两款游戏应保留已有免疫、盲目、固定伤害、无效目标等判定。建议显式区分“本行失败”和“本行通过但取整为 0”。没有独立判定的场景先沿用产品有效性，禁止把免疫、已死或无效行抬到 1。对正常正伤害使用逐行整数比例。任何最终伤害的减免或倍率只按既有流程应用一次。

**弹药另计。** [062 取消耗量并条件翻倍](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e8.c#L3259-L3296)，[OpenMS 同样区分消耗量与弹数](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-costs.js#L242-L246)。不带 `4121006` 等例外时，两招各自 3→6。这里的 6 对大镖表示弹药消耗。分身不会再次扣一次攻击技能 MP，也不会每次追加飞镖都消耗召回石。资源字段应保留，是否启用实际扣费沿用项目产品约定。

## 5. 每段反馈如何对齐

079 [逐个处理目标内的行](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L1098-L1108)并[交给目标](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L1211-L1223)。062 [逐行入队](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L2012-L2050)，[目标时钟给行号乘 120](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L5343-L5369)，到期由[数值记录](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L1009-L1157)调用 `005C9D88`，[特效记录](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L1158-L1273)调用 `005CA3B4`。因此建议每行共用一个反馈时刻，表现层分别消费坐标、动画和声音。

### 5.1 飞镖终点、闪光位置、数字位置要分开

- **飞镖**按第 3 节的六个终点飞行。终点超出小怪的框仍然合理，命中资格在投掷前已选定。六枚不能各做一次移动碰撞检测。
- **闪光**在 062 [保存相对目标坐标](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L5394-L5412)，另走[正伤害和路径检查](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L5452-L5479)。到期时 [005CA3B4 取矩形和位置模式](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L2536-L2582)，矩形来自 [005C5B12](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00171.c#L1588-L1641)。若进入[默认的非空矩形分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L2606-L2636)，对目标当前坐标加保存的偏移，再分别约束到矩形左右、上下界，[提交位置](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L2662-L2671)。比较的是边界值本身。小怪例的原始 Y 为 58、72、86、100、114、128，限位后为 62、72、82、82、82、82。大框 Y 为 0 至 150 时可见六个不同位置。**末四次闪光可能在同一点依次出现。** 字符串 `A4E` 的原名未查明，079 三连 `hit/0` 容器没有附加元数据。这是默认路径的强候选，需要小怪和大体型目标各录一次验证。
- **数字**按[头顶锚点和行号](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L2276-L2326)向上偏移 `15 + 30i`。第 4 行沿用 i=3，不能覆盖第 1 行。OpenMS [各行延时](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/combat-presentation.js#L464-L481)、[显示时取锚点](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/combat-presentation.js#L528-L544)、[独立上浮与淡出](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/combat-presentation.js#L702-L722)可作对照。先按出生锚点相隔 30 px，每行 1000 ms 内上浮 30 px。静止时相邻两行在同一截图约相隔 26.4 px。三连首行在 693 ms 出现，最后一行到 2293 ms 才收完。

### 5.2 特效与声音按事件分配

| 事件 | 三连 | 多重飞镖 |
| --- | --- | --- |
| 成功施放攻击 | `4121007/Use` 1 次，起手 effect 1 份 | `4111005/Use` 1 次，起手 effect 1 份 |
| 首次出手 | 拳套 Attack 候选 1 次 | 同左 |
| 每枚投掷 | 拳套 Attack2 候选共 6 次 | 共 2 次，与目标数无关 |
| 每个正伤害反馈时刻 | 请求 `4121007/Hit` 和完整 `hit/0` 各一次，全中六次。该行关闭额外怪物 Damage | 无技能 Hit，月牙镖也无道具 hit。每个存活受击目标先试两次通用闪光和怪物 Damage |
| 目标死亡 | 一次 Die，保留已经确认的技能命中反馈 | 一次 Die，致死时优先 Die，避免给已死实例追播 Damage |
| 空挥或本行无效 | 空挥只保留起手和投掷。有效目标的 MISS 保留时隙和数字，先关该行命中闪光和命中声 | 同左 |

**动画重叠**　079 三连只有 `hit/0` 一种动画，每份 3×120=360 ms。[062 特效排时](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L5509-L5551)存在扣除资源提前量的路径，当前未发现该容器有独立提前量，先用 0。首份在 693、813、933 ms 分别进入三帧，第二份从 813 ms 开始播自己的首帧。第 4 份 1053 ms 开始，最后一份 1653 ms 结束。大镖沿用[第二阶段的通用拳套受击资源候选](night-lord-projectiles-research.md)，变体未定。

**命中声的可信度**　[062 出字后继续查声音](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L1948-L2004)，`3EBA9D` 明确排除大镖的一条道具声路径。[按技能拼接资源](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L2104-L2140)后，[有效路径与怪物回退分流](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L2207-L2248)。没有找到这两招在分身第 1 行重新播 Use 或只允许第 1 行出声的限制。全中优先试三连六次技能 Hit、大镖每目标两次怪物 Damage。技能 Hit 和怪物 Damage 每行互斥。声音路径没有与闪光完全相同的正值检查，MISS 是否也会有声还要听录音。

[079 声音读数](../acceptance/evidence/night-lord-projectiles/cms079.json)中三连 Hit 标称 756 ms，Attack2 为 926 ms。六个相隔 120 ms 的 Hit 可以同时留有尾音。音频池应允许同样本重叠，不以技能 ID 全局去重，也不反复停止上一声。建议分别录空挥、全中和混合 MISS，分层试听 Attack、Attack2、Hit、Damage。具体武器声门限和回退分支见[第二阶段声音考证](night-lord-projectiles-research.md#4-声音分层)。这里只能确认调用路径，听感、硬件延时和原版并发限制尚未实测。

## 6. OpenMS 的反例

[实测明细](../acceptance/evidence/night-lord-shadow/experiments.json)中，攻击以发射为时间 0，施放发布单独标作 `publish`。以下是同一套 079 技能字段在固定版本 OpenMS 的观测。伤害输入由探针注入，以便分辨复制和重新计算。

| 实验 | 观测与采用范围 |
| --- | --- |
| 状态重施、过期、死亡 | [初始化和同族替换](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-state-controller.js#L241-L279)在动作前完成。剩 45000 ms 重施变成单份 180000 ms。剩 1 ms 可见，[耗尽时移除](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L498-L516)，[死亡清除](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L574-L580)。配置隐身和分身后有两份状态，解除隐身后分身仍在。未走完整的施放准入 |
| 三连伤害生成 | [每次生成取当前临时状态](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L618-L628)，[每个基础行再调一次伤害生成器](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L643-L705)，第二次倍率 0.5。依次输入 101、80、206、12、315、8，得到 `101、206、315、40、6、4`，暴击落在第 2、6 行。062 复制模型得到 `101、206、315、50、103、157`，暴击在第 2、5 行。第一组若每次喂同一个数，差异就会被掩盖 |
| 普攻 | [basicHit](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L1305-L1323)直接截断 80%。原值 0 不触发，1、2、101、206、315 得到 0、1、80、164、252。此处没有 062 普通写回路径的最小 1 |
| 三连可见镖、反馈 | [道具镖](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/combat-presentation.js#L242-L275)按基础弹数只画 3 枚，伤害入口在 300 ms 收到 6 行，数字在 300、420、540、660、780、900 ms 出现。[一次目标结算](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L787-L820)导致[技能 Hit 请求](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L436-L443)和 `hit/0` 各 1 次。生成后 1 ms 关闭测试状态，已有记录不变 |
| 大镖 | [技能弹体路径](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-controller.js#L101-L125)按目标记录生成。单目标 1 枚、2 行，六目标 6 枚、12 行。两游戏应依 079/062 在目标循环外生成 2 枚 |
| 空挥 | 实测三连无目标仍画 3 枚、无数字、无 Hit。按 079 影分身循环预计画 6 枚，保留无反馈规则 |

因此优先借用 OpenMS 的姿势索引、显示时钟、偏移过渡和状态生命周期。伤害复制、分身弹数、逐行反馈按前述 079/062 证据处理。

## 7. 两个游戏的接入与验收

两款游戏均使用手柄 North 或键盘 V 开关影分身。首次按下开启，再次按下解除，松开保留当前状态，长按不连发。上文的 180 秒是原版资料，两个产品不使用这个倒计时。状态栏只显示技能图标和「影」。East / X 继续用隐身术，二段跳保留独行客的非水下准入和水下上浮。复用现有战斗经济，不在本阶段新增召回石、飞镖库存或 MP 系统。原版消耗字段与简化选择分开保存。

1. **状态独立。** [共用技能命令](../../src/simulation/skills/player-skill-set.mjs#L53-L90)使用独立的开关状态。V 的实际语义由职业配置决定。检查 [WT 输入](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L1107-L1125)、[WT 准入](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L161-L189)和 [BB 状态分支](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L59-L96)。分身不占召唤位、没有 HP、碰撞、移动、寻敌或独立输入，不能复用敛财术的取消和引爆逻辑。
2. **生效与冻结。** 开启动作仍持续 1,500 ms。解除时立即停止复制新攻击，保留 440 ms 消散动作。每次攻击在生成攻击记录、完成普通近身回退判定时，冻结当时是否有效、技能等级、x/y、朝向、本体基准、目标身份、各自首段时刻和原始行号。此后主动解除、怪物驱散或重新开启均不改变这次攻击。若项目将受理和攻击生成拆开，需记录两个时间戳。062 支持同一次远攻内只读一次状态，尚不能据此给出本地输入到生成之间的唯一时刻。
3. **独立保存投掷记录。** 三连在收招后 54 ms、大镖在收招后 15 ms 才发出第一枚分身镖。[WT 现有单弹体状态](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L178-L244)和 [BB 释放记录](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L127-L165)需能容纳多次施放同时存续。暂停冻结模拟时间、动作、偏移与队列。继承项目的地图和死亡中断规则，场景失效时丢弃旧队列，切职业或死亡清理旧分身。
4. **一次攻击对各目标独立结算。** 采用第二阶段建议，在该目标首行到期时校验存活和实例代次，一次提交全部有效行，余下各行只驱动表现。[WT](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L79-L136)同一目标有正伤害只加一次技能命中计数，维持三次击杀。[BB](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L267-L308)按目标和独立部位处理免疫、失明、HP 与死亡。六段样例无减免且 HP 足够时共 932，不能再按后续数字扣血。多受击框按实例去重，扎昆不同手臂仍独立。
5. **按行反馈。** 复用[公共时序](../../src/simulation/skills/skill-timing.mjs)的 120 ms 和 30 px。核对 [WT 音频](../../projects/world-travel/systems/adventure-map/presentation/audio/combat-audio.mjs#L19-L42)、[BB 音频](../../projects/boss-battle/systems/boss-map/audio.mjs#L62-L85)与 [BB 特效](../../projects/boss-battle/systems/boss-map/skill/skill-presentation.mjs#L18-L47)。同场景、同次施放、同目标代次、同行号、同一种反馈只播一次。武器声按弹序号去重。允许同一位置的多份闪光同时存续，避免重置或吞掉前一份。
6. **隐身与地图。** OpenMS 在[攻击流程中取消隐身](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L607-L615)，两游戏现有规则会拦截隐身期间的一般攻击。隐身与分身允许共存，解除隐身时恢复分身正常透明度。攀爬或施法锁定期间遵循原有按键限制。换图时只继承已开启的分身，按新地图的角色位置重新计算偏移。

### 首轮应比对的场景

| 场景 | 应观察的分歧 |
| --- | --- |
| 分身开关对照，原地、走跳、水下、梯绳、200 ms 内折返 | 本体动作帧与分身姿势对应，翻转不延迟。身后偏移平滑变化。两招的本体段位置和出手时间与关闭分身时相同 |
| 超过 180 秒后投镖，解除，消散中重新开启 | 持续开启时三连仍发六镖。解除时旧六枚继续，新三枚不追补。再次开启只显示一层分身 |
| 同拍转身、收招立即反向连发，角色移动而目标静止 | 旧组起点和朝向保留。速度 4 每 699 ms 连续三次，理想时间下最多 4 份 360 ms 闪光、9 行 1000 ms 数字并存。是该场景的测试值，不能用作全局容量 |
| 空挥、单怪、高低差、小怪与大体型、目标中途移动或重生 | 比对第 4 至 6 枚是否继续下移，闪光是否贴框，数字是否各自跟随新锚点。重生不继承旧伤害 |
| 同距双怪、六怪、七怪顺逆序、扎昆多部位 | 大镖始终两枚。六个有效目标最多十二行，两次投掷声候选。第七名不会在第二组重新入选 |
| 三连全中、混合暴击、0/1/2、免疫、首击致死 | 核对行号、取整与 MISS，听六次 Hit 是否与六次闪光首帧和出字同拍。核对重复受击声、死亡声与攻击次数 |

最值得补的原版材料是同一角色、同一套拳套飞镖在分身开关前后的逐帧录像与原声。先把空挥声和命中声分开，再用大小两种目标区分终点和闪光。另取一次到期消散、一次翻转中出手和一组混合 MISS，能分别检验 440/600 ms、固定起点与受击资格。

### 开关回归记录

2026 年 12 月 31 日，两款游戏在本地浏览器离线启动后，于自由市场按 V 开启影分身。世界旅行持续观测 184.56 秒，Boss 战持续观测 184.57 秒。两边在站立和多重飞镖出手期间均只显示一层分身，图标无倒计时。超过原版时限后按 E 仍有两枚大镖，按手柄 North 解除并等待消散，再按 E 只有一枚。另用[共用浏览器用例](../../projects/shared/avatar-presets/night-lord-browser.mjs)验证手柄开启、键盘解除、长按防重复、隐身和二段跳。USB 性能采样使用的是这次修改之前的安装包。

## 8. 复核方法

在仓库根目录运行。`--references` 指向包含 `maplestory-v62-decomp` 和 `openms` 的父目录，要求两个参考检出固定且干净。需要本机的 079 归档、已审查的解析器、前两阶段证据、带 Pillow 的 Python 3.11 或以上和 Node 24。默认解析器目录为 `projects/world-travel/.work/source-build/parser`，可用 `--parser` 指向同一套文件。

```powershell
python -B -X utf8 docs/acceptance/evidence/night-lord-shadow/verify.py --references .work/references
```

[verify.py](../acceptance/evidence/night-lord-shadow/verify.py)默认只读，检查 062 的 [308 条指令](../acceptance/evidence/night-lord-shadow/gms062.csv)、079 动作槽与远攻归档、WZ 帧和前两阶段的版本基线，重算并比较旁边六份输出。加 `--write` 时才重新生成这六份文件。062 索引以十六进制记录，操作数字符串略去 `0x` 与部分宽度前缀。指令匹配只用于发现版本变化。

- [cms079.json](../acceptance/evidence/night-lord-shadow/cms079.json) 含等级、人物姿势映射、音效摘要和版本记录。[poses.csv](../acceptance/evidence/night-lord-shadow/poses.csv) 含 27 个施放帧、98 个分身姿势索引的尺寸、原点、延时、引用和 RGBA 摘要。
- [timeline.csv](../acceptance/evidence/night-lord-shadow/timeline.csv) 含 11 组样例、左右两个方向的 304 条推算事件。[flight.svg](../acceptance/evidence/night-lord-shadow/flight.svg) 从同一组数据绘制。`ordinal0` 为弹体或目标内行的零基序号，`listSlot0` 为预选目标下标。`feedback` 行的 `x/y` 表示未限位的打点，`flashYIfDefault` 只描述默认模式的闪光。`durationMs` 在发射行表示飞行时长，在反馈行表示已知特效时长。
- [damage.csv](../acceptance/evidence/night-lord-shadow/damage.csv) 的 `shadowPass` 是输入条件，`ifCopied` 是只做比例运算的结果，`outputIfGateGiven` 按给定条件演示提前失败和成功路径。未运行原版伤害代码。
- [probe.mjs](../acceptance/evidence/night-lord-shadow/probe.mjs) 与 [experiments.json](../acceptance/evidence/night-lord-shadow/experiments.json) 保留 OpenMS 的状态变更、姿势映射、选敌、分组、飞行、数字排程和音效请求。`draws` 为基础行号、倍率、输入、暴击，`calls` 为时间、目标 X、行号、待结算值、暴击，`numbers` 为时间、行号、数值、字形族、锚点 XY。`state.steps` 分别提供显示步长和人物进度，仅显式调用计时器时扣减增益。`modelOverlap` 是三次连续施放的独立数学样例。测试使用替代图层、声音出口和预设伤害输入，未运行 WT、BB 或旧客户端。
