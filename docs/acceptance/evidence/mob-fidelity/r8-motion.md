# WT 怪物动作、运动和索敌复核（r8）

范围为原清单 07–18、47。结论按资料能证明的层级区分。079 原档能确认素材和数值，062 能解释执行顺序，OpenMS 提供另一套可读的控制器。以下 WT 验收使用本地安装数据和工作区运行时，未取得 079 同版逐帧录制。

**08 的 WT 定向验收通过。11、12、18 改了控制器。** 07、14–17 和强制回巢有新增证据。09、10、13、47 保留已实现行为和下述待证边界。接续[上轮控制器](motion-controllers.md)、[索敌](aggro.md)和[显示层级](implementation-r7.md)。[079 及固定源码核对脚本](check-r8-motion-source.py)校验本地原档摘要、解析器文件、GMS062 提交 [e7e4ca7][g]、OpenMS 提交 [07994de][o] 及关键指令。

## 逐项裁定

| 项 | 079 依据 | 062 及 OpenMS 对照 | WT 结论与边界 |
|---|---|---|---|
| 07 往返播放 | 两组花的素材本体 `stand/zigzag=1`，帧长 250、130、130、130、250 | 062 [0040b0b1][reverse] 读属性 47d，非零时从链尾遍历，跳过首尾，调用 [0041164c][append] 和 [0041385f][tail] 向尾部追加中间节点。未在 OpenMS 客户端找到同名往返规则 | 由此支持 0、1、2、3、4、3、2、1，周期 1280 ms。13 段共 76 个正反帧，65 图 1064 个放置，逐帧核对时长、贴图、透明度、接触与选敌。47d 字符串原名和 079 重新切姿时相位仍待证 |
| 08 资源与本体 | 两个被动花怪仅链接画面，主动本体有 firstAttack。8140555 的 noFlip 为 1。三例 skill1 无本体槽 | 062 [005ce8c6][acquire] 读取当前对象的模板门槛，[005d92df][defs] 单独计数定义。尚不能把每个键名反推为 079 键名。OpenMS [mobFlipped][meta] 和 [双向测试][flip] 支持锁画面、保留逻辑方向 | 同图及换图、出招方向、真实后继的检查见下节。无槽不从画面补技能 |
| 09 缺时长 | 青蛇 move 三帧缺值，司令 stand 前五帧 200、150、200、150、500，后八帧缺值 | 062 [0040a970][delay] 传入 120 作为缺省。OpenMS 静态预览没有同版逐帧时间 | 维持逐帧补值，周期 360、2160 ms。未扩展到单帧或其他动画 |
| 10 出场和追击 | 四种花共用两套 850 ms 的 regen。2230103、2230104 为 600、900 ms。月妙 chase 与 move 都有六帧 90 ms | 062 [005c8974][update] 有更新和索敌条件，无法单凭调用顺序认定最后一帧是否同时开放接触、选敌、出招。OpenMS [finishMobPose][pose] 以状态时长达到动作时长为界，另有独立出现透明度 | 六种的前后相邻步和月妙的停走、受击、回读见下节。079 原生边界和受击退出是否经过 move 一步待证 |
| 11 地面控制 | 3000005 有 jump 单帧，3230305 只有步行 | 062 [007f81ec、007f82e2][walk] 与 [007f878e][jump] 在控制器内使用不同随机流。OpenMS [地面巡逻][ground] 使用路线，不提供同一抽取次序 | 已修正随机流和受阻后的抽取次数，详情见下节。保留合法落脚检查 |
| 12 高处追击 | 地图 101030001 的 74、108 号支撑分属 37 和 44 组，后者高 240 px | 062 [007f8646][jump] 有余量、异组、较高、X 严格在组内时模 3，取 0 后清控制字段并请求跳跃。OpenMS 地面路径限制在相连路段 | 已修正命中后清方向和计数的顺序。允许尝试，沿原轨迹验证落地。未把较高目标当成必达 |
| 13 空中受击 | 3000005 单帧无 delay。5100001 的 die1 总时长 2480 ms，有后继 6300001 | 062 [007f7f02][dispatch] 的状态限制分支写零意图后仍调用 007f1845 积分，字段未逐一对应冰冻、眩晕或死亡。OpenMS [stepMobMotion][pose] 对冻结可提前返回，未提供相同的地面跳跃积分 | 控制或死亡时姿势接管、在途轨迹继续，退场后生成。WT 6 组强控和 12 组死亡定向通过。079 是否截断速度及空中死亡的同版时机待证 |
| 14 自由范围和介质 | 35 图 653 个自由放置均有非退化 rx 区间，出生点在内，13 个恰在端点。496 个陆空、157 个水中，均无地图独立 drag。7130020 与 4230107 的 flySpeed 为 0，BB 8500002 没有此字段，三者都有 fly | 062 [007f8875][flight] 使用地形组选点和地图边界，所查路径未见读取单个放置的 rx。OpenMS [移动分类][meta] 优先 fly，缺值与 0 都落到 100% | 保留地图边界和现有飞速折算。出生点在 rx 内只能说明放置范围，不能据此裁定整个巡游半径。BB 仅作字段对照。水陆同版阻力和 rx 约束范围仍待证 |
| 15 自由巡游 | 地图物理给出飞速 200、泳速 140、两种力 120000、floatDrag1 为 100000 | 062 007f88bb、007f8907 先判 10 px 方向带，007f8bf5 的组内次数和期限共享随机流。OpenMS [flightGoal][omflight] 也先处理旧点 | 维持旧意图先行、分组与段选点。WT 20 ms 积分在跨过 90 ms 边界时抽样，同版微小数值偏差尚无轨迹校验 |
| 16 自由追击 | 079 区分陆空和水中，未给出追击重选公式 | 062 007f8a98 与 007f73f2 共用 +250。水中升力系数 5、垂直方向带上限系数 0.3 新取得独立证据，见下节。OpenMS [追击和积分][omflight] 同值 | 保留 60–119 次选点、相对偏移、制动及耗尽退出。两张样图从追击状态分别执行 67、93 次剩余选点。半加速的 0.5 仍依 OpenMS |
| 17 主动索敌 | 六种直接模板与后继 7130020 有主动标志。两组链接画面复用者均无 | 062 [模板装入][flag] 到 [005ce8c6][acquire] 的布尔门与特殊对象分支见下节。OpenMS [受击仇恨][ground] 不能裁定原版主动门槛 | 保留普攻几何或分轴加权距离。七图边界及真实地图隔段试验通过。079 遮挡、可见性、坐标转整数和特殊对象映射仍待证 |
| 18 脱战、回巢和恢复 | 6 种固定怪各 1 招、2 种无招。地图 returnMap、forcedReturn 仅有地图级信息 | 062 [007f8025][fixed] 分两路，复查取 +250。位置更新和清目标见下节。OpenMS [死亡重生][respawn] 才显式写回 spawnX、spawnY | 已修正复查随机流。零普攻用半开矩形，有普攻试双向资格。现有释放后就地恢复合法巡逻。存活中强制回出生点的触发、返程和额外恢复无充分依据，继续待证 |
| 47 自由层级 | 079 的场景支撑和素材层不能直接推出世界层值 | 062 [005c6499][sort] 控制类型 3 的常量相减得 270100，与 OpenMS [飞行层][osort] 一致 | 维持 270100 和同一可达排序表，含动态后继。场景前后景、玩家遮挡及 079 常量同版归属仍需实画面对照。地面起跳和 BB 固定件不套用 |

## 本次实现和验收记录

### 08、10、13　同图、换图与时间边界

- [会话与动作探针](check-r8-motion.mjs)在同一地图会话依次发布 200030000、200060000，再各回一次。4230105/4230122、4130102/4130104 分别共享 stand、regen、attack1 的帧和资源。回图时缓存命中，两对本体实例 ID 各自保持，身体渲染键重新分配，不重播出场。每次发布均校验场景树。
- 850 ms 的四种花在 840 ms 不可接触、不可选、无主动目标。860 ms 都开放前两项。玩家相对各自脚点 (−100,−54)，仅 4230105 和 4130102 同步开始 attack1。两个无普攻的固定怪分别在 580→600、880→900 ms 开放接触和选敌。此处检查的是资格及起手，实际命中另随出手时间。
- 230040000 的 8140555 预置普攻优先，目标左右各 100 px。攻击状态及起手事件分别向左和向右，身体投影和接触帧都朝左。221020701 的 4130103 以及 211040100、211040101 真正经死亡流程生成的 6300001、6300002 均无技能绑定和技能动作。后两者仅复用 6300000 的素材，本体不继承该素材所有者的 100/1、102/1。
- 222010000 月妙移动时 chase，近身停步转 stand，再追击从首帧恢复，受击为 hit1，退出当步 move 0 ms，下一移动步 chase 20 ms。同会话读档保留追击，换会话清目标。
- 220010000 的 3000005 在跳跃第 1、14、27 步分别施加 1000 ms 眩晕或冻结。逐步与无强控副本、空中读档副本对比坐标，第 28 步落地，控制计时继续。[另两图的空中死亡检查](check-airborne-death.mjs)在相同三处做清除和替换击退，共 12 组，死亡后 2480 ms 生成 6300001 一次，读档不重复。

### 11、12、18　控制器随机顺序

[运动随机流](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-flight.mjs)和[起跳控制](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-jump.mjs)只调整 WT 的 `mobPursuit=2` 路径。派生地图带 `controlStreamPolicy`，参与兼容戳，安装数据和存档字段布局不变。表中偏移均为当前运动控制器的十六进制偏移。

| 控制行为 | 062 的调用点和改动 |
|---|---|
| 期限、固定复查、步行追击 | [007f73f2][lease]、007f8054、007f81ec 均以 +250 调 004133f0，固定复查、追击不再错用步行巡逻流 |
| 步行巡逻 | 007f82e2 取 +2ac，007f82f0 和 007f8314 抽时长与方向。此分支继续独立 |
| 跳跃巡逻 | 007f878e 取 +250。五取一未中才继续抽时长、方向。取中后 007f87ad 跳到公共出口。即使 WT 拦掉无法安全落地的轨迹，本次也不继续抽 |
| 高处追击 | 007f8646、007f8689 的追高概率及保持时间均取 +250。取中时 007f865c 起清 +474 起的 20 字节，再写起跳请求并结束。WT 清方向和剩余次数，预演失败也不在同一次请求第二次起跳 |

[四图探针](check-controllers.mjs)里 220010000 首跳为第 186 步。101030001 的 1 号放置从 37 组追 44 组，在 100、180、280、360、460、540、640、720、820 ms 的九次余数为 1、1、1、1、2、1、2、2、0。第九次才提出起跳，同组、同高、无支撑不消耗该次随机数。221022300 检查无普攻半开范围，230030100 的反向起手与固定复查为 10 次计数、1000 ms 后释放和重锁。以上都是 WT 本地种子的可复现样例。原客户端的初始种子与跨实例相关性未证。

### 14–16　浮点常量

062 [007f1f28、007f2ef8、007f2f2d][coeff] 对固定地址执行 `fmul qword ptr`。将 lifted 中误作指令的[数据段][data]按地址和指令长度还原字节，再按小端 double 读取。008ecb30 的 `00 00 00 00 00 00 14 40` 是 5，008ed700 的 `33 33 33 33 33 33 d3 3f` 是 0.3。008ed708 另有 1.5，属于正向输入分支，3 型控制器用负值或零以及独立升力，不额外乘 1.5。008e89d0 跨过了 lifted 保留的指令范围，此处没有读取到其原始值。0.5 有 OpenMS 解释，仍缺 062 独立原值。

### 17、18　特殊目标与回巢

062 的 005da5d5 取得属性编号 666（十六进制），转换为布尔值后写模板 +17c 及 +184，005ce8d7 同处读取。键名未闭合。普通目标的距离判据使用横差绝对值整除 10，纵差绝对值整除 3，和不大于 40。另有 [005d053d][special] 命中特殊对象的分支，[005d5c94][nearest] 在横 ±300、纵 ±100 的矩形中最多收 10 个候选，取距离平方最小者。当前怪与特殊对象不同时还比较两者加权距离，特殊对象不更远且满足几何或阈值时可优先。该对象所属玩法和 WT 对应实体待证，不把特殊窗口用于普通角色。WT 200060000 第 0 号放置到玩家相隔 348 px，连线穿过第 88 号竖直段，目标站在第 177 号地段，超出双向攻击圆仍可锁定而不会起手。该测试仅证明 WT 当前几何表现，未裁定原生视线。

062 [005c3ed4][born] 初始位置涉及怪物对象 +480 和 +488，两者与运动控制器不是同一对象。[005c979e–005c9818][position] 在更新中把 +480/+484 复制至 +488/+48c，再更新前者。因此后者是滚动位置，不能当成永不变化的出生点。公共超时、固定怪和自由怪退出最终调用 [007f73d8][lease] 清目标，没有关联到这组位置或额外恢复。尚无法排除其他入口、地图脚本或服务端指令。未新增禁止回巢的产品规则，HP、MP 仍依[确认范围](../../../decisions/ADR-008-mob-fidelity-scope.md)。

## 定向验证

以下均通过。命令从仓库根执行。仅验证相关字段和模拟分支，未运行整套回归、端到端或设备测试。

```powershell
$d = 'docs/acceptance/evidence/mob-fidelity'
$wt = 'projects/world-travel/dist/mob-candidate-r7/m11'
python -B -X utf8 "$d/check-r8-motion-source.py"
node --test --test-name-pattern='^(walk-only patrol|jump patrol|a blocked jump request|pursuit preserves a near heading)' projects/world-travel/systems/adventure-map/test/mob-ground-control.test.mjs
node "$d/check-controllers.mjs" $wt
node "$d/check-r8-motion.mjs" $wt
node "$d/check-aggro.mjs" $wt
node "$d/check-display.mjs" $wt
node "$d/check-airborne-death.mjs" $wt
node "$d/check-flight.mjs" $wt --installed
```

[g]: https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be
[o]: https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8
[reverse]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00102.c#L5552-L5609
[append]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00104.c#L1700-L1709
[tail]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00104.c#L5720-L5746
[delay]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00102.c#L4947-L4965
[walk]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001fe.c#L346-L450
[jump]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001fe.c#L664-L874
[flag]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00176.c#L3423-L3450
[coeff]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001fc.c#L2848-L4348
[data]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0023b.c#L229-L2044
[position]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L1382-L1425
[acquire]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ce8c6.c
[defs]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d92df.c
[update]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c8974.c
[dispatch]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f7f02.c
[flight]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8875.c
[fixed]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8025.c
[sort]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c6499.c
[lease]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f73d8.c
[special]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d053d.c
[nearest]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d5c94.c
[born]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c3ed4.c
[meta]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-movement-metadata.js
[pose]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L359-L451
[ground]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L459-L614
[omflight]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L155-L358
[respawn]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L634-L681
[osort]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-renderer.js#L251-L261
[flip]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/test/offline-mobs.test.js#L154-L166
