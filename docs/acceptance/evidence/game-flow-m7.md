# Start 菜单与地图会话 · M7 发布验收

本轮对应[实施计划](../../architecture/game-flow-plan.md)和[产品调用协议](../../architecture/game-flow.md)。本地验收日期为 2026-12-27，时区 UTC+8。

## 构建身份与输入

- 产品代码为 `7414a36875fd100013f0c8884c4242a906a7e0db`，包含 WT 菜单提交 `277195226`。M7 的测试、命令、CI 和文档在该提交之上的工作区运行。
- LoomRealm 固定在 `64631a656ef753f27937b089770906d1a926bec0`。Windows 10.0.26300，Node.js 24.19.0，npm 11.17.0，Python 3.12.10，Playwright 1.63.0。
- 使用本地 Git LFS 的 CMS079 资源。`WZ_PYTHON_CHECKOUT` 指向 CI 指定的 wz-python 提交 `79344c95774a911adf93a4d43c67e5fc51fa6e76`。Pillow 12.3.0、zlib 1.3.1.zlib-ng、NumPy 2.5.3、PyCryptodome 4.6.0。
- WT 源构建复用了本机另一份检出的 `content` 与 `stages` 生成缓存。构建脚本按输入键选取缓存并执行内容准入。M10.4 地图和 M8.5 双子系统基础包重新生成。运行时测试的 `M86_HANDOFF_BUNDLE` 指向本轮生成的 `projects/world-travel/.work/source-build/out/fixtures/m86-package.json`。

## 安装包核对

| 产品 | 注册顺序 | packBytes | bundleId |
| --- | --- | ---: | --- |
| WT | `base / adventure-map / game-settings` | 333,559,231 | `loomrealm-pwa-v2-4c8f3aacab3933073cd8d983e0bcd48697bcdc10ae4eec51c7bceef3b2c6e8fa` |
| BB | `base / boss-map / game-settings` | 80,317,002 | `loomrealm-pwa-v2-e03081fb41472e31960a4d9597ee44416abe4cc24075a8c5d598f2c3afad3df3` |

对两个发布目录调用 `inspectStage`，核对离线索引、资源包、条目摘要与安装预算。再比对 Game Entry、Launch Manifest 和实际 worker 的模块名。WT 以 `base({settings:true})` 启动，BB 以 `base(null)` 启动。每个产品只注册表中列出的三个子系统。

检查了 WT 的 `test-hub/build.mjs`、`settings-content.mjs`、`verify-staging.mjs` 和 BB 的 `scripts/build.mjs`。现有 WT 校验已逐字比对三个 worker 及配置脚本，BB 已检查运行时和浏览器依赖边界。旧版对照工具先验证当前包的配置模块，只在冻结的历史包中移除第三个子系统并恢复原启动参数。上述脚本沿用原有内容校验和预算。

## 100 轮暂停恢复

[浏览器测试](../../../tests/integration/menu-lifecycle.browser.test.mjs)从空白浏览器上下文安装正式包。每轮在自由市场按 Enter，关闭页面后等待栈顶回到地图、角色动画继续、资源队列清空。第一轮长按 Enter 650 毫秒关闭。第 100 轮结束后再次进入配置，在表单打开时由测试派发 `pagehide` 事件，触发框架的退出流程。

| 产品 | 配置 / 导航 / 取消 | Base / 地图 / 页面 Frame 数 | 最大栈深 | refs | entries | bytes |
| --- | --- | --- | ---: | --- | --- | --- |
| WT | 34 / 33 / 33 | 1 / 101 / 167 | 2 | 1,328 → 1,328 | 469 → 469 | 55,460,780 → 55,460,780 |
| BB | 100 / 0 / 0 | 1 / 101 / 100 | 2 | 1,114 → 1,114 | 377 → 377 | 50,559,812 → 50,559,812 |

箭头两端为第 1 轮与第 100 轮。每次恢复均为 1 个设备生产者、1 个场景、0 个菜单，资源池没有执行中或排队的任务。额外打开配置后触发退出，此时设备生产者、场景、菜单和持有中的资源引用全部归零。这次退出单独记作 `pagehide`，不计入上表 100 轮。

[逐轮计数](game-flow-m7.csv)来自 `.work/pages/world-travel-menu.json` 和 `.work/pages/boss-battle-menu.json`。每轮都检查角色、场景和背景音乐播放器的对象身份。退出后保留了对资源池的测试引用，以便读取计数。`refs` 表示仍被组件持有的引用。`entries` 和 `bytes` 包含可复用的空闲缓存，退出时无需把缓存视为活跃资源。

下表由另外一组子系统测试采集。它们使用实际地图和页面逻辑，在测试宿主上统计监听、域和时钟，浏览器端独立核对真实调用栈及资源引用。

| 产品 | 地图输入消费者 | 地图事件监听 | 会话订阅 | 视口订阅 | 活跃域 | 计时器 | 关闭的页面监听 / 页面数 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| WT | 1 | 2 | 2 | 1 | 3 | 1 | 334 / 167 |
| BB | 1 | 2 | 1 | 1 | 2 | 1 | 200 / 100 |

[WT 地图](../../../projects/world-travel/test/map-session-resume.test.mjs)和 [BB 地图](../../../projects/boss-battle/test/map-session-resume.test.mjs)逐轮与初始游戏状态比对，暂停中终止后上表各项存活计数均为 0。[Settings 页面](../../../tests/regression/settings-pages.test.mjs)每次仅持有两个监听和一个页面域，返回时检查两者都关闭，并单独验证打开表单期间收到会话中止信号的情况。

## 根目录命令与结果

按各命令的 Node 测试报告合计 994 项通过，失败、跳过、取消及待办均为 0。构建、正式包校验和旧版对照单独列出。

| 命令 | 本次结果 |
| --- | --- |
| `npm run build:framework` | 固定版 LoomRealm 和控件构建通过 |
| `npm run build` | WT 两次生成的安装内容摘要一致，12,363 条内容。BB 5 张地图、2,651 条内容。两款产品安装预算均通过 |
| `npm run pwa:verify` | WT 正式包复验通过，116 个资源包，3 个可执行模块 |
| `npm run test:entry` | 15/15 |
| `npm run test:migration` | 222/222，包含调度和 Settings 页面回归 |
| `npm run test:runtime` | 610/610，含双子系统 Start 兼容和 DR-07 实包传送回滚 |
| `npm run test:settings:browser --workspace adventure-island` | 1/1，五套职业换装及离线恢复 |
| `npm run test:products` | 137/137 + 2/2，含两款地图会话、BB 浏览器、同源共存和 BB 配置 |
| `npm run test:menu:browser` | 4/4，WT 导航、BB 配置及两款游戏各 100 轮 |
| `node --test tests/integration/morph-handoff.browser.test.mjs` | 2/2，均未观测到黑屏或场景替换 |
| `npm run test:release-chromium` | 1/1，159 个画布，共 14,392,026 像素 |
| `node tools/verification/compare-original-game.mjs` | 通过。核对 271 张地图和音频。冻结版 7 步、当前版 10 步均通过，含 3 条共同的往返路线、资源拒绝后重试和技能后方向键恢复 |

旧版对照使用 Chromium 153.0.8010.12。报告 `.work/original-new-comparison/comparison.json` 中的历史包为 `loomrealm-pwa-v2-0f71c338377952d74382c7d594af19dd4100fa57037a7b0bd45d2820e1ee74d9`，当前包与上表 WT 一致。

## 复现与边界

- 预检时，测试一见对话框节点就立即发送下一次键盘事件。在 WT 连续切页时，曾在第 22 轮关闭配置、另一次在导航切换时超时。测试现先核对实际栈顶和新的页面 Frame，等待浏览器完成渲染及表单展开，再发下一键。每轮仍只发送一次指定操作，超时直接失败。
- [同源共存](../../../tests/delivery/pages-coexistence.test.mjs)和[变身交接](../../../tests/integration/morph-handoff.browser.test.mjs)直接加载发布目录。覆盖双产品交替、独立存档、离线刷新、安装中断与重试、变身后换装。自由市场与外图往返、长按退出、暂停中终止及传送尚未完成时退出分别由产品浏览器和会话测试覆盖。
- 菜单循环使用 Chromium 159.0.4402.72。其他用例还覆盖键盘、模拟标准手柄和浏览器触控模拟。实体手柄、Android 真机及远端 GitHub Actions 执行未验证。
