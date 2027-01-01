# P3、P11 主动索敌、追击和脱战

**本轮结论**　WT 对已核对的 6 个原生模板和水中后继 `7130020` 开放两种索敌条件。普攻几何可达，或玩家与怪物的脚点满足下式时，可以取得目标。

```text
floor(abs(dx) / 10) + floor(abs(dy) / 3) ≤ 40
```

这是从 GMS062 的相邻版本代码得到的候选，WT 已采用。CMS079 能核对主动标记和攻击框，尚无同版证据确认该公式。判定独立于实际施放、相交、命中和伤害。保留 [G45、G47](../../../../projects/world-travel/research/source-of-truth/gaps.csv) 的待证状态。

## CMS079 原档

[定点读取脚本](check-aggro-source.py)核对固定解析器及 `Mob.wz` 摘要 `6d5503fb78ec5a94f9f714d8712ab36b47257ac0b9ad8640e016e10fe67826ec`。从本体的 `info/firstAttack` 读取标记，从画面所属模板的 `attackN/info` 读取类型和范围。这九个样本的 `info` 未见单独的感知距离字段。

| 模板 | 本体主动标记 | 攻击与移动事实 |
|---|---|---|
| 2230108 | 1 | 固定，0 型矩形 (-99,-89) 到 (113,42) |
| 4130102、4230105 | 均为 1 | 固定，1 型圆心 (-40,-54)，半径 200 |
| 4130104、4230122 | 均缺省 | 分别链接前两种食人花，共用攻击画面和范围。不能继承主动标记 |
| 8160000 | 1 | 地面，两次 0 型攻击范围分别为 (-321,-272) 到 (142,2)、(-296,-274) 到 (119,0) |
| 8170000 | 1 | 地面，3 型区域攻击，单格 (-33,-109) 到 (44,4)，起始 -5，共 9 格选 5 格 |
| 8220001 | 1 | 地面，2 型圆心 (-59,-59)，半径 250 |
| 7130020 | 1.0 | `8140555` 的后继。`fly`、`flySpeed=0`、`bodyAttack=1`，无 `attackN`。获取目标后可游向玩家，保留原本的接触行为 |

## GMS062 的条件和边界

使用项目固定提交 [e7e4ca7](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be)。下述地址对应匿名的反编译结果。对象及字段的业务名称均属候选。

1. [005c8974 的更新路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c8974.c#L231-L244)调用 [005ce8c6](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ce8c6.c#L22-L40)。后者有模板 `+0x17c` 条件和特殊对象分支，要求控制器 `+0x18` 有效且 `+0x240` 尚无目标。未证实 `+0x17c` 对应哪个原始字段。
2. [普通目标路径 91–116 行](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ce8c6.c#L91-L116)先尝试 [005cb531](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L120-L183)。其中有逐项检查、矩形镜像和平移。返回零时才走距离分支。[0087a90a](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0087a90a.c#L7-L14)取绝对值，纵差除以 3、横差除以 10 后相加，大于十六进制 28 时返回。同函数 49–89 行还使用相同权重比较其他目标。WT 单玩家只采用几何与加权距离这两个信号。
3. 通过后，[005cc3d9](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cc3d9.c#L11-L16)调用 [007f73d8](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f73d8.c#L12-L25)填写目标和计数，范围为 180000 至 239999。[007f7f02](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f7f02.c#L23-L51)按 0–3 分支调度，在 `+0x244` 为零等条件下消耗计数并清除过期目标。[0 型的 ±1000、±600 矩形](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8025.c#L26-L86)出现在已持有目标、无可用攻击表等条件下，不能据此设定初始索敌范围。

## OpenMS 交叉核对

固定提交 [07994de](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8) 的[离线仇恨准入和衰减](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L474-L543)以本地受击记录为主，地面追击限制在已有路线。此路径没有提供同一个主动索敌门槛。

对[飞行目标更新](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L155-L223)与 [062 的 3 型分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8875.c#L65-L127)可交叉核对 60–119 次目标更新、X 偏移 -120 至 119、Y 偏移 -40 至 39。这里的随机偏移和有效期都发生在已获取目标之后。WT 已在[自由怪追击选点](flight-return.md)中采用这些参数。[飞行分类](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-movement-metadata.js#L1-L19)与 WT 的 `flySpeed=0` 仍能移动相符。

## WT 验证

[决策入口](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs)只允许已核对的地图和本体标记进入主动分支。采用[独立的范围参数](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-policy.mjs)，同样计入新地图的兼容摘要。旧安装沿用 12 秒有效期及 600 px 脱战半径。带 `mobPursuit=1` 的地图采用[共同目标期限和分类型脱战规则](flight-return.md)，仅地面和固定怪保留 WT 连续 2 秒受阻退出。脱战后恢复合法巡逻。强制回巢仍待同版证实。

从仓库根目录执行。第二条命令使用未创建的本地目录，已有同版提取结果时直接使用其路径。

```powershell
python -B -X utf8 docs/acceptance/evidence/mob-fidelity/check-aggro-source.py
python -B -X utf8 docs/acceptance/evidence/mob-fidelity/probe.py --sample-out .work/mob-fidelity-round5-fields
node docs/acceptance/evidence/mob-fidelity/check-aggro.mjs .work/ci222/projects/world-travel/dist/staging/adventure-island .work/mob-fidelity-round5-fields
node --test --test-name-pattern='^(firstAttack truncates|the proactive policy|ground and water-ground|free air/water|stationary targets|blocked gates|lease, strict|free disengage|no firstAttack|actual committed CR-01)' projects/world-travel/systems/adventure-map/test/mob-first-attack.test.mjs projects/world-travel/systems/adventure-map/test/mob-combat-state.test.mjs
```

[七图定点检查](check-aggro.mjs)和 10 条局部测试均通过。使用第 222 版 V3 原有地图与工作区增量，在内存中设置玩家脚点。

- 水平差 409 取得目标，410 不取得。海胆另测纵差 122 与 123，混合偏移 (209,62) 和 (210,62)。前者按分项整数运算得到 40，后者为 41。时间门神在 (280,-180) 超过加权门槛但仍可凭攻击框取得目标。
- 在被动食人花自身坐标放置玩家不会触发主动索敌。出场、保护、无身体框或禁止索敌时不获取。固定海胆在 409 px 处只锁定，不产生超范围普攻，受阻 2 秒后退出。
- 六只水中后继取得同一目标并追逐。相同会话恢复保留目标，另一会话清除目标。目标到期后同一步重新选择巡逻点。玩家离开感知区后返回可重新取得目标。

下一步需同版 079 记录。优先选只有身体接触的 `7130020`，控制同一出生点、朝向、未受击状态和观察时长。将上述每一对边界分别平移并换向，记录首次转向、持续接近与接触时刻，分开测试平台遮挡和离场。若看不到内部目标状态，不能只凭一次游动认定已取得目标。
