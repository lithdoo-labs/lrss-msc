# 角色补充素材

这里保存两个项目共用、CMS079 缺少的角色部件。构建直接读取这里的文件，无需安装怀旧服客户端或 UnityPy。原有 CMS079 归档保持不变。

| 部件 | 职业 | 类型 | 怀旧服名称 | 动作目录 | 图层及图标引用 | 独立 PNG |
| --- | --- | --- | --- | ---: | ---: | ---: |
| [01051864](01051864/look.json) | 冰雷巫师 | 套服 | 勘探队套裙 | 33 | 188 | 161 |
| [01004829](01004829/look.json) | 炎术士 | 帽子 | 红贝雷帽 | 35 | 99 | 3 |
| [00064070](00064070/look.json) | 龙骑士 | 发型 | — | 35 | 1364 | 7 |

套服和帽子的名称来自[冒险岛小册子纸娃娃 4.0](https://mxd.dvg.cn/zhiwawa_v4/) 的「MXDC-怀旧服」装备搜索结果。动作、位置和像素均取自用户提供的怀旧服导出文件。动作目录数不含 info，帽子和发型包括 default、backDefault。

每件部件使用八位 ID 作为目录名，包含按仓库 Look 格式转换的动作树 `look.json` 和相对该目录的 PNG。保留 info、图标、全部动作与帧、图层、origin、map、z 及尺寸。resource 是不带 .png 的相对路径。已展开动作引用和图标内链。套服有 4 个图层复用图片且锚点不同，分别保留各自的 origin。

[清单](manifest.json) 的 files 字段为文件相对路径到 SHA-256 的映射，包含 look.json。共享构建检查文件、图像尺寸、引用和装备槽位，再选取当前使用的动作。缺件或校验失败会中断构建。

## 重新导入

在仓库根目录执行 `python source-assets/avatar-supplements/import_parts.py <导出目录>`。已验证 UnityPy 1.25.4 和 Pillow 13.0.0。脚本只从指定的两个 bundle 读取以下记录，其中部件路径为 `Longcoat/01051864`、`Cap/01004829` 和 `Hair/00064070`。

- `Assets/WzAssets/Json/Character/<部件路径>.wzjson` 提供 WZJS v6 动作树。
- `Assets/WzAssets/SpriteSheet/CN/Character/<部件路径>.asset` 和同名 `_0.png` 提供索引和纹理。

导入时检查动作树与图集引用集合一致、每个引用匹配目标图片、矩形未越界、图集 pivot 与动作树 origin 一致。重新导入同一份数据后，清单中的文件哈希应保持不变。
