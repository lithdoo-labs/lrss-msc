# 魂骑士离线证据

配套[考证与接入方案](../../../architecture/dawn-warrior-research.md)。接入前的研究基线 `05708a34b149bdddcc2481d47c410dba56f43c28`。目录只包含索引、读数、计算样例、技术图和校验程序，不包含游戏图像、音频、可执行文件、外部实现源码或正式游戏配置。

## 运行

在本工作树根目录执行。`--sources` 指向已有本地资料的仓库根，路径下应有 `source-assets/cms079`、`projects/world-travel/.work/source-build/parser` 和 `.work/references/{openms,maplestory-v62-decomp}`。不传时使用本工作树根。两份参考检出均需与 [sources.json](sources.json) 的提交相同且干净。只读取该目录，本树提供解析入口、版本清单、研究归档和两产品模块。

```powershell
$sourceRoot = 'C:/Users/lithd/Documents/GitHub/adventure-island'
python -B -X utf8 docs/acceptance/evidence/dawn-warrior/verify.py --sources $sourceRoot
```

本次使用 Python 3.12.10、Pillow 12.3.0、Node v24.19.0（含 `node:module.registerHooks`）和 PATH 中的 FFmpeg `N-92722-gf22fcd4483`。依赖同仓库的 WZ 解析环境。`-B` 关闭 Python 字节码缓存。无网络访问、图形设备或浏览器依赖。使用同版本解码器便于复核 MP3 填充和峰值窗。

[verify.py](verify.py) 默认在内存中重算，逐文件按 UTF-8 文本比对并打印含表头的行数和 LF 标准化的 SHA-256。全部 12 份匹配且退出码 0 表示通过。只有显式追加 `--write` 才会覆盖本目录中的这 12 份输出。程序先检查固定参考与 079 归档，再调用 [probe.mjs](probe.mjs) 与 [controls.mjs](controls.mjs)。接口探针随首版实现更新。`baseline.pianusMagic` 按技能 ID 记录当前双鱼王分类器的实测返回值，七项均为 `false`，代表物理攻击。研究基线缺少七个来源，原先会抛出 `Missing Pianus damage source`。其他静态负例仍用于验证旧接口的限制。

## 文件导航

| 输出 | 来源、范围和读法 |
| --- | --- |
| [cms079.json](cms079.json) | 四个 WZ 摘要、解析器 23 项核对、八个魂骑士技能、借用的勇士虎咆哮和迅移负例、七个冒险家对照、两把剑与残影组、人物姿势、动作槽及声效。`desc` 与 `level` 来自不同的册。`stateMatches` 比较解码像素，不验证显示逻辑。 |
| [levels.csv](levels.csv) | 230 条逐级记录，含 190 条选定的魂骑士技能、30 条虎咆哮，10 条为迅移负例。空列表示源字段缺失，区别于显式 0。`58` 列保留虎咆哮 4 级的异常原键。 |
| [frames.csv](frames.csv) | 332 个帧或图标记录。`index` 按子路径内序号，`link` 为原 UOL，`alphaBottom` 为非零 alpha 包围盒下界的下一像素减原点 y，`stateMeanRGB` 按 alpha 加权。`rgbaSha256` 对解码后的 RGBA 字节求摘要。 |
| [sources.json](sources.json) | 外部固定提交、323 个 062 反编译分块的指令操作数命中次数、两份同版归档摘要及定位行。魂骑士 9 个 ID 均为零，虎咆哮两处。无立即数不排除间接索引。 |
| [gms062.csv](gms062.csv) | 47 段 928 条指令。`chunk` 对应 `src/lifted/msmain/chunk_*.c`，`first/last/function` 为十六进制地址，`progressLine` 指向同提交 `PROGRESS.csv`。摘要只覆盖指定行原始指令注释，以换行连接。 |
| [experiments.json](experiments.json) | OpenMS 方法结果、球体槽位、虎咆哮控制样例与三处现有接口的行为。详见下节。 |
| [controls.json](controls.json) | `baseline` 为现有接口实测，`productExpectations` 是产品要求和建议用例。两者均未加载正式魂骑士职业。 |
| [actions.csv](actions.csv) | 35 组动作与速度的推算。`raw` 保留符号，`scaled` 为逐帧截断值，`clamped` 标明是否有帧需保底 1 ms。`releaseRatioMs` 是动作分界，斗气开启另取 0。 |
| [factors.csv](factors.csv) | 0 至 10 球的拟议满级对照。`internal` 按开启计，`basicOnly` 只算基础，`panicFrom100` 已含技能 320%。该表依赖 062 跳表顺序和满级替换假设。 |
| [timeline.csv](timeline.csv) | 182 条满级双手剑正伤示例。`direction` 右 +1 左 −1，`ms` 相对受理，`tick20` 为首个到达的 20 ms 帧。`target0/line0` 零起，`x/y` 相对人物，`numberDy` 相对头顶。`?` 表示待核。`cue` 记录请求时刻，未加入声源前导。 |
| [timing.svg](timing.svg) | 由同一事件表绘制，前段横轴 0 至 1200 ms，后段为 1200 至 2600 ms。 |
| [capacity.csv](capacity.csv) | 三次满目标连续施放的 1000 个时间组合，`-stab` 代表普通刺击计时。`reserved` 统计自出手预订且尚未到期的行，`visible` 只统计已经到显示时间的行。两个 At 列分别记录各自最早峰值时间。`consecutive=True` 的 250 组可从某一初态直接打出，假设没有中途按 V 开关或受到驱散，恐慌出手关闭。其余只用于容量压力测试。 |

## 探针边界

- 读取固定 OpenMS 技能实现，进程内替换 Pixi 入口、场景与资源输出、逐行基础伤害和部分上下文。原方法负责状态启动与到期、入选、行数、弹体调度、计数和被动识别。`modifiers` 独立调用倍率方法。`results` 的每行伤害固定为 100 或 MISS，未运行完整伤害生成器。
- `before/atImpact/after` 记录内部计数，开启零球为 1。`rolls` 在斗气实验中记录加球抽样，在独立的 `shout` 中记录眩晕抽样。`shout.cases` 直接调状态方法验证阈值和时长。OpenMS 到期和恐慌清球保留开启只作原实现对照。`changes` 是 [相对出手毫秒, 技能 ID, 字段, 内部值]，`visuals` 是 [起点 x, 起点 y, 终点 x, 终点 y, 飞行毫秒]，`calls` 是 [相对出手毫秒, 目标 x, 行号, 逐行输入]。战场原点 (0,100)，身体框半宽 6，中心 y=72。`die` 在发射后更改出生代。`panicLost` 是出手时空列表。`invincible` 在选敌前即无资格。
- `orbit.steps` 以替代动画读容器参数。`slots` 是 [基础 B 或进阶 A, 球编号, 素材序号, x, y, 缩放, 容器透明度, 剩余淡出毫秒]，编号 0 为中心。状态计时和表现时钟单独推进，未测真实合成画面。
- `experiments.json` 的 `baseline` 直接调用本树 MSC 绑定、连发、条带、WT 抖动与 BB 来源分类、去重预选和出生代重验接口。`bladeStrips` 依次为左右方向，x 为朝向距离，y 为相对轴线的垂直偏移，结果表示命中的首条搜索带。没有启动任一产品的完整运行时。
- `controls.json` 的 `baseline.summon` 把已有召唤开关推进 15000 次 20 ms，再调用 WT 到达和 BB 初始化，验证值复制。未执行整张地图或召唤物 AI。`travelStun` 用合成怪物测试 WT 对 4000 与 10000 ms 的写入和状态校验，`shoutClock` 用 MSC 方法读取动作分界。
- `syntheticRelease` 以两份简化剑技定义调用 BB 的受理和逐步推进，再与 MSC 的节点时钟比较。命中固定 100 或 0，空放从一开始就锁空，失去目标在出手步改变出生代。未运行真实伤害、WT 全套出手或 BB 最终战场提交。`grid` 列出关闭与开启 0 至 10 球共 48 种按键分支，`expectedPanic` 给出 8 球、两种动作乘四种目标结果的预期。
- `battleShout` 采用合成的七个接收者、单点伤害区间和字形元数据，跑 BB 的 `admitSkill → stepSkills → receivers / settle`，不启用双鱼王的分类器。两次朝向分别使用独立场景，固定随机种子 6992 检查控制流前两次抽样 94 与 95。只观察结算写入的眩晕截止时间，未模拟整段怪物 AI。另在副本中验证三槽处理单目标四段报错。
- 音频由 FFmpeg 在内存中解码为 24 kHz 单声道 16 位，每 240 个采样计算能量。`firstMinus30Ms / peakMs / lastMinus30Ms` 是首个过阈值、最大值、最后一个过阈值的完整 10 ms 窗的起点，阈值为峰值能量的千分之一。WZ 标称时长与解码时长可能不同。字段只描述片段本身。
