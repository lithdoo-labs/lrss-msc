# WT 飞行选点与地面索敌复核（r10）

承接 [r9](r9-motion.md)，覆盖 07–18、47。使用锁定版本的 CMS079、GMS062 e7e4ca7 和 OpenMS 07994de。以下首个目标的计数来自 r9 安装数据、WT 本地种子和工作区运行时。未获得 079 实机轨迹。

## 14–16　地形组排列影响巡游目标

| 证据 | 结论 |
|---|---|
| 079 Map.wz 的 foothold 目录原序 | 35 张直接放置图加 230040000 的六只死亡后继，共 36 图 5934 段。在支撑 ID 升序的数据上按层首次出现的次序，再按每层中平台首次出现的次序，可逐项还原本批原档。各组内部段序与旧版相同。 |
| 062 PCOM.dll | [属性读取][read]按数组或链表处理。[链表读取][load]逐条[追加到尾部][append]。[建立枚举器][enum]按已有顺序复制，[取下一项][next]沿链移动。在这些入口没有看到按属性名重新做数值排序。 |
| 062 主程序 | [0085fe71][build] 分层枚举。[00860741–76f][insert] 当组内无段时向 +38 追加组号，向 +3c 当前组追加支撑。[007f8875][roll] 分别对已有组数和组内段数取余，先选组再选段。 |
| OpenMS | [提取器][extract] 使用 Object.entries，数字形式的整数键在 JavaScript 中按数值枚举。[飞行控制器][flight] 按收到的段首次出现顺序建组。支持首次出现规则，同时解释了直接仿照 JS 枚举为何会丢失 079 原始目录顺序。 |

103000104 是直接按支撑 ID 排序也会出错的例子。第 3 层的 61、47 组由 219、220 号支撑引入，仍排在第 4 层的 83 号支撑之前。第 1 层在这张图最后出现。本批原档的匹配结果不外推到未检查的新图。

**落地与兼容。** [控制器](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-flight.mjs) 只在 v2 新抽取巡游组时，把目录下标映射到旧数值表下标。存档的 goalGroup 含义不变。已有目标、组内剩余次数、各随机流、追击偏移和 v1 均保留。原碰撞表不重排。

[原档探针](check-r10-flight.py)和[实包对照](check-r10-flight.mjs)逐段核对原序，34 张图组序不同。用同一初始随机流分别计算数值排序和原档顺序下的首个目标，653 个直接放置中 508 个改变，另有 6 个死亡后继全部改变，共 **514/659**。36 图按旧数值下标构造的存档均可恢复，重新导出一致。新的抽取仍使用同一组随机数。已检查的 35 图没有名含 swim 或 water 的顶层子目录，不能单凭名称排除其他局部介质机制。

## 其他结论

- **11–13、18。** 062 [007f8d64][edge] 的类型 1 在无可继续行走的相邻支撑时比较 008ed788。另一个引用 [0066c906][other] 只是随机区间比较，没有直接给出常数。现有 lifted 数据在该处缺字节，本地 Ghidra 工程仅有八个 DLL。无法借用类型 2 的 20 px。类型 2 越界反向和限期、空中计时、停步直跳均沿用 r9。追查出生平台 +23c、缩期 [007f9482][cap] 和清目标 [007f73d8][lease] 未见到出生坐标的返程或额外恢复。继续待证。
- **17。** [005cd0ad][apply]、[005cd1b5][remove] 的 0x10000000 状态建立和解除时，分别对管理器 +64 调用 [005d0cc5][assign]，写入其 +4，即 [005d053d][special] 比较的 +68。由此能把 [005d5c94][box] 的水平 ±300、垂直 ±100 和最多十个候选限定到 [005ce8c6][acquire] 的特殊实例分支。079V5 [HypnotizeDmg 方法][server] 和 OpenMS [5221009][status]、[怪物间攻击][hypno] 提供相近机制，尚未证明状态位直接对应。普通玩家索敌不能套用该矩形。七图边界与受阻、退出、重进通过。
- **07–10、47。** 本轮改动发生在飞行组选择时。既有往返、缺省时长、出场和自由层级 270100 的证据见 r8、r9。尚无改变动作切换相位、遮挡和同版层值的直接资料。

## 已通过的定向验证

```powershell
$d='docs/acceptance/evidence/mob-fidelity'
$m='projects/world-travel/systems/adventure-map/test'
$wt='projects/world-travel/dist/mob-candidate-r9/m11'
python -B -X utf8 "$d/check-r10-flight.py" $wt
node --test --test-name-pattern='^(v2 roaming|flight samples terrain|v2 flight|flight retains steering)' "$m/mob-flight.test.mjs"
node --test --test-name-pattern='^(jump pursuit caps|higher group)' "$m/mob-ground-control.test.mjs"
node "$d/check-flight.mjs" $wt --installed
node "$d/check-controllers.mjs" $wt
node "$d/check-aggro.mjs" $wt
```

未执行全量测试、完整回归、E2E 或设备验收。

[read]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/pcom/FUN_50c0ace4.c
[load]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/pcom/FUN_50c0ac18.c
[append]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/pcom/FUN_50c0b92b.c
[enum]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/pcom/FUN_50c0b027.c
[next]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/pcom/FUN_50c0bd32.c
[build]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0085fe71.c
[insert]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00217.c#L6625-L6640
[roll]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8875.c
[edge]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8d64.c
[other]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0066c1d7.c
[cap]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f9482.c
[lease]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f73d8.c
[apply]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cd0ad.c
[remove]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cd1b5.c
[assign]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00174.c#L1484-L1512
[special]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d053d.c
[box]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d5c94.c
[acquire]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ce8c6.c
[extract]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/physics-data.js#L86-L112
[flight]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L11-L39
[status]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-skill-status.js
[hypno]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L1081-L1103
[server]: ../../../../projects/world-travel/research/result/task055-server-methods.csv#L2886
