# MSC 怪物行为考证与整体实施计划

**当前结论**　[统一复核与验收 r8](../acceptance/evidence/mob-fidelity/implementation-r8.md)覆盖原 23 条细节、[r7 实施的 18 条](../acceptance/evidence/mob-fidelity/implementation-r7.md)未决部分、5 条验收及 3 条产品决定。5 条通过本地定向验收，目标设备和 079 同版证据单列。P1–P7 表示能力，P8–P17 表示证据与验收，后者不另计功能。

**当前步骤　按已采用行为验收并保留未证项。** [49 项裁定表](mob-fidelity-decisions.md)和[前一轮 15 项记录](../acceptance/evidence/mob-fidelity/implementation.md)保留历史依据。WT 6 号出生轨已补父延时。18 的强制回巢与额外恢复仍缺触发证据，48 的对白需有效外部条件。继续以尽量还原为目标，仅保留与已确认产品决定直接冲突的部分。

**适用范围**　WT 默认、含 M11 的扩展候选、BB 四场战斗及其可达子体。r5 仅用来确定现状。以 [ADR-008](../decisions/ADR-008-mob-fidelity-scope.md) 为界，原版伤害命中攻防公式、定时刷新、经验任务击杀奖励、联机协议、掉落拾取、怪物 HP 与 MP 六类由产品自定。仍核对几何、控制、受击动作、限时退场、死亡后继、召唤、本地一致性和表现。未收录模板只作研究对照，不承诺全档怪物均可游玩。

## 一、实际覆盖范围

[233 种模板逐项清单](../acceptance/evidence/mob-fidelity/template-census.csv)按本体 ID 记录来源、地图和放置数、动作、原始帧缺项、普攻与时点、主动槽、召唤和后继、关键标记、实际声音键及差异。统计按模板与动作或源槽去重，保留重复的后继槽。

| 口径 | WT 默认 | WT 含 M11 | BB 四场 |
|---|---:|---:|---:|
| 地图数 | 271 | 505 | 4 |
| 有原生怪的 WT 地图 | 193 | 369 | 关卡编排 |
| WT 原生放置 / BB 预留槽 | 4,736 | 11,947 | 81 |
| 原生模板 + 另计后继 / BB 全部模板 | 121 + 5 | 202 + 5 | 26 |
| 原档身体动作 → 计划或几何表 | 611 → 608 | 996 → 993 | 162 → 161 |
| 普攻定义（含后继） | 65 + 3 | 82 + 3 | 39 |
| 主动技能槽（含后继） | 31 + 1 | 49 + 1 | 53 |
| 主动技能 ID 与等级组合 | 25 | 32 | 46 |
| 包内怪物声音键 | 387 | 556 | 155 |

扩展包包含默认包。WT 两种技能召唤目标已在原生模板集合内。BB 甲板、祭台、时间塔、洞穴分别有 1、17、5、3 种模板，预留 12、46、11、12 个槽，非同时在场数。两产品取并集得到 **233 个模板、124 条普攻、103 个主动槽**，主动技能去重为 74 个等级，加普攻附带的独立等级共 76 个，均能读取到 079 定义。[9/9 技能槽](../acceptance/evidence/mob-fidelity/status.md)只指原先禁用的那批 WT 表现，15 图 26 组引用。不能用这些比值表示整体还原率。

### 从 r5 基线定位的差异

r5 的 WT 有 13 个本体的 `zigzag` 按正序循环，其中 12 个的主框随帧变化。`4240000/attack1` 的三组散落素材串成单轨，`4230119/attack1` 的 `ball/rotatePeriod=200` 未用于自转。三个差异均已与扎昆四组附加特效一起处理，见[裁定表 01–07](mob-fidelity-decisions.md)。本节数量按源帧计，往返播放重复引用的帧不改变统计。

### 基线取证口径与限制

1. **项目与包。** 工作区基于 `62a6ded7c`，含未提交变更。读取 [r5 的两个安装索引](../acceptance/evidence/mob-fidelity/slots-v3.md)及本地 BB `pwa-v1-f2153108a5164908610be67d5faf4c8e`。WT 从 `struct.AdventureFieldPlan` 读取地图，展开帧并核对[按图增量](../../projects/world-travel/scripts/test-hub/mob-additions.mjs)与[准备后的技能表](../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs)，BB 取 `struct.BossBattleField` 的四张地图记录、模板、槽、附加轨及按需动作，排除 bootstrap 别名。WT 同模板跨图对比动作名、普攻型与时点、主动槽和接触资格，未发现同包变体。
2. **CMS079。** 按[原档摘要](../../source-assets/cms079/manifest.json)与[解析器版本](../../projects/world-travel/scripts/source-build/reviewed-pins.json)只读 Map、Mob、Skill、String、Sound、Effect 六档。逐图取 `life/type=m`，两套 WT 地图的本体 ID 序列均与安装计划一致。该比较限于 ID 和顺序。按[原档读取方法](../acceptance/evidence/mob-fidelity/probe.py)跟随画面链接和 UOL，本体信息独立读取，沿 `revive` 和 200 系数字槽扩展到子体。逐模板比较普攻动作、型和 `attackAfter`，主动槽比较源序、技能 ID、等级和姿势，均相符。帧数统计只含动作下数字帧，引用画面按本体重复计，附属特效独立查。
3. **跨版本。** 已核对项目本地 [GMS062 e7e4ca7](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be) 与 [OpenMS 07994de](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8) 固定提交。062 匿名函数用于辨析候选条件，OpenMS 的 GMS083 恢复、服务端参考与离线策略分别看待。采用[三源对齐规则](../../projects/world-travel/design/references/MOB-RUNTIME-ALIGNMENT-ANALYSIS.md)，两者一致也不能代替 079 实测。
4. **证据上限。** [079 台账](../../projects/world-travel/research/source-of-truth/gaps.csv)的 G42 为部分静态证据，G43、G45–G49 仍开放，G44 按 ADR 排除。[EV-01 所指映像](../../projects/world-travel/research/source-of-truth/evidence.csv) `d4a675…31718` 在所列位置缺失，本地 `MapleStory.exe` 的摘要为 `5d280c…40f4d`，不能替代该映像。当前未取得能裁定下表临界行为的 079 同版运行记录。原始范围复核采用静态资料和既有记录。本轮新增定向验证和本地组装见[统一实施与验证](../acceptance/evidence/mob-fidelity/implementation.md)。

## 二、逐域对照

### P1–P3 · 内容、模拟、运动、索敌

| 主题 | 079 与实际实现 | 本版采用与待证范围 |
|---|---|---|
| 模板归属、动作与身体框 | WT 动作表缺的三条均为 `skill1`。`4130103` 没有主动槽，`6300001、6300002` 只引用白雪人画面。BB 唯一未入几何表的是大雷 `jump`。月妙 `chase` 已接入，WT 6 种 `regen` 有出场动作 | 保留本体、画面、场次、实例、施法序号的区分。三处无槽动作不生成新技能。帧表缺框、时长和动作未收录分别统计 |
| 动作帧与资格 | 含 M11 共 5,254 个源身体帧，90 帧缺时长，22 帧为字符串时长。BB 2,333 帧中 106 帧缺时长。死亡和出场动作中大量帧无框。WT `9500200–4` 不可接触、不可选，`9300101` 缺 `bodyAttack` 不接触但可选 | 核对[准入规则](../../src/presentation/components/ms-mob/src/validate.mjs)、动作冻结、镜像、透明度、无框与受击资格，按动作区分缺省。缺框不能统一补矩形，缺时长也不能统一当作故障 |
| 地面、自由、固定 | 含 M11 按陆空／水中统计，地面 10,613／448、自由 496／157、固定 163／70。653 个自由放置均有 `rx0 < rx1`，WT 使用整图边界。`221040300:16` 原范围 −2897…−2143，采用 −5052…−1082。`230030100:13` 原范围 −2278…85，采用 −2354…194 | [WT 范围决定](../../projects/world-travel/design/architecture/M8.2-MAP-STATE-CACHE.md#L124)与 [062 目标选择](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8875.c#L65-L127)、[OpenMS 飞行](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L119-L223)分开。区分整图边界和选点分布。15、16 已改用地形组、段、距离和高度选点，追击取相对位置并重选。陆空、水中与后继分验，079 是否夹到 `rx` 仍待证 |
| 起跳与落脚 | 25／60 种带 `jump`，扩展包中 50 种缺时长。`6130101、6300005` 有跳帧但巡逻跳排除 Boss。追击跳另按高差、水平可达距离、路线和落点决定，单次追击限制一次。共享层已具备[轨迹检查](../../src/simulation/movement/mob-jump.mjs) | [062 控制分支](../acceptance/evidence/mob-fidelity/takeoff.md)支持区分无目标与追高，OpenMS 分类支持跳帧与运动分开。[WT 采用值](../../projects/world-travel/systems/adventure-map/combat/mob/mob-jump.mjs)中的五取一有条件旁证，需另证原版频率、物理系数及跨层条件 |
| 索敌、受阻与脱战 | 6 种原生及水中后继 `7130020` 可主动索敌。WT 采用攻击几何可达或 `floor(abs(dx)/10) + floor(abs(dy)/3) ≤ 40`。新图使用共同目标期限，固定怪另核位置。地面与固定怪保留连续受阻 2 秒退出，自由怪选点耗尽即恢复巡游 | [062 距离分支](../acceptance/evidence/mob-fidelity/aggro.md)与 OpenMS 受击仇恨衰减分别处理。[本轮复查](../acceptance/evidence/mob-fidelity/flight-return.md)支持 180000–239999 ms 的原始期限候选，替换 12 秒和通用 600 px。强制回出生点的触发、路径和遮挡仍待证。HP、MP 回复按 ADR |
| 特殊模板 | WT 默认／含 M11 有 10／14 种带 `boss`。构建保留[专用行为关闭标记](../../projects/world-travel/systems/adventure-map/content-build/map-simulation-plan-build.mjs#L75-L76)，现有控制豁免等分支仍消费它。`8220001/info/speak` 含任务、宠物与 HP 条件 | 逐模板核对主动行为及控制例外。48 区分受击名牌、`die1/speak` 和条件对白。单独核对触发依赖，任务或 HP 的数值模型仍由产品决定 |

### P4–P5 · 普攻、接触、受击和状态

| 主题 | 079 与实际实现 | 本版采用与待证范围 |
|---|---|---|
| 0–3 型与中断 | 含后继的 WT 扩展包依次有 29、35、19、2 条，BB 为 27、5、1、6 条。WT 85 条中 24 条出手时间非 20 ms 整步，均向上取整。当前无 4 型。现有[弹道用例](../../projects/world-travel/systems/adventure-map/test/mob-ordinary-attack-runtime.test.mjs)含移动目标、出生相交与末段。[多列记录](../../projects/world-travel/design/roadmap/M10-DEEP-COMBAT-IMPLEMENTATION.md)含九抽三、九抽五、逃离、并发与中断 | 沿用已有覆盖。复核变化涉及的列间空隙、同拍中断和在途清理。BB 扎昆后两阶段 `attack3` 身体先结束，延迟命中仍需独立结算一次，退场撤销未释放事件 |
| 跳避及震屏 | WT 9 个原生、2 个后继的 0 型攻击和扎昆第 7、8 臂共用当步支撑采样。BB 两臂另按 tremble 触发镜头偏移 | [062 到期与镜头分支](../acceptance/evidence/mob-fidelity/jump-attack.md)支持将两项独立处理。[双臂用例](../../projects/boss-battle/test/altar-ground-attack.test.mjs)覆盖跳避与着地。字段映射、1500 ms 上限、6 px 与衰减仍缺同版印证 |
| 接触与受击 | WT 按当前帧、镜像和[身体框](../../projects/world-travel/systems/adventure-map/combat/contact/map-contact-candidates.mjs)选取。受击、击退、冻结、眩晕、致死和保护期分流。OpenMS [按 pushed 比较](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L742-L770)，WT [默认大于 100 加例外](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L250-L278) | 不改数值公式。验证受击动作是否切换、已起手动作是否保留、空中落点、受控与无框期间能否重复接触。尤其水雷在 900 ms 释放时自身可能已无框，受击与出手资格须分开 |
| 技能和异常 | WT 扩展包 50 槽分 15 类，含增益、控制、驱散、驱逐、雾区、免疫和召唤等。[原九槽](../acceptance/evidence/mob-fidelity/skill-sources.md)有独立冷却、图标及动作证据。紫刺豚拼作 `desease`，扎昆为 `disease`，普攻附加另计 | [062 时间换算](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_006512c0.c#L99-L112)与 [OpenMS 状态处理](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-diseases.js#L4-L48)只作参照。复用[控制、驱逐与组合记录](../../projects/world-travel/design/architecture/M8.6-STATE-TIMING-AND-CACHE.md)。WT 同类生效期间不刷新，BB 续期且不推迟解除。34 已按本轮决定接入 [WT 手动解除](../../projects/world-travel/systems/adventure-map/combat/player-cleanse.mjs)，与 BB 同样满 1 秒新按 West，优先于拾取 |
| **控制差异** | M11 `3000004、3230301` 的 122/1 跨 15 图、32 个放置。源值 `prop=50、time=30`，WT [已接入输入限制](../../projects/world-travel/systems/adventure-map/avatar/actor-tick.mjs)。BB 扎昆 122/3 为 `prop=70、time=30`，会禁跳与下跳 | 32 已按本等级概率和时长禁新跳及下跳，已离地继续原轨迹，手动解除或到期后恢复。限制属于 BB 同族行为推断，待同版对照。黑暗、诅咒、中毒涉及的命中、经验和扣血按产品取舍 |
| 免疫与增益 | WT 140/141 维护互斥、到期和图标，不改变有效施放计数。BB 扎昆和双鱼按来源拦截。双增益、同图同序号施法、鲨鱼驱散有[现有记录](../acceptance/evidence/mob-fidelity/status.md) | 36 按 [WT M8.6](../../projects/world-travel/design/architecture/M8.6-CONTENT-AND-PRODUCT-DECISIONS.md#L5)排除影响有效施放计次的拦截，BB 分场核对。核对来源与目标、同拍续期或解除、重叠图标、回图后状态，避免将 9 槽表现通过解释为完整免疫、控制行为一致 |

### P6 · 生命周期、召唤和四场战斗

| 主题 | 079 与实际实现 | 本版采用与待证范围 |
|---|---|---|
| 限时退场 | `removeAfter` 在 WT 默认 9 种 16 个放置、含 M11 11 种 19 个放置中明确关闭。源值有 360、1200、1800。BB `8520000` 还有 129600 | 限时移除与用户排除的定时刷新分开。需判定起算、暂停、离图和到期是否触发死亡后继。39 仍待证。秒制只有模拟器旁证，另验到期是否走死亡路径 |
| WT 死亡后继 | 4 个父模板，10 个有序槽，5 种子体，保留六重分裂。按 `5100001、6130201、7130102、8140555` 排列，源 `die1` 总长为 2470、1005、600、1010 ms，WT 首步为 2480、1020、600、1020 ms | [062 关联分支与 OpenMS 退场](../acceptance/evidence/mob-fidelity/succession.md)没有证实 079 分裂首帧。保持末帧后首步生成。首个可见时点、出生位置、目标继承分别判定 |
| WT 技能召唤 | [200/27](../../projects/world-travel/scripts/m10/prairie-mobs.mjs) 每批 1 个 `4230116`、上限 3。[200/77](../../projects/world-travel/design/architecture/M8.6-SOURCE-CONTENT-IMPLEMENTATION.md) 每批 2 个 `5100000`、上限 30 | `Effect.wz/Summon.img/6` 有父延时 800 ms 和 8 帧各 100 ms，WT 尚未计入父延时，`/1` 为 4 帧缺时长，项目取各 100 ms。包内 `external-summon-effect-mapping-open` 是同一条未证映射，不能逐图累计为召唤功能缺失。43 已为 BB 明确引用 1 或 5 的 17 个槽补子体出生轨，映射和缺省时长标注为候选 |
| 甲板与祭台 | 甲板多实例独立退场。扎昆八臂到三段本体，召唤跨段保留，5 只帕兹王可分裂出 10 只帕兹。062 的开场对象及 [OpenMS 祭台](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/reactor/2111001.js#L22-L34)仅作编排参照 | [祭台规则](../../projects/boss-battle/README.md)与[现有用例](../../projects/boss-battle/test/initialization.test.mjs)保留。检查旧阶段未释放事件清除、存活子体保持、胜利清场。祭台召唤不强行改成随父怪消失 |
| **自爆差异** | 079 的 `6300004` 与 `8510100` 同有 `selfDestruction/action=1、hp=5000`，两类雷为 `action=3`。当前[祭台槽](../../projects/boss-battle/scripts/altar.mjs)的帕兹无 `explosion`，另三者有[引爆能力](../../projects/boss-battle/systems/boss-map/boss/detonation.mjs) | 帕兹已有普攻和分裂来源，自爆分支未启用。先分辨靠近、受击、低血、直接致死及清场，不能从字段相同推断共享触发。阈值由 BB 设计 |
| 时间塔与洞穴 | [闹钟与鱼王规则](../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md)结合[现行配置](../../projects/boss-battle/content/project.json)。小雷上层固定、大雷下层追人，座钟退场清雷。双鱼共享单眼怪池，一侧死撤该侧待召且保留已生成者，双亡清场。现行水雷／单眼怪引爆等待为 600／500 ms | [#96](https://github.com/lithdoo-labs/lrss-msc/issues/96)的 MSC 跳姿与轨迹已有[隔离证据](../acceptance/evidence/mob-fidelity/mine.md)。同起点纳入上层时第 20 步先落 FH14，仅下层第 28 步落 FH23。正式策略仍不启跳。空中引爆、阶段清场与回滚未在正式关卡证明，保留条件项 |
| 身份与事务 | WT 区分技能召唤和死亡后继的恢复与数量。BB [分场景处理召唤归属](../../projects/boss-battle/systems/boss-map/boss/spells.mjs)。按场次、实例代次、来源与施法序号追踪 | 检查暂停、切图等待、成功提交、失败回滚、退场重进。按各产品支持的保存范围核对，无重复子体、失效攻击、残留特效或重复判胜。无需还原原版网络控制权 |

### P7 · 特效、排序、声音和运行成本

**有直接差异的可见轨道。** 比对 [079 扎昆记录](../../projects/boss-battle/research/bosses/zakum/MEASUREMENTS.md#L43-L58)、[提取分支](../../projects/boss-battle/scripts/extract_altar.py#L80-L110)、[资源许可](../../projects/boss-battle/scripts/content.mjs#L62-L66)和包内模板、挂点、按需资源。已排除独立转存的预警和附加轨。下表 8 条含可见素材的路径归为 4 组，已接入，见[BB 复核](../acceptance/evidence/mob-fidelity/bb-restoration.md)。主攻击已有判定，不能把附加表现再结算成攻击。

| 来源 | 路径数 | 079 直接可见的结构 | 核对重点 |
|---|---:|---|---|
| `8800000–2/attack1/info/effect0` | 3 | 直接三帧，910、400、200 ms，首帧 1×1 | 主轨与附加轨起点、三阶段差异 |
| `8800000–2/attack2/info/effect0` | 3 | 5 组子轨，`delay=1100、effectDistance=100、randomPos=1` | 顶层数字是分组，子帧各有时长。抽列和落点另判 |
| `8800005/attack1/info/effect` | 1 | 3 组落火，`fall=400、start=150、interval=90、count=25、duration=500、delay=1000` | 发射节奏、方向、越界和中断后的存续 |
| `8800006/attack2/info/effect0` | 1 | 6 组雷列，`delay=700、effectDistance=150` | 现有[闹钟](../../projects/boss-battle/scripts/clock.mjs)和[鱼王](../../projects/boss-battle/scripts/pianus.mjs)的五轨实现不能直接覆盖第六组 |

另有 `8800006/attack2/info/effect` 为单帧 1×1、Alpha 17、1710 ms 的近透明占位，保留时序。114/4 的 `mob、mob0` 也有[占位处理](../../projects/boss-battle/scripts/extract_creatures.py#L57-L59)。BB 17 个召唤技能槽含 `summonEffect=1/5`。仅实际出生的子体启动独立时钟，5 等父延时 660 ms 再播 12×90，1 沿用 4×100。资源编号映射和 1 的缺省时长仍为推断。

- **排序与信息显示。** [MSC 排序](../../src/content/map/world-order.mjs#L49-L50)、[062 相似表达式](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c6499.c#L21)和 [OpenMS 的三种深度分支](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-renderer.js#L251-L261)只支持对照。保留普通地面采用式，飞行、无支撑、固定部件、玩家及前景遮挡分别验证。String.wz 可读到 233 个名称。48 已参照 OpenMS 接入 WT 受击名牌和隐藏条件。对白两组触发条件另证。
- **声音。** 按[事件选择器](../../projects/world-travel/scripts/test-hub/audio-content.mjs)的受击、死亡、攻击、命中和技能动作计，WT 默认 413 个请求中 387 个有键，扩展包 620 个中 556 个有键。扩展包剩余 64 个分为整库无节点 43、单项缺失 13、断链 6、格式不支持 2。已计入[小写键转换和静音例外](../../projects/world-travel/scripts/test-hub/extract-audio.py)。[#104 记录的 38 项请求](https://github.com/lithdoo-labs/lrss-msc/issues/104#issuecomment-8273912342)是其中一部分。BB 155 个键按实际动作另计。缺项不借音，未证实原版有意静音，未实听。
- **性能。** `104040002` 的 106 怪已有 [Node 采样](../acceptance/evidence/mob-fidelity/presentation.md)，扩展包原生放置峰值为 `103000201` 的 120。技能常驻清单的 320 张、32 MiB 只适用于[对应预加载范围](../acceptance/evidence/mob-fidelity/slots-v3.md)。[#93 扎昆](https://github.com/lithdoo-labs/lrss-msc/issues/93)、[#105 魔法密林](https://github.com/lithdoo-labs/lrss-msc/issues/105)、[#108 寺院与迷宫](https://github.com/lithdoo-labs/lrss-msc/issues/108)是既有设备风险，只有候选相对基线产生的可复现退化归入此次修改。

## 三、由证据推导实施顺序

**本轮按同一份清单实施和复核。** MSC 管通用帧、几何、运动与事件能力，WT 管模板采用、活动区和地图事务，BB 管固定部件、关卡触发和转段。共享层不写特定怪物 ID。

### 第一步　集中裁定会改变行为的分歧

以[行为差异裁定表](mob-fidelity-decisions.md)作为唯一选择清单，这 15 项已经统一确认。下表保留取证方法，列出能够推翻当前选择的观察条件。优先复用带版本、地图、输入、时基和可见事件的原始记录，保留正反例。没有相应记录时按最后一列记录产品现状和未证范围，不能把自测当作 079 证据。

| 关联 | 同版取证应控制的变量与判断点 | 证据支持的处理与待证范围 |
|---|---|---|
| P1–P3、P9–P11 | 同平台与断台、同高与高处、无目标与追击。对照 `3000005/3230305` 的首个离地、墙顶与落脚。陆空和水中自由怪分别看 `rx`、受阻与恢复 | 区分巡逻与追击。自由怪已按 15、16、18 改选点、释放与恢复。记录原位、返回出生点、瞬移三类可观察结果，查明是否有强制回巢及触发条件 |
| P3、P11 | 以无普攻的 `7130020` 隔离攻击范围。单轴 409/410、122/123 px 与混合边界，换向、遮挡、离场，观察持续转向 | 17 的加权式已有 062 依据。18 单独对照目标续期、重选耗尽、受阻脱战和再次锁定，逐项记录差异 |
| P4–P5、P12–P14 | 保持攻击框相交，只变接地、升降和着地当拍，分别观察伤害资格与震动。122/1 比较受术前后跳跃、下跳、受击和解除。另核对重叠施法、到期、驱散和图标 | 27、28、32 已接入跳避、独立震屏与虚弱禁跳，具体推断分别验。34 已验证新按、部分解除、到期、拾取与发布重试 |
| P6、P15 | 四组父怪按不同 `die1` 长度记录致死、末帧、子体首帧与首个可交互时点。分别控制暂停、离图、限时到期和直接击杀。帕兹与单眼怪对照接近、低血和清场 | 42 末帧后首步已有实现，另证首个可交互时点。39、40 分别核对到期退场和引爆分支。#96 依 Q6 维持大雷地追 |
| P4、P6–P7、P16 | 逐轨观察起手、主轨、附加轨、命中、退场，区分施法者、目标与地面锚点。对照 200 系施法和子体出生两个时钟 | 按源恢复有依据的部分，随机分布、缺省时长及映射标明证据等级。43 只对实际出生子体播放，48 名牌与对白分开验 |

### 第二步　一次处理确认的实现差异

01、02、04 实现扎昆直放和雷列，03、05 共用分批散落逻辑，06 复用旋转能力，07 同步帧序、身体框、动作时钟和版本兼容。15、16、18 合并处理[选点和恢复](../acceptance/evidence/mob-fidelity/flight-return.md)与快照。27、28、32 独立判断支撑、镜头、输入限制，复用 34 的解控时钟。43、48 按生成和受击事件投影。见[统一实施与验证](../acceptance/evidence/mob-fidelity/implementation.md)。

### 第三步　按影响范围验证，形成交付结论

下表为验收范围。已执行的检查、所用候选及尚未验证的部分以[统一实施与验证](../acceptance/evidence/mob-fidelity/implementation.md)为准。

| 范围 | 取样与通过条件 |
|---|---|
| MSC / WT | 覆盖有变更的运动介质、0–3 型出手、受击、技能、后继。对比同输入下的动作、脚点、身体框、事件顺序和读档。重叠目标无重复结算，切图失败不丢状态，成功后无旧场景事件 |
| BB | 复用[甲板及祭台](../../projects/boss-battle/test/initialization.test.mjs)、[闹钟](../../projects/boss-battle/test/clock.test.mjs)、[鱼王](../../projects/boss-battle/test/pianus.test.mjs)、[双鱼](../../projects/boss-battle/test/pair.test.mjs)和[状态边界](../../projects/boss-battle/test/mob-status-boundaries.test.mjs)相关用例。核对分裂容量、召唤归属、转段、清场、判胜一次，以及新增表现的退场释放 |
| 包与设备 | 用同一代码和锁定来源重建受影响的包。WT 默认和含 M11 分开核对，BB 按四图核对。对照清单、升级缓存、新安装、旧快照失效。浏览器与目标设备检查月妙、三尾狐、106／120 怪图、变更的 Boss 招式，记录同输入下实听、实际显示、帧时间与重复进退的资源变化 |

**结束条件**　第一步每个分歧写明证据、可还原部分、待证条件或明确冲突的产品决策。第二步列入开发的各组须逐项通过，缺轨、未验或失败均不能算完成。第三步只重验受影响路径，集中处理清单内可复现的失败。功能、同版一致性、交付分别报告。来源或设备缺失时标未验，不能宣称发布通过。正式发布另行执行。全量测试、完整回归和 E2E 需用户明确同意。

沿用[研究记录](../../projects/world-travel/design/architecture/M8.2-MOB-RUNTIME-SOURCE-ADOPTION.md#L83-L94)区分来源与采用值。待证问题仍在原编号下跟踪。当 079、062、OpenMS 新证据足以改变结论，或出现可复现冲突、产品决定修订时，更新对应行。新增地图、模板与玩法另行定范围。

## 附录　P8–P17 已有验证索引

下表摘录历史记录，覆盖版本见原文。只在相关输入、逻辑或产品规则变化时定点复验。

| 编号 | 所属阶段 | 证据和结果 |
|---|---|---|
| P8 内容准入 | P1、P6 | [构建入口](../../projects/world-travel/scripts/test-hub/mob-additions.mjs)保留区域原始计划，按地图附加动作、索敌、后继与技能。核对动作摘要、画面链接及物理参数。共享画面不继承本体 AI 与技能 |
| P9 追击动作 | P1 | [月妙三图](../acceptance/evidence/mob-fidelity/motion.md)检查动作、目标与恢复。80、100、520、540 ms 对照位移，另测六帧镜像身体框和普攻接管 |
| P10 跳跃与恢复 | P2 | [7 项运动测试](../../tests/regression/mob-jump.test.mjs)和[37 图检查](../acceptance/evidence/mob-fidelity/takeoff.md)覆盖 60 种模板。四处实图跨台的连续模拟与空中读档落点一致。墙角向内可跳，向外被拒绝 |
| P11 索敌与脱战 | P3 | [七图与 10 项定点测试](../acceptance/evidence/mob-fidelity/aggro.md)检查单轴 409/410、122/123 px，混合边界，范围外攻击框例外，水中追逐和同画面被动对照 |
| P12 跳攻辨析 | P4 | [079 全档标记与出手对照](../acceptance/evidence/mob-fidelity/jump-attack.md)覆盖 9 种原生和 2 种后继、扎昆双臂及 WT 0–3 型 36 组中断。BB 双臂现已独立判断支撑和震屏 |
| P13 中毒附加 | P4、P5 | [紫刺豚三图](../acceptance/evidence/mob-fidelity/ailments.md)验证实际受击、MISS、保护期以及重复候选。只用 WT 已有状态表现 |
| P14 状态与豁免 | P5 | [八槽定点检查](../acceptance/evidence/mob-fidelity/check-visual-slots.mjs)覆盖 15 图 24 组新增引用，7 种施放者分别走完身体动作。另测[三尾狐诅咒](../acceptance/evidence/mob-fidelity/curse.md)750 步、同一受术者双增益、图标消退和快照。BB 保留原有免疫与伤害来源规则 |
| P15 后继与场景边界 | P6 | [十图检查](../acceptance/evidence/mob-fidelity/succession.md)覆盖单图 66 个后继、容量和异常快照。另测 4 图错开 20 ms 致死，修复[空中致死 12 例](../acceptance/evidence/mob-fidelity/succession.md#空中致死与落地)的追击标记差异。[#96 的地形反例](../acceptance/evidence/mob-fidelity/mine.md)保留在实验中，不更改正式打法 |
| P16 表现与开销 | P7 | [排序、音效与采样](../acceptance/evidence/mob-fidelity/presentation.md)含 900 步追击及 106 怪地图，每轮 6 秒内 15 只怪物发起 16 次跳跃。Node 测量不代表设备帧耗时 |
| P17 版本验收 | P7 | [旧内容六图](../acceptance/evidence/mob-fidelity/README.md#实施基线与蝴蝶精复查)及 [r4](../acceptance/evidence/mob-fidelity/candidates.md)保留原记录。[r5](../acceptance/evidence/mob-fidelity/slots-v3.md)按图检查技能、组件、图片、音效和预加载。[本轮候选](../acceptance/evidence/mob-fidelity/implementation.md)按变更范围核验。尚未正式发布 |

### 代码入口

| 改动面 | 优先检查的现有入口 |
|---|---|
| 动作与身体框 | [MSC 外观校验](../../src/presentation/components/ms-mob/src/validate.mjs)、[WT 内容构建](../../projects/world-travel/systems/adventure-map/content-build/map-simulation-plan-build.mjs)、[显示投影](../../projects/world-travel/systems/adventure-map/presentation/field/mob-render-projection.mjs) |
| 运动与快照 | [地形碰撞](../../src/simulation/movement/foothold-collision-plan.mjs)、[怪物模拟](../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs)、[运行时状态](../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs) |
| 战斗与阶段 | [WT 普攻](../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs)、[战斗顺序](../../projects/world-travel/systems/adventure-map/combat/map-combat-phases.mjs)、[BB 运动](../../projects/boss-battle/systems/boss-map/boss/motion.mjs)、[BB 战斗](../../projects/boss-battle/systems/boss-map/boss/combat.mjs) |
