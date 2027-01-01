# #108 P0-2 调度、移动与接触基线复核

2027-01-02，在包含 P0-1 及其他未提交改动的同一工作区内，先复现 [P0-1 的两条回放](simulation-timing-p0-1.md)，再记录每一步的状态摘要。接入会话时间参数后，用相同输入对比缺省与显式 20ms。下表按单次回放计数。

| 场景 | 每次比对的内容 | 缺省一致 | 显式 20ms 一致 |
| --- | --- | ---: | ---: |
| World Travel | 第 30 步离图、第 90 步恢复缓存，逐步比较 `host.query()` | 160/160 | 160/160 |
| Boss Battle | 逐步比较角色、Boss、受击、动作及技能状态 | 58/58 | 58/58 |
| 移动内核 | 40 步水中移动、陆地和水中各 45 步攀爬及脱绳后移动、两次外力结果 | 132/132 | 132/132 |
| 接触内核 | 受击、换身、传送、切图、事件序号同步、1500ms 再次结算及警戒到期 | 251/251 | 251/251 |

两个产品的原始回放摘要均与 P0-1 相同。Boss Battle 另将每批拆成单步，只在首步传跳跃边沿。拆分前后均通过原 12 次回调的检查，末步角色与 Boss 时钟均为 1160ms。拆分时对 `{movement,boss,incoming,action,elapsedMs,skills}` 逐步取样。

每次取样对 `JSON.stringify` 的结果计算 SHA-256。按顺序拼接每步的小写十六进制摘要，再计算 SHA-256，得到 World Travel 的 `2f02324431e13390265b20b777b9127266629150a863657faaf52efc4d46c0ee` 和 Boss Battle 的 `8e9f59a6de611e856a94cd2ec719fecea631c40c45bd8f4320d46cc123a56970`。两个内核的基线保存在[定向测试](../../../projects/world-travel/systems/adventure-map/test/simulation-timing-kernels.test.mjs)中。

## 局部复核

在仓库根目录运行以下命令可复核内核和两产品的六次短回调基线。Boss Battle 读取 P0-1 使用的本地安装包。

```sh
node --test projects/world-travel/systems/adventure-map/test/simulation-timing-kernels.test.mjs
node --test --test-name-pattern="20 ms baseline|rejects unsupported simulation timing" projects/world-travel/test/map-session-resume.test.mjs projects/boss-battle/test/map-session-resume.test.mjs
```

本阶段保留每批 8 步上限、跨段余时截断、坐标精度和每步攀爬距离。接触时钟随会话保留，不进入快照。产品技能、怪物行为与表现层仍有独立计时，其他模拟步长保持禁用。以上比对只覆盖模拟行为，未测量真机画面流畅度。
