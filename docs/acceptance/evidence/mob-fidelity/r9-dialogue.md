# P7、P16　条件对白与缺失音效复核

[接续 r8](implementation-r8.md#对白与音效)。[统一裁定 48、49](../../../architecture/mob-fidelity-decisions.md) 的“缺声不借音”继续生效。本轮确认 **24 个事件各有唯一的同文件候选**，另有 **32 个事件没有这样的候选**。全都缺少当前模板自身的有效声音引用，未改绑定、未导出音频。

## 48　条件组与任务分支

[探针](probe-r9-dialogue.py) 联查 079 Mob、Quest、String 原档。16 个带编号条件的模板中，10 个只有一组，3 个有两组，3 个有三组。六个多组样本如下。

| 模板 | con 的各编号内容 |
|---|---|
| 2220000、8220001 | 任务完成及一种宠物，各占一个编号 |
| 6220000、5220002、8220000 | 任务完成及两种不同宠物，每项单列 |
| 8220006 | 任务 3515、3530 各为 state=2，分列在 0 和 1 |

最后一项提供了支持“任一组”的旁证。3515 和 3530 在 QuestInfo 同名，Check 同样要求 3514 已完成，目标都是 8200009 共 999 只。前者最低 121 级，未列职业表，后者最低 120 级且列 21 个职业。若强制两项同时通过，没有进入后一个职业表的玩家即使走完前一分支也无法触发。没有发现两任务显式互斥，不能仅据此证明布尔组合。

8220001 的 3105 完成后可接 3106、3107，再接 3109，后者明确要求击败该怪一次。另一条件 5000020 在 Pet.img 中是小白雪人。任务线能独立解释击杀场景，未见该链以宠物为前置。保留 [WT 条件输入](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-display.mjs#L62-L81) 的任务完成或指定宠物。不能认定所有死亡对白无条件。5220002 的对白 hp=80000，超过自身 maxHP=9800，说明不能仅凭遍历数值推出通用的穿越触发规则。8220001 继续只消费真实阈值事件，不拿产品命中次数换算。

[079 字符串锚点](../../../../projects/world-travel/research/result/atlas/FUNCTION-STRING-ANCHORS.csv#L384-L393) 分别落在 0x2aa857、0x2ad240、0x2ad47d，能区分模板、prob 和任务字段。另核 062 [模板加载][g1] 邻近的[整数列表判定][g2]。该函数以单个整数匹配模板 +0x258 列表，[调用处][g3] 有 999 ms 比较并接入 005ca219，未见任务状态与宠物的成对读取。不能把这段循环当作对白的 OR 判断或一秒寿命。OpenMS [任务对话界面][oq] 使用 NPC 说话者，未给出这个怪物分支。组合、死亡独立性、触发时刻及样式仍待同版行为证据。

## 49　从 56 个缺音请求反查原档

[探针](probe-r9-audio.py) 直接使用 [WT 缺库及缺动作表](../../../../projects/world-travel/scripts/test-hub/extract-audio.py#L14-L28)。按 Mob.wz 的 offset、size 读取每个完整 .img 段，比较 SHA-256。另对 Sound.wz/Mob.img 同名事件忽略大小写、解 UOL、比较原音频字节摘要。全档有 37 组重复文件。多份音频可比的组次分别为 Damage 13、Die 13、Attack1 与 CharDam1 各 10、Skill1 一次，均未见同一组同一事件出现两种声音。

| 缺库模板 | 完整文件相同且两个事件均有声的唯一模板 | 事件数 |
|---|---|---:|
| 9400614、9400655 | 1210102 | 4 |
| 9400615、9400656 | 1210101 | 4 |
| 9400616、9400657 | 1110100 | 4 |
| 9400617 | 1210100 | 2 |
| 9400618 | 2130100 | 2 |
| 9400619 | 2230101 | 2 |
| 9400620 | 1110101 | 2 |
| 9400621 | 2110200 | 2 |
| 9400622 | 2220100 | 2 |

上述 12 种各有 Damage、Die 两个候选，合计 24 条。候选能证明怪物定义完全相同。声音按模板号独立索引，这些缺库模板也没有反向声音引用可定位回退关系。[OpenMS 命中及死亡声][oa] 依本体查找。062 未找到遇到缺库时按同画面或同文件换号的依据。

余下 32 条由 19 条缺库请求和 13 条缺事件构成。另以编号动作集合、逐帧 origin、delay、尺寸及解码 RGBA 逐项相等为条件筛选，只有以下 3 条得到全套身体动作一致的有声样本。

- 4090000 的 Damage、Die 与 4230103、9300060 同画面，两者的对应声音也一致。4090000 的 info 另有 removeAfter=360，本体文件不同，Skill1 仍找不到匹配项。
- 7130100 的 CharDam1 唯一画面匹配是 9500129。后者的声音 UOL 实指 7130101，不能反推 7130100 也采用它。另一个反例是 9200002 与 1110101 同画面，Damage 声音摘要不同。

其余 29 条没有全套动作匹配。全套比较只覆盖编号身体帧，不据此认定特效、攻击属性和声音必然相同。[黑鲨五项](r8-shark.py)有原始错链路径指向具体声音目录，已在 r8 处理，不包含在这 56 条中。

## 复跑

从仓库根只读原档，两项定向检查通过。未跑全量、完整回归、E2E 或播放验收。

```powershell
python -B -X utf8 docs/acceptance/evidence/mob-fidelity/probe-r9-dialogue.py
python -B -X utf8 docs/acceptance/evidence/mob-fidelity/probe-r9-audio.py
```

[g1]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d92df.c#L1969-L2028
[g2]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005dcae0.c#L12-L25
[g3]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c8974.c#L28-L76
[oq]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/ui/quest-ui.js#L496-L501
[oa]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/audio/audiovisual-system.js#L472-L540
