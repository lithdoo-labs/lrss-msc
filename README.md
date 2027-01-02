# LRSS-MSC

World Travel 只构建和发布[完整地图清单](projects/world-travel/scripts/m11/scope.mjs)。本地预览、CI、[GitHub Pages](delivery/README.md) 和 Android TWA 共用同一份全量安装。新增地图随源清单进入构建和验收，无需切换版本或手动设置发布数量。

**LoomRealm Subsystem MapleStory Core** 提供游戏世界模拟、表现组件和内容处理能力。World Travel（原 Adventure Island）与 Boss Battle 分别在 `projects/world-travel/` 和 `projects/boss-battle/` 中装配这些能力。

[核心架构与目录迁移方案](docs/architecture/core-layout.md) 说明统一命名、模块边界、路径对照、迁移顺序及验证方法。[迁移进度](docs/architecture/migration-progress.md) 记录各批次的实现和验证。根包与 `lrss-msc/simulation` 共用 `src/simulation/`，Presentation 与 Content 子路径尚未发布。

[World Travel 音乐与音效改造计划](docs/architecture/world-travel-audio-plan.md) 说明与 Boss Battle 共享 MSC 音频组件的方式、离线安装预算、换图与战斗音效的提交时机及验收步骤。

[LoomRealm beta.10 接入与回退](docs/architecture/loomrealm-beta10.md) 说明 V3 离线安装、双产品预算、V2 用户迁移和发布顺序。旧用户首次从新版入口打开时需要联网。

按 **Start / Enter** 暂停后，World Travel 左侧为「角色配置」，右侧为「地图导航」。Boss Battle 左侧为「角色配置」，右侧为「BOSS 配置」。左右选择，South（Z）确认，East（X）取消，也可以直接点选。WT 右上角直达角色页，BB 右上角打开配置菜单。

[角色配置](projects/shared/game-settings/avatar-page.mjs)包含职业、移动速度和跳跃力。[BOSS 配置](projects/boss-battle/systems/game-settings/boss-page.mjs)可调整扎昆血量、蝙蝠魔数量、闹钟血量、鱼王血量和鱼王出场方式。闹钟与鱼王各有五档，回血随档位调整，默认均为最低档，鱼王默认双鱼。两页独立编辑，保留各自产品的原存档。详见[配置拆分与验收](docs/architecture/settings-split.md)和[地图暂停协议](docs/architecture/game-flow.md)。

World Travel 的[离线地图导航](docs/architecture/world-map.md)支持十字键选点、LB / RB 切图、长按 South（键盘 Z）600 毫秒传送。选中当前场景时保留窗口，子地图入口只切换标签。详见[传送设计](docs/architecture/world-map-travel.md)、[实施计划](docs/architecture/world-map-travel-plan.md)和[验收记录](docs/acceptance/evidence/world-map-travel-mt7.md)。

地图导航用金色光圈标出选中点，长按时在光圈外围从正上方顺时针填充进度。密集点自动使用紧凑光圈。详见[显示设计](docs/architecture/world-map-cursor.md)、[MC1–MC3 实施计划](docs/architecture/world-map-cursor-plan.md)和[桌面与 USB 验收记录](docs/acceptance/evidence/world-map-cursor-mc3.md)。

打开地图导航时，World Travel 自动选中当前场景对应的大地图和点位。原版箭头标出玩家位置，金色光圈可以独立移动。自由市场等没有对应点位的场景从冰峰雪域首点开始，不显示箭头。详见[定位规则](docs/architecture/world-map-location.md)、[ML1–ML3 实施计划](docs/architecture/world-map-location-plan.md)和[桌面与 USB 验收记录](docs/acceptance/evidence/world-map-location-ml3.md)。

## 当前结构

[玩家配置 API 与分阶段计划](docs/architecture/avatar-configuration.md)说明装备、技能集和移动属性的公共接口，以及 Boss Battle 与 World Travel 的接入顺序。

2026-12-12 已恢复原 PWA 默认入口，撤销自编 HP/伤害/复活的双图客户端。当前完整交付状态见 [DELIVERY-ACCEPTANCE.md](lrss-msc/DELIVERY-ACCEPTANCE.md)，公开合同见 [LRSS v1](lrss/PUBLIC-CONTRACT.md)。早期修复与验证见 [修复记录](lrss-msc/REPAIR-20261212.md)，原问题见 [核查记录](lrss-msc/AUDIT-20261212.md)。

- `src/simulation/`（保留 `lrss/index.mjs` 与 `lrss/index.d.ts`）提供公开 Host/类型、定义与双 Registry、Handler/Avatar/Actor、Map/Slot、持续执行、业务候选与交接协调，以及原运动内核。
- `src/presentation/` 包含七个组件、浏览器脚本、共享资源服务、渲染准备和地图投影。组件直接从 `src/presentation/components/` 加载，两个产品仍按各自的清单顺序打包浏览器脚本。
- `src/content/` 将[浏览器可用的地图数据与校验](src/content/index.mjs)和 [Node 文件读取与摘要计算](src/content/node.mjs)分开。地图解析和排序位于 `src/content/map/`，由[离线装配入口](src/presentation/projection/map-adapter/build.node.mjs)连接布局和投影。旧地图适配器保留转导出。
- [共享角色预设](projects/shared/avatar-presets/)供两个产品在构建时装配装备、技能和面板预览。运行时复用[配置面板](src/presentation/settings/)。两款游戏均可在自由市场的「角色配置」中选择[侠盗](docs/architecture/chief-bandit-plan.md)、[船长](docs/architecture/captain-plan.md)、[主教](docs/architecture/bishop-research.md)、[神射手](docs/architecture/archer-research.md)、[箭神](docs/architecture/crossbow-research.md)、[魂骑士](docs/architecture/dawn-warrior-research.md)、[圣骑士](docs/architecture/paladin-research.md)、[英雄](docs/architecture/hero-implementation.md)等 14 个职业。
- `projects/world-travel/` 保留游戏入口、内容和规则。[地图子系统](projects/world-travel/systems/adventure-map/)按宿主、传送、地图、角色、战斗、NPC、表现与离线处理分组。旧文件位置见 [M6 路径对照](docs/architecture/m6-world-travel.md)。
- `projects/boss-battle/`：[Boss Battle](projects/boss-battle/README.md) 从自由市场一层四扇门往返飞船甲板、扎昆祭台、时间塔本源和皮亚奴斯洞穴。
- `frameworks/loom-realm/` 是两款产品使用的固定版本子模块。首次检出请先执行 `git submodule update --init --recursive`。
- [工程目录与验证](docs/architecture/m7-engineering.md)列出工具、测试和 Android 壳的迁移路径。
- [设计决策](docs/decisions/)、[内容样例](examples/)和[验收证据](docs/acceptance/evidence/)分别维护。历史设计与证据原件仍在 `lrss-msc/`。
- `archive/rejected-lrss-pilot/`：被否决的试验，仅用于追溯，不参与运行或验收。

## 构建与运行

从仓库根目录执行。完整构建需要双产品工作流列出的 Git LFS WZ 文件、Python 依赖、zlib-ng 和固定版本的 wz-python 检出目录。`WZ_PYTHON_CHECKOUT` 指向该检出目录。具体版本、校验方法与环境变量见[双产品工作流](.github/workflows/pwa-ci.yml)。

```powershell
npm ci
npm ci --prefix frameworks/loom-realm
npm run build:framework
npm run build
npm run dev -- --port 4174
```

打开 `http://127.0.0.1:4174/` 后进入 `/pwa/v3/world-travel/`，从自由市场开始。刷新与启动反馈见 [启动修复记录](lrss-msc/PWA-STARTUP-20261212.md)。`/play`、`/lrss` 返回 410，防止误用旧试验。World Travel 从 WZ 重新生成并核验内容，Boss Battle 读取已准入的自由市场输入，并从同一套 WZ 独立提取四张地图。

## 验证

日常修改优先跑相关单文件或专项命令。根目录的组合命令已经包含下列分项，同一次验证无需再逐项补跑。

| 范围 | 根目录命令 | 选择说明 |
|---|---|---|
| 模拟逻辑和迁移约束 | `npm run test:simulation` | 包含 `test:migration` 和 `test:runtime` |
| World Travel 游戏回归，跳过大型打包测试 | `npm run test:game -- --no-packaging` | 仅排除 `pwa-bundle` 和 `pwa-staging`，仍会运行部分浏览器用例 |
| World Travel 完整历史回归 | `npm run test:game` | 包含打包、运行时和选定的表现组件 |
| 根目录历史回归 | `npm test` | 内容、迁移、完整表现层和其余游戏测试，重叠的组件只执行一次 |

完整交付 CI 通过[游戏清单](projects/world-travel/scripts/test-suites.mjs)运行完整 WZ 源码回归，并用冻结快照复核依赖历史记录的场景。新增读取两套数据的用例时，使用 [recordTest](projects/world-travel/test/record-test.mjs) 声明对应环境变量，把文件加入 `snapshotTests`。独立的 Chromium 性能预算、音频资源、宿主轨迹和历史里程碑仍分别验证。

[神射手](docs/architecture/archer-research.md)在两款游戏中用 LB / Q 放箭雨，RB / E 放箭扫射，North / V 放飞龙冲击波，按住 East / X 持续发射暴风箭雨。用 `npm run test:archer` 复核选敌、弹道和长按时序。

[箭神](docs/architecture/crossbow-research.md)用 LB / Q 放升龙弩，RB / E 放寒冰箭，North / V 召唤或收回冰凤凰，按住 East / X 蓄力，松开射出穿透箭。蓄力只增加穿透目标上限。用 `npm run test:marksman` 复核四招、召唤和双产品输入。

[主教技能与强化圣龙开关](docs/architecture/bishop-research.md)在两款游戏中共用同一套操作。法师技能日常修改从 `npm run test:mage` 开始。按[技能测试计划](docs/acceptance/skill-test-plan.md)选择受影响的产品、画面或真机场景。下列仓库级命令供按需选用。

[兼容路径和命令对照](docs/architecture/m8-cleanup.md)记录旧命令的替代入口及保留的公开合同。

```powershell
python -m pip install -r tools/content/requirements-content.txt
npm run check:components
npm run test:presentation
npm run test:simulation
npm run test:host:traces
npm run pwa:verify
npm run test:products
npm run test:menu:browser
node tools/verification/compare-original-game.mjs
```

正式包构建后，`npm run test:menu:browser` 验证 WT 菜单、BB 配置恢复以及两款游戏各 100 次暂停恢复。逐轮计数写入 `.work/pages/*-menu.json`。验收范围和实测结果见 [Start 菜单与地图会话](docs/acceptance/evidence/game-flow-m7.md)。

最后一条会以相同原内容分别运行冻结的修复前代码和当前代码，执行真实浏览器安装、NPC、城市往返、Retry 和技能后保持方向键的对照。证据写入 `.work/original-new-comparison/`。原历史测试入口仍为 `npm test`。`npm run test:delivery` 用于 `design/lrss-msc` 分支的历史复验。当前分支的分项检查见[验证与回滚](docs/architecture/core-layout.md#验证与回滚)，DR-07 的原包输入与历史例外见[最终报告](lrss-msc/DELIVERY-ACCEPTANCE.md)。

独立无绘制宿主通过 `npm run simulation:host`、`npm run simulation:host:roundtrip` 和 `npm run simulation:host:portals` 运行。产品内容、数值、技能及 Portal 政策留在 World Travel；PWA 与独立宿主共用实际逻辑主链。验收按 D1–D8 明确项报告，不用文件数或测试数量估算百分比。
