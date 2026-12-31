# World Travel 与 Boss Battle 的角色配置和 BOSS 配置

**状态**　四个阶段均已完成，本地回归通过。第三阶段切换了[共享流程协议](game-flow.md)、产品路由和页面注册。第四阶段同步了两款游戏的操作说明、安装包检查和浏览器测试。原合并页 `game-setting` 已移除，子系统仍叫 `game-settings`。已有存档可直接读取。

## 玩家入口

两款游戏都按 Start 或 Enter 暂停并打开左右菜单。每次默认选中左侧。选中一个功能后菜单关闭，退出功能页直接恢复地图。

| 产品 | 左侧 | 右侧 | 右上角按钮 |
| --- | --- | --- | --- |
| World Travel（WT） | 角色配置 | 地图导航 | 「角色配置」直达角色页 |
| Boss Battle（BB） | 角色配置 | BOSS 配置 | 「配置菜单」打开同一左右菜单，鼠标或触屏均可进入两页 |

- **左右菜单**　左右键选择，South（Z）确认，或直接点击按钮。East（X）、Esc 或点击遮罩取消，不写存档。忽略重复按键和重复提交。
- **两种表单**　上下键选行，左右键调值。Start、Enter、Esc、点 × 或点遮罩都提交当前表单。提示「已调整」只比较本页字段。
- **地图导航**　沿用 WT 的[当前位置与光标](world-map-cursor.md)及[长按传送](world-map-travel.md)。地图导航不提交配置。

## 共享模块与产品装配

**依赖方向为产品 → Shared → MSC。** 产品也可直接使用 MSC。MSC 不导入 `projects/`，Shared 不导入任一产品。两款游戏分别构建，各保留 Base、地图和 `game-settings` 三个子系统。

| 位置 | 实现与职责 |
| --- | --- |
| MSC | [窗口宿主](../../src/presentation/settings/subsystem.mjs)负责输入监听、单次完成和清理。[浏览器表单](../../src/presentation/settings/game-settings.browser.mjs)按 `data.title` 呈现标题和无障碍名称，`launcherLabel` 和 `launcherTitle` 分别指定入口名称与提示。未传名称时沿用「游戏配置」。[预览绘制与释放](../../src/presentation/settings/loadout-preview.mjs)保持原样 |
| Shared 菜单 | [菜单定义与按键](../../projects/shared/game-settings/basic/page.mjs)、[双按钮布局](../../projects/shared/game-settings/basic/basic-menu.browser.mjs)和[弹窗基类](../../projects/shared/game-settings/menu-dialog.browser.mjs)供两款游戏复用。`defineBasicMenu` 固定左侧，产品提供右侧路径、名称和图标。按键、按钮、路由读取同一组有序的 `choices` |
| Shared 表单 | [配置模型](../../projects/shared/game-settings/avatar-settings.mjs)提供 `avatarFields` 和完整的 `fields`。两款产品分别传入默认职业、存档键和预览命名空间。[角色页](../../projects/shared/game-settings/avatar-page.mjs)和 BB 的 [BOSS 页](../../projects/boss-battle/systems/game-settings/boss-page.mjs)共用 [formPage](../../projects/shared/game-settings/form-page.mjs) |
| WT | [配置](../../projects/world-travel/systems/game-settings/settings.mjs)、[注册表](../../projects/world-travel/systems/game-settings/subsystem.mjs)、[浏览器入口](../../projects/world-travel/systems/game-settings/game-settings.browser.mjs)使用 `wt-basic-menu`、`wt-settings`、`wt-map-router` 和 `travel.settings` |
| BB | [配置](../../projects/boss-battle/systems/game-settings/settings.mjs)、[注册表](../../projects/boss-battle/systems/game-settings/subsystem.mjs)、[浏览器入口](../../projects/boss-battle/presentation/game-settings.browser.mjs)使用 `bb-basic-menu`。两个表单复用 `bb-settings`、一个右上角按钮和 `boss.settings`。BOSS 字段、[血量计算](../../projects/boss-battle/systems/game-settings/encounters.mjs)和战斗生效时机由 BB 维护 |

## 调用协议与页面注册

| 产品路由 | `start` | `launcher` | `basic` 可选择的页面 | `forms` 允许保存的页面 |
| --- | --- | --- | --- | --- |
| [WT](../../projects/world-travel/systems/base/routes.mjs) | `basic` | `avatar-setting` | `avatar-setting`、`map-router` | `avatar-setting` |
| [BB](../../projects/boss-battle/systems/base/routes.mjs) | `basic` | `basic` | `avatar-setting`、`boss-setting` | `avatar-setting`、`boss-setting` |

[共享协议](../../projects/shared/game-flow/protocol.mjs)按当前调用与产品允许的页面检查返回值。菜单仅接收 `{key:'basic'}`，暂停上下文由 Base 保存。旧页面、跨产品页面、递归进入 `basic`、菜单提交表单和非导航页发起传送都会被拒绝。[Base](../../projects/shared/game-flow/base.mjs)在菜单 Frame 结束后再调用功能页。一次操作只暂停、恢复地图各一次，栈深上限为 2。

| 功能页 | 字段顺序 | 页面数据 |
| --- | --- | --- |
| `avatar-setting` 角色配置 | 职业 `loadout`、移动速度 `speed`、跳跃力 `jump` | 两产品均接收 `market`、`values`、`active`。仅此页读取本产品的 `preview`，展示装备动画、技能和按键。WT 默认拳手，BB 默认龙骑士 |
| `boss-setting` BOSS 配置 | 扎昆血量 `zakumHpDivisor`、蝙蝠魔数量 `balrogCount`、闹钟血量 `clockHpPreset`、鱼王血量 `pianusHpDivisor`、鱼王出场方式 `pianusMode` | 仅此页额外接收 `zakum`、`clock`、`pianus`，用于计算[血量与回血预览](boss-battle-settings.md#51-闹钟与鱼王)。无需角色预览 |
| `map-router` 地图导航 | 原有地图标签、选点和传送 | 仅传入当前 `mapId`。只有此页可返回 `travel`，地图恢复后校验并消费目标 |

## 分页保存与生效时机

沿用 WT 的 `adventure-island:world-travel:settings:v1` 三项存档和 BB 的 `adventure-island:boss-battle:settings:v1` 存储键。BB 现保存八项，旧三项或五项存档逐项恢复。新增字段默认闹钟第 1 档、鱼王 1/125、双鱼。缺失或无效的值独立回退。未修改时不重写存档。

1. 地图暂停时提供完整的 `values`（已保存）和 `active`（实际生效）。`formPage` 校验快照，保留本次已保存值的副本。浏览器只接收本页字段及对应值。
2. 表单只提交本页全部字段。缺项、夹带另一页字段或越界的提交会被拒绝。校验通过后，按本次 **`values`** 合并，校验整份配置并返回 `{key:'save', values}`。
3. Base 根据路由声明的可写字段，提前独立保留其他字段及其原值（`preserved`）。收到保存结果后再次校验完整配置和非本页字段，再调用地图的 `resume`。取消时只恢复地图。
4. [WT 配置宿主](../../projects/world-travel/systems/game-settings/host.mjs)和 [BB 地图会话](../../projects/boss-battle/systems/boss-map/game-session.mjs)在自由市场内应用修改。其他地图先保存，成功回到市场后应用。换装失败可再次提交重试。已开始的战斗维持原有血量、数量和阶段。

例如，在甲板把蝙蝠魔从 4 只改为 12 只，随后又去角色页调整移速。第二次保存仍保留 12 只，本场继续使用 4 只。回市场后再次登船才会遇到 12 只。

## 第三、四阶段回归

[协议测试](../../tests/regression/game-flow.test.mjs)和[页面测试](../../tests/regression/settings-pages.test.mjs)覆盖两种入口、取消、非法页面、双向连续保存、旧存档和越权改值。[WT](../../projects/world-travel/test/map-session-resume.test.mjs) 和 [BB](../../projects/boss-battle/test/map-session-resume.test.mjs) 的地图会话测试覆盖单次恢复。

[WT 独立构建](../../projects/world-travel/scripts/source-build/shared-sources.mjs)将共享配置目录及嵌套文件纳入源码视图和摘要。[构建输入](../../tests/integration/product-build-input.test.mjs)、[依赖边界](../../tests/architecture/presentation-layout.test.mjs)和[安装包检查](../../projects/world-travel/test/world-map-package.test.mjs)核对双产品都使用共享菜单，WT 不注册 BOSS 页，BB 不包含 WT 导航。

[WT 菜单](../../projects/world-travel/test/game-menu.browser.test.mjs)、[BB 操作](../../projects/boss-battle/test/settings.browser.test.mjs)、[离线恢复](../../projects/boss-battle/test/settings-release.browser.test.mjs)和[同源共存](../../tests/delivery/pages-coexistence.test.mjs)从真实入口操作。[生命周期测试](../../tests/integration/menu-lifecycle.browser.test.mjs)通过[菜单观察器](../../tests/helpers/menu-observer.mjs)分别记录左、右、取消三条路径和资源释放情况。

### 本地验证结果

在 Windows 上使用 Node.js 24.19.0 和 Chromium 153.0.8010.12。浏览器由 Playwright 驱动，触屏和手柄输入使用模拟设备。各组覆盖有重叠，按组记录。

**提交范围与基线**　从暂存区单独导出配置、路由和测试代码后，90 项配置相关测试全部通过，包含 MSC 浏览器表单。下表中迁移和入口两组全量通过的结果来自另含两处测试夹具修正的工作区。配置拆分提交不包含这两处修正。在基线 `5a09a9aa5` 和候选提交中，[技能准入测试](../../tests/regression/avatar-skill-admission.test.mjs)均因缺少 `interruptCharge` 失败，[WT 入口测试](../../projects/world-travel/test/game-entry.test.mjs)均因依赖清单缺少 `held-skill.mjs` 失败。

| 范围 | 结果 |
| --- | --- |
| 协议、注册与会话 | 136 项定向回归、295 项迁移回归、15 项入口测试和入口类型检查通过。单独运行配置页与浏览器表单测试共 42 项通过。两个产品的页面测试各跑 100 轮，分别创建并关闭 167 个页面，只有 34 次角色预览读取 |
| 分页保存 | 另在本地用新协议和表单遍历 WT 的 420 种组合与 BB 的 14,700 种组合。BB 以角色优先和 BOSS 优先各执行一遍，共 29,400 组。连续保存、JSON 恢复和回市场后的生效值一致，BOSS 页没有读取角色预览 |
| 安装包与入口 | 两款正式包构建成功，20 项离线包检查通过。另在 980 × 624 视口检查默认选项、右上角入口和两个功能页，在 360 × 640 竖屏下确认按钮并排且完整可见，Esc 与点击遮罩取消菜单后存档保持原样 |
| WT | 正式安装包重复生成结果一致。17 项角色预设、93 项地图运行时测试通过。14 个职业的换装、离线恢复及两地 10 轮离线往返通过。导航与传送 15 项、布局和浏览器 24 项通过，覆盖 143 个传送点 |
| 双产品 | `test:products` 两组分别通过 280 项和 2 项，覆盖同源安装与更新、存档隔离、触屏旋转、分组修改和离线重载。BB 实测在战斗中分别保存两页，当前战斗保持原参数，回到市场后再次登船出现 12 只蝙蝠魔，全部发起攻击 |
| 菜单生命周期 | `test:menu:browser` 11 项通过。两款新包各 100 轮，角色配置 34 次、右侧功能 33 次、取消 33 次。加上 3 次预热，两边各记录 1 个 Base Frame、104 个地图 Frame 和 172 个页面 Frame，最大栈深均为 2。每轮返回后菜单监听器归零，资源引用恢复到各自基线。表单打开时退出，资源引用归零 |
| 其他角色入口 | 另有 5 项浏览器回归通过，覆盖 BB 拳手进祭台、两款游戏换装与延迟解除变身、自由市场拾取掉落物。用 [BB 战斗测试辅助脚本](../../projects/boss-battle/test/play-arena.mjs)经右上角菜单切换到侠盗，两项 BOSS 参数保持不变 |

[菜单观察结果](../../tests/integration/menu-lifecycle.browser.test.mjs)写入本地 `.work/pages/world-travel-menu.json` 和 `.work/pages/boss-battle-menu.json`。本轮记录中的安装包标识与两款产品构建报告相符，WT 的摘要前缀为 `20cd04b7bbc3`，BB 为 `55ed749ec363`。

### 回归命令

从仓库根目录运行。直接验证新页面可执行 `node --test tests/regression/settings-pages.test.mjs tests/integration/settings-forms.browser.test.mjs`。这两组测试无需安装包，浏览器测试需要 Playwright Chromium。

完整回归按[构建与运行](../../README.md#构建与运行)准备本地资源、固定版本的 `WZ_PYTHON_CHECKOUT` 和框架。重建两款产品后再执行依赖安装包的测试。`test:menu:browser` 包含独立页面浏览器测试。

```powershell
npm run build
npm run test:migration
npm run test:entry
npm run test:entrypoints:types
node --test tests/regression/avatar-settings.test.mjs tests/regression/game-flow.test.mjs tests/regression/settings-pages.test.mjs projects/boss-battle/test/settings.test.mjs projects/boss-battle/test/map-session-resume.test.mjs projects/world-travel/test/map-session-resume.test.mjs
npm run test:products
npm run test:menu:browser
npm run test:avatar-presets --workspace adventure-island
node --test projects/world-travel/test/settings.browser.test.mjs
$fixture = (Resolve-Path -LiteralPath projects/world-travel/.work/source-build/out/fixtures).Path
$env:M86_COMPLETE_CANDIDATE = Join-Path $fixture 'complete-skills.json'
$env:M86_HANDOFF_BUNDLE = Join-Path $fixture 'm86-package.json'
$env:M87_DR02_CANDIDATE = Join-Path $fixture 'm87-candidate.json'
node --test projects/world-travel/test/adventure-runtime.test.mjs
npm run test:world-map:package
npm run test:world-map:travel
npm run test:world-map:browser
npm run test:world-map:travel:browser
node --test --test-concurrency=1 projects/boss-battle/test/brawler.browser.test.mjs tests/integration/morph-handoff.browser.test.mjs tests/regression/drop-scenes.browser.test.mjs
```

## 历史记录

以下为切换路由前的结果。第二阶段同时保留了旧合并页和新页面，只有旧合并页接入了当时的产品路由。第一阶段仅迁移共享模块。历史用例里的 BB 直达配置和旧页面验证只适用于当时的版本。

### 第二阶段回归记录

本地使用 Node.js 24.19.0 和 Chromium 153.0.8010.12。分组结果有重叠，未合并计数。

- 双产品完整构建和 20 项离线包检查通过。定向回归从第一阶段的 129 项增至 135 项，全部通过。迁移回归 294 项、入口测试 15 项和入口类型检查通过。单独执行页面及浏览器表单测试共通过 42 项。
- [页面测试](../../tests/regression/settings-pages.test.mjs)直接调用独立页面，检查字段范围、两个方向的连续保存、旧三项存档恢复、非法输入及预览读取次数。两个产品均拒绝未注册的 `avatar-setting` 和 `boss-setting`。
- [浏览器表单测试](../../tests/integration/settings-forms.browser.test.mjs)在 360 × 640 的 Chromium 窗口内使用同一组件名打开两种页面，验证入口名称、标题、待生效提示、按 Esc 提交的字段和合并结果。
- 本地另按字段选项遍历 WT 全部 420 种配置和 BB 全部 14,700 种配置。BB 依次按角色优先、BOSS 优先两种顺序执行 29,400 组保存和存档恢复，结果与目标值一致，BOSS 页读取角色预览 0 次。
- 用第一阶段的组件包与第二阶段对照，在 1000 × 720、360 × 640、548 × 335 下关闭动画预览。18 组原菜单和表单静态截图逐字节一致，原有提示、无障碍名称和事件一致。
- 另用两款新安装包的浏览器脚本和预览资源直接挂载独立页面。两款角色页都只读一次预览记录，14 个职业的待机动画和技能图标均能显示。BB 随后打开 BOSS 页，没有新增预览记录或图片读取，修改蝙蝠魔数量后保留了刚保存的职业。
- WT 重复生成的安装内容逐字节一致。17 项角色预设测试通过。原入口的换装和离线恢复、离线地图往返两项浏览器测试通过。导航与传送 15 项、地图布局及浏览器 24 项通过，覆盖 143 个传送点。
- `test:products` 两组分别通过 280 项和 2 项，覆盖同源安装、更新、地图恢复、触屏编辑和 BB 战斗中的配置生效。`test:menu:browser` 11 项通过。两款游戏各执行 100 轮暂停恢复，WT 进入配置 34 次、导航 33 次、取消 33 次，BB 直达原配置 100 次。最大栈深均为 2，关闭后菜单监听器归零，退出后资源引用归零。

### 第一阶段回归记录

本地使用 Node.js 24.19.0 和 Chromium 153.0.8010.12。以提交 `5a09a9aa5` 为迁移前基线。以下各组测试有重叠，结果分组记录。

| 范围 | 验证结果 |
| --- | --- |
| 构建和依赖 | 双产品构建通过，WT 重复生成的安装内容逐字节一致。20 项离线包检查通过。BB 在 `projects/shared/game-settings/` 下只依赖模型和表单处理，未引入基础菜单或 WT 地图导航 |
| 定向回归 | 迁移前 128 项、迁移后 129 项通过。新增用例检查传入的菜单选项、重复按键、非法选择，以及新页面默认选中左侧 |
| 静态界面与事件 | 在 1000 × 720、360 × 640、548 × 335 下，对比 WT 菜单左右选中状态、两款产品打开配置及调整移速后的画面。关闭动态预览后，18 组 PNG 逐字节一致，选项与保存事件一致 |
| 迁移与入口 | 迁移回归 288 项、入口测试 15 项和入口类型检查通过。同步修正两个过期测试夹具，技能模拟改用 `interruptCharge`，入口依赖清单补上 `held-skill.mjs`。技能实现未改动 |
| 双产品 | `test:products` 两组分别通过 280 项和 2 项，覆盖地图恢复、同源安装与更新、BB 触控旋屏及战斗前后的配置生效。菜单浏览器回归 10 项通过，包含离线重启、无效配置和存储失败 |
| WT 角色 | 17 项预设测试通过，独立打包的配置面板能预览 14 个职业。安装包实测通过 Start 暂停、市场内换装、市场外延迟生效与离线恢复 |
| WT 导航 | 15 项导航与传送测试、24 项布局与浏览器测试通过，覆盖安装包中的 143 个传送点、四个地图标签和不同屏幕尺寸。另在离线浏览器中连续往返 10 轮，未发生连锁传送 |

[菜单生命周期测试](../../tests/integration/menu-lifecycle.browser.test.mjs)在新安装包上分别运行 100 轮。WT 进入配置 34 次、导航 33 次、取消 33 次，BB 直达配置 100 次。两款产品最大栈深均为 2。每轮返回地图后，菜单监听器数量为 0，资源引用恢复到暂停前的值。另在表单打开时触发 `pagehide`，两款产品退出后的资源引用均为 0。
