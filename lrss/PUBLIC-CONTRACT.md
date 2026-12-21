# LRSS v1 运行合同

本合同对应 `index.mjs` 和 `index.d.ts`。实现与本地验收由 `npm run test:delivery` 检查；最终状态以 `lrss-msc/DELIVERY-ACCEPTANCE.md` 为准。

## 应用入口与适配入口

应用通过 `createHost({definition, adapter, initial})` 装配。返回接口为 `input`、`prepareTicks`、`query`、`prepareTransfer`、`cancel`、`close`，以及不暴露 Map runtime 的 Avatar 查询。准备和发布分开；只有成功发布才改变已提交逻辑状态。查询返回数据，不授予写能力。

World Travel 提供 `defineWorldTravel` 和 `createWorldTravelHost`，位置为 `projects/world-travel/systems/adventure-map/public-host.mjs`。它们消费原已准入内容，返回独立定义，并在产品私有 WeakMap 中保留原来源绑定。任意手工拼造的定义不能冒充经过原产品准入的内容。调用者不创建 runtime、不安装 executionOwner、不写 AI 目标。

运行原规则最小宿主：

```sh
npm run simulation:host
npm run simulation:host:roundtrip
npm run simulation:host:portals
```

第三个场景明确从原 Portal anchor 开始；不是出生点自然寻路演示。普通攻击和 v5 控制/放逐的输入链由 `delivery public host` 回归单独验证，初始位置和确定性 RNG 条件写入证据。

`Handler`、`createMapRuntimeRegistry`、`TickDriver`、`MapLifecycle` 和能力 provider 是可信产品适配接口。它们允许接入既有状态 schema、资源准备和发布端口；其 `runtime`、`executionOwner` 兼容字段不是应用写接口。对这些字段的引用应限制在产品适配器及独立原实现对照测试内。

## 玩家配置（MSC1）

Handler 为每个 Avatar 保存一份只读的 `configuration`。构造时可选传入初始配置。装备和技能集字段 `equipment`、`skills` 为整套定义的 `{id, revision}` 引用或 `null`，默认均为空。两个 `attributes` 字段 `speed`、`jump` 默认为 100，取有限正数。MSC1 只管理逻辑配置，不解析资源或修改运动、身体和战斗。

适配器将 Handler 的 `avatar`、`prepareAvatarConfiguration` 和生命周期转交给公开宿主。未接入时 `host.avatar.configuration` 为 `undefined`，准备请求抛出 `UNSUPPORTED_CAPABILITY`。接入后调用 `await host.prepareAvatarConfiguration(patch, {signal})`，省略的字段保持原值，包括 attributes 内的单项。纯数据修改同步准备，绑定装备或技能加载器后应使用 await 获取候选。

候选的 `result` 是不可变快照。`assertCurrent()` 校验有效性，`publish(callback?)` 在同步回调成功后提交，`commit()` 等同于无回调发布。回调抛错保留原配置。发布成功、同一玩家的其他候选提交或地图归属版本变化都会使此前候选过期。`cancel()`、中止信号和 Handler 关闭均阻止后续提交。适配器关闭时须关闭其 Handler。已提交配置随玩家跨图保留。详见[设计与阶段计划](../docs/architecture/avatar-configuration.md)。

## 玩家移动属性（MSC2）

`handler.movementConfiguration(base)` 按当前已提交的 Avatar 属性派生移动参数。它与 `handler.stepMovement(...)` 均接收地图原始参数。前者用于查询，后者在内部应用一次属性，调用者应直接传入地图基值。独立的 `stepMovementForMap` 仍只使用传入的物理参数，不读取玩家状态。

行走速度乘以 `speed / 100`，起跳速度乘以 `jump / 100`。默认值返回地图原参数。切换身体不添加系数，减速仍由运动输入提供。提交属性不会改写现有位置和速度向量，之后的模拟步读取新值。

World Travel 无绘制宿主支持 `initial.configuration.attributes` 和 `prepareAvatarConfiguration({attributes})`，暂时拒绝非空装备、技能集引用。公开查询的 `movementConfiguration` 包含当前地图的有效参数和独立的 `activeMotionScale`。旧配置准备的 tick 在属性提交后失效。

## 装备与外观（MSC3）

可信适配器可向 Handler 提供 `loadEquipment(reference, {signal, assertCurrent})`。返回值为包含相同 id 和 revision 的冻结对象，或解析为该对象的 Promise。绑定加载器时初始装备必须为空，首次装配也走准备和发布流程。加载器负责实际内容和资源准入，模拟层只核对引用与生命周期。相同修订沿用原对象，清除装备后返回 null。

`handler.equipmentFor(change)` 只接受本 Handler 创建且仍有效的装备候选，供适配器在同步发布前构建场景。`handler.equipment` 返回已提交对象。两者均不进入公开 Avatar。装备变更还会检查 Actor 是否已被替换或原地修改。失败、取消、过期均保留先前的装备和配置，受信适配器仍负责自身的外部发布边界。详见[装配示例](../docs/architecture/avatar-configuration.md#msc3-装备和角色外观)。

## 玩家技能集（MSC4）

`PlayerSkillRegistry.bindSet(manifest, {buttons, actionsByForm})` 解析版本 1 的技能集。清单包含 id、revision、forms 和 attacks。每条攻击引用必须明确给出 id、revision 和 form，定义须包含非空时间节点和所属身体可用的动作，可选 rank 为正整数。所有形态的 bindings 覆盖相同的按钮。普通形态名为 normal，其他形态提供唯一的 morphId 和 enterSkill，解除键与进入键相同。返回冻结的技能集，提供 `formForMorph(morphId)` 和 `command(form, button)`。后者返回固定版本的攻击、进入、解除、禁用命令，非技能键返回 null。

可信适配器可传入 `loadSkills(reference, {signal, assertCurrent, equipment})`，同步或异步返回与引用匹配的绑定结果。equipment 为当前候选的装备对象或 null。使用加载器时初始技能集必须为空。通过 `handler.skillsFor(change)` 读取本 Handler 的有效候选，通过 `handler.skills` 读取已提交绑定。公开 Avatar 仅暴露 `configuration.skills` 引用。

切换或清除技能集且 Actor 已有状态时，必须提供同步的 `resetSkillState(body, {previous, next})`，从只读快照生成新的逻辑身体状态。适配器负责清除旧施法、变身、效果、连发和冷却。提交前再次核对配置、地图归属和 Actor，发布成功后安装新状态。相同 id 和 revision 复用现有绑定及施法。详见[技能集接入示例](../docs/architecture/avatar-configuration.md#msc4-技能集切换)。

## 整套角色提交（MSC5）

可信适配器为 Handler 同时提供 `loadEquipment`、`loadSkills` 和 `prepareLoadout` 即可在一次 `prepareAvatarConfiguration` 中准备身体、表现与战斗。换装备时会将保留的技能集重新绑定到新身体。仅修改属性不重新装配。技能变化时沿用 MSC4 的重置约定。

`prepareLoadout({configuration, equipment, skills, body, movement, signal, assertCurrent})` 同步或异步返回 `{body, presentation, combat}`。body 必须为可查询的逻辑数据对象，另两项须为已冻结的计划对象。适配器保存外部可变状态时，可传入 `loadoutRevision()` 返回稳定的版本标识。准备和提交时核对该标识、移动状态、战斗驱动、Actor、地图归属与配置。异步准备不得改写已提交状态。

`handler.loadoutFor(change)` 返回有效候选的表现与战斗计划，`handler.loadout` 返回已提交的计划，首次装配前为 null。计划仅供适配器使用。应用通过公开宿主调用原有配置接口。同步发布被拒绝时，身体、计划、引用和属性均不提交。已执行的外部副作用由适配器负责。详见[整套角色接入](../docs/architecture/avatar-configuration.md#msc5-整套角色切换)。

## 定义与版本

Map、MobTemplate、Body、Action、用途几何使用 `version: 1`、非空 `id`、非空 `revision`。核心拒绝未知合同版本，不读取产品 ID 白名单、FSDB、Renderer 或技能等级表。修改定义需使用新 revision；执行已经绑定的不可变定义不因后续登记改变。

PlayerSkillRegistry 的 schema 为 action 与 nodes；MobSkillRegistry 的 schema 为 family 与 events。两个领域分别登记和校验，没有统一的技能基础类或等级 schema。能力与外部依赖由装配方声明。重复登记同一 id/revision、缺依赖及未知能力分别拒绝。注册表内数据复制并冻结，不能用修改输入对象篡改已登记定义。MobTemplate 的 bindings 指定技能 id/revision 和模板 Action，不能用“最新同名技能”替代已绑定版本。

World Travel 把原规则的名称、节点时刻和模板绑定映射到逻辑定义，原来源摘要、采用/禁用范围和 map/seed 身份约束仍由产品检查。`freeze-first` 的原 `null` 帧时长保留，不被改造为假想持续时间。碰撞用途几何和显示资源分离；`msc/appearance.mjs` 声明 Action 到显示 clip/资源的 Appearance，产品的 `mobAppearance` 用它形成实际 Mob 显示数据。

## 状态与 Tick

Handler 持有唯一 Avatar movement、Actor 身体载体、Map 驱动和 Combat 驱动。产品保留原 Body/Action 字段及规则；PWA 的旧 presentation 字段通过 `body-carrier.mjs` 转发到同一逻辑载体，表现 fade/effects 留在 sidecar。兼容 activeCast 中的原 clip 是只读产品负载，核心不据此管理资源。

PWA 与无绘制宿主共用 `prepareActorTicks` 的身体、运动和战斗编排以及 LRSS 的 TickDriver、Map 候选和持续执行协调。20ms、取消优先级、原技能节点、RNG、来袭顺序和控制政策属于 World Travel。关闭绘制不引入另一套逻辑时钟。公开查询的 movementConfiguration 由当前地图、Avatar 属性与 slow 状态派生，不保存第二份权威配置。

Actor 替换候选检查修订和当前身体内容；准备之后的新准入、推进、安装或关闭会使旧候选失效。查询/写授权限于一次同步调用，并与当前 residency 绑定；离图或关闭不能把旧授权用于新图。

## 业务结果

`businessResult` 区分 applied、noop、miss、rejected、cancelled、error。事实具有稳定身份，同一结果中的重复事实拒绝。原数量、伤害、保护、击退、死亡与形态期限由产品 resolver 决定，核心不保存 HP 或装备账本。

`prepareBusiness` 在 Map 私有草稿内调用 resolver。拒绝、取消或错误结果舍弃该 resolver 的草稿写入；此前已经提交的 Map 状态不回滚。World Travel 的持续攻击保留自己的原失败回退：丢弃新节点，按已提交正结果结束一次计次，不撤销已接受的事实。几何空选与无新节点不同；原数值 MISS 也保留。公开 Tick 的控制事实使用地图实例、Mob 实例与 cast 序号标识，区分成功应用、原有槽位忽略和概率未命中；记录不额外消费 RNG。

候选的身份、修订和生命周期阻止重放；结果中的字符串 id 本身不是新的写入授权。`publish` 拒绝时保留原状态。发布后若可信适配器的安装步骤异常，状态报告为 `installation-failed`，候选不能再次发布；不宣称存在外部数据库事务或发布后的补偿回滚。

## Slot 与快照

`Population` 提供显式 Slot 生成、alive→dying、正式退场、再次生成、动态 Slot 和数据快照。生成失败不占位；dying 仍占位；退场后的新实例取得不同生命身份。旧目标和旧候选不能改绑到新生命。动态 Slot 必须由 Map 定义声明，移除要求空位。

快照只接收数据，拒绝 Promise、Avatar 实例和授权函数。恢复检查合同版本、定义 revision、完整固定人口、重复 Slot、生命序号及生命状态。源地图的关闭、缓存替换和唯一活动实例由 MapLifecycle/产品缓存适配协调，不能把 `Population.restore` 当作复制活动世界的许可。

World Travel 继续使用原固定人口与召唤政策：固定 Slot 查询由唯一原 roster 派生，召唤不伪装为固定 Slot；原 snapshot 及缓存格式不变。库的显式生成能力没有被接成产品自动复活、出生分布或新计时器。

## Transfer 与表现 companion

同图准备同步返回候选，保留 Map、人口、时间和 Avatar 身份。跨图准备返回 Promise，允许规定阶段内源 Tick 前进；异步加载完成后采样最新源状态。准备代次、父 signal、关闭和 residency 使迟到结果失效。取消准备不产生一次成功传送。公开 Portal 决策只暴露类型、目标与放逐标志；内部提交计划保留在私有映射，复制/伪造决策不能取得授权。内容加载回调得到源 Portal 的数据副本，不能借回调修改内部来源绑定。Transfer 候选通过显式 `publish` 提交，取消能力只在有准备阶段时提供。

MapLifecycle 的 companion 协议包括 capture、retire、installed；产品准备器负责资源/NPC 的实际候选。World Travel 的 MapSession 使用同一逻辑生命周期，附加原场景、NPC、资源和消费者协调；无绘制宿主省略该 companion。产品 Portal 选择、资源准入和安装步骤仍位于 World Travel。

交接顺序由原适配器明确提供给 `prepareHandoff`：检查、外部发布、依次安装。资源关闭、Map 安装、Combat、Avatar 和表现的先后顺序由固定原实现故障矩阵检查，不扩展为异步整体事务。准备成功不表示外部发布成功，回调返回也不表示跨系统原子提交。

## 失败、兼容与关闭

通用定义错误使用带 `code` 的 ContractError；原产品拒绝码和异常语义保持原样。空闲 Tick 是合法 noop，不作为错误。原 `admit` 的布尔结果仍由产品宿主保留；业务发生的详细结果从已发布 Tick 返回。

close 幂等，结束准备与 residency，并关闭所属驱动；关闭后的查询、输入和旧候选失效。v1 内只允许不改变既有语义的补充。影响字段含义、时序或提交语义的变更需要新的合同版本与迁移说明。
