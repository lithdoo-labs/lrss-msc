# 魂骑士考证与接入方案

适用 MSC、世界旅行（WT）和 Boss 战（BB）。基线为本地 main `05708a34b149bdddcc2481d47c410dba56f43c28`。首版已接入。下文第 1 至 6 节保留改动前的考证、接入设计和校准清单，涉及旧接口及行号时按该基线阅读。数值示例采用满级、飞龙巨剑、速度 6、无加速，时间从受理按键起算。

**最新产品要求**　斗气集中开启后常驻，不倒计时。Q、E、X 三键随开关一起切换，零球也保持开启组。再次按斗气键，零球直接解除，有球发动恐慌。**恐慌出手的同一模拟步清空所有球并关闭斗气集中**，三个攻击键随即恢复关闭组。恐慌的动作锁、特效、声音和已算出的伤害继续完成。收招后再按 V 从零球重新开启。

| 按键 | 关闭 | 开启，0 球 | 开启，1 至 10 球 |
| --- | --- | --- | --- |
| LT · LB / Q | 群体攻击 | 灵魂之刃 | 灵魂之刃 |
| RT · RB / E | 强力攻击 | 轻舞飞扬 | 轻舞飞扬 |
| North · Y / V | 开启，0 球 | 直接解除 | 恐慌，出手即关闭 |
| East · B / X | 虎咆哮 | 灵魂突刺 | 灵魂突刺 |

沿用[标准布局](world-travel-form-skills.md#L13-L24)，LT、RT 对应逻辑 `leftBumper`、`rightBumper`，物理扳机保持预留。South 仍跳跃。East / X 已明确，North / V 用于斗气集中，进阶被动和恐慌都不占新槽位。需求中的“虎咆啸”按 079 原名**虎咆哮**处理，借用勇士 `1111008`，保留原 ID。常驻、恐慌关闭和跨职业借招是产品要求。

### 首版实现与验收

- [共享技能规则](../../src/simulation/skills/dawn-warrior.mjs)和[职业预设](../../projects/shared/avatar-presets/dawn-warrior.mjs)使用满级、飞龙巨剑 `1402036`。关闭用 `null`，开启的 `orbs` 只计可消耗球。一个有效出手只判定一次加球，至少有一名有效接收者时加一球，30% 额外一球，封顶十球。全 MISS 仍计一次，空锁或出手前全部失效不加球。十种恐慌按出手前球数选效果，空放、全 MISS 和失去目标均在成功出手时关闭。忙时拒绝、长按和切图取消不扣球。
- [世界旅行](../../projects/world-travel/systems/adventure-map/avatar/actor-tick.mjs)保留原有击杀计数，伤害数字按各段显示。[Boss 战](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs)按技能一次扣除总 HP。两端同职业切图继承斗气，清理旧图飞行物和未完成的动作。虎咆哮仅对可控目标作 95% 的 10 秒眩晕判定。灵魂之刃最多贯穿五个目标，轻舞飞扬最多三目标两段，灵魂突刺最多八目标四段。
- [MSC 回归](../../tests/regression/dawn-warrior.test.mjs)检查状态、倍率、剑气与轨道。[旅行安装预设](../../projects/world-travel/test/avatar-presets.test.mjs)和 [Boss 战逻辑测试](../../projects/boss-battle/test/initialization.test.mjs)覆盖换键、零球解除、恐慌和动作锁。两个产品均用浏览器验证八职业切换、离线重载和市场空放。[船上键盘测试](../../projects/boss-battle/test/dawn-warrior.browser.test.mjs)从市场带零球过图，验证突刺加球、恐慌出手关闭和收招恢复虎咆哮。
- 旅行验证复用本地已生成的 M8.7 地图包与 Helios 输入，重新构建技能、角色和应用。Boss 战非音频内容约 74.55 MiB，超过原有 72 MiB 临时提示线。未提高门槛。原版尚待实测的部分包括增伤曲线、剑气速度和命中声画相位。恐慌暗黑的施加规则尚无可靠依据，首版未施加该异常。

**接入前后**　[接口探针](../acceptance/evidence/dawn-warrior/experiments.json#L1672)保留了静态四键遗漏技能和普通伤害传入 201 的拒绝样例。魂骑士分别使用条件绑定和每招独立的数字上限。双鱼王原先缺失的七个来源已全部登记，`pianusMagic` 逐个验证为物理攻击。虎咆哮的眩晕时长按来源单独校验，落叶斩仍受 4 秒限制。

[079 资源摘要](../acceptance/evidence/dawn-warrior/cms079.json) · [全部等级](../acceptance/evidence/dawn-warrior/levels.csv) · [逐帧位置和摘要](../acceptance/evidence/dawn-warrior/frames.csv) · [动作计时](../acceptance/evidence/dawn-warrior/actions.csv) · [双向事件样例](../acceptance/evidence/dawn-warrior/timeline.csv) · [倍率候选](../acceptance/evidence/dawn-warrior/factors.csv) · [版本与覆盖](../acceptance/evidence/dawn-warrior/sources.json) · [062 指令索引](../acceptance/evidence/dawn-warrior/gms062.csv) · [离线实验](../acceptance/evidence/dawn-warrior/experiments.json) · [开关及出手探针](../acceptance/evidence/dawn-warrior/controls.json) · [三招容量](../acceptance/evidence/dawn-warrior/capacity.csv) · [复核说明](../acceptance/evidence/dawn-warrior/README.md)

![双手剑速度 6 时，灵魂之刃飞行、轻舞飞扬三目标两段与灵魂突刺落剑的候选时序](../acceptance/evidence/dawn-warrior/timing.svg)

## 1. 版本与技能身份

- **079 数据**来自[固定 WZ](../../source-assets/cms079/manifest.json)和[审定解析器](../../projects/world-travel/scripts/source-build/reviewed-pins.json)。逐个读 `Skill.wz/{ID 去掉末四位}.img/skill/{ID}`、`String.wz/Skill.img`、`Character.wz`、`Sound.wz`，交叉核对[中文技能目录](../../projects/world-travel/research/result/task057-string-data.csv#L22241-L22261)。选用八项魂骑士技能（八位 ID）和[勇士技能虎咆哮（七位 ID）](../../projects/world-travel/research/result/task057-string-data.csv#L21875)，共七个攻击、一个开关、一个被动。另读灵魂迅移作排除用例。以数值最大等级取满级，校验每级连续和对应 `hs` 文本。
- **079 静态线索**引用同版[远攻分派](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L330-L372)和[受击函数](../../projects/world-travel/research/result/atlas/MASS-READING-30FNS.txt#L1378-L1503)。归档存在缺参、匿名变量和浮点表达式丢失。遵循[实现对齐原则](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)，[C-035、C-039](../../projects/world-travel/research/source-of-truth/claims.csv#L36-L40)与 [EV-27](../../projects/world-travel/research/source-of-truth/evidence.csv#L28)只支持变体选择和随机输入，[G47、G48](../../projects/world-travel/research/source-of-truth/gaps.csv#L48-L49)仍开放。本文没有把新增推断登记为 `CMS079-PROVEN`。
- **062 范围**固定 [e7e4ca7](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00194.c#L5377-L5511)。扫描 323 个 `chunk_*.c` 的指令注释，八项及迅移共九个魂骑士 ID 的十六进制和十进制立即数均命中 0 次，虎咆哮命中两次，另七个冒险家对照均能检出。此版样本没有可直接核验的魂骑士分支，扫描不能排除表驱动或动态生成 ID。索引列出 47 段共 928 条指令的地址、行号、`PROGRESS.csv` 定级和摘要，多数为 RAW-draft。虎咆哮可查同 ID 分支，魂骑士仅可类比通用战斗流程及勇士、英雄的同类机制。
- **OpenMS 实现**固定 [07994de](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-rules.js#L10-L54)。用本次 079 数据驱动实际的状态、选敌、计数、技能倍率和槽位方法。图形、战场输出、逐行基础伤害和部分上下文由[探针](../acceptance/evidence/dawn-warrior/probe.mjs)替代。这些实验无法证明官服数值、动画或网络时序。下文标注的建议、样算和待测项均为产品选项，未运行原服或同步录像。

### 1.1 满级清单

| 079 技能 | ID · 等级 | 每目标每段与上限 | 范围或状态 | 原消耗 |
| --- | --- | --- | --- | --- |
| 强力攻击 | `11001002` · 20 | 260% × 1，1 名 | 无显式矩形，随武器 | MP 12 |
| 群体攻击 | `11001003` · 20 | 130% × 1，6 名 | `range=150`，需强力攻击 1 | HP 16、MP 14 |
| 虎咆哮（借用） | `1111008` · 30 | 30% × 1，6 名 | 双向 `(-200,-150)→(200,150)`，95% 眩晕 10 秒 | MP 16 |
| 灵魂之刃 | `11101004` · 30 | 180% × 1，5 名 | `range=300`，有 `ball` | MP 25 |
| 斗气集中 | `11111001` · 20 | `damage=120` | `x=5`，`time=200` 仅存档 | MP 35 |
| 进阶斗气 | `11110005` · 20 | `damage=140` | `x=10`，`prop=30`，需斗气集中 20 | 被动 |
| 恐慌 | `11111002` · 20 | 320% × 1，1 名 | 剑、已积球、斗气集中 1，`prop=80`、`time=7` | MP 17 |
| 轻舞飞扬 | `11111004` · 30 | 230% × 2，3 名 | 左向 `(-150,-110)→(-10,0)` | MP 30 |
| 灵魂突刺 | `11111006` · 30 | 75% × 4，8 名 | 双向 `(-250,-150)→(250,30)` | MP 35 |

缺省目标数、段数按 1 解释，区分于 WZ 明写的 `mobCount`、`attackCount`。原消耗用于校对，建议沿用各产品已有的资源消费策略，避免只为魂骑士引入整套 HP、MP 或技能树。强力、群体、轻舞的 `finalAttack/11101002` 列 30、40，对应剑系终极攻击的关联，不能据此给每招追加一次攻击。本轮未选终极攻击。

**灵魂突刺原地打四段。** `11101005` 是灵魂迅移，10 级 MP 15，描述为移动，无伤害和四段字段，[OpenMS 单独处理位移](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-world-controller.js#L328-L345)。`11111006` 从一级起就有四段，目标上限从 3 每五级增加 1，26 级达到 8。水平半宽在 1、11、21 级依次为 150、200、250。不可接冲锋、推怪或瞬移。轻舞同样在 1、11、21 级切换为 1、2、3 名，始终两段。灵魂之刃在 10→11、20→21 级增加目标时每段 140→115、160→135，取值应逐级读取。

### 1.2 冒险家对照

| 另一个技能册 | 与魂骑士的区别 |
| --- | --- |
| 战士 `1001004 / 1001005` | 满级基础数字相同，前置、`CharLevel`、终极攻击关联不同。 |
| 勇士 `1111002` | 斗气集中 30 级，同为 120、5 球、200 秒。 |
| 勇士 `1111003 / 1111004` | 狂乱之剑、狂乱之斧，30 级 350%、MP 24、90%、9。只能类比终结技。 |
| 英雄 `1120003` | 进阶斗气 30 级，150、10 球、60%。用它会把双球概率翻倍。 |
| 英雄 `1121008` | 轻舞飞扬同框同段，30 级 260% × 2、MP 25。 |

两套斗气的 `state/0..5` 共 12 对解码像素摘要相同，见 [controls.stateMatches](../acceptance/evidence/dawn-warrior/cms079.json)。可在打包时去重。资源引用、技能判定、升级上限和音效仍走魂骑士 ID。

## 2. 斗气和恐慌

### 2.1 三种状态与一次出手

建议在普通形态中增加 `combo = null | {serial, orbs}`。`null` 是关闭，非空就是开启，`n=orbs∈[0,10]`。每次开启分配新的序号，不能以零球判断关闭。**无到期字段，无持续时长更新。** UI 和 Q/E/X 读开关，球体、倍率与 `finish/n` 读实际球数，V 同时看两者。仅在对照资料时换算 `c=active ? n+1 : 0`，所以 `c=1` 为开启零球，`c=11` 才是十球。

1. **079 数据**给出基础上限在 1、8、15 级依次为 3、4、5。原数据满级持续 200 秒，产品忽略该时长。进阶要求基础满级，每四级上限递增，1、5、9、13、17 级依次为 6、7、8、9、10，概率从 11% 到 30%。进阶描述中的增量与满级字段相符，取进阶记录的最终值 140、10，不能把 120 和 140 相加，也不能把两个上限相加。
2. **062 类比**的[勇士终结技门槛](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L2376-L2420)检查 `1111003..6` 和状态字段大于 1。[伤害调用点](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2638-L2694)取值减一，[显示路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e6.c#L969-L984)也减一。三处吻合开关占一位的解释。
3. **OpenMS 实现**将[初始值置 1](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-state-rules.js#L49)，[恐慌要求至少 2](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L362-L366)。[出手](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L554-L616)先选敌、生成伤害，目标数非零才进入[加球](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L976-L1014)。普通攻击每次出手至多一次判定，进阶取一次随机值模 100，小于 `prop` 加 2，否则加 1，最后截到 `x+1`。终结技跳过加球，单独写回 1。[写值](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-state-controller.js#L258-L289)不重新启动定时器。
4. **补充旁证**　[HeavenMS 社区服务端的近战处理](https://github.com/ronancpl/HeavenMS/blob/master/src/net/server/channel/handlers/CloseRangeDamageHandler.java)也把终结技消耗置于普通攻击的目标数检查之外，区分骑士团技能和冒险家技能。此为可变的第三方资料，未纳入固定输入或自动断言，无法证明原服处理顺序。

[离线结果](../acceptance/evidence/dawn-warrior/experiments.json#L71)从 200000 ms 开始，先走 12345 ms。下表的 `n` 均为可消耗球，探针在出手期间只走攻击计时，每次改值后比较 187655 ms。另一路将状态推进至余 1 ms 和余 0 ms，内部值随过期由 1 变 0。这项测试只记录 OpenMS 的倒计时行为。产品无限时，且恐慌后直接回到关闭，均以需求为准。

| 输入 | OpenMS 观察 | 建议落实 |
| --- | --- | --- |
| 灵魂突刺，9 个候选，`n=0`，抽到 29 | 取 8 名、32 行，抽球 1 次，`c=1→3` | 增加 2 球，本次四段全用零球倍率 |
| 轻舞飞扬 3 名，抽到 30 | 6 行，`n=0→1` | 阈值严格小于 30 |
| 有两名目标，突刺 8 行全 MISS | `n=0→1`，无正伤回调 | 至少一名入选即记一次，预筛无敌的实验未入选、未抽样 |
| 突刺空放 | 无随机调用，`n=0` | 无目标不加 |
| 无进阶 4 球，有进阶 9 或 10 球 | 分别到 5、10、10。满球仍取样 | 只在开启且进阶有效时走一次双球抽样，独立于段数 |
| 灵魂之刃出手后目标换代 | 先加 1 球，飞抵时 0 次伤害 | 已出手不回滚，不补选 |
| 恐慌 8 球，命中、出手时空列表、全 MISS | 三例均 `c=9→1`，剩余时间完全相同 | 产品改为 `c=9→0`，出手即关，三键同步恢复 |

**建议的结算边界**　出手关闭已确定。如何处理空放、失去目标与中断，建议按以下边界落地。

- 受理成功时冻结技能、武器、朝向、原点、`n`、倍率、施放序号与本次开启序号。恐慌要求受理时有球，先选 `finish/n`，暂不扣球。动作锁、封印、装备不符等拒绝，或出手前确实被打断，均不扣球。若出手前发生驱散、死亡重置或换职，建议独立清空斗气并撤销未放出的恐慌，禁止回写旧状态。起手已播放的声音无需补播。
- 出手时对预选名单按原身份重验，明确区分未选与已锁空列表。死亡、换代、隐藏或已不可选的目标剔除。只有同次开启下的灵魂之刃、轻舞飞扬、灵魂突刺能加球。只要仍有至少一名合法目标就记一次，即使后续命中检验全部失败。若产品在逐行检验才按免疫置零，建议与全 MISS 同条规则，提前剔除的无敌目标不计。原版免疫分界待测。
- 恐慌在首次跨过攻击释放点且本次模拟提交成功时，把 `combo` 置空。建议空放、已锁目标全丢失、全 MISS 或物免也关闭。拒绝或出手前中断不触发此事件。OpenMS 的 `panicLost` 直接传空列表，另有 BB 合成测试覆盖已锁目标换代。出手后不等扣血、数字、音效或动作结束，不返球、不加球。立即恢复群体、强力、虎咆哮和开启提示，收招锁继续，解锁后再按 V 从零开启。
- 已受理的普通攻击保持原身份与数值快照，包括在关闭时起手的虎咆哮。旧剑气飞抵时，即使换图或重新开启也不得给新状态加球。按场景代、施放序号、开启序号对出手去重。飞行、四行、击退、死亡、声音与渲染回调均无权改球数。

### 2.2 伤害倍率的证据冲突

**能确认的 079 值仅限技能字段与说明。** 基础描述以三点斗气为伤害基准，满级基础 120，进阶 140，恐慌自身 320。尚缺同版函数把这些字段映射到每个球数。两份参考在高球时差异很大。

- [062 勇士公式候选](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00194.c#L5377-L5511) `0065361E` 先读 `1111002` 与 `1120003`，基础 30 级且进阶已学才取进阶记录，用其中一项数值作 D。普通和终结技各有十项间接跳转。按分支排列推断普通 1 球为 D，2 至 5 球加 `floor(k×(基础等级−1)/29)`，k 取 5、10、15、20，高球档额外值为 24、28、32、36、40，均相对 D。终结 2 至 5 球各加 6、16、30、46 和对应 `k=24、64、120、184` 的等级项，6 至 10 球加 250、270、290、305、320。默认越界 100。调用处有两个因子相乘的线索，未还原跳表内容、字段名和完整取整顺序。
- [OpenMS 倍率方法](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L164-L178)单独输入 100，普通技能从 0 至 10 球均返回 100。恐慌 1 至 5 球依次为 100、120、154、200、250，之后封顶。这个方法的输出不包含技能自身 320%，也不能代表整套伤害生成器。
- **建议实验值**取 062 分支次序，假设魂骑士 20 级满级对应等级项比率 1，进阶 D 取 140。零球按 100，无终结。只按满级列出，保留替换表的能力。低级不能直接代入 29。基础单独套算三球会得 130，与文本按 120 理解不一致，须优先实测。

| 可用球 n | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 普通因子 % | 100 | 140 | 145 | 150 | 155 | 160 | 164 | 168 | 172 | 176 | 180 |
| 终结因子 % | — | 140 | 170 | 220 | 290 | 370 | 390 | 410 | 430 | 445 | 460 |
| 基础伤害 100 的恐慌 | — | 448 | 544 | 704 | 928 | 1184 | 1248 | 1312 | 1376 | 1424 | 1472 |

见[可计算样例](../acceptance/evidence/dawn-warrior/factors.csv)。建议在各产品现有逐行基础值上做一次技能倍率与一种斗气因子的计算。正值 `max(1, floor(基础值 × 技能百分数 × 因子 / 10000))`，MISS 保持 0，最终按产品允许的上限截断。恐慌只用终结列，避免叠乘普通列。先以此做对照实验，正式平衡需另行确认。恐慌的 80% 对应等级文案“暗黑攻击”，`time=7` 暂按 7 秒候选。建议只在正伤且允许控制的目标上抽一次，单独核对怪物暗黑的效果、刷新与免疫。不得套用眩晕或玩家受暗黑的 75% MISS，首版未验证时保留字段，禁用未经验证的减益。

### 2.3 球体、中心与消散

[079 帧表](../acceptance/evidence/dawn-warrior/frames.csv)的两套 `state/0` 均为 72×73、原点 (36,36)、无 delay。`state/1..5` 约 42×42，均有 `delay=300`、`a0/a1=64/255`、`z0/z1=300/100`。解析为中心与独立球素材。基础色偏蓝，进阶偏粉。两套 6 帧均不能整条循环。

[062 槽位更新](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e6.c#L2212-L2507)与 [OpenMS 动态球体](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combo-presentation.js)共同支持五个环位、两套颜色。设球编号 i 从 1 到 10，仅显示 `i ≤ n < i+5`，帧号 `floor((i+1)/2)`，1 至 5 用基础册，6 至 10 用进阶册。中心在零球时隐藏，1 至 5 球用蓝色，超过 5 换粉色。OpenMS 实际请求冒险家两个 ID，探针替换贴图只验证槽位与时钟。

| n | 0 | 1 | 5 | 6 | 9 | 10 |
| --- | --- | --- | --- | --- | --- | --- |
| 环上蓝球 | 无 | 1 | 1–5 | 2–5 | 5 | 无 |
| 环上粉球 | 无 | 无 | 无 | 6 | 6–9 | 6–10 |
| 显示总球数 | 0 | 1 | 5 | 5 | 5 | 5 |

建议中心跟人物表现坐标 `(x,y−40)`，半径 40，角距 1.2566368，转角 `−2πt/2000`。按[采样结果](../acceptance/evidence/dawn-warrior/experiments.json#L1076)先截断初始偏移再旋转、就近取整，相位用模拟时钟对 2000 ms 取模，整环持续转，换向不翻转或重置相位。新增球 300 ms 从 3 倍缩至 1 倍，透明度按素材插值一次。探针只测容器透明度，最终混合与人物前后层需截图确认。清零时参照 OpenMS 按 `200+60×(i mod 6)` ms 错开淡出，中心 i=0。062 对物理槽号的映射待确认。淡出不延迟状态或按键更新，新球可打断同槽淡出。切图销毁旧场景全部实例。

## 3. 剑、动作与选敌

### 3.1 首选双手剑

建议首套预设采用 **飞龙巨剑 `1402036`**。079 的 `Character.wz/Weapon/01402036.img` 为 110 级、PAD 105、类型 40、`attack=5`、速度 6，`stand2 / walk1`，残影 `swordTL`，音效组 `swordL`。同为 110 级的狂龙闪电剑 `1302059` 是单手剑，类型 30、`attack=1`、速度 5、`stand1 / walk1`、`swordOL`。它有 `swingOF`，缺灵魂之刃引用的 `swingTF`。在找到单手持剑姿势回退规则前，先以双手剑覆盖全套动作。恐慌明确要求剑，[OpenMS 武器分类](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-rules.js#L10-L22)也给出 30、40，不能推出所有技能仅限双手剑。

[079 攻击变体表](../../projects/world-travel/research/result/map/MAP-ATTACK-SELECTION.md#L42-L64)在未持武器时第 5 类为空，不能沿用第 7 类的 `swingO`。用 [OpenMS 第 5 类候选](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/weapon-usage.js#L3-L14)与实际武器、残影、身体三个动作集合取交集。强力、群体、恐慌都没有自带 `action`。建议在受理时从下表五项选一，锁定整次动作、剑光和判定框。等权可作为可回放的初值，原版权重待测。

| 动作 | 079 `Afterimage/swordTL.img/0` 左向矩形 (左,上,右,下) | 残影子帧号 | 出手 / 收招 ms |
| --- | --- | ---: | ---: |
| `swingT1` | (−100,−95,−47,2) | 2 | 450 / 800 |
| `swingT2` | (−86,−87,−31,−8) | 2 | 450 / 800 |
| `swingT3` | (−87,−83,−28,24) | 2 | 450 / 800 |
| `stabO1` | (−110,−32,−16,−10) | 1 | 350 / 800 |
| `stabO2` | (−127,−32,−44,−10) | 1 | 350 / 800 |

残影组 0 至 9 的框一致，10 至 16 的三种挥砍远边分别改成 −110、−96、−92。先跟随 [OpenMS 构建读取组 0](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/combat-data.js#L62-L64)，颜色组和实际攻击范围的对应待核。右向投影为 `[−右,−左]`，纵向原样。武器悬空、剑光层和动作别名需逐帧校对。

- **强力与恐慌**用上述矩形取一个目标。恐慌另带 `finish/1..10`。按 [062 减一并限制 1 至 10](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e4.c#L1289-L1323)及 079 分支名，建议取一次 `finish/n`，包含第 6 至 10 档。不能在清球后查当前状态。
- **群体**先在所选动作框内试取 1 名，成功后仅将面向远边扩至 150，再查至多 6 名。[062 的 `1001005` 两次查询](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4754-L4893)与 OpenMS 对 [`11001003` 的分派](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L577-L582)和[扩框](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L1027-L1034)一致。用面向右的 `swingT1`、半宽 6 的接收框，单独 x=130 落空，加入 x=80 后两个都入选。不要把 150 做成角色周围的固定半径。
- **轻舞**采用技能矩形，朝右 x 为 10 至 150。079 `brandish1` 引用 `swingOF + stabOF`，`brandish2` 引用 `swingT3 + swingTF`。[062 英雄分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4336-L4365)按 30/31 和 40/41 选 `0x3D/0x3E`，另有[两种特效路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e4.c#L1234-L1274)。建议单手剑用 `brandish1 + effect/0`，双手剑用 `brandish2 + effect/1`，路径尾号仍待原画面对照。OpenMS [优先第一个动作](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-action-rules.js#L1-L8)，探针在类型 40 得到 `brandish1`，与双手剑实际姿势覆盖冲突。
- **突刺**采用对称矩形，身后可中。忽略同一接收者的重复身体框，按横向距离和稳定顺序取前 8，保留原目标序号。每人四段独立结果，整次攻击仅一次选敌，不能每段另选八名。角色翻身不移动已落定的攻击框。

### 3.2 灵魂之刃的弹道

**079 静态线索最强的是发射画面的额外 ±70 px。** 设 d 为朝右 +1、朝左 −1，人物位置 (X,Y)。[`0095C5B2` 端点](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L330-L356)给出基础起点 `(X+d×b,Y−28)`，b 来自调用参数 `[EBP+10h]`，远端 `(X+d×range,Y−28)`。中间有[截断与选敌分支](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L357-L459)。[拷贝后专门比较 `0x00A9634C = 11101004`](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L631-L669)，按朝向给横坐标加 70 或 −140+70，再计算飞行长度。额外偏移不应叠到选敌范围或远端。

[弹体次数与创建循环](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L615-L829)和[逐目标计时](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L848-L914)分离。WZ 有一条 `ball`、无显式多发计数。结合 [062 通用调用的零参数样例](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L2761-L2794)和[横距乘常数](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ea.c#L1596-L1606)，优先验证**一枚穿透剑气、五个独立到达时间**。b、地形过滤、终点是否随目标改变、系数常量和分支归属都未完全确认。

**对照**　OpenMS 的[搜索](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L503-L519)和[飞行](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L732-L766)采用 65 px 起点、[20 px 逐步扩宽的条带](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/weapon-usage.js#L161-L182)、每目标一枚飞至身体中心、欧氏距离乘 1.5 ms/px。输入 x 为 30、90、130、170、230、290、295，轴线 Y−28，前一个在近盲区，最后一个超上限。实测五枚各飞 37、97、157、247、337 ms。空放仍有一枚飞 352 ms。不能把这个 65 再和 079 的 70 相加当作已证实起点。

**首轮候选**　令 b=0，用 MSC [`rayContact`](../../src/simulation/skills/ray.mjs#L1-L15)显式从 0 搜到 300，中心线 Y−28，每 20 px 一段，半高 `floor(段起点/4)`，在同一段按稳定顺序取目标，最多 5 名。每人取首个相交框在轴向的瞄点，保留原锁。只画一枚从 X+d×70 飞往 X+d×300 的直线剑气，空放也飞。飞行采用 `floor(max(0,轴向瞄距−70)×1.5)` ms，最近 70 内的有效锁按出手瞬间计，优先实测贴身与遮挡。攻击来源仍为物理剑技，无飞镖、拳套近身替招或影分身。

| 朝右瞄距，朝左取反 | 70 发射 | 90 | 130 | 170 | 230 | 290 | 300 消失 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 相对受理 ms | 570 | 600 | 660 | 720 | 810 | 900 | 915 |
| 20 ms 首次可见时刻 | 580 | 600 | 660 | 720 | 820 | 900 | 920 |

左右完整正伤例见[事件表](../acceptance/evidence/dawn-warrior/timeline.csv)，该表使用五个已锁的瞄距，不含上述 OpenMS 的 x=30。每个到达点重验同一个目标的场景、出生代和可受击性，丢失一人不终止整枚剑气。速度、首帧、空放尾迹及上下平台命中需分开对照。

### 3.3 关闭时的 East / X　虎咆哮

**079 数据**　[勇士 `1111008`](../acceptance/evidence/dawn-warrior/cms079.json#L454-L508) 取 `111.img`，与[魂骑士昏迷 `11111003`](../../projects/world-travel/research/result/task057-string-data.csv#L22257) 分开。后者要求已积斗气。关闭时不应借用需球的终结技，也不带龙咆哮 `1311006` 的消耗和自眩晕。虎咆哮在原地发动，按脚点向左右各 200、上下各 150 取至多六个不同目标，各一次 30% 伤害。说明中的范围 200% 已体现在坐标内。`prop=95`、`time=10` 对应眩晕概率与秒数。建议开启斗气后已施加的怪物眩晕照常结束。

[逐级原文和字段](../acceptance/evidence/dawn-warrior/levels.csv#L202-L231)及[怀旧冒险岛资料库的勇士技能页](https://mxdzlk.com/skill/1111008/)可对读满级参数。079 的 4 级节点缺少 `prop`，另有键 `58`、值 38，文字为 58%、5 秒。保留异常，不把 38 当概率。首版取 30 级，其他等级若开放需单独处理。

**062 同 ID 分支**　[第一处](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5148-L5174)及[第二处](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001f3.c#L532-L608)均比较 `0x10F3E0`、`0x14011E` 等，只有虎咆哮传标志 1，第二处还使用坐标差。共用的[函数 `0042DC18`](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010b.c#L2545-L2580)在开关允许时按标志 1 或 0 选择 1500 或 2000 的间隔。可列为检查震屏的线索。不能据此确定震屏、出手帧或怪物眩晕时间，首版先不加震屏。

**OpenMS 实现**　核对[技能类别](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-rules.js#L15-L20)、[逐目标正伤条件](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L787-L819)、[眩晕归类](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-skill-status.js#L25-L28)和[资格、概率及时长](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-skill-status.js#L152-L220)。[实验](../acceptance/evidence/dawn-warrior/experiments.json#L1864-L2025)中左右各三名正伤，共六次抽样、零次加球。两名全 MISS 时零次抽样。单独调状态方法，94 成功且中断待发攻击，9999 ms 仍有效，10000 ms 已结束。95 失败，Boss 预筛后未抽样。

**建议**　伤害沿用物理判定，只给正伤、存活且可控的同代目标各抽一次 `roll % 100 < 95`。成功则取消未释放的怪物攻击，同来源再次成功刷新到 10 秒，不累加。死亡、换代、离图清理。给每个成功目标挂 `mob` 循环，`pos=2` 先试头顶锚，和一次性的 `hit/0` 分离。朝向仅镜像演出，空放也能起手，无位移、无额外推怪、无主动加球。

## 4. 动作、伤害数字和声音的时钟

### 4.1 出手与动作锁

[079 槽名](../../projects/world-travel/research/result/map/MOTION-SLOT-NAMES.csv#L49-L123)依次是 `alert3=47`、 `alert4=48`、`brandish1/2=68/69`、`blade=120`、`souldriver=121`。用名称与 `Character.wz/00002000.img` 对齐，不能把 062 的槽位数字直接当 079 动作编号。参考[现有预设构建](../../projects/shared/avatar-presets/skill-plan.mjs#L17-L34)与 [OpenMS 动作时钟](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/weapon-usage.js#L284-L324)，下表均为样算。

| 动作 | 079 原始 delay，单位 ms | 出手 / 解锁 ms | 施放层与命中层 |
| --- | --- | ---: | --- |
| `swingT1..3` | 300、150、350 | 450 / 800 | 强力 effect 480，hit 两选一 360 或 300。群体 effect 450，hit 三选一各 240 |
| `stabO1..2` | 350、450 | 350 / 800 | 与上述技能分支相同 |
| `alert3` 虎咆哮 | −500、−500、500，借 alert 的 0、1、2 帧 | 1000 / 1500 | effect 17×88=1496，z=−1。hit/0 两帧各 120，mob 三帧各 100 循环 |
| `alert4` | −300、−300、300 | 建议 0 开启 / 900 | effect 7 帧 900。动作分界 600 单列观察 |
| `blade` | −90×5、−120、60、360 | 570 / 990 | effect 1170 与 effect1 180 并行，ball 240 循环，hit/0 约 390 |
| `brandish1` | −120×3、120×4 | 360 / 840 | 单手候选，effect/0 1080，hit/0 180 |
| `brandish2` | −120×2、120×5 | 240 / 840 | 双手候选，effect/1 1080，hit/0 180 |
| `souldriver` | −800、−800、1 | 1600 / 1601 | effect 21×90=1890，hit/0 10×90=900，pos 1，hitAfter 270 |
| 恐慌随普通剑姿 | 见前两行 | 350 或 450 / 800 | 受理时选 finish/n，z=5。通常 14 帧 1050，唯第 6 档 16 帧 1110。hit 两选一各 300 |

[速度 5、6 逐帧计算](../acceptance/evidence/dawn-warrior/actions.csv)取每帧 `floor(abs(delay)×(speed+10)/16)` 后求和 D，建议每帧最短 1 ms。带符号的别名动作以负帧绝对值之和为原始预备长度，普通全正动作取总长减末帧，出手取 `floor(D×原始预备长度/原始总长)`。`souldriver` 借 `alert` 三帧，速度 5 的 1 ms 尾帧会被截成 0，保底后为 1500 / 1501。勿再次调速或把所有技能都套[只累计负帧的算法](../../src/simulation/skills/cast-effects.mjs#L1-L10)。

`blade` 借 `swingTF` 的 0、1、2、2、2、2、2、3 帧，`move` 最低到 (11,−34)，末帧 (16,0)。位移只投到形象和相应挂点，按朝向镜像一次。主 effect 首帧 1×1 占 180 ms，`effect1` 的 z=−1。`ball` 四帧各 60 ms，原点依次为 (71,70)、(74,61)、(56,64)、(64,71)。不能统一居中、裁掉空帧或随人物回身翻转。`hit/0` 的末帧缺 delay，按 [OpenMS 默认 120](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/skill-data.js#L174-L181)暂取 `90×3+120`。这是局部回退，禁止给静态斗气中心套同样的补帧规则。

### 4.2 四段伤害与单次落剑

**先分清三个时间。** 角色出手决定攻击结算，目标上的特效可以提前播放，数字逐行出现。下表是[按毫秒生成的候选序列](../acceptance/evidence/dawn-warrior/timeline.csv)，并非从原版录像量得。`j` 为零起始目标号，`i` 为该目标的行号，`T=min(70×j,280)`。

| 技能 | 目标 | 目标特效起点 ms | 数字出现 ms |
| --- | --- | ---: | --- |
| 虎咆哮 | 第 1 至 6 名 | 1000+T | 1000、1070、1140、1210、1280、1280 |
| 双手轻舞 | 第 1 名 | 320、680 | 320、680 |
| 双手轻舞 | 第 2 名 | 390、750 | 390、750 |
| 双手轻舞 | 第 3 名 | 460、820 | 460、820 |
| 灵魂突刺 | 第 1 名 | 1330 | 1600、1720、1840、1960 |
| 灵魂突刺 | 第 2 名 | 1400 | 1670、1790、1910、2030 |
| 灵魂突刺 | 第 5 至 8 名 | 1610 | 1880、2000、2120、2240 |

- **062 类比**　[目标基准](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5428-L5454)给出 280 上限，[循环](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5733-L5765)每目标累加 70，行号传入[受击排程](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L5345-L5369)，普通行再加 `120×i`。灵魂突刺暂按 `1600+T+120×i`。强力、群体、虎咆哮、恐慌取动作出手加 T。飞行技能用自己的到达时间。
- **轻舞特例**　[双手](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5678-L5695)首次加 80，第二次在同一位置累加 240，[单手](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5805-L5811)第二次累加 160。叠加第二行的通用 120 得双手 `240+T+[80,440]`，同速单手 `360+T+[80,360]`。额外基准、累计方式与魂骑士是否复用英雄分支尚需双手剑录像确认。OpenMS 探针两招的近战行都在 impact 内生成，不能用于校准显示间隔。
- **079 专属线索**　[`0069960D`](../../projects/world-travel/research/result/atlas/MASS-READING-30FNS.txt#L1470-L1495)检查正伤、路径和坐标，并对 `0x00A98A5E = 11111006` 等技能额外要求 `[EBP+24h]=0`。[同版另一调用](../../projects/world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L1213-L1223)传入的相应参数是逐行索引，配合 [062 同族门槛](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L5452-L5479)推断每目标仅首行正伤时开一次落剑，首行 MISS 后续命中仍显示数字，是否补播列为待测。满屏上限是 8 处落剑与 32 行数字。
- **为什么优先提前 270 ms**　079 `hit/0` 前四帧的非透明下边界减原点纵坐标为 −123、−53、−6、+6 px（不含下界）。第 3 号帧恰在 270 ms 跨过锚点。[062 读取资源数值后做减法](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L5509-L5551)，但未解出键 `0x63D` 的名称。结合 `hitAfter=270`，优先测试目标特效从 `1600+T−270` 启动。`pos=1` 参照 [062 分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L2574-L2582)取[目标位置对象](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L2742-L2745)，优先对齐目标脚点。不能把这 270 又加到四次数字上。
- **落地限制**　要在 1330 ms 精确筛首行正伤，需要可重用的预判结果。建议仅在可隔离随机序列、稳定冻结候选与首行抽样时预播，出手提交同一抽样并重验目标。中断、失效或换代要撤掉预播层。若宿主只能在实际结算时得知正伤，先在出手后按时钟定位到应有的帧，记录缺失的预备帧。不要为特效提前扣血、改球、重复抽伤害或揭示无敌目标。

**数字建议**按目标头顶（WT 可先取接收框顶中点）向上 `15+30×i` px，分别浮动和淡出 1000 ms，逐行保留 MISS。受击位置和头顶数字使用不同锚。到时前可跟随同代目标，开始显示后固定，死亡保留已提交数字及死亡反馈，未提交飞行命中作废。多段近战按目标一次提交多行结果，出字不重复扣血。20 ms 模拟使用绝对截止时间，首次跨过时触发一次，带入余量。570 的视觉事件首个模拟帧为 580，1601 的解锁为 1620。每个时点独立取整，禁止累积舍入。

### 4.3 声音和播放位置

[079 声音摘要](../acceptance/evidence/dawn-warrior/cms079.json)包含原始片段摘要与 WZ 时长。下表为 `时长 / 首个显著窗 / 峰值窗`，单位 ms，后两项来自本次离线测量，均相对音频文件起点。每 10 ms 计算一次能量，以相对峰值 −30 dB 为阈值，不裁剪解码填充。

| 音源 | Use 或 Attack | Hit |
| --- | ---: | ---: |
| 强力攻击 | 643 / 140 / 190 | 无 |
| 群体攻击 | 1048 / 120 / 380 | 无 |
| 虎咆哮 | 2714 / 110 / 870 | 无 |
| 灵魂之刃 | 1783 / 640 / 840 | 478 / 70 / 100 |
| 斗气集中 | 420 / 80 / 270 | 无 |
| 恐慌 | 2399 / 90 / 530 | 无 |
| 轻舞飞扬 | 1407 / 80 / 160 | 821 / 50 / 110 |
| 灵魂突刺 | 1948 / 100 / 680 | 无 |
| `Weapon.img/swordL` | 363 / 120 / 180 | — |

建议受理起播专属 Use 一次，解除与进阶被动不播。灵魂之刃 Use 已带约 640 ms 的起音前段，等待出手再播会整体错后。灵魂之刃和轻舞的技能 Hit 先按每个正伤行的显示时间发一次请求，例如双手轻舞首目标的首个显著窗约在 370、730 ms。其余先按每目标一次正伤使用怪物 Damage，致死按宿主只播一次 Die，`swordL/Attack` 保留作对照。不得重复请求默认声和分行声。多目标同刻的混音限流另测，不能影响逻辑。进阶无声音字段，恐慌与虎咆哮的尾音可跨到下一次动作，音频长度不控制动作锁。

## 5. 三处接入的分工

### 5.1 MSC 与共享预设

按 [MSC 目录约定](../../msc/README.md#L1-L12)使用 `src/simulation/skills`、`src/presentation` 和共享预设。WT 与 BB 分别负责战场和事务，共享按键判定、动作时序、斗气状态、倍率函数和投影数据。以下为拟改项。

| 入口 | 基线行为和接入建议 |
| --- | --- |
| [预设装配](../../projects/shared/avatar-presets/loadouts.mjs#L95-L123)、[资源读取](../../projects/shared/avatar-presets/skill-content.mjs#L22-L60) | 加独立 `dawn-warrior` 预设和提取器。每技能自带 20 或 30 级，按 ID 去掉末四位建册，兼容七位的勇士技能。预览收齐九项，运行时七个攻击、一个开关、一个被动。当前强制读 Use、武器声写死 tGlove、序列要求正帧长。为被动显式允许无声，单独读剑声、静态中心与分支，缺 delay 的例外限定到技能和帧。 |
| [技能集绑定](../../src/simulation/skills/player-skill-set.mjs#L65-L101)、[按住判定](../../src/simulation/skills/cast-admission.mjs#L61-L73) | `used.size` 要求定义与静态键完整对应。新增普通形态下可校验的条件绑定，每行四槽独立验重。合并关闭、开启零球与有球三行的可达 ID，跨行同槽复用按 ID 去重，覆盖七个攻击与开关。被动单独校验，拒绝孤立定义。保持原校验覆盖其他职业。斗气不更换人物身体或 morph。恐慌作为 V 的一次性分支，即使解析成 `attack` 也要保留 `repeatable=false`。 |
| [出手与重复](../../src/simulation/skills/skill-timing.mjs)、[投射物](../../src/simulation/skills/projectile.mjs#L15-L82)、[投掷](../../src/simulation/skills/throwing.mjs) | 复用按键边沿、目标与行号偏移。为灵魂之刃增加“单一画面、多个预选目标和各自到达时间”的投射策略。现有锁定模式跟随单个目标，扫掠可重新选敌，投掷另带拳套、镖与分身语义。预选和画面共享冻结的原点与方向。 |
| [人物投影](../../src/presentation/components/ms-avatar/src/plan-projection.mjs#L133)、[姿势几何](../../src/presentation/components/ms-avatar/src/visual-geometry.mjs#L6)、[技能绘制](../../src/presentation/components/ms-skill-visual/src/ms-skill-visual.mjs#L9-L20) | 先解析身体动作别名和 move，再投射武器与技能挂点。独立表示一套中心和球，最多 12 个预备槽含旧色淡出。围绕各自原点缩放，连同可见边界、裁剪、命中区域外的特效、[透明度](../../src/presentation/components/ms-skill-visual/src/effect-opacity.mjs)和 GPU 批绘路径一起验证。 |
| [设置项](../../projects/shared/game-settings/avatar-settings.mjs#L23-L33)、[装备预览](../../src/presentation/settings/loadout-preview.mjs#L52)、[状态更新](../../src/presentation/settings/pickpocket.mjs#L1-L13)、[浏览器展示](../../src/presentation/settings/game-settings.browser.mjs#L102-L130) | 设置增加职业、默认剑和两组 Q/E/X 说明，四槽显示当前图标。V 分别提示“开启斗气集中”“解除斗气集中”“恐慌 · 消耗 n 球”。进阶仅作被动说明。现有敛财投影会隐藏无剩余秒数的状态。另传 `{active,orbs,icon}`，开启显示 `n/10` 含 `0/10`，无秒数、进度条或临期闪烁。关闭当步隐藏，去重比较包括球数和按钮分支，补中文无障碍标签。 |

**预载与渲染**　按套装版本准备两组 Q/E/X 资源、十档终结、状态、声音与另一组图标。以命名空间、键和内容摘要去重。`finish/n` 只播放一支，`hit/k` 只选一支，`effect1` 为并行层。预先固定可复用实例和贴图，球变化只更新可见性、位置、缩放和时间。转身、切键、预览和切图不得触发战斗中的同步解码或整图重建。核对资源驻留与释放、旧场景实例、同一人物的层级顺序及新旧渲染路径一致性。

### 5.2 输入时序与跨场景约定

**可复用部分**　[召唤开关与场内实体](../../src/simulation/skills/player-summon.mjs#L85-L102)分离。[WT 交接](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L79-L86)与 [BB 初始化](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L32-L49)能复制已开的召唤。用现有方法模拟 15000 步、每步 20 ms，再分别调用到达和初始化方法，[两次均保留开关且为新对象](../acceptance/evidence/dawn-warrior/controls.json#L2-L13)。斗气只借这个常驻和交接方式，单独保存 `combo`。不创建召唤实体，不占召唤槽，不借变身或敛财的计时器。现有 [WT](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L162-L183) 和 [BB](../../projects/boss-battle/systems/boss-map/runtime.mjs#L204-L210) 允许部分召唤解除先于忙碌检查，斗气不采用这个例外。

**出手位置**　[MSC 节点判定](../../src/simulation/skills/skill-execution.mjs#L5-L11)与 [BB 节点释放](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L240-L274)用两种剑姿交叉测试。[合成恐慌的 8 种输入](../acceptance/evidence/dawn-warrior/controls.json#L26-L147)覆盖命中、全 MISS、空锁和出手前换代。挥砍 450 ms 在 460 ms 步出手，刺击 350 ms 在 360 ms 步出手。每例恰好一次请求，至 800 ms 才解锁。建议共享函数接收当前步骤的出手记录，按冻结的 `serial` 判定加球或关闭，随战斗结果原子提交。这里实测的是现有方法和合成输入。[12 种状态 × 4 键和 8 个关闭预期](../acceptance/evidence/dawn-warrior/controls.json#L227)是供后续实现对照的需求样例。

**建议两端统一处理顺序**，以一帧 20 ms 的模拟边界为例。

1. 只用当前已提交的状态解析输入。开启受理即分配新序号、置零、切换 Q/E/X，播放一次 `alert4` 并锁动作 900 ms。之后静置、暂停、超过 200 秒和满球都不改变开关。出手事务中先处理己方出手再处理同一步来袭和驱散，最后只发布一次。若驱散已在前一步生效，待发恐慌作废。
2. 同帧先收集方向与新按下的逻辑按钮。建议新按优先于按住重试，多键冲突按 V、X、Q、E 固定顺序只取一次，跳跃仍遵循原移动锁。用同一状态快照生成一个命令。已受理的施放保留原朝向与目标，后续转向只影响下一次。使用逻辑按钮和现有按键互换设置。
3. V 只响应新的按下边沿，长按、浏览器 repeat、手柄持续轴值、重试发布都不能另触发。动作忙、眩晕、封印、攀爬、切图准备中均建议拒绝并丢弃，不排队。零球解除在可受理时立即完成，无攻击、声音或新动作锁。成功使用 V 清旧连发，恢复 Q/E/X 需新按。开启动作的 900 ms 内再按 V 不缓存。
4. Q、E、X 仅在本场景确有按下才可按住续发，记录按钮，下一次受理重新解析。不要缓存上一次的技能 ID。切换后的四槽提示立即刷新，动作锁仍有效。切图、换职、控制重置、驱散清除重试资格，长按跨场景不自动发动。站立、走动和可自由跳落状态先沿用普通剑技准入，跳刺可否、趴下、水中、梯绳与平台边缘分别核验，保留现有地图限制。
5. 只在同一职业和同一技能版本的正常换图中传 `combo` 的已提交值及防重所需序号。预加载阶段不搬运临时值，最终离图时取快照。恐慌出手前换场则撤销动作、保留原球，出手已提交则带关闭状态。切图成功后用新场景时钟和位置重建球体，清空旧锁、飞行、数字、尾效、声音队列和旧按键。准备失败回到原已提交状态。换职、版本不同、死亡重开或离开会话清空。设置持久化只存职业，预览不应改变在场状态。

### 5.3 世界旅行

- **输入**　[绑定与命令瘦身](../../projects/world-travel/systems/adventure-map/avatar/form-skills.mjs#L65-L95)当前只把攻击种类和 ID 转给宿主，[外层准入](../../projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs#L38-L84)与[身体动作](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L162-L185)各解析一次。应给[逻辑宿主](../../projects/world-travel/systems/adventure-map/hosts/logical-host.mjs#L83-L112)与浏览器端传递同一份已解析命令、一次性标记和冻结朝向，扩展[身体查询](../../projects/world-travel/systems/adventure-map/avatar/avatar-combat-queries.mjs#L6-L18)。当前只有 throwing 显式用当帧转向。独行客在[收键](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L1113-L1132)后[先走一帧，再传 repeating=true](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L696-L716)，会触发非攻击重试拦截。魂骑士 V 应走真实新按下，不能照抄这条路径。
- **构建**　[form-plan](../../projects/world-travel/systems/adventure-map/presentation/combat/form-plan.mjs#L117-L193)未知职业回落龙骑士表，限定单 release、`atMs < duration`、目标数、行数和 `ball` 所属。为七招按技能核查上限与段数，补齐缺省 1，验收 1600 < 1601、武器多姿势、不同命中变体、轨道选择和弹体。状态与被动独立校验，更新计划摘要、版本和旧回放兼容路径。
- **出手信号**　[逻辑定义](../../projects/world-travel/systems/adventure-map/hosts/logical-definitions.mjs#L7-L14)目前每个 ID 固定节点时间。[建立攻击记录](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L103-L121)时显式带入动作变体、对应节点时间和斗气快照。[节点到时](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L188-L215)即向结果添加一次释放记录，包含场景代、施放序号、开启序号、技能 ID 与重验后的目标数。保留空锁、目标全失效的释放记录和投射物发射记录。后续飞行、合并结果与[失败回滚](../../projects/world-travel/systems/adventure-map/combat/map-attack-runtime.mjs#L97-L118)必须同步传递或撤销它。当前[攻击摘要](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-runtime.mjs#L48-L55)仅凭游标变化或施放记录消失推断推进，不能据此排除取消或区分空放。
- **战斗**　[预选与发射](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L185-L223)需要保留整组剑气锁。用实例号和地图代重验。[逐行结果](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L111-L179)目前每行从 0 至 200 抽取，0 为 MISS，超过 100 会影响击退。[结算](../../projects/world-travel/systems/adventure-map/combat/player/attack-feedback.mjs#L133-L155)按同一次技能对每名目标最多累积一次正伤计次，第三次致死。建议保留三次规则和原基础值击退阈值，将示例倍率用于该职业的显示伤害，正伤和 MISS 与逻辑一致。不要用 32 行去推动 32 次计杀或加球。
- **虎咆哮的准入**　[计划生成](../../projects/world-travel/systems/adventure-map/presentation/combat/form-plan.mjs#L185-L189)把眩晕和 `assaultRange` 绑在一起，[外层](../../projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs#L71-L74)和逻辑宿主会要求落点。只给落叶斩 `4211002` 设置位移条件。[选敌逻辑](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L68-L73)已允许虎咆哮空锁。保持无须落点或目标的行为，从[逐目标判定](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L150-L159)和[受击反应](../../projects/world-travel/systems/adventure-map/combat/player/attack-feedback.mjs#L45-L54)拆出按技能配置的控制效果，分别保留两招的时长、概率、伤害规则与随机序列。
- **虎咆哮的持续状态**　[写入](../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs#L115-L122)和[状态校验](../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs#L150-L164)上限均为 4000 ms。[合成格式 4 用例](../acceptance/evidence/dawn-warrior/controls.json#L14-L25)确认 4000 通过，10000 两处均拒绝。在[反应字段白名单](../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs#L99)与怪物状态记录中新增可校验的来源 ID，限制 `1111008` 至 10000 ms 且按 20 ms 推进，保留旧来源上限。[怪物模拟](../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs#L143-L146)目前通过续写受击时间维持眩晕，归零时还要同步清除来源。[标志投影](../../projects/world-travel/systems/adventure-map/presentation/combat/attack-feedback-projection.mjs#L49-L66)应跟随同代怪物的实际眩晕，脱离[短时反馈列表](../../projects/world-travel/systems/adventure-map/combat/player/attack-feedback.mjs#L148-L155)，不能因切换技能、受击动画结束或列表轮替消失。
- **数值与投影**　若采用候选因子，满球恐慌基础 200 可到 2944。[抖动](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-random.mjs#L70-L78)与[数字布局](../../projects/world-travel/systems/adventure-map/presentation/combat/damage-number-projection.mjs#L9-L35)均有限制，普通 200、金钱炸弹 600。按职业和技能推导并校验新上界，原职业保留旧上界。为预排过的行提供独立标记，避免再次向上堆叠。[特效投影](../../projects/world-travel/systems/adventure-map/presentation/combat/attack-feedback-projection.mjs#L42-L68)同时遍历多种命中轨，显式标定变体防止漏掉第 3 支或重复绘制。[声音收集](../../projects/world-travel/systems/adventure-map/presentation/audio/combat-audio.mjs#L22-L54)和[数字跟随](../../projects/world-travel/systems/adventure-map/combat/player/attack-feedback.mjs#L55-L65)依赖 `ageMs===0`，改为跨截止点触发或先统一量化，避免错过 70 ms 间隔。
- **状态**　扩展[身体记录白名单](../../projects/world-travel/systems/adventure-map/avatar/body-carrier.mjs)、[离图转交](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L77-L91)、[模拟中的驱散](../../projects/world-travel/systems/adventure-map/avatar/actor-tick.mjs#L44-L59)及[设置栏发布](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L686)。[己方先于来袭](../../projects/world-travel/systems/adventure-map/combat/map-combat-phases.mjs#L90-L123)，在角色草稿里应用释放事件再处理驱散。[最终交接](../../projects/world-travel/systems/adventure-map/portal/host/portal-handoff.mjs#L47-L51)从同一份快照读。检查[逻辑推进](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L276-L284)和[表现推进](../../projects/world-travel/systems/adventure-map/presentation/combat/skill-presentation.mjs#L123-L139)两条入口。[有无战斗宿主的分支](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L724-L778)要分别验证。仅在允许攻击且无攻击结算器时，从身体动作跨越释放点生成一次零目标事件，无加球。判定和随机源随该帧草稿一起提交，[成功后发布](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L660-L686)。显示重试不能再写状态、抽样或播音。

### 5.4 Boss 战

- **输入与持久状态**　[技能状态](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L18-L98)的绑定、初始化和驱散都需加入斗气，尤其普通形态提前返回前必须完成清理。[地图换场](../../projects/boss-battle/systems/boss-map/travel.mjs#L114-L119)已有 ID 与版本相同才继承的条件。把状态同步到[进入与刷新 HUD](../../projects/boss-battle/systems/boss-map/game-session.mjs#L175)两个调用点。[输入循环](../../projects/boss-battle/systems/boss-map/runtime.mjs#L161-L246)在移动前处理按下与连发，当帧转向只覆盖部分技能，给七招传同一方向。让 V 只在新按队列解析一次，解除不播施放音，避免重复队列又开又关。
- **选敌和出手**　[受理预选](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L117-L164)与[节点释放](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L233-L263)之间保留 `[]` 空锁和 `key+spawnedAt`。沿用[多框去重和重验](../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs#L27-L65)，补组锁弹道和群体试探。探针用 9 名、每人两个重复框，锁中 8 名共 32 行，其中一名换代后余 7 名 28 行，没用第 9 名补位。双鱼王、扎昆部件、召唤物和船上多只怪各按实际接收身份处理。
- **出手事务**　从[请求时刻](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L166-L180)取动作变体的实际节点时间。`stepSkills` 的近战提交处写入一次释放，剑气则在发射处写入，不能等弹体命中。先核对场景代与施放序号，[过期请求](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L353-L367)和合法空放都可能返回 `targets: []`。合法恐慌按旧快照先取倍率与 `finish/n`，在同一草稿中关闭斗气。保留 `activeCast`、尾效和锁定时长，不伪造目标。让[发布流程](../../projects/boss-battle/systems/boss-map/runtime.mjs#L452-L468)一次安装，重试不重放。
- **伤害分类**　[双鱼王来源白名单](../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs#L1-L17)需将七个攻击全部登记为物理，包含剑气与借用的 `1111008`。状态和被动永远不发伤害请求。[战斗求值](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L317-L389)先检查 140 物免、141 魔免与玩家暗黑，再从场景 min/max 逐行抽取，当前没有应用技能倍率。建议在有效基础值上逐行算一次倍率，限于六位数与场景允许范围，保持 HP 一次减总和、死亡和阶段转换只触发一次，HUD 血条跟随权威 HP。范围需要实测平衡，BB 现有无限制 HP/MP 策略沿用。
- **虎咆哮**　使用 `request.stun={chance:95,durationMs:10000}`。保留[存活、命中与可控判定](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L390-L405)和特殊部件优先顺序。普通 Boss 本体仍吃合规物理伤害，默认不吃控制，按 `capabilities.control` 判断，缺省才用 `part === 'summon'`。[双鱼王场景](../../projects/boss-battle/scripts/pianus.mjs#L27-L38)明确将本体与[嗜血单眼怪](../../projects/world-travel/research/result/task057-string-data.csv#L17980)均设为不可控。沿用 `stunnedUntil`，增加来源和实际开始时间，核对[怪物动作推进](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L153-L185)。现有门槛拦截移动与新起手，既有弹体和区域先推进。只中止尚未释放的攻击，不追溯销毁已发弹体。将[仅认 `mob4211002` 的标志](../../projects/boss-battle/systems/boss-map/skill/skill-presentation.mjs#L52-L75)扩为按来源、接收者和出生代匹配的循环 `mob1111008`。无需启用 `rush`、`punch`、`selfStunMs` 或落点。
- **BB 实测范围**　[左右向合成战场](../acceptance/evidence/dawn-warrior/controls.json#L148-L225)把虎咆哮的 WZ 参数交给现有受理、推进、选敌和结算方法。两个方向均锁定七名中的六名，1000 ms 释放。两名可控存活目标按 94、95 分别成功和失败，成功者清除待处理的碰撞记录，截止时间为 11000 ms。核心和显式不可控的召唤物只受伤，致死和物免均不抽。另用三槽提交四行复现容量错误。实验固定基础伤害为 1，不含双鱼王分类、完整地图或正式预设。
- **反馈与提交**　[运行时](../../projects/boss-battle/systems/boss-map/runtime.mjs#L292-L332)每次请求先提交再重取目标，随后处理来袭和驱散。斗气在同一草稿内按出手事件改一次。补齐全 MISS 时的行显示、同一目标的行距与时间偏移，避免默认 40 px 且同时出字。扩展[命中与轨道](../../projects/boss-battle/systems/boss-map/skill/skill-presentation.mjs#L14-L70)和[音效](../../projects/boss-battle/systems/boss-map/audio.mjs#L62-L96)，区分轻舞每行、突刺首行、恐慌单一分支和剑气多时点。先按职业处理，保留原有隐士、独行客与龙骑士路径。

### 5.5 连续出招与显示容量

[离线枚举结果](../acceptance/evidence/dawn-warrior/capacity.csv)采用 20 ms 向上取整，出手时预留整组行，每行从自己的显示时刻起占用 [0,1000) ms。以速度 6、最快合法收招衔接、满目标、无动作取消、灵魂之刃采用上表五个样例距离为条件。七个攻击加三种普通剑技的刺击计时变体，共 10³ 个三连组合。允许任一初始状态，每个开启组普通攻击有目标就能积球，恐慌后强制关闭。排除中间另按 V 开关和外部重置，`consecutive=True` 的 250 组才可直接连出。脚本还检查第一招最后一行能在第四招最早出手前释放。表中为时间模型，不代表所有组合都能按键打出，也未计入其他职业、入伤或特效。

| 组合 | 三次出手所在帧 ms | 同时可见峰值 | 含待显的峰值 |
| --- | --- | ---: | ---: |
| 开启时 X → X → X（突刺） | 1600、3220、4840 | 32 | 36 |
| 开启时突刺 → 轻舞 → 轻舞 | 1600、1860、2700 | 38 | 42 |
| 突刺 → 群体挥砍 → 轻舞，忽略开关约束 | 1600、2080、2660 | 38 | 43 |

第二行在 2700 ms 时首轮 32 行中还有 30 行，另有两次轻舞共 12 行。第三行无法在给定间隔切换两次，只作额外压力测试。建议先按 **42 条出伤记录**验证可达序列，另测 43 条及更高余量，若待显与可见分池则分开量测。这两项均非所有场景的硬上限。最终按真实输入、出招间隔、飞行距离、承载预算与 HUD 重测。槽位不足时应调整容量，保持数字截止时间和完整段数。

- WT [默认容量](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-content-plan.mjs#L32-L36)取单次最大行数，这套为 32。[超量时](../../projects/world-travel/systems/adventure-map/combat/player/attack-feedback.mjs#L148-L155)会从头裁记录。同步更新计划、投影、动态节点、延时命中和音效队列。旧版的 `numberSlots≤8` 输入另有用途，保持旧回放约束。
- BB [场景初始分配](../../projects/boss-battle/scripts/boss-plan.mjs#L268-L278)为 `min(7,槽数×3)`，单目标只有 3 行时[四段可能直接报错](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L468-L513)。[按遭遇裁剪和补槽](../../projects/boss-battle/systems/game-settings/encounters.mjs#L32-L69)与[预算断言](../../projects/boss-battle/scripts/skill-budget.mjs#L106-L110)要同时覆盖魂骑士。分配器还需检查行实际到期时间，不能覆盖仍在浮动的行。单独计预播落剑、受击、尾音、球体淡出和同时存在的施放层。
- **单计眩晕标志**　不能套用[落叶斩 4 个槽](../../projects/shared/avatar-presets/chief-bandit.mjs#L49-L55)或 WT 的 8 个反馈标志。按速度 6、每 1500 ms 满六名且每次换新目标，`ceil(10000/1500) × 6 = 42` 为同时存活的不同眩晕目标理论上界，再取场景中可控怪数量上限。同目标刷新只占一个位置。这个估算与上面的出伤行数彼此独立。

## 6. 建议实施顺序与验收

| 研究是否足够 | 边界 |
| --- | --- |
| 可以直接实施 | 079 技能、动作资源、三态按键、进阶上限与概率、斗气常驻与恐慌出手关闭、虎咆哮眩晕参数及两端主要接入点。无需等补录像再实现这些部分。 |
| 可以先按建议验证 | 技能取满级、装备飞龙巨剑、V 仅响应新按及忙碌时拒绝、空放与丢失目标仍算出手、全 MISS 的加球规则、换图和驱散策略。用同一套场景分别通过 WT 和 BB 后再作为产品基线。 |
| 不足以声称原版精确还原 | 普通与终结的逐球倍率、恐慌暗黑细节、剑气轨迹、轻舞行距与时刻、落剑预播、震屏和混音。将候选数表与演出参数隔离，实机对照后可独立替换。现有探针没有覆盖整局、完整渲染、实际性能或平衡。 |

| 阶段 | 交付与放行条件 |
| --- | --- |
| 1　共享数据与状态 | 按 079 八项加虎咆哮做独立提取、双手剑动作闭包、音画摘要与版本化预设。先写无渲染测试，三态键表、五分钟常驻、加球、出手关闭、倍率替换、门槛、错误回滚通过再接产品。 |
| 2　两端输入与基础剑技 | 两端一起接四槽、开关、进阶、恐慌、群体、强力、虎咆哮和轻舞。先完成两端眩晕、物理来源白名单、伤害上界、数字与目标容量，未完成前不向玩家开放半套职业。 |
| 3　弹道、突刺与声画 | 对齐选择、冻结、出手与到达，覆盖单剑气多目标和一人四段。接球体、十档终结、命中分支、出字和音频，按同一事件表在 WT、BB 比较。 |
| 4　实机与回归 | 预览与场内 HUD、键鼠与标准手柄、旅行和重开、渲染成本、双鱼王血条与所有既有职业回归。用同版录像或受控记录单独校准下列疑点，记录与样表不同的产品决定。 |

### 6.1 验收清单

以下为后续实现的测试输入与预期。当前只运行了[证据目录](../acceptance/evidence/dawn-warrior/README.md)列明的离线项目。

- [ ] **身份与打包**　对 9 项及迅移负例校验 ID、技能册、每级字段、武器帧别名、图标、`finish/6`、缺 delay 和无声被动。故意混入 `1120003`、`1121008`、`11101005`、`11111003`、`1311006`、未绑定攻击或缺动作应拒绝。预设旧版仍可加载。
- [ ] **按键**　关闭 Q/E/X 为群体、强力、虎咆哮。按 V 后长按超过 900 ms，保持开启 0 球，Q/E/X 为灵魂之刃、轻舞飞扬、灵魂突刺。松开再按 V 立即解除。按[12 行预期](../acceptance/evidence/dawn-warrior/controls.json#L228-L421)覆盖零至十球。另测 V 与 X 同帧、边转边打、长按与切键、掉帧补步、焦点丢失、切图按住。用手柄 LB/RB、Y/B 和用户互换设置复跑，旧按住不得串招。
- [ ] **计数**　固定随机 29 与 30，覆盖 `0→2`、`0→1`、`9→10`、`10→10`，基础无进阶上限 5。单体、3×2、8×4 各一次抽样，空列表及预筛无敌零次，全 MISS 有目标一次。当前攻击不享受自己产生的球。静置越过 200000 ms 并持续到 300000 ms 以上，暂停再继续，零球和满球均常驻。HUD 只显示实际球数，无倒计时，短时间内多次加球都刷新。
- [ ] **恐慌**　逐一跑 `n=1..10` 的分支、倍率和清空。350 / 450 ms 出手前仍有球。拒绝与正常打断不消费。空放、目标死亡、换代、全 MISS、物免在出手步关闭一次。检查重复发布、驱散前后、同帧切图。出手后 Q/E/X 恢复群体、强力、虎咆哮，`finish/n` 和 800 ms 锁完整。解锁后 V 开启零球，旧弹体不加球。只允许可控怪物按已验证策略进入暗黑。
- [ ] **虎咆哮**　关闭时在两侧放七名，验证至多六个身份各一行、不移位、不消耗球。空场和无落点时可放。对可控目标按 94、95 分别成功、失败。全 MISS、致死与不可控目标不抽。成功取消待发攻击，持续到 10000 ms，重复成功刷新，切到开启组不抹除。核对 WT 新来源 10 秒、旧来源 4 秒及 1 秒，BB 本体、部件、可控召唤物，检查 300 ms 标志循环、死亡和换代清理。
- [ ] **范围**　双向测五个剑框，群体只放 130 与同时放 80、130，轻舞前后和边界，突刺两侧各放四个并在第九个位置加候选。同一部件多框只算一次。剑气测贴身、65、70、299、300、远超范围、上下层和障碍。比较[两向条带样例](../acceptance/evidence/dawn-warrior/experiments.json#L1749)的 0 与 65 起点，注意用框相交而非只看中心。
- [ ] **时序与数字**　逐目标对读 `timeline.csv`。额外录制首行 MISS 后三行命中、四行全 MISS、首段致死、最后一帧换代、切图、声音静音再恢复。检查落剑是否只开一次，数字行序、锚点、透明度、HP、死亡、击退与声音均无重复。三连压力例无提前消失、被重排或截掉的字。
- [ ] **场景与 UI**　WT 传送门成功与加载失败、无怪图、切图时剑气在飞、离图与到达同按。BB 市场换装、进出 Boss 图、单体、部件、召唤物、船上多目标、双鱼王 140/141、血条和最终击杀。校验同版本继承及跨职业清空，不能拿旧代事件给新图加球。
- [ ] **渲染与回归**　左右、空中、坡边、镜头边缘和 1→5→6→10→0 球逐帧截图。测图片与音频冷加载、切图峰值、帧耗、资源回收、重试发布无重复随机或重播。回归隐士飞镖与影分身、独行客敛财与炸弹、拳手变身、龙骑士多段及法师投射物。

### 6.2 最需要原版实测的四组样本

1. 固定武器、攻击区间、怪物与防御，分别记录无进阶和满进阶的零、1、3、5、6、9、10 球普通攻击与恐慌。统计同一技能各档非暴击分布，检验三球基准、进阶覆盖、五球后是否继续增长以及取整位置。
2. 原版从开启起连续记录无目标、全 MISS、多目标多段、被免疫、目标死亡、恐慌与后续状态，保留状态栏、环上颜色和按键时间，核实消耗时点和暗黑判定。原版持续时间与恐慌后的开关只作对照，不覆盖产品决定。
3. 双手剑左右各一次空放及一列五怪，标注逐帧角色脚点、剑气中心、远端、轨迹条数、受击帧与数字帧。对照 b、±70、首个目标过近、系数、遮挡与空放消失点。
4. 轻舞双手和单手各一次，突刺首个与末个目标各录一组。同步提取按键、第一帧动作、落剑接触、每行数字、Use/Hit 波形、收招和下一次可按时间。先验证 270 ms 的方向及双手第二行偏移，再调整显示方案。加录虎咆哮的命中、怪物头顶循环、刷新、屏幕位移与音尾，检查朝向差异。
