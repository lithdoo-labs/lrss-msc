# P5、P14　首招、时钟和异常 29–36

本轮从 [r8 的 233 个模板](r8-status.md)扩到 [CMS079](../../../../source-assets/cms079/manifest.json) 的 Mob.wz 数字本体，逐条检查技能槽和攻击元数据。另用固定的 GMS062 反编译、提升代码交叉检查时钟，并直接执行 OpenMS 异常模块作对照。**31 加固正伤入口，30 补证显示默认值，34、36 新增同拍验证。** 其余未决问题的边界如下，不更改产品公式。

## 29、30　首招和显示时钟

[原档探针](probe-r9-status.py)按本体计，未把链接画面的技能复制给引用者。

- **29**　全档 18 条 `doFirst=1` 分布于 attack1 至 attack4，依次为 12、4、1、1。MSC 五条均在 attack1，左鱼没有。[062 请求、入队与候选回退，OpenMS 选招对照](r8-status.md)能解释有条件优先。全档反例排除了按动作编号直接认定首招的做法。继续按 [BB Q11](../../../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md#L200-L208) 及 WT 现有规则，原服自主选择权重和丢失目标后的重选仍待证。
- **30**　全档 1,078 槽中 384 有编号 effect 帧。21 个缺 effectAfter 的槽全都没有这种帧。MSC 103 槽中 51 有 effect，两条缺值仅 8140600 的 140/3、141/3，均只有 mob 图标。全档 55 组同模板同技能号重复，其中四组 112/1 的延迟存在 1500 与 0 两值。产品六组重复均为 200，涉及闹钟、双鱼、三段扎昆，每组各等级的动作和显示延时完全相同。保留逐等级的召唤和冷却。
- **062 默认值**　[提升代码][lift] 005dc8a8 清零 EBX，005dca51 将其压作兜底值，字段键 0x67c 经 [变体转整数][read] 写入槽偏移 +0x18。空值、错误值和转换失败均返回传入的兜底值。[请求处理][cast] 以 +0x0c 比较技能号，取首个匹配项的动作和延时，另外保留请求等级。[取字符串][caster] 读等级记录 +0x44，非空才写 +0x78 的显示截止，随后[到点处理][due]。角色端[提示分支][weak]调用的[另一读取器][affected]取 +0x50。由此可证第一个显示通道缺省延时 0，不能把该值移植到无该通道的双盾施加拍。保留 [WT 缺值 1100 ms](../../../../projects/world-travel/design/architecture/M8.6-REFERENCE-SKILL-IMPLEMENTATION.md) 和显式零下一步，扎昆 176 ms 在 180 ms 生效。原服施加和冷却起算仍待证。

另查 [079V5 怪物技能接口](../../../../projects/world-travel/research/result/task055-server-methods.csv#L5191-L5203)。hasSkill 接受两个整数，getLastSkillUsed 接受一个整数，setLastSkillUsed 接受一个整数和两个长整数。单个整数也能编码组合键，签名不足以断言同技能号各等级共用冷却。[062 等级加载](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_006512c0.c#L278-L369) 分别写四字节数组的索引 0x11 和 0x14，对应前述两条读取路径。

## 31–36　受击、重施和解除

[079V5 方法清单][methods] 分开列出 hasDisease、两种 giveDebuff、单项和批量解除。[技能签名][skill] 的 prop 接受 float，持续和冷却分别为 long，还有 makeChanceResult 及带布尔参数的范围计算。可用材料没有这些方法体，无法证明概率换算、朝向参数含义或并发上限，且该辅助服务端不能代证官服。以下[对照实验](check-r9-status.mjs)用合成等级控制变量，真实等级和安装数据另按 [r8](r8-status.md) 核对。

| 编号 | 证据、实现和剩余边界 |
|---|---|
| 31 | CMS079 全档 17 个普攻字段为 disease=125，唯一 desease 是 4230201/attack1。保留紫刺豚专用入口。[OpenMS][hit] 和 [BB](../../../../projects/boss-battle/systems/boss-map/runtime.mjs#L461-L466) 都只在正伤后施加。给 [WT](../../../../projects/world-travel/systems/adventure-map/combat/mob/ordinary-poison.mjs) 补 amount > 0 条件，零、负、缺值均不耗随机数。上游本已将零伤写作 MISS，本改动保护直接调用边界。062 提示无法证明原服对此拼写和受保护命中的处理。 |
| 32 | 079 补药 2050002 和 2900022、2900032 明示虚弱，2383047 卡片说明 10% 虚弱耐性，与 defenseState=W、prob=10 对应。062 的 0x7a 分支和 [OpenMS][disease] 的 122 可治均未连接跳跃输入。保留两端禁新跳、禁下跳、在途不中断的解释，原版输入仍待证。 |
| 33 | 直接运行 OpenMS 的 SkillDiseases，在随机值 0.5 时传 prop=0.5 失败、50 成功。重施 122 与第三病均不多抽，123 不受 purge 清除，死亡清空。仅能证明参照模块语义。WT 三病并存同类忽略，BB 重施三次共再抽三次，首次可解点不变。079 未证限制两种或续期方式，不复制参照上限。 |
| 34 | WT、BB 在 980 ms 后的下一步先解除封印、虚弱、眩晕，随后同一步重新施加三者。新槽均从零计，旧按键不清新槽。按已确认规则保留满 1 秒新按 West。 |
| 35 | 079 的 2900024、2900034、2900037 仅写增益无效化。[角色增益解除][dispel]与[驱逐][banish]分列，未给白名单。062 显示与 OpenMS 可治表也无法决定。重验 WT 两次驱散及三图驱逐含失效目标。继续遵守 [BB 保留隐身、敛财而 WT 撤销](../../../../projects/boss-battle/research/bosses/SHARED-CAPABILITIES-MAINLINE-REVIEW.md#L139)。同名入口决策和原服撤销范围待证。 |
| 36 | 将已排队的盾设为 176 ms 截止，160 ms 未生效，180 ms 时仅存活者有盾和图标，30180 ms 一起移除。[OpenMS 来源分类][immune] 与 079 持续值均未证明同帧先后。继续沿用 BB 先结玩家命中及 [WT 有效施放计数](r8-status.md) 的产品规则。 |

## 定向复跑

从仓库根运行，使用本地固定版本 .work/references/openms 和只读 r8 WT 安装包。以下全部通过，包括 3 个具名测试、3 张地图的受击与帧验证。未执行全量、完整回归或 E2E。

```powershell
$e = 'docs/acceptance/evidence/mob-fidelity'
$wt = 'projects/world-travel/dist/mob-candidate-r8/m11'
python -B -X utf8 "$e/probe-r9-status.py"
node "$e/check-r9-status.mjs"
node "$e/check-poison.mjs" $wt
node "$e/check-r8-status.mjs" $wt
node --test --test-name-pattern='^(only the accepted attack1|West clears an old poison|blocked, missed)' projects/world-travel/systems/adventure-map/test/ordinary-poison.test.mjs
```

[lift]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00177.c#L273-L436
[read]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00412550.c
[cast]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ced37.c
[caster]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ccfc1.c
[due]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c775e.c
[weak]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00790087.c
[affected]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0079074c.c
[methods]: ../../../../projects/world-travel/research/result/task055-server-methods.csv#L536-L541
[skill]: ../../../../projects/world-travel/research/result/task055-server-methods.csv#L5343-L5368
[dispel]: ../../../../projects/world-travel/research/result/task055-server-methods.csv#L261-L263
[banish]: ../../../../projects/world-travel/research/result/task055-server-methods.csv#L328
[hit]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L1075-L1078
[disease]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-diseases.js#L4-L97
[immune]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L78-L88
