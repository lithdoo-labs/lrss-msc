# r10 第 09 项　怪物动作和普通攻击缺帧时长

[前次复核](residual-audit.md#L36)留下了座钟、蓝刺豚等缺时长问题。本次从 062 怪物动作入口分别追到身体、主特效、命中、飞弹的逐帧读取点，再核对 079 原档及 WT M11 的实际目录。**只在这四类已核过的帧上，缺 `delay` 时按 120 ms 计算。** 079 的空值原样保留。120 是跨版本采用值，尚无 CMS079 客户端对这些帧的计时实测。

[ADR-008](../../../decisions/ADR-008-mob-fidelity-scope.md#L5-L7)和[行为差异裁定](../../../architecture/mob-fidelity-decisions.md#L20)允许用新证据修订阶段采用值。[BB Q6](../../../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md#L111)明确 70 和 90 是首测值。[WT M8.5](../../../../projects/world-travel/design/architecture/M8.5-CONTENT-AND-PRODUCT-DECISIONS.md#L46-L54)的 100 解决了无时长素材无法排程的问题。原登记、目录校验和源值保留，[WT 只在 v2 派生计划调整](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-timing.mjs)。攻击释放、效果启动、技能冷却、飞行速度及碰撞规则均不从帧时长重新推断。

## 062 调用链

依据 [GMS062 固定版源码及 lifted 指令][src]。下表为十六进制虚拟地址，`+偏移` 分别相对表内注明的对象。字段名依据各处写入、读取和分支用途交叉判断，指令索引见[复核脚本](check-r10-delay.py)。

| 路径 | 从入口到单帧读取 |
|---|---|
| 身体动作 | [005cc564][body] 在 005cc5b1 调 005c6409 求总长，005cc656 调 005c5f49 装帧。攻击 0c–14、技能 15–19 均经过这段，随后才区分攻击和技能。005c645b、005c5faf 均调 0040a66d。0040a970 压入 0x78，0040a978 取 0x474，0040a9a4 调 00412550，结果写帧 +4c。005c648d 求和及 005c617c → 005c61ca 插帧都使用 +4c。整组动作没有帧时的后备动作，与现有帧缺时长是两个分支。 |
| 攻击主轨 effect | [005db4cd][read] 读 674，保存到攻击记录 +74。[005cdf7c][order] 在按攻击 type 分流前，先将 +74 登记到怪物 +80，按 +88 设 +78 播放时间。005c775e 到时从空后缀开始，随后枚举编号。005c79c1 调 005ca3b4。005ca745 为键 b60 提供缺省 0，绕开特殊 1 和 2，005ca7f6 调 0042e5bf。下列主轨在 079 根部都只有数字帧，适用这条路径。 |
| 命中 hit | [005db4cd][read] 的 3d8 写攻击记录 +78。[005d082e][hit] 在 005d0897 取攻击记录，005d08a7 取 +78。005d0933 按 +84 分附着与定位，两支在 005d09a9 汇合到 0042b613。另见 [007ad352][hit2] 的 +78、+84、+9c 分支。0042b666 调 0042e3f0，0042e529 调 0042e5bf。附着方式与逐帧时长分开处理。 |
| 飞弹 ball | 420 写攻击记录 +7c。[005cdf7c][ball] 的二型分支 005ce247 取 +7c，005ce3b2 建飞行记录，005ce3d2 和 005ce3f9 将路径写入记录 +20。005c775e 在飞行窗口内从 005c7dcc 取 +20，005c7ee4 调 0042e5bf。该路径支持飞弹动画的帧间隔，不能据此确定飞行寿命。 |
| 三种附属画布 | 0042e5bf 枚举画布，在 0042e9c2 调 [0042ea7d][canvas]。0042ea8d 压入 0x78，0042ea95 读 0x474，0042eae0 调 [00412550][convert]，0042eae5 存入局部变量。0042ed26 取出该值，0042ed67 调 004250ac 插帧。与身体同用的转换函数在空值、错误或转换失败时返回第二参数。这里仅处理源缺失，不改变显式零或异常数据的校验。 |

[OpenMS 的另一客户端记录][open]在 0043f768 也读到缺省 120 ms，并跟到 Gr2D 的帧记录和时间累加。其[素材工具][tool]对时长不明的怪物只导出首帧预览，NPC 另有 180 ms 规则。两者都不能替代上述具体调用链。当前证据未涵盖任意特效分支，也未直接量到 079 客户端的缩放或调度误差。

## BB 原档对照

| 079 路径 | 复核结果 | 采用后 |
|---|---|---|
| 8500001/skill2 | 126/1 绑定 action 2，effectAfter 0。15 帧全缺。同模板 skill1、3、4 各 15 帧均显式 70 | 仅 skill2 从 1050 到 1800 ms。其余仍为 1050 ms |
| 8500001/attack2、3、4/info/effect | 每轨 0 和 14 都是 15×38 的空时长画布，中间 13 帧为 90。对照 9500180、9500331 的三条同名特效也相同 | 每轨从 1350 到 1410 ms。原始 attackAfter 分别为 810、0、540，首项在 20 ms 步上到 820 才触发 |
| 8500001/attack3/info/effect0 | effectType 1，根 delay 1100，五组各自的帧均有时长 | 不改。组节点没有单帧 delay，不能算作五个缺值画布 |
| 8150000/attack1/info/hit、ball | type 2，attackAfter 400，每轨均只有三张缺时长画布 | 每轨从 300 到 360 ms |

BB 共 27 处，未计入对照模板。另见[出生轨独立考证](r10-visual.md)。

## WT M11 逐模板核账

对 M11 候选各图的普通模板及后继模板按模板和动作去重，复核 85 条普通攻击的 body 及 clips 下 effect、hit、ball。33 个模板的 43 条轨道共缺 128 帧，已含 [M8.5](../../../../projects/world-travel/design/references/M8.5-ADOPTION-REGISTRY.json#L55) 的 40 处。表内只数缺值帧，未注明动作时均为 attack1。6300001、6300002 通过 info/link 引用 6300000，按各自运行模板分别计数。

| 模板 | 身体 | effect | hit | ball |
|---|---:|---:|---:|---:|
| 3230200 | | 2 | | |
| 4130101 | | 3 | | |
| 4230106 | | 2 | | |
| 4230119 | | | | 1 |
| 4230200 | 8 | | | |
| 4240000 | | | 3 | |
| 5120100 | | | 2 | 3 |
| 5130104 | | | 4 | |
| 5140000 | | | 4 | |
| 5150001 | | | 2 | |
| 6130100 | | | 4 | 2 |
| 6230600 | | | 5 | 3 |
| 6230601 | | | 8 | 3 |
| 6230602 | | | 2 | |
| 6300000 | | | 4 | |
| 6300001 | | | 4 | |
| 6300002 | | | 4 | |
| 6300100 | | | 2 | |
| 6400100 | | | 2 | |
| 7130100 | | | 3 | |
| 7130101 attack1、2 | | | 1＋1 | |
| 7130102 | | | 4 | |
| 7140000 | | | 1 | |
| 7160000 | | | 1 | |
| 8130100 attack2 | | 7 | 4 | 3 |
| 8130100 attack3 | | 4 | | |
| 8140555 | | | 3 | |
| 8140600 | | | 2 | |
| 8141000 | | | 2 | 2 |
| 8141100 | | | 2 | 2 |
| 8142000 | | | | 2 |
| 8142100 attack2 | | | 1 | |
| 8150100 | | | | 3 |
| 9410051 | | | | 3 |
| 合计 | 8 | 18 | 75 | 27 |

蓝刺豚 4230200 的前四帧各 120，帧 4–11 从采用 100 改为 120，身体从 1280 到 1440 ms，attackAfter 保持 600。3230200、4230106 的主轨各变为 240 ms，effectAfter 仍为 980。8130100 的 attack2、3 主轨分别为 840、480 ms。8142100 的 hit 仍保留前两帧的 150、200，加末帧 120 共 470 ms。4230119 的单帧 ball 有 rotatePeriod，帧时长与旋转周期独立。

## 复验

在仓库根目录执行 `python -B -X utf8 docs/acceptance/evidence/mob-fidelity/check-r10-delay.py`，已通过。默认读取本地 r9 M11 候选，可在命令末尾附另一 M11 安装目录。脚本核验 079 Mob.wz 摘要、解析器、两份参考版本、对应指令与原档帧序。它只比较源数据，派生计划另由 [check-r10-clips.mjs](check-r10-clips.mjs) 检查。未执行整仓回归、设备或端到端测试。

[src]: https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src
[body]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cc564.c#L37-L82
[read]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005db4cd.c#L832-L979
[order]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L44-L75
[ball]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L188-L276
[hit]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d082e.c#L48-L116
[hit2]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007ad352.c#L693-L760
[canvas]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0042ea7d.c#L19-L44
[convert]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00412550.c#L16-L26
[open]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/client-evidence.md#L144-L146
[tool]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/life-data.js#L192-L218
