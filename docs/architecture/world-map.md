# World Travel 地图导航 · 大地图绘制设计

**状态**　WM1–WM6 已通过[本地验收](../acceptance/evidence/world-map-wm6.md)。WT 正式包的导航窗口已可离线查看四张大地图、点位和当前位置标记。基线为 `5f13b3f92`。工作拆分见 [WM1–WM6 实施计划](world-map-plan.md)，原有菜单协议及验收基准见[三子系统设计](game-flow.md)和 [M7 验收记录](../acceptance/evidence/game-flow-m7.md)。

**当前交互**　方向选点、长按 South、子地图切换和跨图传送见[选点与传送设计](world-map-travel.md)及 [MT1–MT7 实施计划](world-map-travel-plan.md)。WM6 的底图与标记继续复用，正式包已升级为 V2，V1 仅支持浏览。见 [MT7 验收记录](../acceptance/evidence/world-map-travel-mt7.md)。

**初始位置**　[打开导航时自动定位](world-map-location.md)复用现有原版箭头和点位绘制。见 [ML1–ML3 计划](world-map-location-plan.md)和[验收记录](../acceptance/evidence/world-map-location-ml3.md)。

## 1. 玩家看到的地图

从 Start 基础菜单进入「地图导航」，直接显示暂停场景所属大地图。初始光圈选中当前点，原版箭头在该点上方浮动。没有对应点位时显示「冰峰雪域」首点，不绘制箭头。手动切图后仅在当前显示的区域内匹配玩家位置。标签顺序和焦点保持不变。

| 操作 | 行为 |
| --- | --- |
| LB / RB 或键盘 Q / E | 上一张 / 下一张，首尾循环。只处理按下，忽略重复事件 |
| 点击或触摸 Tab | 直接选择该图，横向滚动标签栏使当前标签可见 |
| East、键盘 X、关闭按钮、Esc、点击遮罩 | 依照现有取消流程关闭导航，直接恢复原地图 |
| 方向键 | 在当前图内按原始坐标选择相邻点，每次按下移动一步，边界不循环。各图在本次导航内分别记忆 |
| South / Z | 按住 600 ms 执行一次。普通点请求传送，同场景保持窗口，`030/32` 只切到 `031`。松开再按才可再次确认 |
| 额外 Start | 忽略 |

四张图始终平级。即使某张底图上写有其他区域的地名或方向，也没有跳转热区。图上不重复印制地名。原画里的道路、地形、装饰和未开放地区的文字原样保留，额外绘制的点位按 World Travel（WT）收录范围过滤。

首版不加入世界总览、其他地区或旅游地图，不绘制 `MapLink` 高亮和可选 `path`，不增加层级标签、缩放手势、拖动或寻路。暂不接入队伍、好友和 NPC 标记。Boss Battle（BB）保留现有配置入口。

## 2. 子系统与组件

`base` 继续调度 [WT 路由](../../projects/world-travel/systems/base/routes.mjs)。[现有协议](../../projects/shared/game-flow/protocol.mjs)已将暂停时的 `mapId` 传给导航。每一行代表一次子调用，结束后先回到同一个 Base Frame。

```text
base
  ├─ adventure-map                         → start，携带当前 mapId 和配置快照
  ├─ game-settings {key: "basic"}          → map-router
  ├─ game-settings {key: "map-router", mapId}
  │    └─ wt-map-router                   → cancel 或 travel {regionId, spotId}
  │         └─ wt-world-map
  └─ adventure-map {key: "resume", …}      → 接回原游戏会话
```

调用栈深度仍为 2。`wt-world-map` 是导航窗口内部的浏览器组件，不申请独立 Frame、输入消费者或渲染域。它只使用暂停时的快照，不查询场景 DOM、角色坐标、传送门或摄像机。打开、切图、关闭均不写入存档、应用配置或重新加载场景。

| 责任方 | 工作 |
| --- | --- |
| [共享 Settings 宿主](../../src/presentation/settings/subsystem.mjs) | 维持单页生命周期、输入与事件来源校验、完成和中止清理 |
| [map-tabs.mjs](../../projects/world-travel/systems/game-settings/map-router/map-tabs.mjs) | 固定 ID、中文名称和顺序。构建与页面共用这份清单 |
| [page.mjs](../../projects/world-travel/systems/game-settings/map-router/page.mjs) | 准备导航描述和 `mapId`。保留同步输入处理、`map.select` 和 `map.selected` 事件及 `{key: "cancel"}` 返回值 |
| [wt-map-router](../../projects/world-travel/systems/game-settings/map-router/map-router.browser.mjs) | 管理模态、焦点、Tab 与单个地图子组件。沿用 [MenuDialog](../../projects/world-travel/systems/game-settings/menu-dialog.browser.mjs) |
| [world-map.browser.mjs](../../projects/world-travel/systems/game-settings/map-router/world-map.browser.mjs) | 定义 `wt-world-map`，管理绘制、按需加载、标记动画和清理 |
| [world-map-layout.mjs](../../projects/world-travel/systems/game-settings/map-router/world-map-layout.mjs) | 纯函数计算点位、图标原点、当前位置和等比适配。无 DOM、输入或资源读取 |

WM3 的独立组件通过 `receiveRenderContext(context)` 取得 `context.resources`。每次选择调用 `receiveRenderData({tab, region, mapImage})`，其中 `tab` 来自产品清单，`region` 为 `plan.regions[tab.id]`，`mapImage` 为共享的 `plan.mapImage`。宿主可观察 `data-render-state` 的 `idle / loading / ready / error` 状态。显示尺寸为零时推迟首次加载，恢复可见后继续。

WM4 由 `wt-map-router` 在 Tab 内容区挂载一个 `wt-world-map`。导航页使用宿主的中止信号读取一次描述，连同 `mapId` 交给父组件。切换时复用描述和子组件，按选中的区域更新画布。地图描述缺失或版本不受支持时传入空描述，仍可换图和退出。浏览器入口沿用 `game-settings/game-settings.browser.js`，打包时检查子组件注册，Worker 只注册原有三个页面。

WM5 由 `wt-map-router` 额外转交暂停时的 `mapId` 和共享的 `curPos` 帧。子组件只查本次选中区域的 `spots`。匹配后才申请位置图标，底图就绪后即可显示，无需等待标记。位置图标不可用时保留静态地图，切回该区域时重新尝试。

## 3. 构建输入与实测范围

[CMS 设计](../../projects/world-travel/content/cms_design.md#L337)描述了 WorldMap 原树，[Adventure 设计](../../projects/world-travel/content/adventure_design.md#L386)描述了 MapHelper 帧。[地图提取研究](../../projects/world-travel/research/result/map/MAP-DATA-EXTRACTION.md)记录了 18 个 WorldMap 文件，但未展开其子树。当前[按场景转换](../../projects/world-travel/scripts/wz_fsdb/convert_cms.py)不选择这些区域图，[场景导入](../../projects/world-travel/scripts/wz_fsdb/import_adventure_field.py)只提取游戏出口所需的 Helper 帧。

以下数字来自本地 CMS079 `Map.wz` 和 M7 正式包 `struct.AdventureFieldPlan/map<九位 ID>` 的交叉核对，作为 [M10.4](../../projects/world-travel/scripts/m10/scope.mjs) 的验收基准。`bootstrap` 是启动记录，不计入 271 张场景。点位数和场景数分别统计。

| Tab 顺序与名称 | WorldMap ID | 原始点位 | 保留点位 | 区域内去重场景 | 完全过滤的点位 |
| --- | --- | ---: | ---: | ---: | --- |
| 1 冰峰雪域 | `WorldMap020` | 39 | 38 | 67 | `33`，废矿区相关场景 |
| 2 时间停止之湖 | `WorldMap030` | 72 | 72 | 145 | 无 |
| 3 时间塔最底层 | `WorldMap031` | 13 | 12 | 12 | `12`，`220080001` |
| 4 水下世界 | `WorldMap040` | 23 | 22 | 25 | `20`，`230040420` |
| 全部 | 4 张 | 147 | 144 | 237（跨区域去重） | 3 个 |

### 3.1 点位与场景的关系

1. 在 [WT 完整包组装](../../projects/world-travel/scripts/test-hub/build.mjs)得到最终 `fields` 后，以其中的九位字符串 `mapId` 构造集合。范围以本次 WT 构建为准，不能并入 BB 的场景，也不能按地图编号前缀推断。
2. 每张图按源 `MapList` 数字键顺序处理，保留原始键作为 `spot.id`。把 `mapNo/*` 规范化为九位字符串，按源顺序去重并与收录集合取交集。只删除交集为空的点位。混合点位保留符合条件的 ID，删除其余 ID。过滤后不重编号。
3. 按 `(worldMapId, spot.id)` 区分点位，切换后仅在当前区域查找包含 `mapId` 的点位。每图最多 72 点，无需全局单值反向索引。源数据若出现同一区域一个场景落在多个点位，构建报告冲突并停止，避免静默覆盖。
4. 271 张场景中 225 张只匹配一张图，12 张同时出现在 `030` 和 `031`，34 张没有直接点位。四区域的场景数相加为 249，跨图去重后为 237。未匹配的场景随构建报告列出，运行时只隐藏位置标记。

| 当前场景 | 预期显示 |
| --- | --- |
| `200000000`、`200000001`、`200000002` | 进入 `020` 均标记点 `0`，同一位置只画一次 |
| `220050300` 时间通道 | `030` 标记汇总点 `32`，`031` 标记点 `0`。切换到 `020` 或 `040` 无标记 |
| `910000000` 自由市场、`922200000` 隐藏地图 | 四张图正常显示，均无标记，不猜测最近位置 |

### 3.2 资源与安装包

从固定版本的 wz-python 和项目已有的 CMS079 输入构建。只提取四个 `WorldMap/<ID>.img` 的 `BaseImg/0`、`MapList/*/{spot,type,mapNo}`，以及 `MapHelper.img/worldMap` 下的 `mapImage/0..3` 和 `curPos/0..3`。`info.parentMap`、`MapLink`、`title`、`desc` 与 `path` 不参与本期绘制。Tab 名以产品清单为准。

沿用[角色资源构建](../../projects/world-travel/scripts/test-hub/initial-avatar.mjs)的隔离提取方式。提取结果随构建参数进入 WT 完整包，在[配置内容安装和验证](../../projects/world-travel/scripts/test-hub/settings-content.mjs)时写入 `adventure` 数据库。游戏运行时只读离线 Content，不依赖 WZ、本机目录或网络地址。

| 内容 | 约定 |
| --- | --- |
| `struct.AdventureWorldMapPlan/default` | 一个版本为 2 的 JSON 记录，含 `regions`、`mapImage`、`curPos` |
| `regions[worldMapId]` | `background` 帧和按源键排列的 `spots`。每个点含字符串 `id`、数字 `type`、相对坐标 `position: [x,y]`、非空 `mapIds`、`name` 和唯一 `action` |
| `mapImage` | 按 `type` 索引的四种点位图标帧 |
| `curPos` | 按序排列的四个位置帧。各自保留 `origin` 和 `delayMs` |
| `resource.WorldMap` | PNG 资源，按区域区分底图，点位图标和位置图标跨区域复用 |
| 帧 | `width`、`height`、`origin: [x,y]`、`resource: {namespace, key, contentVersion}`。版本为 `sha256:` 加 PNG 字节摘要，使用现有[资源遍历约定](../../src/presentation/rendering/render-preparation.mjs) |

实测四帧 `curPos` 解码后像素相同，位置不同。保留四帧描述，共用一张位图。WM2 安装包包含 4 张底图、4 张点位图标和 1 张位置图标。9 张 PNG 共 1,062,955 字节，加上 13,217 字节的地图描述，资源包增加 1,076,172 字节，离线索引增加 3,329 字节。

MT1 起，V2 描述占 27,522 字节，较 V1 增加 14,305 字节，9 张 PNG 不变。143 个普通点保存目标场景和出生点序号，1 个入口保存目标区域。浏览器只上报显示状态和选图事件。独立的选中层复用 `spotAnchor`，切点和进度更新均不重绘底图。

独立使用 `resource.WorldMap`，保持[场景资源校验](../../projects/world-travel/scripts/test-hub/verify-flow-fields.mjs)对 `resource.Map` 的约束。安装前核对所有资源引用、内容摘要、图像尺寸和坐标，拒绝缺失、重复或未引用的导航条目。WT 全量构建与复验都必须执行校验。旧双子系统夹具与 BB 不引入这些数据。

## 4. 绘制坐标与窗口适配

### 4.1 一个原始坐标系

四张底图均为 640 × 470，原点均为 `[320,235]`。`spot` 是相对底图原点的有符号像素坐标，X 向右、Y 向下。先在底图原始尺寸下计算，再整体缩放。底图左上角固定为 `[0,0]`。

```text
anchor = background.origin + spot.position
iconTopLeft = anchor - mapImage[spot.type].origin
markerTopLeft = anchor - curPos[frame].origin
```

| 帧 | 宽 × 高 | 原点 |
| --- | --- | --- |
| `mapImage/0` 与 `mapImage/2` | 20 × 20 | [9, 9] |
| `mapImage/1` | 14 × 14 | [6, 6] |
| `mapImage/3` | 13 × 13 | [6, 6] |
| `curPos/0..3` | 17 × 35 | [9, 42]、[9, 40]、[9, 38]、[9, 36] |

例如天空之城 `020/0` 的 `spot = [-193,-141]`，类型为 0。锚点为 `[127,94]`，图标左上角为 `[118,85]`。位置标记首帧左上角为 `[118,52]`。这些值是原始坐标下的测试样例，不写入产品的点位配置。

### 4.2 静态地图与独立标记

- 使用一张原始尺寸 Canvas，先画底图，再按点位顺序画图标。同一图标类型只获取一次位图。图标按 `type` 选取，不根据场景名称或编号推断。
- 标记使用独立透明覆盖层，与静态图共享原点和缩放。仅匹配时显示，依次播放 `0 → 1 → 2 → 3 → 0`，每帧 180 ms，周期 720 ms。驱动来自浏览器表现层，地图模拟保持暂停。动画只改变标记位置，不重绘底图和点位。
- 标记层为一张 17 × 35 的透明 Canvas，绘制一次后立即归还位图。用 `performance.now()` 计算经过时间，对总时长取余，再按各帧的累计结束时间选择帧。只为下一帧边界保留一个定时器。回调延迟时直接跳到应显示的帧，避免累积误差。切图、面板缩至零、页面隐藏或断开连接时取消定时器并移除标记。恢复显示时重新匹配。
- 沿用[现有外框](../../src/presentation/settings/modal-style.mjs)。宽度上限 472px，视口四周至少 12px，导航高度与同视口下配置默认展开状态对齐。只测量标签栏和页脚之间 `tabpanel` 的可用宽高 `W、H`。令 `s = min(W / 640, H / 470)`，显示尺寸为 `640s × 470s`，左上角为 `[(W - 640s)/2, (H - 470s)/2]`。可用尺寸为零时等待下一次尺寸通知。
- 用同一容器适配静态层与标记层，旋转和调整窗口只更新容器，不重新解码。窄屏允许标签栏滚动。图面不裁剪、不拉伸、不抢焦点，不挤出关闭键或页脚。保留 `aria-selected`、`aria-labelledby` 与当前区域的文字说明，动画不触发逐帧读屏播报。

## 5. 加载、失败与释放

| 时机 | 责任与处理 |
| --- | --- |
| 打开导航 | `page.mjs` 通过 `content.record('adventure', 'struct.AdventureWorldMapPlan', 'default', {signal})` 读取一次轻量记录，和 `tabs、selected、mapId` 一并传递。基础菜单和配置页不读此记录 |
| 首次显示、切换 Tab | 父组件把渲染上下文、当前区域及共享帧描述交给子组件。经[共享资源服务](../../src/presentation/resources/render-resource-service.mjs)按需申请当前底图、所需图标及匹配时的位置帧。仅在本次请求仍有效时提交画面 |
| 连续切图 | 每次选择以独立的资源引用列表和标记对象识别当前请求。先使旧请求失效，停动画、清空旧图和标记、释放旧请求引用，再开始新请求。即便顺序是 A → B → A，第一轮 A 的迟到结果也不能覆盖最后一轮或弹出错误 |
| 加载异常 | 描述缺失或底图、点位图标加载失败时显示当前区域名与「地图暂不可用」。位置图标单独失败时保留静态地图。保留切图、退出和重新打开能力。正常中止不报加载失败 |
| 绘制完成 | 参照[技能预览](../../src/presentation/settings/loadout-preview.mjs)逐一配对申请和释放。复制到 Canvas 后即可归还静态位图。仍用于动画的资源只在可见期间持有。不能关闭共享服务持有的位图 |
| 关闭、中止、节点断开 | 使待处理请求失效，释放已取得和等待中的引用，停止动画并断开尺寸观察。清理可重复执行。相同窗口因 DOM 移动而重连时恢复当前选择和绘制，不能多出输入监听或第二个动画 |

构建校验负责阻止错误内容发布。运行时的失败提示用于处理加载异常。资源池允许保留可回收的空闲缓存，关闭后以活跃引用、排队请求、动画和监听是否恢复基线判断泄漏。具体验收见[实施计划](world-map-plan.md)。
