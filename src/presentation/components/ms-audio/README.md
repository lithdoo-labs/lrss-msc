# MSC 音频组件

在产品的 presentation.json 加入 `ms-audio/ms-audio.browser.js`。每个游戏渲染域保留一个稳定的 `ms-audio-mixer` 根节点，把 `ms-audio` 作为它的直接子节点。切换场景时更新子节点的 key，保留混音器和已激活的 AudioContext。

```js
const root = {
  key: 'mixer', tag: 'ms-audio-mixer', attrs: {},
  data: {volume: 1, groups: {music: 1, effects: 1}},
  children: [
    {key: 'music:e1', tag: 'ms-audio', attrs: {group: 'music', loop: 'true'},
      data: {track: musicRef}, children: []},
    {key: 'player:e1', tag: 'ms-audio', attrs: {group: 'effects'},
      data: {clips: {use: skillRef}, maxVoices: 4}, children: []}
  ]
};
domain.emit({targetKey: 'player:e1', name: 'play', data: {clip: 'use', eventId: 'cast:1', volume: 1}});
```

## Worker 侧装配

`src/scene-audio.mjs` 的 `audioMixer`、`trackPlayer` 和 `clipPlayer` 只创建节点。用 `src/audio-event.mjs` 的 `playCue` 创建事件，业务提交后投递。两款产品共用 `src/spatial-gain.mjs` 的距离衰减。播放器身份和音频触发时机由产品决定。

World Travel 和 Boss Battle 都使用 `trackPlayer({key, track})` 创建背景音乐。默认的 `bgm` 分组会跟随同一渲染域内的 `ms-viewport-frame`。混音器与视口应为同级节点。视口用 `ms-scene-visibility` 发布画面可见比例，播放器将它乘到原音量上。全黑、加载或加载失败时暂停，画面淡入时恢复。复用同一播放器和曲目时保留播放位置。没有视口或需要独立播放时，传入 `followScene: false`。其他曲目分组可用 `followScene: true` 开启跟随。短音效不受影响。

长曲目可在 track 引用中提供有序的 `parts` 数组。每一段都是独立的普通声音引用，须按原曲字节顺序切分。播放器拼回整曲并验证外层 contentVersion 后才交给媒体元素。各段不能独立解码或再次分段。

## 播放约定

- 资源引用包含 `namespace`（`resource.Sound`）、`key`、`contentVersion`（SHA-256）和可选的 `databasePath`（默认 adventure）。输入格式为 MP3。
- 每个播放器选用 `track` 或 `clips`。前者随渲染状态恢复，使用媒体元素循环或单次播放。后者按内容版本共享解码结果，最后一个引用退出后释放。
- 混音器的 `data.volume`、`data.groups`、播放器的 `volume` 属性及单次事件的 `data.volume` 均为 0 到 1 的线性增益。总输出对超过 0.8 的峰值做软限幅，避免同步播放相同声音造成硬削波。
- `play` 需要命名片段和非空字符串事件 ID。在同一个播放器上，正在播放的 ID 和最近 256 个 ID 去重。指定正整数 `maxVoices` 后，超限时停止最早的实例。
- `stop` 按 `eventId` 停止单次音效。`stopAll` 结束当前实例并将曲目归零。`pause` 和 `resume` 暂停、恢复整个播放器。页面隐藏会清除短音效，恢复时只重启未手动暂停的音乐。
- 禁止自动播放或加载失败时，组件通过 `emitCustomEvent` 回报 `audio.blocked` 或 `audio.error`。音频受阻时，混音器在前台读取手柄按键和浏览器激活状态。按下实体按钮或将扳机按到底可重试音频上下文和背景音乐，解锁后停止轮询。不会吞掉游戏输入或补播受阻的战斗音效。不支持手柄激活的浏览器可触摸或按键盘重试。
- 游戏逻辑应在成功提交后使用 `domain.emit` 投递一次性事件。投递目标必须是当前渲染域中的存活节点。音频解码不参与地图就绪判定。

运行 `node tools/components/build.mjs` 更新浏览器文件，使用 `node --test src/presentation/components/ms-audio/test/audio.test.mjs` 检查生命周期和混音。
