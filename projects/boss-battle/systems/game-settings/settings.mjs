export const MARKET = '910000000';
export const CHANNEL = 'boss.settings';

function hpDescription(divisor) {
  const percent = 100 / divisor;
  const rounded = Number(percent.toFixed(2));
  return '扎昆八臂和三阶段本体的生命值为原始值的' + (rounded === percent ? ' ' : '约 ') +
    rounded + '%。召唤物的生命值保持不变。';
}

export const fields = [
  {key: 'loadout', label: '角色配置', options: [
    {value: 'dragon-knight', label: '龙骑士', description: '使用长枪作战，可施放枪连击、龙咆哮和突进等技能。'},
    {value: 'brawler', label: '拳手', description: '擅长近身连击，可在普通、超人变形和超级变身三种形态下使用不同技能。'},
  ]},
  {key: 'zakumHpDivisor', label: '扎昆血量', options: [500, 250, 100, 40, 12, 3, 1].map(value => ({
    value, label: value === 1 ? '100%' : '1/' + value,
    description: hpDescription(value),
  }))},
  {key: 'balrogCount', label: '蝙蝠魔数量',
    description: '设置开往天空之城的飞船遭遇袭击时，同时出现的蝙蝠魔数量。',
    options: [1, 2, 4, 8, 12].map(value => ({value, label: value + ' 只'}))},
];

export function validSettings(values) {
  return values != null && Object.keys(values).length === fields.length &&
    fields.every(({key, options}) => options.some(option => option.value === values[key]));
}

// The map frame outlives each arena and dialog. Only committed arrivals change the active set.
export function createSettings() {
  let active = Object.freeze({loadout: 'dragon-knight', zakumHpDivisor: 500, balrogCount: 2});
  let saved = active;
  return {
    get active() { return active; },
    panel(mapId) { return {market: mapId === MARKET, values: {...saved}, active: {...active}}; },
    save(mapId, values) {
      if (!validSettings(values)) throw new TypeError('Invalid Boss Battle settings');
      saved = Object.freeze({...values});
      if (mapId === MARKET) active = saved;
    },
    arrived(mapId) {
      if (mapId === MARKET) active = saved;
    },
  };
}
