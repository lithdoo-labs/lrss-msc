# M10.3 露台与工厂

> 历史验收记录。文中的分批构建和版本对照命令已退役。请使用[当前全量构建流程](../../README.md#全量构建与扩图)。

2026-12-16 · 基于 `main@f93647e88`，LoomRealm `13f357b3`。使用 `--m10 3` 包含第三批 25 图，累计 247 图。默认构建仍为 180 图，前两档分别为 201 和 222 图。地图集合由 [maps.json](../../scripts/m10/maps.json) 第三组定义，测试逐项对照[原始清单](../references/M10-ORDINARY-MAPS.csv)。

## 玩家路线

从自由市场第 4 扇门进入玩具城，在 `tower00` 进入露台大厅。左右探索白云露台、天空露台及各自的隐藏区域。大厅下方通往玩具工厂骨干工程 1。骨干工程 2 的 `under00` 仍关闭，时间隧道留给第四批。27 张特殊地图不在安装范围。

| 区域 | 地图数 | 说明 |
| --- | ---: | --- |
| 露台与大厅 | 13 | 220010000 至 220011001，含两张无怪物的室内图 |
| 工厂第一工程 | 7 | 220020000 至 220020600，含机房及同图门 |
| 工厂第二工程 | 5 | 220030000 至 220030400，含 3 个使用链接美术的任务机关 |

## 原始数据和战斗

- 721 个怪物放置、7 种模板、6 个 NPC 和 43 个静态机关。40 个 2202002 和 3 个 2200001 共用 2202002 的初始图像。源记录保留各自的模板与放置序号。场景以地图 ID 和序号标识实例，不执行任务、物品掉落或 922 区传送。
- 木马骑兵 3230305 的 `skill1` 严格绑定 100/1，自身增益只显示。原始参数 x=115、mpCon=5，未接入 HP、MP、伤害倍率、免疫或玩家异常状态。9 帧动作共 900 ms，8 帧施法特效共 800 ms，释放后图标持续 30 秒。冷却从起手计 40 秒。
- 单独登记 `m10.factory-combat`。各图、技能、普通攻击、动作及特效按目录与资源摘要核对。怪物预备素材最大 170 张，解码最多 3,469,104 字节，低于 256 张及 16 MiB 的上限。

## 复现

从 `projects/world-travel` 执行。按[M10.1 说明](M10-TOWN-IMPLEMENTATION.md)准备 WZ、解析器及依赖。构建会更新默认 staging，旧包比较需要先保留已验证的 222 图安装文件。

```powershell
node --max-old-space-size=4096 --optimize-for-size scripts/source-build/build.mjs --m10 3 --out .work/m103 --cache .work/b/c
node scripts/m10/factory-mobs.mjs .work/m103/helios
node scripts/m10/prairie-mobs.mjs .work/m103/helios
node scripts/m9/render-permissions.mjs .work/m103/helios --factory
$bundle = 'dist/staging/adventure-island/installation-bundle.json'
node scripts/m10/verify-town.mjs $bundle
node scripts/m10/verify-r31.mjs $bundle
node scripts/m10/verify-factory.mjs $bundle .work/m103/helios/factory.json
node scripts/m10/verify-prairie.mjs $bundle
$env:TEST_HUB_BUNDLE = (Resolve-Path $bundle).Path
$env:GAME_PAYLOAD = $env:TEST_HUB_BUNDLE
node --test --test-concurrency=1 test/m10-town.test.mjs test/test-hub-content.test.mjs test/audio-assets.e2e.test.mjs
$env:GAME_PAYLOAD = (Resolve-Path 'dist/adventure-island-installation-bundle.json').Path
foreach ($trip in 'terrace','clouds','sky','factory','machines','knight','sealed') {
  node scripts/m9/verify-browser.mjs "--$trip"
  if ($LASTEXITCODE -ne 0) { throw $trip }
}
```

`verify-town.mjs` 可再传入 222 图旧安装文件作为第二个参数，对照旧地图。浏览器脚本依次复用同一个测试目录，仅替换启动场景和站位。重生成目录需要在对应编译命令末尾加入 `--write`，然后从仓库根运行 `node tools/components/build.mjs`，再完整构建。

## 验证边界

- 逐门检查覆盖 144 个跨图方向及 36 个同图入口。本批新增 54 个跨图方向及骨干工程 1 的 `h000 → top00`。第二、三批共 46 图逐图测试中断、篡改战斗目录、正常重试。对照 222 图包，旧地图唯一新增出口为玩具城 `tower00`。
- [R31 路线](../references/M10-PLAYTEST-ROUTES.csv)用安装包中的实际地形、梯子和传送点进行连续移动模拟。起于自由市场出生点，进入玩具城，按表完成 54 次跨图，经同图门和两处高差较大的机房爬梯，最后从玩具城回到自由市场。全程 51,337 个移动步，不重置角色。只模拟移动和门的判定，不包含战斗、音频和渲染。实机路线表仍保留人工验收状态。
- 逐个验证全部 41 名骑兵的独立施法和同屏隔离。另测切图中止、增益时长、冷却再施放、离图快照、无效时钟拒绝和退役清理。旧草原 200/27 召唤及 M8.6 战斗回归单独运行。

## 浏览器和回归结果

- 以同一份 247 图内容制作 7 个定点启动场景。玩具城与露台大厅、白云露台隐藏入口、天空露台、露台大厅与工厂、两层骨干工程往返均通过。木马骑兵受击后的增益图标持续超过动作长度。在骨干工程 2 的 `under00` 按上仍留在原地。白云露台有怪物接触击退，脚本通过方向键走回门口，不冻结怪物。
- 未改启动位置的 PWA 在 Chromium 通过 Service Worker 安装，显示 11 名自由市场 NPC，完成五城双向往返、资源失败重试和已关闭出口检查。安装阶段用时约 36.4 秒，仅代表本次本机测试环境。
- 19 项地图、音频与自由市场测试，24 项旧战斗与传送测试，53 项 Boss Battle 初始化回归均通过。音频在 Chromium 解码通过，20 首 BGM、211 个音效，场景对 PCM 估算峰值 12,919,876 字节。
- 未执行 USB 设备 TWA 人工走完全程、断网冷启动、升级及回滚。本次结果不替代 M10.5 的整包验收。

## 源码构建与预算

本地实现提交 `40659c85d`、`2dd775fe1`。WZ 生成内容和仓库基线生成的源码视图一致。由同一个 M8.7 包独立组装两次，载荷逐字节一致。最终 staging 与预览版安装文件摘要一致。构建报告在 `.work/m103/source-build.json`，逐图及组合明细在 `.work/m103/hub-costs.json`。

- 安装文件 `dist/staging/adventure-island/installation-bundle.json`，354,425,221 字节，SHA-256 为 `88c7964c52fd80b24d986a52b7d58cb0ccdc413dcc21908a7ed5575499547231`。
- 10,086 条内容、2 个可执行模块，安装预算估算 264,942,774 字节。未提高安装上限。
- 30,628 个含自身的地图组合全部通过，5,875 个组合涉及第三批。峰值按安装资源并集与解码尺寸计算，不代表浏览器进程实测内存。

| 资源 | 全包峰值 | 涉及第三批的峰值 | 第三批峰值地图对 | 上限 |
| --- | ---: | ---: | --- | ---: |
| 场景 | 134.45 MiB | 125.72 MiB | 220020000 / 230000000 | 256 MiB |
| NPC | 47.10 MiB | 38.01 MiB | 220020000 / 222000000 | 64 MiB |
| 技能 | 15.22 MiB | 15.07 MiB | 220010800 / 221040300 | 32 MiB |
