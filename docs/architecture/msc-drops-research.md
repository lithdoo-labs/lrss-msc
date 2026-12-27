# MSC 掉落与拾取考证 · 第一阶段

**范围**　[任务书](msc-drops-research-task.md) D1–D6，World Travel（WT）与 Boss Battle（BB）。项目基线 `849297f356e768f341c26675a5d310d427c3906c`。已核对静态资料、重新提取 079 资源元数据、运行固定版 OpenMS 的掉落模块。未运行原版客户端，未改游戏逻辑。下文的推荐值供实现评审，不能视为 079 实机测量。

**首版建议**　四种随机物品保留钱币类的画面、动作和声音。物品类型由产品指定的随机结果决定，运动模式、所有权和可拾取状态独立处理。场景中保留地面点，绘制和拾取判定使用扣过半幅图高的落点中心。West／C 先判断能否解异常，再决定是否拾取。手动拾取优先参照 062 的窄矩形和先到顺序。没有实际金额，不生成货币到账提示。

[079 逐帧与声音摘要](../acceptance/evidence/msc-drops/cms079.json) · [输入与边界结果](../acceptance/evidence/msc-drops/comparisons.json) · [301 行逐时刻记录](../acceptance/evidence/msc-drops/motion.csv) · [复验方法](#复验方法)

![铜币画布的地面与中心点、落地运动、移动拾取和声音边界](../acceptance/evidence/msc-drops/motion.svg)

## 证据边界

| 依据 | 本次可复核的范围 |
|---|---|
| CMS079 | [归档](../../source-assets/cms079/manifest.json)与[解析器](../../projects/world-travel/scripts/source-build/reviewed-pins.json)逐项验 SHA-256。独立核对两份 WZ、23 份解析器文件和台账 EV-82、EV-85。[G09](../../projects/world-travel/research/source-of-truth/gaps.csv#L10)及 [C-097 至 C-099](../../projects/world-travel/research/source-of-truth/claims.csv#L98-L100)可用于排序。[G49](../../projects/world-travel/research/source-of-truth/gaps.csv#L50)仍缺怪物奖励发放边界。 |
| GMS062-RECOMP-REFERENCE | [固定提交](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be)的 [PROGRESS](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv#L7628-L7644) 将拾取选择、时长、货币帧装配列为 RAW-src，生成、运动、移除、拾取动画含 RAW-draft。以下按 lifted 中的地址、参数及条件复核。未取得可匹配的完整数据段，浮点常量和间接调用的名称有缺口。 |
| OPENMS-REFERENCE | [固定提交](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8)的[运动研究笔记](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/drop-motion.md)与实际调用分开复核。该笔记对应另一个样本，固定检出不含所引的 `docs/ghidra-drop-motion/`、`docs/ghidra-client-corrections/` 原始导出。本文实测指直接调用 JS 模块，无网络、无持久存档。 |
| PRODUCT-DECISION | 以[对齐规范](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)区分版本。只有台账闭合的对应行为标为 `CMS079-PROVEN`。下文跨版本建议均待采用，用户确定的约定见任务书 P1–P4。 |

本机 079 安装样本只读摘要为 `5d280cf1c5663e925104736e73e5715a5a529d25420babf410cc411b37940f4d`。未取得可重放的 079 掉落实机轨迹。下表按资料分开回答同一问题。

| 题号 | 079 | 062 | OpenMS | 对 MSC 的建议 |
|---|---|---|---|---|
| D1 | 16 帧、尺寸和 origin，未写 delay | 分类后显式插帧，普通物品另有旋转 | 资源工具列出相同帧长，绘制时按当前帧居中 | 按类型选动画，保留首帧长停顿 |
| D2 | 历史方法有两个位置参数，具体分布未证 | 分开读出起落点与延迟，可覆盖起点 | 批量按序号错开，单次敛财传 0 | 接受独立起落点，按来源决定散开策略 |
| D3 | 同一排序空间，掉落基数 29999 | 30 ms 步进、两段水平移动、落差分支 | 可复现公式，180 秒属离线策略 | 独立运动时钟，按落点地形排序 |
| D4 | 无已闭合拾取范围 | 比较落点中心，找到首件即返回 | 距地面点最近，范围更大 | 选 062，右下边界单列假设 |
| D5 | 没有相应动画时间轨迹 | 700 ms 整数插值，后段渐隐 | 独立计算与实际模块逐点相符 | 成功后飞向实时角色，消耗只发生一次 |
| D6 | 两个 Game 声音资源 | 出现、移除路径分开，共用掉落限频 | 触发条件可测，声音名称明确 | 出现时限频，成功拾取独立播放 |

## D1　四种物品怎么画

079 路径为 `Item.wz/Special/0900.img/<ID>/iconRaw/0…3`。直接画布，无 UOL，四组每帧仅含 `origin` 属性，像素 alpha 范围都是 0–255。尺寸按宽 × 高列出，位置为 WZ 原点。下表最后一列来自 062 和 OpenMS。

| ID 与外观 | 帧 0 | 帧 1 | 帧 2 | 帧 3 | 建议帧长和一轮总时长（ms） |
|---|---|---|---|---|---|
| 09000000 铜币 | 23×24 (−5,28) | 25×24 (−4,28) | 23×24 (−5,28) | 5×24 (−14,28) | 80 / 80 / 80 / 80，共 320 |
| 09000001 金币 | 23×24 (−5,28) | 25×24 (−4,28) | 23×24 (−5,28) | 5×24 (−14,28) | 80 / 80 / 80 / 80，共 320 |
| 09000002 钞票 | 31×30 (−1,32) | 32×30 (−1,31) | 33×30 (−1,29) | 32×30 (−1,31) | 200 / 200 / 200 / 200，共 800 |
| 09000003 金袋 | 32×31 (0,32) | 32×31 (0,32) | 32×31 (0,32) | 32×31 (0,32) | 4000 / 120 / 120 / 120，共 4360 |

[062 的分类](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L5052-L5097)以 50、100、1000 分档。[分流](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L4053-L4068)将货币交给 `004CB9C6`，另一路有 300 ms 周期参数。[插帧分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L5287-L6655)中的金袋首帧见 `004CBAB8`，后三帧见 `004CBC10 / 004CBD65 / 004CBEF0`。钞票和硬币分别见 `004CC0F8`、`004CC6EB`。[OpenMS 延时表](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/drop-data.js#L9-L15)相符。P3 只替换分类输入，四种物品按 0→1→2→3 循环，不给它们再叠加普通物品的自转。建议从首次可见起连续计时，落地与拾取不重置帧，首帧绝对相位尚待 079 录屏确认。

**坐标约定**　X 向右，Y 向下。地面点 G 是未扣图高的脚底坐标。取首帧半高 h，铜币、金币为 12，钞票、金袋为 15。保存的中心落点 C 为 `(Gx, Gy−h)`。绘制当前帧左上角等于当前中心减去当帧宽高的一半，向零截断半宽和半高。[062 扣半高](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L3862-L3891)、[负半尺寸](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L3975-L3986)和 [OpenMS 帧中心](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-artwork.js#L31-L40)支持该处理。不能再额外减一遍 WZ 原点。

在 G = (100,120) 且未悬浮时，铜币首帧中心 (100,108)，左上 (89,96)，对应原图原点 (84,124)。第 3 帧只有 5 px 宽，左上移到 (98,96)，中心不动。金袋首帧中心 (100,105)，左上 (84,90)，31 px 的奇数高度要保留取整差异。

## D2　从哪里抛出，落到哪里

- 079 的[历史方法索引](../../projects/world-travel/research/result/task055-server-methods.csv#L6757)和[写入顺序](../../projects/world-travel/research/result/atlas/WAVE16-S2C-WRITE-SEQ.csv#L38)区分 `dropto` 与 `dropfrom`，不能据此计算掉落概率、间距或延迟。
- [062 生成](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L3395-L3529)读取目标点，附近查地形用于层级。模式 0、1、3 另读起点和延迟，若来源对象仍能定位，可以使用对象的位置。模式 2 走[直接落地](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L4106-L4109)。`+0x1D` 可拾取标记与运动状态分离，模式 1、2 可置位，既有对象收到确认也可置位。
- [OpenMS 地形查询](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-rules.js#L108-L139)在目标 X 上查从左至右、覆盖该 X 的线段，按斜率插值，取符合 `Y ≥ 起点Y−85` 的最小 Y。首件无支撑时拒绝，后续无支撑时复用首件落点。这是离线落点策略，85 px 不是 079 已证上限。

| 实验，起点均为 (0,120) | 实际输出，按生成顺序 |
|---|---|
| 平地批量调用 `placeDrop`，索引 0…5 | X = 0、25、−25、50、−50、75，Y 均 120 |
| 同一静止怪物连续六次调用 [spawnPickpocket](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-system.js#L977-L1005) | 六次索引均为 0，六件都落在 (0,120) |
| 斜坡 (−50,100) 至 (50,140) | (0,120)、(25,130)、(−25,110)、(50,140) |
| 短平台 X ∈ [−10,10]，三件 | 后两件回到首件，三件都在 (0,120) |
| 本层 Y=120，另有上层 Y=35 或 34 | 高 85 px 选上层，高 86 px 选本层。仅有 Y=34 时无落点 |

**建议**　MSC 接受起点、落点、支撑平台和可见延迟这几项独立输入。缺少外部落点时可先采用上述离线算法。连续敛财的展开方式留给第二阶段，D2 的对照不代表敛财必定重叠或每 120 ms 散开。普通掉落样例不新增杀怪奖励。

## D3　运动、消失与遮挡

**时间和分支**　[062 更新函数](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L2399-L2529)和[飞行分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L2700-L2953)区分等待、上抛、补落、悬浮。当前时间必须严格超过预定出现时间。飞行及补落各自以 30 ms 加龄，飞行的水平转折参数为 500 ms。下层落点会进入补落并重置局部年龄。对照[时长函数](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L4489-L4533)，下列浮点数值按 [OpenMS 运动代码](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-motion.js#L21-L117)复算。

用 S、G 表示原始起落点，u 从首次可见起计毫秒，t = u / 1000。T 向零截断。R 对非负值取 T(v+0.5)，对负值取 T(v−0.499999999)。正常物品取 s=1、V=400 px/s、a=100。仅当[所有权类型等于 3](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L4215-L4242)时有另一套参数，参考值 s=1.8、V=720、a=180。生成模式 3 是另一字段。物品能被引爆本身不足以选择高抛。

```text
若 Sy ≤ Gy    D = T(1000s)
若 Sy > Gy    D = T(min(1000s, 500s + 30 × (T(√(2.5 × (Gy+a−Sy))) + 1)))
水平前段      p = min(1, u/500)
水平后段      q = 0 (u ≤ 500)，否则 min(1, (u−500)/(D−500))
飞行          X = R(Sx + (Gx−Sx) × (p+q)/2)
              中心 Y = R(Sy − Vt + 400t²) − h
```

- 根号内为负时，参考模块拒绝该落点。第一次达到 D 的采样上，同高或高台直接吸附 C。低台先切换状态，X 固定到 Gx，下一拍起以重新计时的 t 取 `R(Sy + Vt)−h`，碰地吸附 C。OpenMS 的舍入在扣半高前完成，062 已先减半高，跨 Y=0 的半像素边界应留作差分样例。
- 悬浮第 n 拍取 `T(Gy−h + 3×sin(n×0.0942477))`，仅改变绘制中心。名义振幅 3 px，周期约 2 秒，整数投影不保证上下对称。游戏暂停时建议冻结，切图清除旧图临时物品。
- [OpenMS 离线时钟](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-system.js#L422-L474)把每次输入的余数带到下次。MSC 保留 20 ms 模拟步，用累计余数驱动 30 ms 采样。下表的 20 ms 列按独立样例从零对齐取上界。额外延迟为 0 或 10 ms，两个时钟每 60 ms 对齐。另用真实 20 ms 输入测得同高首显 40、落地 1060 ms。不能把每个 30 ms 步骤都向上取成 40 ms。
- 贴图延时、声音和拾取曲线保留自己的时间基准。需要顺滑绘制时可参考 [OpenMS 在线插值](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/online/drop-presentation-motion.js#L151-L179)。插值不得改变落地资格或生成额外声音。

| 固定输入，起点 (0,120) | 参数 D | OpenMS 首显 → 落地（ms） | 对齐到 20 ms | 转折核对 |
|---|---:|---|---|---|
| 铜币 → (25,120) | 1000 | 30 → 1050 | 40 → 1060 | 510、540 ms 中心 Y 都为 8，较初始抬高 100 |
| 金币 → (−25,35) | 710 | 30 → 750 | 40 → 760 | 第 24 个飞行采样达到 720 ms |
| 钞票 → (50,180) | 1000 | 30 → 1200 | 40 → 1200 | 1050 ms 进入补落，中心 Y=113，1200 ms 到 165 |
| 金袋 → (−25,120) | 1000 | 30 → 1050 | 40 → 1060 | 同一初速，半高 15 |
| 金袋，强制类型 3 作对照 → (25,120) | 1800 | 30 → 1830 | 40 → 1840 | 专项对照，不将其用作敛财默认 |

**退出场景**　[062 未确认对象清理](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L2664-L2674)在标记未置位且已落地或超过 3000 ms 时处理。[OpenMS 离线规则](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-rules.js#L4-L18)实测普通对象 179970 ms 仍在、180000 ms 移除，无超时音。特殊丢弃对照在 30、540、1020 ms 的 alpha 分别为 255、124、2，1050 ms 清除。062 [移除路径](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L4721-L4911)有 1000 参数，普通到期是否渐隐、怎样渐隐仍需确认。暂以 180 秒作为可替换的离线清理策略，避免给可拾取物品套用丢弃淡出。

**图层**　`CMS079-PROVEN` 覆盖 G09 的共享排序和比较器。[EV-85 的 0050ED69–0050ED80](../../projects/world-travel/research/result/stage-readiness/forensics/T086-G08-KEY-SITES-DISASM.txt#L47-L56)有完整算式。按 [T086 的类型归类](../../projects/world-travel/research/result/stage-readiness/T086-STATIC-GAP-CLOSURE-REPORT.md#L142)结合 C-099 修正基数，得到下式。T086 旧文的 −2³¹ 有误。

```text
K = −1073741824 + 29999 + 10 × (3000 × layer − platform)
```

[062 的 004CAB9A](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L3896-L3905)与 [OpenMS 地形层级](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/online/scene.js#L323-L329)也出现 29999。以 [MSC 当前排序](../../src/content/map/world-order.mjs#L36-L46)为准，同一层和平台上，怪物 29991、人物 29992 或 29997、NPC 29995 的主键都小于掉落物。更高前景仍能遮住它。建议按落点平台绑定，保留同键先后和无平台时的专门测试，不用屏幕顶层特效模拟。079 整段飞行是否一直绑定落点未单独闭合。

## D4　手动拾取的准入和顺序

[062 玩家输入](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L2769-L2790)经多项状态检查后在 `007A61E8` 调用 [004C92F7](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L1816-L1941)。这里有三种不同计时。

1. [004BECBC](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0012f.c#L4304-L4328)接受 30 ms 的共享操作检查。不能由此推定按住键每 30 ms 捡一件。
2. 对满足来源条件的物品，出现后的前 15000 ms 会检查归属，类型 0 和 1 在不同身份字段上比较。OpenMS [在线](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/online/scene-drops.js#L41-L49)有本人、队伍、保护期逻辑，[离线](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-system.js#L477-L535)则只选本人。首版只涉及自己的掉落，无需引入多人规则。
3. `+0x1D` 必须有效、状态 `+0x48` 必须为 3、同一件上次请求距今至少 3000 ms。[初值](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L4235-L4242)是当前时间减 3000，发送后才更新。故首次落地不另等 3 秒，其他物品也不受这个计时约束。

**位置与选择**　062 从角色坐标 P 构造 `[Px−25, Py−50, Px+25, Py+10]`，取物品 `+0x74 / +0x68` 即保存的 C。矩形检查 `004C9421` 调间接函数 `[0097B57C]`，是否右、下边界开区间尚缺直接证据。以下按左上闭、右下开推演。匹配后调用 `00834895` 并返回，没有最近距离排序。[尾部插入](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00133.c#L1472-L1498)和遍历支持按入场顺序优先，建议用生成序号避免回收槽改变顺序。

| 对照，Δ = 地面点 G − 角色 P | 062 候选，按整数坐标推演 | OpenMS 离线实测 |
|---|---|---|
| ΔX | −25 至 +24 | −40 至 +40 |
| 铜币、金币 ΔY | −38 至 +21 | −60 至 +60 |
| 钞票、金袋 ΔY | −35 至 +24 | −60 至 +60 |
| 先落 X=20，后落 X=−5，玩家 X=0 | 第 1 件 | 第 2 件 |
| 同距 ±15 | 先入场的合格对象 | 先遍历的合格槽 |

[边界记录](../acceptance/evidence/msc-drops/comparisons.json)中的 `062halfOpen*` 是推演，`OpenMS` 为模块测量。未见此 062 选择函数比较平台 ID。建议先按中心矩形判断，不另加同平台规则。角色腾空、隐身或强控时上游能否发请求仍待识别，不把“掉落物已落地”误用成“玩家必须站地”。

**输入与一致性**　[OpenMS UI](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/ui/game-ui.js#L1708)对绑定过滤 repeat。062 的上游长按重复频率未证。建议一次新按下最多取一件，保留本项目原有解除语义。按同一模拟时刻先读取 [canCleanse](../../src/simulation/actor/ailments.mjs#L14-L23)，已到解除时间且仍有效的异常优先，全部尚不可解除或已过期才进入拾取。BB 祭坛与其他地图的[输入入口](../../projects/boss-battle/systems/boss-map/subsystem.mjs#L231-L232)需区分，WT 正式配置和[旧变身模式](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs#L9)需分开。

成功后立即退出可拾取集合，展示可继续。样例中保存中再请求返回 `pickup-busy`，成功后即使第一件仍在飞也能拾取下一件。空地返回 `nothing-nearby`，模拟提交失败回到落地状态。未来同拍 C/V、暂停、换图、死亡和回滚须保证同一 ID 只消耗一次，失败不播声，不把旧地图物品带入新地图。同拍键序属于产品待决项。

## D5　拾取飞行

[062 移除处理](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L4637-L4658)从 `+0x68` 取保存的落点向量，经过 [00427E4D 入队](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00109.c#L5890-L5925)与 [00434687 更新](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010d.c#L1079-L1104)，抵达 [004304EA](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_0010c.c#L1042-L1240)。该处读目标当前位置、减半高，用已经过去的毫秒数作有符号整数运算。目标丢失或 u ≥ 700 即退出。

```text
u = 自拾取成功起的毫秒，0 ≤ u < 700
A = 保存的落点中心 C，不含悬浮偏移
B = (角色当前 X, 角色当前 Y − T(当前角色高度 / 2))
L(a,b) = T(((700−u) × a + u × b) / 700)
X = L(Ax,Bx)
Y = L(Ay,By) − 40 + T((u−350)² × 160 / 490000)
alpha = 255                                  当 u ≤ 420
alpha = 255 + T((420−u) × 192 / 280)         当 420 < u < 700
```

在 350 ms 时相对于插值线向上偏 40 px，实际最高点还受人物移动和高度影响。062 分支在 420 ms 后开始衰减，整数截断使 421 ms 仍为 255，422 ms 为 254。699 ms 为 64，700 ms 移除。末尾不补淡到 0 的帧。

**可复验样例**　铜币 G=(0,120)，在生成后 1320 ms 成功拾取。前一瞬悬浮中心 Y=110，起飞立即回到 108。静止人物脚底 (20,120)，高度 64。移动组只在拾取后 360 ms 起改为 (70,100)，高度 48。

| 拾取后 ms | 静止中心 | 移动中心 | alpha |
|---:|---|---|---:|
| 0 | (0,108) | (0,108) | 255 |
| 180 | (5,71) | (5,71) | 255 |
| 360 | (10,57) | (36,51) | 255 |
| 420 | (12,57) | (42,49) | 255 |
| 450 | (12,58) | (45,50) | 235 |
| 600 | (17,70) | (60,60) | 132 |
| 690 | (19,85) | (69,73) | 70 |

两组共 48 个可见采样点逐点比对 062 算式和 [OpenMS collectDrop、dropDrawY](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-motion.js#L118-L152)。[离线循环](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-system.js#L468-L475)每 30 ms 才判断一次，样例在 720 ms 观察到移除。[在线绘制](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/online/scene-drops.js#L75-L119)直接用经过时间。建议 MSC 按实际经过时间在 700 ms 截止，使用角色当前身体画布高度，避免使用攻击特效或名牌外框。079 对装备、姿态参与高度计算的精确范围仍缺实测。

**反馈**　可观察到的成功反馈为起飞、声音、消失。OpenMS 有真实入账及失败原因，本项目 P3 取消金额，只保留有依据的非金额反馈。空按或被拒不取物、不播拾取成功声。未找到 079 对应场景的非金额提示原文，暂不添加自拟提示。

## D6　声音事件

| 079 原件 | WZ 标称长度 | 字节数 | 推荐触发条件 |
|---|---:|---:|---|
| `Sound.wz/Game.img/DropItem` | 367 ms | 1326 | 普通生成首次可见，整批共享限频 |
| `Sound.wz/Game.img/PickUpItem` | 1036 ms | 3354 | 本人成功拾取开始时，每次成功独立一声 |

- [062 出现分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L3115-L3150)限定生成模式 1，`now − [009791B4] > 300` 才查字符串 `0x4E0` 并更新共用时间。多物品共享一个时钟，没有落地重播。062 是全局位置，跨图重置点未证。OpenMS 每场景初始化为负无穷，[服务端出现通知](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/server/src/field-drops.js#L109-L123)也要求严格大于 300 ms。建议每张图第一声可播，用模拟时间计算差值。
- [062 的 007D3C48](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001f4.c#L5575-L5631)根据玩家与声音源的坐标差计算播放参数，近端 100、远端或角色缺失时 40，中间分支做乘减取整。距离阈值和中间系数的数据值未取到，不能据此指定衰减半径或直接换算为浏览器音量。
- [062 拾取分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00132.c#L4684-L4698)比对移除事件中的拾取者与本地身份，查相邻字符串 `0x4E1` 并传入 100。062 两项字符串到资源名称的映射由 079 节点和 [OpenMS 成功回调](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-system.js#L561-L624)交叉支持，未直接恢复 062 字符串表。拾取不借用掉落的 300 ms 限频。

| 独立场景 | 实测模块回调，时间为场景 ms |
|---|---|
| 生成一件，同高 1050 落地，1320 成功拾取 | 30 DropItem，1320 PickUpItem，落地与飞行结束均无声 |
| 六件同拍出现 | 30 仅一次 DropItem |
| 三件分别在 30、330、360 出现 | 30、360 播放。330 因间隔等于 300 静音，静音不刷新时钟 |
| 同一模拟时刻先后成功拾两件 | 1050 两次 PickUpItem，夹在中间的忙碌请求无声 |
| 模拟提交失败、空地、特殊丢弃、普通到期 | 均无新增成功音，特殊丢弃也无普通出现音 |

本次计数来自声音事件，未做 079 混音录制。MSC 应在状态提交成功后发出一次事件，场景重试、重复投影和回滚不再发声。资源时长不能作为限频时长。

## 差异与后续复核

| 类别 | 本轮界限 | 最有用的补证 |
|---|---|---|
| P1、P3 | 两游戏共享掉落。保留四种外观，无真实金额。随机权重、选物排序和伤害不在本批决定 | 第二阶段再看敛财、引爆实际消费字段 |
| P2、P4 | 组合键约定不改变物品运动。C 的解除优先级确定，长按频率、C/V 同拍顺序未定 | 同版输入记录，角色在边界处长按、转身、跳跃和持有状态时的行为 |
| 079 生成与拾取 | 查过台账、EV-85、方法索引和相关历史写入记录。缺同版连续掉落位置、存续、拾取边界和完整目标高度读法 | 有版本依据的连续掉落与拾取轨迹，特别是右下压线、两层相邻和运动中拾取 |
| 062 数据与声音 | 指令可复查，部分浮点数、间接矩形函数及声音名称只能交叉推断 | 匹配版本的相关只读数据或同场景测量。逐项比较首显、负坐标、淡出和音量 |
| 工程限制 | [双产品 CI](../../.github/workflows/pwa-ci.yml#L48-L49)的 LFS 拉取和检查列表均未含 `Item.wz`。本地归档有效 | 后续若从 WZ 构建，需要同时补拉取和校验。本轮没有变动构建、运行时或安装包 |

## 复验方法

在仓库根目录使用 Python 3.11 以上、已有 WZ 依赖和支持 ES 模块的 Node。本轮为 Python 3.12.10、Node 24.19.0。按[固定版本说明](../../projects/world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)准备只读检出，默认位置如下，可改成主工作区的对应目录。

```powershell
python -B -X utf8 docs/acceptance/evidence/msc-drops/verify.py --references .work/references --parser .work/tools/wz-python
```

[复核脚本](../acceptance/evidence/msc-drops/verify.py)默认只读，校验两份参考提交和干净状态、079 输入、解析器和四份研究输出，`--write` 才刷新本目录结果。062 的控制流结论以正文定位手工复核，脚本不执行 062 指令。[参考探针](../acceptance/evidence/msc-drops/sample-openms.mjs)直接调用 OpenMS 的运动、选取和拾取模块。测试存储仅驻内存，为满足外部模块入参传入固定占位数量 1，不建立产品钱包。视觉半高取自 079，图表由[制图脚本](../acceptance/evidence/msc-drops/chart.py)从 CSV 绘制，不包含原始素材。

CSV 中 `ms` 对掉落从生成计，对拾取从确认成功重新计时。`ceil20Ms` 是从同一零点对齐 MSC 步长的推算。`phaseMs` 是当前状态年龄，`centerY` 为扣过半高的绘制中心，隐藏时位置留空。

`item` 是样例指定的外观。所有 `est` 列均为候选投影，采用首次可见起连续循环的假设。拾取样例从第 1320 ms 开始，此时画面已播放 1290 ms。`estFrame` 按 062 帧长选择 079 帧，`estOriginX/Y` 是 WZ 原点，`estLeft/Top` 是居中后的画布左上角。`estKey` 统一假设 layer=0、platform=1，拾取阶段暂保持原层级。该列用于验算公式，未观测原版拾取期间是否更换图层。

`comparisons.json` 的 `states` 为 [时间, 状态]，`pickupEdges` 为 [年龄, X, 中心 Y, alpha] 或移除，`edges` 按同文件 `edgeColumns` 解释。静态对照和模块实测都不替代两个游戏未来的实际接入验收。
