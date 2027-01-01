# MSC 地图掉落与手动拾取

World Travel 和 Boss Battle 使用同一个[掉落模拟](../../src/simulation/drops/field-drops.mjs)和[显示投影](../../src/presentation/projection/field-drops.mjs)。正式地图没有预置掉落，普通击杀也不会额外生成物品。开启[独行客的敛财术](chief-bandit-plan.md)后，落叶斩和回旋斩的正伤段可以生成物品。没有金额、钱包、背包或拾取入账提示。

## 在自由市场试用

在仓库根目录使用项目原有的构建环境，确保已准备 CMS079 的 `Item.wz`、`Sound.wz` 等归档和 `WZ_PYTHON_CHECKOUT`。已有本版的两个安装包时直接运行最后一条命令。

```sh
npm run pwa:staging -- --cache-helios
npm run build --workspace boss-battle
npm run preview:drops
```

| 游戏 | 独立测试地址 |
|---|---|
| World Travel | [打开自由市场](http://127.0.0.1:4184/pwa/v2/world-travel/) |
| Boss Battle | [打开自由市场](http://127.0.0.1:4185/pwa/v2/boss-battle/) |

1. 进场后等约一秒，铜币、金币、钞票、金袋依次排在右侧。角色在出生点就能捡第一件。
2. 按键盘 **C** 或手柄 **West** 拾取，继续往右走到其余物品旁，分别松开并再按。拾取途中移动，物品会跟随角色。
3. 可在市场里换成独行客，已经捡走的物品不会补回。面朝右按 V，等动作结束再按 V，可引爆前方剩余财物。刷新页面可重新体验。测试摆放采用固定次序和 56 px 间距，方便分别观察四种外观。
4. WT 和 BB 有可解除的异常时，同一次按下只解除异常。没有异常、异常尚不可解除、异常恰好到期都允许拾取。这些组合分别由 [WT 战斗模拟](../../projects/world-travel/systems/adventure-map/test/map-combat-runtime.test.mjs#L1193)和 [BB 战斗宿主](../../tests/regression/drop-hosts.test.mjs#L195)覆盖。

[测试工具](../../tools/testing/drop-scenes.mjs)读取各自的安装包，把自由市场的摆放写入 `.work/drop-scenes` 下的副本。两个端口仅监听本机，不修改正式安装包或其存档。

## 接入地图逻辑

使用者决定物品类型和生成时点。四个外观 ID 按顺序为 `09000000` 到 `09000003`。一批物品共用起点，每件可以独立指定落点、出现延迟和归属。未指定落点时，按起点、右 25、左 25、右 50、左 50 的顺序查找平台。分开调用会各自从起点查找。以下调用展示外部逻辑如何生成一批物品并推进一个模拟步。

```js
import {createDropField, spawnDrops, stepDrops} from './src/simulation/drops/field-drops.mjs';

const field = spawnDrops(createDropField(), footholdCollisionPlan.segments, {
  source: {x:455, y:4},
  items: [{art:'09000000'}, {art:'09000003', delayMs:120}],
});
const next = stepDrops(field, 20, {player, pickup:westPressed && !canCleanse});
```

- 场景初始化可用 `enterDropField(plan, mapId, segments)` 读取 `plan.batches` 中匹配地图的批次。显式 `ground` 包含地面坐标 `x, y` 和 `layer, platform`。模式 1 抛出，2 直接落地，3 仅显示丢弃动画。
- 批次的 `intervalMs` 默认为 0。敛财术为每件指定实际落点，并把同一目标的抛出间隔设为 100 ms。首次抛出沿用 30 ms 运动采样时钟，后续按序号累加间隔。拾取和爆炸都使用各自的落点。
- `stepDrops` 返回候选 `field` 和 `events`。宿主在场景提交成功后接收状态与音效。一次新按下最多拾取一件，取先进入场景且符合归属、状态和距离的物品。拾取后立即退出候选集。换图时释放旧场景的物品。
- [两项技能](../../src/simulation/skills/meso-skills.mjs)共用场景时钟。金钱炸弹起手时把地面物品转成 `reserved`，保留浮动但禁止拾取。超过 655 ms 后进入 `exploding`，在先前记录的中心播放一组 510 ms 特效。每批只触发一次技能 Hit，不发拾取声。
- [079 提取器](../../projects/shared/field-drops/extract.py)将 16 帧原始像素放在一张共享图集上。每帧以自身半宽、半高居中，落点按首帧半高修正。出现时播放 `DropItem`，同场两次发声须间隔超过 300 ms。成功拾取独立播放 `PickUpItem`，触地、到期和空按均无声。

## 对照与回归

依据[第一阶段考证 D1–D6](msc-drops-research.md)。079 提供图像、声音和层级依据，运动和拾取按 062 与 OpenMS 对照结果实现。20 ms 游戏步保留 30 ms 运动采样的余数，同高零延迟样例在 40 ms 首显，1060 ms 起可拾取。700 ms 拾取动画根据当前身体高度与位置更新，420 ms 后开始淡出。

沿用报告中的推定项，包括首次可见起连续计帧、拾取范围左上闭右下开、飞行沿用落点层级、缺省查地形允许向上 85 px 和离线 180 秒清理。这些数值仍有待同版本实机资料验证。

- `npm run test:drops` 对照 301 条轨迹记录、16 帧像素和两个音频的校验值，并检查两个正式包的空白配置、提交失败重试和解除优先级。
- `npm run test:drops:browser` 用 Playwright 在两个测试副本中检查键盘、模拟手柄、职业切换和拾取效果。需先按项目要求安装 Chromium。
- `npm run test:migration` 覆盖换图成功清空、换图失败保留原物品及输入。
