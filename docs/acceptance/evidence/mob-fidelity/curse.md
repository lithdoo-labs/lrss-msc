# 三尾狐 124/4 的释放和玩家状态

**WT 在三张地图为三尾狐接入四级诅咒。** 复用已有的玩家诅咒显示和同类状态互斥规则。按 [ADR-008](../../../decisions/ADR-008-mob-fidelity-scope.md) 保留经验与奖励设计，诅咒只产生玩家身上的循环动画。

## 079 原档与资源

[原档提取器](../../../../projects/world-travel/scripts/wz_fsdb/import_mob_visual_slots.py)核对 `Mob.wz/5100004.img/info/skill/0` 的技能 124、等级 4、动作 1、`effectAfter=0`。施法身体 `skill1` 有 8 帧，首帧 170 ms，余下各 120 ms，合计 1010 ms。按 WT 的 20 ms 步进在 1020 ms 退出动作。

`Skill.wz/MobSkill.img/124/level/4` 的 `interval=50、time=15、prop=30`，范围为 (-300,-120) 至 (300,120)。本级只有 `affected`，无独立的施放者 `effect`。七帧各 100 ms，`repeat=1`，缺 `pos`。沿用[脚点定位](../../../../src/presentation/projection/effect-anchor.mjs)，按每帧的原点绘制，完整一轮 700 ms。

从 079 独立导出的七张四级 PNG 与 WT 旧包内同序的一级 PNG 逐字节相同。[构建时](../../../../projects/world-travel/scripts/test-hub/mob-visual-slots.mjs)各帧仍记录四级来源路径，各自复用 `124/1/affected/0..6` 图片键。一级 `8170000` 绑定的 50% 概率与 60 秒持续时间仍属于原施放者。

## 定点结果

[检查脚本](check-curse.mjs)在 `222010201、222010300、222010310` 三图均给一只三尾狐预置有效目标，使用实际技能调度、[出手判定](../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs)、[状态更新](../../../../projects/world-travel/systems/adventure-map/combat/map-combat-phases.mjs)和[玩家投影](../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs)。

- 首步开始 `skill1` 并设置 50 秒冷却。20 ms 释放时重新检查交集。测试玩家局部框为 (-3,-9) 至 (3,0)。水平脚点差 ±302 px 仍相交，±303 px 仅接边。垂直差 −119、128 px 相交，−120、129 px 仅接边。仅接边或切图等待时不释放，下一步不补发。
- 采用 30% 概率，种子 5 首次成功，种子 0 首次失败。成功后逐步投影 750 次，核对七帧循环及脚点跟随。14,980 ms 仍有效，15,000 ms 到期。重复释放不刷新且不再抽取。另用[局部用例](../../../../projects/world-travel/systems/adventure-map/test/m10-deep.test.mjs)隔离两种等级同一步申请、旧状态到期当步重新申请的情况。
- 用 `222010201` 的施放结果初始化[战斗状态](../../../../projects/world-travel/systems/adventure-map/combat/map-combat-runtime.mjs)。同图传送与切图提交失败均保留该状态。成功切至 `222010300` 时清除。

以上为 WT 选择与局部模拟结果。未验证 079 同版服务端施放概率、状态替换或清除时机，也未验证真机画面。

## 复现

从仓库根目录运行。这里用 r4 的三张旧图和独立提取的新增绑定做对照。对已带新槽的安装目录，只传该安装目录作为唯一参数，此时直接核验包内数据。

```powershell
python -B -X utf8 projects/world-travel/scripts/wz_fsdb/import_mob_visual_slots.py --wz-root source-assets/cms079 --parser-root .work/tools/wz-python --out .work/mob-fidelity-round5
node docs/acceptance/evidence/mob-fidelity/check-curse.mjs projects/world-travel/dist/mob-candidate-r4/wt .work/mob-fidelity-round5
node --test --test-name-pattern="^(curse levels share|deep curse stays|poison, curse and darkness)" projects/world-travel/systems/adventure-map/test/m10-deep.test.mjs
```
