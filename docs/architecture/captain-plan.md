# 船长实施计划

基于 `4d56bcd62` 的[资料考证与探针](captain-research.md)。第 1 至 4 节保留实现前的需求和方案，已采用的行为与复核方法见[实现记录](#5-实现记录)。

## 1. 用户已确认的操作与伤害规则

| 按键 | 普通 `normal` | 武装 `armed` |
|---|---|---|
| LB / Q | 迷惑射击 `5201004` | 急速射 `5221007` |
| RB / E | 三连射杀 `5210000` | 重量炮击 `5221008` |
| East / X | 登船 `5221006` | 主动解除 |
| North / V | 投弹攻击 `5201002` | 继续用同一技能 |

X 每次新按下切换一次，松开和长按不重复切换。保持武装，直至手动解除。保留 LT / RT、移动、跳跃、拾取、解除异常和其他职业的操作。

**伤害计算沿用两款产品现有规则。** MSC 传递目标、段数和时序。079 技能伤害百分比仅作考证，武装和投弹蓄力均不增加伤害倍率。

- **世界旅行**　沿用现有逐行抽值和有效攻击计数。同一次施法对同一只普通怪只要有正伤害就累计一次，全 MISS 不累计。第三次有效攻击致死。验收时，满血普通怪只中一轮四发急速射，计数应从 0 变为 1。
- **Boss 战**　沿用现有伤害上下限、命中和免疫判定。三连射杀抽取 3 行，急速射抽取 4 行，每批按实际伤害之和扣血一次。验收时固定上下限为同一数值，全命中且无免疫时，四发总伤害应等于该值的 4 倍，分时出字不再扣血。

下文其余选择均为首版建议。两产品共用 `captain` 预设，使用满级技能的发数、范围和控制参数。原版武装的破船、耐久冷却、时限和防御加成不接入本次玩法。装备和弹药作为预设内容，不增加背包消耗。

## 2. 先做 MSC 和共享预设

**职业与资源。** 在[预设构建](../../projects/shared/avatar-presets/loadouts.mjs)和[职业设置](../../projects/shared/game-settings/avatar-settings.mjs)增加船长。保留旧 ID、默认值和存档结构。提供普通角色和船上角色两套可用动作，登记 5 个攻击 ID、1 个切换 ID。双弹射击只作为三连的前置与共用音效来源。提取枪、船体、技能轨道、锚点和音效时复用共享资源去重。雷明顿 `1492010` 只做已试编译的样例枪。

**形态与绑定。** 仅使用一个当前形态决定身体和键位，避免布尔标记与画面分离。[绑定对照](../acceptance/evidence/captain/experiments.json#L211-L242)显示现有 [bindPlayerSkillSet](../../src/simulation/skills/player-skill-set.mjs) 会拒绝跨形态重复 ID。建议让武装形态显式继承普通形态的 North，解析时复用普通投弹定义和技能 ID，校验两种姿势都可用。普通攻击的重复 ID、跨键复用、缺动作、缺取消键仍须报错。保留拳手 `morphId` 路径，船长用独立的船体资源引用，按形态名解析。X 受理后同时切换身体、两肩键和接触数据，清除旧肩键连发。换形前已经发出的物体继续飞行。

**船体。** 先在共享构建期按 `1932000` 的逐帧 `navel` 排列后船、坐姿角色和前船。优先试编译成可复用的角色动作，复用[现有身体投影](../../src/presentation/projection/contact/body-visual-plan.mjs)。检查朝向、遮挡、接触框和受击高度。`cannon` 用 6 帧 780 ms，`torpedo` 用 12 帧 990 ms，角色的单帧同名动作不能替代船身。船上投弹先保留坐姿和船体，叠准备效果，另测发射高度。绳梯和坐下无同名船帧，必须给出可显示的回退姿势，避免缺帧或自动下船。

**投弹。** 处理 V 的按下、持续、松开、取消四种情况。新按下开始计时，松开按当时位置与朝向创建一枚炸弹。同一逻辑帧内按下再松开仍产生一次最短投掷，按满不自动释放。普通按键重复不能启动第二次蓄力，失焦、换图和重置清空未完成蓄力。X 切换本身不应消费 V。以 [OpenMS 平面探针](../acceptance/evidence/captain/experiments.json#L587-L734) 的 30–1000 ms 和首次触地爆炸为试配，空气与水下分开推进。20 ms 业务帧内保留 30 ms 物理步的余量。着点出现时再按 X±50、Y−50 至 +20 范围取最多 6 体。投弹可与后续枪炮同时在途。

**枪炮与命中。** 新增枪炮发射计划，复用[射线](../../src/simulation/skills/ray.mjs)和[目标锁](../../src/simulation/skills/projectile.mjs)。[隐士投掷](../../src/simulation/skills/throwing.mjs#L84-L106)自带 120 ms 间隔、拳套音效、近攻与分身语义，维持原样。把角色忙碌时间、发射偏移、飞行时间和每行反馈间隔分别记录。

| 技能 | 首版选敌和结算 | 表现试配 |
|---|---|---|
| 迷惑射击 | 右向 X 20–250、Y −80 至 +30，左向镜像。最多 3 体，各 1 行，正伤害且能控制时眩晕 4 秒 | `fake` 首次换姿 90 ms 作为试验节点，无独立枪弹 |
| 三连射杀 | 前方射程 350，锁 1 体，3 行 | 90 / 330 / 570 ms 发射 |
| 急速射 | 前方射程 400，锁 1 体，4 行 | 180 / 300 / 420 / 540 ms 发射 |
| 重量炮击 | 前方 10–400、Y −80 至 +20，最多 6 体，各 1 行 | 600 ms 发射一枚贯穿炮弹 |

三连或四炮各只产生一轮攻击。建议以首枚到达为同一目标的结算点，一次生成完整伤害行，按发射间隔依次显示。重炮每个目标按沿线到达结算一次。目标死亡、换代或阶段关闭后不补锁。每轮独立保存场景、施法序号、发射位置与方向，多个在途对象不能共用一个可覆盖的弹道槽。以上时序属于产品试配，证据分级见[枪炮考证](captain-research.md#三连射杀与舰炮)。

## 3. 双产品改动

| 改动 | 世界旅行 | Boss 战 |
|---|---|---|
| 预设与身体 | [form-plan](../../projects/world-travel/systems/adventure-map/presentation/combat/form-plan.mjs#L158-L209)保留两种形态和各自动作。当前扩展职业被固定为普通形态。补接船体、接触与换图恢复 | [会话](../../projects/boss-battle/systems/boss-map/game-session.mjs#L271-L279)保留普通四键入口，[playerBodies](../../projects/boss-battle/systems/boss-map/skill/loadout.mjs#L25-L36)按当前形态切换船体。单独处理[驱散与切身](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L57-L80)，不让武装被驱散或清掉在途效果 |
| 按住与松开 | [受理](../../projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs#L37-L48)补 V 松开，保留侠盗 North 和原连发逻辑 | [输入](../../projects/boss-battle/systems/boss-map/map-input.mjs#L6-L46)保留 V 的松开顺序，解决零逻辑帧短按。与 WT 统一松键朝向 |
| 伤害与表现 | [攻击状态](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L219-L250)推进独立在途队列。[结算](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L81-L94)按施法与怪物实例合并正伤害摘要，一轮只累计一次。沿用第三次有效攻击致死。[反馈](../../projects/world-travel/systems/adventure-map/combat/player/attack-feedback.mjs#L71-L113)读取每招行间隔 | [技能运行时](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L175-L188)明确写入行数和目标上限。[原结算](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L339-L411)保留逐行抽值、每批总和一次扣血、免疫和部位去重。五个攻击都要补进[双鱼王物理来源表](../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs) |
| 地图 | 陆地和实际游泳地图分别测。换图只延续形态，清空旧蓄力、锁、弹道与连发 | 扎昆地图含禁骑位，允许船长战斗形态。甲板单独检查迷惑的技能准入。双鱼王地图为 `swim=0`，不替代 WT 水下验证 |

## 4. 实施顺序与验收

1. **先打通两端选角与切船。** 两端同时验证 X 长按、二次按下、旧存档、跨图和驱散。先做坐姿、炮击和投弹预览，确定船体在现有渲染路径中可用。
2. **再接四个肩键攻击。** 同一目标验证三连、四炮的行数和 HP 或次数变化。覆盖空放、贴身、身后、范围边界、换代、免疫、Boss 部位与可控小怪。两端均回归隐士三连和多重飞镖、拳手切换、侠盗 V。
3. **最后接投弹和在途重叠。** 测同帧轻点、250 / 500 / 1000 / 1500 ms、转身松键、切船、失焦、斜坡、平台和水下。验证一枚一爆，混合射击不丢弹、不重复结算。
4. **打包验收。** 按[技能测试计划](../acceptance/skill-test-plan.md)运行相关共享用例和两端浏览器验收。WT 选地面与全水地图，BB 覆盖甲板、扎昆、闹钟和双鱼王。核查声音、数字、图层残留、离线资源和[现有体积提示线](../../projects/boss-battle/README.md#L166)。研究探针中的旧绑定失败和物理来源缺失应转为成功回归。

**可以开始的部分**　技能身份、键位、船体来源、攻击段数、范围、控制、状态归属和双产品接口均已明确。

**仍需实测的部分**　079 的贴身三连是否改为近攻、攻击速度如何影响出膛与出字、重炮各目标实际扣血时点、船上投弹姿势及投弹碰撞。首版建议不添加自动转身、贴身禁用或近攻替代技。登船和舰炮先允许地面及水中，陆地跳起时暂不发起，手动下船独立于登船条件。以上均可独立校准。

## 5. 实现记录

两款产品在角色列表末尾加入 `captain`，沿用既有存档和默认角色。按第 1 节的键位施放。普通与武装切换由 X 的新按下触发，没有耐久、倒计时或自动卸船。换图保留船体，清除旧场景的蓄力和在途物体。船上 V 通过 `inherit` 复用普通形态同一键位的技能定义，X 切换不消耗正在蓄力的 V。释放后再换形也不撤回已经抛出的炸弹。

- [共享预设](../../projects/shared/avatar-presets/captain.mjs)初版采用雷明顿 `1492010`，现用[装备配置](../../projects/shared/avatar-presets/captain.json)中的 `1492018`。船体 `1932000` 以角色坐姿和船体锚点合成。武装时可走动与跳跃，不能抓梯子或绳子。X 下船后恢复抓取。V 蓄力时保留船体的实际移动动作，头顶显示 CMS079 的 `KeyDownBar`。投弹出手占用 300 ms。相关[移动和蓄力考证](charge-skills-research.md)记录了依据与版本差异。枪炮按第 2 节的试配时序发射，无自动转向和贴身替代技。
- 迷惑射击的旗子和三连射杀的火光共用枪口定位。构建时按出手时刻取角色姿势，从武器的 `muzzle` 挂点将[原始特效帧](../acceptance/evidence/captain/frames.csv)的原点换算到角色脚点坐标系。当前武器在 90 ms 出手帧朝左时，枪口相对脚点为 `(-49, -25)`，已包含动作位移。朝右时渲染器镜像整个特效。子弹、命中和船上技能保留各自的定位规则。
- [共享弹道](../../src/simulation/skills/captain.mjs)将蓄力限制在 30 至 1000 ms，按住到上限后仍等松键。以当前朝向出手，30 ms 步进，首次碰到地形时爆炸，6 秒内未碰撞则清理。每个角色最多同时保留 8 个投弹和爆炸效果。丢失按键状态、进入菜单或换图时取消未释放的蓄力。
- [世界旅行验证](../../projects/world-travel/test/captain-combat.mjs)覆盖陆地 `200010000` 与全水地图 `230030200`。两地都可登船、投弹和使用舰炮。对同一目标连续三轮急速射共显示 12 行，命中计数依次为 1、2、3，第三轮致死。全 MISS 维持原计数。
- [Boss 战验证](../../projects/boss-battle/test/captain.mjs)覆盖甲板、扎昆、闹钟和双鱼王。固定上下限验证三发和四发，命中时沿用原有逐行抽值和一次扣血规则。伤害数字超过显示容量时排队。双鱼王将五个攻击识别为物理来源，武装不会被驱散。
- [兼容性验证](../acceptance/evidence/captain/integrated.json)保留原来对重复技能 ID 的拒绝，新增跨形态同键继承、松开投弹与物理来源的断言。原版倍率不进入产品伤害计算。

**松键处理。** 输入层先发按键状态，再单独发松键事件。两次投递之间可能隔着一次或多次游戏更新。两端在北键从按住变为松开时先结束准备姿势，暂存本次蓄力起点。只有配对的松键事件才投出炸弹。下一次按键状态或场景切换会丢弃未配对记录，失焦不会自动出手。

**资源与体积。** [船体合成](../../projects/shared/avatar-presets/compose_captain.py)将 39 张船体图片合到 1 张图集。合并前后 12 个动作共 73 帧的像素、原点和时长逐一对照一致。世界旅行的技能预加载上限仍为 256 张，迁移测试仍使用原 16 KiB 增量上限。[NPC 目录生成器](../../src/presentation/components/ms-npc/scripts/catalog-source.mjs)在紧凑模式下复用相同的资源版本字符串。固定目录测试逐项校验解析后的数据和重新生成的源码。

## 6. 复核入口

先按产品构建流程生成世界旅行安装包和输入报告，再构建 Boss 战。以下命令从仓库根目录运行。

```powershell
python -B -X utf8 docs/acceptance/evidence/captain/verify.py
node --test tests/regression/captain.test.mjs projects/world-travel/test/captain.test.mjs projects/boss-battle/test/captain-controls.test.mjs
npm run test:migration
node --test --test-name-pattern="NPC catalog" tests/delivery/delivery-contracts.test.mjs
npm --prefix projects/world-travel run test:avatar-presets
node --test projects/world-travel/test/settings.browser.test.mjs
node --test projects/boss-battle/test/initialization.test.mjs projects/boss-battle/test/pianus.test.mjs
node --test projects/boss-battle/test/settings.browser.test.mjs
```

## 7. 首版验收

| 范围 | 实测结果 |
|---|---|
| MSC 与兼容 | 船长及相关回归 57 项、迁移回归 254 项通过，组件生成文件与源码一致。资料探针对照通过 |
| 世界旅行 | 两次生成安装包字节一致。271 张地图、36,856 个地图组合通过成本审计，单场景技能图像峰值 255 张。安装包职业验收 9 项通过，完整浏览器测试覆盖八职业双向切换、六个技能、暂停与离线重进 |
| Boss 战及会话 | 初始化、输入、设置、战斗和双产品会话测试共 320 项通过。另有 2 项浏览器测试通过，覆盖手柄、键盘、触控、旋转与离线重进。非音频预算计入 76,272,281 字节，低于 80 MiB 提示线 |

本次本地构建因系统盘空间不足，将世界旅行的大型中间数据和地图中间包写到另一磁盘，保留原有校验和最终安装目录。测试组有交叉，计数不相加。

**暂停与失焦复测。** Boss 战在恢复后的首个逻辑帧受理新输入前清除旧蓄力。以先蓄力 800 ms 为例，恢复后不重新按下 V 就不投弹。立即短按时，水平初速绝对值为 18 px/s，重新蓄力 300 ms 时为 180 px/s。两种途径都经过[场景回放与发布失败重试](../../projects/boss-battle/test/captain.mjs)，另有[输入测试](../../projects/boss-battle/test/captain-controls.test.mjs)检查尚未执行的按下事件和其他职业的 North 操作。

产品回放只能证实本项目的行为。贴身处理、发射与结算时刻、船上投弹动作和投弹轨迹仍可用 079 同版实机录制校准。
