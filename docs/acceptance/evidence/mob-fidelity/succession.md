# WT 死亡后继、分裂和召唤归属

## 死亡后继是在致死时还是死亡动作结束时生成

**WT 在死亡动作结束的首个 20 ms 步生成。** 四组 079 原始动作帧、两套参考服务端与 WT 运行时都已逐项对照。参考服务端支持这项选择。079 同版实际触发时刻、生成间隔和落点仍缺现场记录。

- **CMS079 原档**　[提取器](../../../../projects/world-travel/scripts/wz_fsdb/import_mob_successors.py)核对 `Mob.wz` 和 `Skill.wz` 摘要，逐父模板读 `info/revive/{槽}`、`die1/{帧}/delay`，解析画面链接，保留重复槽。本批四个父模板的 `info` 都有 `summonType=1`，未见后继的独立延迟字段。该数值在部分后继自身也存在，不能把 1 解释成生成时刻。项目收录的 [079V5 第三方服务端方法表](../../../../projects/world-travel/research/result/task055-server-methods.csv#L5167)包含 `MapleMonster.spawnRevives`、[统计槽列表](../../../../projects/world-travel/research/result/task055-server-methods.csv#L5277-L5278)和[地图生成入口](../../../../projects/world-travel/research/result/task055-server-methods.csv#L5823)，仅签名无法确认定时条件。
- **GMS062 客户端**　从现有深度候选 `005c6499` 反查至[实例初始化候选](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d6189.c#L26-L46)与[进入分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c3ed4.c#L58-L67)。其中[分支 −3](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c3ed4.c#L279-L294)会用附带值查找已有实例，成功后另存关联值。匿名反编译结果未确认该值就是后继的父怪，也未在此处发现父怪死亡帧计时。只保留为追查父子关联的线索。
- **GMS062 Bear 参考服务端**　[工厂](https://github.com/maplestory-emulator/GMSv62_bear_v2/blob/3a830e55e19e9eccbddd7d89fd4b21956dae0ea0/src/net/sf/odinms/server/life/MapleLifeFactory.java#L80-L95)按动作累加帧时长，逐槽加入列表。[死亡处理](https://github.com/maplestory-emulator/GMSv62_bear_v2/blob/3a830e55e19e9eccbddd7d89fd4b21956dae0ea0/src/net/sf/odinms/server/life/MapleMonster.java#L316-L334)以 `die1` 时长安排一次任务，任务中按列表创建新怪物，取父怪位置，进入[后继生成分支](https://github.com/maplestory-emulator/GMSv62_bear_v2/blob/3a830e55e19e9eccbddd7d89fd4b21956dae0ea0/src/net/sf/odinms/server/maps/MapleMap.java#L870-L883)。未见按模板去重或逐槽错开。
- **OpenMS 与 Cosmic**　[OpenMS 致死转换](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L682-L727)关闭受击与攻击，再播放 `die1`。[死亡更新](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L638-L681)到动作结束隐藏，之后处理同怪定时重生。该路径没有演示 `info/revive` 分裂。项目另引的 Cosmic [工厂](https://github.com/P0nk/Cosmic/blob/fec53bc7714dc0f1ae3f50b2986cdf2727e0912a/src/main/java/server/life/LifeFactory.java#L171-L188)与[死亡处理](https://github.com/P0nk/Cosmic/blob/fec53bc7714dc0f1ae3f50b2986cdf2727e0912a/src/main/java/server/life/Monster.java#L796-L844)同样按 `die1` 总时长调度，并设置后继的位置、支撑面和父实例标识。两套模拟器有相近代码沿革，证据强度仍限于参考实现。WT 未引入定时重生。

| 父模板 | 079 原始帧数 | 原始总时长（ms） | WT 最后一个仍可见的采样点（ms） | WT 后继首步（ms） | 量化差（ms） |
|---|---:|---:|---:|---:|---:|
| 5100001 | 16 | 2470 | 2460 | 2480 | 10 |
| 6130201 | 7 | 1005 | 1000 | 1020 | 15 |
| 7130102 | 5 | 600 | 580 | 600 | 0 |
| 8140555 | 9 | 1010 | 1000 | 1020 | 10 |

从进入 `die1`、动作年龄 0 的时刻计时。每组用最后一个死亡步和首个生成步作前后对照，区分致死立刻生成、按原始总时长进位、再等一步三个假设。对照结果仅限 WT。079 同版证据若要区分 10–15 ms 的差异，还需足够的时间分辨率并处理联机延迟。保留[台账](../../../../projects/world-travel/research/source-of-truth/gaps.csv) G43、G49 的未解项。

另在 `211040100、222010401、211040101、230040000` 分别安排两个同种父怪相差 20 ms 致死，前者附带击退。在第一组子代生成后、第二组生成前保存并恢复。实测两批各自按槽生成，第一批以父怪击退后的最终脚点为起点。恢复后前一批没有重生，第二批按时出现，与连续运行的快照一致。

### 空中致死与落地

`5100001` 同时有跳跃和后继。在[本地 WT V3 候选](candidates.md)直接读取 `211020000、211040100`，固定目标高出脚点 40 px。分别在追跳第 1、14、27 步施加致死，分有无击退两组，共 12 例。致死时进入 `die1`，身体沿原轨迹落地，后继计时从致死算起。在空中、落地、死亡动画末步、生成后保存并恢复。

[检查](check-airborne-death.mjs)首轮发现，连续运行的父怪还带有本次追击已起跳的标记 `jumped`，读档后标记消失。[修复](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs)在致死时结束本次追击，同时保留 `air` 中尚未走完的轨迹。修复后，12 组均在 2460 ms 仍无后继，2480 ms 只生成一次 `6300001`，连续运行与中途读档的快照一致。无击退落回原脚点，有击退沿地面向右 21.125 px。第一图的后继支撑面相应由 72 变为 74，第二图仍在斜坡 73 上。

```powershell
node docs/acceptance/evidence/mob-fidelity/check-airborne-death.mjs projects/world-travel/dist/mob-candidate-r4/wt
```

## 产品落地

[构建脚本](../../../../projects/world-travel/scripts/mob-successors/build.mjs)从 Helios 源材料准备每张图的模板和图片。[运行时](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-successors.mjs)校验完整分支摘要，并逐帧核对原始 `die1` 时长和地图中的实际动作。保持总时长但挪动帧界同样拒绝。旧版地图不带扩展时保持原行为。在 222 版 WT V3 内容上，五种后继需补入 80 个 PNG 记录，其中 17 个用于小鬼怪的增益表现。

WT 的产品决定为父怪死亡动作播完的首个 20 ms 步内，按槽同时生成，出生时动作年龄为零。地面后继从父怪最后的支撑面起步。鱼群沿用父怪的初始深度，各槽拥有独立的运动随机种子。子代拥有新实例 ID，继承本次场景代号，各自重新累计有效攻击次数。子代退场后快照仍保留已消耗的槽，防止切图重放。

技能召唤要求施放者存活，父怪死亡后按既有流程清理。死亡后继要求父怪已退场，拥有独立生命周期。技能召唤须预留未生成后继所需的实例和快照容量。BB 继续使用自己的[场景队列与转段](../../../../projects/boss-battle/systems/boss-map/boss/boss-runtime.mjs)，此次没有在 BB 叠加通用出生逻辑。

| 父模板 | 子模板与采用内容 | 检查地图 | WT 死亡动作退出步数 | 各图全部父怪同时退场时的子代数 |
|---|---|---|---:|---|
| 5100001 | 6300001，画面来自 6300000，矩形普攻 | 211020000、211040100 | 124 | 1、2 |
| 6130201 | 6130202，自有画面，圆形普攻，102/1 自身增益 | 222010400、222010401 | 51 | 19、6 |
| 7130102 | 6300002 与 6130102，前者引用 6300000 画面 | 211040101、211040200 | 30 | 6、12 |
| 8140555 | 7130020 共 6 槽，水中自由运动，接触索敌 | 230040000、230040100、230040200、230040400 | 51 | 24、66、18、24 |

## 后继能力与素材归属

- **6130202**　`Mob.wz/6130202.img/info/skill/0` 为技能 102、等级 1、动作 1、`effectAfter=0`。施法身体 8 帧，每帧 110 ms。`Skill.wz/MobSkill.img/102/level/1` 给出 `x=85、mpCon=5、interval=40、time=30`，施法特效 8 帧各 100 ms，末帧透明度由 255 降至 0。单帧图标 `pos=2、icon=1`。[Bear 对应分支](https://github.com/maplestory-emulator/GMSv62_bear_v2/blob/3a830e55e19e9eccbddd7d89fd4b21956dae0ea0/src/net/sf/odinms/server/life/MobSkill.java#L104-L108)提供物防类的解释。WT [绑定](../../../../projects/world-travel/scripts/mob-successors/self-buff.mjs)沿用已有单槽自身增益规则。取得目标后由现有施放调度决定起手，下一步 20 ms 释放，持续 30 秒、冷却 40 秒，离图保留已释放图标的剩余时间，致死清除。未增加攻防计算或 MP 消耗。
- **6300001、6300002**　两者用 `info/link` 取得 `6300000` 的画面，自身无技能槽。即使画面来源有同等级的 102/1，也不继承 `skill1` 或技能绑定。白雪人本体自 r5 启用 100/1 和 102/1，见[主动技能清单](status.md)。
- **7130020**　原始 `bodyAttack=1、firstAttack=1、flySpeed=0`，没有独立普攻动作。只给自身启用 WT 的主动索敌选择，保留水中自由运动及接触攻击，不继承父模板 140/4。索敌距离和父目标是否继承缺少 079 同版证据。

## 定点验证

在项目根目录用固定解析器提取四组素材，再用实际的 V3 默认安装目录和叠加内容验证工作区源码。以下命令的安装目录为此次本地样本。

```powershell
python -B -X utf8 projects/world-travel/scripts/wz_fsdb/import_mob_successors.py --wz-root source-assets/cms079 --parser-root .work/tools/wz-python --out .work/mob-death-study
node projects/world-travel/scripts/mob-successors/self-buff.mjs .work/mob-death-study
node --test projects/world-travel/systems/adventure-map/test/mob-successors.test.mjs src/presentation/components/ms-mob/test/skill-body-permissions.test.mjs
node projects/world-travel/scripts/mob-successors/probe.mjs .work/ci222/projects/world-travel/dist/staging/adventure-island .work/mob-death-study
```

[后继单元测试](../../../../projects/world-travel/systems/adventure-map/test/mob-successors.test.mjs) 5 项和[同名动作许可](../../../../src/presentation/components/ms-mob/test/skill-body-permissions.test.mjs) 2 项通过。[十图检查](../../../../projects/world-travel/scripts/mob-successors/probe.mjs)使用安装包 ID 后缀 `70a3ce86`，逐图检查内容摘要、场景计划、退出前一刻与退出当步、投影、动态深度、身体接触候选、攻击目标列表、死亡前后快照、错误归属与重复生成。另测父怪移动字段缺失、路线非法和后继槽丢失，损坏的存档返回 `invalid-snapshot`。最密集的 `230040100` 有 21 个原始实例、11 个父怪，生成 66 个后继后共 87 条快照记录、76 个存活实例。

小鬼怪两张图分别测试切图期间阻止释放和正常施放。额外检查 780 ms 的特效透明度 51、800 ms 特效结束、880 ms 动作结束、图标归属与到期、剩余时间篡改和致死清除。[同图混合检查](motion.md)另验了技能召唤与死亡后继同时存在时的恢复和投影。[音效引用](presentation.md)已核对，重新打包后的设备表现、实际播放和 079 原客户端时序待验证。后续考证应分别记录最后一次有效攻击、死亡动作末帧、首个后继出现、各后继脚点和实际数量。
