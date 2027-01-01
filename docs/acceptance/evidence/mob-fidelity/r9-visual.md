# R9 怪物攻击、技能及出生表现复核

范围沿用 [R8 总表](implementation-r8.md)的 01–06、28、37、38、43。[取证脚本](check-r8-visual-source.py)固定本地 079 的 Mob、Skill、Effect 和解析器，核对 [062 代码][gms] 与 [OpenMS][oms] 版本。下文地址对应 062 反编译函数或同地址 lifted 指令。凡只在跨版指令和资料之间吻合的解释，均保留同版验收项。

## 03、05　散落位移和透明度

079 的 8800005 和 4240000 均采用 2 型，前三项移动字段 x、y、fall 为 105、130、400。两条父轨仅有这三项、起止间隔与数量、类型、延迟和矩形。全部 21 帧只有原点、延迟及个别 z，均无独立透明度覆盖。

- **位移。** 062 的 00430a98 取当前层时刻，加本粒子时长，00430af3 调 +0x94。Shape2D 的 514083cf 是相对移动，51408409 和绝对移动的 514082f1 同调 51407fe1。5140809f 在到期前先乘再用 5140812e、5140813c 的带符号整数除法，到期后取全量。[OpenMS 的插值核查][vector]也追到同一求值器。组件改为 `trunc(位移 × min(粒龄, 时长) / 时长)`。种子 7 的单粒样例在 40 ms 时，横移 −105、纵移 144、时长 265 得到 (−15,21)。原来四舍五入会得到 (−16,22)。
- **透明度。** 00427eb9 将匿名属性 0x5ec 以默认 0 放入 +0x1c。00430b72–00430be8 在零值时取 `128 + (r & 63)`，经 004113e5 取得图层 +0xe4 的向量，调用 +0x90。004304ea 在 700 ms 轨道的后 280 ms 用同一接口从 255 逐步降低。Gr2D 的 50409e01 取颜色最高字节设入 +0x34，5040ba25 将帧的首尾透明度送入这一向量，5040d7e8 在渲染前检查 0 和 255。[OpenMS 帧证据][frames]与此相符。00430b61 给出固定终点 150。514082d5 以图形时钟为起点，514081f0 直接取整型终点，5140809f 在终点已过时使用全量。两种攻击最早也要 1150 ms 才出第一批，按正常运行中的图形时钟，首显即用目标值。匿名属性名、接口对应及 079 实际像素仍属跨版推定。
- **实现。** [分批采样](../../../../src/presentation/projection/mob-scatter.mjs)在每粒位移和时长之后追加一次独立视觉采样。[组件](../../../../src/presentation/components/ms-skill-visual/src/ms-skill-visual.mjs)逐粒绘制后复原透明度。四批各 25，时点 1150、1240、1330、1420，结束 1720/1820 不变。保留原战斗时钟、命中、打断和播完规则。079 同拍打断先后、原随机序列仍待证。

## 38　雾片按有符号坐标排列

079 的 131/1、3、5、7 均为 11 组双帧。062 的 00423f55–00423f5d 读 16 字节矩形，0x83 分支在 0042444b、00424471 把同一矩形交给 00424b14。00424b57–00424b5d 取两侧之和的一半，00424ba0 先加顶边，再调 0087ac9c。00424d28 每次也先加前一行坐标再转换。0087acab、0087acb5 设置向零取整。以局部原点 0 排列后整体平移会使负坐标结果偏差，甚至影响每列片数。[共享布局](../../../../src/presentation/projection/mist-layout.mjs)现以世界矩形左上角计算列中心和行进，锚点的小数部分留在最终投影。角色施法布局与伤害区未改。

00424cd2–00424d14 以索引 0 取画布，再读 +0x48。结合纵向步进，支持沿用首帧高度。008e89d0 又见于 004c9e01、004c9e46，两处非负值加该数，负值减 008ea300 后向零取整，与 [OpenMS 同类坐标转换][drop]的 0.5、0.499999999 对应。0.5 证据加强，0.8 的两种编码解释仍见[原记录](combat-aim.md)。常量原始字节、同层次序及 079 逐片录像仍缺。

## 其余核查

| 原号 | 本轮证据及结果 | 仍待证 |
| --- | --- | --- |
| 01 | 079 三核首轨延迟 800/0/0，加 910、400 进入第三帧。062 的 005cdf7c、005c775e 保留主轨与后缀分发。[OpenMS][frames]支持独立帧渐变。BB 三核时点与清理通过 | 同设备实听、同屏录像 |
| 02、04 | 079 两种列距 100、150。062 的 0042ded8、00861498 支持逐段取点和有符号斜坡插值。BB 接点双支撑及过期通过。[OpenMS 覆盖说明][coverage]缺相应路径 | [062 索引遍历已落实](r9-attacks.md)，079 顺序和分布待证 |
| 06 | 079 4230119 的 rotatePeriod 为 200。062 的 005c8061–005c810e 把带符号周期与零角传入 +0xa0。Shape2D 的 51408a50、51408b08 按有符号余数累加到初角。[OpenMS 同接口的标量与方向][rotate]支持 360 度每周期、毫秒、顺时针为正。WT 以截断后的绝对终点相对发射点求初角。右正左负，左右均不叠加二次翻转 | 匿名键 0xaae 与 079 字段实名对应、008ecb50 负角界限及连续帧 |
| 28 | 079 双臂出手 1660/800。062 的 00428eef 严格越过起点才更新，00429070–0042909a 在衰减后检查截止和下限。沿用 30、0.85、1 和 1500 上限，跳避仍震屏。OpenMS 的镜头跟随滤波无法确定震屏时钟 | 原更新频率、随机流和设备体感 |
| 37 | 079 的 110/1 初动两轨各 8×100。062 的 005c8974 只支持实例登记，无法证明并发覆盖。[OpenMS 状态][status]按受益者维护。保留多个初动和各自图标，错峰实测通过 | 同帧层序和同版取舍 |
| 43 | 079 的 Summon 1 号无父延迟及子帧 delay，5、6 号分别为 660 加 12×90、800 加 8×100。下文修正 062 时钟的来源解释 | 同版输入时点、缺值和子体提前消失时的已发尾轨 |

### 43 的两种时刻

005c3efc 存当前时刻，005c3f99 经 0042459a 读四字节，存入栈上 −0x20。005c440d 取该值到 EDI。005c4408 读出的 0x474 属性另参与 005c4426 的 +0x3c0。005c4469–005c4476 重新取当前时刻，只加 EDI 后写 +0x124。故 +0x124 的比较能证明严格超过输入时点后取上一拍位置并清空，无法证明输入值就是 079 的父 delay。[OpenMS 初始动作][birth]也没有提供这一对应。保留 MSC 以 660/800 为近似、1 号即时的现行做法。20 ms 步下 5/6 号首次显示 680/820。该结论不改变子体生成或引入原版联机依赖。

## 局部验证

使用既有 r8 候选包作为只读地图和内容输入，运行时代码及组件取自当前工作树。三源脚本、组件经典脚本一致性、3 条组件测试（含 Chromium 单像素及 alpha 165）、8 条 BB 01–04/43、WT 05/06 两轨、双臂与并发均通过。05 覆盖 4 图 9 放置，06 覆盖 5 图 104 放置。雾片探针另核负值、跨零与奇数宽，WT 三组为 12/20/12 片，BB 为 26 片。未跑完整回归、E2E 或 079 实机。

```powershell
$d='docs/acceptance/evidence/mob-fidelity'
$m='src/presentation/components/ms-skill-visual'
$env:BB_EFFECTS_BUNDLE=$bb='projects/boss-battle/.work/mob-candidate-r8/installation-bundle.json'
$wt='projects/world-travel/dist/mob-candidate-r8/m11'
python -B -X utf8 "$d/check-r8-visual-source.py"
node "$m/scripts/build.mjs" --check
node --test --test-name-pattern='^Mob (scatter|ball|effects)' "$m/test/mob-scatter.test.mjs" "$m/test/mob-scatter.browser.test.mjs"
node --test --test-name-pattern='^(01|02|03|43) ' projects/boss-battle/test/monster-effects.test.mjs
node "$d/check-wt-tracks.mjs" $wt
node "$d/check-altar-quake.mjs" $bb
node "$d/audit-buffs.mjs" $bb
node "$d/check-combat-aim.mjs" $wt $bb
```

[gms]: https://github.com/colemancda/MapleStory-v62-Decomp/tree/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src
[oms]: https://github.com/tensorfish/openms/tree/07994de02756356e3e025e3aca9e79433898d2c8
[vector]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/asset-evidence.md#L164-L182
[frames]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/client-evidence.md#L144-L154
[drop]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/world/drop-motion.js#L27-L30
[rotate]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/original-resource-audit.md#L44-L56
[coverage]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L120
[status]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/mob-skill-status.js#L116-L126
[birth]: https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/combat/offline-mobs.js#L253-L263
