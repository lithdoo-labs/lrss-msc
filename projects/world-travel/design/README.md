**M11 金银岛扩展**　以原版 LoomRealm 的 271 图安装包为基线，六批共新增 234 图。505 图使用项目侧资源归组与分块清单，保留原安装上限。详见[实施与验收记录](roadmap/M11-DELIVERY-STATUS.md)、[分阶段计划](roadmap/M11-DESIGN-AND-DELIVERY.md#stages)和[性能标准](roadmap/M11-PERFORMANCE-PLAN.md)。

> **2026-12-16 M10.3 本地候选。** 使用 `--m10 3` 构建 247 图。见[露台、工厂与 R31 验证](roadmap/M10-FACTORY-IMPLEMENTATION.md)。

> **2026-12-16 M10.2 本地候选。** 使用 `--m10 2` 构建 222 图。见[草原、隐藏的塔和召唤系统验证](roadmap/M10-PRAIRIE-IMPLEMENTATION.md)。

> **2026-12-16 M10.1 本地候选。** 默认保留 180 图，使用 `--m10 1` 构建首批 201 图。见[实现、运行方式与验收边界](roadmap/M10-TOWN-IMPLEMENTATION.md)。

> **2026-12-15 M10 普通地图扩展设计稿。** 现有 180 图，计划分四批补齐 91 张普通地图。详见[设计与交付计划](roadmap/M10-DESIGN-AND-DELIVERY.md)、[三源复核](roadmap/M10-ORDINARY-MAPS-ANALYSIS.md)和[实机路线表](references/M10-PLAYTEST-ROUTES.csv)。下方保留历史记录。

> **2026-12-12 WZ 源构建与 CI 已接通。** 经所有者授权，CMS079 原始 WZ 通过 Git LFS 存放在 `source-assets/cms079/`；`scripts/source-build/build.mjs` 从 WZ 重新生成并准入当前 123 图自由市场测试枢纽，不依赖冻结 `.work/` 包，并自动产出零跳过测试夹具。详见[WZ 源构建与 CI 管线](./architecture/WZ-SOURCE-CI-BUILD.md)。

> **2026-12-11 自由市场测试枢纽已实现。** 当前包从910000000启动，最下排前三门与天空之城/雪域集市/水下世界双向联通，原入口移除；123图/7,626组合及真实键盘往返通过。见[实施与验证](./architecture/FREE-MARKET-TEST-HUB.md)。M8.7历史记录保持原身份，NPC交互仍排除。

> **2026-12-11 M8.7 本地 CLOSED，DR-01 至 08 全部 CLOSED。** 同一 final-v2 包完成正式 PWA 四态/覆盖清除、返图/缓存驱逐、六图特殊 NPC/四 TV、Retry及真实技能驱逐；持续排除 NPC 交互，未提交/推送/部署。最新结论见[最终验收](./architecture/M8.7-FINAL-ACCEPTANCE.md)；下文保留历史时点。

> **2026-12-10 M8.6 本地 CLOSED，未发布。** DR-07、DR-08 已在同一安装包验收。 122/122 张地图已正式准入，最终本地包的 7,503 个组合全部通过预算。召唤采用四帧、每帧 100 ms 的项目规则。各阶段正文保留当时结论，最新状态、回归和同包 PWA 证据见 [M8.6 最终验收](architecture/M8.6-FINAL-ACCEPTANCE.md)。

> **2026-12-07 当前：M8.5 DR-01至08 CLOSED。** 最终包同拍普通/接触仲裁与共享保护已补齐真实PWA证据，合并此前分项和追击修复验证完成范围内验收；历史OPEN/失败段落保留当时状态。怪物技能MobSkill排除，未部署。见[最终验收](./architecture/M8.5-DR08-FINAL-ACCEPTANCE.md)。

> **2026-12-07 最新：追击接线已修复，新包安装成功，DR-08 OPEN。** 45项定向回归通过，真实追击/脱战行为补证；正式PWA同拍仲裁保护画面仍未取得。怪物技能排除。见[修复与发布记录](./architecture/M8.5-PURSUIT-FIX-AND-RELEASE.md)。

> **2026-12-07 最新：DR-08 OPEN，DR-06 追击接线待修。** 已排除攻击占用和地图边界；同包正式 owner 未把追击意图传给运动，怪物有目标后停步。零构建；追击/脱战与正式同拍仲裁保护尚未通过，MobSkill排除。见[定位与证据](./architecture/M8.5-DR08-PURSUIT-GATES.md)。

> **2026-12-07 最新：DR-08 OPEN。** 身份/入口/Morph前提修复后，0型入伤、攻击中受击、死亡取消与保留伤亡的完整返图已补证；追击/脱战及正式同拍仲裁保护仍缺证据。零构建，MobSkill排除。见[脚本修复与验收](./architecture/M8.5-DR08-SCRIPT-REPAIR.md)。

> **2026-12-06 DR-08 续验：OPEN。** 本轮补齐 2 型普通 hit/入伤事件关联（60），结合上轮已确认 1/2 型；0 型及 AI/仲裁/取消/脱战/完整返图等仍缺证据。零构建，怪物技能排除。见[续验记录](./architecture/M8.5-DR08-CONTINUATION.md)。

> **2026-12-06 最新：安装阻塞已修复，DR-08 仍 OPEN。** 保留完整 5,076 条 Content，PWA 条目上限有界调整为 8,192，单对象/总字节预算不变；新包真实安装成功、1 型普通入伤及两次 Portal/Retry 已取证，0/2 型归因与完整返图等仍待验收。怪物技能持续排除。见 [安装修复与本轮验收](./architecture/M8.5-PWA-INSTALLATION-LIMIT-FIX.md)。

# Adventure Island 设计文档

## M8.7 当前入口（2026-12-11）

已从 M8.6 收尾提交 `4cb3a261fb4a05f92edbf7eda8f10c44c7047db0` 创建 `codex/m8.7-design-implementation`，LoomRealm 保持 `2967d434`。M8.7 [需求](./architecture/M8.7-REQUIREMENTS-AND-BASELINE.md)、[第二步研究](./references/M8.7-NPC-RESEARCH.md)和第三步[采用规则](./architecture/M8.7-CONTENT-AND-PRODUCT-DECISIONS.md)/[状态与缓存](./architecture/M8.7-STATE-TIMING-AND-CACHE.md)/[Render 与实施合同](./architecture/M8.7-RENDER-AND-IMPLEMENTATION-CONTRACT.md)均已记录。[逐项清单](./references/M8.7-ADOPTION-REGISTRY.json)覆盖 122 图、176 放置、133 模板、3,071 条源画布引用：175 放置显示、1 硬隐藏，971 引用采用、2,100 SOURCE_ONLY，90 条实际身体缺时长采用 180ms。九项 DQ 为 DESIGN-RECORDED；[DR-01 源 staging](./architecture/M8.7-SOURCE-CONTENT-IMPLEMENTATION.md)、[DR-02 派生与闭包](./architecture/M8.7-DERIVED-PLAN-AND-CLOSURE-IMPLEMENTATION.md)、[DR-03 显示状态](./architecture/M8.7-DISPLAY-STATE-IMPLEMENTATION.md)及[DR-04/05 绘制与准备](./architecture/M8.7-NPC-RENDER-AND-PREPARATION-IMPLEMENTATION.md)及[DR-06/07 正式接线与最终成本](./architecture/M8.7-FORMAL-INTEGRATION-AND-PUBLICATION-COSTS.md)均 CLOSED，DR-08亦已完成，见[最终验收](./architecture/M8.7-FINAL-ACCEPTANCE.md)；无 NPC 交互。

M8.6 [本地验收已关闭](./architecture/M8.6-FINAL-ACCEPTANCE.md)，未发布。DR-06 已接通正式 NPC owner、同拍输入/相位/Render、Portal/同图/驱逐和共享 Mob/NPC 缓存。DR-07 最终包 6,084 条 Content、2 个 executable，122 图/7,503 组合成本和真实安装、全部地图字体准备通过；33 项最终定向回归、5 项正式 NPC Frame 检查通过，广泛回归 518 通过/0 失败/13 跳过的细项及补验见[实施记录](./architecture/M8.7-FORMAL-INTEGRATION-AND-PUBLICATION-COSTS.md)。见[DR-06](./references/M8.7-DR06-FORMAL-INTEGRATION-VERIFICATION.json)/[DR-07](./references/M8.7-DR07-PUBLICATION-COSTS-VERIFICATION.json)机器证据。DR-08 已复用 final-v2 同一包完成正式 PWA Controls 收尾；正式 FSDB、前阶段包与 LoomRealm 原样，未部署。

### M8.6 / M8.7 接续过程（2026-12-07 至 09，历史）

[M8 路线图](../docs/roadmap/M8-FIVE-PHASE-PLAN.md)已扩展至七阶段。**M8.5 CLOSED；M8.6 DR-01 源 staging、DR-02 隔离派生子工作已核对，DR-01/02 仍 OPEN；M8.7 PLANNED。** [九条技能已完成隔离实现](./architecture/M8.6-REFERENCE-SKILL-IMPLEMENTATION.md)，v2 为 14 采用、8 禁用。完整隔离候选已合并 15 条绑定，122 图均通过每图源图像预算。DR-01 仍待召唤效果原版映射，[DR-03 隔离选技、控制和返图快照已验证](./architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr03-implementation)，[DR-04 已验证控制移动和三类入伤仲裁](./architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr04-implementation)，[DR-05 已验证技能 Canvas 绘制与资源准备](./architecture/M8.6-RENDER-AND-IMPLEMENTATION-CONTRACT.md#dr05-implementation)，DR-06 已在正式 Controls 验证 [126/1 减速](./architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-slow)、[123/1 眩晕](./architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-stun)和 [120/1 封印、起手特效与移动](./architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-seal)。[126/2 水中减速与 123/8 眩晕](./architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-water-controls)也已验证，五条控制绑定全部通过正式 Controls，[水图 140/4 物理免疫和 127/3 驱散](./architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-water-support)已通过正式 Controls，[其余八条主动绑定](./architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-remaining-bindings)也已验证，DR-06 主动绑定进度为 15/15，[跨状态组合总验收](./architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr06-combinations)已完成，DR-06 正式主循环与地图事务 CLOSED。2026-12-10 已推进 [DR-07 安装包与本地 staging 回归](./architecture/M8.6-STATE-TIMING-AND-CACHE.md#dr07-installation-regression)。 [v5 全图成本核算](architecture/M8.6-DR07-PUBLICATION-COSTS.md)已完成，[320 张交接候选](architecture/M8.6-DR07-PUBLICATION-COSTS.md#handoff-320)已验证双向提交与回滚，7,503 组共享技能缓存均在限额内，DR-07 仍 OPEN。页首旧通知与下文分项保留历史时点，MobSkill 排除仅指 M8.5。

[M8.6 基线与完整需求](./architecture/M8.6-REQUIREMENTS-AND-BASELINE.md)固定实际开发基线 `9841bfea` 和 LoomRealm `2967d434`。[三源研究](./references/M8.6-MOB-SKILL-RESEARCH.md)/[内容审计](./references/M8.6-CONTENT-AUDIT.json)重核 16 模板/24 主动引用/21 主动等级，加普通副作用共 22 定义、172 身体帧/202 定义画布。第三步[逐技能采用](./architecture/M8.6-CONTENT-AND-PRODUCT-DECISIONS.md)/[机器清单](./references/M8.6-ADOPTION-REGISTRY.json)为 5 ADOPT、8 DISABLE、9 BLOCK；[状态/时序/缓存](./architecture/M8.6-STATE-TIMING-AND-CACHE.md)与[Render/实施合同](./architecture/M8.6-RENDER-AND-IMPLEMENTATION-CONTRACT.md)明确三槽控制、无 MP 采用、20ms 事务与输入、v5 地图/快照、切图及资源发布门。九项 DQ 为 DESIGN-RECORDED，含未解锁分支，不表示原版缺口关闭或全部能力可实施。

[DR-01 源内容](./architecture/M8.6-SOURCE-CONTENT-IMPLEMENTATION.md)/[机器记录](./references/M8.6-DR01-SOURCE-IMPORT-VERIFICATION.json)保留 22 定义/202 源 PNG 与 16 处 staging 修复；[DR-02 隔离派生](./architecture/M8.6-DERIVED-PLAN-AND-CLOSURE-IMPLEMENTATION.md)/[机器验证](./references/M8.6-DR02-ISOLATED-CONTENT-VERIFICATION.json)覆盖地图 v5、技能 v1、玩家 v3、普通 v1、五条绑定、34 获准特效图及序列化零 FSDB 回退重建。两份源视图区分来源，不覆盖正式源；完整 v5 状态留待 DR-03。原[第三步设计复核](./references/M8.6-DESIGN-REVIEW.json)和 DR-01 机器证据保留历史身份。[两阶段计划](./architecture/M8.6-M8.7-EXTENSION-PLAN.md)保留 M8.7 无交互边界。

> **2026-12-06当前：M8.5 DR-01至07 CLOSED，DR-08 OPEN。** [DR-07正式发布/成本](./architecture/M8.5-PUBLICATION-AND-BUDGET-IMPLEMENTATION.md)已切换地图v4/普通v1/玩家v2，最终包5,076条Content、1,768张Mob图，122图/7,503双图预算及拒绝核对、41项检查通过。正式本地staging与归档已生成，DR-08复用同一包；尚未安装/部署。**怪物技能MobSkill持续排除。**

## 1. 设计目标

本项目参考 CMS079 逆向证据与 OpenMS 的公开开发资料，在 LoomRealm 的 Subsystem / Renderer 架构上复刻冒险岛基础客户端能力：

1. 人物纸娃娃、装备遮挡和动作播放；
2. Back、Tile、Obj 组成的地图场景；
3. 人物移动、Foothold、Rope、Seat 与水陆状态；
4. Camera 与世界到屏幕坐标转换；
5. Portal 同图移动、跨图准备、提交和场景跳转；
6. 从历史三图、13 图验收集扩展到当前 122 图发布清单。

这些条目描述产品目标；其中基础闭环已有实现，完整 CMS079 等价性和正式 ABI 批准是不同的验收层级。当前 canonical 运行路径已有 M0–M6 与 M7.1–M7.8 的分阶段证据，并在其后扩展了村庄行走（见 [实施路线图](./roadmap/IMPLEMENTATION-ROADMAP.md)）；旧 `cms-*` 仍保留兼容用例，但任何 `ms-*` 组件 ABI 都尚未正式批准。

## 2. 阅读路径

### 2.1 先理解产品范围

- [产品目标与阶段范围](./product/PRODUCT-GOALS.md)：基础功能、阶段切片、非目标和批准门。

### 2.2 再理解平台约束

- [LoomRealm 运行时与渲染架构](./architecture/LOOMREALM-RUNTIME-AND-RENDERING.md)：Subsystem 权威、Renderer 副本、进程/Worker 组合和通信协议。
- [Field 内容到画面的投影管线](./architecture/FIELD-PROJECTION-PIPELINE.md)：FSDB 如何经过 Adapter 与 Subsystem 变成 RenderNode、DOM 和局部 Canvas。
- [M8.1 第二阶段视觉组件扩展](./architecture/M8.1-VISUAL-COMPONENT-EXTENSION.md)：`ms-morph`、`ms-effect`、Validator、资源/异步生命周期、RenderNode key 和浏览器注册的实现前设计。
- **[M8.1 视觉运行时修订合同](./architecture/M8.1-VISUAL-RUNTIME-CONTRACT.md)**：组件资源、提交、交接与错误合同；2026-12-03修订§7，区分身体占用、效果和再次施放。当前已有C/变身烟雾及X金手指、V索命施放表现；目标战斗仍关闭。
- [M8.1 视觉素材与动作动画对齐复核](./architecture/M8.1-VISUAL-ASSET-AND-ACTION-AUDIT.md)：固定 WZ 重转换、全部图片闭包、33 个 Morph 动作、技能视觉分支用途和逐帧运行时门禁。
- [M8.1 Active Body 缺口修复](./architecture/M8.1-ACTIVE-BODY-GAP-REPAIR.md)：结合 OpenMS 生命周期、LoomRealm key 规则和当前 Avatar 专用代码，给出 Morph locomotion 的事务、时钟、Validator 与文件级改造顺序。
- **M8.1 早期阶段二/三/四失败并撤销（2026-12-02历史事件）**：静态帧闭包曾被错误提升为运行时完成证据；不代表后续恢复的C/烟雾实现也被撤销。原因、架构矛盾和重做门见 [M8.1 视觉设计失败复核](./architecture/M8.1-VISUAL-DESIGN-FAILURE-REVIEW.md)。
- [M8.1 视觉重做详细设计报告](./architecture/M8.1-VISUAL-REBUILD-DESIGN-REPORT.md)：结合现场问题和当前源码，分析复用、属性快照、资源所有权、冷切换、完整动作、技能双阶段与事务缺口，给出最小扩展及必要验证；本轮只修订文档，未恢复实现或运行测试。
- **[M8.1 索命与金手指重新调研](./architecture/M8.1-SNATCH-DEMOLITION-ALIGNMENT.md)**：2026-12-03将V改为索命5121005；079源提取、062指令分支、OpenMS差异、内容增量和业务/Render适配边界。索命已正式增量导入，X/V施放表现已接通；§9记录产品采用规则。
- [M8.1 第三阶段视觉技能 Subsystem / Projection](./architecture/M8.1-SKILL-PRESENTATION-SUBSYSTEM-PROJECTION.md)：C变身、X金手指、V索命；身体占用、再施放、效果与未来命中分离的设计和实施边界。
- [M8.2 怪物运行时来源采用决策](./architecture/M8.2-MOB-RUNTIME-SOURCE-ADOPTION.md)：批准以 OpenMS 工程边界、GMS062 结构核对、显式产品决策和能力门开始实现；保留 CMS079 parity 缺口，但不再让其整体阻塞 M8.2a。
- [M8.2 怪物巡逻 Render 组件与 ABI 候选](./architecture/M8.2-MOB-RENDER-ABI.md)：`ms-mob`、共享资源接入、多实体深度与静态拆批已实现；`ms-mob-resources` 为可选扩展，实施与验证记录见后续章节。
- [M8.2 子系统进程内地图状态缓存](./architecture/M8.2-MAP-STATE-CACHE.md)：已接入独立于图片缓存的有限地图快照、TTL/LRU、返图恢复和非活动地图暂停模拟。
- [M8.2 设计审查问题记录](./architecture/M8.2-DESIGN-REVIEW-ISSUES.md)：DR-01 至 DR-05 功能交付已关闭，保留各阶段证据、性能和协议身份历史后续项；正式结果见[发布验收](./architecture/M8.2-RELEASE-VALIDATION.md)。
- [全局渲染资源加载与切图显示改造计划](./architecture/GLOBAL-RENDER-RESOURCE-PLAN.md)：保持现有组件树和 ABI，已接入共享图片读取/解码、租用、闲置缓存及首帧显示门控；§8 记录专项/PWA 验证、配置与全量测试限制。
- [M8.5 基线与怪物受击后战斗行为需求范围](./architecture/M8.5-REQUIREMENTS-AND-BASELINE.md)：锁定 `1cab69ab`，十项需求、七项DQ设计处理及总验收预算；前三步完成、第四步DR-01至07 CLOSED，DR-08 OPEN。覆盖各运动类型的仇恨、追击、普通主动攻击与脱战，排除MobSkill，保留玩家无HP及CR-01规则。
- [M8.5 三源行为研究与普通攻击内容核对](./references/M8.5-MOB-COMBAT-RESEARCH.md)：CMS079台账/固定WZ、GMS062候选状态和固定OpenMS实际读取；34模板35组attackN、461身体帧、160条附属引用及缺失/发布缺口见[机器审计](./references/M8.5-CONTENT-AUDIT.json)。MobSkill仅登记排除引用，不导入或实现；七项DQ研究已记录，原版缺口不伪作关闭。
- [M8.5 内容与行为采用规则](./architecture/M8.5-CONTENT-AND-PRODUCT-DECISIONS.md)：三家族几何/投射物、正节点仇恨、受限追击/原地恢复巡逻及40条缺delay派生100ms；[逐条采用清单](./references/M8.5-ADOPTION-REGISTRY.json)保留源缺失与产品映射，不开放技能、疾病或跳跃物理。
- [M8.5 状态、20ms时序与缓存](./architecture/M8.5-STATE-TIMING-AND-CACHE.md)：AI/反应/攻击分离、统一入伤及75拍保护、攻击中非致命受击保留/死亡取消、快照v4、Portal成功后清理和返图目标重绑。
- [M8.5 Render与实施合同](./architecture/M8.5-RENDER-AND-IMPLEMENTATION-CONTRACT.md)：普通源表/派生闭包、ms-mob与ms-effect最小扩展、共享资源/源owner排序、成本门及八项实施DR；DR-01至07 CLOSED，DR-08 OPEN，[设计复核](./references/M8.5-DESIGN-REVIEW.json)保留第三步历史时点，不代表正式包或运行验收。
- [M8.5 DR-01普通源内容实施](./architecture/M8.5-ORDINARY-CONTENT-IMPLEMENTATION.md)：ordinary-only源字段/像素核对、35定义/160附属引用/144 PNG、216新文件及原内容保留；7项Python检查和1项FSDB实读通过，见[机器证据](./references/M8.5-DR01-VALIDATION.json)。该步未做派生delay覆盖或正式循环接线，后续派生见DR-02；MobSkill排除。
- [M8.5 DR-02派生计划、兼容与准备内容](./architecture/M8.5-DERIVED-PLAN-AND-PREPARATION-IMPLEMENTATION.md)：35定义、40逐路径采用、地图v4/普通v1/玩家v2和122图序列化Content闭包，78项检查通过；[机器证据](./references/M8.5-DR02-VALIDATION.json)记录最终候选身份。完整v4状态/AI、真实准备及正式循环仍待后续，MobSkill排除。
- [M8.5 DR-03 AI、独立反应与快照纯状态](./architecture/M8.5-AI-REACTION-AND-SNAPSHOT-IMPLEMENTATION.md)：正节点仇恨、各类运动追击/脱战、独立hit/recoil/普通占用和完整v4快照；95项合并检查、122图/2,133实例往返通过，见[机器证据](./references/M8.5-DR03-VALIDATION.json)。该步未做普通释放/统一入伤，后续见DR-04；正式接线与真实Render仍待后续，MobSkill排除。
- [M8.5 DR-04普通几何与统一入伤](./architecture/M8.5-ORDINARY-GEOMETRY-AND-INCOMING-IMPLEMENTATION.md)：35条普通定义逐拍释放、相对点弹道、普通/接触单一入伤及私有提交门；156项合并检查通过，旧随机/保护与C/X/V保持。见[机器证据](./references/M8.5-DR04-VALIDATION.json)。以上为DR-04交付时点；Render/准备现已完成，见下一项。MobSkill排除。
- [M8.5 DR-05 Render与资源准备](./architecture/M8.5-RENDER-AND-PREPARATION-IMPLEMENTATION.md)：完整普通身体/附属预加载、effect opacity与共享资源、普通反馈/稳定投影、显式owner层级和reaction-active兼容；155项检查通过，见[机器证据](./references/M8.5-DR05-VALIDATION.json)。以上保留DR-05交付时点，正式接线现见下一项。MobSkill持续排除。
- [M8.5 DR-06正式主循环与地图事务](./architecture/M8.5-FORMAL-LOOP-AND-MAP-TRANSACTIONS-IMPLEMENTATION.md)：统一20ms候选、普通/一次incoming、玩家致死优先、Portal成功清理/失败重试、v4返图和Frame关闭；220项合并检查通过，见[机器证据](./references/M8.5-DR06-VALIDATION.json)。下一项DR-07发布内容切换/最终成本，MobSkill排除。
- [M8.4 CR-01最终收尾](./architecture/M8.4-CR01-FINAL-CLOSEOUT.md)：DR-01至07逐项状态、源码/产物身份、分层验证、人工反馈与继承遗留；机器审计见[M8.4-CR01-FINAL-CLOSEOUT.json](./references/M8.4-CR01-FINAL-CLOSEOUT.json)。
- [M8.4 基线与人物技能攻击怪物需求范围](./architecture/M8.4-REQUIREMENTS-AND-BASELINE.md)：第一步完成；X金手指/V索命的攻击、受击、死亡退役及缓存边界，十项行为需求、七项待研究问题和验收总成本约束。玩家继续无HP；出伤固定随机MISS/1–200、>100击退、累计3次合格技能在收束后死亡（每次至少一段非MISS），真实命中率与伤害公式移出范围；不进入M8.5仇恨/追击。
- [M8.4 人物技能攻击怪物三源研究](./references/M8.4-PLAYER-ATTACK-RESEARCH.md)：第二步研究记录与[内容审计](./references/M8.4-CONTENT-AUDIT.json)；重核1,211个怪物帧、43个技能帧、22个Morph帧，列明缺框、缺delay、20个info嵌套差异及NoRed来源限制。七项DQ的研究依据已登记；原版时间表/索命轨迹缺口保留，产品处理现见第三步合同。
- [M8.4 DR-07 正式PWA与最终收尾](./architecture/M8.4-RELEASE-VALIDATION.md)：旧包验收与后续CR-01过程记录；CR-01 DR-06已完成，DR-07新包代表路径已完成。
- [M8.4 DR-06 发布资源与成本](./architecture/M8.4-RESOURCE-BUDGET-IMPLEMENTATION.md)：正式包最终字节、122图/7,503双图图像闭包、独立保留/准备/重绘Canvas核算；旧包47项、新CR-01包48项定向验证通过，高倍率拒绝边界保留；新包DR-07代表路径已完成。
- [M8.4 DR-05 正式时序与地图事务](./architecture/M8.4-TIMING-AND-MAP-TRANSACTIONS-IMPLEMENTATION.md)：唯一20ms循环、入出伤共享序列、原子反馈、Morph优先取消及Portal最终快照/成功后清理；发布资源核算另见DR-06。
- [M8.4 DR-04 Render与反馈](./architecture/M8.4-RENDER-AND-FEEDBACK-IMPLEMENTATION.md)：源alpha、目标Hit/mob、NoRed数字、死亡效果清理与退役资源释放已实现；82项定向验证通过，正式接线另见DR-05。
- [M8.4 DR-03怪物反应与历史快照v2](./architecture/M8.4-MOB-REACTION-AND-SNAPSHOT-IMPLEMENTATION.md)：hit/die、普通与终末击退、死亡退役/完整快照和返图缓存已实现；119项为旧阶段验证；CR-01已升级快照v3并完成正式接线，见最终收尾。
- [M8.4 DR-02纯攻击结算](./architecture/M8.4-ATTACK-SETTLEMENT-IMPLEMENTATION.md)：记录旧逐段计数阶段的58项验证；当前已按CR-01改为三次合格技能收束死亡并接入正式主循环，见最终收尾。
- [M8.4 DR-01内容与计划实施](./architecture/M8.4-CONTENT-AND-PLAN-IMPLEMENTATION.md)：NoRed来源已解决；地图计划v3、独立攻击内容计划、hit/die/alpha/几何和最终字节准入已交付，后续正式接线及CR-01兼容升级已完成，见最终收尾。
- [M8.4 内容与行为采用规则](./architecture/M8.4-CONTENT-AND-PRODUCT-DECISIONS.md)：X产品八段时间线、V六目标单段/专属牵引与眩晕关闭、>100击退和三次合格技能收束死亡、缺delay与NoRed来源处理。
- [M8.4 状态、业务时序与缓存](./architecture/M8.4-STATE-TIMING-AND-CACHE.md)：原子结果、20ms单拍、死亡与终末击退、Morph/Portal/Retry优先级、完整种群快照v3和TTL边界。
- [M8.4 Render与实施合同](./architecture/M8.4-RENDER-AND-IMPLEMENTATION-CONTRACT.md)：ms-mob单次动作、目标效果与NoRed数字、共享身份/排序、资源计量和七项实施任务；DR-01至07已完成。
- [M8.3 基线与人物接触受击需求范围](./architecture/M8.3-REQUIREMENTS-AND-BASELINE.md)：记录 M8.2 基线同步门、完整受击范围、状态与切图覆盖、来源边界和待定问题；属于需求整理，不代表参数冻结或运行实现。
- [M8.3 人物接触受击三源研究](./references/M8.3-PLAYER-CONTACT-RESEARCH.md)：CMS079 台账、用户指定的 GMS062 重编译项目及固定 OpenMS；包含函数/地址级参考、当前 FSDB 清点、版本差异和六项设计问题的研究结论。
- [M8.3 内容复核与参考依据采用记录](./architecture/M8.3-CONTENT-AND-PRODUCT-DECISIONS.md)：原始 Morph/Mob 复核、GMS062 金手指空框装载链、1500ms 保护及技能再施放期限区分；无 HP 范围不变，剩余行为由开发方继续取证和设计，未进入运行实现。
- [M8.3 Render 结构与类型 ABI 检查](./architecture/M8.3-RENDER-ABI-REVIEW.md)：身体调色、场景状态通知、独立数字Paint Unit三项游戏侧扩展；补齐hit表情链与既有opacity校验，保留人物身体树和LoomRealm协议。
- [M8.3 随机伤害、数字表现与 Render ABI](./architecture/M8.3-DAMAGE-NUMBERS-AND-RENDER-ABI.md)：不加HP，暂不做公式；MISS/1–200随机合同、GMS062数字链、CMS079字形、预加载预算、布局及ms-damage-number闭集；字形内容已实施，数字运行待后续接线。
- [M8.3 有框技能受击、保护时序与接触闭包](./architecture/M8.3-HIT-STATE-AND-TIMING.md)：C/X/V接触不取消序列、1500ms保护与20ms/60ms轨迹、绳梯/水中冲量、5000ms alert、56帧额外rect修复依据及场景准备身份；行为采用方案已明确，场景重绑定合同仍待验证。
- [M8.3 实施前复核与实施问题清单](./architecture/M8.3-DESIGN-REVIEW-ISSUES.md)：DR-01至DR-10已关闭，M8.3按用户决定结束；保留历史证据与收尾遗留，不再继续联合验收。
- [M8.3 内容与派生计划实施记录](./architecture/M8.3-CONTENT-AND-PLAN-IMPLEMENTATION.md)：rect/21字形/hit/alert发布、v2接触计划与源帧映射、兼容性失效、122图验证和相关PWA回归。
- [M8.3 纯接触、一次提交与逐拍状态](./architecture/M8.3-CONTACT-STATE-IMPLEMENTATION.md)：DR-03几何/随机/保护/反馈时钟及原子提交，28项新增与22项既有回归通过。
- [M8.3 接触冲量与技能边界](./architecture/M8.3-CONTACT-IMPULSE-IMPLEMENTATION.md)：DR-04无额外积分冲量、水陆/绳梯/座位/drop-through、真实C/X/V与Morph到期；15项新增及76项回归通过，正式入口尚未接线。

- [M8.3 人物反馈投影与绘制](./architecture/M8.3-CONTACT-FEEDBACK-IMPLEMENTATION.md)：DR-05完成default/hit/alert、宿主sRGB调色及校验，41项检查和新包PWA通过；后续数字组件已由DR-06完成。

### 2.3 再理解输入资料

- [FSDB 内容模型](./content/FSDB-CONTENT-MODEL.md)：当前 `[FSDB]adventure` 的表、资源、存在性语义和投影边界。
- [M8.1 技能 WZ → FSDB 数据范围](./content/M8.1-SKILL-FSDB-DATA-SCOPE.md)：三个技能、Morph `1001` 的完整源转换闭包、发布白名单和验证门。
- [实现对齐参考](./references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)：统一说明 CMS079 逆向台账、GMS v62 客户端重编译工程和 OpenMS 的权威顺序、固定版本、在线/本机访问入口、引用方式与禁止误用范围。
- [怪物运行时三源对齐分析](./references/MOB-RUNTIME-ALIGNMENT-ANALYSIS.md)：逐链路分析 CMS079、GMS v62 与 OpenMS 的怪物装载、实例、移动、战斗、状态、死亡、协议和渲染逻辑，并列出 M8.2 研究门与禁用项。
- [M8.2 怪物运行时研究 R1 记录](./roadmap/M8.2-MOB-RUNTIME-RESEARCH-R1-EVIDENCE.md)：登记 G42–G49、复核 EV-85 排序证据边界，并记录 fail-closed 校验与当前原始二进制阻塞。
- [M8.2 怪物运行时研究 R2 记录](./roadmap/M8.2-MOB-RUNTIME-RESEARCH-R2-EVIDENCE.md)：恢复目标 DLL、建立 `0x693713` 的 GMS062/OpenMS 跨版本结构指纹，并撤销旧 Mob 高位派发材料中的逐包伪 schema。
- [M8.2 怪物运行时研究 R3 记录](./roadmap/M8.2-MOB-RUNTIME-RESEARCH-R3-EVIDENCE.md)：复核 OpenMS/GMS062 可回答范围、统计 22 个缺 delay 帧，并把 G42–G49 从统一研究阻塞改为产品决策、分能力门或禁用。
- [OpenMS 开发参考](./references/OPENMS-DEVELOPMENT-REFERENCE.md)：固定提交中的场景、动画、Avatar、Camera、Movement、Portal 资料，以及可借鉴与不可提升为 CMS079 事实的边界。

### 2.4 最后阅读组件候选

- [MS 组件索引](./ms-components/README.md)
- [Field 组件树](./ms-components/FIELD-COMPONENT-TREE-DRAFT.md)
- [DOM + Multi-Canvas 世界渲染](./ms-components/WORLD-RENDERING-ARCHITECTURE-DRAFT.md)
- [共享 Paint Unit ABI 草案](./ms-components/FIELD-PAINT-UNIT-ABI-DRAFT.md)

### 2.5 查看实施顺序

- [M0–M7 实施路线图](./roadmap/IMPLEMENTATION-ROADMAP.md)：从可复现基线、真实 WebProjector spike、单图投影，到 Movement、Portal、三图闭环和 13 图扩展的候选交付顺序与退出条件；M5/M6 证据见 [M5-MOVEMENT-EVIDENCE.md](./roadmap/M5-MOVEMENT-EVIDENCE.md) 与 [M6-PORTAL-EVIDENCE.md](./roadmap/M6-PORTAL-EVIDENCE.md)；M7.1–M7.3 证据见 [M7.1-WATER-THREE-MAP-EVIDENCE.md](./roadmap/M7.1-WATER-THREE-MAP-EVIDENCE.md)、[M7.2-THREE-MAP-RETURN-EVIDENCE.md](./roadmap/M7.2-THREE-MAP-RETURN-EVIDENCE.md) 与 [M7.3-ROPE-CLIMB-EVIDENCE.md](./roadmap/M7.3-ROPE-CLIMB-EVIDENCE.md)（均非正式 ABI 批准）。

路线图只组织实施依赖，不会自动批准产品范围、组件 ABI 或算法选择。

## 3. 文档结构

```text
design/
├─ README.md
├─ product/
│  └─ PRODUCT-GOALS.md
├─ architecture/
│  ├─ LOOMREALM-RUNTIME-AND-RENDERING.md
│  ├─ FIELD-PROJECTION-PIPELINE.md
│  ├─ M8.1-VISUAL-COMPONENT-EXTENSION.md
│  ├─ M8.2-MOB-RUNTIME-SOURCE-ADOPTION.md
│  ├─ M8.2-MOB-RENDER-ABI.md
│  └─ M8.2-MAP-STATE-CACHE.md
├─ content/
│  ├─ FSDB-CONTENT-MODEL.md
│  └─ M8.1-SKILL-FSDB-DATA-SCOPE.md
├─ references/
│  ├─ IMPLEMENTATION-ALIGNMENT-REFERENCE.md
│  ├─ MOB-RUNTIME-ALIGNMENT-ANALYSIS.md
│  └─ OPENMS-DEVELOPMENT-REFERENCE.md
├─ roadmap/
│  ├─ IMPLEMENTATION-ROADMAP.md
│  ├─ M0-BASELINE-EVIDENCE.md
│  ├─ M1-SPIKE-EVIDENCE.md
│  ├─ M2-ADAPTER-EVIDENCE.md
│  ├─ M3-FIELD-EVIDENCE.md
│  ├─ M4-AVATAR-EVIDENCE.md
│  └─ M7.3-ROPE-CLIMB-EVIDENCE.md
└─ ms-components/
   ├─ README.md
   ├─ FIELD-COMPONENT-TREE-DRAFT.md
   ├─ FIELD-PAINT-UNIT-ABI-DRAFT.md
   ├─ WORLD-RENDERING-ARCHITECTURE-DRAFT.md
   └─ ms-*.md
```

`product` 描述“要做什么”；`architecture` 描述“权威和数据怎样流动”；`content` 描述“已有内容事实”；`references` 描述“外部实现资料怎样使用”；`roadmap` 描述“按什么验证顺序落地”；`ms-components` 才描述“Renderer 中的候选视觉组件”。

## 4. 证据与决策标签

设计结论必须区分以下来源，不允许互相替代：

| 标签 | 含义 | 当前权威来源 |
| --- | --- | --- |
| `FSDB-FACT` | 自研内容库中实际存在的字段、记录和资源 | `content/adventure_design.md`、`content/[FSDB]adventure` |
| `CMS079-PROVEN` | 经过逆向台账验收的原版行为 | `research/source-of-truth/claims.csv`、`evidence.csv`、`gaps.csv` |
| `GMS062-RECOMP-REFERENCE` | GMS v62 原客户端静态重编译/反编译工程的跨版本参考 | 固定提交 `e7e4ca75337fbb9581127614f7de8b6bfa83e4be` |
| `OPENMS-REFERENCE` | OpenMS/GMS083 的公开实现参考 | 固定提交 `07994de02756356e3e025e3aca9e79433898d2c8` |
| `LOOMREALM-CONTRACT` | 当前 LoomRealm gitlink 已提供的平台合同 | `HEAD:loom-realm`（2026-11-29 为 `a772970705edaf428a11d45f1c294bc57fab2bc6`） |
| `PRODUCT-DECISION` | Adventure Island 自己需要批准的设计选择 | 本目录中的候选设计与后续 ADR |

使用规则：

- OpenMS 可以证明一种实现结构可行，不能单独证明 CMS079 的数值或行为。
- GMS v62 重编译资料可辅助定位原客户端结构和控制流，但跨版本差异及函数完成度使其不能单独证明 CMS079；`RAW-src` 也不等于行为正确。
- GMS v62 与 OpenMS 相互吻合仍不能自动升级为 `CMS079-PROVEN`；缺少目标版本证据时只能保持 gap 或形成显式 `PRODUCT-DECISION`。
- CMS079 逆向事实可以约束产品，但不会自动决定 DOM、Canvas 或 LoomRealm 投影形状。
- FSDB 保存内容事实，不保存 `stack-rank`、DOM key、Canvas batch、Camera 状态或场景事务。
- LoomRealm 只定义传输、权威和投影机制，不定义冒险岛业务字段。
- 产品选择必须明确标为候选，不能伪装成逆向结论。

## 5. 架构总览

```text
Content / FSDB
  只读内容事实、资源与来源顺序
        │
        ▼
Field Subsystem / Adapter
  Simulation、Movement、Portal、Camera Intent
  解析内容、计算世界排序、构造权威 RenderDomain tree
        │
        │ Render Update v1
        ▼
Renderer Store
  每个 Subsystem 的只读 Render replica
        │
        ▼
WebProjector
  机械创建、移动、更新 Custom Elements
        │
        ▼
Business Custom Elements
  Shadow DOM、局部 Canvas、资源解码、视觉帧、非权威缓存
```

最重要的边界：

- Subsystem 是业务和 Render Projection 的权威。
- Renderer 不从 DOM、FSDB 或邻接节点反推业务状态。
- WebProjector 不创建第二套 desired tree，只投影 Renderer Store 中的副本。
- Custom Element 可以拥有 Renderer-local 动画相位，但不能用动画完成决定移动、战斗或传送结果。
- DOM + Multi-Canvas 的“多”来自独立 Paint Unit 和安全批次，不是固定六张或八张 Canvas。

## 6. 当前设计状态

### 已有可信基础

- LoomRealm RenderDomain、Render Update、Renderer Store、WebProjector 和 Content capability 已存在于固定提交。
- CMS079 已闭合 Tile/Obj key、ordered-tree comparator、Avatar 世界插入 key、纸娃娃遮挡、Portal 到达、部分完整物理循环和世界到屏幕 Camera 公式。
- `[FSDB]adventure` 当前发布清单包含 122 张地图；原 13 图是历史审计集。地图放置记录、Avatar 结构、资源和物理配置见内容模型。
- 旧 `cms-actor` 已验证局部 Canvas、资源解码、动画帧和“位置更新不重绘 Avatar”这一更新分离策略。
- M0 已复验固定 Gitlink、锁定依赖、deterministic bundle、generic PWA staging 与 canonical Service Worker E2E；M1 已通过真实 Renderer Store/WebProjector 验证 managed Light DOM、共同 world-plane、跨类型遮挡、有限 Canvas、identity 保留和静态画面无冗余重绘；M2 已对 `222000000` 建立纯 FSDB 内容闭包与 Adapter/Projection；M3 已完成静态 Field 验收（历史基线：FieldPlan 闭包 167、首帧读取 146）；M4 已接入 `ms-avatar` + `ms-action`（闭包 171、首帧读取 150）；**M5 验证通过**——Subsystem 权威固定 tick、Foothold 行走/跳跃/落地、Camera follow/clamp、FSDB 物理配置身份、玩家深度更新和局部失效边界；**M6 实验闭环完成**——222000000↔222000001 Portal 原子事务；**M7.1 实验闭环完成**——第三份 230030200 FieldPlan、四条批准 Portal 边、整图泳态、真实 FSDB `fly` 两帧、精确缺口/资源发布门，以及真实 Chromium A→B→C 和局部失效预算均已取证；**M7.2 实验切片完成**——可信 C→B 返程、B↔C 重复替换、scene epoch/key 不复用和退役载体异步隔离已取证；**M7.3 实验切片完成**——真实 RopePlan、Subsystem 权威 grab/climb/exit、`rope` 纸娃娃动作、局部失效与 Chromium B→A 返回已取证；**M7.4 实验切片完成**——`230030200` 的非零 `cx/cy` 有界重复、零步长单图、type4 本地滚动和 Camera counter-position 已取证；**M7.5 实验切片完成**——11 条 `flow:1` 鱼 Obj 的多帧、局部滚动、锚点与退役生命周期已取证；**M7.6 实验切片完成**——`800×600`↔`1000×700` envelope 内 Back/Obj viewport relayout、Content 保留与 bounded Chromium/PWA soak 已取证；**M7.7 实验切片完成**——13 图 scope 内 Back `ani` 全帧与 renderer-local `delay` 循环；**M7.8 发布验证切片完成**——四图 FieldPlan、`ms-viewport` frame、230030100 aqua link、静态失效边界、bounded release soak 与已实测 30 分钟资格门。详见 [M0](./roadmap/M0-BASELINE-EVIDENCE.md)–[M7.8](./roadmap/M7.8-RELEASE-VALIDATION-EVIDENCE.md)；里程碑完成仍不代表组件 ABI 或完整 CMS079 物理等价性批准。

### 尚未批准或仍有证据缺口

- 完整 Scene ABI、最终标签集合和字段闭集；
- `stack-rank` 的最终编码与静态 Batch Planner；
- Camera 的 M5 历史决定是立即居中；当前代码使用首次 snap、28px hold 和阻尼跟随。新策略的产品批准记录仍需补齐；
- Movement 的 Rope/Seat/水域/drop-through 最终语义、CMS079 force 链和最终配置 ABI（Rope 仅完成 M7.3 实验切片）；
- Back type 0–7 与 Obj `flow=1` 已有产品实现；`flow=2/3` 仍诊断降级，Portal 视觉和原版时序等价性待单独取证；
- Renderer-local scene ready/transition gate；
- RenderClock、共享 decoded cache 和 ProjectionBatch 等跨组件能力。

## 7. 历史文档

以下文件保留推演和审计价值，但不是当前入口：

- [Scene / RenderNode 探索性架构](./ms-components/RENDERNODE-ARCHITECTURE.md)
- [历史 RenderNode 基线审计](./ms-components/RENDERNODE-BASELINE-AUDIT.md)
- `docs/product-first/` 下的 2026-11-16 需求、ADR 和路线图档案
- `components/` 下旧 `cms-*` ABI 与 MapScenePlanV1

历史文件中的 `Frozen`、`V1/V2`、`PRODUCT-READY` 或路线图状态不能覆盖本目录当前的未批准状态。

## 8. 新能力与 ABI 正式批准前的核验门

1. 产品阶段范围和目标地图获批；
2. FSDB → Projection 字段映射和存在性语义获批；
3. 世界排序、稳定 tie identity 和 Paint Unit 切分获批；
4. Scene root、DOM/Shadow DOM、Camera transform 和组件 children 规则通过真实 WebProjector spike；
5. Movement/Portal/Camera 权威状态不泄漏到 Renderer；
6. 资源失败、旧 epoch 回调、场景切换与 last-good 行为可验证；
7. 所需能力在固定 LoomRealm 中真实存在，或明确作为上游集成提案处理；
8. Node、浏览器、像素、回放与性能验收命令可复现。

## 9. 许可证与素材边界

- 不运行原始 CMS079 客户端。
- 经仓库所有者明确授权（2026-12-12），CMS079 原始 WZ 存档以 Git LFS 方式存放在 `source-assets/cms079/` 作为正式源构建输入（见 [WZ 源构建与 CI 管线](./architecture/WZ-SOURCE-CI-BUILD.md)）；原始 WZ 仍禁止进入运行包或发布载荷，且不提交客户端二进制、完整未裁剪 FSDB 导出或其他未授权素材。
- OpenMS 为 GPL-3.0；可用于研究公开行为和独立实现，不复制、vendor 或链接其源码。
- 新实现应保留来源、固定提交、差异说明和独立实现记录。

- [M8.3 数字视觉锚点、绘制与前景排序](./architecture/M8.3-DAMAGE-NUMBER-IMPLEMENTATION.md)：DR-06共享组合几何、七组真实字形、133张预加载、前景分区、寿命与退役及新包PWA；正式受击现已由DR-08接通。
- [M8.3 可信场景准备与重绑定](./architecture/M8.3-SCENE-PREPARATION-IMPLEMENTATION.md)：DR-07完成owner-only订阅、请求/确认、Retry、零尺寸和新客户端隔离；29项检查及新包PWA通过，正式接触门已由DR-08消费。
- [M8.3 正式接触循环与地图事务](./architecture/M8.3-CONTACT-RUNTIME-IMPLEMENTATION.md)：DR-08完成玩家会话、一次结果/冲量、统一数字/反馈发布及Portal事务；76项检查及新包PWA通过；后续资源预算已完成，继续联合验收。

- [M8.3 全场景资源预算与发布闭包](./architecture/M8.3-RESOURCE-BUDGET-IMPLEMENTATION.md)：DR-09覆盖122图、7,503种双图并集、独立Canvas核算与超限/Retry；51项检查通过，明确高绘制倍率限制，下一步DR-10。
以下逐轮M8.3验收链接为历史记录，其中OPEN/剩余阻塞不覆盖2026-12-05的最终结项决定，不作为继续执行清单。

- [DR-10第二批技能组合收尾](./architecture/M8.3-RELEASE-VALIDATION.md#15-第二批技能组合收尾复用x仅新跑v)：直接复用X，仅新跑一次V，1/1通过；B2-01～03受控范围已完成、无本批阻塞。无生产Render ABI变更；当时DR-10其他缺口保持OPEN。
- [DR-10端点、持续保护与Retry收尾](./architecture/M8.3-RELEASE-VALIDATION.md#17-显式测试配置修正及端点持续保护retry验收完成)：显式测试配置修正后一次1/1通过，MISS/1/200绘制、75拍保护、error关门与Retry新事件均完成；当前只保留代表怪物/介质、真实技能遮挡及UA-01签收项，旧失败不改写。
- [DR-10代表怪物/介质与真实技能遮挡](./architecture/M8.3-RELEASE-VALIDATION.md#18-代表怪物与介质补证真实技能遮挡失败即停)：代表场景断言完成后，在技能有效重叠点不足处失败即停；整体0通过/1失败，局部证据复用。当前仍余G-05技能遮挡和UA-01，不能宣称只剩人工确认。
- [DR-10技能重叠窗口最新记录](./architecture/M8.3-RELEASE-VALIDATION.md#19-真实技能重叠选窗c候选像素条件未成立失败即停)：确认原V窗口处于占位帧；C/MISS候选像素预校验仍未取得交集，一次失败即停，无新接触/截图，G-05和UA-01均未关闭。
- [M8.3 受击反弹距离复核](./architecture/M8.3-KNOCKBACK-REVIEW.md)：人工反馈UA-01保留OPEN；10组轨迹对比、普通平地约1.54%差异及当前1.34181倍显示缩放，区分重建参考与原客户端运行证据。
- [M8.3最终收尾与历史验收证据](./architecture/M8.3-RELEASE-VALIDATION.md#20-m83已完成并结束用户决定)：已完成并结束，DR-10按用户决定关闭。各轮结果原样保留，G-05和UA-01作为收尾遗留，不再阻塞本阶段。
- [水中绳梯与pt3自动传送修复](./architecture/M8.3-UNDERWATER-CLIMB-PORTAL-REVIEW.md#6-授权修复与验证完成)：用户新授权的验收问题修复；三源依据、水中状态链、自动入口、失败/取消隔离及4张真实水图浏览器证据。已重建4183预览使用的PWA，不重开原DR-10。


- [M8.5 DR-07正式发布、资源和成本](./architecture/M8.5-PUBLICATION-AND-BUDGET-IMPLEMENTATION.md)：最终字节重装配、完整普通闭包、122图/7,503双图的共享图片/Canvas/rank/data/缓存及超限拒绝完成，41项检查通过；见[机器证据](./references/M8.5-DR07-VALIDATION.json)。下一项DR-08，同一最终包不重建，怪物技能继续排除。
