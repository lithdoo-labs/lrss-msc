# P5、P14　首招、时钟、异常与免疫复核

本轮核对[余项表](residual-audit.md)的 29、30、31、32、33、35、36。34 的手动解除沿用已确认规则。**36 的项目行为已通过定向验收**，修复 WT 读回双盾时可能把魔免画成物免的问题。其余六项的规则、采用值和仍缺的原版证据分列如下。这里的时间均为模拟时间。

## 三源对读

[079 读数脚本](probe-r8-status.py)按 [233 个产品模板](template-census.csv)回读 [CMS079 原档](../../../../source-assets/cms079/manifest.json)和项目固定解析器，从怪物本体读技能槽、攻击字段、驱逐目的地，从 `MobSkill.img` 读技能等级。062 使用本地固定检出的 GMSv62 反编译原稿，字段含义只按调用关系解释。OpenMS 使用仓库固定版本，原始链接均锁定提交。

| 编号 | 079 直接证据 | 062 调用路径 | OpenMS 对照 | 本轮结论与仍缺证据 |
|---|---|---|---|---|
| 29 | 仅 8500001、8510000、8800000–2 的 attack1 有 doFirst=1。左鱼 8520000 无此项 | [分发][gdispatch]、[入队][gstore]、[执行][gcast]、[回退][gchoose]能串起一条有条件优先的请求路径，详见下文 | [待补范围][orem]仍有怪物技能行为缺口 | BB 三段扎昆均计划 attack1。闹钟与鱼王依[分场规则][bb]。WT 本地轮转保留，待证自主抽取权重、普通攻击交替和失去目标时重选 |
| 30 | 103 个本体槽中 93 个显式零、6 个 176、1 个 750、1 个 900、2 个缺值。两个缺值同属 8140600，两等级仅有 mob 图，无 effect 帧 | [模板尾字段][gtemplate]、[施法显示][gcast]和[到点触发][gdue]分开，[等级][grank]可见两处乘 1000 | [异常计时][od]在通过准入后取 time × 1000 | 核准各槽原值。WT 20 ms 或缺值 1100 ms，扎昆 176 ms 取首个到点步 180 ms 均已实测。原服冷却起点、图像与施加是否同拍待证 |
| 31 | 紫刺豚 attack1/info 的键确为 desease=125、level=1。扎昆三段 attack2、3 的键为 disease，分别 120/4、123/3。125/1 为 50、60 秒，三尾狐 124/4 为 30、15 秒 | [技能等级][grank]未给出普攻受击到疾病抽取的完整分支 | [正伤入口][ohit]仅读 disease。原值到随机比较的链路见下文 | WT 保留紫刺豚专门入口、实际受击门和独立主动槽。受保护、MISS 和同类在效的抽取次数已测。079 的概率单位、保护门及同拍重复顺序待证 |
| 32 | WT 122/1、BB 122/3 均为 6 帧 affected、30 秒，prop 各 50、70。消耗品 02050002 的 spec/weakness=1 | [0x7a 分支][gweak]产生独立提示，未连到跳跃输入 | [可治表及准入][od]有 122，未见与跳跃或下跳相连的门 | 按现行解释禁新跳和下跳，在途不截断。两端已测控制重叠、到期和解控。仍缺 079 地面、空中、下跳输入记录 |
| 33 | 各等级给出持续、间隔、概率。未见这些字段定义全局并发上限 | [角色显示队列][gweak]不说明同类替换策略 | [同 ID 先拒绝、并发上限二][od]，均早于概率抽取 | WT 在效同类忽略，BB 同类延长到期并保留首次解除点。三病并存已测。原版是否限二、重施规则和优先级仍待证 |
| 35 | WT 两鲨鱼 127/3，prop=100，interval=5，缺 time。三个 129 槽的地图和入口见下表。[079V5 辅助方法表][aban]分别有地图、入口、消息访问器 | [等级读取][grank]不能确定可撤增益和同名入口的选择 | [治愈及净化表][od]均不含 127/129，不能推出敌方驱散范围 | 两个 127/3 和三个 129 已验。保留 WT 指定增益、最小源序入口及失败不提交，BB 按 [Q3、Q15][bb]。原版完整撤销清单、同名入口取舍及失败时机待证 |
| 36 | WT 140/3、141/3 持续 10 秒，间隔 35、30 秒。140/4 持续 8 秒。扎昆两盾均 30 秒。双鱼两盾原值均 35 秒 | [显示调度][gcast]和[等级计时][grank]能分清来源与特效时钟，无法确定伤害与状态的拦截范围 | [伤害来源][oimmune]用 mad 等条件区分物理、魔法并检查对应免疫，未闭合 140/141 的施放链 | WT 按 [M8.6][wt]保留有效施放计数。BB 按 [Q9][q9]阻挡同类伤害、状态附着，鱼王按 [Q10][q10]采用 12 秒加 10 秒间歇。项目验收结果见下文 |

### 两处会影响判断的调用关系

1. 062 在 [0xb3 分支][gdispatch]通过[单字节读取][gbyte]给实例 +0x118、+0x11c 写入一对值。若旧请求非空且新首字节为零则保留旧请求。[状态值 4 的一条分支][gchoose]先试 `005ced37`，失败且 +0x240 非空才进入 [005cb531][gattack]。[005ced37][gcast]检查多个状态门，并用 +0x118 匹配模板 +0x248 表内每行 +0xc 的技能号，行宽 0x1c。取 +0x14 动作，按高字节等级和低字节技能号打包，成功后清请求。只有特效字符串非空才把 +0x18 加到当前时间。这能证实有指定请求时的分支顺序，无法推出无请求时由哪个槽赢得选择，也无法用显示偏移推算 8140600 的开盾时机。
2. OpenMS 的 [等级提取][oextract]调用 [fields][ofields]直接保留原值。[skillNumber][onum]仅作数值转换，[apply][od]把 0 到 1 之间的随机数与 prop 直接比较。将本批 079 的 30、50、70 原值代入该段，概率门都会通过。079V5 的[方法签名][aprop]记录了浮点 setProp 和 makeChanceResult，缺少换算方法体。现有 MSC 百分制与这些离散值一致，不能把 OpenMS 的这段比较作为概率单位已经证实的依据。

## 安装内容定向验收

### 36 的来源、互斥、跨场与到期

- [WT 双盾探针](check-r8-immunity.mjs)读取 230040000 的真实模板，在固定目标条件下逐步执行移动、选择、释放、投影和快照读回。下表以 8140600 第一次起手为零，两个盾共用 skill1。相反类型在已有盾期间释放会照常进入冷却，仍由原盾独占图标和余时。

  | 起手 ms | 释放 ms | 结果 | 到期 ms |
  |---|---|---|---|
  | 0 | 1100 | 物免，序号 1 | 11100 |
  | 2100 | 3200 | 魔免未覆盖物免 | 11100 |
  | 32100 | 33200 | 魔免，序号 3 | 43200 |
  | 35000 | 36100 | 物免未覆盖魔免 | 43200 |

- 两次到期前 20 ms 仍显示，到期步停止。对两种盾各用 WT 安装包的 5121005 验证一次正命中、一次计数并保留余时。该 WT 计划未提供魔法样本。8140555 单槽显式零，首个 20 ms 步生效，余 8000 ms，终结死亡后清除。场景代次切换后读回的图标使用新代次和原施法序号。
- **已修复**。此前魔免存续时若快照缺失来源，读回会退回槽零并显示物免。[校验][guard]现要求来源槽与序号成对，多槽生效时必须有来源和轮转位置。生效盾的对应冷却余时等于源间隔减去释放延迟与已生效时长。两盾各自冷却都长于本次释放延迟加持续时间，只可能再起手一次另一槽，据此交叉核对序号。六次单独篡改均拒绝读回。保留合法单槽及尚无免疫时钟的旧结构，不增加快照字段。[原定向脚本](check-status.mjs)手工构造最后一步时一并给出匹配的冷却及位置。
- [BB 探针](check-r8-bb-immunity.mjs)从清臂条件开始，分别指定两种盾，按真实选项入队。每段在 160 ms 尚未生效，180 ms 出现，余 30000 ms。以 1311001、2211003 检查伤害和状态资格，用相反类型击杀并推进死亡动画、换段、最终胜利。每段开局无旧盾。双鱼两种左右排列均测，各自独立显示，11980 ms 有效，12000 ms 到期，21980 ms 尚锁定，22000 ms 两类均可入选。另开新场不继承前场活跃盾、图标或锁定。
- 以上是定向状态与投影验收。起始目标、种子、部分施法选择及击杀条件由脚本控制。没有测自然选招分布、完整关卡通关或 079 实机帧。

### 31–35 的施加、重施和交接

[WT 状态探针](check-r8-status.mjs)使用实际等级及固定随机种子。124/4 首次失败后同拍第二次仍可判定，首次成功后同拍及下拍同类均不多抽，到期当步可再次判定。两种鲨鱼 127/3 均仅在释放步置驱散标记，受术图像保留 100 ms，未产生驱逐请求。[WT 角色处理][wtactor]分别处理变身、稳如泰山、终极攻击、武器附魔、能量、斗气、影分身、隐身和敛财术等状态。此处是代码核对，未逐职业实测所有组合。

| 129 等级与模板 | 来源图 → 目标图 | 同名 sp 数 | 到达图像实长 |
|---|---|---:|---:|
| 4 · 6090001 | 211010000 → 211000000 | 9 | 1050 ms |
| 5 · 5090000 | 103000105 → 103000100 | 1 | 1200 ms |
| 9 · 6090003 | 222010300 → 222000000 | 6 | 1320 ms |

三图均以反序候选准备跨图，匹配类型 0、源序 0 的 sp。错位 1 px 时准备返回 `BANISH_TARGET_SPAWN_MISMATCH`，没有发布目标。成功路径取[到达动画][carry]帧总长，三者的 time=1 均单列。覆盖到准备票据与携带效果，未驱动图形界面。失败保留另由 WT 现有控制用例验证。

[BB 异常探针](check-r8-bb-ailments.mjs)确认 122/3 在百分位 69 成功、70 失败。980 ms 再施并叠加 120/4、123/3，虚弱截止从 30000 延至 30980 ms，1000 ms 即可单独解除，另外两项到 1980 ms 可解。若自然到期，眩晕截至 5980 ms，封印截至 30980 ms。该脚本从已决定施加的等级入口开始，受击判定另由定向用例覆盖。

## 复跑范围

仓库根目录运行。安装包只读，执行的是当前工作树对应逻辑。三张紫刺豚地图、虚弱两模板的 15 图 32 放置、原九槽及下列定向用例均通过。WT 4 例、BB 12 例。未跑全量、完整回归或 E2E。

```powershell
$evidence = 'docs/acceptance/evidence/mob-fidelity'
$wt = 'projects/world-travel/dist/mob-candidate-r7'
$env:BB_INSTALLATION_BUNDLE = 'projects/boss-battle/.work/mob-candidate-r7/installation-bundle.json'
python -B -X utf8 "$evidence/probe-r8-status.py"
node "$evidence/check-r8-immunity.mjs" "$wt/m11"
node "$evidence/check-r8-status.mjs" "$wt/m11"
node "$evidence/check-r8-bb-immunity.mjs" $env:BB_INSTALLATION_BUNDLE
node "$evidence/check-r8-bb-ailments.mjs" $env:BB_INSTALLATION_BUNDLE
node "$evidence/check-status.mjs" "$wt/wt" "$wt/m11" --slots
node "$evidence/check-poison.mjs" "$wt/m11"
node "$evidence/check-weakness.mjs" "$wt/m11"
node --test --test-name-pattern='^WT weakness gates|^West cleanse on the exact tick|^visual statuses and weakness|^fixed baseline execution boundaries' projects/world-travel/systems/adventure-map/test/map-combat-runtime.test.mjs
node --test --test-name-pattern='^Zakum immunity |^paired HUD only publishes|^Pianus dispel interrupts|^Q3 and Q15 seal|^MSC ailments expire|^T27 seal or stun coexists' projects/boss-battle/test/initialization.test.mjs projects/boss-battle/test/pair.test.mjs
```

[bb]: ../../../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md
[q9]: ../../../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md#L148-L166
[q10]: ../../../../projects/boss-battle/research/bosses/CONFIRMED-RULES.md#L183-L194
[wt]: ../../../../projects/world-travel/design/architecture/M8.6-CONTENT-AND-PRODUCT-DECISIONS.md#L5
[guard]: ../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs#L390-L428
[wtactor]: ../../../../projects/world-travel/systems/adventure-map/avatar/actor-tick.mjs#L115-L130
[carry]: ../../../../projects/world-travel/systems/adventure-map/portal/logic/portal-control-carry.mjs#L3-L11
[aban]: ../../../../projects/world-travel/research/result/task055-server-methods.csv#L5077-L5080
[aprop]: ../../../../projects/world-travel/research/result/task055-server-methods.csv#L5343-L5363
[gdispatch]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005d60b8.c#L13-L22
[gstore]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ccfe7.c#L18-L31
[gbyte]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0042452b.c#L14-L26
[gcast]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ced37.c#L17-L63
[gchoose]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c8974.c#L295-L322
[gattack]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cb531.c#L29-L55
[gtemplate]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005dc898.c#L116-L132
[gdue]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c775e.c#L56-L63
[grank]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_006512c0.c#L65-L112
[gweak]: https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00790087.c#L47-L112
[orem]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/server/remaining-work.md#L83-L87
[od]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-diseases.js#L4-L74
[ohit]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-field.js#L1065-L1079
[oextract]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/skill-combat-data.js#L5-L26
[ofields]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/life-data.js#L20-L32
[onum]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-costs.js#L20-L27
[oimmune]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/skills/skill-damage.js#L78-L88
