export const MARKET = '910000000';
export const SPEED_OPTIONS = [100, 110, 120, 130, 140];
export const JUMP_OPTIONS = [100, 105, 110, 115, 120, 123];

function movementField(key, label, values, description) {
  return {
    key, label, description,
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

const playerFields = (loadouts) => [
  {key: 'loadout', label: '角色配置', options: [
    {value: 'dragon-knight', label: '龙骑士', description: '使用长枪作战，可施放枪连击、龙咆哮和突进等技能。'},
    {value: 'brawler', label: '拳手', description: '擅长近身连击，可在普通、超人变形和超级变身三种形态下使用不同技能。'},
    {value: 'ice-lightning', label: '冰雷巫师', description: '落雷枪、瞬间移动'},
    {value: 'fire-poison', label: '火毒巫师', description: '末日烈焰、瞬间移动'},
    {value: 'blaze-wizard', label: '炎术士', description: '火柱、瞬间移动'},
    {value: 'night-lord', label: '隐士', description: '装备龙之拳与月牙镖。Q 三连环光击破，E 多重飞镖，贴身时用拳套刺击。V 影分身，X 隐身，跳起后再按 Z 二段跳。'},
    {value: 'chief-bandit', label: '独行客', description: '按 V 开启敛财术，落叶斩和回旋斩命中时有机会掉落财物。再按 V 施放金钱炸弹，结束敛财并引爆前方已落地的财物。没有财物时只显示施法特效。'},
  ].filter(({value}) => !loadouts || loadouts.includes(value))},
  movementField('speed', '移动速度', SPEED_OPTIONS, '影响角色在地面行走和跳跃时的水平速度。拳手变身后沿用所选移速。'),
  movementField('jump', '跳跃力', JUMP_OPTIONS, '跳跃力越高，跳得越高。拳手变身后沿用所选跳跃力。'),
];

export function defineAvatarSettings({tag, channel, namespace, storageKey, loadout, loadouts, extraFields = []}) {
  const fields = [...playerFields(loadouts), ...extraFields];
  // Persist only known primitive values. Older builds may have saved a different set of presets.
  function knownSettings(values) {
    const choices = {};
    if (!values || typeof values !== 'object' || Array.isArray(values)) return choices;
    for (const {key, options} of fields) {
      if (Object.hasOwn(values, key) && options.some(option => option.value === values[key])) choices[key] = values[key];
    }
    return choices;
  }

  function validSettings(values) {
    return Object.keys(knownSettings(values)).length === fields.length && Object.keys(values).length === fields.length;
  }

  // The map session outlives each arena and dialog. Only committed arrivals change the active set.
  function createSettings(defaults, restored, details = {}) {
    let active = Object.freeze({loadout, speed: 100, jump: 100, ...defaults});
    if (!validSettings(active)) throw new TypeError('Invalid default game settings');
    let saved = Object.freeze({...active, ...knownSettings(restored)});
    function remember(values) {
      if (!validSettings(values)) throw new TypeError('Invalid game settings');
      saved = Object.freeze({...values});
    }
    return {
      get active() { return active; },
      get saved() { return saved; },
      remember,
      panel(mapId) { return {market: mapId === MARKET, values: {...saved}, active: {...active}, ...details}; },
      save(mapId, values) {
        remember(values);
        if (mapId === MARKET) active = saved;
      },
      arrived(mapId) {
        if (mapId === MARKET) active = saved;
      },
    };
  }
  return Object.freeze({tag, channel, namespace, storageKey, fields, knownSettings, validSettings, createSettings});
}
