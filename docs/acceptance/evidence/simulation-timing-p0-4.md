# #108 P0-4 Boss Battle 启动时钟

2027-01-02，Node v24.19.0。复用 [P0-1](simulation-timing-p0-1.md) 的 Boss Battle 安装包和输入，在同一工作区分阶段对照 [P0-2](simulation-timing-p0-2.md) 记录的逐步状态。

## 配置与兼容性

打包时读取产品根目录的 `simulation.json`，修改后需重新构建并启动。新会话只接受缺省或显式 20ms。地图宿主从玩家 Handler 获取冻结时钟，转场及换装沿用原会话。启动后改写原配置不影响模拟。暂停恢复时再次传入 20ms 或 30ms 均被拒绝，正常恢复后继续原时钟。

移动、掉落、净化、技能、Boss 与怪物推进、弹道、伤害数字和依赖模拟步的特效共用该时钟。保留原有每批 8 步上限、技能及掉落的独立子步、地面速度除法和飞行中点积分。时钟不写入快照。

## 逐步对照

| 阶段 | P0-1 时间塔回放 | 补充战斗回放 |
| --- | ---: | ---: |
| 宿主及技能接入后 | 58/58 | 400/400 |
| Boss 战斗及特效接入后 | 58/58 | 400/400 |
| 显式 20ms 启动 | 58/58 | 400/400 |

- 自由市场的六次回调在缺省及显式 20ms 下均与 P0-1 一致。245ms 回调执行 8 步、丢弃 4 步，余量 5ms。暂停前累计 300ms，恢复后的第一步达到 320ms。
- 时间塔使用 `enterTower('dragon-knight',42)`。按原始 12 次回调及拆成单步两种方式执行，末步角色和 Boss 均为 1160ms，脚点为 (−762.181, −386)。两种方式的回调摘要均为 `880d12f091c474352355bc68a876448d43969a05e440c742586ba2a9b61ae7df`。
- 时间塔目标在 3700ms 才出现。另用相同职业和种子，把 `climbToOrb` 拆成单步执行 216 步，再按住左肩键 184 步，仅第一步发送按下事件。首次命中为 4800ms，8000ms 时目标剩余 2961 HP。逐步对 `{movement,boss,incoming,action,elapsedMs,skills,drops,requests}` 的 JSON 取 SHA-256，再对十六进制摘要数组的 JSON 取 SHA-256，结果为 `f5b92e4f62a73f251ef727bb6823818afd280b1b9fd0483f3a03a2552e6f8b6e`。
- 模块对照另覆盖 338 个怪物运动样本和 405 步冰雷召唤、驱散状态，均与改造前一致。

## 局部复核

在仓库根目录执行以下命令复核短回调和 12 次回调基线。

```sh
node --test --test-name-pattern="^Boss Battle 20 ms baseline|^Boss Battle rejects unsupported|^Time Tower matches the 12-callback" projects/boss-battle/test/map-session-resume.test.mjs projects/boss-battle/test/clock.test.mjs
```

原安装包的 SHA-256 为 `e874e674626c2ab80cb38c9bb2731454683bc0ac001445a0c42c99e34fb071b9`。该包缺少祭坛怪物 8800005 的 `ornaments.attack1`，火焰粒子测试首次运行未得到特效节点。仅该例改用本地 `projects/boss-battle/.work/restoration/final-bundle.json`，通过 `BB_EFFECTS_BUNDLE` 指定后通过。补充包 SHA-256 为 `41e086b2199dab96ac851366c3098819f2ca7c335f82e16653af90de6a1208ba`，未替换原安装包。

本次验证覆盖模拟行为和地图 Worker 内存打包。未运行全量测试，未测量真机画面流畅度。
