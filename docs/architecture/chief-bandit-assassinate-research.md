# 侠盗与暗杀考证

适用 MSC、世界旅行（WT）和 Boss 战（BB）。基线 `05708a34b149bdddcc2481d47c410dba56f43c28`，承接[侠盗操作](chief-bandit-plan.md)和[隐士共用隐身术](night-lord-shadow-research.md)。基线显示“独行客”，East / X 只切换隐身。第六节记录本项目采用的规则，第七节记录实际接入点。原版推断的置信度不随项目实现而改变。

**侠盗按 East / X 主动解除隐身时，只按角色当时的面向检查一次暗杀判定框。框内有可攻击的怪物就触发暗杀，框内没有就直接解除隐身。** 不向身后补查，不自动转身。到期、驱散和换图沿用已有处理。

| 问题 | 本轮结论 | 证据界限 |
| --- | --- | --- |
| 名称与身份 | 暗杀能手册明确写“侠盗”。保留 `chief-bandit` 和已有装备、技能、存档 | 079 文案支持名称。沿用内部标识和混合职业预设是项目选择 |
| 三刀还是四刀 | 079 描述四击，等级表一怪三段。062 有首段和延迟单段两次近战路径 | “3 + 有条件的 1”最能同时解释这些材料。079 何时取消末击仍待实测 |
| 何时触发 | 062 和 OpenMS 都能找到暗杀要求先隐身的检查 | 用户指定主动解除时按当前面向的暗杀范围判定，有目标触发，无目标直接解除 |
| 蓄力和必杀 | 满级文案为 120%、累计 12 秒、末击必杀 250%、概率 90%。字段 `damage=600` | 062 支持按 3 秒分档的推断。079 每档实际倍率、取样时刻、暴击基数未闭合 |
| 地图 | 062 首段有支撑与地图限制线索，收招另查落脚。真正游泳和双鱼王洞穴要分开 | 地形影响收招落脚。首段能否在水下发动仍待实测 |

[079 数据](../acceptance/evidence/chief-bandit-assassinate/cms079.json) · [30 级对照](../acceptance/evidence/chief-bandit-assassinate/levels.csv) · [35 帧索引](../acceptance/evidence/chief-bandit-assassinate/frames.csv) · [062 地址与函数状态](../acceptance/evidence/chief-bandit-assassinate/gms062.csv) · [时序推演](../acceptance/evidence/chief-bandit-assassinate/timeline.csv) · [倍率对照](../acceptance/evidence/chief-bandit-assassinate/damage.csv) · [三套离线对照结果](../acceptance/evidence/chief-bandit-assassinate/experiments.json)

## 一　079 能确认什么

按[项目对齐规范](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)，[C-035、C-039](../../projects/world-travel/research/source-of-truth/claims.csv#L36-L40) 均为 `CLOSED-STATIC / A`，[EV-27](../../projects/world-travel/research/source-of-truth/evidence.csv#L28) 涉及攻击变体和随机输入。[G47、G48](../../projects/world-travel/research/source-of-truth/gaps.csv#L48-L49) 仍为 `OPEN-STATIC`，分别覆盖玩家对怪物战斗和怪物技能状态。后者也不能证明玩家隐身的取消时序。台账没有闭合暗杀的按键、选敌、伤害或位移。本次只把 WZ 读数列作内容事实，不新增 `CMS079-PROVEN` 运行时声明。

### 职业名和技能号

- [String 的两本能手册](../../projects/world-travel/research/result/task057-string-data.csv#L3657-L3658) `2290092 / 2290093` 都写“职业：侠盗”。复读 `Item.wz/Consume/0229.img/02290092、02290093/info/skill/0` 均为 `4221001`。[道具索引](../../projects/world-travel/research/result/task057-item-stats.csv#L3382-L3383)也一致。70% / 50% 是提高上限至 20 / 30 级的成功率，与攻击概率无关。
- [技能页标题](../acceptance/evidence/chief-bandit-assassinate/cms079.json#L69-L73)中 `420` 为“侠客技能”，`421` 为“独行客技能”，`422` 为“盗之侠客”。能手册直接给出所需职业，所以建议面板称“侠盗”。这不要求把旧的 421 系技能替换成 422 系，也不意味着 079 各处都用同一个名称。
- [暗杀说明](../../projects/world-travel/research/result/task057-string-data.csv#L22142)写的是隐身接近、四次攻击、最后一击有几率造成致命伤。没有写解除隐身自动发动、必须从敌人背后偷袭、必须蓄满或必定即死。[隐身术](../../projects/world-travel/research/result/task057-string-data.csv#L22095) `4001003` 满级为 200 秒，和暗杀累计上限是两个时钟。

### 数值、动作和声音

[Skill 422.img](../acceptance/evidence/chief-bandit-assassinate/cms079.json#L83-L122) 的 `skill/4221001` 有 `weapon=33`、`skillType=4`、`invisible=1`，仅 `action/0=assassination`。隐藏字段的名字不足以证明发动条件。30 级逐行核对，`mobCount=1`、`attackCount=3`、`lt=(-100,-120)`、`rb=(-10,0)` 全程相同。未见 `finalAttack`、`hit`、单独的 `cooltime`。下表右侧两项均同时核过文案和字段。

| 等级 | MP | 文案攻击力 | damage | 累计秒数 | 必杀伤害 | 几率 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 21 | 34% | 170 | 6 | 105% | 32% |
| 10 | 30 | 70% | 350 | 6 | 150% | 50% |
| 11 | 31 | 73% | 365 | 9 | 155% | 52% |
| 20 | 40 | 100% | 500 | 9 | 200% | 70% |
| 21 | 41 | 102% | 510 | 12 | 205% | 72% |
| 30 | 40 | 120% | 600 | 12 | 250% | 90% |

[079 动作槽](../../projects/world-travel/research/result/map/MOTION-SLOT-NAMES.csv#L66-L67)为 64 / 65。读 `Character.wz/00002000.img` 可见两组别名，身体依次复用其他姿势。技能动作表只点名第一组，第二组的用途还要结合客户端推断。

| 资源 | 实际读数 |
| --- | --- |
| `assassination` | 11 帧，`stand1/0 → swingOF/0…3 → swingO3/0…2 → swingO2/0…2`。有符号 delay 为 −540、−80、−80、80、320、80、80、80、80、80、320 ms |
| `assassinationS` | 3 帧，`stabOF/0、2、2`，60、180、180 ms。最后两帧引用相同姿势，不能去掉其中一帧 |
| `effect` | `action=assassination`，25 帧共 1960 ms。索引 10、15 均为 4×4，最大 alpha 只有 17，各占 160 ms，不能删帧。索引 14、24 的原点 X 为 −13、−20 |
| `special` | 10 帧，每帧 60 ms，共 600 ms。未标 action。两条特效都按各自的原点与帧长记录 |
| `Sound.wz/Skill.img/4221001` | 仅 `Use`、`Use2`，分别链接 `../4121001/Use`、`../4121001/Use2`。解引用后逐条比对字节摘要，标称 2001 / 472 ms。未见独立 `Hit` |

[本地 079 归档片段](../../projects/world-travel/research/result/stage-readiness/forensics/T088-FIELD-9E6CA4-CFG.txt#L653-L662)在 `0098DC24` 测一位，随后可见 `0x1F4`、`0x406849`（4221001）和调用 `0093CB27`。这为表现路径提供同版线索。此处的 500 只是参数，不能据此指定第 4 刀延迟、动作锁或特效寿命。

## 二　062 的一次起手和一次延迟追加

固定 [GMS062-RECOMP-REFERENCE](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be)。下列地址、结构偏移均用十六进制，时长和像素用十进制。[索引](../acceptance/evidence/chief-bandit-assassinate/gms062.csv)记录每段所在文件、起止行、指令地址、外层函数和 [PROGRESS](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv) 状态。以下是静态路径推断。65 段中 23 段标为 `RAW-src`、42 段标为 `RAW-draft`。两者只作定位和提出假设，没有此招的运行时比对。

### 先有隐身，再使用暗杀

1. [状态读取 004BED04](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0012f.c#L4332-L4343)测试状态对象的 `+1D4`。[输入分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L3041-L3051)和[另一处入口](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00166.c#L1321-L1333)在此状态非零时给 `406849` 留例外。[同一状态下的 4001003 路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L2116-L2137)提供隐身术对应线索。
2. [007B8688 的分派](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L2003-L2019)通过连续相减到 [007B99E4](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L2063-L2064)，再到 [007B9341](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L1688-L1692)。[007B9DF7](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L2382-L2403)对暗杀反向要求同一状态为真，经过[返回判断](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L2410-L2427)才能进入 `007A71F1`。这与“已隐身时主动使用暗杀”一致。未找到“解除 4001003 就自动调用暗杀”的证据。
3. [近战主体](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4107-L4120)中的 `[ebp-10]` 是技能号，`[ebp+14]` 用于区分追加。首段该参数为零。[首段专用路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5081-L5103)读取 `3D0CEB`（4001003），调用表现、声音及[状态请求](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ef.c#L1701-L1732)。随后才见[物理伤害计算](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5344-L5362)。这支持起手伴随现身，无法从调用次序确定服务器何时清状态、哪一帧恢复碰撞或是否重复放烟。

### 首段锁敌与追加门槛

- **支撑和地图。** [007A7342 → 007A7396](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4182-L4222)要求移动对象 `+110` 非空，并在地图字段第 1 位（掩码 2）置位时退出。[二段跳路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ef.c#L331-L337)恰好反查该指针，支持“脚下有支撑”的解释。暗杀的判定走技能号，两次进入都可能被拒绝。尚不能从这里推断所有水图一律禁用，尤其要分开测试踩底和悬浮。
- **只查当前方向。** [等级矩形](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4596-L4636)按朝向取反并交换左右，再加当前位置。[查询](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4647-L4676)交给 [005D528B](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L2074-L2081) 限量遍历并做[身体相交](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L2157-L2178)。矩形外沿量的是受击框，怪物脚点可以在 100 px 之外。没有看到自动反向再找、按敌人面向判背刺或全表最近距离排序。零目标的几项专门拒绝中没有暗杀，不能证明原版一定禁止空挥。
- **段数分开。** [007A7FEC–007A8037](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5175-L5203)先置 1，只有首段才读等级记录 `+100` 并限制行数。代入 079 的 3 得三段，追加保留一段。[首段完成路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L6047-L6095)在非追加、类型值为 4、目标数大于零时取首怪 `+150/+158` 的标识和当前动作时长。这个门槛没有直接比较伤害。全 MISS 是否仍追击、首段能否被中断，保留实测项。
- **只尝试一次。** [007ACC49](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001eb.c#L756-L774)保存技能号、[武器类别](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00113.c#L2566-L2584)、当前时钟加动作时长及目标编号。它保存的是武器类别，不能据此要求同一把短刀。[007BCE39](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ef.c#L1314-L1359)到时复查类别、技能等级和技能号，携追加标记和原编号再次调用近战，随后清理待办。这里没有保存起手坐标或朝向。
- **不能换怪。** 追加的第五实参传回[选敌调用](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4647-L4667)，查询函数在[比较对象编号](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L2125-L2134)后还检查相交。即使另一只怪更近，也不能代替原怪。对原目标已经离开、但收招仍有落脚点的情形，编号过滤只能说明没有该目标的伤害。动作、位移、声音能否空放仍待实测。

### 末击如何落脚

[007A7493–007A74E9](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4269-L4292)对落叶斩看技能号，对暗杀看追加标记。暗杀首段跳过落点查询，追加才先查落点、指定动作号 `3A`。它在这里是 062 的动作编号，不能直接套 079 的槽 65。主次动作与 `assassination / assassinationS` 的对应来自用途和资源的合并推断。

[007BCBCF](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ef.c#L1085-L1112)检查动作和待位移状态，随后[取等级矩形首坐标](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ef.c#L1158-L1189)。减半的是 `40684F`，暗杀不走该分支。代入 `lt.x=-100`，向右收招查人物当前 X + 100，向左查 X − 100，与怪物中心无关。[上下各查 80](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ef.c#L1192-L1224)，都可用时比较落差，等距偏下，返回的 Y 有减 1 操作。不能仅凭传入的 80 确定边界是否可取。

[写入位移](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L6180-L6215)使用本次进入近战的时钟和预查坐标。[更新顺序](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e8.c#L5384-L5395)中追加检查在[消费坐标](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L2374-L2416)之前，同次更新有可能落地。因此首选在收招开始时穿出，仍要对帧验证。该处后续还有 600 的时间写入，未证实是无敌、冷却或硬直。首段不应套用落叶斩起手位移，也没有依据给暗杀添加推怪、眩晕或额外保护。

## 三　累计、伤害与末击必杀

**可以复核的是分档线索，伤害公式仍有缺口。** 062 的[状态解读](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00199.c#L1190-L1202)保存系统毫秒时钟。[同一状态掩码](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00199.c#L1903-L1932)对应 `+1D4` 与到期值，函数结尾[再次检查该掩码](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00199.c#L5467-L5488)，把时钟写入 [`+1F8/+200`](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019a.c#L177-L198)，零值还有补 1 的处理。[时钟名称](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00665371.c#L24)和[伤害侧调用](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0066c1d7.c#L1042-L1057)均指向 `timeGetTime`。这比从隐身剩余 200 秒直接猜倍率更有依据。

[0066E1A7–0066E22A](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2823-L2867)检查技能号。时间戳非零时，用毫秒差整除 1000，按等级字段 `+E8` 封顶，整除 3 后加 1，再乘当前伤害中间值。时间戳为零时走另一条浮点置零路径，后面还有[最低值与截断处理](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2927-L2944)。[第 5375 行](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L5375-L5419)是同一组地址在重叠函数内的第二份提升，不能算两份独立证明。没证明起手取消请求后时间戳会保留多久，也没证明两次进近战会冻结同一档。

| 已隐身时间 | 0 至不足 3 秒 | 3 至不足 6 秒 | 6 至不足 9 秒 | 9 至不足 12 秒 | 12 秒起 |
| --- | --- | --- | --- | --- | --- |
| 代入 30 级 time 的档数 | 1 | 2 | 3 | 4 | 5 |
| 以 120% 为基准的待测模型 | 120% | 240% | 360% | 480% | 600% |

- [全等级对照](../acceptance/evidence/chief-bandit-assassinate/levels.csv)均满足 `damage = 文案攻击力 × 5`。但 1–10 级只累计 6 秒，11–20 级只累计 9 秒，按上式分别只有 3、4 档。固定五倍关系本身不能证明字段是各级蓄满值。[062 先读候选伤害字段](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2624-L2640)，[参与百分比运算](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2683-L2688)，之后才走累计分支。没有证据保证 079 沿用 062 的原始输入值和缩放过程。不要把 600 再乘五算成 3000%，也不要把 120 和 600 当作两个独立加成。
- [末击动作读取](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L317-L358)在 `3A` 取等级 `+F4/+1B0`，与概率、必杀伤害的用途吻合。[暗杀专门判断](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2699-L2718)使其他动作跳过这条暴击路径。[成功分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L2719-L2751)写暴击标志，并把“候选必杀值减 100”对应的基数增量加到中间值，随后才累计。还存在[其他状态修正](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L359-L397)。079 满级文案把必杀描述放在末击，等级给出 `prop=90`。结合 062，建议**第四刀能出手时照常判伤，仅对该刀另判 90% 的必杀机会**。不宜用 90% 决定是否出第四刀、是否命中或能否直接秒杀 Boss。
- [离线反例](../acceptance/evidence/chief-bandit-assassinate/damage.csv)把基础值设为 100，忽略防御、浮动和上限。若按 120% 起步，先加基础值的 150% 再乘档数，首档和满档为 270、1350。若把末击整体乘 2.5，则为 300、1500。两组都是对照假设。应在相同装备、相同防御和相同档位下分开记录普通末击与必杀末击，先判加法或乘法，再定数值。

## 四　出字、动作与声画

### 先累加每段间隔，再对齐模拟步

062 [设置动作和时长比例](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4956-L4999)，对第一个目标[以该比例算出的时间为基准，行号从零开始](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5428-L5457)。[暗杀分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5671-L5695)在行号等于 1 时加 240，其余加 80，结果写回同一累加器，再[加入队列并递增行号](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5733-L5759)。[远端累加](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001f3.c#L1191-L1210)与[入队](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001f3.c#L1244-L1261)也有相同常量。因此首批相对释放点是 **+80、+320、+400 ms**。追加重新从第 0 行算，候选为自身释放点 +80 ms。不要对三行套用回旋斩的 120 ms 等间隔。

[试算](../acceptance/evidence/chief-bandit-assassinate/timeline.csv)以受理为 0，按现有[逐帧攻速](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L41-L50)与[释放点](../../src/simulation/skills/cast-effects.mjs#L1-L10)计算。飞羽刃 `1332027` 速度 4，每帧绝对值乘 14/16 向下取整，首段总长从 1820 变为 1592。前三帧负延时绝对值合计 700，释放点取 `floor(1592 × 700 / 1820) = 612`。追加 52 + 157 + 157 = 366，按无负帧取相对 0。共用一条时钟，跨段保留超出的毫秒。特效与音频先按原长独立播放。

| 事件 | 速度 4 推算 ms | 20 ms 步首次到达 | 速度 6 对照 ms |
| --- | ---: | ---: | ---: |
| 现身，主动作、effect、Use | 0 | 0 | 0 |
| 主动作释放点 | 612 | 620 | 700 |
| 前三行 | 692 / 932 / 1012 | 700 / 940 / 1020 | 780 / 1020 / 1100 |
| 首段结束。满足条件才穿出、切换 S、播 special 与 Use2 | 1592 | 1600 | 1820 |
| 末行 | 1672 | 1680 | 1900 |
| 追加身体动作结束 | 1958 | 1960 | 2240 |
| effect / special 自然结束 | 1960 / 2192 | 1960 / 2200 | 1960 / 2420 |

这些是**客户端线索与项目播放规则组合出的候选时序**。062 的伤害计算早于表现排队，不能从出字反推 079 服务器扣血帧。项目可在约 700 ms 一次算好三行，在约 1680 ms 单独算第四行。每行仍在自己的时点显示，MISS 占原行原时间，出字不再扣血。建议用施放序号、阶段、目标实例和行号去重，沿用 30 px 行距。第四刀单独起行还是延续首批高度需看实机。

### 哪些声音有依据

- [首段有一次 4001003 的 1E 请求](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5081-L5103)。[普通表现和追加分流](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5125-L5145)中追加调用 `0079316F`，带入 800，[下游还能看到该参数](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e4.c#L5174-L5190)。相邻的 `1F` 使用另一个技能号 `4F5C6A`。真正的 [4221001 加 1F](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L6180-L6187)在位移前。`007D3E08` [按 1E、1F 分选不同字符串编号](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007d3e08.c#L22-L33)。[远端](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001f2.c#L5051-L5060)传 500，与前述 079 片段形状相似。两个参数的单位、确切用途和资源名映射还需验证。
- **试听建议**　起手播一次暗杀 `Use`，只有进入追加才播一次 `Use2`。按样本长度，速度 4 时二者重叠约 409 ms，需允许同时发声。保留现有解除隐身反馈，单列一组对照试听是否要补烟和隐身术声音。没有同名 Hit 资源，先用已有通用命中反馈和怪物受击声，MISS 静音，死亡声一次。不要把链接到 4121001 当成还要施放那项技能。
- **画面对照**　首段按起手点、面向镜像和各帧原点绘制。穿出后保留原地尾帧，`special` 先按落点试放，并与出发点、跨越中点对照。保留透明小帧和重复姿势，动作锁随身体结束，尾帧无需维持锁。位移发生帧、是否存在残影、特效是否跟随人物或缩放都还缺 079 同版录像。

## 五　OpenMS 实现边界

固定 [OPENMS-REFERENCE](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8)。以下只描述该次检出的实现。它能帮助区分通用近战与暗杀专门分支。

| 环节 | 代码能支持的结论 |
| --- | --- |
| 受理 | [分类](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-rules.js#L15-L25)为 melee。[角色与武器检查](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L269-L306)按原武器类型，[暗杀专门检查](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L338-L359)要求已有 Dark Sight。[地图名单](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L23-L29)和[限制检查](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L300-L307)禁止 `fieldLimit & 2` |
| 选择和解除 | [身体相交后按水平距离排序](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L483-L551)，可取扫过的受击框。过滤死亡、无效、无敌、技能白名单等。[impact / finishImpact](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L554-L616)在处理完目标后请求取消隐身，零目标也会请求。此处因果方向是发动攻击后解除 |
| 段数和伤害 | [段数与百分比](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L43-L68)走通用字段。[控制器](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-controller.js#L173-L199)没有把暗杀列成长按蓄力。[通用蓄力](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L133-L144)、[其他隐身增伤与暴击](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L164-L194)不能模拟本技能累计秒数和末击必杀 |
| 追加和声画 | [候选列表](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L206-L233)来自 `properties.finalAttack`，[尝试追加](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L1049-L1075)需要候选。[资源索引](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-resources.js#L282-L307)能收录 special，但[施放](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L389-L396)与[命中](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L437-L443)分别请求 Use 和 Hit |
| 敛财 | [允许列表](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L63-L65)含暗杀。[逐段判断](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L954-L973)只对正伤害抽取 |

[11 组对照](../acceptance/evidence/chief-bandit-assassinate/experiments.json#L411-L730)把 079 满级字段投给该版本的 `SkillSystem.castStateError`、`SkillAttack.prepare / error / begin / impact / step`、`SkillDamage.generate` 和资源选择。调用一次 impact，再推进 2500 ms。替换渲染、音频输出、人物属性投影、武器抽值与扣血接口。能看到请求，不能证明真实素材加载、完整控制器输入、服务端结算或双端联网效果。

- 前方 +70、+35，选 +35。固定武器抽值 100，双方同级、无防御、无通用暴击，按 600% 和[同级系数 1.1](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/shared/combat-formulas.js#L158-L164)得到三次 660。开敛财、随机值固定为 0，出现三次掉落请求。动作只有 assassination，记录到 effect 与 Use，追加候选为零，未排队、未位移。
- 只在后方 −50 或空场，仍起手和请求解除，零行伤害。改为朝左能打到 −50。物理免疫样本被选中，三行为零，无掉落。非隐身、武器 47、禁移动地图、梯子均遭拒。合成的空中和游泳状态通过这几层检查，不能据此确认原版水下可用。

## 六　项目触发规则与收招考证

用户已明确侠盗的触发规则。沿用 East / X 的解除操作和当前面向，直接使用暗杀的近战判定结果。收招、落脚是本项目采纳的产品方案。蓄力和必杀倍率只作试算。

### East / X 只处理按下沿

| 输入或事件 | 处理规则 |
| --- | --- |
| 可见时按下 | 仍发动 20 级隐身术，沿用 100 ms 动作、480 ms 效果与 200 秒状态。不会因为旁边有怪立即攻击 |
| 侠盗主动解除，暗杀判定框内有可攻击目标 | 现身并对选中的一只怪物施放暗杀 |
| 侠盗主动解除，暗杀判定框内没有可攻击目标 | 直接解除隐身。仅身后有怪且受击框在范围外时也一样，不播放暗杀动作或音效 |
| 原有操作规则拒绝本次按键 | 沿用现有处理 |
| 到期、驱散、死亡、重置、切职业、换图或回滚 | 不从“剩余时间变零”事件启动暗杀。暂停与加载不累计。仅同职业同版本按旧规则带剩余隐身时间，绝不跨图携带目标或追加 |
| 隐士按 X | 仍只切换隐身术，不查询暗杀目标 |

- 沿用[非连发的新按下](../../src/simulation/skills/cast-admission.mjs#L64-L73)和现有按键处理顺序。Q / E、V、Z 及[敛财规则](../../src/simulation/skills/meso-skills.mjs#L18-L26)保持不变。
- 到期与按键同拍时，沿用各游戏的处理顺序。只有实际受理了主动解除才检查暗杀范围。
- 保留宿主现有被动规则。[WT 驱散](../../projects/world-travel/systems/adventure-map/avatar/actor-tick.mjs#L73-L79)清隐身，[BB 的 dispelPlayer](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L57-L70)对普通形态保留隐身。[复跑](../acceptance/evidence/chief-bandit-assassinate/experiments.json#L6-L42)中两边空场按 X 都清零且无攻击，剩 20 ms 推进 20 ms 均到期，BB 驱散样本仍剩 12000 ms。无需为暗杀顺带改变驱散语义。

### 释放时的单向判定

按释放时已有的面向，把 079 等级矩形映射到角色脚点。朝左时 X 为 −100 至 −10，朝右时 X 为 +10 至 +100，Y 均为 −120 至 0。一次释放只使用其中一个矩形。

沿用各游戏的近战选敌规则和受击框，取至多一只可攻击目标。不另设搜索范围、方向优先级或转身规则。

[13 组几何样本](../acceptance/evidence/chief-bandit-assassinate/experiments.json#L43-L191)分别测试 WT、BB 的现有单向选择器。角色朝右，只有 X = −42 的小怪时选不到目标，直接解除。若同时有 X = +75 和 −31 的小怪，只能选到 +75。半宽 5 的小怪中心在 +5 或 +105 时仅贴边，+104 时有 1 px 重叠可选。左右两次独立测试用于验证镜像。

### 触发后的收招推断

1. **先确认首批，收招前只复查原怪。** 起手锁一个实例，首批结算前检查身份、存活和可受击状态，沿用近战锁定。首批有效选中过它，即使三行全 MISS 仍可尝试追加。约 1600 ms 用角色当前位置和锁定面向，在位移前只对原实例重做相交、资格和支撑检查。短刀在装配预设时校验。死亡、同位置重生、移出、跑到身后、受击导致失足、换场景或无落点均放弃追加，首批已结算的结果保留。
2. **通过才移动。** 同一步确认落地和启动收招。末击结算再查实例存活与可受击状态，不从穿出后的位置向前重新选敌。若这 80 ms 间目标已失效，只取消伤害，不倒带位置。未进入追加时不放 S、special 或 Use2，不额外占 366 ms。场景发布失败时整笔回滚，发声和表现只消费成功提交的事件。

### 支撑、墙和游泳

以下查询只用来评估第四刀的落脚，不给主动解除增加地形判断。追加复用[落叶斩的墙检查](../../src/simulation/skills/ground-motion.mjs#L6-L19)与[水平支撑搜索](../../src/simulation/movement/teleport.mjs#L13-L55)，沿锁定方向走 100 px，等距偏下，按支撑线 Y 落地，清速度和插值历史，更新层、平台和接触，不引入法师冷却。合成地形中落差 ±79 可用，±80、同层阻挡墙均失败。这是现有项目的落脚边界，079 实机边界仍待验证。

[五张 079 地图、八个落点样本](../acceptance/evidence/chief-bandit-assassinate/experiments.json#L253-L410)把实际支撑线送入现有查询，假定角色已在起点稳站，表中格式为“支撑线编号 @ X”。没有运行暗杀或 Boss AI。

| 地图 | 起点与方向 | 查询结果 |
| --- | --- | --- |
| 飞船甲板 `200090010` | 9 @ 240 右，18 @ 0 左 | 基线未登记暗杀，两处都失败。当前暗杀收招沿用落叶斩例外，可到 10 @ 340、8 @ −100。测试保留了对封闭区域的检查，排除[船底 19](../../projects/boss-battle/systems/boss-map/deck.mjs#L5) |
| 时钟 `220080001` | 22 @ −25 右 | 到 22 @ 75 |
| 水下世界 `230000000` | 7 @ 25 右 | `swim=1`，即使强制报告已踩底也无落点 |
| 双鱼王洞穴 `230040420` | 17 @ 0 右，28 @ 0 左 | `swim=0`，分别到 20 @ 100（Y 78 → 18）、36 @ −100（Y 168 不变）。按陆地处理 |
| 扎昆 `280030000` | 70 @ −10 左或右 | 到 165 @ −110 或 170 @ 90。部位能否受击须另查 |

### 伤害建议

当前按两款游戏各自的伤害规则结算三段加一段。沿用当前资源消耗规则，079 的 MP 字段只作记录。若后续验证蓄力，建议首批与追加共享一次主动现身时保存的 `clamp(200000 − 剩余毫秒, 0, 12000)`，后续动作耗时不加档。把蓄力倍率和末击必杀分别作为可替换的数值规则，收集 079 同版样本前不直接放大现有抽值。若要单独试算，可从第三节的 120% 文案基数开始，每 3 秒加一档，只有末击以 90% 概率在乘档数前加 150 个百分点，再与无加成版本并排比较。不得把这个试算写成原版定值或让它自动叠加 `damage=600`。

## 七　三处接入边界

### MSC 和共享预设

1. **名称与存档。** 在[共享职业选项](../../projects/shared/game-settings/avatar-settings.mjs#L22-L31)修改中文标签和说明，玩家可见的帮助、预览、浏览器断言同步。保留 `value/loadout=chief-bandit`、文件名、资源前缀、按键映射、默认角色和两个存储键 `adventure-island:world-travel:settings:v1`、`adventure-island:boss-battle:settings:v1`。[旧值恢复样本](../acceptance/evidence/chief-bandit-assassinate/experiments.json#L6-L29)在自由市场 `910000000` 恢复了原职业、速度 120、跳跃 110，BB 也保留扎昆血量除数 12 和蝙魔数 2。这里调用设置模块，没有读写用户浏览器。
2. **能力归属。** [两个预设共用 buildThief](../../projects/shared/avatar-presets/chief-bandit.mjs#L12-L34)，东键都绑定 `4001003`。仅给 `chief-bandit` 的普通形态声明一个可选的“主动解除后攻击”引用，指向本预设 30 级 `4221001`。保持四个技能位，禁止单独绑定，预览沿用[同键两项的提示方式](../../src/presentation/settings/loadout-preview.mjs#L81-L93)。[注册校验](../../src/simulation/skills/player-skill-set.mjs#L53-L110)会拒绝游离定义，显式校验归属、版本、动作、引用次数和东键绑定，保留 `UNBOUND_SKILL` 保护。不可只凭有 `darkSight` 判断，也不能假设 [WT 通用集合标识](../../projects/world-travel/systems/adventure-map/avatar/form-skills.mjs#L65-L83)就是职业名。
3. **资源和时钟。** [提取器](../../projects/shared/avatar-presets/extract_bandit.py#L50-L124)只在短刀分支增加两套动作、图标、effect、special 和两个音频引用。[轨道组装](../../projects/shared/avatar-presets/chief-bandit.mjs#L30-L54)为暗杀的 special 另建定时轨道，[音频打包](../../projects/shared/avatar-presets/skill-content.mjs#L31-L53)增加独立的 Use2 引用。隐士仍按姿势索引 special。按[短刀现行方式](../../projects/shared/avatar-presets/chief-bandit.mjs#L127-L145)只在装配时缩放一次。装备、技能与预览修订一起校验，隐士的资源、影分身和隐身术定义保持原样。

### 世界旅行

- [X 受理和现身](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L162-L227)在主动解除时接入暗杀。[输入入口](../../projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs#L35-L85)沿用现有朝向，[攻击就绪检查](../../projects/world-travel/systems/adventure-map/avatar/form-skills.mjs#L57-L61)按命令类型分流。侠盗主动解除时按当前面向调用一次近战选择器。没有选中目标就沿用现有解除路径。
- [预设检查](../../projects/world-travel/systems/adventure-map/presentation/combat/form-plan.mjs#L145-L207)单独校验暗杀的两段释放，包含首批 3 行、可取消的末批 1 行及过渡时点。[目标视图](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L18-L38)取当前帧主框，[选择器](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L55-L77)按水平距离和配置顺序。保留带地图代次的 `instanceId`。[普通预设结算](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L95-L116)对已有锁定跳过相交。[收招](../../projects/world-travel/systems/adventure-map/avatar/actor-tick.mjs#L33-L47)先筛原实例再查范围，不能让同侧另一只近怪把原怪挤掉。
- [结算](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L80-L93)按正伤害目标累计一次，第三次有效攻击使目标死亡。[节点结束处理](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L205-L218)。保持一个施放编号，首批足以触发第三次计数时直接结算致死，取消追加。其他情况在末击或放弃追加时归并一次，不能漏算首批。若两批全零则不增加计数。
- [注入节点对照](../acceptance/evidence/chief-bandit-assassinate/experiments.json#L192-L232)分别送入 `[110,0,120]`、再加末击 80、仅末击 80 和四行全零。初始计数 1，结果依次为 2、2、2、1。这些样本只测结算函数。安装包另用[实际预设和地图](../../projects/world-travel/scripts/test-hub/verify-form-skills.mjs)验证输入、时间和计数。[现有抽值和数字校验](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-random.mjs#L56-L75)的普通行范围为 0–200。倍率试验还需单独核对上限、击退、黑暗、数字容量与随机序列。

### Boss 战

- [受理顺序](../../projects/boss-battle/systems/boss-map/runtime.mjs#L210-L259)先按键再移动。[隐身切换](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L77-L124)先现身，只有侠盗能用该命令携带的暗杀定义发起攻击。使用受理解除时的当前面向选敌一次，保留已有输入顺序。[release](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L175-L205)优先读节点的行数，第二节点取 1。甲板现行例外见[本游戏的名单](../../projects/boss-battle/systems/boss-map/deck.mjs#L43-L47)。
- [选敌与结算](../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs#L7-L54)使用 `key + spawnedAt`，普通怪可用前后帧并框，Boss 多框逐框相交、按部位去重。保留部位解锁、召唤物、技能白名单和场景代次。[移出样本](../acceptance/evidence/chief-bandit-assassinate/experiments.json#L233-L252)中，换代后旧锁命中数为 0，但目标从 +35 移到 +180 后旧锁仍命中 1 个，只复查原目标的相交后为 0。
- [双鱼王伤害来源表](../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs#L1-L17)在基线中缺少 `4221001`，现已登记为物理。[受击与扣血](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L318-L386)中物理免疫为 140，魔法免疫为 141。预选只读确定性条件，调用 `canDamage` 可能消耗黑暗判定随机数。保留每批原始伤害总和一次扣血，血条随批次更新，死亡、部位关闭或阶段切换后不得穿到新部位。覆盖[资源预算](../../projects/boss-battle/scripts/skill-budget.mjs)中两轨重叠、残存数字、已有增益和下一次施法并存的峰值。

## 八　复核方法与待实测项

在仓库根目录使用本地固定版本的 `source-assets/cms079`、`projects/world-travel/.work/source-build/parser` 和 `.work/references/{maplestory-v62-decomp,openms}`。本轮用 Python 3.12、项目 WZ 解析依赖和 Node 24。以下命令默认只读比对。

```powershell
python -B -X utf8 docs/acceptance/evidence/chief-bandit-assassinate/verify.py
node --test --test-reporter=spec tests/regression/avatar-settings.test.mjs tests/regression/avatar-skills.test.mjs tests/regression/avatar-configuration.test.mjs tests/regression/avatar-loadout.test.mjs tests/regression/avatar-equipment.test.mjs
```

[verify.py](../acceptance/evidence/chief-bandit-assassinate/verify.py)检查六份 WZ、23 份解析器文件、两个参考仓库提交及工作树，重新读取 30 级、动作、音频、35 帧和五张地图，计算 062 指令段摘要，调用 [probe.mjs](../acceptance/evidence/chief-bandit-assassinate/probe.mjs) 并逐份比较七份表。需要重建时才加 `--write`，只覆盖相邻的证据表。指令摘要用 LF 连接所列起止行，不含尾换行。离线实验没有启动原版客户端、接入游戏、组包或采集录像。五组现有回归共 33 项通过，覆盖的是改动前基线。

| 仍需确认 | 足以区分候选规则的观察 |
| --- | --- |
| 079 手动操作和状态 | 分别录“隐身后单按解除”“隐身中发动暗杀”“自然到期”。有怪、空场、只在身后、墙边、空中、游泳悬浮及踩底各一组。记录状态图标、第一次可受碰撞的时点和面向 |
| 079 第四击 | 同一怪存活、前三下全 MISS、先死、走出、旁边另有怪、无落脚点、±79 / ±80、高低等距各一组。分别记录有没有 S 动作、穿出、追加音和伤害，避免以动画代替命中证据 |
| 079 倍率和声画 | 固定装备、攻速、怪物防御，在 3 / 6 / 9 / 12 秒之前及之后多次记录。安排首刀与末刀跨档，另取低等级检验五倍关系。按普通行、普通末击、必杀末击分组，记录血量变化、出字、特效锚点与音频起点 |
| 项目后续验收 | WT、BB 分别向左和向右测试。框内有可攻击目标时触发暗杀，空场、仅身后有怪且框内无目标时只解除。前后都有怪时只命中当前框内目标。验证角色不会因选敌转身，隐士、按键顺序、到期、驱散、换图和回滚行为保持原样 |
