// Minimal WZ attributes for isolated settings and game-flow tests.
export const bossDefaults = {clockHpPreset: 1, pianusHpDivisor: 125, pianusMode: 'both'};
export const bossDetails = {
  clock: {parts: {
    '8500000': {maxHP: 16000, hpRecovery: 5000},
    '8500001': {maxHP: 23000000, hpRecovery: 10000},
    '8500002': {maxHP: 1590000, hpRecovery: 0},
  }, heal: {x: 30000, y: 10000}},
  pianus: {parts: {
    '8510000': {maxHP: 30000000, hpRecovery: 10000},
    '8520000': {maxHP: 24000000, hpRecovery: 10000},
  }, heal: {x: 30000, y: 10000}},
};
