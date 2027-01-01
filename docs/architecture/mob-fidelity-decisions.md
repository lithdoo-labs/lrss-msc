# MSC 怪物行为差异裁定表

**复核入口**　下表保留裁定时的依据和采用值。按[49 项复核基线](../acceptance/evidence/mob-fidelity/residual-audit.md)、[18 项实施](../acceptance/evidence/mob-fidelity/implementation-r7.md)、[r8 结论与验收](../acceptance/evidence/mob-fidelity/implementation-r8.md)、[r9 总表](../acceptance/evidence/mob-fidelity/implementation-r9.md)、[r10 最新总表](../acceptance/evidence/mob-fidelity/implementation-r10.md)追溯各项变化。

**状态　15 项调整已统一确认并接入。** 见[落实记录](../acceptance/evidence/mob-fidelity/implementation.md)。34 的手动解除此前已接入。这是[总计划](mob-fidelity-plan.md)第一步的完整决策清单。以[逐模板清单][表]中的 WT 默认、含 M11 的候选及 BB 四场为范围。复查对象为 233 个模板、124 条普攻、103 个主动槽，另沿每个动作向下查附属轨、弹体、命中、预警及技能子体。每行只裁定一个能独立改变的结果。同一规则影响多个模板时合并，WT 和 BB 结果不同则明确区分。

## 本轮裁定原则与结论

**以尽量还原为默认目标。** 只有与现有产品决策直接冲突的那一部分才保留差异，并须写出依据和适用场景。已实现、改动面大或尚无同版录像都不能成为豁免理由。采用 079 明确字段和已证行为，在缺失处优先用 062 与 OpenMS 共同支持的解释。单方推断注明来源和验证办法，证据不足的子项保持待证，不能据此发明一个相反的原版规则。

| 处理 | 编号 | 影响 |
|---|---|---|
| 已确认并接入 | 34 | WT 与 BB 统一手动解除方式，WT 同类重施与切图规则分开处理 |
| 已接入有字段或跨来源支持的部分 | 01–07、15–16、18 | 扎昆附加轨、WT 散落、自转、往返帧及取框。自由怪按地形巡游、追击偏移、目标失效后恢复巡游。18 的强制回出生点另列待证 |
| 已接入候选解释，仍区分实测和推断 | 27–28、32、43、48 | 扎昆两臂跳避、震屏、WT 虚弱禁跳、BB 召唤出生轨、WT 条件名牌。48 的两种对白另证 |
| 部分行为已有实现，仍有条件或参数待证 | 09–12、17、21、23、39–40、42、44、47 | 缺省时长、姿势切换、起跳、索敌、重复受击、半径、限时移除、引爆、后继、召唤归属及分层。逐项给出区分条件 |
| 已有对应路径，按来源对照验证 | 08、13–14、20、22、24–26、30–31、35、37、46、49 | 按下表核对已支持部分和仍缺的证据。没有追加功能需求的行也不视为 079 全面实证 |
| 逐场核对产品约束 | 19、29、33、36、38、41、45 | 限于已采纳规则覆盖的部分。未覆盖的参数、动作及其他场景仍按还原目标处理 |

**直接冲突怎样判定**　[WT M8.4][WT计次]明确了击退门槛与有效施放计次，约束 21、36 的相应部分。[M8.5][WT脱战]与 [M8.6][WT状态]记录了阶段采用，替换时列明影响，不能将整章视作永久例外。[BB 已确认规则][BB规]限定闹钟和鱼王，各场按适用的 Q 项与后续修订判断。例如 Q6 的小雷固定和大雷地追只约束 19，不约束其他怪物起跳。34 源自本轮明确要求。本次统一实施以上 15 项，编号沿用 P1–P17 的同一份裁定表。

### 证据怎样读

- **079** 为已按[清单][源]核对的本地目标版本。表中的 `ID/动作` 相对 `Mob.wz/{ID}.img`，攻击属性在 `attackN/info`，技能等级在 `Skill.wz/MobSkill.img/{技能}/level/{等级}`。字段、画面和原始延迟能直接核对，实际调度、目标选择和服务器行为须另证。
- **062** 固定 [GMS v62 e7e4ca7][G]，匿名函数只支持表中写出的分支与运算。**OpenMS** 固定 [07994de][O]，区分 GMS083 恢复记录与本地策略。下文“未见”限于所列路径。Bear、Cosmic 为另行标注的模拟器旁证，不能代表对应客户端。
- **当前** 指本工作区。原[候选版本][包]保留为实施前基线，新核验见[落实记录](../acceptance/evidence/mob-fidelity/implementation.md)。**处理** 标明可还原部分、欠缺的证据和直接冲突的产品规则。无同版运行证据时保留“079 行为未证”结论。原始时间按 ms 记，产品以 20 ms 步进，保留原始截止时刻，首个满足条件的模拟步执行，不逐帧累计取整。
- 沿用 [ADR-008][ADR]。伤害、命中与攻防公式，定时刷新，经验、任务与击杀奖励，联机协议，掉落拾取，怪物 HP、MP 六类均由产品自定，不重新表决。安装升级和设备性能是交付验证，不计为行为分歧。

## 01–07　附加表现与帧序

[079 扎昆测量][扎测]与[当前提取分支][扎取]逐项比较，剔除已独立存储的预警、透明占位和纯时间节点。再向下查 WT 的嵌套帧及弹体属性，发现两处已有[明确简化记录][草原]。01–06 只改表现。07 另查动作根节点，会影响部分时刻的接触与选敌，单独裁定。

| 编号与裁定点 | 079 依据 | 062 依据 | OpenMS 依据 | 当前实现 | 处理与理由 |
|---|---|---|---|---|---|
| 01 本体直放附加轨 | `8800000–2/attack1/effect0` 三帧为 910、400、200，首帧近透明（1×1，Alpha 17）。主效果偏移为 800、0、0 | [先登记再遍历数字后缀][G轨]，支持独立调度 | [附加轨与判定区分离][O框]，无此三段起点 | 三段已按主轨起点分别启用附加轨，见[编译与实测](../acceptance/evidence/mob-fidelity/bb-restoration.md) | **直放**。相对主轨起点播放，近透明段也计时。第三帧起点为 2110、1310、1310，与各自 attackAfter 吻合，只作时序旁证 |
| 02 本体随机列 | 三段 `attack2/effect0` 均有 5 组，延时 1100、间距 100，视觉框 (−800,−350)…(800,250) | [沿 X 取样、分支撑高度抽轨][G列]，父延迟独立 | [视觉框非攻击框][O框]，无选列实现可移用 | 三段均已按视觉矩形取列，原命中框上缘仍为 −600 | **增加**。1100 起，从视觉框左端每 100 px 取一列，横移 0–32 px，每个有效支撑点独立五选一。不得按较大的攻击框铺满 |
| 03 第 3 臂落火 | `8800005/attack1/effect` 属 `effectType=2`，3 组各 3 帧，延时 1000，命中 1830 | [类型 2 分派][G派]、[双时点][G窗]和[按数量循环][G批]支持分批生成 | [执行范围][O限]未给该散落算法 | [祭台][扎取]现独立调度三组落火 | **增加**。采用下方分批方案。落火不生成伤害、地面判定或额外音效 |
| 04 第 4 臂雷列 | `8800006/attack2/effect0` 有 6 组，延时 700、间距 150。主 `effect` 为 1×1 近透明帧 1710 | [类型 1][G列]支持按可用子轨数抽取，不能假定总是 5 组 | [附加轨示例][O框]未给此臂分布 | 主占位保留计时，[许可][许可]覆盖全部六组雷列 | **增加**。700 起，视觉框 (−200,−350)…(800,250)，步长 150，横移 0–49 px，六选一。主占位保留时长，不新增可见图层 |
| 05 WT 司令散落 | `4240000/attack1/effect` 3 组各 4 帧，外层参数同 03。命中 600，身体 1200 | [生成窗口][G窗]及[分批循环][G批]支持把子组作为变体 | [离线普攻][O攻]无此多组粒子时序 | [原始导入][草取]后，按原组边界还原为三组变体，见[时序与测试](../acceptance/evidence/mob-fidelity/wt-tracks.md) | **改为分批**。与 03 共用结构，保留本体矩形、帧和方向。已开始的视觉事件可跨身体结束，仍只在 600 判一次 |
| 06 WT 飞弹自转 | 20 条带 `ball` 的普攻中仅 `4230119/attack1` 有 `rotatePeriod=200`。单帧 31×30，原点 (15,15) | [2 型轨迹][G弹]可见，未绑定旋转字段 | [1/2 型未完整覆盖][O限]，无旋向证据 | [原始弹体][草原]在 500 出手，新增独立的自转时钟 | **增加**。从弹体出生计，每 200 ms 一周，绕源原点，沿用 [MSC 右正左负][旋转]。周期单位及旋向属产品选择，弹道、碰撞框、寿命不旋转 |
| 07 WT 往返帧序 | `zigzag=1` 出现在 5 个 move、8 个 stand，均有明确帧时长。另有 BB `8510100/stand` | [逐帧时长路径][G帧]存在，未定位该键的方向切换读者 | [加载画面工具][O往]遇此键拒绝普通循环，仅能支持分流，不能确定端点顺序 | WT 往返帧序与[姿势时钟][帧钟]共用索引，BB [单眼怪][鱼编]仍为 0,1,2,3,2,1 | **改为往返**。正向到末帧再反向到第 1 帧，不重复首尾。贴图、头顶、主体和附加框同步取源帧，不能仅改渲染 |

**07 的精确范围**　move 为 `0100100、0100101、0130101、5100000、5100001`，stand 为 `0120100、4130102、4130104、4230105、4230122、5130101、5130102、5150000`。WT 默认 6 种、7 图、127 个原生放置，含 M11 共 13 种、65 图、1,064 个原生放置。逐帧比较 `lt/rb`，仅 `0120100` 的主框不变。举例，`5100000/move` 三帧各 120，原周期 360，现按 0,1,2,1 共 480。新地图以 mobDisplay=1 更新兼容摘要，保持旧包原序，拒绝跨版本套用旧相位。

**02、04 的空间规则**　按[现有 BB 取点][列]在起手固定脚点和朝向，基准列不含右边界，横移采用 `0…floor(间距/3)−1`。按视觉矩形内的支撑高度去重，同 X 不同高度分别取点，无支撑跳过。纵向不额外抖动，保留原子轨时长。抽轨允许重复。

**03、05 的时间和空间规则**　两者都有 `delay=1000、start=150、duration=500、interval=90、count=25、x=105、y=130、fall=400`。本轮将 start 和 duration 都相对父延时起点，按 1150、1240、1330、1420 发出四批，20 ms 时钟首次处理分别为 1160、1240、1340、1420。每批 25 个视觉实例，在各自原始矩形内独立取点、三选一，沿本体朝向镜像。03 用 (−400,−250)…(700,40)，05 用 (−250,−160)…(250,0)。每批以原定时刻计算已过时间，播完已发出的子轨。四批假设下，03 最后一批于 1720 结束，05 于 1820 结束。05 的身体结束早于特效，不能把身体退出等同于打断。相对时间和数量为**候选解释**，不能将 100 个视觉实例视为原版已证数量。[062 位移候选][G批]可见水平换向与时长扰动，`x/y/fall` 的字段映射尚未证实。以抽样点为起点，按朝向水平移动 105 px、向下 130 px，按 400 ms 匀速插值，不另加时长扰动。每个子轨按源帧播完即消失，03 的 300 ms 画面不强行拉长。以上是本轮确认的近似。

**01–06 统一限制**　不修改攻击与命中事件，只消费视觉随机数，暂停不走时，回滚恢复相同抽样。死亡、转段撤销该来源未播批次，切图和场景销毁清空。保留原始缺项，近透明占位只计时。按来源与施法序号区分重叠，合并绘制，单独核算峰值，避免给每个粒子各分配常驻画布。

## 08–19　姿势、活动范围、起跳与索敌

| 编号与裁定点 | 079 依据 | 062 依据 | OpenMS 依据 | 当前实现 | 处理与理由 |
|---|---|---|---|---|---|
| 08 画面与行为归属 | `4130103` 有 `skill1` 无槽。`6300001、6300002` 引用白雪人画面，不带其技能。[同画面主动与被动并存][动作] | [模板槽表][G槽]能定位动作索引，未证链接继承 | [解链保留本体][O链]，不证明主动槽继承 | [WT 准入][准入]分离画面和本体，14 种带 boss 标记仍按能力判断 | **按本体核对**。画面链接只复用资源。技能、主动索敌、Boss 行为查本体与关卡。`noFlip` 约束画面，攻击朝向单验 |
| 09 缺时长 | WT 扩展 90 帧缺、22 帧字符串时长。BB 106 帧缺。座钟 skill2 共 15 帧均缺 | [动作读取][G帧]和[效果路径][缺帧]存在 120 ms 回退候选 | [怪物静态首帧][O延]，180 ms 特例属 NPC | WT 分动作处理，单帧跳姿由离地维持，普通攻击有局部 100 回退。BB 座钟 skill2 为 70，attack2–4 主轨两端 90。新查 WT 2130103/move 和 4240000/stand 因缺时长冻结在首帧 | **补证缺省值**。数字字符串按原值。用缺时长的座钟 skill2 比较 70 与 120 ms 两种解释，退出分别为 1060 与 1800。现用 70、90 属试值，定位同类读取路径后按动作修正 |
| 10 出场和追击姿势 | [6 种 regen 无身体框，月妙 chase 六帧有独立框][动作] | [动作播放][G播]可见帧时序，未证切换条件 | [出场、受击和攻击分开退出][O姿]，淡入属其策略 | WT 建场时播一次 regen，结束前不接触、选敌或出招。月妙仅追击移动时切 chase | **核对切换点**。对有 regen 的模板逐帧比出场、首次可碰和首次出招，月妙比较移追、停步、受击时的 chase 退出点。淡入与无框分查 |
| 11 地面、固定与巡逻跳 | 60 种地面模板有单帧 jump，50 种缺 delay。`6130101、6300005` 同时带 boss | [062 无目标分支][G巡]在合格决策时有五取一 | [分类][O类]区分 move+jump，[离线巡逻][O巡]仅走连续地面 | [WT][起跳]沿路线折返。入图 1 秒后错峰，每 2 秒五取一，须落回原路线。固定、召唤、受控、带 Boss 禁用标记者不巡逻跳 | **还原合格决策时的五取一**。现有概率有 062 旁证。入图等待、2 秒频率、原路限制和 Boss 排除另查实际触发，不用当前常量证明原版 |
| 12 追击跳、跨台 | 079 地形与通用重力可计算轨迹，未证怪物个体系数 | [高差、支撑与横向边界][G追]另有模 3 分支，含义未闭合 | [地面追击][O追]夹在活动区，未提供通用跨台算法 | [WT 预演][跳码]同路高差大于 16 且约不超过 77 px，水平约 69 px 内。断边另判，同层同平台且落地更近才换路。每次追击最多一次，召唤物不跨路 | **核对跨台条件**。按支撑、高差、横向可达性和合法落点复验，查明模 3 分支的前提。约 77／69 px、一次上限和召唤物限制均待证 |
| 13 空中受击与死亡 | 棕熊缺 delay，野狼为 120，不能据此推算离地长度 | [请求位与运动计算分离][起跳]，未证受击后是否截断 | [受击分支][O击]与运动分离，未覆盖这两种起跳 | [WT][模拟]反应可接管姿势，轨迹继续，死亡到退场时清空空中状态 | **核验轨迹**。不中途吸附地面，不因死姿重置落脚面。连续运行和读档须得到相同脚点、后继数 |
| 14 飞行与水中活动区 | [653 个自由放置][总]都有 rx0/1，陆空 496、水中 157。`flySpeed=0` 也有 fly | [3 型][G飞]用二维目标和分组选点，未见直接按 rx 截断 | [飞行选点][O游]明确与地面 rx 分开 | [WT][范围]使用整图业务边界和空气／水中两套运动参数。BB 另用关卡界限，闹钟末段缺飞速修正按 0 | **区分边界与选点**。两版参照支持自由飞行与地面 rx 分开，按 15 改巡游采样。缺飞速修正与静止分开，水中地面怪仍沿路线 |
| 15 自由巡游选点 | 079 有平台和分组，未给巡游概率。`221040300:16` 与 `230030100:13` 可作陆空、水中对照 | [无目标分支][G游]先取组、再取段与距离，有高度随机量 | [按组、地形段、沿段距离和高度选点][O游]，非整图均匀 | [WT][游码]按组、地形段、距离和高度选择目标点，保存分组与余次 | **改用地形选点**。选组、选地形段、沿段取点、叠加高度偏移。范围约束与选点分离，复验陆空 496、水中 157 个放置和后继。保存组、剩余次数和随机状态 |
| 16 自由追击目标 | 079 有飞速、先攻标记，无上述偏移常量 | [有目标分支][G飞]有 X −120…119、Y −40…39，计数 60–119 | [追击目标点][O飞]有相同偏移与计数，属于已锁定后的运动 | [WT][索码]按目标相对偏移、到达或偏离重选。[BB][飞码]已有相对选点 | **改为围绕目标重选**。按上述偏移取点，到达或目标偏离时重选。60–119 计选点次数，耗尽转 18。独立保存当前目标点和计数，不能当作索敌距离或毫秒 |
| 17 主动索敌与遮挡 | [本体 firstAttack][索敌]共 6 个原生和后继 `7130020`，没有距离或视线数据 | [先查几何再比较加权距离][G索]，阈值 `0x28` | [离线仇恨][O仇]以受击和目标有效性为主，无相同阈值依据 | WT 仅允许本体标记者主动，普攻几何可达或下式成立。有效玩家、可行动、非保护期等前置条件另判 | **已有较强旁证**。沿用几何或加权式。用无普攻的 `7130020` 对照 409/410、122/123 px、混合边界与遮挡。视线和选敌优先级待证 |
| 18 受阻、脱战与回巢 | 079 的放置点和 rx 无法确定回巢规则 | [设置与清目标][G租]、[条件倒计时][G释]和[追击次数用尽后改选巡游点][G巡回]可分辨，未见要求回出生点的分支 | [飞行锁定与续期][O租]、[重选及释放][O释]与[受击仇恨逐次衰减][O仇]分开 | 新图替换 [M8.5][WT脱战] 的 12 秒和通用 600 px 规则。地面与固定怪保留持续不可达出口，自由怪可耗尽选点次数，详见[三源复核](../acceptance/evidence/mob-fidelity/flight-return.md) | **目标释放与恢复**。独立计算期限、位置与受阻。清目标后按移动类别恢复。强制走回或传送到出生点的触发及路线未证，详见下文 |
| 19 黑水雷是否启跳 | `8500004/jump/0` 有框无时长。相同起点只用下层第 28 步落 FH23，纳入上层第 20 步先落 FH14 | [有支撑才走地面跳跃分支][G巡]，没有大雷采用证据 | [控制器分类][O类]不证明闹钟关卡策略 | [#96][雷]已验证共享跳姿和轨迹。正式 BB 小雷上层固定、大雷下层地追 | **产品决策**。[闹钟 Q6-3、Q6-4][BB规]指定小雷上层固定、大雷下层地追。正式场景沿用该打法。跳姿和轨迹能力单验，空中引爆、清场与回滚仍属隔离条件 |

17 的距离条件为 `floor(abs(dx)/10) + floor(abs(dy)/3) ≤ 40`，dx、dy 是脚点像素差。几何例外仅允许取得目标，不能保证出手或受击。15、16 处理目标点选择，17 处理取得资格，18 处理失去目标后的行为。

**18 的四个独立结果**

- **追击何时结束。** [062 设目标][G租]给出 180000–239999 的初值，[条件减时][G释]低于零才清目标。[OpenMS 飞行][O租]按毫秒解释。[三源复核](../acceptance/evidence/mob-fidelity/flight-return.md)追到主动索敌和受击均能进入同一设目标函数，0–3 型共用期限调度。因此 WT 新图统一按首次严格超过期限的 20 ms 步释放，新正伤害可续期。暂停不走时。固定怪另查半开矩形，地面与固定怪保留 2 秒持续不可达出口，2 秒是 WT 采用值。
- **怎样恢复巡逻。** 062 与 OpenMS 的自由追击分别在[重选耗尽][G巡回]和[同次回到巡游][O释]处相符。已按两个半开矩形判断，到达 [−11,11) 或目标偏离 [−150,150) 后重选、计数耗尽清目标、重新按 15 选点。重锁要求离开再进入、新正伤害或地面及固定怪实际攻击重新可达。地面怪按[无目标方向分支][G地]恢复合法巡逻。固定怪物独立检查。
- **是否必须回出生点。** [WT 既有研究][WT巢证]和本次 079 放置与 15 种自由模板复查均未给出强制归位参数。062 已定位的释放入口未传回出生点，OpenMS 同次改选巡游点。尚无依据将清目标改成必定走回出生点或传送。对同一路线远端、跨平台受阻、飞行怪离开出生区三类情况，观察清目标后第一方向、最终停点、是否瞬移、能否重新索敌和何时恢复攻击。须区分随机巡游经过出生点与反复固定归位。强制回巢仍在还原范围，触发和路线待证。
- **恢复什么。** 清除未结算的出手与追击点。自由怪重新取点，地面怪沿合法路线移动，固定怪留在原位。控制与反应保持自身时钟，重新取得有效目标后可再攻击。HP、MP 回复沿 [ADR-008][ADR]，WT 已生效的施放计次沿 [M8.4][WT计次]。这两个约束均不能推出回巢路径。

## 20–28　接触、攻击、击退、跳避与震屏

| 编号与裁定点 | 079 依据 | 062 依据 | OpenMS 依据 | 当前实现 | 处理与理由 |
|---|---|---|---|---|---|
| 20 受击框与接触资格 | `9500200–4` 无有效接触，`9300101` 缺 bodyAttack。雷的攻击帧 850 后无框但 900 出手 | [延时事件][G攻]与几何检查分路，未给缺框回退 | [按当前帧取框][O姿]并记录前后位置，[框与画布不同][O框] | WT [接触][接触]和选敌分别判断。`9300101` 可选不可接触，前五者均不可。BB 雷的出手资格独立 | **按帧核对**。镜像和附框跟随当前姿势，缺框不借图片轮廓，无自身受击框不自动吞掉已排程出手 |
| 21 击退与再次受击 | `pushed` 和 hit1 是内容事实，扩展包 88 个原生模板的 pushed 大于 100 | [动作区间与输入反应分支][G击]，未证门槛和重复策略 | [低于 pushed 或反应计时中不重启][O击] | WT [默认大于 100 加例外][击退]，有效非致死反应可重置 hit1 计时。BB 有固定部件与控制豁免 | **分开裁定**。击退沿用 [WT 已确认门槛][WT计次]。重复命中是否重启 hit1 另比同帧和连续命中，OpenMS 的防重入可作候选，不能由门槛反推 |
| 22 动作占用与中断 | `attackAfter` 可早于或晚于身体结束。扎昆二、三阶段 attack3 分别晚 160、960 | [受击候选][G击]不能证明所有反应均打断 | [攻击中可保留原动作][O击]，强制位移另处理 | [WT 反应][反应]普通击退不抢占出招，眩晕撤待发，死亡撤待发与在途弹。BB 分开保留延时命中 | **核对发生顺序**。出手前及同拍按各产品优先级取消，已提交结果不追溯。身体结束不截掉 BB 在排命中，未证同拍顺序单列 |
| 23 0 型矩形与 1 型半径 | 扎昆双臂第二招 `sp` 对称，r 为 +1000、−1000。WT 有独立圆形定义 | [1 型含距离计算][G半]，有方向候选，不证明 079 通用整圆 | [支持范围][O型]限有效 0 型矩形 | [WT][普攻]按朝向镜像和出手当步几何复核。BB [双臂][BB]默认按符号向外分段，另有 absolute 对照 | **核对方向与半径**。0 型按源框镜像。1 型以双臂正负 r 做左右对照，比较外侧、内侧、圆周和身后命中。负号的分段语义待证 |
| 24 弹道出生、追踪与命中特效 | WT 19 条、BB 1 条 2 型。`8220001` 独有 hit/attachfacing，另有 30 条命中轨带 attach | [2 型][G弹]有轨迹和延时记录，未证跟踪 | [没有相应完整弹道][O限] | WT 出手时定方向，出生相交立即消费，在途查相对运动。[命中特效][反馈]分别跟位置、朝向。BB 甲板单独处理 | **复核现有弹道**。不把命中图用作碰撞。追踪需有独立来源依据，06 只改贴图旋转 |
| 25 多列、空隙与预警 | WT 两招九抽三／五，BB 6 条 3 型，预警时长和命中点可不同 | [定时与选招][G攻]可分离，未证 079 抽列分布 | [地形生成攻击未完整覆盖][O限] | [WT][多列]无放回抽列再丢无支撑点，冻结落点。BB 鱼王按实际危险区提示，祭台另有地形约束 | **核对列与空隙**。列间空隙可躲，重叠同次至多一个候选，身体、预警和命中时钟独立。鱼王按 [Q14][BB规]，02、04 只作装饰列 |
| 26 WT 跳避 | 9 个原生与 2 个后继的 `jumpAttack=1` 均为 0 型。此标记与施放者 jump 可独立出现 | [矩形到期检查][G避]有额外的目标支撑候选 | [离线普攻][O攻]没有相同接地门 | [WT][跳避]只对列名攻击，在出手步相交后，陆地明确离地可避。梯绳、游泳和信息矛盾保留几何判断 | **已有接地判定**。验证离地、落地同拍和支撑变化。躲过后不补发，身体接触另算。攻击者位移需要独立依据 |
| 27 BB 双臂跳避 | `8800009、8800010` 的 attack1 同带跳攻与震动，1660／800 出手，矩形底边均为 0 | [额外检查][G避]支持假设，字段名与怪物例外未落实 | [矩形复核][O攻]不支持直接推导免伤 | [双臂用例][臂测]按出手当步的支撑状态判断，已与 WT 共用采样检查 | **跳避**。限第 7、8 臂 attack1。1660／800 出手时仍相交且脚下无支撑，免去本次攻击候选，落地当拍按有支撑处理。与 WT 对照，字段映射属推断 |
| 28 震屏 | 全档标记中 5 条同时有跳攻与震动、149 条仅跳攻、13 条仅震动 | [震动候选调用][G避]先于接地门，[双轴偏移][G震]衰减归零 | [攻击入口][O攻]未给双臂震幅或触发条件 | BB 两臂释放时独立震屏，WT 11 条跳避不附加震动 | **只偏移镜头**。[062 调用与计时](../acceptance/evidence/mob-fidelity/jump-attack.md)支持双轴衰减及 1500 ms 上限候选。6 px、每 20 ms 乘 0.96 为试值，命中、跳避和出界均触发 |

## 29–38　技能、状态、解除与免疫

| 编号与裁定点 | 079 依据 | 062 依据 | OpenMS 依据 | 当前实现 | 处理与理由 |
|---|---|---|---|---|---|
| 29 首招、轮转与独立冷却 | 座钟、右鱼、扎昆三段共 5 条 doFirst。白雪人两槽共用身体 | [候选取余][G选]、[某状态先试技能][G排]，不能确认全局优先级 | [起手按索引轮转][O攻]，[主动技能调度未闭合][O技] | WT 可行普攻与技能轮转，按源槽冷却。BB [Q11][BB规]首招一次优先，左鱼正常选，祭台阶段另选 | **按场拆分**。[Q11][BB规]只定闹钟与鱼王首招。WT 按 [M8.6][WT状态]轮转，另查选招概率与顺序，祭台独立核对。共用姿势不合并槽 |
| 30 起手、释放、图标与冷却的起算 | 原九槽 `effectAfter=0`，`8140600` 两免疫缺值，扎昆开盾为 176 | [模板索引与独立显示截止][技源]，两处时间乘 1000，未证施加和显示同时 | [疾病时长独立][O病]，无同版起手门 | WT 原九槽从起手计冷却，首个 20 ms 步释放，缺值两免疫采用 1100。BB 开盾 180 生效 | **核对时钟**。零、缺值、显式正延时分别处理。身体、出手、图标寿命和冷却分验，缺值 1100 和首个模拟步仍是采用值 |
| 31 普攻附加、概率与持续 | 紫刺豚 `desease=125`，扎昆 `disease=120/123`，三尾狐技能 124/4 有 `prop=30` | [等级读取][G级]未闭合疾病概率单位 | [正伤后施加][O附]，疾病函数比较归一化概率 | WT 和 BB 分源读取，普攻附加以实际受击为门，主动槽独立判定。三尾狐 30% 持续 15 秒 | **复验触发**。MISS、保护期、重复候选不额外触发。中毒、黑暗、诅咒的数值效果依 ADR 处理，解除见 34 |
| 32 虚弱是否禁跳 | `Skill.wz/MCSkill.img/2` 的“虚弱(组队)”指向 122/7，仅证家族命名。122/1 与 /3 各有 6 帧 affected，持续 30 秒。`02050002/spec/weakness=1` 支持解除类别 | [122 有独立提示分支][G弱]，未证跳跃输入门 | [122 可治][O病]，未找到对应运动限制。玩家对怪的 weaken 属另一机制 | WT 122/1 覆盖 15 图 32 个放置，沿[状态时钟][状态]及[玩家输入](../../projects/world-travel/systems/adventure-map/avatar/actor-tick.mjs)禁跳。BB 122/3 为 70%，两者满 1 秒均可手动解除 | **禁跳与禁下跳**。按 WT 自身 50%、30 秒，阻止新起跳和下跳，不截断在途轨迹，解除或到期后恢复。沿用 34。禁跳是参照 BB 的候选解释，尚缺同版输入证据 |
| 33 同类刷新与并发上限 | time、interval、prop 可读，未给全局槽上限或重施优先级 | [读取时长][G级]不决定旧槽替换 | [同 ID 拒绝且有数量门][O病]，该实现限制两种 | WT 同类生效期间不覆盖、不额外抽概率。BB [续期保留最早可解除点][净化] | **按重施规则分别验证**。WT 暂按 [M8.6][WT重施]忽略在效同类，BB 续期。两者都不推迟首次解除机会。同类覆盖及并发上限仍查 079，手动解除无需强改刷新规则 |
| 34 手动解除与切图 | 异常图像和可解药品支持分类，不能证明按键、清除顺序或读档寿命 | [画面分支][G弱]无快捷解除或本地存档合同 | [解除、到期与死亡清理分路][O病]。CURABLE 不含 123，不能当作 BB 解控清单 | [WT][WT解除] 已与 [BB][净化] 同样按每个异常的时钟解控。[场景状态][状态证]按既有传送与换图规则处理 | **用户已确认，WT 已接入**。满 1 秒新按 West（默认 C），一次清除全部到时异常，优先于拾取。提前按住无效。切图沿既有分项寿命，失败回滚。详见下文 |
| 35 驱散 127 与驱逐 129 | WT 两鲨鱼有 127/3，三个 `info/ban` 对应 129/4、5、9。BB 有独立驱散清单 | [等级资源路径][G级]不能证明要移除哪些效果或传送目的地 | [可治疾病集合][O病]不含 127，不能推导驱散增益清单 | [WT][驱散]移除指定增益，129 走地图事务。BB 按 [Q3、Q15][BB规]复核变身与已起手技能 | **核对作用对象**。按各自来源处理。驱散增益、驱逐和主动解控分别结算，驱逐失败回滚。已撤增益不会因解控恢复 |
| 36 免疫的拦截范围 | 140/3、141/3 记录 10 秒，140/4 为 8 秒。BB 各有专用等级 | [等级时长和图标][G级]不证明伤害门 | [按来源读取免疫状态][O免]，未证 140/141 的完整施放 | WT 互斥计时和显示，不阻断有效施放计数。BB [按物理和魔法来源拦截][免疫]并复核状态附着 | **按实际冲突划界**。WT [M8.6][WT状态]明确免疫不拦计次，[M8.4][WT计次]限定判死依据。先核对物理／魔法来源、图标和到期，拦截计次需同步变更产品规则。BB 按各场拦截规则 |
| 37 增益范围、重叠与图标 | 100–103 自身类与 110–113 区域类分别有不同画面和范围。124/4 缺 pos | [角色提示][G弱]与[怪物画面][G标]分路，未证重叠布局 | [怪物状态][O增]和[角色疾病][O病]各自维护 | WT 按受术者分组，静态同图去重，异图间隔 2 px，独立计时。脚点诅咒和头顶异常按各自动作锚点。BB 两只 6130104 同拍施放 110/1 时，初动轨因标签相同互相覆盖 | **核对受益者与图标**。只合并重复图像，分别验证来源、状态和到期。BB 范围治疗和增益按关卡受益者范围，图标间距为显示采用值 |
| 38 雾区 131 与周期伤害 | 含 M11 有三条 131 绑定。原档有 time、x 和 tile，不能只据此推出 DOT | [0x83 与区域绘制][雾]可追到布点，未证周期扣血 | [区域和怪物技能覆盖有限][O限]，不能从玩家毒雾类推 | WT 按范围寿命和进入条件处理，重叠共用入伤保护。BB 第 3 臂按 131/1 的范围和时间显示，进入时有附着效果 | **分开核对**。WT 按 [M8.6][WT状态]处理进入伤害、共享保护，BB 按槽显示。重入与同拍重叠单验。区域生命期和附着表现仍须还原，数值扣血按 ADR |

**34 的验收范围**　按[WT 正式操作][WT键]，封印 120、黑暗 121、虚弱 122、眩晕 123、诅咒 124、中毒 125、减速 126 各自计时，含普攻附加中毒。默认包覆盖其中六类，122/1 见 M11。眩晕能解是 BB 操作决定。未到时的异常、同一步新施加的异常、角色自身技能硬直、雾区与一次性反馈不随按键清除。127 驱散和 129 驱逐不会被撤销。

[模拟测试][WT解测]检查第 1000 ms、恰到期、混合新旧异常、提前按住、解除优先、同批多步、提交失败后重试及移动恢复。[同拍中毒测试][WT毒测]核对先解除旧异常、后施加新异常。[提示组件测试][WT提示测]覆盖三种窗口尺寸。以上定向测试已通过。正式包、设备与逐怪自然触发未验。32 已验证解除当步可跳、到期可跳、离地轨迹不变。

## 39–46　退场、分裂、召唤与地图事务

| 编号与裁定点 | 079 依据 | 062 依据 | OpenMS 依据 | 当前实现 | 处理与理由 |
|---|---|---|---|---|---|
| 39 限时移除 | WT 11 种 19 个放置。4090000 为 360，9300101、9410051 为 1200，其余八种 1800。BB [左鱼][鱼源]为字符串 129600。`mobTime` 另存 | 未定位 062 客户端计时读者。[Bear 模拟器][熊时]交给调度器，不能确定 079 单位 | [离线分支][O死]处理同怪重生。[Cosmic 参考][宇时]另有秒转毫秒 | WT [显式关闭][建图]。BB 左鱼按关卡退场，不由该值倒计时 | **限时移除待证**。单独追查单位、起算、暂停、离图与退场事件，测试临界前后及是否分裂。定时刷新豁免不覆盖本项，秒制只作模拟器候选 |
| 40 帕兹自爆 | `6300004` 与单眼怪同为 `action=1、hp=5000`。帕兹 attack1 和 die1 的 9 帧画面、原点与时长相同，均 1260。普攻 480 出手 | [退场字节分流][爆证]有大于 1 的独立路径，未证明字节即原字段 | [死亡路径][O死]无相同消费者。[Cosmic][宇爆]按阈值进入死亡，不能证明第二个范围攻击 | [祭台][祭编]有帕兹普攻和死亡动画，没有引爆能力 | **阈值引爆待证**。比较接近、非致死受击、到达阈值、直接击杀和清场。区分触发已有攻击、进入死亡动作与新增伤害区。相同画面不能证明多一次攻击 |
| 41 水雷与单眼怪的例外 | 两类水雷 action=3，单眼怪 action=1，均有攻击与退场素材 | [退场对照][爆证]不能给出靠近、残血与实际倒计时 | [离线死亡][O死]未提供对应关卡 | BB 已为三者单独开引爆，按[现行配置与编译][时钟]水雷 600、[单眼怪][鱼编] 500。待爆固定位置，释放时可避 | **产品决策**。按[闹钟、鱼王 Q4 和 Q12][BB规]区分触发、直接致死和清场。同一只至多一次，已释放不重复，待爆不跨关卡残留 |
| 42 死亡后继首帧、位置和目标 | [四个父模板][后继]共 10 个有序槽、5 种子体。die1 总长 2470、1005、600、1010 | [负编号关联][G亲]可能引用原实例，未证调度时点。Bear 按死亡动作总长调度 | [原体动作结束后隐藏][O死]，不是分裂证明。Cosmic 另有父标识旁证 | WT 按 `5100001、6130201、7130102、8140555` 顺序于 2480、1020、600、1020 首次生成，[按父实例和槽定位][后码]。BB 帕兹分裂步因槽位遍历顺序多走 20 ms，需独立修正 | **已按末帧后首步生成**。四组时点有源时长和模拟器旁证。重复槽不去重，分别查可见、可选、能攻击、落点与仇恨继承。079 首帧尚待实测 |
| 43 召唤物出生特效 | 200/27 指向 6，200/77 指向 1。`Summon.img` 下 6 有 delay=800 和 8×100，1 有 4 帧缺时长，5 有 delay=660 和 12×90。BB 17 槽引用 1 或 5 | [非负编号参与格式化][生效]，字符串键 `0x63b` 到真实资源路径未证 | [字段读取][O技数]不证明映射。项目记录 Cosmic 的[读取与传递差异][生效] | WT 采用 6 与 1。BB 17 槽的实际出生事件独立于施法主轨，见[编译与实测](../acceptance/evidence/mob-fidelity/bb-restoration.md)。WT 的 6 号遗漏父级 800 ms，不能把 8×100 ms 的播放时长算作已处理父延时 | **仅实际出生时播放**。5 先等 660 再播 12×90。1 沿用 WT 的 4×100。编号映射、1 的缺省时长和 079 触发时点仍待证 |
| 44 WT 召唤与父体死亡 | 200/27 每批一个 `4230116`、上限 3。200/77 两个 `5100000`、上限 30 | [Bear 参考][生效]有独立出生消息，不能确定客户端配额或退场 | [怪物生成与退场][O死]不足以裁定父子，另有 [Cosmic 按容量截取][宇召] | WT [按余量可部分生成][召码]，父体退场清理技能子体，[死亡后继另算][父退] | **核对部分召唤与子体存续**。源批量、上限和实例去重已有实现。对照只余一席、父体死亡和离图，另查父亡是否清除已生成的技能子体，死亡后继单列 |
| 45 BB 的召唤归属、转段与判胜 | [扎昆][扎攻]八臂、三本体及两次重复子槽。座钟、左右鱼分别有技能召唤表 | [开场对象与分段记录][扎源]不足以决定各场通关和清场顺序 | [祭台脚本][O坛]有占位和八臂，未覆盖四场清理 | 甲板各自退场。祭台保留跨阶段召唤，胜利清场。座钟退场清雷。双鱼共池，一侧死亡撤待召、保留已生成者，全灭清场 | **按关卡规则**。闹钟、鱼王按 [Q5、Q8、Q13、Q17][BB规]和后续修订核对。甲板、祭台单独验，[祭台分裂另走槽位][批次]，阶段交接与判胜各提交一次 |
| 46 暂停、回滚与身份 | 地图位置、模板、画面链接可读，无本地存档合同 | [实例进入和关联][G亲]不是本地回滚规范 | [离屏仍模拟][O姿]，地图退役有[独立生命周期][O退] | WT 有场景、实例代次、来源和施法序号。BB 切换失败恢复原局、重进新局 | **核验本地一致性**。暂停不推进，切换失败不重复播事件，成功后旧来源失效。07、15、16、18 同步快照身份，联机协议按 ADR |

## 47–49　层级、文字和音效

| 编号与裁定点 | 079 依据 | 062 依据 | OpenMS 依据 | 当前实现 | 处理与理由 |
|---|---|---|---|---|---|
| 47 图层和固定部件 | 079 同族常量有 29985–29989、29991，G42 仍未完成归属证明 | [对应深度计算][G层]含按对象分支的同族键 | [普通地面、无支撑和 3 型分支][O层]有别 | WT [按既定锚点][深度]。BB [祭台][祭编]每对臂依次排 29985–29988，本体 29989。062 与 OpenMS 的专用飞行层相对值同为 270100，WT 仍沿用出生锚点 | **分支核对**。分别采样有支撑、无支撑、飞行及固定部件与前景、玩家交叠时的遮挡，按同版归属修正。新增轨道按源挂点排序，OpenMS 飞行专层仅作候选 |
| 48 名牌及条件对白 | String.wz 有 233 个名称。`8220001/info/speak` 有任务、宠物和 HP 条件，另有 `die1/speak/prob=100` 与一条台词 | 未找到能绑定这两种对白条件的 062 客户端分支 | [受击入口置 5000 ms][O名时]、[按剩余时间和隐藏标记显示名牌][O名]，不能推出对白条件 | WT 取 207 种本体名，按标记排除 4 种。受击含 MISS 短显 5000 ms，致死撤下。BB 保留关卡信息显示 | **条件名牌**。时长采用 OpenMS 解释。死亡与条件对白仍待证。079 中带动作对白的 37 个模板均有 info/speak，单凭 prob=100 无法判定死亡能否绕过任务和宠物条件 |
| 49 声音缺失与事件归属 | [原档声音复核][音证]及[缺失记录][音单]。WT 扩展 620 个请求中 556 个有键，其余 43 缺库、13 缺动作、6 断链、2 格式不支持 | 未找到能证明这些 079 缺项有通用回退音的 062 调用 | [按本体和事件取声][O声]，资源缺失单独报告 | [WT 选择器][音码]保留已审静音与大小写修正。BB 按关卡表选用 155 个键。已核两条不支持格式的内容为完整 PCM，另有一条断链仅差大小写 | **按实际事件核对**。缺声不借音，新增附加轨不重复主轨声音。按出生、受击、出手、命中、死亡各自的实际事件核验，缺节点不等于有意静音 |

## 统一实施与验收

1. 已按上表一次确认 15 项，落地结果见[落实记录](../acceptance/evidence/mob-fidelity/implementation.md)。未证的子行为保留在原编号下。产品采用和同版证实分别记录。
2. 01–04、43 的扎昆附加轨与召唤出生轨见[编译与实测](../acceptance/evidence/mob-fidelity/bb-restoration.md)。03、05 共用分批调度，05、06 见[时序与测试](../acceptance/evidence/mob-fidelity/wt-tracks.md)。07、48 按本体、帧序和可见条件投影。15、16、18 的巡游、目标和释放见[三源复核](../acceptance/evidence/mob-fidelity/flight-return.md)。27、28 分开判断支撑与镜头，32 复用 34 的解控时钟。
3. 验收目标如下，实际已验范围以记录为准。01–06 保持相同种子下选招、普通命中序列和伤害次数，检查起点、尾帧、重叠、退出、跨图和音效。07 按全部 13 种源帧序，比较左右朝向、反向半程、接触、选敌、读档和绑定本体。对照没有 zigzag 的模板及 BB 单眼怪，避免二次展开。15、16、18 比较陆空和水中、首次追击与失效后重选。27、28、32、34 检查命中和位移独立性。43 比较施法与实际生成数量，48 验证隐藏标记、到期和退场。
4. 功能通过、设备与包验证、079 同版证实分别记录。没有新证据或实际回归不重开已裁定项。按[总计划](mob-fidelity-plan.md)执行交付核验，全量测试、完整回归和 E2E 仍需用户另行明确同意。

[表]: ../acceptance/evidence/mob-fidelity/template-census.csv
[源]: ../../source-assets/cms079/manifest.json
[G]: https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be
[O]: https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8
[包]: ../acceptance/evidence/mob-fidelity/slots-v3.md
[ADR]: ../decisions/ADR-008-mob-fidelity-scope.md
[扎测]: ../../projects/boss-battle/research/bosses/zakum/MEASUREMENTS.md#L43-L58
[扎取]: ../../projects/boss-battle/scripts/extract_altar.py#L68-L105
[草原]: ../../projects/world-travel/design/roadmap/M10-PRAIRIE-IMPLEMENTATION.md#L9-L10
[G列]: ../../projects/boss-battle/research/bosses/PRE-INTEGRATION-VERIFICATION.md#L68-L99
[许可]: ../../projects/boss-battle/scripts/content.mjs#L62-L65
[草取]: ../../projects/world-travel/scripts/wz_fsdb/import_prairie.py#L39-L46
[旋转]: ../../src/presentation/components/ms-skill-visual/src/ms-skill-visual.mjs#L591-L598
[帧钟]: ../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs#L455-L465
[鱼编]: ../../projects/boss-battle/scripts/pianus.mjs#L76-L98
[列]: ../../projects/boss-battle/systems/boss-map/boss/combat.mjs#L260-L308
[动作]: ../acceptance/evidence/mob-fidelity/motion.md
[准入]: ../../projects/world-travel/scripts/test-hub/mob-additions.mjs
[缺帧]: ../../projects/boss-battle/research/bosses/PRE-INTEGRATION-VERIFICATION.md#L46-L58
[起跳]: ../acceptance/evidence/mob-fidelity/takeoff.md
[跳码]: ../../projects/world-travel/systems/adventure-map/combat/mob/mob-jump.mjs#L102-L145
[模拟]: ../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs#L121-L210
[总]: mob-fidelity-plan.md
[范围]: ../../projects/world-travel/design/architecture/M8.2-MAP-STATE-CACHE.md#L124
[游码]: ../../projects/world-travel/systems/adventure-map/combat/mob/mob-flight.mjs#L104-L134
[索码]: ../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs#L508-L568
[飞码]: ../../projects/boss-battle/systems/boss-map/boss/motion.mjs#L18-L47
[索敌]: ../acceptance/evidence/mob-fidelity/aggro.md
[雷]: ../acceptance/evidence/mob-fidelity/mine.md
[接触]: ../../projects/world-travel/systems/adventure-map/combat/contact/map-contact-candidates.mjs#L31-L54
[击退]: ../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L250-L278
[反应]: ../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs#L134-L181
[普攻]: ../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs#L145-L210
[BB]: ../../projects/boss-battle/README.md#L150-L163
[反馈]: ../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-feedback.mjs#L80-L139
[多列]: ../../projects/world-travel/design/roadmap/M10-DEEP-COMBAT-IMPLEMENTATION.md#L9-L17
[跳避]: ../acceptance/evidence/mob-fidelity/jump-attack.md
[臂测]: ../../projects/boss-battle/test/altar-ground-attack.test.mjs
[BB规]: ../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md
[技源]: ../acceptance/evidence/mob-fidelity/skill-sources.md#L25-L45
[状态]: ../../projects/world-travel/systems/adventure-map/combat/map-combat-phases.mjs#L24-L76
[净化]: ../../src/simulation/actor/ailments.mjs#L11-L33
[状态证]: ../acceptance/evidence/mob-fidelity/status.md
[驱散]: ../../projects/world-travel/systems/adventure-map/avatar/actor-tick.mjs#L108-L122
[免疫]: ../../projects/boss-battle/research/bosses/zakum/IMMUNITY.md
[雾]: ../../projects/world-travel/design/architecture/M8.6-REFERENCE-SKILL-IMPLEMENTATION.md#L27
[鱼源]: ../../projects/boss-battle/research/bosses/pianus/SOURCES.md#L19
[熊时]: https://github.com/maplestory-emulator/GMSv62_bear_v2/blob/3a830e55e19e9eccbddd7d89fd4b21956dae0ea0/src/net/sf/odinms/server/maps/MapleMap.java#L884-L904
[宇时]: https://github.com/P0nk/Cosmic/blob/fec53bc7714dc0f1ae3f50b2986cdf2727e0912a/src/main/java/server/maps/MapleMap.java#L1852-L1872
[建图]: ../../projects/world-travel/systems/adventure-map/content-build/map-simulation-plan-build.mjs#L75-L76
[爆证]: ../../projects/boss-battle/research/bosses/PRE-INTEGRATION-VERIFICATION.md#L129-L140
[宇爆]: https://github.com/P0nk/Cosmic/blob/fec53bc7714dc0f1ae3f50b2986cdf2727e0912a/src/main/java/server/maps/MapleMap.java#L1290-L1303
[祭编]: ../../projects/boss-battle/scripts/altar.mjs#L14-L30
[时钟]: ../../projects/boss-battle/scripts/clock.mjs#L86-L98
[后继]: ../acceptance/evidence/mob-fidelity/succession.md
[后码]: ../../projects/world-travel/systems/adventure-map/combat/mob/mob-successors.mjs#L56-L118
[生效]: ../../projects/world-travel/design/architecture/M8.6-SOURCE-CONTENT-IMPLEMENTATION.md#L85-L122
[宇召]: https://github.com/P0nk/Cosmic/blob/fec53bc7714dc0f1ae3f50b2986cdf2727e0912a/src/main/java/server/life/MobSkill.java#L307-L367
[召码]: ../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs#L312-L334
[父退]: ../../projects/world-travel/systems/adventure-map/combat/map-attack-runtime.mjs#L87-L89
[扎攻]: ../../projects/boss-battle/research/bosses/zakum/COMBAT.md#L9-L24
[扎源]: ../../projects/boss-battle/research/bosses/zakum/SOURCES.md
[批次]: ../../projects/boss-battle/systems/boss-map/boss/spells.mjs#L129-L135
[深度]: ../../src/content/map/world-order.mjs#L49-L50
[音证]: ../acceptance/evidence/mob-fidelity/presentation.md
[音单]: https://github.com/lithdoo-labs/lrss-msc/issues/104#issuecomment-8273912342
[音码]: ../../projects/world-travel/scripts/test-hub/extract-audio.py#L12-L103
[G轨]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c775e.c#L58-L189
[G派]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ca3b4.c#L475-L616
[G窗]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00427eb9.c#L191-L276
[G批]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0043093c.c#L32-L267
[G弹]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L188-L257
[G帧]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0040a66d.c#L163-L176
[G槽]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005dc898.c#L19-L146
[G播]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c5f49.c#L73-L103
[G巡]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f835e.c#L25-L126
[G追]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f835e.c#L129-L166
[G飞]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8875.c#L65-L127
[G游]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8875.c#L130-L199
[G索]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ce8c6.c#L22-L111
[G攻]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L43-L84
[G击]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cc564.c#L45-L82
[G半]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L90-L187
[G避]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c775e.c#L875-L933
[G震]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00428eb4.c#L28-L103
[G选]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L400-L414
[G排]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c8974.c#L295-L322
[G级]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_006512c0.c#L58-L389
[G弱]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00790087.c#L47-L112
[G标]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cef6f.c#L43-L116
[G亲]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c3ed4.c#L279-L294
[G层]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c6499.c#L21-L247
[O框]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L75
[O限]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L120
[O攻]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L913-L960
[O往]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/loading-art.js#L11-L13
[O链]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/life-data.js#L64-L89
[O延]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/life-data.js#L92-L217
[O姿]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L348-L408
[O类]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-movement-metadata.js#L1-L26
[O巡]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L578-L622
[O追]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L531-L547
[O击]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L750-L792
[O游]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L223-L246
[O飞]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L211-L223
[O仇]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L474-L530
[O型]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/life-data.js#L376-L413
[O技]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/server/remaining-work.md#L83-L87
[O病]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-diseases.js#L4-L72
[O附]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L1075-L1078
[O免]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L78-L88
[O增]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-skill-status.js
[O死]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L638-L727
[O技数]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/skill-combat-data.js#L5-L25
[O坛]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/infra/gameplay-definitions/reactor/2111001.js#L22-L34
[O退]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/server/src/field-retirement.js#L3-L31
[O层]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-renderer.js#L251-L261
[O名]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-renderer.js#L263-L277
[O声]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/audio/audiovisual-system.js#L472-L539
[WT计次]: ../../projects/world-travel/design/architecture/M8.4-REQUIREMENTS-AND-BASELINE.md#L36-L45
[WT脱战]: ../../projects/world-travel/design/architecture/M8.5-CONTENT-AND-PRODUCT-DECISIONS.md#L65-L79
[WT巢证]: ../../projects/world-travel/design/references/M8.5-MOB-COMBAT-RESEARCH.md#L71-L74
[WT状态]: ../../projects/world-travel/design/architecture/M8.6-CONTENT-AND-PRODUCT-DECISIONS.md#L5-L13
[WT重施]: ../../projects/world-travel/design/architecture/M8.6-CONTENT-AND-PRODUCT-DECISIONS.md#L75-L91
[WT键]: ../../projects/world-travel/README.md#L25-L27
[WT解除]: ../../projects/world-travel/systems/adventure-map/combat/player-cleanse.mjs
[WT解测]: ../../projects/world-travel/systems/adventure-map/test/map-combat-runtime.test.mjs#L1193-L1315
[WT毒测]: ../../projects/world-travel/systems/adventure-map/test/ordinary-poison.test.mjs#L69-L85
[WT提示测]: ../../tests/integration/settings-forms.browser.test.mjs#L13-L57
[G租]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f73d8.c#L12-L23
[G释]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f7f02.c#L46-L52
[G巡回]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f8875.c#L104-L137
[G地]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_007f81c8.c#L17-L29
[O租]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L155-L186
[O释]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-flight.js#L247-L281
[O名时]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L683-L701
