# World Travel 选中光圈与环形进度 · MC1–MC3 实施计划

**状态**　MC1–MC3 已按阶段通过本地验收。起点为 `d72736e44`。视觉参数、计时和交互边界见[选中光圈与长按环形进度设计](world-map-cursor.md)。正式包标识、测试结果、截图和 USB 输入范围见 [MC3 验收记录](../acceptance/evidence/world-map-cursor-mc3.md)。原有行为见[选点与传送设计](world-map-travel.md)和 [MT7 验收记录](../acceptance/evidence/world-map-travel-mt7.md)。

| 阶段 | 交付 | 阶段结束时玩家可用的功能 |
| --- | --- | --- |
| MC1 | 增强选中光圈，适配密集点 | 新光圈可四向移动，原页脚长按条仍可用 |
| MC2 | 把长按反馈移到选中圈外围，同步迁移测试 | 按住显示顺时针进度，取消清空，页脚只保留文字和按键提示 |
| MC3 | 正式包、生命周期和 USB 真机回归 | 用真实地图核对可读性、传送、取消及关闭后的资源释放，归档证据 |

## 执行约定

按 MC1 → MC2 → MC3 顺序实施。每阶段完成后执行本阶段的检查，记录包标识、环境、命令、结果及未覆盖项。仅在验证通过后勾选对应条目。旧版本记录仅供比对，不能作为新光圈的验收结果。

所有命令从仓库根目录执行。按 [README](../../README.md) 准备依赖、固定框架、CMS079 资源与 `WZ_PYTHON_CHECKOUT`，首次执行 `npm run build:framework`。MC1、MC2 修改产品浏览器脚本后，分别执行 `npm run build` 和 `npm run pwa:verify`。等待构建结束并核对包标识后再测正式入口。MC3 如只改测试和记录，可复用已复验的 MC2 包。若调整产品代码，重建并复跑受影响的前序检查。

不调整 Worker 事件、长按阈值、Base 调度、地图会话、V2 数据、图片或共享配置组件。保持现有测试命令及 [PWA CI](../../.github/workflows/pwa-ci.yml) 入口。浏览器截图沿用 `WORLD_MAP_SCREENSHOTS`，本地可指定 `.work/pages`。

## MC1　增强选中光圈

**代码改动**

| 文件 | 本阶段工作 |
| --- | --- |
| [world-map.browser.mjs](../../projects/world-travel/systems/game-settings/map-router/world-map.browser.mjs) | 在现有 `.cursor` 内分离固定描边与柔光层。`selectSpot(id)` 复用原锚点，在同一模块内按最近邻距离选档。保留 `hidden`、`data-spot-id` 和原有定位。只在光圈可见时播放呼吸，隐藏、重置和断开时停止。支持减少动态效果偏好 |
| [world-map.browser.test.mjs](../../projects/world-travel/test/world-map.browser.test.mjs) | 用正式包点位逐个检查位置和尺寸，补单点、无效点、距离阈值、光晕、缩放与重复选择用例。沿用画布绘制、资源申请和标记计数，补密集点截图 |
| [game-menu.browser.test.mjs](../../projects/world-travel/test/game-menu.browser.test.mjs) | 从 Start 进入正式窗口，检查方向键换点、换图记忆、当前点与玩家标记重合、紧凑屏显示。保留原页脚进度条断言 |

MC1 只交付选中态。保留 `wt-map-router` 原有 `animateHold` 和页脚进度，长按时固定光晕与外环一起在 MC2 接入。

**验证命令**

执行本阶段构建与复验，再运行 `npm run test:world-map:browser` 和 `node --test projects/world-travel/test/game-menu.browser.test.mjs`。

**验收标准**

- [x] 144 个真实点均与 `spotAnchor` 同心，缩放后圆心与预期位置的偏差每轴不超过 1 个 CSS 像素。按 `020 / 030 / 031 / 040` 顺序，紧凑点数为 6 / 43 / 0 / 0，常规点共 95 个。单点和恰好相距 30 的点使用常规档，无效点不显示光圈。
- [x] 两档金色圈外径分别为 32 / 28 原图像素，线宽 4。一个 1.2 秒周期内柔光强度变化，中心、外径和图标位置保持固定。开启减少动态效果后，光圈仍清晰且不呼吸。
- [x] 在 `1000 × 720`、`375 × 760`、`375 × 270` 下观察 `020/0` 与 `020/36`、`030/39` 与 `030/40`。换点后只有一个选中圈，能看出选中了哪个图标。玩家标记仍指向当前场景，长名称、Tab 滚动和窗口边界正常。
- [x] 同一张图内移动和反复选择不新增底图绘制、位图申请或标记计时器。隐藏、断开后无呼吸动画残留。无有效点或未就绪时不显示旧光圈。
- [x] 原页脚进度、短按取消、长按进入子图、East 关闭及地图恢复继续通过。上述命令无失败，保留常规、密集及标记重合的截图。

## MC2　外围顺时针进度与页脚清理

**代码改动**

| 文件 | 本阶段工作 |
| --- | --- |
| [world-map.browser.mjs](../../projects/world-travel/systems/game-settings/map-router/world-map.browser.mjs) | 新增可复用的 SVG 轨道和 `.hold-arc` 进度圆。`animateHold(duration)` 根据选中档位设置几何与线性动画，计时中固定光晕。`resetHold()` 取消动画并清空引用。实际换点、不可见、重置和断开均清理 |
| [map-router.browser.mjs](../../projects/world-travel/systems/game-settings/map-router/map-router.browser.mjs) | `receiveRenderEvent` 将 `map.hold` 交给地图组件。`report()`、`showSelection(false)` 和断开流程确保失效即清理。保留现有就绪握手。删除页脚 `.progress`、相关样式、`this.progress`、`this.animation` 和横向缩放逻辑 |
| [world-map.browser.test.mjs](../../projects/world-travel/test/world-map.browser.test.mjs) | 独立挂载地图组件，暂停进度动画并设置 `currentTime`，检查两档轨道、五个时间位置、方向、无障碍属性、重复清理和动画数。加一组非 600 ms 的显示测试，确认时长来自事件 |
| [game-menu.browser.test.mjs](../../projects/world-travel/test/game-menu.browser.test.mjs) | 将 `router.animation` 和 `.progress` 断言迁移到实际进度圆。补充页脚结构、动作文案、开始、提前释放、切点、切图、重连和禁用场景检查 |
| [menu-observer.mjs](../../tests/helpers/menu-observer.mjs) | 保留 `sample().progress` 供现有回归使用。只统计进度圆上的动画，排除呼吸动画。导航存在时核对进度节点存在，不能把选择器失效当作零动画 |
| [menu-lifecycle.browser.test.mjs](../../tests/integration/menu-lifecycle.browser.test.mjs) | 替换对 `dialog.progress` 的直接读取。保留实际节点或组件引用，核对 `pagehide` 之前运行、断开后清零。不能仅靠文档中已找不到窗口判断释放成功 |

上述实现和测试在同一阶段切换。复用 [world-map-hold.test.mjs](../../projects/world-travel/test/world-map-hold.test.mjs) 与 [settings-pages.test.mjs](../../tests/regression/settings-pages.test.mjs) 核对计时与页面行为，保持两套时钟独立可测。

**验证命令**

完成本阶段构建与复验。运行 `node --test projects/world-travel/test/world-map-hold.test.mjs tests/regression/settings-pages.test.mjs`、`npm run test:world-map:browser`、`npm run test:menu:browser` 和 `npm run test:world-map:travel:browser`。

**验收标准**

- [x] 两档进度外径为 42 / 38，线宽 4，距金色线 1 原图像素。0、150、300、450、600 ms 对应偏移 100、75、50、25、0。核对弧线从 12 点起，经右、下、左回到顶端，半程只填右半圆。零进度无绿点，满环无缺口。
- [x] 收到有效长按才显示轨道和弧线。最多一个进度动画，计时中光晕不呼吸，取消后恢复选中态。非零尺寸间缩放不重置进度。减少动态效果偏好下仍能判断进度。
- [x] Worker 受控时钟下 599 ms 不确认，600 ms 到期只确认一次。手动结束显示动画不会提交动作。实际确认无需等待末帧。短按、快照释放、换点、换 Tab、失焦、隐藏、零尺寸、断开重连与关闭均清空旧环，重新按下才从零开始。
- [x] 检查没有方向候选、重复按下或额外 Start 时不会重启进度。当前场景、加载中、失败、未确认就绪时按住无环且无提交。普通目标仅传送一次，`030/32` 只切到 `031`，继续按住不连跳。
- [x] 页脚无 `.progress` 节点、旧动画或占位，`.place`、`.action`、原分隔线和适用的按键提示仍在。对比 MC1 同尺寸截图，窗口、Tab、地图和页脚边界保持一致，紧凑屏不新增滚动。
- [x] 观察器在空闲、计时、取消后分别为 0 / 1 / 0。关闭及中止后检查原节点，呼吸与进度动画、动画引用均已清除。原有绘制和资源计数不增长，MC1 与本阶段自动化检查通过。

## MC3　正式入口、长循环与 USB 验收

**代码和记录**

| 文件 | 本阶段工作 |
| --- | --- |
| [world-map-travel.browser.test.mjs](../../projects/world-travel/test/world-map-travel.browser.test.mjs) | 在离线正式入口补实际按住、松开和到达后的进度断言。覆盖同场景、同点不同场景、子图入口、普通传送和往返后的清理 |
| [game-menu.browser.test.mjs](../../projects/world-travel/test/game-menu.browser.test.mjs) 与 [menu-lifecycle.browser.test.mjs](../../tests/integration/menu-lifecycle.browser.test.mjs) | 补常规与紧凑屏截图、快速切图、迟到资源、按住时退出和传送遮罩期间退出的检查。核对断开节点和活动视图，避免只验证最后一张图 |
| 新增 `docs/acceptance/evidence/world-map-cursor-mc3.md` | 实测后记录 MC1–MC3 的版本、包标识、环境、命令结果、截图、逐轮计数、USB 输入来源、异常和未测项 |
| [README](../../README.md)、[光圈设计](world-map-cursor.md)、[传送设计](world-map-travel.md)及本计划 | 验收通过后再更新实现状态、进度归属和证据链接。保留 MT7 历史记录 |

**验证命令**

核对正式包后依次执行 `npm run test:world-map:package`、`npm run test:world-map:travel`、`npm run test:world-map:browser`、`npm run test:menu:browser`、`npm run test:world-map:travel:browser` 和 `npm run test:products`。复跑 MC2 的计时与页面用例。USB 按 [MT7 真机记录](../acceptance/evidence/world-map-travel-mt7.md) 的离线安装和输入方法另行验证。

**验收标准**

- [x] 正式包仍为四图、144 点、143 个普通目的地和 1 个子图入口。7,112 组有向选点路径和 143 个目标的受控验证通过。两款产品安装和配置页互不影响，Boss Battle 的 Start 仍直达配置。
- [x] 桌面和 USB 设备分别完成安装确认、断开游戏服务器后刷新进入 `local`，从 Start 进入导航。核对金色选中圈、顺时针进度与页脚，检查常规点、密集点、带玩家标记的点及横竖屏。记录键盘、实体手柄、虚拟手柄和触摸实际使用的输入方式。
- [x] 从自由市场传送到天空之城，在城内长按当前点无进度、无位移。从武器店 `200000001` 选择 `020/0` 可见进度并回到 `200000000`。从时间通道 `220050300` 选择 `030/32` 只进入 `031`，首次选择 `031/0` 显示「已在此地图」。确认 East 关闭能恢复原场景。
- [x] 双产品各 100 次暂停恢复、WT 101 次快速切图和延迟底图返回后，未出现旧点光圈、旧进度或重复监听。长按中及传送遮罩期间触发 `pagehide`，旧节点动画清零，未完成的请求不能继续发布场景。
- [x] 正式入口预热后完成天空之城与时间通道 10 轮往返。每次只发布一个目标场景，稳定后只有一个输入生产者和一个场景，菜单、监听、光圈、进度、标记计时器和待办加载均归零。同场景资源引用回到稳定基线。
- [x] 归档常规、密集、标记重合、半环、取消后和紧凑屏画面。精确时间由受控测试证明，USB 记录实测观察。缺设备、缺输入或跳过的项目明确列出并保持未勾选。
