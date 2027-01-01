# BB 祭台附加效果与召唤出生表现

> 本文保留初版参数与时序。当前随机列和散落见 [r8 表现](r8-visual.md)，延迟出生位置和首显时刻见 [r8 生命周期](implementation-r8.md#时间字段与出生特效)。

> 本文记录初次落地。[R8 复核](r8-visual.md)已更新 02、04 分段拾取和容量上限、03 粒子位移和 01 的实包组件验收。

[整体裁定](../../../architecture/mob-fidelity-decisions.md)中的 01–04 和 43 进入 BB 正式内容与战斗路径。03 与 [WT 05](wt-tracks.md) 共用分批时钟。原有判定、伤害、召唤数量和出生位置不随附加特效变化。

## 079 的实测值

[提取器](../../../../projects/boss-battle/scripts/extract_altar.py)对照[扎昆逐帧底稿](../../../../projects/boss-battle/research/bosses/zakum/)核对原点、尺寸、时长、缩放、透明度和 RGBA。怪物部分从 `Mob.wz/{模板}.img/{动作}/info` 取值。出生轨由 `Skill.wz/MobSkill.img/200/level/{等级}/summonEffect` 选出，另读 `Effect.wz/Summon.img/{编号}`。三档均按[项目清单](../../../../source-assets/cms079/manifest.json)核对 SHA-256。

| 项 | 数据与时间，单位为 ms | BB 行为 |
|---|---|---|
| 01 | `8800000–2/attack1/effect0` 的三帧为 910、400、200。后两帧分别有 `a0/a1=0/255`、`212/64`，末帧 `z0/z1=100/400` | 叠在主效果上。三阶段主效果分别延迟 800、0、0。末帧分别从 2110、1310、1310 开始，恰好与 `attackAfter` 相等。按帧内时间线性插值透明度与倍率 |
| 02 | 三阶段 `attack2/effect0` 的 5 组子轨共 27 帧，总时长分别为 500、650、580、600、500。第 1、2、3 组开头各有 150、180、100 的占位 | 1100 后在 (−800,−350)…(800,250) 按 100 间隔取支撑。每列向右偏移 0–32，每个去重后的支撑点独立五选一。最多 33 点。保留攻击框上界 −600 |
| 03 | `8800005/attack1/effect` 三组各 3×100。父层 `delay=1000`，`start=150`、`duration=500`、`interval=90`、`count=25`。位移字段为 105、130、400 | 以 (−400,−250)…(700,40) 为取样区，1150、1240、1330、1420 各发 25 个，20 ms 步进首次观察在 1160、1240、1340、1420。按原时刻计算帧龄，至 1720 全部消失，原 1830 判定不动 |
| 04 | `8800006/attack2/effect0` 的 6 组子轨共 27 帧，总时长为 400、500、400、600、400、400。主 `effect` 为 1×1 占位 1710 | 700 后在 (−200,−350)…(800,250) 按 150 间隔取支撑。每列向右偏移 0–49，逐点六选一，最多 16 点。主轨只保留时长 |
| 43 | 祭台 200/4–7、32–38 共 11 槽引用 5，有**父级 delay=660**、12×90 和末帧淡出。闹钟 39、40 与鱼王 41–44 共 6 槽引用 1，父层和四帧均缺 delay | 每个成功生成的子体锁定出生点。5 在出生后 660 开始，1740 结束。1 即时开始，沿用 WT 每帧 100 的缺省。只预订、施法者提前死亡、槽位占满、死亡分裂均不凭空生成出生轨 |

复查发现俗称“透明”的 13 个 1×1 占位像素实际均为 `RGBA(0,0,0,17)`。遵循裁定，保留时长，不单独绘制。这包括三阶段共 12 个和第 4 臂主轨的 1 个。

## 062 的支持范围

- [登记动作效果](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005cdf7c.c#L43-L72)后，[处理主分支和数字后缀](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c775e.c#L58-L189)。[类型 1](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0042ded8.c#L87-L239)支持按间距走列、逐高度抽取子项。[已有反汇编比对](../../../../projects/boss-battle/research/bosses/PRE-INTEGRATION-VERIFICATION.md#L68-L99)记录了额外纵向偏移的线索。采用已确认的水平偏移，基准列不含右界，空列略过，不另加纵向抖动。
- [类型 2](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005ca3b4.c#L475-L616)进入[双时点登记](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_00427eb9.c#L191-L276)和[循环取样](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_0043093c.c#L32-L267)。四批、每批 25 及 400 ms 内沿朝向水平移动 105、向下 130 的线性插值为确认采用的解释。粒子画面只长 300，时长扰动与匿名字段对应仍待同版运行证据。
- [出生时格式化编号再取数](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/lifted/msmain/chunk_00170.c#L5953-L6099)可见 `0x63b` 和 `0x474`。后者也见于攻击效果延迟读取。[取出的值与时钟相加写入 +0x124](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c3ed4.c#L496-L529)，随后[到时重新格式化并清空计时](https://github.com/colemancda/MapleStory-v62-Decomp/blob/e7e4ca75337fbb9581127614f7de8b6bfa83e4be/src/c/gmsv62/FUN_005c8974.c#L326-L360)。这支持 5 的父级延迟独立于帧时长。062 的判断为严格超过目标时刻，BB 按首个达到目标的模拟步显示。字符串常量到路径的完整映射、同版边界和 1 的缺省仍属推定。

## OpenMS 交叉核对

[OpenMS 的 9500332 对照](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L75)支持视觉矩形与攻击矩形分离。[覆盖范围](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/docs/hitboxes.md#L120)和[怪物技能提取](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/tools/skill-combat-data.js#L5-L25)没有给出这五项的完整时序。

[实测脚本](check-bb-source.py)以项目 079 读取器定位帧，再把 113 份原始压缩载荷交给固定提交的 [OpenMS decodeCanvas](https://github.com/tensorfish/openms/blob/07994de02756356e3e025e3aca9e79433898d2c8/client/src/assets/canvas.js#L243-L251)。输出 RGBA 的 SHA-256 全部与项目读取器相同，含两套出生轨的 16 帧。第一阶段另 30 帧的封装无法由这一版 OpenMS 直接读取，经项目读取器解码后逐帧等于第二阶段同位帧。合计 143 帧、43 个不同像素摘要。按脚本次序串接 143 个十六进制摘要后再求 SHA-256 为 `7157f01148c625f121b83a32a949c113fad1ef60b6630bee200a40eb8995ed1e`。

## 落地和验证

[内容编译](../../../../projects/boss-battle/scripts/monster-effects.mjs)把共享图像按逻辑帧与变体登记。祭台 14 个隐藏原型，闹钟和鱼王各 1 个。[运行时](../../../../projects/boss-battle/systems/boss-map/boss/monster-effects.mjs)按来源、施放序号、时间与位置区分在播实例，保留锁定朝向与出生点。视觉抽样独立，不消耗战斗随机数。受击死亡或槽位复用时撤销尚未开始的批次，已经释放的批次保留原龄。切图后随场景释放。

- 落火四批共用一个绘制面和九帧。按源原点、取点范围及完整位移估算包围框上界 1301×526，即单面 2,737,304 字节 RGBA。此项单列，未计入已解码贴图预算。
- 初次实测发现常驻附加图后，本体双动作缓存会超过 256 MiB。九个未激活的按需技能节点改为共享 1×1 占位，动作准备好时仍切换至各自完整帧。未提高上限。独立构建的 [auditSkills](../../../../projects/boss-battle/scripts/skill-budget.mjs) 核算祭台 15 职业 × 171 双动作组合，场景解码峰值 265,455,656 字节，低于 268,435,456。技能缓存的字节和张数峰值分别为 133,544,112 和 818，峰值见于不同组合。
- [七项定点测试](../../../../projects/boss-battle/test/monster-effects.test.mjs)覆盖本体三阶段、两种列数与时长、每批中断、真实市场入图、起手发布失败重试、双臂同屏及 110/3 独立退场、按需姿势替换与释放、17 槽逐一出生及单鱼筛选。未运行全量、完整回归或 E2E。未以 079 真机逐帧录像比对。

从仓库根目录使用已准备的 WT 解析器、固定 OpenMS 检出和 BB 内容包复核。独立内容包可通过 `BB_EFFECTS_BUNDLE` 指定，默认读取 BB 已构建的 `dist/installation-bundle.json`。

```powershell
python -B -X utf8 docs/acceptance/evidence/mob-fidelity/check-bb-source.py
node --test projects/boss-battle/test/monster-effects.test.mjs
```
