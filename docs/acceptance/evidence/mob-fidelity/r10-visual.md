# R10　怪物起手、震屏、毒雾与出生特效

沿用 [R9](r9-visual.md) 的编号。新改动涉及 01、28、38、43。复算使用 [079 三个原档与解析器、062 指令和 OpenMS 固定版本核对脚本](check-r8-visual-source.py)。文中地址均可在 [062 仓库][gms] 的 `src/lifted/msmain`、`src/c` 和 `docs/classes/GMSv62_vtables.csv` 对照。079 原档能确定资源及字段，跨版本运行机制仍需同版实录验证。

## 28　祭台震屏衰减时钟

- 079 的 8800009、8800010 仍按 attack1 的 1660、800 ms 触发。上轮确认了振幅 30、每次乘 0.85、低于 1 复位和 1500 ms 截止，未能确认每次更新的间隔。
- 062 的 00825d2a 将应用实例写到 00973cd8。008265df 调 00827a0e，00827a6b 调当前场景的虚表首项，00827a72 将实例 +0x18 加 0x1e，若仍落后则继续循环。007d1e08 读取的正是这份 +0x18。场景虚表 008ea854 等首项为 004eb96a。004eb987 调 0083057d，008305cc 更新怪物，00830648–00830650 取 0097810c 并调首项。00427202、00427383 和虚表 008e8a24 对应 00428eb4。它在 00428ec6 读取上述时钟，00428eef 跳过刚触发的这一步，随后每次更新最多衰减一次。由此可把震屏衰减定位到场景的 **30 ms** 步长。[OpenMS 物理时钟][clock]也使用 30 ms，未查到独立的双臂震屏实现。
- [BB 投影](../../../../projects/boss-battle/systems/boss-map/boss/altar-quake.mjs)从触发点起取 `floor(经过毫秒 / 30)`。0–29 ms 取原镜头，30–59 ms 持有第一次偏移，630 ms 第 21 次衰减后复位。MSC 的 20 ms 模拟步首次可见在 40 ms，首次观察到提前复位在 640 ms。随机偏移按触发时刻和该次序号派生，重试、合帧、暂停不会多抽。新震屏重置起点，胜利和无触发记录的场景返回原镜头，1500 ms 清状态。战斗模拟步、伤害和跳避沿用现有规则。原随机序列和设备体感仍待验。

## 01、38　透明度端点和插值

079 三核 attack1/effect0 的第二帧 400 ms 从 0 到 255，第三帧 200 ms 从 212 到 64。131 的 1、3、5、7 级合计 44 组雾片均为两帧，组内两帧等长，透明度为 128→255→128。旧投影中，BB 附加特效按四舍五入，BB 雾片未写出变化的透明度，WT 的部分共享位图也缺少帧透明度信息。

062 的 0042ea7d 读取时长以及两对起止属性，Gr2D 5040ba25 把起止透明度交给向量。Shape2D 5140809f 的 5140812e、5140813c 先做带符号整除再加起值，与 [OpenMS 的帧核验][frames]和[求值器核验][motion]相符。改用 `a0 + trunc((a1 − a0) × 帧内毫秒 / 帧时长)`。BB 三核附加轨和出生轨按原帧端点计算。[怪物毒雾](../../../../src/presentation/projection/mist-layout.mjs)独立按两帧周期取样，WT 新版地图和 BB 的逐片投影共用，角色施法及伤害区未改。首显、上升半程、峰值、下降半程、回环依次为 128、191、255、192、128。

三核 Chromium 定点在主延迟后 1100、1300、1320、1500 ms 读到透明度 121、248、205、72，缩放 100%、100%、115%、385%。三核命中时刻仍为 2120、1320、1320。雾片原始系数字节、同层相对顺序、079 同版像素与三核设备实听仍待证。

## 43　出生轨的缺省时长和死亡边界

079 的 Summon.img/1 没有父延迟，四帧均缺 delay。5 号父延迟 660，12×90 ms。6 号父延迟 800，8×100 ms。062 的出生调用 005c8fd6→0042b613→0042e3f0→0042e5bf→0042ea7d 进入逐帧插入。0042ea8d 压入缺省 0x78，0042ea95 选 0x474，0042eae0 调 00412550，属性缺失时使用所传缺省值，0042ed26–0042ed67 送入画布接口。[OpenMS 的逐帧属性取证][frames]明确记录 delay 的缺省值为 120 ms。1 号改为 4×120 共 480 ms。这里的帧延迟与[输入时刻、父延迟的区别](r9-visual.md#43-的两种时刻)分开处理，1 号即时，5、6 号在 MSC 20 ms 步长下仍于 680、820 ms 首显。

005c8fcf 通过 00424e82 取全局管理器，0042b770→00427af9 将图层挂入其 +0x30 列表。00429259→0043449b 遍历该列表，004344d8 调 00432a57 查询图层 +0x114，零值才经 004344e4 移除。这条清理路径按图层状态工作。结合已查明的单次位置采样，支持已发出生特效在子体进入死亡姿势后继续播放。

| 宿主 | 落地与验证 |
| --- | --- |
| WT | [原始目录校验之后](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-display.mjs)仅为新版 8220001 的 200/77 补 1 号时长，保留 sourceDelay 缺值。派生计划及快照标识随时长更新。079 两个子体 5100000、4230116 的死亡姿势分别为 810、1140 ms，均超过对应出生轨 480、800 ms。[投影](../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs)比较特效年龄和死亡动作年龄，严格早于致死时刻发出的轨可在原位置播完，无需持久化新状态。发出前及同拍致死不补播。父亡清子体、离场读档不重放的规则不变。 |
| BB | [构建器](../../../../projects/boss-battle/scripts/monster-effects.mjs)对 1 号补 120 ms。复用 r9 包时，[定点重编助手](refresh-r10-birth.mjs)用原 PNG 引用重编 220080001 和 230040420 中的 6 槽。祭台 5 号 11 槽不改。17 槽验证实际子体、位置、换帧、子体死亡后已发尾轨和截止。胜利清理和未发取消保持。 |

OpenMS 的离线初始动作不能确认 079 传入的出生时间。子体消失后同版画面、同拍致死顺序及原服输入值仍待证。

## 其他条目

| 编号 | 复核结果 |
| --- | --- |
| 02、04 | 沿用[已落地的索引顺序](r9-attacks.md)，BB 列支撑、接缝和过期通过。079 原始分布待证。 |
| 03、05 | 079 父轨参数及逐帧无覆盖、062 相对向量与透明度目标、OpenMS 整数插值的依据仍成立。30 ms 更新可影响调度器观察到某一批的时点，未证明需把每粒的图形时钟改成 30 ms。保留四批和粒龄、移动、透明度，实际 079 同拍打断与 0x5ec 实名待证。 |
| 06 | 005c7d31、005c7d53 和 0067c0d4、0067c0f6 是两组相同阈值比较。固定版 lifted 数据在 008ecb42 后跳到 008ecb60，中间 008ecb50 的数值仍不可直接读取。保留截断目标后求初角、右正左负及 200 ms 周期。双向验证显式设置施法者和目标方向，避免攻击框双向重合时把原朝向误判为朝向错误。 |
| 37 | 079 110/1 两轨各 8×100，062 管理器可登记多个图层，OpenMS 按受益者维护状态。并发与错峰通过，同帧层次仍待证。 |

## 局部复算

WT 使用 r9 只读地图与当前准入、运行时代码，BB 使用 r10 候选内容和当前运行时。以下定点脚本均通过。BB 两个测试文件按名称分组共 11 条。未运行全量回归、E2E 或 079 原客户端。

```powershell
$d='docs/acceptance/evidence/mob-fidelity'
$wt='projects/world-travel/dist/mob-candidate-r9/m11'
$env:BB_EFFECTS_BUNDLE=$bb='projects/boss-battle/.work/mob-candidate-r10/installation-bundle.json'
python -B -X utf8 "$d/check-r8-visual-source.py"
node --test --test-name-pattern='^(01|02|03|43) ' projects/boss-battle/test/monster-effects.test.mjs
node --test --test-name-pattern='^altar (8800009|8800010|tremble)' projects/boss-battle/test/altar-ground-attack.test.mjs
node "$d/check-altar-quake.mjs" $bb
node "$d/check-r8-core.mjs" $bb
node "$d/check-r8-summons.mjs" $wt
node "$d/check-combat-aim.mjs" $wt $bb
node "$d/check-wt-tracks.mjs" $wt
node "$d/audit-buffs.mjs" $bb
```

[gms]: https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be
[clock]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/physics-evidence.md#L12-L20
[frames]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/client-evidence.md#L144-L154
[motion]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/asset-evidence.md#L164-L182
