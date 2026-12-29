# 英雄技能选取与魂骑士的区别

本文保留选型阶段的考证和备选方案。最终采用双手斧、终极斧与两排斗气技能，按键和结算见[英雄实际实现](hero-implementation.md)。原始技能数值保留在[技能表](../acceptance/evidence/hero/skills.csv)中，方便以后复核。

## 早期备选方案（未采用）

英雄的优势应当是能把分散的敌人推到一侧，在平台边站稳，持续打前方小范围。魂骑士已有飞行剑气、周身四段和一次性单体终结。选择双手斧可以换掉剑的轮廓和残影，但单靠换武器不足以区分手感。

| 按键 | 零颗可用斗气 | 有可用斗气 | 操作 |
| --- | --- | --- | --- |
| LB / Q | 群体攻击 1001005 | 气绝斧 1111006 | 最多六名。气绝斧消耗全部斗气，满级对合格目标有 90% 概率眩晕 4 秒 |
| RB / E | 轻舞飞扬 1121008 | 同左 | 前方三名，每名两段，可长按，稳定攒球 |
| North / V | 稳如泰山 1121002 | 同左 | 手动施放，满级 300 秒，90% 概率抵抗普通受击位移。保留伤害、异常和强制位移 |
| East / X | 突进 1121006 | 同左 | 地面向前，命中后带动角色并推可移动普通怪。空挥不位移，Boss 和固定目标不推 |

**产品改编建议。** 英雄入场自带斗气集中与进阶斗气，初始零球，不计时。技能本身在 079 是持续 200 秒的主动增益。自动开启可留出 V 给稳如泰山，代价是略去原版主动开斗气的动作。稳如泰山单独计时。英雄的同职业换图继承球数与剩余时长，重选职业重置。自动斗气若遇驱散，建议只清球，保留职业能力。以上尚未实施。

- 一次有效的轻舞、突进或基础群攻击中后，只判一次加球。建议以至少一名目标结算正伤害为准，避免全 MISS 攒球。按住 Q 从群攻变为气绝斧时停连，重新按才消球。气绝斧只收新按，在攻击结算点清球，已出手空放也清球，受理失败不消耗。清球后保持斗气，不像[魂骑士](../../src/simulation/skills/dawn-warrior.mjs)的恐慌会关闭状态。
- 旅行中可用 X → Q → E，将普通怪推向一侧，眩晕后补刀。单体 Boss 战用 V 稳住位置，E 持续攻击，X 靠近，对可控召唤物再用 Q。怪物免控时不伪造眩晕。要先试扎昆平台与船战，确认抗击退不屏蔽场景机关或脚本移动。
- 主要取舍是 V 使用频率低，且不引入伤害倍率时，既然一球可放气绝斧，就缺乏刻意攒满十球的动力。首版不建议强制满球、虚构额外段数或首领破防。另一种偏主动的方案是保留 Q、E、X，V 关闭时开启斗气，开启零球时解除，有球时释放狂乱之斧并只清球。这个方案牺牲抗击退，和魂骑士重合更多。

## 079 技能目录

| 阶段 | 数量 | 在 Skill.wz 存在等级数据的技能 |
| --- | --- | --- |
| [战士 100](../acceptance/evidence/hero/skills.csv#L2-L7) | 6 | 生命恢复、生命加强、恢复术、圣甲术、强力攻击、群体攻击 |
| [剑客 110](../acceptance/evidence/hero/skills.csv#L8-L15) | 8 | 精准剑、精准斧、终极剑、终极斧、快速剑、快速斧、愤怒之火、伤害反击 |
| [勇士 111](../acceptance/evidence/hero/skills.csv#L16-L24) | 9 | 魔力恢复、盾防精通、斗气集中、狂乱之剑、狂乱之斧、气绝剑、气绝斧、防御崩坏、虎咆哮 |
| [英雄 112](../acceptance/evidence/hero/skills.csv#L25-L34) | 10 | 进阶斗气、阿基里斯、寒冰掌、冒险岛勇士、磁石、稳如泰山、突进、轻舞飞扬、葵花宝典、勇士的意志 |

共 33 个技能节点，包含武器分支和被动。[英雄之斧 1121009](../acceptance/evidence/hero/cms079.json#L9-L14)仅有名称和三目标三段的文字，缺少对应技能节点和独立技能声音，不能据此当成 079 可用技能。

## 哪些招式真的不同

[直接对比](../acceptance/evidence/hero/cms079.json)逐帧检查 RGBA、尺寸、相对路径、原点、延时等字段，另比较音频字节。相同仅指下表所列资源，不扩大到武器造型、整次动画或战斗结算。

| 英雄 | 对照 | 核对结果 |
| --- | --- | --- |
| 斗气集中 1111002、进阶斗气 1120003 | 魂骑士 11111001、11110005 | 斗气施放与球体素材相同。两者上限均为 10，满级双球概率为 60% 与 30% |
| 轻舞飞扬 1121008 | 魂骑士 11111004 | 两套共 18 帧施放、2 帧命中和对应声音相同，判定框同为左向 (−150,−110) 至 (−10,0)。英雄不必先开斗气 |
| 狂乱之斧 1111004 | 魂骑士恐慌 11111002 | 十档合计 142 帧终结、10 帧命中和 Use 相同。英雄满级黑暗字段为 90% / 9 秒，魂骑士为 80% / 7 秒 |
| 气绝斧 1111006 | 魂骑士昏迷 11111003 | 十档共 150 帧终结、6 帧命中、3 帧怪物状态和 Use 相同。项目魂骑士没有装备这招，其虎咆哮本来就借用勇士 1111008 |
| 突进 1121006 | 龙骑士突进 1321003 | 两轨共 13 帧与 Use 相同。两份满级节点均为 15 名、前方 250，英雄介绍写 10 名，建议按满级字段。英雄使用自己的 ID |

**武器。** 首选[永恒碎鼋斧 1412033](../acceptance/evidence/hero/cms079.json#L171-L204)，120 级、攻速档 6、axe 残影。另有同速的重生碎鼋斧和项羽之斧。验证了站立、行走、挥刺与技能引用帧。轻舞双手分支 brandish2 使用 swingT3 和 swingTF，原始帧延时绝对值共 840 ms。突进 rush2 引用 stabOF。分支依据见 [062 的武器类别分派](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e4.c#L1217-L1245)及 [OpenMS 的剑斧限制](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-combat-rules.js#L11-L18)。沿用武器攻速档便于比较。角色全套外观与实际遮挡仍待试装。

**斗气。** 079 进阶满级 x=10，中文技能简介也写十球，等级文案的“五”有歧义。按 [OpenMS 初始化](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-state-rules.js#L49)的内部值 1 表示零球，[062 的终结条件](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001ee.c#L2376-L2420)要求大于 1。[OpenMS 的出招处理](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L554-L574)在选中目标后调用一次[计数逻辑](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L984-L1013)，[终结清回 1](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L599-L606)独立于目标数。这是第三方处理顺序，无法证明国服服务端对空挥或全 MISS 的确切判定。假设每次都满足攒球条件且不消耗，英雄平均约 6.48 次、魂骑士约 7.87 次攒满。以 n 为剩余球数、p 为双球概率，E(0)=0，E(1)=1，E(n)=1+(1−p)E(n−1)+pE(n−2)。

**不优先放入的技能。** 轻舞两段与狂乱一段若每段同分布，单目标单次出招的期望伤害相差一倍。对不吃黑暗的 Boss，狂乱的收益尤其小。葵花宝典 1121010 需要进阶斗气 25 级，消耗十球，满级攻击力 +26、持续 240 秒、冷却 360 秒，简介的 8 分钟与满级字段有别。[062 门槛比较](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00194.c#L4207-L4219)与 [OpenMS 的十球判断](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-attack.js#L372-L398)数值不同，不据此推定可少耗一球。现有通用结算不读取攻击力加成。磁石已由圣骑士主用。盾防精通、寒冰掌需要盾，和双手斧冲突。防御崩坏不能直接解释为解除 Boss 物理免疫。

## 接入检查点

- MSC 应将斗气的开启、球数和终结后的处理分开。轻舞与突进保留职业 ID。稳如泰山参考 [OpenMS 状态](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-state-rules.js#L23)和[击退判定](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L1268-L1290)，只在[受击位移](../../src/simulation/contact/contact-impulse.mjs)生效前判定。不要改动伤害随机序列。
- 世界旅行沿用[每次攻击按目标记一次](../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs#L128-L142)的规则。Boss 战沿用[逐段计算](../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs#L46-L66)。两边目前的推怪逻辑有龙骑士专属 ID 判断，需要各自接纳 1121006。
- [062 突进分支](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_001e9.c#L6216-L6308)可与 OpenMS 的[地面限制](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-world-controller.js#L289-L297)、[命中触发和 1770 ms 间隔](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-world-controller.js#L372-L384)对照。角色前移与目标能否被推分开判定。测试空挥、转向、平台边界、首领不动、切图取消和同帧重复按键。

## 复核

[取证脚本](../acceptance/evidence/hero/verify.py)从校验过的本地原始档读取 33 个技能和 8 个对照项，交叉检查中文表、等级、武器动作与六组资源。把 $base 指向有完整 079 档案和项目解析器的仓库根目录，在当前工作树执行 `python -B -X utf8 docs/acceptance/evidence/hero/verify.py --sources "$base"`。默认只比较，传入 `--write` 才生成两份报告。

[同期国服玩家的三战士比较](https://mxd.17173.com/content/2008-11-20/20081120152851035,1.shtml)可印证突进和轻舞的搭配。[海外勇士技能表](https://bbb.hidden-street.net/character/class/crusader)和[英雄技能表](https://bbb.hidden-street.net/character/class/hero)用于对照职业分支。数值以本地 079 为准。
