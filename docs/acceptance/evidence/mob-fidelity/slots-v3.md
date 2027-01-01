# P5、P14、P16、P17　八槽接入后的本地 V3 候选

[主动技能清单](status.md)记录各个槽的行为，[三源考证](skill-sources.md)列出 079、GMS062 和 OpenMS 的依据与未解项。上一轮 [r4](candidates.md) 的 24 组未绑定引用，本轮逐图核对。两份 r5 候选均为 0 组未绑定。原 M8.6 的数值禁用声明保留。

## 来源和版本

[标准来源入口](../../../../projects/world-travel/scripts/wz_fsdb/build_helios_slice.py)在 Helios 西区导出时读取新素材。本次本地组装复用 r4 所用的 M8.7、Helios 切片及 Victoria 基础材料，在 `projects/world-travel/.work/mob-candidate-r5` 中补入独立提取的八槽资料。用当前工作区的角色、地图模块、显示组件、世界地图和职业配置组装。声音目录复用 r4，按新选择器从原档补查四个此前无施法动作的模板。沿用 [buildTestHubPayload](../../../../projects/world-travel/scripts/test-hub/build.mjs) 和 [buildAdventureIslandPwaStaging](../../../../projects/world-travel/scripts/pwa/build-staging.mjs)，M10 为 4，M11 分别为 0 和 6。未发布，也未执行完整的来源重建。

| 本地目录（相对 `projects/world-travel/dist/mob-candidate-r5`） | 内容条目 | 安装包标识 |
|---|---:|---|
| wt | 13,636 | `loomrealm-pwa-v3-213f9ef0b059db73bbce828838eb9e9a15c2f3e3ec5d65c69356455a24f8a481` |
| m11 | 14,779 | `loomrealm-pwa-v3-b77fc9a48e790e337486adb4b528758dd1c847abad4c68f58043971ac42e7e64` |

- WT 271 图，103 图带一项以上的怪物扩展。含 M11 的 505 图中，244 图带扩展。两份包都在同样的 15 图新增 8 个技能槽、24 组引用。地图范围包含重叠，不能把两个数字相加。
- 蝴蝶精与两种鲨鱼复用原身体，另四种模板增加 38 个身体帧键。WT 另需 6 个特效图片键，M11 已有这部分资源。M11 对身体 PNG 分组存储。两份包只新增三尾狐一段独立施法声，详见[音效来源](presentation.md)。
- [旧版对照](check-visual-slots.mjs)在内存移除本轮字段后得到先前配置，原快照不能套入新配置。错误等级、缺失模板、颠倒顺序与错误帧原点被拒绝。旧安装内容仍可沿原绑定加载。

## 局部验证

| 环节 | 覆盖和结论 |
|---|---|
| 逐图绑定 | [15 图](check-status.mjs)检查原来的 9 个禁用主动槽、26 组地图引用均有表现绑定。M11 另查 `100000005` 的蝴蝶精双槽 |
| 身体与释放 | [7 种施法者](check-visual-slots.mjs)逐一选择一张代表图，预置仇恨并隔离普攻。逐帧检查身体与接触框，核对起手声音请求。有施法特效的模板另查 780 ms 淡出和 800 ms 结束。共享动作未覆盖眩晕或驱散。另核对死亡、切图等待、离图快照和图标排序 |
| 计时 | [6 种增益施放者](check-buff-clocks.mjs)在 WT 按 20 ms 步进，最后一个动作结束后脱战以防重施。首槽 20 ms 出现、30,000 ms 仍在、30,020 ms 消失。白雪人第二槽 1,900 ms 起手、1,920 ms 出现、31,920 ms 消失。两次冷却分别于 40,000 和 41,900 ms 结束。所有时间从首次起手算起 |
| 诅咒 | [三尾狐三图](curse.md)对照 124/4 的出手交集、30% 判定、750 步动画、重复来源和切图 |
| 后继边界 | [两图 12 例](check-airborne-death.mjs)中，`6300001` 绑定白雪人的画面，仍无 `skill1` 和技能槽。对照图 `211040100` 的白雪人自身保留 100/1 与 102/1 |
| 预加载 | [15 图、15 套职业配置](check-slot-preload.mjs)，单张地图的技能清单最多 249 张，最大解码量 22,485,916 字节。两图清单合并最多 269 张，最大 23,496,628 字节。当前限额 320 张、32 MiB。只计算常驻技能清单，不含其他地图、动态弹道、整场景与设备开销 |

## 复现

在仓库根目录运行。[八槽导出](../../../../projects/world-travel/scripts/wz_fsdb/import_mob_visual_slots.py)独立核对 079 原始档案，随后检查[槽摘要和身体许可](../../../../projects/world-travel/scripts/test-hub/mob-visual-slots.mjs)。需同时调试其他怪物扩展时，改用[区域样本提取](motion.md#复现)。

```powershell
python -B -X utf8 projects/world-travel/scripts/wz_fsdb/import_mob_visual_slots.py --wz-root source-assets/cms079 --parser-root .work/tools/wz-python --out .work/mob-fidelity-round5
node projects/world-travel/scripts/test-hub/mob-visual-slots.mjs .work/mob-fidelity-round5
node --test src/presentation/components/ms-mob/test/skill-body-permissions.test.mjs projects/world-travel/test/mob-additions.test.mjs
```

以下命令直接读取本地候选。组件与可执行模块检查要求使用生成候选时的源码。

```powershell
node docs/acceptance/evidence/mob-fidelity/inventory.mjs projects/world-travel/dist/mob-candidate-r5/wt projects/world-travel/dist/mob-candidate-r5/m11
node docs/acceptance/evidence/mob-fidelity/check-fields.mjs projects/world-travel/dist/mob-candidate-r5/wt projects/world-travel/dist/mob-candidate-r5/m11 --adopted
node docs/acceptance/evidence/mob-fidelity/check-status.mjs projects/world-travel/dist/mob-candidate-r5/wt projects/world-travel/dist/mob-candidate-r5/m11 --slots
node docs/acceptance/evidence/mob-fidelity/check-buff-clocks.mjs projects/world-travel/dist/mob-candidate-r5/wt
node docs/acceptance/evidence/mob-fidelity/check-airborne-death.mjs projects/world-travel/dist/mob-candidate-r5/wt
foreach ($variant in 'wt','m11') {
  $dir = "projects/world-travel/dist/mob-candidate-r5/$variant"
  node docs/acceptance/evidence/mob-fidelity/check-visual-slots.mjs $dir
  node docs/acceptance/evidence/mob-fidelity/check-curse.mjs $dir
  node docs/acceptance/evidence/mob-fidelity/check-slot-preload.mjs $dir
}
```

这些检查运行 Node 下的实际地图逻辑、资源准备与投影，验证了音效请求和文件字节。未覆盖浏览器实际播放、真机画面、完整回归、E2E 或 079 同版实测。
