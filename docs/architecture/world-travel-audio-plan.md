# World Travel 音乐与音效改造计划

**状态**　2026-12-15 已接入正式 World Travel 构建。下方记录实施结果，后续章节保留基于 `44834aba2` 的原始设计、预算对比与验收目标。实施细节以本节及源码为准。

### 实施结果

**验收范围**　为让本地构建和 CI 持续覆盖完整音频链路，当前正式构建入口已默认使用 full 和压缩地图。此选择提前于原计划的移动端性能验收。P6 尚未完成，发布前需在目标设备上对照明文版测量首屏、换图 P95、长期内存与音频恢复。可用 `WORLD_TRAVEL_AUDIO=off` 重建明文对照包。

- [最终包组装](../../projects/world-travel/scripts/test-hub/build.mjs)在完成 M9 地图和 NPC 校验后才加入 [音频目录](../../projects/world-travel/scripts/test-hub/audio-content.mjs)、声音及第九份浏览器脚本。旧基线的八脚本清单保持兼容。正式 source-build 默认开启 full，构建参数见 [World Travel 说明](../../projects/world-travel/README.md)。
- [提取器](../../projects/world-travel/scripts/test-hub/extract-audio.py)按实际模板动作选材。180 图共 16 首原曲，另有 165 个去重短音效，包含可确认的怪物技能起手。3 首超过 2 MiB 的原曲按字节分段，共 184 条声音资源。MSC 在播放前拼接并核对全曲 SHA-256，避开固定版本安装器对长 Base64 的正则栈溢出。没有重编码。
- 共有 19 个明确静音的模板动作。13 项缺样本（含 `8220001/Skill2`），5 项为 `9410051` 的失效引用，1 项为格式不支持的 `8141300/Die`。`8140600`、`8141300` 使用实际存在的小写 `skill1`。未给接触、毒雾、跳跃、传送或 UI 猜配音源。
- 原版对照已验证 7,669 条游戏内容解压后一致，两个版本均通过三城往返、失败重试和按住方向键施放技能。Battle 和同源双产品安装、更新中断及重试共 23 项测试通过。
- [字段编码](../../projects/world-travel/scripts/test-hub/field-codec.mjs)只作用于最终包。181 条记录从 91,475,333 字节降至 11,568,402 字节。含音频的安装预算为 204,324,909 字节，7,863 条 Content。旧版未压缩对象继续由同一读取入口处理。
- Chromium 已验证 181 个独立音源可解码且包含非静音采样。按 48 kHz 实际解码结果计算，短音效单图最大 6,148,972 字节，两图集合最大 9,072,980 字节。这是 AudioBuffer 采样大小，不含媒体元素、浏览器和图像开销。
- [场景](../../projects/world-travel/systems/adventure-map/presentation/audio/scene-audio.mjs)与[战斗](../../projects/world-travel/systems/adventure-map/presentation/audio/combat-audio.mjs)适配器负责产品语义。已验证三城换歌、同曲往返复用媒体元素、三项玩家技能和实际命中。Android 真机、长期内存趋势、跨平台压缩字节一致性和移动端 P95 仍需单独测量。

## 1. 结论与交付范围

复用 Boss Battle 的音频播放链路。MSC 新增一组无状态的渲染节点与事件构造函数，两个产品各自解释地图和战斗事实。保留现有 `ms-audio-mixer`、`ms-audio` 的浏览器实现与 `domain.emit` 协议。首版无需修改 LoomRealm、LRSS 公共接口或游戏规则。

**首个完整版本**交付正式路线全部地图的离线 BGM、同曲跨图续播、换曲和退出清理，以及有明确音源的玩家技能、普通怪物攻击、怪物受击与死亡、普通攻击命中玩家的音效。交付物还包括缺音清单、安装与解码预算、双产品回归证据。缺少原始样本的动作明确标注静音。

**后续扩展**包括跳跃、传送、怪物主动技能、接触与毒雾受伤和已有 UI 操作。按事件与资源证据分别准入。音量设置界面、淡入淡出、左右声像和在线资源服务另行评估。首版沿用 Battle 的距离增益计算，不额外改变左右声像。

**关键约束**是 256 MiB 离线安装上限。建议先独立验证 Travel 地图记录无损压缩，再加入原始 MP3。仅将音频延迟到进图时解码无法减少安装占用。

| 变更 | 归属 | 验收依据 |
| --- | --- | --- |
| 播放、解锁、解码与释放 | 现有 MSC 浏览器组件 | 组件测试、真实浏览器播放与资源计数 |
| 节点构建、播放事件、距离衰减 | MSC 内部纯函数 | Battle 原有输出和音量曲线保持一致 |
| 地图存储格式、音频提取、资源索引 | Travel 构建与读取层 | 逐字节还原、原始摘要、预算、完整安装 |
| 同曲策略、场景提交、音效语义 | 两个产品分别持有 | 换图、事件顺序、失败重试及逻辑轨迹 |
| 伤害、随机数、技能时序、地图就绪 | 维持现有实现 | 有声与静音逻辑轨迹完全一致 |

## 2. 基线与可行性

### 2.1 核对方法和实测值

读取 `projects/world-travel/.work/source-build/out/source-build.json` 的 `steps.product`。本地 `dist/adventure-island-installation-bundle.json` 的 SHA-256 为 `ecf8b7062fdf4d46bc0c0269599f5551f4ecf167a3248af1568ed36db43a70c2`，与报告的 `payloadSha256` 相符。本次使用已有产物，未重跑冷构建。报告中的历史工作目录和当前 staging 不能当成同一份文件。实施前以新构建的摘要和成本更新本节快照。

[最终组合脚本](../../projects/world-travel/scripts/test-hub/build.mjs)先生成 123 图，完整构建传入 `heliosRoot` 后覆盖 `222020100` 并扩展到 **180 图**。安装包有 180 条 `map<ID>` 和一条 `bootstrap`。按最终 ID 集合统计，避免沿用历史 README 的 123 图或重复计算自由市场。

| 项目 | 实测或推算 | 含义 |
| --- | ---: | --- |
| Content 条目 | 7,677 / 8,192 | 可增 515 条，另有两个可执行模块 |
| 保守安装字节 | 255,212,419 / 268,435,456 | 剩余 13,223,037 字节 |
| 原始 BGM | 180 图，16 首，28,167,420 字节 | 解析 180 个 `info.bgm`，16 个不同 SHA-256 |
| 原包直接加入 BGM | 超出 14,944,383 字节 | 尚未计脚本、索引和短音效 |
| FieldPlan 记录 | 181 条，91,475,333 字节 | 最大单条 1,271,978 字节 |
| 压缩样本 | 11,568,389 字节 | 含拟议 JSON 外层，逐条还原结果 181/181 相同 |
| 压缩后安装量估算 | 175,305,475 字节 | 对内存中的替换样本调用原预算函数 |
| 再加 16 首原曲 | 203,472,895 字节 | 尚余 64,962,561 字节，未计新增代码、索引和短音效 |

预算以 [assertInstallationBudget](../../projects/world-travel/scripts/pwa/assert-installation-budget.mjs) 及 [安装器上限](../../frameworks/loom-realm/apps/pwa/src/installation-limits.mjs)为准。按解开包外层 Base64 后的内容长度计费，另计入口、启动清单和可执行源码。单对象上限 64 MiB。HTTP 压缩、下载文件大小、图片 RGBA 与音频 PCM 各自计量。

### 2.2 音源抽查与例外

用仓库固定解析器和 [fixed_source](../../projects/shared/avatar-presets/extract_presets.py) 校验 `Map.wz` 与 `Sound.wz` 摘要，执行 `resolve_uol`、`sound_bytes` 与 `sound_ext`。首轮按最终地图模板扫描，未做逐条浏览器解码，以下数字是候选集。

- 82 个怪物模板中有 76 个直接找到同名声音目录。扫描 Attack、CharDam、Damage、Die 和大小写不同的 Skill 系列，233 条识别为 MP3，按字节摘要得到 163 个样本，共 653,433 字节。实际打包还需按可达动作、召唤模板和绑定规则过滤。
- 玩家实际绑定为 [5121003、5121004、5121005](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs)。三条 `Skill.img/<id>/Use` 均可提取，合计 31,466 字节。与上述候选合并为 166 个样本，684,899 字节。按 16 首曲、166 个短音效、一条索引和一份脚本估算为 7,861 条，最终以实际去重和构建报告为准。
- `9300101`、`9500200` 至 `9500204` 缺同名目录。先核对原始链接与别名，禁止按相邻 ID 或外观自行替代。`9410051` 的 CharDam1、Attack1、Damage、Skill1、Die 五条引用在当前解析器下悬空。`8141300/Die` 的 189,928 字节被识别为 bin，不能直接标成 MP3。
- `Game.img` 有 Jump、Portal 和 Portal2。存在音源不能确定触发条件。跳跃样本仅 390 字节，需要解码与听测再决定是否纳入。

每次构建产出覆盖表，逐行记录地图或模板、动作、原始路径、链接链路、目标键、源与成品摘要、格式、长度、准入状态和原因。已审定的静音例外要有精确 ID 与动作。新增音源缺失、摘要漂移、冲突、未审定格式或已配置引用悬空均使正式构建失败。运行时单个音源损坏只影响该音源。

## 3. 现有架构及拟议边界

### 3.1 Battle 的实际接法

1. [地图提取](../../projects/boss-battle/scripts/extract-maps.py)、[玩家技能提取](../../projects/shared/avatar-presets/extract_presets.py)和[怪物提取](../../projects/boss-battle/scripts/extract_boss.py)读取固定资源。[map-input](../../projects/boss-battle/scripts/map-input.mjs) 按曲目生成 `resource.Sound` 引用。[content](../../projects/boss-battle/scripts/content.mjs) 独立装配声音和图像。
2. [sceneAudio](../../projects/boss-battle/systems/boss-map/audio.mjs) 构建固定 mixer，按场景为音乐、角色、技能和每个 Boss 槽创建播放器。[sceneRoots](../../projects/boss-battle/systems/boss-map/subsystem.mjs) 把 mixer 和 viewport 放在同一渲染域，技能图片资源也有自己的根节点。
3. [runtime](../../projects/boss-battle/systems/boss-map/runtime.mjs) 在候选阶段收集声音，发布与状态安装成功后才逐条投递。BGM 随渲染状态恢复，一次性事件不保存进状态。
4. 保留 Battle 的五图、四项技能、船战专用 `Bgm04/ArabPirate` 覆盖、怪物槽位、播放顺序和跨图重启策略。Travel 不继承船战覆盖。两者运行时不互相导入。

### 3.2 MSC 需要增加的最小接口

在 [ms-audio/src](../../src/presentation/components/ms-audio/src/) 新增下列内部 ESM，Worker 通过相对路径导入。组件入口、标签、资源协议和根包导出保持兼容。

| 拟议模块 | 函数 | 约束 |
| --- | --- | --- |
| `scene-audio.mjs` | `audioMixer({key, volume, groups, children})`、`trackPlayer({key, group, track, loop})`、`clipPlayer({key, group, clips, maxVoices})` | 纯函数，稳定输出字段与键序，校验重复 key、分组与互斥的 track/clips。仅生成普通 RenderNode |
| `audio-event.mjs` | `playCue({targetKey, clip, eventId, volume})` | 返回 `{targetKey, name:'play', data:{clip, eventId, volume}}`。调用方决定事件身份和提交时机 |
| `spatial-gain.mjs` | `combatVolume(source, listener)`、`combatGain(source, listener)` | 原样搬运 Battle 距离阈值、截断与增益换算。保留 100、499、−499、1,200 像素等回归点，增加边界值与非水平距离 |

Battle 的 `audio.mjs` 继续提供原调用接口，保留业务判断。测试先冻结其节点与事件输出，再替换实现。首版接口不持有活动地图、计时器、DOM、文件系统或全局事件队列。音频引用校验与 Node 打包工具按 [Content 分层](m5-content-plan.md)隔离。只有两端确实复用的逻辑才提取，WZ 产品选材留在脚本层。

[ms-audio 播放约定](../../src/presentation/components/ms-audio/README.md)已覆盖分组增益、限幅、激活重试、后台暂停、并发限制、解码引用计数及播放器内最近 256 个事件去重。保留旧 [ms-field-music](../../src/presentation/components/ms-field/src/ms-field-music.mjs) 的注册和兼容测试，两个产品的新场景均不创建它。删除旧组件需要另做消费者审计。

### 3.3 执行顺序

```text
WZ 与最终地图列表 → 构建音频索引、去重 MP3 → 安装包校验
                                         ↓
Travel 宿主读取索引 → 根据地图和模板构造播放器 → 与视口一起提交
                                         ↓
游戏逻辑事实 → 本次提交的候选事件 → 提交成功 → domain.emit → MSC 播放
                               └→ 提交失败 → 丢弃，随业务重算
```

## 4. 安装容量与内容构建

### 4.1 先验证地图记录的无损存储

这是 Travel 内部改造，单独提交、单独验收。候选方案保留数据库路径、命名空间、键、JSON MIME 与 FieldPlan 业务对象，只改变正式安装包中记录的存储外层。**现有直接读取 `record.value.root` 的代码需要适配。** 先上线双格式读取和验证，再切换写入。冻结 M8.6、M8.7 基线和原始 Free Market 审核输入保持原样。

1. 在 [test-hub/build.mjs](../../projects/world-travel/scripts/test-hub/build.mjs) 完成路由、走廊、图像、技能、NPC 和原计划验证后，对最终 `struct.AdventureFieldPlan` 的原始 UTF-8 字节逐条编码。拟议外层为 `{format:'field-gzip-v1', mapId, bytes, sha256, body}`。其中 body 为 gzip 的 Base64，sha256 为原记录的 64 位十六进制摘要。再沿用 Content JSON 记录的正常外层编码。清单、音频、位图和可执行模块不走该编码。
2. Node 写入端固定压缩器实现、版本、级别和头字段，禁止时间戳、文件名与绝对路径进入产物。对每条执行解压、长度和原字节摘要比对。比较两次组合及 CI/本地字节。如同参数跨平台输出不同，固定工具链后再启用。
3. 拟增加 `systems/adventure-map/map/field-record.mjs` 作为 Worker 读取入口，识别旧明文和精确版本标记。校验 mapId、键、压缩长度与解压上限，流式计数并检查取消信号，核对摘要后解析 JSON。未知版本或损坏内容按地图错误处理。Node 端提供等价读写辅助函数，两个实现共享样本。生产 Worker 不引入 Node 内置库。
4. [首次进入](../../projects/world-travel/systems/adventure-map/subsystem.mjs)在访问 bootstrap 字段前解包。[跨图预读](../../projects/world-travel/systems/adventure-map/portal/host/portal-runtime-bridge.mjs)在读取 `mobPlan.formatVersion`、准备技能和 `validateFieldPlan` 前解包。保留 NPC 准备、信号、generation 和 travelToken 校验。失败走现有取消或目标无效路径。不能只改 [prepareAdventureField](../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs)，跨图有独立入口。
5. 盘点所有直接解码最终包的消费者。至少包括 `scripts/test-hub/{verify,verify-flow-fields,audit-costs,validate-pwa}.mjs`、`scripts/m9/verify-browser.mjs`、`scripts/pwa/verify-helios-trip.mjs`、逻辑宿主夹具和测试工具。需要修改起点的探针先解包再重新封装，禁止修改摘要后继续复用旧包装。历史脚本若仅读冻结基线则保持原样。
6. [完整构建](../../projects/world-travel/scripts/source-build/build.mjs)的 payload-only、staging、第二次确定性组合及 verify 共用相同策略。实际安装字节按压缩外层计算，校验、图像预算和地图逻辑按展开后的对象计算。旧包由新读取器验证，旧 Worker 与新格式不得混装。

**验证依据。** 本次在 Node 24.19.0 内存中用 `gzipSync(bytes,{level:6})` 生成上述五字段 JSON，以 `DecompressionStream('gzip')` 还原全部记录并比较原字节。只验证了 Node 环境的格式和容量。落地前必须在实际 PWA Worker、目标 Android WebView/TWA 及适用的 Hostra 环境验证 API、取消、耗时和峰值内存。若原生解压不可用，先验证固定版本的浏览器兼容解码器与依赖边界。若格式兼容性或性能未通过，保留明文，暂停全曲发布，继续小范围验证。

**备选评估。** 仅去除 FieldPlan 内重复的 mobPlan 与 npcPlan，理论可回收 15,626,071 字节，尚未扣除新引用与读取成本。扣去 BGM 缺口后只剩 681,688 字节，低于本次 684,899 字节的技能与怪物候选总量，且 NPC 仍需现有准备流程。单纯降低音频码率需要另做音质验收。远端音源改变离线能力。首选压缩方案通过前，不增加安装上限，不删图或替换原曲。

### 4.2 让音频进入实际发布链路

| 改动位置 | 实施内容 |
| --- | --- |
| [source-build/generate.py](../../projects/world-travel/scripts/source-build/generate.py)、[source-view.mjs](../../projects/world-travel/scripts/source-build/source-view.mjs) | 现有归档清单未覆盖 Sound.wz。新增独立音频阶段，在 `scripts/wz_fsdb/` 放提取脚本，使用配置的 WZ 根和固定解析器。将归档摘要、解析器、脚本、规则与最终选择集纳入缓存键。单独验证 Sound.wz，不把它混入历史 FSDB 对照 |
| [source-build/build.mjs](../../projects/world-travel/scripts/source-build/build.mjs) | 先获取最终地图与模板清单，再生成音频目录。经校验的音频输出放在构建工作目录，供两次打包共享。源视图对非 PNG 内容有文本假设，避免把 MP3 直接塞进文本准入路径。验证冷构建、热缓存、单个音源变更失效 |
| [test-hub/build.mjs](../../projects/world-travel/scripts/test-hub/build.mjs) | 将最终字段集合的准备步骤独立为可复用函数。按同一集合生成并校验声音索引，在最终预算检查前合入。v5 召唤模板、M9 替换地图和自由市场都要覆盖。与图片闭包分别校验 |
| [presentation.json](../../projects/world-travel/presentation.json)、[build-installation-bundle.mjs](../../projects/world-travel/scripts/pwa/build-installation-bundle.mjs) | 增加 `ms-audio/ms-audio.browser.js` 和 `CONTENT_SCRIPT_SOURCE_BINDINGS` 映射。Travel 清单延用 `Presentation`，实际 Content 为 `resource.Presentation`。同步脚本数量、顺序、路径和旧路由测试，避免重复注册 |
| [test-hub/verify.mjs](../../projects/world-travel/scripts/test-hub/verify.mjs)、[audit-costs](../../projects/world-travel/scripts/test-hub/audit-costs.mjs) | 验证引用与字节双向闭合、摘要、MIME、实际解码、大小和数量。保留 180 图及 16,290 组含同图组合的图像预算，新增音频峰值报告 |
| [Travel 导出](../../projects/world-travel/scripts/source-build/product-input.mjs)、[Battle 导入](../../projects/boss-battle/scripts/product-input.mjs) | 重新产出完整 source-build 报告和 Free Market 输入，核对 viewStamp、payloadSha256、fieldSha256。Battle 继续独立选取声音，禁止把 Travel 全部音源带入 Battle |

**拟议数据合同。** 一个独立记录 `struct.AdventureAudioPlan/default`，包含 `formatVersion`、`maps`、`skills`、`mobs`、`actions` 和 `resources`。映射表只保存逻辑音源 ID。资源表将 ID 指向 `{namespace:'resource.Sound', key, contentVersion:'sha256:<hex>'}`，默认数据库为 `adventure`。MP3 条目使用 `audio/mpeg`。内容完全相同的别名指向同一资源，保留原路径与大小写，避免同键异值覆盖。索引不写入 FieldPlan、mobPlan、逻辑快照或位图 manifest。

正式路线只接入经审定样本。历史 classic、legacy、合成夹具可明确选择无音频模式。对音频已启用的版本，构建和安装校验必须验证目录存在。宿主在 adventure-map 子系统启动时读取一次目录，校验后缓存，地图投影仅传当前曲目与本图的短音效引用。读目录失败时记录诊断并降级静音，取消必须服从 frame.signal。音频字节和解码不加入地图就绪条件。不得为每一帧、每只怪物重复读目录。

## 5. Travel 场景接入

拟在 `systems/adventure-map/presentation/audio/` 放置 `scene-audio.mjs` 与 `combat-audio.mjs`。由产品根据已验证目录和目标地图生成音频节点。在 `presentation/field/` 提供统一的 `sceneRoots`，接收视口、绑定、过渡状态和音频节点。主域根保持 `[mixer, viewport]`，原有独立 `skillResourceDomain` 只管理图片预备。音频关闭时仍可输出原有单视口根。

| 路径 | 所需处理 |
| --- | --- |
| [subsystem.mjs](../../projects/world-travel/systems/adventure-map/subsystem.mjs) 的 `createRenderDomain` | 以 bootstrap 地图建立唯一 mixer。保留 viewport 的 key、层级和场景握手 |
| `publishPresentation`、`runCombatTicks` | 结构变化时调用同一根节点函数，增量更新沿用 `domain.update`。变身、NPC、伤害数字和控制效果不得中断音乐 |
| `applySameMapPortalCommit` | 战斗和非战斗分支都携带音频根。同图保留音乐和 epoch。需要终止源动作时只清理相应短音效 |
| [portal-preparation](../../projects/world-travel/systems/adventure-map/portal/host/portal-preparation.mjs) | 预读期间可计算目标描述，不创建可播放的目标节点。取消、过期、乘梯条件失效或准备失败保留源图 |
| [portal-handoff](../../projects/world-travel/systems/adventure-map/portal/host/portal-handoff.mjs)、[portal-cross-map-commit](../../projects/world-travel/systems/adventure-map/portal/host/portal-cross-map-commit.mjs) | 在 publish 前根据 `next.activePlan` 和 `next.sceneEpoch` 准备目标根，与新 viewport 一次 replace。成功后安装对应描述，拒绝则不切歌。普通门、自动门、电梯、放逐都走该规则 |
| frame 关闭、重连、页面切后台 | 关闭域释放播放器和解码租约。恢复只还原持续曲目，不重放战斗历史。自动播放受阻沿用 MSC 的键盘、触摸与手柄重试 |

**播放器身份规则**

- mixer 固定 `audio:mixer`。Travel 的 BGM 使用稳定键 `audio:bgm` 和规范化 track。相同资源的 key、版本、数据库和数据字段序保持一致，避免混入地图 ID、epoch 和时间。新曲更新 track，明确无曲时移除该播放器。Battle 初次迁移保留其 epoch 键。
- [MsAudio](../../src/presentation/components/ms-audio/src/ms-audio.mjs) 用 `JSON.stringify(data)` 判断变化，渲染上下文变化也会释放播放器。仅 key 相同不能保证续播。用实际 projector 验证节点、上下文和媒体对象复用。如果跨图确实替换上下文，再评估长期独立音频域，并单独测试切换失败补偿。
- Travel 短音效播放器按 `sceneEpoch + 分组 + 模板` 建立，技能按玩家分组。不同怪物实例共用同模板音频，事件 ID 保留实例身份。预先纳入可召唤模板，避免临时投递到不存在的播放器。跨图换新键撤销旧声音。同图传送若需清空战斗声音，提交后向相应播放器发送 `stopAll`，不触碰音乐。
- 只传资源引用。按场景缓存不可变节点描述，避免每 tick 全量序列化。实测最复杂场景的 Render 数据、消息大小、节点数和传输开销。若超限，先缩减当图无关片段，禁止绕过框架校验。

## 6. 战斗事件与提交边界

### 6.1 事件映射

Battle 执行一次攻击请求时按目标生成一声。Travel 有多节点命中和技能结束结算。首版建议按“同一技能施放、同一目标、同一有效命中节点”播放一次受击音。多个伤害数字共用一次事件。致死结算与同一事件同时到达时只播死亡声，先前已经提交的命中声不追溯撤回。此处是拟议的 Travel 听感规则，需用多段技能实测。

| 事件 | 已有事实和接入点 | 触发规则与去重依据 |
| --- | --- | --- |
| 玩家变身 | [avatar-skill-admission](../../projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs)、`applyAdmission` | 5121003 从普通形态进入变身且 publish 成功，使用 `sceneEpoch + bodySerial`。主动解除、到期和驱散不重复播 Use |
| 玩家攻击技能 | 同上，读取新 `activeCast` | 5121004、5121005 以 `sceneEpoch + skillId + serial` 触发 Use。冷却、状态限制、按住重复、未就绪、取消输入不播 |
| 怪物普通攻击 | [mob-ordinary-attack-runtime](../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs) 的 `result.source.starts` | 按 action 显式映射 Attack1/2。用场景、来源实例、castSerial、动作标识一次起手。投射物飞行和每帧姿态不触发 |
| 怪物受击 | [combatBusiness](../../projects/world-travel/systems/adventure-map/combat/map-combat-phases.mjs) 的 `outgoing.outcomes` | 仅 `kind === 'damage' && amount > 0` 使用 Damage。依据 eventId、目标实例和事件类型，忽略 miss 与反馈重绘 |
| 怪物死亡 | [player-attack-resolver](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs) 的 `settlements.lethal` | 结算确认后触发 Die。以 castSerial、目标和终结类型去重。保留现有技能命中次数规则，禁止借用 Battle 的血量判断 |
| 玩家受伤 | `combatBusiness(result).incoming` 或同一个 `result.outcome`，只消费一次 | 仅 ordinary 正伤害按来源模板与 attack1/2 选 CharDam1/2，使用 outcome.eventId。接触、毒雾、闪避和保护期不套用普通攻击声 |
| 主动技能与环境扩展 | 怪物技能起手、移动成功、传送提交 | `skillReleases` 仅覆盖部分释放，不能代表全部起手。另从产品战斗阶段输出已确认的起手事实。跳跃区分成功起跳、下跳、击退和游泳。传送区分主动门、自动门、电梯与放逐，失败不播 |

所有事件 ID 使用稳定的字符串，含场景代次、事件类型和上表业务身份。涉及复用实例时补入实例代次或上下文修订号。禁用帧号、系统时间、随机值与渲染节点出现次数。所有资源映射在生成事件前确认，找不到片段时按静音清单处理。

### 6.2 提交与回滚

- **输入路径。** `createAvatarSkillAdmission` 返回 true 可能仅代表消费输入。应在 accepted 分支的 `host.withWrites` 成功返回后，以前后形态和施放事实构造音效，避免读按键猜测。音频异常不能使已提交技能回滚。
- **正式战斗。** [actor-tick](../../projects/world-travel/systems/adventure-map/avatar/actor-tick.mjs) 每个 20 ms tick 调用 afterTick。在现有 `runCombatTicks` 的 afterTick 回调中立即读取原始 result 对应的 `combatBusiness`，该数据用 WeakMap 关联，复制对象后再查询会丢失。按执行顺序保存最小不可变事实，保留原有返回值和传送中断判断。需要距离时从同一私有 tick 取来源与玩家世界坐标，必要时扩展产品侧回调传出快照。勿在提交后重查已退场的怪物。
- **一次调度多 tick。** 每轮准备独立局部数组。等 `ticket.publish`、`staged.commit` 和业务状态安装均成功后，在后续传送开始前按序投递。拒绝时丢弃整批，让已有补时逻辑重算。禁止在 reducer、render replace 回调、资源准备或逻辑宿主内播放。
- **兼容路径。** `runSimulationTicks` 在没有 `lrss.combat` 时使用 [attackBusiness](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-runtime.mjs) 和 contact 返回值，等 `flushProjectionBatch` 成功后才投递。静音模式不创建事件。两条循环互斥，避免重复订阅。
- **取消与终结。** [prepareMapAttackCancellation](../../projects/world-travel/systems/adventure-map/combat/map-attack-runtime.mjs) 也可能产生致死 settlements。核对变身切换、驱散、同图传送与跨图离开。仍在当前图且终结提交成功时，从产品层转交终结事实。跨图成功后丢弃源图未投递声音，禁止转发到新图。失败与过时代次不消费事件。
- **投递失败。** 仅对当前活跃域与已挂载目标投递。对映射异常、过期目标、解码错误和投递错误分类计数、限频记录。诊断和播放错误不能进入游戏 fatal 路径，也不能触发业务重试。已经丢弃的旧事件不在恢复时补发。

### 6.3 资源与性能

[混音器](../../src/presentation/components/ms-audio/src/ms-audio-mixer.mjs)按内容版本共享解码，最后一个租约退出时删除缓存。短音效播放器挂载即申请全部 clips，`maxVoices` 只限制并发。按图统计去重后的片段数、压缩字节、实际 AudioBuffer 的 `length × numberOfChannels × 4`、解码耗时、同时发声数及切换峰值。BGM 单独跟踪媒体元素、Blob URL、原始字节和旧曲释放。不要把全世界的 clips 挂到每张图。

建议先按模板播放器试验并发上限，使用群攻、同模板多实例、召唤和频繁切图回放调整。记录 `audio.blocked`、`audio.error`、丢弃数与重复事件数。实际监听走渲染上下文的自定义事件通道。不得写入 LRSS 随机轨迹或地图快照。测试页面隐藏时释放短声、重返时只恢复未手动暂停音乐，解锁失败仍可正常操作角色。

## 7. 分批实施与回退

各阶段可独立评审。P1 和 P2 均依赖 P0，P3 的音源扫描可以先行。正式全量打包依赖 P2 通过。建议由 Travel 构建配置选择 `off / music / full` 和 `plain / field-gzip-v1`，使用明确版本与组合校验。关闭声音时移除相关资源、目录和注册，重新核算包体。单纯把音量调为零无法回收安装预算。

| 阶段 | 交付与依赖 | 放行条件 | 回退 |
| --- | --- | --- | --- |
| P0 基线 | 完整重建，保存两产品报告、音源例外、渲染和逻辑轨迹 | 摘要可追溯，测试基线和容量可复现 | 只生成证据 |
| P1 MSC 与 Battle | 纯函数、兼容导出、Battle 原位迁移，补充组件文档 | 五图音源与所有事件输出一致，Browser 测试通过 | Battle 回到原适配器 |
| P2 Travel 存储 | 先双格式读，再写压缩记录，仍关闭音频 | 181 条逐字节一致，整包及全部消费者通过，目标设备性能合格 | 保留双读，恢复明文写入 |
| P3 音频构建 | WZ 选择和例外清单、目录、脚本注册、预算报告 | 180/180 地图有正确曲目，16 首摘要可查，正式引用均可解码，无孤立资源 | 关闭音频构建并重打包 |
| P4 地图音乐 | 统一 sceneRoots，覆盖全部替换路径，启用 music | 同曲续播、换曲、失败保留、离线、激活与退出通过 | 切回 off |
| P5 战斗音效 | 技能、攻击、受击、死亡、入伤与并发，启用 full | 每个可用事件精确一次，静音例外符合清单，状态轨迹无变化 | 切回 music，去除短声 |
| P6 双产品交付 | 冷热构建、浏览器、同源升级、Android、性能报告 | 下列必测项全部通过，缺音与未测环境逐项披露 | 恢复上一个通过验证的完整包与配套 Worker |
| P7 可选扩展 | 逐项审定动作和 UI 音源，先验证再开放 | 单项触发、失败和重复用例通过 | 移除单项绑定 |

压缩回退与全音频存在预算依赖。回退到明文时同步关闭全曲并重新走安装预算。发布回退按完整版本切换，避免缓存、脚本、音频目录和地图记录跨版本混用。

## 8. 验收清单

### 8.1 必测场景

| 类别 | 操作 | 通过标准 |
| --- | --- | --- |
| 冷启动 | 自由市场 `910000000`，无手势进入再触摸、键盘、手柄解锁 | 唯一 mixer，曲目 `Bgm00/FloralLife`，激活后时间推进，无旧短声补播 |
| 同曲跨图 | 天空之城 `200000000` 经 in00 进入 `200000001` | 两图均为 `Bgm04/Shinin'Harbor`。同一音乐对象、播放时间连续、旧图短声退出 |
| 不同曲 | 自由市场三扇门分别往返 `200000000`、`211000100`、`230000000` | 分别为 Shinin'Harbor、SnowyVillage、Aquarium，旧曲释放且最多一首在播 |
| 根节点变化 | 同图门、变身、NPC、伤害数字、屏幕旋转、隐藏门户、重复 replace | 不重复建立 AudioContext，不重置 BGM，不改变视口和场景就绪 |
| 事务失败 | 目标损坏、过时预读、NPC/技能准备失败、渲染拒绝、快速往返、电梯、放逐 | 失败保持源图状态和音乐，重试成功后只切换一次，目标声音不提前出现 |
| 多段与并发音效 | 三个技能、单体、多目标、同模板、召唤、取消终结、miss、致死 | 比对候选、提交和实际播放三份记录。致死优先，非正伤害静音，无跨实例误去重 |
| 失败重算 | 首次 publish 拒绝，再执行相同批次或多个补偿 tick | 首次播放零次，恢复后有效事件各一次。丢弃的 tick 无声音，随机数和技能时序不变 |
| 入伤 | 普通近战、投射物、命中失败、接触、毒雾、保护期 | 仅确认普通攻击正伤害使用匹配的 CharDam，角色受击视觉与运动保持一致 |
| 资源异常 | 缺目录、坏摘要、非 MP3、解码失败、AudioContext 禁用 | 构建拒绝未审定错误。运行时故障注入只导致相应声音缺失，地图可继续运行 |
| 兼容与性能 | 明文/压缩双读，离线重启，同源双产品安装升级，后台恢复，连续 30 次往返 | 无悬挂旧曲、旧场景租约与监听器。稳定后缓冲区回到当前图基线，关闭后释放。对比同设备首屏和换图 P50/P95 |
| 内容一致性 | 全图、全曲、模板、完整安装及重复构建 | 逐条字节相同，组合结果确定，引用全部可解析，安装上限全部通过。原图像场景预算不放宽 |

建议在 P0 固定同设备、同脚本、同缓存状态的性能基线。P2 拟以换图 P95 增量不超过一个业务 tick（20 ms）作为首轮目标，实际按设备分开报告。若超出则分析解压、校验、消息传输和解码开销，未完成评估前不切为默认格式。首屏、音频延迟与内存保留原始观测值，避免用 Node 耗时替代移动端结论。

### 8.2 现有命令与新增测试

在仓库根目录运行。先准备固定版本子模块、解析器、源文件和依赖。正式组合必须先完成 Travel，Battle 构建依赖其完整报告，`pwa:bundle` 单独运行不能提供全部输入。

```powershell
npm run build:components
npm run check:components
node --test src/presentation/components/ms-audio/test/audio.test.mjs src/presentation/components/ms-field/test/music.test.mjs
npm run test:presentation
npm run test:migration
npm run test:combat
npm run test:host:traces
npm run build
npm run pwa:verify
npm run test:source
npm run test:products
npm run test:boss --workspace boss-battle
npm run test:skills --workspace boss-battle
npm run test:skills:browser --workspace boss-battle
```

这些命令覆盖已有测试。另需增加以下专项测试，并把它们接入 CI 的对应阶段。

- MSC 纯函数与两产品对照样本，断言节点身份、组名、资源引用、播放顺序、边界音量、旧事件去重和销毁。保留 Battle [initialization](../../projects/boss-battle/test/initialization.test.mjs) 与 [browser](../../projects/boss-battle/test/browser.test.mjs) 的既有断言。
- Travel 构建测试覆盖索引、源摘要漂移、音频闭包、缓存失效、路径隔离、双格式读取、畸形记录和解压上限。测试模拟包与真实 WZ 审计分开执行。
- Travel 宿主测试沿用 [portal-handoff](../../tests/regression/portal-handoff.test.mjs)、[avatar-skill-admission](../../tests/regression/avatar-skill-admission.test.mjs) 的故障注入方式，覆盖两条运行循环、两种同图传送和跨图回滚。逻辑宿主全程不依赖浏览器音频。
- 新增真实 PWA 音频端到端测试。读播放器状态、媒体 currentTime、实际 plays 和缓存数量，确认解码成功，辅以混音输出非静音检查和人工听测。验证触摸与手柄、切后台、弱设备、关网和升级。仅检查标签存在或 emit 次数不足以验收。

### 8.3 发布证据

建议在 `projects/world-travel/.work/source-build/out/` 输出 `audio-coverage.json`、`audio-budget.json`、`field-codec-audit.json`，在浏览器测试输出目录保存 `audio-events.json` 与往返性能结果。报告引用源提交、WZ 和解析器摘要、两产品 bundleId、安装成本、覆盖例外、设备版本及通过项。仓库只保留适宜公开的摘要、规则与测试，不提交提取的音频文件或安装产物。

**初始调研**核对了旧 payload 的摘要与预算、WZ 曲目与候选音效、181 条记录的内存压缩往返和既有组件测试。改造后的结果见文首。
