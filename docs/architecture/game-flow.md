# 双产品游戏流程设计 · Start、地图暂停与菜单

**状态**　两款游戏都由 Base 调度地图和 Settings。[配置拆分](settings-split.md)已接入角色页和 BB 的 BOSS 页。M1–M7 的[实施计划](game-flow-plan.md)与[验收记录](../acceptance/evidence/game-flow-m7.md)保留原阶段的调用方式。

[WT](../../projects/world-travel/systems/game-settings/settings.mjs) 和 [BB](../../projects/boss-battle/systems/game-settings/settings.mjs) 都用同一份菜单定义驱动按键逻辑、浏览器按钮和本产品路由。左侧「角色配置」共用，右侧由产品选择「地图导航」或「BOSS 配置」。WT 右上角按钮直达角色配置，BB 右上角打开左右菜单。

两款游戏通过[共享表单](../../projects/shared/game-settings/form-page.mjs)保存编辑结果。只有[角色页](../../projects/shared/game-settings/avatar-page.mjs)读取角色预览。[BOSS 页](../../projects/boss-battle/systems/game-settings/boss-page.mjs)从暂停快照计算扎昆、闹钟和鱼王的血量，以及闹钟和鱼王的回血量。

World Travel 和 Boss Battle 各保留三个正式子系统。`base` 决定下一次调用，地图子系统保留游戏世界，`game-settings` 每次只打开一个页面。**按 Start 后，地图先暂停，再结束当前 Frame。恢复时，新 Frame 接回原有游戏世界。**

WT 地图导航的传送结果由 Base 交给恢复后的地图处理。详见[地图传送设计](world-map-travel.md)、[MT1–MT7 计划](world-map-travel-plan.md)和[验收记录](../acceptance/evidence/world-map-travel-mt7.md)。

## 1. 产品分工与调用栈

| 职责 | 当前代码 | 运行规则 |
| --- | --- | --- |
| 设备与入口 | [WT Base](../../projects/world-travel/systems/base/subsystem.mjs) 与 [BB Base](../../projects/boss-battle/systems/base/subsystem.mjs) 使用[共享循环](../../projects/shared/game-flow/base.mjs) | 每次游戏启动只创建一个 `game-controls-input`。Base 循环处理调用结果，游戏结束才释放输入组件 |
| 地图 | [WT 地图](../../projects/world-travel/systems/adventure-map/subsystem.mjs) 和 [BB 地图](../../projects/boss-battle/systems/boss-map/subsystem.mjs) 复用[地图会话生命周期](../../projects/shared/game-flow/map-session.mjs) | 地图 Runtime 持有游戏会话。每次 `frame()` 仅绑定本次操作所需的资源 |
| 配置 | [WT 配置宿主](../../projects/world-travel/systems/game-settings/host.mjs) 与 [BB 游戏会话](../../projects/boss-battle/systems/boss-map/game-session.mjs) 管理配置快照、存档和生效时机 | 地图提供配置快照，恢复时接收并校验修改。Base 负责调用页面 |
| 窗口 | [共享配置子系统](../../src/presentation/settings/subsystem.mjs) 按产品注册表选择页面。两产品各注册三个页面 | 每次调用只挂载一个窗口。菜单返回页面名，表单返回完整配置，WT 导航可返回传送请求 |

正式调用栈只有两层。下表按时间从左向右列出各次栈顶调用。两次调用之间先回到同一个 Base Frame。

| 操作 | 第一次调用 | 第二次调用 | 第三次调用 | 第四次调用 |
| --- | --- | --- | --- | --- |
| WT 取消基础菜单 | `adventure-map(initial)` | `game-settings(basic)` | `adventure-map(resume)` | — |
| WT 浏览地图 | `adventure-map(initial)` | `game-settings(basic)` | `game-settings(map-router)` | `adventure-map(resume)` |
| WT 确认传送 | `adventure-map(initial)` | `game-settings(basic)` | `game-settings(map-router)` | `adventure-map(resume, travel)` |
| WT 修改角色 | `adventure-map(initial)` | `game-settings(basic)` | `game-settings(avatar-setting)` | `adventure-map(resume)` |
| WT 右上角 | `adventure-map(initial)` | `game-settings(avatar-setting)` | `adventure-map(resume)` | — |
| BB 修改角色 | `boss-map(initial)` | `game-settings(basic)` | `game-settings(avatar-setting)` | `boss-map(resume)` |
| BB 修改 BOSS | `boss-map(initial)` | `game-settings(basic)` | `game-settings(boss-setting)` | `boss-map(resume)` |

第二次及以后按 Start，表中第一列是上次的 `resume`。选择功能后基础菜单销毁，关闭功能页直接回游戏。地图和页面都不调用其他子系统。无需新增 `game-menu`，也无需为每个 Tab 注册子系统。

## 2. 调用协议

注册名为 `adventure-map`、`boss-map` 和 `game-settings`。参数和正常返回值统一用 `key` 区分业务操作。旧页面标识 `game-setting` 已移除。下表的返回值均指 `completed(value)` 中的 `value`。

| 调用方 → 目标 | 调用参数 | 允许的正常返回 |
| --- | --- | --- |
| Base → Map，首次 | `{key:'initial', ...启动选项}` | `{key:'start', context}` |
| Base → Map，继续 | `{key:'resume'}` 或 `{key:'resume', settings:{values}}` | 下次暂停时返回 `{key:'start', context}` |
| WT Base → Settings | `{key:'basic'}` | `{key:'avatar-setting'}`、`{key:'map-router'}`、`{key:'cancel'}` |
| BB Base → Settings | `{key:'basic'}` | `{key:'avatar-setting'}`、`{key:'boss-setting'}`、`{key:'cancel'}` |
| WT Base → Settings | `{key:'map-router', mapId}` | `{key:'cancel'}` 或 `{key:'travel', regionId, spotId}` |
| WT Base → Map，传送 | `{key:'resume', travel:{regionId, spotId}}` | 下次暂停时返回 `{key:'start', context}` |
| 两产品 Base → Settings | `{key:'avatar-setting', market, values, active}` | `{key:'save', values}` 或 `{key:'cancel'}` |
| BB Base → Settings | `{key:'boss-setting', market, values, active, zakum}` | `{key:'save', values}` 或 `{key:'cancel'}` |

- 初次调用保留现有启动选项，如 WT 的 `settings: true` 和可选 `mapStateCache`。`key` 由 Base 设置。首次启动的布尔开关与恢复时可选的配置对象按 `key` 分开解释。BB 的根输入可以为 `null`。
- `context` 只在一次暂停期间有效。`mapId` 沿用场景 ID 字符串。`context.settings` 携带 `market`、`values`、`active` 和产品附加数据，如 BB 的 `zakum`。`values` 是已保存值，`active` 反映当前实际生效值。只传可序列化的普通数据，Handler、资源、DOM 和回调全部留在原模块。
- 两款游戏的 Start 都进入 `basic`。菜单只返回产品允许的页面名。Base 拒绝递归打开 `basic`、旧页面和跨产品选项，然后用暂停快照构造页面参数，只有 BB 的 BOSS 页接收 `zakum`。
- `save` 只允许来自本产品的表单。浏览器只提交本页字段。Shared 按暂停时的 `values` 合并，Base 校验完整结果并复核非本页字段未变，再转交一次 `values`。取消走 `{key:'resume'}`。下次暂停重新获取快照。
- 只有 WT 导航可以返回 `travel`。Base 只转交图名和点号，不接受场景 ID、坐标或附加配置。地图在新 Frame 完成绑定并进入运行态后消费一次，在当前安装包中校验目标与出生点，复用跨图准备和提交。准备失败保留原场景，提示「传送失败，仍在原地图」。会话中止则丢弃请求。
- 右上角按钮触发时，地图在 `context` 上附带 `entry:'launcher'`。WT 直达 `avatar-setting`，BB 进入 `basic`。普通 Start 不传此字段。

### 终止、错误与重入

| 情况 | 处理规则 |
| --- | --- |
| 在基础菜单或 WT 地图导航按 East 取消 | 页面返回 `completed({key:'cancel'})`，Base 恢复原会话 |
| 父级终止、Frame 被取消 | `cancelled()` 保持框架含义，结束当前流程。不得当作用户取消后再次入栈 |
| 页面正常报告失败 | 已清理页面且 Base、地图会话仍健康时，记录原因并尝试一次无配置恢复。禁止重复打开失败页面 |
| 地图失败、恢复失败、调用通道失效或未知协议结果 | 结束调度并报告失败。禁止默默重开初始地图、重试不确定的提交或无限循环 |
| 已在运行时重复 initial、无暂停会话时 resume、跨产品页面 | 拒绝非法调用，不新建第二套世界，不挂载错误页面 |
| 重复 Start、重复点击、过期事件 | 一次调用最多提交一次结果。注销旧监听，忽略过期回调和已经结束的页面 |

## 3. 地图会话与 Frame 的边界

LoomRealm 的 [Frame / Call 契约](../../frameworks/loom-realm/doc/15-contracts/frame-call-protocol-v1.md#frameclose) 将 Frame、Runtime 和渲染资源的生命周期分开。[FrameRuntime](../../frameworks/loom-realm/packages/subsystem/src/internal/frame-runtime.ts) 关闭 Frame 时会中止其信号。[输入协议](../../frameworks/loom-realm/game-libs/game-common-controls/game-controls-input.md) 将设备事件投递给当前栈顶。框架源码链接需要检出固定版本子模块。

`resume` 是产品传给新地图 Frame 的业务参数。旧地图 Frame 已经返回，框架恢复的是调用它的 Base。**世界能否保持原状，取决于地图子系统是否把会话保留在 `defineSubsystem(scope => …)` 创建的实例中。** 不使用模块全局单例，也不通过序列化世界来模拟暂停。

```text
地图 Runtime
  initial Frame    创建 GameSession → 绑定输入 → 运行 → 暂停 → 返回 start
  无地图 Frame     会话保留场景和资源，模拟时钟停止推进
  resume Frame     接回 GameSession → 应用可选修改 → 绑定输入 → 继续运行
  shutdown/failed  统一释放 GameSession，允许重复触发清理
```

| 归属 | 对象及约束 |
| --- | --- |
| Base Frame | 设备输入生产者、产品路由、当前暂停快照。切页不重建生产者 |
| 地图会话 | WT 的 Handler、现有地图缓存 `lrss.maps`、场景代次、角色状态、战斗、技能、NPC、传送控制、资源域、视口和场景订阅。BB 的 player、host、field、Boss 状态、HUD 与预加载同样保留 |
| 地图会话 | 配置管理器、Launcher 渲染域与存档。仅首次读取存档。保持视口与必要的资源就绪处理，暂停期间不推进模拟，不重启 BGM |
| 单次地图 Frame | `createControlsConsumer`、Launcher 的 Frame 事件监听、退出等待、诊断映射和本次取消信号。离开时解除，恢复时按新 Frame 重绑 |
| 单次 Settings Frame | 一个页面、一个窗口渲染域、一套输入与事件监听。返回前在 `finally` 释放窗口、预览、观察器和焦点占用 |

### 暂停与恢复顺序

1. 只在地图可操作且没有未完成的交接时接受首次 Start。立即锁定暂停，停止模拟推进，清理移动、跳跃、技能连发和待处理交互。初始加载、换图遮罩和失败期间的 Start 不排队。BB 已显示的场景短暂加载战斗资源时，保留一次按键请求，就绪后先处理暂停。
2. 生成快照，解除本帧监听，返回 `start`。不得执行原先销毁场景和角色的整段 `finally`。暂停中保留的订阅若发现致命错误，记录失败，恢复前检查并终止失效会话。
3. WT [地图会话](../../projects/world-travel/systems/adventure-map/game-session.mjs)向[传送准备](../../projects/world-travel/systems/adventure-map/portal/host/portal-preparation.mjs)提供 `host.signal`，每次传送再派生单次读取信号。旧 Frame 正常返回后的中止不影响后续传送。BB 的启动、换装和传送都使用游戏会话信号。
4. 新 Frame 确认会话处于暂停状态。先校验并处理可选配置，再重绑当前帧输入、Launcher 和诊断查询。更新墙钟基准、清空累积时间，不把停留在菜单的时间补进模拟。进入可运行状态后才接受游戏操作。
5. 继承的按住状态在松开或出现真实新按下前屏蔽。设备先发状态、再发按键边沿，首个真实按下不能被误吞。两产品共用[恢复输入过滤](../../projects/shared/game-flow/session-input.mjs)，[BB 地图输入](../../projects/boss-battle/systems/boss-map/map-input.mjs)负责暂存动作和传送请求。
6. 游戏真正退出、初始化失败、运行失败或暂停期间终止时，统一清理计时器、订阅、传送、战斗、域和角色资源。区分正常暂停与强制中止，关闭操作幂等。

### 保存与生效

沿用[玩家配置规则](avatar-configuration.md)及 [Boss Battle 配置规则](boss-battle-settings.md)。校验通过且数值有变化才写入本产品存档。自由市场立即按现有流程准备并应用，其他地图仍等成功回到自由市场后生效。准备失败保留原角色与现有重试机制。地图导航不触发配置发布、换装或存档写入。单纯暂停恢复不产生换图、进场或换装事件。

## 4. Settings 页面和组件

共享 `createSettingsSubsystem` 根据 [WT 注册表](../../projects/world-travel/systems/game-settings/subsystem.mjs)或 [BB 注册表](../../projects/boss-battle/systems/game-settings/subsystem.mjs)选择页面。同一实例只允许一个活动页面。工厂在读取内容前拒绝未知 key 和并发调用，为每次打开分配独立的目标键，校验事件来源，并在结束时关闭窗口、输入消费者和监听器。

页面准备函数接收 `{params, content, signal, complete}`，返回组件 `tag`、渲染 `data`、同步处理函数和可选的 `onState`。导航通过 `onState` 核对按住状态，通过 `complete` 异步完成长按确认。同步结果和异步结果共用一次性关闭与中止保护。手柄走 `onInput`，组件事件走 `onEvent`。处理函数可以调用 `emit(name, data)` 更新窗口，返回 `undefined` 继续等待，返回业务结果则完成本次调用。只有角色页读取角色预览。读取失败时保留配置字段和保存功能。两产品均要求传入页面 key，拒绝无 key 的配置调用。

| 页面 | 表现组件 | 输入与显示 |
| --- | --- | --- |
| `basic`，两产品 | [共享左右菜单](../../projects/shared/game-settings/basic/basic-menu.browser.mjs)注册为 `wt-basic-menu` 和 `bb-basic-menu` | 默认选中左侧「角色配置」，右侧为 WT「地图导航」或 BB「BOSS 配置」。左右选择，South 确定，East 取消。点击直接确认 |
| `avatar-setting`，两产品 | `wt-settings`、`bb-settings` | 职业、移动速度和跳跃力。上下选行、左右调整，Start、Esc、× 或点遮罩保存并关闭 |
| `boss-setting`，仅 BB | `bb-settings` | 扎昆血量、蝙蝠魔数量、闹钟血量、鱼王血量和鱼王出场方式。操作与角色页相同，只比较本页的待生效值 |
| `map-router`，仅 WT | [`wt-map-router`](../../projects/world-travel/systems/game-settings/map-router/map-router.browser.mjs) | 单行平级 Tab。LB 上一张，RB 下一张，首尾循环。点击切换，East 或关闭按钮直接恢复游戏。方向键选点，South 按住 600 ms 传送或切子图，同场景保留窗口 |

基础菜单及导航忽略额外 Start 和按键重复。默认键盘对应 Enter、方向键、Z、X、Q、E，使用现有逻辑按键映射。新窗口遵循现有全屏控制面板互斥和焦点处理。注意原生按钮获得焦点可能让键盘采集暂停，实际验收需要混用点击和键盘。

导航窗口与配置窗口使用相同外框、遮罩、圆角和响应式约束。宽度上限 472px，水平留白合计至少 24px，高度不超过 `100dvh - 24px`。配置表单高度随展开内容变化，导航以同视口下配置默认展开的高度为设计基准。切换 Tab 不改变窗口尺寸。窄屏水平滚动，当前标签始终可见。

| 固定顺序 | 标签 | 稳定标识 |
| --- | --- | --- |
| 1 | 冰峰雪域 | `WorldMap020` |
| 2 | 时间停止之湖 | `WorldMap030` |
| 3 | 时间塔最底层 | `WorldMap031` |
| 4 | 水下世界 | `WorldMap040` |

M7 按 [WT M10.4 场景范围](../../projects/world-travel/scripts/m10/scope.mjs)与 CMS079 点位核对结果固定这四项。271 张场景中 237 张能直接匹配区域，34 张没有直接点位。时间塔最底层与时间停止之湖平级。世界总览、废矿区、自由市场和无匹配区域不单设 Tab。

**初始位置**　Settings 在打开导航时根据暂停场景的 `mapId` [自动定位](world-map-location.md)。优先显示普通点所在区域，其次选择入口所在区域，无匹配时显示冰峰雪域首点。首份页面数据直接指定该标签，保留上述顺序和子系统调用协议。见 [ML1–ML3 实施计划](world-map-location-plan.md)和[验收记录](../acceptance/evidence/world-map-location-ml3.md)。

每次打开导航读取一次地图描述，`wt-map-router` 复用同一个 `wt-world-map` 显示当前区域的底图和点位。切图不重读描述。加载失败时保留标签和退出操作。导航使用暂停时的 `mapId` 匹配选中区域的点位。匹配时由浏览器播放位置标记，地图模拟继续暂停。无匹配时隐藏位置标记，首次选择该图的第一个点。光标与标记相互独立。详见[大地图绘制设计](world-map.md)、[实施计划](world-map-plan.md)和 [WM6 验收记录](../acceptance/evidence/world-map-wm6.md)。
