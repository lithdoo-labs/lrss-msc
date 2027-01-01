# MSC 怪物 P1–P17　18 项实施及证据边界

> 这是 r7 的历史记录。最新结果以 [r8 统一复核](implementation-r8.md)为准，尤其是 24 转身瞄点、38 雾片、43 出生时刻和位置、49 黑鲨音效。

按[49 条复核](residual-audit.md)确定的 5 个缺口、3 个条件行为、10 个对照方案实施。保留原编号。范围为 WT 默认 271 图、含 M11 的 505 图及 BB 四场。含 M11 包已经包含默认内容。基线为 `7850939d4` 加本地工作区改动。对应[总计划](../../../architecture/mob-fidelity-plan.md)与[已确认产品范围](../../../decisions/ADR-008-mob-fidelity-scope.md)。

**本轮 18 项都已接入代码。** 其中 48 需要条件输入，正常会话没有任务、宠物或 HP 事件时保持静默。18 已有脱战和重新索敌，未找到能支持强制回出生点及额外恢复的触发。39、40 按下列推定执行。表中的实现和定向检查均不代表 079 同版实机确认。

## 各项实际行为

| 编号 | 实施结果 | 验证重点与仍待证的内容 |
|---|---|---|
| 09 | WT 青蛇 move、白外星人司令 stand 的空 delay 逐帧补 120 ms | 360、2160 ms 两个周期。检查采样、接触框、选敌、显示、回读。120 取自 062 |
| 11 | WT 地面怪按控制节奏随机停、走、转向和尝试起跳 | 90 ms 控制量与 20 ms 物理步分开。保存方向、剩余次数、余数和独立随机状态 |
| 12 | 有支撑的上方目标在异组时，比较怪物横坐标与目标组左右界，再预演起跳 | 同高、同组、端点、相邻 1 px 和 240 px 高差均对照。允许起跳不保证落到上层 |
| 15 | 自由怪先读旧目标分轴给方向，再决定是否换点 | 10 px 方向带、初步、墙边及换向。新点在后续控制决策生效 |
| 16 | 飞行与水中分轴处理制动、升力、限速和追击选点耗尽 | 含 M11 共 496 空中、157 水中。部分系数取 OpenMS，079 逐步位移待录 |
| 18 | 固定怪有普攻的 6 种双向检查可攻击性，无普攻的 2 种检查半开矩形。按控制次数复查 | 释放后从当前位置继续，防立即重锁，受击可重新锁定。强制回巢和额外恢复待证 |
| 21 | WT 与 BB 连续普通受击保留 hit1 进度，光速拳 5121007 可重启 | 另验死亡、冲量与有效命中计次。079 例外全集待证 |
| 23 | 1 型普攻按方向分段起手，锁定目标，出手前离开原范围仍检查目标有效性 | WT 35 条、BB 5 条。相切不入，近侧取点与容差为跨版采用值 |
| 24 | 2 型在起手锁定发射点和方向，跨背不重瞄，按剩余射程截断末步 | WT 19 条、BB 1 条。甲板保留能让两种攻击都出招的原有起手范围。斜率比较沿用整数商 |
| 37 | BB 同技能多个施法者的初动独立播放，图标按受益者更新 | 祭台 110/1 两个来源各两轨。错拍、首个来源死亡、回滚和独立结束 |
| 38 | WT 与 BB 毒雾共用二维布点，独立随机，不改变伤害判定 | 131 的四个等级。横距 35–54 px。纵距 0.8 有字节推断，收窄 0.5 及镜像仍待证 |
| 39 | WT 地图原生怪按活跃模拟时间超时移除，单列退场原因，暂停和离图不计时 | 默认 16 个、含 M11 19 个。秒制和消失形式属推断。BB 左鱼保留必须击败 |
| 40 | BB 帕兹 6300004 一次完整受击后余量 1–5000 时取消待发动作，播 1260 ms 死亡姿势 | 验接近、MISS、阈值两侧和直接致死。触发顺序待证，未另造伤害区 |
| 42 | BB 分裂仅推进步初已存在的对象，出生当步两个子体都从第 0 帧、年龄 0 开始 | 父体 die1 满 800 ms。正反槽序、5 父 10 子和下一步移动 |
| 43 | WT 6 号召唤出生特效延后 800 ms，子体仍即时生成。1 号即时播放 | 780、800、1580、1600 ms，父子提前退场。父级延时语义和坐标跟随方式待同版对照 |
| 47 | WT 自由怪采用 270100 相对深度，包括自由分裂后继、跟随本体的附着与命中轨 | 默认 455 个、含 M11 653 个原生放置，加 6 个动态后继。地面跳跃和 BB 固定部件不变 |
| 48 | WT 8220001 接入原档三句、两类触发、气泡和退场清理 | 可注入任务或宠物条件及独立阈值事件。条件组合、死亡能否独立触发、气泡时长和样式待证 |
| 49 | 恢复 2 份 PCM 并单独修复一处大小写断链 | 3 条事件各发一次，MISS 不发。浏览器离线解码与样本摘要通过。缺失或无唯一目标的事件仍静音 |

### 运动、战斗和生命周期的取证

- [11、12、15、16、18 控制器](motion-controllers.md)逐项对齐 079 物理和地形、062 控制器调用链、OpenMS 移动。062 的虚表和返回值支持 90 ms 控制量。WT 以模拟时间跨界取样，例如 0、100、180、280、360 ms。原版帧率没有据此认定。062 清目标的分支不带出生点，079 地图回程字段作用于地图，OpenMS 的失效路径也不足以证明强制回出生点。此项继续保留待证。
- [21、23、24、38 受击与瞄准](combat-aim.md)列明原档定义、062 计算顺序、OpenMS 对照和浮点常量推断。给 BB 甲板 2 型再套方向带会让既有场景连续 8 次无法发射魔法弹。保留当前甲板起手条件，只改锁向和飞行。该兼容处理限甲板，仍需对照原版飞行目标高度。
- [37、39、40、42 生命周期](lifecycle-restoration.md)说明 079 时间、阈值、子槽、逐帧比较，062 移除及实例入口和 OpenMS 本地时钟。限时移除与定时刷新分开。左鱼 `removeAfter="129600"` 规范化进内容，按 [Q8](../../../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md#L141-L144) 保留击败并播完死亡动作的胜负条件。

### 09、43、47　显示、时钟和层级

[079 读取脚本](audit-source.py)与[原先逐帧复核](residual-audit.md)保留原始缺值。青蛇三帧全缺。司令前五帧 200、150、200、150、500 ms 完整保留，后八帧缺值。[062 的指令][delay]读取 `0x474` 前压入 `0x78`，结合[缺值处理][convert]采用 120。[WT 实现](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-display.mjs)仅处理两个已核对的序列，拒绝意外长度或已有时长变动。旧包、单帧姿势、已有其他缺省值不变。OpenMS 静态预览不能裁定缺帧运行时长。

079 的 200/27 对应 6，父时长 800 ms，8 帧各 100 ms。[WT 投影](../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs)按子体实际出生年龄播放 `[800,1600)`，沿用 WT 的子体坐标。子体提前退场则收掉效果。**r8 更正**　此前仅修改父体标记绕过了结算。[实际击杀](check-r8-summons.mjs)会清掉该父体的子体及其效果。200/77 的 1 号不延时。对照[062 与 BB 的 17 个槽](bb-restoration.md)区分出生和施法时钟，OpenMS 没有给出 079 对应播放时点。

[062 控制类型 3][sort]的 `−0x3ffbe0ec` 减去深度基准 `−0x40000000` 得到 270100。[OpenMS 飞行层][osort]使用同值。[079 结构材料][g42]尚不足以证明该常量。[世界排序](../../../../src/content/map/world-order.mjs)在新地图中仅改变 free 类型。先验旧锚点，再改可达键，检查静态批次区间。原有支撑锚点继续用于几何。未对普通地面怪套用无支撑缺省值，也未用素材帧的 z 替代地图层序。

### 48　对白数据与可控触发

[原档生成器](wt-display.py)核出 37 种动作对白，35 种有死亡对白，16 种死亡对白所在模板带条件。079 [字符串定位表](../../../../projects/world-travel/research/result/atlas/FUNCTION-STRING-ANCHORS.csv#L384-L392)将 speak 和 chatBalloon 定位在同一函数，另见 prob、questID 和 state。未从中读出布尔关系。062 和 OpenMS 也未定位到同条件的运行时判断。

- 5220002、6220000 各有一个任务和两种不同的宠物条件，8220006 有两个不同任务。对 8220001 暂按同级条件可替代，任务 3105 状态 2 或宠物 5000020 满足其一。触发 die1 后取 prob=100 的一句，随动作消失。独立死亡触发仍待证。
- [地图会话](../../../../projects/world-travel/systems/adventure-map/map/map-session.mjs)的 `mobSpeech` 可传只读上下文或查询函数。函数按地图、场景、实例和模拟时刻提供 `questStates`、`petId` 与可选的 `thresholdHit`。事件需匹配 `instanceId` 与 `sceneEpoch`，且 `before > 100000`、`0 < after <= 100000`。按非负事件序号 `serial` 选两句之一，自 `atMs` 起暂用 5 秒。未使用战斗随机流。没有把受击次数换算成 HP，也没有写入虚构任务状态。
- [气泡](../../../../src/presentation/components/ms-mob/src/ms-mob.mjs)按当前帧上沿定位，和隐藏名称独立。079 ChatBalloon.img/0 的黑字、6 px 角、14 px 中段和箭头用于 CSS 样式参考，尚无逐像素比对。

### 49　音效和播放

[提取器](../../../../projects/world-travel/scripts/test-hub/extract-audio.py)核对两份 PCM 原摘要、长度及 WAVEFORMATEX，无损封装 WAV。仅 `6230300/CharDam1` 的 `../6130200/Chardam1` 采用唯一大小写候选，与 6130200 共用资源。保留原引用及处理后的路径。[打包器](../../../../projects/world-travel/scripts/test-hub/audio-content.mjs)和[混音器](../../../../src/presentation/components/ms-audio/src/ms-audio-mixer.mjs)限定完整音效，音乐和分片格式不变。[OpenMS 的逐模板处理][audio]支持按资源可用性区分，未从 062 或 OpenMS 推出通用弱匹配。

| WT 候选 | 可用事件 / 需用事件 | 缺整库 | 缺单独动作 | 断链 |
|---|---:|---:|---:|---:|
| 默认 | 390 / 413 | 12 | 6 | 5 |
| 含 M11 | 559 / 620 | 43 | 13 | 5 |

均按模板和事件去重。断链来自 9410051 不可解析的多级路径。两个资源的采样参数均为双声道、44100 Hz、16 位。Chromium OfflineAudioContext 解出 24476、47482 个采样帧。去除容器头后与 079 数据逐字节摘要一致。音量、真实设备同时发声及主观听感尚未验收。

## P1–P17 验证与交付

P1 至 P7 的动作、运动、索敌、普攻与受击、技能、生命周期及表现见上表。P8 至 P17 逐项对应下列验证范围。

| 计划 | 本次覆盖 |
|---|---|
| P8 内容准入 | 两份 WT 安装内容分别有 193、369 张原生怪物图，均带 `mobDisplay=2` 与 `mobPursuit=2`。超时表 7、10 图。校验来源、派生摘要、旧版读取及快照隔离 |
| P9 追击姿势 | 地面停步、走动及已有 chase 选择。没有相应动作的模板不增造动作 |
| P10 起跳与空中恢复 | 异组追高、组边界、已有跨台落点和出生首步。13、14 其余差异留在原清单 |
| P11 索敌和脱战 | 7 图索敌、4 图控制及 35 图自由运动，验证重锁、方向、期限、余数和快照拒绝路径 |
| P12 跳攻与中断 | 在本轮改动的 1、2 型攻击中检查起手、锁定、射程及受击重入。其余跳避和技能特例沿用原记录 |
| P13 普攻附加 | 验证命中和死亡声音及 MISS 过滤。本轮未改 31、33、34 的异常规则 |
| P14 状态与免疫 | 祭台同种增益并发、毒雾布局和收尾。免疫与手动解除沿用产品决定 |
| P15 后继与场景 | 限时移除、死亡优先级、分裂槽序、召唤父子退场、回读和回滚 |
| P16 表现与开销 | 层级、姿势、气泡组件、离线解码与安装预算。高密场景设备负载、画面遮挡及真实听感仍需验收 |
| P17 版本交付 | 三份本地隔离候选均通过构建器内容、安装预算和封装检查。未向外发布 |

### 本地候选

| 包 | 本地目录 | 包 ID 后缀的前 16 位 | 内容条目 |
|---|---|---|---:|
| WT 默认 | `projects/world-travel/dist/mob-candidate-r7/wt` | `c601c1746f2e7a3f` | 13638 |
| WT 含 M11 | `projects/world-travel/dist/mob-candidate-r7/m11` | `82c78bb5cd2f4213` | 14783 |
| BB 自由市场及四场 | `projects/boss-battle/.work/mob-candidate-r7/staging/boss-battle` | `2c397710a4a44fc4` | 4425 |

两个 WT 包的地图子系统均已和最终源码重打结果逐字节核对，SHA-256 为 `adf8fe396912b77acf85f63a489ba1be232f9756bc2d010a1c29b82d1e4077ed`。BB 实包的 4413 条基础内容和定向测试输入逐条相同，另装入 12 条呈现资源。封装后的实包保留独立执行模块。场景检查使用工作区代码读取安装数据，未做完整浏览器游玩。

### 可复跑的检查

在仓库根目录执行。运行前需要本地候选包，原档探针还需要固定资料。以下命令仅检查指定内容或行为。控制器、战斗与生命周期的复跑命令分别在上方三个专题中。

```powershell
$d = 'docs/acceptance/evidence/mob-fidelity'
$wt = 'projects/world-travel/dist/mob-candidate-r7'
$bb = 'projects/boss-battle/.work/mob-candidate-r7/installation-bundle.json'
python -B -X utf8 "$d/wt-display.py"
python -B -X utf8 "$d/audit-source.py"
node "$d/check-r7-display.mjs" "$wt/wt"
node "$d/check-r7-display.mjs" "$wt/m11"
node "$d/check-r7-audio.mjs" "$wt/wt"
node "$d/check-r7-audio.mjs" "$wt/m11"
node "$d/audit-coverage.mjs" "$wt/wt" "$wt/m11" $bb
```

[显示检查](check-r7-display.mjs)逐帧核对两种朝向下的采样、接触和选敌，比较修复前后各一步的位置序列，检查快照与层级。两包统计均无多帧循环冻结。[音效检查](check-r7-audio.mjs)按实包声道触发三个事件，验证原 PCM、解码与资源复用。[清单统计](audit-coverage.mjs)保留载入前的模板计数，时长和层序按载入之后的实际值统计。

定向检查还包括显示、深度、场景音效、打包和组件 19 条，运动 10 条，战斗 15 条，BB 生命周期 5 条。未运行全量测试、完整回归或 E2E。此前 [23 项待证、5 项待验收及 3 项产品行为](residual-audit.md)仍按原表分列。原版确认还需同版实机或可复现的等价资料。

[delay]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00102.c#L4947-L4965
[convert]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00412550.c#L15-L32
[audio]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/audio/audiovisual-system.js#L472-L493
[g42]: ../../../../projects/world-travel/design/architecture/M8.2-MOB-RUNTIME-SOURCE-ADOPTION.md#L48-L60
[sort]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c6499.c#L16-L25
[osort]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mob-renderer.js#L251-L261
