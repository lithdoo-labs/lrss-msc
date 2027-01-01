# 怪物何时起跳

**结论**　079 的 WT 样本有 60 种地面怪带跳跃动作。GMS062 有不同于普通步行的跳跃控制路径，能分别看到无目标、追击高处目标和地形处理。WT 据此分开巡逻跳与追击跳。079 采用哪一种控制器、何时调用及每种情形的概率仍未证实。

## CMS079 和 OpenMS 的证据边界

用[原档脚本](probe.py)逐模板查看 `Mob.wz/{id}.img/info`，再按 `info/link` 查画面。WT 默认 121 种直接模板中有 25 种带跳跃动作，含 M11 的 202 种中有 60 种。60 种都有 `move`，均无 `fly`，`jump` 均为有身体框的单帧。50 种缺 `delay`，另有 4 种 100 ms、2 种 120 ms、2 种 140 ms、2 种字符串形式的 150 ms。后两条是 `0210100` 和 `1210103`。本批 `info` 键中没有含 jump 的专用起跳参数。`attack1/info/jumpAttack` 另见[攻击判定](jump-attack.md)。

项目 [079 物理字段订正](../../../../projects/world-travel/research/result/map/MAP-PHYSICS-FIELDS.md#L26-L54)将重力、下落速度、跳速分别定位到全局参数的 `+0x60、+0x68、+0x70`，陆地起跳的通用路径还使用对象自身系数。材料没有闭合怪物的对象系数及完整控制器。不能直接从玩家运动推导怪物的速度或决策。

[OpenMS 分类](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-movement-metadata.js#L1-L26)优先看飞行，再区分有无跳帧的地面移动及固定。其[离线地面巡逻](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L578-L622)只沿相连地面移动。用它交叉核对控制器分类，不能用该巡逻实现推导原版跳跃频率。

## GMS062 的分支和调用链

固定提交为 [e7e4ca7](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be)。以下为匿名反编译结果的交叉推断。计数器递减次数与真实毫秒之间的换算尚未核实。

| 观察 | 证据及可推导的范围 |
|---|---|
| 分类 | [007f7f02](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f7f02.c#L23-L57)按 `+0x238` 将 0–3 分成四条路径。对照 [1 型](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f81c8.c#L16-L55)和 [2 型](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f835e.c#L25-L48)，后者先检查 `+0x110` 支撑候选。缺支撑时跳过地面分支 |
| 无目标 | [2 型 107–126 行](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f835e.c#L107-L126)在目标空、计数耗尽时，用随机值除 5 的余数为 0 进入跳跃入口，其余分支设置方向和以 90 为除数的计数。这是每次合格决策的一条分支，无法推出每帧有 20% 起跳率 |
| 追击 | [2 型 129–166 行](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f835e.c#L129-L166)比较当前支撑关联值和目标返回值，随后比较高度、按目标返回值索引的左右边界，并有除 3 取余的分支。边界表身份及随机调用频次未闭合。这里不能推出通用的感知距离 |
| 近障碍 | [0085f405](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0085f405.c#L13-L43)沿相邻线段搜索。另有[方向和目标高度条件](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8d64.c#L99-L125)进入待跳路径。不能由此推断任意断边均可跨越 |
| 请求和运动 | [007f8828](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8828.c#L12-L19)置位 `+0x15c`。[007f1845](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f1845.c#L27-L36)按 4 字节索引读 `[0x57]`，即同一偏移。[007f1fec](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f1fec.c#L10-L17)清位后进入[起跳计算](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f1bb0.c#L33-L81)。地面分支使用 `+0x70`，与[062 物理字段读取](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0085f495.c#L481-L556)及 079 已有字段记录相符 |

## WT 如何采用

- [巡逻](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-jump.mjs)在入图 1 秒后按地图、放置顺序错开，每 100 个 20 ms 步产生一次独立决策，五取一，仅允许落回原路线。停顿、召唤物、受控和带 Boss 行为禁用诊断的模板不参与主动巡逻跳。抽取仅依赖模拟时间和放置，不消耗战斗随机流。首次延迟、2 秒间隔和取值方法均为 WT 选择。
- 同一路线追击时，目标须高出 16 px，且不超过当前跳速和重力可达到的理论高度约 77 px，水平距离不超过约 69 px。靠近断边时另查落点，只有落地后更接近目标才允许换路线。目标有效期内最多追跳一次。没有套用 062 未闭合的目标分组与除 3 取余分支。
- [脚点轨迹](../../../../src/simulation/movement/mob-jump.mjs)逐步检查坡面、墙、顶板和边界。精确站在端墙接缝时只允许朝相连地面一侧起跳。跨路线保留既有深度层和平台组。不能把同一条支撑面上的其他巡逻区间当成跨台捷径。

## 实图复验

用[样本提取](motion.md#复现)生成输入。以下命令只对 17 张默认地图和 20 张 M11 地图运行专项模拟。样本有 60 种跳跃模板，均完成过起跳、接触框及投影检查。额外用生产字段压缩和 M11 帧分组做往返，25 张默认跳帧共 76,087 字节，35 张候选新增跳帧共 133,576 字节。

```powershell
node docs/acceptance/evidence/mob-fidelity/check-jumps.mjs .work/ci222/projects/world-travel/dist/staging/adventure-island projects/world-travel/.work/m11/native-6/m11-payload.json .work/mob-fidelity-round5-fields
node --test tests/regression/mob-jump.test.mjs
```

[四个跨台场景](check-jumps.mjs)从原始放置点出发，将目标固定在另一条路线的原始放置点。下表的放置编号为本地图编号后缀。时间均为 WT 仿真值。

| 地图 | 模板 | 起点 → 目标放置 | 出生 → 落地支撑 | 接近时间 | 空中时间 |
|---|---|---|---|---:|---:|
| 100040102 | 4230101 | 6 → 7 | 362 → 359 | 940 ms | 480 ms |
| 101030001 | 2230102 | 13 → 12 | 40 → 38 | 0 ms | 500 ms |
| 101030105 | 4230126 | 14 → 8 | 111 → 92 | 160 ms | 400 ms |
| 105090100 | 4230100 | 7 → 14 | 615 → 634 | 1240 ms | 480 ms |

四例均在空中保存并恢复，比较两条模拟路径的落地快照和深度次序。删除必要的跨越记录后，错误快照被拒绝。未核实 079 同位置的起跳概率、路径选择、飞行时间或跨层策略。
