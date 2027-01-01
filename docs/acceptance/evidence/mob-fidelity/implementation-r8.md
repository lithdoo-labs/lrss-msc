# MSC 怪物 P1–P17 统一复核与验收　r8

> 本页记录 r8。最新结果见 [r9 总表](implementation-r9.md)，含动作与越界、攻击框与弹道、多层顺序、出生时钟来源修正和离线验收。

**本轮范围已逐项复核。** [上次复核](residual-audit.md)的 23 条细节、[上轮 18 条](implementation-r7.md)的未决部分、5 条验收合计 46 个不同编号。下表沿用原编号。19、34、41 另按产品决定核销。全部 49 条都在本页，P8–P17 不重复计数。

本轮有明确运行时或内容调整的编号为 **02、03、04、05、06、11、12、18、24、25、26、27、28、36、38、43、44、49**。其中 18 修的是复查随机流，强制回巢仍待证。36、44 包含存档修复。其他条目补证或补验。**“待证”列只列还不能从现有资料裁定的细节。** 有本地用例通过的行为也可能缺同版证据。

## 5 项验收结论

| 原号 | 本地验收 | 仍未验证 |
|---|---|---|
| 01 | [三阶段直放](r8-visual.md)的实包 Chromium 画布、层次、透明度、缩放、音频离线解码、事件时序、失败回滚与清场通过。名义第三帧 2110、1310、1310 ms，20 ms 步实际在 2120、1320、1320 ms | 目标设备实听、显示和 079 同屏逐帧比较 |
| 08 | [本体与画面](r8-motion.md)通过。两对花怪换图后实例延续，主被动分离。8140555 两向出招时画面均朝左。三个无绑定本体均未因素材有 skill1 获得技能 | 设备画面抽看 |
| 36 | [双免疫](r8-status.md)通过。WT 8140600 两槽切换、互斥、来源、冷却、重进和六种坏档，8140555 即时单槽。BB 三核及左右鱼互换，物魔命中和状态、到期、锁定、清场 | WT 安装计划仅有拳手攻击样本，未用魔法职业攻击。BB 物魔均已测 |
| 45 | [BB 四场](#召唤归属与场景一致性)通过。甲板重进、祭台两次换核及胜利、座钟清雷、鱼王单侧和双侧竞争、待召、先后死亡、胜利一次 | 指定种子、技能、血量和时点的宿主验收，未做设备全程通关 |
| 46 | [本地一致性](#召唤归属与场景一致性)通过。WT 缓存、恢复、旧策略与错误来源拒绝。BB 暂停、过图重试、同拍不同来源及连续 100 次恢复 | 离线安装升级、清缓存冷启和设备长时内存未验 |

## 23 项细节

| 原号 | 处理结果和证据入口 | 待证 |
|---|---|---|
| 02 | [祭台本体随机列](r8-visual.md)按支撑段分别发，X 偏移 0–32，Y 偏移 −2 至 2，预留 47 | 空间索引遍历顺序 |
| 03 | [第 3 臂落火](r8-visual.md)四批各 25，纵移 114–146 px，移动时长 250–549 ms，独立画布时长 | 匿名字段、原逐帧速度、打断先后 |
| 04 | [第 4 臂雷列](r8-visual.md)按 150 px 步进，X 偏移 0–49，Y 偏移 −2 至 2，预留 23 | 同 X 多段选择次序 |
| 05 | [司令散落](r8-visual.md)共用 03 的批次和扰动。1140、1160、1180 ms 打断对照，命中仍只在 600 ms | 同版粒子速度与中断边界 |
| 06 | [4230119 飞弹](r8-visual.md)初角取负向量的 atan2，取消额外横翻，沿原点旋转，200 ms 一周 | 负角边界、周期单位 |
| 07 | [往返播放](r8-motion.md)的端点不重复有 062 追加顺序支持。13 段 76 帧，1064 个放置 | 079 切姿重入相位 |
| 10 | [出场、追击动作](r8-motion.md)核过六种 regen 的前后步、月妙启停、受击、重入 | 最后一帧的接触、选取、出招门，以及退出是否经过 move |
| 13 | [空中反应](r8-motion.md)上升、顶点、落地前的眩晕、冰冻、死亡、冲量替换和读档。死亡后继样本 2480 ms 仅生成一次 | 079 是否截断速度、死亡后继的原服时点 |
| 14 | [自由范围](r8-motion.md)复核 35 图 653 个放置，保留地图边界，零速和缺速分别核 | rx 是否限制飞行，水陆阻力 |
| 17 | [主动索敌](r8-motion.md)核本体及后继、边界相邻像素、实际隔段目标 | 遮挡、可见性、坐标取整及特殊对象 |
| 20 | [主框和附框](#普攻与跳避)核过甲板 106 个取点和祭台扩展，不扩大普通选敌 | 079 各技能及特殊部件对附框的使用 |
| 22 | [出手和中断](#普攻与跳避)核 WT 四类、BB 第 4 臂和三核，在出手前、同拍、后各一步致死 | 079 各类的同拍队列、已发弹及强控组合 |
| 25 | [多列](r8-visual.md)先验格区，77 宽半宽取 38。按列号发布，打断后 2480 ms 不重抽，2500 ms 可再起手 | 多层支撑选中顺序和同版分布 |
| 26 | [WT 跳避](#普攻与跳避)11 条指定 0 型增加梯、绳、游泳无支撑状态，实测落地当步可命中 | 079 标记实名及水中例外 |
| 27 | [BB 跳避](#普攻与跳避)第 7、8 臂只在 attack1 共享支撑检查，震屏独立 | 079 特殊受击姿态 |
| 28 | [震屏](r8-visual.md)按 062 取 30 px、0.85、下限 1，后触发覆盖。20 ms 步下 420 ms 复位 | 原版更新频率、随机序列和设备体感 |
| 29 | [选招](r8-status.md)区分 5 处 doFirst 与 062 的委托技能门，保留已有轮转和已确认首招 | 后续权重、技能优先和失效重选 |
| 30 | [技能时钟](r8-status.md)103 槽中 93 个显式零、6 个 176、750 和 900 各一、2 个缺值，逐类核对 | 缺值默认、冷却起点、图标及施加同拍性 |
| 31 | [普攻疾病](r8-status.md)核紫刺豚 desease 和扎昆 disease，不合并主动与受击入口 | 概率单位、保护门与同拍重施顺序 |
| 32 | [虚弱](r8-status.md)维持禁新跳及下跳，在途不中断，核重叠、到期与手动解除 | 079 三种输入路径 |
| 33 | [异常并发](r8-status.md)验证 WT 同类忽略、BB 延长但保留首次可解除点和三病并发 | 原版同类替换及总上限，OpenMS 限二不足以定案 |
| 35 | [驱散与驱逐](r8-status.md)核两种鲨鱼及三个目标图、同名入口和坏坐标 | 完整可撤清单、入口选择及失败时点 |
| 44 | [技能子体](#召唤归属与场景一致性)修正坏档重播，核同型三父、剩一席、父亡与部分生成 | 原服名额范围、部分生成及父亡存续 |

## 上轮 18 项的未决部分

| 原号 | 处理结果和证据入口 | 待证 |
|---|---|---|
| 09 | [青蛇与司令](r8-motion.md)保留 120 ms 缺省，周期 360、2160 ms | 079 缺值读取 |
| 11 | [地面控制](r8-motion.md)区分巡逻和追击随机流。五取一命中后结束控制，即使预演不许跳也不多抽方向、时长 | 原种子和跨实例关系 |
| 12 | [向上追击](r8-motion.md)保留异组、较高、严格在横界内、三取一，提出请求时清控制字段 | 安全预演与原始失败落点、跨台轨迹差异 |
| 15 | [自由巡游](r8-motion.md)旧点先给方向，10 px 带和 90 ms 控制量获支持 | 079 控制采样及转向微差 |
| 16 | [空中与水中](r8-motion.md)升力 5 和垂向系数 0.3 已从 062 常量交叉确认 | 0.5 半加速仍依 OpenMS，同版位移待录 |
| 18 | [固定怪复查](r8-motion.md)改正随机流，6 种有普攻查双向可达，2 种无普攻查半开框。+488 是更新位置，不能据此认定永久出生点 | 存活中强制回巢、触发条件、返程及额外恢复均待证，未作产品豁免 |
| 21 | [重复受击](combat-aim.md)保留 hit1 进度与 5121007 例外，死亡和有效命中计次独立 | 079 例外全集 |
| 23 | [半径普攻](#普攻与跳避)补证玩家分支取绝对半径加 10，保留有向分段和延迟锁定 | 其他目标分支、079 取整 |
| 24 | [投射物](#普攻与跳避)转身前方向选目标内侧点，转身后方向选发射点。宽框左右分别比较 | 甲板起手高度、079 坐标和斜率取整 |
| 37 | [并发初动](r8-visual.md)第三施法者晚 200 ms，独立到 1000 ms 结束，图标按受益者更新 | 079 同层次优先级 |
| 38 | [毒雾](r8-visual.md)逐片抽层次 0–9 和朝向，WT、BB 稳定排序，伤害区不变 | 同层次排序、边缘系数 0.5 与纵距 0.8 |
| 39 | [超时](#时间字段与出生特效)复核 135 份顶层字段，区分自爆内层。WT 19 个放置按秒，BB 左鱼须击败 | 单位、计时起点、退场画面 |
| 40 | [帕兹](#时间字段与出生特效)对照 12 种自爆，保持完整命中后余 1–5000 进入 die1 | action 编号、判定次序、另有伤害区与否 |
| 42 | [死亡后继](#时间字段与出生特效)161 份 revive 中有 9 份重复槽。帕兹死亡满 800 ms 两只同龄出生 | 原服出生步接触、选敌、攻击资格 |
| 43 | [出生特效](#时间字段与出生特效)5、6 号延时严格超过后读取上一拍位置，1 号即时。与子体生成时钟分离 | 079 精确边界、无 delay 时的规则及子体提前消失后的尾轨 |
| 47 | [自由层级](r8-motion.md)两包 28／35 图全部自由放置相对键 270100，另核六个动态后继 | 同版常量、前景及玩家遮挡 |
| 48 | [条件对白](#对白与音效)补核 Quest.wz、38 份对话定义。保留真实条件输入，普通会话条件不足时静默 | 条件组合、死亡独立性、HP 事件、时长和样式 |
| 49 | [黑鲨音效](#对白与音效)唯一完整候选补回五项，剩余静音逐项核过链接与大小写 | 错链真实意图和剩余缺失素材 |

**已确认的三个例外**　19 依 BB Q6 保留黑水雷落层，34 保留 WT／BB 满一秒新按 West（默认 C）手动解除，41 依 Q4、Q12 保留雷和单眼怪引爆。详见[裁定基线](residual-audit.md)、[产品确认](../../../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md)和 [ADR-008](../../../decisions/ADR-008-mob-fidelity-scope.md)。原版伤害、命中及攻防公式，定时刷新，经验、任务与击杀奖励，联机怪物协议，掉落、拾取和怪物 HP／MP 仍由产品设计决定。超时退场和死亡后继独立于定时刷新。

## 普攻与跳避

### 20、21、22、23、24

- **接触与选敌**　[062 接触分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d5a8e.c#L46-L85)先对逐个附框求交，主框左右各缩 25、上缩 30、下缩 10，最少保留中心两侧各 1。[另一路选敌](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d528b.c#L50-L56)只查主框。[OpenMS 框定义](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L12-L16)也区分地形脚点、受击和接触。079 甲板 8150000 的 22 个存活帧含 31 个附框。[实包取点](check-r8-boxes.mjs)逐帧左右各测，主框内 44 点同时接触且可锁，附框独有的 62 点只有接触。BB 祭台部件与指定关卡另有扩展，独立验最近区域与单目标去重。
- **时钟**　[受击证据](combat-aim.md)区分已有截止和 5121007 例外。079 和 [OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L913-L960)能分出起手、动作与出手，不能裁定全部同时事件。[WT](check-jump-attack.mjs)在起手已成立的前提下，0、1、2、3 型各取一例，三种反应各试 −20、0、+20 ms，共 36 组。先于或同拍死亡、眩晕取消，普通击退保留，下一拍不撤销。BB [宿主顺序](../../../../projects/boss-battle/systems/boss-map/runtime.mjs#L394-L445)先推进动作，后结算玩家请求，再处理来袭。[新增用例](../../../../projects/boss-battle/test/initialization.test.mjs)隔离第 4 臂及三核，四种延迟列各测三种致死时点。同拍能先产生 impact，死亡将其清空。晚一拍不影响前次已提交结果。面板数值、已离场弹体和全部控制技能没有由此类推。
- **1 型**　[062 起手](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L353-L386)两次传同一个发射点 X，终点加减带符号的 r。[分段](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cbe9b.c#L22-L59)每 20 px 计算一次垂向高度，末段缩到端点。[目标分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L74-L185)在本地玩家路径选择目标框近侧内缩 10 与中点之间的值，Y 限在上下界。这里调用的是[整数绝对值](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0087a90a.c#L8-L16)再加 10，另一个分支可直接用原 r。支持玩家路径中 8800010 的 −1000 只反转分段方向，不把距离上限写成负数。
- **2 型**　[初始朝向](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c5474.c#L8-L18)读固定朝向位或当前动作低位。[进入时先保存](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L46-L51)在 −0x54，[选中方向与目标点](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L161-L252)分两次读取。发射点按选中侧取 sp，目标横坐标按原侧取距边缘 10 px 的内点，窄框取中点。[修正斜率和逆向](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L204-L247)则使用发射侧。已据此调整 [WT](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs)、[BB](../../../../projects/boss-battle/systems/boss-map/boss/combat.mjs)和[共享瞄点](../../../../src/simulation/contact/mob-aim.mjs)。[实包对照](check-combat-aim.mjs)含 35+5 条 1 型和 19+1 条 2 型，目标宽 60、中心距 80 时，同向和转身各取 60 和 100，发射点不变。OpenMS 未给出两类完整弹道。甲板起手仍沿用[已有范围](combat-aim.md)，单套 062 方向带会在现有飞行高度下丢失魔法弹。此处是未解决的还原差异，无新增产品豁免。

### 26、27

[079 脚本](check-jump-source.py)读取 1614 份模板，1258 个普攻中 154 个带标记，148 个为 0 型，6 个为 1 型。标记和自身 jump 动作、tremble 均可独立出现。本次仍限定 WT 11 条和 BB 两臂的指定 0 型。

1. [062 读取](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005db4cd.c#L225-L235)键 0x66b 写 +0x24。[0 型命中](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c775e.c#L886-L927)在相交后查看 +0x110。
2. [写支撑](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f434c.c#L15-L43)的 0x44 个四字节即 0x110，梯绳单独登记。[提交移动样本](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f442a.c#L23-L37)分传当前、上次及梯绳，[编码](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005e48d3.c)能区分正的支撑编号和负的梯绳编号。[读回负编号](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f15a4.c#L57-L95)另查梯绳。未见按水陆分流这一检查。[OpenMS](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L913-L960)也不足以确认其他例外。
3. [共享判断](../../../../src/simulation/contact/target-footing.mjs)要求目标与移动样本坐标一致。起跳、下落、合法攀附、无支撑游泳可避，落地及水中有支撑仍可命中。数据不全或矛盾不授予规避。[八图对照](check-jump-attack.mjs)对每个 ID 注入同一受击位置的各状态，另在 211010000 的地形用正式移动函数生成起落、测试梯绳和水中初态。梯绳和水体是控制样本，未声称这张图同时存在这些环境。

## 时间字段与出生特效

[原档增量核对](r8-evidence.py)对解析器和 [CMS079 清单](../../../../source-assets/cms079/manifest.json)逐档验摘要。以下是七位模板本体的统计，包含产品范围外的反例。[前轮生命周期记录](lifecycle-restoration.md)保留 079V5 方法入口、062 移除与生成分支、OpenMS 归零和第三方实现的相反证据。

- **39**　135 份顶层 removeAfter 中最小值为 1，有 8 份，另有 10、15、90、129600 的字符串。25 份同时有 revive，9400566 同时有 selfDestruction。9400547、9400550 的自爆子项另带 removeAfter=90000，不能混作顶层单位。左鱼的 129600 和 WT 的 360／1200／1800 更支持按秒解释，未见同版计时器实现。产品范围 12 种超时模板无字段重叠。WT [10 张图](check-removal.mjs)核到 1／6／12 个放置。暂停和离图不累计，到期不伪造击杀。BB 左鱼依 Q8 仍须击败。
- **40、42**　12 个自爆模板里，6300004 和 8510100 都为 action=1、hp=5000，8500003、8500004 及另两种为 action=3、hp=5000。阈值不足以推出动作或爆区。6300004 的 9 帧普攻和死亡姿势像素及时间相同，只有普攻有 480 ms 出手点。保持 1260 ms 死亡姿势。161 份 revive 中 9 份有重复值，6400004 的两个 6300004 均保留。[BB 生命周期用例](../../../../projects/boss-battle/test/monster-lifecycle.test.mjs)验证直接致死、触阈、自爆取消以及 5 父 10 子正好满额，生成步不预先推进。
- **43**　[079 出生轨](bb-restoration.md)的 5 号父延迟 660，6 号为 800。1 号没有该字段。[062 初始化](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c3ed4.c#L44-L50)把坐标写进两组位置，另将[时刻加延迟存入 +124](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c3ed4.c#L496-L529)。[更新](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c8974.c#L326-L360)只在截止减当前小于零时读取 +488、+48c，提交一次效果后清零。[同函数末尾](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c8974.c#L721-L722)才用 +480、+484 覆盖这两个坐标。[效果入口](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0042b613.c#L20-L44)接收位置，未发现持续绑定子体的依据。OpenMS 的[初始动作](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L253-L263)没有该延迟逻辑。
- **采用的跨版解释**　子体本身仍即时生成。20 ms 模拟步下，[BB](../../../../projects/boss-battle/systems/boss-map/boss/monster-effects.mjs)的 5 号显示区间为 [680,1760)，[WT](../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs)的 6 号为 [820,1620)。取首显前一拍的坐标，后续不随子体漂移。1 号即时锁出生点。BB [17 槽](../../../../projects/boss-battle/test/monster-effects.test.mjs)逐一验证，提前死亡及换代不发待播轨。WT [九个子体](check-r8-summons.mjs)移位后画面坐标仍相同，离场丢弃延迟和坐标。保留既有已发尾轨清理差异，BB 可播完，WT 依附存活子体。062 调用与 079 路径的精确对应、1 号缺省和提前消失仍无同版实录。

## 召唤归属与场景一致性

- **44**　079 的 200/27、200/77 有子槽与上限。062 可见独立实例的[建立与初始化](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d6189.c#L26-L46)，OpenMS 离线实例也有单独的生存状态。未从两者得出父体共享名额规则。WT 221040201 三个 4240000 各生成 3 个，重发同序号不重复。211040101 的 8220001 满 30 个时，死亡中的子体仍占位，退场后两槽只补 1 个。实测 5121005 通过[玩家命中结算](../../../../projects/world-travel/systems/adventure-map/combat/map-attack-runtime.mjs#L94-L105)击杀父体，只移除该父所属子体与效果。更正早期手改父体标志绕过结算所得的结论。
- **45**　[甲板和祭台](../../../../projects/boss-battle/test/initialization.test.mjs)核双目标独立出手、退场与重进、三核清场、失败重试。[新增换核用例](../../../../projects/boss-battle/test/monster-lifecycle.test.mjs)用第一阶段可用的 200/4 召出 5 个 6130104，两次换核前后保留实例、出生时刻及血量，第三核退场后才清空。[座钟](../../../../projects/boss-battle/test/clock.test.mjs)核清雷和阶段推进。[双鱼](../../../../projects/boss-battle/test/pair.test.mjs)剩 4、5、9、10 席时整批生成 0、1、1、2 波，未提交批次回滚。另用 10、15、20 席和不同落点数作对照，逆序遍历的八轮结果一致。死亡间隔 0、1、24、75 步均只判胜一次。最后死亡时 480 ms 待爆撤销，500 ms 已释放只结算一次。[单侧配置](../../../../projects/boss-battle/test/pianus.test.mjs)左右均验。
- **46**　[WT 离场](../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs)清空出生时间和位置。旧逻辑能接收带既往出生时间的返回快照，造成重播。现在校验时钟、代次、父体、序号、支撑来源与地面高度。两图按旧算法去掉 controlStreamPolicy 重算内容摘要，均以 incompatible snapshot 拒绝。合法快照返回保留子体，不重放。免疫来源另见 [36](r8-status.md)。WT 11 条定向测试包括 TTL、逐出、禁用缓存、同图切换和提交失败。[BB 恢复](../../../../projects/boss-battle/test/map-session-resume.test.mjs)连续 100 次，地图输入、监听器、订阅、视口、活动域、计时器分别保持 1、2、1、1、2、1。这些检查针对项目内的一致性。

## 对白与音效

**48**　[079 数据](r8-evidence.py)中 38 份 info/speak，37 种有动作对白，35 份死亡对白。16 份带 con 的死亡对白全部同时有 HP 条目、prob=100。无 con 的 19 份中 16 份也为 100，另 3 份没有 prob。故 100 只能说明配置值，不能推出可以绕过条件。8220001 源 HP 120000，条目 100000。Quest.wz 的 Check.img/3105 有等级 90、起止 NPC 2020006／2020007，Act.img 的后续是 3106。未见该任务要求宠物。079 [字符串定位](../../../../projects/world-travel/research/result/atlas/FUNCTION-STRING-ANCHORS.csv#L384-L392)及 062、OpenMS 可查路径均未闭合条件组合。维持[条件输入](implementation-r7.md)的任务状态 2 或宠物 5000020 解释。[显示探针](check-r7-display.mjs)核过两句阈值对白、死亡对白、错误场景、过期与条件不满足。不从产品命中次数换算原 HP。

**49**　[黑鲨核对](r8-shark.py)逐项确认 9410051 五条原始 UOL 都写成 `../9600005/8150100/事件`。分别删除一个多余目录，只有 8150100 同时具备 Attack1、CharDam1、Damage、Die、Skill1。它与 9410051 的 49 个动作帧时长、两槽、2 型出手 720 ms、sp(−55,−55) 和 r=270 相同，弹体及命中五帧中四帧 RGBA 完全相同。9600005 缺 Skill1，攻击为 0 型，8150101 也不满足整组匹配。采用这一项有记录的推定，[提取器](../../../../projects/world-travel/scripts/test-hub/extract-audio.py)只接受该模板、五个事件和精确原路径，保留断链与解析去向。[OpenMS 逐模板声音](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/audio/audiovisual-system.js#L472-L493)与 062 的播放入口均不足以推导任意替代关系。

[场景检查](check-r8-sound.mjs)在 230030200 核到五次对应事件及唯一资源，MISS、第二帧静默。[音频检查](check-r7-audio.mjs)另验前轮三项 PCM 引用。剩余 20 个无库模板的 43 条事件无 info/link，另 13 条单缺中唯一链接 3230301 → 3230300 也缺 Skill1。大小写均没有唯一修复候选，不借其他怪的声音。

## P1–P17 与本地候选

| 计划 | 覆盖及边界 |
|---|---|
| P1、P8 内容 | 07–10、20、39、40、43、49。核原档、链接、模板、动作和出生延时 |
| P2、P9、P10 运动 | 10–16、19、42。起跳、受阻、跨台、受击、死亡后继和恢复 |
| P3、P11 索敌 | 15–18。固定怪双向、主动索敌和脱战。回巢待证 |
| P4、P12 普攻 | 20–28。接触、受击、起手、出手、打断、支撑、震屏 |
| P5、P13、P14 技能 | 29–38。技能槽、异常、免疫、解控、初动和毒雾 |
| P6、P15 生命周期 | 39–46。限时、自爆、分裂、召唤、换核、缓存与回滚 |
| P7、P16 表现与成本 | 01–07、37、38、43、47–49。画布、顺序、音效和局部占用已测。目标设备 106／120 怪负载、同步实听和长时占用未验 |
| P17 交付 | 三个本地候选已封装、回读，未发布。完整新装、旧版本升级、清缓存、设备冷启与整场 E2E 均未执行 |

基于工作区 `7850939d4` 及本地修改。[内容统计](audit-coverage.mjs)只读地图元数据。下表的标识为 `loomrealm-pwa-v3-` 后的前 16 位。含 M11 已包含默认内容。与 BB 合计 233 个模板、124 条普攻、103 个主动槽。WT 复用已有地图数据，重读 079 声音、更新组件与运行时。BB 从本地源重新编译地图和组件。最后校验三包代码及组件。路径均相对仓库根目录，未写入常规发布目录。

| 本地目录 | 标识前缀 | 有怪图／图 | 原生放置或槽 | 模板／普攻／技能 | WT 可用音效 |
|---|---|---|---:|---|---|
| `projects/world-travel/dist/mob-candidate-r8/wt` | 90931503412f3361 | 193／271 | 4736 | 126／68／32 | 395／413，缺整库 12、单项 6 |
| `projects/world-travel/dist/mob-candidate-r8/m11` | a9d08fdc5a25cbcd | 369／505 | 11947 | 207／85／50 | 564／620，缺整库 43、单项 13 |
| `projects/boss-battle/.work/mob-candidate-r8/staging/boss-battle` | ac9e9e7f9d45926a | 4 场 | 81 | 26／39／53 | 另按场景检查 |

## 复验入口

[运动](r8-motion.md)、[视觉](r8-visual.md)、[状态](r8-status.md)各附原始命令。专题中部分检查使用 r7 安装数据和当前工作区代码。两版 WT 的 272／506 条 AdventureFieldPlan 记录（含索引）逐条相同，BB 四场的槽位和模板 info 逐项相同。候选的地图数据、源代码测试、组件绘制和同版实机验收是不同层次。以下是本页其他定向复验入口，只读本地候选或运行所列测试文件和用例。未执行仓库全量、完整回归或 E2E。

```powershell
$d = 'docs/acceptance/evidence/mob-fidelity'
$wt = 'projects/world-travel/dist/mob-candidate-r8'
$bb = 'projects/boss-battle/.work/mob-candidate-r8/installation-bundle.json'
$env:BB_INSTALLATION_BUNDLE = $bb
$env:BB_EFFECTS_BUNDLE = $bb
$env:BB_PIANUS_PUBLIC = '1'
python -B -X utf8 "$d/r8-evidence.py"
python -B -X utf8 "$d/r8-shark.py"
python -B -X utf8 "$d/check-jump-source.py"
node "$d/check-r8-boxes.mjs" $bb
node "$d/check-jump-attack.mjs" "$wt/wt" "$wt/m11"
node "$d/check-combat-aim.mjs" "$wt/m11" $bb
node "$d/check-removal.mjs" "$wt/m11"
node "$d/check-r8-summons.mjs" "$wt/wt"
node "$d/check-r7-display.mjs" "$wt/wt"
node "$d/check-r7-display.mjs" "$wt/m11"
node "$d/check-r7-audio.mjs" "$wt/wt"
node "$d/check-r8-sound.mjs" "$wt/wt"
node --max-old-space-size=4800 "$d/audit-coverage.mjs" "$wt/wt" "$wt/m11" $bb
node --test --test-name-pattern='^ground-only type-0|^altar 88000(09|10) stays fixed' projects/world-travel/systems/adventure-map/test/ground-attack.test.mjs projects/boss-battle/test/altar-ground-attack.test.mjs
node --test --test-name-pattern="^staged render ranks|^atomic A-B-A|^publication failure preserves|^disabled caching recreates|^death invalidates visual|^A-B-A keeps hit/die|^TTL, eviction|^capacity uses last|^same-map travel|^final commit lookup|^generation allocator survives" projects/world-travel/systems/adventure-map/test/map-session.test.mjs projects/world-travel/systems/adventure-map/test/map-state-cache.test.mjs projects/world-travel/systems/adventure-map/test/map-runtime-state.test.mjs
node --test projects/boss-battle/test/monster-lifecycle.test.mjs
node --test --test-name-pattern='^43 ' projects/boss-battle/test/monster-effects.test.mjs
node --test --test-name-pattern="^zone selection is transactional|^Type 3 retains" projects/boss-battle/test/initialization.test.mjs projects/world-travel/systems/adventure-map/test/incoming-hit-state.test.mjs
node --test --test-name-pattern='^altar delayed columns|^arm hit boxes use|^arm 4 and all three cores|^signed arms select|^all six rectangular core|^a real core hit applies|^T08 extra rectangles' projects/boss-battle/test/initialization.test.mjs
node --test --test-concurrency=2 --test-name-pattern='^two live receivers|^arm wind-up rolls back|^three health bars switch|^victory clears active summons|^T06 sequence activates|^T17 complete slot|^T19 area hits survive|^whole waves reserve|^(left|both|right) first KO|^Q13 [0-9]+ free slots|^Q13 reversed traversal|^Q13 late|^Q4 last death|^(left|right) installed roster|^(left|right) two complete waves|^a failed trip after resume|^a Zakum core prefetch|^100 Battle resumes|^Zakum final load failure|^T06 accepted exit|^G7 both terminal' projects/boss-battle/test/initialization.test.mjs projects/boss-battle/test/clock.test.mjs projects/boss-battle/test/pair.test.mjs projects/boss-battle/test/pianus.test.mjs projects/boss-battle/test/map-session-resume.test.mjs
```
