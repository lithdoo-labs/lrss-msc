# Boss Battle 合入前验收

2026-12-28，独立工作树 `b1f5`，分支 `codex/boss-battle-shared`。起点 `d42b682306dfba9955a7fcaa7566f71a8988c6f8`。通过 `git fetch --no-tags --no-recurse-submodules origin main` 与 `git ls-remote --exit-code origin refs/heads/main` 核对，远端为 `fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1`。`git merge --ff-only origin/main` 报告已是最新，起点领先 23 个提交、落后 0，未发生合并冲突。 本次改动限于测试工具、断言和验收记录。保留 [G5](SHARED-G5.md)、[G6](SHARED-G6.md)、[G7](SHARED-G7.md) 的战斗参数及原始 CSV。

## 同树构建与发布

Windows，Node v24.19.0，npm 11.17.0，Loom `64631a656ef753f27937b089770906d1a926bec0`，Boss Battle 全战使用 Chromium 153.0.8010.12。在仓库根目录执行，沿用[同树构建环境](SHARED-EXECUTION.md)。解析器 `79344c95774a911adf93a4d43c67e5fc51fa6e76`。按根目录构建顺序分步执行。沿用已校验的 WZ 和技能、NPC 缓存，完成 6,493 个文件准入，重新生成完整 World Travel、市场输入和两款产品的发布目录。World Travel 两次组包字节一致，覆盖 271 张地图，11 组夹具齐备。

```powershell
npm.cmd run build:framework
node frameworks/loom-realm/node_modules/typescript/bin/tsc -p frameworks/loom-realm/apps/pwa/tsconfig.json
npm.cmd run build:components
npm.cmd run pwa:staging
node projects/world-travel/scripts/source-build/test-env.mjs --out projects/world-travel/.work/source-build/out --check
npm.cmd run build --workspace boss-battle
node --max-old-space-size=6144 projects/boss-battle/research/bosses/shared-evidence.mjs
npm.cmd run build:pianus --workspace boss-battle
node --max-old-space-size=6144 projects/boss-battle/research/bosses/pianus/package-evidence.mjs
```

| 检查项 | 本轮结果 |
|---|---|
| World Travel 安装包 SHA-256 | `a78fbe5b94e2837eea6049d671b157c99418ca1f01d95f6a3bee47e0f6e3d47b` |
| 自由市场输入 SHA-256 | `d5599282e793e13a85c96ec4530f1ee18db445d772104182175662298cb4b14d` |
| Boss Battle 安装包 SHA-256 | `812394872067641a15dc6be415e1772a6b7b483b52c64cc50f728bd0a1c5e0a4` |
| Boss Battle 安装索引 SHA-256 | `3f24e8692ecf3587d0a31be85203f5aa002677af9df1641c1fc87cda7dbca1cc` |
| 安装计数 | 86,764,892 B（82.75 MiB），3,284 项内容、3 个模块。最大单对象 2,842,123 B |
| 音频 / 非音频 | 12,120,057 B / 74,644,835 B。非音频 71.19 MiB，距 72 MiB 提示线 852,637 B |
| 发布目录 | 41 个文件，29 个数据分包，合计 88,854,514 B（84.74 MiB）。构建用 JSON 为 116,009,591 B |
| 单侧对照 | 右 81,968,059 B，左 81,975,565 B。三个安装包的摘要与 [G7](pianus/STAGE5.md) 一致 |

市场输入只有来源包摘要和源码视图标记变化。将这两个字段在内存中代回旧值后，整个输入文件的 SHA-256 与旧版一致。共享音频和 188 个运行时文件的摘要未变。三包的甲板、祭台、时间塔和执行模块分别一致。

对比重建前后各 42 个文件，安装包和 40 个发布文件字节一致。唯一差异为 `installation-launch.json`，它包含[构建时生成的发布序号](../../../../tools/pwa/offline-release.mjs)，本轮为 `1798394800090`。重新使用最终发布目录跑完旧场、时间塔、双鱼浏览器验收。

## 同场战斗与浏览器

[复跑脚本](check-runs.mjs) 调用已有的实图驱动，每次重新生成工作目录里的结果。按职业、种子和侧别或先攻方向逐场核对记录，忽略主机耗时与历史 500 ms 对照列，断言闹钟引信为 600 ms。正式包默认复核闹钟与双鱼，左右单侧需要上面的开发包。

```powershell
npm.cmd run test:replays --workspace boss-battle
npm.cmd run test:replays --workspace boss-battle -- singles
```

[闹钟 30 场](papulatus/STAGE3-RUNS.csv)、[单侧 60 场](pianus/STAGE4-RUNS.csv)、[双鱼 300 场](pianus/STAGE5-RUNS.csv) 均通关且逐项匹配。双鱼先左、先右各 25 个种子。五职业中位数均落在目标内，逐局为 237/250（94.8%），火毒有 13 局在 55.66–59.66 秒。独行客 50/50 通关。

| 职业 | 双鱼固定种子范围（秒） | 中位秒 | 60–180 秒 | 浏览器用时 | 在用峰值 B | 含缓存峰值 B |
|---|---:|---:|---:|---:|---:|---:|
| 龙骑士 | 60.40–95.30 | 75.05 | 50/50 | 01:36 | 89,004,428 | 182,272,336 |
| 拳手 | 60.18–100.26 | 74.96 | 50/50 | 01:37 | 93,359,236 | 206,802,124 |
| 冰雷 | 108.82–177.82 | 136.82 | 50/50 | 03:04 | 87,041,800 | 203,384,656 |
| 火毒 | 55.66–100.56 | 70.61 | 37/50 | 01:11 | 77,211,728 | 199,477,736 |
| 炎术士 | 65.02–113.22 | 83.72 | 50/50 | 01:04 | 93,340,148 | 199,466,004 |
| 独行客 | 29.98–56.68 | 39.73 | 只验通关 | 00:48 | 89,310,464 | 198,368,156 |

浏览器列取本轮 `BB_PAIR_SAMPLE=101` 的 6 局桌面 Chromium。另有横屏 844×390、DPR 2 模拟，独行客 00:31，最长帧间隔 151 ms，3 次超过 100 ms。6 局桌面最长 60 ms，补测中最长 96 ms。7 局均通过双血条、击败、回城与重进检查。

冰雷首次 03:04，随后用样本号 102、103、104 连续补测，分别为 **02:29、02:46、02:51**，均通关并回城重进。最终包 10 局在用峰值 94,475,000 B（90.10 MiB，冰雷），含缓存峰值 206,802,124 B（197.22 MiB，拳手）。 [G7](pianus/STAGE5.md) 的历史慢局仍保留。这里测的是渲染服务的解码资源，未测掌机实机、GPU 副本或整机内存。

`test:pair` 的双路压力测试单独计量。两路各有当前和准备动作时，在用最高 114,435,228 B。加上旧动作尾段后最高 123,053,908 B，含缓存最高 160,904,708 B。最多同时解码 2 项、排队 309 项。六职业结束时引用、在用、活动、排队和待解码预留均归零。按招替换的静态预算覆盖 784 × 6 种组合。

## 本轮回归

下表中的 Boss Battle 脚本在仓库根目录加 `--workspace boss-battle`。浏览器全战设置 `$env:BB_FULL_FIGHT='1'`，双鱼的 3 场补测分别设置 `$env:BB_PAIR_SAMPLE` 后运行 `node --test --test-name-pattern='ice-lightning' projects/boss-battle/test/pair.browser.test.mjs`。

| 范围 | 结果 |
|---|---|
| Boss Battle `test`、`test:boss`、`test:skills`、`test:skills:browser` | 194、5、3、1 项全部通过。原始素材和技能审计通过 |
| `test:shared`、`test:pair`、`test:pianus` | 62、27、34 项全部通过，含会话恢复、双路回复和召唤冲突 |
| `test:browser` | 9/9，含四扇门往返、甲板入侵、扎昆八臂和三段本体、回城重进、预加载超时重试 |
| `test:clock:browser`、`test:pair:browser` | 闹钟 2/2，龙骑士 01:29、独行客 00:38，均完成三段及重进。双鱼 7/7，另测冰雷 3 场 |
| 仓库 `test:skills`、`test:drops`、`test:drops:browser` | 12、18、2 项全部通过。法师 52 项、受击 12 项通过 |
| 离线与同源安装 | `test:menu:browser` 10/10，两款游戏分别往返 100 次，BB、WT 引用回到 1,114 和 1,328，退出均为 0。共存、更新、中断重试 1/1，交付契约 11/11 |
| 共享层 | 组件核对、类型检查通过。入口 35、渲染资源 36、内容 20、迁移 252、表现 305、运行时 613 项通过 |
| World Travel | `pwa:verify` 通过。会话 19、大地图素材 18、包 20、旅行 15 项通过。里程碑 93/93。`npm.cmd run test:source` 778/778，无跳过 |

## 首轮差异与复测

- 离线菜单首轮有一次 World Travel 重载仍为 `confirmed`，第二轮 Boss Battle 等待离线就绪超时，两轮各 9/10。两个产品的[离线测试](../../../../tests/helpers/reload-offline.mjs)现在同时断开浏览器网络和本地测试服务器，保留 `local` 状态及缓存断言。两次完整复跑都通过 10/10。
- World Travel 首轮来源回归通过 775/778。补齐[导入清单](../../../world-travel/test/game-entry.test.mjs)遗漏的两个掉落模块。[安装包测试](../../../world-travel/test/pwa-bundle.test.mjs)按实际压缩选项重新打包，核对发布脚本摘要并要求 Field 运行时代码贡献字节，解决压缩后函数改名导致的误报。
- 另一项为 M8.6 场景初始化超时。中途五路并发复跑通过 776/778，其中安装包测试进程在断言修正前已启动，另有一次四图投影 4,183.4 ms 超过 4,000 ms。两项和上述两个断言都使用本轮 11 组夹具串行复跑，4/4 通过。保留原时限，最后用仓库命令重跑全部 778 项通过。
- 首轮 `npm.cmd run test:runtime` 有 1 项水下地图投影超过 2,000 ms。单测为 729.4 ms。在相同夹具、相同阈值下执行 `npm.cmd run test:runtime -- --test-concurrency=3 test/adventure-runtime.test.mjs 'systems/adventure-map/test/*.test.mjs'`，613/613 通过，投影为 700.3 ms。最终来源回归中该项为 1,496.5 ms。

工作日志在仓库 `.work/bb-shared/premerge-d42b68230/`，浏览器与租约数据在产品 `.work/`，均留在本地。
