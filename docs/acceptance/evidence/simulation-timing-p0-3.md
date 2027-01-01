# #108 P0-3 World Travel 启动时钟

2027-01-02，Node v24.19.0。在包含 P0-1、P0-2 和既有未提交改动的工作区，以 [P0-1](simulation-timing-p0-1.md) 为基线，沿用 [P0-2](simulation-timing-p0-2.md) 的逐步比对方法。

## 配置边界

World Travel 的 PWA 构建读取产品根目录的 `simulation.json`。更改文件后需重新构建并启动。地图会话和无渲染宿主在初始化时确定时钟，缺省或显式 20ms 均使用同一冻结参数。恢复时禁止再次传入配置，包括 20ms。角色配置、战斗快照、NPC 快照和地图缓存不增加步长字段。

角色、技能、玩家与怪物攻击、受击反馈、地图和 NPC 共用启动时钟。现有怪物攻击内容按 20ms 量化，创建或恢复战斗地图时检查其与会话步长是否一致。保留技能内部 30ms 子步、原始动作时长、每步位移和追帧上限。其他模拟步长仍禁用。

## 比对结果

| 场景 | 结果 |
| --- | --- |
| P0-1 六次回调 | 缺省与显式 20ms 均匹配。245ms 回调执行 8 步、丢弃 4 步、保留 5ms，末次回调达到 300ms，恢复后达到 320ms |
| 逻辑宿主地图 200010000 往返 | 改造前、角色及宿主接入后、战斗及地图接入后、缺省参数回放，每轮 160/160 个查询状态均与基线一致 |
| NPC 地图 222000000 和 200000000 | 各 1250 步，第 622 步后保存并恢复。两张地图的逐步状态串联摘要均与改造前一致 |
| 玩家攻击与反馈 | 同一随机序列，显式配置在启动后被外部改为 30ms，与缺省配置对比 90/90 步一致，末步 1800ms |

逻辑宿主保持第 30 步离图，第 90 步恢复缓存。对 160 次 `JSON.stringify(host.query())` 依次累积的 SHA-256 仍为 `f2ee716004b14e5cf67c96d1e81f5fa52620289757dc0d0a9585cdbc71a02d1c`。

## 局部复核

以下命令在仓库根目录复核启动配置、短回调、暂停恢复和实际传送。

```sh
node --test --test-name-pattern="^Travel 20 ms baseline|^Travel rejects unsupported simulation timing|^real portals work in both directions|^active cooldowns and effects survive launcher pause" projects/world-travel/test/map-session-resume.test.mjs
```

长回放使用 `projects/world-travel/scripts/lrss/run-logical-host.mjs 200010000 --roundtrip` 的输入与地图切换逻辑，逐步记录状态。两产品地图 Worker 均通过内存打包检查。以上结果仅覆盖已验证的模拟路径，不判断真机走动流畅度。
