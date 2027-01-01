# P3、P4、P11、P12　索敌和普攻起手的方向

承接 [r9 的命中时钟与落点](r9-attacks.md)。本轮修正 WT 新版地图的候选方向。玩家在怪物背后，但主框仍与当前攻击范围相交时，怪物会保持朝向。两招的范围不同，结论也可以不同。

## 三份资料分别能说明什么

- CMS079 的 Mob.wz 提供范围、发射点、半径和列数。下表直接读取各模板的 attackN/info/range。正反向交集给了可区分两种算法的样本，资料本身没有指示查找先后。
- GMS062 的 [005cb531][start] 在遍历前读取 [005c5474][heading]，保存当前方向。[0 型][zero]先检查该侧的矩形，失败时才检查允许的反侧。方向和招式按同一候选下标写入。[1、2 型][strip]镜像发射点并向相应侧调用 005cbe9b。[3 型][grid]按当前方向形成范围、抽列并查找支撑，候选中写回当前方向，未见反侧重试。保留 MSC 的正宽度镜像，不能据此认定右向区间的每处端点与 079 一致。
- [OpenMS 离线场景][om]用当前翻转状态摆放身体和攻击框，按游标选招。[支持范围][scope]没有给出后三型的完整实现。当前朝向有独立佐证，反侧重试和多列单向判断采用 062 跨版解释。
- [062 选招][pick]从候选中取余，WT [M8.5 选招规则][decision]规定接受后递进游标。保留游标和 noFlip 的逻辑选向，未增加随机消耗。BB 受各场规则约束，本次没有替换 BB 选招。

## 17、22–25　已落地

[资格判断][state]和[真正起手][runtime]都按每一招各自检查。主动索敌仍有独立的近身入口。朝向影响能否直接起手，不扩大追击半径。技能仍独立选择目标方向。旧地图保留原有几何和方向规则。

| 模板 | 079 读数 | M11 安装地图的判别样本 |
|---|---|---|
| 5130104 | 0 型 (−161,−58) 至 (50,0) | 面右时玩家在左 20、100、170 px，分别保持、转左、拒绝 |
| 8160000 | 两个 0 型的右界 142 和 119，左界 −321 和 −296 | 同样在左 134 px，游标分别指向两招时一个保持、一个转左 |
| 5150001 | 1 型 sp=(0,−40)，r=60 | 左 2 px 跨过发射点仍向右，左 60 px 转左 |
| 6230600 | 2 型 sp=(−78,−19)，r=270 | 左 2 px 两侧均离开发射段，左 140 px 转左，弹道仍使用起手锁定点 |
| 8143000 | 3 型宽 77，start=−5，9 列 | 左 40 px 保持面右并按右向取地，左 350 px 不转身重抽 |
| 8140555 | noFlip=1，0 型左右各 280 | 固定左图，目标在右时逻辑向右 |

[定点脚本](check-r10-facing.mjs)在 6 张地图用真实计划和 10×10 玩家主框跑 16 个起手用例，逐项检查动作、朝向或拒绝，并校验运行时。另按模板去重遍历 207 个 WT 模板，对可转身的 84 招各取 18 个横距、10 个高度及左右镜像，核对共 30,240 次方向结果。下表按至少命中过一次该情况的**招式数**统计，各列可以重叠。采样结果不代表线上发生率。

| 类型 | 招式 | 两侧都可达 | 仅反侧可达 | 采取转身 |
|---|---:|---:|---:|---:|
| 0 | 28 | 28 | 20 | 20 |
| 1 | 35 | 2 | 35 | 35 |
| 2 | 19 | 0 | 19 | 19 |
| 3 | 2 | 2 | 2 | 0 |

## 20、21、26、27　保持的边界

[005d5a8e][contact]把附框和主框分开处理，主框按左右 25、上 30、下 10 内缩并限制到中心附近。接触专用调整未挪到普攻。[连续受击][hit]保留 hit1 相位与 5121007 例外，未将每个命中节点改成一次新攻击。重验 [WT 11 种跳避和 0–3 型中断](check-jump-attack.mjs)、[两图地面冷却](check-r8-ground.mjs)及 [WT 与 BB 的起手和出手](check-combat-aim.mjs)。BB 双臂跳避后仍有[震屏](r10-visual.md)。079 的同拍顺序、其他受控状态、特殊姿态和水中例外仍缺独立证据。

[start]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L36-L49
[heading]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c5474.c
[zero]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L143-L202
[strip]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L348-L388
[grid]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L262-L345
[pick]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L396-L416
[contact]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d5a8e.c
[hit]: combat-aim.md
[om]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L913-L960
[scope]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L71-L75
[decision]: ../../../../projects/world-travel/design/architecture/M8.5-CONTENT-AND-PRODUCT-DECISIONS.md#L81-L83
[state]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs
[runtime]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs
