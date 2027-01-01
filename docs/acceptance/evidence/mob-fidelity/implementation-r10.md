# MSC 怪物 P1–P17 统一复核与验收　r10

在 `feat/msc-mob-fidelity-p1-p17` 上以 [r9 总表](implementation-r9.md) 和 `76cd12cc9` 为基线。沿用原 49 个编号。表中**改动**指本轮有代码或编译数据变化，**复核**指沿用已有行为，**产品**指原有裁定。五项本地**验收**单独跟踪，01 同时有代码改动。复核通过不代表 079 同版行为已经全部证实。

- **本轮落地**涉及 01、09、15、17、22–25、28、38、43 共 11 个编号。17 与 22–25 共用一套方向判断。09 的 WT 128 处及 BB 27 处缺值帧与 43 的出生动画分开计数。未将所有技能和单帧动作统一改成 120 ms。
- **五项验收** 01 三核、08 链接怪、36 免疫、45 BB 四场、46 离线与恢复，均有本地通过记录。08 在 r10 复验两组链接怪重入、固定画面和双向普攻。36 已补齐 WT 冰雷的实际结算。46 新增隔离浏览器存储和四图跨版缓存检查。设备通关、同版画面和整机离线启动仍未验收。
- **尚未实现**的独立行为中，18 的强制回出生点与额外恢复仍无触发条件、路径或恢复量的直接证据。39–44 仍缺原服分配与部分退场条件，48 的未证对白分支没有开放，49 的缺音没有借用其他模板。其余逐项限制见末列。没有把待证行为划入产品豁免。
- **已确认范围**沿用 [ADR-008](../../../decisions/ADR-008-mob-fidelity-scope.md) 和 [BB 已确认规则](../../../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md)。伤害、命中及攻防公式，定时刷新，经验、任务与击杀奖励，联机怪物协议，掉落与拾取，怪物 HP／MP 仍由产品设计。保留 WT 有效施放计次、两端手动解除异常、鱼王 Q14 等明确裁定。怪物存活超时和定时刷新分别判断。

**证据版本**　[CMS079 原档](../../../../source-assets/cms079/manifest.json)、仓库内 079 研究和辅助服务端方法清单，GMS062 `e7e4ca75337fbb9581127614f7de8b6bfa83e4be`，OpenMS `07994de02756356e3e025e3aca9e79433898d2c8`。本机未挂载[资料指引](../../../../projects/world-travel/research/RESEARCH-HOWTO.md)所列 E 盘，无法逐函数核对完整 079 反编译库。跨版解释均保留出处。

## 原 49 项总表

| 原号 | 结论 | 本轮依据与已落地行为 | 剩余证据或验收 |
|---|---|---|---|
| 01 | 改动 | [三核附加轨][vis]改为有符号整除，Chromium 的缩放、透明度和清场通过 | 设备实听与 079 同屏 |
| 02 | 复核 | [祭台随机列][vis]沿用 r9 的支撑顺序，重验列、接缝和过期 | 079 枚举顺序和随机流 |
| 03 | 复核 | [第 3 臂落火][vis]保留四批、粒龄、初速及 128–191 透明度 | 属性实名、透明度跨版推定和中断先后 |
| 04 | 复核 | [第 4 臂雷列][vis]同高接缝保留两段，未改变抽列 | 同版多层次序 |
| 05 | 复核 | [司令散落][vis]仍在 600 ms 出手，双向复测通过 | 同版粒子与打断 |
| 06 | 复核 | [飞弹][vis]按截断端点求初角，双向 200 ms 自转。缺时长修正见 09 | 负角边界及属性实名 |
| 07 | 复核 | [往返动作][motion]端点不重复 | 切回动作的相位 |
| 08 | 验收 | [两组链接怪](check-r8-motion.mjs)重入后身份不变，保留主被动和 noFlip，补验真实后继 | 设备画面 |
| 09 | 改动 | [身体和特效][delay]按已核路径对缺值取 120 ms。座钟 skill2 为 1800 ms，蓝刺豚 attack1 为 1440 ms | 同版缺值读取、动作切换和实机音画 |
| 10 | 复核 | [六种出场与追击](check-r8-motion.mjs)核到四种 850 ms 在 860 ms 开放，另两种在 600、900 ms 开放 | 079 尾帧接触、选敌、出招先后 |
| 11 | 复核 | [停步巡逻][motion]零输入原地跳，未用朝向补横速 | 坡上残速、原随机流 |
| 12 | 复核 | [追高起跳][motion]保留 90 ms 控制相位、异组、较高、严格横界及三取一 | 失败落点与跨台轨迹 |
| 13 | 复核 | [空中控制与死亡](r9-motion.md)沿用上轮 6 组强控、12 组死亡对照 | 强控截速与原服出生步 |
| 14 | 复核 | [自由怪越界][motion]仍先裁位置再修正越界轴目标 | rx 范围与水域阻力 |
| 15 | 改动 | [飞行巡游][motion]按 079 地形目录首次出现顺序选组，保留已存下标。659 个首目标中 514 个改变 | 079 随机流、顶部修正及控制周期 |
| 16 | 复核 | [积分与升力][motion]保持现有参数，36 图 5934 段原序核对通过 | 半加速及同版速度轨迹 |
| 17 | 改动 | [主动索敌][motion]区分特殊实例的 ±300、±100 与普通玩家。[普攻可达性][atk]按招式、当前朝向统一判断 | 特殊状态实名、遮挡和脚点整数化 |
| 18 | 复核 | [回巢与恢复][motion]类型 2 已有越界反向及缩期。未发现返回出生点或额外恢复的调用链 | 类型 1 常量、强制返程条件、路径和额外恢复 |
| 19 | 产品 | BB Q6 保留大黑水雷地追与落层 | 按产品验收 |
| 20 | 复核 | [接触主附框][atk]保留主框内缩和附框独立处理，普攻仍用未收缩玩家框 | 特殊技能与部件附框 |
| 21 | 复核 | [受击][atk]沿用 hit1 相位和 5121007 例外，重验非致命与终止路径 | 079 例外全集 |
| 22 | 改动 | [起手锁定][atk]逐招捕获方向，0 型仍锁世界框，出手时复核当前玩家框 | 原服同拍队列和强控组合 |
| 23 | 改动 | [矩形和有向分段][atk]0、1 型先查当前方向，失败再试允许的反侧。固定画面和逻辑方向分离 | 其他目标及取整 |
| 24 | 改动 | [飞弹][atk]2 型按候选方向确定发射侧，保留原朝向选近边和起手锁定点 | 同版弹速、甲板准入和脚点整数化 |
| 25 | 改动 | [多列][atk]3 型仅用当前朝向的网格，不在反侧补抽。鱼王仍按 Q14 | 079 索引顺序和分布 |
| 26 | 复核 | [WT 跳避][atk]原生与后继共 11 种，梯、绳、游泳及落地边界复测 | 079 标记与水中例外 |
| 27 | 复核 | [BB 双臂][atk]重验支撑、矩形与延迟出手 | 特殊姿态 |
| 28 | 改动 | [双臂震屏][vis]按 30 ms 衰减，20 ms 模拟步下首次偏移 40 ms、复位 640 ms | 079 触发相位、原随机序列及设备体感 |
| 29 | 复核 | [首招][status]079 全档 18 条 doFirst 反例，不按编号擅改权重 | 后续权重、失败重选 |
| 30 | 复核 | [时钟][status]1,078 槽中 21 个缺值均无编号效果帧，未用显示缺省推导施加时刻 | 默认延迟、冷却起点、同拍顺序 |
| 31 | 复核 | [紫刺豚][status]无正伤不抽中毒概率，无公式变化 | 原概率单位、保护与重施 |
| 32 | 复核 | [虚弱][status]禁新跳与下跳，在途继续 | 079 三类输入 |
| 33 | 复核 | [异常并发][status]实跑 OpenMS 同病和限二，不转用未证上限 | 079 同类续期与总上限 |
| 34 | 产品 | [两端手动解除][status]满 1 秒新按 West，复验同拍重新施加 | 按产品验收 |
| 35 | 复核 | [驱散和驱逐][status]两次驱散、三图入口、失效目标 | 原服白名单、入口选择和失败时点 |
| 36 | 验收 | [物魔盾][shields]3 盾 × 2 职业 × 4 时点，24 组 WT 实际结算与 8 组 OpenMS 对照通过 | 施法前支撑、控制器和实机显示 |
| 37 | 复核 | [并发初动][vis]保留独立实例、图标和错峰，复验多个受益者 | 同层优先级 |
| 38 | 改动 | [毒雾][vis]WT 和 BB 按 128→255→128 逐片取整，两个半程为 191 和 192 | 0.8 系数原字节与同层绘制 |
| 39 | 复核 | [超时][life]079 的 135 个计时模板与生成关系交叉。MSC 12 个无计时兼后继或自爆 | 单位、起点及退场画面 |
| 40 | 复核 | [帕兹][life]保留命中后阈值，区分自爆子项和顶层超时 | 动作映射、判定顺序及独立伤害区 |
| 41 | 产品 | BB Q4、Q12 保留雷和单眼怪引爆 | 按产品验收 |
| 42 | 复核 | [死亡后继][life]补证活动表摘除、等待和关联时段。四图 22 父体在退场步生成 132 个后继，出生年龄为零 | 原服分配时刻及出生当步先后 |
| 43 | 改动 | [出生特效][vis]1 号四帧共 480 ms。WT 已发轨可播至死亡姿势中，未发轨取消，重入不重播 | 079 输入时刻、同拍致死及父亡尾轨 |
| 44 | 复核 | [技能子体][life]同点双子生死独立，补验剩一席、父亡清理和重入 | 原服名额、部分生成和父亡存续 |
| 45 | 验收 | BB 四场定向核对换核、清雷、双侧竞争、恢复及判胜，补验座钟和甲板帧时长 | 设备整场通关 |
| 46 | 验收 | [离线与恢复][offline]三包升级、浏览器中断重试与四图缓存检查，另核 100 次暂停恢复 | 设备安装、断网冷启、持久存档迁移和长期内存 |
| 47 | 复核 | [自由层级][motion]维持 270100，106 和 120 怪物地图各取 720 步 | 同版前景、玩家遮挡和设备负载 |
| 48 | 复核 | [条件对白][dialogue]多组任务分支支持任一满足，证据未闭合 | 组合逻辑、死亡独立性、HP、样式和时长 |
| 49 | 复核 | [声音][dialogue]24 项有唯一同文件候选，32 项无。按裁定不借音 | 56 项均缺有效本体声音引用 |

## P1–P17 交付边界

| 计划 | 依据与验收入口 |
|---|---|
| P1、P8 内容 | [缺帧逐模板清单][delay]、[原档与链接](check-r10-delay.py)、[对白和声音][dialogue] |
| P2、P9、P10 运动 | [起跳、巡游、越界、地形原序][motion]及[上一轮控制器](r9-motion.md) |
| P3、P11 索敌与脱战 | [普通玩家和特殊目标][motion]、[主动索敌与出招][atk] |
| P4、P12 普攻 | [四型攻击方向][atk]、[时长][delay]、[命中及多层支撑](r9-attacks.md) |
| P5、P13、P14 技能 | [技能状态][status]、[WT 免疫结算][shields]、[并发和毒雾][vis] |
| P6、P15 生命周期 | [父子退场][life]、[出生轨][vis]、[重入缓存][offline] |
| P7、P16 表现与开销 | [三核、双臂、震屏][vis]、[双向选招][atk]及下表两图取样 |
| P17 版本交付 | [升级、浏览器存储和缓存][offline]。三份本地候选完成封装回读，未发布 |

### 本地候选

以 r9 可读安装内容作为输入。WT 重编 adventure-map 子系统，并回读对照新代码和组件。WT 新版派生计划在校验目录之后修正缺省帧时长，原始清单和旧版地图不变。BB 复用原场景与资源，[定点更新](refresh-r10-birth.mjs)甲板、座钟及鱼王场景中的相应帧和时间表，重编系统和组件。未从 WZ 全量重建产品。以下为去掉 `loomrealm-pwa-v3-` 的标识前 16 位。本地候选位于忽略目录，不随 Git 提交。

| 产品 | 目录 | 标识前缀 |
|---|---|---|
| WT | `projects/world-travel/dist/mob-candidate-r10/wt` | `8787cd162dcbaff1` |
| 含 M11 | `projects/world-travel/dist/mob-candidate-r10/m11` | `4222a8918163c8ad` |
| BB | `projects/boss-battle/.work/mob-candidate-r10/staging/boss-battle` | `e77d052ef4432e69` |

**升级影响**　飞行组继续使用旧数字下标。时长发生变化的 WT 地图派生标识会改变。在[四图对照](check-r10-cache.mjs)中有三图的 r9 非活动地图快照不再适用，重入时按新计划建图。未变的对照图可恢复原快照。此项只覆盖临时缓存。

### 本机采样

[Node 24.19.0 探针](check-presentation.mjs)以 r10 含 M11 候选取两张高密度地图。每图三次，每次预热 60 步、采 240 步，包含选敌、运动和场景投影。各核对 39 次层次、动作、帧和位置，轨迹重复一致。未计浏览器绘图、音频解码和设备输入。

| 图 | 怪物 | 有效步数 | 中位 ms | P95 ms | P99 ms |
|---|---:|---:|---:|---:|---:|
| 104040002 | 106 | 720 | 0.285 | 0.435 | 0.711 |
| 103000201 | 120 | 720 | 0.293 | 0.367 | 0.532 |

## 定向复验

各专题页另附原档、参考实现与场景检查命令。开发时使用 r9 安装目录和本轮运行时逐项验证。最后重封后对受时长影响的轨道、缓存、召唤、后继、免疫、朝向、飞行和离线模块使用 r10 候选。以下命令按用途独立执行。没有运行仓库全量、完整回归、E2E、设备操作或发布。

```powershell
$d='docs/acceptance/evidence/mob-fidelity'
$wt='projects/world-travel/dist/mob-candidate-r10/m11'
$env:BB_INSTALLATION_BUNDLE=$bb='projects/boss-battle/.work/mob-candidate-r10/installation-bundle.json'
$env:BB_EFFECTS_BUNDLE=$bb
$env:BB_PIANUS_PUBLIC='1'
python -B -X utf8 "$d/check-r10-delay.py" $wt
node "$d/check-r10-clips.mjs" $wt
node "$d/check-r10-facing.mjs" $wt
node "$d/check-r8-motion.mjs" $wt
node "$d/check-jump-attack.mjs" projects/world-travel/dist/mob-candidate-r10/wt $wt
node "$d/check-combat-aim.mjs" $wt $bb
node "$d/check-wt-tracks.mjs" $wt
node "$d/check-r10-immunity.mjs" $wt
node "$d/check-r10-life.mjs" $wt
node "$d/check-r8-summons.mjs" $wt
python -B -X utf8 "$d/check-r10-flight.py" $wt
node "$d/check-presentation.mjs" --installed $wt
node "$d/check-r9-offline.mjs" --r10
node "$d/check-r10-storage.mjs"
node "$d/check-r10-cache.mjs"
node --test --test-name-pattern='^directed attacks prefer' projects/world-travel/systems/adventure-map/test/mob-ordinary-attack-runtime.test.mjs
node --test --test-reporter=spec --test-name-pattern="^round-robin cursor|^new starts require|^instant rectangle|^ground and water-ground chase|^stationary targets wait|^blocked gates pause|^lease, strict|^no firstAttack|^nonlethal reaction|^accepted occupancy|^short hit and recoil|^actual player nodes|^type-2 |^final truncated ball|^relative projectile|^any ball hit|^logical captured facing|^rectangle and circle" projects/world-travel/systems/adventure-map/test/mob-ordinary-attack-runtime.test.mjs projects/world-travel/systems/adventure-map/test/mob-combat-state.test.mjs
node --test --test-name-pattern='^four clock and two mine releases' projects/boss-battle/test/clock.test.mjs
node --test --test-name-pattern='^one first-cast lease|^actual long and short shells|^Time Tower slow|^live Mob swaps|^exhausted clock leases' projects/boss-battle/test/clock.test.mjs
node --test --test-name-pattern='^ship presets allocate|^ship flight uses|^two live receivers' projects/boss-battle/test/initialization.test.mjs
node --test --test-concurrency=2 --test-name-pattern='^two live receivers|^arm wind-up rolls back|^three health bars switch|^victory clears active summons|^T06 sequence activates|^T17 complete slot|^T19 area hits survive|^whole waves reserve|^(left|both|right) first KO|^Q13 [0-9]+ free slots|^Q13 reversed traversal|^Q13 late|^Q4 last death|^a failed trip after resume|^a Zakum core prefetch|^100 Battle resumes|^Zakum final load failure|^T06 accepted exit|^G7 both terminal' projects/boss-battle/test/initialization.test.mjs projects/boss-battle/test/clock.test.mjs projects/boss-battle/test/pair.test.mjs projects/boss-battle/test/map-session-resume.test.mjs
```

[motion]: r10-motion.md
[vis]: r10-visual.md
[delay]: r10-delay.md
[atk]: r10-attacks.md
[status]: r9-status.md
[shields]: r10-status.md
[life]: r10-life.md
[dialogue]: r9-dialogue.md
[offline]: r10-offline.md
