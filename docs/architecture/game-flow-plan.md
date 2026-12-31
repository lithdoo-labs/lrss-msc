# Start 菜单与地图会话 · M1–M7 实施计划

**历史计划**　本文记录 M1–M7 验收时的路由。后续[配置拆分](settings-split.md)已将两产品的 Start 入口统一为左右菜单，并将 `game-setting` 拆为 `avatar-setting` 和 `boss-setting`。M1–M7 已通过本地验收。基线 `4eede47a2`。本页的 M1–M7 只用于这次菜单改造。页面、按键、参数和生命周期以[三子系统设计](game-flow.md)为准。以下路径相对仓库根目录，WT 指 `projects/world-travel/`，BB 指 `projects/boss-battle/`。

| 阶段 | 交付结果 | 通过后可以验证 |
| --- | --- | --- |
| M1 | 调用协议和调度测试 | 两产品各自的合法路径和错误分支 |
| M2 | WT 地图会话 | 无菜单也能跨 Frame 暂停和恢复 |
| M3 | WT Base 调度 | 真实栈上由 Base 打开现有配置，再回到原场景 |
| M4 | Settings 页面分发 | 同一子系统按产品注册页面，保留两款既有表单 |
| M5 | WT 基础菜单与地图导航 | 两个按钮、四个平级 Tab 和完整手柄流程 |
| M6 | BB 同步迁移 | 共用调度机制，Start 仍直达游戏配置 |
| M7 | 双产品发布回归 | 正式包、离线、长时间切换和异常清理 |

按表中顺序实施。M2 先由测试驱动调用带 `key` 的地图入口，三秒等待只用于测试。正式 WT 在 M3 接入 Base 循环前继续走原有无 `key` 入口，避免地图先返回而旧 Base 直接结束游戏。M3–M4 暂时保持 WT 的 Start 直达配置，直到 M5 两页及路由同时就绪。过渡状态不作为最终产品交付。

## M1　定义协议与产品路由

**代码范围**

- 新增 `projects/shared/game-flow/protocol.mjs`。定义 `initial`、`start`、`resume`、`basic`、`game-setting`、`map-router`、`save`、`cancel`，按来源校验数据。区分用户取消与框架 `cancelled()`。
- 新增 `projects/shared/game-flow/base.mjs`。实现单一输入生产者、顺序调用循环、一次暂停快照和结果分发。保留产品绑定名，Base 不读取地图内容或修改角色。
- 新增 WT 和 BB 各自的 `systems/base/routes.mjs`。WT 注册三种页面和右上角快捷路径，BB 只注册 `game-setting`。本阶段先用模拟 Frame 验证，暂不切换产品入口。
- 新增 `tests/regression/game-flow.test.mjs`，覆盖参数、调用次序、返回值、信号中止与资源计数。

**验收**

- [x] 分别记录 WT 基础菜单取消、配置保存、地图导航关闭、右上角直达配置和 BB 直接配置的调用序列，与设计表逐项一致。仅 `save` 后的下一次 `resume` 携带 `settings.values`，下一轮清空。
- [x] WT 首次启动保留 `settings: true`、`mapStateCache` 等选项，BB 可从 `null` 根输入启动。非法页面、错误来源和未识别 key 被拒绝。
- [x] 一次最多等待一个子调用。连续 100 轮调度，输入生产者创建一次，Base 结束关闭一次。强制取消、调用失败和错误响应均不会重复入栈或重复保存。
- [x] 运行 `node --test tests/regression/game-flow.test.mjs`。

**M1 实测记录**　Node.js v24.19.0 下，[调度测试](../../tests/regression/game-flow.test.mjs) 31 项通过，失败、取消和跳过各 0 项。另运行 `node --test projects/boss-battle/test/settings.test.mjs`，6 项通过。测试将两产品现有配置模型生成的快照交给[共享调度循环](../../projects/shared/game-flow/base.mjs)，按[协议](../../projects/shared/game-flow/protocol.mjs)逐次断言实际子系统名、参数和返回值。

| 路由 | 实测调用序列（括号表示此次恢复携带保存值） |
| --- | --- |
| [WT](../../projects/world-travel/systems/base/routes.mjs) 基础菜单取消 | initial → basic → resume |
| WT 保存后下一轮关闭地图 | initial → basic → game-setting → resume(values) → basic → map-router → resume |
| WT 右上角快捷入口 | initial → game-setting → resume → basic → resume |
| [BB](../../projects/boss-battle/systems/base/routes.mjs) 普通入口及快捷入口 | initial → game-setting → resume(values) → game-setting → resume |

两产品各连续执行 100 轮保存与取消交替的调度，WT 共 301 次子调用，BB 共 201 次。各自并发峰值为 1，输入生产者各创建、关闭一次，退出时信号监听器为 0。模拟未完成的子调用被强制中止，随后到达的保存结果没有触发恢复。产品入口保持原样，真实地图出栈和原地恢复留给 M2、M3 和 M6。

## M2　拆分 World Travel 地图会话与 Frame

**代码范围**

- 拆分 [WT 地图入口](../../projects/world-travel/systems/adventure-map/subsystem.mjs)，新增 `projects/world-travel/systems/adventure-map/game-session.mjs`。从 `frame()` 提升世界初始化、Handler、地图缓存、场景及资源域、模拟时钟、视口与场景订阅。沿用现有 `lrss.maps`，不再建立第二份地图缓存。
- 地图入口处理首次启动、暂停返回、恢复和最终退出。把原 `finally` 拆成按帧解绑和会话销毁。`frameSnapshots`、`npcFrameOwners` 按新 Frame 重绑。`shutdown`、`failed` 和初始化失败路径复用幂等清理。
- 调整 [WT 配置宿主](../../projects/world-travel/systems/game-settings/host.mjs)。拆分持久配置状态、Launcher 渲染域与每帧事件监听。检查职业资源加载条件，保留首次恢复、跨图 `arrived()` 和保存失败提示。
- 核对 [传送准备](../../projects/world-travel/systems/adventure-map/portal/host/portal-preparation.mjs)和 [地图读取](../../projects/world-travel/systems/adventure-map/portal/host/portal-runtime-bridge.mjs) 的信号来源。修改构造调用，按需调整这两个模块。禁止后续传送捕获第一次进入的 `frame.signal`。
- 扩展 [WT 运行测试](../../projects/world-travel/test/adventure-runtime.test.mjs)，新增 `projects/world-travel/test/map-session-resume.test.mjs`。用同一子系统实例先后创建不同 Frame，真正终止旧信号。需要调整导入清单时同步 [入口测试](../../projects/world-travel/test/game-entry.test.mjs)。

**验收**

- [x] 在非自由市场地图起跳，暂停后结束 Frame，等待至少 3 秒，再用新 Frame 恢复。新旧 Frame ID 不同，Handler、场景根、地图 ID、场景代次及玩家身份保持。恢复首个模拟步之前，位置、速度、朝向、怪物状态、技能冷却和效果剩余时间与暂停时一致。
- [x] 无配置变化时未再次读取启动地图、创建第二个世界、重播进场或重启 BGM。恢复后继续原跳跃，时钟不补算暂停时间。旧 Frame 的诊断入口失效，新入口可用。
- [x] 暂停恢复后通过真实传送门换图并返回。换图未完成时按 Start 不开启暂停；恢复后视口变更正常，旧事件不能改写新状态。
- [x] 重复 initial、无会话 resume 和重复 resume 均失败且不新建世界。初始化途中失败、运行中退出、暂停中退出均能释放资源一次。运行 `node --test projects/world-travel/test/map-session-resume.test.mjs` 与 `npm run test:runtime`。

**M2 实测记录**　Node.js v24.19.0 下，执行 `node --test projects/world-travel/test/map-session-resume.test.mjs`，[会话测试](../../projects/world-travel/test/map-session-resume.test.mjs) 9 项通过。测试直接调用同一个地图子系统实例，每次收到 `start` 后中止旧 Frame 信号。正式产品入口仍走无 `key` 的兼容路径。

| 验收场景 | 实测结果 |
| --- | --- |
| 空中暂停与恢复 | 在 `222010001` 起跳后等待至少 3 秒。新 Frame 的首步前快照与原快照一致，Handler、Avatar、地图实例、场景根和 BGM 节点保持，未重读启动图或重播进场。恢复后推进 20 ms，地图只前进 20 ms，角色继续上升。另在技能冷却与特效同时生效时通过 Launcher 暂停，验证剩余时间保持。 |
| 传送与事件 | 通过原地图的 `under00` 与 `top00` 往返 `222010001 → 222010000 → 222010001`，返回后再次暂停恢复。传送中 Start 无效，视口继续响应，旧输入、Launcher 和旧场景事件不影响新状态。中止会话会取消未完成的目标图读取。 |
| 非法调用与释放 | 拒绝重复启动、无会话恢复及运行中重复恢复。首次读取配置期间取消、场景创建失败、运行和暂停中退出、暂停中视口失败都已覆盖。重复执行清理后 Handler 和各已创建的渲染域只关闭一次。 |

`npm run test:runtime` 共 609 项，608 项通过，0 项失败，1 项跳过。验证了 NPC 诊断入口随 Frame 重绑、NPC 进度连续，以及无 `key` 入口仍在地图内打开配置。默认跳过的 DR-07 需要独立安装包。将 `M86_HANDOFF_BUNDLE` 指向本机已有的 `projects/world-travel/.work/source-build/out/fixtures/m86-package.json`，单独执行 `node --test --test-name-pattern="DR-07 isolated packaged worker" projects/world-travel/test/adventure-runtime.test.mjs`，1 项通过。该项覆盖历史安装包，当前 M2 通过源码测试验证。

另运行 `npm run test:entry`，15 项通过。将 WT 入口、配置、调度、技能和传送相关测试一起运行，50 项通过。两组都包含 WT 入口用例，数量不累加。技能回归测试的源码截取终点改到 Frame 绑定函数之前，保留原有技能断言。

## M3　World Travel 由 Base 接管调度

**代码范围**

- 修改 [WT Base](../../projects/world-travel/systems/base/subsystem.mjs) 和 WT 的 `systems/base/routes.mjs`，接入共享循环。完整产品先借现有表单验证 `initial → start → game-setting → resume`。M4 之前仅在调用边界适配现有表单直接返回的 values。历史双子系统夹具仍使用无 `key` 入口，按原样转发参数且不加载菜单。
- 修改 WT 地图入口、`game-session.mjs` 和 `systems/game-settings/host.mjs`。Start 与 Launcher 请求都先暂停，再返回 `start`。移除地图侧 `frame.call('game-settings')`。恢复时由地图校验和应用配置，保存与当前生效值分离。
- 新增 `projects/shared/game-flow/session-input.mjs`，参考 [BB 按键处理](../../projects/boss-battle/systems/boss-map/map-input.mjs)。恢复后屏蔽继承的按住状态，保留真实新按下。单次 Start 只处理非重复的按下边沿。
- 修改 [隔离构建的共享源码收集](../../projects/world-travel/scripts/source-build/shared-sources.mjs)，将 `projects/shared/game-flow/` 纳入源视图和摘要。核对 [source-view.mjs](../../projects/world-travel/scripts/source-build/source-view.mjs) 中的路径及复核规则。首次从产品入口导入共享模块时即完成此项。
- 更新 [配置回归测试](../../tests/regression/avatar-settings.test.mjs)、WT 的 `test/game-entry.test.mjs`、`test/adventure-runtime.test.mjs`、`test/settings.browser.test.mjs` 和 [构建输入测试](../../tests/integration/product-build-input.test.mjs)。保留没有 Settings 的历史夹具原有单次转发行为。

**验收**

- [x] 在真实 LoomRealm 运行中，地图返回后只有 Base，随后配置入栈。最大栈深为 2，配置结束后地图用新 Frame 恢复。地图子系统不再发起页面调用。
- [x] 空中开关配置和长按方向、South、East、LB、RB 后恢复，不发生额外跳跃、位移、攻击或技能。首次主动按键有效。连续恢复后右上角按钮仍仅触发一次。
- [x] 自由市场修改配置立即按原规则生效；外图修改后仍使用原配置，成功回到自由市场才应用。取消不写入，旧页面的延迟结果无效。
- [x] `npm run test:entry`、`npm run test:migration` 通过。隔离构建可解析共享模块，修改其内容会改变构建输入摘要。旧夹具不调用未注册的 Settings。

**M3 实测记录**　[浏览器测试](../../projects/world-travel/test/settings.browser.test.mjs)在本地安装的 WT PWA 上通过。复用本机已有的地图和资源数据，重新编译当前代码的 Base、地图、配置、配置浏览器组件与 NPC 脚本，并用固定版本 LoomRealm 生成安装包。未从 WZ 全量重建资源。

| 验收场景 | 实测结果 |
| --- | --- |
| 真实调用栈 | 渲染器收到的栈快照依次为 `[base, adventure-map] → [base] → [base, game-settings] → [base] → [base, adventure-map]`。Base ID 保持，地图 Frame ID 改变。WT 地图与配置宿主均已移除页面调用。 |
| 输入 | 空中关闭配置后继续落地。按住右方向、South、East、LB、RB 关闭配置，角色站立且坐标不变。松开后新按键有效。一次 Start 和两次 Launcher 点击只产生三个配置 Frame。 |
| 保存与生效 | 自由市场即时应用职业、速度和跳跃力。外图 `200000000` 保留原职业，回到 `910000000` 才应用新选择。离线重载后恢复存档。配置回归覆盖取消、无变化保存、延迟结果和框架中止。 |
| 构建与兼容 | `npm run test:entry` 15 项、`npm run test:migration` 177 项通过。隔离视图与工作区的 Base 和地图打包结果分别一致。逐个改动三个共享模块的测试副本，源码摘要均改变。旧夹具只调用一次地图。 |

为保留原有 16 KiB 增量限制，[NPC 目录生成器](../../src/presentation/components/ms-npc/scripts/catalog-source.mjs)对字段顺序完全一致的名称记录复用构造函数。固定目录数据逐项比对、生成源码与浏览器脚本复核均通过。地图可执行文件为 1,422,105 字节，比固定基线增加 9,306 字节。

补充回归中，`npm run test:runtime` 610 项全部通过，包含使用 M2 记录中历史安装包的 DR-07。另合跑地图会话、共享调度、WT 配置与 BB 配置测试，52 项通过。各组有重叠，不累加。

## M4　Settings 支持按产品分发页面

**代码范围**

- 改造 [共享子系统工厂](../../src/presentation/settings/subsystem.mjs)，新增[配置页](../../projects/shared/game-settings/form-page.mjs)。把原有配置校验、按键处理、预览读取和表单域创建移到配置页。工厂按产品页面表分发，统一管理结束、取消和清理。
- 调整 [WT 注册入口](../../projects/world-travel/systems/game-settings/subsystem.mjs) 与 [BB 注册入口](../../projects/boss-battle/systems/game-settings/subsystem.mjs)。先注册 `game-setting`，BB 继续传入 `panelFields(zakum)`。WT 移除 M3 的旧返回适配。BB 迁移前在 BB 边界保留旧调用适配，M6 撤掉。
- 复用 [配置窗口](../../src/presentation/settings/game-settings.browser.mjs) 和 [配置模型](../../projects/shared/game-settings/avatar-settings.mjs)。如需共享外框样式，提取 `src/presentation/settings/modal-style.mjs`。不改变字段、存档键、预览和保存语义。
- 更新 `tests/regression/avatar-settings.test.mjs`，新增 `tests/regression/settings-pages.test.mjs`，覆盖来源校验、非法 key、取消、预览失败和重复完成。

**验收**

- [x] 两产品配置页均可进入和保存。WT 仍有三项配置，BB 保留扎昆血量、蝙蝠魔数量及对应预览。旧存档仍可读取，两个产品互不写入对方的存档。
- [x] 每次调用只创建一个页面。错误来源不能提交配置，重复事件只提交一次。用户取消、框架中止、挂载失败后没有残留窗口、消费者、监听和预览。
- [x] 只有配置页请求角色预览。BB 拒绝 `basic` 和 `map-router`。运行 `node --test tests/regression/avatar-settings.test.mjs tests/regression/settings-pages.test.mjs`，以及 `npm run test:avatar-presets --workspace adventure-island`。

**M4 实测记录**　[共享工厂](../../src/presentation/settings/subsystem.mjs)按注册表选择一个页面。两款产品只注册 [game-setting](../../projects/shared/game-settings/form-page.mjs)。WT 直接使用带 key 的返回协议。BB 入口仍支持原地图的无 key 调用，传给事件监听器的 Frame 保持原对象。

| 验收项 | 实测结果 |
| --- | --- |
| 配置与页面 | `node --test tests/regression/avatar-settings.test.mjs tests/regression/settings-pages.test.mjs` 16 项通过。WT 三项、BB 五项可保存。BB 验证了八臂合计、三阶段血量和蝙蝠魔数量选项。 |
| 分发与清理 | 未注册页面和并发调用在读取预览前被拒绝。测试注册的非配置页没有读取预览。错误来源、旧目标和重复提交无效。预览失败仍可操作。取消、框架中止、挂载失败和预览未完成时退出均已验证清理。 |
| 角色预设 | `npm run test:avatar-presets --workspace adventure-island` 4 项通过，包含 Chromium 五套职业预览。 |
| 安装包浏览器回归 | [WT](../../projects/world-travel/test/settings.browser.test.mjs) 1 项、[BB 配置](../../projects/boss-battle/test/settings.browser.test.mjs)和[离线存档](../../projects/boss-battle/test/settings-release.browser.test.mjs)合计 3 项通过。两款产品分别验证保存后另一款存档不变。BB 从缺少移速和跳跃力的旧存档恢复，两项均补为 100%。预览打开前、打开后、关闭后的资源引用数依次为 1,114、1,125、1,114。 |
| 附加回归 | `npm run test:entry` 15 项、`npm run test:migration` 177 项通过。共享调度和 BB 配置测试合跑 37 项通过。 |

验收使用本机已有的 WT 源构建报告、通过摘要校验的资源包和解析器。角色预设与 BB 构建使用本地 Git LFS 中的 WZ。WT 浏览器验收重新编译当前版本的三个子系统和配置组件，复用已有资源数据，未从 WZ 全量重建 WT。

## M5　World Travel 基础菜单与地图导航

**代码范围**

| 位置，均相对 WT | 改动 |
| --- | --- |
| [基础菜单](../../projects/shared/game-settings/basic/)下的 `page.mjs`、`basic-menu.browser.mjs` | 新增基础菜单逻辑和 `wt-basic-menu`。只返回选择结果，由 Base 决定下一次调用 |
| `systems/game-settings/map-router/` 下的 `page.mjs`、`map-tabs.mjs`、`map-router.browser.mjs` | 新增四项静态目录、Tab 选择逻辑和 `wt-map-router`。切换只更新当前页，无需新建 Frame 或 RenderDomain |
| `systems/game-settings/` 下的 `subsystem.mjs`、`game-settings.browser.mjs` | 注册 WT 的三个页面及两个新组件。沿用现有浏览器脚本入口和模态窗口互斥规则 |
| `systems/base/routes.mjs` | 普通 Start 改为 `basic`，右上角快捷入口直达 `game-setting`。仅接受本页允许的结果 |
| `scripts/test-hub/settings-content.mjs` | 通过现有编译及校验流程纳入新组件。核对产物，无需增加子系统或独立浏览器脚本 |
| `test/settings.browser.test.mjs`、新增 `test/game-menu.browser.test.mjs` | 更新 Start 和 Enter 的预期，测试基本菜单、平级 Tab、按钮及混合操作 |

同步更新 [变身交接集成测试](../../tests/integration/morph-handoff.browser.test.mjs) 中 WT 的配置入口。BB 仍直接打开配置。保留 [双产品共存测试](../../tests/delivery/pages-coexistence.test.mjs) 对快捷按钮的覆盖。

**验收**

- [x] Start 后游戏暂停。两个大按钮在中央水平排列，左侧默认选中。左右定向选择，South 确认，East 取消。长按、双击及反复 Start 不会打开多个页面。
- [x] 基础菜单在目标页出现前释放焦点并退出。任一时刻最多一个菜单对话框。先后两次调用 Settings 之间地图保持暂停。关闭任意功能页直接恢复游戏。
- [x] 导航每次默认冰峰雪域。按 RB 依次经过时间停止之湖、时间塔最底层、水下世界，下一次回到冰峰雪域。LB 反向循环。点击任一标签时选中态和内容名称一致。无层级、无额外标签、无地图图片读取或地图 Canvas。
- [x] 宽屏及窄屏横向均核对配置和导航窗口的外框尺寸、遮罩、关闭入口及标签可见性。Tab 不换行、不裁掉当前标签，切换不改变窗口高度。点击后仍可用键盘和手柄。与全屏控制面板互斥。
- [x] 在自由市场和外图各完成一次配置保存、基础菜单取消和地图关闭。后两条路径没有配置提交、存档写入、角色重建或换图。核对 `npm run test:settings:browser --workspace adventure-island` 与新增的 `node --test projects/world-travel/test/game-menu.browser.test.mjs`。

**M5 实测记录**　[WT 路由](../../projects/world-travel/systems/base/routes.mjs)已切到基础菜单。三个页面使用同一个 Settings 子系统和浏览器脚本。[基础菜单](../../projects/shared/game-settings/basic/page.mjs)只返回选择结果。[地图导航](../../projects/world-travel/systems/game-settings/map-router/page.mjs)按[固定目录](../../projects/world-travel/systems/game-settings/map-router/map-tabs.mjs)切换。两页沿用[共享模态样式](../../src/presentation/settings/modal-style.mjs)。

| 验收项 | 实测结果 |
| --- | --- |
| 安装包与调用栈 | `npm run test:settings:browser --workspace adventure-island` 通过。Start 依次调用两个独立的 Settings Frame，调用之间回到同一 Base。栈深最多为 2，空中暂停期间坐标不变，恢复后继续落地。右上角直接打开原表单。 |
| 菜单与输入 | `node --test projects/world-travel/test/game-menu.browser.test.mjs` 通过。两张场景的常规操作共创建 14 个 Settings Frame 和 14 个对话框实例。覆盖长按、双击、重复 Start、手柄、键盘、鼠标、触控、双向循环与重新打开。全屏控制面板与菜单在两种打开顺序下均互斥。渲染器重新插入同一节点时，保留当前选项、焦点和模态状态。 |
| 窗口与内容 | 1000 × 720 视口下两个窗口均为 472 × 491，375 × 270 下均为 351 × 246。关闭按钮位置、遮罩与圆角一致。四项保持单行，当前标签完整可见，内容只有选中名称。页面测试确认两页内容读取次数均为 0。 |
| 恢复与存档 | 在自由市场 `910000000`、天空之城 `200000000` 分别保存移速 110%、120%。每次保存各写入一次。取消基础菜单、East 退出导航和点击关闭都没有额外提交或写入。场景、角色节点和地图 ID 保持不变。 |
| 附加回归 | 变身交接 2 项、双产品共存 1 项、调度与配置 47 项、角色预设 4 项、入口 15 项、迁移 177 项、运行时 610 项通过。 |

WT 重新编译当前三个子系统和浏览器组件，校验并重新打包已验证的资源数据，未从 WZ 全量重建。BB 重新构建安装包。浏览器使用模拟标准手柄，未连接实体手柄。

## M6　Boss Battle 接入同一调度协议

**代码范围**

- 修改 [BB Base](../../projects/boss-battle/systems/base/subsystem.mjs) 与 BB 的 `systems/base/routes.mjs`。使用共享循环，Start 和 Launcher 都直接调用 `game-setting`。
- 拆分 [BB 地图入口](../../projects/boss-battle/systems/boss-map/subsystem.mjs)，新增 `projects/boss-battle/systems/boss-map/game-session.mjs`。迁移 player、host、场景、HUD、预加载、Boss 状态、配置与时钟。拆开 `openSettings()` 中的暂停、快照、保存和市场换装。检查 `travel()` 的信号及失败重试。
- 调整 `systems/boss-map/map-input.mjs` 复用恢复按键规则，保留 Boss 专属的传送和按键排队。移除 `systems/game-settings/subsystem.mjs` 的过渡适配。核对 [BB 浏览器入口](../../projects/boss-battle/presentation/game-settings.browser.mjs) 和 [构建脚本](../../projects/boss-battle/scripts/build.mjs)，不打包 WT 菜单页面。
- 扩展 BB 的 `test/settings.test.mjs`、`test/settings.browser.test.mjs`、`test/settings-release.browser.test.mjs` 和 `test/initialization.test.mjs`，新增 `test/map-session-resume.test.mjs`。

**验收**

- [x] Start 直达原 BB 配置表单，未注册 WT 的两个新组件。新旧帧之间没有重复启动或额外入场，最大栈深为 2。
- [x] 在自由市场、飞船和扎昆战斗中分别暂停恢复。无配置变化时角色运动、Boss 血量和阶段、HUD、预加载及音轨连续。暂停时间不进入战斗结算，恢复后传送可用。
- [x] 属性修改、角色切换、扎昆血量和蝙蝠魔数量仍遵循 BB 生效规则。验证市场换装失败重试、离线重启、存储不可写和旧存档。WT 存档保持原值。
- [x] 运行 `node --test projects/boss-battle/test/map-session-resume.test.mjs`、`npm run test:browser --workspace boss-battle` 和 `npm run test:products`。两个产品均已移除旧调用适配。

**M6 实测记录**　[BB Base](../../projects/boss-battle/systems/base/subsystem.mjs)使用 M1 已定义的[产品路由](../../projects/boss-battle/systems/base/routes.mjs)。从 WT 抽出[共享地图会话](../../projects/shared/game-flow/map-session.mjs)，支持恢复时等待异步换装完成。[BB 游戏会话](../../projects/boss-battle/systems/boss-map/game-session.mjs)持有场景与战斗状态。BB 只接受带 key 的地图入口。两产品均拒绝无页面 key 的 Settings 调用。历史 WT 双子系统包保留单次地图入口。

| 验收项 | 实测结果 |
| --- | --- |
| 调用栈及安装包 | 安装包包含三个 worker。浏览器跟踪到同一 Base 先后调用 `boss-map → game-settings → boss-map`，两次地图 Frame ID 不同，最大栈深为 2。BB 配置脚本及 worker 均未包含 WT 菜单组件，浏览器也没有注册这两个元素。 |
| 地图与战斗 | [地图会话测试](../../projects/boss-battle/test/map-session-resume.test.mjs) 8 项通过。受控时钟模拟暂停 60 秒，飞船和扎昆战斗恢复后，首步均只推进 20 毫秒。角色运动、Boss 状态和场景保持原对象，无额外入场。另用受伤的扎昆本体第一阶段夹具，在暂停期间送达预加载确认，恢复后只启动一次对应攻击。 |
| 保存、重试与释放 | 市场换装失败保留原角色，同值重试成功，只写入一次。传送读取失败后，重新按方向键上可正常传送。暂停和运行中终止均释放角色、域、订阅、计时器与输入监听。旧帧退出后会话信号继续有效。会话结束时中止在途传送，迟到的读取结果没有触发入场。 |
| 浏览器 | `npm run test:browser --workspace boss-battle` 8 项通过。覆盖市场、飞船 12 只蝙蝠魔、扎昆战斗的暂停和恢复。核对角色、音轨播放器、HUD、预加载、配置生效时机与 WT 存档隔离。离线重启、旧存档、损坏存档及写入受限均通过。预览打开前、打开后与关闭后的资源引用分别为 1,114、1,125、1,114。 |
| 双产品 | `npm run test:products` 两组分别通过 116 项和 2 项，无跳过。覆盖初始内容、技能与战斗、传送、两款产品同源安装和刷新、BB 触控与手柄配置。 |
| 附加回归 | 共享调度、页面及两产品配置合跑 54 项，WT 地图会话 11 项，WT 菜单与配置安装包各 1 项，入口 15 项、迁移 177 项通过。`npm run test:runtime` 610 项全部通过，DR-07 使用 M2 记录的本地历史安装包。各组有重叠，不累加。 |

首轮浏览器回归发现已显示场景短暂加载时 Start 被丢弃。恢复 BB 原有的单次按键排队后重新构建并验证，初始加载和换图期间仍不排队。WT 配置回归曾在连续换装后等待法师动作超时。测试现等到地图重新入栈且角色动画恢复推进后再发按键，复验通过。

BB 重新构建安装包。WT 复用已验证的资源，重新编译三个子系统与浏览器组件并重打包。浏览器验收使用模拟标准手柄、键盘、鼠标及触控，未连接实体手柄。

## M7　发布流程与双产品验收

**代码和产物核对**

- 检查 WT 的 [安装包组装](../../projects/world-travel/scripts/test-hub/build.mjs)、[配置打包](../../projects/world-travel/scripts/test-hub/settings-content.mjs)、[正式包校验](../../projects/world-travel/scripts/pwa/verify-staging.mjs)、[BB 打包](../../projects/boss-battle/scripts/build.mjs)及[旧版本对照工具](../../tools/verification/compare-original-game.mjs)。只有打包或校验不覆盖新路径时才修改。保留现有子系统数量、内容摘要、离线预算与历史夹具校验。
- 将 M1–M6 新增用例纳入根 `package.json`、产品测试入口或已有 [PWA CI](../../.github/workflows/pwa-ci.yml) 对应测试组。检查 `tests/delivery/pages-coexistence.test.mjs` 和 `tests/integration/morph-handoff.browser.test.mjs` 在正式包上覆盖双产品路径。
- 在 `docs/acceptance/evidence/` 下新增本次实测记录，列明提交、框架版本、两产品包标识、环境、运行命令、通过数、跳过原因、失败复现和截图或计数日志。同步更新 [玩家配置](avatar-configuration.md) 与 [BB 配置](boss-battle-settings.md) 的实际入口说明。

**验收**

- [x] 完整产品各三个注册项，WT 为 `base / adventure-map / game-settings`，BB 为 `base / boss-map / game-settings`。Game Entry、Launch Manifest 和实际 worker 模块一致。历史 WT 双子系统夹具仍可运行。
- [x] 两产品分别进行至少 100 次实际暂停恢复，WT 覆盖取消、导航、配置三条路径。比较第一轮和末轮正常游戏状态，设备生产者始终为 1，当前地图输入消费者为 1，菜单窗口和页面监听均回到 0。存活计时器、订阅、场景域与资源计数不随循环增长。暂停中退出后确认会话资源全部释放。
- [x] 通过冷启动、离线刷新、同源双产品交替使用、换图往返、变身后配置、长按退出及暂停期间终止测试。出现跳过或设备不可用时标为未验证，不能据此报告通过。
- [x] 按仓库 [README](../../README.md) 准备固定框架和构建依赖后，从仓库根目录执行下列回归。各阶段新增测试若尚未由下列命令覆盖，另行逐项执行。

```powershell
npm run build:framework
npm run build
npm run pwa:verify
npm run test:entry
npm run test:migration
npm run test:runtime
npm run test:settings:browser --workspace adventure-island
npm run test:products
npm run test:menu:browser
node --test tests/integration/morph-handoff.browser.test.mjs
npm run test:release-chromium
node tools/verification/compare-original-game.mjs
```

**M7 实测记录**　产品代码 `7414a3687`。两款正式包各注册三个子系统，历史 WT 双子系统对照通过。两款游戏各完成 100 轮暂停恢复，WT 分别进入配置 34 次、导航 33 次、取消 33 次。每轮恢复后均保留原场景，暂停中终止后活跃资源引用归零。根目录各组 Node 测试共 994 项通过，0 项跳过。构建、正式包校验和旧版对照均通过。详见[验收记录](../acceptance/evidence/game-flow-m7.md)与[逐轮计数](../acceptance/evidence/game-flow-m7.csv)。输入使用键盘、鼠标、模拟手柄和触控模拟，未验证实体手柄、Android 真机和远端 CI。

**回退边界**　M2 无法原地恢复时先修复会话拆分，保留原入口。切换新协议后若出现黑屏、状态丢失、存档串用或无法返回，按产品一起回退 Base、Map 与 Settings 的调用边界和对应产物。不要混装两套调用协议，也不要用重新加载自由市场代替恢复。
