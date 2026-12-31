# World Travel 三种形态与技能按键改造方案

本文留存早期双键变身方案。当前两款产品均使用逻辑键 N 循环变身或开关能量，详见[双职业操作与取证](brawler-striker-research.md)和[现行按键表](../../projects/world-travel/README.md#操作与变形)。

2026-12-15 · 已接入 World Travel 的 source-build 和运行时。以下保留设计依据和验收步骤。实际生效的绑定见 [skills.json](../../projects/world-travel/content/skills.json)。

### 实施结果

- 180 张地图与 16,290 组地图组合均通过资源预算。单图活动技能资源峰值 172 项，跨图峰值 205 项、15,653,024 字节。音频共 16 首音乐与 175 个去重短音效，按客户端最多 4 个并发读取，避免冷启动时与场景图片竞争全部读取名额。
- 正式构建生成带摘要的 `struct.AdventurePlayerSkillPlan/travel.v1`，并与原 M8.6 战斗策略交叉验证。旧版本和历史回放沿用原始输入表。Battle 仍使用独立配置。
- 实测去重后，1100、1101 和四招新增特效分别使用一张图集。三张图集随场景清单一起准备，形态切换同步完成。玩家清单共 102 项，解码后 13,544,344 字节，替代旧清单的 186 项。下文第 6 节的按形态异步加载作为超预算时的备选，当前无需在输入链路引入网络或解码等待。
- [判定配置](../../projects/world-travel/systems/adventure-map/avatar/form-skills.mjs) 采用产品计时。半月踢为 360 ms，百裂拳为 240 ms，碎石乱击为 630 ms，光速拳为 450、720、990、1260、1620、2070 ms。光速拳在首段锁定最多一个目标，后续逐段重验，不补选。四招使用基础 effect 与 hit/0 分支。半月踢额外复用间隔为 160 ms，避免连续群攻占满伤害数字槽。
- [成品检查](../../projects/world-travel/scripts/test-hub/verify-form-skills.mjs) 使用包内地图、人物与战斗数据，逐一验证六招左右两侧的受理、命中节点与伤害。浏览器验证使用键盘和模拟标准手柄，覆盖变形互斥、换图、解除和实际音效。可在项目目录执行 `node scripts/test-hub/validate-pwa.mjs`、`node scripts/m9/verify-browser.mjs --normal-combat` 和 `node scripts/m9/verify-browser.mjs --audio-combat`。

## 1. 玩家操作

South 固定跳跃，East、North、LB、RB 按当前形态查询。这里的 E、N 表示手柄右、上面键。键盘 E 是 rightBumper。下表使用未互换的标准布局，键盘写的是浏览器实际读取的键。

| 逻辑按钮 | 标准手柄 / 键盘 | 普通 | 超人变形 | 超级变身 |
|---|---|---|---|---|
| south | A / Z | 跳跃 | 跳跃 | 跳跃 |
| east | B / X | 超人变形 | 取消，回普通 | 忽略 |
| north | Y / V | 超级变身 | 忽略 | 取消，回普通 |
| leftBumper | LB / Q | 半月踢 | 碎石乱击 | 索命 |
| rightBumper | RB / E | 百裂拳 | 光速拳 | 金手指 |

采用“原键取消、另一变形键无效”。按另一形态键既不退出当前形态，也不排队。切换必须先取消、松开目标键、再按一次。West / C 不再绑定技能。South 恒为跳跃意图，是否真的起跳仍按当前物理、攀爬、动作锁和地图规则判断。

两个产品直接使用 LoomRealm 的标准手柄映射。[Battle 技能配置](../../projects/shared/avatar-presets/dragon-knight/skills.json)和 Travel 的三种形态都绑定 leftBumper、rightBumper。LT、RT 和键盘左 Shift、左 Ctrl 预留。

若今后统一公共输入组件，Travel 要固定物理 South 时，应关闭该产品的 S/E 面键互换或给 South 单独保留位置。仅禁止技能占用逻辑 south，挡不住输入合并后的面键互换。此次不改 Battle 已有的玩家偏好。

## 2. 配置设计

建议新增 `projects/world-travel/content/skills.json`。下例是待实施配置。变形动作和系统取消由状态机解释，不给取消伪造技能 ID。表中普通攻击取满级，超人变形取 20 级以满足超级变身的原始前置，超级变身沿用现有 1 级。等级属于建议值，可独立调整。

```json
{
  "formatVersion": 1,
  "forms": {
    "normal": {
      "bindings": {
        "east": "5111005",
        "north": "5121003",
        "leftBumper": "5001002",
        "rightBumper": "5001001"
      }
    },
    "transform": {
      "enterSkill": "5111005",
      "morphId": "1100",
      "bindings": {
        "east": "cancel",
        "north": null,
        "leftBumper": "5111006",
        "rightBumper": "5121007"
      }
    },
    "super": {
      "enterSkill": "5121003",
      "morphId": "1101",
      "bindings": {
        "east": null,
        "north": "cancel",
        "leftBumper": "5121005",
        "rightBumper": "5121004"
      }
    }
  },
  "levels": {
    "5001002": 20, "5001001": 20,
    "5111005": 20, "5111006": 30, "5121007": 30,
    "5121003": 1, "5121005": 30, "5121004": 30
  }
}
```

- 配置只写玩家可选内容。资源路径、动作、前置、时长、攻击范围和合法等级由构建器读取 CMS079 并校验。逻辑形态取自当前身体，禁止另建一个可独立修改的“当前技能页”。
- 构建时校验键集合、已知技能、等级、每个形态的攻击与动作匹配、入口和取消键一致。显式禁用的面键仍要消费输入。即使配置出错，运行时也要拒绝从一种变形直接进入另一种。
- 仅按下边沿施放，忽略 repeat。先结算已经过去的模拟时间，再读形态和控制状态。同一次输入批次用同一形态快照，最多受理一次技能或取消。建议双变形键同按时保持现状，按住 LB 跨形态或跨图不自动释放新技能。
- 本轮保留现有的技能动作锁、攀爬、过图、眩晕、封印和地图限制。取消和攻击分别判断，允许现有规则下的主动解除。保留当前变形持续时间 120 秒、到期和怪物驱散逻辑。WZ 带有额外冷却与消耗字段，本轮建议沿用 Travel 玩法，不新增数分钟的变身冷却、MP 门槛或新的伤害公式。

## 3. 原始资源和验证结果

核对本地 CMS079 的 String、Skill、Character、Morph 和 Sound 归档。8 个技能均有可解析的 Use 声音，6 个攻击均有 Hit 声音。声音引用可解析不等于浏览器已经完成解码与播放验证。

| 角色状态 | 技能 | 动作或形态 | 核对结果 |
|---|---|---|---|
| 普通 | 半月踢 5001002 | somersault | 等级上限 20，最多 6 个目标，9 帧，含移动、旋转和首尾零时长帧 |
| 普通 | 百裂拳 5001001 | straight | 等级上限 20，1 个目标，原始两帧延时为 -240、360 毫秒 |
| 进入超人 | 超人变形 5111005 | 1000 → 1100 | 女版取 1100，1 级和 20 级均为 120 秒 |
| 超人 | 碎石乱击 5111006 | shockwave | 16 帧，30 级最多 6 个目标，存在 effect 及 effect0～3 |
| 超人 | 光速拳 5121007 | fist | 25 帧，30 级 attackCount 为 6。等级行无 lt/rb 和 mobCount，残影 knuckle/fist、barehands/fist 均给出 (-85,-60) 到 (0,10) |
| 进入超级 | 超级变身 5121003 | 1001 → 1101 | 女版取 1101，1 级持续 120 秒 |
| 超级 | 索命 5121005 | snatch | 11 帧，30 级最多 6 个目标，沿用地图限制与 270 毫秒判定 |
| 超级 | 金手指 5121004 | demolition | 11 帧，30 级单目标 8 段，沿用 540～1800 毫秒的 8 个节点 |

技能等级行给出基础 Morph 编号。女版映射按本地 OpenMS 参考实现 `client/src/skills/skill-forms.js` 中的 morphId 及本地 Morph 归档核对。本产品明确选择女版，保留技能 ID 和当前人物装备，不从脸型、发型或武器推断性别。两个形态均要带齐站、走、跳、趴、飞、坐、梯、绳八类动作。

**普通人物可行性已试编译。** 在临时目录对当前 12 项装备配置加入 somersault、straight 和依赖姿势 swingPF、stabT2、stabO1，复用已有 alert、swingP2、swingT2。现有角色适配器生成了普通和受击两份计划，序列化约 213,687 和 213,684 字节，低于 262,144 字节限制。未写入正式资源。生产构建应递归收集转向动作，检查缺失、循环、负延时语义和零延时首尾帧。半月踢的姿势位移先只作用于绘制，避免玩家坐标重复移动。

**需要单独标定的攻击。** 动画帧数、音效数和攻击段数互不等价。普通两招和碎石乱击建议先按单次结算，光速拳建议单目标六段，后者的单目标为产品决策。命中时点须结合动作、分支特效和参考实现逐项验证，尤其不能把光速拳的 25 帧等距拆六段。碎石乱击的多组 effect 不能直接叠播或视为多次伤害。保留原始分支，验收选定的触发规则。女版金手指有 3 帧没有 lt/rb，沿用现有 source-absent 规则并测试受击，不借用男版矩形。

## 4. 代码分层与修改位置

现状是 Travel 把 C/X/V 分别写死为超级变身、金手指、索命，要求攻击时身体必须是 1001。普通角色只负责移动和受击。目标是同一份构建产物驱动输入、身体、攻击、音画和测试，两种宿主都使用同一套逻辑。Battle 可以继续独立消费自己的平面绑定表。

### 4.1 构建和内容校验

1. 在 [source-view.mjs](../../projects/world-travel/scripts/source-build/source-view.mjs) 的 ROOT_DOCUMENTS 纳入新配置，在 [source-build/build.mjs](../../projects/world-travel/scripts/source-build/build.mjs) 与 [test-hub/build.mjs](../../projects/world-travel/scripts/test-hub/build.mjs) 共用编译步骤。配置、提取器、所选源数据参与版本摘要。产出带版本的玩家技能计划，按形态提供绑定、身体动作、属性、接触框、效果、声音和攻击参数。运行时通过现有内容服务读取，不直接读仓库 JSON。
2. [旧导入器](../../projects/world-travel/scripts/wz_fsdb/import_skill_content.py) 和 [旧读取器](../../projects/world-travel/scripts/pwa/read-adventure-skill-content.mjs) 的来源白名单有历史约束。为新计划增加构建期提取和校验，保留 M8.1 / M8.6 的存量数据、摘要与回放。只打包计划会引用的资源。
3. [extract-avatar.py](../../projects/world-travel/scripts/test-hub/extract-avatar.py) 导出普通攻击的动作依赖，[initial-avatar.mjs](../../projects/world-travel/scripts/test-hub/initial-avatar.mjs) 将两招传给 additionalActions。同步生成受击外观的动作与接触数据。普通帧的时间轴须与 ms-avatar 实际绘制一致，不能将负延时直接截成 1 毫秒。
4. [audio-content.mjs](../../projects/world-travel/scripts/test-hub/audio-content.mjs) 从三张表收集去重的 8 个 ID，过滤空值和 cancel。检查 [extract-audio.py](../../projects/world-travel/scripts/test-hub/extract-audio.py) 的来源清单和音频预算。进入形态或攻击正式受理才发 Use，命中才发 Hit。取消、拒绝和换图恢复不重播变形音效。

### 4.2 输入和身体状态

- 在 [avatar-body-action.mjs](../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs) 旁增加纯函数 resolveSkillCommand，输入为当前身体、逻辑按钮、已验证计划。返回未绑定、已禁用、进入、取消、攻击。South 留在移动链路。技能判断从按钮名和特定 ID 改为命令类型。禁止靠“已变身就切回普通”的通用 toggle 处理两个变身键。
- [avatar-skill-admission.mjs](../../projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs) 目前用“非 5121003”判断攻击，[logical-host.mjs](../../projects/world-travel/systems/adventure-map/hosts/logical-host.mjs#L65) 用“非 west”判断。两者要共用命令解析和准入逻辑，保留各自时钟推进及写入事务。重复、禁用和被拒绝的技能输入不触发其他技能。若底层逐条派发事件，须在输入层按同一采样批次处理冲突，不能假设能观察到未来事件。
- 沿用 [body-carrier.mjs](../../projects/world-travel/systems/adventure-map/avatar/body-carrier.mjs) 的 activeBody、morphRemainingMs 和 reuseDeadlineBySkill。普通身体映射 normal，变形按 morphId 反查。进入时按配置等级读属性，去掉只读 5121003 第 1 级及固定写 1001 的路径。保留 Travel 现有步行速度，只应用当前形态的跳跃加成。主动取消、到期和驱散走同一退出逻辑，按原有原因处理攻击收尾。
- [skill-presentation.mjs](../../projects/world-travel/systems/adventure-map/presentation/combat/skill-presentation.mjs) 把单一 plan.morph 拆成按形态索引的身体和动作。普通攻击由 ms-avatar 显示，两个女版身体由 ms-morph 显示。保留普通角色模板以便取消后恢复原装。更新 [logical-definitions.mjs](../../projects/world-travel/systems/adventure-map/hosts/logical-definitions.mjs) 的身体、动作路径及动作结束规则，避免两套同名站立、走路动作互相覆盖。
- 同步更新 [接触数据准备](../../projects/world-travel/systems/adventure-map/combat/contact/contact-runtime.mjs)、[帧选择](../../projects/world-travel/systems/adventure-map/combat/contact/contact-frame-selection.mjs) 和 [subsystem.mjs](../../projects/world-travel/systems/adventure-map/subsystem.mjs) 的玩家投影。受击框、挂点、朝向和画面必须读同一身体的同一动作帧。先检查 MSC 能否消费新数据，只有通用帧格式或资源管理确实缺能力时才扩展 MSC。技能 ID、形态和按键策略全部留在 Travel。

### 4.3 攻击判定和反馈

- [player-attack-runtime.mjs](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-runtime.mjs#L29) 每步都会取消非变形攻击。施放时记录场景、身体实例和技能，结算时校验是否仍匹配。仅在身体失效、形态过期、切图等既有取消条件成立时中止，保留 dispelledCast 的特殊收尾。[avatar-combat-queries.mjs](../../projects/world-travel/systems/adventure-map/avatar/avatar-combat-queries.mjs) 需传递足够的身体身份。普通攻击要实测扣血及伤害数字。
- [player-attack-content-plan.mjs](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-content-plan.mjs) 从固定 30 级、两技能改为按等级和技能生成。每招明确可用姿态、攻击速度、复用间隔、判定时间、范围来源、目标上限、重复命中和反馈。先沿用地面施放限制，索命保留 fieldLimit 位 2 校验。光速拳首段选定一个目标，后续节点按同一目标是否仍有效结算，每段只命中一次，不能把六段当成六个目标。
- [attack-feedback.mjs](../../projects/world-travel/systems/adventure-map/combat/player/attack-feedback.mjs) 与 [反馈投影](../../projects/world-travel/systems/adventure-map/presentation/combat/attack-feedback-projection.mjs) 支持没有怪物标记的技能，也支持多个 hit 分支。结算、死亡和奖励沿用现有战斗事务，不从动画回调触发伤害。
- [player-attack-state.mjs](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L53) 对地图和攻击策略做一致性检查，[mob-skill-content.mjs](../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs) 还核验旧玩家计划摘要。构建时先验证历史基础计划，再合成带独立版本摘要的完整攻击策略，供地图和攻击所有者共同使用。两处同时验证新旧版本的对应关系，拒绝缺项或混版，保留旧内容的完整性检查。

## 5. 跨地图保留形态

[portal-handoff.mjs](../../projects/world-travel/systems/adventure-map/portal/host/portal-handoff.mjs#L36) 在准备目标接触数据时创建普通角色，[安装目标状态前](../../projects/world-travel/systems/adventure-map/portal/host/portal-handoff.mjs#L70) 又创建一次。[逻辑宿主](../../projects/world-travel/systems/adventure-map/hosts/logical-host.mjs#L193) 也会重置身体。只在切图后补一次变身会导致第一帧画面、受击框和计时出错。

建议两种宿主共用无副作用的 prepareBodyArrival，沿用已有 prepare / publish / install 顺序。

| 内容 | 交接规则 |
|---|---|
| 形态和增益 | 最终交接前读取最新已提交的身体、女版 morphId、剩余模拟时间和属性。如果加载中已过期或被驱散，按普通形态到达 |
| 技能复用时间 | 各技能取 max(0, 旧截止时间 − 旧模拟时钟)，相对目标战斗时钟重建。身体时钟与目标攻击时钟一起起算，保持 [施放注册时钟检查](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs#L92) |
| 场景内状态 | 分配新 sceneEpoch 与身体键。丢弃旧地图的施法、命中队列、目标、视觉残留、淡入和变身特效。按目标出生点和姿势重新选动作。保留原有方向键交接规则 |
| 普通模板和活动身体 | 始终保存目标地图原始 avatar 模板。用实际到达身体准备绘制、受击框和控制反馈，取消时从模板生成新的普通身体 |

1. 调整 [crossMapBodyRoot](../../projects/world-travel/systems/adventure-map/presentation/combat/skill-presentation.mjs#L214) 和 [mob-render-projection.mjs](../../projects/world-travel/systems/adventure-map/presentation/field/mob-render-projection.mjs#L84)，让目标渲染树的第一次发布就带正确身体和键值。检查 [subsystem.mjs 的安装逻辑](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L876)，避免把目标树的首个 morph 子节点当作普通模板。
2. 目标地图、战斗、接触、声音和资源都准备成功后原子发布。准备和发布失败，释放候选资源，原图继续使用最新状态。异步等待后重验场景和身体版本，不能用传送开始时的旧快照复活形态。
3. 验收例为超人形态剩 73 秒，加载期间实际推进 2 秒模拟时间，落地剩 71 秒。第一帧是 1100，LB 为碎石乱击，按 East（键盘 X） 后恢复原装。暂停期间不额外扣墙钟时间。跨图不续时、不重放进入效果、不继承旧地图攻击。这里不引入刷新网页后保存人物状态的功能。

## 6. 资源预算和切换失败

[技能图缓存](../../src/presentation/components/ms-skill-visual/src/skill-resource-cache.mjs#L10) 限制单份清单最多 256 项，解码后最多 32 MiB。单清单先检查长度再去重，所有同时持有的资源还会合并校验。拆成多个清单同时常驻也可能超出上限。

女版 1100 为 71 + 16 + 25 = 112 帧，1101 为 71 + 11 + 11 = 93 帧。按每帧一项，再加两组变形特效 14 项和两套数字 42 项，合计 261 项，尚未计入攻击、命中和怪物效果。这是按帧估算，实际唯一图数与字节数须在构建后测量。

- 把共享资源、普通身体恢复所需资源、当前形态和地图专属资源分开。改造 skillResourcesRenderNode、withAttackResources 和 [地图资源准备](../../projects/world-travel/systems/adventure-map/subsystem.mjs#L378) 的清单生成。变形前准备目标资源，复核场景、当前身体、请求有效性和技能准入，成功后一次提交。准备失败保持原形态，不开始计时或发声。等待期间允许取消待处理请求，禁止第二次按键绕过状态机。
- 取消、驱散和到期必须随时能回到普通身体。按需加载普通攻击特效时，未就绪前不受理对应攻击。旧特效结束或清除后释放其资源。核算普通与变形交接、跨图新旧资源同时存在和连续取消再变身的峰值。若仍超限，优先去重、缩短资源重叠时间或评估图集，避免直接放宽共享缓存限制。
- 扩展 [audit-costs.mjs](../../projects/world-travel/scripts/test-hub/audit-costs.mjs)，重新计算正式包 180 张地图、含同图的 16,290 组地图组合及三种身体下的峰值。不得沿用只覆盖旧技能的预算报告。分别验证离线启动、首次变身、重复切换和丢失资源后的回退。

## 7. 推进顺序和验收

| 阶段 | 交付与通过条件 |
|---|---|
| 1. 配置和资源验证 | 编译新表，核实两套女版全动作、普通人物攻击、音频和新旧策略摘要。标定四个新增攻击的命中时间、范围、特效分支与复用间隔。先在代表地图测峰值 |
| 2. 纯逻辑和输入 | 测完三形态 × 五键、West 留空、重复按下、另一变形键、双键、动作中取消、到期和驱散。相同输入下浏览器宿主与逻辑宿主的受理结果、身体和计时一致 |
| 3. 战斗与画面 | 逐招测左右朝向、伤害、空挥、目标上限、多段去重、死亡、受击、控制状态、声音和资源释放。半月踢不改变角色物理落点，普通攻击不会下一步被取消 |
| 4. 换图 | 两形态覆盖同图传送、往返跨图、自动传送、电梯、怪物放逐、加载时到期或驱散、切图失败。检查第一帧、首次受击、第一次攻击、冷却剩余和取消后的 12 项装备 |
| 5. 发布回归 | 正式 PWA 重建，执行全量预算和离线流程。标准手柄与键盘实测。Battle 原四键、肩键映射、South 跳跃及现有用例保持通过 |

优先扩展 [技能准入测试](../../tests/regression/avatar-skill-admission.test.mjs)、[动作测试](../../projects/world-travel/systems/adventure-map/test/skill-presentation.test.mjs)、[跨图交接](../../tests/regression/portal-handoff.test.mjs) 和 [跨图取消](../../tests/regression/portal-cancellation.test.mjs)。同步迁移 [PWA 验证](../../projects/world-travel/scripts/test-hub/validate-pwa.mjs) 与 [浏览器验证](../../projects/world-travel/scripts/m9/verify-browser.mjs) 里旧 C/X/V 的操作序列。[历史对比工具](../../tools/verification/compare-original-game.mjs) 保留旧版本按键，以等价操作对照新版 North → RB → LB，单独记录预期变化的女版资源和跨图状态，不重写历史基线。
