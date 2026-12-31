# 箭神四技能原版考证与实现

**世界旅行和 Boss 战都可选择箭神。** 神射手保留箭雨、四连射、推怪和持续射击。箭神用弩，主打脚下突刺、冰控、独立召唤和松手穿透。两者的范围技能同键。

## 操作约定

沿用用户确定的搭配。LT、RT 仍指本项目两侧技能位，实际手柄事件为 LB、RB。升龙弩与箭雨在两个职业里共占左技能位，每次只触发当前职业的一招。

| 槽位 | 箭神 · `marksman` | 神射手 · `archer` | 箭神操作与结算 |
|---|---|---|---|
| LT · LB / Q | [升龙弩 3211004](../../projects/world-travel/research/result/task057-string-data.csv#L22079) | 箭雨 | 向脚下射击，身前身后合计最多六体，贴身可用 |
| RT · RB / E | [寒冰箭 3211003](../../projects/world-travel/research/result/task057-string-data.csv#L22078) | 箭扫射 | 前方先命中一体，再向附近扩散至多五体，可冻普通怪 |
| North / V | [冰凤凰 3221005](../../projects/world-travel/research/result/task057-string-data.csv#L22087) | 飞龙冲击波 | 按一次开启，再按取消，独立攻击至多四体，常驻期间不换键 |
| East / X | [四转穿透箭 3221001](../../projects/world-travel/research/result/task057-string-data.csv#L22085) | 暴风箭雨 | 按住蓄力，松开只射一箭，最多贯穿六体 |

沿用现有伤害机制。排除一击要害箭、即死、固定伤害、蓄力增伤、穿过目标后递增、冰属性倍率和额外伤害行。**蓄力只增加穿透上限**。冰凤凰沿用冰魔兽、强化圣龙的手动开关约定。原有神射手存档仍选中 `archer`。

## 当前实现

- [职业预设](../../projects/shared/avatar-presets/marksman.mjs)和[提取器](../../projects/shared/avatar-presets/extract_marksman.py)绑定 079 弩、姿态、四招图标、动画、音效与装备。世界旅行将 197 帧合并到 58 页，按原点和原始时长播放，满足现有预载上限。Boss 战保留逐帧资源。为守住世界旅行的脚本体积上限，城镇 NPC 权限表沿用[现有紧凑帧编码](../../projects/world-travel/scripts/m9/render-permissions.mjs)，解码后的地图、模板和帧顺序保持一致。
- MSC 的[弩技能](../../src/simulation/skills/crossbow.mjs)、[投射队列](../../src/simulation/skills/throwing.mjs)与[召唤判定](../../src/simulation/skills/phoenix.mjs)共享几何、动作、时序和目标锁。按 20 ms 步长，Q 从起手到命中为 1080 ms，每体独立上冲。E 以首体为中心扩散，副体错开 150–270 ms。两发远近相接时最多 30 个冰片并存，视觉槽与伤害次数分开。E 与 X 贴身可回退为近击。
- V 无自然到期，按下取消或受驱散会撤销尚未命中的轮次。召唤跟随、独立选敌，先检查主人附近至多十体，再验证最近者是否在鸟的视野内。首版采用严格超过 3000 ms 后起手、动作内 1560 ms 结算和 1640 ms 铺冰。普通可控且无冰抗的有效命中，E 冻结 3 秒，V 冻结 2 秒，短冻结不缩减长冻结。Boss 免冻。
- X 按下时进入准备，1200 ms 后循环，轻点可打 1 体，每 400 ms 加 1 体，2 秒达 6 体上限，继续按住不会自动发射。松开后 300 ms 发出远程箭，沿前向距离排序再截取目标。设置界面显示凤凰开关和可穿透数量。失焦、手柄断连和场景重建会撤销未发射的蓄力。
- [世界旅行](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs)仍按 0–200 结算，0 为 MISS，普通怪三次有效攻击致死。只有 E 受 `fieldLimit & 2` 限制。[Boss 战](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs)将四招归入物理来源，沿用战场的 2000–4000、物免与魔免规则，甲板地图为 E 放行。两个产品共用选角和预览，保留各自的状态处理与结算。

### 寒冰箭附加冰光

世界旅行和 Boss 战都从 `3211003/effect0` 读取缩放。前 200 ms 为透明占位，此后 200 ms 冰光从 100% 放大到 200% 并淡出。第 400 ms 撤下此轨，990 ms 的主特效独立播放。冰光沿用单张 75 × 81 图，按世界坐标定位，范围和伤害不随画面放大。

| 从起手计时 | 面左偏移 | 面右偏移 | 绘制大小 | 透明度 |
|---|---|---|---|---|
| 200 ms | (−41, −75) | (−34, −75) | 75 × 81 | 212 |
| 220 ms | (−44, −79) | (−39, −79) | 82 × 89 | 198 |
| 300 ms | (−59, −95) | (−53, −95) | 112 × 121 | 138 |
| 380 ms | (−74, −111) | (−68, −111) | 142 × 153 | 79 |

尺寸、原点、`z0/z1` 与 `a0/a1` 来自 [079 帧表](../acceptance/evidence/crossbow/frames.csv#L33-L34)。[缩放函数](../../src/presentation/components/ms-skill-visual/src/effect-zoom.mjs)依据 [062 Gr2D 与 Shape2D](../acceptance/evidence/crossbow/gr2d.md) 分别计算正缩放两端的位置与宽高，逐分量插值并保留整数翻转补偿。MSC 先按原尺寸裁切，再更新显示矩形，只有带缩放的帧使用该路径。两端浏览器测试直接抽查实际画布的尺寸、偏移和透明度。

**还原边界**　此实现仍缺 079 客户端录屏的逐像素对照。寒冰箭的地形截短、穿透箭的松手相位、冰凤凰的视野与音画相位仍需原版录屏和音轨对照。常驻召唤、蓄力阶梯、冻结时长和伤害规则按本项目设计执行。

下文保留接入前的资料与方案，便于区分原始证据、行为推断和产品取舍。实际行为以本节和[当前自动化结果](../acceptance/evidence/crossbow/implemented.json)为准。

## 证据边界和复核

按[对齐规范](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md#L108-L140)检索了 [claims](../../projects/world-travel/research/source-of-truth/claims.csv)、[evidence](../../projects/world-travel/research/source-of-truth/evidence.csv) 和 [gaps](../../projects/world-travel/research/source-of-truth/gaps.csv)。未找到用四个技能 ID 直接闭合的客户端全链条。保留已有动作、受击和状态缺口。

| 来源 | 复核材料 | 本文采用范围 |
|---|---|---|
| CMS079 直接取档 | [原档摘要](../acceptance/evidence/crossbow/cms079.json) · [120 个等级](../acceptance/evidence/crossbow/levels.csv) · [340 条画布](../acceptance/evidence/crossbow/frames.csv) | 核对五个 WZ 包、23 个解析器文件。技能画布 208 条，其他为身体、弩、残影、弩矢。取出帧、引用、声音散列与时长，未导出原图或音频 |
| CMS079 历史静态材料 | [远攻分派](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L3-L10) · [分派辅助函数](../../projects/world-travel/research/result/atlas/MASS-READING-30FNS.txt#L1320-L1357) | 复核库内转录位置与常数。[定位与摘要](../acceptance/evidence/crossbow/project.json)的 `historical` 使用 LF 归一化片段散列。反编译有不可达代码警告，临时变量、参数及用途须交叉验证 |
| GMS062-RECOMP-REFERENCE | [逐技能分析](../acceptance/evidence/crossbow/gms062.md) · [806 处指令、27 组](../acceptance/evidence/crossbow/gms062.csv) | 固定 `e7e4ca75337fbb9581127614f7de8b6bfa83e4be`。RAW-draft 615 处、RAW-src 191 处。用于解释候选调用点、几何和时序 |
| OpenMS | [行为对照](../acceptance/evidence/crossbow/openms.md) · [离线结果](../acceptance/evidence/crossbow/openms.json) | 固定 `07994de02756356e3e025e3aca9e79433898d2c8`，接入同一套 079 数据调用实际离线模块，步长 30 ms。场景、渲染和播放为桩 |
| 项目对照 | [探针](../acceptance/evidence/crossbow/project.mjs) · [接入前](../acceptance/evidence/crossbow/project.json) · [接入后](../acceptance/evidence/crossbow/implemented.json) | 直接调用 MSC、世界旅行和 Boss 战模块。旧表 `current` 为未接入时的行为，`candidateOnly` 为演算。复用[神射手原档场景](../acceptance/evidence/archer/cms079.json)与[26 个模板](../acceptance/evidence/archer/mobs.csv) |
| PRODUCT-DECISION | 下列“建议”“首版”“候选” | 本项目在原版空缺、资料冲突或用户明确要求下的选择。保留可调参数和对照组 |

不要把[旧索引](../../projects/world-travel/research/result/map/HIT-RANGE-SKILL-TABLE.md#L15-L16)里的近似名称、400 或 120 直接当作技能像素范围。对照目标记录的写入位置，这两个量更符合时间偏移，矩形另取等级数据。

## 079 档案与通用动作

[职业书名和同名对照](../acceptance/evidence/crossbow/cms079.json)为 `300 弓箭手技能 → 320 弩弓手技能 → 321 游侠技能 → 322 弩箭神`。原档另有二转[穿透箭 3201005](../../projects/world-travel/research/result/task057-string-data.csv#L22073)和三转[贯穿箭 3210001](../../projects/world-travel/research/result/task057-string-data.csv#L22076)。X 固定绑定四转 ID。前三个射击技能的 `weapon=46`，冰凤凰独立录有 `alert2`，没有同样的武器字段。

| 079 满级 30 | 原档参数，仅作考证 | 从低到高的关键变化 |
|---|---|---|
| 升龙弩 | MP 28，160%，六体，±210 × ±100 | 1–10、11–20、21–30 级水平半宽 170、190、210 |
| 寒冰箭 | MP 30，140%，六体，±150 × ±100，`elemAttr=i`，`time=3`，`x=50` | 水平半宽在 16 级从 130 到 150。每十级冻结 1、2、3 秒。`x` 的用途未定，不凭该值引入随机判定 |
| 冰凤凰 | MP 100，`pad=500`，`time=200`，`x=3`，`elemAttr=i` | 1 级 113 秒，30 级 200 秒。每十级 `x` 为 1、2、3，四体上限在 `attack1/info` |
| 穿透箭 | MP 33，最大 850%，六体，`invisible=1` | 每十级上限 4、5、6。等级上限与按住时长分开 |

**建议取档样本**　永恒冥雷弩 `1462050`，攻速 6，`attack=4`，`stand=walk=2`，`afterImage=crossBow`，`sfx=cBow`。弩矢 `2061000/bullet` 为单张 37 × 7。配装外观尚可调整。三招射击没有技能级动作名。用武器层、残影和 OpenMS 交叉定位 `shoot2`，身体 `00002000` 五帧为 160、160、250、100、150 ms，第 4 号帧出现残影。项目 [castTimeline](../../src/simulation/skills/cast-effects.mjs)按攻速 6 算得动作 820、普通出手 670。20 ms 步进首次越过 670 是 680，OpenMS 的 30 ms 步进为 690。神射手 `shoot1` 的 800 / 450 不适用。共用同一动作只缩放一次。

**支撑与近攻**　[062 入口](../acceptance/evidence/crossbow/gms062.md)与[079 武器检查](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L121-L176)支持沿用弓的地面、游泳准入，普通跳落和梯绳禁射。OpenMS 单独的姿态检查放行空中。建议 V 起召落地，取消沿用现有控制和就绪条件。升龙弩跳过近攻，寒冰箭按下时、穿透箭松手时检测一次。贴身只执行一次普通近击，禁用冰冻、蓄力奖励和远端特效。趴刺另测。

- 17 组 `crossBow` 对照一致。向左的 `swingT1` 为 (−30,−81) 到 (0,5)，`stabT1` 为 (−30,−26) 到 (0,−10)，`proneStab` 为 (−85,−12) 到 (−20,3)。按原身体帧总长 / 出手候选分别为 800 / 450、750 / 400、700 / 300 ms。弩没有弓的 `swingT3`。近击姿态选择需实测，候选按稳定序号，避开伤害随机流。
- [079 射程转录](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L321-L372)与 062 支持近端初值 65，经站姿近框修正为 30，基线脚点 Y−28。满级远程箭 `3000002` 提供 120，总射程候选为 300+120=420，从人物原点算。OpenMS 取 65。探针用左右镜像的 1 px 靶核对 29、30、64、65、419、420，见 `current.edges`。飞行候选用二维距离 ×1.5 取整，命中用水平差 ×1.5 取整。
- 定步统一从起点算绝对期限，再检测跨越。不要先把出手取整再累计每一段。动作结束不会提前回收在途效果。所有技能每次有效攻击、每个目标只生成一行，单次召唤攻击按独立轮次计算。特效数量与伤害段数分开。

![箭神候选时序，横轴为毫秒，各行起点独立](../acceptance/evidence/crossbow/timeline.svg)

## 四招的判定、表现与差异

### Q · 升龙弩

079 满级字段逐项等于箭雨 `3111004`。从人物脚点向两侧、上下取框，允许重叠身位，六体封顶。[079 目标记录](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L883-L891)对两招写同一基准 +400。结合 062 `7AA5F9`，建议以 670+400=1070 ms 同批命中，定步 1080。OpenMS 在 690 ms 直接结算，留作对照。

[079 表现分支](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L974-L1010)逐体找矩形。宽 w<150 时两侧各扩 `75−floor(w/2)`，例如 49 变成 151。竖向取底边上方 10 到底边。以锁定怪物的这个区域分别向上发射，空放保留人物动作和施放效果。直接套用现有 [rainShots](../../src/simulation/skills/bow.mjs) 时，两只怪只得到一组 3 枚、起点 Y−250，动作还会变成 `shoot1`。

- `effect` 为 12×65=780 ms。无 `ball`。`special/0` 是单张 20×101，未给帧延时。位移 (0,−150)，历时 150，起始 0、间隔 90、每波 3、持续 500 ms。按现有箭雨的计时约定试作，首击期限起 0/90/180/270/360/450 六波，单目标 18 枚，六体共 108 枚、同屏峰值 36。发射基准需录像验证。仅用于预算，不能多打。
- `hit/0` 为 360 ms。`Use` 1733 ms，缺专属 Hit，建议正伤走现有怪物 Damage。每个目标一次受击闪光与数字，按一次结算，禁止按每枚特效发声。

### E · 寒冰箭

[079 首体分流](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L469-L481)和[后续目标](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L880-L891)可对上 062 两次查询。建议复用 [rayContact 与 projectileAim](../../src/simulation/skills/ray.mjs)，从前方近端开始每 20 px 扫一片，半高取片首距人物水平距离整除 4。仅在找到首体后，按**首体瞄准点**平移等级框，保留首体，排除同一对象，再加至多五体。按原场内稳定顺序补选。第二层范围可以伸到人物背后或超过总射程。OpenMS 会按距人物的水平距离重新截六，有挤掉首体的反例。062 `86156F` 存在截短终点、清首体的路径，尚未确定哪类地形参与。首版不把所有平台当墙。

- 无技能 `ball`，先试普通弩矢飞向首体。例取面右瞄准 X=260，`670+floor((260−30)×1.5)=1015`。其余五体依 `首体时间+120+30×i`，i 从 1 起，追加 150/180/210/240/270 ms。六体在 20 ms 步进分别为 **1020、1180、1200、1240、1260、1300**。推荐按原编号排队，途中失效不补位、不压缩后续时间。需实测这些偏移分别属于扣血、飘字或音效，首版可把单体结算和反馈一起排到期。
- `effect` 990、`effect0` 400，后者首帧 1×1 占 200，保留空白。三个 `special` 变体各 300，位移参数 (105,130)，历时 400、起始 150、间隔 90、每波 5、持续 500。[079 特效路径](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L915-L973)跳到共享分支，有 −50 和 −170 修正。先按首体时间、一个扩散区试放，按总窗口可出四波 20 枚。若从首波起再计 500，则为六波 30 枚。不要为每个副体再复制整团。
- `hit/0` 1300，`pos=3`。`Use` 1264，`Hit` 2606。建议一发一次施放，按实际正伤时刻去重触发 Hit，MISS 不播命中。长尾声的并发上限单测。
- 冻结用 079 满级文本的 **3000 ms**。OpenMS 把非召唤的 3 秒翻倍为 6000，另做属性增减伤。建议只沿用 MSC [冻结资格](../../src/simulation/skills/freeze.mjs)，正伤、仍存活、可控、非 Boss 且冰属性抗性不为 I1/I2 才加状态。I3 沿用普通伤害值。近战回退、未命中、致死、无敌和免疫不触发。既有冻结刷新语义保持。

### V · 冰凤凰

079 `alert2` 重定向 `alert` 三帧，各 200 ms。建议按现有召唤在接受时置开关并建实体，人占用 600 ms。`summoned / fly / stand / attack1 / die` 为 500 / 500 / 1000 / 1830 / 450 ms。`attack1/info` 直接给出 `type=1`、`mobCount=4`、`attackAfter=1440`、`sp=(−24,−37)`、`r=270`、`lt=(−100,−60)`、`rb=(100,60)`。这组小矩形用于第二层选敌。

1. **跟随**　复用 [stepSummon](../../src/simulation/skills/player-summon.mjs) 的场景归属、代次、飞行和收尾。建议先取 OpenMS 的背后 60、上方 60、速度 180 px/s，移动播 fly，停驻播 stand，攻击时停跟随。当前飞行的跟随点只偏移 X，与角色脚点同高。新增纵向偏移，支撑层与视觉位置分开，避免高差触发逐帧重置。OpenMS 的 `circle` 样本也只是跟随点。
2. **选敌**　按 062 `5D5C94` 先从主人 ±300 × ±100 内以稳定顺序取至多十体，比较对象到主人距离平方，平局取先者。再从鸟验证唯一首体，失败整轮放弃。`5D5DED` 支持双向 20 px 分片，首版试用鸟 Y−37、近端 37、上限 270、按片扩宽。并测偏移 24 与 OpenMS 的 `sp` 镜像圆判定。确定瞄准点后，以其为中心 ±100 × ±60 再锁最多三体。针对首体消失、同键重生、封闭部位，建议首体失效整轮取消，副体失效只跳过该体。OpenMS 在攻击时重取首体现坐标，保留死亡对象时仍可伤及邻怪。
3. **时钟**　062 的主动路径要求距创建或上次成功起手严格大于 3000，MSC 当前 20 ms 定步首次可在 3020 起手。按 `67CF19–2B` 和 `67CD2A–3F` 候选，起手后 1440 到攻击点，**主副体同在 1560**，1640 放 tile，1830 动作结束。首轮相对创建即 4460 / 4580 / 4660 / 4860。不要套用圣龙逐体 +50。OpenMS 在 1440 直接判定、1830 可接下一轮。在项目探针中仅套用现有召唤、目标 X=10 时于 4460 和 7480 命中，X=110 时因仍按鸟身周围小框根本不起手。新策略需拆出锁定、事件和尾帧。
4. **画面与音频**　`attack1` 的帧 0–4、6–10 引用 `die`，第 5 帧从 450 开始，是 1×1 的 930 ms 空档。`hit/0` 总 1560、`hitAfter=1080`，`hit/1` 为 780，两者 `pos=1`。`tile/0..2` 总长 1080 / 1440 / 1080，`effectDistance=20`。先测底边再下移 100 的视觉框。不可把 `hitAfter` 再累加到伤害或当第二击。`Summon` 引用 `3211005/Summon` 1191，`Use` 引用 `3121006/Use` 2856。建议先在出场播 Summon、独立起手播 Use，来源可证，调用点待听验。
5. **状态与结束**　079 的 `time=200` 属于原版时限。项目用常驻开关，长按不重复，主动取消立刻撤未发生的攻击并播消失，450 ms 在定步上为 460。开关不重排 Q/E。079 有冰属性，062 有共用冰色，OpenMS 冻 4000 ms。079 未闭合凤凰冻结资格和时长，`x=3` 也不能直接换算秒数。建议首版沿用现有冰控资格，凤凰单独配置 2000 ms 作为可调产品值，与 E 同目标时优先保留较长剩余冻结，在新技能写入时处理，不修改旧职业规则。

### X · 四转穿透箭

[079 辅助函数](../../projects/world-travel/research/result/atlas/MASS-READING-30FNS.txt#L1331-L1339)遇 `0x312609` 返回对象第 9 格，[远攻调用点](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L588-L591)保存返回值。062 同用途读取 `+0x24`，与 `ball.delay` 的键有较强对应关系。**首版先测松开后 300 ms 出箭**，身体仍 820。保留 670 的对照，避免把两者相加。X=260 的单体到达候选分别为松手后 645 / 1015，定步 660 / 1020。

- `prepare.action=dash`，准备动画 1200，`keydown` 循环 480。身体 dash 重定向 `walk1/0`，仅 1 ms，弩只有 walk2 层。建议做专用保持姿态，验证武器挂点和遮挡，先保留身体重定向，缺弩层用 walk2 首帧做明示的配装适配。`effect` 500，`ball` 500，必须覆盖最远约 585 ms 飞行，末尾可先保持最后一帧。没有 `keydownend`。`hit.order=1` 下六个变体各 600，先按原穿透顺序每体一个，目标失效不重排。
- 062 可见蓄力参数夹在 30–2000 ms，正文进度逻辑与 1200 ms 准备素材分离，另有蓄力系数、目标序号系数读取。未见蓄力直接控制目标数量。OpenMS 夹到 1000，按伤害缩放，按住 2010 仍等松手。079 文本写穿越后变强。按用户要求，全都不进入伤害系统。
- **首版建议阶梯**　按住 0–399 / 400–799 / 800–1199 / 1200–1599 / 1600–1999 / ≥2000 ms，最多 1 / 2 / 3 / 4 / 5 / 6 体，受等级上限约束。满蓄不自动射，轻点也射一箭。单 Boss 无伤害收益，直接点射即可。进度显示当前可穿透数量，避免暗示攻击力提升。
- 062 为直条，面右时相对人物 `X [30,420)`、`Y [−48,−7)`，左向镜像。跳过 E 的首体与截短，发往最远端，每体按水平距离到达。原路径有先截数再沿方向排序的迹象。现 [planThrow](../../src/simulation/skills/throwing.mjs) 收到 X=380、100、60 且 limit=1 时选 380。为了轻点可靠打最近者，**建议先按前向接触距离、场内稳定顺序排，再按蓄力数量截断**，这是自定义。多框同一实例只占一位。
- 音频 `Use / Loop / Hit` 分别 942 / 702 / 966 ms。按下先试 prepare，持有时接 keydown 与可停止的 Loop，松开止循环、播 Use 和出手效果，逐体正伤触发 Hit。OpenMS 按下同时请求两段，实际相位待比。通用弩音 `Weapon/cBow/Attack` 377、`Attack2` 514，候选在发射开始和可见矢出现时各一次，单独核验与技能音的叠加和优先级。声音文件长度不决定身体或结算期限。

## 接入前的方案与差异记录

### 一、先接共享内容和选角

1. 参照 [archer.mjs](../../projects/shared/avatar-presets/archer.mjs)、[extract_archer.py](../../projects/shared/avatar-presets/extract_archer.py)和 [mages.mjs](../../projects/shared/avatar-presets/mages.mjs)增加独立弩预设、提取器和装备清单。锁职业 322、武器 46、四个 ID、满级、弩的站走与动作。预设按图标、声音、身体资源、技能轨道和版本一起校验。保持原九个预设与默认选择兼容。
2. [record](../../projects/shared/avatar-presets/extract_presets.py#L47-L60) 当前拒绝未审查的 UOL。按[帧表](../acceptance/evidence/crossbow/frames.csv)对白名单引用做有界解析，保留原路径、指向、相对延时、原点、透明帧、z、散列。校验 20 个画布链接和 2 个声音链接。禁止全局放开未知链接。为没有延时的升龙单图和普通弩矢指定静态展示方式。
3. [skill-content.mjs](../../projects/shared/avatar-presets/skill-content.mjs)现有技能音装载 Use、Hit，补可选 Loop、Summon 和停止句柄。区分 `crossBow` 残影、`cBow` 音效。渲染支持逐体特殊区域、弹药回退、六个命中变体、召唤实体和铺地轨道。效果随机数由施放序号、目标序号、波次决定，与伤害随机流隔离。
4. [共享设置](../../projects/shared/game-settings/avatar-settings.mjs)加入箭神描述、四个技能、装备、预览、键位和帮助，补齐角色枚举与保存校验。沿用 [player-skill-set](../../src/simulation/skills/player-skill-set.mjs) 的 normal 四键，V 定义为 summon。探针已验证有鸟和无鸟返回同一组命令。无需主教的 `summonBindings` 或变身。开关高亮、蓄力进度以已提交状态驱动，换角或场景重建时清旧 UI。

### 二、MSC 统一判定和输入

建议在 `src/simulation/skills` 增加独立弩技能规格与纯函数，输出选敌、锁、到期事件和视觉描述。两产品只组装目标视图、提交各自结算，避免各写一份几何和蓄力。

| 现有位置 | 探针或源码发现 | 接入动作 |
|---|---|---|
| [cast-admission](../../src/simulation/skills/cast-admission.mjs) | V 已不可连发，X 作为普通攻击仍会重复 | Q/E 延续按住重复，V 仅按下沿，X 一次按下对应一次真实松开。三种射击复用支撑检查，V 单独准入 |
| [bow](../../src/simulation/skills/bow.mjs) 与 [throwing](../../src/simulation/skills/throwing.mjs) | 套箭雨会从天上落下。新武器在计划中丢失，实测发 `clawAttack / clawAttack2` | 保留武器和声音信息。Q 逐体上冲，E 先选首体再锁副体，X 放开后直条单箭。共用队列、首体瞄准、到期检测和锁身份 |
| [player-summon](../../src/simulation/skills/player-summon.mjs) | 现有双向打分、鸟身小框、attackAfter 直接结算漏掉远敌 | 飞行增加纵向偏移，按定义选主人筛选与鸟视野，保留圣龙、冰魔兽原路径。每轮存首体和副体、瞄准点、朝向与期限，单次发命中和铺地 |
| [skill-timing](../../src/simulation/skills/skill-timing.mjs) 与 [cast-effects](../../src/simulation/skills/cast-effects.mjs) | 旧的逐箭间隔、主教逐体延迟和准备时长会重复计时 | 单独记录结算、命中特效、音效的期限。一个锁至多一次结算，数字由结算创建。先保留原有 MISS 样式和数字位置，再校准闪光锚点 |

**X 的输入合同**　当前 [BB 输入](../../projects/boss-battle/systems/boss-map/map-input.mjs)只缓存按下与 held。探针在一个逻辑步内按下又松开时，得到 `presses=[east]` 和 `held=[]`，暂停会把两者都清空。需要传递有顺序的按下、正常松开、取消原因及输入代次。仅识别 held 变空会混淆释放与失焦。

- 接受按下时开一个序号，锁移动、朝向和占用，按仿真步累积。没有射击、扣血、随机取值或重复消费。用独立蓄力状态，避免暴风箭雨每 120 ms 连发和通用 prepare 必须播满的逻辑。按键重复、忙碌时未接受的按下、恢复时仍按着的旧键都不能补发。
- 正常松开优先复核场景、职业、存活、支撑、封印与控制权。按松开位置选近击或远攻，只消费一次序号。先处理同一步的中止，再处理松开，最后才可接纳新的技能。短于一个逻辑步也能轻点。满蓄保持，禁止未来帧再用旧松开事件。召唤物可在蓄力时独立攻击。
- 暂停失焦、断连、控制权丢失、眩晕、封印、失去支撑、传送、切换角色和离场均结束未释放的蓄力，停 Loop 和 UI。恢复时需重新按下。已正常发出的弹体由队列拥有，换招不截断。旧场景提交、目标死亡重生或实例代次变更时拒绝过期命中。
- V 开关与实体分离。手动取消和驱散撤销尚未命中的轮次，退出实体不再攻击，重新开启产生新代次。两端都可在动作中取消。世界旅行在[输入准入](../../projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs#L38-L47)与[控制校验](../../projects/world-travel/systems/adventure-map/avatar/form-skills.mjs#L58)先挡封印和眩晕。Boss 战[先处理取消](../../projects/boss-battle/systems/boss-map/runtime.mjs#L208-L218)，受控时仍允许收鸟。两端均保持已召实体独立走时。
- [世界旅行抵达](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L78-L87)与[Boss 战过图](../../projects/boss-battle/systems/boss-map/travel.mjs#L117-L118)沿用兼容职业的开关及序号，新场景重建实体和时钟，旧图的锁不带出。真正换角或整局重置清理开关、锁、声音和引用，开关不写永久存档。两产品目前没有玩家扣血死亡链。将来有死亡事件时应撤未射蓄力和召唤，重生时清空临时状态。

### 三、世界旅行

- [构建入口](../../projects/world-travel/scripts/test-hub/form-skills.mjs)和[设置内容](../../projects/world-travel/scripts/test-hub/settings-content.mjs)补预设、资源、图标、预览、十职业清单。[form-plan](../../projects/world-travel/systems/adventure-map/presentation/combat/form-plan.mjs#L119-L197)现按角色硬编码技能上限，未知且无传送/隐身的预设会走龙骑检查。显式配置 Q/E/V/X 为 6/6/4/6，每体一行。V 从 attack1 规范化上限，支持变体和多分支，不能把 X 的 1 ms 身体别名拿来校验 1200 ms 准备轨道。
- [logical-host](../../projects/world-travel/systems/adventure-map/hosts/logical-host.mjs)、[avatar-body-action](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs)和 [actor-tick](../../projects/world-travel/systems/adventure-map/avatar/actor-tick.mjs)接输入序列、蓄力锁与取消。现有 `holdingBow / bowSerial` 服务持续射击。新释放事件进入权威逻辑步，避免一帧多步重复处理。使用现有身体、场景切换与召唤状态通道。
- [player-attack-state](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs)在直接攻击、在途命中和召唤轮次同一步发生时合并独立批次。锁含场景代次、实例和稳定序号。延迟跨越身体结束时保留原技能的序号、目标和朝向。按原顺序推进随机流，拒绝的锁不抽数。
- [resolver](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs)与[反馈](../../projects/world-travel/systems/adventure-map/combat/player/attack-feedback.mjs)补弩命中锚点和近击归属。避免落入 `4111005`。仅合格正伤写入冻结，防止无资格对象因带上 freezeMs 而意外改变普通击退。[怪物状态](../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs#L111-L159)实时反应、快照校验都限 2000 ms，探针对两条路径均测得 2000 通过，2020、3000 拒绝。需同步支持 3000 ms，覆盖恢复与剩余时间倒计时，旧读档保持有效。
- 维持[世界旅行规则](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-policy.mjs)的 0–200、0 为 MISS、普通目标累计三次有效攻击致死。每个目标同一发只累计一次。凤凰单轮另计一次。冰冻不附赠伤害或技能次数，不改原有物品、经验、MP 和弹药规则。
- 已复核 271 张地图，其中 9 张有 `fieldLimit & 2`，22 张游泳。OpenMS 只对 E 使用此掩码，062 的地形截短与地图限制是两个问题。建议首版 WT 依既有飞龙的兼容策略只限制 E，另测水下移动、坡、绳、传送中断和禁用提示。保留按来源单独关闭该限制的能力。

### 四、Boss 战

- [共享装载](../../projects/shared/avatar-presets/loadouts.mjs)登记预设、资源、预览。[地图输入](../../projects/boss-battle/systems/boss-map/map-input.mjs)、[runtime](../../projects/boss-battle/systems/boss-map/runtime.mjs)和[技能运行时](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs)接同一套蓄力与准入，涵盖暂停、击退、技能封印和切换场景。直接传普通投射规格给 BB 时，探针测得离地也获准。若采用 E 的掩码，在[甲板例外](../../projects/boss-battle/systems/boss-map/deck.mjs)只为 `200090010` 加 E，确保该战场可用。其他三张战场没有这一位。
- [damage-source](../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs)对四个新 ID 调用 `isMagicSource` 均会抛出缺失分类错误。建议射击、近击和凤凰 `pad` 均为物理，分别补一般战场分类和双鱼王强校验。探针用显式物理请求验证 140 拦截、141 放行。Boss 可受伤、免冻，继续走[现有战场配置](../../projects/boss-battle/content/project.json)的 2000–4000 与既有免疫、黑暗、命中及死亡流程。
- [投射与召唤请求](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L195-L214)和[独立脉冲](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L297-L314)均需显式传入冻结参数和来源。探针以恒定一行结果检查请求，E 和 V 目前都丢失 freezeMs 与物理标记。`dispelPlayer` 只识别冰魔兽、强化圣龙，需改为读取允许驱散的召唤定义。[技能表现](../../projects/boss-battle/systems/boss-map/skill/skill-presentation.mjs)同步处理弩锚点、命中序号和空放。
- [战场结算](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L318-L405)按 `capabilities.control` 或召唤物身份决定控制资格。26 个 WZ 模板中 22 个带 Boss 标记，单看原档只有魔精灵、石像鬼、石像鬼将、石像鬼王四个符合冻结资格。帕兹和帕兹王虽是召唤物也带 Boss 标记。建议新冰控同时核对场景可控、模板 Boss 标记与冰抗，现有职业控制策略不动。扎昆多部位可分体，同一部位多框去重。封闭框不可命中，血条切换、同键再生要重验 `spawnedAt`。
- [容量校验](../../projects/boss-battle/scripts/skill-budget.mjs)和 WT 的表现池按最坏重叠测算。Q 同屏 36 枚特效不占用 36 个数字槽。E 的 1300 ms 命中特效可能与第二发、V 的 4 体和 X 在途箭同时存在。用逐步峰值配置特效、命中轨道、数字和声音池，不能通过截断合法命中来适配旧池。

## 验收次序与待实测项

1. **静态和预设**　复核等级、武器 46、`stand2/walk2`、弩姿态、UOL、音效键与预览。两产品选角、存档恢复，四键映射一致。开关前后无换键，原神射手仍使用弓和原四招。
2. **MSC 定步**　两朝向、空放、首体贴身、射程端点、同片平局、侧后和越界副体、七体截断、单目标多框。升龙测宽 49/149/150、上下错层和动作结束后命中。E 测丢首体、丢副体和六个期限。X 测同帧轻点、每个 400 ms 阈值两侧、满蓄继续按、正常释放、重复释放、暂停/失焦/断连与贴身回退。每个目标至多一行。
3. **召唤并发**　主人首十体筛选、最近者超出鸟视野、鸟左右转向和高度。严格比较 3000 与 3020。命中前一帧、同帧、后一帧取消或驱散。保活超过 200 秒。X 蓄力中 V 自动出手，V 取消不打断其他已接受攻击。确认两端封印中取消的差异。切图不继承旧锁，模拟玩家死亡事件验证清理，反复开关无残留。
4. **世界旅行**　0/正伤、冰抗、快照 2000/2020/3000/3020、第三次击杀、同一步多批次、死亡和重生。普通、水下、掩码地图、同图传送与跨图各测。单步及多步追帧得到相同结果。
5. **Boss 战**　甲板蝙蝠魔、扎昆部位与召唤、闹钟换阶段和水雷、双鱼王两侧与小怪。覆盖物免、魔免、黑暗、封印、驱散、无敌、封闭受击框、控场与数字去重。复核单 Boss 上相同随机输入下满蓄和点射的单体伤害序列相同。
6. **安装包与对照**　跑两个产品原有全量回归和真实控制器、键盘浏览器验收。补录像与音轨，优先对齐 X 松手到出箭 300/670、Q 的上冲起点、E 的地形截短与副体伤害/数字相位、凤凰视野与 1440/1560、落冰、冻结时长和音效。可替换参数集中留在技能定义，不能凭对照代码将候选升为 079 实测。

### 本次复核

在当前工作树根目录使用 Python、Node 24 和只读参考目录。默认校验，不重写表格。共用地图、模板与飞行系数可用第二行独立核查。第一行的 `--write` 只在明确要刷新本目录证据时使用。

```powershell
python -B -X utf8 docs/acceptance/evidence/crossbow/verify.py --source-root .
python -B -X utf8 docs/acceptance/evidence/archer/verify.py --source-root .
npm run test:marksman
node --test tests/regression/archer-skills.test.mjs tests/regression/bishop-skills.test.mjs tests/regression/mage-skills.test.mjs tests/regression/throwing.test.mjs tests/regression/avatar-settings.test.mjs tests/regression/avatar-skill-admission.test.mjs projects/boss-battle/test/settings.test.mjs
```

[统一复核入口](../acceptance/evidence/crossbow/verify.py)依次运行 [CMS079](../acceptance/evidence/crossbow/cms.py)、[GMS062](../acceptance/evidence/crossbow/gms.py)、[OpenMS](../acceptance/evidence/crossbow/openms.mjs)和[本项目探针](../acceptance/evidence/crossbow/project.mjs)，校验时间图和接入前基线摘要。新增[箭神回归](../../tests/regression/marksman-skills.test.mjs)直接使用 079 表格。完成双产品构建后，可分别运行两款产品的 `test/settings.browser.test.mjs` 验证实际菜单、按键与[蓄力画面](../../projects/shared/avatar-presets/marksman-browser.mjs)。浏览器使用模拟控制器，硬件手柄与原版逐帧对照仍需单独实测。
