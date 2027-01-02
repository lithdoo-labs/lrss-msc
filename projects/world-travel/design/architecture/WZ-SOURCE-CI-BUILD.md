# WZ 源构建与 CI 管线

2026-12-12。经仓库所有者明确授权，CMS079 原始 WZ 存档通过 Git LFS 存储在 `source-assets/cms079/`（清单 `source-assets/cms079/manifest.json`），成为 Adventure Island 唯一的正式构建输入；CI 与本地常规构建不再依赖任何冻结的 `.work/` 安装包。

## 1. 输入与固定依赖

- **WZ 原始存档**由 `source-assets/cms079/manifest.json` 固定大小与 SHA-256。所需档案见 [CI](../../../../.github/workflows/pwa-ci.yml)。原始 WZ 不进入安装包。
- **解析器**：`Leonana69/wz-python` 固定提交 `79344c95774a911adf93a4d43c67e5fc51fa6e76`。`scripts/source-build/parser-view.mjs` 在隔离目录物化 23 个解析器源文件并按 `scripts/source-build/reviewed-pins.json` 恢复已审阅字节身份。
- **Python 依赖**：Python 3.12 + `scripts/source-build/requirements.lock`（固定 `pillow==12.3.0`、`numpy`、`pycryptodome`）。Pillow 12.3.0 编译期使用 `zlib-ng 2.3.3`（`ZLIB_COMPAT=ON`），Windows wheel 静态内嵌该库，而 manylinux `auditwheel` 依规范剥离 `libz.so.1` 使 Linux 运行期落回宿主经典 `zlib`。Linux CI 编译同一固定提交的 `zlib-ng 2.3.3`（`12731092`）并通过 `LD_PRELOAD` 提供给源生成阶段，使 PNG 保持逐字节一致，不放宽 PNG 字节准入门禁。
- **LoomRealm 框架**：固定于 `HEAD:loom-realm` gitlink（`069ae58ec8ce11bbbc15a10ad9919d8c0d395d59`）。

## 2. 跨平台源视图与换行符处理

历史里程碑记录曾在不同系统签出下固定文本文件的 SHA-256（部分为 CRLF，部分为 LF，而 Git 仓库按 LF 存储）。为在 Linux CI 与 Windows 本地获得一致且严格的结果，构建不改写工作区文件，也不对差异降级放行：

1. `scripts/source-build/source-view.mjs` 在 `.work/source-build/view` 构建隔离源视图：仅当某文本文件的原字节、LF 变体或 CRLF 变体**精确命中**已审阅 SHA-256（`design/references/FORMAL-FSDB-FILE-IDENTITY.json` 与 `scripts/source-build/reviewed-pins.json`）时恢复该审阅字节；其余文本统一为 LF。任何真实内容改动仍立即失败。
2. 正式 FSDB 视图（`formal/[FSDB]adventure`）与带自由市场追加行的内容树同时建立；6,310 份正式文件整树身份固定为 `a2b5f9457ac3cc1ad974b7f6eca0e447a2cc56045f1a3a24ce23528a473ddc3f`，仅允许 `map.obj.acc1/connect/signboard.jsonl` 作为已记录的追加扩展。

## 3. 从 WZ 重新生成与准入核对

`scripts/source-build/generate.py` 不读取仓库已提交的 `content/`，完全从 WZ 存档按历史发布顺序重新生成：

1. `content` 阶段：123 图 CMS 切片 → Avatar → Field（13 图走廊 + 其余 109 图）→ Mob 全量 → M8.1 Skill/Morph/Effect → M8.3 接触修复与入伤字形 → M8.4 出伤字形 → M8.5 ordinary-only → 自由市场 910000000 地图导入 → 自由市场 NPC 源与无损背景分块。
2. `scripts/source-build/admit.mjs` 将生成树与已审阅内容逐文件比对：
   - 精确字节匹配或仅换行符差异：直接采用 WZ 生成字节；
   - `.jsonl` 仅行顺序不同：记录于报告并保留审阅顺序；
   - 明确登记的手工维护 / 审阅差异项（`HAND_MAINTAINED`、`REVIEWED_ONLY` 及 20 条旧导入器 `info` 嵌套 `null` 结构化特例）：逐项记录于报告；
   - PNG 字节不一致一律失败（像素等价仅作诊断，不放行）；任何未登记差异或范围外文件立即失败。
3. 使用准入后的 WZ 字节重新规划源视图，必须与种子源视图的整树摘要完全一致。
4. `stages` 阶段：从 WZ 存档重新生成 M8.6 DR-01 MobSkill staging 与 M8.7 DR-01 原始 NPC staging。

## 4. 完整安装包组合、M8.7 双路线校验与预算门

`scripts/source-build/build.mjs` 从隔离源视图依次构建：

1. **M8.5 v4 基础包**：由 `scripts/pwa/build-installation-bundle.mjs` 从源视图生成。
2. **M8.6 完整技能候选与包**：由重新生成的 DR-01 技能 staging 与源视图编译，产出 `M86_DR02_CANDIDATE`、`M86_COMPLETE_CANDIDATE` 与 `M86_HANDOFF_BUNDLE`。
3. **M8.7 派生与双路线校验**：
   - **历史整包路线（默认）**：`deriveNpcContent` / `verifyNpcContent` 仍要求嵌入式 M8.6 包精确命中冻结历史包 SHA，保持原有历史验收语义不变；
   - **源构建路线（`{ sourceBaseline: { completeCandidate, m85BaseText } }`）**：通过 `scripts/source-build/m86-baseline.mjs` 证明嵌入式 M8.6 包就是本次构建由已验证的 `completeCandidate` 与 `m85BaseText` 组合而成，并由独立子进程调用 `scripts/m87/build-content.mjs --verify --source` 验证序列化字节。
4. **M8.7 整包与成本门**：重新打包当前生产 `subsystems/adventure-map.mjs` 与经典脚本，校验 122 图 / 7,503 双图资源闭包与 `design/references/M8.6-DR07-FINAL.json`（提交态基准，不依赖 `.work/` 历史报告）。
5. **完整地图与 PWA staging** 合并全部区域，按[源清单](../../scripts/m11/scope.mjs)核验地图 ID，比较两次组装的内容摘要后，复验 `dist/staging/adventure-island`。对 N 张地图核算 N × (N + 1) / 2 个地图组合的预算。
6. **测试夹具导出**：产出 `.work/source-build/out/source-build.json` 与全套环境变量夹具（`scripts/source-build/test-env.mjs`），供根测试与 M8.6 / M8.7 / 自由市场定向测试在零跳过门禁下执行。

## 5. 常用命令

```bash
# 本地或 CI：指向固定提交的 wz-python 签出目录
export WZ_PYTHON_CHECKOUT=/path/to/wz-python

npm run pwa:staging       # 完整从 WZ 生成、准入、构建、staging、验证与成本核算
npm run pwa:verify        # 对当前 dist/staging/adventure-island 复验安装壳、流场与成本
node scripts/source-build/test-env.mjs    # 输出测试夹具环境变量（NAME=PATH）
npm run pwa:serve         # 本地预览 http://127.0.0.1:4173/pwa/v3/world-travel/
```

所有命令均使用完整地图源。安装载荷清单及二进制块应一同保留，详见[发布说明](../../../../delivery/README.md)。
