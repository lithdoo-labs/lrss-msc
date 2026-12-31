// Fixed display order for World Travel regions, also used to break initial selection ties.
export const mapTabs = Object.freeze([
  {id: 'WorldMap020', name: '冰峰雪域'},
  {id: 'WorldMap030', name: '时间停止之湖'},
  {id: 'WorldMap031', name: '时间塔最底层'},
  {id: 'WorldMap040', name: '水下世界'},
].map(Object.freeze));

export const allMapTabs = Object.freeze([
  ...mapTabs,
  {id: 'WorldMap010', name: '金银岛'},
  {id: 'WorldMap011', name: '诺特勒斯号'},
  {id: 'WorldMap012', name: '林中之城与地下区域'},
].map(Object.freeze));
