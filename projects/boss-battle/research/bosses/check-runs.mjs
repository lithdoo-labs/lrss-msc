// Compare the standard fights with the checked-in G5/G6/G7 records.
// Generate fresh runs from the installed bundles. Never rewrite the CSVs.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {projectRoot} from '../../scripts/content.mjs';

function run(script, ...args) {
  execFileSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args],
    {cwd: projectRoot, stdio: 'inherit'});
}

async function results(name) {
  return JSON.parse(await readFile(resolve(projectRoot, '.work', name + '.json'), 'utf8'));
}

// The recordings contain only identifiers and integer counters. Ignore host timings
// and the historical 500 ms mine experiment. The game uses the 600 ms fuse.
const excluded = new Set(['loadMs', 'wallMs', 'startWallMs', 'playWallMs',
  'fuse500VictoryMs', 'fuse500IncomingEvents']);

async function compare(file, rows, count) {
  const text = await readFile(new URL(file, import.meta.url), 'utf8');
  const [header, ...lines] = text.trimEnd().split(/\r?\n/);
  const columns = header.split(',');
  const id = r => [r.side ?? r.first, r.job, r.seed].filter(v => v != null).join('/');
  const actual = new Map(rows.map(row => [id(row), row]));
  assert.equal(lines.length, count, file);
  assert.equal(rows.length, count, file);
  assert.equal(actual.size, count, file + ' duplicate fight');
  for (const line of lines) {
    const values = line.split(',');
    assert.equal(values.length, columns.length, file + ' malformed row');
    const expected = Object.fromEntries(columns.map((key, i) => [key, values[i]]));
    const key = id(expected);
    const row = actual.get(key);
    assert.ok(row, file + ' missing or repeated ' + key);
    actual.delete(key);
    for (const field of Object.keys(row)) {
      if (/^(cast|player)_/.test(field)) assert.ok(columns.includes(field), key + ' new counter ' + field);
    }
    for (const field of columns) {
      if (excluded.has(field)) continue;
      // G6 emits sparse per-skill counters. An uncast skill has no entry in the JSON.
      const counter = field.startsWith('cast_') || field.startsWith('player_');
      const value = counter ? row[field] ?? 0 : row[field];
      assert.equal(String(value), expected[field],
        `${file} ${key} ${field} expected ${expected[field]}, got ${value}`);
    }
  }
  assert.equal(actual.size, 0);
  console.log(file, count, 'fights matched');
}

async function clock() {
  run('papulatus/clock-runs.mjs');
  const {rows} = await results('clock-runs');
  await compare('papulatus/STAGE3-RUNS.csv', rows.map(r => {
    assert.equal(r.fuseMs, 600, `${r.job}/${r.seed} mine fuse changed`);
    return {
      job:r.job, seed:r.seed, orbFirstMs:r.first[0], orbDeadMs:r.death[0],
      clockSpawnMs:r.start[1], clockFirstMs:r.first[1], clockDeadMs:r.death[1],
      shellAttackMs:r.shell.attack1, shellHealMs:r.shell.skill4,
      orbRecovered:r.healed[0], clockRecovered:r.healed[1],
      flightSpawnMs:r.start[2], flightFirstMs:r.first[2], flightDeadMs:r.death[2],
      maxFlightGapMs:r.flightGap, victoryMs:r.ms,
      upperWaves:r.spells['200/39'] ?? 0, lowerWaves:r.spells['200/40'] ?? 0,
      upperSlotBlocks:r.blocked['200/39/slots'] ?? 0, lowerSlotBlocks:r.blocked['200/40/slots'] ?? 0,
      proximityArmed:r.mines.proximity ?? 0, damageArmed:r.mines.damage ?? 0,
      incomingEvents:r.incoming, poisonClosedMs:r.poisonClosedMs, castingRequests:r.requests,
      orbDamage:r.damage[0], clockDamage:r.damage[1], flightDamage:r.damage[2],
      orbHits:r.hits[0], clockHits:r.hits[1], flightHits:r.hits[2],
    };
  }), 30);
}

async function singles() {
  run('pianus/pianus-runs.mjs');
  const rows = [];
  for (const side of ['right', 'left']) {
    for (const r of await results('pianus/' + side + '/runs')) {
      assert.equal(r.side, side);
      const counters = {};
      for (const [key, value] of Object.entries(r.spells)) counters['cast_' + key.replace('/', '_')] = value;
      for (const [key, value] of Object.entries(r.moves)) counters['player_' + key] = value;
      rows.push({...r, ...counters});
    }
  }
  await compare('pianus/STAGE4-RUNS.csv', rows, 60);
}

async function pair() {
  const rows = [];
  for (const first of ['right', 'left']) for (const extended of [false, true]) {
    const args = first === 'left' ? ['--left'] : [];
    if (extended) args.push('--extended');
    run('pianus/pair-runs.mjs', ...args);
    const name = 'pair' + (first === 'left' ? '-left' : '') + (extended ? '-extended' : '-runs');
    for (const r of await results(name)) {
      rows.push({...r, first, firstHitMs:r.firstMs, rightKoMs:r.dead[0], leftKoMs:r.dead[1],
        rightDamage:r.damage[0], leftDamage:r.damage[1], rightHealing:r.healing[0], leftHealing:r.healing[1],
        rightReplies:r.requests[0], leftReplies:r.requests[1], rightCasts:r.casts[0], leftCasts:r.casts[1],
        rightBlocked:r.blocked[0], leftBlocked:r.blocked[1]});
    }
  }
  await compare('pianus/STAGE5-RUNS.csv', rows, 300);
}

const suites = new Map([['clock', clock], ['pair', pair], ['singles', singles]]);
const requested = process.argv.length > 2 ? process.argv.slice(2) : ['clock', 'pair'];
for (const name of requested) {
  const suite = suites.get(name);
  assert.ok(suite, 'Unknown replay suite ' + name);
  await suite();
}
