# WT 普攻附加表现 05、06

> 本文记录初次落地。[R8 复核](r8-visual.md)已更新 05 每粒子的时长和位移、06 的弹道初角与翻图处理，并补测首批散落前后打断。

两项均已接入 WT 的内容编译、场景准入、战斗时钟和显示。与扎昆第 3 臂共用[分批取样与窗口计算](../../../../src/presentation/projection/mob-scatter.mjs)。本页记录本地证据与测试范围。四批、轨迹和旋向仍缺 CMS079 同版运行记录。

## 三源复核

按[固定清单](../../../../source-assets/cms079/manifest.json)重读 `Mob.wz`，校验 SHA-256 为 `6d5503fb78ec5a94f9f714d8712ab36b47257ac0b9ad8640e016e10fe67826ec`。以下路径均相对该档。

| 路径 | 已核对的 079 原始值 |
|---|---|
| `4240000.img/attack1/info/effect` | `effectType=2`，三组、每组 4 帧，每帧 100 ms。矩形 (−250,−160)…(250,0)。`attackAfter=600`，身体 8×150 ms |
| `8800005.img/attack1/info/effect` | 同一类型，三组、每组 3 帧，每帧 100 ms。矩形 (−400,−250)…(700,40)。`attackAfter=1830` |
| 上述两处散落字段 | `delay=1000`、`start=150`、`duration=500`、`interval=90`、`count=25`、`x=105`、`y=130`、`fall=400` |
| `4230119.img/attack1/info/ball` | `rotatePeriod=200`，一帧 31×30，原点 (15,15)，无帧 delay。出手 500 ms，身体 14×100 ms |

[062 类型 2 调用](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ca3b4.c#L475-L616)进入[双时点登记](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00427eb9.c#L191-L276)。两个时点有同一时间基数。[定时循环](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0043093c.c#L32-L130)在截止前检查下一批、按固定增量推进，循环取矩形内坐标与变体，并翻转横向位移。另有随机时长扰动，未能把全部匿名属性逐个绑定到 079 的命名字段。[062 弹道](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L188-L257)支持方向与起点，未证明旋转单位。

[OpenMS 离线普攻](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L913-L960)支持到 `attackAfter` 只触发一次范围复核。[覆盖说明](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L120)明确 1、2 型弹体与地形攻击尚无完整路径，不能据此确定飞弹旋向或散落参数。

## 实现与证据边界

[既有提取器](../../../../projects/world-travel/scripts/wz_fsdb/import_prairie.py#L22-L53)记录了每帧所属变体及两项元数据。[构建入口](../../../../projects/world-travel/scripts/test-hub/mob-attack-visuals.mjs)恢复变体分组并核对原始字段。[地图准入](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-attack-visuals.mjs)在原目录校验后检查模板、出手时点、帧数与资源身份。新增数据计入派生兼容标识，旧包不自动改变行为。使用已有帧和资源预载。

- 05 以起手位置和朝向为锚点，按 1150、1240、1330、1420 ms 各产生 25 个视觉实例。20 ms 模拟首次显示在 1160、1240、1340、1420，按源时点计算每个粒子的年龄。每个实例独立三选一。水平沿朝向 105 px、向下 130 px、400 ms 匀速插值为本轮采用的推断。03 的子轨 300 ms 即结束，05 在身体退出后继续播放，最后一批于 1820 ms 到期。提前打断且尚未发出首批、来源死亡、脱战或场景退出时撤销对应反馈。
- 每个施法使用单独的稳定键派生视觉种子，复用一份帧表和一张画布。画布范围包含移动端点，朝向切换时绕起手原点整体镜像。[投影](../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-ordinary-feedback-projection.mjs)复用已发布的采样数据，失败重试无需推进战斗随机流。
- 06 从飞弹出生开始计时，200 ms 一周，右正左负。以实际像素原点旋转，镜像后锚点为 (16,15)。视口剔除使用可覆盖任意旋转角的外接范围。弹道和碰撞仍由原模拟负责。

## 定点验证

[检查脚本](check-wt-tracks.mjs)分别读取 r5 默认包和含 M11 包的地图、目录与原始区域数据，在内存中执行当前附加内容编译及准入。两套输入结果相同。

| 模板 | 地图 | 放置 |
|---|---|---:|
| 4240000 | 221040201、221040300、221040301、221040400 | 9 |
| 4230119 | 221030000、221030100、221030200、221030300、221030301 | 104 |

9 张图逐一验证派生标识、重复准入、篡改拒绝。各选一图一只怪，左右朝向分别对照有无新表现的逐步记录。动作、候选、弹体和技能随机状态一致。司令在 600 ms 仅一次判定，特效可见 1160 至 1800 ms 共 33 步，1820 ms 不再投影。取样画布最大 227244 像素。飞弹从 500 ms 出生，视觉时钟与弹龄同步。

另有 9 条定向测试通过。包括[分批、到期、移动、旋转原点及缩放上限](../../../../src/presentation/components/ms-skill-visual/test/mob-scatter.test.mjs)三条，[Chromium 组件](../../../../src/presentation/components/ms-skill-visual/test/mob-scatter.browser.test.mjs)一条，[WT 既有普攻投影](../../../../projects/world-travel/systems/adventure-map/test/mob-ordinary-render.test.mjs)四条及[既有技能缩放](../../../../tests/regression/dawn-warrior.test.mjs#L124)一条。组件测试用单像素探针验证镜像、旋转中心和共用画布。已生成并检查 `ms-skill-visual` 经典脚本。未做同版实机对照、整包重建、全量回归或 E2E。

```sh
node --max-old-space-size=4096 docs/acceptance/evidence/mob-fidelity/check-wt-tracks.mjs projects/world-travel/dist/mob-candidate-r5/wt projects/world-travel/.work/mob-candidate-r5/helios
node --max-old-space-size=4096 docs/acceptance/evidence/mob-fidelity/check-wt-tracks.mjs projects/world-travel/dist/mob-candidate-r5/m11 projects/world-travel/.work/mob-candidate-r5/helios
```
