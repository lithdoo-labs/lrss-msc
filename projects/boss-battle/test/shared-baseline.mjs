import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {validateFieldTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {createIncomingHitState} from '../../../src/simulation/contact/incoming-hit-state.mjs';
import {createContactRandom} from '../../../src/simulation/contact/contact-random.mjs';
import {prepareStartup, prepareTravel} from '../systems/boss-map/travel.mjs';
import {createSettings} from '../systems/game-settings/settings.mjs';
import {receivers, settle} from '../systems/boss-map/boss/combat.mjs';
import {requestedAction} from '../systems/boss-map/boss/core-action.mjs';
import {matchesPreload, preloadRoot, PRELOAD_CHANNEL} from '../presentation/core-preload.mjs';
import {admitSkill, initialSkills, stepSkills} from '../systems/boss-map/skill/skill-runtime.mjs';
import {sha256} from '../scripts/content.mjs';

// Exercise the same records as the installed product, including avatar preparation and scene binding.
export function registerBaseline({payload, field, records, content, viewport, signal, ordinaryAltar, armHost}) {
  test('T01 installed worker uses the shared map session and includes all four encounter rosters', async () => {
    const report = JSON.parse(await readFile(new URL('../dist/build-report.json',import.meta.url)));
    const worker = payload.executables.find(e => e.logicalModule === 'subsystems/boss-map.mjs');
    assert.equal(worker.contentVersion, 'sha256:' + sha256(worker.source));
    for (const path of ['projects/boss-battle/systems/boss-map/subsystem.mjs',
      'projects/boss-battle/systems/boss-map/game-session.mjs', 'projects/shared/game-flow/map-session.mjs']) {
      assert.ok(report.runtimeInputs.includes(path), path);
    }
    assert.match(worker.source, /BOSS_BATTLE_MAP_INVALID_STATE/);
    assert.match(worker.source, /BOSS_BATTLE_MAP_FAILED/);
    // Time Tower has three stages and eight mines. The cave has two Pianus and ten shared eye slots.
    assert.deepEqual(['bootstrap','map200090010','map280030000','map220080001','map230040420']
      .map(key => records.get(key).boss?.slots.length ?? 0), [0,12,46,11,12]);
    for (const map of records.values()) assert.equal(map.drops.batches, undefined);
  });

  test('T01 five maps × six loadouts publish valid whole trees at 0, 8 and resized 0 ticks', async () => {
    for (const loadout of ['dragon-knight','brawler','ice-lightning','fire-poison','blaze-wizard','chief-bandit']) {
      const settings = {...createSettings(field.settings).saved, loadout, balrogCount:12};
      for (const portal of [null,...field.portals]) {
        const {host,field:scene} = portal
          ? await prepareTravel(content,field,portal,'right',signal,null,settings)
          : await prepareStartup(content,field,settings,signal);
        try {
          if (host.state.boss) host.state.boss.seed = 23456;
          for (const [ticks,width] of [[0,1000],[8,1000],[0,960]]) {
            let candidate;
            const result = host.publish({ticks,viewport:{...viewport,width}}, (_,root) => {
              const check = validateFieldTree(root);
              assert.ok(check.ok, [scene.mapId,loadout,ticks,JSON.stringify(check)].join(' '));
              candidate = root;
            });
            assert.equal(candidate,result.root);
            assert.equal(result.movement.simulationTimeMs,width === 960 || ticks ? 160 : 0);
          }
        } finally { host.close(); }
      }
    }
  });

  test('Zakum immunity blocks Thunder Spear only under magic immunity and settles actual HP', async () => {
    const {value:{set}} = await content.record(null,'struct.BossBattleLoadouts','ice-lightning');
    const spell = set.definitions[set.buttons.leftBumper];
    assert.equal(spell.id,'2211003');
    const altar = ordinaryAltar();
    altar.boss.damage = {min:3000,max:3000};
    const host = armHost(altar);
    try {
      host.state.boss.seed = 23456;
      const {boss} = host.publish({ticks:1,viewport},()=>{});
      for (const [id,expected] of [[140,3000],[141,0]]) {
        const state = structuredClone(boss);
        for (const m of state.mobs) m.immunity = {id,until:2000};
        const combat = receivers(state,altar.boss);
        const box = combat.receivers[0].hitBoxes[0];
        const movement = {worldX:box.left-50,worldY:box.bottom,facing:'right',grounded:true,simulationTimeMs:0};
        const requests = [];
        let skills = admitSkill(initialSkills(),spell,movement,0,combat.receivers);
        for (let ms=0;ms<900;ms+=20) {
          skills = stepSkills(skills,{...movement,simulationTimeMs:ms},1,20,requests,combat);
        }
        assert.equal(requests.length,1);
        const [request] = requests;
        assert.equal(request.id,spell.id);
        assert.equal(request.magic,true);
        assert.equal(request.atMs,900);
        assert.deepEqual(request.targets.map(t=>t.damage),[[expected]]);
        const mob = state.mobs.find(m=>m.key===request.targets[0].key);
        const hp = mob.hp;
        settle(state,request,altar);
        assert.equal(hp-mob.hp,expected);
      }
    } finally { host.close(); }
  });

  test('T01 a final preload failure leaves core contact live until a fresh stage request', () => {
    const altar = ordinaryAltar();
    const prior = createIncomingHitState({context:{playerId:altar.player.nodeKey,
      playerSessionToken:'boss-battle-player',sceneEpoch:0,contextRevision:0},
      resultRandom:createContactRandom({id:'result',seed:23456}),
      jitterRandom:createContactRandom({id:'jitter',seed:3141592})});
    const host = armHost(altar,-10,prior);
    const advance = (ticks,readyAction=null) => {
      while (ticks>0) {
        host.publish({viewport,ticks:Math.min(8,ticks),readyAction},()=>{});
        ticks -= 8;
      }
      return host.state.boss;
    };
    const defeat = (boss,part) => settle(boss,{serial:boss.time,targets:boss.mobs
      .filter(m=>m.part===part && m.hp>0).map(m=>({key:m.key,hit:true,damage:[m.hp]}))},altar);
    try {
      host.state.boss.seed = 23456;
      defeat(advance(1),'arm');
      const first = advance(1);
      const {token} = requestedAction(altar.boss,first);
      const failed = {channel:PRELOAD_CHANNEL,name:'action.prepared',source:{
        targetKey:preloadRoot(altar).key,domainId:'battle'},data:{token,ready:false}};
      assert.ok(matchesPreload(failed,altar,first,'battle'));
      const blocked = advance(150,failed.data.ready ? token : null);
      assert.equal(blocked.mobs[8].castSerial,0);
      assert.equal(blocked.mobs[8].mp,first.mobs[8].mp);
      assert.ok(blocked.hits>first.hits);
      assert.equal(requestedAction(altar.boss,blocked).token,token);
      defeat(blocked,'core');
      const second = advance(60);
      const fresh = requestedAction(altar.boss,second);
      assert.equal(second.stage,2);
      assert.notEqual(fresh.token,token);
      assert.equal(matchesPreload(failed,altar,second,'battle'),false);
      assert.equal(advance(121,fresh.token).mobs[9].castSerial,1);
    } finally { host.close(); }
  });
}
