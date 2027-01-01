# WT 地面、自由移动与脱战控制器

**r8 复核**　[后续考证和定向验收](r8-motion.md)更新了本文的随机流分配、起跳请求被拦截时的处理和四图种子样例。062 现已直接核到水中升力 5 和垂直方向带系数 0.3。下文保留 r7 对照记录。

本轮处理 11、12、15、16、18。新字段包采用 `mobPursuit=2`。无标记和标记 1 的旧包继续沿用原来的积分、决策与快照格式。旧包和新版地图的派生兼容戳不同，禁止跨版误读。目标期限、控制权释放和重锁沿用[上轮记录](flight-return.md)中的可复现部分。

## 控制计数中的 90 从哪里来

062 可从怪物控制对象一路追到虚调用的实参。

1. [怪物初始化][init]调用[控制对象分配][alloc]，其[构造函数][ctor]写入虚表 `008f2398`。
2. [移动路径生成循环][path]先查路径长度，再调用 [007f17b3][dispatch]。此处有分批预演，不能把一次外层调用当成一个画面帧。
3. [虚表第 8、9 槽][vtable]分别为 `007f72d9` 和 `007f7f02`。[前一槽][amount]调用基础准备后显式返回 `0x5a`，覆盖[基础路径][base]的 `0x1e`。反汇编[将前一槽的 EAX 压栈传给后一槽][call]。
4. [后一槽][controller]分派 0～3 型，以同一参数扣目标剩余时长、推进[物理积分][motion]。结合[地面保持次数][walk]与[目标初值][lease]，据此采用 **90 ms 的控制模拟量**。尚不能由此推出原版显示帧率、服务端下发频率或每 90 ms 只调用一次外层循环。

WT 保持会话 20 ms 的唯一物理步长。首步取方向，之后在跨过下一个 90 ms 边界的首个可用步采样，依次在 0、100、180、280、360 ms 触发。每次保留超出的 0 或 10 ms，450 个 WT 步触发 100 次。地面、固定和自由控制相位均进入快照。受击、动作占用、控制和击退中不重复积分，原有仇恨时限仍走 WT 的业务时钟。用 20 ms 分步积分意味着墙边、冲量和落脚与原版一次积分可能有小幅差异。

## 原档与落地

[079 定点读取](check-flight-source.py)校验解析器及原档摘要。Map.wz 的 `Physics.img` 给出飞行和游泳速度 200、140，两种力均为 120000，`floatDrag1` 为 100000，重力和起跳速度为 2000、555。101030001 与 230030100 都没有独立 drag，后者 swim=1。079 的 2230102 有一帧无 delay 的 jump，3230305 没有 jump。两个 info 都没有起跳条件键。

| 编号 | 三方依据与实现 | 适用边界 |
|---|---|---|
| 11 | 062 [普通地面][walk]、[跳跃型][jump]在无目标时按 `floor((1000+随机0…1999)/90)` 保持 11～33 次，抽 −1、0、1 三种输入。可跳型在重选方向前先五取一，取中后请求起跳。追击保持 8～13 次，有前方向且横差不足 100 px 时沿用，端点按内侧。WT 以 079 的动作存在性、合法路线与 [OpenMS 地面约束][ground]限制结果。 | [地面控制](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-jump.mjs)沿用召唤物和既有限制模板的巡逻起跳边界。停步播 stand，走动播 move，有追击动作时才切 chase。按地图和放置序号扩展独立随机流，不消耗攻击与期限的随机状态。 |
| 12 | 062 [地形分组][groups]和[追高分支][rise]要求已有控制计数、双方异组、目标更高、本体 X 严格位于目标组左右极值之间，再模 3 取一。随后[写起跳请求][request]。WT 用当步真实支撑 ID 查 079 地形组，同组各段一起取极值，包含反向段。 | 没有支撑时不猜测玩家所在组。只有预演通过墙、层、落脚及可显示深度检查后才起跳。101030001 上高台比本体高 240 px，怪物仍会尝试起跳，随后合法落下。目标组没有被强行指定为落点。旧的可跨缺口路径另验。[OpenMS 地面控制][ground]未给出同一追高分支。 |
| 15、16 | 062 [选点][intent]先读取旧目标，再判到达和重选。[浮力与阻力][force]及[升力][lift]与 OpenMS [方向带和选点][goal]、[分轴积分][integrate]互证。旧目标各轴绝对差小于 10 px 视为进入方向带。首次没有水平输入，重选当步仍使用旧方向。 | [自由控制](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-flight.mjs)用 079 的速度、力和阻力，质量 100。水中和陆空上行分别取 −5 倍、−1 倍限速，每个控制周期只施加一次。超速先制动，竖向带内趋近正向 0.3 倍限速，从较低速度趋近时用半加速度。位置按前后速度均值积分，右、下截到边界减一。5、0.3、0.5 取自 OpenMS 已解释的常数，062 反编译在相应处只列出数据地址，尚无 079 同屏逐步位移核对。 |
| 18 | 079 原档 4230105、4230122、4130102、4130104、2230108、8140555 各有一招，其中 4230122、4130104 分别复用 4230105、4130102 的素材。2230103、2230104 无普攻。062 [固定怪分流][fixed]读取的 `+0x1e8` 与[普通攻击遍历][attack]一致。前六种查朝向和反向，后两种查当前点相对矩形 X [−1000,1000)、Y [−600,600)。 | [决策与释放](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs)在已有目标的可用步复查，抽 8～13，随后按原分支先递减并返回，归零后下一控制次才复查。攻击、投射物、技能或冷却、保护和空框不抢断。新锁定、反向起手和重锁复用同一几何。接触或技能独立结算。连续受阻 2 秒退出保留在 WT 地面路径。 |

## 强制回巢及恢复

062 [无目标调用][lease]清除 `+0x240` 和 `+0x244`，新目标才会清方向相关区域。0 型复查失败、3 型追击选点耗尽及公共超时路径都未向该函数传递出生点。079 两张地图的 returnMap 与 forcedReturn 都是地图级数值，没有指向每只放置的出生坐标。15 种自由模板的 info 中也未发现回巢字段。OpenMS [追击失效][ground]与[飞行释放][goal]未提供存活怪强制重生的依据。

已验证从当前合法位置继续巡逻、保留已结算次数、近场防止立即重锁和再次受击取得目标。**强制回出生点、回程中的额外恢复和特例触发条件仍待证**。现有证据覆盖这些分支，无法排除其他共用逻辑、地图脚本或服务端指令。没有新增禁止回巢的产品规则。HP、MP 仍按[已确认范围](../../../decisions/ADR-008-mob-fidelity-scope.md)处理。

## 定向复核

以下三项探针以当前源码直接读取 r7/M11 安装数据，均通过。没有改写安装包或启动客户端。

```powershell
node docs/acceptance/evidence/mob-fidelity/check-controllers.mjs projects/world-travel/dist/mob-candidate-r7/m11
node docs/acceptance/evidence/mob-fidelity/check-flight.mjs projects/world-travel/dist/mob-candidate-r7/m11 --installed
node docs/acceptance/evidence/mob-fidelity/check-aggro.mjs projects/world-travel/dist/mob-candidate-r7/m11
```

- [单测](../../../../projects/world-travel/systems/adventure-map/test/mob-ground-control.test.mjs)和[飞行单测](../../../../projects/world-travel/systems/adventure-map/test/mob-flight.test.mjs)共 10 项，含 90 ms 余数、同高、左右边界及相邻 1 px、反向地形、两次升力之间的制动、墙边与旧版行为。
- [控制探针](check-controllers.mjs)只读四图。220010000 复现左右、停步、起跳及快照续走。101030001 第 1 号从 37 组追 44 组，100、180、280 ms 的抽样依次为 2、2、0，同高、同组和无支撑对照不消耗随机数。221022300 验两个零普攻模板。230030100 验仅反向能起手、计数 9 后 900 ms 失锁和重锁。
- [飞行探针](check-flight.mjs)只读 35 张图，覆盖 496 个陆空、157 个水中放置和 14 个模板。[索敌探针](check-aggro.mjs)只读七图，另含六只动态后继。r6/M11 在内存设置版本 2 的对照可追加 `--derive-controllers`。不改写安装数据。
- 另以 101030001、100040102、101030105、105090100 的四对[既有缺口样本](check-jumps.mjs)定点复核，按真实支撑追击，分别在第 25、75、28、87 个 WT 步完成跨台。没有运行整批跳跃验收、回归、设备或端到端测试。

[init]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c3ed4.c#L81-L93
[alloc]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f7314.c#L13-L22
[ctor]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f714b.c
[path]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cc564.c#L198-L217
[dispatch]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f17b3.c#L12-L17
[vtable]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/docs/classes/GMSv62_vtables.csv#L1168
[amount]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001fd.c#L4677-L4680
[base]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f17d4.c
[call]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001fc.c#L2202-L2211
[controller]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f7f02.c#L22-L53
[motion]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f1845.c#L48-L89
[walk]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f81c8.c#L17-L79
[jump]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f835e.c#L107-L126
[groups]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0085fe71.c#L463-L554
[rise]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f835e.c#L129-L160
[request]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8828.c
[lease]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f73d8.c#L12-L23
[fixed]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8025.c#L21-L86
[attack]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L120-L156
[intent]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8875.c#L30-L100
[force]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f2a1c.c#L42-L146
[lift]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f1bb0.c#L31-L53
[ground]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L505-L544
[goal]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L183-L273
[integrate]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L283-L358
