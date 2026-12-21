# R07、R08 动作时钟与再次施放

[证据](../../../shared/avatar-presets/dragon-knight/evidence.json)中 `bodyFrames` 保留有符号延迟。以下数值均为 CMS079-WZ，单位 ms。绝对值之和仅供原始帧预览。

| 动作 | 原始 delay | 合计 | 引用 |
|---|---|---:|---|
| swingP1、swingP2 | 300, 150, 350 | 800 | 直接图层 |
| burster1 | -300, -300, 150, 150 | 900 | stabT1、stabTF |
| burster2 | -300, -300, 150, 150, 150 | 1050 | 额外使用 stabT2 第 2 帧 |
| alert3 | -500, -500, 500 | 1500 | alert 0 至 2 |
| rush | 100, 500 | 600 | stabT1 第 0、2 帧 |

- R07。武器 attackSpeed 为 7。OpenMS `combat/weapon-usage.js` 的 weaponActionDuration 逐帧截断 `(attackDelay ?? delay) × (speed + 10) / 16`，weaponActionRelease 另以别名动作的 preAction 比例或直接动作的最后一帧推导释放时刻。079 的负号消费点、属性修正及取整顺序仍待验证。不得把前两帧负号抹去再推导命中时刻。
- R08。062 `chunk_001ea.c` 的 007A9287 至 007A92FF 对这四个 ID 都落到返回零的默认分支。函数只给出附加值，调用方另有分派、动作时长和[突进的时间检查](SKILL-RUSH-MOVEMENT.md)。OpenMS `combat/offline-field.js` 分开检查 attackReleaseMs 和 attackDurationMs。079 再施放时间仍待追踪，不能沿用 World Travel 变身技能的固定速度或额外时长。

验证时分别记录动作起点、第一帧可命中、每段结算、最后身体帧、尾效结束、首次再次成功施放。用两种已知速度比较逐帧取整与总长取整。
