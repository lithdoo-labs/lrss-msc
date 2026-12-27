# MSC 掉落、拾取与独行客双技能考证任务

**状态　两阶段考证已交付，游戏尚未接入**

- [第一阶段 · 掉落与拾取 D1–D6](msc-drops-research.md)附[逐时刻轨迹](../acceptance/evidence/msc-drops/motion.csv)和[边界样例](../acceptance/evidence/msc-drops/comparisons.json)。
- [第二阶段 · 敛财术和金钱炸弹 S1–S6](msc-meso-skills-research.md)附[选物与消耗](../acceptance/evidence/msc-meso-skills/selection.csv)、[逐目标命中](../acceptance/evidence/msc-meso-skills/hits.csv)和[候选时间表](../acceptance/evidence/msc-meso-skills/timeline.csv)。尚缺同版实机记录的部分见报告末尾。

适用于 World Travel（WT）和 Boss Battle（BB），项目基线 `849297f35`。本任务只交付考证结果、差异说明和可复验样例，不改游戏逻辑。文中的数字和函数是查证入口，除明确列出的产品约定外，均需核实适用条件。

**目标**　先回答“一件东西从怪物身上出现，直到被捡走，逐帧发生了什么”，再回答“敛财术如何产生这些东西，金钱炸弹如何消耗它们”。另一位开发者应能依据结果重建位置、时序、图层、声音和判定，并逐项指出哪些地方仍与目标版本有差距。

## 1. 已确定的产品约定

| 编号 | 本项目的决定 | 仍要考证的部分 |
|---|---|---|
| P1 | 两款游戏共用 MSC 掉落与拾取，先做通用能力，再接技能。 | 普通掉落与敛财掉落各自使用的生成参数、运动和消失规则。 |
| P2 | 独行客 North／V 首次按下开启敛财术 `4211003`，再次按下取消敛财并尝试释放金钱炸弹 `4211006`。 | 两项技能原有的准入、动作、图标、声音、生效、结束和失败表现。单键组合另列差异。 |
| P3 | 敛财期间攻击怪物可随机掉落铜币、金币、钞票或金袋。首版没有真实金额，不做货币结算。 | 触发机会、触发时点、外观与运动的关系。查明哪些原规则依赖金额，分别提出最小替代方案。 |
| P4 | West／C 优先处理当前可解除的异常，无可解除异常才尝试拾取。同一次按下不兼做两件事。 | 拾取条件、目标选择、连续输入、成功和失败反馈。两款游戏保留各自已有的可解除判定。 |

四种物品各 25%、等威力、每按一次只捡一件、必须同平台、逐段按 120 ms 抛出、合并爆炸伤害数字，均是上一轮的建议。**不把这些建议写进预期结果。** 金额缺失只影响确实读取金额的步骤。特别要查明把四种外观当作普通物品后，是否误用了物品旋转、拾取或禁止引爆的分支。

## 2. 取证顺序与记录方法

遵循[项目对齐规范](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)和[研究台账](../../projects/world-travel/research/source-of-truth/README.md)。每个问题分列三份资料、现有项目行为和建议，不能用一个来源替另一个来源填空。

1. **CMS079。** 先查 `claims.csv`、`evidence.csv`、`gaps.csv` 及其关联文档。按[归档清单](../../source-assets/cms079/manifest.json)和[解析器清单](../../projects/world-travel/scripts/source-build/reviewed-pins.json)核对原件。资源记录精确到 WZ 节点、引用链、字段、单位及显式缺失。资源存在不能证明何时播放、播放几次。只给台账已闭合且范围吻合的声明标 `CMS079-PROVEN`。
2. **[GMS062 固定版](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be)。** 从下方地址追到调用者、参数、状态写入、条件跳转和实际消费点。注明版本、文件行号、地址和函数可靠性。标 `GMS062-RECOMP-REFERENCE`，再回查 079 同类路径。
3. **[OpenMS 固定版](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8)。** 分清原客户端研究笔记、实际调用代码、Cosmic 服务端规则和离线自定策略。标 `OPENMS-REFERENCE`。文档引用的原始导出若不在固定检出中，注明只能复核到哪一层。
4. **判定。** 同一问题优先采用已证 079 行为。跨版本互相吻合仍是候选。冲突时给出能区分两种行为的最小场景、预期差异和证据缺口。若只能近似，写明最接近的方案、理由、可见偏差和日后替换条件，按 `PRODUCT-DECISION` 区分“已指定”和“待定”。不要因为当前实现较方便而提前删减效果。

记录项目提交、参考仓库完整提交及工作区状态、WZ 摘要和复核命令。缺源或版本不符分别记 `SOURCE-UNAVAILABLE`、`SOURCE-MISMATCH`，继续查独立来源。只读使用已有材料，不运行原客户端，不提交原始媒体、二进制或外部源码。

## 3. 第一批交付　MSC 掉落与拾取

先用指定种类、起点、落点和时刻的样例排除技能随机性。普通掉落仅作对照，不引入新的击杀奖励。每一行都要给出可复算的观察值或具体缺口。

| 编号 | 要查清的问题 | 交付的证据 |
|---|---|---|
| D1 外观 | 查 `Item.wz/Special/0900.img/09000000…09000003/iconRaw`。按类型核对帧顺序、尺寸、原点、透明度、延时、循环和首帧停留。缺少 `delay` 时追查插帧函数。飞行时是切帧、旋转，还是两者兼有？ | 四种物品逐帧表。分别画出地面点、运动中心和画布原点，给出实际像素坐标。 |
| D2 生成与散开 | 区分普通击杀批量掉落、单次敛财、连续敛财。谁决定起点、高度、初始等待、横向间距、落点和平台？平台边缘、上下层、斜坡或无落点如何处理？ | 同一静止怪物连续掉六件与一次掉六件的落点序列。注明客户端收到的输入和本地需补的规则。 |
| D3 运动与层级 | 追踪等待、首次可见、上抛、最高点、转入下落、落地、悬浮、超时和淡出。核对初速、横向分段、重力、量化、负坐标取整、相位、前后遮挡。区分生成模式、所有权类型和技能来源。 | 同高、高台、低台三条轨迹，附公式、适用分支、边界前后采样及相对地面、角色、怪物、前景的绘制顺序。 |
| D4 拾取判定 | 查距离基准、边界是否包含、跨平台、空中、所有权、等待期、同距选择、长按重复及拒绝条件。区分可请求、成功、退出可拾取集合三个时点。 | 可拾取矩阵和多件重叠时的选取顺序，含连续按键、失败、已被引爆的反例。 |
| D5 拾取表现 | 从地面点还是浮动位置起飞？终点是否跟随移动、跳跃、换动作后的角色？查角色高度来源、曲线、逐帧透明度、消失、成功提示和失败反馈。 | 角色静止与中途移动两条拾取轨迹，附各帧位置、透明度、可见性及提示时间。金额文案单列。 |
| D6 声音 | 从 `Sound.wz/Game.img/DropItem`、`PickUpItem` 追到播放条件。区分出现、落地、拾取请求、成功和动画结束。查首次播声、共用或逐物计时、连续掉落限频及切图清理。 | 单件、同拍多件、错峰多件、拒绝拾取的声音事件表。写清起音时刻、次数及静音原因。 |

**重点复核**

- [062 掉落更新](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L2496-L3127)与 [OpenMS 运动笔记](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/drop-motion.md)提示 30 ms 步进、掉落音 300 ms 边界。分别验证边界前、等于、超过，保留原始时刻，再推导 MSC 20 ms 步进下的可见时刻和累计偏差。
- 对照 [OpenMS 落点算法](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-rules.js#L108-L139)与[敛财入口](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-system.js#L977-L1005)。前者支持 25 px 交错偏移，后者传入索引 0。检查连续敛财是否重叠，不能直接沿用普通掉落间距。
- 以 [OpenMS 拾取选择](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-system.js#L477-L493)的水平 40、垂直 60 px 为候选，各测内外 1 px 和恰好压线。运动笔记中的 700 ms 弧线、420 ms 透明度分界与 180 秒地面寿命要分别查来源，区分动画与离线规则。

**第一批验收**　无需开启敛财术即可用样例复算四种外观的出现、落地、悬浮、拾取、超时以及对应声音。独立列出敛财可能覆盖的生成参数。形成这批结论后再研究技能，避免用技能特例定义整个 MSC。

## 4. 第二批交付　敛财术与金钱炸弹

先分别还原两个独立技能，再叠加 P2 的按键组合。以 [079 技能说明](../../projects/world-travel/research/result/task057-string-data.csv#L22134-L22137)、[动作登记表](../../projects/world-travel/research/result/map/MOTION-SLOT-NAMES.csv)和[独行客现有提取记录](../acceptance/evidence/chief-bandit-cms079.json)为入口。新技能要重新查原件。

| 编号 | 要查清的问题 | 交付的证据 |
|---|---|---|
| S1 施放 | 对两个 ID 查 `Skill.wz/421.img/skill`、`Character.wz/00002000.img`、`Sound.wz/Skill.img` 和对应文字。复核各等级参数、动作引用、带符号帧长、武器速度、施放锁定、取消、角色前后层、朝向、图标和 Use。 | 两条以按下为零点的时间轴，分列身体、特效、声音、生效点、恢复移动和可再次行动。核查 `alert4`、`prone2`。 |
| S2 敛财触发 | 区分按施放、目标、伤害段判定。查落叶斩、回旋斩、MISS、零伤、致死段、Boss、金钱炸弹自身的资格。跟踪 `prop`、`time`、`x` 的读取位置，区分概率与金额。查触发时采样的怪物位置。 | 一次落叶斩与回旋斩六段的判定、生成、可见、可拾取四组时刻。另给混合 MISS 和中途死亡样例。 |
| S3 状态 | 查增益何时开始计时、显示什么图标、剩余时间、主动解除、到期、死亡、驱散、换图、隐身和封印的交互。区分增益结束与地面物品寿命。 | 独立技能状态表及单键差异表，含无物可炸、仅有空中物品、施放被拒、按住 V、连续按 V。 |
| S4 选物与消耗 | 查角色坐标、朝向镜像、`lt/rb` 边界、所有者、落地条件、排序、上限、无怪时能否引爆。区分选中、锁定、移除、爆炸和结算。查原排序是否依赖金额。 | 给每件物品编号，逐拍列出候选、选中、消耗、保留清单。分别测试向左、向右与施放中转身。 |
| S5 爆炸表现 | 查每件还是每怪产生特效，锚点取地面、画布中心还是悬浮点，是否跟随、翻转。核对 `hit/0…8` 是变体还是连续段，查选取、叠放、延迟、特效结束和同时播放容量。区分 Use、Hit、怪物 Damage 与 Die。 | 同一批物品在无怪、一怪、多怪三种情况下的爆点坐标、帧序、分批间隔、声音次数及其触发条件。 |
| S6 命中与出字 | 分开验证选物矩形、每个爆点判伤框、怪物身体框、每怪段数、目标上限、受击、击退、死亡和数字堆叠。标出原伤害公式中真正依赖金额的部分。 | 一张“物品 × 目标”命中表和逐段出字时间轴，另列 WT、BB 能否承载及最小调整，避免预设合并或截断。 |

**能区分不同解释的三个实验**

1. **一次结算还是随命中出现。** 对照 [OpenMS 敛财循环](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L954-L973)。固定六段全中、仅第 1 和第 6 段有效、全 MISS 三组输入，固定随机序列。把判定与实际可见时刻分列。当前[回旋斩](chief-bandit-plan.md)每 120 ms 出一行数字，只能作为项目对照。
2. **能炸多少与能打多少。** 核对 [062 选物上限](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L4772-L4777)、[每堆矩形](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L4968-L4972)及 [OpenMS 选择和判伤](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-target-controller.js#L158-L268)。放 0、1、15、16、20、21 堆，分别覆盖 0、1、6、7 怪。专设只有选中顺序第 16 堆能碰到怪物的场景，区分“只检查前 15 堆”和“每怪最多命中 15 次”。记录消耗数、爆点数、命中数、数字行数，四者独立。
3. **多堆声画是否同步。** 对照 [OpenMS 爆炸定位笔记](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/meso-explosion-animation.md)、[表现代码](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-meso-presentation.js#L76-L92)与 [062 声音条件](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L2352-L2362)。四种物品分开放置，改变悬浮相位，施放后角色移动。检查同拍及相隔 89、90、91 ms 时的爆点和起音。比较条件可单独推演，实机可达时刻另记。限频阈值本身不能证明爆炸间隔。

## 5. 两款游戏的差异复核

| 对照项 | 必查场景 |
|---|---|
| West／C | [BB 输入](../../projects/boss-battle/systems/boss-map/subsystem.mjs#L231)现有限定，按[解除条件](../../src/simulation/actor/ailments.mjs#L14-L23)分别推演无异常、尚不可解除、恰好可解除、已过期、多异常部分到时。地面有物时，先判定本次按键用途，再更新状态。[WT 正式配置](../../projects/world-travel/README.md)和[旧变身按键](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L9)分开检查。 |
| 结算与显示 | 核对 [WT 按施放计数](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L71-L80)、[数字范围](../../projects/world-travel/systems/adventure-map/presentation/combat/damage-number-projection.mjs#L10-L18)和 [BB 伤害及显示容量](../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L285-L396)。分别标出战斗规则、表现容量与资料差异。 |
| 重叠与中断 | 同拍按 C 和 V、拾取中引爆、引爆后再拾取、落地与超时边界、暂停、死亡、换图、提交失败重试。每件物品只允许一次成功消耗，失败不能留下幽灵音效或重复结算。区分产品一致性要求和原版行为。 |

## 6. 交付与完成条件

每批分别提交下列内容，第二批引用第一批的物品编号和坐标约定。建议把报告放在 `docs/architecture/`，结构化证据放在 `docs/acceptance/evidence/`，与现有[技能考证](skill-062-spec.md)分开。

- **行为对照表**　每条结论记录题号、适用条件、079 定位、062 定位、OpenMS 定位、冲突、采用建议、依据等级、未证部分和复核办法。一个字段有值、一个函数调用它、玩家可观察到效果，分别记录。
- **可复验样例**　保存固定输入与预期轨迹。每条事件至少含场景、来源、时间零点、相对毫秒、物品或目标 ID、状态、位置和事件类型。画面另记帧、原点、透明度、图层，声音另记资源、起音与被抑制原因。标明是原记录、静态推演、参考实现运行结果还是本项目预测。
- **差异与待决清单**　逐项对应 P1–P4、资料缺失和现有工程限制。明确无金额后如何替代外观选择、选物排序与伤害输入，哪些视觉和声音可以原样保留。每个缺口列出查过的路径、缺哪一环、可改变判断的下一份证据。

完成时逐项覆盖 D1–D6、S1–S6 及双游戏对照。复核者应能从来源重新计算至少一次完整拾取和一次多堆爆炸，核对位置、顺序、声音次数和边界结果。无法复算的部分明确标为缺口，不能把跨版本推算或自行设定的常量写成 079 实测。考证结束后先交付可采用的规则与待定差异，游戏改动另行开展。
