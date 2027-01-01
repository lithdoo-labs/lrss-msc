# WT 自由巡游、追击与脱战恢复

下文记录 `mobPursuit=1` 的证据与旧包行为。新版的 90 ms 控制调度、分轴飞行、追高和固定怪复查见[控制器复核](motion-controllers.md)。其中 062 的固定怪模板分支已定位到普通攻击数。

对应裁定 15、16、18。目标释放、恢复巡游已经接入。**是否强制回到出生点仍待同版证实**。本次查到的清目标路径均未传入出生点或执行归位。有原版证据时仍应补齐归位行为。只将 HP、MP 恢复和已结算的有效施放次数依照 [ADR-008](../../../decisions/ADR-008-mob-fidelity-scope.md) 与 [WT 计次规则](../../../../projects/world-travel/design/architecture/M8.4-REQUIREMENTS-AND-BASELINE.md#L36-L45)分别处理。

## 079 内容

[原档检查](check-flight-source.py)复核固定解析器、Mob.wz 与 Map.wz 的清单摘要。14 种原生自由模板和后继 `7130020` 的本体均有 flySpeed，取值 −50 至 10。仅后继有 firstAttack=1.0。15 个 info 的全部子键中可见 mpRecovery，没有发现回巢坐标、追击次数、脱战半径或倒计时字段。缺字段不能排除服务端或客户端共用规则。

| WT 放置 | 079 Map.wz 实际节点 | 原点与 rx | 按第二层编号分组 | 地形段数 | 其中竖直或反向 |
|---|---|---|---:|---:|---:|
| 221040300 的第 16 号 | Map/Map2/221040300.img/life/22，4230117 | (−2717,306)，−2897…−2143 | 9 | 176 | 51 |
| 230030100 的第 13 号 | Map/Map2/230030100.img/life/17，2230107 | (−1925,817)，−2278…85 | 12 | 144 | 22 |

两张 WT 碰撞计划实际包含相同数量的组和段。按 [OpenMS 源数据读取][group] 对照 `foothold/层/组/编号`。WT 对应字段为 layer、platform、id。自由选点使用全部有效地形段，包括斜坡、竖直和反向段。地面移动另用可行走路线。

## 062 与 OpenMS 交叉复核

| 环节 | 062 | OpenMS | WT 采用 |
|---|---|---|---|
| 取得与续期 | [主动索敌末端][active]调用[控制器转发][forward]，最终进入[设目标][lease]。受击反应也有[相同调用][damage]。已有目标可重置期限，新目标清目标点记忆 | [飞行锁定与续期][lock]区分新目标和新增受击。另有 [Cosmic 受击记录衰减][coordinator] | 主动索敌仍查本体和攻击几何或加权距离。正伤害和已采用的牵引可更新目标期限，同一目标续期不重置剩余选点次数。MISS 不主动续期 |
| 期限 | [共同调度][tick]可追到 0、1、2、3 型分派后的时钟。目标存在且附加标记为零时，初值 180000…239999，低于 0 时清理。主动索敌的标记为 0 | [飞行时钟][clock]按毫秒解释，包含动作暂停的飞行步 | 采用单人普通目标路径。20 ms 步对应首个严格超过原始时间的截止步，180020…240000 ms。原始余数为零时仍须多走一步。WT 暂停和非活动地图不走模拟时钟。地面与固定采用共同调度证据，未将 Cosmic 的 5 秒检查和 120 秒受击衰减叠加到原生期限 |
| 巡游 | [3 型无目标分支][roam]按组跨度生成次数，取段、距离与模 60 高度 | [分组取点][waypoint]提供切线投影与 −50 高度基准 | 先选组，访问预算为 `floor((跨度+40+随机0…199)/8)`。每次选段后沿段取整数距离，叠加 −50…9 高度。组预算用尽才重选组。点位按活动区限制，不按 rx 裁窄自由区域 |
| 追击 | [3 型有目标分支][chase]检查两个矩形，选点后减一，耗尽清目标并在同次进入无目标分支 | [追击点、移动目标与释放][goal]还原半开矩形、目标偏移、重选和阻止立即重锁 | 每次开始追击产生 60…119 次选点机会，按玩家脚点取 X −120…119、Y −40…39。按整数坐标判断到达框 [−11,11) 和目标容许偏离框 [−150,150)。最后一次抽点后立即释放，改选巡游点，不追完最后一个随机点 |
| 固定怪 | [0 型][fixed]有位置矩形和另一条攻击几何路径。矩形以当前点为中心，水平 ±1000、垂直 ±600。几何路径所依赖的模板标记未证 | [地面控制][ground]不提供相同固定怪分支 | 按普通固定分支的半开矩形判断目标脱离，按 WT 模拟步复核。各模板特殊标记及 062 固定判断间隔仍需同版对照 |
| 地面与受阻 | [1 型][walk]和 [2 型][jump]清目标后按无目标方向分支运行，未见将目标换为出生点 | [地面控制][ground]沿合法路线恢复巡逻，追击目标夹到路线范围。其受击衰减是离线采用值 | 保留合法落脚与运动积分。移除对所有类型统一的 600 px 圆形截断。地面及固定怪遵守 [M85-R03][blocked] 的不可达出口，沿用 WT 连续 2 秒确实无法靠近且无可用攻击、技能或接触的条件。2 秒是产品采用值。自由怪已有目标点、次数和超时出口，不套用地面受阻时间 |

[运动实现][motion]沿用 WT 当前空气和水中两套积分。本次只处理巡游与追击选点，未将完整浮力、冲量或服务端随机种子视为已还原。取样采用 [062 随机更新][random]和 [OpenMS 七路隔离][streams]。由 WT 放置种子确定起始值，独立于技能、出伤、入伤随机数。

## 清目标之后

[决策入口][decision]取消未提交的普通攻击、弹体和技能占用，保留已结算的命中次数、受击与击退的后续过程。自由怪在追击耗尽时同拍生成巡游点。地面怪在合法路线上继续移动，固定怪不移动。新正伤害可立即再触发。为防主动怪在相邻两步反复脱战和锁定，已释放的同一玩家需离开感知区再进入，地面及固定怪也允许实际攻击几何重新可达时锁定。后一点为 WT 对单人主动索敌的适配，尚无 079 同版时序证据。

进一步追查 [状态附加时的清理][status-on]、[撤销时的清理][status-off]和[目标对象更换][change]，均可见清除或切换目标，没有建立“脱战后必经出生位置”的证据。[OpenMS 重生路径][respawn]使用出生位置，触发前提包含退场与重生。不能将此路径直接用于存活怪物。后续需要同版连续记录，在远离出生点的同平台、跨台受阻与空中三种条件下，对比多次释放后的首个方向、终点、停留、瞬移、攻击恢复和重新锁定。

## 存档与定点验证

[内容入口][content]对有怪的 v5 地图附加 `mobPursuit=1`，计入派生兼容摘要及深度计划。旧字段缺省时沿旧安装规则。[快照][snapshot]检查分组、访问次数、独立随机状态、目标归属和释放记忆。异会话清目标，失败回滚不消费随机状态。

- [35 图定点检查](check-flight.mjs)在 r5 的 M11 组合候选上单独叠加新控制器，覆盖 496 个陆空、157 个水中放置。逐图验证首步及恢复后续步。另取上表两图验证旧快照互拒、异常字段拒绝、冷冻帧不被改写、不同会话、正伤害重锁和连续重选耗尽。两例首次期限分别为 201580 与 227180 ms，强制目标偏离后还需重选 67 与 93 次。均通过。
- [主动索敌定点检查](check-aggro.mjs)覆盖七图及水中六只后继。核对地面同路线恢复、目标距离超过 600 仍追、固定怪 2 秒受阻退出和攻击重新可达、自由怪超时后巡游、离开再进入。均通过。
- [三项新测试][test]与原有 10 项相关兼容测试通过。未验证完整重建包、设备帧率或同版客户端实战。

在仓库根目录复核时使用已存在的候选目录与原档提取缓存。

```powershell
python -B -X utf8 docs/acceptance/evidence/mob-fidelity/check-flight-source.py
node docs/acceptance/evidence/mob-fidelity/check-flight.mjs projects/world-travel/dist/mob-candidate-r5/m11
node docs/acceptance/evidence/mob-fidelity/check-aggro.mjs .work/ci222/projects/world-travel/dist/staging/adventure-island .work/mob-fidelity-round5-fields
node --test --test-name-pattern="^flight samples terrain|^flight target offsets|^pursuit differentiates" projects/world-travel/systems/adventure-map/test/mob-flight.test.mjs
```

[group]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/physics-data.js#L86-L109
[active]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ce8c6.c#L95-L116
[forward]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cc3d9.c#L7-L17
[lease]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f73d8.c#L12-L23
[damage]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cc564.c#L185-L204
[tick]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f7f02.c#L22-L53
[fixed]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8025.c#L21-L86
[walk]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f81c8.c#L17-L29
[jump]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f835e.c#L107-L127
[chase]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8875.c#L55-L130
[roam]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8875.c#L130-L199
[status-on]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cd0ad.c#L42-L45
[status-off]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cd1b5.c#L25-L32
[change]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d6574.c#L34-L51
[random]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_004133f0.c#L17-L35
[streams]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L38-L75
[lock]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L155-L187
[clock]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L273-L281
[waypoint]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L222-L246
[goal]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L188-L273
[ground]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L459-L479
[coordinator]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L489-L543
[respawn]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L634-L681
[blocked]: ../../../../projects/world-travel/design/architecture/M8.5-REQUIREMENTS-AND-BASELINE.md#L77-L79
[content]: ../../../../projects/world-travel/scripts/test-hub/mob-additions.mjs
[motion]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-flight.mjs
[decision]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs
[snapshot]: ../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs
[test]: ../../../../projects/world-travel/systems/adventure-map/test/mob-flight.test.mjs
