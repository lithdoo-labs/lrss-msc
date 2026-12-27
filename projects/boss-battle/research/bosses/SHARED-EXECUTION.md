# 公共能力开发与验收记录

## T01 · 规则索引

按[定案](CONFIRMED-RULES.md)分组。[任务表](SHARED-CAPABILITIES-TASKS.md#L174)列出完整责任项。来源读数、BB 规则和首测参数分别保存。以下是验收范围，逐项结果另记。

### 两场共用

| 规则 | 公共用例与责任项 |
|---|---|
| [Q1 单人训练](CONFIRMED-RULES.md#L7) | T01、T19、T24、T27 保留命中、MISS、保护与位移，无玩家死亡和击杀奖励。保留敛财、拾取、引爆 |
| [Q3 减速与驱散](CONFIRMED-RULES.md#L19) | T11–T15、T23–T24 只撤两种变身和冰破魔兽。隐身与敛财继续。先解除或拾取，再处理 North |
| [Q4 敌方自爆与免控](CONFIRMED-RULES.md#L51) | T09、T16–T19 每笔全段结清再判残血。免推拉、冻结和眩晕 |
| [Q11 条件首招](CONFIRMED-RULES.md#L200) | T11、T21–T22 首次检查一次，等待无消耗，就绪复查 |
| [Q12 躲避](CONFIRMED-RULES.md#L210) | T18–T19、T23 待爆可撤，释放后看一次实际覆盖。500 ms 为首测值 |
| [Q13 批量占位](CONFIRMED-RULES.md#L224) | T17、T21 起手整批预留槽与点，死亡撤回未释放批次 |
| [Q15 驱散后已起手攻击](CONFIRMED-RULES.md#L245) | T14–T15、T23 保留原方向、节点、占用与冷却。验证 740/760 ms 及重新按键 |
| [Q17 回城](CONFIRMED-RULES.md#L265) | T06、T10、T22、T24 受理前校验，受理即冻结。旧场准备失败恢复，新场接管后不倒退 |
| [Q19 资源失败](CONFIRMED-RULES.md#L293) | T11、T21–T22 组件内重试一次。本轮全部合格组最终失败才停该生命主动攻击。扎昆沿用单招失败停招 |

### 闹钟

| 规则 | 公共验收和关卡边界 |
|---|---|
| [Q2 触发](CONFIRMED-RULES.md#L13) | T02、T06、T24 验 2,000 + 1,700 ms。第 3 阶段接实际机关 |
| [Q5 生命周期](CONFIRMED-RULES.md#L75) | T05–T10 逐代激活、清场、退场完结计时。真实点位留给第 3 阶段 |
| [Q6 动作与移动](CONFIRMED-RULES.md#L99) | T03–T04、T07–T08、T11、T17、T20–T25 固定、地面与飞行，姿势和视觉分别检查。跳跃另跟踪 |
| [Q7 数值](CONFIRMED-RULES.md#L113) | T16、T18、T26 分别核对除数 1、100、40 和每段阈值。五职业时长与独行客可通关性在关卡期分列 |
| [Q16 缩壳](CONFIRMED-RULES.md#L255) | T08–T09、T26 无框不新增、不刷新、不补伤。原附毒沿原时钟到期，验证两种窗口 |

### 鱼王

| 规则 | 留到 G6、G7 的行为 |
|---|---|
| [Q8 双侧](CONFIRMED-RULES.md#L131) | 单杀留怪、双杀清场、最后退场判胜。公共层保留生命和父体归属 |
| [Q9 分类](CONFIRMED-RULES.md#L148) | 分目标按来源判 140/141。独行客分类待 G6 前确认。T01、T09、T27 固定旧场全物理 |
| [Q10 数值](CONFIRMED-RULES.md#L167) | 单鱼免疫、共冷却与跨侧治疗，公共层保留独立时钟和受益者除数 |
| [Q14 地面预警](CONFIRMED-RULES.md#L234) | 偏心、抽列、裁剪与有效框同源，保留扎昆旧场行为 |
| [Q18 魔免与附着](CONFIRMED-RULES.md#L276) | 已附周期和新增、刷新、交接分开测试，G6 单侧与 G7 双侧分别验收 |

## T01 · 同树输入与命令

2026-12-27 在独立工作树 `b1f5/adventure-island` 开始。HEAD、main、origin/main 均为 `fc046e4672d4e7e64b6ba87212ca5a6aab3c06c1`。开始时 Git 状态干净，子模块未初始化，17 个 WZ 是 LFS 指针，尚无 node_modules 和两产品的构建输出。从 `6190` 的同路径仅复制 44 份缺失的规则、调研档案和复测脚本，逐一校验 SHA-256，未覆盖已有文件。原 baseline.json 与跨树 308 项仅作历史索引。T01 的变化还包括本记录、[核验脚本](shared-evidence.mjs)和两个既有测试入口。未修改运行时代码、正式内容、锁文件或素材证据。

- 根目录为本工作树。只读来源 `$main` 指本机主目录。Loom gitlink 与实际检出均为 `64631a656ef753f27937b089770906d1a926bec0`，包版本 0.1.0-beta.9。Git LFS 3.7.1，Node 24.19.0，npm 11.17.0，TypeScript 5.9.2，esbuild 0.25.9，Playwright 1.63.0。
- Python 3.12.10，Pillow 12.3.0，Pillow zlib-ng 2.3.3，NumPy 2.5.3，PyCryptodome 4.6.0。wz-python 提交 `79344c95774a911adf93a4d43c67e5fc51fa6e76`，本树生成的 parser 视图含 23 个文件。
- World Travel 的 WZ 准入包含 6,493 个文件。6,322 个字节相同，130 个只有换行差异，11 个按审核顺序保留，6 个手工维护，24 个只在审核版本中。重新生成的 6,452 个文件与 41 个提交来源文件共同组成内容，7,068 个源视图文件核验一致。

### 准备与构建

从仓库根在 PowerShell 执行。在具备固定 LFS 对象和解析器的机器上，令 `$main` 指向本机来源仓库。子模块只使用该仓库的 Git 对象。构建日志在 `.work/bb-shared/T01/`，不随代码提交。

```powershell
git rev-parse HEAD main origin/main
git status --short --branch
git -c protocol.file.allow=always -c "submodule.loom-realm.url=$main/frameworks/loom-realm" submodule update --init --checkout -- frameworks/loom-realm
git submodule status
git lfs checkout 'source-assets/cms079/*.wz'
git lfs ls-files
npm.cmd ci --prefer-offline --no-audit --no-fund
npm.cmd ci --prefix frameworks/loom-realm --prefer-offline --no-audit --no-fund
npm.cmd run build:framework
node frameworks/loom-realm/node_modules/typescript/bin/tsc -p frameworks/loom-realm/apps/pwa/tsconfig.json
npm.cmd run build:components
$env:PYTHONUTF8='1'
$env:WZ_PYTHON_CHECKOUT="$main/.work/tools/wz-python"
npm.cmd run pwa:staging -- --no-cache
node projects/world-travel/scripts/source-build/test-env.mjs --out projects/world-travel/.work/source-build/out --check
npm.cmd run audit:skills --workspace boss-battle
npm.cmd run test:skills --workspace boss-battle
npm.cmd run test:boss --workspace boss-battle
npm.cmd run build --workspace boss-battle
node --max-old-space-size=6144 projects/boss-battle/research/bosses/shared-evidence.mjs
```

`test:boss` 自带 `audit:boss`。首次辅助构建在根安装后也执行了框架、组件构建，以上列出复现用的最终顺序。两项素材审计只依赖已生成的解析器，本次与完整来源后半程并行。核验脚本从各自的 staging 复查两产品内容，核对市场输入、源视图、Loom 与工作模块。运行时来源摘要按 build-report 的 runtimeInputs 顺序计算各文件 SHA-256，对路径和摘要二元组数组的 JSON 再取 SHA-256。

### 固定输入

- [旧场接收器](../../test/initialization.test.mjs)使用包内冰雷左肩键 2211003，玩家 (0,0) 向右，目标 (50,0)，外部时钟从 2,600 ms 起，45 个 20 ms 步，140 与 141 分别到 4,000 ms。每段固定 3,000。合法零伤不抽值，正伤抽一次。随机源从 42 开始。
- [扎昆会话](../../test/map-session-resume.test.mjs)在市场 x=673，30 拍后新按上，进入祭台 200 拍后在玩家位置放置首段残血本体。首段收到 ready=false，125 拍后新按 North，54 拍释放，退场 60 拍。第二段收到新令牌的 ready=true，等待 120 拍。模拟种子 42，接触结果与抖动使用独立流，初值均为 26415。该夹具只改变测试状态。
- [五图与配置](../../test/initialization.test.mjs)按六职业各跑五图。每组独立首发 0 或 8 拍，随后视口从 1000×700 变为 800×600，0 拍重绘。候选整树在发布前校验，提交后核对引用与战斗、物品、技能和入伤状态。原有职业、甲板五档、扎昆七档、设置与往返测试照常运行。

### 产物和运行入口

[本轮摘要](T01-evidence.json)包含两份锁文件、解析器、完整来源报告、市场输入、两产品包、BB 构建报告和 183 个运行时输入的 SHA-256。World Travel 完整无缓存构建耗时 1,296.2 秒，两个独立组包结果一致，11 份夹具齐全。两款 staging 均已与对应包核对。

| 核验项 | 实测 |
|---|---|
| World Travel 安装包 | 448,932,118 字节，`e5da54b37a71e554ec98acb939121e3d5d240352fd7429f1a57e99c5d99884e6` |
| BB 安装包 | 108,530,441 字节，2,771 条内容，3 个程序模块，`ff4e1beefb5cf8c800922d387b85dcf23a10ef77814fec034950aa3170bb5acb` |
| BB 宿主 | `subsystems/boss-map.mjs`，`sha256:f865c686cfac8e04af2b2c4a9ad4a47aee51b3155b1d6e1847ab10f3b113c969` |
| 来源 | [入口](../../systems/boss-map/subsystem.mjs)使用 [map-session](../../../shared/game-flow/map-session.mjs) 和 [game-session](../../systems/boss-map/game-session.mjs)，保留两个失败码。构建报告中无 World Travel 运行时代码和测试目录 |
| 怪物槽 | 自由市场 0，甲板 12，祭台 46，时间塔和洞穴各 0 |
| 安装及缓存 | 安装预算值 81,229,182 字节，其中音频 10,670,563 字节、非音频 70,558,619 字节。低于 72 MiB 非音频提示线。技能缓存 135,442,736 字节、751 个资源 |

### 回归命令

```powershell
npm.cmd run test:simulation
node --test projects/world-travel/systems/adventure-map/test/incoming-hit-state.test.mjs
$env:CMS_ACTOR_REAL_FSDB=(Resolve-Path projects/world-travel/.work/source-build/out/real-actor).Path
$env:M86_HANDOFF_BUNDLE=(Resolve-Path projects/world-travel/.work/source-build/out/fixtures/m86-package.json).Path
npm.cmd run test:presentation
node tools/verification/verify-original-runtime.mjs --test-name-pattern="DR-07 isolated packaged worker" test/adventure-runtime.test.mjs
node projects/boss-battle/research/bosses/baseline.mjs
node --test --test-isolation=none --test-reporter=tap projects/boss-battle/test/map-session-resume.test.mjs tests/regression/game-flow.test.mjs
npm.cmd test --workspace boss-battle
npm.cmd run test:drops
npm.cmd run test:skills
npm.cmd run test:skills:browser --workspace boss-battle
npm.cmd run test:drops:browser
$env:BB_FULL_FIGHT='1'
npm.cmd run test:browser --workspace boss-battle
```

### 已复现的对照

原调研脚本用本轮安装包实走 FH6。冰雷位于 (−524.335, −584)，左肩键落雷枪第 45 拍在 140 下为 0，在 141 下为 3,000。机关按原采样器在 1,699 ms 为过渡帧 14，1,700 ms 为终态帧 15。直接把未归一化的缺省飞行修正与恢复值传入旧函数会得到 NaN，显式填 0 后位置为 (−410.24, −390.76)、恢复为 0。它是 T04、T07、T16 的输入反例。未向正式地图加入战斗。

环境差异单列。首次从仓库根直接执行 test-env.mjs 时未带 --out，默认查找了根目录下的报告。指定 World Travel 输出后通过。首次 test:drops 早于 BB 安装包生成，drop-hosts 读文件失败。首次表现测试缺角色夹具跳过 3 项，指定本轮夹具重跑通过 305/305。共享迁移 251/251，原版运行时 610 项通过、1 项待夹具，指定本轮交接包单独补跑该项通过。入伤 10/10，怪物内容 2/2，技能内容 3/3。技能素材含 77 张图和 6 个动作。会话与共享流程 42/42，测试中扎昆首段停招仍有两次接触，第二段按新令牌成功起手。

### 六职业与客户端结果

初始化和设置 125/125。甲板数量 1、2、4、8、12，祭台除数 500、250、100、40、12、3、1，八臂和三阶段、装备切换、配置存取与四组往返均通过。首次新增的重绘夹具误用 700×1000 物理尺寸，超出逻辑视口上限，改用 800×600 复跑。原有断言和产品限制不变。60 次独立首发和 60 次重绘均通过，表中为场景根的直接子节点数。甲板取 12 槽，各图无测试掉落批次。

| 职业 | 市场 | 甲板 | 祭台 | 时间塔 | 洞穴 |
|---|---:|---:|---:|---:|---:|
| 龙骑士 | 150 | 101 | 338 | 47 | 68 |
| 拳手 | 174 | 125 | 362 | 71 | 92 |
| 冰雷 | 157 | 108 | 345 | 54 | 75 |
| 火毒 | 206 | 157 | 394 | 103 | 124 |
| 炎术士 | 223 | 174 | 411 | 120 | 141 |
| 独行客 | 155 | 141 | 378 | 52 | 73 |

双产品技能实战 12/12，枪系双向动作与特效浏览器 1/1，掉落与拾取 18/18。双产品掉落浏览器首次 BB 通过，World Travel 在市场切换职业后向右行走的 4 秒等待超时（drop-scenes.browser.test.mjs 第 76 行）。未改产品、测试、参数和超时值，两产品从上述安装包重新生成预览并重跑，2/2 通过。保留此偶发失败记录。覆盖键盘 C、手柄 West、换装保留、暂停旧键、持续图标、拾取、引爆和跨图清理。

### T01 通过

Chromium 153.0.8010.12 完整模式 8/8，`acceptance.json` 的 errors 为空。实战覆盖甲板双击杀、八臂、三段首攻、退场、胜利、回城、重进，另含 12 只同场、技能、设置、离线、存储故障、预加载重试与租约释放。首次进入甲板、祭台、时间塔和洞穴分别耗时 2,200、5,712、855、783 ms，祭台重进 2,101 ms。祭台进入、胜利、重进各保留 1,220 项图像引用，五次回市场均回到 373 项。12 只甲板样本帧间隔 p95 为 16.8 ms。这些数据只描述本次桌面运行。

以上使用同一轮安装包。T01 只确认主线行为与定案索引。旧行为反例继续由原任务负责，未实施新关卡。

## T02　同宿主重放

在 T01 提交 `3c44d5f24` 上用 `node --test --test-name-pattern=T02 projects/boss-battle/test/initialization.test.mjs`，4/4。夹具只在 test 下，场景复用祭台资源，动作、回复、区域与两池输入见 shared-replay.mjs。记录每次提交的时间、输入、回复、完整怪物状态、入伤上下文、游标、反馈、财物、技能和通知计数。逐拍模式为对照。旧场最终失败沿用 T01 的真实地图会话输入。故障由测试调用方显式重放。

连续两拍接触 200、99 只消耗首值，保护 1,480→1,460。拒绝、重走前缀与 8 拍合并相同。克隆与只建接触对象均丢失归属，误重建则多中 99。拳手在第 4 拍输入得 100 / 3,130 ms，提前到第 1 拍得 160 / 3,070 ms。独行客发声异常保留提交。初测空物品的时钟为 0，改为隔离场有一件财物后 11 拍为 220 ms，序号 1。机关 1,699 / 1,700 ms 过界。旧键同拍复用、旧回复允许字符串仍作为反例，分别由 T05 和 T22 处理。未改正式登记。

## T12　共享减速策略

`node --test tests/regression/avatar-configuration.test.mjs` 11/11，设置上述 M86_HANDOFF_BUNDLE 后 `npm.cmd run test:simulation` 252/252 + 611/611，均无跳过。新增 slow 仅接受有限正数且不大于 1，旧五类参数不变。验证 980 / 1,000 ms 解除、5,000 ms 续期、14,980 / 15,000 ms 到期、眩晕与封印独立时钟。140% × 0.8 在基础 125 的地面为 140 px/s，跳跃初速不变。未接入产品技能。

## T03–T05　构建、模板和身份

`node --test --test-name-pattern='T0[2-5]|mixed formation|incoming feedback' projects/boss-battle/test/initialization.test.mjs` 9/9。新登记路径的五图 `npm.cmd run build --workspace boss-battle` 成功，2,771 条内容，3 个可执行项，非音频 70,560,049 字节。此为过程构建，最终候选需再建。只登记甲板 12 槽与祭台 46 槽。8 槽隔离场、甲板均扩展为 42 个独行客输出位。来源准入独立验证机关链、姿势与绑定、等级与子模板、帧缺失许可、哈希、数值和只含 hit 的攻击。新槽能力显式声明。第 53 场同槽同出生时间替换，5 类旧锁均未抽伤害，区域键已区分，旧场保持原键。

## T06–T10　顺序生命与最终结算

以 48846c5de 为前置，使用 T03 过程安装内容和本树源码宿主。运行 `npm.cmd test --workspace boss-battle` 141/141，`node --test --test-isolation=none --test-reporter=tap projects/boss-battle/test/map-session-resume.test.mjs tests/regression/game-flow.test.mjs` 43/43，`npm.cmd run test:drops` 18/18。T06 测 3,700 ms 激活与 1,200 / 1,140 / 840 ms 退场，6,880 ms 停表，回城遮罩期间不走拍，准备失败只走下一拍。T07 覆盖 1.2 px、墙、边界、缺支撑、飞行和换层整树。T08 首次按键在第 50 / 51 / 52 拍，左转光速拳分别受理、拒绝、受理，受理后走一拍冷却余 3,210 ms。T09 主线三键抽值 82 / 52 / 99，3,500 ms 周期 0 / 1 / 0。两种区域单区到期回收，重叠交接在 40,000 ms 剩 500 ms，40,500 ms 一次。9+1 共 10 个事件。T10 初始源 42，入伤 200、99。40 拍后每 160 拍首拍 North，三次扣血、三次退场分别拒绝。单拍与最多 8 拍以及从合法初态重走前缀比较最终快照、请求与声音。资源、召唤、驱散的实装故障继续随各自任务测。

## T11、T13–T19　技能、召唤和入伤

前置 d03a1e01e 与 T12。沿用 T03 过程包，`npm.cmd test --workspace boss-battle` 152/152，`node --test projects/world-travel/systems/adventure-map/test/incoming-hit-state.test.mjs` 12/12。T11 首次选招、同姿势独立消耗，0 / 810 对应 20 / 820 ms。T13 真实宿主地面 140 px/s，West 满 1 秒保持不触发，新按与 North 同拍解除，龙咆哮首拍剩 1,980 ms。T14 740 / 760 ms 拒绝并重放，方向、14 px 跨步、六段与 2,440 ms 占用一致，超级变身八段含零时首击。T15 200 / 4,100 / 4,120 / 4,140 ms 驱散，召唤请求 0 / 0 / 1 / 1。T16 总量 285,750，治疗端点 300 / 400，满血跳过，100/2 只强化自身。T17 三槽或三点不扣费，四槽四点保留整批至 100 ms 释放，拒绝和父死撤销可重现。T18 余血 5,001 / 5,000 / 4,999 / 1 / 0 及完整多段分开判定，横纵 28 / 24 含边界。T19 400 / 500 / 600 ms，提前 20 ms 清场撤销，正常释放、拒绝再放与受保护次拍只有一次入伤。旧生命已释放区域和新普攻同序按代次比较，0 与 200 端点通过。

## T20–T26　按招准备、表现与交接

前置 76a0f45cc。用 T03 过程包和本树源码隔离验证。命令均从本树根目录运行。原始日志在本树 .work/bb-shared 对应编号下。

- T20、T21 使用 `node --test --test-name-pattern='T20|T21|T11|T10|T02 legacy' projects/boss-battle/test/initialization.test.mjs`，5/5。复用模板准备不污染基础身体。测旧成功迟到、失败重选、就绪失效和全部失败。
- T22 使用 `node --test projects/boss-battle/test/core-preload.browser.test.mjs`。Chromium 中两轮真实 30 秒超时约 60.4 秒。损坏图片首次断言误把两次 acquire 当成两次读取，改用资源服务计数后证实只读一次缓存，瞬时失败重读两次。引用依次为 1、0、0。会话暂停收到畸形回复与两类相反顺序的冲突终态，首次有效回复为准。
- T23 使用 `node --test --test-name-pattern='T2[013]|T14' projects/boss-battle/test/initialization.test.mjs`，6/6。八拍首末触发各有一次可见提交。八点共用一轨但位置和抽样独立。
- T24 使用 `node --test --test-name-pattern='music|T24|standalone HUD' src/presentation/components/ms-audio/test/audio.test.mjs projects/boss-battle/test/hud.browser.test.mjs projects/boss-battle/test/initialization.test.mjs`，6/6。10 种尺寸和 C 提示。真实媒体元素静音播放成功、读取失败、模拟拒播与旧异步请求迟到分开验证。
- T25、T26 使用 `node --test --test-name-pattern='T25|T26' projects/boss-battle/test/initialization.test.mjs projects/boss-battle/test/boss-content.test.mjs`，4/4。静态分析 54 种地图、职业和数量组合，过程包资源并集最大 261,271,176 字节，服务上限 268,435,456。动态引用另测。见 [G5 交接](SHARED-G5.md)。

## T27　联合反例与候选修正

从 baf163fc0 开始重建 World Travel。等待来源时，用同树过程包在源码宿主复测。T10 / T23 故障注入发现附加轨沿用了已提交数组，且无主动技能的样例不回收过期轨。改成独立的本拍列表并校验无轨、一轨、五轨的伤害、位移与游标。待爆即撤图标和旧计划。首轮 480 ms 的释放样例提前了两个模拟步，改按 620 减 480 安排金钱炸弹起手到引爆的间隔。命令 `node --test --test-name-pattern='T27|T23|T1[6789]' projects/boss-battle/test/initialization.test.mjs`，14/14。随后补充附加轨、技能图标、标记的来源核对和缺图反例。

资源诊断起初将角色图集裁片当作整页，触发真实尺寸拒绝。改按已安装 PNG 尺寸并核对覆盖。保留整张市场提前并入祭台和候选招式触发 RESOURCE_LIMIT 的负例。正常切换沿用 travel 的两段处理，预检只核对内容版本，替换旧场后才解码新场。另用独立持有者保留退出特效进行压力对照。未调整资源上限。分职业结果由 `node --test projects/boss-battle/test/shared-leases.browser.test.mjs` 输出到项目 .work/shared-leases.json。

### T27　分轮输入与故障定位

联合场沿用 T02 的 20 ms 源码宿主，隔离局初始随机源 42，入伤结果序列 200、99、50、0。每轮先按单拍对照，再在按键、回复或人工故障处拆批，每批最多八拍。comparePublications 会核对最终状态、请求列表和声音，拒绝时先核对上一快照与原入伤对象，再由调用方重走该批。

- 出生与拾取用场景 64 的第 1,000 ms。West 和 North 同拍左转，21 件本人财物、1 件已预留、1 件他人。分别拾取和清封印，均预留 20 件。目标入壳后第 620 ms 无目标结算，660 ms 原物品分别爆炸，音效一次。起手、620 和 660 ms 拒绝后重放，blastSeed 均为 1304619250。另验两件财物、封印 980 / 1000 ms、自然到期、敛财尚余 20 / 40 ms。
- 回旋斩强制敛财成功。1 HP 和 16000 HP 合成输入，固定单段 2000，完整六段后分别直杀和待爆。各产 6 件，chanceSeed / artSeed / scatterSeed 为 3994406513 / 4019195804 / 3819594467。物免或同槽同拍换代不抽取。控件左转落叶斩用 FH136 (462,−266)，经合法跨平台点落地，入壳则不受理。回旋斩允许空挥。光速拳六击分别复查，740 / 760 ms 驱散及第 120 拍跨结束点拒绝后重放。
- 清场测试在金钱炸弹起手后 140 或 120 ms 用两笔 3000+3000 和 4000 触发并取消后笔。620 ms 打倒父体。第 480 ms 撤销待爆，第 500 ms 已释放事件仍可选中。隐身下命中余 1480 ms 保护，横向冲量 −270，离开范围无入伤。两种顺序的父子同笔也各结清一次。受击声另验原事件位置、无声缺省与后继隔离。
- 末段余一拍时会话注入读取失败、替换拒绝、接管后目标渲染失败与重试。已胜利和未胜利分轮。零拍重绘和 160 ms 积压未被计入。图标发送失败独立警告，目标场继续走拍，未触发重读。直接战斗发布异常的生产路径仍走会话 fail，宿主测试的显式重放不表示线上自动恢复。
- 9 批各 59 件为合成压力。30 行加两组各 6 行，实际总伤害 10200，另有一个入伤位。拾取在接触冲量之前，700 ms 归身。加速空闲时间，所有批次由正式宿主逐批跨越 180 秒到期点。最初在宿主外直接移除到期项的输入绕过了渲染树比较，已改为每组只快进到截止前一拍。667 个子节点回到 136 个。该用例耗时含完整候选树校验，不代表设备帧率。
- 同姿势两池在 218501 / 218500 复核资格。预留不重复、父死撤销同拍未生成批次，已落地者保留或按指定策略清理。最初只杀一只时仍有三只存活，不能重召整批。改为四只同拍全部归零后，840 ms 仍占位，860 ms 四槽才全部空闲。4 个自身图标共享图像，按生命退场或在 30 秒到期。

### T27　第一轮候选与修正

C1 的 World Travel 从 baf163fc0 开始构建，BB 的核验时点为 b6b6f5062。两产品摘要分别为 `3cb41ec47c6788b7ca11f61fc62d84e0befb2d6c921e26ae85bc71160a0af019` 和 `dd499706e7c35abc4305c92d5b720a98d16788b1e31612f640262740292fa653`。World Travel 1064.1 秒，11 份来源就绪，BB 152.9 秒。会话和共享流程 48/48、根目录掉落 18/18、两产品技能 12/12、职业浏览器 1/1、租约 1/1、两产品掉落浏览器 2/2。完整浏览器 9/9，Chromium 153.0.8010.12，五图和祭台全程 599016.8 ms，21 份快照，0 页错误。此轮不作最终放行依据。

1. 跨产品核对发现 WT 在 BB 编译组件前取入旧 ms-audio.browser.js，SHA-256 为 c4609db510b33f3b31b9018a54ac030e40bf563991e110c03cdb7f1a60c9a66e。用本树源码生成跟踪文件并纳入 b6b6f5062。C2 从该提交重新执行完整来源，加入双包逐字节核对。
2. BB 176/177。旧祭台按招组序列化时先写普攻，原测试要求先写技能姿势。选招仍按模板普攻和技能绑定的顺序。666db426a 恢复原写入顺序，未修改原断言。C1 包复测仍可复现，待 C2 验收。
3. 对同名准备计划加查同模板两个槽各自替换、越界 4000、同拍死亡、缺合法点和重放。按组记录失败，按绑定记录失效原因。另测两种区域第二片移位 500、改技能、同拍换代，均不能续接。
4. 游戏会话中 West、North 同拍，开菜单前推进 600 ms、回城前推进 640 ms。暂停和冻结均收 true 再 false，重绘 0 拍。恢复只扣 5 MP、只起手一次，660 ms 预留财物爆炸，700 ms 后拾取回收。离图回复无效。命令 `node --test --test-name-pattern='T27' projects/boss-battle/test/map-session-resume.test.mjs`，7/7。
5. 同名攻击相隔 100 ms，主轨 60/120/120 ms、附加轨 300 ms。第二次起手发布被拒后重放，两条旧轨在原坐标，第三条尾轨出现后按各自时钟回收。单帧首次用 elapsed-ms 断言时，MSC 在同一采样帧保留 80 ms。换用三帧后新轨帧 0、旧轨帧 1，随后尾轨帧 2。没有禁用 MSC 采样优化。命令 `node --test --test-name-pattern='T2[0137]|T1[45789]|T07' projects/boss-battle/test/initialization.test.mjs`，34/34。

- 补测 `node --test --test-name-pattern='T27 dispelled Fist|T27 seal or stun' projects/boss-battle/test/initialization.test.mjs`，2/2。740 / 760 ms 两组各在前方 7 px 设墙、切断目标支撑，拒绝一次后重放，无穿墙、无补跨步。拳手与冰雷分别同拍受驱散加封印或眩晕，次拍重复驱散不重置异常，1,000 ms 解除不会恢复变身或魔兽。
