import {BALROG_COUNTS, HP_DIVISORS, zakumHealth} from './encounters.mjs';
import {BOSS_DEFAULTS, CLOCK_PRESETS, PIANUS_PRESETS, FISH, PIANUS_MODES,
  clockStats, lifeStats, recoveryAmount} from './boss-presets.mjs';
import {defineAvatarSettings} from '../../../shared/game-settings/avatar-settings.mjs';
import {defineBasicMenu} from '../../../shared/game-settings/basic/page.mjs';
export {MARKET, SPEED_OPTIONS, JUMP_OPTIONS} from '../../../shared/game-settings/avatar-settings.mjs';

export const CHANNEL = 'boss.settings';
export const SETTINGS_KEY = 'adventure-island:boss-battle:settings:v1';

function hpDescription(divisor) {
  const percent = 100 / divisor;
  const rounded = Number(percent.toFixed(2));
  return '扎昆八臂和三阶段本体的生命值为原始值的' + (rounded === percent ? ' ' : '约 ') +
    rounded + '%。召唤物的生命值保持不变。';
}

const ratio = divisor => divisor === 1 ? '100%' : '1/' + divisor;
const modeOptions = {
  left: {label: '左鱼', description: '仅左侧鱼王出现，击败左鱼王后挑战成功。'},
  right: {label: '右鱼', description: '仅右侧鱼王出现，击败右鱼王后挑战成功。'},
  both: {label: '双鱼', description: '左右两条鱼王同时出现，击败全部鱼王后挑战成功。'},
};

export const bossFields = [
  {key: 'zakumHpDivisor', label: '扎昆血量', options: HP_DIVISORS.map(value => ({
    value, label: ratio(value),
    description: hpDescription(value),
  }))},
  {key: 'balrogCount', label: '蝙蝠魔数量',
    description: '设置开往天空之城的飞船遭遇袭击时，同时出现的蝙蝠魔数量。',
    options: BALROG_COUNTS.map(value => ({value, label: value + ' 只'}))},
  {key: 'clockHpPreset', label: '闹钟血量',
    description: '显示比例对应座钟血量。飞行本体和回血量按独立比例调整，时间球和水雷保持原值。',
    options: CLOCK_PRESETS.map(({value, hpDivisor}) => ({value, label: ratio(hpDivisor)}))},
  {key: 'pianusHpDivisor', label: '鱼王血量',
    description: '左右鱼王使用相同的血量和回血比例。单眼怪保持原始属性。',
    options: PIANUS_PRESETS.map(({hpDivisor}) => ({value: hpDivisor, label: ratio(hpDivisor)}))},
  {key: 'pianusMode', label: '鱼王出场方式',
    options: PIANUS_MODES.map(value => ({value, ...modeOptions[value]}))},
];

export const settings = defineAvatarSettings({
  tag: 'bb-settings', channel: CHANNEL, namespace: 'struct.BossBattleLoadouts',
  storageKey: SETTINGS_KEY, loadout: 'dragon-knight', extraFields: bossFields,
});
export const {fields, knownSettings, validSettings} = settings;
export const basicMenu = defineBasicMenu('bb-basic-menu', settings.channel, {key: 'boss-setting', label: 'BOSS 配置'});

// Standalone validation packages supply one fish. Only offer the installed side there.
function fixedSide(pianus) {
  const available = Object.keys(FISH).filter(side => pianus?.parts?.[FISH[side]]);
  return available.length === 1 ? available[0] : null;
}

export function createSettings({zakum, zakumHpDivisor, balrogCount, clock, pianus,
  clockHpPreset = BOSS_DEFAULTS.clockHpPreset, pianusHpDivisor = BOSS_DEFAULTS.pianusHpDivisor,
  pianusMode = BOSS_DEFAULTS.pianusMode}, restored) {
  const side = fixedSide(pianus);
  if (side) {
    pianusMode = side;
    restored = {...settings.knownSettings(restored), pianusMode};
  }
  return settings.createSettings({zakumHpDivisor, balrogCount, clockHpPreset, pianusHpDivisor, pianusMode},
    restored, {zakum, clock, pianus});
}

function healing({x, y}, caps) {
  return [x, x+y].map(raw => recoveryAmount(raw, caps).toLocaleString('en-US')).join('～');
}

function clockRows({parts, heal}, preset) {
  const stats = id => lifeStats(parts[id], clockStats(id, preset));
  const body = stats('8500001');
  return [
    {label: '时间球', value: stats('8500000').maxHP},
    {label: '座钟', value: body.maxHP},
    {label: '飞行本体', value: stats('8500002').maxHP},
    {label: '座钟每 5 秒回血', value: body.recovery},
    {label: '座钟技能治疗', value: healing(heal, preset)},
  ];
}

function fishRows({parts, heal}, preset) {
  const rows = [];
  let recovery;
  for (const [side,id] of Object.entries(FISH)) {
    if (!parts[id]) continue; // A dedicated development bundle contains only one fish.
    const stats = lifeStats(parts[id], preset);
    recovery = stats.recovery;
    rows.push({label: modeOptions[side].label + '王', value: stats.maxHP});
  }
  if (rows.length === 2) rows.push({label: '双鱼合计', value: rows[0].value + rows[1].value});
  return [...rows, {label: '每条鱼每 5 秒回血', value: recovery}, {label: '每次技能治疗', value: healing(heal, preset)}];
}

export function panelFields({zakum, clock, pianus}) {
  const side = fixedSide(pianus);
  const labels = ['八臂合计', '本体第一阶段', '本体第二阶段', '本体第三阶段'];
  const preview = {
    zakumHpDivisor: option => zakumHealth(zakum, option.value).map((value, i) => ({label: labels[i], value})),
    clockHpPreset: (_, i) => clockRows(clock, CLOCK_PRESETS[i]),
    pianusHpDivisor: (_, i) => fishRows(pianus, PIANUS_PRESETS[i]),
  };
  return bossFields.map(field => {
    if (field.key === 'pianusMode' && side) return {...field, options: field.options.filter(o => o.value === side)};
    const stats = preview[field.key];
    return !stats ? field : {...field,
      options: field.options.map((option, i) => ({...option, stats: stats(option, i)}))};
  });
}
