# WT 怪物运动、索敌与动作复核（r9）

覆盖原表 07–18、47，承接 [r8 三源复核](r8-motion.md)。沿用该轮固定的 CMS079 原档、GMS062 [e7e4ca7][g]、OpenMS [07994de][o]。读入 r8 安装包的地图数据，用本分支工作区运行时验证。下面的步数、随机序列和运行结果只说明 WT 行为，未取得 079 同版录像。

## 地面起跳和追击（11–13、18）

**停步后起跳。** 079 的 3000005 有单帧 jump，3230305 只有地面步行。062 [007f835e][tick] 的无目标分支命中 1/5 时直接请求起跳。沿 [007f1bb0][takeoff] → [007f3ee6][detach] → [007f14d1][project] 可追到支撑切向速度投影，水平输入 +144 为零时绕过补速分支。OpenMS [地面巡逻][ground] 区分停步与面向，没有相同的跳跃轨迹。WT 现仅在已停步且输入为零时直跳，保留原朝向。出生动作 move、正在行走和追击仍用原起跳方向。WT 没有连续地面惯性，坡上残速尚待同版轨迹。

**空中控制。** [007f836f–8379][air] 检查当前支撑 +110，脱离支撑后直接到 007f881d 扣一次 +478。WT 现在从离地后的下一步起延续 90 ms 相位，余量降至零后保持零，途中不重抽方向或重试起跳。起跳步已抽过一次。强控和死亡在 [007f7f02][dispatch] 的字段映射仍不完整，本次仅调整存活、普通巡逻或追击中的跳跃。原有 6 组强控、12 组死亡与读档验证通过。

**越界缩短追击。** 079 地图 220010000 的第 4 层第 17 组横跨 557–984，原档 life/5 的 3000005 在支撑 66，rx 为 577–964。原档节点名与 WT 放置序号不同。062 [005c3ed4][born] 把初始支撑的 +20 交给 [007f7369][init] 存入控制器 +23c。类型 2 的 [007f8d64][edge] 取当前组与初始组的最左、最右，跨度严格大于 40 时各内收 20。越界后停在界内、反向，调用 [007f9482][short]。有目标才从 +250 取余，把剩余期限缩至原余期和 3000–5999 ms 抽值中较小者。OpenMS 地面追击限制在已接纳路径和 rx，另按伤害次数衰减仇恨，未见这个越界抽取。

WT 在类型 2 地面追击实际向外越界时采用该逻辑。期限按严格小于零退出，向后取第一个 20 ms 步。只触边、停步、已经在线外往回走、无目标均不触发。原路线约束、16 px 停步距离与独立的受阻超时仍有效。062 类型 1 使用另一个常量 008ed788，现有 lifted 数据在 008ed769 后断开，无法用类型 2 的 20 px 推出该值。组界外起步的原生钳位、无目标巡逻和空中越界的轨迹仍待核。

[四图探针](check-controllers.mjs) 的 220010000 有三处可复核变化。

- 放置 4 原先在第 186 步从支撑 2 向右起跳。停步时 X 约 −11.38，直跳会从 Y=132 落到 Y=92 的支撑 61，超出当前巡逻路线，因此拒绝。首个可行起跳变为第 681 步。放置 5 第 852 步原地起跳，第 879 步回原点。全程与快照续走一致。
- 放置 0 受击后置于 X=963.5，水平输入仍向右。目标在前方时原地停步，只消耗 20 ms。目标移到身后时旧方向尚未更新，越界后 X=964、水平输入和面向都朝左，余期从 224660 降至 3620 ms，读档一致。
- 101030001 跨组高处目标仍需抽取且不伪造落点。221022300 和 230030100 的固定怪范围和双向复查仍通过。

## 自由飞行及游泳（14–16）

079 的 35 图 653 个自由放置中，496 个陆空、157 个水中。OpenMS [自由运动][flight] 先算旧目标意图，积分后把实际坐标限制在右、下边界减一。062 [007f9202][clip] 还会在实际越界时改写对应轴的目标。逐条复核 [007f9314–9461][asm] 和 [008eacd8][constant] 的小端 double 30。

- 左边写 X+30，右边写 X−30，底边写 Y−30。仅恰好接触边界不会改写。
- 顶部写入的是截断后的 **X+30**。9314 将 ESI 设为对象 +20 即 X，936e 读取 Y 需另加 18。9435–9439 传 ESI 和其 +10 校验值，943f 加 30，9461 写目标 Y。底部分支 9448–944f 才给 ESI 加 18。反编译的顶部也读取 X。079 是否沿用该特殊行为待证。
- WT 按以上顺序先裁实际位置，再改越界轴目标，保留现有有界快照约束。写回超出地图时裁到图内。没有重抽随机数、扣选点次数、提前重采方向或清速度。初选目标仍限图内，079 的 rx 约束、局部水域、阻力及同版实测轨迹继续待证。

## 回巢与其他待证项

| 项 | 本轮结论 |
|---|---|
| 07–10 | 079 的 zigzag、链接、本体、缺 delay、regen 和 chase 资料与 r8 一致。062 0040a970 的 120 ms 与 OpenMS [0043f768 记录][delay] 交叉支持逐帧缺省。六种出场、两对链接、noFlip、真实后继和追击切姿已复测。重新进入动作的同版相位、最后一帧的开放顺序待证。 |
| 17 | 079 七个主动模板与被动链接对照、062 005ce8c6 的条件及 OpenMS 受击仇恨边界见 r8。七图和隔段索敌探针通过。062 005d053d 比较的是对象身份，尚不能据此推广为所有玩家目标的视线、整数化或遮挡规则。 |
| 18 | 079 [服务端样本方法表][methods] 分别列出控制者、仇恨、heal、SpawnPoint 与 resetShammos，方法签名无法证明通用脱战恢复。062 [005d62bf][lost] 仅清匹配的控制目标，[005cc3d9][wrapper] 调 [007f73d8][lease] 后进 [005c55cd][speed] 重算速度相关参数。+23c 是出生支撑组，未见返程坐标。OpenMS [死亡重生][respawn] 才显式写回 spawnX/Y。上述缩期不等于强制回巢。存活时的返程触发、回程轨迹、到达后额外恢复仍待证，未作产品排除。 |
| 47 | 079 素材层无法推出自由怪世界层。062 005c6499 与 OpenMS offline-mob-renderer 的 270100 结论沿用 r8。没有新增同版场景遮挡实画面。 |

## 定向验证

以下从仓库根执行并通过。未执行全量测试、完整回归、E2E 或设备验收。

```powershell
$d='docs/acceptance/evidence/mob-fidelity'
$m='projects/world-travel/systems/adventure-map/test'
$wt='projects/world-travel/dist/mob-candidate-r8/m11'
python -B -X utf8 "$d/check-r8-motion-source.py"
node --test --test-name-pattern='^(a neutral patrol|an airborne controller|jump patrol|a blocked jump request|pursuit preserves a near heading)' "$m/mob-ground-control.test.mjs"
node --test --test-name-pattern='^jump pursuit caps' "$m/mob-ground-control.test.mjs"
node --test --test-name-pattern='^(v2 flight|flight retains steering)' "$m/mob-flight.test.mjs"
node "$d/check-controllers.mjs" $wt
node "$d/check-r8-motion.mjs" $wt
node "$d/check-airborne-death.mjs" $wt
node "$d/check-flight.mjs" $wt --installed
node "$d/check-aggro.mjs" $wt
```

[g]: https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be
[tick]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f835e.c
[takeoff]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f1bb0.c
[detach]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f3ee6.c
[project]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f14d1.c
[dispatch]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f7f02.c
[born]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c3ed4.c
[init]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f7369.c
[edge]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8d64.c
[short]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f9482.c
[clip]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f9202.c
[lost]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d62bf.c
[wrapper]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cc3d9.c
[lease]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f73d8.c
[speed]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c55cd.c
[air]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001fe.c#L485-L490
[asm]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001fe.c#L1777-L1912
[constant]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0023a.c#L2596-L2600
[o]: https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8
[ground]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L459-L565
[flight]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L241-L364
[respawn]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L634-L681
[delay]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/client-evidence.md#L144
[methods]: ../../../../projects/world-travel/research/result/task055-server-methods.csv
