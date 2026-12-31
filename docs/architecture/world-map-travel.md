# World Travel 地图导航 · 选点与传送设计

**状态**　MT1–MT7 已实现，见[本地验收与 USB 记录](../acceptance/evidence/world-map-travel-mt7.md)。开发基线为 `a0b5fe2db`。本设计在 [Start 与三子系统](game-flow.md)、[WM 大地图绘制](world-map.md)和[跨图过渡](map-transition.md)之上增加方向选点与长按确认。代码范围和逐项验收见 [MT1–MT7 实施计划](world-map-travel-plan.md)。基线的[桌面](../acceptance/evidence/world-map-wm6.md)和 [USB 真机](../acceptance/evidence/game-flow-usb.md)记录只覆盖已有功能。

**选中与长按反馈**　长按进度在金色选中圈外围顺时针填充。页脚保留地点名、动作和按键提示。选点、计时和传送规则保持不变。详见[显示设计](world-map-cursor.md)、[MC1–MC3 实施计划](world-map-cursor-plan.md)和[验收记录](../acceptance/evidence/world-map-cursor-mc3.md)。

**初始位置**　[打开导航时自动定位](world-map-location.md)优先选择当前场景对应的普通点，其次选择子图入口，无匹配时回退到冰峰雪域首点。每次新开导航定位一次，传送后重开以目的地为准。见 [ML1–ML3 实施计划](world-map-location-plan.md)和[验收记录](../acceptance/evidence/world-map-location-ml3.md)。

## 1. 玩家操作

World Travel（WT）沿用 Start → 基础菜单 → 地图导航。导航和角色配置的外框保持相同大小，打开时游戏世界保持暂停。四个 Tab 按[产品清单](../../projects/world-travel/systems/game-settings/map-router/map-tabs.mjs)平铺。Boss Battle（BB）的右侧入口为「BOSS 配置」，不提供地图导航。

| 输入 | 导航中的行为 |
| --- | --- |
| 十字键或键盘方向键 | 每次新按下移动一个点。忽略重复按下，无候选时停在原点 |
| LB / RB、Q / E | 切换上一个 / 下一个 Tab，首尾循环。点击和触摸 Tab 仍有效 |
| South（手柄下方键，键盘 Z） | 按住显示进度，满 **600 ms** 时执行一次当前点的操作。提前松开清空进度 |
| East、X、Esc、关闭按钮、遮罩 | 取消长按，关闭导航，直接恢复原场景。进入子图后也遵循此规则 |
| 额外 Start | 忽略，保持当前窗口 |

**光标和玩家标记独立。** 同一次打开期间，每个 Tab 记住自己的选中点。进入一张图时依次尝试该图上次有效选择、包含暂停场景 `mapId` 的点、按源顺序保留的首点。关闭后丢弃选择。当前位置标记始终按完整 `mapIds` 匹配，光标移动不会改变玩家位置。无匹配的自由市场等场景也可选点出发。

| 选中点 | 页脚示例 | 长按结果 |
| --- | --- | --- |
| 普通点，目标与当前场景不同 | 天空之城　South 长按传送 | 关闭导航，原地图会话接收一次传送请求 |
| 普通点，目标与当前场景相同 | 天空之城　已在此地图 | 保持窗口和光标，不启动计时、不更改坐标 |
| 子地图入口 | 时间塔的隐秘场所　South 长按进入子地图 | 在原窗口切到对应 Tab，地图保持暂停，松键后才能再次确认 |
| 底图或点位还未就绪、加载失败 | 加载中 / 地图暂不可用 | 禁止确认，保留换图和退出。位置标记单独失败时仍可操作已绘制的点 |

先区分子图与普通点，再对普通点做 `targetMapId === mapId` 判断。比如玩家在天空之城武器店 `200000001`，选中 `020/0` 可以回到天空之城 `200000000`。在时间通道 `220050300` 打开时直接选中 `031/0`，显示「已在此地图」。手动切到 `030` 时，仍可从 `030/32` 长按进入 `031`，保留该图本次浏览的选择。

第一版每个普通点只提供一个落地场景。保留既有区域和点位范围，不增加楼层或店铺选择页、父子目录、返回栈、触屏选点、寻路移动或新地区。

## 2. 从大地图点到目的地

### 2.1 范围和点位身份

下表基于 CMS079 和当前 M10.4 正式包的只读核对。`020/0` 表示 `(WorldMap020, "0")`，运行时传完整区域 ID 与原始字符串点号。点号可以跨区域重复，过滤后可能不连续。不能把数组下标当作点号。

| 区域 | 已显示点 | 含多个场景的点 | 普通传送点 | 子图入口 |
| --- | ---: | ---: | ---: | ---: |
| 冰峰雪域 `WorldMap020` | 38 | 9 | 38 | 0 |
| 时间停止之湖 `WorldMap030` | 72 | 16 | 71 | 1 |
| 时间塔最底层 `WorldMap031` | 12 | 0 | 12 | 0 |
| 水下世界 `WorldMap040` | 22 | 1 | 22 | 0 |
| 合计 | 144 | 26 | 143 | 1 |

WT 收录 271 个场景，其中 237 个能在大地图上定位。118 个单场景点与 25 个普通多场景点各提供一个目的地，剩下 1 个多场景点打开子图。按当前规则共 143 个不同的直达场景。其余 94 个有位置标记的场景沿用原有入口。34 个无标记场景不增加虚拟点，包括自由市场 `910000000`。

### 2.2 安装内容 V2

继续在 `adventure` 库使用一条 `struct.AdventureWorldMapPlan/default`，版本升为 2。保留 `regions、mapImage、curPos`、原始坐标和 9 张 PNG。每个点保留 `id、type、position: [x,y]、mapIds`，增加非空中文 `name` 和互斥的 `action`。

| 操作 | 字段 | 来源 |
| --- | --- | --- |
| `kind: 'field'` | `targetMapId` 为九位字符串，`spawnSourceOrder` 为出生点原始序号 | 经过滤的场景集合、目标场景的 `portalLogicalIndex.entries` |
| `kind: 'region'` | `targetRegionId` 为另一张已收录的图 | 已核对的点位映射与 CMS079 区域链接 |

1. 沿用 [WM 过滤规则](world-map.md)。从组装完成的 WT `fields` 取可用场景，按 `MapList/*/mapNo` 源顺序去重、求交集。普通点默认用交集首项，不能按 ID 大小重新排序。名称取该目标在 `String.wz/Map.img` 的中文地图名。例 `020/0` 保留 `200000000、200000001、200000002`，显示「天空之城」，目标为 `200000000`。
2. 显式映射 `WorldMap030/32 → WorldMap031`，名称取入口标题。构建核对 `030/MapLink/0/link/linkMap`、`031/info/parentMap` 以及入口覆盖的 12 个场景与子图点位场景并集相等。`MapLink` 未直接给出点号，不能只靠图标类型、坐标或场景数量猜测。原有 `020/33 → 021` 已过滤，继续排除废矿区、BB 专属场景和其他未收录区域。
3. 特例可在构建端按区域、点号显式指定主要场景或出生点，并记录原因。目标仍须属于该点且已安装，落点仍须通过校验。构建报告列出点位、动作、目标、选中依据及覆盖项。缺名、歧义、越界、无落点或无效子图关系需在构建与发布校验中报告具体点位。
4. 有源构建核对 `Map.wz`、`String.wz` 的清单摘要并复算投影。离线复验从正式包取实际场景记录，解压后交叉检查目标和出生点。运行时无需 WZ 或网络。新正式包要求 V2，V1 仅沿用 WM 浏览能力。描述缺失或未知版本时显示不可用，禁止从残缺数据推断传送目标。

### 2.3 出生点选择

237 个关联场景均有 `type === 0 && name === 'sp'` 的出生点，共 762 个。200 个场景有多个同名出生点，其中 133 个是本期的直达目标。现有[按名称解析](../../projects/world-travel/systems/adventure-map/portal/logic/portal-target-resolve.mjs)遇到重名会拒绝，普通传送门继续保留此检查。

构建阶段按以下规则确定一个稳定落点，游戏确认时只按记录查找。

1. 从目标场景的逻辑索引筛选上述出生点。落地用途无需入口的 `enabled` 为真。用场景 ID 和 `sourceOrder` 唯一标识，不能以同名列表序号代替。
2. 用 [buildArrivalMovementState](../../src/simulation/map/portal.mjs) 的 `(x, y - 10)` 初始位置及目标地图环境，按[实际移动逻辑](../../src/simulation/movement/movement-step.mjs)做 100 个 20 ms 无输入步进。用[自动门判定](../../projects/world-travel/systems/adventure-map/portal/logic/portal-automatic.mjs)先登记抵达重叠，再逐步检查。保留在场景边界内、结束时已落地且未引发自动传送的候选。
3. 在有效候选中，默认选从初始脚底到首次落地的垂直距离最短者，同距取较小的 `sourceOrder`。记录落地距离与选中序号。显式覆盖必须通过相同检查。找不到候选时报告错误，不回退到任意同名门、原点或大地图坐标。

实际扫描 762 个候选。严格逐步检查剔除 `200060000` 中 3 个途中越界的点，该场景仍有 2 个可用候选。143 个普通目标全部通过。该检查只覆盖移动与自动门。场景资源、怪物、NPC、摄像机和音乐随实际跨图流程在 MT6、MT7 验收。

## 3. 方向选择与绘制

在 [world-map-layout.mjs](../../projects/world-travel/systems/game-settings/map-router/world-map-layout.mjs) 所用的底图原始坐标中计算，X 向右、Y 向下。新模块 `world-map-navigation.mjs` 在读入描述后按区域建立四向邻接表。分辨率、缩放、当前位置标记和图标原点均不参与方向判定。

对每个候选点，令 `(dx,dy)` 为候选坐标减去当前点坐标，`(ux,uy)` 为按键方向单位向量。

```text
前向距离 f = dx × ux + dy × uy
横向偏移 c = |dx × uy - dy × ux|
候选条件   f > 0 且 c ≤ f
排序键     (dx² + dy², c, f, 数值化的 spot.id)，取升序第一项
```

候选范围为按键方向两侧各 45°，含边界。无候选时不绕回，也不跨 Tab。对每个点做一次广度优先遍历，检查有向路径。以下是当前坐标试算的回归基准，起终点有序且排除自身。

| 区域 | 可达组合 / 全部组合 | 最短路径中的最大步数 |
| --- | ---: | ---: |
| 020 | 1,406 / 1,406 | 9 |
| 030 | 5,112 / 5,112 | 13 |
| 031 | 132 / 132 | 5 |
| 040 | 462 / 462 | 6 |
| 合计 | **7,112 / 7,112** | 13 |

**页面持有选择，浏览器负责显示。** [page.mjs](../../projects/world-travel/systems/game-settings/map-router/page.mjs) 管理当前 Tab、各图光标、加载请求序号和长按状态。[wt-map-router](../../projects/world-travel/systems/game-settings/map-router/map-router.browser.mjs) 更新 Tab、页脚和焦点，转发长按时长。[wt-world-map](../../projects/world-travel/systems/game-settings/map-router/world-map.browser.mjs) 在同一缩放容器中管理选中光圈与进度环，保留原有静态 Canvas 和浮动位置标记。重叠时两者都可辨认。

- 切图继续使用 `map.select / map.selected`。每次切图先废弃旧请求，按区域和递增序号核对本次可见、就绪或失败的回报。浏览器按 `request` 等待页面的 `map.ready` 确认，就绪回报早于 Frame 激活时每 80 ms 重发。收到对应确认后显示光标和页脚，切换、失焦或断开时取消重发。A → B → A 时第一轮 A 的结果无效。加载中保留 Tab 操作，不积压方向或确认输入。
- 选点和长按进度通过增量事件更新。不能逐次调用会清空画布的 `receiveRenderData()`，不能重新申请位图。用现有页脚显示名称、动作和必要按键提示。紧凑屏保持外框、标签滚动与等比适配，长名称保留完整的无障碍文本，读屏仅播报选择及结果变化。
- 切图、缩至零、隐藏、失焦或断开连接时停止计时与进度动画。重连后恢复当前选择，重新确认可见就绪，长按从下一次新按下开始。关闭、中止后释放定时器、监听、动画和资源引用。

## 4. 长按与单次提交

[共享 Settings 宿主](../../src/presentation/settings/subsystem.mjs) 当前仅处理同步的 `onInput / onEvent` 返回值。为需要长按的页面提供可选 `onState` 和受当前 Frame 约束的 `complete(value)`。沿用同一个 controls consumer、事件来源校验、`signal`、单次完成保护和 `finally` 清理。基础菜单和两款游戏的配置页继续使用同步接口。

| 状态 | 进入与退出 |
| --- | --- |
| 等待按下 | 当前图已就绪且点位可操作。只认新的 `south down`、`repeat === false`。从基础菜单带入的按住快照不能启动计时 |
| 计时中 | 记录页面、本次切图序号、点号、开始时间和本次按压标识。以单调时钟计算截止时间，浏览器只绘制进度。状态快照用于核对是否仍按住，不能等下一次周期快照才确认 |
| 到达截止时间 | 再核对页面存活、就绪、选中点、按键与已过时间。普通点通过宿主完成一次 `travel`，子图点只切 Tab。浏览器动画结束事件无权提交传送 |
| 中断或等待释放 | 提前松键、按键状态丢失、改选、切图、失焦、隐藏、关闭或中止均使旧计时失效。仍按住时不能在新点、新图上续计。迟到回调不能覆盖取消或产生第二个结果 |

沿用[统一输入协议](../../frameworks/loom-realm/game-libs/game-common-controls/game-controls-input.md)先状态后按键的顺序。恢复游戏时继续使用 [createSessionInput](../../projects/shared/game-flow/session-input.mjs) 隔离跨页按住的 South 和方向键，避免抵达后自动跳跃、移动或进门。

## 5. Base 调度与地图会话

一次调用结束后先回到同一个 Base Frame。沿用三个子系统，栈深最多为 2。子图切换、同场景提示和长按取消均留在同一次 `map-router` 调用内。

```text
base
  ├─ adventure-map(initial 或 resume)      → {key:'start', context}
  ├─ game-settings({key:'basic'})         → {key:'map-router'}
  ├─ game-settings({key:'map-router', mapId})
  │    ├─ 关闭                            → {key:'cancel'}
  │    └─ 选择时间通道                     → {key:'travel', regionId:'WorldMap031', spotId:'0'}
  └─ adventure-map
       ├─ 取消时   {key:'resume'}
       └─ 传送时   {key:'resume', travel:{regionId:'WorldMap031', spotId:'0'}}
```

- [共享协议](../../projects/shared/game-flow/protocol.mjs)只接受 WT 已注册的 `map-router` 返回 `travel`。逐项检查来源、键集合和 ID 格式。普通恢复、配置恢复和传送恢复三种参数互斥。拒绝从启动参数、其他页面或 BB 注入传送。Base 不解析场景内容，不转交坐标、出生点、任意场景 ID 或子系统名。
- [地图会话](../../projects/shared/game-flow/map-session.mjs)在 `world.attach()` 期间仍为 `binding`。[WT 地图宿主](../../projects/world-travel/systems/adventure-map/subsystem.mjs) 绑定新 Frame 时接收一次性请求，按需从本次安装的 V2 描述独立解析。等待期间保持普通输入和模拟关闭。进入 `running` 后，在首次正常输入或模拟前取走请求并清空，校验当前 Frame、会话、源场景、转场可操作性及没有正在准备的传送。取消、过期和失败均不留待下次恢复的命令。
- 地图端只接受已安装的普通点，复核成员关系、目标场景与当前场景不同。导航页每次打开只读一次描述，地图端的独立核验仅在传送恢复时需要。单纯查看、切图和关闭不加载目标场景，不写配置或存档。

## 6. 复用跨图传送

1. 新增 `portal/logic/world-map-travel.mjs`，从可信内容构造带 `kind: 'world-map'`、可追踪的来源名称、`targetMap` 和 `spawnSourceOrder` 的内部候选。先拦截同场景，避免触发原有同图位置移动。沿用[候选决策](../../projects/world-travel/systems/adventure-map/portal/logic/portal-decision.mjs)生成 `travelToken` 和 `preparing` 状态，跳过实体入口的上键与距离检测。
2. 由 `startCrossMapPortalPrepare` 进入[准备流程](../../projects/world-travel/systems/adventure-map/portal/host/portal-preparation.mjs)。沿用渐暗、全黑暂停、场景读取与验证、技能及 NPC 准备、代次与取消信号检查。[目标解析](../../projects/world-travel/systems/adventure-map/portal/logic/portal-target-resolve.mjs)按目标场景、`type=0`、`name='sp'` 和 `sourceOrder` 精确命中一个落点。普通门、电梯、放逐仍各走原分支。
3. 复用[跨图提交计划](../../projects/world-travel/systems/adventure-map/portal/host/portal-transaction.mjs)和[场景交接](../../projects/world-travel/systems/adventure-map/portal/host/portal-handoff.mjs)。一次提交完成角色、摄像机、场景缓存、战斗、NPC 和 BGM 切换。保留 `automaticPortalGate.arrive()`、`menu.arrived()` 和新场景就绪后放行的顺序。再次 Start 使用新场景的 `mapId`。

| 异常时机 | 处理 |
| --- | --- |
| 菜单内目标不可用 | 不提交，允许继续选点、换图或关闭 |
| 恢复时点位失效，或目标内容、落点、NPC 等在提交前准备失败 | 释放候选资源，清除本次请求与准备状态，结束遮罩，保留原场景可操作。通过已有 Launcher 状态提示「传送失败，仍在原地图」，允许玩家重新打开导航 |
| 已提交后目标表现资源异常 | 沿用[现有转场恢复与 Retry](map-transition.md)，不重复提交或重建原世界 |
| 会话结束、操作过期、用户取消与计时竞争 | 仅有效操作可以提交一次。中止时清理并忽略迟到事件。协议错误和不可恢复的运行时错误沿用游戏流程的失败处理 |
