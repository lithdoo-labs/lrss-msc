# 圣骑士取证与复算

[设计结论和双产品验收清单](../../../architecture/paladin-research.md)区分了 CMS079 实际资料、GMS062 客户端推断、OpenMS 的行为和产品决定。探针独立运行，产品另有实际战斗和输入测试。V 按无、火、冰、雷、圣循环，附魔不倒计时。**圣骑士沿用两个产品各自的通用伤害规则。** 原版时长、技能倍率、附魔增伤和怪物的元素伤害修正只用于考证。冰抗仍可影响冻结资格。

## 复算

在工作树根执行以下命令。资料目录可换为本地具备相同输入的仓库，解析器和资料只读。默认重算后按 UTF-8 文本逐一比对，统一 LF 行尾，输出文件名、含表头的行数与 SHA-256。显式加 `--write` 才更新本目录中的生成报告。省略 `--stage` 时跳过 `affinities.csv` 和 `stage.json`，其余仍会核对。

```powershell
python -B -X utf8 docs/acceptance/evidence/paladin/verify.py --sources C:/Users/lithd/Documents/GitHub/adventure-island --stage projects/world-travel/dist/staging/adventure-island
```

本次使用 Python 3.12.10、Node.js 24.19.0、Git 和 FFmpeg N-92722-gf22fcd4483。Node 需支持 `node:module.registerHooks`。同一份 WZ 的音频解码版本不同，10 ms 窗口读数可能有差异。比对失败时先检查输入版本和失败的文件，不要直接覆盖基准。

- `--sources/source-assets/cms079` 下的清单必须与工作树版本一致，逐个校验所读 WZ。解析器来自 `--sources/projects/world-travel/.work/source-build/parser`，按[固定清单](../../../../projects/world-travel/scripts/source-build/reviewed-pins.json)核对 23 个文件。技能名和描述在 [task057 字符串表](../../../../projects/world-travel/research/result/task057-string-data.csv)中按 `Skill` 类别和 ID 回查。
- `--sources/.work/references/maplestory-v62-decomp` 必须对应 [e7e4ca75337fbb9581127614f7de8b6bfa83e4be](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be)，`--sources/.work/references/openms` 对应 [07994de02756356e3e025e3aca9e79433898d2c8](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8)。[定位脚本](references.py)要求两处 Git 工作目录干净。没有联网获取或发布资源的步骤。
- 当前项目对照已计入本工作树基于 `05708a34b` 的魂骑士和圣骑士改动。地图部分读取已构建的世界旅行包。后续增加地图或注册新攻击时，地图或项目对照可能变化，应将它们与原版档案分开检查。

## 16 份输出

| 文件 | 复核内容 |
| --- | --- |
| [skills.csv](skills.csv) | 100、120、121、122 共 36 项技能，满级字段、依赖和中文说明。空列表示原节点没有该字段。 |
| [gear.csv](gear.csv) | 狂龙地锤、狂龙闪电剑和金圣十字盾，含需求、攻速、残影和站走姿势。 |
| [cms079.json](cms079.json) | 5 个 WZ 摘要、解析器版本、10 项采用技能及被动、8 项对照、身体别名、图像轨和 14 个声源的测量。 |
| [levels.csv](levels.csv) | 250 行逐级记录。满级数值优先读技能字段，保留等级文本便于查冲突。 |
| [actions.csv](actions.csv) | 35 行身体帧及其重定向，验证锤、盾均有目标动作的相应帧。 |
| [boxes.csv](boxes.csv) | 169 行钝器残影判定框、挂点帧和连环环破专属矩形。左向为原始坐标。 |
| [frames.csv](frames.csv) | 644 个画面记录，含技能图标、施放、命中、残影和 Catch 反馈。图像按解码、缩放后的 RGBA 字节求摘要。 |
| [gms062.csv](gms062.csv) | 50 段共 887 条指令。chunk 的 start、end 为 1 起闭区间行号，first、last、function 为十六进制地址。progressLine 指向同提交的 PROGRESS.csv。每段对原指令注释按 LF 连接后求摘要，保留 RAW-src 和 RAW-draft 级别。 |
| [experiments.json](experiments.json) | OpenMS 受控调用、MSC 搜索几何和双产品的改动前基线。 |
| [affinities.csv](affinities.csv) | 121 种旅行模板与 20 个 Boss 战样本。F、I、L、H 分别为火、冰、雷、圣。0 为缺省，1、2、3 分别按免疫、耐性与弱点解读。 |
| [stage.json](stage.json) | Mob.wz 和地图输入摘要、按元素与抗性统计的模板和位置数。排除 bootstrap，忽略运行期新增怪物。地面与自由移动候选只排除了固定项与 WZ Boss。 |
| [bindings.csv](bindings.csv) | 五档 × 四键，共 20 条产品预期。originalSeconds 只记录操作前原时长，timeoutMs 全空，after600s 表示成功操作后无其他事件时的预期。 |
| [factors.csv](factors.csv) | 仅保留早期调研的 32 组倍率推算。base100、base200 为假设输入值的比较结果，两个产品均不采用，不能据此扩展数字上限或编写伤害验收断言。 |
| [magnet.csv](magnet.csv) | 64 个样本，分离蓄力、人数、距离和下次起手等待时间。数值由 062 代码路径与 079 满级字段推演。 |
| [timing.csv](timing.csv) | 满级单手钝器 39 组候选时序，单位 ms。firstTick 和 lastTick 为按 20 ms 向上取整的显示步。hitEnd 取末名原始延时加命中长度。附魔行的 releaseMs 表示身体帧分界，X 以松开为零点。 |
| [timing.svg](timing.svg) | [制图脚本](chart.py)由时序和蓄力表生成。每组使用独立起点，声源按从零开始播放绘制。 |

## 方法和限制

[入口](verify.py)调用[测量脚本](records.py)逐帧解引用 UOL。无延时的静态图不补猜时长。声音先对原始字节求摘要，再解码为 24 kHz 单声道有符号 16 位 PCM。按不重叠的 10 ms 窗口求能量。firstMs 和 lastMs 为高于或等于最强窗口能量千分之一的首末窗口起点，peakMs 为最强窗口起点。未复制图像或音频资源。

[OpenMS 探针](probe.mjs)在 Node 中调用固定提交的实际类和方法。图形构造器被替换为遇调用就报错的桩，场景、按键、技能等级、随机序列和费用计数由探针注入。下列读数均有明确适用范围。

- `states` 核对武器资格、互斥和原计时，`hold` 比较轻按、长按、攀梯和死亡。费用记录只说明消费回调次数。
- `pulls` 从两种朝向测试 30 与 1,000 ms。索引从 0 起，位置投影到面向方向。成功反馈、实际位移和攻击中断分别记录。发生伤害调用直接失败。
- `boundaries` 对同一组身体框比较 OpenMS 起点 65、MSC 起点 65 与候选起点 50。输出距离为首个相交带的起点，null 为未相交。
- `selection` 比较两种 LB 的范围，以及进阶等级 0、1、10 和命中数量 0、1 的附魔消耗。两种 LB 刻意使用相同普通动作框，以隔离是否扩框的差异。
- `stun` 比较 89、90 和 Boss，before、after 分别在 3,999 和 4,000 ms 取值。`elements` 使用真实属性状态投影和伤害函数中的属性分支，未运行完整物理伤害模拟。
- `baseline` 验证圣骑士四个攻击 ID 都已登记为物理攻击，并验证旅行普通数字边界。[模型脚本](models.py)生成的四键、蓄力和时序表是实施预期。伤害验收以[两个产品的通用规则](../../../architecture/paladin-research.md#双产品的伤害规则)为准。
