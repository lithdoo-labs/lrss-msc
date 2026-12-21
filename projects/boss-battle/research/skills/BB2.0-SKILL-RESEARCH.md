# BB2.0 黑骑士技能原版证据

2026-12-14 在 BB1 的 `5ea122e89` 上审计。按[版本对齐规范](../../../world-travel/design/references/IMPLEMENTATION-ALIGNMENT-REFERENCE.md)区分 079 资源、079 客户端行为及外部实现。按键由产品指定。S 仍由原有跳跃处理，四个按钮的[对应关系](../../../shared/avatar-presets/dragon-knight/skills.json)没有指定角色等级、初始生命、技能等级或可用次数。

| 输入 | ID | 名称 | 源动作 | 技能 Canvas 数，含图标 |
|---|---|---|---|---:|
| LB | 1311003 | 无双枪 | swingP1、swingP2 | 16 |
| RB | 1311001 | 枪连击 | 1 至 15 级 burster1，16 至 30 级 burster2 | 21 |
| N | 1311006 | 龙咆哮 | alert3 | 24 |
| E | 1321003 | 突进 | rush | 16 |

## 复核方法

先完成仓库的 World Travel 源构建以获得固定解析器。在仓库根执行 `node projects/boss-battle/scripts/skill-input.mjs`。命令在隔离目录逐文件验证解析器，检查四份 WZ 的 SHA-256，重新解码并比较 [evidence.json](../../../shared/avatar-presets/dragon-knight/evidence.json)。只有明确更新来源并审阅差异时才传 `--write-evidence`。不执行客户端，不提交音视频或 WZ。

- `skills[id].source` 相对 Skill.wz。`data` 保留节点层级和字段类型。图像位于 `images[id/相对路径]`，记录尺寸和未压缩 RGBA 摘要。`text` 来自 String.wz 的 `Skill.img/{id}`。`useSound` 来自 Sound.wz 的 `Skill.img/{id}/Use`，突进的相对引用解析到 `1121006/Use`。这四项均未提供独立 Hit 声音。
- `bodyFrames` 是 Character.wz 的 `00002000.img` 帧时序和引用，`weapon` 摘取 `Weapon/01432010.img/info`。四个技能共 120 条等级记录。30 级在研究中只用于边界比较。
- 079 安装样本 SHA-256 为 `5d280cf1c5663e925104736e73e5715a5a529d25420babf410cc411b37940f4d`。本机缺少历史 `task-036/game-image-unpacked.bin` 及原服务器目录，详见[研究输入清单](../../../world-travel/research/README.md)。对安装样本只读检索四个 ID 的小端四字节、十进制 ASCII 与 UTF-16LE，以及六个动作名的 ASCII 与 UTF-16LE，均无直接命中。此结果不排除间接引用。[历史函数片段](../../../world-travel/research/result/atlas/module-src/mod1-top3.txt#L170)包含 0x140119 和 0x14011A 的区间比较，但在分支完成前截断。目前不能复现依赖解包镜像的历史追踪。
- [079 claims](../../../world-travel/research/source-of-truth/claims.csv) 的 C-035、C-039 只覆盖攻击变体及随机输入。它们未给出这四个技能的具体选择或施放条件。[G47、G48](../../../world-travel/research/source-of-truth/gaps.csv) 涉及目标接收、命中与怪物状态，不足以证明玩家技能规则。
- 以下研究页中的 062 地址均相对 [GMS062 e7e4ca7](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain)。OpenMS 源路径相对 [07994de](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8/client/src)。两份只读检出均已核对完整提交。

## BB2.0 阶段的验收条件

后续等级、消耗及正式施放采用情况见 [BB2.3 运行记录](BB2.3-REFERENCE-RUNTIME.md)。

[输入与施放](SKILL-INPUT-AND-ADMISSION.md)、[动作与时钟](SKILL-ACTION-TIMING.md)、[命中与消耗](SKILL-HIT-AND-COST.md)、[突进](SKILL-RUSH-MOVEMENT.md)覆盖 R01 至 R12。未决项需要对应的 079 调用链、原版记录或补充台账。每个技能按其依赖独立验收。预览可以指定源动作和源帧，正式场景维持 BB1，不设置临时连发、满级、无限资源或无条件突进。
