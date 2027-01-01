# P17　WT 与 M11 的 r4 本地 V3 候选

本页保留八槽接入前的 r4 输入与当时结果。最新绑定、图片和版本标识见 [r5 技能候选](slots-v3.md)。

**两个本地候选的定点检查均通过。** 包内地图模块与当轮源码重新编译的字节一致。表中地图数取自包内元数据。场景模拟只覆盖下文列出的样本。

## 组装输入

复用本地 `projects/world-travel/.work/source-build/out` 的 M8.7 基包及 Helios 切片、`projects/world-travel/.work/m11/victoria` 的候选素材。独立工作目录为 `projects/world-travel/.work/mob-candidate-r3`。从[本轮提取](motion.md#复现)补入四组后继和 111/1 资源。使用当前源码的角色、表单、世界地图与显示组件。原音频目录分别复用[旧包](README.md#实施基线与蝴蝶精复查)和第六批 M11 输入，按[当前选择器](../../../../projects/world-travel/scripts/test-hub/audio-content.mjs)从 079 追加五种后继音效。

使用 [buildTestHubPayload](../../../../projects/world-travel/scripts/test-hub/build.mjs) 和 [buildAdventureIslandPwaStaging](../../../../projects/world-travel/scripts/pwa/build-staging.mjs)，M10 取 4，M11 分别取 0 和 6。[空中死亡复验](succession.md#空中致死与落地)发现追击标记清理差异。修复后复用上一轮的内容条目，重新编译地图模块，并经同一组装入口生成 r4。两包的地图模块摘要为 `sha256:d8b5babf579487886799c8cfb01d358141d2223f52f9838e94cebbe66dd3e7a3`。未重跑全量来源管线或正式发布流程。正常来源构建中由 [Helios 导出入口](../../../../projects/world-travel/scripts/wz_fsdb/build_helios_slice.py)生成两项新增资料。直接复用手工保存的旧切片时须补齐这些输入。

| 本地目录（相对 `projects/world-travel/dist/mob-candidate-r4`） | 内容条目 | 安装包标识 |
|---|---:|---|
| wt | 13,591 | `loomrealm-pwa-v3-a6d337b98ea10f47d987667586b932c352ac66fa6fe0edc6c84fa7ce7898a324` |
| m11 | 14,774 | `loomrealm-pwa-v3-2e9bc4df1cc73ce77d7e3cd85f36433d711293baa5c7b264caf65f4b9c31f20c` |

## 地图清单

[元数据统计](inventory.mjs)按 `mapId` 去重，排除入口副本 `bootstrap`。M11 包含 WT 默认范围。同一张图可有多种新增行为，不能将各行相加。直接模板主动索敌一行不含后继字段内的 `7130020`，跳避名单包含两种后继。

| 地图记录 | WT | 含 M11 |
|---|---:|---:|
| 包内地图 | 271 | 505 |
| 带本批任一扩展 | 100 | 241 |
| 跳跃 | 72 图、25 种 | 213 图、60 种 |
| 追击动作 | 3 | 3 |
| 入场动作 | 12 | 12 |
| 直接模板主动索敌 | 8 | 8 |
| 出手时检查目标接地 | 12 图、9 种 | 14 图、11 种 |
| 紫刺豚普攻中毒 | 3 | 3 |
| 新接入蝴蝶精 111/1 | 2 | 2 |
| 死亡后继 | 10 | 10 |

追击、入场、跳跃共用的动作图片按键去重，两份包分别有 54 和 89 个键。静态统计不表示每张图都已跑过行为检查。

## 定点复验

以下为当轮命令，`--adopted` 会校验当时的可执行模块及浏览器脚本。新源码应配合新版候选使用。两个参数均为新版 V3 安装目录，省略 `--adopted` 时[检查脚本](check-fields.mjs)使用旧内容基线。

```powershell
node docs/acceptance/evidence/mob-fidelity/inventory.mjs projects/world-travel/dist/mob-candidate-r4/wt projects/world-travel/dist/mob-candidate-r4/m11
node docs/acceptance/evidence/mob-fidelity/check-fields.mjs projects/world-travel/dist/mob-candidate-r4/wt projects/world-travel/dist/mob-candidate-r4/m11 --adopted
node docs/acceptance/evidence/mob-fidelity/check-airborne-death.mjs projects/world-travel/dist/mob-candidate-r4/wt
node docs/acceptance/evidence/mob-fidelity/check-status.mjs projects/world-travel/dist/mob-candidate-r4/wt projects/world-travel/dist/mob-candidate-r4/m11 --adopted
```

- **WT**　`200030000、200060000、200070000、211010000、220010000、222010000、222010400、230010100、230040100`。检查蝴蝶精双槽、野狼地面攻击标记、棕熊跳跃配置、月妙追击、后继技能、紫刺豚中毒引用和六重分裂槽。
- **M11**　`100000005、101030001、104040002、200030000、222010400`。包含不同区域共用身体画面、跨台地图、106 只怪物的高密度地图和同一后继技能。包内分组图片先按项目规则展开。
- **空中死亡**　另用 WT 两图 `211020000、211040100` 验证致死、落地、击退、后继生成及恢复。12 组均通过。
- **技能槽**　两包分别核对[原 15 图 26 组引用](status.md)。两图从包内直接获得 111/1 与 120/1 双槽，24 组仍未绑定。检查图标、轮转、离图与到期。
- **共同检查**　核对三个浏览器组件 `ms-mob、ms-field、ms-skill-visual`、地图模块、五种后继的 13 段独立音效和样本怪物计划所列的每张预备图片摘要。逐图检查兼容摘要更新、初始投影、100 ms 巡逻快照恢复及投影一致性。月妙在 540 ms 仍移动 32.4 px，追击帧序列见[行为对照](motion.md)。

这里运行本地 Node 的地图逻辑，数据来自安装包。未执行浏览器加载与缓存升级、实际播放、真机绘制、全量回归或 E2E。
