import assert from 'node:assert/strict';
import test from 'node:test';
import {enterBattle, installation, viewport} from './battle-fixture.mjs';
import {panelFields, settings} from '../systems/game-settings/settings.mjs';
import {settle} from '../systems/boss-map/boss/combat.mjs';
import {finishSpells, healAmount, queueSpell} from '../systems/boss-map/boss/spells.mjs';
import {altarStatus} from '../systems/boss-map/boss/status.mjs';

const tower = await installation(new URL('../dist/installation-bundle.json', import.meta.url), 'in03');
const cave = {...tower, portal: tower.market.portals.find(p => p.name === 'in04')};
const fields = panelFields(tower.market.settings);
const preview = (key, value) => fields.find(f => f.key === key).options
  .find(o => o.value === value).stats.map(s => s.value);
const range = (min, max) => [min, max].map(n => n.toLocaleString('en-US')).join('～');

function advance(host, n) {
  for (let i = 0; i < n; i += 8) host.publish({viewport, ticks: Math.min(8, n - i)}, () => {});
  return host.state.boss;
}

function defeat({host, field}, mob) {
  // Keep the finishing hit within the damage label's six-digit limit.
  mob.hp = Math.min(mob.hp, 10000);
  settle(host.state.boss, {id: '1311006', serial: 1, targets: [
    {key: mob.key, spawnedAt: mob.spawnedAt, damage: [mob.hp], hit: true},
  ]}, field);
  assert.equal(mob.hp, 0);
}

function checkHealing({host, field}, slot, maxHP, regen, min, max, key) {
  const plan = field.boss, rule = plan.spells[key];
  const target = host.state.boss.mobs[slot];
  assert.deepEqual([target.maxHP, target.hp, target.recovery], [maxHP, maxHP, regen]);
  assert.equal(healAmount(rule, target, plan, () => 0), min);
  assert.equal(healAmount(rule, target, plan, n => n - 1), max);
  target.hp -= 60000;
  assert.equal(advance(host, 249).mobs[slot].hp, maxHP - 60000);
  const boss = advance(host, 1), mob = boss.mobs[slot];
  const before = maxHP - 60000 + regen;
  assert.equal(mob.hp, before);
  const cast = () => {
    queueSpell(boss, plan, mob, {key, after: 0});
    finishSpells(boss, field, mob);
  };
  cast();
  assert.ok(mob.hp >= before + min && mob.hp <= before + max);
  mob.hp = maxHP - 1;
  cast();
  assert.equal(mob.hp, maxHP);
}

for (const [clockHpPreset, seat, flight, regen, min, max] of [
  [1, 460000, 79500, 2000, 6000, 8000],
  [2, 1150000, 159000, 2500, 7500, 10000],
  [3, 2875000, 318000, 3000, 9000, 12000],
  [4, 7666667, 795000, 3334, 10000, 13334],
  [5, 23000000, 1590000, 10000, 30000, 40000],
]) test('installed clock preset ' + clockHpPreset + ' matches the menu through all stages', async t => {
  const run = await enterBattle(tower, 'dragon-knight', 42, {choices: {clockHpPreset}});
  const {host, field} = run;
  t.after(() => host.close());
  assert.deepEqual(preview('clockHpPreset', clockHpPreset), [16000, seat, flight, regen, range(min, max)]);
  const orb = advance(host, 185).mobs[0];
  assert.deepEqual([orb.hp, orb.recovery], [16000, 5000]);
  defeat(run, orb);
  assert.equal(altarStatus(field.boss, advance(host, 60)).maxHP, seat);
  checkHealing(run, 1, seat, regen, min, max, '114/4');
  for (const slot of field.boss.slots.slice(3)) {
    assert.equal(field.boss.templates[slot.templateId].info.maxHP, 10000);
    assert.equal(slot.capabilities.explosion.threshold, 5000);
    assert.equal(slot.capabilities.recoveryScale, undefined);
  }
  defeat(run, host.state.boss.mobs[1]);
  const body = advance(host, 57).mobs[2];
  assert.deepEqual([body.hp, body.recovery], [flight, 0]);
  defeat(run, body);
  assert.equal(advance(host, 42).phase, 'victory');
});

const sequences = {left: ['8520000'], right: ['8510000'], both: ['8510000', '8520000']};
for (const [pianusHpDivisor, left, right, regen, min, max] of [
  [125, 192000, 240000, 1000, 3000, 4000],
  [36, 666667, 833334, 1500, 4500, 6000],
  [10, 2400000, 3000000, 2000, 6000, 8000],
  [3, 8000000, 10000000, 3334, 10000, 13334],
  [1, 24000000, 30000000, 10000, 30000, 40000],
]) for (const [pianusMode, ids] of Object.entries(sequences)) {
  test('public cave ' + pianusMode + ' 1/' + pianusHpDivisor + ' binds only selected goals and heals each once', async t => {
    const run = await enterBattle(cave, 'dragon-knight', 42, {choices: {pianusMode, pianusHpDivisor}});
    const {host, field} = run, plan = field.boss;
    t.after(() => host.close());
    assert.deepEqual(preview('pianusHpDivisor', pianusHpDivisor), [left, right, left + right, regen, range(min, max)]);
    assert.deepEqual(plan.event.sequence, ids);
    assert.deepEqual(Object.keys(plan.onDemand).sort(), [...ids].sort());
    assert.equal(Object.keys(plan.templates).length, ids.length + 1);
    assert.equal(plan.slots.length, ids.length + 10);
    assert.equal(field.root.children.filter(n => n.children?.[0]?.tag === 'ms-mob').length, plan.slots.length);
    const nodes = new Set(field.root.children.map(n => n.key));
    for (const key of Object.values(plan.tracks)) assert.ok(nodes.has(key), key);
    for (const [i, id] of ids.entries()) {
      assert.ok(plan.tracks[i + ':attack1:0:0']);
      assert.ok(plan.tracks[(ids.length === 2 ? id + ':' : '') + 'line:0:120']);
    }
    for (let i = ids.length; i < plan.slots.length; i++) {
      assert.ok(plan.tracks['area:' + i]);
      assert.equal(plan.slots[i].capabilities.explosion.threshold, 5000);
    }
    assert.equal(advance(host, 99).phase, 'waiting');
    const active = advance(host, 1), hud = altarStatus(plan, active);
    if (ids.length === 2) assert.deepEqual([hud.leftMax, hud.rightMax], [left, right]);
    else assert.deepEqual([hud.side, hud.maxHP], [pianusMode, pianusMode === 'left' ? left : right]);
    for (const [i, id] of ids.entries()) {
      const fish = host.state.boss.mobs[i], isLeft = id === '8520000';
      assert.deepEqual([fish.templateId, fish.spawnedAt, fish.worldX, fish.worldY], [id, 2000, isLeft ? -459 : 568, 138]);
      checkHealing(run, i, isLeft ? left : right, regen, min, max, isLeft ? '114/6' : '114/5');
    }
    for (const i of ids.keys()) {
      defeat(run, host.state.boss.mobs[i]);
      if (i + 1 < ids.length) assert.equal(advance(host, 64).phase, 'active');
    }
    assert.notEqual(advance(host, 62).phase, 'victory');
    assert.equal(advance(host, 1).phase, 'victory');
  });
}

for (const [pianusMode, ids] of Object.entries(sequences)) {
  test('all 15 loadouts can enter ' + pianusMode + ' from the same installed cave', async () => {
    const roles = settings.avatarFields[0].options;
    assert.equal(roles.length, 15);
    for (const {value} of roles) {
      const {host} = await enterBattle(cave, value, 42, {choices: {pianusMode}});
      try {
        const live = advance(host, 100).mobs.filter(m => m.hp);
        assert.deepEqual(live.map(m => m.templateId), ids, value);
      } finally { host.close(); }
    }
  });
}
