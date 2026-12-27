# 鱼王 · 三源核查与证据边界

[结论](RESEARCH.md) · [战斗](COMBAT.md) · [空间](GEOMETRY.md) · [原始读数](MEASUREMENTS.md) · [复核约定](../REPRODUCE.md) · [Q1–Q19 定案](../CONFIRMED-RULES.md) · [补证与实测清单](../PRE-INTEGRATION-VERIFICATION.md) · [首测参数与验收](../FIRST-RELEASE-RECOMMENDATIONS.md)

**079 确认左右两份独立放置与各自的战斗数据，跨服玩家记录支持双鱼共存。** 同版本官服的首次刷新、随机偏移和胜利条件仍缺直接证明。[Q8–Q10](../CONFIRMED-RULES.md#L131-L198) 已经确定 BB 的出场、留怪、免疫与数值规则。

| 问题 | CMS079 | GMS062 | OpenMS | BB 可用结论 |
|---|---|---|---|---|
| 入场与刷新 | 两条 life，mobTime 不同，无机关 | 未锁定本图专属刷新分支 | 两种入口定义，离线保留原值 | Q8 固定双鱼，可操作后 2 秒同时激活，不按历史刷新 |
| 哪一侧是哪只 | x、fh、rx 和攻击方向一致 | 通用方向/镜像分支 | noFlip 锁画面 | 按 ID 与坐标标左右，保持两者原始局部框 |
| 地面落区 | 两套 12 列数据，共用偏心矩形 | 从列宽差、抽号、地形列表到平移后框底中心 | type 3/4 未端到端支持 | Q14 按 B 保留 S 取高，原框平移并裁边，图内标线至判定 |
| 治疗与攻击免疫 | 两个不同治疗范围，免疫共用等级 | 读取等级与时间转换线索 | 玩家技能状态处理不能替代怪物主动技能 | Q9 按来源判免疫，Q10 独立计时，按脚点和受益者结算治疗 |
| 召唤与自毁 | 四组同 ID，每组五只，阈值 5000 | [退场值分流](../PRE-INTEGRATION-VERIFICATION.md#L129-L140)不能直接映射为单眼怪 action | 无可直接采用的该场执行链 | Q4 受伤后剩 1～5,000 HP 范围自爆，仅靠近或直接击杀均不爆。Q12、Q13 首测 500 ms 后判 160×106，两鱼共享 10 槽 |

## 079 · 出口与刷新问题

- [场景记录](field.json)来自 `Map.wz/Map/Map2/230040420.img`，`swim=0`、fieldLimit=8312、lvLimit=15、returnMap 与 forcedReturn 同为 230000000。背景曲只见 `Bgm12/AquaCave`。本图没有闹钟那样的机关。sp 有两个，索引 0 为 (−8,53)，1 为 (182,37)。索引 2 的 out00 在 (89,18)，原目标为 230040410/boss00。BB [路线](../../../content/routes.json)将 out00 接回 in04。
- `life/0` 是[右鱼](8510000.json)，`life/1` 是[左鱼](8520000.json)，均为 m、f=0、hide=0。两者没有 revive，左鱼 mbookID 指向右鱼，不能由图鉴引用推出替身关系。两者均有 firstAttack=1，只有右鱼 attack1 写 doFirst=1。先攻意图、首招以及刷新相位是三个问题。
- `mobTime` 分别是数值 86400 和 129600。左鱼的 **Mob.info.removeAfter 是字符串** `"129600"`，层级与类型都和 Map.life 的字段不同。若把 mobTime 解释成秒，折算为 24 与 36 小时。不能据此安排首次出现、随机波动、关服恢复或左鱼消失。两条数据也没有提供先杀哪一边的约束。
- [技能记录](skills.json)沿 14 个绑定读出 12 个等级，重合的是 140/5 和 141/4。200/41–44 的 20 个子键全部引用 8510100。没有从名称相似的异版 Boss 借用技能。旁边普通怪物、活动怪、图鉴默认图不纳入实战集合。
- [服务器清单的地图](../../../../world-travel/research/result/server-file-manifest.csv#L30247)、[三只怪物](../../../../world-travel/research/result/server-file-manifest.csv#L33986-L33988)与 [Pianus.js](../../../../world-travel/research/result/server-file-manifest.csv#L39709)只有目录证据，传送脚本记录 95 字节。[自毁方法](../../../../world-travel/research/result/task055-server-methods.csv#L5247-L5250)、[刷新时间方法](../../../../world-travel/research/result/task055-server-methods.csv#L5420)确认存在数据接口。没有取到对应 079 服务器方法正文。[MobSkill 路径](../../../../world-travel/research/result/atlas/MOBSKILL-PIPELINE.md)、[affected/tile 引用](../../../../world-travel/research/result/atlas/FUNCTION-STRING-ANCHORS.csv#L503-L505)及[开放项](../../../../world-travel/research/source-of-truth/gaps.csv#L43-L50)决定目前证据上限。

### 079 的入口、任务、图鉴与属性

1. [230040410 危险的洞穴](context.json#L1-L41)的 portal/2 为 boss00，pt=7，(1090,46)，script=Pianus。它与战斗图 out00 的 tm、tn 对得上。结合[前图清单](../../../../world-travel/research/result/server-file-manifest.csv#L30246)可优先采用 Pianus.js 作为入口的外部旁证，另一份传送到索引 0 的定义权重较低。
2. [3076 卡勒塔的要求](context.json#L42-L104)在文字中关联 8510000 与 4031253。Check 的完成条件检查 4031251 ×10、4031253 皮亚奴斯尖叫声 ×1、4031256 ×3，未列击杀 ID。4031253 在 Item.wz 写 quest=1。[7302](context.json#L105-L195)又检查 4001085 皮亚努斯的象征 ×1，并列出扎昆、闹钟等物品。这两个任务都不能用来证明必须击杀两侧。
3. [图鉴和物品记录](context.json#L196)中两个模板的 MonsterBook.map 都出现 230040420，左右各有单独记录，即使左鱼 mbookID 指向右鱼也不能合并。右有 49 个、左有 45 个不同 reward ID，交集 31 个。两表索引 23 都有 4001085，都未列 4031253。这个反例表明仅靠图鉴不足以还原任务掉落。对应服务端条目见[物品组](../../../../world-travel/research/result/server-file-manifest.csv#L28665-L28668)、[任务表](../../../../world-travel/research/result/server-file-manifest.csv#L37021-L37025)和[图鉴](../../../../world-travel/research/result/server-file-manifest.csv#L37622)。
4. 两份图鉴描述都提到弱火，与两张模板 elemAttr=F3 相互支持。没有伤害倍率资料。现有 [MSC 冻结资格](../../../../../src/simulation/skills/freeze.mjs#L1-L8)限定状态施加，不执行元素倍率。Q9 首版只区分物理和魔法免疫，保留弱火字段，不附加元素倍率。

## 062 · 逐段追踪 attack2

固定检出状态见 [PROGRESS](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv)。在 lifted/msmain 直接比较常量中未定位可归因于 8510000、8520000、8510100 或本图的专属分支。因此保留可复查的通用分支和未解决的字段映射。下列地址均属 GMS062。

| 位置与状态 | 观察 | 能用来排除什么 |
|---|---|---|
| [005CB531](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L141-L184) · RAW-draft | type 0 候选有原向和取反换边后的平移矩形 | 不能统一用绝对半径代替左右 attack1、3 |
| [005CB531 的区域分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L262-L345)及[指令 005CBB7C 附近](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L4478-L4601) | 抽选调用在前，后有半步、垂直 ±100 查询和位操作 | 支持先抽编号后剔空列。Q14 已定不补抽 |
| [005D0AB2](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d0ab2.c#L27-L57) · RAW-src | 候选集合抽取后移除，索引不重复 | 不能用有放回抽样。仍无法复原官方随机种子 |
| [00861498](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00861498.c) · RAW-src | 按 x 与纵向窗口列出所有匹配高度，未在这里按距离排序 | MSC 的“取最近”与等距优先级仍属模型 |
| [005CDF7C](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L280-L389) · RAW-draft | 按掩码取列、查询高度、写入到期时间、复制和按方向平移矩形 | 释放时沿用原抽样结果，不能逐帧重抽或按可见帧重复伤害 |
| [005CE627–005CE63B](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00173.c#L3246-L3321) | 取平移后左边加半步、底边作为后续调用参数 | [补查 005DB4CD 与调用点](../PRE-INTEGRATION-VERIFICATION.md#L144-L151)已将 +0x34 追到两向量横坐标差，支持以宽 120 和框底中心试验。079 最终显示仍待对照 |

另外三条通路直接关系到双鱼。首先，[005C6499](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c6499.c#L16-L35) 的深度分支不能替代鱼王的 FH 与遮挡测试。其次，[005C5B12](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c5b12.c#L19-L45) 和 [005D5A8E](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d5a8e.c#L29-L86)涉及位置、附框和裁边，攻击判定与玩家选敌要各用自己的规则。最后，[006512C0](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_006512c0.c#L65-L112) 有技能等级与两个乘 1000 的读取点。只作时间单位的旁证，不能解释 35 秒免疫由谁选择或能否连放。

## OpenMS · 门、读取器、离线行为

1. [Pianus.js](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/portal/Pianus.js#L22-L26)传送至 out00。[aqua_pq_boss_0.js](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/portal/aqua_pq_boss_0.js#L22-L26)传送至同图索引 0。对照 079 两者相差一个平台。两份脚本均无召怪或判胜。固定版 gameplay-definitions 中搜索本图及三个模板号，没有找到与时间塔事件对等的双鱼通关处理。
2. [离线怪物策略](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L25-L37)保留 mobTime。[移动元数据](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-movement-metadata.js#L1-L30)区分运动、画面朝向与 noFlip。两侧都只有 stand，没有 move/fly，中央出入口与两侧的静态朝向可独立验证。
3. [命中研究](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L67-L77)使用的示例 9500332 与本场模板号不同。[覆盖声明](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L111-L122)明确 type 3/4 与怪物技能未端到端打通。[复查 079 同号模板](../PRE-INTEGRATION-VERIFICATION.md#L151)发现 9500332 的 attack2 也为 −230..−110。该示例的 attack1 主范围与视觉范围不同，不能据它推断本场 areaWarning 的坐标。
4. [普通攻击读取](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/life-data.js#L391-L412)和[到期结算](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L918-L960)只作为 attack1/3 的起手、消耗与释放参考。[技能状态代码](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-skill-status.js#L24-L49)包含大量职业攻击 ID，和 Boss 主动施放 127、140、141 的方向不同。

## 补证 · HeavenMS 固定版中的鱼王特例

这部分只比较备选解释，与扎昆研究沿用同一个固定提交。

- [刷新点](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/life/SpawnPoint.java#L61-L104)检查在场数量与时间并对正值乘 1000。另有[按 removeAfter 安排清除](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/maps/MapleMap.java#L1935-L1957)的分支。这支持分开建模。它没有证明 079 左鱼的字符串被同样解析。
- [技能处理](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/life/MobSkill.java#L138-L188)中 114 对范围内怪物治疗且 y 另作参数，120 封印、127 驱散。[140/141](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/life/MobSkill.java#L201-L220)分别写武器/魔法免疫，检查相反状态。这一实现的 114 治疗公式与 BB 不同，不能据此推出 BB 的随机区间或 079 精确治疗量。
- [8510100 特例](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/life/MobSkill.java#L283-L314)约五分之一初始点落在 x=0–4 或 180–184、y=78，另一路按施法者 x 附近随机，再将过远点修回 −239..371。[带效果生成](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/maps/MapleMap.java#L2071-L2085)还会向下找地。前两组与 079 的 FH17、23 相交，值得做分层试验。若照搬中央修正，右鱼的普通候选点会集中在右侧，左鱼在左侧。它和 079 整个矩形均匀抽样是不同假说。
- [自毁阈值](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/maps/MapleMap.java#L1365-L1378)在伤害后以 ≤ 判断，[死亡调用](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/maps/MapleMap.java#L1423-L1432)把 action 作为动画参数。8510100 的 action=1 恰好也有 attack1，但同代码中的水雷 action=3 没有 attack3。保持普通攻击、触发死亡和附加伤害三项独立。

## 补充实战记录与 BB 取舍

- **Q1、Q3。** 两侧都有 deadlyAttack 标志。[079 的 127/2 与 127/4](skills.json#L331-L421)各有区域、间隔和概率，没有持续时间。[旧版鱼王攻略](https://wikiwiki.jp/jmsmatome/%E7%AB%8B%E3%81%A1%E5%9B%9E%E3%82%8A/%E3%83%AF%E3%83%AB%E3%83%A1%E3%83%B3%E3%83%9C%E3%82%A6)区分封印与驱散。BB 沿用单人训练场不扣玩家真实 HP/MP。127 对玩家执行一次驱散，涵盖拳手两种变身及冰雷冰破魔兽（2121005）。[驱散清单与已接受攻击的处理](../CONFIRMED-RULES.md#L19-L49)由 BB 确认。原版完整增益名单尚无同版证明。 [Q15](../CONFIRMED-RULES.md#L245-L253) 驱散保留攻击占用与合法跨步，依据和 BB 选择分开记录。
- **Q4。** [旧版鱼王攻略](https://wikiwiki.jp/jmsmatome/%E7%AB%8B%E3%81%A1%E5%9B%9E%E3%82%8A/%E3%83%AF%E3%83%AB%E3%83%A1%E3%83%B3%E3%83%9C%E3%82%A6)记载嗜血单眼怪固定不动，接触与爆炸分开，累计伤害进入 5,000～9,999 时会引爆。[另一份鱼王攻略](https://w.atwiki.jp/tetunoyumi/pages/111.html)也支持这一伤害区间，但玩家受伤数字不同。[玩家记录](https://maplesecrets.blogspot.com/2011/08/guide-for-dexless-sin-scrolled-for-luk.html)进一步区分残血与一次击杀。结合[模板](skills.json#L591-L619)，BB 保留 10,000 HP、仅靠近不爆、直接击杀安全、残血范围自爆。按一次完整请求结算和免控规则见 [Q4](../CONFIRMED-RULES.md#L51)。实际爆区与伤害显示值另测。

### Q8　独立刷新与小怪去留

[台服 2006 年队伍攻略](https://www.ptt.cc/bbs/MapleStory/M.1155751872.A.38E.html)区分单边和双鱼，[日服旧版攻略](https://wikiwiki.jp/jmsmatome/%E7%AB%8B%E3%81%A1%E5%9B%9E%E3%82%8A/%E3%83%AF%E3%83%AB%E3%83%A1%E3%83%B3%E3%83%9C%E3%82%A6)分别描述左右刷新及同时在场。[2010 年双鱼实战](https://lovdcy123.pixnet.net/blog/posts/7048185390)记载先击杀左鱼，再清理另一侧的小怪，最后击杀右鱼后仍有小怪留场。这支持“可共存”和“召唤者先死后小怪可继续存在”，无法由记录逐只确认归属或倒推出统一刷新算法。

[Q8 定案](../CONFIRMED-RULES.md#L131-L146)采用双侧常驻对战的模式，每局两个主目标各出现一次。先死一侧只撤销待召，已生成单眼怪留场，与[扎昆跨阶段留怪](../../../README.md#L83)的处理相近。双鱼全部归零时清场、最后一个退场后停表和手动回城均为 BB 的通关安排。 [Q17](../CONFIRMED-RULES.md#L265-L274) 将合法回城受理定为冻结点，原入口定义不能裁决最后退场与回城的先后。

### Q9　物理、魔法、免疫反馈

- [079 方法清单](../../../../world-travel/research/result/task055-server-methods.csv#L2782-L2792)有 applyAttack、applyAttackMagic、CalculateMaxMagicDamagePerHit 和 CalculateMaxWeaponDamagePerHit，另有 [SummonAttack](../../../../world-travel/research/result/task055-server-methods.csv#L2981-L2985)。方法名支持分类处理，无法单独证明召唤、周期伤害或免疫时的实际数值。
- [2007 年右鱼单刷记录](https://momoyumi.exblog.jp/6613977/)提到等待物防消失。[日服攻略](https://wikiwiki.jp/jmsmatome/%E7%AB%8B%E3%81%A1%E5%9B%9E%E3%82%8A/%E3%83%AF%E3%83%AB%E3%83%A1%E3%83%B3%E3%83%9C%E3%82%A6)记载两类防御会将对应攻击压到 1，和 079 的 x=1 相容。不能据此推断所有特殊攻击都遵循同一公式。
- [OpenMS 的普通技能与召唤判定](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L78-L110)参考 mad 等字段分流，[持续伤害](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L149-L162)也有魔免检查。项目[法师技能数据](../../../../shared/avatar-presets/mage-evidence.json)中九个伤害技能均有 mad，含冰破魔兽 2121005。OpenMS 明示为现代计算模型，只借鉴来源分类。
- BB [按正伤害判断命中](../../../systems/boss-map/skill/attack-targets.mjs#L42-L56)，[火毒合击附毒也依赖正伤害](../../../systems/boss-map/skill/skill-runtime.mjs#L175-L202)。区域附着另按 Q18 检查。Q9 用 0 和 MISS 配合免疫类型提示，避免 1 点伤害误触发效果。扎昆继续全物理，后续评估见[扎昆物魔分类 #97](https://github.com/lithdoo-labs/lrss-msc/issues/97)。

### Q10　免疫间隔、治疗与难度

[079 等级](MEASUREMENTS.md#L94-L108)的 140/5、141/4 原始 time=35，interval 分别为 11、17。[日服攻略](https://wikiwiki.jp/jmsmatome/%E7%AB%8B%E3%81%A1%E5%9B%9E%E3%82%8A/%E3%83%AF%E3%83%AB%E3%83%A1%E3%83%B3%E3%83%9C%E3%82%A6)描述约 30–40 秒的防御、两类防御并非固定轮换，以及约 35,000 的治疗。062 的时间换算和 HeavenMS 的互斥检查见上文。它们不能证明官服一定在结束时续免。

[现有 BB 选技与治疗复核](../REPRODUCE.md#L117-L127)显示，直接沿用 35 秒时，到期两种免疫都能重新入选。考虑单人战斗不能随时换职业，Q10 将每次免疫定为 12 秒，结束后该鱼的两种免疫共同冷却 10 秒。原值仅作对照。1/250、按脚点得到的单向跨鱼治疗、允许治疗范围内存活小怪和 1–3 分钟目标均是 BB 的平衡选择。

## 仍需补的观测

优先取左右各一次完整 attack2，记录起手坐标和朝向、所有实际预警的底边中心、所处 FH、命中前后玩家框及对应列。跨两层和两端采样能区分[三个落区模型](GEOMETRY.md)。再取一侧存活的治疗、两侧免疫重叠、召唤出生点和阈值前后记录。首次刷新、重生及自然消失需要同服连续时间线，单场录像只能说明当场共存情况。

## 证据与 BB 最终取舍

- **[Q11](../CONFIRMED-RULES.md#L200)。** [079 与 062 对照](../PRE-INTEGRATION-VERIFICATION.md#L60-L66)支持区分主动标记和首招资格。右鱼首次有条件优先 attack1 一次，左鱼正常选。2,400 ms 取自现有 BB。
- **[Q12 与 Q13](../CONFIRMED-RULES.md#L210)。** [单眼怪退场和 200 系列](../PRE-INTEGRATION-VERIFICATION.md#L115-L140)能确定每批五只、普攻 600 ms 和身体退场 800 ms。BB 残血引爆先试 500 ms、160×106。首测双鱼共享 10 槽和十个合法点，起手整批预留，仅够一批时轮换优先。上述参数未从原服自爆消息或 `limit` 推出。
- **[Q14](../CONFIRMED-RULES.md#L234)。** [062 时序、079 范围与预警](../PRE-INTEGRATION-VERIFICATION.md#L142-L175)支持先在 S 探地、按底边中心显示。OpenMS 没有完整同类判定。危险框并集查起手、最近地面、保留 46 px 边缘并标线均属 BB 规则。另见[裁边后的组合计数](GEOMETRY.md#L67)。

## Q18　魔法免疫能否阻止区域附着

[079 双鱼的免疫参数](skills.json#L467-L512)和 [062 毒系技能分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cef6f.c#L403-L418)没有说明魔免期间能否重挂状态。[旧版 Boss 中毒记录](../papulatus/SOURCES.md#L87-L91)不能直接证明双鱼对致命毒雾、火牢术屏障的处理。弱火属性也不能推出中毒资格。

OpenMS 将[区域检查](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-areas.js#L54-L83)与[直接命中](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L805-L820)分开。[区域分支](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L1135-L1148)计算持续伤害后尝试施加状态，[魔免计算](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L149-L159)可返回零。未证明这一路径在原服双鱼中完整执行。BB 通过 [Q18](../CONFIRMED-RULES.md#L276-L291) 保留提前铺区的价值，同时避免利用魔免期间刷新附着，因而分别校验技能来源、状态是否写入及实际伤害。
