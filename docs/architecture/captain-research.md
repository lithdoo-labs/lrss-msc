# 船长职业考证与双产品接入方案

适用 MSC、世界旅行（WT）和 Boss 战（BB）。本文记录实现前的考证，文中“当前”和“现有”均指基线 `4d56bcd62f4cbb080f2b36bf600f3861a0e9b10f`。落地结果见[实施与验证记录](captain-plan.md#5-实现记录)。

**结论**　六个技能、四个键位、船体资源和主要判定方式已经足以启动实现。两项必须先处理的兼容问题是跨形态共用投弹和按住后松开出手。两款产品目前都会拒绝让两种形态共用同一枚 V 键技能。枪械贴身处理、实际帧时序、投弹碰撞与船上姿势还需对照同版实机。下文将可以先用的取值与待验证项分开列出。

## 一　确认的操作

沿用[现有键位](../../frameworks/loom-realm/game-libs/game-common-controls/src/controls-machine.ts#L6-L26)，肩键是 LB / RB。LT / RT 保持现状。按用户确认的分配记录如下。

| 手柄和键盘 | 普通 | 武装中 |
|---|---|---|
| LB / Q | 迷惑射击 `5201004` | 急速射 `5221007` |
| RB / E | 三连射杀 `5210000` | 重量炮击 `5221008` |
| East / X | 武装 `5221006` | 再按一次解除武装 |
| North / V | 投弹攻击 `5201002` | 同一个投弹攻击 |

**产品决定**　一次新的 X 按下只切换一次，松开、按住、时间经过、受伤和耐久耗尽均不触发下船。只替换两枚肩键，保留 V 和其余操作。普通和武装都能独立使用投弹。本文将用户描述的三发枪击对应到 079 正式名“三连射杀”。急速射是一次指令发一轮舰炮，另有 `5201003` 速射和 `5221004` 金属风暴，均不占本套按键。

**资料分级**　按[项目对齐约定](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md#L1-L12)区分 079 WZ 直接读数、079 本地静态代码、GMS062 客户端推断、OpenMS 实现及产品决策。这里只给出可定位的原始字段和代码路径，不新增 `CMS079-PROVEN` 台账声明。下面的等级数值统一取满级作为研究样本，实际产品等级、装备和数值策略尚未配置。

## 二　079 的技能与表现

[技能文字](../../projects/world-travel/research/result/task057-string-data.csv#L22166-L22204)、[四本能手册](../acceptance/evidence/captain/cms079.json#L465-L522)及 [Skill.wz 全等级](../acceptance/evidence/captain/levels.csv)可相互校验。`2290119` 和 `2290120` 的 `info.skill.0` 指向急速射，`2290121` 和 `2290122` 指向重量炮击，职业均为船长。表中左右上角和右下角按原始左向坐标读，单位为像素。空缺字段不补写回原始数据。

| 技能 | 等级 / MP | 伤害字段与数量 | 范围或状态 |
|---|---|---|---|
| [迷惑射击](../acceptance/evidence/captain/cms079.json#L78-L149) | 20 / 25 | 120%，最多 3 体 | `(-250,-80) → (-20,30)`，眩晕概率 100%，4 秒 |
| [双弹射击](../acceptance/evidence/captain/cms079.json#L19-L77) | 20 / 7 | 80%，2 发 | `range=350`，三连的前置 |
| [三连射杀](../acceptance/evidence/captain/cms079.json#L150-L211) | 20 / 22 | 210%，3 发 | `range=350`，要求双弹射击 20 级 |
| [投弹攻击](../acceptance/evidence/captain/cms079.json#L212-L281) | 20 / 27 | 140%，最多 6 体 | `(-50,-50) → (50,20)`，说明写按键时长决定射程 |
| [武装](../acceptance/evidence/captain/cms079.json#L282-L328) | 10 / 40 | `pdd=mdd=100`，`x=1` | `time=2100000`，`cooltime=90`，说明明确耐久耗尽后冷却 90 秒 |
| [急速射](../acceptance/evidence/captain/cms079.json#L329-L392) | 30 / 40 | 380%，4 发 | `range=400`，要求武装 1 级并处于武装状态 |
| [重量炮击](../acceptance/evidence/captain/cms079.json#L393-L464) | 30 / 40 | 780%，最多 6 体 | `(-400,-80) → (-10,20)`，同样要求武装 |

- **三连的出手身份**　文字描述为强化双弹。062 `chunk_001ee.c` 851–884 中，直接传 `5210000` 走退出分支，传 `5001003` 会检查两项技能再换成 `5210000`。产品建议只注册有效的三连攻击，保留前置关系供审计。一次 E 发 3 枚并结算 3 行，避免将双弹和三连相加或重复消耗。`5001003` 的 `weapon` 键末尾带一个空格，值为枪类 49。
- **数量字段**　三连和急速射用 `bulletCount`，没有显式 `mobCount`。单目标由 062 搜索路径和 OpenMS 对照支持。急速射 1–10 级为 3 发，11 级起为 4 发。重量炮击 1 / 11 / 21 级起分别为 4 / 5 / 6 体，投弹 1 / 6 / 11 / 16 级起分别为 3 / 4 / 5 / 6 体。迷惑、投弹和重炮按每个目标一行设计。数量、弹道和伤害倍率各使用一次。
- **同时代旁证**　[2009 年国服玩家记录](https://mxd.17173.com/content/2009-08-02/20090802213821047,1.shtml?_platform=PC)分别记录三连三发、急速射四发、重炮六体，也提到上船后不能用迷惑旗。[2010 年玩家记录](https://mxd.17173.com/content/2010-05-25/20100525153619871.shtml?_platform=PC)提及手动下船。攻略中的耐久成长、冷却和每秒次数受版本与装备影响，只用于交叉核对。

### 角色、船体和音画

[动作与别名](../acceptance/evidence/captain/cms079.json#L657-L897)、[图层逐帧表](../acceptance/evidence/captain/frames.csv)和[临时角色编译结果](../acceptance/evidence/captain/experiments.json#L2-L210)分别记录原始动作、实际画布和 MSC 输出。下列毫秒为未调整攻速的原始延迟。斜线分隔帧数和毫秒数。

| 技能 | 身体或准备动作 | 技能图层 | Sound.wz |
|---|---|---|---|
| 迷惑 | `fake`，90 + 720 + 0 | `effect` 11 帧，前 10 帧合计 900，末帧无 delay。`hit/0` 11 / 1320，`mob` 3 / 300，`pos=2,repeat=1`，无 `ball` | Use、Hit |
| 三连 | `triplefire`，90 + 720 + 0 | `effect` 8 / 900，`ball` 1 / 60，`hit/0` 4 / 240 | Use，Hit 链接至双弹 |
| 武装 | 无独立 `action` | `effect` 11 / 990，`effect0` 7 / 990，后者 `z=-1` | 只有 Use |
| 投弹 | `prepare.action=dash`，`time=0`，身体别名 1 ms | `keydown` 1 / 120，`ball` 8 / 240，`special` 7 / 1020，`hit/0` 7 / 840 | Use2、Hit |
| 急速射 | `cannon`，780 | `effect` 1 / 60，`ball` 1 帧无 delay，`hit/0` 4 / 480 | Use、Hit |
| 重量炮击 | `torpedo`，990 | `effect` 1 / 60，`ball` 6 / 180，`hit/0` 6 / 720 | Use、Hit |

1. `fake`、`triplefire` 都引用 `shoot2/0 → stabO1/0 → shoot2/0`，中帧 `move=(2,0)`。保留末帧 0 与局部位移，不能据此给角色加世界位移。三连和双弹的 `ball` 像素哈希相同，样例弹药 `2330000/bullet` 与它们不同。两门舰炮的 `effect` 都仅 1×1，最大 alpha 为 17。表现重点在船身动作、炮弹和命中。
2. **船体需要单独合成。** [Character/TamingMob/01932000.img](../acceptance/evidence/captain/cms079.json#L578-L656) 的 `info.tamingMob=4`，对应 `TamingMob.wz/0004.img`，含 `speed=80, jump=100, swim=80, fs=10, fatigue=5`。船上有独立 `cannon` 6 帧 × 130 ms 和 `torpedo` 12 帧共 990 ms。人物同名动作只指向 `alert/0`。船与技能的关联还由 062 的类别 193 和 OpenMS 明确指定的 `1932000` 支持。
3. 船有 14 组动作，180 条图层记录，按解码 RGBA 哈希去重为 55 种。前后层 `tamingMobFront/Rear` 首帧 `navel=(6,-38)`，炮击期间锚点逐帧变化。建议试装时从后到前依次绘制后船体、坐姿角色和前船体，按帧对齐肚脐，转向时一起镜像。OpenMS 的 `skill-riding-composition.js` 7–22、41–70 也这样组合。角色 `sit` 缺少 delay，MSC 编成 0，适合用作静态姿势，由船帧推进时间。船的 `jump` 最后一帧为 300000 ms，应随离开跳跃状态立即退出。船无 `rope/ladder/sit/dash`，船上投弹的角色姿势、攀爬显示和受击框需要单独试装。
4. 两层登船特效等长且有层级差，建议同起试播。现有证据不足以将 `effect0` 指定为下船特效。投弹先试松键播 Use2，接触地形播 `special`，逐个有效目标播命中特效，单次爆炸音避免叠六遍。两门炮各自 Use 和 Hit 均长 2304 ms，四段音频哈希各异。声音时长、动画周期、角色锁定和伤害时刻须分别处理。

## 三　攻击分派、范围和时序

代码定位按[窗口索引](../acceptance/evidence/captain/references.csv)复核，以下 `ee` 表示 `src/lifted/msmain/chunk_001ee.c`，其他后缀同理。062 为静态分派分析，没有运行原客户端。OpenMS 探针使用固定版本的真实函数，加上最小化场景、角色和资源替身。

### 迷惑射击

- 062 `ee` 2109–2110、2063、1688–1691、2350–2395、2428–2433 汇入 `007A71F1` 范围攻击分支。079 有前方矩形、命中与眩晕素材，无独立子弹。OpenMS `skill-combat-rules.js` 39–48 将其归入通用远程类，`skill-attack.js` 441–450 在存在技能矩形时仍可选择矩形。`skill-system.js` 22–29、301–306 另有地图移动限制位 2 的检查。
- **建议**　以角色原点镜像到当前面向，右向前方 20 至 250，纵向 −80 至 +30。最多 3 个合格目标，一次结算。仅在造成正伤害且允许控制时施加眩晕。按状态存续循环 `mob`，死亡、免疫或提前清除时收回。不要自行补枪弹、击退、转身或近身替代技。
- [OpenMS 状态实测](../acceptance/evidence/captain/experiments.json#L573-L586)使用同一满级记录和固定随机数 99，普通目标眩晕 4000 ms，Boss 目标拒绝眩晕。伤害与控制资格分别判断，BB 的可控召唤物要单独测。

### 三连射杀与舰炮

| 满级技能 | 079 基础发射偏移 | 062 后续弹间隔 | 以基准时点为 0 的候选发射序列 |
|---|---:|---:|---|
| 三连射杀 | 90 ms | 240 ms | 90、330、570 |
| 急速射 | 180 ms | 120 ms | 180、300、420、540 |
| 重量炮击 | 600 ms | 单发 | 600 |

**直接证据**　079 [FUN_009494e5](../../projects/world-travel/research/result/atlas/MASS-READING-30FNS.txt#L1324-L1358) 对双弹和三连返回 90，对急速射返回 180，对重量炮击返回 600。[调用处](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L586-L604)保存此值，[弹道循环](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L683-L708)另取 `00949552` 的返回值作为间隔，按弹序号计算[开始与结束时间](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L748-L755)。两者相差飞行耗时。当前 079 摘录没有间隔函数体，表中多发间隔来自 062。

**跨版本推断**　062 `e7` 1582–1606 及 `ea` 1187–1226 对应基础偏移。`e7` 1610–1644 的 `0079D11C` 先分道具大类再分技能，普通枪弹路径对三连返回 `0xF0`、急速射返回 `0x78`。`ea` 1317–1345、1458–1482 在每次创建弹道后递增起点时间和纵坐标。`f3` 1477–1482 的远端表现也调用该间隔函数。079 的纵向展开公式为 `7 × (2i + 1 − N)`，三发得到 −14、0、14，四发得到 −21、−7、7、21。

**仍需校准**　上述表格给出相对偏移。它不能单独确定输入到首发、实际 HP 变化、出字间隔或下次可按键的时刻。OpenMS `combat-presentation.js` 242–249 仅对道具大类 207 设置 120 ms 间隔。用 `2330000` 单独调用[通用投射表现回调](../acceptance/evidence/captain/experiments.json#L452-L572)，同一轮全部同刻出现。该回调实验只测回调本身，不说明每招必经它。当前 MSC 的 [castTimeline](../../src/simulation/skills/cast-effects.mjs#L1-L10) 取负延迟占比，[直接套用](../acceptance/evidence/captain/experiments.json#L236-L242)会让 `fake / triplefire / cannon / torpedo` 的节点全部为 0。建议让枪炮单独保存发射节点、飞行和命中时刻，先用表内候选值。迷惑可以用首个 90 ms 姿势切换点试配，明确保留为试验值。

### 贴身、前后方和目标锁定

1. **三连**　062 `ee` 2129–2130、2167–2170 进入 `007B9F22`。2503–2615 在枪类 49 与弹药等检查通过的路径中，可先调用普通近攻 `007A71F1`，成功则结束，否则转 `007A93EA`。`e9` 4115–4118、4724–4753、4878–4906 将近攻探测距离初始化为 65，并裁切所选动作框。079 [枪的近攻框](../acceptance/evidence/captain/cms079.json#L898-L981)有 `swingT1/T2/T3` 和 `proneStab`，前三者原始最远边分别为 63、61、43。OpenMS `skill-combat-controller.js` 157–166 的特殊近攻回退只给拳套 47。**062 有近攻探测依据，但尚不足以确定 079 三连使用哪一招、哪种站姿会回退。** 本轮没有用户要求添加近攻，建议首版保留三连直射，不加“附近有怪就禁用”的规则，按近边界样本校准。
2. **急速射**　062 `ee` 2157–2175、2752–2800 先查移动状态与船，随后直接调用 `007A93EA`，传入的近边参数为 0。`ea` 662–671、727–736、757–773、903–938 读取射程，基准高度在人物 Y−28，按面向向前查询。`75` 2592–2638 按 20 px 分条并随距离加宽。建议三连与急速射按一次施法选一个目标，各弹保留相同生命标识，死亡或换代后不补锁后排。
3. **重量炮击**　062 `ea` 816–825、860–868、903–904 采用技能矩形并跳过普通单体查询。079 [远端点](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L392-L401)按面向取变换后矩形的一侧。建议一枚炮弹贯穿右向 10 到 400、纵向 −80 到 +20 的前方区域，最多 6 个目标，每体一次。首版按区域锁定，沿线到达与统一结算谁先谁后待取样。两门舰炮另有[出膛横向修正 ±30](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L644-L649)，不能给整个受击矩形统一平移 30。
4. **共享边界**　[MSC rayContact](../../src/simulation/skills/ray.mjs#L1-L20)默认从 50 开始，OpenMS `skill-attack.js` 509–519、742–766 对物理弹用 65，另按距离 ×1.5 估算飞行毫秒。[探针](../acceptance/evidence/captain/experiments.json#L322-L392)将起点改为 0 时，第一条带半高仍为零，轴线上从 Y−28 开始的 1 px 框可能漏选。选敌近边、出膛点、视觉落点是三个独立量。近身直射要用真实受击框验收首条带，避免沿用隐士专用距离和刺击。空放时仅保留朝前表现，禁止背后自动捕获。

## 四　武装状态和投弹

### 手动开关与原版差异

- 079 武装文案允许船上投弹，给出受击掉耐久和耗尽冷却。虽然可用技能举例没有列两门舰炮，两门炮的专属说明和前置均明确需武装。`time` 仅记原值，未据此换算目标版持续时间。
- 062 `ee` 905–964 检查坐骑大类 190 / 193，投弹、两门舰炮和再次按武装分别有路径。再次武装先验证船再传 `5221006` 至 `007BD2B0`。`e4` 5440–5459 检查类别 193，`ee` 3091–3138、3341–3355 有上船时的状态检查和时点写入。`85` 1301–1353、2443–2495 对应环境和另外两个互补的附着状态测试。普通枪击 `ea` 435–476 与船炮 `ee` 2762–2775 的空中限制不同，后者要求 `+110` 有值或 `00614C6F` 成立。地面或水中可开炮、普通陆地跃起时不可开炮是有依据的推断，仍需实测。
- [OpenMS 武装探针](../acceptance/evidence/captain/experiments.json#L411-L451)在 120 级、技能 10 级时得到 4000 耐久。该实现按 `400 × 技能等级 + 200 × max(角色等级 − 120, 0)` 初始化，受伤 1 后手动下船再上船保留 3999。打破后退出并冷却 90000 ms。它将 `time` 乘 1000，计时结束也会退出。单独调用 `admissionError` 时，非地面、`fieldLimit & 0x200` 或破船冷却都会拒绝。上述耐久、计时和限制仅描述此参考实现。
- **产品建议**　使用船长自己的战斗形态，武装中只接受主动 X 下船。不给它安排时限、破船、疲劳、耗尽冷却或驱散退形。进入时允许站地或水中，暂缓普通跳跃中上船。手动解除独立于上船的地面判定，避免人在水中无法解除。既有动作忙时按产品受理规则处理，首版不增加排队或强行取消。换图延续形态，清理蓄力、在途对象、旧锁和连发。死亡、重生及切换职业属于角色生命周期，建议新角色实例从普通形态开始，不把武装状态写入存档。上述边界尚属方案。
- [地图核对](../acceptance/evidence/captain/cms079.json#L523-L573)中 WT 的 `230000000` 为全水图。BB 的自由市场、甲板、扎昆、闹钟和双鱼王五张图均为 `swim=0`，双鱼王洞穴也没有 `swimArea`，与[打包检查](../../projects/boss-battle/scripts/maps.mjs#L68-L70)一致。扎昆祭台 `280030000` 的 `fieldLimit=74364` 包含 `0x200`，照搬 OpenMS 会封掉武装。建议让船长战斗形态在该场可用。甲板 `200090010` 的 `401530` 含移动限制位 2，套用 OpenMS 会封掉迷惑，建议沿用[甲板专用策略](../../projects/boss-battle/systems/boss-map/deck.mjs#L43-L47)逐技能处理，避免全局放宽。

### 投弹从按下到爆炸

079 的 `lt/rb` 覆盖 100×70，描述和准备素材支持按住蓄力。[079 的投弹分支](../../projects/world-travel/research/result/stage-readiness/forensics/T088-FIELD-9E6CA4-CFG.txt#L304-L323)对 `0x4F5C6A` 转到专用路径，但其中 `push 0x31D` 的参数含义没有闭合，不能当成计时值。062 `ee` 3873–3895、3910–3922、3991–4005 指向独立准入、重入检查及枪类 49。`ee` 4237–4252、4316–4357 与 `ea` 207–222 可见起始时点和按技能保存的 1000 ms 窗口，`e8` 5723–5728 也有 1000 常量。`e9` 4605–4621 支持从外部坐标取爆炸中心，5132–5145 的 `0x320` 参数不足以证明固定 800 ms 引信。蓄力上限和重入间隔应分开配置，先验证再决定是否加额外冷却。

[OpenMS 实验](../acceptance/evidence/captain/experiments.json#L587-L734)调用 `SkillBallistics.release → launch → step → detonate`。使用 079 `Map/Physics.img` 常量，角色脚点 (0,0)，水平地面从 −1200 到 +1200。按住时长裁到 30–1000 ms，`I=trunc(ms×0.001×600)`，从 `(x+朝向,y−20)` 以 `(朝向×I,−I)` 发射。每 30 ms 更新空气或浮力运动，首次接触地形停止飞行并触发一次外部命中回调。

| 实际按住 | 水平地面落点 X / 飞行 ms | 全水落点 X / 飞行 ms |
|---|---:|---:|
| 0 或 30 ms | 3 / 150 | 1 / 240 |
| 250 ms | 35.300 / 240 | 11 / 390 |
| 500 ms | 107.449 / 360 | 27 / 540 |
| 1000 或 1500 ms | 386.689 / 660 | 94 / 1140 |
| 1000 ms，脚点改为 Y−100 | 467 / 780 | 94 / 1860 |

左右两向共 28 次，落点镜像、每次仅一个回调。这些数据只描述合成平面上的参考实现。没有在真实地图、船体或 079 客户端中复现。建议 V 按下准备、松开投一次，满蓄继续按住只封顶，不自动投、不连发。两种形态共用蓄力、弹道、爆炸和伤害。释放时记录位置与方向，在着点按 `X±50，Y−50 至 Y+20` 选敌，途中不提前扣血。水中使用对应介质运动，避免给水下直接套用陆地距离。斜坡、墙面、平台边缘、穿过怪物、无落脚点和船上发射高度待实测。

## 五　MSC 与双产品改动建议

### 先解决两项已复现的接入问题

[绑定对照](../acceptance/evidence/captain/experiments.json#L211-L242)使用最小动作占位和真实的 `bindTravelSkills`、`bindBossSkills`。武装形态留空 V 时，两边均能得到 `enter / cancel`，普通投弹却被归成可以连发。两边只改一个字段，让武装 V 也指向 `5201002`，都报 `INVALID_SKILL_BINDINGS`。这解释了直接复制拳手形态配置不可行的原因。

1. [MSC 绑定器](../../src/simulation/skills/player-skill-set.mjs#L34-L46)按 ID 注册唯一定义，[跨形态校验](../../src/simulation/skills/player-skill-set.mjs#L76-L108)又要求每个 ID 全表只出现一次，且攻击只属于一个形态。建议保持一份 `5201002` 定义，显式声明同键共享的形态和各形态可用姿势。仅允许声明的同键同技能复用，保留同形态重复、错键、缺动作、漏绑定和非法解除校验。保留 X 的 `enter/cancel` 语义，为船增加单独的身体资源类型，不把 `1932000` 当成 `Morph.wz` 里的变身编号。
2. [连发判定](../../src/simulation/skills/cast-admission.mjs#L58-L73)目前把普通攻击视作可重复。为蓄力技能标记按住和松开的操作，排除重复受理。保存新按下、按住时长、松开和取消，明确区分输入中断与主动松开。BB 同帧短按测试只剩 `presses=['north']` 和空 `held`，单看 held 会丢失短按。建议两端在首个可用逻辑帧按顺序处理边沿，取消场景、焦点丢失、换装和失败重试不应产生幽灵投弹。若在蓄力中切换形态，建议保留这次 V 的归属，松开只出一枚，已发出的弹道继续到达。切换时清掉旧肩键连发，持续按住原 Q / E 不触发新形态攻击。

### MSC 和共享内容

- 在[共享预设](../../projects/shared/avatar-presets/loadouts.mjs#L86-L123)增加独立 `captain`，在[共同设置](../../projects/shared/game-settings/avatar-settings.mjs#L19-L33)增加“船长”和四键说明。复用现有选择、预览、资源引用与持久化，保留所有旧 ID、默认值和旧存档。临时编译借用了侠盗衣装和枪 `1492010` 雷明顿，样例子弹 `2330000` 仅用于取证，正式造型未定。
- 扩充资源审核以读取船体、前后层、坐姿锚点、投弹轨道与音效。按像素去重时仍保留每帧独有的 origin、navel、z 和 delay。船移动与防御字段先留档，建议首版保持产品现有移动、跳跃和减伤规则，不新增弹药、MP 或坐骑养成系统。
- 共享模拟负责矩形镜像、枪炮单体搜索、同一轮发射队列、蓄力和地形接触。复用[弹道锁](../../src/simulation/skills/projectile.mjs)与[射线工具](../../src/simulation/skills/ray.mjs)，将有效发数归一化为 3 / 4，把无 `mobCount` 的两招显式归一到 1 体。不能同时按发数重复生成多弹和多行。保留[隐士专用投掷](../../src/simulation/skills/throwing.mjs#L48-L86)的刺击、影分身、飞镖间隔和两套近攻策略。
- 共用[20 ms 业务步长](../../src/simulation/movement/movement-sim.mjs#L18)。如参考 OpenMS 30 ms 弹道，保留余量逐步推进，跨节点按原先后顺序处理。一次施法 ID 下区分每弹、每个目标和当前场景，避免动作结束或切形态时丢掉在途弹。所有预选保持只读，提交成功后再发布扣血、命中声与数字。

### 世界旅行

- [普通预设编译](../../projects/world-travel/systems/adventure-map/presentation/combat/form-plan.mjs#L109-L209)现将扩展职业写成单一 `normal`，按职业表枚举攻击，行数取投掷数量或 `attackCount`。要保留船长的两套形态、五个攻击定义和武装轨道，补齐 `bulletCount` 的处理、船体接触与预览。[身体切换和换图](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L79-L150)已有无计时状态和续接的思路，船长需要独立处理移动姿势、受击与解除，不继承拳手限时和驱散规则。
- [受理层](../../projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs#L37-L48)只取按下。[事件和连发](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L1114-L1140)要保留 V 的松开，避免走侠盗敛财的 North 特例。普通肩键沿用现有节奏。地面、全水和局部水域分别按当前运动环境判断。
- [命中与结算](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L81-L94)按一次施法中的目标摘要累计有效攻击。[单摘要探针](../acceptance/evidence/captain/experiments.json#L393-L410)显示初始 0 / 1 / 2 次分别变为 1 / 2 / 3，第三次致死。三连和四炮即使分时显示，每个正伤害目标每次施法仍只加一次。当前[抽值与眩晕](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L120-L160)按产品规则处理，迷惑可以沿用控制和死亡过滤。爆炸按着点当时的实例单独选敌，不能改写玩家正在进行的另一轮攻击。

### Boss 战

- [会话入口](../../projects/boss-battle/systems/boss-map/game-session.mjs#L271-L279)先检查 `skillSet.buttons`，需参照[拳手预设](../../projects/shared/avatar-presets/brawler.mjs#L62-L72)保留普通形态的四键入口，受理时再按当前形态解析。[输入](../../projects/boss-battle/systems/boss-map/map-input.mjs#L6-L46)与[逻辑帧](../../projects/boss-battle/systems/boss-map/runtime.mjs#L175-L249)要把松开带到模拟，保留零 tick 时到达的短按，保证同帧转向和松键的朝向在两端一致。设置和招式表分别由[绑定与身体切换](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L19-L80)、[角色载入](../../projects/boss-battle/systems/boss-map/skill/loadout.mjs#L23-L41)消费。当前通用驱散将非普通形态复原，通用切身会替换特效表。建议船长独立处理，保留已有炮弹、爆炸和伤害反馈。
- [攻击请求](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L175-L188)读取节点行数或 `attackCount`，需要明确枪炮行数。沿用[目标生命标识](../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs#L27-L65)和多框去重。[合成样本](../acceptance/evidence/captain/experiments.json#L251-L321)把 8 个各带两框的目标送入原锁定器，迷惑、投弹、重炮分别选 3 / 6 / 6 个。全体换代后旧命中均为 0。右向迷惑在 X=20 命中、250 排除，重炮在 10 命中、400 排除，投弹以 X=200 为中心时在 150 命中、250 排除。这里是 1 px 样本的产品边界。
- **双鱼王必须补表。** [现有来源表](../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs#L1-L17)对[五个新攻击 ID](../acceptance/evidence/captain/experiments.json#L243-L250)全部抛出缺失错误。建议将 `5201004 / 5210000 / 5201002 / 5221007 / 5221008` 作为物理来源接入。武装自身没有伤害。保留[物理免疫 140、魔法免疫 141、黑暗、场景与部位](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L339-L411)的现有约束，控制只给允许的对象。沿用现有抽值和扣血批次，不额外再乘原版百分比或行数。多行反馈不能让已关闭的手臂或阶段重复扣血。
- [表现](../../projects/boss-battle/systems/boss-map/skill/skill-presentation.mjs#L14-L72)和[预算](../../projects/boss-battle/scripts/skill-budget.mjs)按四弹、六体命中、未消失的前一轮数字、投弹与切船重叠验峰值。旧的单弹对象或隐士专用槽位不能直接作为船长容量。包体按现有提示线复测，研究阶段不调整阈值。

## 六　复核与实施门槛

从仓库根目录运行下列命令。需要本地 `source-assets/cms079`、项目固定解析器、Python 的项目解析依赖、Node 24，以及[参考工程约定](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)所列的两个干净检出。默认只读比对，显式 `--write` 才重建同目录证据。脚本不下载文件，不保留导出的图片和音频。

```powershell
python -B -X utf8 docs/acceptance/evidence/captain/verify.py
```

[verify.py](../acceptance/evidence/captain/verify.py)核对固定解析器、WZ 清单和参考提交。[cms079.json](../acceptance/evidence/captain/cms079.json)记录原始摘要，[levels.csv](../acceptance/evidence/captain/levels.csv)含 7 项技能共 150 级，[frames.csv](../acceptance/evidence/captain/frames.csv)含 109 条技能画布、180 条船体图层及 1 条弹药样例。技能画布按主轨道采集，未展开双弹的 `CharLevel` 变体。[references.csv](../acceptance/evidence/captain/references.csv)记录 85 个源码窗口、可用的起止指令地址及统一换行后的 SHA-256，便于逐项重查。固定版本为 [GMS062 e7e4ca7](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be) 与 [OpenMS 07994de](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8)。

脚本在临时目录提取带枪角色，再由 [probe.mjs](../acceptance/evidence/captain/probe.mjs) 编译动作并调用项目和参考模块。[experiments.json](../acceptance/evidence/captain/experiments.json)保留基线时期的绑定失败和来源表缺失。脚本继续逐项比对原角色样本与 OpenMS 结果，并把产品侧验证与[接入后快照](../acceptance/evidence/captain/integrated.json)对照。普通重复 ID 仍会被拒绝，显式继承 North 在两端通过。双鱼王的五个攻击来源均验证为物理。

| 阶段 | 下一轮可执行的验证 |
|---|---|
| 共享预设与 X | 普通 → 武装 → 普通，长按 X、受伤、超时、驱散、换图、死亡重开、切回旧存档。检查船体遮挡、左右镜像、武装后仅两肩键变化和旧职业无回归 |
| 四个肩键攻击 | 地面、空中、全水、局部水、绳梯、趴下。左右分别测身后、贴身、越过 10 / 20 / 50 / 65 及射程边缘、目标死亡换代、全 MISS 和无目标。三连与急速射只锁一个，重炮多体各一次 |
| V 蓄力 | 两形态分别测同帧轻点、250 / 500 / 1000 / 1500 ms，蓄力时移动、转身、切换、失焦，松开后立刻切换。检查一枚、一爆、一次结算和媒介差异 |
| 双产品 | WT 普通怪三次有效施法、冻结或眩晕结束、跨图清理。BB 甲板、扎昆、闹钟、双鱼王，逐一检查免疫、部位关闭、召唤物、血条、声音、资源重叠与包体 |
| 079 实机补证 | 同装备同攻速录输入、船体姿势、出膛、命中、扣血、数字、下一次可输入及音轨。优先看三连贴身是否改招、舰炮首发与弹间距、重炮穿透时序、船上和水下投弹碰撞，以及空中上船与开炮限制 |

建议先做共享形态、绑定和船体试装，再接枪炮锁敌与时序，最后加入投弹和两款产品的完整回归。已有证据足以确定实现边界，所有标注为候选的手感参数保留可替换入口。
