# MSC 怪物还原复核　P1–P17 与 49 项裁定

**历史基线**　本文记录 r6 的分类和建议。先见 [r7 实施记录](implementation-r7.md)，最新结果见 [r8 全部编号与验收](implementation-r8.md)。

**结论**　已有代码或定点通过，只能说明对应路径存在。本次确认 **5 条有可复现缺口，3 条缺少行为且触发待证，10 条有更具体的还原方案可做对照，23 条已有路径但细节待证，5 条按现有口径只差验收**。另 3 条以已确认产品行为为主，单列核销。合计 49 条。按编号内最需要处理的子项归类，每条只计一次。数量不代表还原百分比。

复核基于 `9efdcadf8` 加工作区变更、WT [r6 两个安装包及 BB 最终内容包](implementation.md#本地候选及验证范围)。[总计划](../../../architecture/mob-fidelity-plan.md)规定能力和验收范围，[原裁定表](../../../architecture/mob-fidelity-decisions.md)保留每条的 079、062、OpenMS 初始依据。下方结论补充后续复查，以原编号对齐。[模板清单](template-census.csv)的“核对说明”是实施前基线，例如“落火未播”已经过时。**原 9 个表现槽没有重新变成缺口，15 项已接入也不等于相关子行为全部完成。**

| 读取范围 | 原生图／场景 | 原生放置／预留槽 | 含后继模板 | 普攻 | 主动槽 |
|---|---:|---:|---:|---:|---:|
| WT 默认 | 193 / 271 | 4736 | 126 | 68 | 32 |
| WT 含 M11，包含默认 | 369 / 505 | 11947 | 207 | 85 | 50 |
| BB 甲板、祭台、时间塔、洞穴 | 4 | 81 | 26 | 39 | 53 |
| 两产品并集 | — | — | 233 | 124 | 103 |

只对已收录内容计数。103 槽共用 74 个技能等级。本次从安装记录统计，另对照 079 本体槽。跨图技能以模板和源槽去重，包含额外绑定及后继。未收录的 4 型普攻、只有画面而无技能槽的动作不记作漏做。

| 主要状态 | 条数 | 原裁定编号 |
|---|---:|---|
| 可复现的实现缺口 | 5 | 09、37、42、43、49 |
| 行为未实现，触发待证 | 3 | 39、40、48 |
| 可以对照实现 | 10 | 11、12、15、16、18、21、23、24、38、47 |
| 当前只差验收 | 5 | 01、08、36、45、46 |
| 已确认产品行为 | 3 | 19、34、41 |
| 已实现，细节待证 | 23 | 02、03、04、05、06、07、10、13、14、17、20、22、25、26、27、28、29、30、31、32、33、35、44 |

**单独回看上一轮以外的 33 条。** 扣除上一轮 15 项及更早确认的 34，仍有 13 条具备不同程度的实施机会。09、37、42、49 有具体缺口。39、40 可分离触发条件先做基础支持。11、12、21、23、24、38、47 已有更具体的对照方案。上一轮 15 项内也要追踪 43 的 WT 漏延时，15、16、18 的运动和脱战分支，48 的条件对白。其余项目详见后表。

## 一、未完成及可以先做的部分

### 09　两段多帧动作实际只显示第一帧

- 079 白外星人司令 `4240000/stand` 共 13 帧，前五帧为 200、150、200、150、500 ms，后八帧缺值。WT 两包均有 4 图 9 个放置。青蛇 `2130103/move` 三帧均缺值，含 M11 有 19 图 163 个放置。
- [编译器](../../../../projects/world-travel/systems/adventure-map/content-build/map-simulation-plan-build.mjs#L39-L50)在循环帧含空时长时选择 `freeze-first`，两包记录和[采样](../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs)均可确认。司令连有明确时长的后续帧及变化的身体框都无法轮到。
- 建议只给两动作的空缺位置使用标明来源的 [062 120 ms 回退候选](../../../../projects/boss-battle/research/bosses/PRE-INTEGRATION-VERIFICATION.md#L46-L58)，保留已给时长。候选周期分别为 2160 和 360 ms。同步身体框、接触、选敌、镜像和快照，验证帧切换与移动落点。OpenMS 的静态预览不能证明运行时应冻结。
- WT 其余缺时长为 50 个单帧 jump、20 个单帧 stand、蓝刺豚 attack1 八帧和潜水企鹅 die1 一帧。前两组无需凭空续帧，后两组已有 100／120 ms 采用值。BB 座钟 skill2 的 70 ms 和攻击主轨两端的 90 ms 同样仍待证。不要一律改成 120。

### 37　BB 两个同技能施放者的初动特效相互覆盖

在祭台实包取两只 6130104，分别放在 X=0 和 X=100，同步施放 110/1。[定点对照](audit-buffs.mjs)中，两个来源的 effect、mob0 共排入四条，实际只显示后一来源两条。两个受益者的持续图标都正常。[显示入口](../../../../projects/boss-battle/systems/boss-map/boss/spells.mjs#L314-L370)以相同轨道标签建立 Map，后写覆盖先写。[既有单源用例](../../../../projects/boss-battle/test/initialization.test.mjs#L4004-L4024)无法发现此情况。

建议按场次、施法者代次、施法序号和轨道区分初动实例。保持受益者图标去重，单验同拍、错开一步、其中一个来源提前死亡和发布重试。这里只确认初动显示丢失，没有证据表明增益数值结算缺失。

### 42　BB 帕兹分裂首步依赖槽位顺序

[实包复现](audit-split.mjs)让 6400004 在 (0, −300) 的死亡动作只剩 20 ms。把目标固定在 (400, −220)，只交换配对的实例和槽位遍历顺序。两次都从 5000 走到 5020 ms，都生成两只 6300004。

| 遍历 | 出生时刻 | 该步两只子体各自的动作年龄 | 各自的脚点 | 战斗随机状态 |
|---|---:|---:|---|---:|
| 原顺序 | 5020 | 20 | (0.24, −299.76) | 2406627700 |
| 反序 | 5020 | 0 | (0, −300) | 123456 |

[战斗循环](../../../../projects/boss-battle/systems/boss-map/boss/boss-runtime.mjs#L37-L53)遍历中发生[分裂填槽](../../../../projects/boss-battle/systems/boss-map/boss/spells.mjs#L273-L291)。建议只推进步初已存在的那一代实例，新子体统一按年龄 0 发布，下一步再走移动和选招。先消除顺序差异，另证出生当步可碰、可选、可攻击的资格。不要把此问题重复算到 45。

WT [四组死亡后继](succession.md)则已按 die1 结束后首步生成，依次 2480／1020／600／1020 ms。079 的实际可见时点、落点、首个可交互时点和目标继承仍待证。

### 43　WT 6 号召唤特效漏掉父延迟

079 `200/27 → 4230116` 指向 `Effect.wz/Summon.img/6`，父节点 `delay=800`，另有 8×100 ms。WT [编译](../../../../projects/world-travel/scripts/m10/prairie-mobs.mjs#L15-L24)只保留帧时长，[显示](../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs#L119-L129)直接从出生年龄 0 起播。按 [062 独立计时和 BB 5 号已采用解释](bb-restoration.md)，建议把 6 号画面从 [0,800) 调整到 [800,1600) ms。只改画面时钟，不推迟生成或改变施法计数。验 780、800、1580、1600 ms 及父子提前退场。

BB 11 槽的 5 号已等 660 ms 后播放 12×90，另 6 槽和 WT 200/77 的 1 号无父延迟，帧长 4×100 仍为候选。WT 持续跟子体，BB 锁出生点。[062 到点取坐标][birth]还容许“到延迟结束时才取点”的解释。编号映射、锚点、严格超过还是达到、离图恢复时剩余画面均需单独核对。

### 49　两份真实音效数据可恢复，一条断链有唯一大小写候选

[原档探针](audit-source.py)核对了两段 WAVEFORMATEX，格式号 1、双声道、44100 Hz、16 位、每采样帧 4 字节。内存 WAV 封装再读出的样本逐字节一致。当前[提取](../../../../projects/world-travel/scripts/test-hub/extract-audio.py#L48-L75)按文件魔数识别，[打包与校验](../../../../projects/world-travel/scripts/test-hub/audio-content.mjs#L53-L72)假定 MP3。

| WT 事件 | 证据 | 处理建议 |
|---|---|---|
| 6130200/CharDam1 | 97904 字节、24476 个采样帧、档内 555 ms，14 个放置 | 按原参数封装，接入资源格式、预加载和实际命中播放 |
| 8141300/Die | 189928 字节、47482 个采样帧、档内 1076 ms，27 个放置 | 同上，验死亡只播一次 |
| 6230300/CharDam1 | 原链接 `../6130200/Chardam1` 仅大小写不符，有唯一候选，12 个放置 | 前项可用后按单条映射修复，记录原路径，不做全库模糊匹配 |
| 9410051 五条 | 引用 `../9600005/8150100/…` 的层次断裂 | 不能据画面或路径末段直接借用其他怪物音效 |
| 其余 | 含 M11 缺整库 43 条、缺独立动作 13 条 | 保留缺失事实，另查原版复用或事件归属 |

实际键为默认 387/413、扩展 556/620。若两段 PCM 与唯一大小写映射都接通，理论上分别可到 390 和 559。尚未改资源或实听。BB 155 个键为[前次统计](../../../architecture/mob-fidelity-plan.md)，仍需按事件实听。

## 二、确实没做，部分可推进，默认触发仍待证

| 编号 | 现状与证据 | 可以先实施 | 仍需裁定 |
|---|---|---|---|
| 39 限时移除 | WT 11 种、19 个放置，360×1、1200×6、1800×12。BB 左鱼 8520000 为字符串 129600。079 [方法清单][serverRemove]区分检查移除和生成后继。这 12 种均不带 revive 或自爆 | 规范化数字字符串、纳入地图摘要、独立退场原因和可回滚期限，做临界前后对照。当前范围无须等分裂证据 | 秒制只有模拟器旁证。核出生或激活起算、暂停和离图、死姿、超时是否判胜。不能用定时刷新豁免，不能让左鱼超时自动算击败 |
| 40 帕兹自爆 | 6300004 有 action=1、hp=5000，现有普攻与死亡动作各 1260 ms，普攻 480 ms 出手，未配置引爆。079 [独立字段][serverSelf]和 [062 退场分流][self]均不足以证明同一阈值触发 | 保留元数据，分别对照接近、完整非致死请求后触阈、直接致死、父亡和清场。只复用已有动作，避免重复结算 | action=1 的确切含义、是否另有伤害区、触发顺序。阈值取值由 BB 决定，不移植水雷规则 |
| 48 条件对白 | WT 已接入 207 个本体名称，排除 4 个隐藏模板，受击含 MISS 显示 5 秒。8220001 的两个 speak 都未触发。079 直接带动作对白 37 种，35 种有死亡对白，其中 16 种带条件 | 可保留两条数据和气泡投影，分别注入有效条件做对照。使用已有名称、隐藏与退场逻辑，不扩展任务系统 | `die1/speak/prob=100` 能否独立触发，任务 3105 状态 2、宠物 5000020、HP 条件如何组合。062 和 OpenMS 均未定位到判定顺序。5 秒名牌为 [OpenMS 参照](implementation.md) |

## 三、有新增依据的十条还原机会

这些编号已实现部分能力，表中只列可新增或替换的具体分支。先在相同初态和输入下比较新旧结果，再决定是否替换阶段采用值。下文 062 指 [GMS v62 固定检出][g]，OpenMS 指 [固定检出][o]。两者都不能独自证明 CMS079 的行为。

| 编号 | 当前实现与新增依据 | 可以落地的对照及边界 |
|---|---|---|
| 11 地面巡逻 | WT [连续折返][sim]，按错峰 2 秒机会五取一。062 [方向保持][patrol]、[无目标跳跃][takeoff]另有 −1、0、1 的方向和维持计数 | 增加随机停走和转向，按控制决策次数抽起跳。可见 (1000…2999)/90、(800…1199)/90，不能据除数认定每 90 ms 调用。Boss 与召唤物限制另验 |
| 12 追击起跳 | [WT 轨迹预演][jump]按距离、高差、路线和落点筛选。062 [地形组边界][group]与[追高分支][rise]可串联，见下文 | 对照追击计数尚存、双方异组、目标更高、本体 X 严格落在目标组左右界内后模 3 取一。保留可落地检查。这个分支只提出起跳请求，不能据此放开所有跨台或认定必落到目标平台 |
| 15 自由巡游 | 已按组、段、距离与高度选点。062 [先取旧目标意图][intent]和 OpenMS [方向带][oband]、[重选顺序][ostep]与 WT 直接向新点收敛有差别 | 先从旧点生成本步意图，再换点。比较 10 px 分轴方向带内外、刚抵达、第一步和墙边。保留现有分组与随机状态 |
| 16 自由追击 | 60–119 次、相对偏移及重选有实现。[现行积分][sim]是二维速度收敛，OpenMS [水平制动、升力和垂直运动][oforce]分开处理 | 比较玩家突变方向、上方目标、钻入方向带与耗尽转巡游。陆空、水中分别拟合，不能照抄跨版速度。与 15 共用控制器 |
| 18 固定怪脱战 | [WT][ai]对全部固定怪先查 ±1000、±600。062 [固定分支][fixed]按模板 +0x1e8 分流。[计数构建][counter]、[攻击记录][attackdef]及[索引上限][atkindex]支持解释为普攻定义数 | 无普攻 2 种 88 个放置保留半开矩形。有普攻 6 种 145 个放置，对照当前与反向攻击资格。复核距离尚近但攻击不可达、技能或接触仍可达及重锁。复查间隔另证 |
| 21 重复受击 | WT [正结果可重置 hit1][react]，BB 也有重新进入路径。062 [受击前检查][hitgate]、[设置截止][hitset]及[到期清除][hitend]，OpenMS [剩余时间内返回][ohit] | 普通重复受击不重启动作时钟，对照 062 的 0x4e23ef 即 5121007 光速拳例外。只改受击姿势，正伤计次、击退门槛、强控和死亡优先级独立，079 例外全表待证 |
| 23 半径起手 | WT 1 型采用源点圆域，起手和出手各验。BB 双臂已有带符号方向和目标锁定。[062 起手][aim]、[分段几何][strip]、[延时目标][lock]提供方向与先锁目标线索 | 35 条 WT 和 5 条 BB 1 型按内侧、背面、相切、起手后走出比较。保留 [WT 圆域规则][m85]作基线，先对照有向起手与提前锁定。未确认负 r、边缘内缩及容差 |
| 24 投射物瞄点 | WT 19 条 2 型及 BB 甲板 1 条。062 [瞄点][aim]、[延迟前定向][ball]有目标框取点、逆向修正与按 r 延伸线索。WT 在发射时再取目标 | 对照起手锁瞄点、出手取点、跨背和目标离开。保留既有碰撞与防重复处理，未见能推出发射后持续追踪的证据 |
| 38 毒雾 | 079 的 131/1、3、5、7 都有 11 组双帧。WT [横向抽样][mistwt]后只铺底边，BB [等距顺排][mistbb]。062 [131 入口][mist]与[布点循环][mistxy]含横向 35–54、向边缘收窄和纵向循环 | 先共用稳定随机的横向间距、变体及二维区域采样。核宽窄矩形、重叠、转向和回滚。浮点系数待证。只调整视觉分布，不扩大受击区或增加伤害次数 |
| 47 专用图层 | [当前 WT][depth]从出生锚点套地面式。062 [控制类型 3][sort]的常量减去深度基准后为 270100，OpenMS [飞行层][osort]同值。079 [G42 结构线索][g42]尚未闭合归属 | 默认 28 图 455 个、含 M11 共 35 图 653 个自由放置，全部使用地图支撑锚点且实际相对键均不同于 270100。建议同步试算本体、附着轨、命中与可达排序表，比较前景及玩家遮挡。不要直接套用到跳跃地面怪或 BB 固定部件 |

**12 的判断链。** 062 先按组汇总左右极值，组号又写入[支撑对象][foothold]。追击分支取同一组的 8 字节区间，[对应指令][liftjump]支持先看 Y 再看 X，边界相等排除。用组内、左右边界、相邻 1 px、同高和异组做对照，可以区分“有起跳资格”和“轨迹可落地”。

**18 的强制回巢仍未排除。** [既有原档及控制器复核](flight-return.md)支持追击超时、受阻、重选耗尽、恢复合法巡逻及重新取得目标。WT 采用 180000–239999 ms 初值、首次严格超时清理，地面和固定怪持续受阻 2 秒退出。2 秒、重锁门槛和特殊模板仍待证。此次新定位的固定怪分支决定何时失去目标，未给出生位置指令。OpenMS 重生归位不能证明存活怪脱战也归位。应在同台远端、跨台受阻和飞离出生区反复记录第一方向、固定终点、瞬移、重新索敌、攻击恢复及异常寿命。尚无依据强制传送、清空所有状态或重置施放计次。

**47 的分支边界。** 062 的 `−0x3ffbe0ec − (−0x40000000) = 270100`，普通偏移同样算出 29991。OpenMS 的无支撑值 239991 只有单方依据。当前全部自由放置均有源锚点，不能把它们当无支撑样本。079 另有 13 个身体帧带 z，包含 0、1、−1。其作用域与怪物世界层的关系也没有闭合。

## 四、已有路径，当前主要缺原版证据的 23 条

下列每条都有对应实现。右列是能改变现行行为的观察条件。如未取得区分证据，继续保留当前逻辑及证据等级，不把跨版本假设升级成原版结论。

| 编号 | 当前实现 | 仍要证实的边界 |
|---|---|---|
| 02 本体随机列 | BB 三段 1100 ms 后按 100 px 取支撑，五选一 | 横向偏移上界、是否加纵向扰动、同 X 多支撑时的顺序 |
| 03 第 3 臂落火 | 三组选一、四批各 25、子轨 300 ms | 计数是每批还是总量，发射窗口、水平换向与时长扰动。见 [BB 附加轨](bb-restoration.md) |
| 04 第 4 臂雷列 | 700 ms、150 px、六组及主占位 | 抽取与偏移分布、无支撑和边界列，勿与实际攻击列混同 |
| 05 WT 司令散落 | 四批，身体结束后尾轨继续，600 ms 判定一次 | 同 03 的发射与运动假设，另验中断前后一拍。见 [WT 附加轨](wt-tracks.md) |
| 06 WT 飞弹自转 | 200 ms 一周，右正左负 | 原字段单位、正反方向、镜像与初始相位，弹道另见 24 |
| 07 往返播放 | 13 种，贴图、透明度和框同步，端点不重复 | 079 转向时首尾是否重复、切姿重入相位。两段冻结动作另见 09 |
| 10 出场和追击 | 六种 regen，月妙移动追击切 chase | 首次可碰、可选、可攻击是否同拍，停追、受击、重入切姿。旧 [月妙样本](motion.md)的远距脱战条件不代表新控制器 |
| 13 空中受击与死亡 | 受击接管姿势，轨迹仍继续，退场清理 | 同版死亡、强控是否截断速度，分别验上升、落地当步、空中读档和后继 |
| 14 飞行和水中范围 | 496 个陆空、157 个水中自由放置使用地图边界，水中地面怪沿路线 | 原生 rx 是否约束自由活动、缺飞速修正和显式 0 的语义，游泳与飞行阻力分别核对 |
| 17 主动索敌 | 本体六种加后继 7130020，普攻几何或加权距离 | 409/410、122/123 px 已有[边界用例](aggro.md)。遮挡、可见性、目标优先级未闭合。单人不引入网络控制权 |
| 20 主框与附框 | WT 和甲板接触使用附框，选敌主要用主框。BB 部分关卡另有扩展 | [062 接触][rectall]取附框和主框，[选敌路径][rectmain]只取主框。以甲板 8150000 上方只重叠附框处对照，不能直接扩大 WT 选敌 |
| 22 动作占用与中断 | 已区分起手、出手、身体结束、延迟命中和在途弹 | [36 组样本](jump-attack.md)不覆盖所有组合。补证强控、普通击退、致死与出手同拍的先后，以及扎昆延迟命中撤销 |
| 25 多列与预警 | 无放回抽列、无支撑过滤、空隙可躲、同次去重 | 062 [取列路径][pick]与[调度][aim3]有约 2500 ms 的候选门。需比较提前打断再选、落点与随机分布。鱼王 Q14 的实际危险区提示保留 |
| 26 WT 跳避 | 11 条指定 0 型按当步支撑判断 | 062 字段与 jumpAttack 绑定、梯绳及水中例外。不能从该标记推出攻击者自身起跳 |
| 27 BB 双臂跳避 | 第 7、8 臂只在 attack1 查询同一支撑条件 | 1660／800 ms 的站地、起跳对照已通过。字段同版语义、落地和悬挂特例待证 |
| 28 震屏 | 独立于命中，1500 ms 截止，6 px、每 20 ms 乘 0.96 | 062 给出计时候选，振幅、衰减和叠加方式仍缺同版记录。见 [震屏证据](jump-attack.md) |
| 29 首招与轮转 | WT 轮转并独立冷却，BB 依场次。扎昆三阶段首招已有 attack1 | 079 doFirst 五处不能决定后续选招概率、技能优先与目标失效重选。Q11 限定场次保留 |
| 30 技能时钟 | 原九槽首个 20 ms 步释放，8140600 两免疫缺值采用 1100 ms | 分开确认未给、零、正延时。比较施法、目标生效、图标出现及冷却起点。见[技能三源](skill-sources.md) |
| 31 普攻附加 | 紫刺豚实际受击才尝试中毒，主动槽独立抽取 | 疾病概率换算、同拍重复及保护门。三尾狐 124/4 已按本等级运行，不重开数值公式 |
| 32 虚弱禁跳 | M11 122/1 采用本等级 50%、30 秒，禁跳及下跳，解除当步恢复 | 两种施放者、15 图 32 放置已核。禁跳依据 BB 同族行为，仍需 079 角色在地面、空中和控制重叠时的输入对照 |
| 33 重施和上限 | WT 在效同类不刷新，BB 续期且保留最早可解除点 | 状态覆盖、并发上限与优先序。OpenMS 两种上限不能直接照搬，手动解除不要求统一刷新 |
| 35 驱散与驱逐 | 127 撤增益，129 按地图事务驱逐，已起手技能按场次处理 | WT 可移除清单、目标入口选择、驱逐失败保留规则。BB Q3、Q15 适用场景保留 |
| 44 技能子体存续 | WT 按父实例限额，可部分生成，父体死亡清理，在退场的子体仍占位 | 同型多父体、只余一席、父亡、离图恢复及出生表现是否重播。不能用分裂后继代替召唤证据 |

## 五、按已采用行为只剩验收的五条

这里的“只差验收”限定为该条目前没有独立的开发缺口，也没有足以要求另换规则的证据。具体环境尚须复验。

| 编号 | 现有能力 | 剩余验收 |
|---|---|---|
| 01 本体直放 | 三阶段叠加、近透明首段计时、透明度与缩放 | 目标设备核第三帧 2110／1310／1310 ms 与主效果、音效、清场，不重复攻击 |
| 08 画面与行为归属 | 画面链接只复用资源，三个无槽 skill1 不创建新技能 | 同图主被动花怪、8140555 的 noFlip 与逻辑攻击方向分离，换图后保持本体身份 |
| 36 免疫 | WT 互斥计时与图标，按计次规则不拦截。BB 已按物理、魔法和场景拦截 | 核来源、状态附着、到期同拍、转段及重入。没有理由为此重写 WT 判死 |
| 45 BB 召唤归属与胜负 | 甲板独立，祭台跨段保留，座钟清雷，双鱼共池和全灭清场 | 按当前单侧／双侧配置验证竞争、待召、回城与判胜一次。42 的首步及 37 的显示缺陷分别处理 |
| 46 本地一致性 | 有实例代次、场景、施法序号、暂停和失败回滚 | 新旧快照隔离、同帧多来源、切图失败重试、成功清理、重复进退及缓存压力，连同本次发现一起复验 |

### 已确认产品行为单列三条

| 编号 | 本轮不追原版的部分 | 仍需产品验收的边界 |
|---|---|---|
| 19 黑水雷 | BB Q6 小雷上层固定、大雷下层地追。共享[跳跃能力](mine.md)已做隔离对照 | 正式打法验证落层与清场。只有更改关卡决定才需要启用正式大雷跳跃 |
| 34 手动解除 | WT／BB 满 1 秒新按 West，默认 C，优先于拾取。WT 已接入七类 | 真机按键与提示、提前按住、部分解除、同拍新异常、切图失败。单项控制及重施见 32、33 |
| 41 雷与单眼怪引爆 | BB Q4、Q12 确定触发、规避、直接击杀与清场边界 | 验待爆位置、击杀同拍、已释放只结算一次。不得推广到 40 |

[ADR-008](../../../decisions/ADR-008-mob-fidelity-scope.md)的六类产品自定能力不计缺口。另按 [WT 计次与门槛](../../../../projects/world-travel/design/architecture/M8.4-REQUIREMENTS-AND-BASELINE.md#L36-L45)和 [BB 分场决定](../../../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md)扣除直接冲突的子行为。阶段参数、实现成本和缺少录像不能自动变成新的产品例外。

## 六、P1–P17 全部对应关系

P1–P7 是能力，P8–P17 是针对同一能力的取证和验收。下表允许交叉引用，不再次相加。

| 原计划 | 对应裁定 | 按什么标准收口 |
|---|---|---|
| P1 内容与动作 | 07–10、20 | 先解 09 的两段冻结。无技能槽的画面不凭空加招，名称与行为仍查本体 |
| P2 运动 | 11–16、19 | 以停走、异组起跳、分轴飞行三组对照解释剩余位移差异，地形合法性和读档独立验 |
| P3 索敌 | 16–18 | 固定怪按有无普攻分流。遮挡、重锁和强制归位分别取证 |
| P4 普攻与受击 | 20–28、31 | 21 的动作重启先与计次分离，23、24 对照有向起手和瞄准。其他按出手临界验 |
| P5 技能与异常 | 29–38 | 优先消除 37 的初动覆盖。38 比对雾分布，保留 34 和计次约束 |
| P6 生命周期 | 39–46 | 先消除 42 的槽序依赖和 43 的漏延时，再独立确认限时退场、帕兹引爆及子体归属 |
| P7 显示、音效和成本 | 01–07、37–38、43、47–49 | 补资源、并发、出生和声音缺口，分层及对白按各自证据推进 |
| P8 内容准入 | 07–10、39–40、43、49 | 校验动作、技能、出生和声音键。缺元数据、错误时钟与缺素材分别记录 |
| P9 追击姿势 | 10、18 | 沿[月妙三图](motion.md)复核 80/100/520/540 ms、镜像、实际脱战和出招接管 |
| P10 起跳与空中恢复 | 11–14、19、42 | 沿[起跳证据](takeoff.md)复核 60 种跳姿、跨台、墙角、上升受击、死亡和空中读档 |
| P11 索敌和脱战 | 15–18 | 已定点复核 35 图自由怪、七图索敌及六只动态后继。新增两个固定怪分组和重锁边界 |
| P12 跳攻与中断 | 20–28 | 保持相交，只变脚下支撑，出手前后各一步对照。震屏、跳避、接触独立记录 |
| P13 普攻附加 | 31、33、34 | [紫刺豚](ailments.md)和扎昆区分 MISS、保护、同拍重施、先解除后再中异常 |
| P14 状态与免疫 | 29–38 | [九槽](status.md)、虚弱和双臂状态已有路径。加双源同时施放和同拍到期，不再按模板数量推断表现一致 |
| P15 后继与场景 | 39–46 | 对照帕兹成对槽序、各出生画面首末步、父亡、余一席、跨段和判胜 |
| P16 表现与开销 | 01–07、37–38、43、47–49 | 实机检查 106／120 怪、飞行遮挡、同时特效、解码和额外画布、声音及反复进退。既有 Node 采样不能替代设备 |
| P17 版本交付 | 所有生效改动 | 在同一代码状态重组 WT、M11、BB。核新安装、旧包升级、旧快照拒绝、清缓存重进、设备时序和资源释放，分别记录。未发布 |

## 七、这次实际核查了什么

- 校验项目固定解析器及 079 Mob、Skill、Effect、Sound 四档的摘要。对照 233 个模板、原始 103 槽、19 条 200 系召唤和 131 的四个等级。复查 [062][g] 与 [OpenMS][o] 固定提交的相关路径。未取得足以裁定所有时点的 079 同版实战记录。G42、G43、G45–G49 的[静态未决项](../../../../projects/world-travel/research/source-of-truth/gaps.csv)与产品交付分别判断。G44 依 ADR 排除。
- [安装清单统计](audit-coverage.mjs)只读 WT 两个候选和 BB 四场内容。计数与上表一致，含 M11 的 369 张有怪图都有展示和追击版本标记。BB 祭台、时间塔、洞穴分别有 11、2、4 个出生特效槽。
- 当前源码配 r6/M11 数据，复核 [35 图自由怪](check-flight.mjs)、[七图索敌](check-aggro.mjs)、[13 种往返及名牌](check-display.mjs)、[虚弱](check-weakness.mjs)。BB 最终内容包配当前宿主，[双臂四种场景](check-altar-quake.mjs)均通过，另两项观察性探针稳定复现 37 和 42。探针正常退出只表示采样成功，不能当作缺陷已修复。
- 既有 r6 的内嵌脚本早于当前 [WT 启动时钟](../simulation-timing-p0-3.md)和 [BB 启动时钟](../simulation-timing-p0-4.md)改动。当前仍限定 20 ms。未据此断定行为已经改变。以前的候选、[旧设备记录](../world-travel-80-108.md#L78-L81)和当前源码配旧内容的结果，均不足以证明新版本整包交付。未执行全量测试、完整回归、E2E、设备验收、重新构建或发布。

从仓库根目录复查本次新增证据及相关局部场景。

```powershell
$e = 'docs/acceptance/evidence/mob-fidelity'
$r = 'projects/world-travel/dist/mob-candidate-r6'
$b = 'projects/boss-battle/.work/restoration/final-bundle.json'
python -B -X utf8 "$e/audit-source.py"
node "$e/audit-coverage.mjs" "$r/wt" "$r/m11" $b
node "$e/audit-buffs.mjs" $b
node "$e/audit-split.mjs" $b
node "$e/check-flight.mjs" "$r/m11" --installed
node "$e/check-aggro.mjs" "$r/m11"
node "$e/check-display.mjs" "$r/m11"
node "$e/check-weakness.mjs" "$r/m11"
node "$e/check-altar-quake.mjs" $b
```

**建议实施顺序**　先处理五条能独立复现的缺口。十条有进一步依据的行为按地面、自由运动与排序、攻击与雾分组做同输入对照。39、40、48 可并行保留字段并建立可控触发样本，默认行为等证据支持。23 条待证不自动转为开发任务。沿用原 49 个编号，按实际发现和证据更新，验收覆盖所有本次会变的路径。

[g]: https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be
[o]: https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8
[sim]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs#L81-L100
[jump]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-jump.mjs#L104-L159
[ai]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs#L47-L60
[react]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs#L200-L217
[m85]: ../../../../projects/world-travel/design/architecture/M8.5-CONTENT-AND-PRODUCT-DECISIONS.md#L29-L44
[mistwt]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs#L20-L28
[mistbb]: ../../../../projects/boss-battle/systems/boss-map/boss/spells.mjs#L240-L248
[depth]: ../../../../src/content/map/world-order.mjs#L49-L51
[g42]: ../../../../projects/world-travel/design/architecture/M8.2-MOB-RUNTIME-SOURCE-ADOPTION.md#L48-L60
[serverRemove]: ../../../../projects/world-travel/research/result/task055-server-methods.csv#L5822-L5823
[serverSelf]: ../../../../projects/world-travel/research/result/task055-server-methods.csv#L5247-L5250
[birth]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c8974.c#L326-L360
[self]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L3277-L3289
[patrol]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f81c8.c#L16-L35
[takeoff]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f835e.c#L107-L126
[group]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0085fe71.c#L463-L554
[rise]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f835e.c#L129-L160
[foothold]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_008610ec.c#L19-L24
[liftjump]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001fe.c#L663-L737
[intent]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8875.c#L30-L81
[fixed]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8025.c#L22-L86
[counter]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d92df.c#L1786-L1842
[attackdef]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_004e67c9.c#L14-L25
[atkindex]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L120-L156
[hitgate]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L1912-L1936
[hitset]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00173.c#L572-L594
[hitend]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L494-L512
[aim]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L218-L261
[strip]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cbe9b.c#L20-L57
[lock]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L126-L188
[ball]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L202-L270
[mist]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00423ef1.c#L206-L290
[mistxy]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00109.c#L880-L922
[sort]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c6499.c#L16-L25
[rectall]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d5a8e.c#L46-L58
[rectmain]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d528b.c#L50-L56
[pick]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d0ab2.c#L22-L60
[aim3]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L263-L319
[oband]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L199-L208
[ostep]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L247-L281
[oforce]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L292-L359
[osort]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-renderer.js#L251-L261
[ohit]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L750-L776
