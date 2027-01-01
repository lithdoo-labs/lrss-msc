# P4、P12　攻击者起跳、玩家跳避与震动

> r8 补充了[梯绳、游泳及落地](implementation-r8.md)和[震幅、衰减及复位](r8-visual.md)。本页保留早期取证记录。

**结论**　CMS079 的 `jumpAttack` 与攻击者的 `jump` 动作、`tremble` 震动标记可独立出现。GMS062 在 0 型攻击命中路径上存在额外的目标状态检查。WT 新地图据此采用有限的跳避规则。G46、G47 仍缺 CMS079 同版的字段读取与命中证据。BB 已在扎昆第 7、8 臂分别判断跳避和震屏。两项均不改变施放者位移。

## CMS079 原档

[原档检查](check-jump-source.py)核对解析器与 `Mob.wz` 摘要，按七位模板 ID 读取 `attackN/info` 并解析 `info/link`。下列统计依次按模板和画面来源去重，不代表已在产品中开放的怪物数量。

| 口径 | 普攻 | jumpAttack=1 | 其中 0 型 | 其中 1 型 |
|---|---:|---:|---:|---:|
| 1,614 个模板 × 动作 | 1,258 | 154 | 148 | 6 |
| 画面来源 × 动作 | 920 | 105 | 102 | 3 |

- 154 条标记攻击中，131 条没有对应的 `jump` 动作。148 条 0 型中，94 条攻击框底边为 0，54 条不为 0。攻击框底边数值不能替代标记。另有 1 条显式的 `jumpAttack=0`，为 `9400704/attack1`。
- 5 条同时带跳攻及震动标记，149 条只带跳攻标记，13 条只带震动标记。`9400705` 两招均带 `tremble=1`，只有第一招带跳攻标记。`8200012` 的第二和第三招同为 0 型、延迟 1530 ms，仅第三招带标记。`7220000/attack1` 属 1 型且带标记，留作跨类型反例。
- WT [505 图模板清单](products-v2.json)中有 9 种带标记的模板，另有 2 种直接后继 `6300001、6300002` 采用 `6300000` 的动作。11 条均为 0 型 `attack1`。原档检查逐条比对[采用清单](../../../../projects/world-travel/systems/adventure-map/combat/mob/ground-attack.mjs)的模板、画面来源、出手延迟和矩形四边。

## GMS062 的候选调用链

使用项目固定的 `e7e4ca75`。下列文件为反编译草稿，按可见的分支和相同的记录布局交叉定位。寄存器和参数恢复不完整，不能直接把偏移移植到 CMS079。

1. [定义查找](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_004e67c9.c#L15-L31)在槽位缺少记录时调用 [005db4cd 属性读取](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005db4cd.c#L224-L235)。其中索引 `0x66b` 的值归一为布尔写入 `+0x24`。另有独立的 [`+0x70` 布尔](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005db4cd.c#L350-L361)。
2. [005cb531 起手候选](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L121-L179)取定义，在类型 0 下以 `+0x28` 的矩形对照两种朝向。[005cdf7c 延时记录](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L279-L309)在同一类型分支用当前时间加 `+0x8c`，写入类型、平移及镜像矩形、方向和动作索引。
3. [005c775e 到期检查](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c775e.c#L862-L958)先判到期，再处理独立的 `+0x70` 分支。类型 0 的矩形相交后，896–904 和 921–927 行分别检查定义 `+0x24` 为零或目标对象 `+0x110` 非空。后面的另一组接收者和 3、4 型分支并没有同样的检查，不能推广到所有对象和攻击类型。
4. [00486ada 取对象](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00486ada.c#L7-L17)读 `+0xd74`。对应的运动记录中，[007f15a4](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f15a4.c#L57-L95)按有符号 ID 分开处理两种支撑，正 ID 的查询结果更新 `+0x110`，无结果清零。[007f41cd](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f41cd.c#L23-L48)用该记录的起点和方向分量约束移动坐标。这支持“脚下支撑面”的解释。

最强候选解释是特定 0 型攻击在出手时检查接收者是否有脚下支撑。缺少 `0x66b` 到 `jumpAttack` 的可靠名字映射，也没有证明 `+0x70` 一定是震动。需用同版记录复核标记攻击、无标记同类攻击与仅震动攻击，分别控制目标站立、刚离地、下落、落地及脱离矩形。不能把画面起伏当成脚点位移。

### 28 震屏时序

[到期分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00171.c#L5224-L5235)检查 +0x70，在命中检查前传入 0、0、0、1 和浮点数。[调用](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0042dc18.c#L16-L34)及[对应指令](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010b.c#L2554-L2578)支持选中 2000 减 500 的计时分支。[镜头更新](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00428eb4.c#L28-L103)包含双轴偏移、衰减与终止。该路径提供 1500 ms 上限候选，固定资料没有还原两个浮点数的实际值，不能从中推出 079 的振幅和衰减。

[BB 实现](../../../../projects/boss-battle/systems/boss-map/boss/altar-quake.mjs)只在指定两臂的 0 型 attack1 消费两个独立标记。采用 6 px 初始半径，每 20 ms 乘 0.96，1500 ms 截止。镜头按模拟时刻算偏移，同一时刻重绘不走战斗随机源。角色、地形、选敌和碰撞坐标不变。另一次出手从该次释放重新计时。

## OpenMS 对照

固定版 [offline-field.js](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L894-L987)会先检查可攻击状态，起手和出手均检验目标与矩形。达到 `attackAfter` 时先登记已出手，再尝试命中。在这条路径上没有对应的接地检查。[死亡处理](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L684-L725)明确清除未出手攻击。[强制位移](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L410-L427)也有取消逻辑。WT 的普通击退保持既有规则，不能把强制技能位移与所有非致死受击等同。

## WT 采用及验证

[构建](../../../../projects/world-travel/scripts/test-hub/mob-additions.mjs)在新地图附加 `mobGroundAttacks`，排序后连同后继一起纳入地图摘要。[准备地图](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs)先核验原始地图、区域目录与后继，再核对名单和动作定义。没有新字段的旧包沿用原几何判断。新旧地图的快照身份独立。

[攻击结算](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs)在出手当步读取玩家移动结果。已采用的 0 型 `attack1` 在几何相交后仅对明确离地者免去本次受击候选。要求陆地运动、脚点匹配、无绳梯接触、`grounded=false`、`contact=null` 且模式为跳跃或下落。站地按原几何处理。游泳、梯绳、缺失或矛盾输入均保留旧判断。跳避消耗本次出手，落地不补发，不消耗受击结果随机数。独立的身体接触仍可生效。

| 定点检查 | 结果 |
|---|---|
| 默认 V3 六图及 M11 第六批中间数据两图 | 11 种模板逐一核对站立、上升、下落、未提供支撑信息。含 2 种后继实际生成后出手。错误模板替换被拒绝 |
| 野狼 `211010000` | 用实际地形和[角色运动模块](../../../../src/simulation/movement/movement-sim.mjs)得到站立、刚起跳、落地前一步、落地当步，取第 0、1、27、28 步分别作为 900 ms 出手时的目标。保持攻击框相交，旧图四次均生成候选，新图仅第 0 和 28 步生成候选。另在受击结算入口验证离地不抽 MISS |
| WT 0–3 型攻击中断 | 野狼、`200010111/5120001`、`200010000/3230200`、`220070301/8143000` 分别在 900、800、860、520 ms 出手。每种按前 20 ms、同一步、后 20 ms 施加致死、眩晕或非致死击退，共 36 组。前两种反应在出手前或当步取消，之后不追溯。非致死击退在仍相交时保留一次候选。2 型检查弹道出生点，3 型固定一列有效落点，没有覆盖所有在途轨迹及抽列组合 |
| BB 扎昆 `8800009、8800010` | [双臂临界测试](../../../../projects/boss-battle/test/altar-ground-attack.test.mjs)按 1660、800 ms 复核。匹配陆地跳跃或下落时跳避，着地当步可命中，脚点不符等情形仍查矩形。跳避和离开矩形均触发震屏。没有出手则不触发 |

## 复现

在仓库根目录运行。第三个参数为包含 M10、M11 选定动作和后继的本地来源目录。仅使用工作区代码与指定内容，未运行完整安装包或设备测试。

```powershell
python -B -X utf8 docs/acceptance/evidence/mob-fidelity/check-jump-source.py
node --test projects/world-travel/systems/adventure-map/test/ground-attack.test.mjs projects/boss-battle/test/altar-ground-attack.test.mjs
node docs/acceptance/evidence/mob-fidelity/check-jump-attack.mjs .work/ci222/projects/world-travel/dist/staging/adventure-island projects/world-travel/.work/m11/native-6/m11-payload.json .work/mob-fidelity-round5-fields
```
