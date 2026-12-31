import {BALROG_COUNTS, HP_DIVISORS, zakumHealth} from './encounters.mjs';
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

export const bossFields = [
  {key: 'zakumHpDivisor', label: '扎昆血量', options: HP_DIVISORS.map(value => ({
    value, label: value === 1 ? '100%' : '1/' + value,
    description: hpDescription(value),
  }))},
  {key: 'balrogCount', label: '蝙蝠魔数量',
    description: '设置开往天空之城的飞船遭遇袭击时，同时出现的蝙蝠魔数量。',
    options: BALROG_COUNTS.map(value => ({value, label: value + ' 只'}))},
];

export const settings = defineAvatarSettings({
  tag: 'bb-settings', channel: CHANNEL, namespace: 'struct.BossBattleLoadouts',
  storageKey: SETTINGS_KEY, loadout: 'dragon-knight', extraFields: bossFields,
});
export const {fields, knownSettings, validSettings} = settings;
export const basicMenu = defineBasicMenu('bb-basic-menu', settings.channel, {key: 'boss-setting', label: 'BOSS 配置'});

export function createSettings({zakum, zakumHpDivisor, balrogCount}, restored) {
  return settings.createSettings({zakumHpDivisor, balrogCount}, restored, {zakum});
}

export function panelFields(zakum) {
  const labels = ['八臂合计', '本体第一阶段', '本体第二阶段', '本体第三阶段'];
  return bossFields.map(field => field.key !== 'zakumHpDivisor' ? field : {...field,
    options: field.options.map(option => ({...option,
      stats: zakumHealth(zakum, option.value).map((value, i) => ({label: labels[i], value})),
    })),
  });
}
