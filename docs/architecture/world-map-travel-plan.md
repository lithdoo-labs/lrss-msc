# World Travel 地图传送 · MT1–MT7 实施计划

**状态**　MT1–MT7 已完成本地验收。远端 CI 未触发。起点为 `a0b5fe2db`。交互、数据结构、调用协议及异常处理以[选点与传送设计](world-map-travel.md)为准。现有能力见 [M1–M7](game-flow-plan.md)、[WM1–WM6](world-map-plan.md) 和 [USB 回归记录](../acceptance/evidence/game-flow-usb.md)。各阶段的命令、结果、异常和适用范围见[MT7 验收记录](../acceptance/evidence/world-map-travel-mt7.md)。下列工作表保留实施时的阶段边界。

| 阶段 | 交付 | 阶段结束时的可用范围 |
| --- | --- | --- |
| MT1 | V2 目的地和出生点 | 正式包可离线复验，现有四图和位置标记照常显示 |
| MT2 | 四向选择算法 | 独立测试能遍历所有点，尚未接入页面 |
| MT3 | 选点、名称、状态显示 | 正式窗口可移动光标和切图，不能提交传送 |
| MT4 | 长按与子图切换 | 子图在当前页面打开，普通点确认通过隔离的页面测试验证 |
| MT5 | Base 与地图恢复协议 | 通过调用栈测试验证请求只转交一次，正式入口仍未开放普通点传送 |
| MT6 | 实际跨图传送 | 接通地图执行端后开放普通点，验证全部目的地、失败恢复和离线操作 |
| MT7 | USB 真机与发布回归 | 完成双产品、长循环与受影响功能验证，归档证据 |

**执行约定**　所有命令从仓库根目录运行。`WT/` 代表 `projects/world-travel/`，`Router/` 代表 `WT/systems/game-settings/map-router/`，`Map/` 代表 `WT/systems/adventure-map/`。标为新增的文件由该阶段创建。每阶段补测试、执行对应命令、复跑受影响的前序用例，再记录提交、改动、命令、结果和未验证项。失败、跳过和缺少真实输入的条目保持未勾选。

按[仓库说明](../../README.md)准备依赖、固定框架、CMS079 的 LFS 文件和 `WZ_PYTHON_CHECKOUT`。首次执行 `npm run build:framework`。安装内容、Worker 或浏览器脚本变更后，先执行 `npm run build` 和 `npm run pwa:verify`，核对正式包标识与当前代码，再运行依赖正式包的测试。使用已构建归档时记录来源。

## MT1　目的地数据与发布校验

**代码**

| 文件 | 工作 |
| --- | --- |
| [extract-world-map.py](../../projects/world-travel/scripts/test-hub/extract-world-map.py) | 校验 `Map.wz` 和 `String.wz`，在原有四图提取中增加必要的入口标题、`MapLink`、`info/parentMap` 和场景中文名称 |
| [build.mjs](../../projects/world-travel/scripts/test-hub/build.mjs)、[world-map-content.mjs](../../projects/world-travel/scripts/test-hub/world-map-content.mjs) | 传入最终场景计划，分离按 ID 过滤与按完整场景生成动作。输出 V2、统计和逐点目的地清单。复验时用 [field-codec.mjs](../../projects/world-travel/scripts/test-hub/field-codec.mjs) 读取压缩场景，保留无需源 WZ 的独立检查 |
| 新增 `WT/scripts/test-hub/world-map-destinations.mjs` | 实现入口映射、默认主要场景和显式覆盖，按原始序号解析出生点。复用移动模拟与自动门判定选择落点，报告落差、候选数和失败原因 |
| [settings-content.mjs](../../projects/world-travel/scripts/test-hub/settings-content.mjs)、[page.mjs](../../projects/world-travel/systems/game-settings/map-router/page.mjs) | 安装和验证一条 V2 描述，透传检查结果。页面可读取 V2，保留 V1 只读浏览和未知版本降级 |
| [world-map-content.test.mjs](../../projects/world-travel/test/world-map-content.test.mjs)、[world-map-package.test.mjs](../../projects/world-travel/test/world-map-package.test.mjs)、[settings-pages.test.mjs](../../tests/regression/settings-pages.test.mjs) | 区分提取与完整场景测试。安装测试从发布包读取场景正文，保留原点位投影和像素断言，增加坏数据、版本与两产品隔离用例 |

**验收**

- [x] 执行 `npm run test:world-map:content`。在真实 CMS079 上验证名称、链接和范围，在小样本上覆盖源顺序、过滤、显式覆盖、重名出生点、距离相等及无可用落点。提取测试可在正式包生成前独立运行。
- [x] 重建并复验，执行 `npm run test:world-map:package`。从正式包读到 271 个场景、1 条 V2 描述、9 张原图。四图分别保留 38、72、12、22 点，237 个场景有位置，34 个无位置。144 个点均有名称和唯一动作，143 个不同的普通目标与 1 个子图入口。BB 无导航内容。
- [x] 验证 118 个单场景点、25 个普通多场景点与 `030/32 → 031`。核对 `020/0` 的三个原始 ID 及目标 `200000000`，子图 12 个场景匹配，`020/33`、`031/12`、`040/20` 仍被过滤。
- [x] 实际扫描 237 个场景的 762 个 `sp`，200 个场景含重名出生点。保存每个直达目的地的序号和 2 秒落地结果，143 个均通过。以 `211030000` 验证长短落差的选择。相同输入重复生成相同结果。
- [x] 在副本中注入未知动作、混合字段、目标不属于点位、缺失场景、错误子图、自指、错误序号及重复落点，校验均能拒绝。执行 `node --test tests/regression/settings-pages.test.mjs tests/delivery/travel-cache.test.mjs`、`npm run test:world-map:browser` 和 `npm run test:menu:browser`，原浏览、定位、退出行为通过。

## MT2　方向选择与初始光标

**代码**

| 文件 | 工作 |
| --- | --- |
| 新增 `Router/world-map-navigation.mjs` | 实现四向邻接表、按 ID 查点、每图首次和再次选中规则、普通点与子图操作判定。输入为点位、暂停场景和本次页面选择，不读取 DOM 或内容服务 |
| 新增 `WT/test/world-map-navigation.test.mjs` | 用小图验证方向边界和排序，读取 MT1 正式包四图，从每个点按真实方向边做广度优先搜索，并回放求出的路径 |
| [world-map-layout.test.mjs](../../projects/world-travel/test/world-map-layout.test.mjs) | 交叉验证原始锚点、当前位置和选中点。复用 [world-map-layout.mjs](../../projects/world-travel/systems/game-settings/map-router/world-map-layout.mjs) 的坐标约定 |

**验收**

- [x] 执行 `node --test projects/world-travel/test/world-map-navigation.test.mjs projects/world-travel/test/world-map-layout.test.mjs`。正前方、恰好 45°、略超 45°、背向、等距、稀疏 ID、空图、单点和边缘无邻居均符合设计。
- [x] 四图分别可达 1,406、5,112、132、462 组有序起终点，总计 **7,112 / 7,112**。按最短路径计算，各图最远的两点分别需要 9、13、5、6 步。失败输出起点、终点和相邻点，禁止跨图或边界绕回补足可达率。
- [x] 验证同次打开记忆优先、当前位置次之、首点兜底。重开后默认 `020`。覆盖无标记自由市场、武器店与天空之城共点、时间通道跨图命中。当前位置和缩放不改变方向表。

## MT3　接入导航窗口与选点显示

**代码**

| 文件 | 工作 |
| --- | --- |
| [page.mjs](../../projects/world-travel/systems/game-settings/map-router/page.mjs) | 创建本次页面的选择状态，处理四向按下。Tab 切换分配新序号，核对当前图就绪与不可用回报，发出选点增量事件 |
| [map-router.browser.mjs](../../projects/world-travel/systems/game-settings/map-router/map-router.browser.mjs) | 保持原窗口、焦点和标签滚动。显示选中名称、同场景或子图信息，传递就绪状态及选择变化。普通传送开放前不显示可执行的传送提示 |
| [world-map.browser.mjs](../../projects/world-travel/systems/game-settings/map-router/world-map.browser.mjs) | 在原缩放容器增加独立选中层，复用 `spotAnchor`。报告静态图就绪、失败或不可见，清理旧请求并支持重连 |
| [settings-pages.test.mjs](../../tests/regression/settings-pages.test.mjs)、[world-map.browser.test.mjs](../../projects/world-travel/test/world-map.browser.test.mjs)、[game-menu.browser.test.mjs](../../projects/world-travel/test/game-menu.browser.test.mjs) | 将方向键无效的旧预期拆为就绪前、就绪后，检查光标、名称、标记、绘制计数、暂停及窗口适配 |

**验收**

- [x] 执行 `node --test tests/regression/settings-pages.test.mjs` 和 `npm run test:world-map:browser`。一个新按下移动一点，重复按下不连跳。四图分别记忆光标，点击、触摸、LB/RB、Q/E 切图规则一致。East 等原有关闭方式均恢复原场景。
- [x] 重建复验后执行 `npm run test:menu:browser`。在 1000 × 720、375 × 270、375 × 760 检查光标中心、玩家标记重叠、长名称、标签与页脚。窗口外框与配置页一致，旋转、移动节点和重新连接后焦点与选择正确。
- [x] 连续移动光标时，底图绘制次数、资源申请数和解码数无增量。玩家、摄像机、游戏时钟及配置不变。切图时仅显示新图的选择，A → B → A 迟到结果无效。
- [x] 描述缺失、底图加载中或失败时仍可换图、退出，不能积压操作。仅位置标记失败时可继续选点。关闭后无残留光标、监听和活动资源引用。

## MT4　长按确认与子地图切换

**代码**

| 文件 | 工作 |
| --- | --- |
| [共享 Settings 宿主](../../src/presentation/settings/subsystem.mjs) | 将可选 `onState` 接到原 controls consumer，给页面提供受 `done` 和 `signal` 保护的异步 `complete(value)`。保留同步结果、失败处理和单次清理 |
| 新增 `Router/world-map-hold.mjs` | 封装 600 ms 阈值、时钟、单次计时、取消及等待释放。允许测试注入时钟。到期前后都校验当前按压与选择 |
| [page.mjs](../../projects/world-travel/systems/game-settings/map-router/page.mjs)、[WT 页面注册](../../projects/world-travel/systems/game-settings/subsystem.mjs) | 区分同场景、子图和普通传送。子图复用切 Tab 操作。普通点完成路径先在测试页面接通，正式注册在 MT6 接好执行端后再启用 |
| [map-router.browser.mjs](../../projects/world-travel/systems/game-settings/map-router/map-router.browser.mjs)、[world-map.browser.mjs](../../projects/world-travel/systems/game-settings/map-router/world-map.browser.mjs) | 按当前选择显示提示和独立进度，失焦、隐藏、不可见及节点断开时取消。浏览器只能报告显示状态，不能提交目的地 |
| 新增 `WT/test/world-map-hold.test.mjs`，扩展 [settings-pages.test.mjs](../../tests/regression/settings-pages.test.mjs)、[game-menu.browser.test.mjs](../../projects/world-travel/test/game-menu.browser.test.mjs) | 覆盖可控时钟、异步完成和关闭竞争，浏览器验证真实计时、进度清理及子图切换 |

**验收**

- [x] 执行 `node --test projects/world-travel/test/world-map-hold.test.mjs tests/regression/settings-pages.test.mjs`。按下即松开或 599 ms 松开均不提交。持续按住时 600 ms 执行一次，到 601 ms 和 2 秒时仍只有一次。另测回调延迟、重复按下、仅收到按住快照，均不能重复触发。
- [x] 分别在计时中松键、改选、切图、按 East、点遮罩、失焦、隐藏、设备断开导致状态清空、Frame 中止、宿主关闭和 DOM 重连。每项均无迟到提交或残留进度。取消和到期同时发生时最多产生一个终态。
- [x] 从基础菜单持续按住 South 进入导航不会自动确认。松开再按住 `030/32` 只切到 `031`，不会自动传送。未新增 Frame，游戏仍暂停，East 直接回游戏。玩家在 `220050300` 时，首次进入子图定位到 `031/0` 并显示「已在此地图」。
- [x] 隔离测试中普通点只返回一次 `{key:'travel', regionId, spotId}`，同场景不返回。重建复验后执行 `npm run test:menu:browser`、`npm run test:products`，进度不触发底图重绘，基础菜单、配置页及 BB 行为保持原样。

## MT5　Base 调度与一次性恢复请求

**代码**

| 文件 | 工作 |
| --- | --- |
| [protocol.mjs](../../projects/shared/game-flow/protocol.mjs)、[WT routes.mjs](../../projects/world-travel/systems/base/routes.mjs) | 按产品、页面和精确字段校验 `travel`，构造 `{key:'resume', travel:{regionId, spotId}}`。排除初始调用夹带传送、配置与传送混传、未知或多余字段。沿用 [Base 循环](../../projects/shared/game-flow/base.mjs) |
| [WT 地图 subsystem.mjs](../../projects/world-travel/systems/adventure-map/subsystem.mjs)、[game-session.mjs](../../projects/world-travel/systems/adventure-map/game-session.mjs) | 明确 WT 的恢复参数校验、按 Frame 保管请求和清理边界。验证 `binding → running` 先后关系。沿用[共享地图会话](../../projects/shared/game-flow/map-session.mjs)与[恢复输入隔离](../../projects/shared/game-flow/session-input.mjs) |
| [game-flow.test.mjs](../../tests/regression/game-flow.test.mjs)、[WT map-session-resume.test.mjs](../../projects/world-travel/test/map-session-resume.test.mjs)、[BB map-session-resume.test.mjs](../../projects/boss-battle/test/map-session-resume.test.mjs) | 用受控地图接收端验证协议与一次消费，补真实会话的参数冲突、取消及旧请求隔离测试。正式注册仍不发出未接通的传送请求 |

**验收**

- [x] 执行 `node --test tests/regression/game-flow.test.mjs tests/regression/settings-pages.test.mjs` 与 `npm run test:products`。记录 `adventure-map → basic → map-router → adventure-map(resume, travel)` 的参数和结果。只有一个 Base 和设备生产者，栈深不超过 2，传送不重新执行 `initial`。
- [x] 仅 WT 导航可返回传送。拒绝 BB、基础菜单和配置页伪造的结果，拒绝错误类型、无效区域、非规范点号、原始坐标、额外 `mapId`、混入 `settings` 或启动参数夹带 `travel`。合法格式但不存在的点由 MT6 的内容校验拦截。
- [x] 请求只交给本次恢复的地图 Frame。未进入运行态、取消或会话结束时无提交。重复回调和下次普通恢复均不重放。隔离从菜单带入的 South 与方向键，新的真实按下仍生效。
- [x] 重建复验后执行 `npm run test:migration`、`npm run test:menu:browser`。基础菜单取消、导航取消、配置保存、右上角入口、页面失败恢复和 BB 直达配置均通过。无额外配置写入或地图内容读取。

## MT6　跨图执行、落地与失败恢复

**代码**

| 文件 | 工作 |
| --- | --- |
| 新增 `Map/portal/logic/world-map-travel.mjs`，接入 [WT 地图宿主](../../projects/world-travel/systems/adventure-map/subsystem.mjs) | 使用安装包 V2 核验点位、动作、成员关系、当前场景与源会话。仅在有效恢复期间消费一次，生成 `world-map` 候选。在正常输入或模拟抢先触发其他入口前发起准备 |
| [portal-decision.mjs](../../projects/world-travel/systems/adventure-map/portal/logic/portal-decision.mjs)、[portal-target-resolve.mjs](../../projects/world-travel/systems/adventure-map/portal/logic/portal-target-resolve.mjs) | 在进入通用候选决策前拒绝同图和冲突请求，复用现有 token。新增精确落点分支，匹配场景、出生点类型、名称及 `sourceOrder`，保持普通门重名拒绝 |
| [portal-runtime-bridge.mjs](../../projects/world-travel/systems/adventure-map/portal/host/portal-runtime-bridge.mjs)、[portal-preparation.mjs](../../projects/world-travel/systems/adventure-map/portal/host/portal-preparation.mjs) | 透传来源，保留目标计划、代次、技能、NPC、提交及中止校验。向当前有效的导航请求报告提交前可恢复错误。复用 [portal-transaction](../../projects/world-travel/systems/adventure-map/portal/host/portal-transaction.mjs) 和 [portal-handoff](../../projects/world-travel/systems/adventure-map/portal/host/portal-handoff.mjs) |
| [WT Settings 注册](../../projects/world-travel/systems/game-settings/subsystem.mjs)、[host.mjs](../../projects/world-travel/systems/game-settings/host.mjs)、[Launcher 浏览器组件](../../src/presentation/settings/game-settings.browser.mjs) | 执行端接通后启用普通点确认，移除阶段性限制。复用 Launcher 的状态提示显示传送失败，独立于配置保存和换装重试 |
| 新增 `WT/test/world-map-travel.test.mjs`、`WT/test/world-map-travel.browser.test.mjs` | 前者从正式包逐点验证真实请求、解析、准备、提交和落地。后者在正式游戏用方向与长按走完整链路，验证离线、同图、子图和异常恢复 |
| [WT 入口检查](../../projects/world-travel/test/game-entry.test.mjs) | 将地图宿主导入的 `./portal/logic/world-map-travel.mjs` 加入固定依赖清单，保留完整的入口限制 |
| [WT 会话测试](../../projects/world-travel/test/map-session-resume.test.mjs)、[准备](../../tests/regression/portal-preparation.test.mjs)、[交接](../../tests/regression/portal-handoff.test.mjs)、[取消](../../tests/regression/portal-cancellation.test.mjs) | 增加恢复到传送、提交前拒绝、准备期间中止、过期回调和资源释放断言，保留其他传送来源回归 |

**验收**

- [x] 重建复验后执行 `node --test projects/world-travel/test/world-map-travel.test.mjs`。从自由市场等不同于目标的源场景出发，143 个普通点逐一走到实际跨图提交。逐项比对目标 ID、出生点序号、初始脚底坐标、角色、摄像机、场景代次及落地。记录 143 行结果，单纯查表或只解析成功不能计为已传送。
- [x] 执行 `node --test projects/world-travel/test/world-map-travel.browser.test.mjs`。覆盖自由市场 → 天空之城、武器店 → 天空之城、同城再选、`030/32 → 031/0`、水下世界、跨区返回。切子图时保持窗口，确认普通点才关闭。再次 Start 的 `mapId` 和位置标记反映新场景。
- [x] 同场景在页面端不退出，地图端重复校验时不启动同图位移、不更新场景代次。无效点、子图冒充普通点、错误场景、错误出生点不能形成提交。长按越过转场不连跳、不误触进门或下一次暂停。
- [x] 注入描述读取、目标解压或校验、技能与 NPC 准备、提交前发布失败，验证可恢复故障只提示一次、原场景可操作、无残留黑幕，重新发起可以成功。分别中止读取和准备，迟到结果无效。提交后表现异常沿用 Retry，不能重复提交。
- [x] 首次安装成功后断网刷新，确认 `local` 模式下首次导航和真实跨图均可完成。检查音乐、角色配置、战斗、自动门防回跳、NPC 与资源释放。执行 `npm run test:migration`、`npm run test:products`、`npm run test:menu:browser`，普通门、配置、取消及 BB 继续通过。

## MT7　USB 真机、生命周期与发布回归

**代码与证据**

| 文件 | 工作 |
| --- | --- |
| [menu-lifecycle.browser.test.mjs](../../tests/integration/menu-lifecycle.browser.test.mjs)、[menu-observer.mjs](../../tests/helpers/menu-observer.mjs)、[frame-stacks.mjs](../../tests/helpers/frame-stacks.mjs) | 保留两款产品原有暂停循环，另加 WT 真实往返传送、长按中断和准备期间退出。观察栈、设备、菜单、场景、计时器、加载、活跃引用与缓存 |
| `WT/test/world-map-travel.browser.test.mjs`、[game-menu.browser.test.mjs](../../projects/world-travel/test/game-menu.browser.test.mjs)、[BB 正式包测试](../../projects/boss-battle/test/settings-release.browser.test.mjs) | 补充混合输入、横竖屏、离线冷启动与异常退出。检查 BB 无导航入口或传送副作用 |
| [package.json](../../package.json)、[PWA CI](../../.github/workflows/pwa-ci.yml) | 将 MT2、MT4、MT6 的新增测试接入根测试命令和 CI。区分需 WZ 的提取、依赖正式包的全量目的地与浏览器测试。浏览器任务使用对应的发布归档 |
| [游戏流程](game-flow.md)、[大地图绘制](world-map.md)、[传送设计](world-map-travel.md)、本计划、[证据索引](../acceptance/evidence/README.md) | 验收通过后同步正式协议、输入表、版本与状态。新增 `docs/acceptance/evidence/world-map-travel-mt7.md`，附逐点、逐轮结果和 USB 样例，保留 M7、WM6 历史记录 |

**验收**

- [x] 按下方顺序完成双产品构建、安装校验、全量目的地、桌面浏览器、原运行时和发布回归。记录代码与框架版本、两个包标识、V2 体积增量、设备和命令结果。新增用例在对应 CI 任务都有入口，远端执行状态单列。
- [x] 延续 WM6，两款产品各至少 100 次普通暂停恢复，预热另计。WT 另做 100 次快速切换 Tab，并在天空之城与时间通道之间连续传送 10 个往返，记录逐轮计数。取消路径保持原角色、场景和 BGM，成功传送路径检查每次新场景只提交一次。最大栈深 2，稳定后只有一个设备生产者、一个地图输入消费者和一个活动场景。
- [x] 在相同场景和相同资源覆盖范围比较预热后首末轮。关闭后菜单监听、光标、长按计时和进度动画归零，加载任务与队列清空，活跃引用恢复到相应场景基线。检查 `pagehide`、挂起读取、长按中退出、传送准备中退出，终止后无残余活动引用和迟到提交。
- [x] 在现有 USB Android 设备按[已有方法](../acceptance/evidence/game-flow-usb.md)验证 WT → BB → WT，记录浏览器、安装来源、横竖屏、离线 `local` 状态。区分实体按键、Android 虚拟手柄、USB 注入触控和桌面模拟。设备未执行的项目单列，不能以模拟结果代替。
- [x] 在 USB 设备实走下表各条路径，留存关键画面或可复核的状态采样。记录短按与长按的实际持续时间和触发次数，精确阈值以 MT4 可控时钟为准。故障记录复现操作、修复提交和复验结论。

| USB 路径 | 通过标准 |
| --- | --- |
| Start → 基础菜单 → 导航 | 持续按住进入键无误传。上下左右可选点，LB/RB 和触摸能换图，提前松键、切图、失焦和 East 可取消 |
| 自由市场 → 天空之城 → 再选天空之城 | 首次长按进入目标，落地后可移动、跳跃、施法。再选保持窗口并提示已在此地图 |
| 时间停止之湖 → 时间塔最底层 → 时间通道 | 第一次长按只换 Tab，持续按住无第二次动作。松键再长按才跨图，重新进入时两张图的标记正确 |
| 水下、城镇、战斗场景及原有入口 | 校验游泳、接地、镜头、NPC、怪物、技能、声音与普通门、自动门、电梯往返。放逐等难稳定触发的分支另附受控回归证据 |
| 配置与双产品 | WT 右上角直达、配置保存、回自由市场生效和取消均正常。BB Start 直达配置、战斗暂停恢复、返回市场正常。两款游戏的存档隔离 |

### 根目录复验顺序

以下为 MT7 复验清单。每阶段的实际执行记录见[验收报告](../acceptance/evidence/world-map-travel-mt7.md)。根命令收录相同文件时只计一次。真实资料、正式包与浏览器的准备方式沿用 [WM6](world-map-plan.md)。

```powershell
npm run build:framework
npm run test:world-map:content
npm run build
npm run pwa:verify
npm run test:world-map:package
node --test projects/world-travel/test/world-map-navigation.test.mjs projects/world-travel/test/world-map-hold.test.mjs
node --test projects/world-travel/test/world-map-travel.test.mjs
npm run test:world-map:browser
node --test tests/delivery/travel-cache.test.mjs
npm run test:entry
npm run test:migration
$env:M86_HANDOFF_BUNDLE = (Resolve-Path 'projects/world-travel/.work/source-build/out/fixtures/m86-package.json').Path
npm run test:runtime
npm run test:settings:browser --workspace adventure-island
npm run test:products
npm run test:menu:browser
node --test projects/world-travel/test/world-map-travel.browser.test.mjs
node --test tests/integration/morph-handoff.browser.test.mjs
node tools/verification/map-transition.mjs --travel
npm run test:release-chromium
node tools/verification/compare-original-game.mjs
```

**回退边界**　普通点传送异常时先停用导航页的普通点提交，保留浏览、取消和原传送门。涉及 V2 数据或调用协议时，提取、校验、页面、Base 和地图执行端按同一版本重建完整包。禁止混装新旧内容或通过重复初始化世界恢复失败传送。
