// BB 27/28. Stage only the two ground attacks in the local candidate's altar.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cameraForViewport} from '../../../../src/presentation/components/ms-field/src/camera.mjs';
import {buildArrivalMovementState} from '../../../../src/simulation/map/portal.mjs';
import {createMapHost} from '../../../../projects/boss-battle/systems/boss-map/runtime.mjs';
import {configureEncounter} from '../../../../projects/boss-battle/systems/game-settings/encounters.mjs';

const bundle = JSON.parse(await readFile(process.argv[2]));
const record = bundle.content.find(e=>e.namespace==='struct.BossBattleField' && e.key==='map280030000');
const source = JSON.parse(Buffer.from(record.body,'base64'));
const viewport = {width:1000,height:700};
const camera = root => ({cameraX:+root.attrs['camera-x'],cameraY:+root.attrs['camera-y']});
const base = ({follow,root}) => cameraForViewport({worldX:follow.x,worldY:follow.y},viewport,root.data.bounds);

for (const [id,delay] of [['8800009',1660],['8800010',800]]) {
  for (const jumpPressed of [false,true]) {
    const altar = structuredClone(configureEncounter(source));
    // Keep the real opening, geometry, pose, hit and movement clocks. Suppress
    // contact, other ordinary actions and spells to isolate the source of a hit.
    for (const [key,t] of Object.entries(altar.boss.templates)) {
      t.info.bodyAttack = 0;
      t.info.skills = [];
      t.attacks = key===id ? {attack1:t.attacks.attack1} : {};
    }
    const attack = altar.boss.templates[id].attacks.attack1;
    assert.deepEqual([attack.type,attack.jumpAttack,attack.tremble,attack.attackAfter],[0,1,1,delay]);
    const host = createMapHost(altar,buildArrivalMovementState({x:-399,y:-211},altar.footholdCollisionPlan,
      {mapEnvironment:altar.mapEnvironment,facing:'right'}));
    const advance = ms => {
      for (let left=ms;left>0;left-=160) host.publish({viewport,ticks:Math.min(left/20,8)},()=>{});
      return host.state;
    };
    try {
      // 2000 ms until spawn, 1080 ms opening and 2400 ms until first attack.
      const before = advance(5480+delay-20);
      const arm = before.boss.mobs.find(m=>m.templateId===id);
      assert.deepEqual([arm.action,arm.elapsedMs,before.boss.hits,before.boss.trembleAt],['attack1',delay-20,0,undefined]);
      assert.equal(before.movement.grounded,true);
      assert.deepEqual(camera(before.root),base(before));
      const input = {viewport,ticks:1,jumpPressed};
      let failed;
      assert.throws(()=>host.publish(input,(_,root,boss)=>{
        failed = [camera(root),boss.trembleAt,boss.hits];
        throw Error('cancel release');
      }),/cancel release/);
      assert.equal(host.state,before);
      assert.equal(before.boss.trembleAt,undefined);
      assert.deepEqual(camera(before.root),base(before));
      const released = host.publish(input,()=>{});
      const at = 5480+delay;
      assert.deepEqual([camera(released.root),released.boss.trembleAt,released.boss.hits],failed);
      assert.equal(released.boss.trembleAt,at);
      assert.equal(released.boss.hits,jumpPressed ? 0 : 1);
      assert.equal(released.incoming.numbers.length,released.boss.hits);
      if (jumpPressed) assert.equal(released.movement.grounded,false);
      else assert.equal(released.incoming.numbers[0].outcome.sourceInstanceId,arm.key);
      assert.deepEqual(camera(released.root),base(released));
      const waiting=advance(20);
      assert.deepEqual(camera(waiting.root),base(waiting));
      const first=advance(20);
      assert.notDeepEqual(camera(first.root),base(first));
      const paused = host.publish({viewport,ticks:0},()=>{});
      assert.deepEqual(camera(paused.root),camera(first.root));
      const settled=advance(600);
      assert.deepEqual(camera(settled.root),base(settled));
      assert.equal(advance(840).boss.trembleAt,at);
      const expired = advance(20);
      assert.equal(expired.boss.trembleAt,undefined);
      assert.deepEqual(camera(expired.root),base(expired));
      assert.equal(expired.boss.hits,released.boss.hits);
      console.log(id,{jumpPressed,at,hits:released.boss.hits,restored:expired.boss.time});
    } finally { host.close(); }
  }
}
