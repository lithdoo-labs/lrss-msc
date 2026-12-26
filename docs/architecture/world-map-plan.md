# World Travel 大地图绘制 · WM1–WM6 实施计划

**状态**　WM1–WM6 已通过[本地验收](../acceptance/evidence/world-map-wm6.md)。起点为 M7 提交 `5f13b3f92`。资源格式、点位样例、坐标公式和输入规则以[大地图绘制设计](world-map.md)为准。下文 `WT/` 代表 `projects/world-travel/`，其余路径相对仓库根目录。命令从根目录运行，标为新增的文件和测试由对应阶段创建。

| 阶段 | 本阶段交付 | 验收边界 |
| --- | --- | --- |
| WM1 | 定向提取与场景过滤 | 用真实 CMS079 和 M10.4 集合复算点位，尚不改安装包 |
| WM2 | 正式包内容与发布校验 | 导航资源已可离线读取，原窗口仍显示地图名 |
| WM3 | 独立静态地图组件 | 在组件测试中完成四张图的绘制和适配 |
| WM4 | 接入现有导航窗口 | 在正式游戏内切换四张静态图并返回原场景 |
| WM5 | 当前位置标记 | 多图、多场景、无匹配和动画边界可验证 |
| WM6 | 生命周期、发布与回归 | 双产品长循环、离线和异常退出通过，留存证据 |

每阶段先完成本阶段测试，再记录运行环境、命令、结果及未验证项，满足清单后勾选。后续阶段保留前序断言。构建前按[仓库说明](../../README.md)准备固定框架、依赖、LFS 资源和 `WZ_PYTHON_CHECKOUT`。使用安装包的用例须确认包标识、构建输入与被测修改一致。WM4、WM5 改动浏览器脚本后重新构建，不能直接复用 M7 的正式包。

## WM1　原始资源与地图描述

**代码**

| 文件 | 工作 |
| --- | --- |
| [extract-world-map.py](../../projects/world-travel/scripts/test-hub/extract-world-map.py) | 参照 [extract-avatar.py](../../projects/world-travel/scripts/test-hub/extract-avatar.py) 使用固定解析器，校验 CMS079，提取限定的图像、原点、帧时间和 `MapList`，只在构建临时目录输出 |
| [world-map-content.mjs](../../projects/world-travel/scripts/test-hub/world-map-content.mjs) | 调用提取器，复用 [map-tabs.mjs](../../projects/world-travel/systems/game-settings/map-router/map-tabs.mjs) 提供区域 ID。将原始结果和外部传入的场景集合组合成版本 1 描述、资源条目与统计报告。分离读取和过滤，允许用小数据独立测试 |
| [world-map-content.test.mjs](../../projects/world-travel/test/world-map-content.test.mjs) | 验证原始资源、交集、跨区域关系、异常输入及确定性。真实输入用例按 [scope.mjs](../../projects/world-travel/scripts/m10/scope.mjs) 和既有场景清单建立 M10.4 样本，WM2 再与实际包核对 |

**验收**

- [x] `node --test projects/world-travel/test/world-map-content.test.mjs` 通过。缺少 WZ 或解析器时明确报告未验证，不能以模拟数据代替真实提取。
- [x] 四张背景均为 640 × 470、原点 [320, 235]。四种点位图标和四个位置帧逐一核对尺寸、原点、时间及像素。位置帧共用位图后仍有四条不同偏移的帧描述。
- [x] 按 `020 / 030 / 031 / 040` 顺序，原始点数 `39 / 72 / 13 / 23`，过滤后 `38 / 72 / 12 / 22`，对应场景数 `67 / 145 / 12 / 25`。去重后 237 个直接匹配、34 个无匹配，12 个跨图匹配。
- [x] 仅删除 `020/33`、`031/12`、`040/20`。核对混合点 `030/32` 从 13 个 ID 留下 12 个，后续点位 ID 不变。换用缩小的场景集合时交集随之改变，不能硬编码结果。
- [x] 异常用例覆盖缺失画布、未知类型、坏坐标、非法场景 ID、同一区域重复归属。相同输入连续提取两次，描述、资源键顺序和 PNG 摘要一致。

**WM1 实测记录**　2026-12-27，Windows、Node.js 24.19.0、Python 3.12.10、Pillow 12.3.0。设置 `WZ_PYTHON_CHECKOUT` 后，通过仓库的解析器视图核对 wz-python 提交 `79344c95774a911adf93a4d43c67e5fc51fa6e76` 及文件摘要。使用本地 LFS 的 CMS079 `Map.wz`，校验通过后独立提取两次。以上专项命令 17/17 通过，`npm run test:migration` 222/222 通过，均无失败、取消或跳过。

| 实测项 | 结果 |
| --- | --- |
| 图像与帧 | 用独立 PNG 解码器与原始 RGBA 摘要核对四张底图、四种点位图标和四帧标记。四帧位图相同，保留不同原点和每帧 180 ms 的时序。9 个 PNG 共 1,062,955 字节 |
| M10.4 交集 | 147 个点位保留 144 个。271 张场景中 225 张匹配单图、12 张匹配两图、34 张无匹配。仅移除 `020/33`、`031/12`、`040/20`，`030/32` 保留 12 个 ID |
| 小范围复算 | 只传入 `200000001`、`220050300`、`910000000` 后，各图分别保留 1、1、1、0 个点位。时间通道匹配两图，自由市场无匹配 |
| 重复构建与异常 | 第二次提取后反转场景输入顺序，序列化描述、条目顺序、PNG 摘要和统计仍一致。异常数据与错误归档均被拒绝，成功和失败路径都清理提取目录 |

本阶段只生成内存中的 `plan`、`resources` 和 `report`，没有修改安装包和浏览器页面。正式包字节增量、离线读取及导航画面尚未验证。

## WM2　安装包、离线读取与历史兼容

**代码**

| 文件 | 工作 |
| --- | --- |
| [WT/scripts/source-build/build.mjs](../../projects/world-travel/scripts/source-build/build.mjs) | 在固定源码视图中执行提取，向 `hubOptions` 传递结果。首次组装和确定性复建使用相同输入，记录地图统计与大小 |
| [WT/scripts/test-hub/build.mjs](../../projects/world-travel/scripts/test-hub/build.mjs) | 等待走廊与 M10 场景合并完成，以最终 `fields` 的 ID 过滤。只在完整 WT 的 Settings 安装路径接入 |
| [world-map-content.mjs](../../projects/world-travel/scripts/test-hub/world-map-content.mjs)、[settings-content.mjs](../../projects/world-travel/scripts/test-hub/settings-content.mjs) | 安装 `struct.AdventureWorldMapPlan/default` 和 `resource.WorldMap`。让 `verifyTravelSettings` 从发布内容复核场景集合、引用、尺寸、版本、无冗余条目，由 [verifyInstalledHub](../../projects/world-travel/scripts/test-hub/verify.mjs) 传入源数据并汇总统计 |
| [tools/verification/compare-original-game.mjs](../../tools/verification/compare-original-game.mjs) | 先验证当前完整包，仅在生成冻结版对照内容时去掉导航记录及专属资源。保留原有 123 张历史场景和 271 张当前场景的对照规则 |
| [world-map-package.test.mjs](../../projects/world-travel/test/world-map-package.test.mjs) | 对实际发布目录校验内容与离线索引，用内存副本构造丢条目、错摘要、越界点位和错误版本等反例，核对 BB 隔离 |

**验收**

- [x] 依次执行 `npm run build:framework`、`npm run build`、`npm run pwa:verify` 和 `node --test projects/world-travel/test/world-map-package.test.mjs`。全量 WT 两次组包摘要一致，通过原有内容、场景与安装预算校验。
- [x] 从安装内容独立读取导航记录及每个引用的 PNG，确认九个图片键和一条记录均可解析，实际尺寸、MIME、SHA-256 和 WM1 结果一致。按 `struct.AdventureFieldPlan` 的正式场景重算交集，不把 `bootstrap` 计入场景数。负例均被校验器拒绝。
- [x] 记录索引和资源包的字节增量。新资源不进入 `resource.Map`。WT 和 BB 各三个子系统，BB 无导航记录、位图或导航组件，历史包仍为两个子系统。
- [x] 运行 `node tools/verification/compare-original-game.mjs` 与 `node --test tests/delivery/travel-cache.test.mjs`。检查[快速构建缓存](../../tools/pwa/travel-cache.mjs)和[源码视图](../../projects/world-travel/scripts/source-build/source-view.mjs)已覆盖新文件。打开导航的游戏内离线测试留到 WM4。

**WM2 实测记录**　2026-12-27，`e0a6fb018` 上的工作区。沿用 WM1 的 Windows、Node.js、Python 和固定解析器，框架为 `64631a656ef753f27937b089770906d1a926bec0`。按上述顺序完成框架构建、双产品构建、PWA 复验和安装包专项测试。WT 的 content、stages 命中已校验的本机缓存，四张大地图从本轮隔离源码视图和 CMS079 重新提取。两次组装的 WT 安装内容 SHA-256 均为 `df2f7056f2c2976fec624982ce527da4da8cabe10ba84422ff259943d41831d4`。

| WT 统计 | [M7 基线](../acceptance/evidence/game-flow-m7.md) | WM2 | 增量 |
| --- | ---: | ---: | ---: |
| 内容条目 | 12,363 | 12,373 | 10 |
| 离线索引字节 | 4,001,088 | 4,004,417 | 3,329 |
| 资源包字节 | 333,559,231 | 334,635,403 | 1,076,172 |

WT 包为 `loomrealm-pwa-v2-ce95535e8bcaf3a0d5aa4918d7a6bfe969926e6fea9d4a460cb889fe1e60b797`。新增的 13,217 字节描述和 1,062,955 字节 PNG 正好对应资源包增量。与构建前保留的 M7 索引比对，原有内容条目和三个执行模块的摘要不变。BB 包标识及索引与 M7 一致，索引仍为 853,875 字节，资源包仍为 80,317,002 字节。

- [安装包专项](../../projects/world-travel/test/world-map-package.test.mjs) 13/13。直接读取两个已封装的离线发布目录，复核每个 PNG 与 [WM1 像素基准](../../projects/world-travel/test/world-map-frames.mjs)，按正式场景检查 144 个点位、237 张匹配场景和 12 张跨图场景。11 个内存负例均被拒绝，未写入实际安装包。
- `node tools/verification/compare-original-game.mjs` 通过。先验证当前包的全部导航内容，再从对照副本移除导航专属条目。历史包两个子系统、123 张场景，无导航资源。271 张当前场景均完成数据对照，浏览器冻结版 7 步、当前版 10 步通过。
- `node --test tests/delivery/travel-cache.test.mjs` 3/3。已检查隔离源码视图包含提取器、地图数据模块及 Tab 清单。缓存回归覆盖三者的变更。额外回归中 WM1 专项 17/17、`npm run test:migration` 222/222、`node --test projects/world-travel/test/game-menu.browser.test.mjs` 1/1。以上测试均无失败、取消或跳过。

WM2 已验证从离线发布文件读取内容。游戏中仍显示原有区域名占位，首次断网看图留到 WM4。

## WM3　独立静态绘制组件

**代码**

| 文件 | 工作 |
| --- | --- |
| [world-map-layout.mjs](../../projects/world-travel/systems/game-settings/map-router/world-map-layout.mjs) | 实现原点投影、图标矩形、等比缩放和居中函数。将原始像素坐标与显示坐标分开 |
| [world-map.browser.mjs](../../projects/world-travel/systems/game-settings/map-router/world-map.browser.mjs) | 实现 `wt-world-map`，使用[共享位图服务](../../src/presentation/resources/render-resource-service.mjs)按需加载，通过单个静态 Canvas 绘制。处理尺寸观察、过期请求、资源归还和错误提示 |
| [world-map-layout.test.mjs](../../projects/world-travel/test/world-map-layout.test.mjs)、[world-map.browser.test.mjs](../../projects/world-travel/test/world-map.browser.test.mjs) | 纯函数测试覆盖坐标和适配，独立 Chromium 测试用 WM2 已验证内容挂载组件。用可控加载器测试错误与乱序，暂不接入正式窗口 |

**验收**

- [x] `node --test projects/world-travel/test/world-map-layout.test.mjs projects/world-travel/test/world-map.browser.test.mjs` 通过。四张图按原始尺寸清晰绘制，底图先于点位，每个保留点位仅绘制一次。用绘制记录与像素抽样核对各图，不能只验证 Canvas 存在。
- [x] `020/0` 的锚点为 [127, 94]，图标左上角为 [118, 85]。`030/32` 和 `031/0` 的锚点分别为 [318, 319]、[321, 74]。过滤点不额外绘制图标。
- [x] 覆盖宽度受限、高度受限、零尺寸转可见、横竖屏切换及不同像素密度。图面完整居中，宽高比为 640:470，显示边界误差不超过 1 个 CSS 像素。仅调整容器时不新增图像解码。
- [x] 切图时只加载所选底图及所需图标。模拟 A → B → A、迟到成功与失败、加载中断开和重连，最终只显示最后一次选择。失败可见、可重新选择，所有申请均有对应释放。

**WM3 实测记录**　2026-12-27，基于 `94e48fac3` 的工作区。Windows、Node.js 24.19.0、Chromium 159.0.4402.72。上述命令 12/12 通过，含 4 项纯布局测试和 8 项独立浏览器测试。浏览器测试直接从 WM2 正式包读取并核对图像，单独打包挂载 `wt-world-map`。游戏中的导航仍显示文字占位。

| 区域 | 底图绘制 | 点位绘制 | 像素采样 | 本次申请的位图 |
| --- | ---: | ---: | ---: | ---: |
| 冰峰雪域 | 1 | 38 | 41 | 4 |
| 时间停止之湖 | 1 | 72 | 74 | 5 |
| 时间塔最底层 | 1 | 12 | 15 | 2 |
| 水下世界 | 1 | 22 | 25 | 3 |

- 四图共检查 148 次绘制和 155 个像素，含 144 个点位、8 个底图样本和 3 个已过滤点的底色。四图连续查看共解码 8 张位图，未请求当前位置图标。分别核对了四张 640 × 470 的浏览器截图。底图自身的地名和区域指示保留原样。
- DPR 1 和 2 下分别检查隐藏转可见及 640 × 470、351 × 121、255 × 380、434 × 325、800 × 600 五种容器尺寸。四边适配误差在 1 个 CSS 像素内，调整尺寸不增加解码、资源申请或绘制次数。
- 首轮暴露隐藏与选择同一时刻发生时，旧尺寸可能导致提前加载。现从组件读取当前尺寸，避免等待尺寸观察通知期间误用旧值。错误提示断言也改为核对 Shadow DOM 中实际可见的文字。复验覆盖同一张图的新旧请求乱序、旧请求失败、图标和底图重试、描述缺失、读取中止及重连，申请均只释放一次，活跃引用、队列及执行中任务归零。
- 额外执行 `node --test projects/world-travel/test/world-map-package.test.mjs` 13/13、`npm run test:migration` 222/222、`node --test projects/world-travel/test/game-menu.browser.test.mjs` 1/1。最终各组均无失败、取消或跳过。实际菜单内绘制、离线首次看图和当前位置动画留到 WM4、WM5。

## WM4　接入 Settings 地图导航

**代码**

| 文件 | 工作 |
| --- | --- |
| [WT/systems/game-settings/map-router/page.mjs](../../projects/world-travel/systems/game-settings/map-router/page.mjs) | 页面准备改为异步读取一条描述，使用宿主的 `signal`，返回 `tabs、selected、mapId` 和地图描述。保持输入和事件处理同步。读取失败保留可关闭的导航 |
| [map-router.browser.mjs](../../projects/world-travel/systems/game-settings/map-router/map-router.browser.mjs) | 导入新组件，替换 `panel.textContent` 占位。挂载一个子组件并转交上下文和当前图数据，选中变化时更新，保持单个 Tab 选中，沿用标签滚动和焦点处理 |
| [WT/scripts/test-hub/settings-content.mjs](../../projects/world-travel/scripts/test-hub/settings-content.mjs) | 在原浏览器脚本中验证 `wt-world-map` 注册。该标签由父组件内部创建，只检查浏览器侧，不把它加入 worker 页签注册表 |
| [tests/regression/settings-pages.test.mjs](../../tests/regression/settings-pages.test.mjs) | 按记录名区分导航和换装预览读取，补充描述失败、准备中止及连续调用测试 |
| [WT/test/game-menu.browser.test.mjs](../../projects/world-travel/test/game-menu.browser.test.mjs) | 将 `media: 0` 及纯文字断言替换为实际图像就绪、区域身份和绘制内容验证。保留窗口、输入、暂停及存档断言 |
| [tests/integration/menu-lifecycle.browser.test.mjs](../../tests/integration/menu-lifecycle.browser.test.mjs) | 导航轮等待绘制完成。首次用图产生空闲缓存，先按相同资源集合建立可比基线，保留逐轮活跃引用断言，WM6 再扩展压力场景 |

**验收**

- [x] 运行 `node --test tests/regression/settings-pages.test.mjs tests/regression/game-flow.test.mjs`。基础菜单不读内容，导航每次打开只读一次地图描述，切图不重读，配置页只读角色预览。中止后无迟到窗口或挂起的 Frame。
- [x] 重建正式包后执行 `npm run pwa:verify` 和 `npm run test:menu:browser`。在自由市场和天空之城验证 Start → 基础菜单 → 地图导航 → 直接恢复原场景。栈深最多 2，四个 Tab 顺序固定，每次打开默认 `020`。
- [x] LB/RB、Q/E 首尾循环，连续按键以最后选择为准。长按不重复切换，点击、触摸和混合操作均有效。移动已连接的窗口节点后仍保持选择、焦点与模态状态。East、X、关闭按钮、Esc 和遮罩均只关闭一次。
- [x] 比较 1000 × 720、375 × 270 和竖屏窗口，外框与同视口配置默认展开状态一致。切图不改变尺寸，当前标签可见，四张图均能完整显示。检查底图未裁切、地图点位无拉伸、页脚不遮图。
- [x] 新浏览器上下文完成安装后，在首次打开导航前断网并刷新，四图均可切换。另测缺记录、位图失败及加载中退出。关闭后场景、角色位置、背景音乐和配置存档保持原状，无第二个菜单或配置写入。

**WM4 实测记录**　2026-12-27，`9722bc788` 上的工作区。沿用 WM1 的 Windows、Node.js、Python 和解析器，以及 WM2 的框架版本。浏览器使用 Chromium 159.0.4402.72，手柄通过标准 Gamepad 接口模拟，触摸使用 Playwright 模拟，未接实体设备。

- 页面和调用栈专项 49/49，`npm run test:migration` 226/226。WT 的 100 次暂停共打开 167 页，读取 34 次角色预览和 33 次地图描述。所有 334 个监听均关闭。待定读取分别经 Frame 中止、宿主关闭和宿主失败结束，迟到结果未创建新窗口。
- 通过 `npm run build` 重建 WT 的 271 张场景，两次组装的安装内容 SHA-256 均为 `e91b41b26cd4bd9b796ba1448003153a1a1b1ec551a2aca9fe4806e9170a133c`。从正式发布目录读取的 WT 包为 `loomrealm-pwa-v2-19f67102c40bfdb53d61a3fae1a8152ea11d1743bf74a188234506afe99e5b5f`。独立重编工作区内的 Settings Worker 与浏览器脚本，SHA-256 均与安装索引一致。四图使用 WM2 资源，索引仍为 4,004,417 字节，资源包为 334,638,837 字节。
- `npm run pwa:verify` 通过。安装内容包含 1 条描述、9 张 PNG，四图依次保留 38、72、12、22 个点位，共匹配 237 张场景。复跑 `node --test projects/world-travel/test/world-map-layout.test.mjs projects/world-travel/test/world-map.browser.test.mjs projects/world-travel/test/world-map-package.test.mjs`，25/25 通过。
- `node --test projects/world-travel/test/game-menu.browser.test.mjs` 2/2。自由市场和天空之城均从冰峰雪域开始，核对四图标签、每张图的底色和一个点位像素。LB/RB 和 Q/E 均可首尾循环，长按、点击、触摸、混合操作及移动窗口节点后选择和焦点正常。East、X、关闭按钮、Esc、遮罩均只恢复一次。逐次比对原场景、角色、坐标、背景音乐节点、配置存档内容和写入次数。
- 新上下文安装完成后，首次打开导航前切断网络并刷新，确认以 `local` 模式启动。离线查看四张图后继续模拟异常。记录读取失败在 Settings 单测中注入，浏览器在渲染入口传入相同的空描述。对底图模拟加载失败和迟到返回。错误时可切换或关闭，加载中退出只释放一次资源，再次打开并快速切图后旧结果未覆盖当前画布。以上故障注入均未改写正式包。
- `npm run test:menu:browser` 5/5，两款产品各完成 100 次 Start 往返，均只有 1 个 Base Frame，栈深最大为 2。WT 进入配置 34 次、导航 33 次、基础菜单取消 33 次。每次导航均等待冰峰雪域和时间停止之湖绘制完成。每轮恢复后活跃引用均为 1,328。两张图首次加载后，以第 4 轮配置页为缓存基线，至第 100 轮均为 475 项、57,871,840 字节。BB 只进入配置页，活跃引用维持 1,114。两者在配置页打开时触发 `pagehide`，活跃引用、进行中及排队任务均归零。所有测试组均无失败、取消或跳过。

| 视口 | 导航与默认配置外框 | 实测内容 |
| --- | --- | --- |
| 1000 × 720 | 472 × 491 | 自由市场，手柄与键鼠 |
| 375 × 270 | 351 × 246 | 天空之城，紧凑横屏滚动标签 |
| 375 × 760 | 351 × 409 | 离线首次浏览四图，竖屏滚动标签 |

三种视口分别比较外框位置与尺寸、关闭按钮、圆角、遮罩和模糊效果。逐图检查 640 × 470 画布等比居中、当前标签完整可见、页脚无遮挡。设置 `WORLD_MAP_SCREENSHOTS` 为输出目录可在运行导航用例时保留截图。

## WM5　当前位置与标记动画

**代码**

| 文件 | 工作 |
| --- | --- |
| [map-router.browser.mjs](../../projects/world-travel/systems/game-settings/map-router/map-router.browser.mjs) | 将 WM4 已获取的 `mapId` 与 `curPos` 帧传给子组件，不增加读取或页面 |
| [world-map-layout.mjs](../../projects/world-travel/systems/game-settings/map-router/world-map-layout.mjs) | 在选中区域按 `mapIds` 匹配当前场景。按帧原点求标记位置，按累计时间选帧，无匹配返回空 |
| [world-map.browser.mjs](../../projects/world-travel/systems/game-settings/map-router/world-map.browser.mjs) | 增加与底图同坐标的独立标记层，匹配才申请位图和启动动画。切图、隐藏标记及断开时清理。重连后重新判定 |
| [world-map-layout.test.mjs](../../projects/world-travel/test/world-map-layout.test.mjs)、[world-map.browser.test.mjs](../../projects/world-travel/test/world-map.browser.test.mjs)、[game-menu.browser.test.mjs](../../projects/world-travel/test/game-menu.browser.test.mjs) | 用可控时钟验证帧边界，用真实包的多图样本验证定位，在游戏内对照自由市场与天空之城 |

**验收**

- [x] 复跑 WM3 两项测试。`200000000 / 200000001 / 200000002` 都命中 `020/0`。`220050300` 在 `030/32` 和 `031/0` 各有一个标记，其他两图无标记。全部 12 个跨图场景分别核对。
- [x] 34 个无直接匹配场景均不启动动画、不请求位置图标。场景进入导航不会自动选中所属区域。`910000000` 和 `922200000` 仍可查看四张图。
- [x] 天空之城首帧左上角为 [118, 52]，后续三帧的 Y 依次为 54、56、58。核对 0、179、180、359、360、539、540、719、720 ms 的帧号，周期 720 ms。动画期间静态图绘制次数、位图解码数和地图模拟状态不变。
- [x] 重建后运行 `npm run test:menu:browser`。切换至不匹配的 Tab 时旧标记立即消失。切回、旋转、窗口重连后至多一个标记和一个动画调度。标记加载失败仍可查看静态地图，退出后无动画回调。

**WM5 实测记录**　2026-12-27，`f87eaae51` 上的工作区。沿用 WM4 的本地构建环境和 Chromium 159.0.4402.72。手柄、触摸及视口旋转由浏览器自动化模拟，未使用实体设备。

- `npm run build` 重建全部 271 张 WT 场景，两次安装内容的 SHA-256 均为 `f5efede3a0393fcee2f67aa2b4f301874c2c1389c91fabd162290f106b278113`。从正式发布目录读取 WT 包 `loomrealm-pwa-v2-b5734b83520ec85d6619c1c2282213cc93d454afb1eb4dd5f57f00a61af595e7`。重编 Settings Worker 和浏览器脚本并逐项核对摘要。Worker 与 WM4 一致，地图导航沿用已有描述和 PNG，资源包增加 1,532 字节。
- 运行 `node --test projects/world-travel/test/world-map-layout.test.mjs projects/world-travel/test/world-map.browser.test.mjs`，19/19 通过。逐一检查 271 个场景的初始 Tab 和 1,084 个场景与区域组合。225 个场景只匹配一张图，12 个匹配两张图，34 个无匹配。默认均打开冰峰雪域。
- 在浏览器组件中实际绘制下表的 196 个组合。27 次命中各申请一次 `curPos/0`，余下 169 次没有申请标记位图或设置动画定时器。时间通道在 `030/32` 和 `031/0` 的标记首帧左上角分别为 `[309,277]` 和 `[312,32]`。

| 样本 | 场景数 × 区域数 | 显示标记 | 无标记 |
| --- | ---: | ---: | ---: |
| 天空之城三个场景 | 3 × 4 | 3 | 9 |
| 时间停止之湖与时间塔最底层的共有场景 | 12 × 4 | 24 | 24 |
| 无直接点位的场景，含自由市场和隐藏地图 | 34 × 4 | 0 | 136 |

- 使用可控时钟检查 `0、179、180、359、360、539、540、719、720` ms，帧号依次为 `0、0、1、1、2、2、3、3、0`。天空之城标记 X 固定为 118，Y 依次为 52、54、56、58。另模拟一次延迟 710 ms 的回调，10 ms 后仍按原周期回到首帧。冰峰雪域的 39 次静态绘制、1 次标记绘制及 5 次位图解码均未随动画增加。首轮测试漏计附加到 DOM 前的标记绘制，改为按实际位图来源分别统计。
- 改变横竖屏尺寸、隐藏再显示、切图、重连时最多一个标记和一个定时器。标记失败或旧请求迟到时仍可看图。断开后推进 1,440 ms 未触发回调，资源均只释放一次。
- 额外使用 DPR 2 的新浏览器上下文安装正式包，断网刷新并确认 `local` 模式后，从自由市场经传送门到天空之城，首次打开导航。实测标记显示四个 Y 坐标，期间原角色的 `elapsed-ms` 和世界坐标保持不变。按 X 关闭后恢复同一角色和场景，继续观察 1,500 ms 没有迟到的标记样式更新。
- `npm run pwa:verify` 通过，1 条描述、9 张 PNG 和 237 个匹配场景与 WM4 一致。`node --test projects/world-travel/test/world-map-package.test.mjs` 13/13，含安装包异常数据和 BB 隔离检查。
- 双产品构建完成后运行 `npm run test:menu:browser`，5/5 通过。自由市场无标记，天空之城仅在冰峰雪域显示标记。真实计时下观察到四个位置，角色计时和坐标不变。模拟位置图标失败后静态地图可见，切走再切回恢复。两款产品各完成 100 轮暂停恢复，栈深最大为 2。WT、BB 每轮恢复时活跃引用各为 1,328、1,114，退出后活跃引用、进行中和排队任务均为零。长循环沿用 WM4 的自由市场用例，标记播放中的压力测试留到 WM6。
- 补充回归 `node --test projects/world-travel/test/map-session-resume.test.mjs` 12/12，`npm run test:migration` 226/226。最终各组均无失败、取消或跳过。

## WM6　长循环、离线发布与回归

**代码与证据**

| 文件 | 工作 |
| --- | --- |
| [菜单长循环](../../tests/integration/menu-lifecycle.browser.test.mjs)、[浏览器观察工具](../../tests/helpers/menu-observer.mjs)、[游戏内导航](../../projects/world-travel/test/game-menu.browser.test.mjs) | 扩展 M7 的正式包循环。WT 导航覆盖全部四图、快速反向切换、绘制中关闭、标记播放中退出。保留 BB 对照和暂停中 `pagehide`。输出首末轮、逐轮及退出计数 |
| [WT 地图会话测试](../../projects/world-travel/test/map-session-resume.test.mjs)、[Settings 测试](../../tests/regression/settings-pages.test.mjs) | 复用现有计时器、域、订阅和输入监听断言，按需补导航中止用例。浏览器资源与测试宿主监听分别记录 |
| [package.json](../../package.json)、[PWA CI](../../.github/workflows/pwa-ci.yml) | 将新测试纳入根命令和对应 CI 任务。真实提取放到具备 WZ、Python 和解析器的构建环境，正式包测试在产物生成后运行。浏览器任务用已验收归档，不依赖本机构建缓存 |
| [三子系统设计](game-flow.md)、本计划、[证据索引](../acceptance/evidence/README.md) | 通过后更新占位说明和勾选状态。新增 `docs/acceptance/evidence/world-map-wm6.md`，附四图、紧凑屏和标记样例的截图或绘制计数及逐轮记录 |

**验收**

- [x] 两款产品各完成至少 100 次正常暂停恢复，预热轮另计。WT 保留配置、取消和导航三条路径，导航轮覆盖四图。另在有位置标记的场景连续快速切换至少 100 次，核对最后一次选中的图与标记，确认没有过期画面回写。
- [x] 每轮恢复后设备生产者和地图输入消费者各 1，场景 1，菜单、页面监听和标记动画各 0。栈深不超过 2，原场景、角色和音乐对象保持，游戏动画恢复。计时器、订阅和活跃域回到初始值。
- [x] 关闭后活跃引用回到进入前的游戏基线，排队及执行中的加载最终为 0。分别记录冷启动、同覆盖范围预热后首轮和末轮。对比相同场景、资源集合及缓存条件，末轮缓存项数和字节数不高于预热基线。保留逐轮检查，不用放宽上限掩盖增长。
- [x] 独立验证读取描述中止、位图未完成时关闭、标记播放中终止会话和离线首次看图。终止后设备、场景、菜单、活跃引用、加载队列、动画与相关监听归零，迟到结果无副作用。空闲缓存另列。
- [x] 完整回归通过。记录基线、被测提交与工作区差异、框架版本、两个包标识、浏览器及输入设备、资源增量、命令结果、失败复现和复验。未执行、跳过、模拟输入和真机验证分别标明，不把模拟结果记为真机通过。

**WM6 实测记录**

- 两款游戏各完成 100 轮正常暂停恢复，另计 WT 3 轮、BB 1 轮预热。WT 正式轮包含 34 次配置、33 次四图导航和 33 次取消。两款游戏的栈深最大均为 2，活跃引用每轮分别回到 1,328 和 1,114，末轮两级缓存与预热结束时相同。详见[逐轮计数](../acceptance/evidence/world-map-wm6.csv)。
- 在天空之城离线[连续切图 101 次](../acceptance/evidence/world-map-wm6-switches.csv)，最终显示冰峰雪域和一个位置标记。迟到的旧底图没有覆盖当前画面。加载中退出、标记播放中退出和配置页退出后，活跃引用、加载任务、菜单监听与动画定时器均归零。
- 双产品构建、WT 发布校验和新旧版本对照通过。下列命令覆盖的 1,056 项测试全部通过，额外 8 项交付契约测试通过。版本、绘制与缓存计数、归档复验和未执行的真机项目见 [WM6 验收记录](../acceptance/evidence/world-map-wm6.md)。

### 根目录复验顺序

以下命令从根目录运行。`WZ_PYTHON_CHECKOUT` 必须指向前述固定版本的解析器。三个 `test:world-map:*` 命令覆盖提取、正式包、布局与浏览器组件四个测试文件。复跑同一文件不重复计数。

```powershell
npm run build:framework
npm run test:world-map:content
npm run build
npm run pwa:verify
npm run test:world-map:package
npm run test:world-map:browser
node --test tests/delivery/travel-cache.test.mjs
npm run test:entry
npm run test:migration
$env:M86_HANDOFF_BUNDLE = (Resolve-Path 'projects/world-travel/.work/source-build/out/fixtures/m86-package.json').Path
npm run test:runtime
npm run test:settings:browser --workspace adventure-island
npm run test:products
$env:WORLD_MAP_SCREENSHOTS = (New-Item -ItemType Directory -Force .work/pages).FullName
npm run test:menu:browser
node --test tests/integration/morph-handoff.browser.test.mjs
npm run test:release-chromium
node tools/verification/compare-original-game.mjs
```

**回退边界**　WM1–WM3 尚未切换导航入口。接入后若绘制故障影响操作，先恢复 M7 的区域名占位和原有输入行为，保留三子系统暂停恢复协议。若问题涉及安装内容，回退对应提取、打包、验证与消费端并重建同一版本的完整包。不得混装不同版本的描述和图片，也不通过重载游戏场景处理导航退出。
