# 受击、普攻瞄准与怪物毒雾

> 当前转身取点见 [r8 的 24](implementation-r8.md#普攻与跳避)，雾片层次与朝向见 [r8 的 38](r8-visual.md)。下文保留此前证据。

> 毒雾层次和翻转见 [R8 复核](r8-visual.md)。本文保留先前的几何取证与验证结果。

覆盖[余项复核](residual-audit.md)中的 21、23、24、38，涉及 P4、P5、P14、P16 和 P17。WT 用新内容的 `mobPursuit=2` 切换，旧地图保留原规则。BB 的祭台双臂仍支持既有的 absolute 对照模式。伤害、击退门槛、击杀计次和雾区伤害沿用[已确认的产品范围](../../../decisions/ADR-008-mob-fidelity-scope.md)。

## 证据与落实

| 条目 | CMS079 原档 | GMS062 客户端 | OpenMS 对照 | 运行时行为 |
| --- | --- | --- | --- | --- |
| 21 重复受击 | `9400505` 与 `8150000` 的 hit1 都是单帧 600 ms，pushed 分别为 1、5000。Skill.wz 的 5121007 使用 fist、6 次攻击 | [已有截止时跳过，0x4e23ef 例外][gate]，另有[设置截止][deadline]和[到期清除][end] | [反应倒计时仍在就返回，攻击动作保留][ohit]。没有这项光速拳特例的直接证明 | [WT][wtstate] 与 [BB][bb] 普通重复受击保留动作相位，光速拳 5121007 可重启。WT 保留首次方向，BB 延迟各段经过同一检查。强控、冲量、有效命中、死亡独立处理 |
| 23 半径起手 | WT 35 条、BB 5 条。8800009 与 8800010 的 attack2 分别为 sp(-214,-39)、r=1000 和 sp(214,-39)、r=-1000。负 r 只见后一条 | [两向源点与带符号范围][admit]、[每段 20 px、高度随距离增加][strip]、[起手按目标框测距并排入延时记录][lock] | [只完整支持部分攻击][olimit]。[矩形在出手时再次相交][orect]无法证明 1 型也应复判 | 两端共用[有向分段][aim]，边界相切不算相交。横向取目标朝向一侧内缩 10 px，窄框取中点，纵向夹到框内，距离不得超过绝对半径加 10 px。锁定后走出攻击带仍按原时点处理，死亡、断开目标和不可用受击框仍由现有门控处理 |
| 24 投射物 | WT 19 条、BB 1 条。6230600 的 sp(-78,-19)、r=270、attackAfter=1210，8150000 的 sp(-52,-113)、r=300、attackAfter=400 | [先按框取瞄点][point]，再保存[起点、终点与时间][ball]。逆向时改为水平朝前，陡斜率有[整数除法和浮点修正][slope] | [未覆盖完整的 1、2 型弹道][olimit]，不能据此引入持续追踪 | [WT][wt] 和 [BB][bb] 起手即锁定发射点及方向。出手时使用当前受击框查出生相交，没有可用框仍发射。之后按相对运动查碰撞，末步只走剩余距离。跨背、玩家转向、发射前的怪物位移都不改瞄准。WT 新地图按有向分段起手，甲板的例外见下文 |
| 38 毒雾 | MobSkill.img/131 的 1、7 级为 (-50,-160) 至 (300,40)，3、5 级为 (-135,-80) 至 (135,40)。每级均有 11 组双帧，各组首帧高度在 45–98 px 之间 | [131 入口][field]与[列、纵向循环][fog]显示横向步长 35–54 px、两侧收窄、按画布量乘常量再推进纵坐标 | [未完整实现持久区域][olimit]，没有密度或变体顺序证据 | 两端复用[按列采样][layout]。WT 从独立 tileCursor 取一粒种子并随私有草稿回滚。[BB][spells] 用施法序号、时间、槽与当前种子派生，复用[重复轨道副本][tails]。只更新视觉层，区域、寿命、重复进入与结算次数不改。玩家毒雾仍用原有布局 |

## 两个数值的复算与证据限度

- **弹道斜率。** 参考[主教研究的字节反推](../../../architecture/bishop-research.md#23-三个常量如何复算)，[008ECB60][sdata] 的候选小端字节为 `33 33 33 33 33 33 E3 3F`，即 0.6。005CE2EF 先做有符号整数除法，再[取绝对值][abs]与 0.6 比较。因而纵横差 18/20 保持 0.9，20/20 才触发修正，按纵向正负取 ±0.6 倍前向距离重算纵坐标。MSC 保留连续脚点，未承诺和 062 整数坐标、x87 舍入逐像素相同。
- **雾片纵距。** [008E89C8 附近][fdata]的位移末字节为 9A，接五个 99。008E89CE 的跳转目标为 008E8A12。按五字节近跳，后两字节为 E9 3F，得到 0.8。按两字节短跳则为 EB 42，得到约 2.43×10¹⁴，会让全部已核雾区的每列至多一片。采用 0.8 和各变体首帧高度。另一常量 008E89D0 缺完整数据，用 0.5 作为边缘收窄系数，参考[抛物线中间采样][mid]与项目原有[对照参数][fixture]。二者仍是跨版推定，未取得同版进程数据。层叠、翻转、随机序列和采样后的画布量是否恰为首帧高度仍待证。

**甲板轮换的兼容边界。** 将 062 的方向带直接加到 BB 甲板 2 型起手，既有双蝙蝠魔场景八次尝试均未通过，战斗中只剩 attack2。其发射点高于脚点 113 px，当前追击目标在玩家脚边。为保留[甲板入侵的魔法弹与范围魔法](../../../../projects/boss-battle/README.md#1-号门的蝙蝠魔入侵)，甲板沿用原有脚点到玩家框的起手范围，出手前锁向、跨背修正和飞行碰撞与 WT 共用相同原则。未把此规则推广到 WT，也没有把甲板的起手判定列为原版已证。

## 定点复核

从仓库根目录运行，使用固定 079 档、062 检出、WT 新版 M11 安装内容与 BB 独立候选内容。Node 读取工作区运行时代码，两份内容均不被改写。[原档检查](check-aim-source.py)与[实包定点复核](check-combat-aim.mjs)分别执行。

```powershell
$e = 'docs/acceptance/evidence/mob-fidelity'
python -B -X utf8 "$e/check-aim-source.py"
node "$e/check-combat-aim.mjs" projects/world-travel/dist/mob-candidate-r7/m11 projects/boss-battle/.work/lifecycle-candidate/final-bundle.json
```

- 原档按[模板表](template-census.csv)中的模板和画面来源核到 60 条攻击及 4 个毒雾等级。定点程序从安装内容独立计数，逐条比较左右、背面、上下边界、端点相切，2 型另测逆向与斜率。甲板的方向带仅作同输入对照，实际起手另跑场景用例。
- WT 五图均在原始内容和加载后的计划上核对控制器版本。9400505、6230600 分别实测走出后命中、跨背与空框发射。反向篡改锁定向量被拒绝。普通重复受击第 20 ms 仍在第 20 ms，光速拳回到 0，终结命中进入 die1。7130103、8220001、8141300 在固定种子下分别产生 12、20、12 片，重放坐标与变体一致，仅推进一次技能概率与一次独立视觉游标。
- BB 8150000 测起手后跨背、末段射程外 1 px 不碰撞、重复直接与延迟受击和光速拳。祭台 131/1 固定种子产生 26 片，重复轨道保留各自位置，到期清理，技能概率流只推进一次。
- 定向 Node 用例另通过 WT 11 条旧规则兼容检查与 BB 4 条甲板、双臂、怪物雾区及玩家毒雾检查。未执行全量回归、E2E、设备画面或同版实战验收。

[gate]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L1912-L1936
[deadline]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00173.c#L572-L594
[end]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L494-L512
[admit]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L352-L389
[strip]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cbe9b.c#L20-L57
[lock]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L126-L188
[point]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L218-L261
[ball]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L202-L270
[slope]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00173.c#L3018-L3048
[abs]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0087acc3.c
[sdata]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0023b.c#L242-L245
[field]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00423ef1.c#L206-L290
[fog]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00109.c#L1007-L1202
[fdata]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0023a.c#L1277-L1284
[mid]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0042e233.c#L47-L65
[ohit]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L750-L776
[orect]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L913-L960
[olimit]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L120
[aim]: ../../../../src/simulation/contact/mob-aim.mjs
[layout]: ../../../../src/presentation/projection/mist-layout.mjs
[wtstate]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs
[wt]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs
[bb]: ../../../../projects/boss-battle/systems/boss-map/boss/combat.mjs
[spells]: ../../../../projects/boss-battle/systems/boss-map/boss/spells.mjs
[tails]: ../../../../projects/boss-battle/systems/boss-map/boss/effect-tails.mjs
[fixture]: ../../../../projects/boss-battle/test/initialization.test.mjs#L676
