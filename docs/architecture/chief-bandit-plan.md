# 侠盗的技能与操作

World Travel（WT）和 Boss Battle（BB）已共用侠盗预设。在自由市场按 Start 或 Enter 后进入左侧「角色配置」，在「职业」一行选择侠盗并关闭面板。其他地图保存的职业在返回市场后生效。WT 默认拳手，BB 默认龙骑士。 名称由独行客改为侠盗，存档和内部标识仍用 `chief-bandit`。

| 手柄 / 键盘 | 绑定 | CMS079 技能 | 当前行为 |
|---|---|---|---|
| LB / Q | `leftBumper` | 落叶斩 `4211002`，30 级 | 前方有目标且有落脚点才穿越，锁定一怪，单段斩击，有机会眩晕 |
| RB / E | `rightBumper` | 回旋斩 `4201005`，30 级 | 近身锁定一怪，一次施放结算六段，伤害数字依次出现 |
| East / X | `east` | 隐身术 `4001003`，20 级 · 暗杀 `4221001`，30 级 | 按下隐身，再按现身。暗杀判定框内有可攻击目标时出刀，无目标直接解除 |
| North / V | `north` | 敛财术 `4211003`，20 级 · 金钱炸弹 `4211006`，30 级 | 未敛财时开启敛财，敛财期间再按则关闭敛财并施放金钱炸弹。长按不连发 |
| South / Z | 复用跳跃键 | 二段跳 `4111006`，20 级 | 在陆地起跳后松开，空中再按一次，朝当前面向跃出。水下仍为上浮 |

## 暗杀

隐身最多 200 秒，免怪物碰撞伤害，期间 Q / E 不可用，按 V 不会解除隐身。只有侠盗再次按下 East / X 主动解除时才检查暗杀条件。保持按键、自然到期、驱散及切换地图都不会触发。隐士仍只切换隐身。

- 以脚点为原点，向前 10–100 px、向上 0–120 px。只检查当前面向的一侧，按各游戏的近战规则选一只受击框相交的怪物。角色不会为了寻找目标转身。
- 先现身，起手锁定原目标。首批三击，收招时原目标仍可攻击且仍在框内、有合法落点，才向前穿出 100 px 追加一击。目标离开、死亡、换代、失去支撑或游泳时不追加。不会改打另一只怪，也不会因首批全 MISS 直接放弃收招。
- 主动作共 1592 ms，追加动作 366 ms。首批在 692 ms 结算，三行数字间隔 240、80 ms。收招时播放第二段音效和特效，1672 ms 结算末击。按 20 ms 模拟步推进。世界旅行整套至多累计一次有效攻击，Boss 战分两批按各行合计扣血。
- 暗杀沿用两个产品的伤害抽值和免疫规则。079 蓄力分档、末击必杀的具体倍率仍待实测，本次没有叠加 `damage=600`、120% 或暴击乘区。[原版考证和项目决策](chief-bandit-assassinate-research.md)分别列出证据和取舍。

[MSC 掉落、拾取与独行客双技能考证任务](msc-drops-research-task.md)已完成[通用掉落与拾取](msc-drops-research.md)和 [North／V 敛财术与金钱炸弹](msc-meso-skills-research.md)两阶段考证。

## 二段跳

两款游戏都把二段跳作为侠盗的移动能力，保留四个技能位。只有从地面正常起跳才获得一次空中跳跃机会。上升和下落时都能发动，第二次按键时可同时转身。长按不会自动发动。落地、抓住梯绳或换图后需重新起跳。走出平台、下跳和单独受击腾空都不会获得这次机会。施法动作、封印和眩晕期间不能发动。水下沿用游泳逻辑，按住跳跃每 300 ms 上浮一次。

- [062 的技能分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ef.c#L272-L454)与 [OpenMS 的冲量公式](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-world-controller.js#L328-L345)一致。20 级请求水平速度 ±550 px/s、竖直速度 −350 px/s。[移动模拟](../../src/simulation/movement/movement-sim.mjs)先合并已有速度，再推进一次 20 ms 的重力与碰撞。按键时机、原有动量及地形会影响落点。
- 采用 062 的移动技能地图限制 `fieldLimit & 2`。BB 的[飞船甲板](../../projects/boss-battle/systems/boss-map/deck.mjs)与落叶斩一样放开该限制。复用跳跃键、只在陆地启用、允许在主动跳跃的下落阶段发动均为本项目的操作规则。062 的游泳判断本身未直接禁止此技能。
- [共享预设](../../projects/shared/avatar-presets/extract_bandit.py)读取 CMS079 的 `Effect.wz/BasicEff.img/Flying` 和 `Sound.wz/Skill.img/4111006/Use`。[特效对应关系](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-world-effects.js#L10-L16)与 OpenMS 一致。特效固定在二段跳发动处，按当时的朝向播放 5 帧，每帧 120 ms。只播放一次技能音效，保持原跳跃姿势，不新增攻击和动作锁。

## 敛财与引爆

1. 按 V，等 900 ms 的起手动作结束。右上角的敛财图标显示剩余秒数，最多 180 秒。暂停冻结时间，同职业换图保留剩余时间，地面物品留在原场景。WT 驱散会清除此增益。
2. 近身按 E，六段正伤害各自有 60% 概率掉落一件。Q 的正伤害判定一次。同一目标的财物从结算时的怪物位置逐件抛出，间隔 100 ms。未命中或未触发掉落的段数不占间隔。每件落点独立随机横移 −50～+49 px，允许重叠。偏移处没有可用平台时，按起点的横坐标重新查找。四种外观等概率抽取，不记录金额。普通击杀不额外掉落。
3. 再按 V 施放金钱炸弹。同一拍转身时按新朝向选物。角色前方 300 px 内、上方 120 px 到下方 50 px 之间，按进入场景的顺序锁定至多 20 件本人已落地的财物。人物与落点同 X 时请面向右。没有合格财物时仍播放人物动作、施法特效和施法音效，不产生爆点、爆炸音效或伤害。空中的财物落地后也不会补炸。有财物但没有怪物时仍可引爆。
4. 想保留财物作炸弹就不要拾取。按 C 时若有可解除的异常，优先解除，否则尝试[拾取一件](msc-field-drops.md)。同拍按 C 和 V 时先处理 C，拾取中的物品和炸弹锁定的物品互斥。

[共同判定](../../src/simulation/skills/meso-skills.mjs)按起手时每处中心上下左右各 50 px 的判定框锁定最多 6 个敌人。前 15 个位置可以造成伤害，后 5 个仍能爆炸。每个有效的物品与目标组合独立取本游戏的伤害值，外观不影响威力。WT 每个被命中的怪物只增加一次技能命中计数，BB 按原始伤害总和扣血。显示时按顺序循环累加到至多 5 行，间隔 120 ms、行距 30 px。

按 20 ms 模拟步，611 ms 释放点在约 620 ms 结算，超过 655 ms 的同批爆点在约 660 ms 出现。每件独立抽取 9 种 079 特效之一，播放 510 ms。整批只播一次技能 Hit。两时点的差距、选区边界和无金额伤害规则是[第二阶段的推定或项目取舍](msc-meso-skills-research.md)，仍需对照同版实机。

[共享预设](../../projects/shared/avatar-presets/chief-bandit.mjs)只有普通形态。[侠盗](../../projects/shared/avatar-presets/chief-bandit.json)使用短刀 `1332020` 和盾牌 `1092020`，攻速值为 4。[隐士](../../projects/shared/avatar-presets/night-lord.json)独立配置拳套 `1472297`，攻速值为 3。两肩键沿用已有攻击连发。隐身术只认新按下事件。保留跳跃、BB 解除异常和用户已有的手柄映射。

下文及隐士、船长的早期考证使用[当时的试装配置](../acceptance/evidence/thief-test-outfit.json)。两款游戏按现用武器的攻速计算动作时长。隐士三连环光击破首次出手为 364 ms，收招为 648 ms。多重飞镖出手为 583 ms，收招为 681 ms。

## 运行时与测试入口

- 两款游戏的回旋斩共用[出字参数](../../src/simulation/skills/skill-timing.mjs)。从首行开始，每隔 120 ms 在上一行起点上方 30 px 处出字，各行独立上浮。每次施放播一次 `Use`。每段正伤害在出字时播一次 `Hit`，与存活目标的命中闪光同步。MISS 占用原段时间但不发声。回旋斩不叠加怪物 `Damage`，击杀时保留一次 `Die`。
- [资源提取](../../projects/shared/avatar-presets/extract_bandit.py)从项目固定的 CMS079 WZ 构建七项技能。四项攻击在装备装配时按武器速度计算动作和释放时间。隐身术由[独立命令](../../src/simulation/skills/player-skill-set.mjs)切换，仅侠盗预设在该命令上声明暗杀引用。
- WT [起手](../../projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs)和 BB [技能执行](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs)在出发点锁敌，共用[落点查询](../../src/simulation/skills/ground-motion.mjs)。BB 在飞船甲板允许落叶斩和暗杀收招位移，保留封闭船底检查。两款游戏的隐身均保留主动攻击受击判定，同职业同版本换图只带剩余时间。WT 另有驱散处理。
- [WT 安装包验证](../../projects/world-travel/scripts/test-hub/verify-form-skills.mjs)检查真实地图的落点、眩晕、六段时间与隐身。[BB 地图测试](../../projects/boss-battle/test/initialization.test.mjs)检查甲板落点、出发残影、重生锁定、受击、换图和发布失败回滚。[键盘与模拟手柄检查](../../projects/shared/avatar-presets/bandit-browser.mjs)由两个产品的 Chromium 测试共用。

## 暗杀的项目验证

- **共用部分**　[绑定测试](../../tests/regression/avatar-skills.test.mjs)拒绝把暗杀给隐士、单独占用另一个键、遗漏收招动作或留下未绑定的定义。[设置测试](../../tests/regression/avatar-settings.test.mjs)核对旧标识和新标签。
- **世界旅行**　[安装包检查](../../projects/world-travel/scripts/test-hub/verify-form-skills.mjs)用左右镜像、全 MISS、仅末击有效、取消收招和第三次击杀样本测试结算，并用云彩公园Ⅰ的真实地图验证角色、战斗和回滚。[表现测试](../../projects/world-travel/test/avatar-presets.test.mjs)检查收招切帧和两个特效的独立位置。
- **Boss 战**　[甲板测试](../../projects/boss-battle/test/initialization.test.mjs)检查仅身后有怪、无目标、免疫、换代、离开、游泳、首批全 MISS、扣血、发声和回滚。[双鱼王测试](../../projects/boss-battle/test/pair.test.mjs)在左右两侧不同护盾组合下检查首批和末击。
- **浏览器实战**　用世界旅行的侠盗从世界地图传送至散步路Ⅱ `200060000`，朝右接近坐标 `(727, −85)` 的目标后再按 X。在相邻两次画面采样中，角色从 `(650.79, −25)` 到 `(750.79, −85)`，始终朝右。收招开始时两条特效同时可见，音频组件记录了同一施放编号的两条播放事件。在三色庭院的通道被碰撞推离时，只观察到首批。以上是本项目的观测，不能用于反推 079 的原版倍率或收招边界。

- **双鱼王实战**　在 Boss 战选择侠盗，从自由市场进入 `230040420`。隐身接近右鱼王，在 `(326.462, 168)` 附近朝右按 X。收招相邻画面中 X 从 327.822 到 427.822，Y 保持 168。右鱼王血条依次为 120,000、110,563、107,644，左鱼王一直为 96,000。两段动作、两条特效和两个播放事件均出现，未产生浏览器报错。这些伤害数值只属于这次抽样。
- **安装包**　WT 两次组包字节一致，检查覆盖 271 张地图、36,856 种地图组合。BB 复用本次 WT 输入。对两个安装包中 `chief-bandit` 的装备、技能集和预览按 `{equipment,set,menu}` 序列化，SHA-256 均为 `ca698bd96653fcc907ae4a7c268e49fc38e7070dcef3af6ad6b3b66a97b6cedd`。BB 通过正式安装限制，非音频内容超过[临时体积提示线](../../projects/boss-battle/README.md#临时安装体积提示)。

## 初版三个技能的安装包验证记录

- WT 两次组包字节一致。资源审计覆盖 271 张地图与 36,856 种地图组合。BB 使用此次 WT 导出的自由市场输入。直接比对两个安装包里的独行客，装备版本、技能集、三个预览图标引用和按键均一致。
- 在 Chromium 的两个安装包中保存独行客，分别从自由市场隐身进入天空之城和飞船甲板，确认角色不透明度为 128，再次按 X 恢复 255。甲板上实测落叶斩的起点残影位于 x = −2，落点人物和施放特效均位于 x = 198。回旋斩的六行数字可以同时出现。甲板上的船舷沿用地图原有前景遮挡规则。
- WT 地图脚本构建时关闭了压缩后函数名保留，减少离线脚本体积。沿用原有大小上限。键盘、模拟手柄及移动尺寸浏览器已覆盖，未使用实体手柄或 Android 真机。

下文保留基线 `4eede47a2` 的资料对照、设计取舍与接入前试验，区分参考行为和项目规则。

## 依据与实测范围

- **079 资源**　[本次提取记录](../acceptance/evidence/chief-bandit-cms079.json)保留来源、满级字段、动作重定向、有符号帧长、特效原点、音效摘要、短刀样本及地图限制。按[归档清单](../../source-assets/cms079/manifest.json)核对主工作区的完整 WZ，按[解析器清单](../../projects/world-travel/scripts/source-build/reviewed-pins.json)核对 23 个文件。JSON 中特效的相对路径从各技能根节点起算，声音位于 `Sound.wz/Skill.img/<ID>`，`null` 表示源字段缺失。
- **079 行为**　[动作登记表](../../projects/world-travel/research/result/map/MOTION-SLOT-NAMES.csv)列出 `savage`、`assaulter`、`darksight`，槽号分别为 60、62、116。[客户端片段](../../projects/world-travel/research/result/stage-readiness/forensics/T088-FIELD-9E6CA4-CFG.txt#L543)出现隐身术 ID。[研究台账](../../projects/world-travel/research/source-of-truth/claims.csv)的 C-035、C-039 只覆盖攻击变体与随机输入，[G47、G48](../../projects/world-travel/research/source-of-truth/gaps.csv)仍有命中和状态缺口。未取得这三个技能的 079 实机轨迹。
- **跨版本参考**　按[项目对齐规范](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)核对干净检出 GMS062 `e7e4ca7` 和 OpenMS `07994de`。下文 062 地址只描述固定版本的指令与分支，含 RAW-draft 函数。涉及版本差异的取舍都可在预设或共享规则里调整。

### 先确定短刀和时钟

两项攻击均要求 `weapon=33`。建议先用 **飞羽刃 1332027**，三角刃 1332000 作为对照。两把都是 `attackSpeed=4`。试装借用[龙骑士外观](../../projects/shared/avatar-presets/dragon-knight/initial-avatar.json)的其他部件，只替换武器。两组均通过 [extract_avatar](../../projects/shared/avatar-presets/extract_avatar.py)、[技能内容装配](../../projects/shared/avatar-presets/skill-content.mjs)、[身体几何校验](../../src/presentation/appearance/avatar-equipment.mjs)和待机预览数据校验。隐身烟雾帧长按下文补齐后，每组包含 44 张技能画布（含 3 张图标）和 4 条音效。正式服饰仍可独立选择。

依照[龙骑士编译器](../../projects/shared/avatar-presets/skill-plan.mjs)与[共享时钟](../../src/simulation/skills/cast-effects.mjs)，两项攻击逐帧计算 `trunc(abs(delay) × 14 / 16)`。负延时帧占原始总时长的比例决定释放时点。落叶斩占 1/2，回旋斩占 3/8。将比例乘以调速后的总时长，截去不足 1 ms 的部分。062 [近战入口](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4956-L5000)的 `7A7D41`、`7A7DCD–7A7DD5` 也按比例计算。编译时只调速一次，运行时用现成动作与节点。

| 动作 | 079 原始 delay（ms） | 计算出的释放 / 身体结束 | 20 ms 步进首次越过节点 / 结束 |
|---|---|---|---|
| `assaulter` | −600、600 | 525 / 1050 ms | 540 / 1060 ms |
| `savage` | 前三帧 −120，后五帧 120 | 315 / 840 ms | 320 / 840 ms |
| `darksight` | `alert` 第 0 帧，100 | 接受时生效，身体 100 ms | 0 / 100 ms |

表中计时相对施放起点。隐身术保留原动作时长。受理、位移、伤害、身体恢复和特效结束分别记录。

## 落叶斩

**建议按朝向和地形确定落点。** [079 技能描述](../../projects/world-travel/research/result/task057-string-data.csv#L22133)与满级数据给出单体、左向范围 `(-200,-120) → (0,0)`、`prop=80`、`time=4`。在平地上，人物站在 x=0 向右，怪在 x=80。按 062 的候选算法会落在 x=200，按 OpenMS 则落在 x=110。建议优先采用前者，让玩家能在出刀前预测落点，也方便沿用项目现有的地形和锁敌检查。

- 062 [7A73C3、7A7496–7A74C7](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4211-L4286)在移动限制位上拒绝该 ID，并先调用 [7BCBCF](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ef.c#L1078-L1224)。`7BCCC0–7BCD65` 取等级矩形首坐标，按朝向换算水平偏移，在该 X 上下各查 80 像素，取近者，等距优先下方。把 079 的 `lt.x` 代入得到 200 像素。
- [7A79AA–7A79C0](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L4666-L4673)检查目标计数，零目标沿 `7A7C73 → 7A7D8E → 7A7D98` 退出并返回零。[7A8C14–7A8D90](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L6096-L6215)有两处特效调用，写入预先算好的坐标和本次起始时间。[7A5CC8](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L2374-L2420)到时消费坐标。该路径与龙骑士突进的 1770 ms 保护、分段推进分开。
- OpenMS [要求地面](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-world-controller.js#L289-L298)，[正伤害回调](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L787-L823)后，[从目标 X 沿施放者朝向再延伸 30 像素](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-world-controller.js#L372-L380)。[地面位移函数](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/physics/skill-rush.js#L64-L87)的第三个参数 120 是允许的垂直落差，找到支撑后立即改坐标。另有 120 ms 的运动归属计时。首版优先复用项目已有的地形查询和起手锁敌顺序。

**建议执行顺序**

1. 地面起手，检查地图限制。用朝向镜像 079 矩形，在出发点锁定最近一个合法目标。同时求出前方 200 像素的落脚点。缺目标、越界、同层竖墙阻挡、落差绝对值 ≥80 或无支撑均拒绝，保留原位置，不播声音或消耗随机数。
2. 准入成功时把出发坐标、朝向、目标实例与落点一起提交。复用[水平落点逻辑](../../src/simulation/movement/teleport.mjs)和[同层墙检查](../../src/simulation/skills/ground-motion.mjs)，用本项目支撑面高度停稳、速度归零。接触检测从新位置开始，可用[不连续接触位移](../../src/simulation/contact/contact-geometry.mjs)避免整段路径触发碰怪。攻击仍以出发点锁定结果为准。无须按方向键或沿用法师瞬移冷却。
3. 525 ms 节点复查原目标的存活、代次和免疫。目标已失效时不换怪。MISS 或免疫保留已提交的位移。正伤害且目标仍存活、可控时，用战斗随机源抽一次，80% 眩晕 4000 ms。按 [OpenMS 状态规则](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-skill-status.js#L152-L220)排除 Boss，BB 沿用仅可控召唤物受控的规则。保留普通受击反应，不附加突进推怪。
4. 施放特效在 `Effect.wz/BasicEff.img/Assaulter`。建议 `remain` 固定起点 520 ms，`effect` 随落地人物播放 600 ms。`effect0` 也长 600 ms，保留为待对照分支，先不叠画。两处 062 字符串索引尚未与 079 分支逐一对应。命中播 `Skill.wz` 的 `hit/0` 540 ms，成功眩晕才在怪物头顶循环 `mob` 300 ms，解除或死亡立即清除。

**地图例外。** [甲板策略](../../projects/boss-battle/systems/boss-map/deck.mjs)目前仅给突进和索命解除 `fieldLimit & 2`。建议 BB 仅在 `200090010` 对落叶斩同样放开，禁止落入 19 号封闭船底。用 079 实际支撑线试算，9 号面 x=240 向右原判 `field-limit`，模拟放开后到 10 号面 x=440。18 号面 x=0 向左仍找不到落点。扎昆祭台无需例外，70 号面 x=−10 左右分别到 109 号面 x=−210、73 号面 x=190。这些是落点测试，实战还需有目标。

## 回旋斩

**判定框随短刀变化。** [079 技能描述](../../projects/world-travel/research/result/task057-string-data.csv#L22129)与等级表支持 1、11、21 级起分别为 4、5、6 段。满级 `attackCount=6`、`damage=80`，缺少 `mobCount` 和 `lt/rb`。062 的 [7B98AC](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L1982-L1990)和落叶斩的 [7B95E2](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L1831-L1834) 都通向 [7B9341](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L1688-L1692) 和 [7B9DF7 → 7A71F1](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L2350-L2396) 的近战路径，未能从该分派确定专用范围。

建议沿用 OpenMS [装备框提取](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/combat-data.js#L54-L86)、[动作表](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/weapon-usage.js#L3-L6)和[缺框处理](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-rectangle.js#L14-L23)。身体始终播 `savage`。两把短刀的残影下均无同名框，按 `attack=1` 取 `Character.wz/Afterimage/<afterImage>.img/0/swingO1`。飞羽刃左向框为 `(-85,-51) → (-11,-11)`，三角刃为 `(-88,-62) → (-18,-6)`。向右镜像。编译时将单体写入派生定义，缺少备用框就拒绝该装备。

**一次锁敌，一次释放，六个结果。** 建议普通站立、行走、跳跃和下落可起手，攀爬拒绝，允许空挥。起手锁定最近一个目标，315 ms 复查同一实例。使用一个 `release` 节点和六条独立伤害行。空挥只有动作和 Use，禁止中途补选。

- WT [按目标汇总结算](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs)。六段至少一段正伤害才增加一次有效攻击计数，第三次有效攻击致死。BB [逐段判定](../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs)后同次提交 HP，保留免疫、黑暗和配置伤害区间。079 的倍率、MP 和学习前置保留在资料中，首版沿用两款游戏的战斗规则。
- [OpenMS 默认出字间隔](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/combat-presentation.js#L702-L717)与 BB 枪连击同为 120 ms。建议两边从释放起按 `0/120/240/360/480/600` ms 出字。命中闪光用 `hit/0、1、2` 三个各 80 ms 的变体，按段序循环，MISS 跳过闪光。施放播放一次 Use。参考 [062 的逐段入队](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L5718-L5759)和[到期选声](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L2222-L2248)，每段正伤害的 Hit 沿用该行数字的事件 ID 与时间，画面提交后发送。最后一行可晚于 840 ms 的身体恢复，1090 ms 的施放特效也可与下一次重叠。按施放序号保留两份施放特效的容量，无须延后下次攻击。
- WT 当前[反馈记录](../../projects/world-travel/systems/adventure-map/combat/player/attack-feedback.mjs)按施放和目标合并命中特效，BB [hitEffects](../../projects/boss-battle/systems/boss-map/skill/skill-presentation.mjs)按目标分配特效。建议传入段序和命中结果，按显示时间选择变体。已结算的数字可以播完，目标死亡或重生后停止跟随特效。

## 隐身术

[079 描述](../../projects/world-travel/research/result/task057-string-data.csv#L22095)说隐身时不能攻击，也不受怪物攻击，满级 `time=200`、`speed=0`。原文未细分接触、远程和场地伤害。这里选飞侠 `4001003`，另一个同名技能 `14001003` 属于另一条职业线。

| 问题 | 参考与首版建议 |
|---|---|
| 隐身时按 Q / E | 062 [7A6517–7A6537](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L3042-L3051)的状态检查只给 `4221001` 留例外，同一检查也出现在[引用 4001003 的路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L2116-L2137)。OpenMS [攻击结算后取消隐身](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L599-L616)。建议按 079 描述阻止两种攻击，保持隐身。解除后要重新按攻击键，防止长按自动出刀。 |
| 能躲什么 | 062 [7A368F](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e8.c#L4955-L4972)在身体接触查询前有同一状态检查。OpenMS [受击来源判断](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L1311-L1326)与[接触过滤](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-defenses.js#L242-L252)只屏蔽身体接触。建议仅过滤 `contact`，保留怪物主动攻击、飞弹、毒雾、Boss 技能和异常。暴露给主动攻击的身体框、已有仇恨和受击保护时钟维持原状。 |
| 怎么显示 | 按 [OpenMS 透明度](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/server/src/combat-controller.js#L448-L450)将人物不透明度乘 `128/255`，与受击闪烁、换装淡入分别合成。烟雾四帧都缺 `delay`，只对 `4001003/effect/0..3` 按 [OpenMS 技能读取器](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/skill-data.js#L174-L181)派生每帧 120 ms，总长 480 ms。保留共享内容校验。 |
| 怎么结束 | 第一次有效按下立即生效，播放一次 Use。再次按 X 手动解除，不重复播放施放声。按 20 ms 模拟步累计 200 秒，暂停不扣时。相同职业及版本过图携带剩余时间，换职业、死亡、驱散或到期即清除。场景烟雾、目标及连发状态不跨图。 |

## 初版实现顺序与验收（历史方案）

1. **共享预设和按键。** 在[预设构建入口](../../projects/shared/avatar-presets/loadouts.mjs)增加独行客，复用[法师的分技能等级及轨道装配](../../projects/shared/avatar-presets/mages.mjs)和龙骑士的武器计时。更新[配置面板](../../projects/shared/game-settings/avatar-settings.mjs)和[五职业断言](../../tests/regression/avatar-settings.test.mjs)。[面板预览](../../src/presentation/settings/loadout-preview.mjs)已跳过空值。[技能绑定](../../src/simulation/skills/player-skill-set.mjs)要求四个字段齐全，支持 `north: null`。给隐身新增独立状态命令，同时更新[公开类型](../../src/simulation/index.d.ts)、[施放准入](../../src/simulation/skills/cast-admission.mjs)和两个产品的绑定入口，避免隐身进入攻击队列。建议在技能集增加独立的 `darkSight` 描述，检查技能 ID、等级、身体动作和时长。绑定时计入已用技能，命令返回 `kind: 'darkSight'`，不占攻击节点。
2. **先接回旋斩。** WT [prepareVariant](../../projects/world-travel/systems/adventure-map/presentation/combat/form-plan.mjs)目前把未知职业按龙骑士验证，且多行只接受枪连击。为独行客显式声明两项攻击的目标和段数，分开处理状态与攻击轨道。BB [甲板裁剪](../../projects/boss-battle/systems/game-settings/encounters.mjs)和[预算检查](../../projects/boss-battle/scripts/skill-budget.mjs)按预设保证至少六个出字槽，保留[七个出伤、一个受伤的上限](../../projects/boss-battle/scripts/boss-plan.mjs#L217-L222)。覆盖单怪、两怪、连续施放、全 MISS、第三次击杀。
3. **再接落叶斩。** WT [起手](../../projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs)和 BB [技能执行](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs)调用同一个落点函数，先检查目标与落点，成功后原子提交。WT [怪物状态](../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs)写入及校验都要支持 4000 ms，保留拳手原有 1000 ms。BB [结算](../../projects/boss-battle/systems/boss-map/boss/combat.mjs)沿用召唤物控制资格。验证左右镜像、无目标、平台边缘、墙、±80 边界、锁定目标退场、眩晕命中与未触发、Boss 免控及提交失败回滚。
4. **最后接隐身与跨图。** WT [身体动作状态](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs)和 BB [地图循环](../../projects/boss-battle/systems/boss-map/runtime.mjs)保存剩余时间。[共享受击选择](../../src/simulation/contact/incoming-hit-state.mjs)之前只清空身体接触候选，保留其他来源和模拟步。WT 在[传入受击判定](../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs)时区分两组候选，BB 在 [receive](../../projects/boss-battle/systems/boss-map/boss/incoming.mjs) 做同样处理。验证长按 X 只切换一次，接触与飞弹同拍仍受飞弹伤害，解除后恢复接触，换装和传送失败不修改旧状态。

### 接入前的基线验证

在接入独行客之前，使用只读 WZ、原有模块与临时输入做了以下检查。基线的 `avatar-skills`、`avatar-skill-admission`、`avatar-settings`、`mage-skills` 四组测试共 62 项通过。表中的两处限制已在本次实现中处理。

| 检查 | 当前基线结果 |
|---|---|
| 双短刀试装 | 两组 `assaulter / savage / darksight` 的身体及接触帧分别为 2 / 8 / 1。原始烟雾帧在 `4001003/effect/0` 被拒绝，局部补 120 ms 后通过 |
| WT 单体六段 | 调用 `selectAttack → resolveAttackNode → resolveAttackTermination`。两怪只选近者，六段全中 0→1，仅一段命中 1→2，全 MISS 1→1，已有两次再命中 2→3 并致死 |
| WT 眩晕 | `applyMobCombatReaction` 接受 1000 ms，4000 ms 报 `number outside contract range` |
| BB 单体六段 | 用测试目标调用 `configureEncounter → resolveTargets → settle`。甲板 1 / 2 / 4 / 8 / 12 怪对应 3 / 6 / 7 / 7 / 7 个出字槽。单怪报 `skill exceeds available damage lanes`，其余均可一次结算六段 |

手工复测可按[技能测试计划](../acceptance/skill-test-plan.md)检查残影起点、落点、回旋斩末两行、隐身中受击和跨图清理。
