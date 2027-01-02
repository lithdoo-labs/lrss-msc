# M10.4 时间隧道与时间塔

> 历史验收记录。文中的分批构建和版本对照命令已退役。请使用[当前全量构建流程](../../README.md#全量构建与扩图)。

2026-12-16 · 从 `codex/world-travel-m104@4aab4f320` 的[战斗验证](M10-DEEP-COMBAT-IMPLEMENTATION.md)扩展至[第四组](../../scripts/m10/maps.json)全部 24 张普通地图。使用 `--m10 4` 构建 271 图候选，默认档位和前 3 档仍为 180、201、222、247 图。

## 玩家路线

玩具工厂骨干工程 2（220030200）的 `under00` 通往时间隧道（220040200）的 `top00`。穿过时间漩涡进入时间通道，可以分别前往扭曲的时间与时间消失之路。两条支路在时间塔的隐秘场所会合。普通地图清单包含支路上的隐藏入口。27 张特殊地图仍被排除。

时间塔的隐秘场所（220080000）只开放 `out00`、`out01` 两个普通出口。墙上的三个机关沿用原图的坐标、初始帧和相对层次，放在站立角色后方。`in00` 的 `Populatus00` 脚本保持关闭，不启动特殊战斗。

## 内容与校验

- 第四组共 619 个怪物放置、23 种模板、6 个 NPC 和 3 个机关。战斗目录 `m10.deep-combat` 按全组重新生成，包括 4 个矩形、10 个圆形、5 个投射物和 2 个地面范围攻击。8142000 按来源采用每秒 150 像素的投射物速度。6300100、6400100 保留导出数据的 jumpAttack 标记，继续使用源矩形与出手时刻。
- 沿用三张试验图已验证的五条技能绑定。中毒仅显示，60 秒到期，不产生周期受击或 HP 改动。黑暗沿用独立开关和最终 75% MISS 率。
- 音频只对固定 CMS079 档案中的两个已知路径新增静音处理。6130200 的 CharDam1 格式不支持，6230300 的 CharDam1 链接悬空。完整清单和具体原因写入 `audio-coverage.json`。
- [逐门验证](../../scripts/m10/verify-town.mjs)按原始门名对照 [R41 路线](../references/M10-PLAYTEST-ROUTES.csv)，模拟门前触发、目标准备、落地和返回。对每张草原、工厂及深层地图附加取消、目录篡改、重试检查。用自由市场作起点在正反两个方向搜索，确认所有新增地图都能到达并回程。门前逐项测试不能替代实机从上一落点走到下一扇门的连续操作。

## 复现

在仓库根运行 `node tools/components/build.mjs --check`，然后切换到 `projects/world-travel`。WZ 与解析器准备见[第一批说明](M10-TOWN-IMPLEMENTATION.md)。完整构建前另存上一档安装包。以下命令使用独立的构建目录。

```powershell
$previous = '.work/previous247.json'
$bundle = 'dist/staging/adventure-island/installation-bundle.json'
node --max-old-space-size=6144 scripts/source-build/build.mjs --m10 4 --out .work/m104 --cache .work/b/c
node scripts/m10/deep-mobs.mjs .work/m104/helios
node scripts/m9/render-permissions.mjs .work/m104/helios --deep
node scripts/m10/verify-deep.mjs .work/m104/helios --browser
node scripts/m10/verify-deep-installed.mjs $bundle
node scripts/m10/verify-town.mjs $bundle $previous
node scripts/m10/verify-r31.mjs $bundle
node scripts/m10/verify-deep-costs.mjs $bundle .work/m104/hub-costs.json
$env:TEST_HUB_BUNDLE = (Resolve-Path $bundle).Path
$env:GAME_PAYLOAD = (Resolve-Path 'dist/adventure-island-installation-bundle.json').Path
node --test --test-concurrency=1 test/m10-town.test.mjs test/test-hub-content.test.mjs test/audio-assets.e2e.test.mjs systems/adventure-map/test/m10-deep.test.mjs ../../src/presentation/components/ms-npc/test/contracts.test.mjs ../../src/presentation/components/ms-field/test/render-preparation.test.mjs ../../src/presentation/components/ms-field/test/render-resource-service.test.mjs
foreach ($trip in 'tunnel','peak','gatekeeper','phantom','clocktower') {
  node scripts/m9/verify-browser.mjs "--$trip"
  if ($LASTEXITCODE -ne 0) { throw $trip }
}
```

两份生成目录分别由 `deep-mobs.mjs`、`render-permissions.mjs --deep` 校验。如需按复核后的原始数据重新生成，按顺序为两条命令追加 `--write`，然后在仓库根重新运行 `node tools/components/build.mjs` 并重新打包。

## 本次构建记录

使用已通过第三批验证的 M8.7 基础包、校验过的 WZ 解析器和本次源码视图，重新从 WZ 导出 148 张走廊及扩展地图，构建共享浏览器组件并执行一致性检查。本次复用了 M8.7 及更早的构建结果。上文提供从头生成的命令。

- 两次组装的原始载荷各 439,784,707 字节，SHA-256 均为 `2fd644e8e8d98ad360931163a119f62f904905be8332c93d75e26f5e07cafd61`。PWA 构建器写入 bundleId 后的安装文件为 439,784,807 字节，SHA-256 为 `e1fa00fca951ec0bc8b381819ef5586bbaa4a2a0e711978daf6fe6b504a0185a`。
- 11,904 条内容、2 个可执行模块，安装预算估算 328,760,718 字节。测试覆盖 27 首音乐、271 个音效的 Chromium 解码。逐场景 PCM 估算最大 8,757,020 字节，双场景最大 12,919,876 字节。
- 上一档 247 图包和本档分别验证 180、230 个传送入口。第四批新增 50 条跨图方向，原 247 图唯一新增出口为 220030200 的 under00。当前累计 194 条跨图方向、36 个同图入口，70 张地图通过取消加载、拒绝错误目录及重试。R31 的 54 步旧路线连续移动 51,337 个模拟步后回到自由市场。
- 安装包、音频、场景资源和 NPC 组件合计 46 项测试全部通过。检查所有第四批地图的运行时创建、模拟、快照恢复和技能目录，对全部 21 个攻击动作复现出手时刻和命中类型。怪物预备资源上限仍为 256 张、16 MiB，最大 16,524,216 字节。

### 切图资源

下表按安装包中 PNG 的解码尺寸计算。全包共 36,856 组含自身的地图对，其中 6,228 组至少包含一张第四批地图。第四批实际双向连接为 25 对。场景、NPC 和技能分别取各自峰值，不能将三列相加。

| 范围 | 场景字节 | NPC 字节 | 技能字节 |
|---|---:|---:|---:|
| 全包 | 146,630,308 | 49,390,276 | 31,746,640 |
| 含第四批地图 | 146,630,308 | 40,304,512 | 31,746,640 |
| 第四批相邻地图 | 98,881,792 | 1,087,764 | 24,161,820 |
| 已有上限 | 268,435,456 | 67,108,864 | 33,554,432 |

全包场景峰值为 220060300 与 230000000，技能峰值为 220060400 与 220070400。相邻地图中场景与技能峰值均为 220060300 与 220060400。组合报告按可能同时驻留的资源计算，浏览器实测记录渲染器解码缓存。两者均不包含完整的进程及 GPU 内存。

### Chromium 实测

使用同一份候选内容分别将启动点放在下列门前，每条路线以键盘操作连续往返两轮。每次都等待真实场景完成准备、渲染及过渡。两轮结束时的累计解码次数相同，测试期间未发生驱逐。峰值按浏览器动画帧采样。

| 路线 | 地图对 | 解码缓存峰值（字节） | 第一轮 / 第二轮累计解码 |
|---|---|---:|---:|
| 工厂与时间隧道 | 220030200 ↔ 220040200 | 58,729,672 | 456 / 456 |
| 扭曲的时间与怪异的回廊 | 220060300 ↔ 220060400 | 86,663,568 | 525 / 525 |
| 时间塔与怪异的回廊 | 220080000 ↔ 220060400 | 61,856,072 | 405 / 405 |
| 时间消失之路与时间停止之间 | 220070300 ↔ 220070301 | 65,457,220 | 437 / 437 |
| 消失的回廊与时间塔 | 220070400 ↔ 220080000 | 59,467,308 | 479 / 479 |

### 边界与复核

- 220040000 的负坐标恰好为背景平铺宽度的整数倍，JavaScript 求余得到负零。编译时只将平铺原点的负零归一为零，所有非零偏移保持原值。回归测试检查序列化前后严格相等、原对象不变和输出字节一致。
- NPC 组件共用目录包含 World Travel 的 271 个地图计划和 Boss Battle 的 2 个独立计划。测试逐批核对 231 个模板和第四批 6 个新 NPC 的归属。另一产品的独立权限不会开放 World Travel 的特殊地图。
- 未连接 USB 调试设备。移动端 TWA 实机连续走完 R41、升级、离线冷启动和回滚仍待验收。桌面定点测试没有改写人工路线表的状态。
