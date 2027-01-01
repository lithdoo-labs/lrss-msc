# MSC 怪物 15 项统一实施与验证

**后续变化**　[18 项实施记录](implementation-r7.md)已覆盖本页后续复核发现的缺口，以下数据按 r6 理解。

**后续复核**　这是本轮 15 项的实施快照。[49 项完整复核](residual-audit.md)另查明 43 的 WT 6 号父延时遗漏，15、16、18 仍有可对照的运动分支。BB 17 个出生轨槽的核验范围保持不变。

本次按[整体计划](../../../architecture/mob-fidelity-plan.md)和[49 项裁定](../../../architecture/mob-fidelity-decisions.md)处理 **01–07、15、16、18、27、28、32、43、48**。15 项均有实际实现和定向验证。34 的 WT 手动解除已在此前接入，此次与 32 联验。证据仍有边界，尤其是 18 的强制回出生点、48 的两类对白。保留在原编号下，不额外拆项或改变 [ADR-008](../../../decisions/ADR-008-mob-fidelity-scope.md) 的六类产品自定范围。

## 逐项结果

| 编号 | 本次实际变化 | 验证和证据边界 |
|---|---|---|
| 01 | BB 扎昆三段本体 attack1 跟随各自主轨播放附加帧，近透明占位计时，包含淡变和缩放 | 第三帧起点 2110、1310、1310 ms，见 [BB 复核](bb-restoration.md) |
| 02 | 三段 attack2 在 1100 ms 从视觉矩形按支撑高度取列，独立五选一 | 按 100 px 分列，保留更高的原攻击判定。偏移分布为采用值 |
| 03 | 第 3 臂落火分批生成，已发出的画面按原龄结束 | 三组选一，子轨 300 ms。批次、插值和位移仍为跨版推断 |
| 04 | 第 4 臂 attack2 在 700 ms 启用六组雷列，主轨占位保留 1710 ms | 已核第六组和 150 px 间距。与 03、110/3 同时显示和分别退出 |
| 05 | WT 司令保留三组散落变体，与 03 [共用时钟](../../../../src/presentation/projection/mob-scatter.mjs) | 四图 9 个放置，600 ms 仅一次命中判定，身体结束后特效继续至 1820 ms。[WT 两轨复核](wt-tracks.md) |
| 06 | WT 飞弹从出生时绕源原点转动，弹道、碰撞框不转 | 五图 104 个放置。200 ms 周期有字段，旋向沿用 MSC。两种朝向都比较有无特效的战斗记录 |
| 07 | WT 往返播放同步贴图、时长、透明度、身体框、接触和选敌 | 默认 6 种 7 图 127 个放置，含 M11 共 13 种 65 图 1064 个放置。逐一核对 40／76 个播放位置及快照 |
| 15 | 自由怪巡游按地形组、段、沿段距离、高度选点 | [35 图 653 个放置](flight-return.md)，含陆空 496、水中 157，另核六只动态后继 |
| 16 | 锁定后按玩家相对位置抽点，到达或目标偏离再选 | 60–119 次是选点次数。检查耗尽、暂停、同一目标续期、异会话断开和恢复 |
| 18 | 追击期限、固定怪距离、不可达和选点耗尽分别触发释放。恢复巡逻和攻击资格 | [七图索敌](aggro.md)与[脱战复查](flight-return.md)通过。强制回出生点的触发和路线尚未证实，详见下文 |
| 27 | 扎昆第 7、8 臂按出手当步脚下支撑判断跳避 | [同一矩形内对照](jump-attack.md)，站地各一次，起跳当步均零次。与 WT 共用支撑采样 |
| 28 | 两臂释放时独立震屏，偏移只作用于镜头 | [实包宿主](check-altar-quake.mjs)四组场景在 7140／6280 ms 触发，8640／7780 ms 恢复。发布失败回滚、重试和暂停通过。振幅和衰减仍属估计 |
| 32 | WT 122/1 禁新跳、下跳与持续按跳，在途轨迹不变。解除或到期当步恢复 | [15 图 32 个放置](check-weakness.mjs)和[输入对照](../../../../projects/world-travel/systems/adventure-map/test/map-combat-runtime.test.mjs#L1193-L1315)。来源与概率按本等级，禁跳参照 BB |
| 43 | BB 仅在子体实际生成后播放出生表现，锁定出生点 | 祭台 11 槽的 5 号等 660 ms 再播 12×90。闹钟和鱼王 6 槽的 1 号即时播 4×100。编号映射及 1 号时长仍为推断 |
| 48 | WT 按本体名称和隐藏标记显示受击名牌 | [核对 207 个名称](wt-display.py)，排除 4 个隐藏模板。[实包攻击](check-display.mjs)核对出现及 5 秒到期。两类对白缺触发证据 |

## 重点复核

### 18　脱战后恢复哪些行为

[062 与 OpenMS 对照](flight-return.md)区分主动取得目标、受击续期、自由追击次数、目标期限、失去目标和重生。旧图仍保留原合同，新图附加 `mobPursuit=1`。共同期限取 180000–239999 ms，在首次严格超过期限的一步清理。固定怪另查半开矩形。地面和固定怪连续 2 秒不可达退出属于 WT 采用。清目标时结束未结算的攻击、弹体及技能占用，保留受击、击退、异常自身的时钟及已结算的施放计次。自由怪同次改选巡游点，地面怪在合法路线上移动，固定怪保持原位。新正伤害可再锁定，主动怪另核离开再进入和攻击重新可达。

079 的放置坐标、rx 和 15 个自由模板未给出强制归位条件。062 清目标、状态切换、控制对象更换均未找到必须走回或传送回出生点的调用。OpenMS 的出生点重置见于退场重生。**目前没有加入存活怪物必回出生点、脱战瞬移或强制清空状态。** 若后续取得同版记录，应在同平台远端、跨平台受阻和飞离出生区三种条件下，分别核对清目标后的第一步、反复终点、停留、瞬移、重锁和攻击恢复。HP、MP 回复单独按产品设计。

### 07、48　同一源帧、名称与对白

[生成器](wt-display.py)核对项目固定解析器和档案摘要。动作沿画面链接取帧，名称和隐藏属性从本体取。[播放计划](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-display.mjs)在新图 `mobDisplay=1` 下只展开一次。以 5100000 为例，三个 120 ms 源帧按 0、1、2、1 播放，周期 480 ms。往返端点次序参照 BB 的单眼怪。062 有帧时长读取，OpenMS 对 zigzag 单独分流，均未证实端点策略。新旧计划摘要不同，拒绝交叉套用相位。

[OpenMS 受击入口](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L683-L701)先设时钟，再分零伤害。[显示条件](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-renderer.js#L263-L277)排除 hideName、HPgaugeHide、damagedByMob。WT 采用 5000 ms，MISS 也可触发，致死撤下。6130101、6300005、8130100、8220001 都有 HPgaugeHide。名牌使用普通文本，跟随脚点，不改变接触、出手和受击结果。组件验证覆盖朝向和隐藏。

079 Mob.wz 全档直接定义动作对白的 37 个模板均有 info/speak，其中 35 个有死亡对白，16 个同时带 con。驮狼雪人 8220001 的 die1/speak 有 prob=100，info/speak 另有任务 3105 状态 2、宠物 5000020 和 hp=100000。062 和 OpenMS 没有定位到决定这两条路径关系的读取逻辑。死亡是否独立、条件如何组合、何时检验 HP 均待证，未将死亡改成无条件发言。

### 32、34　虚弱和手动解除

079 的 3000004、3230301 使用 122/1，50%、30 秒、六帧 affected。062 的提示分支与 OpenMS 可解除表支持异常分类，不能单独证明禁跳。WT 采用 BB 的同族输入限制，保留本等级参数。定点验证直接使用候选技能绑定，覆盖成功与未生效、同类不刷新、980 ms 仍不可解与下一步可解。另在有下层支撑的平台对照实际下跳，核对按住、新按、空中轨迹、到期、同图传送、换图失败和成功。West 默认 C，满 1 秒的新按优先于拾取。

## 本地候选及验证范围

| 产物 | 标识 | 结果 |
|---|---|---|
| WT 默认 271 图 | `loomrealm-pwa-v3-a89b51b1643e3e98c5d0c648824aa8a5655f6072e2939680743afdc552a52f21` | 13636 项，05–07、48 定点验证通过 |
| WT 含 M11 的 505 图 | `loomrealm-pwa-v3-b75c74769258164c2ab5e8a6ad6b9df91c68d0d062e3e3136ab28b13712ab79a` | 14779 项，另验 15、16、18、32，联验 17、34 |
| BB 四场内容 | `projects/boss-battle/.work/restoration/final-bundle.json` | 独立内容构建 4413 项，七项特效测试和四组双臂宿主场景通过 |

WT 用现有 M8.7、Victoria、Helios 和 r5 音频输入，重组角色、地图、运行代码和组件，未重新提取全部来源。两包的 ms-field、ms-mob、ms-skill-visual 均与当前浏览器脚本逐字节相符。BB 由独立内容构建和当前宿主复核，未覆盖正式 dist。附加轨引入后，BB 对未激活的按需技能共享占位，保留原预算。祭台解码峰值 265455656／268435456 字节，额外绘制面和设备开销详见 [BB 预算记录](bb-restoration.md)。

### 复核命令

以下只针对本轮变更。WT 直接读取候选包，省略旧包才需要的派生参数。

```powershell
python -B -X utf8 docs/acceptance/evidence/mob-fidelity/wt-display.py
$evidence = 'docs/acceptance/evidence/mob-fidelity'
$root = 'projects/world-travel/dist/mob-candidate-r6'
foreach ($edition in @('wt','m11')) {
  node "$evidence/check-display.mjs" "$root/$edition"
  node "$evidence/check-wt-tracks.mjs" "$root/$edition"
}
node "$evidence/check-flight.mjs" "$root/m11" --installed
node "$evidence/check-aggro.mjs" "$root/m11"
node "$evidence/check-weakness.mjs" "$root/m11"
node "$evidence/check-altar-quake.mjs" projects/boss-battle/.work/restoration/final-bundle.json
```

[地图派生测试](../../../../projects/world-travel/test/mob-additions.test.mjs)定向通过 4 项，覆盖模板动作、同源花怪、空图与旧版标识，以及中毒标记独立性。三个浏览器组件的生成文件均通过源码一致性检查。其余定向测试见各专题。没有执行全量测试、完整回归、E2E、安装升级、目标设备性能或 079 同版实机逐帧对照。未发布。
