# r9 普攻起手、弹道和多层支撑

对应 02、04、06、20–28。[原档与指令检查](check-aim-source.py)沿用项目的 [079 清单](../../../../source-assets/cms079/manifest.json)、GMS062 `e7e4ca7` 和 OpenMS `07994de`。本轮改动用于 WT 的 `mobPursuit=2` 场景和 BB。旧 WT 仍走原路径。测试覆盖确定样本与边界，不能代替 079 同屏实测。

## 22、23　锁住 0 型的世界范围

- **079**　WT 有 29 条、BB 有 27 条 0 型。5130104 的 attack1 为 (−161,−58)…(50,0)，900 ms。甲板 8150000 的 attack2 为 (−300,−192)…(300,0)，720 ms。WZ 给出局部范围和延时，无法单独判定在哪一拍平移。
- **062**　[005ce409][cast] 创建延时记录，写入 +8 起的矩形，按逻辑朝向镜像，再用当时的脚点平移。[005c85e2][read] 把记录 +8、当前受击框及结果地址交给相交函数。没有再从怪物脚点重建矩形。+0x24 为真时还要通过支撑检查，和 26、27 的跳避证据相符。
- **OpenMS**　[原客户端 0066de86、0066deeb 的记录][obox]也在排队时镜像和平移。[离线实现][ort]则在出手时再按当前怪物放框。选择两条客户端记录一致的部分。保留出手时对玩家当前框的检查、支撑检查和一次消费。
- **MSC**　[WT 起手][state]记录世界原点和逻辑方向，结合不可变源框得到固定范围。[出手][wt]不随非致命击退平移。当前玩家移出仍能躲避。非法缺字段、混入其他类型及坏坐标由状态校验拒绝。存档原本不带在施动作。[BB][bb]在选招后保存世界框，换动作时丢弃。预置历史状态无记录时仍可按当前框复查。受击来源、伤害公式和特效归属不变。

[实包取例](check-combat-aim.mjs)在 WT 211010000 做左右两向的反例。起手后向右击退，让玩家框只占原左边 1 px，仍命中。移到原右边外 1 px，即使落入移动后的框也不中。甲板选 attack2 后人为移动 24 px，复测同样两例。1 型的 35+5 条保留起手有向分段和延时锁定。按[跳避及中断检查](check-jump-attack.mjs)复跑 11 个模板、WT 0–3 型临界步，确认早一拍、当拍和晚一拍的致死与强控行为。BB 双臂仍独立震屏。

## 06、24　沿有符号世界终点推进

079 有 20 条 2 型，2 条速度为 140，1 条为 150，17 条缺值。6230600 的 attack1 为 (−78,−19)、270、1210 ms。甲板为 (−52,−113)、300、400 ms。[062 005ce36d–005ce3df][flight] 先做比例乘法、加世界起点，分别经 0087ac9c 写入整数终点。起止坐标、起止时刻独立保存。[005c775e][move] 在开始至截止区间交给向量。OpenMS 的[覆盖边界][obox]不支持用 0 型解释 2 型。

[共享计算][aim]把原点加方向乘半径的结果逐轴向零截断，再用到达进度在起点、终点间插值。聚焦终点坐标，保留连续物理脚点、既有锁定的单位方向、名义半径、按秒计速、20 ms 步、移动玩家相对线段求交和末步截断。飞弹贴图初角也取这一条线。WT 校验本拍与上拍坐标，BB 由原点和弹龄直接求值。用左右斜向、半程、负坐标、移动目标、坏上拍位置及 1240 ms 后的最后 2.4 px 名义距离作区分。

**速度口径**　[005db963][speed] 先压入 100，取匿名属性 0xabf 后填 +0x68。005ce39b 处用 008ecb58 乘半径、再除以 +0x68。当前材料不能从 008ecb58 补齐直接字节，亦未证同版缺省。沿用 [WT 已登记的 240 px/s](../../../../projects/world-travel/design/architecture/M8.5-CONTENT-AND-PRODUCT-DECISIONS.md)和 BB 当前速度，不把 100 直接当成每秒像素数。甲板高度准入、079 物理点整数化和原始时钟仍待证。

## 02、04、25　按空间索引返回顺序探地

[079 四图读取](probe-r9-columns.py)逐层、逐组、逐支撑读原档，含反向段、垂直段。[核对脚本](check-r9-columns.mjs)确认序号与四坐标逐条等于候选的碰撞表，四图分别 64、24、43、172 段。只在这四图核实输入顺序。OpenMS [说明][obox]将多列与位掩码单列，未提供同版遍历器。

062 的调用关系如下，均在 [同一份反编译源码][src]，缺失的函数按同地址的 [lifted 指令][lift]复核。

1. 0085fe71 → 00860652 → 00861b8b 把原支撑的归一化包围框插入索引。00861d7a 在第五项溢出时处理。00862118 优先减小重叠增量，00862203–206 在叶子上一级同分时取面积增量较大者。更高层优先面积增量小，其次扩大后面积小。
2. 008622bb、008628a4 在非根同层每轮首次溢出移出离中心最远的两项，末项补洞，先回插较近的一项。其余走 008624da，比较 X、Y 两种轴上 2+3、3+2 的周长总和，相同时 0086272c 取 Y，再比相交面积与总面积。
3. 004cd31b → 004cd508 按节点槽序递归，004cdcac 追加。00861498 才去掉墙和反向段，在两端都含的 X 范围内对高度差作带符号整数除法。00518b2e 追加高度，005ce588 检查数量并读表头。没有按距脚点最近排序。
4. [索引实现][tree]先保留所有支撑构建顺序，对不可变数组缓存深度优先的叶子顺序。每次按原条件过滤，与先裁掉无交集子树再遍历的相对顺序相同。[列高选择][grid]在 ±100 px 内取首个有效高度。祭台在[内容生成时](../../../../projects/boss-battle/scripts/altar.mjs)取高。随机列和雷列按顺序逐段分配视觉随机值，接缝同高的两段仍各算一次。

| 样本 | 候选格位 | 有不同高度 | 与最近高度不同 | 采用 |
|---|---:|---:|---:|---|
| WT 220070301、220070400 的出生点，两向各九格 | 288 | 24 | 7 | 取首项 |
| 祭台第 4 臂、三核，四条各十二格 | 48 | 20 | 12 | 取首项，含重复动作位置 |
| 双鱼，左右各十二格 | 24 | 9 | 3 | [Q14](../../../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md#L234-L243) 明确取最近高度，保留原危险区和裁剪 |

每个高度变化均以 1 px 薄片区分。WT 九格抽三、抽五的 84、126 种集合及 2500 ms 重试仍通过。祭台十二格首格无支撑，随后为 −210、−210、−217、−215、−229、−219、−212、−215、−213、−316、−210。五段合成图故意使排序与数组不同，分裂后斜坡先于接缝两段。双鱼按 Q14 分别验证完整选列、预警、出手和裁剪。以上是根据指令推导的跨版行为，尚无 079 客户端返回序列或同版随机流。原始目录顺序与客户端枚举顺序是否完全相同仍待证。

[cast]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L277-L299
[read]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00171.c#L5239-L5246
[flight]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00173.c#L3063-L3107
[move]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c775e.c#L192-L324
[speed]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00176.c#L7055-L7079
[obox]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L71-L75
[ort]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L913-L960
[src]: https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62
[lift]: https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain
[tree]: ../../../../src/simulation/contact/mob-foothold-order.mjs
[grid]: ../../../../src/simulation/contact/ground-areas.mjs
[aim]: ../../../../src/simulation/contact/mob-aim.mjs
[state]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs
[wt]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs
[bb]: ../../../../projects/boss-battle/systems/boss-map/boss/combat.mjs
