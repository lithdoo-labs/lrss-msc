# WT 紫刺豚普攻附加中毒

**采用范围**　仅对带 `mobPoison='125/1'` 的 WT 地图启用。默认范围内有 `230010100、230010200、230010300` 三张图。旧包没有标记时沿用原来行为。新包需要已发布的 M10 深层区域技能目录。

## 079 内容与跨版本对照

用仓库固定的 wz-python 读取[原档清单](../../../../source-assets/cms079/manifest.json)中版本 79 的 Mob.wz 和 Skill.wz，按 EMS 区域解析并核对 SHA-256。原档字段如下。

| 原始路径 | 读数 |
|---|---|
| `Mob.wz/4230201.img/attack1/info` | `type=0`、`attackAfter=600`、`desease=125`、`level=1`。保留原拼写 |
| `Skill.wz/MobSkill.img/125/level/1` | `time=60`、`prop=50`、`x=15`、`interval=10`、`mpCon=5`、`lt=(-150,-90)`、`rb=(0,0)` |
| 同等级的 `affected` | `pos=1`、`repeat=1`，5 帧，每帧 70 ms。尺寸依次为 26×37、29×41、37×40、38×42、33×36。原点依次为 (13,28)、(14,28)、(17,30)、(19,30)、(16,28) |

[GMS062 等级读取候选](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_006512c0.c#L99-L112)中有两次乘 1,000 操作。它只能支持存在时间换算的推测，不能确认 079 普攻副作用的时点与概率单位。[OpenMS 普攻](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L1075-L1078)在正伤害之后读取 `disease`。[其疾病模块](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-diseases.js#L23-L48)拒绝重复状态并与归一化随机数比较。079 原档的字段拼写及数值范围不同。同版本行为仍待证，保留 G47、G48 研究状态。

## WT 采用规则

本次调整了[旧版暂缓项](../../../../projects/world-travel/design/roadmap/M10-ORDINARY-MAPS-ANALYSIS.md#L127)，沿用[现有视觉中毒](../../../../projects/world-travel/design/roadmap/M10-DESIGN-AND-DELIVERY.md#L108)和 [ADR-008](../../../decisions/ADR-008-mob-fidelity-scope.md) 的数值边界。

- [内容准备](../../../../projects/world-travel/systems/adventure-map/combat/mob/ordinary-poison.mjs)验证普攻来源和独立的 `m10.deep-combat` 目录摘要，复用已验证的同等级玩家附着特效、时长与概率。5 张图像加入本图预载。紫刺豚不增加主动技能，也不借用主动技能的范围、冷却、MP 或施法动作。
- [受击结算](../../../../projects/world-travel/systems/adventure-map/combat/map-combat-phases.mjs)只对当步胜出的紫刺豚 `attack1` 正伤害尝试一次。普通接触、MISS、保护期间、其他怪物或不同施放序号均不抽取状态随机数。已有主动施放先处理，存活的同类中毒不刷新、不叠加。采用 WT 技能概率流，以 50% 概率附着 60 秒，离图清除。没有额外扣血、数字、冲量、受击保护或周期结算。此规则与物免、魔免的伤害分类独立。

## 定点验证

从仓库根目录运行以下两个命令。安装目录可换为其他含 M10.4 的 WT V3 包。

```powershell
node --test --test-name-pattern="ordinary poison|accepted attack1|blocked, missed|poison, curse" projects/world-travel/systems/adventure-map/test/ordinary-poison.test.mjs projects/world-travel/systems/adventure-map/test/m10-deep.test.mjs
node docs/acceptance/evidence/mob-fidelity/check-poison.mjs .work/ci222/projects/world-travel/dist/staging/adventure-island
```

[三个新增测试](../../../../projects/world-travel/systems/adventure-map/test/ordinary-poison.test.mjs)和既有同类状态共存、到期测试均通过。[三图检查](check-poison.mjs)在 WT V3 第 222 版资料上调用现有打包逻辑，在内存加入标记，另验无标记旧图。固定目标和起手，在真实地图上逐步推进 20 ms，600 ms 出手仅一次，620 ms 不重发。三图均通过图像摘要校验、命中、保护、概率失败、MISS、70 ms 换帧与 350 ms 循环检查。验证范围限于内容、模拟和投影，未做最终安装包或浏览器端到端验证。
