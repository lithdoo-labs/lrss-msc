# 自由市场测试枢纽

> **2026-12-12 更新（WZ 源构建）：** `npm run pwa:staging`、`npm run pwa:bundle`、`npm run pwa:verify` 现已接入 `scripts/source-build/build.mjs`，直接从 Git LFS `source-assets/cms079/` 重新生成内容、M8.6/M8.7 staging 与自由市场测试枢纽包，不再要求本机存在冻结的 `.work/m87-dr07/final-v2/` 归档（冻结包本地入口仍以 `pwa:staging:frozen` / `pwa:verify:frozen` 保留）；详见 [WZ 源构建与 CI 管线](./WZ-SOURCE-CI-BUILD.md)。下文保留 2026-12-11 初版实施与历史验证记录。

2026-12-11。基于 M8.7 提交 `b695bf5245fac9d7f1d7a78985d2b8c6c0eadda0`，在 `codex/free-market-test-hub` 实施。初始地图为 `910000000`「自由市场入口」；最下排前三个门与现有城市入口固定双向联通，仍无 NPC 对话、仓库、商店、任务或脚本交互。历史 M8.7 验收包/记录和 LoomRealm 保持原身份。

## 1. 操作与连接

人物初始落在安全地面 `(455, 4)`，layer=4/platform=2，靠近1号门且不在触发框内。走到门前按 **Up**：

- **1号门 `in01 (520, 1)`** ↔ 天空之城 `200000000 / market00 (-1181, -462)`。
- **2号门 `in02 (673, 0)`** ↔ 雪域集市 `211000100 / market00 (-390, 94)`。
- **3号门 `in03 (827, 2)`** ↔ 水下世界 `230000000 / market01 (1511, 38)`。

城市端原位置、类型和外观保持，派生层将脚本入口变为明确目标，不执行market脚本或依赖上次进入位置。水下世界原 `market00 → 230000002/out01` 保持；雪域连接的是雪域集市，不是冰峰雪域。

自由市场左侧 `out00` 的逻辑、蓝色传送视觉、关联门物件及欢迎牌一并移除（原Obj源序38/41/42）。保留原WZ及导入源行，只在产品派生时移除；保留 `sp`、楼层 `up/dn` 和既有同图自动门。未发布22张市场房间，`in04～in22`继续禁用。

## 2. 启动身份与内容

启动仍读取 `struct.AdventureFieldPlan/bootstrap`，现在别名指向自由市场。新包另含123张地图的 `map<mapId>` 独立记录，童话村保留在 `map222000000`。Field记录总数124（123图＋1启动别名）。[记录键映射](../../systems/adventure-map/field-plan-keys.mjs)和[跨图读取](../../systems/adventure-map/portal-runtime-bridge.mjs)接收Frame最初读取到的地图ID，切图后不改变；旧包省略参数时保留旧童话村规则。真实Content读取测试验证非初始童话村不会误读自由市场。

[源导入](../../scripts/test-hub/import-source.py)复用现有CMS079地图转换器及导入器，校验Map/Npc/String源SHA。新增背景、地形、碰撞、Portal、两根梯绳及原尺寸PNG；三个现有Obj帧组只追加新行，旧行保留。源WZ不写入仓库或运行包。

原图11个NPC/11模板，其中10个新增；仅采用stand，沿用M8.7的FH投影、origin、UOL、缺delay=180ms、字体和局部Canvas规则。新TV `9250025`使用自身info坐标和既有135帧媒体/静态横幅。其String记录存在但name/func为空：源记录保留空字符串，运行计划显式转null，不绘制空名字底板。闭集目录扩为142模板/123图，既有132模板/122图全部保留。

空怪物v5计划继承原童话村空计划的战斗策略及资源域，环境/地形/碰撞取自自由市场，并固定独立摘要。NPC不作为怪物或碰撞体。源 `fieldLimit=232`保持，不另行清零或添加新的玩法限制解释。

背景原图有 **2493×340** PNG，超出现有2048边长Canvas限制。[分块工具](../../scripts/test-hub/derive-back.py)无损表示为1247×340和1246×340，修正原点后保持原位置、视差和顺序；原图仍保留。独立读回重建所有RGBA像素（含接缝），未缩放、丢像素或扩大上限。Back及入口物件调整仅发生于构建临时FSDB，原始地图行不改写。

[配置](../../content/test-hub/routes.json)与[采用摘要](../../content/test-hub/admission.json)固定源、NPC、Mob、Field、Back及联通配置字节。浏览器只读已发布计划/PNG，不读WZ或临时FSDB。

## 3. 构建与测试

常规命令已切换为完整测试枢纽包：

```powershell
npm run pwa:staging
npm run pwa:verify
npm run pwa:serve
```

打开 `http://127.0.0.1:4173/pwa/v3/world-travel/`。输出 `dist/staging/adventure-island`，使用实际installer、Service Worker及正式worker；预览仅绑定本机。`pwa:bundle` 只生成全量构建输入。详见[现行构建说明](../../README.md#全量构建与扩图)。

构建依赖本机已验收的 `.work/m87-dr07/final-v2/staging/installation-bundle.json`，固定SHA `0e01d7899b1f0e016ae00c40e509090b25803a241fc35a152f5561d933ede8b3`。它被Git忽略，换机器须恢复此归档；缺失时构建失败，不降回旧v4。新增地图/NPC源、派生数据和脚本均在本次工作区中可保存。

重新生成时，先用 `convert_cms.py --map-ids-file`仅转换910000000，再运行 `import-source.py`。随后顺序为 `derive-back.py`→`derive-mob.mjs`→`derive-field.mjs`→NPC permissions→三个classic构建→`pwa:staging`。复验：

```powershell
$env:TEST_HUB_BUNDLE='dist/staging/adventure-island/installation-bundle.json'
npm run test:test-hub
node scripts/test-hub/validate-pwa.mjs
```

## 4. 最终身份与验证

最终包6,245条Content、2个executable；安装计量 **201,374,158字节**，物理JSON269,078,660字节，两者口径不同。SHA `4b883739f8cf0ba044b4e2607ded5a9d09e68cbb707b580b54cc29fe44d7f295`；bundleId `loomrealm-pwa-sha256-2c85c0b049d997f4fd03487ef95be6185e3bfda0c965e7912982a485ba178640`；generation保持 `pwa-v1-792ab5ea3f1a688f7ef1248ed3d44812`。

- **123图/7,626组合**最终PNG资源并集通过；完整场景RGBA峰值134,919,500字节。NPC单图384张/48MiB、交接512张/64MiB，全局decoded256MiB/raw64MiB不变。技能成本在原战斗计划完全相等后继承已验收envelope，新空地图与空童话村对应资源域逐项相等；没有把普通Mob图片误计为技能域。
- **47项相关回归通过**；最终 **27项定向检查通过**，包含8项本次内容/记录键/像素/来源检查及NPC合同、注册、真实组件浏览器检查。
- 正式主循环 **88通过、0失败、1跳过**；跳过项是缺专用M8.6隔离交接包的历史夹具。两个旧夹具改为为非初始童话村提供独立记录。
- 最终PWA使用**未修改的staging脚本、worker、Content和真实时钟**，真实键盘完成三条城市往返、Retry和走到旧入口按Up不离图。首图11个NPC/新TV ready，无pageerror；截图核对出生、返回门和旧入口消失。
- `pwa:verify`核对当前production executable、8份classic、安装壳及预算；4项生成物`--check`通过。

机器记录：[FREE-MARKET-TEST-HUB-VERIFICATION.json](../references/FREE-MARKET-TEST-HUB-VERIFICATION.json)。完整报告、组合明细及截图在 `.work/test-hub`，未部署。历史M8.7记录不重写；其他系统本地字体条件和既有高DPR拒绝边界保留。
