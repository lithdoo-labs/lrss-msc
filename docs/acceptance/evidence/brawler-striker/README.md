# 拳手和奇袭者取证复核

[先看分析、操作表与验收条件](../../../architecture/brawler-striker-research.md)。本目录只保存文本、摘要和试验脚本。临时编译不写入产品构建目录。

## 每份资料能说明什么

| 文件 | 来源与边界 |
|---|---|
| [baseline.json](baseline.json) | 本地两份安装包的 SHA-256、职业列表、改动前拳手按键与等级、WT 已导出身体动作、BB 6 招的时序。两个包均保留 14 职业 |
| [bindings.csv](bindings.csv) | 下一版 5 行 × 4 键的设计输入。`bodyMs` 为原始姿势时间总和，`uppercutExtraMs` 只标出已定的升龙附加等待，其他空格不代表 0。`off` 为解除 |
| [skills.csv](skills.csv) · [levels.csv](levels.csv) | 8 本技能书，49 个有等级的技能。中文名和原文同库内历史提取结果交叉验证。19 个重点和对照 ID 逐级记录，保留字段原类型。`baselineRank` 取自基线，`proposedRank` 供试装 |
| [actions.csv](actions.csv) · [gear.csv](gear.csv) | 278 条普通及两种变身帧记录。普通身体保留原始正负延时、姿势和绘制偏移。变身帧记录原始接触框及图像摘要。装备检查针对普通身体的姿势依赖，缺精确姿势不等于整件装备无法显示 |
| [tracks.csv](tracks.csv) · [sounds.csv](sounds.csv) · [cms079.json](cms079.json) | 75 条画面轨道、36 项音效索引、19 个图标、7 个档案及解析器身份。轨道签名包含解码后像素摘要、尺寸、原点、延时和轨道属性。声音比对编码字节，引用指向实际源项。缺时长记为 `null`，整条时长留空 |
| [gms062.csv](gms062.csv) | 32 段旧客户端代码定位，记录首尾地址、行号、用途及指令注释摘要。仅供跨版本对照。奇袭者的行为不能直接由 GMS062 推出 |
| [experiments.json](experiments.json) | 普通与受击预编译、两宿主升龙准入对照、12 组双宿主选敌、16 组地形、进度条和连发基线、4 组 OpenMS 控制及 10 组释放试验。`dir` 为朝向符号，`moved` 为采样时刻与 X 增量。矩形试验以前方为正。地形试验按给定增量探测阻挡，不模拟原版时间轴 |

## 复算

在仓库根目录执行。记录环境为 Python 3.12.10、Node 24.19.0，使用仓库的 Pillow 与 WZ 解析环境。默认比较签入的结果，只有显式追加 `--write` 才重写各脚本负责的报告。三个入口均支持 `--sources <仓库根目录>` 指定已具备本地资料的工作树。复核改动前行为应使用基线提交的产品源码。

```powershell
python -B -X utf8 docs/acceptance/evidence/brawler-striker/verify.py
python -B -X utf8 docs/acceptance/evidence/brawler-striker/probe.py
python -B -X utf8 docs/acceptance/evidence/brawler-striker/installed.py
```

- [verify.py](verify.py) 核对 `source-assets/cms079/manifest.json` 和 `projects/world-travel/.work/source-build/parser` 中的固定文件，读取原始 WZ。独立复算时使用已保存的基线等级，不要求仍安装旧版本。
- [probe.py](probe.py) 校验本地 `.work/references/maplestory-v62-decomp` 和 `.work/references/openms` 的提交与工作树，使用 [probe.mjs](probe.mjs) 运行实验。引用分别对应 [062](https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be) 与 [OpenMS](https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8)。只在独立进程临时扩大纸娃娃动作清单，结束时清除临时目录。实验用空目标测再次施放，另以固定目标测选敌，未把两个步骤合并成战斗录像。
- [installed.py](installed.py) 为可选的原安装包核验，读取 `baseline.json` 所列路径，逐项检查菜单和实战定义。若已重建产品导致包摘要改变，应保留历史基线，单独分析新包。

## 改动前回归

下列命令分别覆盖共享层和 Boss 战 59 项，角色、接触和按键规则 48 项，世界旅行预设和完整技能夹具 22 项，Chromium 配置页 1 项。共 130 项通过。运行前用现有 source-build 刷新过独立的 `.work/avatar-presets/entries.json` 验证缓存。没有重打安装包。

```powershell
node --test tests/regression/avatar-skills.test.mjs tests/regression/avatar-skill-admission.test.mjs tests/regression/avatar-settings.test.mjs tests/regression/avatar-loadout.test.mjs tests/regression/avatar-configuration.test.mjs projects/boss-battle/test/skill-content.test.mjs projects/boss-battle/test/boss-presets.test.mjs
node --test tests/regression/paladin.test.mjs tests/regression/avatar-equipment.test.mjs projects/world-travel/systems/adventure-map/test/form-skills.test.mjs projects/world-travel/systems/adventure-map/test/skill-timing.test.mjs projects/world-travel/systems/adventure-map/test/skill-presentation.test.mjs projects/world-travel/systems/adventure-map/test/paladin.test.mjs projects/world-travel/systems/adventure-map/test/contact-skill-boundary.test.mjs
Push-Location projects/world-travel
$env:M86_COMPLETE_CANDIDATE = (Resolve-Path '.work/source-build/out/fixtures/complete-skills.json').Path
node scripts/build-avatar-presets.mjs
node --test --test-skip-pattern="in Chromium" test/avatar-presets.test.mjs test/m86-complete-skills.test.mjs
node --test --test-name-pattern="in Chromium" test/avatar-presets.test.mjs
Pop-Location
```

这些测试验证原有 14 职业基线。新职业真实连发、蓄力松键、伤害段数、上下图层和手柄操作仍属产品接入验收。
