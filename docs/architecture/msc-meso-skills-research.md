# 敛财术与金钱炸弹考证 · 第二阶段

**范围**　[任务书 S1–S6](msc-drops-research-task.md)及 World Travel（WT）、Boss Battle（BB）差异。沿用[第一阶段 D1–D6](msc-drops-research.md)的物品编号与坐标。项目基线 `849297f356e768f341c26675a5d310d427c3906c`，工作区有考证文档与样例。没有接入技能、修改游戏逻辑或运行原版客户端。

**建议先采用的规则**

- 敛财满级 180 秒。参照 OpenMS，每个目标的一批攻击结算后，原始伤害为正的每一段各有 60% 的机会生成一件。回旋斩六段最多生成六件，出字间隔不控制抛出时间。
- 金钱炸弹按下时从前方选自己已落地的物品，最多 20 堆。每堆各有一个固定爆点。按 062 的路径，只有所选序列前 15 个位置能贡献伤害，最多涉及 6 个目标。每怪按命中次序轮流累加到最多 5 行，间隔 120 ms。
- 没有真实金额时，保留钱币类运动、归属、拾取和爆炸。分别替换外观选择、金额排序、伤害输入。外观只决定画面与半高，不代表面值。
- **最需要实机复核的是时序。** 本文给出起手锁定、约 620 ms 首行、约 660 ms 同批爆炸的本地候选。后两项分别由动作计算和历史封包推演而来。不能据此认定原版有 40 ms 声画差。

[079 全等级及原件摘要](../acceptance/evidence/msc-meso-skills/cms079.json) · [逐帧表](../acceptance/evidence/msc-meso-skills/frames.csv) · [参考实验](../acceptance/evidence/msc-meso-skills/experiments.json) · [选物与消耗](../acceptance/evidence/msc-meso-skills/selection.csv) · [物品 × 目标](../acceptance/evidence/msc-meso-skills/hits.csv) · [候选事件表](../acceptance/evidence/msc-meso-skills/timeline.csv)

## 依据与适用范围

| 题号 | CMS079 原件及项目历史记录 | GMS062-RECOMP-REFERENCE | OPENMS-REFERENCE | 采用建议与尚缺证据 |
|---|---|---|---|---|
| S1 施放 | 动作引用、负帧、参数、画布、声音可重读 | 两个入口，攻击有释放比例 | 状态、攻击分时钟 | 保留资源时长。锁定、速度缩放需录像 |
| S2 触发 | 等级文字印证概率，有处理方法名 | 未闭合敛财的服务端判定 | 逐正段掷骰，同次结算生成 | 先按模块结果，待核致死段和落点 |
| S3 状态 | 时长、图标、学习条件 | 独立的状态技能分支 | 状态先于动作，取消、到期、死亡可测 | 单键切换单列，驱散及换图待核 |
| S4 选物 | 仅本人、前方、落地，20 堆 | 先限量、后比较金额 | 全体取小额，未检查本人 | 优先遵守 079，等价物按入场顺序 |
| S5 爆点 | 9 组画布、Use、Hit、移除延迟线索 | 到期逐堆播放，共享起音间隔 | 提交时同批爆，一声 Hit | 用固定中心，移除时钟可替换 |
| S6 判伤 | 最多 6 怪，文字为熟练度 | 逐堆框、掩码、前 15 位、五行反馈 | 仅查前 15 位，最多出 15 行 | 优先 062 的结构，数值另定 |

按[对齐规范](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)复查 [claims](../../projects/world-travel/research/source-of-truth/claims.csv#L36-L40)、[evidence](../../projects/world-travel/research/source-of-truth/evidence.csv)、[gaps](../../projects/world-travel/research/source-of-truth/gaps.csv#L48-L50)。C-035、C-039 的攻击变体与随机状态不能证明这两个技能如何取样。G47–G49 仍涉及伤害、状态和死亡奖励。未找到能给两项技能的完整运行行为标记 `CMS079-PROVEN` 的闭合条目。原件字段、历史服务端索引、跨版参考与项目取舍分开使用。

- 079 按[归档清单](../../source-assets/cms079/manifest.json)和[解析器清单](../../projects/world-travel/scripts/source-build/reviewed-pins.json)验 4 份 WZ、23 份解析器文件，完整 SHA-256 和引用链见摘要。物品高度复用[第一阶段原件摘要](../acceptance/evidence/msc-drops/cms079.json)。原件与摘要已匹配。
- [GMS062 固定版](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv#L30076-L30081)和 [OpenMS 固定版](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/meso-explosion-animation.md)在复核时均为干净检出，完整提交见链接与摘要。062 的 [004CA3BA](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv#L7632-L7641)、[005D541B](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv#L16596)、[0066EE54](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv#L21514) 为 RAW-src，007BB89D、004C9834、004CB156 和 [005CBF42](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv#L16258) 为 RAW-draft。下文用地址和指令检查控制流，未执行 062 客户端。
- `SOURCE-UNAVAILABLE` 指固定检出未附 OpenMS 笔记所指的 `docs/ghidra-client-corrections/meso-animation-*` 等原始导出、匹配的 062 完整只读数据及 079 同版实机记录。OpenMS 的另版 Ghidra 笔记、Cosmic 说明、当前在线代码与离线 JS 采样均不能单独补齐这些缺口。

## S1　两项独立技能

### 字段、动作和素材

[079 文字索引](../../projects/world-travel/research/result/task057-string-data.csv#L22134-L22137)与[动作登记](../../projects/world-travel/research/result/map/MOTION-SLOT-NAMES.csv#L50-L65)只用来找入口。重读 `Skill.wz/421.img/skill/<ID>`、`String.wz/Skill.img/<ID>`、`Character.wz/00002000.img`、`Sound.wz/Skill.img/<ID>`。下表按已登记的 20 级、30 级上限给出满级样例，选用满级与[现有职业](chief-bandit-plan.md)一致，属于待定配置。

| 项 | 敛财术 4211003 | 金钱炸弹 4211006 |
|---|---|---|
| 1 级 → 满级 | MP 31→50，90→180 秒，prop 22→60，x 105→200 | MP 18→30，x 500→1000，attackCount 10→20，mobCount 固定 6 |
| 等级分段 | 等级 L 的 MP 为 30+L，prop 为 20+2L，x 为 100+5L。每五级一档，90、120、150、180 秒 | 每五级 10、12、14、16、18、20 堆。每十级 MP 18、24、30，lt 依次 (−200,−100)、(−250,−110)、(−300,−120)，rb 均 (0,50) |
| 文字和依赖 | req/4211006=3。文字说明掉落受等级与伤害影响 | 无 req。等级文字写熟练度 50%→100%，和 x/10 对应。没有逐级 damage 字段 |
| action/0 | alert4 → alert 的 0、1、2，帧长 −300、−300、+300 ms | prone2 → proneStab 的 **0、0**，帧长 −700、+300 ms |
| effect | 8 帧 × 112 = 896 ms，首帧 104×110、原点 (56,84) | 13 帧 × 75 = 975 ms，首帧 47×82、原点 (5,82) |
| 声音标称长度 | Use 2263 ms。无 Hit、无 hit 画布 | Use 1591 ms，Hit 943 ms，另有 9 组 hit 画布 |

两个 ID 均有 icon、iconMouseOver、iconDisabled，32×32，原点 (0,32)，z=0。未读到独立冷却、武器限定、持续循环或取消音字段。图标 z 不用于推导身体或爆点层级。帧表列出所有 63 幅画布的大小、原点、时间、显式 alpha、附加属性和 RGBA 摘要。无 UOL，空白表示字段缺失。别名引用提供身体图像，计时用引用处的带符号帧，不能把两次 proneStab/0 改成 0、1。

### 以受理按键为零点

062 [技能分派](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L2007-L2024)中 `0x40413B` 回到 [007B918F](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L1591-L1595) 的公共路径，差 3 的 `0x40413E` 进 007BB89D。可见[状态检查](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L4647-L4718)及[动作启动、释放比例和选物](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L4814-L4886)。007BBB46–52 用动作时长乘前置量再除总量。早退分支的状态号未完全定名。

OpenMS [状态施放](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-state-controller.js#L203-L264)先写增益再起动作。[姿势时钟](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L573-L592)只给攻击套速度，[释放算法](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/weapon-usage.js#L286-L323)逐帧截断后再按原始前置比例截断。用 079 飞羽刃 `Weapon/01332027.img/info/attackSpeed=4`，无额外加速，prone2 为 612+262=874 ms，释放取整 874×700/1000 得 611 ms。无缩放对照为 700/1000 ms。alert4 前置占 600/900，不据此延迟开增益。

| 从按下算起，ms | 敛财术 | 金钱炸弹 |
|---|---|---|
| 0 | 受理后状态计时，图标出现，alert/0，effect/0，Use 一次 | 有物可炸才起手。锁定选物、朝向和目标，proneStab/0，effect/0，Use 一次 |
| 身体切点 | 300、600 换 alert/1、2 | 612 换到第二个引用，图仍是 proneStab/0 |
| 生效与爆点 | 攻击结算时查状态 | 611 的比例时点，20 ms 步首次到达为 620。爆点另按 S5 移除事件 |
| 恢复移动和技能 | 900 动作结束 | 874 动作结束，对齐到 880 |
| 表现拖尾 | 896 结束施法画面，2263 音频标称终点，180000 满级到期 | 975 结束施法画面，1591 是 Use 标称终点。各堆 Hit 独立 |

以上是 MSC 候选。OpenMS [收招检查](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L304-L332)提示同一步结束动作与允许新攻击要分开。建议动作到期解锁，之后首次符合输入条件的更新才可再动，不用声音尾长延长锁定。未证 079 能否跳跃取消或抢在收招帧再按。项目沿用动作门禁与受击中断，已提交的掉落不随角色动画撤销。

[施法表现](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-resources.js#L268-L304)取 effect，跟随施术者，[朝向](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-resources.js#L408-L426)向右镜像。两项 effect 未写独立 z、flip、follow，候选按项目普通技能附在人物之后绘制，随身体位置，按施法朝向镜像，保留场景遮挡。爆点单独排序。

## S2　什么攻击能触发敛财

**可复查的调用关系**　079 [DamageParse.handlePickPocket](../../projects/world-travel/research/result/task055-server-methods.csv#L2786)入参有角色、怪物、AttackPair。签名不能说明循环、概率、延迟或死亡处理。062 上述施法入口也不能证明服务端如何产生掉落。目前最完整的执行样本来自 OpenMS。

1. [攻击集合](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L62-L66)包含普通攻击 0、4201005、4211002 等，不含 4211006。不要让金钱炸弹再生成爆炸物。
2. [每目标结算](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L787-L820)先拒绝已死或代次不匹配的目标。逐段结算，用剩余 HP 限制有效总量，再处理状态、回调、位移。[总量为正](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L879-L910)才走到敛财。判定时读取当前增益，不能只看出刀时有没有图标。
3. [敛财循环](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L954-L974)读 `derivedStats.pickpocket` 中的技能 ID 和已学等级。逐个读取 **原始** `shot.damage[i]`。正数才取一次 `next() % 100`，小于 prop 成功，等于 prop 失败。没有 Boss 特判。原逻辑的 x 先检查为正，再用于金额 `clamp(trunc(damage × x / 20000), 1, x)`，和 prop 作用不同。
4. [离线生成](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-system.js#L977-L1005)每次成功取当时的怪物位置，独立找槽和落点，传序号 0。没有落脚点、无空槽或正在提交都可能失败。[在线预约](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/server/src/skill-drops.js#L69-L95)按来源怪物另立请求，[击杀结算](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/server/src/combat-rewards.js#L64-L113)另有提交流程。不能从客户端排程推出服务器会发六份奖励。

**固定输入**　见 [proc 记录](../acceptance/evidence/msc-meso-skills/experiments.json) 与 [proc-* 时间表](../acceptance/evidence/msc-meso-skills/timeline.csv)。静止怪 M1=(50,120)，同高地面，技能 20 级，除说明外目标存活、空间充足。每行从新场景开始，随机数只注入敛财调用，零伤不消耗它。

| 场景 | 输入段与掷骰 | 判定次数 | 成功的原始段号，1 起算 |
|---|---|---:|---|
| assaulter 落叶斩 | 150，骰 59 | 1 | 1 |
| all 回旋斩 | 六段各 120，骰全 0 | 6 | 1–6 |
| edges | 六段各 120，骰 59、60、0、99、10、61 | 6 | 1、3、5 |
| mixed | 110、0、0、0、0、140，骰 1、2 | 2 | 1、6 |
| miss | 全为 0 | 0 | 无 |
| lethal | HP 210，六段各 120，第二段死亡，骰全 0 | 6 | 1–6，HP 使用测试替身，不代表 079 击杀实测 |
| boss | 同 all，Boss 标志打开 | 6 | 1–6，仅验证敛财分支 |
| bomb、off、stale | 同 all，分别换成炸弹、无增益、旧目标代次 | 0 | 无 |

### 掷骰、生成、出现与可拾取的时间

OpenMS 模块测得，以结算时刻为 u=0，每次成功立即生成 waiting，六件的 G 都是 (50,120)。第一件 u=30 进入 launching，u=1050 变成 grounded。其余同输入在同一批进入掉落系统。先前 [D2 对照](../acceptance/evidence/msc-drops/comparisons.json)中的普通批量散开不能直接套给敛财。第一阶段的地形、分层、悬浮、请求确认和淡出规则继续适用。

| 场景，时间零点改为攻击受理 | 判定与创建 | 首显 u+30 | 落地可请求 u+1050 | 当前出字时刻 |
|---|---:|---:|---:|---|
| 落叶斩 | 540 | 570 → 580 | 1590 → 1600 | 540 |
| 回旋斩，六段全中 | 320，六次同拍 | 350 → 360，全批 | 1370 → 1380，全批 | 320、440、560、680、800、920 |
| 回旋斩，仅首尾有效 | 320，两次同拍 | 350 → 360，两件 | 1370 → 1380，两件 | 正伤行 320、920 |
| 全 MISS | 0 次 | 无 | 无 | 沿用现有 MISS |

箭头前为从创建重新对齐的 30 ms 样例，后为向上对齐项目 20 ms 更新的预测。运动时钟携带余数，实际全局相位可能不同。这里假定归属已确认、玩家在 D4 范围内，落地只代表物品有资格。落叶斩后玩家可能已穿过目标，不能保证 C 一按就能捡到。按 D6，同批只有一次 DropItem，落地不再响。

**建议**　先保留逐目标逐正段的概率与同拍生成。不为重叠而人为改成 120 ms 抛出，也不把重叠堆合成一件。用独立生成序号及来源怪物代次，在回收前冻结位置。掷骰与外观选择分开，外观、特效随机不改变战斗随机序列。原版是否由服务器改变六个落点或错开发送，需同怪六次成功的生成包序列或同步逐帧录像。若发现错峰，只替换入场延时和 G，不改出字或概率。

## S3　独立状态与 North／V 的区别

OpenMS [状态表](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-state-rules.js#L86)将敛财写为独立 family 的技能 ID。[准入](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L287-L342)检查人物、地图、输入、动作、已有状态和资源，[扣费与发布](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L365-L395)在成功后产生 Use。攻击另查[武器和疾病](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L476-L483)及[封印](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-diseases.js#L51-L56)。资料有 MP 和学习条件，本次没有引入经济、技能树或额外 MP 系统的产品约定。

| 独立事件 | 能确认的行为 | 项目候选 |
|---|---|---|
| 敛财开始与再施放 | 状态控制器先起增益再调 alert4，同 family 替换。探针进入动作时已读到 4211003 | 接受时显示敛财 icon 与剩余时间，状态与动作解耦 |
| 剩余时间 | [临时状态](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/temporary-stats.js#L160-L177)每段 11250 ms，取剩余量整除后上限 15。180000、168750、168749、11250、1 ms 对应遮罩帧 15、15、14、1、0 | 保留 16 档参考。0 ms 移除图标，最后 1 ms 仍有效。079 遮罩切换点未证 |
| 取消、到期 | [主动解除](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L451-L463)、[到期更新](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L495-L516)均可清状态，实验 cancel 成功，0 ms 无来源 | 结束只阻止新触发，不追删已有物品，不自动引爆，不重播 Use |
| 死亡、驱散、换图 | [死亡清空、同存储换图继承](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-system.js#L554-L580)。死亡探针剩 0 个增益，未证 079 敛财能否被每种驱散清除 | 死亡清增益，WT 按可驱散增益处理，换图只为同角色同职业版本带剩余时间。掉落和待播爆点留在所属场景，不随人转移 |
| 隐身与封印 | OpenMS [目标攻击提前返回](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L554-L558)，尚不能确定[普通攻击路径解除隐身](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L599-L616)是否也会执行 | 独立保留两状态。隐身时沿用现有禁攻，不能用爆炸破例。封印按两端技能门禁，不推导已有增益必然消失 |
| 独立金钱炸弹 | 079 无敛财前置。OpenMS 查物品，未要求敛财还在 | 无需给物品绑定“本轮敛财”。前一轮遗留的本人有效物也能选 |

### PRODUCT-DECISION　P2 的组合层

原资料中的金钱炸弹和敛财术分别有自己的动作、按钮资源和施放条件。下表只有两次按键的主语义已经指定，拒绝、长按和显示细节均为建议。

| 输入时状态 | North／V 结果 | 反馈与失败处理 |
|---|---|---|
| 未开，新按下 | 尝试开启敛财 | 通过才起状态、alert4、Use。建议技能格由敛财图标换为炸弹，状态栏仍是敛财 |
| 已开，新按下，正常可施法 | 取消敛财并尝试炸弹，成功锁定当前可选集合 | 格子回到敛财，使用炸弹身体和声音。即使没有怪物也能消耗并出现爆点 |
| 已开，只有空中物、已被捡走或无合格物 | 已受理的第二按仍取消敛财 | 无炸弹动作、扣费、Use、Hit 或排队。物品随后落地仍归本人 |
| 已开，取消允许但攻击被隐身等禁止 | 只取消，炸弹失败 | 不强制显形，不消耗物品。不能把“无目标”和“无物”混为同一种失败 |
| 角色完全不可输入、忙碌，或事务提交失败 | 整个按键未受理或回滚 | 保留原状态与物品，重试不能多播声。表现资源应预备充足，不能以容量限制吞掉已提交物品 |
| 长按、连续按、恰好到期 | 只认新按下，按住不切换。下一次合法边沿读取当时状态，先处理到期 | 不沿用肩键连发，不缓存锁定期按键。到期后再次按是开启 |

## S4　从地面物品到已锁定的爆点

### 资格、坐标和顺序

沿用 D1。世界坐标 Y 向下，玩家脚底 P，地面点 G，保存中心 C=(Gx,Gy−h)。铜币、金币 h=12，钞票、金袋 h=15。区分 C、未居中的 G 和当前受悬浮影响的坐标。**选物框只选物品，怪物不必在这个框内。**

- 079 说明明确限定“只能引爆属于自己的金币”。按此取本人、已落地、仍在场景中的钱币类对象，P3 的四种外观都可参与。普通道具、空中、已拾取、淡出、已被别的事务占用的对象不能选。
- 062 [数量限制](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L4746-L4777)分别将目标数限制在 1…15，物品数限制在 1…20。实际再按等级取 6、20。[镜像](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L4841-L4886)先交换并取反左右边界再平移。满级向左相对 X 为 −300 至 0，向右为 0 至 300，Y 为 −120 至 50。[004CA3BA](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L3273-L3317)查 +30 货币、+48 状态 3、+2C 类型 0/1 对应的身份字段，再以 +74/+68 的 C 调 `[0097B57C]`。未见拾取用的 15 秒保护期放宽或同平台限制。
- 建议暂按左上含、右下不含，用 062 的中心。间接函数边界未定，故向左 X=0 与向右 X=0 可能不同。OpenMS [离线规则](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-rules.js#L142-L175)比较 slot.x/y，四边均含。[服务器预约](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/server/src/skill-drops.js#L155-L207)还复查场景、预约和资格，注释引 Cosmic，允许摧毁非本人掉落。此处以 079 明文为准。
- 062 004CA495 达到上限即停。[007BBC18](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L4887-L4946)随后比较 +34，前大后小就交换，最后复制金额。若不同金额混排，不能断言等值项始终稳定。OpenMS 在全部有效物品中维持金额最小的若干堆，同值保持遍历顺序。P3 不读取金额，建议固定按入场序取前 20，保留这个顺序供后续判伤，禁止按铜币、金袋等外观重排。

### 复验选物和消耗

[selection.csv](../acceptance/evidence/msc-meso-skills/selection.csv)中编号均从 1 开始，`-` 为空。openmsOrder 是准入尝试的选中顺序，spent 为实际消耗数，容量不足时二者可以不同。右向基准 P=(0,120)，同高 G.y=120，除说明外都属本人。

| 场景 | 初始物品与操作 | OpenMS 实测 | 建议或 062 推演 |
|---|---|---|---|
| states | 1 他人、2 普通道具、3 上抛、4 回收中、5 下落、6 本人落地 | 取 1、6，留 2–5 | 只取 6，留 1–5 |
| air、capacity | 仅 1 在空中，或 D1–4 已落地但视觉槽不足 | 前者选空，后者先选 1–4 再拒绝。均保留全部，无声画 | 无物允许 P2 取消，技术失败回滚 |
| descending21 | ID 1…21 放在同一点，金额依次 21…1，仅作对照 | 取 21…2，留 1 | 062 先取 1…20，排序为 20…1，留 21。无金额版保留 1…20 的原序 |
| bounds | ID 1…5 的 X 为 −1、0、299、300、301。6…12 为铜币，X=10，G.y 为 0、11、12、170、171、181、182。13 与 6 同点，当前上浮 2 | 取 2、3、4、6、7、8、9 | 取 2、3、8、9、10、11。上下用 C.y 进入 [0,170)，与悬浮无关 |
| zero、one、many | 同一批四件，见下表。怪物数 0、1、3 | 都取 1–4，留空 | 有物无怪也能引爆。不靠击中怪物确认消耗 |

[OpenMS 选物、消费和待结算](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-target-controller.js#L158-L223)同步拷贝当前点和落点，消费后立刻播爆炸，再登记攻击，直到 impact 才处理怪物。空选择直接拒绝。062 在动作启动后才选物，空列表会跳过排序，无法据此证明 079 空放是否扣费或起动作。[062 发包前](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L5398-L5428)仍逐一写出选择总数、每件 ID 与命中位图，随后写释放相关量。发出请求与服务端已经移除要分开。

**逐拍示例**　P=(0,120)，D1–4 分别为铜币 09000000、金币 09000001、钞票 09000002、金袋 09000003。右向四个 G.x 依次 40、100、160、220，左向样例取相反数。左、右为独立的场景。下表为候选，假设本地权威在 t=0 接受本次选择。

| 时间 ms | 可选 | 本轮占用 | 已移除 | 未被选中 | 可见结果 |
|---|---|---|---|---|---|
| 0 前 | 1–4 | 无 | 无 | 1–4 | 四件悬浮 |
| 0 受理 | 无 | 1–4 | 无 | 无 | 冻结身份、C、朝向与命中关系。继续显示至移除，不再接受拾取 |
| 20 转身或 C | 无 | 1–4 | 无 | 无 | 不重选、不跟随，不重播 Use |
| 620 | 无 | 1–4 | 无 | 无 | 结算仍有效的原目标，发出首行反馈 |
| 660 | 无 | 无 | 1–4 | 无 | 同时消失，四个独立爆点，一次 Hit |
| 1170，首个 20 ms 观察点为 1180 | 无 | 无 | 1–4 | 无 | 510 ms 爆炸片段已结束 |

## S5　爆炸定位、特效和声音

**延迟来自哪里**　079 项目留存的 [explodeDrop 写序列](../../projects/world-travel/research/result/atlas/WAVE16-S2C-WRITE-SEQ.csv#L65)是移除模式 4、对象 ID、短整数 655。[协议总表](../../projects/world-travel/research/result/atlas/PROTOCOL-MASTER-S2C.csv#L72)是同源整理，[方法签名](../../projects/world-travel/research/result/task055-server-methods.csv#L6789)只有一个整数参数。记录没有给各堆实际发送时间，不能把 655 当作每堆间隔、按键到爆炸的实测值，或再叠加到动作释放时间。

062 [004CB1AC–CE](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L4569-L4581)读模式 4 的有符号短整数 d，存 `deadline=收到事件时刻+d`，状态改成 4。[004C98D8](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L2324-L2391)在 `deadline−now ≥ 0` 时跳过，首次严格超过期限才读取保存中心、移除物品、检查 Hit 声音、启动该堆特效。若事件时刻为 0，d=655，20 和 30 ms 两种从零对齐的步长都首次在 660 观察到。若 d=660，则分别是 680、690。此判定与角色、目标伤害各有时钟。

[OpenMS 笔记](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/meso-explosion-animation.md)提到 Cosmic 延迟移除，明确保留本项目同批立即消费的做法。[实际表现代码](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-meso-presentation.js#L30-L94)无 655 定时器。参考实验的事件顺序为在 cast 内请求各爆点与 Hit，再 begin，之后发布 Use 和施法画面，均在一次同步调用内。**建议优先试 062 的移除模式，655 只作可替换的整批延时输入。** 若实机只见立即引爆或各堆有不同到达时刻，就改这组输入，不用 90 或 120 ms 人为排队。

### 可复算的四堆爆炸

062 [004CA340](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L3196-L3232)从等级集合或通用集合按余数选一个分支。OpenMS 每堆取一次 `floor(random × 9)`。079 仅有通用 hit/0…8，各分支是替代动画，可重复抽到同一组。每堆只播一次，不按目标数复制。

| ID | G | 测试时 slot.y | 固定爆点 C | 固定随机流所选分支 | many 命中 |
|---|---|---:|---|---|---|
| D1 铜币 | (40,120) | 118 | (40,108) | hit/0 | M1 |
| D2 金币 | (100,120) | 119 | (100,108) | hit/1 | 无 |
| D3 钞票 | (160,120) | 120 | (160,105) | hit/2 | M2 |
| D4 金袋 | (220,120) | 121 | (220,105) | hit/3 | M3 |

M1–3 身体中心分别是 (40,110)、(155,110)、(220,110)，各向外 5 px。one 的单怪在 (100,110)，只命中 D2。zero 不放怪。三个场景均有四个特效、一次 Use、一次技能 Hit，分别产生 0、1、3 份伤害请求。左向组只改变 X 的符号，爆炸自身无镜像。探针还在伤害结算前把角色移到 (450,105) 并反向、改写掉落槽、让目标退场。已请求的爆点都未变，退场目标不再受伤。

- 每组帧区间相对起爆为 [0,150)、[150,270)、[270,390)、[390,510) ms。末帧均显式 a0=255、a1=0，其余未写，候选保持不透明。D1 对应的四个原点依次为 (29,31)、(45,47)、(50,52)、(26,27)。从 C 减原点，画布左上依次为 (11,77)、(−5,61)、(−10,56)、(14,81)。在 660、810、930、1050 切帧，1170 结束。没有再次扣物品半高的步骤。
- 062 的 004C9958 传入 `0xC00614A4`，值等于世界基准 B=−1073741824 加 398500。结合 OpenMS 的[固定爆点设置](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-meso-presentation.js#L5-L20)和[在线效果层](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/online/native-skill-presentation.js#L14-L21)，建议爆点使用[项目独立效果层](../../src/content/map/world-order.mjs#L55-L76)，不继承施术者或怪物的深度。现有白名单尚无此技能。同点保留全部实例，暂按生成顺序稳定绘制。079 的前景遮挡、同层次序仍需录屏。
- 9 组都应能承受 20 堆同选一组。sameVariant 强制全部选 hit/0，20 次请求均成功。capacity 人为注入槽不足，四件都保留。资源池可共享，但不能因随机选择相同而丢失爆点或截断声音。

### 把技能 Hit 与怪物声音分开

| 来源 | 条件和次数 |
|---|---|
| Skill/4211003/Use、Skill/4211006/Use | 每次对应技能成功起手一次。单纯解除、拒绝或回滚均无 |
| Skill/4211006/Hit | 062 的 004C9942 比较掉落池共享的上次成功起音，差值小于 90 ms 跳过，成功才更新。OpenMS 只在同批循环结束后调用一次，无怪同样有声 |
| Game/DropItem、PickUpItem | 只在 D6 规定的首次可见、拾取成功时播放。引爆移除不触发拾取音 |
| Mob/Damage、Die | 另见 S6 的受击与死亡事件。没有按爆点或显示行数追加怪物音的依据 |

以首声可播为条件，独立两次到期相隔 0、89、90、91 ms，062 推演分别起音 1、1、2、2 次。串联输入 0、0、0、0、89、90、91、179、180 只在 0、90、180 起音。20 ms 整步从零开始时第一个可达间隔为 100，30 ms 步则为 90。被抑制的只有声音，所有爆点照常播放。首次可播是假设，未确认 062 初始化值与 079 首次进入地图的混音。

## S6　判伤、受击与数字

### 四个数量分别计算

1. **选中与爆点。** 满级前方取至多 20 堆。[007BBCD5](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L4961-L5007)为每一堆按保存的 C 建立左右上下各 50 px 的矩形。目标使用怪物当前有效身体框，不能以怪物脚底点或整个施法框代替。
2. **选怪和掩码。** [005D541B](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L2220-L2317)按对象遍历次序检查有效目标。对每怪，005D5508 限制的是已相交次数 15。005D552B 以堆序号置位，005D5532 仅相交才增加计数。只要有相交就会占目标名额，满级 6。随后[转置并保留原位图](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L5008-L5109)以便提交每堆对应的目标，并把每怪位图及金额数组送入 0066EE54。
3. **实际算伤害。** [0066EED4](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L6499-L6597)检查选中序列对应位，0066EFD5 仅为命中写出一项，但 0066EFDB 即使未命中也前进一个索引，0066EFE2–E6 限制索引小于 15。即使第 16–20 堆入选、形成爆点、使怪进入候选，也不会由这个函数产生该位置的伤害。
4. **排显示行。** [007BBE94–007BBF7C](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L5116-L5201)另清空 20 字节，逐项用命中序号除以 5 的余数选择累加位置，再按 min(写出数,5) 调用反馈队列。007BBF0E–2C 还有按目标覆盖正值或置零的分支。不能无条件保证每一行都是正伤或所有目标都显示原始和。

OpenMS [矩形函数](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-target-rules.js#L13-L25)要求严格相交，贴边不算。其[实际结算](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-target-controller.js#L223-L268)按 impact 时的身体框与起手复制的 slot.x/y 比较，只遍历前 15 堆，有贡献才占目标名额。[入口允许 20](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-rules.js#L170-L179)不能证明有 20 段。062 的矩形函数边界仍需确认，候选也用严格相交。

| 全部重叠的物品数 | 消耗 / 爆点 / 留下 | 无怪时伤害 | 1 怪贡献 | 6 怪与 7 怪总贡献 | 每怪数字行 OpenMS / 062 | 6 怪合计行 OpenMS / 062 |
|---:|---|---:|---:|---:|---|---|
| 0 | 0 / 0 / 0，拒绝 | 0 | 0 | 0 | 0 / 0 | 0 / 0 |
| 1 | 1 / 1 / 0 | 0 | 1 | 6 | 1 / 1 | 6 / 6 |
| 15 | 15 / 15 / 0 | 0 | 15 | 90 | 15 / 5 | 90 / 30 |
| 16 | 16 / 16 / 0 | 0 | 15 | 90 | 15 / 5 | 90 / 30 |
| 20 | 20 / 20 / 0 | 0 | 15 | 90 | 15 / 5 | 90 / 30 |
| 21 | 20 / 20 / 1 | 0 | 15 | 90 | 15 / 5 | 90 / 30 |

上述 24 组都用 G=(80,120)，怪物身体中心 (80,110)，宽高 10，所有有效伤害设为 1。消费、请求和贡献数来自 OpenMS 模块。行数由相应反馈路径计算，未测 GPU 实际可见行数。每个场景的怪物编号、相交物品、伤害项、分组和相对时间均见[命中表](../acceptance/evidence/msc-meso-skills/hits.csv)。

| 专项实验 | OpenMS 模块 | 062 静态模型及建议 |
|---|---|---|
| only15 / only16 | 16 堆中只移动第 15 或第 16 堆到 X=240，怪也在 240。均消耗 16、爆点 16、Hit 一声。前者有 1 份，后者 0 份 | 两次都能入掩码。只有第 15 堆会算伤害，后者也不制造一个额外的 MISS |
| lateFirst | M1 只碰第 16 堆，M2–7 碰前 15 堆。伤害给 M2–7，共 90 份 | M1 占名额但无伤害，M2–6 共 75 份，M7 未选。这一差异不能用“每怪最多 15 次”描述 |
| touch | 单堆 x=80，y=120。目标中心依次 (135,110)、(134,110)、(80,60)、(80,170)，各向外 5。命中 2、4 | 用 C=(80,108) 判伤则命中 2、3。仅接触边缘的 1 排除 |
| moveOut / moveIn | 单堆 x=80，目标在起手至 impact 之间由 80→240 或反向，前者未中，后者命中 | 062 施法过程中先建位图再排受击。建议锁定起手的几何关系，前者命中，后者未中。结算前检查对象代次、存活和场景，不补选 |
| despawn | 目标退场不再产生伤害，四堆声画仍在 | 模型列仅表示起手掩码。已死或已换代时不再扣血或触发第二次死亡 |

### 五行怎样累加

假设一怪按实际命中先后写出 H 项，按 0 起算的连续下标 i 做 `row[i % 5] += damage[i]`。这里跳过未覆盖此怪的堆，不能直接对掉落 ID 取余。每怪重新从首行开始。[005CBF42 的反馈时间](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L5343-L5369)对 4211006 走普通分支 `base + 0x78 × 行号`，即 120 ms。这里的行号来自 007BBF5B，base 为起手时间加动作前置量。仅给出字和反馈排时，不据此拆成五次新的伤害结算。

| 输入示例 | 各行由哪些原始项组成 | 行值 | 首行后的偏移 ms |
|---|---|---|---|
| 1…4 | 1、2、3、4 | 1、2、3、4 | 0、120、240、360 |
| 1…6 | 1+6、2、3、4、5 | 7、2、3、4、5 | 0、120、240、360、480 |
| 1…15 | 1+6+11、2+7+12、3+8+13、4+9+14、5+10+15 | 18、21、24、27、30，合计 120 | 0、120、240、360、480 |

[OpenMS 逐行呈现](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/combat-presentation.js#L464-L481)与[延迟函数](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/combat-presentation.js#L703-L716)会把 15 项排到 1680 ms，普通行距 30 px。项目建议采用 062 的五行分组，暂用 30 px。同怪以头顶为首行锚点，依次向上 0、30、60、90、120 px。以 620 为候选首行时刻，各行为 620、740、860、980、1100 ms。动作可先在 880 恢复，不能顺手清掉后两行。

### 哪些量无法沿用

062 金额路径在 [0066EF36–D3](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0019b.c#L6538-L6585)。金额 m 大于 1000 时使用 m/(m+5250)，不超过 1000 时经过乘、加、乘，常数地址为 008ED7E8、008EBC78、008ED7E0。后续另有技能字段 +13C 乘 50 与随机项，前面还有条件置 0 或 1。缺常数和字段映射时不能从局部指令还原精确公式。

OpenMS [skillDamagePercent](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L59-L71)在无 damage 时回退到 x，传入 079 满级数据得到 **1000**。它使用现代伤害公式。079 文字对应的是 **熟练度 100%**。不能直接给项目设置 1000% 攻击力，也不能把熟练度 100% 直接当成伤害倍率。

**P3 已定无金额。以下三个替代值属于 PRODUCT-DECISION 待定。**

| 金额原先的用途 | 建议替代 | 保留与偏差 |
|---|---|---|
| 敛财金额及外观分档 | 通过 prop 后只抽一次外观 ID，权重独立可配。没有分布资料时可先用 等概率 作测试对照 | 不记金额、不入账、不显示到账文案。失去随伤害变化的面值分布，仍保留四组真实尺寸、帧长和 h |
| 超限时的金额排序 | 本人合格物按入场序取前 20，复用该顺序作位图 | 不引入隐藏价格，丢失小额优先 |
| 每堆威力 | 每个有效的堆与目标组合调用一次该游戏的无金额伤害规则，初始四种共用同一套参数。保留原始项，单独生成五行 | 同一规则仍允许逐项波动，金额增益曲线不再成立。两游戏基础数值与平衡待试，不能由 WZ 推出 |

### 怪物反应和声音

OpenMS [伤害入口](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L790-L822)按剩余 HP 限制实扣，展示保留生成值。[怪物反应](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L684-L760)检查 pushed、已有受击时限、hit1 动作和击退判定。死亡会取消攻击、击退并使身体失效。炸弹的普通命中特效回调为空，不能再在每只怪身上补 hit/0。

[在线战斗音效分流](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/online/ui.js#L1136-L1146)和[音效入口](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/audio/audiovisual-system.js#L498-L515)区分正伤存活、已预测事件与死亡。062 [怪物反馈路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L2222-L2248)存在声音调用，未把每一行与 079 的 Damage 次数直接闭合。建议每个目标沿用已有受击门槛和击退限制，禁止按堆强制击退。非致死时有实际受击事件才派发怪物 Damage，同怪同次重复事件去重，击杀只派发一次 Die。无怪、零伤和拒绝都不补怪物音。不要把回旋斩的逐段技能 Hit 或禁用怪物音规则套给炸弹。

## 两款游戏的差异与接入顺序

**P1 已定**　先完成 MSC 掉落与拾取，再接两个技能。以下只界定当前实现需要补的能力。North 仍为空，WT 和 BB 本轮均未改动。

| 环节 | WT | BB | 最小适配建议 |
|---|---|---|---|
| 输入 | [正式配置](../../projects/world-travel/README.md#L13-L17)预留 West，不能误改[旧变身绑定](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L7-L12) | [入口](../../projects/boss-battle/systems/boss-map/subsystem.mjs#L225-L233)仅在祭坛额外放行 West。[技能受理](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs#L50-L60)另查现有施放、攀爬、控制 | 为独行客接入新按下事件，其他职业和旧配置保持原义。拾取放在通用交互层 |
| 判定 | [攻击目标与结算](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L60-L84)按每怪每次施放加一次，第三次致死 | [settle](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L285-L347)按实际 HP，召唤物与本体、部件的受控能力不同 | 共用每堆位图与原始命中项。WT 每有效目标只交一份施放摘要，不能多计。BB 按原始伤害扣血一次，保留部件、无敌、阶段切换和击杀规则 |
| 数字 | [投影](../../projects/world-travel/systems/adventure-map/presentation/combat/damage-number-projection.mjs#L9-L20)拒绝大于 200。[容量](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-content-plan.mjs#L30-L34)按技能上限算，[队列](../../projects/world-travel/systems/adventure-map/combat/player/attack-feedback.mjs#L127-L134)满时会删旧项 | [构建](../../projects/boss-battle/scripts/boss-plan.mjs#L219)最多 7 条槽位，[职业配置](../../projects/boss-battle/systems/game-settings/encounters.mjs#L38)为回旋斩考虑 6 条。[分配](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L379-L396)假定各怪行数等于第一怪 | 每怪按实际分组数分配，单次最多 6×5=30 行，另测与前次未消失数字重叠。若 WT 单项上界 200，三项合行可达 600，需独立校验显示上界，不能截成 200 |
| 表现 | [回旋斩音效](../../projects/world-travel/systems/adventure-map/presentation/audio/combat-audio.mjs#L17-L32)与伤害行关联 | 当前逐行扣血和出字共用输入，回旋斩有专门的行时间 | 分离每堆移除、每怪实际受击、分组数字三个事件。爆点池按堆，显示池按行，音频按来源限频。避免出字二次扣血或重复敛财 |

### P4 和中断边界

[解除条件](../../src/simulation/actor/ailments.mjs#L14-L23)以同一时刻的一份状态为准，`until > now` 且 `removable ≤ now` 才能解除。保留各自原有判断。若无异常、全部尚不可解除或刚好过期，C 尝试拾取。恰好可解除或多项中仅部分到时，C 只解除已到时项，余下保留。一次新按下最多尝试一件是 D4 候选。以下同拍次序与回滚是项目建议，未从原版推导。

| 边界 | 建议复验结果 |
|---|---|
| 在同一拍落地或到期 | 先推进场景状态，已确认落地可参加选择，已超时或正在消失不可参加。已锁定对象由原事务收尾 |
| C、V 同时到达 | 先按 P4 给 C 定用途，再执行 C，最后 V 只选剩余合格物。若 C 解除异常，物品仍可炸。若 C 取 D1，V 最多取 D2–4。是否可施法按当拍控制门禁 |
| 拾取中再引爆、已锁定再拾取 | 拾取被确认即退出候选，回收动画不参与引爆。模式 4 对象同样不可拾取。两条路径按场景、对象 ID 和代次互斥 |
| 暂停、死亡、换图 | 暂停冻结模拟时钟。死亡清增益，已提交的同场景消费不退款，不给失效角色补发命中。换图销毁旧图事件和计时，旧回调不能消费同槽新物 |
| 失败、重试 | 提交前失败释放预约，恢复原状态。提交后的相同事件只消费、出字、起音一次。无目标仍可正常播放地面爆点 |

## 仍需哪种证据

| 对应问题 | 已查到的边界 | 能改变结论的最小补证 |
|---|---|---|
| S1、S3 | 079 动作引用、062 准入、OpenMS 状态时钟。控制恢复、空放、驱散和隐身交互尚缺原版结果 | 同武器固定攻速，按下、首帧、图标、移动恢复、连续按键及受控时的同版录像 |
| S2 | 079 只有说明和处理签名，OpenMS 有完整客户端循环 | 同一静止怪六段与第二段致死对照，同时记录逐堆出现和服务端落点，区分同拍、错峰和散开 |
| S4、S6 | 062 间接矩形函数、目标遍历与位图，OpenMS 在所有权、坐标、移动目标上不同 | 固定边界四点、物品 15/16 换位、七怪及起手后进出框。核对本人和他人同场结果 |
| S5 | 模式 4、655 和 90 的各自来源明确，发包间距、绝对声画关系与叠层未闭合 | 同版每堆移除通知时间及参数，对齐按键、首行、首个爆点与音频瞬态。重叠怪和无怪各录一组 |
| S6 | 无法从现有 079 文字和 062 常数补全金额曲线、怪物音次数与击退量 | 匹配数据段或同版 999、1000、1001 的伤害记录，多堆同怪和致死的分轨录屏。无金额版的平衡仍须独立定值 |

## 复验方法

本次使用 Python 3.12.10 和 Node 24.19.0。按项目规范准备固定检出及已核准解析器。若资料在主工作区，将下列两个参数改指其对应目录。在仓库根目录先复核 D1，再复核 S1–S6。

```powershell
python -B -X utf8 docs/acceptance/evidence/msc-drops/verify.py --references .work/references --parser .work/tools/wz-python
python -B -X utf8 docs/acceptance/evidence/msc-meso-skills/verify.py --references .work/references --parser .work/tools/wz-python
```

[复核脚本](../acceptance/evidence/msc-meso-skills/verify.py)默认只读，逐份做文本比较并输出摘要，`--write` 才刷新对应证据目录。062 校验提交及关键地址，指令含义按正文手工复查。[探针](../acceptance/evidence/msc-meso-skills/probe.mjs)直接调用固定版 OpenMS 的结算、状态、掉落、选物、爆点和延迟函数。仅在当前 Node 进程为 pixi.js 导入提供不可实例化的替身。HP、身体框、资源容量、随机数、伤害生成和事件接收器按样例设定，未启动图形、网络、存档或混音。这里只记录请求，不能当作 079、WT 或 BB 的屏幕实测。

- [experiments.json](../acceptance/evidence/msc-meso-skills/experiments.json) 的 proc、buff、order.openms、positions、events、resolved 为受控模块记录，buff.sampled 依次为剩余 ms、状态 ID、遮罩帧、状态数。poses 为 079 输入加参考算法。modelOrder、grouping、hitGate、soundBatch 为模型，含中心、半开区间、同值保序等假设。
- [selection.csv](../acceptance/evidence/msc-meso-skills/selection.csv) 共 41 组，numberLines 是固定正伤条件下按 OpenMS 贡献数推算的行数。[hits.csv](../acceptance/evidence/msc-meso-skills/hits.csv) 共 108 条逐目标记录，竖线隔开物品或行，加号连接一行内的各物品。overlapIds 按 OpenMS impact 位置，model062 列按起手和 C。无怪时只在选物表中出现。
- [timeline.csv](../acceptance/evidence/msc-meso-skills/timeline.csv) 共 148 条，均标为 MSC-estimate，表中零点是对应按键受理。proc-* 用 M1/段号标记掷骰，以铜币作为出现与落地的坐标对照，使用 D1 的 layer=0、platform=1。many 是上文四堆例，画布记录原始切帧时刻，实际采样再向上对齐。p20m1 专为验证分组，用 1…15 代替等值伤害，固定身体中心作测量锚点。表内未将消息声或怪物音的待定次数冒充实测。
