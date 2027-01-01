# P5、P14　WT 双免疫的物理、魔法与状态验收

**36 的 WT 魔法样本缺口已补齐。** [r8](r8-status.md) 的物理探针只加载 m86.player-attack。沿 [WT 正式角色加载路径](../../../../projects/world-travel/systems/adventure-map/subsystem.mjs#L385-L416)，将技能表现、变身和装备预设交给 loadTravelLoadouts，再用 withFormAttacks 建立共享攻击目录。r9 的 m11 安装包已有冰雷 2211002，无需添加合成魔法或更改战斗规则。

## 079、062 与 OpenMS 的对应关系

[079 原档检查](probe-r10-status.py)读取 30 级技能和两个怪物本体。以下数值用于辨认来源和状态资格。

| 来源 | Skill.wz | 计划节点与实际命中 |
|---|---|---|
| 拳手 5121005 | damage=600，无 mad，time=1，范围 (−300,−100) 到 (−50,15) | 270 ms，280 ms |
| 冰雷 2211002 | elemAttr=i，mad=90，time=2，范围 (−200,−150) 到 (200,150) | 350 ms，360 ms |

- 062 [选择路径][rect] 的 0x21bcba 即 2211002，进入 007abb05 矩形分支。[状态显示][tint] 通过同一编号到 005cf6fd 的颜色值。5121005 的 0x4e23ed 在[角色动作分支][punch]另有处理。三处均不足以证明原服在 140/141 下是否取消命中、状态或已接收动作。
- 直接运行 [OpenMS 对照](check-r10-openms.mjs)。取上述两组技能属性，为通过[免疫检查][damage]的请求设固定 1 点以隔离公式。将结果送入 [resolveStatus][resolve]，保留真实状态资格逻辑，固定随机词为零。两模板各与两类免疫、两种来源交叉，共 8 组。物免挡 5121005，魔免挡 2211002，均不抽状态随机数。放行拳手时眩晕 1000 ms。放行冰雷时，8140600 冻结 4000 ms，8140555 因 I2 不抽状态随机数。参照中的 8140555 魔免是人为输入，079 本体只有物免。不能把这 8 组当作 079 实战记录。
- [OpenMS 状态时长][status] 对非召唤冻结乘二。WT 按[既定冻结规则](../../../../docs/architecture/mage-skills-plan.md#L163)取 2000 ms。[WT M8.6](../../../../projects/world-travel/design/architecture/M8.6-CONTENT-AND-PRODUCT-DECISIONS.md#L5) 规定免疫维护时钟、互斥和图标，保留现有有效施放计数。[BB 来源分类](../../../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs) 在本探针里只作独立核对，没有移植到 WT。

## WT 24 个结算样本

[安装包探针](check-r10-immunity.mjs) 用 230040000 的真实技能轮换建立盾，从每个相应时刻的快照以新场景代次独立恢复。每种盾和攻击组合检查四个位置。第一组在开盾后立即起手。其余三组将**命中**分别放在到期前 20 ms、到期当步、到期后 20 ms。时间从怪物首次起手算起。

| 模板与属性 | 盾和生效区间，ms | 样本 | 结算与附着 |
|---|---|---:|---|
| 8140600，F2H3 | 140/3，1100 至 11100 | 8 | 拳手和冰雷均计一次，冰雷冻结 2000 ms |
| 8140600，F2H3 | 141/3，33200 至 43200 | 8 | 同上，魔免图标仍取序号 3 |
| 8140555，F2I2L2S2 | 140/4，20 至 8020 | 8 | 两种均计一次，冰雷因冰抗未冻结 |

逐步检查盾的剩余时间。命中时核对来源、正伤、状态和图标。截止前一拍仍有图标，截止当步已撤，随后没有恢复。每个样本继续结算到玩家起手后 1200 ms，检查只有一次有效施放，重新验证地图状态。探针固定怪物目标和玩家相对位置，从已接受的攻击进入 WT 结算，未测试控制器、施法前的脚下支撑、图形渲染或同拍起手早于开盾的情况。

## 范围及复跑

[29–35 的状态与时机](r9-status.md)和 [48–49 的条件对白与缺音](r9-dialogue.md) 尚无能改写裁定的新依据。本轮未放宽对白条件或补借声音。三项定向检查均通过。未执行全量、完整回归或 E2E。

```powershell
$e = 'docs/acceptance/evidence/mob-fidelity'
python -B -X utf8 "$e/probe-r10-status.py"
node "$e/check-r10-openms.mjs"
node "$e/check-r10-immunity.mjs" projects/world-travel/dist/mob-candidate-r9/m11
```

[rect]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007ab174.c#L270-L286
[tint]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cef6f.c#L403-L440
[punch]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007a71f1.c#L771-L781
[damage]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L78-L92
[resolve]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L793-L821
[status]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-skill-status.js#L138-L176
