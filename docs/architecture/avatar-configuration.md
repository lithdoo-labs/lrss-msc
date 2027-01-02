# LRSS-MSC 玩家配置与 World Travel 接入计划

2026-12-21 · MSC1 至 MSC7 已实现配置模型、移动属性、版本化装备装配、技能集切换、整套角色提交和共享配置面板。[Boss Battle](boss-battle-settings.md) 已接入公共配置接口。World Travel 已接入 WT1、WT2，支持拳手与龙骑士切换、移速和跳跃配置。MSC8 在两个游戏中统一了同地图换装和解除变身时的画面交接。WT3 已完成同源存档、跨图、离线和 Android 真机回归。本文中的阶段编号仅用于本次玩家配置工作。

## 设计目标

游戏可以单独修改装备、技能集或移动属性，也可以将整套预设一次提交。一次换图保留同一玩家已提交的配置。变身只改变身体、动作与可用技能，所有形态沿用玩家选择的移速和跳跃力。玩家位置、速度向量、当前施法和地图归属继续由原有运行状态管理。

| 层次 | 职责 |
| --- | --- |
| Simulation | Handler 持有每个 Avatar 的当前配置，计算移动属性，管理装备与技能绑定，以及候选的提交、取消和失效。 |
| Content | 按标识和修订版解析装备与技能集，验证来源、动作、依赖和资源。技能集可包含多种形态、技能等级与按键绑定。 |
| Presentation | 准备角色外观、动作、技能效果和预览。公共面板通过组件事件接收导航。 |
| 游戏项目 | 定义预设、默认值、可选档位、允许生效的时机、存档、地图规则和战斗结算。 |

核心保存当前装备和技能集的引用，物品所有权、背包与技能学习记录由产品管理。角色预设属于共享游戏内容。World Travel 构建不读取 Boss Battle 的产物，避免与现有 BB 读取 WT 构建输入的方向形成循环。

## MSC1 接口与生命周期

通过根包或 `lrss-msc/simulation` 的现有入口使用。产品适配器把同一 Handler 的 `avatar`、`prepareAvatarConfiguration` 和关闭操作提供给 `createHost`。旧适配器可继续运行，未声明配置能力时读取返回 `undefined`，准备请求报 `UNSUPPORTED_CAPABILITY`。已接入的宿主直接返回只读快照。

```js
const change = await host.prepareAvatarConfiguration({
  equipment: {id: 'spear-set', revision: 'r1'},
  skills: {id: 'spear-skills', revision: 'r2'},
  attributes: {speed: 120, jump: 110},
});
// 此时 host.avatar.configuration 仍为上一次提交的配置
change.publish();
const speedOnly = await host.prepareAvatarConfiguration({attributes: {speed: 130}});
speedOnly.cancel();
```

- `new Handler({avatarId, configuration?})` 可传入初始配置。默认装备与技能集均为 `null`，speed 和 jump 均为 100。两个引用各自代表整套定义，必须同时给出非空字符串 id 和 revision，显式传入 null 清除引用。单件装备编辑留给后续扩展。
- 修改按字段合并，attributes 内也按字段合并。百分比使用有限正数，模拟层不硬编码菜单档位。拒绝未知字段、非法引用和非法数值。MSC1 只校验数据合同，引用能否实际装配由 MSC3、MSC4 处理。
- `prepareAvatarConfiguration(patch, {signal}?)` 生成候选，`result` 为冻结的新快照。可调用 `assertCurrent()` 检查，`publish()` 一次替换整个配置并返回该快照。取消候选或中止信号不会改动玩家。已提交的快照始终只读。
- 候选绑定准备时的玩家配置和地图归属版本。其他配置先提交、地图交接完成、关闭宿主或取消后，旧候选不能再提交。换图不重置已提交配置。物理 tick 和变身不主动重写配置。后续涉及身体替换时还要核验 Actor 修订和资源准备状态。
- MSC1 不改变任何游戏的实际移动、外观、技能、存档或按键行为。配置只在宿主显式接入后可用。公开接口和适配器约定见 [LRSS v1](../../lrss/PUBLIC-CONTRACT.md)。

## 产品接入与生效

World Travel 默认拳手，Boss Battle 默认龙骑士。两者使用相同的角色预设、移速 100/110/120/130/140 和跳跃 100/105/110/115/120/123，数值均为百分比。World Travel 只展示三项，独立存储于 `adventure-island:world-travel:settings:v1`。扎昆和蝙蝠魔参数保留在 BB。

1. 按 Start 或 Enter 时，地图暂停并把当前配置快照交给 Base。两款游戏默认选中左侧「角色配置」，按 South（Z）确认。WT 右上角按钮直达角色页，BB 右上角按钮打开左右菜单。退出面板直接恢复原地图。详见[调用栈与会话](game-flow.md)。
2. 关闭面板保存选择。当前在自由市场 `910000000` 时立即准备，否则在下次到达自由市场时准备。保存值属于游戏，当前生效值由 Avatar 提供。不要把离开旧地图前准备的候选带到新地图提交。
3. 只改属性时从原始地图物理参数计算 walkSpeed 和 jumpSpeed，分别乘以 speed / 100 和 jump / 100。换图从新地图基值重算。临时减速、技能位移和特殊地形仍走原逻辑。PWA、逻辑宿主及查询使用同一计算。
4. 切换角色时先准备外观、基础动作、碰撞、技能和攻击计划，再统一发布。准备失败保留原配置和角色，允许重试。成功时清理旧施法、变身和连发，保留当前地图、位置、朝向、NPC 和怪物。跨图使用当前预设，避免目标地图的默认角色覆盖玩家。

## 分阶段推进和验收

| 阶段 | 开发范围 | 验收重点 |
| --- | --- | --- |
| MSC1 | 配置模型、Handler、公开宿主和类型 | 默认值、部分更新、成套提交、不可变、取消、竞争提交、换图、关闭、旧宿主兼容 |
| MSC2 | 公共移动属性计算 | 地图基值只缩放一次，变身不加成，默认物理保持一致 |
| MSC3 | 装备和外观切换 | 版本引用解析、资源准入、站走动作与碰撞一致 |
| MSC4 | 技能集切换 | 绑定明确版本的 PlayerSkillRegistry 定义，校验形态、动作与按键，处理旧施法 |
| MSC5 | 整套角色切换 | 身体、表现和战斗一起准备，防止旧候选发布，资源失败保留原角色 |
| MSC6 | BB 改用公共 API | 替换产品内重复逻辑，五项配置、跨图、Boss 战和存档回归 |
| MSC7 | 共享配置面板与角色内容 | 两个游戏独立装配，无反向构建依赖，预览与实际角色一致 |
| WT1 | WT 接入三项配置 | 接入 Start、暂停、市场生效、独立存档、PWA 子系统清单及构建验证 |
| WT2 | 龙骑士普通地图战斗 | 四个技能的多段命中、目标选择、眩晕、突进推怪与地图限制，拳手回归 |
| MSC8 | 同地图角色和技能渲染 | 解除变身、换装、技能特效不闪黑，保留首次加载、过门、错误与重试 |
| WT3 | 双游戏回归 | 城市往返、变身、存档隔离、离线预算、鼠标手柄与 Android 真机 |

每阶段都应覆盖未接入新能力的旧宿主。预期的产品规则变化需要单独验证差异，同时保留历史轨迹。

## WT3 双游戏回归

### 自动化与复测入口

[同源交付测试](../../tests/delivery/pages-coexistence.test.mjs)用鼠标分别修改两个正式面板。WT 选龙骑士、110% 移速和 110% 跳跃。BB 选拳手、140% 移速和 123% 跳跃，并调整蝙蝠魔数量。保存后交错执行重载、中断安装、清理、升级和失败重试，核对两个存档、实际生效配置、角色动作和起跳高度。本轮 Chromium 在相同市场地面测得 WT 93.15 像素、BB 116.50 像素。

先构建两个产品。运行以下命令复测存档隔离、同地图交接与各自的配置操作。

```powershell
node --test tests/delivery/pages-coexistence.test.mjs
node --test tests/integration/morph-handoff.browser.test.mjs
node --test --test-concurrency=1 projects/world-travel/test/settings.browser.test.mjs projects/boss-battle/test/settings.browser.test.mjs
```

[双游戏预览服务](../../tools/testing/serve-products.mjs)仅监听本机地址。运行 `node tools/testing/serve-products.mjs 43183` 后，在另一终端执行 `adb reverse tcp:43183 tcp:43183`。在 Android Chrome 依次访问 `http://127.0.0.1:43183/pwa/world-travel/` 和 `http://127.0.0.1:43183/pwa/boss-battle/`。两者使用相同来源和各自的 Service Worker 作用域。首次安装确认完成后，执行 `adb reverse --remove tcp:43183`，再打开两个地址，检查离线启动与之前选择的实际角色和属性。更换端口可使用新的浏览器存储空间。

### 真机验收

2026-12-21，GT78-VN，Android 12，Chrome 158.0.8127.92。使用 USB 调试和独立的本地 PWA 地址。WT 复用 WT2 内容重新打包，BB 复用完整构建的内容并更新脚本。核对了两个安装包中普通角色、世界物件和视口的脚本与当前构建逐字节一致。按安装器的 512 MiB 单产品上限分别校验。

| 产品 | 内容条数 | 可执行模块 | 保守安装大小（字节） | 真机首次 Start | 123% 跳高（像素） |
| --- | ---: | ---: | ---: | --- | ---: |
| World Travel | 11,980 | 3 | 329,529,417 | 打开面板 | 116.50 |
| Boss Battle | 2,266 | 3 | 76,237,521 | 打开面板 | 116.15 |

按键由 Android `uinput` 临时注册的标准手柄输入，经 Chrome Gamepad API 和游戏内原有事件分发。触屏操作使用 Android 点击事件。测试未覆盖实体按键的机械触发、正式域名或 TWA 壳。

- WT 在自由市场切换龙骑士，验证无双枪、枪连击和龙咆哮。在天空之城保存拳手和 130% 移速，再开面板时当前角色仍为龙骑士，回到市场后才切换。拳手依次往返天空之城、雪域集市、水下世界、玩具城和地球防御本部，回城位置与入口相符。
- BB 在市场切换拳手、扎昆 1/250 和蝙蝠魔 1 只。面板显示八臂合计 872,400，三阶段分别为 264,000、352,000、440,000。在飞船甲板保存龙骑士、120% 移速和 120% 跳跃，重开面板确认当前仍是拳手，回市场后切换。
- 两边分别保持超人变形 63 秒再手动解除，并短时进入和解除超级变身。通过浏览器逐帧读取地图可见性、就绪状态、场景根节点和待加载资源，检查恢复普通角色后是否残留旧帧。WT 采样 3,908 和 215 帧，BB 采样 3,624 和 209 帧。四组均未检测到全屏遮罩、场景重建、重新进入加载、资源等待或旧帧残留。

- BB 两个职业分别从市场往返飞船甲板、扎昆祭坛、时间塔和鱼王洞穴，共 8 次。返回后核对入口位置和职业。此次真机验证覆盖通行和配置切换，完整 Boss 战沿用 Chromium 验证。
- 两边在 640 × 325 的横屏视口用手柄选择末项，检查选中行滚入视野。用触屏切换预览，旋转到 427 × 539 竖屏，再回到横屏，确认选择保留并可触屏关闭。BB 有一次点击时面板未打开，之前的截图显示 Chrome 的“打开菜单即可返回”气泡覆盖了设置按钮位置。气泡消失后点击成功，离线重开首次点击和连续五轮开关均成功。第一次点击没有事件记录，无法确认是否被气泡拦截。
- 移除 USB 资源端口转发后分别重新打开两个地址，均报告 `loomrealmOffline=local`。WT 恢复拳手、130% 移速和 123% 跳跃，可跳跃、变身和使用碎石乱击。BB 恢复龙骑士、120% 移速和跳跃、扎昆 1/250 及蝙蝠魔 1 只，可跳跃和使用枪连击。两个页面都检查了两份存档的全部字段。

## MSC8 同地图角色与技能渲染

### 问题与边界

修复前，在自由市场中解除拳手变身时，新建的普通角色尚未完成首帧绘制，视口会把整张地图退回 Loading。BB 变身超过渲染缓存的 60 秒空闲期限，曾测得解除时等待 11 项资源，遮罩持续 71.7 毫秒。WT 已保留图集，但新角色的首帧仍会触发场景等待。BB 的市场换装还会主动开启过门遮罩。

首次进入、真正跨图、断开后重连及失败重试都要等场景完整就绪。同一场景首次就绪后，角色、技能特效与对应清单的局部准备继续执行资源校验、内存预算、超时和错误处理。等待局部首帧期间保留地图、输入与模拟。角色交接沿用同一场景内上一帧的画面，首帧成功后释放。过期异步结果不能覆盖新角色，也不能跨图复用旧帧。

### 推进计划

| 阶段 | 实现 | 验收 |
| --- | --- | --- |
| MSC8.1 | BB 在世界物件上保留普通角色图集，统一普通角色与变身的画面交接 | 变身超过缓存期限后解除无需重新读取普通角色页，旧帧不会残留 |
| MSC8.2 | 共享视口区分同地图局部等待与全场景等待 | 首帧延迟时地图可见、场景仍可操作，真实错误仍能重试 |
| MSC8.3 | BB 在自由市场沿用原场景提交换装，更新角色与特效，保留 WT 的市场生效规则 | 双向换装、变身中换装、取消与失败回退，过门照常遮罩 |
| MSC8.4 | 对两个安装包执行 Chromium 回归并补自动化用例 | 覆盖两种变身、超过 60 秒的等待、首帧延迟、跨图与加载失败，不以短时闪黑恰好没有绘制出来作为通过依据 |

### 实现与回归

- [BB 角色准备](../../projects/boss-battle/systems/boss-map/skill/player.mjs)将普通角色图集挂在玩家的世界物件上。变身只替换子节点。恢复普通角色时按场景编号和身体节点键取回图集，独立逻辑宿主仍使用完整动作数据。
- [共享视口](../../src/presentation/components/ms-viewport/src/scene-preparation.mjs)在当前地图已就绪后，逐项检查仍在等待的渲染组件和资源。普通角色、变身、技能特效、技能资源清单和玩家图集可以在地图可见时完成。任何同时被地图引用的待加载资源仍会阻塞场景。资源超支、失败与超时继续进入原有错误和重试流程。
- [普通角色](../../src/presentation/components/ms-avatar/src/ms-avatar.mjs)与变身共用[世界物件](../../src/presentation/components/ms-field/src/elements.mjs)的画面交接机制。旧角色退出时复制最后画好的帧，当前角色首次成功绘制后清除副本。断开连接、切换地图或移除身体时清理副本。交接超过 2 秒沿用局部失败提示，当前角色后续成功绘制可恢复。
- [BB 市场换装](../../projects/boss-battle/systems/boss-map/subsystem.mjs)保留场景根节点、玩家宿主、地图和 NPC，按换装序号分配新的身体与技能特效节点键。准备完成后在同一批更新中提交新角色和变身资源清单。过门仍使用原有地图切换流程。

两个游戏的 PWA 构建完成后，运行[双游戏回归](../../tests/integration/morph-handoff.browser.test.mjs)。测试在自由市场连续执行两轮变身，每轮按 V 进入超人变形，再按 V 进入超级变身，第三次按 V 恢复普通角色。随后检查双向换装。CI 执行短测。PowerShell 本地长测在第一轮保持超人变形 63 秒。

```powershell
node --test tests/integration/morph-handoff.browser.test.mjs
$env:MSC8_LONG = '1'
try { node --test tests/integration/morph-handoff.browser.test.mjs }
finally { Remove-Item Env:MSC8_LONG }
```

测试将新普通角色的第一次绘制延后 100 毫秒，逐帧检查地图可见性、场景根节点和解除变身期间的待加载数量，同时核对场景准备次数、旧帧交接和最终清理。

### 本地验收

2026-12-21 在 Chromium 中验证。BB 先构建完整产品，再复用内容更新脚本。WT 沿用 WT2 安装包的地图和角色资源，用最新组件重新生成独立测试安装包。两边均执行 63 秒长测。

| 游戏 | 延迟首帧时保留旧帧 | 遮罩帧 | 解除变身期间最大待加载数 | 场景根节点替换 | 最后残留旧帧 |
| --- | --- | --- | --- | --- | --- |
| Boss Battle | 5 / 5 | 0 | 0 | 0 | 无 |
| World Travel | 4 / 4 | 0 | 0 | 0 | 无 |

BB 默认龙骑士，先换成拳手，因而比 WT 多一次交接。BB 另通过变身进入扎昆祭坛并命中手臂、战斗配置回城生效、旋转屏幕及离线重载。WT 通过五条城市路线往返、手柄战斗和故意让资源请求失败后的重试。并行运行浏览器时曾遇到首次安装超时，错开后通过。Android 真机结果见 [WT3](#wt3-双游戏回归)。

## WT2 龙骑士普通地图战斗

在正式 PWA 的角色配置行切换拳手和龙骑士。默认职业仍为拳手。左右切换时同步预览装备、待机动作及技能图标，龙骑士显示 4 个技能，拳手显示三种形态的 8 个技能。存档键、移速和跳跃档位沿用 WT1。

### 换装和过门

- [配置宿主](../../projects/world-travel/systems/game-settings/host.mjs)只在自由市场提交装备、技能集引用和移动属性。只改属性时保留施法、变身和剩余冷却。切换职业时替换角色动作、碰撞表现和技能绑定，清除旧施法、变身、连发、位移和眩晕，保留地图、位置及朝向。新资源就绪后恢复操作。
- [地图交接](../../projects/world-travel/systems/adventure-map/portal/host/portal-handoff.mjs)为目标地图建立当前职业的角色目录和场景标识，保留同职业的技能冷却。城内保存其他职业后，过门途中仍使用原角色。成功返回自由市场后才应用待生效配置。
- [构建脚本](../../projects/world-travel/scripts/test-hub/settings-content.mjs)从共享预设生成 `struct.AdventureLoadouts/dragon-knight`、图集、技能轨道、图标和音效。运行时在同一个战斗目录中注册两套攻击，按当前职业绑定输入和预加载施法资源。资源审计对每项指标取两套预加载清单中的较大值，切换职业时更新当前场景的资源清单。历史安装包继续使用原有入口。

### 普通地图技能

龙骑士使用 30 级资料。下表列出内容中的释放时刻，模拟步长 20 毫秒，实际结算落在首个到达释放时刻的模拟步。目标按起手时攻击范围和距离选定，同距离按地图放置顺序排序。释放前已死亡的目标不补选。

| 手柄与键盘 | 技能 | 释放时间 | 效果 |
| --- | --- | --- | --- |
| LB / Q | 无双枪 | 477 毫秒 | 前方最多 6 个目标，可在空中使用 |
| RB / E | 枪连击 | 636 毫秒 | 前方最多 3 个目标，每个目标独立判定 3 段，可在空中使用 |
| North / V | 龙咆哮 | 1062 毫秒 | 双侧最多 15 个目标。限地面，施法者自起手眩晕 2 秒，期间不能移动、攻击或主动传送 |
| East / X | 突进 | 0 毫秒 | 前方最多 15 个目标。限地面，地图 `fieldLimit & 2` 时禁用 |

[普通地图结算](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs)沿用 World Travel 的伤害抽取和三次有效施法击败机制。同一次施法对同一目标有任一段正伤害就累计一次。最多同时保留 15 条伤害数字。未加入 Boss Battle 的首领血量、资源消耗或战斗配置。

突进至少命中一个目标并造成正伤害时才开始位移，成功后的再次施放间隔为 1770 毫秒。空放或全部未命中只播放动作和特效。角色沿用[共享地面位移](../../src/simulation/skills/rush-motion.mjs)，平地可前进 179 像素，遇墙、断崖或失去地面支撑时停止。普通怪物按自身地面路线或飞行边界限位，固定怪物和带有首领标记的怪物不被推动。

### 验证范围

[地图战斗检查](../../projects/world-travel/scripts/test-hub/verify-form-skills.mjs)从安装包解码地图 `200010000`，通过逻辑宿主执行四个技能，检查命中、结算、重复输入、眩晕和突进距离。[目标与免疫测试](../../projects/world-travel/systems/adventure-map/test/dragon-knight.test.mjs)覆盖方向、目标上限、未命中和推怪限制。[预设测试](../../projects/world-travel/test/avatar-presets.test.mjs)校验资源、按键、空中与攀爬限制、地图禁用和眩晕结束时刻。[浏览器检查](../../projects/world-travel/test/settings.browser.test.mjs)覆盖两套职业、变身换装、天空之城往返及离线恢复。Android 真机结果见 [WT3](#wt3-双游戏回归)。

2026-12-21 本地验证通过。两次源构建组包输出逐字节一致，包含 3 个子系统及 11,980 条内容记录，保守安装大小 329,526,408 字节。资源审计覆盖 271 张地图与 36,856 种地图组合。Chromium 验证四个龙骑士动作和对应特效、两职业切换及离线重启，并与旧版对照五条城市路线和拳手技能。运行时测试 595 项、迁移检查 122 项、角色预设测试 4 项均通过。

## WT1 World Travel 三项配置

正式 PWA 进入自由市场后，按 Start 或 Enter 后选择「角色配置」，也可点击右上角按钮直接打开配置。角色行展示拳手实际装备、待机动作和三种形态的 8 个技能。WT1 初版仅允许拳手，WT2 已开放两种职业。[产品配置](../../projects/world-travel/systems/game-settings/settings.mjs)同时约束界面、存档恢复和子系统提交。无效职业回退为拳手，合法的移速和跳跃档位逐项恢复。

### 运行时与存档

- [地图宿主](../../projects/world-travel/systems/adventure-map/subsystem.mjs)复用现有 Common Controls 的 Start 按下事件。仅在场景可操作时暂停并返回，由 [Base](../../projects/world-travel/systems/base/subsystem.mjs) 调用 `game-settings`。拒绝重复按下、嵌套打开和传送途中的请求。鼠标入口只接收本地图启动按钮的自定义事件。
- [配置宿主](../../projects/world-travel/systems/game-settings/host.mjs)在启动时读取 `adventure-island:world-travel:settings:v1`。等待超时或读取失败时使用默认值，后到的回复不能覆盖运行中的角色。对话框打开期间停掉地图模拟，清除方向、跳跃边沿、连发和累计时间，关闭时重新设置时钟。取消或退出游戏时丢弃未完成的编辑。
- 保存后以本次编辑结果更新待生效值。在自由市场内立即调用 `Handler.prepareAvatarConfiguration` 提交移动属性。在其他地图继续沿用当前值，成功提交返回市场的传送后才应用最后一次保存的选择。传送失败不会提前应用。所有档位从地图原始参数计算，变身、跨图和重新打开面板都不叠加倍率。

### PWA 与验证

[正式包构建](../../projects/world-travel/scripts/test-hub/settings-content.mjs)在已装配拳手及技能的地图包中添加 `game-settings` 子系统、启动参数 `settings: true`、浏览器组件及 `struct.AdventureLoadouts/preview`。从市场实际角色裁出待机动作，复用原有图集，从 CMS079 提取技能名称和图标。历史包保留原始入口及两个子系统，旧宿主不会尝试读取配置或等待启动按钮。两套职业的独立开发预览使用 `preview-all`，不会写入正式安装包。

[宿主测试](../../tests/regression/avatar-settings.test.mjs)覆盖存档、权限范围、取消、延迟返回和生效时机。[浏览器测试](../../projects/world-travel/test/settings.browser.test.mjs)实际安装 PWA，使用标准手柄模拟输入、键盘和鼠标检查首次 Start、跳跃高度、空中暂停、天空之城往返、两游戏存档隔离及离线重启。根目录执行以下命令，源构建需要已校验的 CMS079 文件和 `WZ_PYTHON_CHECKOUT`。

```sh
npm run pwa:staging --workspace adventure-island
npm run test:settings:browser --workspace adventure-island
npm run test:avatar-presets --workspace adventure-island
```

2026-12-21 本地验证通过。完整源构建连续两次输出相同的安装包，包含 3 个子系统、11,909 条内容记录，保守安装大小为 328,358,498 字节。检查了 271 张地图和 36,856 个地图组合。Chromium 通过五条城市路线往返、普通攻击、两种变身、资源加载失败重试和配置面板回归。面板测试在空中暂停 850 毫秒，确认角色停在原位，关闭后继续落地。Android 真机结果见 [WT3](#wt3-双游戏回归)。

## MSC7 共享配置面板与角色内容

### 面板装配

[公共配置定义](../../projects/shared/game-settings/avatar-settings.mjs)将职业、移动速度和跳跃力放入 `avatarFields`。完整的 `fields` 还包含产品追加的选项。旧存档逐项恢复合法值。

[共享表单](../../projects/shared/game-settings/form-page.mjs)只接受本页全部字段。它把本页值合并到暂停时已保存的配置，再校验完整结果。角色页首行名为「职业」，字段键仍为 `loadout`。BB 的独立 BOSS 页不请求角色预览。详见[配置拆分记录](settings-split.md)。

| 产品 | 默认职业 | 面板 | 事件通道 | 预览记录 |
| --- | --- | --- | --- | --- |
| [Boss Battle](../../projects/boss-battle/systems/game-settings/settings.mjs) | 龙骑士 | `bb-settings`，另加扎昆血量、蝙蝠魔数量 | `boss.settings` | `struct.BossBattleLoadouts/preview` |
| [World Travel](../../projects/world-travel/systems/game-settings/settings.mjs) | 拳手 | `wt-settings`，仅三项 | `travel.settings` | `struct.AdventureLoadouts/preview` |

两款游戏均由 Base 调用 `game-settings` 的 `avatar-setting` 页。只有该页读取职业预览。BB 另有 `boss-setting` 页，两个表单都向 Base 返回完整配置。取消基础菜单或关闭 WT 地图导航时不写入配置。两个产品分别注册[弹窗和启动按钮](../../src/presentation/settings/game-settings.browser.mjs)，使用各自的存档键。[子系统](../../src/presentation/settings/subsystem.mjs)通过 Common Controls 接收按下事件，过滤重复输入，再向面板发送 `navigate`。鼠标操作和手柄导航共用选项切换、折叠和滚动逻辑。面板失焦或关闭时释放[待机预览和图标](../../src/presentation/settings/loadout-preview.mjs)。地图的暂停、恢复和角色提交由各产品管理。

### 独立构建

[共享构建器](../../projects/shared/avatar-presets/loadouts.mjs)读取[龙骑士资料](../../projects/shared/avatar-presets/dragon-knight/)、CMS079 原始资源和 World Travel 已校验的拳手资料。BB 沿用已审核的 WT 源构建输入。WT 可直接使用自己的源构建结果，无需 BB 的源码、安装包或构建报告。运行时只读取本产品内容。

- 原有装备保留图集键，导入的装备使用 `brawler/` 或 `dragon-knight/` 前缀。预览从实际角色的站立动作、默认表情及其图集裁出，携带相同的装备和技能集版本。构建时核对每种形态的按键、技能等级和图标。
- BB 继续在五张地图中提供龙骑士，单独打包拳手。WT 的[独立构建脚本](../../projects/world-travel/scripts/build-avatar-presets.mjs)以拳手为默认职业，龙骑士技能使用 30 级。它只写入 `projects/world-travel/.work/avatar-presets/entries.json`，记录源包摘要、独立预览和所需的增量内容。已安装的龙骑士预设按字节比对，避免重复写入。遇到缺失资源或同名异版资源时终止构建。
- WT1 已将三项配置接入地图、Start、暂停、存档和 PWA 清单。WT2 已将龙骑士接入正式包，并在 Chromium 中验证。

已有 WT 源构建报告、解析器和 CMS079 资源时，可从仓库根目录分别运行以下命令，两个产品的构建顺序不限。

```sh
npm run test:avatar-presets --workspace adventure-island
npm run build --workspace boss-battle
npm test --workspace boss-battle
npm run test:browser --workspace boss-battle
```

[配置合同测试](../../tests/regression/avatar-settings.test.mjs)覆盖默认值、存档隔离、市场激活、输入路由和监听器释放。[WT 集成测试](../../projects/world-travel/test/avatar-presets.test.mjs)检查资源冲突、预览版本、实际绘制的 8 个拳手和 4 个龙骑士图标、导航以及保存结果。BB 的[安装包测试](../../projects/boss-battle/test/initialization.test.mjs)同时比对市场角色、拳手记录与预览。

2026-12-21 本地构建结果。WT 两次独立构建的增量文件摘要相同，共 81 条记录，2,060,790 字节。BB 保守安装大小估算为 76,230,858 字节，比 MSC6 增加 5,960 字节，非音频数据为 65,711,069 字节。对比两个产品的预览记录，去掉导入装备图集键的前缀后，龙骑士的 13 张待机图集、拳手的 11 张待机图集、角色动作、12 个技能图标和按键均一致。

本地回归通过。迁移与架构 121 项、WT 运行时 592 项、预设 3 项、游戏入口 15 项、BB 单元测试 92 项、浏览器 8 项、技能专项 4 项、交付相关测试 15 项。类型检查、浏览器组件一致性检查和三组宿主轨迹对照通过。本阶段未进行 Android 真机验证。

## MSC6 Boss Battle 正式接入

[地图子系统](../../projects/boss-battle/systems/boss-map/subsystem.mjs)在本局开始时创建一个[玩家适配器](../../projects/boss-battle/systems/boss-map/skill/player.mjs)。启动恢复、原地换装、穿过传送门都沿用同一 Handler。地图宿主只在自己处于活动状态时推进模拟，本局退出时统一关闭玩家。

| 操作 | 读取与提交规则 |
| --- | --- |
| 启动 | 读取独立存档，按已保存的五项设置准备首个市场场景。已保存的拳手不可用时回退到默认龙骑士并提示重试，保留存档。 |
| 市场内切换角色 | 一次准备装备、技能、移速和跳跃，保留位置、朝向和速度。发布时重置施法、变身、连发和冷却。 |
| 市场内只改数值 | 移速和跳跃按属性提交，保留施法、动作进度和当前场景。只改 Boss 参数时无需修改玩家。 |
| 离开市场 | 从已提交的 Avatar 获取角色与属性，按当前生效的扎昆血量、蝙蝠魔数量准备目标战斗。相同技能版本保留变身期限和技能冷却。 |
| 战斗中保存 | 当前战斗保持原配置。返回市场前可以反复编辑，成功发布市场场景后才应用最后一次保存值。 |

构建时以角色模板和移动动作表的摘要标识装备版本，技能集使用独立摘要。每张地图都带有默认龙骑士记录，拳手由独立内容记录提供。[地图准备](../../projects/boss-battle/systems/boss-map/travel.mjs)先选对记录，复用版本不变的装备与战斗绑定，按地图场景编号和市场换装序号分配新的身体、动作和效果节点键。扎昆延迟加载的攻击素材继续按原时机读取。地图进程只从已审核的目录打包该安装包引用的 NPC 计划及模板，保留完整场景校验。

BB 将可跨图复用的装备和形态模板保存在 `handler.loadout.presentation` 中。每次进入地图都以此为输入调用 `prepareAvatarPresentation`，将得到的场景索引交给目标地图宿主。更换整幕时沿用 `domain.replace`，一起更换场景、变身资源、声音和 HUD。

[首次发布](../../projects/boss-battle/systems/boss-map/runtime.mjs)将渲染操作放入配置候选的同步发布回调。渲染被拒绝时，原角色仍属于原地图。准备期间玩家继续移动、施法或有其他配置提交时，旧候选失效。成功后才交接地图归属，再关闭原宿主。角色的当前生效值由 Avatar 提供，遭遇参数和存档继续由游戏管理。存档键和五个字段保持不变。

[安装包集成测试](../../projects/boss-battle/test/avatar-loadout.mjs)直接调用产品入口，验证双向换装、真实攻击、特效加载失败、渲染拒绝、连续换图、市场返回重试和旧宿主失效。

2026-12-21 本地验证通过。迁移与架构 119 项、World Travel 运行时 592 项、BB 单元测试 92 项、浏览器 8 项、技能内容与渲染专项 4 项共 815 项通过。TypeScript 严格检查和三组宿主轨迹对照通过。BB 保守安装大小估算为 76,224,898 字节，比 MSC5 增加 248,036 字节。非音频数据为 65,705,109 字节，低于 64 MiB 提醒线。未进行 Android 真机验证。

## MSC5 整套角色切换

### 一次准备和发布

[Handler](../../src/simulation/orchestration/handler.mjs) 继续使用 `prepareAvatarConfiguration`。提供装备、技能两个加载器和 `prepareLoadout` 后，角色的装备、技能、身体、表现计划、战斗计划和同次修改的移动属性共用一次提交。原有的地图、怪物、NPC、战斗驱动、玩家位置与速度向量沿用当前状态。

1. [配置协调逻辑](../../src/simulation/avatar/avatar-bindings.mjs)在读取内容前记录 Actor、移动状态、地图归属和战斗驱动。产品可以用 `loadoutRevision()` 提供额外的版本号或稳定对象引用，在场景或战斗状态原地更新时令旧候选失效。
2. 先装配新装备，再用目标身体校验技能。只改装备也会重新检查已保留的技能。若技能引用变化且已有 Actor，先通过 MSC4 的 `resetSkillState` 准备清理后的身体快照。只改移动属性或再次指定原有引用会复用已提交计划，保留施法。
3. 适配器的 `prepareLoadout` 接收合并后的 configuration、已解析的 equipment 和 skills、只读 body、当前 movement、signal 和 assertCurrent。返回新的逻辑 body 以及顶层已冻结的 presentation 和 combat 对象。首次装配时 body 可为空。适配器处理清除引用时的默认身体和技能，也可以拒绝产品不支持的组合。
4. [场景准备函数](../../src/presentation/appearance/avatar-loadout.mjs)用于换回普通身体的完整预设切换。传入原场景根节点、产品排好层级的新子节点列表、玩家键、新身体键、场景序号、装备与移动状态。函数保留玩家世界节点，按当前移动姿态和朝向投影新身体，验证场景树、效果及额外的变身资源，并在独立场景索引中生成更新。返回的 projection、edits 和 nodes 可直接用于后续渲染。仅换外观且保留施法时由适配器选择对应动作和帧。
5. 适配器在发布前读取 `handler.loadoutFor(change)`。渲染器同步接受更新后，Handler 安装新身体、绑定和计划。玩家的战斗逻辑读取 `handler.loadout.combat`。下面的示例假设适配器把场景准备函数的返回值直接作为 presentation，每次切换只发送一次增量，属性修改无需重放旧增量。公开 Avatar 只暴露配置引用与身体快照。

```js
// 在产品适配器内执行。目标装备、技能均已指定版本。
const change = await handler.prepareAvatarConfiguration({
  equipment, skills, attributes: {speed: 130, jump: 115},
}, {signal});
const next = handler.loadoutFor(change);
if (next === handler.loadout) change.commit();
else change.publish(() => publishSceneChanges(domain, next.presentation));
```

准备失败、取消、其他配置先提交、换图、状态过期或渲染器拒绝发布时，候选不会覆盖当前角色。回调只能同步发布，不能在其中推进模拟或替换源场景。适配器负责外部渲染操作的原子性，Handler 无法撤销回调已经产生的外部副作用。资源检查核对内容版本，图像解码仍由渲染器负责。

### 接入范围

[公共合同测试](../../tests/regression/avatar-loadout.test.mjs)覆盖单次发布、跨版本兼容、清除、取消、竞争提交、换图、延迟返回和无效计划。[BB 安装包测试](../../projects/boss-battle/test/avatar-loadout.mjs)在自由市场使用同一 Handler 执行龙骑士、拳手、龙骑士三次装配，验证场景索引、碰撞、攻击释放、施法清理及缺失特效时的回退。MSC6 将这条测试路径迁移到了正式市场入口。World Travel 的配置入口留到 WT1。

2026-12-21 本地验证通过。迁移与架构 119 项、World Travel 运行时 592 项、BB 单元测试 90 项、浏览器 8 项、技能内容与渲染专项 4 项全部通过。TypeScript 严格检查和三组宿主轨迹对照通过。BB 保守安装大小估算为 75,976,862 字节，比 MSC4 增加 2,338 字节。浏览器回归覆盖现有市场流程，公共切换路径由安装包集成测试覆盖。未进行 Android 真机验证。

## MSC4 技能集切换

### 技能定义与控制

[PlayerSkillRegistry](../../src/simulation/skills/skill-registry.mjs) 登记玩家攻击定义。[bindSet](../../src/simulation/skills/player-skill-set.mjs) 根据技能集清单逐项解析指定的 id 和 revision，固定攻击动作、等级与时间节点。即使随后登记了同名新版本，已绑定的攻击仍使用原定义。技能集自身也有独立的 id 和 revision，修改按键、形态或攻击引用时需要更新技能集版本。

各形态必须给出完整的技能键表。普通形态为 `normal`，其他形态以唯一的 `morphId` 和 `enterSkill` 标识。普通形态按下变身键进入对应形态，变身后同一个键解除，显式的 `null` 表示该形态禁用此键。攻击必须归属于当前形态，且能在该身体找到相应动作。每个攻击和变身入口只能绑定一次。

适配器使用 `set.command(form, button)` 取得 `attack`、`enter`、`cancel` 或 `blocked`。非技能键返回 `null`，继续交给原控制逻辑。连发只接受当前形态的攻击。变身期限、冷却、地图限制、受击状态、目标选择和伤害仍由游戏处理。

### 适配器接入

以下示例假设适配器已经登记攻击定义，能够按引用读取已校验的清单，并根据实际身体提供动作。示例中的 Actor 字段由游戏定义。

```js
const handler = new Handler({
  avatarId: 'player',
  async loadSkills(reference, {signal, assertCurrent, equipment}) {
    const manifest = await readSkillSet(reference, {signal});
    assertCurrent();
    return registry.bindSet(manifest, {buttons, actionsByForm: getBodyActions(equipment)});
  },
  resetSkillState(body, {next}) {
    return {...body, form: 'normal', remainingMs: 0, activeCast: null,
      effects: [], reuse: {}, repeatButton: null, action: idleAction(next)};
  },
});
const change = await handler.prepareAvatarConfiguration({skills: {id: 'martial', revision: 'r2'}});
const command = handler.skillsFor(change).command('normal', 'leftBumper');
change.commit();
```

- 首次装配、换版本和清除技能集都通过候选进行。准备期间 `handler.skills` 和公开的 `avatar.configuration.skills` 仍指向已提交版本。相同引用或只改属性时复用技能集，保留当前施法。
- 已安装 Actor 时，适配器必须通过同步、无副作用的 `resetSkillState` 从只读快照准备新状态。发布成功后才安装该状态。加载失败、候选取消、换图、发布失败或身体已变动时，候选不能覆盖当前状态。清除时 `next` 为 `null`。适配器另行管理的输入、渲染和战斗对象由适配器负责同步。
- [Boss Battle](../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs) 为龙骑士和拳手构建带摘要的技能集，按当前身体解析按键和连发。切换预设时仍通过原有市场流程创建新地图宿主。只有同一技能集、同一版本换图才沿用变身期限和冷却，换图后需要重新按下技能键才能连发。
- [World Travel](../../projects/world-travel/systems/adventure-map/avatar/form-skills.mjs) 使用拳手计划的来源摘要，装配时校验普通、变身和超级变身的动作与按键。公开逻辑宿主仍只接受移动属性，PWA 配置入口见 WT1。

### MSC4 验证

[技能集合同测试](../../tests/regression/avatar-skills.test.mjs)覆盖版本锁定、按键和动作校验、取消、并发提交、清除以及发布期间身体变化。[BB 安装包测试](../../projects/boss-battle/test/initialization.test.mjs)使用两套实际技能验证动作缺失时保留旧施法、连发中双向切换、跨图保留和跨版本重置。[WT 形态测试](../../projects/world-travel/systems/adventure-map/test/form-skills.test.mjs)验证打包版本、等级、动作与各形态的按键。

2026-12-21 本地验证通过。迁移与架构 114 项、World Travel 运行时 592 项、BB 单元测试 89 项、浏览器 8 项、技能内容与渲染专项 4 项全部通过。TypeScript 严格检查和三组宿主轨迹对照通过。BB 保守安装大小估算为 75,974,524 字节，比 MSC3 增加 8,136 字节。未进行 Android 真机验证。

## MSC3 装备和角色外观

### 从装备引用准备角色

游戏适配器提供两个读取函数。[公共装备加载器](../../src/presentation/appearance/avatar-equipment.mjs)通过 `resolve(reference, {signal})` 取得 `{id, revision, avatar, locomotionActions}`，逐项比对装备标识和修订版。产品负责确认记录的来源。这里的 avatar 是全量 ms-avatar 模板，需在转成地图目录引用之前读取。通过 `readResource(resource, {signal})` 读取图集的实际版本。资源缺失、版本不符或中途取消时保留原配置。图像解码和画面就绪仍由渲染器负责。

下面的示例在可信适配器中使用。游戏负责提供资源读取、当前场景和新节点键。公开 Host 只返回装备引用，预备中的角色资源由 Handler 持有。

```js
import {Handler} from 'lrss-msc/simulation';
import {createAvatarEquipmentLoader, projectAvatarBody} from './src/presentation/appearance/avatar-equipment.mjs';

const handler = new Handler({
  avatarId: 'player',
  loadEquipment: createAvatarEquipmentLoader({resolve, readResource}),
});
const change = await handler.prepareAvatarConfiguration({
  equipment: {id: 'spear-set', revision: 'r1'},
}, {signal});
const {body} = handler.equipmentFor(change);
const node = projectAvatarBody(body, nextBodyKey, {facing: 'right'}, sceneEpoch);
change.publish(() => publishPlayerNode(node));
```

1. 绑定加载器后，首次装备也通过准备操作装配。传入 `equipment: null` 可以清除绑定，由产品投影默认身体。相同 id 和 revision 的修改沿用已提交装备，单独调整属性不重读图片。没有加载器的 Handler 继续采用 MSC1 的纯引用合同。
2. 每套装备校验动作名称、帧、图层、图集、表情、受击动作和移动映射。初始姿势从所选站立动作的第零帧开始。龙骑使用 stand2 / walk2，拳手使用 stand1 / walk1。空中、游泳、绳梯、坐下和趴下动作也要完整。
3. [普通身体碰撞数据](../../src/simulation/avatar/avatar-equipment.mjs)按动作和帧建立索引，沿用站立与趴下两套受击框。武器或帽子不扩大碰撞范围。伤害数字锚点由同一动作的实际绘制边界确定。变身继续使用各自的逐帧碰撞框。
4. 配置候选绑定玩家、地图归属、Actor 修订和身体内容。准备期间换图、身体被改写、另一个配置先提交、取消或关闭都会阻止旧候选提交。每次换装使用新的身体和动作节点键，保留玩家的世界节点、位置和朝向。同步发布回调抛错时保留旧装备及属性。外部已执行的副作用由适配器负责。

### 当前产品范围

[Boss Battle](../../projects/boss-battle/systems/boss-map/skill/loadout.mjs)已复用公共的身体装配、动作选择、资源检查和节点更新。装备接口本身不替换技能集，不取消施法，也不重置移动属性。整套预设流程见 [MSC6](#msc6-boss-battle-正式接入)。World Travel 暂时仅对外开放移动属性修改。

验证入口包括[装备合同测试](../../tests/regression/avatar-equipment.test.mjs)和 [BB 安装包双向换装测试](../../projects/boss-battle/test/initialization.test.mjs)。前者使用 World Travel 的角色和图集，后者执行龙骑士、拳手再切回龙骑士，并校验切换后整棵场景树、碰撞帧、技能、移动状态和属性。

2026-12-21 本地验证通过。迁移与架构 108 项（含 5 项装备合同测试）、World Travel 运行时 591 项、BB 单元测试 86 项、浏览器 8 项全部通过，类型检查和三组宿主轨迹对照通过。BB 保守安装大小估算为 75,966,388 字节，比 MSC2 增加 6,515 字节。未进行 Android 真机验证。

## MSC2 实现和验证

[公共计算](../../src/simulation/movement/player-movement-config.mjs)由 Handler 调用。模拟和查询都传入地图原始参数。仅在地图参数已冻结且属性快照相同时复用计算结果。角色属性不参与怪物运动。游泳、爬绳、离绳跳跃、击退和临时减速的处理顺序不变，原物理公式中使用行走速度或起跳速度的位置读取配置后的值。

```js
const change = await host.prepareAvatarConfiguration({attributes: {speed: 140, jump: 123}});
change.publish();
const {walkSpeed, jumpSpeed, activeMotionScale} = host.query().movementConfiguration;
```

- [World Travel 逻辑宿主](../../projects/world-travel/systems/adventure-map/hosts/logical-host.mjs)支持初始化和修改移动属性。已按旧配置准备的模拟步不能再发布。非空装备与技能集引用仍需后续阶段的内容绑定。PWA 初始默认 100% / 100%，WT1 已开放面板。两种拳手变身均保留原技能元数据，取消旧的额外跳跃加成。
- [Boss Battle 地图宿主](../../projects/boss-battle/systems/boss-map/runtime.mjs)通过原有设置入口提交移动属性。地图切换时，新宿主接收已生效的值。档位、市场生效规则和存档不变。
- [地图对照](../../tests/integration/migration.test.mjs)在 122 张地图上分别验证默认值和 140% / 123% 的逐帧表现。[公共宿主测试](../../projects/world-travel/systems/adventure-map/test/map-combat-runtime.test.mjs)覆盖变身、解除、配置部分更新、旧模拟步失效与实际起跳。
- 2026-12-12 的主流程和地图往返轨迹包含变身时的旧跳跃力查询。这两个场景没有发起跳跃。[轨迹检查](../../tools/verification/verify-host-traces.mjs)同时校验 MSC2 完整摘要和历史摘要。后者只在对照数据中恢复该字段，实际查询每一步都要等于原地图的默认速度与跳跃力。传送门轨迹的完整摘要不变。

复验 MSC2 时运行下方 MSC1 的模拟、类型和轨迹检查，再从仓库根目录构建并验证 Boss Battle。若已生成 World Travel 源构建测试包，将环境变量 `M86_HANDOFF_BUNDLE` 指向 `projects/world-travel/.work/source-build/out/fixtures/m86-package.json` 的绝对路径，可一并运行历史安装包的交接测试。

```sh
npm run build --prefix projects/boss-battle
npm test --prefix projects/boss-battle
npm run test:browser --prefix projects/boss-battle
```

2026-12-21 本地验收完成。迁移与架构 103 项、World Travel 运行时 591 项、Boss Battle 单元 85 项和浏览器 8 项全部通过，类型检查与三组轨迹对照通过。BB 无设置对象时的默认属性回退已补齐。WT 的 M8.7 NPC 放逐用例在并行验证期间曾超过 2 秒，原超时限制下单项和整套复跑均通过。本次未做 Android 真机验证。

## MSC1 实现和验证

配置合并与候选管理位于 [avatar-configuration.mjs](../../src/simulation/avatar/avatar-configuration.mjs)。[Handler](../../src/simulation/orchestration/handler.mjs) 按玩家持有配置，[Host](../../src/simulation/orchestration/host.mjs) 通过适配器公开能力。类型从 [Simulation 声明](../../src/simulation/index.d.ts) 导出，原有 v1 运行时导出名称不变。

从仓库根目录运行下列检查。第一条只运行[玩家配置用例](../../tests/regression/avatar-configuration.test.mjs)，这些用例也已纳入完整模拟测试。

```sh
node --test tests/regression/avatar-configuration.test.mjs
npm run test:entrypoints:types
npm run test:simulation
npm run test:host:traces
node --test tests/delivery/delivery-contracts.test.mjs projects/boss-battle/test/settings.test.mjs
```

2026-12-21 本地验证通过。迁移检查 100 项（含新增 8 项）和运行时检查 589 项通过。默认运行时命令跳过的 DR-07 用例已用本机既有的 `projects/world-travel/.work/source-build/out/fixtures/m86-package.json` 作为 `M86_HANDOFF_BUNDLE` 单独补跑通过。该用例覆盖历史安装包。公开类型检查、三条宿主轨迹对照和 14 项公开合同与 BB 配置检查均通过。
