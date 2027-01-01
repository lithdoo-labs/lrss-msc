# P15、P17　r9 到 r10 的升级、离线存储与地图缓存

[延续 r9](r9-offline.md)。本轮分开验证候选包的完整性、浏览器存储模块和运行中的地图缓存。三项均为定向检查。只读两个版本的本地包，未使用真实玩家资料。

## 一、三个产品的包和索引

[包检查](check-r9-offline.mjs)增加 `--r10`，默认仍取 r8 与 r9。r10 的业务代码和部分数据有变化，PWA 外壳仍相同。[外壳代际](../../../../frameworks/loom-realm/apps/pwa/scripts/build-identity.mjs)由启动脚本等产物生成，[包标识](../../../../frameworks/loom-realm/apps/pwa/src/offline-format.mjs)还取决于安装索引。相同代际时额外比较 generation.json 全部成员，要求索引摘要、包标识均改变且发布序号前进。用旧启动清单配新索引、用旧索引配新清单和跨产品混用均被拒绝。冷、热两条读取路径的发行信息一致。

| 本地候选 | 复用包数 | 新包数 | 新包字节 | 包字节总数 |
|---|---:|---:|---:|---:|
| WT | 123 | 1 | 2,034,406 | 358,016,400 |
| WT 含 M11 | 169 | 1 | 2,034,406 | 542,712,308 |
| BB | 31 | 2 | 3,631,849 | 102,812,850 |

按包内容摘要计算，未计索引、启动文件或网络开销。整包检查使用进程内文件和锁替身。对每个产品都故意破坏一个等长包、写入错误版本、在 32 字节处打断写入并验证修复。等长损坏不能依靠缺少字节数发现，必须由包摘要判定。

## 二、隔离 Chromium 中的两个存储模块

[存储探针](check-r10-storage.mjs)在 Chromium 159.0.4402.78 中分别装入 [pack-store](../../../../frameworks/loom-realm/apps/pwa/src/pack-store.ts) 与 [installation-store](../../../../frameworks/loom-realm/apps/pwa/src/installation-store.ts)。三个独立临时上下文只提供空白页面、模块、测试清单和本地样本，拦截所有请求，禁用 Service Worker。每个版本取实际地图可执行包和一个两版共用的 PNG 包。清单与安装标识为测试构造。可执行内容只校验字节。

| 产品 | 解码样本 |
|---|---|
| WT | mob/2130100/die1/0 |
| WT 含 M11 | mob/2230108/attack1/hit/0 |
| BB | mob/6130104/die1/0 |

1. 同一包并发两次写入，通过浏览器 Web Locks 得到一次下载、一次复用。
2. 旧记录发布后，新包写入 32 字节时主动中断。未提交的新资源对读取器不可见。旧记录可从 IndexedDB 读取，OPFS 内的图像能解码。重试只缺新可执行包。
3. 用错误的暂存代次提交被拒，正确代次提交后读到匹配的可执行索引和图像。关闭页面，在同一临时上下文新建页面，再读两版并核对范围摘要。
4. 清理旧安装后，旧版独占包移除，共用 PNG 仍可用。仅在临时上下文移除共用包，识别缺失后重取、重校验、再解码。

## 三、非活动地图缓存

[四图跨版探针](check-r10-cache.mjs)从 Git 读取 `76cd12cc9` 的 WT 相关模块，在内存中生成 r9 计划和快照，并与 r10 对比。对照图 103000104 的标识不变，命中缓存，恢复后重新导出一致。230010000、105090900、211040101 分别包含缺帧身体、普通特效或召唤，派生计划标识已改变。[缓存](../../../../projects/world-travel/systems/adventure-map/map/map-state-cache.mjs)返回 incompatible，直接恢复旧快照也被拒绝。重入时走新建地图分支。这里验证的是进程内非活动地图的隔离，不承诺跨版本保留旧地图怪物进度。飞行组下标兼容性的独立试验见[运动记录](r10-motion.md)。

## 仍待实机验收

真实安装器和 Service Worker 切换、设备断网重启、清站点数据后的冷启动、持久化玩家存档迁移、存储配额与长期内存都未验证。浏览器内验证的是存储接口，无游戏流程、整站安装、E2E 或线上发布。

```powershell
$d='docs/acceptance/evidence/mob-fidelity'
node --max-old-space-size=4200 "$d/check-r9-offline.mjs" --r10
node "$d/check-r10-storage.mjs"
node --max-old-space-size=4400 "$d/check-r10-cache.mjs"
```
