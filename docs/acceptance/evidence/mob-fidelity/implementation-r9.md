# MSC 怪物 P1–P17 统一复核与验收　r9

后续进展见 [r10 统一复核与验收](implementation-r10.md)。下文保留 r9 的实现和验证边界。

以 `feat/msc-mob-fidelity-p1-p17` 的 `8ebcd6c07` 为基线，沿用 [r8 原号](implementation-r8.md)。下表 01–49 各出现一次。**改动**表示本轮调整了运行时或内容生成，**复核**表示原实现保留或只有证据更新，**验收**说明已验证的边界，**产品**对应原表的三项裁定。最后一列为空缺证据或外部验收，不另拆需求。

- **本轮改变**涉及 02、03、04、05、06、11、12、14、15、18、22、24、25、31、38 共 15 个编号。多项共用同一处实现，31 是输入校验。18 只落实有依据的越界处理，存活时强制回巢和额外恢复继续待证。
- **五项验收** 01、08、36、45、46 保留本地通过。补测双盾同拍、四场及恢复、离线升级模块。目标设备、079 同版画面与原服时序未获验证。
- **范围**沿用 [ADR-008](../../../decisions/ADR-008-mob-fidelity-scope.md) 和 [BB 已确认规则](../../../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md)。伤害、命中及攻防公式，定时刷新，经验、任务与击杀奖励，联机怪物协议，掉落与拾取，怪物 HP／MP 由产品设计。保留鱼王 Q14 的最近地面和危险区裁剪，保留 WT、BB 手动解控。未新增豁免。

本轮可用的是 [CMS079 原档](../../../../source-assets/cms079/manifest.json)、仓库中已有的 079 研究与辅助服务端方法清单、GMS062 `e7e4ca75337fbb9581127614f7de8b6bfa83e4be`、OpenMS `07994de02756356e3e025e3aca9e79433898d2c8`。079 完整反编译库所在的 E 盘本轮不可用。表中的 062 指令、OpenMS 实现和 079 字段分别标注，跨版推定仍需同版核验。

## 原 49 项总表

| 原号 | 结论 | 本轮依据与已落地行为 | 剩余证据或验收 |
|---|---|---|---|
| 01 | 验收 | [三核主轨][vis]时点、缩放、透明度和清场 | 设备实听与 079 同屏 |
| 02 | 改动 | [祭台随机列][atk]按空间索引顺序逐段取点并抽轨 | 079 枚举顺序和随机流 |
| 03 | 改动 | [第 3 臂落火][vis]逐粒有符号整除，透明度 128–191 | 属性实名、透明度跨版推定和中断先后 |
| 04 | 改动 | [第 4 臂雷列][atk]使用同一遍历顺序，同高接缝保留两段 | 同版多层次序 |
| 05 | 改动 | [司令散落][vis]沿用 03，仍在 600 ms 出手 | 同版粒子与打断 |
| 06 | 改动 | [飞弹][atk]贴图沿实际端点求初角，[旋转][vis]每 200 ms 一周 | 负角边界及属性实名 |
| 07 | 复核 | [往返动作][motion]端点不重复 | 切回动作的相位 |
| 08 | 验收 | [链接怪][motion]保留本体身份、主被动和 noFlip | 设备画面 |
| 09 | 复核 | [缺帧延时][motion] 062 与 OpenMS 的不同客户端记录均支持 120 ms | 079 缺值读取 |
| 10 | 复核 | [六种出场与追击][motion]重入、启停复测 | 尾帧接触、选敌、出招先后 |
| 11 | 改动 | [停步巡逻][motion]零输入原地跳，不从朝向补横速 | 坡上残速、原随机流 |
| 12 | 改动 | [空中控制][motion]延续 90 ms 相位，保留异组、较高、严格横界和三取一 | 失败落点与跨台轨迹 |
| 13 | 复核 | [空中控制与死亡][motion]强控 6 组、死亡 12 组 | 强控截速与原服出生步 |
| 14 | 改动 | [自由怪越界][motion]裁位置后修正越界轴目标，水陆分别核对 | rx 范围与水域阻力 |
| 15 | 改动 | [巡游、追逐][motion]修正目标不增加抽样，顶部按 062 的 X+30 写 Y | 079 该特殊分支及控制周期 |
| 16 | 复核 | [积分与升力][motion]核 35 图 653 放置和四向越界 | 半加速及同版速度轨迹 |
| 17 | 复核 | [主动索敌][motion]七图、隔段、边界取点，未扩大视线限制 | 遮挡、特殊对象和整数化 |
| 18 | 改动 | [地面类型 2][motion]越出出生组与当前组联合边界后反向，追击余期只缩短 | 类型 1 常量、强制返程条件、路径和额外恢复 |
| 19 | 产品 | BB Q6 保留大黑水雷地追与落层 | 按产品验收 |
| 20 | 复核 | [主附框](implementation-r8.md#普攻与跳避)甲板 106 个取点及祭台选敌复测 | 特殊技能与部件附框 |
| 21 | 复核 | [连续受击](combat-aim.md)复测 hit1 保相位、5121007 例外和实际计次 | 079 例外全集 |
| 22 | 改动 | [0 型][atk]起手固定世界框，出手仍查玩家当前框，击退不搬动攻击范围 | 原服同拍队列和强控组合 |
| 23 | 复核 | [1 型][atk]保留有向分段和锁定，35+5 条核对 | 其他目标及取整 |
| 24 | 改动 | [2 型][atk]按世界坐标截断终点，WT、BB 同路径，末段先判碰撞 | 同版弹速、甲板准入和脚点整数化 |
| 25 | 改动 | [多列][atk]取有序列表首个有效高度。WT 两图 7 格、祭台 12 格变化。双鱼仍执行 Q14 | 079 索引顺序和分布 |
| 26 | 复核 | [WT 跳避][atk]原生与后继共 11 种，梯、绳、游泳及落地边界复测 | 079 标记与水中例外 |
| 27 | 复核 | [BB 双臂][atk]重验支撑、矩形与延迟出手 | 特殊姿态 |
| 28 | 复核 | [震屏][vis]跳避仍触发，衰减和重入独立 | 原更新频率和设备体感 |
| 29 | 复核 | [首招][status]079 全档 18 条 doFirst 反例，不按编号擅改权重 | 后续权重、失败重选 |
| 30 | 复核 | [时钟][status]1,078 槽中 21 个缺值均无编号效果帧，未用显示缺省推导施加时刻 | 默认延迟、冷却起点、同拍顺序 |
| 31 | 改动 | [紫刺豚][status]无正伤不抽中毒概率，无公式变化 | 原概率单位、保护与重施 |
| 32 | 复核 | [虚弱][status]禁新跳与下跳，在途继续 | 079 三类输入 |
| 33 | 复核 | [异常并发][status]实跑 OpenMS 同病和限二，不转用未证上限 | 079 同类续期与总上限 |
| 34 | 产品 | [两端手动解除][status]满 1 秒新按 West，复验同拍重新施加 | 按产品验收 |
| 35 | 复核 | [驱散和驱逐][status]两次驱散、三图入口、失效目标 | 原服白名单、入口选择和失败时点 |
| 36 | 验收 | [物魔盾][status]补验 176 ms 截止前后存亡、图标及到期 | WT 安装样本仅拳手，魔法职业攻击未验 |
| 37 | 复核 | [并发初动][vis]保留独立实例、图标和错峰 | 同层优先级 |
| 38 | 改动 | [毒雾][vis]按世界坐标向零取整，补负值、跨零及奇数宽 | 0.8 系数原字节与同层绘制 |
| 39 | 复核 | [超时][life]10 图 19 放置，继续区别两层 removeAfter | 单位、起点及退场画面 |
| 40 | 复核 | [帕兹][life]区分退场输入字节与 WZ action，保留命中后阈值 | 动作映射、判定顺序及独立伤害区 |
| 41 | 产品 | BB Q4、Q12 保留雷和单眼怪引爆 | 按产品验收 |
| 42 | 复核 | [死亡后继][life]父动作结束才解除关联子体的选敌、接触和普攻限制 | 原服分配时刻及出生当步先后 |
| 43 | 复核 | [出生特效][vis]纠正时钟来源。5、6 号的 660/800 ms 仍按近似值使用 | 输入与 WZ 对应、缺值、提前消失的尾轨 |
| 44 | 复核 | [技能子体][life]三父、剩一席和父亡清理复测 | 原服名额、部分生成和父亡存续 |
| 45 | 验收 | BB 四场重验换核、清雷、双侧竞争、重进和判胜 | 设备整场通关 |
| 46 | 验收 | [离线模块][offline]三包升级复用、损坏、混用、中断重试。另核 100 次恢复 | 实际浏览器升级、清缓存冷启、存档迁移、长期内存 |
| 47 | 复核 | [自由层级][motion]维持 270100，补两张高密度图投影取样 | 同版前景、玩家遮挡和设备负载 |
| 48 | 复核 | [条件对白][dialogue]多组任务分支支持任一满足，证据未闭合 | 组合逻辑、死亡独立性、HP、样式和时长 |
| 49 | 复核 | [声音][dialogue]24 项有唯一同文件候选，32 项无。按裁定不借音 | 56 项均缺有效本体声音引用 |

## P1–P17 交付边界

| 计划 | 复验入口 |
|---|---|
| P1、P8 内容 | [四图支撑原档](probe-r9-columns.py)、[动作与声音][dialogue]、[技能元数据][status] |
| P2、P9、P10 运动 | [地面与自由运动][motion]，含起跳、受控和空中死亡 |
| P3、P11 索敌与脱战 | [主动范围、越界和回巢证据][motion] |
| P4、P12 普攻 | [矩形、半径、飞弹、多列及支撑][atk] |
| P5、P13、P14 技能 | [状态、施加、豁免和解控][status]、[初动及雾片][vis] |
| P6、P15 生命周期 | [退场及召唤][life]、[出生轨][vis]、[恢复与安装][offline] |
| P7、P16 表现与开销 | [表现][vis]、[声音][dialogue]及下表的两图定点采样 |
| P17 版本交付 | 三个本地候选封装与回读，[离线模块验证][offline]。未发布 |

**本地候选**　WT 两包复用 r8 地图和资源，按分支重编运行时、替换已变更的经典组件。BB 使用 r8 四场输入，按当前生成器重算祭台四条 3 型攻击，重编运行时和组件。均回读并校验。以下为包标识去除 `loomrealm-pwa-v3-` 后前 16 位。忽略目录内的本地包不随 Git 提交。

| 产品 | 目录 | 标识前缀 |
|---|---|---|
| WT | `projects/world-travel/dist/mob-candidate-r9/wt` | `3dba8dc07bfbdbae` |
| 含 M11 | `projects/world-travel/dist/mob-candidate-r9/m11` | `d9e5318860ea352d` |
| BB | `projects/boss-battle/.work/mob-candidate-r9/staging/boss-battle` | `d427b2f4332fcd6a` |

**本机采样**　[Node 24.19.0 定点脚本](check-presentation.mjs)使用当前代码与含 M11 的 r9 数据。每图三次，每次预热 60 步、采 240 步，计入选敌、运动和场景投影。各图核对 39 次层次、动作、帧和位置，三次轨迹一致。未计浏览器绘图、音频解码和设备输入，数值不作为设备帧预算。

| 图 | 怪物 | 有效步数 | 中位 ms | P95 ms | P99 ms |
|---|---:|---:|---:|---:|---:|
| 104040002 | 106 | 720 | 0.272 | 0.392 | 0.654 |
| 103000201 | 120 | 720 | 0.294 | 0.362 | 0.517 |

## 定向复验

各专题页另附局部命令。运动、视觉、生命周期和异常专题有使用 r8 安装数据与本轮代码的用例。下列命令使用 r9 候选。离线脚本同时读取两版，内存文件系统和锁的限制见[验收记录][offline]。本轮未执行仓库全量、完整回归、E2E、发布或设备操作。

```powershell
$d='docs/acceptance/evidence/mob-fidelity'
$wt='projects/world-travel/dist/mob-candidate-r9'
$env:BB_INSTALLATION_BUNDLE=$bb='projects/boss-battle/.work/mob-candidate-r9/installation-bundle.json'
$env:BB_EFFECTS_BUNDLE=$bb
$env:BB_PIANUS_PUBLIC='1'
python -B -X utf8 "$d/check-aim-source.py"
node "$d/check-r8-boxes.mjs" $bb
node "$d/check-combat-aim.mjs" "$wt/m11" $bb
node "$d/check-r9-columns.mjs" "$wt/m11" $bb
node "$d/check-r8-ground.mjs" "$wt/m11"
node "$d/check-jump-attack.mjs" "$wt/wt" "$wt/m11"
node "$d/check-presentation.mjs" --installed "$wt/m11"
node "$d/check-r9-offline.mjs"
node --test --test-reporter=spec --test-name-pattern="^instant rectangle|^type-2 |^final truncated ball|^relative projectile|^any ball hit|^logical captured facing|^rectangle and circle" projects/world-travel/systems/adventure-map/test/mob-ordinary-attack-runtime.test.mjs
node --test --test-name-pattern='^M10.4 areas|^short and long warnings' projects/world-travel/test/m10-town.test.mjs
node --test --test-name-pattern="^patrol hops|^raised target|^WT can join" tests/regression/mob-jump.test.mjs
node --test --test-concurrency=2 --test-name-pattern="^02 and 04|^03 and 04|^altar 88000(09|10) stays fixed|^altar delayed columns|^arm hit boxes use|^arm 4 and all three cores|^signed arms select|^all six rectangular core|^a real core hit applies|^T08 extra rectangles|^zone selection is transactional" projects/boss-battle/test/monster-effects.test.mjs projects/boss-battle/test/altar-ground-attack.test.mjs projects/boss-battle/test/initialization.test.mjs
node --test --test-name-pattern='^(left|right) (all Q14 column selections|ground cast uses)' projects/boss-battle/test/pianus.test.mjs
node --test --test-concurrency=2 --test-name-pattern='^two live receivers|^arm wind-up rolls back|^three health bars switch|^victory clears active summons|^T06 sequence activates|^T17 complete slot|^T19 area hits survive|^whole waves reserve|^(left|both|right) first KO|^Q13 [0-9]+ free slots|^Q13 reversed traversal|^Q13 late|^Q4 last death|^a failed trip after resume|^a Zakum core prefetch|^100 Battle resumes|^Zakum final load failure|^T06 accepted exit|^G7 both terminal' projects/boss-battle/test/initialization.test.mjs projects/boss-battle/test/clock.test.mjs projects/boss-battle/test/pair.test.mjs projects/boss-battle/test/map-session-resume.test.mjs
```

[motion]: r9-motion.md
[vis]: r9-visual.md
[atk]: r9-attacks.md
[status]: r9-status.md
[life]: r9-life.md
[dialogue]: r9-dialogue.md
[offline]: r9-offline.md
