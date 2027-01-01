# WT 怪物显示、排序与音效的定点复查

本次取默认 V3 第 222 版的月妙地图 `222010000` 和 M11 第六批中间数据的高密度地图 `104040002`，输入版本见[原档与安装内容说明](README.md)。两组都运行本次工作区的 JavaScript。对照组使用原始地图记录，新增组用[构建时的补充内容](../../../../projects/world-travel/scripts/test-hub/mob-additions.mjs)。后者不更改旧版怪物计划的内容与摘要，准备地图时另算启用新行为的快照身份。

## 显示与排序

- 预置第一只月妙的追击目标，每 60 步在初始位置左右 180 px 切换。每次测量调用仇恨决策、20 ms 模拟和 [WT 会话投影](../../../../projects/world-travel/systems/adventure-map/map/map-session.mjs)。三个独立会话的新增组共 900 步均显示 `chase`。高密度地图每次运行 6 秒，有 15 只怪物起跳，共 16 次。独立运行三次，起跳序列相同。
- 每图检查 39 对采样点。核对怪物投影的动作、帧号、脚点与模拟值，按实际排序检查静态区间、玩家、怪物与在场 NPC 的顺序及绘制层级严格递增，再比较两组节点次序和未参与跳跃的怪物脚点。两图均通过。此处检查[已采用的排序规则](../../../../src/content/map/world-order.mjs)，没有证明 CMS079 的 G42 渲染归属。

## Node 局部耗时

Node v24.19.0 在同一进程中交替先测两组。每图重复 3 次，每次先预热 60 步，再取 240 步，每组共 720 个样本。百分位按升序取向上取整的秩。单位均为毫秒。

| 地图 | 怪物数 | 输入 | P50 | P95 | P99 |
|---|---:|---|---:|---:|---:|
| 222010000 | 16 | 原始动作 | 0.043 | 0.064 | 0.078 |
| 222010000 | 16 | 加入月妙追击 | 0.043 | 0.063 | 0.078 |
| 104040002 | 106 | 原始动作 | 0.245 | 0.317 | 1.399 |
| 104040002 | 106 | 加入巡逻跳跃 | 0.257 | 0.355 | 0.475 |

高密度地图加入巡逻跳跃后，P50 与 P95 略升，P99 波动较大。单次采样不能说明性能改善或退化。[#106](https://github.com/lithdoo-labs/lrss-msc/issues/106) 已关闭，此处只记录新增行为的成本。范围仅含决策、移动和节点更新，未包含战斗伤害、技能特效、音频播放、浏览器绘制、传输或手机端帧时间。

## 音效来源

以 [CMS079 清单](../../../../source-assets/cms079/manifest.json)核验 `Sound.wz`，只读 `Mob.img` 的对应节点。月妙、玩具棕熊、野狼和六个出场模板的音效库中没有独立的 `chase`、`jump`、`regen` 节点。没有添加替代音效。

| 检查对象 | 结果 |
|---|---|
| 月妙地图 | 两种模板共 6 条已发布音效引用，6 个独立内容摘要均匹配 |
| 高密度地图 | 12 条可用引用对应 8 个独立摘要。`9400614、9400615、9400616、9400655、9400656、9400657` 在原档没有独立音效库，按 [#104 白名单](../../../../projects/world-travel/scripts/test-hub/extract-audio.py)保留 12 条静音 |
| 5 种后继 | [选择器](../../../../projects/world-travel/scripts/test-hub/audio-content.mjs)按后继自身 ID 收录受击和死亡声，`6130202、6300001、6300002` 另收录攻击与命中声。小鬼怪后继 `6130202` 启用 [102/1](succession.md) 后增加 `Sound.wz/Mob.img/6130202/Skill1`。079 原档共 17 条引用通过链接与长度检查，按内容去重得 13 段。[两个本地候选包](candidates.md)已逐段核对摘要，实际播放仍待验 |

## 八个新槽的施法声

[声音检查](check-sounds.py)复查原始 `Sound.wz/Mob.img`。原档无独立的 `MobSkill.img` 音效表。WT [声音调度](../../../../projects/world-travel/systems/adventure-map/presentation/audio/combat-audio.mjs)按施法身体和本体模板在动作年龄 0 时请求一次 `Skill1`。两个槽复用一个动作时，不重复打包同一段音频。

| 本体 | 检查结果 |
|---|---|
| 蝴蝶精 3000001、鲨鱼 8150100 | 原有 `Skill1` 引用可用，分别为 5,070 和 4,836 字节 |
| 三尾狐 5100004 | 新增 `Skill1` 7,254 字节，摘要 `3ce83e1886f33e016773d7bab20fa6826fb97124b3c9252177a7e9f19220b82e` |
| 月光精灵 4230106、日光精灵 5120000、白雪人 6300000 | 原音效库仅有攻击、命中、受击与死亡。保留施法静音，若节点恢复则重新核验 |
| 黑鲨鱼 9410051 | `Skill1` 指向 `../9600005/8150100/Skill1`，原档引用悬空。保留既有静音处理 |

[包内复验](slots-v3.md)检查调度请求与资源字节，不含实际扬声器播放。

## 复测

从仓库根目录执行，按实际情况调整默认包和候选中间数据的本地路径。依赖同[原档复查](README.md)。

```powershell
node docs/acceptance/evidence/mob-fidelity/check-presentation.mjs .work/ci222/projects/world-travel/dist/staging/adventure-island projects/world-travel/.work/m11/native-6/m11-payload.json .work/mob-fidelity-round5-fields
python -X utf8 -B docs/acceptance/evidence/mob-fidelity/check-sounds.py
node --test projects/world-travel/test/mob-additions.test.mjs
```
