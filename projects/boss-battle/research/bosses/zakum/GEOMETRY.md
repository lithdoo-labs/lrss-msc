# BB4.0 · 祭台、部位与命中

[主报告](BB4.0-RESEARCH.md) · [原始地图与祭台](field.json) · [逐部位框表](MEASUREMENTS.md) · [推演脚本](geometry.py)

## 从祭台推到共同锚点

![按 CMS079 地形和待机首帧投影的八臂与本体判定框](geometry.svg)

图中使用世界坐标，向右、向下为正。只画静态几何，未运行客户端。八臂按 WZ 名称编号 1–8，对应 `8800002 + 臂号`。左侧奇数，右侧偶数，按上到下成对。白十字是待验证的共同原点。

**候选出生点为 (−10, −216)，地形锚为 70 号落脚面，layer 5、group 0。** 推导过程如下。

1. 079 祭台 `(-10,-204)`，朝向标记 f=0。0/event/0 给出局部矩形 `[-183,-30]..[201,-12]`。平移后为 `[-193,-234]..[191,-216]`。这是祭品匹配候选区，不能拿它当角色交互框或怪物受击框。type=100，数字字段 `0=4001017, 1=1, 2=1`，第三个数字字段保持原样，未确定业务含义。两个状态都只有一帧，均 452×59、原点 (226,29)，RGBA 摘要相同。状态改变不能依赖画面是否变化。
2. OpenMS [祭台](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/reactor/2111001.js#L27-L32)没有传召唤坐标。参考 HeavenMS [取点](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/scripting/reactor/ReactorActionManager.java#L254-L280)从祭台取 y−10，再走[普通或 fake 落脚路径](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/maps/MapleMap.java#L1875-L1908)。若每次从同一初始位置取点，普通起查 y=−215，fake 起查 y=−228，二者在查到地面后再减 1。这里显式假定每次独立取点，未用这段跨版本逻辑证明原服位置。
3. 在 x=−10 处，70 号段从 (−11,−215) 到 (−5,−214)，插值得 −214.833。167 号段从 (−81,−229) 到 (0,−231)，插值得 −230.753。后者高于两个起查点，应排除。70 号段取最近整数 −215 再减 1 得 −216。直接从祭台原点向下查会漏掉这两层。若直接用甲板算法、不减最后 1 像素，也会产生偏差。
4. 079 地图边界 x=−570..660、y=−695..−95，共 172 个地形段。祭台没有模板出生记录。后续应对比锚点 y=−216 与实际素材接缝，特别是脚部、平台前后遮挡、手臂根部。禁止把祭台图像左上角或各手臂的 head 当成独立出生点。

## 投影与排序

取共同锚点 A。无镜像时图片左上角为 A−origin，主框为 A+lt 到 A+rb，附框逐项平移，伤害提示参考 A+head。不要给框再减一次 origin。11 个 info 都有 noFlip=1，建议使用 fixed 并保持 WZ 原始坐标。右臂 origin 的 x 为负，原点允许在画布外。三阶段待机首帧 origin.y 分别 382、382、412，主框和 head 不变，不能给第三阶段额外整体上移 30。

[062 专属分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00171.c#L2473-L2718)与[079 常量序列](../../../../world-travel/research/result/stage-readiness/forensics/T086-G08-AVATAR-KEY-CENSUS.txt#L104-L109)具有相同的六个连续值。令 B=−2³⁰，候选深度为 `B + K + 10 × (3000 × layer − group)`，同一地形锚下可按下表从后向前排列。

| 分组 | K | 062 对照 | 079 同序线索 |
|---|---:|---|---|
| 臂 1、2 | 29985 | [ID 3、4](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00171.c#L2559-L2592) | 0x6938A0 |
| 臂 3、4 | 29986 | [ID 5、6](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00171.c#L2599-L2632) | 0x69392E |
| 臂 5、6 | 29987 | [ID 7、8](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00171.c#L2639-L2672) | 0x6939BC |
| 臂 7、8 | 29988 | [ID 9、10](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00171.c#L2679-L2712) | 0x693A4A |
| 任一本体 | 29989 | [ID 0、1、2](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00171.c#L2510-L2552) | 0x693812 |
| 普通怪物参照 | 29991 | [普通分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00171.c#L2486-L2503) | 0x69374E |

062 的 ID 列表示从 8800000 起的偏移。079 记录只证明该顺序的常量存在，仍缺模板比较和最终消费链。[OpenMS 的 083 证据](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/client-evidence.md#L55-L62)确认另有 Boss 覆盖路径，也没有在此给出 079 的逐 ID 绑定。同档左右手的次序无确证，建议先用模板号稳定排序。现有 [mobWorldOrderKey](../../../../../src/content/map/world-order.mjs#L32-L37) 使用 29991，不能直接让 9 个实例全走该默认值。建议先在产品层提供可替换的排序策略，构建时把动态插入位置交给 [buildFieldProjection](../../../scripts/maps.mjs)，避免运行时落在未切分的静态批次中。

## 攻击几何试验

读取 079 正向段，在每条段的 `[x1,x2)` 每个整数 x 线性插值，左右各试一次。采用普通扎昆出场后的 `stand/0`，固定原点 (−10,−216)。用当前 BB 30 级技能矩形做严格相交，边恰好接触不算。分别取主框、主框或任一附框，后者逐框做并集测试，不能合成一个填满空隙的外包矩形。相交只计手臂，一条手臂最多计一次。[geometry.py](geometry.py) 给出可复算结果。

| 技能 | 朝右局部范围 | 目标上限 × 段数 | 仅主框单次最大数 | 含附框单次最大数 | 全场景样本可覆盖 |
|---|---|---|---:|---:|---|
| 枪连击 | (16,−70)..(150,0) | 3 × 3 | 2 | 3 | 臂 1、3–8 |
| 无双枪 | (16,−81)..(241,31) | 6 × 1 | 3 | 3 | 八臂 |
| 龙咆哮 | (−400,−350)..(400,250) | 15 × 1 | 8 | 8 | 八臂 |
| 突进 | (0,−50)..(250,0) | 15 × 1 | 2 | 3 | 八臂 |

- 在 139 号段 (292,−327) 向左发枪连击，主框命中 6、8，附框方案多出 4。适合用来验证两种语义。144 号段 (−394,−422) 向右无双枪可中 1、3、5。
- 44 号段 (270,−210) 的龙咆哮在首帧即可碰到八个主框。靠近中心能否持续同时输出取决于后续动作、保护与击退。场地布局本身不能保证玩家需要爬到上层。
- 枪连击在本试验中无法覆盖臂 2。试验没有模拟跳跃、移动、可达路径、动作帧变化、玩家受击或技能准入。不能据此断言实战打不到。突进同样只测矩形，`fieldLimit=74364=0x1227C` 的 bit 1 未置位，[甲板特例](../../../systems/boss-map/deck.mjs)无需沿用，实测还要检查地面、冷却与击中后的落脚。
- 地图有两条绳索，x=−447、400。原始 h000/h001 互通，当前 BB 只开放 st00。浏览器应从左侧 st00 出发实际测试上下层路线，禁用瞬移作为可达性证据。

## BB4 后续复核 · 右上臂与枪连击

2026-12-16。以下是当前 BB4 实现和跨版本静态资料的对照，未改变命中规则。旧表仅覆盖待机首帧。

**逐帧验证。** 在 152 号平台 y=−530 向左，以 [30 级枪连击](../../../../shared/avatar-presets/dragon-knight/evidence.json) 的矩形 `[x−150,x−16] × [−600,−530]`，分别检查 [8800004](8800004.json) 的主框与附框。按共同原点 (−10,−216) 投影，逐框严格相交，排除死亡帧。待机 8 帧、受击 1 帧、两种攻击 37 和 45 帧合计 91 帧，最右端为 x=236。

| 角色 x | 相交帧数 / 91 | 待机 860 ms 内相交时长 | 假设同时采纳前 20 ms 的框 |
|---:|---:|---:|---:|
| 345 | 33 | 430 ms | 450 ms |
| 350 | 17 | 230 ms | 250 ms |
| 370 | 8 | 130 ms | 150 ms |
| 386 | 0 | 0 ms | 0 ms |
| 400（绳顶） | 0 | 0 ms | 0 ms |

末列只对待机循环逐毫秒比较当前与 20 ms 前的矩形，供敏感性分析。帧数不代表实战命中率。绳顶攻击左界 x=250，与所有帧最右端相差 14 像素。即使沿用 [OpenMS 的前后接收框思路](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L504-L530)，在这个站位也无法消除距离差。

**跨版本复核。** [079 的分支入口](../../../../world-travel/research/result/atlas/module-src/mod1-top3.txt#L170-L172)和 [062 的比较指令](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e4.c#L1445-L1449)均能定位 `0x140119–0x14011A`。这支持枪连击所在技能组存在独立处理，尚未证明选敌时刻或范围修正。[079 的宽度补足分支](../../../../world-travel/research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt#L972-L985)和 [062 的对应分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007a93ea.c#L811-L824)均有技能号 `0x30FEFC` 条件，查 [079 字符串表](../../../../world-travel/research/result/task057-string-data.csv#L22079)为升龙弩 3211004。该分支无法作为枪连击扩框依据。

要判定 079 实际行为，仍需核实出生锚点、选敌时刻、部位附框及前后帧是否参与攻击接收，并在同站位、同朝向、无击退条件下对照原版。

## 结算边界

当前 [resolveTargets](../../../systems/boss-map/skill/attack-targets.mjs) 用前后主框包围范围做粗筛，再按 worldX 排序。若九个部位共用 A，距离相同，模板遍历顺序就会决定优先级。建议用最近相交矩形到施法点的水平距离、垂直距离、部位稳定序号依次比较，先剔除受保护本体，再去重和截断。接触伤害用的附框与玩家攻击可命中框分开配置。转阶段或跨场不能沿用上一个实体的 previousBody。死亡、出场帧缺框，应关闭对应通道。冲刺只推玩家，固定 Boss 不移动。
