# 两场 Boss 调研 · 来源、复核与实验限制

[总览](PAPULATUS-AND-PIANUS.md) · [能力评估](READINESS.md) · [闹钟来源](papulatus/SOURCES.md) · [鱼王来源](pianus/SOURCES.md) · [接入前补证](PRE-INTEGRATION-VERIFICATION.md) · [首测参数与验收](FIRST-RELEASE-RECOMMENDATIONS.md)

## 1. 版本与证据等级

参照[扎昆调研](zakum/BB4.0-RESEARCH.md)、[项目对齐约定](../../../world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)和[怪物三源分析](../../../world-travel/design/references/MOB-RUNTIME-ALIGNMENT-ANALYSIS.md)。当前项目与提供实包的主工作树均为 `4eede47a249c1dd84e6f7f81bd670fd39122de72`。本研究没有更改运行时、产品配置、安装物或已有测试。

| 资料 | 固定版本或核验点 | 采信范围 |
|---|---|---|
| CMS079 | [源清单](../../../../source-assets/cms079/manifest.json)与[闹钟](papulatus/archives.json)、[鱼王](pianus/archives.json)的八包 SHA-256 一致。解析器视图 `79344c95774a911adf93a4d43c67e5fc51fa6e76` | 内容和引用事实。当前工作树为 LFS 指针，本次从同提交主工作树读取实文件 |
| 项目 079 台账 | [C-099](../../../world-travel/research/source-of-truth/claims.csv#L100)、[G42–G49](../../../world-travel/research/source-of-truth/gaps.csv#L43-L50)及两份分报告列出的服务端记录 | 排序线索、脚本和方法存在性。G42 为 PARTIAL-STATIC，后七项为 OPEN-STATIC，未更新其状态 |
| GMS062 | [固定检出 e7e4ca75337fbb9581127614f7de8b6bfa83e4be](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/PROGRESS.csv) | 读取本地反编译 C 与 lifted 指令，按函数进度区分 RAW-src 和 RAW-draft。两者都不构成 079 动态证明 |
| OpenMS | [固定检出 07994de02756356e3e025e3aca9e79433898d2c8](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md) | 事件与任务定义、GMS083 研究、离线客户端策略分开引用。没有把脚本运行结果当作 079 官服表现 |
| 补充样例 | [HeavenMS d5d775f184854018d3b36b10d134dd2b639212a5](https://github.com/ronancpl/HeavenMS/blob/d5d775f184854018d3b36b10d134dd2b639212a5/src/server/life/MobSkill.java#L247-L315) | 延续扎昆研究的交叉检查。只用来查相同 API 的一套解释和反例，不投票认定原服行为 |
| BB 基线 | [实验记录](baseline.json)中的安装包 SHA-256、角色与场景读数 | 可重放的当前实现行为。与 BB 已确认规则、历史版本行为分开 |
| 玩家记录与 BB 定案 | [Q1–Q19 已确认规则与原版依据](CONFIRMED-RULES.md)列出各地区攻略、实战记录及对应数据 | 佐证驱散、引爆、缩壳、治疗、双鱼共存、留怪和物魔分防等行为。不同年代与地区的数字不混用。自动开场、按请求结算、通关清场、缩放、免疫时长与冷却均按 BB 定案验收 |

**范围。** 本次沿本地 WZ、项目台账、062 本地固定检出与 OpenMS 固定检出查询，补读一个明确标记的公开服务端样例。没有可核对正文的 079 对应脚本或同版战斗记录。未运行原客户端、062 等价性测试、OpenMS 副本或外部服务器。未生成含新 Boss 的产品安装包，未做新战斗浏览器或掌机验证。

## 2. WZ 到表格

[离线审计](audit_pair.py)与[扎昆同类脚本](zakum/audit.py)共用项目归档读取器。解析前逐包核对清单和摘要。只往研究目录保存数值、引用、摘要与文字元数据。图像在内存解码，音频只计格式、字节和摘要。图表为几何示意，不含精灵或地图贴图。

| 入口 | 提取内容与停止条件 |
|---|---|
| Map.wz/Map/Map2 | 指定场景的 info、life、portal、foothold、ladderRope 与存在的 reactor 等。地图对象、背景层和所有旁图没有全量展开 |
| Reactor.wz/2201004.img | 全状态、事件、命中及终态。外部脚本只提供查找时间球的起点，不向 Map.life 插记录 |
| Mob.wz | 以实际模板号查找对应 IMG，读取整个模板。闹钟从 8500000 顺 revive，鱼王从两条 m 开始。打开所有引用的直接召唤及其技能 |
| Skill.wz/MobSkill.img | 遍历 info/skill、攻击疾病引用与 200 数字子键。按技能/等级去重，保留各模板原始顺序和重复召唤 |
| String.wz、Sound.wz | 名称、物品、NPC，模板同名音效、场景曲与事件候选。音频引用名和实际内容身份分开 |
| Quest.wz、Item.wz、String.wz/MonsterBook.img | [时间塔](papulatus/context.json)与[洞穴](pianus/context.json)各存前置地图门户、地图名、相关任务 Check、Act 的部分给付、QuestInfo 的显式引用、选定物品标量、图鉴地图与 reward ID。图鉴叙事仅存摘要和是否提及弱火。未复制长篇对白，未做全库掉率调查 |
| Canvas、UOL | 保留原路径、标量、帧序号和可解析引用，报告宽、高、RGBA SHA-256 及内存 PNG 字节。无主动填补 delay、lt、head、flySpeed、hpRecovery |

| 闭包项目 | 闹钟 | 鱼王 | 合计 |
|---|---:|---:|---:|
| 主目标 / 召唤模板 | 3 / 2 | 2 / 1 | 5 / 3 |
| 主目标普通攻击 / 召唤物攻击 | 4 / 2 | 6 / 1 | 10 / 3 |
| 主目标主动绑定 / 召唤物绑定 | 6 / 1 | 14 / 0 | 20 / 1 |
| 不同 MobSkill 等级 | 7 | 12 | 19 |
| 选取的任务 / 图鉴记录 | 11 / 1 | 2 / 2 | 12 个不同任务 / 3 条图鉴，任务 7302 共用 |
| 声音条目，含候选 BGM | 22 | 32 | 54 |
| Mob 动作画布引用 / 去重 | 432 / 249 | 847 / 283 | 1,279 / 530 |
| 再含技能轨与机关 | 468 / 281 | 877 / 299 | 1,345 / 578 |

[表格与坐标图重算](measure_pair.py)读取已保存 JSON。基础动作不含 attack、skill，包含 hit、die 和存在的移动动作。全动作排除 info/default。各组合单独去重，同像素不同 origin 仍保留不同逻辑帧。顺序切换和可重叠加载另列。PNG 压缩结果可能随 Pillow 变化，默认源复查忽略 png，逐节点核对其余字段及摘要。表格重算使用登记的 png 字节。

## 3. 现有宿主实验

[baseline.mjs](baseline.mjs)只读取现有安装包和报告，要求时间塔与洞穴均无已登记战斗。运行时导入当前提交的 BB 与 MSC，未更改产品源码。结果见 [baseline.json](baseline.json)。

| 输出字段 | 输入与测量 | 不能外推 |
|---|---|---|
| tower、scriptY、burster、roar | 1000×700 视口，先走 8 拍，按[绳路](papulatus/GEOMETRY.md)或使用指定起点，注入静态首帧接收框。每次按一次技能，观察 160 拍。每段固定 3,000 | 只证明当前职业能提交该命中请求。未测 Boss AI、移动干扰或通关时长 |
| immunity | 冰雷 2211003，两次分别让 receivers 取 140 与 141，判定时间固定 2600、until=4000，隔离分类 | 不表示真实免疫施放、到期或双侧可用 |
| columns | 从已构建洞穴取 segments，实际调用 MSC groundColumns、intersectsGroundAreas。逐列测试 20×50 的脚底居中框，枚举所有固定置位数的子集。recentered 是移到最终中心再探地的另一种假说 | 组合计数不是原服掉落概率，也未复现原版随机源 |
| flight | x=−410、y=−387，目标 (−800,−600)，零初速，seed=42。甲板基础飞速 200、飞行力 120000。原字段与两个缺省值取零各跑首拍，缩血除 40 | 验证有限值，不说明原服飞行路线和速度 |
| reactor | 079 待机 7、hit 8、终态 1，按顺序声明帧。先用 readReactorTemplate 审核，再从 t=2000 采样 0→1 | 只验证状态与帧切换能力，未接物品或开战 |
| admission | 仅以尺寸、origin、delay 和模拟资源声明调用 validateMobData。像素摘要临时代替版本，比较逐帧键和重复图像复用键，辅助资源为空 | 未加载实际图像，未检查真实内容版本、完整辅助资源、资源路径或设备显存 |

## 4. 包体与预算边界

当前包 2,651 条内容，报告为 3 个可执行项、80,311,786 字节保守安装估算，音频 10,628,677，非音频 69,683,109，距 [72 MiB 提示线](../../scripts/installation-size.mjs)约 5.55 MiB。框架[安装硬限制](https://github.com/lithdoo/loom-realm/blob/64631a656ef753f27937b089770906d1a926bec0/apps/pwa/src/installation-limits.mjs)按主工作树中项目固定子模块读取，内容 16,384 条、可执行项 1,024、单对象 64 MiB、总量 512 MiB。提示线不代表硬限制。

| 两场合并口径 | 引用 | 唯一 | RGBA 去重 MiB | PNG 去重 MiB |
|---|---:|---:|---:|---:|
| 八模板动作与子轨 | 1,279 | 530 | 188.801 | 13.909 |
| 再加 MobSkill 和机关 | 1,345 | 578 | 190.965 | 14.093 |

将第二行机械相加到现有非音频量约 80.55 MiB。未扣场景已有资源与跨场复用，未加新结构、调度、脚本与元数据。不能当作新包实际体积。两场不会同时把所有图像驻留。**安装、单节点准入、技能预备、全场峰值和设备表现是不同口径。**

[技能预备默认值](../../../../src/presentation/components/ms-skill-visual/src/skill-preload-policy.mjs)为 32 MiB 和 256 项。[BB 审计](../../scripts/skill-budget.mjs#L12-L57)按实际集合增大预算，[构建](../../scripts/build.mjs#L54-L63)传给浏览器，当前报告为 135,385,184 字节 / 750 项。不要把默认值当作产品固定上限。[共享服务默认值](../../../../src/presentation/resources/render-resource-service.mjs#L4-L10)的解码和原始缓存分别为 256 与 64 MiB，两路解码、30 秒准备超时。尚未测含新动作时受保护租约、临时画布、解码并发和驱动额外占用。

## 5. 复核命令

在仓库根目录执行。Python 3.12.10，Pillow 12.3.0，Node v24.19.0。本次 WZ 写出后再次只读核验通过，现有初始化与设置测试 **112 通过，0 失败，0 跳过**。现有测试在同提交、已有 dist 的主工作树执行。新 Boss 没有进入这些测试。

```powershell
$study = "projects/boss-battle/research/bosses"
$source = (Get-Location).Path
python -B -X utf8 "$study/audit_pair.py" --source-root $source
python -B -X utf8 "$study/measure_pair.py"
node "$study/baseline.mjs" "$source/projects/boss-battle/dist"
node --test projects/boss-battle/test/initialization.test.mjs projects/boss-battle/test/settings.test.mjs
```

若本工作树只有 LFS 指针，`$source` 指向有实包和固定 parser 视图的同提交根目录。脚本对照当前仓库的清单，缺少该视图时应先按项目原有流程准备来源。仅重算表和图不需要实包。两份 Python 脚本默认只核验，显式加 `--write` 才刷新研究数据或表图。Node 脚本只向标准输出写实验 JSON。编译产物发生变化时先比对 bundleSha256，再解释结果差异。

## 6. 连续施放、攻击来源与鱼王技能复核

以下三组为同一安装包和代码基线上的只读补测，临时输入只在内存中生效。[基线脚本](baseline.mjs#L31-L52)的单次按键和 [baseline.json](baseline.json) 保留原样。重跑第 5 节命令可复核旧基线，补测需另按本节重复输入。地图中尚未接入新 Boss。

### 连续施放取相邻起手的时间差

在洞穴调用 `makeHost`，视口 1000×700，先走 8 拍。入口 (89,18)，右鱼 (568,138)、左鱼 (−459,138) 使用 stand 首帧固定接收框。每段固定 3,000。首拍按下并持续按住对应按键，共走 360 拍。每拍 20 ms，首次按键前记为 0。用 `skills.serial` 的变化标记起手所在拍的开始，用 `requests` 记录伤害请求出现拍的结束。

| 职业与技能 | 按键 | 相邻起手间隔 | 输出估算条件 |
|---|---|---:|---|
| 龙骑士 · 龙咆哮 1311006 | north | **2,000 ms** | 起手 0、2,000、4,000、6,000，双目标请求出现在拍末 1,080、3,080、5,080、7,080 ms |
| 龙骑士 · 枪连击 1311001 | rightBumper | 1,120 ms | 本位置未打到鱼。顺次输出估算另假设近身且每次三段全中 |
| 冰雷 · 落雷枪 2211003 | leftBumper | 1,300 ms | 顺次估算按每次单体一段命中 |

龙咆哮的逻辑伤害节点是 1,062 ms，动作长 1,593 ms，按步长向上取整在 1,600 ms 结束。[起手判定与自晕](../../systems/boss-map/skill/skill-runtime.mjs#L61-L89)在起手时设置 `selfStunMs = y × 1000`，此处 y=2。[每拍递减](../../systems/boss-map/skill/skill-runtime.mjs#L109-L116)与动作并行，二者都结束后才能再次起手。见[既有回归用例](../../test/initialization.test.mjs#L2606-L2646)。

每个持续覆盖的目标平均输出为 3,000 ÷ 2 = **1,500 HP/s**。以 HP 除以平均输出，仅估算连续有效攻击的量级。实战还受首击延迟、伤害波动、回复时点、动作中断、目标可达性与免疫影响。

- [鱼王](pianus/RESEARCH.md#L29-L43)同时覆盖两侧时按较厚一侧计算。1/250 为 120,000 ÷ 1,500 = 80 秒，1/100 为 300,000 ÷ 1,500 = 200 秒。顺次单体技能按合计血量计算。
- [时间球](papulatus/RESEARCH.md#L48)把每 5 秒恢复 5,000 摊平后，净输出为 500 HP/s，16,000 ÷ 500 ≈ 32 秒。逐次恢复和满血上限会改变击破时刻。
- [扎昆八臂](zakum/BB4.0-RESEARCH.md#L59-L65)同时覆盖时按最厚一臂 33,000,000 缩放后计算，1/1000、1/500、1/250 依次为 22、44、88 秒。仅更正调研估算，保留现有战斗规则。

### Q9　现有攻击请求与两种免疫

在洞穴将测试入口放到 (335,168)，面朝右，以右鱼静态首帧为目标。对同一请求分别调用[现有伤害评价](../../systems/boss-map/boss/combat.mjs#L276-L283)，固定时间 20 ms、免疫至 35,000 ms、seed=42、每段 3,000。将两次结果记录后，宿主仍返回 3,000 以便继续观察命中后产生的请求。普通攻击技能先测一次按键。火毒合击另按住 rightBumper 连续施放 11 秒，分别记录飞弹命中与中毒的周期请求。

样本包括 1311001、5001002、2211003、2211002、2121005、2111002、2111006、2111003、12101006、12111006、12111005 的直击、飞弹、周期或召唤请求。未见 `request.magic`，140 下每段为 0，141 下为 3,000。此结果用于旧场回归。按 [Q9](CONFIRMED-RULES.md#L148-L165)，鱼王场的三法系在 140 下应为 3,000，141 下应为 0。两种变身、双鱼异免和免疫切换点仍须在接入时验收。

### Q10　用现有选技与治疗函数核对原值

取 [life](pianus/field.json) 的 x、cy 与[技能等级](pianus/skills.json)，仅映射 114、140、141，省去视觉轨。双鱼按 1/250 缩放且各剩 90% HP，右、左、一只 (0,168) 剩 6,000 HP 的单眼怪依次入列。每次重置 seed=42、时间 0 和初始生命，依次调用 [availableSpells、queueSpell、finishSpells](../../systems/boss-map/boss/spells.mjs)。

| 独立试次 | 当前函数结果 | 如何解读 |
|---|---|---|
| 右 114/5 | 右 +131、左 +124、单眼怪 +4,000 | 同时覆盖双鱼，单眼怪在满血处截断 |
| 左 114/6 | 右 +0、左 +131、单眼怪 +4,000 | 左侧治疗框未包含右鱼脚点 |
| 右 140/5 或 141/4，沿用 time=35 | 34,980 ms 两种都不可选，35,000 ms 两种均可选 | 11 秒与 17 秒间隔均已过去。重新入选不保证实际施放 |

以上仅核对现有函数的行为。按 [Q10](CONFIRMED-RULES.md#L167-L198)改为 12 秒免疫、结束后共用 10 秒冷却的边界与五职业 1–3 分钟通关目标，均留到鱼王接入时验证。

### 差异文档的补充复核

本轮复跑上文默认只读校验，两场证据通过。另见[跨模板扫描口径与版本](PRE-INTEGRATION-VERIFICATION.md#L177-L182)。下列计算均在内存完成，未刷新提取物或覆盖 baseline.json。

1. 按 `Mob.wz` 根目录七位数字文件名检查 info、动作名、attackN/info 及直接声明的 range、effect0、doFirst。分别计数模板与攻击条目。对同类特效按帧序号比较解码摘要、缺失 delay 和相对 origin 的 alpha 非零外接框。三种召唤物按摘要与 origin 交叉匹配 attack1、die1，另查时长和淡出。飞行基值从 `Map.wz/Physics.img` 独立读取。
2. 按 [062 模型](PRE-INTEGRATION-VERIFICATION.md#L68-L99)对视觉区域从左到右逐步长取基准 x，枚举非负整数横移，按每列统计框内所有支撑高度及相同高度合并后的数量。各列最小值之和与最大值之和给出固定位置下的几何范围。该计算没有模拟随机分布、绘制寿命或资源回收。
3. 将时间塔两组召唤范围分别与 [−400、−387、−386 三个高度](PRE-INTEGRATION-VERIFICATION.md#L103-L115)平移后的平台线求交。洞穴按 x1 < x2、包含端点和高度差 ≤ 100 列出全部支撑。对 12 选 7、12 选 6 的每个原始编号集合，检查是否含任一多层列、两处最近高度不同的列或中心越界列。同组只在每个检查项下计一次。见[组合数和见证坐标](PRE-INTEGRATION-VERIFICATION.md#L163-L175)。

## 7. Q11–Q14 首测复核口径

**依据与定案。** [接入前补证](PRE-INTEGRATION-VERIFICATION.md)保留原字段、跨版本推断与原始统计。[已确认规则](CONFIRMED-RULES.md#L200)约束玩法。[参数表](FIRST-RELEASE-RECOMMENDATIONS.md)给出首测输入。新参数仅用于 BB，保留旧基线记录，不把首测预期写成已有运行结果。

- **闹钟候选点。** 依 [200/39](papulatus/skills.json) 与[时间塔地形](papulatus/field.json)，以座钟整数 x=−720..120、y=−387 或 −386 平移闭区间，分别检查[六个指定点](FIRST-RELEASE-RECOMMENDATIONS.md#L67-L72)的支撑与包含。两种 y 下各得到 4 / 5 / 6 点对应 262 / 128 / 451 个位置。只计空间，不扣已占槽。
- **双鱼候选点。** 将 200/41–44 以右 (568,138)、左 (−459,138) 平移。检查[十个首测点](FIRST-RELEASE-RECOMMENDATIONS.md#L74-L83)均有平台且在两边范围内。批次、占位与先后顺序须另测。
- **地面列。** 先复现原 12 列抽号数据，再按 [Q14 的 B 方案](pianus/GEOMETRY.md#L67)把每个有地列的横向框与 [−675,765] 相交。剔除空集和零宽度，不按中心过滤。右 792 组保留 3–7，左 924 组保留 1–6，其中只抽到 0–5 时只剩 46 px。分开保存抽号、地形支撑和裁后可见列数。
- **后续实测。** 五职业各用同组 5 个固定种子，记设备、版本、实际参数、各次选招与退场、触发至释放的模拟拍、各池拒绝原因、可输出时长、实机与模拟用时。按职业比较中位数和最慢一局。与首测对照时每次只改一项，记录变化原因。

## 8. Q15–Q18 规则的证据与复核方法

**静态复核。** 沿用上文的 079 主工作树、[固定解析器视图](audit_pair.py#L22-L31)和清单。按 [BB 拳手绑定](../../../world-travel/content/skills.json#L1-L38)查 `Skill.wz/<职业>.img/skill/<ID>/level/<等级>`。按当前角色使用的[变身身体映射](../../../world-travel/systems/adventure-map/presentation/combat/form-plan.mjs#L45-L59)，在 `Morph.wz` 中解析 UOL，逐帧累加 delay。仅核对参数，不输出帧图。

| 复核项 | 原始读数与代码入口 | 能确认的范围 |
|---|---|---|
| Q15 变身 | 5111005 等级 20、5121003 等级 1。morph 为 1000 / 1001，time 均为 120。当前角色使用 1100 / 1101 | 对应两种形态和时长。127 的范围和概率见 [Q3](CONFIRMED-RULES.md#L19-L49)。WZ 不能确定驱散发生在攻击中途时的操作顺序 |
| Q15 动作 | 5121007、5121004 等级 30。`1100.img/fist` 25 帧合计 2,430 ms，`1101.img/demolition` 11 帧合计 3,120 ms。攻击次数 6 / 8，帧上未见 move | [攻击节点和额外冷却](../../../world-travel/systems/adventure-map/avatar/form-skills.mjs#L10-L18)与[跨步](../../systems/boss-map/runtime.mjs#L205-L215)由项目规定。750 ms 是动作内阈值，20 ms 模拟步进在 760 ms 跨过 |
| Q16、Q18 技能 | 等级 30 的[火毒合击](../../../shared/avatar-presets/mage-evidence.json#L322-L332)、[致命毒雾](../../../shared/avatar-presets/mage-evidence.json#L376-L389)、[火牢术屏障](../../../shared/avatar-presets/mage-evidence.json#L622-L641)均为 time=40，prop 分别为 70 / 70 / 80 | [BB 配置](../../../shared/avatar-presets/mages.mjs#L90-L95)对合击取附毒时长，对毒雾、火牢取区域寿命。后两者每次附着 2 秒，独立于区域的 40 秒。附着仍按概率判定 |
| Q17 退出 | 核对[原图出口、事件和现有遮罩](CONFIRMED-RULES.md#L265-L274)，对照 [BB 扎昆判胜](../../systems/boss-map/boss/encounter.mjs#L24-L43) | 原图传送与副本事件分属不同路径。剩 20 ms 时接受回城的先后由 BB 规定，不能从入口字段推导 |

[复审样例](SHARED-CAPABILITIES-REVIEW.md#L166-L176)固定成功率为 100% 以隔离判定顺序，观测的是现有函数。后续验收另用真实概率。旧攻略、参考实现的差别及 BB 选择见 [Q16](CONFIRMED-RULES.md#L255-L263) 和 [Q18](CONFIRMED-RULES.md#L276-L291)。未取得对应 CMS079 官服的状态日志。
