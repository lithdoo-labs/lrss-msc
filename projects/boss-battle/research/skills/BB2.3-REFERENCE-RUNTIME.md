# BB2 正式角色施放与攻击事件

四技能 30 级。按产品要求，HP、MP 相关条件和扣费全部关闭，包含龙咆哮的生命比例条件。`skillSet` 保留 WZ 参数用于核对，运行时没有虚构的生命、蓝量或等级成长。技能等级见 [project.json](../../content/project.json)，按键见 [skills.json](../../../shared/avatar-presets/dragon-knight/skills.json)。

## 参考范围

动作、装备、分轨效果、范围及倍率来自 [CMS079-WZ](../../../shared/avatar-presets/dragon-knight/evidence.json)。下列行为采用固定 [OpenMS 07994de](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8/client/src) 中可核对的逻辑。原始 079 行为仍保留[研究总表](BB2.0-SKILL-RESEARCH.md)的证据等级。下文的时刻供回归测试使用。

- `input/key-bindings.js` 的 activateCode 和 releaseCode 区分按下和松开。BB2 原先只消费一次非重复 down。BB4 按产品要求支持四个技能长按连发。当前地图的新按下启动连发，继续按住时按模拟步检查动作占用、异常状态和技能准入，松开或换场结束。视口调整不消费按键，W 解除仍需新按下。该策略不依赖系统键盘重复事件，CMS079 的精确重复间隔仍待验证。
- `combat/offline-field.js` 的 skillCastError、blocksMovement 和 `physics/simulation.js` 的 scheduleJump 给出动作占用、攀爬和主动输入边界。施放阶段调用共享 movementIntentDuringSkillBody，重力和地形模拟继续。`skills/skill-world-controller.js` 的 attackAdmission 要求突进在地面，`skills/skill-system.js` 中的移动技能限制位为 2，五图中飞船甲板命中。BB3 的[甲板例外](../bosses/BB3-INVASION.md)只为突进放开该限制。未将 062 含义未明的字段用于禁止其他三个技能在空中施放。
- `skills/skill-action-rules.js` 优先取等级动作，再取首个源动作，无双枪由此使用 swingP1。保留 swingP2 资源，不分配猜测的随机概率。
- `client/tools/avatar-data.js` 的 appendBodyPoses 将负延迟标为 preAction。`combat/weapon-usage.js` 的 weaponActionDuration 和 weaponActionRelease 提供速度及释放点参考。装备速度 7，每帧按绝对时长乘 17/16 截断；重定向动作按原始负帧时间比例计算释放点，直接动作按末帧之前的原始时间比例计算。技能事件带精确时刻，宿主在跨越该时刻的 20ms 步内提交。突进重定向没有负帧，因此首次推进即可判定。
- `skills/skill-resources.js` 中 Use 跟随施放者。BB2 叠放 WZ 中的 effect 与 effectN，每轨保留延迟占位，残影按武器类型、动作和帧号寻址。`z=-1` 轨位于人物后，其他 Use 轨按前景绘制。a0、a1 驱动透明度。独立资源包保留音频及缩放字段。正式客户端在成功施放时播放一次 [Use 音效](../../README.md#音频)，尚未插值 z0、z1。原版多轨叠放与精确时序待复核。

| 技能 | 身体结束 ms | 释放 ms | 最晚施放特效结束 ms | 每目标请求段数 |
|---|---:|---:|---:|---:|
| 无双枪 | 848 | 477 | 677 | 1 |
| 枪连击 | 1113 | 636 | 1130 | 3 |
| 龙咆哮 | 1593 | 1062 | 1440 | 1 |
| 突进 | 637 | 0 | 820 | 1 |

每次施放只产生一个带段数的攻击请求。命中数字、怪物状态和玩家位移均不能由按键事件或特效结束直接触发。BB2 阶段五张地图没有正式怪物，NPC、传送门和机关均不作为攻击目标。

## BB2.5 独立目标测试

`skills/skill-attack.js` 的 select、targetDistance 和 `world/life-geometry-numeric.js` 的 overlaps 是目标选择参考。按前一帧和当前帧身体矩形的并集检测严格相交，按水平距离稳定排序、去重和截断。每段请求由测试接收者提供纯数值响应，发布失败时不提交位移或状态。枪连击请求三个目标各三段，未把特效时刻当作逐段结算时刻。

[突进资料](SKILL-RUSH-MOVEMENT.md)记录了 062 与 OpenMS 的差异。此处按 OpenMS 正伤害回调启动一次位移，30ms 子步使用宿主 20ms 累积余量。30 级平地初始步长 31，三步后衰减为 24、19、15、12、9、7，合计 179 像素。重复保护从该次释放时刻起 1770ms。以源地形边界、竖直墙及落脚面检查每个子步。普通怪物仅产生待应用的推动量，Boss 和固定目标不产生推动量。BB2 阶段五图没有接收者，不会把空放或特效当作成功命中。

验收入口为 `test/initialization.test.mjs` 中的目标选择、正伤害、零伤害、左右方向、斜坡、断层、墙、重复保护和回滚用例，以及 `test/browser.test.mjs` 的实机按键和五图切换用例。
