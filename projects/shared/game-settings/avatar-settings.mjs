import {skillButtons as buttons} from '../../../src/presentation/settings/control-labels.mjs';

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
  {key: 'loadout', label: '职业', options: [
    {value: 'dragon-knight', label: '龙骑士', description: '使用长枪作战，可施放枪连击、龙咆哮和突进等技能。'},
    {value: 'brawler', label: '拳手', description: '超人变形、超级变身'},
    {value: 'ice-lightning', label: '冰雷巫师', description: '落雷枪、瞬间移动'},
    {value: 'fire-poison', label: '火毒巫师', description: '末日烈焰、瞬间移动'},
    {value: 'blaze-wizard', label: '炎术士', description: '火柱、瞬间移动'},
    {value: 'bishop', label: '主教', description: `${buttons.leftBumper} 圣箭术，${buttons.rightBumper} 群体治愈。${buttons.north} 召唤强化圣龙后，${buttons.leftBumper} 光芒飞箭，${buttons.rightBumper} 圣光。再按 ${buttons.north} 取消。${buttons.east} 快速移动。`},
    {value: 'archer', label: '神射手', description: `装备玄武弓。${buttons.leftBumper} 箭雨，${buttons.rightBumper} 箭扫射，${buttons.north} 飞龙冲击波。按住 ${buttons.east} 持续发射暴风箭雨，松开停止。`},
    {value: 'marksman', label: '箭神', description: `弩使用喇叭枪外观。${buttons.leftBumper} 升龙弩，${buttons.rightBumper} 寒冰箭，${buttons.north} 召唤或收回冰凤凰。按住 ${buttons.east} 蓄力，松开发射穿透箭，最多贯穿 6 个目标。`},
    {value: 'night-lord', label: '隐士', description: `装备龙之拳与月牙镖。${buttons.leftBumper} 三连环光击破，${buttons.rightBumper} 多重飞镖，贴身时用拳套刺击。${buttons.north} 开启或解除影分身，${buttons.east} 隐身，跳起后再按跳跃键二段跳。`},
    {value: 'chief-bandit', label: '侠盗', description: `按 ${buttons.east} 隐身，再按解除。前方攻击范围内有怪时施放暗杀。按 ${buttons.north} 开启敛财术，${buttons.leftBumper} 落叶斩和 ${buttons.rightBumper} 回旋斩命中时有机会掉落财物。再按 ${buttons.north} 结束敛财并引爆前方财物。`},
    {value: 'captain', label: '船长', description: `${buttons.leftBumper} 迷惑射击，${buttons.rightBumper} 三连射杀。按 ${buttons.east} 武装后，${buttons.leftBumper} 急速射，${buttons.rightBumper} 重量炮击。再按 ${buttons.east} 下船。按住 ${buttons.north} 蓄力，松开投弹，船上也能使用。`},
    {value: 'dawn-warrior', label: '魂骑士', description: `${buttons.leftBumper} 群体攻击，${buttons.rightBumper} 强力攻击，${buttons.east} 虎咆哮。${buttons.north} 开启常驻斗气，${buttons.leftBumper}/${buttons.rightBumper}/${buttons.east} 切换为灵魂之刃、轻舞飞扬、灵魂突刺。再按 ${buttons.north} 零球解除，有球释放恐慌后关闭。`},
    {value: 'paladin', label: '圣骑士', description: `单手钝器与盾牌。${buttons.leftBumper} 群体攻击，${buttons.rightBumper} 强力攻击。${buttons.north} 循环切换火、冰、雷、圣和解除。附魔后 ${buttons.leftBumper} 属性攻击，${buttons.rightBumper} 连环环破。按住 ${buttons.east} 蓄力，松开用磁石聚怪。`},
    {value: 'hero', label: '英雄', description: `双手斧。普通状态按 ${buttons.east} 切换终极斧，群体攻击和强力攻击有机会追加一击。${buttons.north} 开关斗气。斗气中 ${buttons.leftBumper} 气绝斧、${buttons.rightBumper} 狂乱之斧积攒斗气，${buttons.east} 消耗全部斗气施放稳如泰山。`},
    {value: 'striker', label: '奇袭者', description: '回马、贯骨击、能量爆破、鲨鱼波'},
  ].filter(({value}) => !loadouts || loadouts.includes(value))},
  movementField('speed', '移动速度', SPEED_OPTIONS, '影响角色在地面行走和跳跃时的水平速度。拳手变身后沿用所选移速。'),
  movementField('jump', '跳跃力', JUMP_OPTIONS, '跳跃力越高，跳得越高。拳手变身后沿用所选跳跃力。'),
];

export function validFieldValues(fields, values) {
  return values !== null && typeof values === 'object' && !Array.isArray(values) &&
    Object.keys(values).length === fields.length && fields.every(({key, options}) =>
      Object.hasOwn(values, key) && options.some(option => option.value === values[key]));
}

export function defineAvatarSettings({tag, channel, namespace, storageKey, loadout, loadouts, extraFields = []}) {
  const avatarFields = playerFields(loadouts);
  const fields = [...avatarFields, ...extraFields];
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
    return validFieldValues(fields, values);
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
  return Object.freeze({tag, channel, namespace, storageKey, avatarFields, fields, knownSettings, validSettings, createSettings});
}
