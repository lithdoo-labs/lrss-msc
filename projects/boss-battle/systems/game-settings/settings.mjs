import {BALROG_COUNTS, HP_DIVISORS, zakumHealth} from './encounters.mjs';

export const MARKET = '910000000';
export const CHANNEL = 'boss.settings';
export const SETTINGS_KEY = 'adventure-island:boss-battle:settings:v1';
export const SPEED_OPTIONS = [100, 110, 120, 130, 140];
export const JUMP_OPTIONS = [100, 105, 110, 115, 120, 123];

function movementField(key, label, values, description) {
  return {
    key, label, description: description + '当前版本仅预览和保存此项。',
    options: values.map(value => ({
      value, label: value + '%',
      stats: [
        {label: '默认值', value: values[0] + '%'},
        {label: '所选' + label, value: value + '%'},
        {label: '上限', value: values.at(-1) + '%'},
      ],
    })),
  };
}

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
  movementField('speed', '移动速度', SPEED_OPTIONS, '影响角色在地面行走和跳跃时的水平速度。'),
  movementField('jump', '跳跃力', JUMP_OPTIONS, '跳跃力越高，起跳速度越快，跳得越高。'),
  {key: 'zakumHpDivisor', label: '扎昆血量', options: HP_DIVISORS.map(value => ({
    value, label: value === 1 ? '100%' : '1/' + value,
    description: hpDescription(value),
  }))},
  {key: 'balrogCount', label: '蝙蝠魔数量',
    description: '设置开往天空之城的飞船遭遇袭击时，同时出现的蝙蝠魔数量。',
    options: BALROG_COUNTS.map(value => ({value, label: value + ' 只'}))},
];

export function panelFields(zakum) {
  const labels = ['八臂合计', '本体第一阶段', '本体第二阶段', '本体第三阶段'];
  return fields.map(field => field.key !== 'zakumHpDivisor' ? field : {...field,
    options: field.options.map(option => ({...option,
      stats: zakumHealth(zakum, option.value).map((value, i) => ({label: labels[i], value})),
    })),
  });
}

// Persist only known primitive values. Older builds may have saved a different set of presets.
export function knownSettings(values) {
  const choices = {};
  if (!values || typeof values !== 'object' || Array.isArray(values)) return choices;
  for (const {key, options} of fields) {
    if (Object.hasOwn(values, key) && options.some(option => option.value === values[key])) choices[key] = values[key];
  }
  return choices;
}

export function validSettings(values) {
  return Object.keys(knownSettings(values)).length === fields.length && Object.keys(values).length === fields.length;
}

// The map frame outlives each arena and dialog. Only committed arrivals change the active set.
export function createSettings({zakum, zakumHpDivisor, balrogCount}, restored) {
  let active = Object.freeze({loadout: 'dragon-knight', speed: 100, jump: 100, zakumHpDivisor, balrogCount});
  if (!validSettings(active)) throw new TypeError('Invalid default Boss Battle settings');
  let saved = Object.freeze({...active, ...knownSettings(restored)});
  function remember(values) {
    if (!validSettings(values)) throw new TypeError('Invalid Boss Battle settings');
    saved = Object.freeze({...values});
  }
  return {
    get active() { return active; },
    get saved() { return saved; },
    remember,
    panel(mapId) { return {market: mapId === MARKET, values: {...saved}, active: {...active}, zakum}; },
    save(mapId, values) {
      remember(values);
      if (mapId === MARKET) active = saved;
    },
    arrived(mapId) {
      if (mapId === MARKET) active = saved;
    },
  };
}
