# 蓄力技能考证与还原方案

世界旅行、Boss 战当前各有 14 个可选职业。两包的技能表去重后都是 79 个 ID，逐一匹配到 CMS079。**现有按住后松键出手的有三招**。穿透箭要看聚光和射击，投弹要看蓄力条和弹道，磁石要看蓄力条和释放反馈。三招都需要跟着角色走的进度显示，只有穿透箭有完整的蓄力光效。

本文把原版素材、旧版客户端的控制逻辑和本项目实测分开。第一节的截图、采样表和旧代码描述保留作修改前基线。后续考证以本节结论为准。没有同版原客户端的逐帧录像，站姿持续时间、声音起点和精确屏幕坐标仍有跨版本推断。

## 还原结果与移动规则

| 技能 | 按住期间能否主动横移 | 显示 |
| --- | --- | --- |
| 箭神 X 穿透箭 | 可以走动、转向 | 红条 2 秒。准备图播 1.2 秒，随后每 480 ms 循环 |
| 船长 V 投弹攻击 | 普通和武装均可走动、转向 | 红条 1 秒。技能的 1 × 1 占位帧按原数据保留，不补画光圈 |
| 圣骑士 X 磁石 | 可以走动、转向 | 蓝条 1 秒。释放时才有磁石主效果和结果提示 |
| 神射手 X 暴风箭雨 | 持续射击时锁定方向输入 | 无蓄力条。960 ms 后进入持续特效，出箭节拍独立 |
| 火毒 Q 末日烈焰 | 固定施法前摇 | 无蓄力条。按下后自行出手 |

**移动依据。** [方向输入处理](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_008044eb.c#L24-L92)先检查[操作锁](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007b3bb4.c#L7-L22)，被锁时将两个移动轴清零并立即返回。[九个例外](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007b3c0f.c#L7-L43)包括三职业磁石、三系创世之破、穿透箭、拳手贯骨击、投弹攻击。与[按住技能清单](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_004c6676.c#L7-L45)相减，剩下的暴风箭雨和金属风暴属于定点连射。能横移不代表能无条件跳射、挂绳、离地续蓄或免疫击退。GMS062 没有奇袭者、夜行者、风灵使者这三条骑士团记录。[2008 年夜行者技能记录的 Poison Sling 段](https://ayumilovemaple.wordpress.com/2008/10/31/maplestoryknights-of-cygnus-icarut-thief-of-darkness-night-walker/)明确提到毒炸弹蓄力时能自由移动。奇袭者贯骨击可移动、风灵使者暴风箭雨定点仍按同族技能推测。未给未配置的技能增加按键。

**梯子与绳子。** [2008 年国服船长攻略](https://mxd.17173.com/content/2008-11-17/1226903571.shtml)和[台服枪手实测](https://www.ptt.cc/bbs/MapleStory/M.1214190188.A.360.html)明确记录上船后无法爬绳，后者还记录可以跳跃。旧客户端在处理完移动后检查[骑乘类别](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00793618.c#L7-L20)。船体 `1932000` 属于类别 193，命中时在[三处梯绳抓取检测](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_008044eb.c#L79-L172)之前返回。两款游戏在[共同移动逻辑](../../src/simulation/movement/movement-rope.mjs)跳过战船抓取，保留正常移动及跳跃。按 X 下船后可抓梯绳。旧版两包在自由市场 `910000000` 从 (455, 4) 向右走，x 超过 877 后按上，会把战船吸到梯子 x = 933，进入 `ladder`。旧船体对 `ladder` 的静止帧回退掩盖了实际攀爬。

**原图与动作。** [导出器](../../projects/shared/avatar-presets/extract_presets.py)读取 CMS079 的条底、填充列和刻度，按原顺序预合成 68 档。[两端共用的显示逻辑](../../src/presentation/projection/charge-bar.mjs)按时间取帧，固定在角色锚点左 36、上 100 处，不随朝向镜像。自制的穿透数和磁石六段条已经移除，保留凤凰、附魔等独立状态。按住时[动作选择](../../src/simulation/skills/held-skill.mjs)让短暂的 `dash` 重定向结束后回到装备对应的移动动作或战斗待机。武装时用船体动作。站立时采用约 5 秒 `alert` 再恢复站姿的依据是[起手设置](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007bae63.c#L200-L222)、[单次动作结束](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0043fd71.c#L218-L251)和[项目 079 待机计时考证](../../projects/world-travel/research/result/atlas/SEC16-FORENSICS.md#L140)，属于还原选择。攻击结算、满蓄阈值和伤害参数沿用现有规则。

## 松键时序与修复后的验证

按键状态与按键事件通过两个通道送达。原先磁石的取消判定读取按住列表，当「列表已移除 X」和「收到 X 松开」之间插入游戏更新时，释放所需的状态已经丢失。测试仅在一次更新里同时提供两者，无法发现这个问题。[共享输入层](../../projects/shared/game-flow/session-input.mjs)现在记录本次快照移除的按键。配对的松键事件确认释放，新快照取代仍未配对的移除记录。模拟更新本身不再把这段间隙视为玩家取消。失焦、断开手柄、暂停和换图仍独立取消。

- [十组画面和移动轨迹摘要](../acceptance/evidence/charge-skills/after.csv)来自本地 Chromium 断网重载。按住约 2.17 秒后加按左方向约 310 ms。穿透箭、投弹、武装投弹和磁石均左移并朝左释放，暴风箭雨横移为零。松键窗口起于测试发出操作前一刻，可能包括最后一帧蓄力图。两包的红蓝条各 68 档按 CMS079 三层原图独立合成逐像素比对，通道最大差值为零。
- [磁石 24 次离线复测](../acceptance/evidence/charge-skills/magnet-after.csv)覆盖静止、快速转向、继续按住方向和转向后延时释放。两款游戏各 12 次均显示蓝条、主效果和空放提示。这批样本来自空市场，无法证明所有设备、网络或战斗负载下的成功率。
- 梯子在两包的实际自由市场复验，人形吸附到 x = 933，战船穿过梯子继续行驶。绳子和梯子的上抓、下抓、下落抓取及解除武装后再抓由[移动测试](../../projects/world-travel/systems/adventure-map/test/movement-rope.test.mjs)覆盖。
- 两款游戏均完成整包构建。世界旅行的最终输入及状态层变更通过项目打包器将最新的冒险地图执行模块与已核验的资源重组为独立测试包。Boss 战使用构建产物。没有发布或在 USB 设备上复测。

## 一、修改前的实测差异

| 职业与按键 | 当前两包，按住后加左方向 | 建议优先修复 |
| --- | --- | --- |
| 箭神 X 穿透箭 `3221001` | 光效已有准备和循环两段。身体一直是 `dash.0`，仍朝右，横移 0。右上角显示穿透数 | 保留光效时序。恢复蓄力中地面移动，核对行走时的武器层、转身和松键方向。补角色上方的红条 |
| 船长 V 投弹攻击 `5201002` | 普通形态向左移动约 34–37 像素，武装形态约 32–34 像素，移动时人物或船固定在同一帧。按住时几乎看不见技能图 | 补红条。身体、船体和投弹计时各自更新。放手后再进入投掷和碰撞流程 |
| 圣骑士 X 磁石 `1221001` | 只能转向，横移 0。右上角有六段计数，身边没有蓄力光效。偶见松手后没有反馈 | 补角色上方的蓝条。优先排查正常松键被取消。后续方向输入考证确认可以横移 |
| 神射手 X 暴风箭雨 `3121004` | 准备层和持续层几乎同时出现，第一箭约 0.12 秒出现。身体播完 `shoot1` 后停在末帧 | 属于持续射击。推迟持续光效，保留独立发箭节拍，松键收尾。不加蓄力条 |
| 火毒 Q 末日烈焰 `2111002` | 按住不松也会切到施法、结算并再次起手 | 固定前摇，单独检查准备画面和身体衔接。不加蓄力条 |

[实测逐项摘要](../acceptance/evidence/charge-skills/observations.csv)记录两包的 12 组长按样本。[技能原始字段摘要](../acceptance/evidence/charge-skills/skills.csv)保留 16 个有准备轨的 ID、动作、帧数、时长和声音名。两张表的时间分别来自浏览器采样和原始资源。

## 二、原版把哪些东西分开了

### 1. 按住状态、技能光效、蓄力条各有自己的时钟

- **直接证据**　`Skill.wz` 中的 `prepare.action` 选人物动作，`prepare` 下的数字子项才是起手画面，`time` 是另一个字段。没有数字子项也可以指定动作。`keydown` 是持续画面，`keydownend` 是部分技能的收尾。名字相同不保证同一时刻生效。
- **跨版佐证**　GMS062 的[技能装载](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0064dbeb.c#L425-L592)把一组资源路径和动作、时间分开存放。[按下处理](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007bae63.c#L176-L243)记录技能、按住标记和起始时间，设置人物动作并启动第一条效果。[准备更新](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007bcedd.c#L21-L55)在按住时比较经过时间与技能字段，随后选第二条效果。没有按住标记的固定前摇走另一分支。[效果选择](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0079305e.c#L24-L72)读取三个不同字段，按角色节点挂载，另有速度参数。
- **松手**　[松键入口](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007a4711.c#L99-L111)到[释放分派](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007b0b2a.c#L22-L104)先撤按住标记和条，读取实际按时，再按技能分派。普通蓄力的有效时间先取至少 30 ms，再按技能上限截断。持续射击类走收尾分支。按满、起手画面结束、松手、弹体生成、命中要分别记录。

这组字段的语义由调用顺序和 WZ 数据交叉推断。反编译中可见字段偏移，原始变量名仍待核实。以未经攻速换算的画面时长作下文基准。不能把动画倍速自动套给充满时长、移动速度或连射间隔。

### 2. 蓄力条在 UI 资源里

CMS079 的 `UI.wz/Basic.img` 有 `KeyDownBar` 和 `KeyDownBar1`，每组都有 `bar`、`gauge`、`graduation`。079 客户端的[同一函数 0x568a17](../../projects/world-travel/research/result/atlas/FUNCTION-STRING-ANCHORS.csv#L782-L787)引用全部六个路径。两套底图和填充色不同，刻度的解码像素相同。技能包里的 `effect` 和右上角的目标数都不能表达这层画面。

| 原图 | 062 对应技能 | 充满时长与用途 |
| --- | --- | --- |
| `KeyDownBar`，黄底红色填充 | 穿透箭，投弹攻击，三系创世之破 | 穿透箭、创世之破 2,000 ms，投弹 1,000 ms |
| `KeyDownBar1`，蓝色填充 | 三职业磁石，拳手贯骨击 | 1,000 ms |
| 不创建蓄力条 | 暴风箭雨、金属风暴 | 按住期间已持续攻击 |

依据为[按住技能分类](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_004c6676.c#L7-L45)、[条的启用与连射例外](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007bae63.c#L177-L201)、[两套条分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007b0fd0.c#L48-L65)和[充满上限](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007a3f65.c#L7-L23)。062 不含后出的骑士团同类 ID，不能仅按职业名套用颜色和上限。

**推荐复现方式**　[建层](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007b0d68.c#L26-L123)为 72 × 12，挂到角色节点，移动参数为 (−36, −100)。先用角色世界脚点加这个偏移试排，随人物和镜头移动，条始终从左向右填，不随角色镜像。079 底图、刻度原点为 (40, 83)，不应在上述位置重复扣减。船上、头饰较高和不同地图缩放下的最终位置仍需同版画面对齐。

按[计时更新](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007a28be.c#L1064-L1090)和[实际绘制](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007b0fd0.c#L410-L482)，先画底图，再于 y = 2 把 1 × 8 的填充条从 x = 2 画到末列，包含末列，最后盖刻度。建议将填充条按整数列重复或裁切，复用纹理，仅在列数变化时更新。

```text
ageMs       = 当前仿真时刻 − 有效按下时刻
stepMs      = 上限为 1000 时取 15，上限为 2000 时取 30
lastX       = min(69, 2 + floor(ageMs / stepMs))
filledWidth = lastX − 1
releaseMs   = clamp(ageMs, 30, capMs)     // 仅在正常松手时取样
```

初始 1 列，最大 68 列。1,000 / 2,000 ms 时公式得到 67 列，1,005 / 2,010 ms 才到 68 列。这是公式阈值，实际可见时刻取决于刷新步长。不能为等最后一列而推迟满蓄，也不能用已封顶的 `releaseMs` 驱动画面。比如穿透箭按到 1,200 ms，持续光效刚开始，蓄力只有 60%，条为 41 列。

### 3. 身体动作的证据边界

核对 `Character.wz/00002xxx.img/dash` 时要保留皮肤差异。下表是动作重定向，不代表原版会把帧固定多久。

| 身体 ID | 原始记录 | 与现有角色的关系 |
| --- | --- | --- |
| 2000、2006、2007、2008 | 仅 `walk1/0`，delay = 1 | 箭神和船长用 2000。没有连续拉弓或挥臂图组 |
| 2001–2004、2011–2014 | 未定义 `dash` | 圣骑士用 2003。项目[继承 2000 的动作引用](../../projects/shared/avatar-presets/extract_presets.py#L65-L90)，再用所选皮肤自己的身体图绘制 |
| 2009、2010 | 先 `stabOF/1`，120 ms，move = (−17, 0)，再 `walk1/0`，1 ms | 表明某些身体确有前置动作。不能移植到当前三招来补帧，也不能将图层位移当作物理位移 |

箭神当前武器外观 `1702014` 只有 `walk2`。项目[专门为 walk1/0 借用 walk2/0](../../projects/shared/avatar-presets/extract_avatar.py#L139-L143)。船长武装没有自己的 `dash`，项目[改用船体 stand1 首帧](../../projects/shared/avatar-presets/captain.mjs#L72-L83)。这两处是配装适配。不能据此断言 079 在整段蓄力中都锁死人物，或原版一定有专属投弹动作。

[2008 年 MapleSEA 0.63 更新记录存档，第 9 项](https://ayumilovemaple.wordpress.com/2008/10/page/3/)明确写到穿透箭和创世之破蓄力时能移动，磁石的条改变可拉数量。[同期弩手攻略，Piercing Arrow 段](https://www.hidden-street.net/forum/threads/41258-Crossbowman-Sniper-Marksman-Guide)也记载蓄穿透箭时能移动。062 的[动作限制判定](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007b3bb4.c#L7-L22)对[九个蓄力 ID](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007b3c0f.c#L7-L43)留有例外，和两招持续射击不同。这个判定本身无法证明每招可跳跃、可游泳、全速移动或每一步身体帧。

## 三、逐个技能怎么做

### 箭神 · 穿透箭

**按下**　记录一次有效操作，人物准备动作取实际皮肤的 `dash`。光效跟随角色原点，按每帧自己的 origin 和朝向合成。不要把整段起手挂在弩尖，也不要因转向而重播准备帧。当前[世界旅行的动作锁](../../projects/world-travel/systems/adventure-map/avatar/actor-tick.mjs#L26-L42)把有 `activeCast` 等同于禁止移动，且[持续光效读取旧朝向](../../src/simulation/skills/crossbow.mjs#L24-L38)。[Boss 战释放](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L203-L214)也使用起手保存的方向。只放开移动锁会留下光效和出箭方向错误。

**按住**　0–1,200 ms 播 `prepare` 20 × 60 ms，此后 `keydown` 8 × 60 ms，局部时间取 `(ageMs − 1200) % 480`。2,000 ms 充满，不自动发射，视觉循环继续。当前两包在约 1.2 秒已经切对光效，不要重做这两段图或把前段拉长至 2 秒。优先试配静止时保留合法准备帧、走动时按弩的动作和移动时钟播放，允许地面位移和转向。具体步速、能否离地、游泳和转身时是否重置身体相位都待 079 实机验证。

**松开**　停止条、持续图和 `Loop`，以松手时位置、方向、支撑和目标重新检查一次贴身攻击。若转近击则不出远箭。远射走 `shoot2`，发射光效 `effect` 5 帧共 500 ms，`ball.delay=300`，弹体图 5 帧共 500 ms。命中特效由各目标实际到达时刻驱动。没有 `keydownend`。300 ms 有[079 分派](../../projects/world-travel/research/result/atlas/MASS-READING-30FNS.txt#L1324-L1356)和[062 对应取值](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0079d0da.c#L12-L18)佐证，精确起算点需要录像确认。当前[世界旅行](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L453-L465)和[Boss 战](../../projects/boss-battle/systems/boss-map/audio.mjs#L49-L59)均约每 700 ms 调度一次 702 ms 的 `Loop`。避免重复创建声源，检查同一操作松手、取消、延迟解码后都能停止。不要把音效周期绑定到 480 ms 图循环。

**数值分歧**　当前[每 400 ms 增加一体](../../src/simulation/skills/crossbow.mjs#L1-L7)，2 秒六体，这是[既有产品决定](crossbow-research.md)。079 满级字段有 6 体、850%。[062 目标查询与计算记录](../acceptance/evidence/crossbow/gms062.md#L28-L33)显示目标上限取等级，蓄时参与 `10 + floor(90 × t / 2000)` 这一乘算因子，另有目标序号系数，没有看到按时间增加穿透数。[当年国服弓弩玩家实战](https://mxd.17173.com/content/2009-05-14/1242270965.shtml)也把蓄力描述为穿透箭高攻击的代价。建议将这一差异单独做成战斗规则决策，画面修复先保留两款产品既有结算。

### 船长 · 投弹攻击，含武装

**按下和保持**　`prepare.action=dash`，`time=0`，没有准备图。`keydown/0` 的真实数据是 1 × 1 像素，alpha = 17/255，delay = 120 ms。这个持续图本身几乎透明。079 文案说按键时间决定射程，[2008 年国服船长攻略](https://mxd.17173.com/content/2008-11-17/1226903571.shtml?_platform=PC)也描述先蓄后发。应从按下就有红条，约 1 秒满。不要放大这个点、借用爆炸、炮口火光、船旗或别的职业光环。

[世界旅行](../../projects/world-travel/systems/adventure-map/presentation/combat/skill-presentation.mjs#L195-L221)把蓄力姿势设为 `dash` 且时间固定为零。[Boss 战](../../projects/boss-battle/systems/boss-map/runtime.mjs#L140-L159)给了经过时间，但普通形态和船体的替代动作都只有一帧。人物世界坐标仍可变，所以会看到角色或船在平移却不换帧。建议保持移动能力，普通形态优先用实际走、跳、游泳动作，船上由船体的站立、移动、跳跃帧驱动前后层和坐姿。蓄力只持有自己的序号、条和按下时刻。保留[当前 X 切武装仍可继续握住 V 的约定](captain-plan.md)，切形态时不给旧帧重复计时。原版船上投掷的身体动作尚未证实。

**松开**　只生成一枚炸弹，取松手位置及方向。`ball` 8 帧共 240 ms 供飞行显示，碰撞后才出现 `special` 7 帧共 1,020 ms，命中图另算。声音只有 `Use2`、`Hit`，先在投出和命中阶段处理，不能凭空补一个循环声。[当前弹道](../../src/simulation/skills/captain.mjs#L32-L48)按 30–1,000 ms 限幅，起点为角色 x ± 1、y − 20，冲量为 `trunc(600 × t / 1000)`，再走水中或陆地物理。不要把这个项目参数、[300 ms 释放姿势](../../projects/shared/avatar-presets/captain.mjs#L123-L131)或 240 ms 图周期当作 079 原版的强制出手延迟。062 把[再次发动间隔](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007a9287.c#L35-L38)和蓄满时长分别查询，两者虽都为 1 秒，是否搬用前者需要单独验证。

### 圣骑士 · 磁石

**按住**　`prepare.action=dash`，`time=0`，没有准备数字帧，也没有 `keydown`。不需要先播磁铁。应持续看到蓝条。按住 1 秒满，继续按住等待松键。GMS062 的[人数计算](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007bc4e9.c#L51-L80)与[本项目选敌](../../src/simulation/skills/paladin.mjs#L46-L73)支持满级尝试数量为 `1 + floor(5 × clamp(t,30,1000) / 1000)`。每过 200 ms 加一个尝试名额，400 像素的搜索远端独立于蓄力。95% 成功率、目标免疫、距离筛选都可能减少实际被拉数量。按下到下次按下间隔 [2,000 ms](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007a9287.c#L12-L17) 与 1 秒充满独立。修复前只能转向。上文补查的方向输入逻辑支持开放横移，实际速度仍取本项目角色移动参数。

**松开**　按最终朝向选敌，主特效 18 × 60 = 1,080 ms，声音只有 `Use`。各目标的成功、抵抗和空放提示由本次结果决定，不能用命中动作冒充蓄力。两产品已经有[世界旅行释放事件](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L330-L343)和[Boss 战空放与命中路径](../../projects/boss-battle/systems/boss-map/skill/magnet.mjs#L17-L44)。当前空放在多数试验中能看到磁铁和失败标识，原版空放的确切提示和时长仍待确认。

**额外复现**　长按转向样本出现空白后，又在相同空市场做了[独立 24 次复测](../acceptance/evidence/charge-skills/magnet.csv)。两包各 12 次，全都记录到浏览器 X 按下、`dash` 和 X 松开。22 次采到释放及失败图，世界旅行第 11 次、Boss 战第 4 次两层都没采到。两次按键顺序不同，同序的其他轮成功。样本不能推算总体概率，也不能据此认定按方向键必定丢招。

重点查[共用输入先发 held 再发边沿](../../projects/shared/game-flow/session-input.mjs#L1-L22)的时序。[世界旅行定时更新](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L1037-L1049)在未按住且未标记释放时取消，[正常松手入口](../../projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs#L43-L55)另传保护标记。[Boss 战](../../projects/boss-battle/systems/boss-map/runtime.mjs#L327-L333)要求当前步已经收到了释放或仍按住。若两种消息中间插入一步更新，正常松开可能先被认成取消。此为可验证的假设。下一步同时记录输入批次、技能序号、取消原因、释放提交和渲染发布，区分根本没提交与提交后没显示。

### 对照 · 暴风箭雨和末日烈焰

- **暴风箭雨**　`shoot1` 人物三帧为 300 / 150 / 350 ms，总计 800 ms。准备切点 `time=960`，起手画面 14 × 70 = 980 ms，持续图 6 × 70 = 420 ms，松手收尾 4 × 70 = 280 ms。当前[预设登记准备层](../../projects/shared/avatar-presets/archer.mjs#L32-L54)和[按住队列](../../src/simulation/skills/throwing.mjs#L130-L146)分别出图，队列一开始就发 `keydown`。这与 [OpenMS 参考实现](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-controller.js#L190-L286)一致，但 062 的准备更新支持另一种顺序。优先试验 0 开始准备，960 启持续，980 准备自然结束，允许约 20 ms 的尾部重叠，并对比 960 直接切换。首箭不等 960。[062 连射判断](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007a28be.c#L1090-L1192)按时间差大于 100 ms 判断，30 ms 步长下约 120 ms。当前两包第一箭分别约 120 / 111 ms。原版首箭绝对时刻和身体末帧是否一直保持仍待实测。松键后不再加箭，收尾一次，已飞出的箭继续。
- **末日烈焰**　`prepare.action=alert5`，13 张图共 915 ms，主动作 `magic3`。当前身体约 900 ms 切换。按住超过一轮会再次施放。它与转化术在[旧版固定前摇分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007bcedd.c#L30-L46)里单独处理。不要让玩家松键决定伤害、射程或切换时机。
- **暗杀、附魔、斗气和多发枪炮**　[暗杀](chief-bandit-assassinate-research.md#L10-L14)的累计与隐身时长有关，技能键按住时间不能代替它。附魔的 `charge` 名称、斗气层数、船长急速射的一轮多发，都不满足按下开始、松开结算的条件。

## 四、同库里还要覆盖哪些技能

下列项目在 CMS079 技能书中存在，当前两包均未配置对应 ID。本次只列还原要求，不替玩家新增技能或重绑按钮。

| 技能族 | 原始记录 | 还原策略及待证点 |
| --- | --- | --- |
| 英雄、黑骑士磁石 `1121001 / 1321001` | 与圣骑士同为 `dash`，无持续图，释放 1,080 ms | 复用蓝条和按时选敌，仍按本职业身体与武器合成 |
| 三系创世之破 `2121001 / 2221001 / 2321001` | `dash`，起手时间 0，持续 18 × 60 = 1,080 ms，释放 600 ms，另有 special、Loop、Use | 红条按 2 秒试配，允许边移动边蓄。持续图从起手开始循环，放手切爆炸，special 单独定时 |
| 贯骨击 `5101004 / 15101003` | `dash`，起手时间 0，持续分别为 8 帧 960 ms、16 帧 1,440 ms，出手 `screw`，释放图各 720 ms，均有 Loop | 拳手按 1 秒蓝条。两版本不能共用循环帧数。奇袭者上限及颜色需补证，位移和伤害另验 |
| 毒炸弹 `14111006` | 1 × 1 的近透明持续图，弹体 240 ms，爆炸 1,020 ms，另有 tile | 蓄力时可移动。可借投弹的输入和抛物线结构。独立管理毒云区域、声音和接触效果。[同期骑士团资料](https://www.nakuz.com/forum.php?extra=page%3D1&mobile=no&mod=viewthread&ordertype=1&tid=3488426)支持蓄时影响投距。颜色、上限待证 |
| 骑士团暴风箭雨 `13111002` | 同 `shoot1`，960 / 980 / 420 / 280 ms | 复用持续射击的时间分层，按本职业动作和资源校验 |
| 金属风暴 `5221004` | `rapidfire`，准备 540 ms，`keydown` 480 ms，`keydown0` 120 ms，收尾 540 ms | 按住持续射击，无条。保留第二条持续图及其 z = −1，独立验证两层开始时机。与现有船炮 `5221007` 分开 |
| 转化术 `4211001` | `alert3`，准备 1,500 ms，主动作 `alert` | 固定前摇，验中断条件和回复时机 |

按这组证据与同族推断，16 个准备类 ID 中有 11 个松手蓄力、3 个持续射击、2 个固定前摇。分类要看输入、释放路径和效果字段，不能只搜名字里的“蓄力”，也不能把所有含 `prepare` 的技能都套到同一个按住逻辑中。

## 五、最初的共享实现建议与验收范围

当前穿透箭使用 `activeCast.chargeMs / chargeAgeMs`，磁石使用 `magnet.elapsedMs` 另占动作，投弹在两包分别用 `grenadeAt / chargeStartedAt`，持续射击再有自己的 `channel`。这让输入、移动限制、动画和效果对同一个“正在按住”有不同判断。上层[设置组件](../../src/presentation/settings/game-settings.browser.mjs#L75-L105)只能提供固定屏幕的容量提示，补不了随角色移动的 UI。

1. **先收拢输入和时间。** 在共享技能层定义松手蓄力、按住连射、固定前摇三类。规范一次操作的场景、人物、按键、序号、按下时间、实际经过时间和上限。按键重复不重启，合法轻点在同一逻辑步也能完成。按住快照与松键事件按同一批次处理，正常松手、异常取消二选一，只提交一次。失焦、手柄断开、切图、换角和失去技能资格应有明确取消来源。不要用“快照里没按住”提前吞掉紧随其后的松键。
2. **拆开移动和身体。** 分别配置能否移动、转向、跳跃、需要何种支撑和是否排斥其他技能。按下取本皮肤的动作重定向。若确有前置帧，播一次再进入保持。静止时先用原准备帧。移动时优先试配该武器、船体或游泳的实际动作。朝向变化只重算合成和挂点，不重置蓄时。项目当前没有证据支持凭空新增拉弓、抬手、起跳或全身闪光。
3. **统一发布画面。** 由共享表现层输出准备、持续、收尾、角色上方蓄力条，各自有开始时刻和生命期。两包只提供角色位置、当前形态和镜头投影。特效随角色锚点和逐帧 origin 合成，条挂在同一角色的非镜像层，飞行物和落点效果独立存在。随包加入两套条的静态资源并按像素内容去重。不要每帧解码、生成新纹理或创建新计时器。
4. **放手再提交技能差异。** 先记录有效时长、位置、方向、形态和操作序号，移除条与持续图，停止循环声，再分别处理箭的近身分支、炸弹飞行、磁石选敌。连射只停新攻击，保留已发出的箭。异常取消默认不产生释放和命中。若忠实度研究要改伤害公式、准入或冷却，另立战斗规则测试。
5. **用逻辑时间驱动切点。** 跨过 `prepare.time` 就切换，0 ms 在按下时执行。采用“上次未到，本次已到”的判定，保留跨过切点的余量。每个周期取自己的模，快慢帧都不补发过期效果。按住满蓄后只截战斗值，不停画面。维持既有的离线资源和声音取消机制。

### 修复后的验收清单

| 用例 | 可核验结果 |
| --- | --- |
| 同步按下松开、29 / 30 / 31 ms，键盘重复、手柄、触屏 | 至多释放一次。轻点按最小有效值。失焦、断连、封印、换图后无幽灵弹、残留条和循环声 |
| 进度边界 0 / 499 / 500 / 999 / 1,000 / 1,005 / 1,999 / 2,000 / 2,010 ms | 位图从 1 列到 68 列。1 秒型在 500 ms、2 秒型在 1,000 ms 均有 34 列。封顶与最后一列分开断言 |
| 穿透箭 1,199 / 1,200 / 1,679 / 1,680 / 2,000 / 5,000 ms | 准备末帧、循环首帧、末帧、首帧正确。2 秒后继续动。松手远射只出一箭，贴身回退不出远箭 |
| 左右转向、边走边蓄、上下坡、游泳、离开平台、武装切换 | 进度不倒退，条不镜像。检查身体、主手、盾、船体前后层和方向。分别记录技能允许移动的场景 |
| 磁石空放、单怪、六怪、抵抗、固定 Boss、可拉召唤物 | 目标上限按时间变化，距离独立。正常释放每次有一次主反馈。强制在按住快照和松键之间插入 0 / 1 / 多个仿真步检验丢招假设 |
| 暴风箭雨在 960 ms 前松手、跨 960 / 980 ms、持续 5 秒 | 早松不会迟到再开启循环。准备层与持续层起点不同，出箭节拍不跟着光效延后。收尾一次，不截断在途箭 |
| 两包离线、不同视口比例、触控和低帧率 | 建议复测 640 × 480、960 × 540、1280 × 720 与实际手机。角色贴近屏幕边缘、镜头滚动、缩放后挂点稳定，长按不增加活动图层数量 |

以上为**实施后的验收条件**。本次运行了当前版本的取样和独立对照页检查，未对尚未实施的修复宣称通过。

## 六、资料版本和复测方法

- 对两包 `dist/staging` 安装索引里的 `Loadouts/preview` 按职业取技能并去重。安装索引 SHA-256 前 16 位为世界旅行 `5944c60ca436f8b7`、Boss 战 `d23032b0c6a5028b`。两包的技能 ID 集合相等。
- 通过项目[素材提取入口](../../projects/shared/avatar-presets/extract_presets.py)读取 CMS079。扫描数字书号小于 8000 的 `Skill.wz/*.img/skill`，按数值去重得到 525 个 ID，79 个实装 ID 全部可定位。检查 `prepare / keydown / charge / hold / gauge` 相关键和按住、蓄力、按键时间等文案，再与按键和旧版技能分派交叉核对。计时统计对各轨数字子帧求和，单列父节点的 time、delay。CSV 中空白代表该字段不存在，数字 0 表示实际值为 0 或该列没有数字帧。技能族的推断范围限于此版本和这些职业书。
- 本地 WZ 的 SHA-256 前 16 位分别为 Skill `c23c1409ec801c89`、Character `d55303588b10a8a5`、UI `f5d804c30a707c96`、Sound `d1a9fd213173d531`、String `76aa28a540296c91`、Effect `46702f06c45a3198`。GMS062 固定到 [e7e4ca7](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be)，只作跨版静态佐证。OpenMS 是第三方实现对照。
- 本机 Chromium 以 960 × 540、DPR 1 打开本地成品，确认安装后断网重载，等待本地资源就绪。速度和跳跃设为 100。在两包入口市场按 X 或 V，约 360、1,540、2,170 ms 采图，随后按左约 310 ms 再先松方向后松技能。武装样本先按 X 切形态。火毒只按 Q，不转向。按动画帧记录身体、方向、世界坐标和可见效果。另测了静止短按与松手。没有在 USB 设备上重跑，也没有用空市场样本推断打怪伤害。
- `observations.csv` 的时间基准为按键前启动的观察时钟。`路径@毫秒` 表示首次可见的采样点，松手列只列之前没见过的轨道，以发送松键前的标记为零。观察到的首帧可能跨一步，不能据此把 280 或 299 ms 当成新的出箭常量。位移为首次与末次按住采样的世界横坐标差。未采到效果的单元格留空。
- `magnet.csv` 逐轮重新计时，每包做三轮四种操作。still 不转向，turn-fast 先松左再立即松 X，turn-hold 先松 X 后松左，turn-delay 先松左后约 80 ms 松 X。时间来自浏览器键盘事件和可见效果首帧。X 松开后继续观察至少约 490 ms，每轮启动间隔大于 2 秒。
