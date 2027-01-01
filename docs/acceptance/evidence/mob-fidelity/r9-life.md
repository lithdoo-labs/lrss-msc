# 退场、死亡后继和召唤归属（r9）

承接 [r8](implementation-r8.md) 和 [死亡后继](succession.md)。[本轮探针](check-r9-life-source.py)校验 CMS079 原档、GMS062 e7e4ca7 的指令和 OpenMS 07994de 的记录。新增依据支持当前死亡后继的开放顺序。此次没有改动生命周期逻辑。

## 42　从父体动作末尾到子体解除限制

062 可以从 r8 发现的 −3 分支继续跟到交互入口。

1. [005c428c、005c47b7–4800][entry] 选择 −3。用关联值查找已有实例，查到才把新实例标识写入对方 +3f0 链表，并将新实例 +3d0 置 1。查无关联对象时跳过这段。
2. [005c7601][tail] 每次从 +368 减 30，到期推进 +364 的帧链指针。普通循环回到首帧，非负的临时动作到链尾时把 +340 写为 −1。这说明受动作结束约束，不能用 062 一次减 30 直接换算 079 每帧更新频率。
3. [005d5fd3–6037][release] 在更新后查 +340，大于 −1 时跳过释放。到期从 +3fc 遍历关联标识，仍能查到的实例逐一进入 [005c549f][show]，清掉 +3d0，并对图层调用传入两个 255 的接口。
4. [005d528b 选敌][target]、[005d5a8e 接触][body]、[005cb531 普攻][attack] 都要求 +3d0 为零，各自还有其他条件。这支持在父体动作结束前封闭交互，结束后取消这一道限制。无法由此推出所有 079 后继都走 −3、首次分配对象的时刻、同一拍内各查询先后或仇恨继承。

| 079 父体 | revive 槽 | 079 die1 原始总长 ms | MSC 20 ms 步首次满足 ms |
|---|---|---:|---:|
| 5100001 | 6300001 | 2470 | 2480 |
| 6130201 | 6130202 | 1005 | 1020 |
| 7130102 | 6300002、6130102 | 600 | 600 |
| 8140555 | 7130020 × 6 | 1010 | 1020 |
| 6400004 | 6300004 × 2 | 800 | 800 |

OpenMS [离线死亡流程][offline] 隐藏死亡对象，再按重生计时恢复同体。[服务端待办][om]仍列 revive chains 和技能召唤。保留 WT、BB 满动作后按槽发布、出生步不预推进的实现。BB 正反遍历均在场景时间 5020 ms 出现两只同龄子体，动作年龄和帧号为零。

## 39、40、44 的适用边界

- 062 [005d634c][remove] 读取对象标识和另一个字节，非零分支写 +3c4。更新检查待处理项后，值 1 经 005c4eb9 按 +1f4 数量随机选取 9 起始的动作，较大值经 005c52ed 进入 12。零值走另一条路径。该字节来自客户端收到的退场信息，未证明与 CMS079 的 selfDestruction.action 同值，更无法据此判定超时单位或另起伤害区。6300004 的 attack1 与 die1 九帧像素及时间相同，仍仅普通攻击有 480 ms 出手点。
- 关联链不能直接解释 200/27、200/77 的共享上限、部分生成和父亡清理。WT 两图探针确认三父各三只、剩一席补一只、真实致死仅清所属子体。仍待 079 同版判定。以上保留 [r8 的产品边界](lifecycle-restoration.md)。

## 定向验证

以下通过，未执行完整回归、全量测试或 E2E。

```powershell
$d='docs/acceptance/evidence/mob-fidelity'
$wt='projects/world-travel/dist/mob-candidate-r8/m11'
python -B -X utf8 "$d/check-r9-life-source.py"
python -B -X utf8 "$d/probe-lifecycle.py"
node "$d/check-removal.mjs" $wt
node "$d/check-r8-summons.mjs" $wt
node "$d/audit-split.mjs" projects/boss-battle/.work/mob-candidate-r8/installation-bundle.json
```

[entry]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c3ed4.c
[tail]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c7601.c
[release]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d5ea1.c
[show]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c549f.c
[target]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d528b.c
[body]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d5a8e.c
[attack]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c
[remove]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d634c.c
[offline]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L638-L680
[om]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/server/remaining-work.md#L85
