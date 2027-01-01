# P5、P14　WT 主动技能、免疫与控制

**原始 9 个禁用主动槽的表现均已接入。** 前一轮补入蝴蝶精 111/1。本轮[八槽三源考证](skill-sources.md)覆盖余下 7 种怪物、6 个等级、24 组引用。原始 271 图内容中，9 个明确禁用的主动引用槽涉及 8 个模板、7 个技能等级。展开到地图共 15 图、26 组「地图、模板、槽」。其中 8 槽涉及攻防、1 槽涉及经验。按 [ADR-008](../../../decisions/ADR-008-mob-fidelity-scope.md)，这些数值效果由产品决定。下表保留原始统计和来源。

## 逐槽复核

先用本地 `.work/msc-mob-review-29d78d6/skills.csv` 选择待查槽，再按 [079 原档清单](../../../../source-assets/cms079/manifest.json)读取 `Mob.wz/{模板}.img/info/skill/{槽}` 和 `Skill.wz/MobSkill.img/{技能}/level/{等级}`。下面的 `interval/time`、`x`、`prop` 是原字段值，未换算。九槽均有 `action=1`、`effectAfter=0`，对应等级均有 `mpCon=5`。同一动作可承载不同引用，必须按模板和源槽区分。

| 模板 | 槽 | 技能/等级 | 默认图数 | interval/time | 作用线索及旁证 |
|---|---|---|---:|---|---|
| 3000001 蝴蝶精 | 0 | 110/1 | 4 | 10/30 | 范围增益，x=115。槽 1 另有 123/1 眩晕 |
| 3000002 蝴蝶精 | 0 | 111/1 | 2 | 10/30 | 范围增益，x=115。槽 1 另有 120/1 封印 |
| 4230106 月光精灵 | 0 | 103/1 | 7 | 40/30 | 自身增益候选，x=85 |
| 5100004 三尾狐 | 0 | 124/4 | 3 | 50/15 | 范围诅咒，prop=30。保留本等级素材，不能套用 124/1 |
| 5120000 日光精灵 | 0 | 101/2 | 2 | 40/30 | 自身增益候选，x=130 |
| 6300000 白雪人 | 0 | 100/1 | 3 | 40/30 | 自身增益候选，x=115 |
| 6300000 白雪人 | 1 | 102/1 | 3 | 40/30 | 自身增益候选，x=85。与上一槽共用 skill1 |
| 8150100 鲨鱼 | 0 | 101/2 | 1 | 40/30 | 自身增益候选，x=130。槽 1 另有 127/3 驱散 |
| 9410051 黑鲨鱼 | 0 | 101/2 | 1 | 40/30 | 自身增益候选，x=130。槽 1 另有 127/3 驱散 |

- **来源与采用分开核对。** 100/1、101/2、102/1、103/1 无 lt/rb，effect 有 8 帧、pos=3，mob 有单帧图标、pos=2、icon=1。110/1、111/1 另有 mob0 的 8 帧与范围 (-300,-200) 至 (300,200)。124/4 范围为 (-300,-120) 至 (300,120)，affected 有 7 帧、repeat=1、未见 pos。原档能证明素材和参数存在，无法单靠这些字段确定玩家或怪物的选取、时序与互斥。
- **策略来源。** [M8.6 采用规则](../../../../projects/world-travel/design/architecture/M8.6-CONTENT-AND-PRODUCT-DECISIONS.md#L37-L41)和 `m86.mob-skill.v2` 中 6 个等级标为 `NO_STAT_FORMULA`，124/4 为 `NO_EXPERIENCE_SYSTEM`。M8.6 的禁用定义总数还包括普通攻击副作用，统计主动槽时单列。紫刺豚普攻的后续处理见[中毒记录](ailments.md)。
- **跨图差异。** [局部检查](check-status.mjs)用现行 WT 代码读取第 222 版默认安装包和 M11 第六批原始输入，两份旧内容在表内原地图都保留 26 组未绑定。r4 中未绑定数为 24，r5 为 0。候选新增的 100000005 里，3000002 的槽 0 已绑定 111/1 范围增益、槽 1 已绑定 120/1 封印。该候选新增图沿用本身的双槽，未重复添加。冻结目录仍保留原始禁用记录。
- **跨版本边界。** [GMS062 等级读取候选](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_006512c0.c#L99-L112)有两次乘 1,000 操作，同函数含可选矩形读取。[OpenMS 诅咒](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L870-L876)影响经验，[免疫判定](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L81-L85)区分伤害类型。两份对照都不足以证明 CMS079 原客户端如何处理这些槽。G48 保留待证。

## 3000002 的区域增益与封印

[原始提取](../../../../projects/world-travel/scripts/wz_fsdb/import_mob_area_buff.py)核对 `Mob.wz/3000002.img/info/skill/0` 和 `Skill.wz/MobSkill.img/111/level/1`。本体槽 0 的 `action=1`、`effectAfter=0`，槽 1 保留封印 120/1。M11 地图 `100000005` 的动作与默认图 `200030000、200070000` 现有封印身体 9 帧的原图键、摘要和时长都一致。三个附加分支 `effect、mob、mob0` 从原始资料独立提取后，与 M11 已采用的同等级逐帧一致。去重得 9 张，默认第 222 版已有 3 张相同 PNG，需补 6 张。

[内容验证](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-area-buff.mjs)保留既有身体、接触框、封印绑定及原始槽序，只在上述两张图带有新字段时添加 111/1。旧包和没有区域提取目录的构建沿用原绑定。原始 M8.6 禁用记录不变，新能力单独校验并更新快照身份。

WT 沿用 M11 的表现策略。身体历时 900 ms，下一步即 20 ms 时释放。按施放者脚点水平 ±300 px、垂直 ±200 px 选取在场存活且已出场的怪物。范围内每个目标显示 800 ms 动画与 30 秒图标。槽 0 冷却 10 秒，槽 1 的封印保持独立冷却。离图清除范围表现，保留轮转和剩余冷却。未使用 `x=115` 改写攻防或扣除 MP。GMS062 和 OpenMS 的旁证尚不足以确认 079 同版时序、互斥或选取规则。

## 其余八个槽的实现

[内容组装](../../../../projects/world-travel/scripts/test-hub/mob-visual-slots.mjs)保留本体及来源槽序，按原始等级记录延迟、原点和透明度。只有同键图片字节一致时共享资源。[运行时](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-visual-slots.mjs)先校验旧目录和本轮记录摘要，再校验动作、身体框、附加图像及原槽参数。带新增记录的地图重新计算快照兼容摘要。旧包无新增字段时继续使用原有技能。

| 本体 | WT 采用与边界 |
|---|---|
| 蝴蝶精 3000001 | 110/1 与 123/1 分别轮转。选取脚点在水平 ±300 px、垂直 ±200 px 内且已出场并仍存活的怪物。施法者与受术者的 800 ms 动画分别计时。30 秒图标，10 秒冷却 |
| 月光精灵 4230106、日光精灵 5120000 | 103/1、101/2 分别使用自己的身体。独立自身增益在释放后保留 30 秒，离图保存剩余时间，40 秒冷却 |
| 鲨鱼 8150100、黑鲨鱼 9410051 | 101/2 与原驱散 127/3 共用各自的身体。两个槽冷却独立，增益仍在时可释放驱散 |
| 白雪人 6300000 | 100/1、102/1 共用同一个身体。两个增益可同时显示，分别到期。引用其画面的 6300001、6300002 无自身技能，不继承这两个槽 |
| 三尾狐 5100004 | [124/4 诅咒](curse.md)保留 30% 抽取、50 秒冷却、15 秒显示。7 帧按 700 ms 循环，未引入经验效果 |

已有目标且可行动时才接受施法。0 延迟按 WT 首个 20 ms 模拟步处理。保留普攻优先轮转与切图门槛。多槽效果沿用现有场景规则，离图时清除目标列表和临时图标，保留冷却及轮转位置。致死清除自身效果。单槽自身增益与多槽临时效果的存档区别属于 WT 策略。

[图标投影](../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs)按受术者分组，重合的相同静态图片只显示一次。不同图标在脚点两侧并排，相邻边缘相距 2 px。短动画仍在原始位置。实图 `200080000` 的蝴蝶精与编号 30 的月光精灵同时施法时，两个来源的施法序号均为 1。按来源放置顺序区分排序键，区域增益消退时自身图标回到原始锚点。间距与排序均为产品选择，079 同版的显示规则仍待观察。

## 控制与免疫

**WT。** 刺鳍鱼之屋 8140555 在 4 图绑定 140/4，骨骸鱼 8140600 在 230040000、230040100 绑定 140/3 与 141/3。按 [M8.6 免疫策略](../../../../projects/world-travel/design/architecture/M8.6-CONTENT-AND-PRODUCT-DECISIONS.md#L5)，免疫维护状态、互斥和图标，伤害、击退门槛与有效施放计数仍按产品原规则。检查用 230040000 的实际计划分别构造骨骸鱼两种免疫的最后 20 ms，往返快照后图标与当前槽相符，再推进一步均消失。用实际 123/1、120/1 验证同类控制尚余 20 ms 时拒绝覆盖且不抽随机数，到期步同时到达两次释放时仅首个成功来源入槽、仅抽一次、时长重新起算。

**BB。** 皮亚奴斯 8510000、8520000 引用 140/5 与 141/4。扎昆三个主体 8800000、8800001、8800002 引用 140/1 与 141/1。[#97](https://github.com/lithdoo-labs/lrss-msc/issues/97) 已由 [f4e973e9a](https://github.com/lithdoo-labs/lrss-msc/commit/f4e973e9a) 修复。按[战斗入口](../../../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L345-L358)与[伤害来源](../../../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs)，双鱼王和[扎昆祭台](../../../../projects/boss-battle/research/bosses/zakum/IMMUNITY.md)均按攻击 ID 分类，免疫拦截伤害与状态。祭台保留暗杀目标锁定，双鱼王另限制附着。

[BB 三项边界测试](../../../../projects/boss-battle/test/mob-status-boundaries.test.mjs)验证双鱼王错开 20 ms 的免疫终止与再次可施放边界、伤害与附着拦截、被拦截时的随机流及 HUD 一致性，验证祭台圣龙与弓手的来源判定，也验证刷新眩晕不会推迟首次可净化时刻，封印和虚弱可按各自期限解除。

## 复验

在仓库根目录用已有默认安装包与 M11 候选内容执行。前两个参数分别支持安装目录或 payload 文件。第三个参数可以指向[局部提取样本](aggro.md)，传 `--adopted` 检查历史 r4，传 `--slots` 检查 r5。两种安装包检查均禁止补入外部数据。

```powershell
node docs/acceptance/evidence/mob-fidelity/check-status.mjs .work/ci222/projects/world-travel/dist/staging/adventure-island projects/world-travel/.work/m11/native-6/m11-payload.json .work/mob-fidelity-round5-fields
node docs/acceptance/evidence/mob-fidelity/check-status.mjs projects/world-travel/dist/mob-candidate-r4/wt projects/world-travel/dist/mob-candidate-r4/m11 --adopted
node docs/acceptance/evidence/mob-fidelity/check-status.mjs projects/world-travel/dist/mob-candidate-r5/wt projects/world-travel/dist/mob-candidate-r5/m11 --slots
node --test projects/boss-battle/test/mob-status-boundaries.test.mjs
```

此前已核对旧内容叠加增量、两份 r4 本地候选和 BB 三项测试。新八槽的测试与版本见[候选复验](slots-v3.md)。蝴蝶精检查覆盖区域目标、施放图标、双槽轮转、快照离场、时长结束和篡改拒绝。到期检查将剩余时间置于最后 20 ms。免疫用例从既定状态起步。未覆盖完整战斗、正式发布和浏览器绘制。
