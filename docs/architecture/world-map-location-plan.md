# World Travel 打开导航自动定位 · ML1–ML3 实施计划

**状态**　ML1–ML3 已逐阶段完成，15 项验收通过。起点为 `6fe640d78`。规则、场景样例和正式包实测分布见[打开时自动定位当前地图](world-map-location.md)。构建标识、测试、截图和逐场景数据见 [ML3 验收记录](../acceptance/evidence/world-map-location-ml3.md)。此前的光圈、箭头与传送链路见 [MC3 验收记录](../acceptance/evidence/world-map-cursor-mc3.md)和 [MT7 验收记录](../acceptance/evidence/world-map-travel-mt7.md)。

| 阶段 | 交付 | 阶段结束时的行为 |
| --- | --- | --- |
| ML1 | 初始标签选择算法和独立测试 | 可以验证优先级，正式页面仍按旧规则打开 |
| ML2 | 接入页面初始数据，迁移固定首标签的断言 | 打开时直接显示所属区域，原版箭头和选中光圈指向当前点 |
| ML3 | 正式入口、离线、生命周期和 USB 回归 | 核对真实场景、重新打开和跨图传送，归档证据并更新文档 |

## 执行约定

所有命令从仓库根目录执行。各阶段先完成改动、运行对应命令、核对验收项，再进入下一阶段。记录源码版本、安装包标识、测试结果和未覆盖项。失败、跳过或未执行的项目保持未勾选。

按 [README](../../README.md) 准备依赖、固定框架、CMS079 资源与 `WZ_PYTHON_CHECKOUT`。首次构建前执行 `npm run build:framework`。ML1 可以用现有 V2 正式包作为只读测试数据。ML2 接入 Worker 后执行 `npm run build`、`npm run pwa:verify`，核对构建与复验都完成后再跑正式入口测试。ML3 若只改测试和文档，可复用 ML2 已复验的包。若修正产品代码，重建并复验受影响阶段。

沿用现有测试入口。产品改动集中在 WT 的 `game-settings/map-router`。Base、地图暂停与恢复、浏览器绘制、方向算法、长按时钟、V2 提取与打包、共享设置和 Boss Battle 维持现有职责。

## ML1　确定首次显示哪张地图

**代码改动**

| 文件 | 工作 |
| --- | --- |
| [world-map-navigation.mjs](../../projects/world-travel/systems/game-settings/map-router/world-map-navigation.mjs) | 增加纯函数 `initialTabIndex(plan, mapId, tabs)`。扫描清单可见区域，记住第一个匹配入口，找到第一个普通点立即返回其标签索引。无普通点时才用入口，无匹配返回 0。沿用 `mapIds` 成员判断，不修改 `enter()` 的选点记忆或 `here` 的定义 |
| [world-map-navigation.test.mjs](../../projects/world-travel/test/world-map-navigation.test.mjs) | 构造入口在前、普通点在后、同级多图、清单外区域、同点多场景及退化数据。用 [installedMaps](../../projects/world-travel/test/world-map-installed.mjs) 复核现有 V2 内容。保留四向可达性和单次浏览记忆测试 |

**验证命令**

执行 `node --test projects/world-travel/test/world-map-navigation.test.mjs`。在此阶段保持 [page.mjs](../../projects/world-travel/systems/game-settings/map-router/page.mjs) 使用原始首标签，下一阶段一起迁移入口与测试。

**验收标准**

- [x] `200000000` 和 `200000001` 都选 `020`，`220000000` 选 `030`，`220050300` 和 `220080000` 都选 `031`，`230030101` 选 `040`。同点多场景按完整 `mapIds` 匹配。
- [x] 普通点优先于更早的入口。只有入口时停在入口所在的标签，不跳转到入口目标。两个同级候选按传入的 Tab 顺序选择。改变 `regions` 对象键顺序不影响结果。
- [x] 自由市场、清单外的唯一匹配、缺少描述、V1、未知版本、空区域或无有效候选时回到首标签。一个缺失区域不影响其他正常区域命中。
- [x] 算法不修改输入、光标、选择记忆和方向表。既有 7,112 组有向路径、重复进入同图和新开导航重置记忆的测试继续通过。

## ML2　接入页面初始化并迁移旧断言

**代码改动**

| 文件 | 工作 |
| --- | --- |
| [page.mjs](../../projects/world-travel/systems/game-settings/map-router/page.mjs) | 读到描述后用 ML1 的返回值初始化 `index`。复用 `region()` 和 `navigation.enter(selected)` 一次性产生首份数据。保持 `revision = 0`、`ready = false`。不通过 `select()`、`map.select` 或 `map.selected` 模拟第一次切图 |
| [map-tabs.mjs](../../projects/world-travel/systems/game-settings/map-router/map-tabs.mjs) | 更新“当前场景永远不改变首标签”的旧注释，说明固定的是展示顺序。四个 ID、名称和顺序均不变 |
| [settings-pages.test.mjs](../../tests/regression/settings-pages.test.mjs) | 增加从非首图启动、初始就绪、旧区域或旧序号回报、LB / RB 循环、点击、关闭重开和只读一次描述的页面测试。保留自由市场与失败场景的 `020` 回退断言 |
| [world-map.browser.test.mjs](../../projects/world-travel/test/world-map.browser.test.mjs) | 替换“全部场景均从 `WorldMap020` 开始”的测试。保留独立的 `fieldSpots()` 反向索引，按基线的普通点和入口关系核对所有场景的 `selected`、`cursor.spotId`、`here`、`positionMarker`，不要用被测函数生成预期值 |
| [world-map-travel.browser.test.mjs](../../projects/world-travel/test/world-map-travel.browser.test.mjs) | 拆开打开导航和手动选目标 Tab 两个步骤。`open` 先验证来源场景的初始 Tab，手动切换另行执行。修正原先先等 `020` 再点击目标的流程，尤其是从时间通道、水下世界和往返路线重开时的断言 |

**验证命令**

完成构建和复验后，执行 `node --test tests/regression/settings-pages.test.mjs tests/regression/game-flow.test.mjs`、`npm run test:world-map:travel`、`npm run test:world-map:browser`、`npm run test:menu:browser` 和 `npm run test:world-map:travel:browser`。

**验收标准**

- [x] 正式包 271 个场景逐个核对。按 `020 / 030 / 031 / 040` 顺序，初始标签次数为 **101 / 133 / 12 / 25**。237 个有匹配的场景光圈与箭头点号相同，34 个无匹配场景回退到 `020/0` 且无箭头。12 个双重归属场景全部优先 `031`。
- [x] 143 个命中点的当前场景等于传送目的地，提示「已在此地图」。另 94 个命中场景仍可返回所属点的主要场景。武器店 `200000001` 显示箭头且可传送，`220050300` 首次落在 `031/0` 且不可重复传送。
- [x] 新窗口只读一次描述，首份数据即包含正确的 Tab、点号和暂停场景。初始序号为 0，不额外发切图、长按或传送事件。就绪前输入不积压，错误区域或旧序号的回报不能启用确认。首次实际切图后序号为 1。
- [x] 从 `031` 按 LB 到 `030`，按 RB 可回到 `031`。`040` 与 `020` 首尾循环。手动选点后切出再返回保留光圈位置，箭头仍在玩家所在点。关闭再打开重新定位，失焦恢复和同一窗口重连不会重置用户选择。
- [x] 真实传送路径逐步核对。天空之城打开 `020`，手动切 `030` 进入子图并传送至时间通道。重开先见 `031`，手动切 `030` 后仍能从入口进入 `031`。传送至水下世界后首次显示 `040`，手动选 `020` 才返回天空之城。每次长按只触发一次动作。
- [x] V1 保留只读浏览，未知版本或缺失描述维持可取消的降级界面。箭头绘制与 600 ms 进度、取消和恢复回归通过。

## ML3　正式入口、离线和真机验收

**代码与记录**

| 文件 | 工作 |
| --- | --- |
| [game-menu.browser.test.mjs](../../projects/world-travel/test/game-menu.browser.test.mjs) | 补紧凑屏非首标签首次出现时的选中状态、自动滚入可见区域、地点全名、箭头和光圈截图。明确现有固定 `020` 的测试只用于自由市场或冰峰雪域场景 |
| [world-map-travel.browser.test.mjs](../../projects/world-travel/test/world-map-travel.browser.test.mjs) | 从正式入口补齐四个区域、非首点及传送后重开场景。在导航打开前开始观察首张底图申请，捕获真实初始状态后才允许测试发送切图输入。保留同点多场景、子图确认与预热后 10 轮往返 |
| [menu-lifecycle.browser.test.mjs](../../tests/integration/menu-lifecycle.browser.test.mjs) 与 [menu-observer.mjs](../../tests/helpers/menu-observer.mjs) | 在现有资源观察和延迟加载测试中记录首次显示的区域与底图资源键。增加非首图加载中切走、旧底图迟到、失焦或退出时的检查，保留光圈、动画、定时器和引用计数 |
| 新增 `docs/acceptance/evidence/world-map-location-ml3.md` | 实测后记录包标识、命令、271 个场景的统计和例外、首图请求、离线和设备截图、输入来源、缺测项及异常处理 |
| [README](../../README.md)、[菜单流程](game-flow.md)、[大地图绘制](world-map.md)、[选点与传送](world-map-travel.md)、[定位设计](world-map-location.md)及本计划 | 通过验收后将“固定打开冰峰雪域”更新为按暂停场景定位，标明无匹配时的默认值并链接证据。保留既往版本的验收记录 |

**验证命令**

复跑 ML2 的回归命令，另执行 `npm run test:world-map:package` 和 `npm run test:products`。浏览器截图使用 `WORLD_MAP_SCREENSHOTS`。USB 参考 [MC3 设备记录](../acceptance/evidence/world-map-cursor-mc3.md)，确认加载的是同一份 WT 包。设备脚本若沿用旧版，先移除其中每次打开都等待 `020` 的假设。

**验收标准**

- [x] 桌面与 USB 均从 Start 进入导航，安装确认后断开游戏服务器、刷新到 `local` 再验证。覆盖自由市场、冰峰雪域、时间停止之湖、时间塔最底层和水下世界。记录实际使用的键盘、手柄或触摸方式，区分实体按键与注入输入。
- [x] 从 `030`、`031`、`040` 所属场景打开时，第一个选中的标签、首张申请的底图和最终画面一致。未先请求 `WorldMap020/base`，无首图闪现或额外切图。窄屏和横竖屏下当前标签可见，窗口尺寸、焦点和页脚布局保持不变。
- [x] 核对至少一个非首点，如 `040/14`。光圈移动后原版箭头继续指向原点。切图、失焦、恢复和容器重排不触发再次定位。快速切换 101 次和迟到资源不覆盖最后的选择。
- [x] 当前场景长按不跳转，武器店可回城，子图入口只切 Tab，按住不连跳。East 关闭保持原场景和坐标。天空之城与时间通道预热后往返 10 轮，每次重开的初始 Tab 都随最新场景变化，场景稳定后资源引用回到对应基线。
- [x] 双产品各 100 次暂停恢复和退出回归通过。无新增菜单、输入监听、箭头计时器、进度动画或挂起的资源读取。Boss Battle 的 Start 仍直达配置，WT 游戏配置和存档不受影响。完成验收记录并回填状态。
