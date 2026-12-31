// Shared by the content compiler, menu and arena. Fractions remain exact until
// the final ceil, including 1/3 and random healing rolls.
export const CLOCK_MAP = '220080001';
export const CAVE_MAP = '230040420';
export const FISH = {left: '8520000', right: '8510000'};
export const PIANUS_MODES = ['left', 'right', 'both'];

export const CLOCK_PRESETS = [
  {value: 1, hpDivisor: 50, flight: 20, recoveryScale: [1, 5]},
  {value: 2, hpDivisor: 20, flight: 10, recoveryScale: [1, 4]},
  {value: 3, hpDivisor: 8, flight: 5, recoveryScale: [3, 10]},
  {value: 4, hpDivisor: 3, flight: 2, recoveryScale: [1, 3]},
  {value: 5, hpDivisor: 1, flight: 1, recoveryScale: [1, 1]},
];
export const PIANUS_PRESETS = [
  {hpDivisor: 125, recoveryScale: [1, 10]},
  {hpDivisor: 36, recoveryScale: [3, 20]},
  {hpDivisor: 10, recoveryScale: [1, 5]},
  {hpDivisor: 3, recoveryScale: [1, 3]},
  {hpDivisor: 1, recoveryScale: [1, 1]},
];

export const BOSS_DEFAULTS = {
  clockHpPreset: CLOCK_PRESETS[0].value,
  pianusHpDivisor: PIANUS_PRESETS[0].hpDivisor,
  pianusMode: 'both',
};

export function clockPreset(value) {
  const preset = CLOCK_PRESETS.find(p => p.value === value);
  if (!preset) throw new RangeError('Invalid clock HP preset');
  return preset;
}

export function pianusPreset(divisor) {
  const preset = PIANUS_PRESETS.find(p => p.hpDivisor === divisor);
  if (!preset) throw new RangeError('Invalid Pianus HP divisor');
  return preset;
}

export function clockStats(templateId, {hpDivisor, flight, recoveryScale}) {
  if (templateId === '8500001') return {hpDivisor, recoveryScale};
  if (templateId === '8500002') return {hpDivisor: flight};
  return {};
}

export function recoveryAmount(raw, {recoveryScale, hpDivisor = 1}) {
  if (!recoveryScale) return Math.ceil(raw / hpDivisor);
  const [n, d] = recoveryScale;
  return Math.ceil(raw * n / d);
}

export function lifeStats({maxHP, hpRecovery = 0}, caps) {
  return {maxHP: Math.ceil(maxHP / (caps.hpDivisor ?? 1)), recovery: recoveryAmount(hpRecovery, caps)};
}

export function pianusEvent(mode) {
  if (mode === 'both') return {sequence: [FISH.right, FISH.left], parallel: true, title: '鱼王'};
  if (!PIANUS_MODES.includes(mode)) throw new RangeError('Invalid Pianus mode');
  return {sequence: [FISH[mode]], side: mode, title: mode === 'left' ? '左鱼王' : '右鱼王'};
}
