import assert from 'node:assert/strict';
import {SKILL_PRELOAD_LIMITS} from '../../../src/presentation/components/ms-skill-visual/src/skill-preload-policy.mjs';
import {imageAccounting, marketCosts, recordPeaks, union} from '../../shared/avatar-presets/resource-audit.mjs';
import {BALROG_COUNTS, configureEncounter} from '../systems/game-settings/encounters.mjs';

const decode = entry => JSON.parse(Buffer.from(entry.body, 'base64'));

// One set includes all casts, projectiles, impacts, persistent areas and summon poses.
// The core may start preparing its next body and effect before releasing the last pair.
export function auditSkills(content) {
  const accounting = imageAccounting(content);
  const {measure, render} = accounting;
  const {maxBytes, maxResources} = SKILL_PRELOAD_LIMITS;
  const limits = {maxBytes, maxResources};
  const records = Object.fromEntries(content.filter(e => e.namespace === 'struct.BossBattleLoadouts')
    .map(e => [e.key, decode(e)]));
  const {preview, ...presets} = records;
  const roles = {'dragon-knight':null, ...presets};
  const peaks = {}, shipSlots = {}, scenes = [];
  let market;
  for (const entry of content.filter(e => e.namespace === 'struct.BossBattleField')) {
    const field = decode(entry);
    const ship = field.boss?.event.kind === 'ship-invasion';
    const deferred = Object.entries(field.boss?.onDemand ?? {}).flatMap(([part, actions]) =>
      Object.entries(actions).map(([key, action]) => ({name:part + '/' + key, keys:render([action.effect, action.body])})));
    if (!deferred.length) deferred.push({name:null, keys:new Set()});
    const players = {};
    for (const [role, preset] of Object.entries(roles)) {
      for (const count of ship ? BALROG_COUNTS : [null]) {
        const f = configureEncounter(field, {loadout:role, balrogCount:count});
        const effects = f.root.children.filter(n => n.tag === 'ms-effect');
        const active = preset ? [effects.filter(n => !n.key.startsWith('use:')), preset.set] : effects;
        const resident = render([active, f.boss?.glyphs, f.boss?.incomingGlyphs, f.drops?.clips]);
        const witness = {map:f.mapId, role, count};
        if (ship) {
          const actual = f.boss.numbers.length;
          const expected = role==='chief-bandit' ? 12+5*Math.min(6,count)
            : Math.min(field.boss.numbers.length, Math.max(count*f.boss.linesPerSlot, role === 'brawler' ? 5 : 0));
          assert.equal(actual, expected);
          assert.equal(f.root.children.filter(n => f.boss.numbers.includes(n.key)).length, actual);
          (shipSlots[role] ??= {})[count] = actual;
        }
        if (f.mapId === '910000000') {
          const actor = preset?.avatar ?? f.root.children.find(n => n.key === f.player.nodeKey);
          assert.ok(actor);
          players[role] = union(render(actor), resident);
        }
        scenes.push({...witness, ...measure(resident)});
        for (let i = 0; i < deferred.length; i++) for (let j = i; j < deferred.length; j++) {
          const a = deferred[i], b = deferred[j];
          const cost = measure(union(resident, a.keys, b.keys));
          recordPeaks(peaks, cost, {...witness, actions:[a.name, b.name].filter(Boolean)});
          limits.maxBytes = Math.max(limits.maxBytes, cost.rgba);
          limits.maxResources = Math.max(limits.maxResources, cost.images);
        }
      }
    }
    if (field.mapId === '910000000') {
      const scene = render(field.root.children.filter(n => n.key !== field.player.nodeKey && n.tag !== 'ms-effect'));
      market = marketCosts(accounting, scene, players, preview);
    }
  }
  return {limits, peaks, scenes, shipSlots, market};
}

export const skillBudget = content => auditSkills(content).limits;
