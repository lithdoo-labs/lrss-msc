# #108 P0-1 模拟步长与行为基线

2027-01-02，Node v24.19.0。改造前基线取自以 `9efdcadf8` 为 HEAD 的本地工作区，包含当时尚未提交的产品改动。以下结果仅覆盖列出的场景。

## 配置约定

[World Travel](../../../projects/world-travel/simulation.json) 和 [Boss Battle](../../../projects/boss-battle/simulation.json) 各自读取产品根目录下的 `simulation.json`。当前唯一有效的显式配置是 `{"fixedStepMs":20}`。文件缺省时也使用 20ms。拼写错误、额外字段、字符串、小数和其他步长会导致构建失败。

PWA 构建时读取配置。默认值沿用原始 Game Entry 文本，包括空的初始输入。WT 的隔离构建将配置文件纳入输入摘要。直接启动的地图会话支持 `initial.input.simulation`，WT 无渲染宿主支持 `initial.simulation`。二者使用相同的 MSC 校验。恢复会话时拒绝再次传入步长，原会话仍可正常恢复。

配置不写入角色设置、地图数据或战斗快照。本阶段保持 4ms 轮询、每批最多 8 步和原有超额丢弃策略。其他步长仍需完成移动、战斗、内容计时和快照的适配。

## 两个产品的会话基线

在改动前用现有会话测试夹具记录六次定时器回调。缺省参数和显式 20ms 均与以下基线一致。第四次回调前按跳跃，第五次执行 8 步、丢弃 4 步、保留 5ms。

| 回调增量（ms） | 60 | 19 | 1 | 40 | 245 | 15 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 累计模拟步数 | 3 | 3 | 4 | 6 | 14 | 15 |
| 模拟时钟（ms） | 60 | 60 | 80 | 120 | 280 | 300 |
| WT 脚点 Y | 303 | 303 | 303 | 282.4 | 232 | 229.3 |
| BB 脚点 Y | 4 | 4 | 4 | −16.6 | −67 | −69.7 |

局部复核命令在仓库根目录运行。BB 夹具读取已有的安装包。

```sh
node --test --test-name-pattern="20 ms baseline|rejects unsupported simulation timing" projects/world-travel/test/map-session-resume.test.mjs projects/boss-battle/test/map-session-resume.test.mjs
```

## 长回放

- WT 使用 `projects/world-travel/scripts/lrss/run-logical-host.mjs 200010000 --roundtrip` 的 160 步逻辑，逐步对 `JSON.stringify(host.query())` 累积 SHA-256。第 30 步离图，第 90 步恢复原图缓存。改造前、缺省和显式 20ms 的摘要均为 `f2ee716004b14e5cf67c96d1e81f5fa52620289757dc0d0a9585cdbc71a02d1c`。
- BB 使用 `test/clock-fixture.mjs` 的 `enterTower('dragon-knight',42)`。按 160、19、1、80、105、55、80、240、20、160、160、160ms 调度，第二到第八次按右，第六次按跳跃。每次调度记录增量、执行数、丢弃数、余量、角色步号、角色时间、Boss 时间、受击步号、X、Y、VX、VY、动作名、动作时间，对全部行的 JSON 数组取 SHA-256。三次摘要均为 `880d12f091c474352355bc68a876448d43969a05e440c742586ba2a9b61ae7df`。末步角色与 Boss 均为 1160ms。所用安装包 SHA-256 为 `e874e674626c2ab80cb38c9bb2731454683bc0ac001445a0c42c99e34fb071b9`。

这些回放验证模拟行为。未测量真机画面、输入延迟或 GC，不能据此判断走动卡顿是否改善。
