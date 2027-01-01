# 祭台多来源增益、限时移除、帕兹引爆与分裂

对应[复核表](residual-audit.md)第 37、39、40、42 项。以 [079 原档探针](probe-lifecycle.py)核对元数据和动作画面，062 固定到 `e7e4ca75`，OpenMS 固定到 `07994de0`。数字单位、服务器判定和帧边界分开记录。下述采用值均不改写产品伤害公式、击杀奖励或刷新机制。

## 37　同一增益有两个施放者

- 079 祭台 6130104 的 110/1 在 [技能目录](../../../../projects/boss-battle/research/bosses/zakum/skills.json)和 Skill.wz 中都有 effect、mob0 两段初动，均为 8 × 100 ms。mob 图标另占轨道。062 [实例更新](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c8974.c#L326-L360)有按实例保存的延迟效果，具体分支与 110/1 同轨叠加的对应关系未证。[OpenMS 的状态数组](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-skill-status.js#L116-L126)按目标、状态更新，不能推出多个施法者只能有一份初动。
- BB 旧投影只保留同标签最后一条。现在最新一次继续用已有场景节点，其余由[效果实例](../../../../projects/boss-battle/systems/boss-map/boss/effect-tails.mjs)保留各自的施法者、出生代次、施放序号、轨道、起始时刻和坐标。复用原有剪辑。已释放的初动独立播完，后续受益图标仍按目标和增益类型更新。未扩大作用范围或修改数值。
- [同拍对照](audit-buffs.mjs)在 X=0、100 各得两条初动，两个受益者各一枚图标。[宿主测试](../../../../projects/boss-battle/test/monster-lifecycle.test.mjs)另验错开一步、首个来源死亡、失败重试、场景树合法性和两个独立结束点。

## 39　存活超时与击杀分开

| CMS079 的 removeAfter | 模板 | 默认 WT 放置 | 含 M11 的 WT 放置 |
|---|---|---:|---:|
| 360 | 4090000 | 0 | 1 |
| 1200 | 9300101、9410051 | 6 | 6 |
| 1800 | 5090000、6090001、6090003、9500200 至 9500204 | 10 | 12 |
| 字符串 129600 | BB 左鱼 8520000 | 无 | 无 |

上述模板均无 revive 或 selfDestruction。079V5 第三方服务端[统计值](../../../../projects/world-travel/research/result/task055-server-methods.csv#L5263-L5264)与[地图检查入口](../../../../projects/world-travel/research/result/task055-server-methods.csv#L5822-L5823)和生成后继分开。062 [移除分流](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L3277-L3289)没有提供服务器的计时单位。[OpenMS 离线策略](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L25-L39)的重生时钟和保留的 mobTime 也不能替代 removeAfter。作为补证，[Cosmic](https://github.com/P0nk/Cosmic/blob/fec53bc7714dc0f1ae3f50b2986cdf2727e0912a/src/main/java/server/maps/MapleMap.java#L1853-L1871)在出场后按秒换算并对普通超时使用 0，[Bear](https://github.com/maplestory-emulator/GMSv62_bear_v2/blob/3a830e55e19e9eccbddd7d89fd4b21956dae0ea0/src/net/sf/odinms/server/maps/MapleMap.java#L894-L903)直接传原值并使用 3。两者不一致，秒制及原版消失画面仍属推定。

WT 采用秒制。实包这些对象全是地图创建时即存在的地面怪。以此代地图已有的模拟毫秒时钟计算期限，暂停和离图不累计，回到同一快照继续，重新建图重新起算。[内容扩展](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-removal.mjs)核对原模板标记、时间、顺序和放置，并计入地图和深度身份。旧包缺少该字段时保留旧行为。

到期步在移动、玩家攻击和怪物出手之前移除存活个体，清除锁敌、位移、异常、技能、普攻及弹体占用。保留原受击次数，另记 `retirementReason=timeout`。无死亡动作，无新击杀或后继。已在死亡动作中的个体完成死亡流程。快照验证拒绝提前超时、过期仍活着和伪造计数。玩家攻击事务允许同一代合法超时，拒绝借超时修改计数。

BB 左鱼按源档核对字符串再转为整数写进模板。[Q8-4、Q8-7](../../../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md#L141-L144)要求参与战斗的目标归零并播完死亡动作。左鱼仍需击败，达到 129600 秒不移除、不判胜。只在该规则冲突处保留产品行为。

## 40　帕兹 6300004 的阈值

- 079 为 maxHP=38000、selfDestruction.action=1、hp=5000。探针逐帧比较 attack1 与 die1，九帧的尺寸、原点、RGBA 摘要和时长全部相同，均为 8 × 120 + 300 = 1260 ms。只有普通攻击带 480 ms 出手。079V5 [动作和阈值分列](../../../../projects/world-travel/research/result/task055-server-methods.csv#L5247-L5250)，方法表未给出调用顺序。
- 062 [005d5f5c](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L3277-L3289)比较 1，只有大于 1 才进 [005c52ed](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c52ed.c#L18-L31)，其余进 [005c4eb9](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c4eb9.c#L29-L44)。比较值和 079 的 action 没有直接映射证据。[OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L696-L728)明确归零、取消攻击、切换 die1，未给该模板正血量引爆条件。[Cosmic](https://github.com/P0nk/Cosmic/blob/fec53bc7714dc0f1ae3f50b2986cdf2727e0912a/src/main/java/server/maps/MapleMap.java#L1289-L1302)在扣血后比较剩余值小于等于阈值，再按 action 退场，支持阈值触发的推定。
- [BB 实施](../../../../projects/boss-battle/systems/boss-map/boss/combat.mjs)在一次完整正伤命中后，剩余 1 至 5000 时按自爆退场，取消待发动作、停止碰撞，完整播放 die1。直接致死照常处理，接近、MISS 和清场不产生额外攻击。普通攻击仍有自身出手点。没找到另起伤害区的同版依据，未套用水雷与单眼怪的产品爆区。阈值判定顺序及是否另有伤害仍待同版实录。

## 42　帕兹分裂首步

079 的 6400004 为 8 × 100 ms 的 die1 和两个相同的 revive 子槽。062 [首次建立实例](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d6189.c#L26-L46)及[进入分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c3ed4.c#L279-L294)写各自时刻。[OpenMS 初始状态](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L253-L263)动作年龄和帧索引从零开始。三方均未证明原版出生步的可碰、选取或攻击资格。

[BB 同步步骤](../../../../projects/boss-battle/systems/boss-map/boss/boss-runtime.mjs)只推进步初存在的实例。父体死亡满 800 ms 生成两只子体，发布位置和年龄不受槽位遍历顺序影响。保留原接触及选取门槛，下一步才开始推进动作和移动。[正反序复现](audit-split.mjs)中两只均于 5020 ms 在 (0, −300) 出生，年龄和帧号为零，随机状态仍为 123456。另验 200/35 五只父体和十只子体的完整预留、出生前后边界、重复计算和首个移动步。

## 仅运行本专题检查

本轮 [WT 定向检查](check-removal.mjs)通过 r7 默认包的 7 图、9 种、16 个放置，以及 r7 含 M11 包的 10 图、11 种、19 个放置。两包均从临界前两步进入，覆盖冻结帧重算、离图快照、伪造计数和时间、玩家攻击事务以及已有死姿优先。BB 独立 4413 项内容候选通过 5 项测试与两项场景探针。右鱼已死时，左鱼满 129600 秒仍在场，随后击败左鱼并等 1260 ms 才判胜。未用真实时长挂机，未跑完整回归或端到端测试。

参考仓库根目录下的本地构建路径。旧 WT 包可在命令末加 `--derive` 以内存方式附加时间表。BB 需含新提取的 6300004 自爆字段。

```powershell
$d = 'docs/acceptance/evidence/mob-fidelity'
$env:BB_EFFECTS_BUNDLE = 'projects/boss-battle/.work/lifecycle-candidate/final-bundle.json'
python -B -X utf8 "$d/probe-lifecycle.py"
node "$d/audit-buffs.mjs" $env:BB_EFFECTS_BUNDLE
node "$d/audit-split.mjs" $env:BB_EFFECTS_BUNDLE
node --test projects/boss-battle/test/monster-lifecycle.test.mjs
node "$d/check-removal.mjs" projects/world-travel/dist/mob-candidate-r7/wt
node "$d/check-removal.mjs" projects/world-travel/dist/mob-candidate-r7/m11
```
