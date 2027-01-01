# P6、P15　退场前的等待与同位置子体

[接续 r9](r9-life.md)。[原档探针](probe-r10-life.py) 将 079 怪物本体与 200 等级逐槽关联，另检查 062 的查找、摘除和等待队列。按模板号去重计数，召唤和后继的目标统计只算实际被父体引用的等级。全档的一些目标没有对应本体，脚本单列这些编号，不假定其行为。

## 39、40、44　计时器与生成关系

| info/removeAfter 的交集 | CMS079 全档 | MSC 的 233 种模板 |
|---|---:|---:|
| 有该字段 | 135 | 12 |
| 同时有 revive | 25 | 0 |
| 同时有 selfDestruction | 1 | 0 |
| 施放 200 | 8 | 1 |
| 属于 200 子体 | 4 | 0 |
| 属于 revive 子体 | 18 | 0 |

各行独立。唯一有顶层计时且有自爆的全档模板是 9400566。另有 9400547、9400550 在 selfDestruction 内部写 removeAfter=90000，9300166、9300329 在该处写 0。不能把嵌套字段直接当顶层存活期限。全档存在限时子体，所以 WT 以建图时钟计时的做法只对[已接入的初始放置](lifecycle-restoration.md)有依据，未来新增子体需要独立核对出生时点。

产品中唯一带顶层计时器的召唤者为左鱼 8520000，原值是字符串 129600。8500003、8500004、8510100 为 200 直接生成的自爆怪。6300004 则来自 6400004 的两个后继槽。6400004 是产品唯一既被 200 直接生成、又有 revive 的模板，扎昆二、三阶段分别由 200/35 和 200/38 每次引用五个。单批后继需求为十个。这些字段不说明超时会不会触发后继、爆区或清理已生成的子体。

## 42　062 的关联有效期

1. [查找器][lookup] 00430906 把对象基址加 4，再调用 004371d2。−3 的[出生分支][entry]通过它查找关联对象，查不到会跳过挂接。非零[退场路径][remove]从同一偏移取表，005d6407 先加入 +30 队列，005d6471 从 +1c 活动链摘除，005d6480 用原标识调用[按键删除][erase]。004d4bcd 和 004d4be7 分别重链表头或中间节点，004d4bf6 减少计数。因此父体即便尚在播放退场动作，也不保证新来的子体能按原标识找到它。
2. [更新顺序][remove]为 +28、+3c、+50 三个链首。第二段在更新实例后调用 [005c4e5b][gate]。+40c 为零才返回零，有记录时至少返回 1。正值跳过转入 +44 的操作。[记录处理][work]从 +410 取节点，到点才在 005c9501 从 +404 链摘除，[005d1aa2][dec] 对链基址 +8 即 +40c 减一。即使显示截止时间已过，也要等相应节点处理完。
3. 第三段才检查 +340 和释放已登记的子标识。子体已移除时 005d602e 跳过本项，继续下一项。该证据补上了[父体动作尾与 +3d0 开放](r9-life.md)之前的条件，无法换算 079 通用额外延时。[OpenMS 离线死亡][offline] 对开发生成实例在死亡后停用，普通实例按动作时长与重生期限较大者恢复同体，不提供原版父子挂接时刻。

## WT 定向样本

[只读 r9 m11 安装数据](check-r10-life.mjs)。在 230040000、230040100、230040200、230040400 各自同时向全部 8140555 施加终结反应。四图分别 4、11、3、4 个父体。1000 ms 仍无后继，此时保存并新代次读回。1020 ms 原场和读回场同样产生 24、66、18、24 个 7130020。每父六个槽在父体退场点重合，动作年龄均为零，运动种子互异。出生后再读回推进一步没有新增或丢失身份。211040101 直接使用已准入的 200/77 生成同位置两只，终结一只后另一只仍存活，读回保持独立。

只检查终结反应和生成入口之后的状态，无协议回放、全量回归或 E2E。下列两项通过。

```powershell
$d = 'docs/acceptance/evidence/mob-fidelity'
python -B -X utf8 "$d/probe-r10-life.py"
node "$d/check-r10-life.mjs" projects/world-travel/dist/mob-candidate-r9/m11
```

[lookup]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010c.c#L1396-L1397
[entry]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00170.c#L6367-L6387
[remove]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00175.c#L3224-L3729
[erase]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00135.c#L1405-L1452
[gate]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00171.c#L465-L473
[work]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00172.c#L1009-L1156
[dec]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00174.c#L2961-L3070
[offline]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L638-L680
