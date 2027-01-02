# WZ → 两个 PWA / TWA → GitHub Pages

World Travel 的本地、CI、Pages 和 TWA 均使用[同一份地图清单](../projects/world-travel/scripts/m11/scope.mjs)。每次发布都校验安装索引内全部地图 ID 和启动记录，再核对源码清单摘要、地图数量及所有地图对的审核记录。区域扩充后无需修改工作流或传入选图参数。TWA 打开的就是对应产品的 Pages 地址。

发布配置以 `products.json` 为准。源码仓库是 `lithdoo-labs/lrss-msc`，站点仓库是 `lithdoo-labs/lithdoo-labs.github.io`，使用 GitHub 默认 HTTPS 域名。

- World Travel：`https://lithdoo-labs.github.io/pwa/v3/world-travel/`
- Boss Battle：`https://lithdoo-labs.github.io/pwa/v3/boss-battle/`
- Android：`https://lithdoo-labs.github.io/twa/world-travel.apk` 与 `/twa/boss-battle.apk`
- TWA 关联：`https://lithdoo-labs.github.io/.well-known/assetlinks.json`

## 源构建与准入

LoomRealm beta.11 的两款产品使用独立的 V3 作用域。构建输入仍采用格式版本 1 的 JSON。暂存检查可以读取未封版产物，Pages 仅接受封版的 V3 启动描述。`installation-index.json` 是根目录，内容、可执行模块、呈现配置和 Pack 列表分页保存在 `indexes/<sha256>.json`。离线外壳清单另由 `offlineRelease.shell` 引用同一目录下的分页文件。发布前逐页校验文件名、长度和摘要，并核验 `packs/<sha256>.bin` 及其引用范围和摘要。构建输入、旧分片、未引用的分页和签名材料不得进入站点。

World Travel 的逻辑安装量和物理 Pack 总量各限 768 MiB，Boss Battle 各限 512 MiB。两个产品分别限制单对象 64 MiB、可执行模块 1,024 个，内容条目超过 32,768 条仅告警。整站独立计量，含两款 APK、分页、迁移页、`release.json` 和部署标记，必须小于 1,000,000,000 字节。

上线前先将 `delivery/pages-site/` 的发布器、测试及验收脚本同步到站点仓库，再同时切换两个产品和 APK。V2 安装和下载断点不能用于 V3。首次打开新版需要联网安装并等待进图确认。已确认的 V3 安装再次打开时走本地启动，联网检查更新后由用户决定是否下载和试运行。

每个发布序号都从未封版的输入生成独立目录，包括回滚到旧内容的版本。创建 GitHub Release 前，CI 对最终压缩包执行 `python3 delivery/pages-site/publish.py --check-archive dist/pages-site.tgz "$GITHUB_SHA" "$PWA_RELEASE_SEQUENCE"`。此命令只检查归档内容、提交和序号，不联网也不写入站点。站点发布时还会独立核对源 CI 的成功状态和线上部署历史。

旧安装不会自动清除，需为新旧安装共存预留空间。跨安装库无法离线回退到旧快照，最高发布序号仍然有效。需要恢复旧内容时，用新版框架和更高序号重新构建发布。

`source-assets/cms079/manifest.json` 固定 WZ 大小与 SHA-256，`.gitattributes` 将原始 WZ 存入 Git LFS。CI 拉取当前生成器使用的归档，锁定 wz-python 提交、Python 依赖与 PNG 压缩器。WZ 不进入 Pages 目录。

### 发布验证范围

| 触发方式 | 构建与验证 |
| --- | --- |
| 推送到 main | 使用两级缓存，执行日常发布检查，成功后生成 Pages 预发布包 |
| 手动运行 `pwa-ci.yml` 并选中 `fast` | 使用日常发布检查，不创建 Pages 预发布包 |
| PR、集成分支、手动默认运行及原有调用入口 | 从空生成缓存构建，执行完整回归 |

日常检查保留组件一致性、交付契约、Battle 初始化、全部地图、导航点及路线校验、Pages 组装和 APK 身份验证。三组浏览器任务并行读取同一份构建产物，分别验证九条路线与 Travel 连续运行、双产品共存与安装重试、断网冷启动与升级回滚。三组和 Android 构建都必须成功才能打包发布。PR 使用 debug 壳，跳过签名和发布。

离线测试使用真实持久化浏览器配置。首次安装和完整升级按公开状态的 `progress.completed` 记录进度，每增加至少 16 个单位重新开始 300 秒等待。无新进度、仅更新外壳或渲染停滞仍会超时。整套离线测试上限为 25 分钟。

完整回归另含源码与历史夹具、逻辑宿主、呈现与运行时、技能、音频、原实现对照及重复预算审核。修改资源生成器或共享运行时后，可手动运行默认完整检查。

### 缓存与版本

- Git 输入一致时，复用 World Travel 清单及其所有二进制块、自由市场和 Boss 共享输入、准入报告。重新验证每块摘要、框架版本、完整地图 ID 集合和构建结果，重建解析器目录、外壳及离线封版。校验失败则回到源码构建。
- 共享 MSC 或框架发生变化时重建 Travel，仍可复用同一 WZ 与导入器生成的资源、技能、NPC 和 Helios 地图。地图缓存只在显式启用 `--cache-helios` 时生效。`--no-cache` 禁止复用。
- Boss Battle 和两个 APK 每次重新构建。缓存不保存已封版的启动文件、APK 或签名密钥。两个 PWA 和两个 APK 继续使用同一轮工作流序号。

World Travel 在独立源目录生成内容并逐项比对已审核内容；人工维护项与已审核保留项有明确清单。源构建继续执行原快照、技能时序、提交/回滚与体积预算检查。Boss Battle 消费同一次已准入的源内容，只采用自由市场、基础 Avatar 和 NPC；不采用人物技能及地图怪物，也不导入 World Travel 的运行时产品子系统。

构建前需要根目录和固定 LoomRealm 的 npm 依赖、框架/MSC 构建，以及锁定的 Python/解析器环境。完整环境安装顺序见 `.github/workflows/pwa-ci.yml`，不要以平台默认 Pillow/zlib 代替其字节一致性配置。

```sh
export PWA_RELEASE_SEQUENCE=1001  # 本地同一轮构建共用，下一轮递增
npm run build:components
node projects/world-travel/scripts/source-build/build.mjs --no-cache --parser-checkout /absolute/path/to/wz-python
node projects/boss-battle/scripts/build.mjs
npm run pwa:verify
npm run test:source
node tools/testing/test-source.mjs --milestones
node tools/verification/compare-original-game.mjs
npm run test:products
node tools/testing/test-pwa.mjs
node --max-old-space-size=4096 --test tests/delivery/offline-products.test.mjs
```

来源与验收记录输出到 World Travel 的 `.work/source-build/out/source-build.json`、Boss Battle 的 `dist/build-report.json` 和根目录 `.work/pages/`。真实 Avatar 测试夹具从 WZ 生成，不进入发布包。冻结原实现仅用于差分测试。

## CI 与发布

两个产品共用 [Android 工程](android/twa/app/build.gradle)。从仓库根目录执行 `node tools/pwa/write-twa-icons.mjs` 按产品生成五档密度的桌面图标和自适应图层。World Travel 使用回城卷轴（2030000），Boss Battle 使用扎昆头盔（1002357），各自与 PWA 共享[原始素材](../tools/pwa/icons/README.md)。随后在 `delivery/android/twa/` 下运行 `gradle :app:assembleDebug -Pproduct=world-travel` 或 `gradle :app:assembleDebug -Pproduct=boss-battle`。包名和启动路径来自 [产品清单](products.json)。

两个产品通过同一 [GameLauncherActivity](android/twa/app/src/main/java/ltd/lithd/adventureisland/GameLauncherActivity.java) 连接浏览器。原有的 LauncherActivity 入口通过 Android activity-alias 保留。连接超过 5 秒仍未完成时，启动器释放连接并显示恢复选项。选择「打开浏览器」后，返回游戏时会重新连接。计时在浏览器接手时结束，游戏资源下载和离线安装不受此时限影响。

在已安装两个测试 APK 且强停 Chrome 能复现连接挂起的专用 Android 设备上，运行 `node tools/pwa/verify-twa-recovery.mjs --force-stop-chrome`。此检查会强行停止 Chrome，分别验证超时、重试、退出、打开浏览器后返回及正常接手。并行安装的调试包可通过 `TWA_TEST_SUFFIX` 指定包名后缀。正式签名和全屏可信来源验证仍由 Pages 真机验收覆盖。

PR 执行无签名密钥的源码/浏览器回归与两个 Android debug 壳构建。受信集成分支和 main 额外使用现有签名身份构建两个 release APK。World Travel 保持原包名，Boss Battle 使用独立包名。versionCode 为 `1000000000 + github.run_number`。

`tools/pages/assemble.mjs` 在 Android SDK 36 工具下检查实际 APK 签名、包名、版本、启动 URL 和应用链接 `pathPrefix`，再按白名单装配完整站点。`release.json` 记录 source SHA、WZ 清单摘要、框架 SHA、两产品 bundleId、离线序号、启动文件摘要、APK 身份及每个发布文件的大小和 SHA-256。本地验证需将同轮正式签名包放入 `dist/twa/{world-travel,boss-battle}.apk`。运行 `node tools/pages/assemble.mjs`，核对 `release.json` 中的 `worldTravelMaps.count` 与 `worldTravelMaps.scopeSha256`。组装会重建本地 `dist/pages/`。

main 成功后生成 `pages-<完整 main SHA>` prerelease，包含 `pages-site.tgz` 与校验文件。站点仓库的发布器只接受 main 历史中具有成功发布 CI 的对应 SHA，验证整个产物后原子部署两应用。它使用本站点的 GitHub token，不持有源仓库写令牌或 APK 签名密钥。站点工作流每 15 分钟检查一次；手动立即发布：

完整回归的源码测试证据保存在 `product-evidence`。浏览器路线截图和 Travel 连续运行报告保存在 `browser-evidence-routes`，双产品共存记录保存在 `browser-evidence-coexistence`。日常发布不会把跳过的完整回归标记为本轮已执行。

发布器直接归档已验证目录，并在上传前确认 `.well-known/assetlinks.json`、`.deployment.json` 和 `.nojekyll` 在 tar 内。固定的 `upload-pages-artifact@v4` 会排除隐藏文件，不能向它传入不支持的 `include-hidden-files` 参数。

```sh
gh workflow run pages.yml --repo lithdoo-labs/lithdoo-labs.github.io
```

部署后，`android.yml` 可对实际 HTTPS 站点执行 Google Play Android 模拟器验收。它从指定的受信源 CI 下载较早版本的签名 APK，验证两个包安装共存、真实 Chrome 启动及 Android 覆盖升级。V2 升级到 V3 时检查首次安装时间不变、新版首次确认后重开复用安装。V3 内升级还要求升级前后的网页安装 ID 相同。不会禁用 Digital Asset Links 验证。

```sh
gh workflow run android.yml --repo lithdoo-labs/lithdoo-labs.github.io -f previous_run=<含较早 signed-apks 的成功 Android 构建 run ID>
```

`web.yml` 的 `source_sha` 输入对应已发布版本；它在具有原 CI 中文字体环境的真实 Chromium 中验证 HTTPS、两应用冷启动/操作/刷新和 APK 摘要。Android 临时模拟器关闭 Play Store 后台自动更新以固定 Chrome，仍启用 Chrome、Google Play Services 和 Digital Asset Links 验证。

构建成功、桌面浏览器通过、Android 安装和真实 TWA 关联是独立验收项，查看实际证据后分别报告。

## 迁移与回滚

`/pwa/adventure-island/` 跳转到 V3 World Travel。两条 `/pwa/v2/` 产品路径仅保留迁移说明、新版入口与 APK 下载链接。旧 Service Worker 仍可能直接返回已安装的旧版，遇到这种情况应从站点首页打开 V3 链接或升级 APK。引导程序只选择当前作用域的 Service Worker，保留其他注册与安装数据。

旧 Docker/Caddy 服务没有随新 Pages 发布下线。迁移到不同域名后，浏览器安装数据不会自动跨域迁移。原 Android 包升级保留原签名和包名，但新 HTTPS 源需要首次下载资源。

两产品使用同一次 `pwa-ci.yml` 的 `github.run_number`。站点记录已部署的序号、源码 SHA 和归档摘要。手动指定 `source_sha` 也只接受更高序号的合格产物或当前归档的原样重发。更名前的未封版归档无法直接部署。

需要恢复旧内容时，在源码 main 上通过新提交撤销有问题的游戏改动，保留支持封版的框架、两产品构建、工作流和 APK 签名。让新的 main push 产生更高序号及更大的 Android versionCode，再发布该次 CI 的完整归档。不要重跑旧工作流、篡改归档中的启动文件或清空用户存储。
