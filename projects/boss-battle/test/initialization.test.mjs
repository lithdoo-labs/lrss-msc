import {ailmentPolicy, applyAilment, stepAilments, ailmentIntent, missesInDarkness} from '../../../src/simulation/actor/ailments.mjs';
import {queueSpell, finishSpells, availableSpells, spawnBatch} from '../systems/boss-map/boss/spells.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {projectRoot, sourceRoot} from '../scripts/content.mjs';
import {incomingSound, damageSounds, lineHitSounds, combatVolume, sceneAudio} from '../systems/boss-map/audio.mjs';
import {projectBoss, stepBoss} from '../systems/boss-map/boss/boss-runtime.mjs';
import {altarConfig, altarIds, areaEnabled, radiusEnabled, project, stats, threshold} from './altar-config.mjs';
import {altarBalance, configureAltarAttacks} from '../scripts/altar.mjs';
import {skillBudget} from '../scripts/build.mjs';
import {SKILL_PRELOAD_LIMITS} from '../../../src/presentation/components/ms-skill-visual/src/skill-preload-policy.mjs';
import {installationSize} from '../scripts/installation-size.mjs';
import {preloadRoot, preloadPatch, matchesPreload, PRELOAD_CHANNEL} from '../presentation/core-preload.mjs';
import {requestedAction} from '../systems/boss-map/boss/core-action.mjs';
import {collectRenderResources} from '../../../src/presentation/rendering/render-preparation.mjs';
import {bossHudRoot, bossHudPatch, bossHudTransition} from '../presentation/boss-hud.mjs';
import {altarStatus} from '../systems/boss-map/boss/status.mjs';
import {mistLayout} from '../../../src/presentation/projection/mist-layout.mjs';
import {hitEffects, projectTracks} from '../systems/boss-map/skill/skill-presentation.mjs';
import {advanceBossAreas, admitCommand, admitSkill, bindBossSkills, initialSkills, stepSkills} from '../systems/boss-map/skill/skill-runtime.mjs';
import {equipLoadout, playerBodies} from '../systems/boss-map/skill/loadout.mjs';
import {createFallRecovery} from '../systems/boss-map/deck.mjs';
import * as originalMovement from '../../../tests/fixtures/original-movement.mjs';
import {mergeContactImpulse} from '../../../src/simulation/contact/contact-impulse.mjs';
import {physicalBoundsFromFootholds} from '../../../src/simulation/movement/movement-dynamics.mjs';
import {advanceSummonPush} from '../systems/boss-map/boss/motion.mjs';
import {resolveTargets} from '../systems/boss-map/skill/attack-targets.mjs';
import {bodyElapsed, createMonster, stepMonster, receivers, settle} from '../systems/boss-map/boss/combat.mjs';
import {receive} from '../systems/boss-map/boss/incoming.mjs';
import {buildArrivalMovementState} from '../../../src/simulation/map/portal.mjs';
import {createIncomingHitState} from '../../../src/simulation/contact/incoming-hit-state.mjs';
import {createContactRandom, createContactRandomSequence} from '../../../src/simulation/contact/contact-random.mjs';
import {startRush, stepRush} from '../systems/boss-map/skill/rush-motion.mjs';
import {addEncounter} from '../scripts/boss-plan.mjs';
import {bindScene, entrance, prepareTravel, prepareMarketChange, prepareStartup} from '../systems/boss-map/travel.mjs';
import {configureEncounter} from '../systems/game-settings/encounters.mjs';
import {createSettings, panelFields} from '../systems/game-settings/settings.mjs';
import {encounterFor} from '../systems/boss-map/boss/encounter.mjs';
import {validateFieldTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {NPC_RENDER_CATALOG} from '../../../src/presentation/components/ms-npc/src/render-catalog.mjs';
import {createFieldView} from '../../../src/presentation/projection/field-view.mjs';
import {createSceneProjection} from '../../../src/presentation/projection/scene-projection.mjs';
import {cameraForViewport, stepCameraFollow} from '../../../src/presentation/components/ms-field/src/camera.mjs';
import {projectBackCameraUpdates} from '../../../src/presentation/components/ms-field/src/back-view-projection.mjs';
import {projectObjFlowCameraUpdates} from '../../../src/presentation/components/ms-field/src/obj-flow-view-projection.mjs';
import {DEFAULT_VIEWPORT_RANGE, resolveViewportFrame} from '../../../src/presentation/components/ms-viewport/src/layout.mjs';
import {sha256} from '../scripts/content.mjs';
import {Handler} from '../../../src/simulation/index.mjs';
import {createAvatarEquipmentLoader, projectAvatarBody} from '../../../src/presentation/appearance/avatar-equipment.mjs';
import {avatarActionFor} from '../../../src/simulation/avatar/avatar-equipment.mjs';
import {createMapHost, ambientNpcState, worldRanks} from '../systems/boss-map/runtime.mjs';
import {checkMovementRoutes} from './movement-routes.mjs';
import {registerBaseline} from './shared-baseline.mjs';
import {registerAltarImmunity} from './altar-immunity.mjs';
import {registerHero} from './hero.mjs';
import {registerPaladin} from './paladin.mjs';
import {registerMarksmanTests} from './marksman.mjs';
import {registerPunchControls} from './punch-controls.mjs';
import {registerCaptain} from './captain.mjs';
import {checkAvatarLoadout, checkSessionTravel, checkSummonTravel, checkDarkSightTravel, checkCaptainTravel, checkStrikerTravel} from './avatar-loadout.mjs';
import {freeMarketFrames, freeMarketOrder} from '../../../tests/helpers/free-market-reference.mjs';
import {createMovementStateForMap, stepMovementForMap} from '../../../src/simulation/movement/movement-step.mjs';
import {movementIntentFromHeldForState} from '../../../src/simulation/movement/movement-intent.mjs';
import {decodePng, paintIcon} from '../../../tools/pwa/product-icon.mjs';

import {installationPath} from './installation-path.mjs';
const payload = JSON.parse(await readFile(installationPath));
const bootstrap = payload.content.find(e => e.namespace === 'struct.BossBattleField' && e.key === 'bootstrap');
const field = JSON.parse(Buffer.from(bootstrap.body, 'base64'));
const original = JSON.parse(await readFile(resolve(sourceRoot, 'content/test-hub/free-market-field.json')));
const viewport = {width: 1000, height: 700};

test('Archer deck shots keep the CMS bow, four-line timing, monster sounds and independent penetration',async()=>{
  const {value:preset}=await content.record(null,'struct.BossBattleLoadouts','archer');
  const {set}=preset;
  assert.deepEqual(set.buttons,{leftBumper:'3111004',rightBumper:'3111006',north:'3121003',east:'3121004'});
  assert.equal(set.sounds.bowAttack.key,'weapon/bow/Attack');
  assert.equal(set.sounds.bowAttack2.key,'weapon/bow/Attack2');
  assert.ok(!set.sounds.hit3111006);
  const ship=equipLoadout(configureEncounter(records.get('map200090010'),{loadout:set.id,balrogCount:1}),preset);
  const movement={worldX:0,worldY:100,facing:'right',grounded:true,simulationTimeMs:0};
  const targets=Array.from({length:7},(_,i)=>{
    const worldX=90+20*i,body={left:worldX-5,right:worldX+5,top:35,bottom:100};
    return {key:'mob'+i,active:true,alive:true,worldX,worldY:100,body,hitBoxes:[body,body],spawnedAt:1,boss:i===1};
  });
  function cast(id) {
    const requests=[],sounds=[];
    let state=admitSkill(initialSkills(),set.definitions[id],movement,0,targets);
    for (let t=0;t<1440;t+=20) {
      state=stepSkills(state,{...movement,simulationTimeMs:t},1,20,requests,
        {receivers:targets,evaluate:(_request,_target,line)=>line===1 ? 0 : 123});
      for (const cue of state.volleys?.cues ?? []) sounds.push([cue.clip,t+20]);
    }
    assert.ok(!state.volleys && !state.activeCast);
    return {requests,sounds};
  }
  const {requests:[rain]}=cast('3111004');
  assert.equal(rain.atMs,860);
  assert.equal(rain.targets.length,6);
  const pulse=cast('3121003').requests;
  assert.equal(pulse.flatMap(r=>r.targets).length,6);
  assert.ok(pulse[0].atMs<pulse.at(-1).atMs);
  assert.ok(pulse[0].targets[0].pushX>250);
  assert.equal(pulse[1].targets[0].pushX,0);
  const {requests:[strafe],sounds}=cast('3111006');
  assert.deepEqual(sounds,[['bowAttack',460],['bowAttack2',460],['bowAttack2',520],['bowAttack2',580],['bowAttack2',640]]);
  assert.deepEqual(strafe.targets.map(t=>t.damage),[[123,0,123,123]]);
  const plan=ship.boss,slot=plan.slots[0];
  const mob=createMonster(slot,plan.templates[slot.templateId],5000,plan.event);
  const boss={time:5000,mobs:[mob],numbers:[],seed:42};
  const hp=mob.hp;
  const result=settle(boss,{...strafe,epoch:ship.sceneEpoch,
    targets:[{...strafe.targets[0],key:mob.key,spawnedAt:mob.spawnedAt}]},ship);
  assert.equal(mob.hp,hp-369);
  assert.deepEqual(boss.numbers.map(n=>[n.at,boss.numbers[0].y-n.y]),[[5000,0],[5060,30],[5120,60],[5180,90]]);
  assert.deepEqual(hitEffects(initialSkills(),set,result,boss).effects.map(h=>h.elapsedMs),[-0,-120,-180]);
  const cues=[];
  damageSounds(cues,boss,result,mob,plan,ship);
  for (let t=5000;t<=5180;t+=20) lineHitSounds(cues,{...boss,time:t},ship,mob);
  assert.deepEqual(cues.map(c=>c.data.clip),['Damage','Damage','Damage']);
});

test('Night Lord locks once and settles per receiver, with independent number, Hit and weapon clocks', async () => {
  const {value:preset} = await content.record(null,'struct.BossBattleLoadouts','night-lord');
  const {set} = preset;
  assert.deepEqual(set.buttons,{leftBumper:'4121007',rightBumper:'4111005',north:'4111002',east:'4001003'});
  const movement = {worldX:0,worldY:100,facing:'right',grounded:true,simulationTimeMs:0};
  const targets = Array.from({length:7},(_,i)=>{
    const worldX=265+20*i,body={left:worldX-5,right:worldX+5,top:35,bottom:100};
    return {key:'mob'+i,active:true,alive:true,worldX,worldY:100,body,hitBoxes:[body,body],spawnedAt:1};
  });
  function cast(id,stale=false,shadow=false,candidates=targets) {
    const start = shadow ? {...initialSkills(),partner:{active:true,x:80,y:50,rank:30,serial:1}} : initialSkills();
    let state=admitSkill(start,set.definitions[id],movement,0,candidates);
    const requests=[],sounds=[];
    for (let t=0;t<1440;t+=20) {
      const receivers=stale && t>=400 ? [{...candidates[0],spawnedAt:2},...candidates.slice(1)] : candidates;
      state=stepSkills(state,{...movement,simulationTimeMs:t},1,20,requests,
        {receivers,evaluate:(_request,_target,line)=>shadow ? [101,206,315][line] : line===1 ? 0 : 123});
      for (const cue of state.volleys?.cues ?? []) sounds.push([cue.clip,t+20]);
    }
    assert.ok(!state.volleys && !state.activeCast);
    return {requests,sounds};
  }
  const {requests:[triple],sounds}=cast('4121007');
  assert.deepEqual(sounds,[['clawAttack',380],['clawAttack2',380],['clawAttack2',500],['clawAttack2',620]]);
  assert.equal(triple.atMs,680);
  assert.deepEqual(triple.targets.map(t=>t.damage),[[123,0,123]]);
  assert.deepEqual(cast('4121007',true).requests.flatMap(r=>r.targets),[]);
  const multi=cast('4111005');
  assert.deepEqual(multi.sounds,[['clawAttack',600],['clawAttack2',600]]);
  assert.deepEqual(multi.requests.flatMap(r=>r.targets).map(t=>[t.key,t.damage]),targets.slice(0,6).map(t=>[t.key,[123]]));
  const nearBox={left:43,right:53,top:35,bottom:100};
  const near={...targets[0],key:'near',worldX:48,body:nearBox,hitBoxes:[nearBox]};
  const mixed=[targets[0],near];
  const pierce=cast('4111005',false,true,mixed);
  assert.deepEqual(pierce.sounds,[['clawAttack',600],['clawAttack2',600],['clawAttack2',720]]);
  assert.deepEqual(pierce.requests.map(r=>[r.atMs,r.melee,r.targets.map(t=>[t.key,t.damage])]),[
    [600,false,[['near',[101,50]]]], [900,false,[['mob0',[101,50]]]],
  ]);
  const stab=cast('4121007',false,true,mixed);
  assert.deepEqual(stab.sounds,[['clawAttack',300]]);
  assert.deepEqual(stab.requests.map(r=>[r.atMs,r.melee,r.targets.map(t=>[t.key,t.damage])]),[
    [300,true,[['near',[101,80]]]],
  ]);
  const ship=equipLoadout(configureEncounter(records.get('map200090010'),{loadout:set.id,balrogCount:1}),preset);
  const plan=ship.boss,slot=plan.slots[0];
  const mob=createMonster(slot,plan.templates[slot.templateId],5000,plan.event);
  const boss={time:5000,mobs:[mob],numbers:[],seed:42};
  const hp=mob.hp;
  const result=settle(boss,{...triple,epoch:ship.sceneEpoch,
    targets:[{...triple.targets[0],key:mob.key,spawnedAt:mob.spawnedAt}]},ship);
  assert.equal(mob.hp,hp-246);
  assert.deepEqual(boss.numbers.map(n=>[n.at,boss.numbers[0].y-n.y]),[[5000,0],[5120,30],[5240,60]]);
  const hits=hitEffects(initialSkills(),set,result,boss).effects;
  assert.deepEqual(hits.map(h=>h.elapsedMs),[-0,-240]);
  const cues=[];
  damageSounds(cues,boss,result,mob,plan,ship);
  for (let t=5000;t<=5240;t+=20) lineHitSounds(cues,{...boss,time:t},ship);
  assert.deepEqual(cues.map(c=>c.data.clip),['hit4121007','hit4121007']);

  const command=bindBossSkills(set,()=>({actions:Object.fromEntries(preset.avatar.children.map(n=>[n.attrs.name,true]))}))
    .command('normal','north');
  assert.equal(command.kind,'shadowPartner');
  assert.equal(command.repeatable,false);
  const activate = (state,player=movement) => admitCommand(state,command,player,{field:ship,canCast:true});
  const initial=initialSkills();
  assert.equal(activate(initial,{...movement,mode:'climb'}),initial);
  const active=activate({...initial,darkSightMs:5000});
  assert.equal(active.darkSightMs,5000);
  assert.equal(active.partner.active,true);
  assert.ok(!('remainingMs' in active.partner));
  assert.equal(active.activeCast.skill.action,'alert');
  assert.equal(activate(active),active);
  const reset=initialSkills(null,active);
  assert.equal(reset.partner.active,true);
  assert.ok(!reset.volleys && !reset.activeCast);
  const off=activate(reset);
  assert.equal(off.partner.active,false);
  assert.equal(off.partner.fadeMs,0);
  assert.equal(off.activeCast,null);
  assert.equal(off.serial,reset.serial);
  assert.equal(initialSkills(null,off).partner,undefined);
  const again=activate(off);
  assert.equal(again.partner.active,true);
  assert.ok(again.partner.serial>reset.partner.serial);
  assert.equal(dispelPlayer(reset).partner.active,false);
  const six=cast('4121007',false,true);
  assert.deepEqual(six.sounds.slice(1).map(([,time])=>time),[380,500,620,740,860,980]);
  assert.equal(six.requests.length,1);
  const volley=six.requests[0];
  assert.deepEqual(volley.targets[0].damage,[101,206,315,50,103,157]);
  assert.deepEqual(cast('4121007',true,true).requests.flatMap(r=>r.targets),[]);
  const repeated=resolveTargets(volley,targets,(_r,_t,line)=>[101,206,315][line],[volley.targets[0].impact],(_r,_t,line)=>line!==4);
  assert.deepEqual(repeated[0].damage,[101,206,315,50,0,157]);
  const hp2=mob.hp;
  boss.numbers=[];
  const accepted=settle(boss,{...volley,epoch:ship.sceneEpoch,serial:3,
    targets:[{...volley.targets[0],key:mob.key,spawnedAt:mob.spawnedAt}]},ship);
  assert.equal(mob.hp,hp2-932);
  const flashes=hitEffects(initialSkills(),set,accepted,boss).effects;
  assert.deepEqual(flashes.map(h=>h.elapsedMs),[-0,-120,-240,-360,-480,-600]);
  assert.deepEqual(flashes.map(h=>h.throwPoint.dy),[-42,-28,-14,0,14,28]);
  const sounds6=[];
  damageSounds(sounds6,boss,accepted,mob,plan,ship);
  for(let t=5000;t<=5600;t+=20) lineHitSounds(sounds6,{...boss,time:t},ship,mob);
  assert.deepEqual(sounds6.map(e=>e.data.clip),Array(6).fill('hit4121007'));
  assert.equal(mob.hp,hp2-932);

  const two=cast('4111005',false,true);
  assert.deepEqual(two.sounds.slice(1).map(([,time])=>time),[600,720]);
  assert.deepEqual(two.requests.flatMap(r=>r.targets).map(t=>t.damage),Array(6).fill([101,50]));
  boss.numbers=[];
  const pair=settle(boss,{...two.requests[0],epoch:ship.sceneEpoch,serial:4,
    targets:[{...two.requests[0].targets[0],key:mob.key,spawnedAt:mob.spawnedAt}]},ship);
  const damages=[];
  damageSounds(damages,boss,pair,mob,plan,ship);
  lineHitSounds(damages,boss,ship,mob);
  assert.equal(damages.length,1);
  lineHitSounds(damages,{...boss,time:5120},ship,mob);
  assert.deepEqual(damages.map(e=>e.data.clip),['Damage','Damage']);
});

test('Chief Bandit Flash Jump commits one stationary effect and one cue even after a rejected frame', async t => {
  const {value:preset} = await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  const map = equipLoadout(field,preset);
  assert.equal(map.skillSet.sounds['4111006'].key,'skill/4111006/Use');
  const host = createMapHost(map);
  t.after(() => host.close());
  const cues = [];
  const send = (ticks,held=[],jumpPressed=false,render=()=>{}) =>
    host.publish({viewport,ticks,held,jumpPressed},render,e=>cues.push(e.data.clip));
  for (let i=0; i<10 && !host.state.movement.grounded; i++) send(8);
  send(1,['south'],true);
  send(6,['south']);
  const {worldX,worldY} = send(2).movement;
  assert.throws(()=>send(1,['left','south'],true,()=>{throw new Error('reject');}),/reject/);
  assert.deepEqual(cues,[]);
  assert.ok(host.state.movement.airJumpReady);
  const boost = send(1,['left','south'],true);
  assert.equal(boost.movement.velocityX,-550);
  assert.equal(boost.skills.activeCast,null);
  assert.equal(boost.action,'jump');
  assert.equal(boost.requests.length,0);
  send(1);
  const third = send(1,['right','south'],true);
  const [effect] = third.skills.effects;
  assert.equal(effect.id,'4111006');
  assert.equal(effect.facing,'left');
  assert.deepEqual(effect.origin,{worldX,worldY});
  assert.ok(third.movement.worldX < worldX);
  for (let i=0;i<3;i++) send(8);
  assert.equal(send(2).skills.effects[0].elapsedMs,580);
  assert.deepEqual(send(1).skills.effects,[]);
  assert.deepEqual(cues,['4111006']);
});

test('Chief Bandit locks one target, leaves the afterimage behind and cancels Dark Sight explicitly', async t => {
  const {value:preset} = await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  assert.deepEqual(preset.set.buttons,{leftBumper:'4211002',rightBumper:'4201005',north:'4211006',east:'4001003'});
  const map = equipLoadout(field,preset);
  const host = createMapHost(map);
  t.after(() => host.close());
  const send = (ticks,presses=[],held=presses,render=()=>{}) =>
    host.publish({viewport,ticks,presses,held,combat},render);
  const combat = {receivers:[],evaluate:()=>10};
  for (let i=0; i<10 && !host.state.movement.grounded; i++) send(8);
  const start = host.state.movement;
  const dir = start.facing === 'left' ? -1 : 1;
  const x = start.worldX, y = start.worldY;
  assert.equal(send(1,['leftBumper']).skills.serial,0);
  assert.equal(send(1,['north']).skills.pickpocketMs,179980);
  assert.equal(send(1,['north']).skills.activeCast.skill.id,'4211003');
  for (let i=0;i<6;i++) send(8,[],['north']);
  for (const distance of [65,40]) {
    const worldX = x+distance*dir;
    combat.receivers.push({key:'mob'+distance,active:true,alive:true,worldX,spawnedAt:1,
      body:{left:worldX-5,right:worldX+5,top:y-55,bottom:y}});
  }
  const empty = send(1,['north']);
  assert.equal(empty.skills.pickpocketMs,0);
  assert.equal(empty.skills.activeCast.skill.id,'4211006');
  assert.deepEqual(empty.skills.activeCast.locked,[]);
  assert.ok(empty.skills.effects.some(e=>e.id==='4211006'));
  const releases = Array.from({length:6},()=>send(8,[],['north'])).flatMap(s=>s.requests);
  assert.deepEqual(releases.map(r=>[r.id,r.targets]),[['4211006',[]]]);
  assert.equal(host.state.drops.items.length,0);
  const cast = send(1,['rightBumper']);
  assert.equal(cast.action,'savage');
  assert.deepEqual(cast.skills.activeCast.locked.map(t=>t.key),['mob40']);
  assert.equal(send(8).requests.length,0);
  const hit = send(7).requests;
  assert.equal(hit.length,1);
  assert.deepEqual(hit[0].targets.map(t=>t.damage),[[10,10,10,10,10,10]]);
  for (let i=0;i<4;i++) send(8);
  const prior = host.state;
  assert.throws(()=>send(1,['east'],[],()=>{throw Error('rollback');}),/rollback/);
  assert.equal(host.state,prior);
  const hidden = send(1,['east']);
  assert.equal(hidden.action,'darksight');
  assert.equal(hidden.skills.darkSightMs,199980);
  const body = s => s.root.children.find(n=>n.key===map.player.nodeKey).children[0];
  assert.equal(body(hidden).attrs.opacity,'128');
  assert.equal(send(8,[],['east']).skills.darkSightMs,199820);
  assert.equal(send(1,['rightBumper']).repeatButton,null);
  assert.equal(send(1,['leftBumper']).skills.activeCast,null);
  // A target behind the player must not start a cast or turn the player.
  combat.receivers = [{...combat.receivers[0],worldX:x-40*dir,
    body:{left:x-40*dir-5,right:x-40*dir+5,top:y-55,bottom:y}}];
  assert.equal(body(send(1,['east'])).attrs.opacity,'255');
  assert.equal(host.state.movement.facing,start.facing);
  assert.equal(send(1,[],['rightBumper']).skills.activeCast,null);
});

test('Assassinate checks only the facing box on East and follows only the original life on the deck', async t => {
  const load = async id => (await content.record(null,'struct.BossBattleLoadouts',id)).value;
  const preset = await load('chief-bandit'), night = await load('night-lord');
  const ship = configureEncounter(records.get('map200090010'),{loadout:'chief-bandit',balrogCount:1});
  assert.equal(preset.set.revealAttackId,'4221001');
  assert.equal(night.set.revealAttackId,undefined);
  assert.deepEqual(night.set.darkSight,preset.set.darkSight);
  assert.ok(preset.set.sounds['4221001'] && preset.set.sounds.finish4221001 && !preset.set.sounds.hit4221001);
  const map = {...equipLoadout(ship,preset),boss:null};
  function setup({role=map,facing='right',darkSightMs=5000}={}) {
    const movement = buildArrivalMovementState({x:240,y:161},role.footholdCollisionPlan,
      {mapEnvironment:role.mapEnvironment,facing});
    const host = createMapHost(role,movement,null,{serial:2,darkSightMs});
    t.after(()=>host.close());
    const sounds = [], requests = [];
    const combat = {receivers:[],evaluate:()=>10};
    const send = (ticks,presses=[],render=()=>{}) => {
      const next = host.publish({viewport,ticks,presses,combat},render,cue=>sounds.push(cue.data.clip));
      requests.push(...next.requests);
      return next;
    };
    const advance = ticks => {
      while (ticks>0) {send(Math.min(ticks,8)); ticks-=8;}
      return host.state;
    };
    for (let i=0;i<10 && !host.state.movement.grounded;i++) advance(8);
    const {worldX:x,worldY:y} = host.state.movement, dir = facing==='left' ? -1 : 1;
    const mob = (key,offset) => {
      const worldX=x+dir*offset;
      return {key,worldX,active:true,alive:true,spawnedAt:1,body:{left:worldX-5,right:worldX+5,top:y-55,bottom:y}};
    };
    combat.receivers = [mob('behind',-25),mob('far',75),mob('original',40)];
    return {host,send,advance,combat,mob,requests,sounds};
  }
  for (const facing of ['left','right']) {
    const {host,send,advance,combat,mob,requests,sounds} = setup({facing});
    const before = host.state;
    assert.throws(()=>send(1,['east'],()=>{throw Error('cancel reveal');}),/cancel reveal/);
    assert.equal(host.state,before);
    assert.deepEqual(sounds,[]);
    const open = send(1,['east']);
    assert.equal(open.skills.darkSightMs,0);
    assert.equal(open.action,'assassination');
    assert.equal(open.movement.facing,facing);
    assert.deepEqual(open.skills.activeCast.locked.map(t=>t.key),['original']);
    assert.deepEqual(sounds,['4221001']);
    advance(33);
    assert.equal(requests.length,0);
    advance(1);
    assert.deepEqual(requests[0].targets.map(t=>[t.key,t.damage]),[['original',[10,10,10]]]);
    combat.receivers.unshift(mob('closer',20));
    const prior = advance(44);
    assert.throws(()=>send(1,[],()=>{throw Error('cancel finish');}),/cancel finish/);
    assert.equal(host.state,prior);
    assert.deepEqual(sounds,['4221001']);
    const finish = advance(1);
    assert.equal(finish.action,'assassinationS');
    assert.equal(finish.root.children.find(n=>n.key===map.player.nodeKey).children[0].attrs.action,'assassinationS');
    const fx = finish.root.children.filter(n=>n.tag==='ms-effect' && n.attrs.visible==='true');
    const origin = branch => Number(fx.find(n=>n.data.clip.frames[0].resource.key.includes('/4221001/'+branch+'/')).attrs['world-x']);
    assert.equal(origin('effect'),before.movement.worldX);
    assert.equal(origin('special'),finish.movement.worldX);
    assert.equal(finish.skills.effects.find(e=>e.id==='finish4221001').elapsedMs,8);
    assert.ok(Math.abs(finish.movement.worldX-prior.movement.worldX-(facing==='left'?-100:100))<0.5);
    assert.equal(requests.length,1);
    assert.deepEqual(sounds,['4221001','finish4221001']);
    advance(4);
    assert.deepEqual(requests.map(r=>[r.serial,r.nodeIndex,r.lines,r.atMs-before.movement.simulationTimeMs]),
      [[3,0,3,692],[3,1,1,1672]]);
    assert.deepEqual(requests[1].targets.map(t=>[t.key,t.damage]),[['original',[10]]]);
    assert.equal(advance(14).skills.activeCast,null);
  }
  for (const change of ['none','immune','night','expired']) {
    const {host,combat,send,requests,sounds} = setup(change==='night' ? {role:{...equipLoadout(ship,night),boss:null}} : {});
    if (change==='none') combat.receivers=[];
    if (change==='immune') combat.canAttach=()=>false;
    if (change==='expired') host.state.skills.darkSightMs=20;
    const visible=send(1,change==='expired' ? [] : ['east']);
    assert.equal(visible.skills.darkSightMs,0);
    assert.equal(visible.skills.activeCast,null);
    assert.equal(visible.skills.serial,2);
    assert.deepEqual([requests,sounds],[[],[]]);
  }
  for (const change of ['died','respawned','moved','immune','miss','swim']) {
    const role = change==='swim' ? {...map,mapEnvironment:{...map.mapEnvironment,swim:true}} : map;
    const {send,advance,combat,mob,requests,sounds} = setup({role});
    if (change==='miss') combat.evaluate=()=>0;
    send(1,['east']);
    advance(34);
    assert.equal(requests[0].lines,3);
    if (change==='died') combat.receivers[2].alive=false;
    if (change==='respawned') combat.receivers[2].spawnedAt++;
    if (change==='moved') combat.receivers[2]=mob('original',180);
    if (change==='immune') combat.canAttach=()=>false;
    advance(49);
    assert.equal(requests.length,change==='miss' ? 2 : 1,change);
    assert.equal(sounds.includes('finish4221001'),change==='miss',change);
  }
});

test('Assassinate splits HP loss into two batches and schedules only successful line sounds', async () => {
  const {value:preset} = await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  const ship = equipLoadout(configureEncounter(records.get('map200090010'),
    {loadout:'chief-bandit',balrogCount:1}),preset);
  const {boss} = ship, slot = boss.slots[0];
  const mob = createMonster(slot,boss.templates[slot.templateId],5000,boss.event);
  const state = {time:5000,mobs:[mob],numbers:[],seed:42};
  const hp = mob.hp;
  function strike(nodeIndex,damage) {
    const request = {id:'4221001',serial:1,nodeIndex,targets:[{key:mob.key,hit:true,damage}]};
    const committed = settle(state,request,ship);
    const sounds = [];
    damageSounds(sounds,state,committed,mob,boss,ship);
    for (let t=0;t<=320;t+=20) lineHitSounds(sounds,{...state,time:state.time+t},ship,mob);
    return sounds.map(c=>c.data.clip);
  }
  assert.deepEqual(strike(0,[10,0,30]),['Damage','Damage']);
  assert.equal(mob.hp,hp-40);
  assert.deepEqual(state.numbers.map(row=>row.at),[5000,5240,5320]);
  assert.deepEqual(state.numbers.map(row=>state.numbers[0].y-row.y),[0,30,60]);
  state.time+=980;
  assert.deepEqual(strike(1,[15]),['Damage']);
  assert.equal(mob.hp,hp-55);
  assert.equal(state.numbers.at(-1).at,5980);
  state.time+=2000;
  mob.hp=1;
  assert.deepEqual(strike(0,[10,10,10]),['Die']);
  assert.equal(mob.hp,0);
});

test('Chief Bandit uses the deck exception, rolls back on rejection and never retargets a stale lock', async t => {
  const {value:preset} = await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  const ship = equipLoadout(configureEncounter(structuredClone(records.get('map200090010')),
    {loadout:'chief-bandit',balrogCount:1}),preset);
  assert.equal(ship.boss.numbers.length,17);
  const start = buildArrivalMovementState({x:240,y:161},ship.footholdCollisionPlan,
    {mapEnvironment:ship.mapEnvironment,facing:'right'});
  const jumper = createMapHost({...ship,boss:null},start);
  t.after(()=>jumper.close());
  const jump = (ticks,jumpPressed=false) => jumper.publish({viewport,ticks,jumpPressed,held:jumpPressed?['south']:[]},()=>{});
  for (let i=0;i<10 && !jumper.state.movement.grounded;i++) jump(8);
  assert.ok(ship.mapEnvironment.fieldLimit & 2);
  jump(1,true);
  jump(5);
  assert.equal(jump(1,true).movement.flashJump.id,'4111006');
  const combat = {receivers:[{key:'a',active:true,alive:true,spawnedAt:1,worldX:300,
    body:{left:290,right:310,top:100,bottom:162}}],evaluate:()=>10};
  const host = createMapHost({...ship,boss:null},start);
  t.after(()=>host.close());
  const send = (ticks,presses=[],render=()=>{}) => host.publish({viewport,ticks,presses,combat},render);
  for (let i=0;i<10 && !host.state.movement.grounded;i++) send(8);
  const prior = host.state;
  assert.throws(()=>send(1,['leftBumper'],()=>{throw Error('rollback');}),/rollback/);
  assert.equal(host.state,prior);
  const cast = send(1,['leftBumper']);
  assert.equal(cast.action,'assaulter');
  const originX = prior.movement.worldX;
  // Ground friction on the sloping deck runs on the same tick as the landing.
  assert.ok(Math.abs(cast.movement.worldX-originX-200) < 0.5);
  assert.equal(cast.movement.contact.footholdId,10);
  const effects = cast.root.children.filter(n=>n.tag==='ms-effect' && n.attrs.visible==='true');
  const at = branch => Number(effects.find(n=>n.data.clip.frames[0].resource.key.includes('/'+branch+'/')).attrs['world-x']);
  assert.equal(at('remain'),originX);
  assert.equal(at('effect'),cast.movement.worldX);
  combat.receivers[0].spawnedAt++;
  for (let i=0;i<3;i++) assert.equal(send(8).requests.length,0);
  const [released] = send(2).requests;
  assert.equal(released.originX,originX);
  assert.deepEqual(released.targets,[]);
  const {boss} = ship;
  const slot = boss.slots[0];
  const mob = createMonster(slot,boss.templates[slot.templateId],5000,boss.event);
  const state = {time:5000,mobs:[mob],numbers:[],seed:42};
  const hp = mob.hp;
  function strike(serial,damage) {
    const request = {id:'4201005',serial,targets:[{key:mob.key,hit:damage.some(n=>n>0),damage}]};
    settle(state,request,ship);
    const cues = [];
    damageSounds(cues,state,request,mob,boss,ship);
    for (let offset=0;offset<=600;offset+=20) lineHitSounds(cues,{...state,time:state.time+offset},ship);
    return cues.map(c=>c.data.clip);
  }
  assert.deepEqual(strike(1,[10,0,20,30,40,50]),Array(5).fill('hit4201005'));
  assert.deepEqual(state.numbers.map(n=>state.numbers[0].y-n.y),[0,30,60,90,120,150]);
  assert.equal(mob.hp,hp-150);
  assert.deepEqual(state.numbers.map(n=>n.at),[5000,5120,5240,5360,5480,5600]);
  state.time += 840;
  assert.deepEqual(strike(2,Array(6).fill(0)),[]);
  assert.equal(mob.hp,hp-150);
  assert.deepEqual(state.numbers.slice(6).map(n=>n.at),[5840,5960,6080,6200,6320,6440]);
  settle(state,{...released,targets:[{key:mob.key,hit:true,damage:[10]}]},ship);
  assert.equal(mob.stunnedUntil,undefined);
  mob.hp = 15;
  assert.deepEqual(strike(3,Array(6).fill(10)),['Die',...Array(6).fill('hit4201005')]);
});

test('Assaulter stuns only live summons on a successful roll and shows the marker until expiry',async t => {
  const {value:preset} = await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  const altar = equipLoadout(ordinaryAltar(),preset);
  const host = armHost(altar,-80);
  t.after(()=>host.close());
  const tick = () => host.publish({ticks:1,viewport},()=>{});
  const {boss} = tick();
  spawnBatch(boss,altar,['6130104','6130104'],boss.mobs[8]);
  const summons = boss.mobs.filter(m => m.part === 'summon' && m.hp);
  const strike = (mob,seed) => {
    boss.seed = seed;
    settle(boss,{id:'4211002',stun:preset.set.definitions['4211002'].stun,serial:seed,
      targets:[{key:mob.key,hit:true,damage:[1]}]},altar);
  };
  // After the one-digit jitter draw, these seeds roll 8 and 91 respectively.
  strike(summons[0],42);
  strike(summons[1],7);
  assert.equal(summons[0].stunnedUntil,boss.time+4000);
  assert.ok(!summons[1].stunnedUntil);
  const markers = result => result.root.children.filter(n=>n.tag==='ms-effect' && n.attrs.visible==='true' &&
    n.data.clip.frames[0].resource.key.startsWith('skill/4211002/mob/'));
  const after = tick();
  assert.equal(markers(after).length,1);
  after.boss.mobs.find(m=>m.key===summons[0].key).stunnedUntil = after.boss.time + 20;
  assert.equal(markers(tick()).length,0);
});

test('three mage spells use one configured hit, including overlapping boss boxes and stale locks', () => {
  for (const [role, id, deadline, cap] of [['ice-lightning','2211003',900,1],['fire-poison','2111002',1200,6],['blaze-wizard','12101006',720,6]]) {
    const entry = payload.content.find(e => e.namespace === 'struct.BossBattleLoadouts' && e.key === role);
    const {set} = JSON.parse(Buffer.from(entry.body,'base64'));
    assert.equal(set.buttons.leftBumper,id);
    const spell = set.definitions[id];
    assert.deepEqual(spell.level,{mobCount:cap});
    for (const dir of [-1,1]) {
      const movement = {worldX:0,worldY:0,facing:dir<0?'left':'right',grounded:true,simulationTimeMs:0};
      const pool = Array.from({length:8}, (_,i) => {
        const worldX = dir * (50+10*i);
        const body = {left:worldX-8,right:worldX+8,top:-60,bottom:0};
        return {key:'boss'+i,active:true,alive:true,worldX,body,spawnedAt:1,...(!i && {hitBoxes:[body,body]})};
      });
      for (const stale of [false,true]) {
        const requests = [];
        const cast = admitSkill(initialSkills(),spell,movement,0,pool);
        const receivers = stale ? [{...pool[0],spawnedAt:2},...pool.slice(1)] : pool;
        const combat = {receivers,evaluate:()=>3141};
        const before = stepSkills(cast,movement,1,deadline-20,requests,spell.body.prepare ? {...combat,receivers:pool} : combat);
        if (spell.body.prepare) {
          assert.equal(cast.activeCast.locked,undefined);
          assert.equal(before.activeCast.locked.length,6);
          const moved = {...movement,worldX:600,facing:'left'};
          const alternate = stepSkills(cast,moved,1,900,[],combat);
          assert.deepEqual(alternate.activeCast.locked,[]);
          assert.equal(alternate.activeCast.facing,'left');
          assert.equal(alternate.effects[0].castOrigin.worldX,600);
          assert.equal(alternate.effects[0].endMs,2350);
        }
        assert.equal(requests.length,0);
        stepSkills(before,{...movement,simulationTimeMs:deadline-20},1,spell.body.durationMs,requests,combat);
        assert.equal(requests.length,1);
        assert.equal(requests[0].atMs,deadline);
        assert.deepEqual(requests[0].targets.map(t=>t.key),pool.slice(Number(stale),cap).map(t=>t.key));
        for (const target of requests[0].targets) assert.deepEqual(target.damage,[3141]);
      }
    }
  }
});

test('MG5 release locks, piercing order and delayed hits use configured damage only', () => {
  for (const [role,id,atMs,limit] of [['ice-lightning','2211002',350,6],['fire-poison','2111006',640,1],['blaze-wizard','12111006',540,6]]) {
    const entry = payload.content.find(e => e.namespace === 'struct.BossBattleLoadouts' && e.key === role);
    const {set} = JSON.parse(Buffer.from(entry.body,'base64'));
    assert.equal(set.buttons.rightBumper,id);
    const spell = set.definitions[id];
    const movement = {worldX:0,worldY:0,facing:'right',grounded:true,simulationTimeMs:0};
    const receivers = Array.from({length:7},(_,i)=>{
      const worldX = 61+23*i;
      const body = {left:worldX-1,right:worldX+1,top:-60,bottom:0};
      return {key:'mob'+i,active:true,alive:true,worldX,worldY:0,body,hitBoxes:[body,body],spawnedAt:1};
    });
    for (const [stale,immune] of [[true,false],[false,false],[false,true]]) {
      let skills = admitSkill(initialSkills(),spell,movement,0,receivers);
      const requests = [];
      for (let t=0;t<1500;t+=20) {
        const current = stale && t>=atMs && limit===1 ? [{...receivers[0],spawnedAt:2},...receivers.slice(1)] : receivers;
        skills = stepSkills(skills,{...movement,simulationTimeMs:t},1,20,requests,{receivers:current,evaluate:()=>immune ? 0 : 4123});
        if (t+20<atMs || (spell.projectile && t+20===atMs)) assert.equal(requests.length,0);
      }
      const targets = requests.flatMap(r=>r.targets);
      assert.deepEqual(targets.map(t=>t.key),receivers.slice(0,stale && limit===1 ? 0 : limit).map(t=>t.key));
      for (const [i,t] of targets.entries()) {
        assert.equal(t.targetIndex,i);
        assert.deepEqual(t.damage,[immune ? 0 : 4123]);
        assert.equal(t.hit,!immune);
      }
      if (!spell.projectile) assert.equal(requests[0].freezeMs,2000);
      assert.ok(!skills.projectile);
    }
  }
});

test('Poison Mist reuses fixed lanes and exposes covered points at the surviving cast age', () => {
  const {set} = JSON.parse(Buffer.from(payload.content.find(e =>
    e.namespace === 'struct.BossBattleLoadouts' && e.key === 'fire-poison').body,'base64'));
  const {clip,...mist} = set.tracks.find(t=>t.mist);
  const tracks = [0,1,2].map(lane=>({...mist,lane}));
  const hosts = tracks.map(t=>({key:'mist'+t.lane,data:{clip},attrs:{visible:'false'}}));
  const scene = new Map(hosts.map(h=>[h.key,h]));
  const zone = (serial,lane,worldX) => ({serial,lane,origin:{worldX,worldY:0},ageMs:200,
    id:'2111003',spec:set.definitions['2111003'].zone});
  const a = zone(7,2,0), b = zone(8,0,200), c = zone(9,1,200);
  function publish(zones) {
    const changed = [];
    projectTracks(tracks,hosts,{areas:{zones,statuses:[]},effects:[]},{},p=>{
      const node = scene.get(p.key);
      if (p.data) changed.push(p.key);
      scene.set(p.key,{...node,data:{...node.data,...p.data?.set},attrs:{...node.attrs,...p.attrs.set}});
    },null,scene);
    return changed;
  }
  assert.deepEqual(publish([a,b,c]),['mist0','mist2']);
  assert.equal(scene.get('mist0').data.clip.particles.sprites.length,12);
  assert.equal(scene.get('mist1').attrs.visible,'false');
  assert.deepEqual(publish([a,b,c]),[]);
  assert.deepEqual(publish([{...b,ageMs:720},c]),['mist0']);
  assert.equal(scene.get('mist0').data.clip.particles.sprites.length,22);
  assert.equal(scene.get('mist0').attrs['elapsed-ms'],'720');
  assert.equal(scene.get('mist2').attrs.visible,'false');
  assert.deepEqual(publish([c]),['mist1']);
  assert.equal(scene.get('mist1').attrs.visible,'true');
});

test('MG6 authored selectors, density and flight clock remain separate from differential probes', () => {
  const load = id => JSON.parse(Buffer.from(payload.content.find(e =>
    e.namespace === 'struct.BossBattleLoadouts' && e.key === id).body,'base64')).set;
  const ice = load('ice-lightning'), fire = load('fire-poison'), blaze = load('blaze-wizard');
  assert.equal(ice.definitions['2121005'].summon.priority,2121003);
  assert.equal(ice.tracks.find(t=>t.id === 'hit2121005').pos,1);
  const pillar = blaze.tracks.find(t=>t.id === 'hit12101006');
  assert.deepEqual([pillar.pos,pillar.hitAfter,blaze.definitions['12101006'].nodes[0].atMs],[3,720,720]);
  for (const t of [...fire.tracks,...blaze.tracks].filter(t=>t.branch === 'mob')) assert.deepEqual([t.pos,t.repeat],[2,1]);
  const {clip,mist} = fire.tracks.find(t=>t.mist);
  const origin = {worldX:0,worldY:0};
  assert.equal(mistLayout(clip.frames,mist,1,origin).length,22);
  const probe = {...mist,columns:{insetFactor:.5,stepFactor:.8}};
  for (const worldY of [0,300]) {
    const sample = mistLayout(clip.frames,probe,1,{...origin,worldY});
    assert.equal(sample.length,40);
    assert.deepEqual([...new Set(sample.map(t=>t.x))],[-200,-160,-112,-60,-7,44,88,137,174]);
    for (const [i,t] of sample.entries()) {
      const next = sample[i+1];
      if (t.x === next?.x) assert.equal(next.y,Math.trunc(worldY+t.y+clip.frames[t.first].height*.8)-worldY);
    }
  }
  const speed = fire.definitions['2111006'].projectile.speed;
  assert.deepEqual([250*1000/speed,250*1.5],[312.5,375]);
});

test('062 mage and OpenMS area starts use the real loadout and movement state', () => {
  for (const role of ['fire-poison','ice-lightning','blaze-wizard']) {
    const entry = payload.content.find(e=>e.namespace==='struct.BossBattleLoadouts' && e.key===role);
    const {set} = JSON.parse(Buffer.from(entry.body,'base64'));
    for (const id of [set.buttons.leftBumper,set.buttons.rightBumper,set.buttons.north]) {
      const initial = initialSkills();
      for (const mode of ['jump','fall']) {
        const next = admitSkill(initial,set.definitions[id],{mode,grounded:false,facing:'right',worldX:0,worldY:0,simulationTimeMs:0},0);
        assert.equal(next !== initial,['12101006','12111006'].includes(id),id);
      }
    }
  }
});

test('MG6 fixed zones settle live boss parts once per pulse through the configured evaluator', () => {
  for (const [role,id,atMs,chance] of [['fire-poison','2111003',1000,70],['blaze-wizard','12111005',1260,80]]) {
    const entry = payload.content.find(e => e.namespace === 'struct.BossBattleLoadouts' && e.key === role);
    const {set} = JSON.parse(Buffer.from(entry.body,'base64'));
    assert.equal(set.buttons.north,id);
    const spell = set.definitions[id];
    assert.equal(spell.nodes[0].atMs,atMs);
    assert.equal(spell.zone.chance,chance);
    assert.equal(spell.zone.durationMs,40000);
    spell.zone.chance = 100;
    const body = {left:-50,right:50,top:-70,bottom:0};
    const pool = Array.from({length:21},(_,i)=>({key:'arm'+i,active:true,alive:true,
      worldX:0,body,hitBoxes:[body,body],spawnedAt:1}));
    const movement = {worldX:0,worldY:0,facing:'right',grounded:true,simulationTimeMs:0};
    let skills = admitSkill(initialSkills(),spell,movement,0,pool);
    const hits = [];
    for (let t=20;t<=atMs+4500;t+=20) {
      if (t === atMs+3100) pool[0].spawnedAt++;
      const combat = {receivers:pool,evaluate:()=>4123};
      const direct = [];
      skills = stepSkills(skills,{...movement,worldX:1000,simulationTimeMs:t-20},1,20,direct,combat);
      assert.equal(direct.length,0);
      skills = advanceBossAreas(skills,set.definitions,direct,()=>combat,1,t,(state,request)=>{
        hits.push([request.atMs-atMs,request.targets.length]);
        for (const target of request.targets) assert.deepEqual(target.damage,[4123]);
        return state;
      });
      if (t >= atMs) assert.equal(skills.areas.zones[0].origin.worldX,0);
    }
    assert.deepEqual(hits,[[3500,20],[4500,20]]);
    assert.ok(!initialSkills(null,skills).areas);
  }
});

test('a staggered area cannot give a boss part a second chance after a missed roll',()=>{
  const body={left:-20,right:20,top:-50,bottom:0};
  const part={key:'arm',active:true,alive:true,worldX:0,hitBoxes:[body,body],spawnedAt:1};
  const combat=()=>({receivers:[part],evaluate:()=>4123});
  for (const [role,id] of [['fire-poison','2111003'],['blaze-wizard','12111005']]) {
    const entry=payload.content.find(e=>e.namespace==='struct.BossBattleLoadouts' && e.key===role);
    const {set:{definitions}}=JSON.parse(Buffer.from(entry.body,'base64'));
    const hits=[];
    let state=initialSkills();
    for(let ms=0;ms<=5500;ms+=20) {
      if(ms===0 || ms===1500) state={...state,placement:{id,serial:ms===0?1:2,
        origin:{worldX:ms===0?0:100,worldY:0},facing:'left',spec:{...definitions[id].zone,chance:ms===0?0:100}}};
      if(ms===3800) Object.assign(body,{left:240,right:260});
      state=advanceBossAreas(state,definitions,[],combat,1,ms,(next,request)=>{
        hits.push([request.atMs,request.serial,request.targets.length]);
        return next;
      });
      if(ms===4000) assert.equal(state.areas.statuses.length,0);
    }
    assert.deepEqual(hits,[[5500,2,1]]);
    Object.assign(body,{left:-20,right:20});
  }
});

test('062 boss projectile stays on a moving part and the summon waits for its own clock', () => {
  const load = role => JSON.parse(Buffer.from(payload.content.find(e =>
    e.namespace==='struct.BossBattleLoadouts' && e.key===role).body,'base64')).set.definitions;
  const spell = load('fire-poison')['2111006'];
  const movement = {worldX:0,worldY:0,facing:'right',grounded:true,simulationTimeMs:0,contact:{footholdId:1}};
  const part = x => ({key:'arm',spawnedAt:4,active:true,alive:true,worldX:x,worldY:0,
    hitBoxes:[{left:x-5,right:x+5,top:-60,bottom:-28},{left:x-20,right:x+20,top:-90,bottom:-65}]});
  const requests = [];
  let skills = admitSkill(initialSkills(),spell,movement,0,[part(250)]);
  for (let t=20;t<=900;t+=20) {
    const receiver = {...part(290),invincible:t===740};
    skills = stepSkills(skills,{...movement,simulationTimeMs:t-20},1,20,requests,
      {receivers:[receiver],evaluate:()=>3012});
    if (t===640 || t===740) assert.equal(skills.projectile.worldX,t===640 ? 90 : 170);
  }
  assert.deepEqual(requests.map(r=>[r.atMs,r.targets[0].key,r.targets[0].damage]),[[900,'arm',[3012]]]);
  const definitions = load('ice-lightning');
  const field = {mapId:'200090010',footholdCollisionPlan:{segments:[{id:1,x1:-500,x2:500,y1:0,y2:0,layer:1}]}};
  const combat = () => ({receivers:[part(40)],evaluate:()=>3012});
  const hits = [];
  let state = {...initialSkills(),summon:{id:'2121005',serial:1}};
  for (let t=20;t<=7140;t+=20) {
    state = advanceBossAreas(state,definitions,[],combat,1,t,(next,r)=>{
      hits.push([r.atMs,r.targets[0].damage]);
      return next;
    },field,{...movement,layer:1});
  }
  assert.deepEqual(hits,[[4120,[3012]],[7140,[3012]]]);
});

test('MG6 Fire Poison Combination requires a positive impact and never transfers poison to a replacement', () => {
  const entry = payload.content.find(e => e.namespace === 'struct.BossBattleLoadouts' && e.key === 'fire-poison');
  const {set} = JSON.parse(Buffer.from(entry.body,'base64'));
  const id = '2111006', spell = set.definitions[id];
  assert.deepEqual(spell.poison,{chance:70,durationMs:40000});
  spell.poison.chance = 100;
  const receiver = {key:'boss',active:true,alive:true,spawnedAt:1};
  const combat = () => ({receivers:[receiver],evaluate:()=>3012});
  const direct = hit => [{id,serial:1,facing:'right',originX:0,originY:0,targets:[{...receiver,hit}]}];
  assert.ok(!advanceBossAreas(initialSkills(),set.definitions,direct(false),combat,1,0).areas);
  let state = advanceBossAreas(initialSkills(),set.definitions,direct(true),combat,1,0);
  const times = [];
  for (let t=20;t<=2000;t+=20) {
    if (t===1500) receiver.spawnedAt++;
    state = advanceBossAreas(state,set.definitions,[],combat,1,t,(current,request)=>{
      times.push(request.atMs);
      assert.deepEqual(request.targets[0].damage,[3012]);
      return current;
    });
  }
  assert.deepEqual(times,[1000]);
  assert.ok(!state.areas);
});

test('packaged Boss Battle registers its chooser and both forms with three workers', () => {
  assert.deepEqual(JSON.parse(payload.gameEntryText).subsystems.map(s => s.key), ['base','boss-map','game-settings']);
  const script = payload.content.find(e => e.key === 'game-settings/game-settings.browser.js');
  const browser = Buffer.from(script.body, 'base64').toString('utf8');
  assert.match(browser, /bb-settings/);
  assert.match(browser, /bb-basic-menu/);
  assert.match(browser, /avatar-setting/);
  assert.match(browser, /boss-setting/);
  for (const source of [browser, ...payload.executables.map(e => e.source)]) {
    assert.doesNotMatch(source, /wt-basic-menu|wt-map-router|wt-settings/);
  }
});

test('original hub physics and four level 30 skills on five maps with configurable encounters', async () => {
  for (const key of ['footholdCollisionPlan', 'ropeCollisionPlan', 'movementConfig', 'mapEnvironment']) assert.deepEqual(field[key], original[key]);
  assert.equal(field.mapId, '910000000');
  assert.equal(field.npcOrderKeys.length, 6);
  assert.ok(!('mobPlan' in field) && !('portalLogicalIndex' in field));
  const roles = ['dragon-knight','ice-lightning','fire-poison','blaze-wizard','bishop','archer','marksman','brawler','striker','night-lord','chief-bandit','captain','dawn-warrior','paladin','hero'];
  // The default Dragon Knight is embedded in the maps. The preview has its own record.
  assert.deepEqual(payload.content.filter(e => e.namespace === 'struct.BossBattleLoadouts').map(e => e.key).sort(),
    [...roles.slice(1),'preview'].sort());
  assert.equal(payload.content.filter(e => e.kind === 'record').length, 5 + roles.length);
  const mob = payload.content.filter(e => e.namespace === 'resource.Mob');
  assert.equal(mob.filter(e => e.key.startsWith('mob/8150000/')).length, 57);
  const altar = mob.filter(e => e.key.startsWith('mob/88'));
  const attacks = altar.filter(e => e.key.split('/')[2].startsWith('attack'));
  assert.equal(altar.length - attacks.length, 273);
  // Only the core effect and hit images are pooled. Preserve every logical frame and per-stage timing.
  const shared = 19 + 5 + 16 + 3 + (areaEnabled ? 19 + 4 : 0);
  assert.equal(attacks.length, 348 + (areaEnabled ? 123 : 0) + (radiusEnabled ? 28 : 0) - 2 * shared);
  const core = records.get('map280030000').boss;
  for (const [name, effects, hits] of [['attack1',19,5],['attack2',17,6],['attack3',19,4]]) {
    if (name === 'attack3' && !areaEnabled) continue;
    for (const id of altarIds.slice(8)) {
      const frames = core.onDemand[id][name].effect.frames;
      const hit = core.templates[id].attacks[name].hit;
      assert.deepEqual([frames.length, hit.length], [effects, hits]);
      assert.deepEqual(frames, core.onDemand['8800000'][name].effect.frames);
      assert.deepEqual(hit.map(f => f.resource), core.templates['8800000'].attacks[name].hit.map(f => f.resource));
      for (const {resource} of [...frames, ...hit]) assert.ok(attacks.some(a => a.key === resource.key));
    }
  }
  assert.ok(altar.every(e => altarIds.includes(e.key.split('/')[1]) &&
    ['stand', 'hit1', 'die1', 'attack1', 'attack2', 'attack3'].includes(e.key.split('/')[2])));
  assert.ok(payload.content.some(e => e.namespace === 'resource.Skill'));
  assert.deepEqual(payload.presentation.scripts.map(r => r.key.split('/')[0]), ['controls', 'ms-viewport', 'ms-avatar', 'ms-mob', 'ms-npc', 'ms-skill-visual', 'ms-field', 'ms-audio', 'boss-hud', 'core-preload', 'game-settings']);
  const report = JSON.parse(await readFile(resolve(projectRoot, 'dist/build-report.json')));
  const clockIds = ['8500000','8500001','8500002',...Array(4).fill('8500003'),...Array(4).fill('8500004')];
  const caveIds=['8510000','8520000',...Array(10).fill('8510100')];
  assert.equal(report.mapMonsters, 81);
  assert.deepEqual(report.maps.map(m => m.bosses.length), [0, 12, 46, 11, 12]);
  assert.equal(records.get('map220080001').boss.event.kind,'sequence');
  const cave=records.get('map230040420').boss;
  assert.deepEqual(cave.event.sequence,caveIds.slice(0,2));
  assert.equal(cave.event.parallel,true);
  assert.equal(Object.keys(cave.spells).length,12);
  const module = payload.executables.find(e => e.logicalModule === 'subsystems/boss-map.mjs');
  assert.equal(module.contentVersion, 'sha256:' + sha256(module.source));
  for (const name of ['BOSS_BATTLE_MAP_INVALID_STATE', 'BOSS_BATTLE_MAP_FAILED']) assert.ok(module.source.includes(name));
  for (const path of ['projects/shared/game-flow/map-session.mjs', 'projects/boss-battle/systems/boss-map/game-session.mjs',
    'projects/boss-battle/systems/boss-map/subsystem.mjs']) assert.ok(report.runtimeInputs.includes(path), path);
  assert.deepEqual(report.maps.map(m => m.mapId === '280030000' ? m.bosses.slice(0, 11) : m.bosses),
    [[], Array(12).fill('8150000'), altarIds, clockIds, caveIds]);
  assert.equal(report.playerSkills, 4);
  assert.deepEqual(report.skillCache, skillBudget(payload.content));
  const {peaks, shipSlots, scenes, market} = report.skillAudit;
  assert.equal(scenes.length, roles.length * (4 + 5 + 2));
  for (const side of ['left','right']) assert.equal(scenes.filter(s => s.side === side).length, roles.length);
  assert.deepEqual(shipSlots.hero,{1:18,2:18,4:18,8:18,12:18});
  assert.deepEqual(shipSlots.paladin,{1:12,2:12,4:12,8:12,12:12});
  assert.equal(peaks.rgba.map, '280030000');
  assert.equal(peaks.rgba.actions.length, 2);
  assert.equal(peaks.rgba.rgba, report.skillCache.maxBytes);
  assert.equal(peaks.images.images, report.skillCache.maxResources);
  assert.ok(market.panel.rgba.rgba > 0 && market.swap.rgba.rgba > 0);
  for (const role of roles.filter(id=>id!=='hero' && id!=='paladin')) {
    assert.deepEqual(shipSlots[role], role==='dawn-warrior' ? {1:42,2:42,4:42,8:42,12:42} : role === 'night-lord' ? {1:36,2:36,4:36,8:36,12:36}
      : role === 'marksman' ? {1:4,2:8,4:16,8:22,12:22}
      : role === 'archer' ? {1:24,2:24,4:24,8:24,12:24}
      : role === 'bishop' || role === 'striker' ? {1:3,2:6,4:11,8:15,12:15}
      : role === 'brawler' ? {1:5,2:6,4:8,8:12,12:12}
      : role === 'chief-bandit' ? {1:17,2:22,4:32,8:42,12:42}
      : role === 'captain' ? {1:16,2:24,4:40,8:42,12:42}
      : {1:3, 2:6, 4:7, 8:7, 12:7});
  }
  assert.deepEqual(skillBudget([]), {maxBytes: 32 * 1024 ** 2, maxResources: 320});
  assert.ok(report.skillCache.maxBytes > SKILL_PRELOAD_LIMITS.maxBytes);
  const visual = payload.content.find(e => e.namespace === 'resource.Presentation' && e.key.startsWith('ms-skill-visual/'));
  assert.ok(Buffer.from(visual.body, 'base64').toString().includes(JSON.stringify({...report.skillCache, concurrency: 2})));
  assert.deepEqual(report.skillLevels, {1311001: 30, 1311003: 30, 1311006: 30, 1321003: 30});
  assert.equal(report.source.freeMarket.formatVersion, 1);
  assert.equal(report.source.freeMarket.fieldSha256, field.sourceSha256);
  assert.ok(report.runtimeInputs.includes('src/content/map/world-order.mjs'));
  assert.ok(!report.runtimeInputs.some(n => n.startsWith('msc/components/ms-map-adapter/')));
  assert.ok(report.runtimeInputs.some(n => n.startsWith('src/presentation/components/')));
  assert.ok(report.runtimeInputs.some(n => n.startsWith('src/presentation/projection/')));
  assert.ok(report.runtimeInputs.some(n => n.startsWith('src/simulation/')));
  assert.ok(report.runtimeInputs.every(n => !n.startsWith('projects/world-travel/')));
  const songs = payload.content.filter(r => r.namespace === 'resource.Sound');
  const brawler = payload.content.find(e => e.namespace === 'struct.BossBattleLoadouts' && e.key === 'brawler');
  const cues = Object.values(JSON.parse(Buffer.from(brawler.body, 'base64')).set.sounds);
  assert.equal(cues.length, 21);
  for (const id of ['ice-lightning','fire-poison','blaze-wizard','bishop','archer','marksman','night-lord','chief-bandit','dawn-warrior']) {
    const entry = payload.content.find(e => e.namespace === 'struct.BossBattleLoadouts' && e.key === id);
    cues.push(...Object.values(JSON.parse(Buffer.from(entry.body,'base64')).set.sounds));
  }
  assert.equal(cues.length, 89);
  const striker = payload.content.find(e => e.namespace === 'struct.BossBattleLoadouts' && e.key === 'striker');
  const punchSounds = JSON.parse(Buffer.from(striker.body,'base64')).set.sounds;
  assert.equal(Object.keys(punchSounds).length,14);
  assert.ok(punchSounds.loop15101003 && punchSounds['15100004']);
  cues.push(...Object.values(punchSounds));
  const captain = payload.content.find(e => e.namespace === 'struct.BossBattleLoadouts' && e.key === 'captain');
  const captainCues = JSON.parse(Buffer.from(captain.body,'base64')).set.sounds;
  assert.deepEqual(Object.keys(captainCues).sort(),['5201002','5201004','5210000','5221006','5221007','5221008',
    'hit5201002','hit5201004','hit5210000','hit5221007','hit5221008']);
  cues.push(...Object.values(captainCues));
  assert.deepEqual(cues.filter(c=>c.key.startsWith('skill/4221001/')).map(c=>c.key).sort(),
    ['skill/4221001/Use','skill/4221001/Use2']);
  const paladin = payload.content.find(e => e.namespace === 'struct.BossBattleLoadouts' && e.key === 'paladin');
  const sounds = JSON.parse(Buffer.from(paladin.body,'base64')).set.sounds;
  for (const branch of [1,2,3,5]) assert.ok(sounds['1221009_'+branch]);
  cues.push(...Object.values(sounds));
  const hero = payload.content.find(e => e.namespace === 'struct.BossBattleLoadouts' && e.key === 'hero');
  cues.push(...Object.values(JSON.parse(Buffer.from(hero.body,'base64')).set.sounds));
  assert.equal(cues.filter(c => c.key === 'skill/4111006/Use').length, 2);
  assert.deepEqual(Object.keys(field.drops.sounds).sort(), ['DropItem', 'PickUpItem']);
  cues.push(...Object.values(field.drops.sounds));
  assert.equal(songs.length, 56 + 18 + 1 + 17 + new Set(cues.map(c => c.key)).size + (areaEnabled ? 3 : 0) + (radiusEnabled ? 2 : 0));
  assert.deepEqual(songs.filter(r => r.key.startsWith('Bgm')).map(r => [r.key, Buffer.byteLength(r.body, 'base64')]),
    [['Bgm00/FloralLife', 1376392], ['Bgm04/ArabPirate', 2842123], ['Bgm06/FinalFight', 881110], ['Bgm06/WelcomeToTheHell', 1788866],
      ['Bgm07/WhereverYouAre', 1875592], ['Bgm09/TimeAttack', 1174466], ['Bgm12/AquaCave', 1199543]]);
  const refs = new Set();
  for (const entry of payload.content.filter(e => e.namespace === 'struct.BossBattleField')) {
    const scene = JSON.parse(Buffer.from(entry.body, 'base64'));
    assert.deepEqual(scene.drops, field.drops);
    for (const ref of [scene.music, ...[scene.boss?.event.music].filter(Boolean), ...cues, ...Object.values(scene.skillSet.sounds), ...Object.values(scene.boss?.templates ?? {}).flatMap(t => Object.values(t.sounds))]) {
      const audio = songs.find(r => r.key === ref.key);
      assert.equal(audio.mime, 'audio/mpeg');
      assert.equal(ref.contentVersion, 'sha256:' + sha256(Buffer.from(audio.body, 'base64')));
      refs.add(ref.key);
    }
  }
  assert.equal(refs.size, songs.length);
  const audioBytes = songs.reduce((sum, song) => sum + Buffer.byteLength(song.body, 'base64'), 0);
  const warnings = payload.content.filter(e => e.namespace === 'resource.Effect' && e.key.includes('/areaWarning/'));
  assert.equal(warnings.filter(e=>e.key.startsWith('mob/88')).length, areaEnabled ? 35 : 0);
  assert.equal(warnings.filter(e=>e.key.startsWith('mob/85')).length,21);
  const caveBytes=payload.content.filter(e=>['resource.Mob','resource.Effect'].includes(e.namespace) &&
    caveIds.includes(e.key.split('/')[1])).reduce((sum,e)=>sum+Buffer.byteLength(e.body,'base64'),0);
  const altarBytes = payload.content.filter(e => ['resource.Mob','resource.Effect'].includes(e.namespace) &&
    report.maps[2].bosses.includes(e.key.split('/')[1])).reduce((sum, entry) => sum + Buffer.byteLength(entry.body, 'base64'), 0);
  const clockBytes = payload.content.filter(e => ['resource.Mob','resource.Effect'].includes(e.namespace) &&
    clockIds.includes(e.key.split('/')[1])).reduce((sum,e)=>sum+Buffer.byteLength(e.body,'base64'),0);
  const deckBytes = mob.filter(e => e.key.startsWith('mob/8150000/')).reduce((n, e) => n + Buffer.byteLength(e.body, 'base64'), 0);
  const nonAudioBytes = report.conservativeInstallationBytes - audioBytes;
  const temporaryWarningMiB = project.temporaryBudget.nonAudioWarningMiB;
  assert.deepEqual(report.installationSize, {audioBytes, nonAudioBytes, temporaryWarningMiB,
    mobImageBytesByMap: {'200090010': deckBytes, '280030000': altarBytes, '220080001': clockBytes, '230040420': caveBytes},
    overWarning: nonAudioBytes > temporaryWarningMiB * 1024 ** 2});
  for (const size of [192, 512]) {
    const icon = decodePng(await readFile(resolve(projectRoot, `dist/staging/boss-battle/icons/icon-${size}.png`)));
    assert.equal(icon.width, size); assert.equal(icon.height, size);
    assert.deepEqual(icon.rgba, paintIcon(size, 'boss-battle'));
  }
});

test('movement and depth match original Free Market rules; denied publication commits nothing', () => {
  const host = createMapHost(field);
  try {
    host.publish({viewport}, () => {});
    const committed = host.state.root;
    host.publish({viewport}, (nodes, root, _boss, edits) => {
      assert.deepEqual(edits, []);
      assert.deepEqual(nodes, []);
      assert.equal(root, committed, 'a zero-tick frame reuses the whole tree');
    });
    let reference = createMovementStateForMap({...field.player, platform: field.player.zM,
      mapEnvironment: field.mapEnvironment, segments: field.footholdCollisionPlan.segments});
    for (let tick = 0; tick < 350; tick++) {
      const held = tick < 80 ? ['left'] : tick < 180 ? ['right'] : tick < 230 ? ['down'] : tick < 300 ? ['up'] : [];
      const jump = tick === 40 || tick === 100 || tick === 205;
      if (jump) held.push('south');
      const before = host.state;
      if (tick % 37 === 0) {
        assert.throws(() => host.publish({viewport, ticks: 1, held, jumpPressed: jump}, () => { throw new Error('publication rejected'); }), /publication rejected/);
        assert.equal(host.state, before);
      }
      const intent = movementIntentFromHeldForState(held);
      reference = stepMovementForMap(reference, intent, field.footholdCollisionPlan, field.ropeCollisionPlan, field.movementConfig, field.mapEnvironment,
        {jumpPressed: jump && !intent.down, jumpHeld: intent.jump, dropPressed: jump && intent.down, fieldLimit: field.mapEnvironment.fieldLimit ?? 0});
      host.publish({viewport, ticks: 1, held, jumpPressed: jump}, () => {});
      assert.deepEqual(host.state.movement, reference, `tick ${tick}`);
      const ranks = worldRanks(field, reference), expected = freeMarketOrder(field, reference);
      for (const node of host.state.root.children) {
        if (Object.hasOwn(ranks, node.key)) assert.equal(node.attrs['stack-rank'], ranks[node.key], node.key);
      }
      assert.deepEqual([...expected].sort((a, b) => ranks[a] - ranks[b]), expected);
      assert.equal(new Set(Object.values(ranks)).size, Object.keys(ranks).length);
    }
    const before = host.state.movement;
    host.publish({viewport: {width: 800, height: 600}}, () => {});
    assert.equal(host.state.movement, before, 'resize does not consume a tick');
  } finally { host.close(); }
});

test('ambient NPC body and TV timing match original for 24 seconds', () => {
  const nodes = field.root.children.flatMap(n => n.children).filter(n => n.tag === 'ms-npc');
  assert.deepEqual(nodes.map(n => n.data.templateId), ['9030000', '9030100', '9250025', '9310082', '9310059', '9310022']);
  for (const {tick, frames} of freeMarketFrames(original.npcPlan, nodes, 1200)) {
    nodes.forEach((node, i) => {
      assert.deepEqual(ambientNpcState(node.data, tick * 20, tick), frames[i], `NPC ${i} tick ${tick}`);
    });
  }
});

test('held buttons inherited without a press in this scene do not start casting', () => {
  const idle = createMapHost(field), keys = createMapHost(field);
  try {
    for (let i = 0; i < 30; i++) {
      idle.publish({viewport, ticks: 8}, () => {});
      keys.publish({viewport, ticks: 8, held: ['west', 'east', 'north', 'skill1', 'skill2']}, () => {});
      assert.deepEqual(keys.state, idle.state);
    }
  } finally { idle.close(); keys.close(); }
});

test('held skills repeat only after admission, once per body even across batched ticks and retries', () => {
  for (const [button, duration, release] of [['leftBumper', 860, 477], ['rightBumper', 1120, 636],
    ['north', 2000, 1062], ['east', 640, 0]]) {
    const host = createMapHost(field), requests = [], sounds = [];
    const run = (ticks, presses = [], held = [button]) => {
      const s = host.publish({viewport, ticks, presses, held}, () => {}, cue => sounds.push(cue.data.clip));
      requests.push(...s.requests);
      return s;
    };
    try {
      run(1, [button]);
      for (let left = duration / 20 - 2; left > 0; left -= 8) run(Math.min(8, left));
      assert.equal(host.state.skills.serial, 1);
      const prior = host.state;
      assert.throws(() => host.publish({viewport, ticks: 3, held: [button]}, () => { throw Error('retry'); }), /retry/);
      assert.equal(host.state, prior);
      assert.equal(run(3).skills.serial, 2);
      for (let i = 0; i < 12; i++) run(8, [], []);
      assert.deepEqual(requests.map(r => r.atMs), [release, duration + release]);
      assert.deepEqual(sounds, Array(2).fill(field.skillSet.buttons[button]));
      assert.equal(host.state.skills.activeCast, null);
    } finally { host.close(); }
  }
});

const records = new Map(payload.content.filter(e => e.namespace === 'struct.BossBattleField').map(e =>
  [e.key, JSON.parse(Buffer.from(e.body, 'base64'))]));
for (const [tag, count] of [['ms-portal-visual', 4], ['ms-npc', 8]]) {
  test('local player overlaps ' + tag + ' in the correct order on every map', () => {
    let checked = 0;
    for (const map of records.values()) {
      const portal = tag === 'ms-portal-visual';
      for (const node of map.root.children.filter(n => portal ? n.tag === tag : n.children[0]?.tag === tag)) {
        const x = Number(node.attrs['world-x']), y = Number(node.attrs['world-y']);
        const host = createMapHost(map, buildArrivalMovementState({x, y}, map.footholdCollisionPlan,
          {mapEnvironment: map.mapEnvironment, facing: 'right'}));
        try {
          const send = ticks => host.publish({ticks, viewport}, () => {});
          let state = send(0);
          const rank = key => Number(state.root.children.find(n => n.key === key).attrs['stack-rank']);
          const checkDeck = () => {
            if (!portal || map.mapId !== '200090010') return;
            const rail = map.root.children.find(n => n.data?.sprites?.pages['obj/vehicle/ship/ossyria/12/0']);
            assert.ok(rank(map.player.nodeKey) < rank(node.key) && rank(node.key) < rank(rail.key),
              'ship rail covers the portal and player throughout arrival');
          };
          checkDeck();
          for (let i = 0; i < 50 && !state.movement.grounded; i++) {
            state = send(1);
            checkDeck();
          }
          assert.ok(state.movement.grounded);
          if (!portal) assert.equal(state.movement.worldY, y);
          const player = rank(map.player.nodeKey), other = rank(node.key);
          assert.ok(portal ? other > player : player > other, map.mapId + '/' + node.key);
          checked++;
        } finally { host.close(); }
      }
    }
    assert.equal(checked, count);
  });
}

const resources = new Map(payload.content.filter(e => e.kind === 'resource').map(e => [
  e.namespace + '/' + e.key, {contentVersion: 'sha256:' + sha256(Buffer.from(e.body, 'base64'))}]));
const content = {
  async record(db, namespace, key) {
    if (namespace === 'struct.BossBattleLoadouts') {
      const entry = payload.content.find(e => e.namespace === namespace && e.key === key);
      return {value: JSON.parse(Buffer.from(entry.body, 'base64'))};
    }
    assert.equal(namespace, 'struct.BossBattleField');
    return {value: records.get(key)};
  },
  async resource(db, namespace, key) { return resources.get(namespace + '/' + key); },
};
const up = {action: 'down', button: 'up'};
const signal = new AbortController().signal;
registerBaseline({payload, field, records, content, viewport, signal, ordinaryAltar, armHost});
registerAltarImmunity({content, ordinaryAltar, armHost, viewport});
registerCaptain({records, content, viewport});
test('Captain retains the ship across a round trip, dropping the old hold, attack and projectiles',
  t=>checkCaptainTravel(t,field,content,viewport));
test('Striker keeps energy across a round trip, drops Shark Wave on travel and clears energy on a Brawler switch',
  t=>checkStrikerTravel(t,field,content,viewport));
registerPaladin({content,records,field,viewport,signal});
registerHero({content,records,field,viewport,signal});
registerMarksmanTests({field,records,content,viewport,signal});
registerPunchControls({field,content,viewport,signal});

test('ship knockback follows the frozen sweep until bottom recovery returns the player to the deck', () => {
  const ship = records.get('map200090010');
  const {footholdCollisionPlan:plan, ropeCollisionPlan:ropes, movementConfig:config, mapEnvironment} = ship;
  const slope = plan.segments.find(s => s.id === 3);
  for (const worldX of [-271.47, ...Array.from({length:69}, (_, i) => slope.x1 + i + 1)]) {
    const worldY = slope.y1 + (worldX-slope.x1)*(slope.y2-slope.y1)/(slope.x2-slope.x1);
    const start = createMovementStateForMap({worldX,worldY,mapEnvironment,segments:plan.segments});
    assert.equal(start.contact.footholdId,3);
    for (const velocityX of [-270,270]) {
      let expected = mergeContactImpulse(start,{velocityX,velocityY:-270});
      const host = createMapHost(ship,expected);
      const {bottom} = physicalBoundsFromFootholds(plan.segments);
      try {
        let returned = false;
        for (let tick=1; tick<=80; tick++) {
          expected = originalMovement.stepMovementForMap(expected,{},plan,ropes,config,mapEnvironment);
          const {movement} = host.publish({ticks:1,viewport},()=>{});
          if (expected.worldY > bottom || expected.contact?.footholdId === 19) {
            assert.deepEqual([movement.worldX,movement.velocityX,movement.velocityY,movement.tickIndex],[-2,0,0,tick]);
            returned = true;
            break;
          }
          assert.deepEqual(movement,expected,`x=${worldX} vx=${velocityX} tick=${tick}`);
          if (movement.grounded) break;
        }
        if (worldX === -271.47 && velocityX === -270) {
          assert.ok(returned);
          assert.deepEqual([expected.tickIndex,expected.worldX,expected.worldY],[54,-452,498.793]);
        }
        if (returned) host.publish({ticks:8,viewport},()=>{});
        const landed = host.state.movement;
        assert.ok(landed.grounded && landed.worldY <= 166, 'knockback at '+worldX+' with vx='+velocityX);
        if (returned) assert.equal(landed.contact.footholdId,18);
      } finally { host.close(); }
    }
  }
});

test('fall recovery picks the nearest enabled safe door, preserving time and clearing motion', () => {
  for (const map of records.values()) {
    const {footholdCollisionPlan:plan, mapEnvironment} = map;
    const {bottom} = physicalBoundsFromFootholds(plan.segments);
    const recover = createFallRecovery(map);
    for (const portal of map.portals) {
      const fallen = {worldX:portal.x, worldY:bottom, grounded:false, velocityY:670, facing:'left',
        tickIndex:87,simulationTimeMs:1740};
      assert.equal(recover(fallen),null);
      let m = recover({...fallen,worldY:bottom+1});
      assert.deepEqual([m.worldX,m.facing,m.velocityX,m.velocityY,m.tickIndex,m.simulationTimeMs],
        [portal.x,'left',0,0,87,1740]);
      for (let i=0; i<20 && !m.grounded; i++) {
        m = stepMovementForMap(m,{},plan,map.ropeCollisionPlan,map.movementConfig,mapEnvironment);
        assert.equal(recover(m),null);
      }
      assert.ok(m.grounded, map.mapId+' '+portal.name);
    }
  }
  const ship = records.get('map200090010');
  const recover = createFallRecovery({...ship,portals:[{name:'under00',x:12,y:477},...ship.portals]});
  assert.equal(recover({worldX:-452,worldY:499,grounded:false}).worldX,-2);
});

test('ship recovery runs inside a drain, preserves the encounter and rolls back with publication', () => {
  const ship = configureEncounter(structuredClone(records.get('map200090010')),{balrogCount:1});
  ship.boss.event.spawnMs = 20;
  // Between the out-of-bounds point and in00. A swept teleport would hit this mob.
  Object.assign(ship.boss.slots[0],{x:-250,y:400});
  for (const [worldX,worldY] of [[-452,470],[12,450]]) {
    const start = createMovementStateForMap({worldX,worldY,segments:[],mapEnvironment:ship.mapEnvironment});
    const host = createMapHost(ship,{...start,velocityY:670});
    try {
      const original = host.publish({ticks:1,viewport},()=>{});
      original.boss.mobs[0].hp = 2345;
      const frame = {ticks:8,viewport};
      assert.throws(()=>host.publish(frame,()=>{throw new Error('reject recovery');}),/reject recovery/);
      assert.equal(host.state,original);
      const {movement:m,boss} = host.publish(frame,()=>{});
      assert.deepEqual([m.worldX,m.worldY,m.contact.footholdId],[-2,166,18]);
      assert.deepEqual([m.tickIndex,m.simulationTimeMs,boss.time],[9,180,180]);
      assert.deepEqual([boss.hits,boss.mobs[0].hp],[0,2345]);
      assert.equal(host.publish({ticks:1,viewport,jumpPressed:true},()=>{}).movement.grounded,false);
    } finally { host.close(); }
  }
});

test('two coincident Flame Gear casts share one barrier above both Zakum cores and poses across platform and stage changes', async () => {
  const {value} = await content.record(null,'struct.BossBattleLoadouts','blaze-wizard');
  const arena = equipLoadout(ordinaryAltar(),value);
  for (const t of Object.values(arena.boss.templates)) t.info.bodyAttack = 0;
  const start = createMovementStateForMap({worldX:-35,worldY:-230,segments:arena.footholdCollisionPlan.segments,
    mapEnvironment:arena.mapEnvironment});
  const host = createMapHost(arena,start);
  function run(ticks, held=[], presses=[]) {
    while (ticks>0) {
      host.publish({viewport,ticks:Math.min(8,ticks),held,presses},()=>{});
      ticks-=8;
      presses=[];
    }
  }
  function check(floor) {
    const {root,skills,movement} = host.state;
    assert.equal(movement.contact.footholdId,floor);
    assert.deepEqual(skills.areas.zones.map(z=>[z.serial,z.lane,z.origin.worldX]),[[1,0,-35],[2,1,-35]]);
    const nodes = new Map(root.children.map(n=>[n.key,n]));
    const rank = key => Number(nodes.get(key).attrs['stack-rank']);
    const tiles = root.children.filter(n=>n.attrs.visible==='true' &&
      n.data.clip?.frames[0].resource.key.startsWith('skill/12111005/tile/'));
    assert.equal(skills.areas.zones[0].origin.worldY,skills.areas.zones[1].origin.worldY);
    assert.equal(tiles.length,1);
    for (const tile of tiles) {
      assert.equal(tile.attrs['world-x'],'-35');
      for (const slot of arena.boss.slots.slice(9,11)) {
        assert.ok(rank(tile.key)>rank(slot.key));
        for (const [id,key] of Object.entries(slot.effects)) {
          assert.ok(id.endsWith(':pose') ? rank(tile.key)>rank(key) : rank(tile.key)<rank(key));
        }
      }
      assert.ok(rank(tile.key)<rank(arena.boss.numbers[0]));
    }
  }
  try {
    run(1);
    const boss = host.state.boss;
    for (const m of boss.mobs.slice(0,9)) Object.assign(m,{retired:true,hidden:true,hp:0});
    Object.assign(boss,{phase:'core-dying',stage:1});
    run(1);
    assert.equal(host.state.boss.stage,2);
    run(75,[],['north']);
    run(75,[],['north']);
    check(167);
    run(140,['right']);
    check(48);
    run(1,['up'],['east']);
    check(139);
    host.state.boss.mobs[9].hp = 1;
    for (let i=0; i<500 && host.state.boss.stage===2; i++) run(1);
    assert.equal(host.state.boss.stage,3);
    check(139);
    run(30);
    run(1,['down'],['east']);
    check(48);
  } finally { host.close(); }
});

test('MSC6 map worker carries exactly the reviewed NPC plans used by the five packaged scenes', () => {
  const source = payload.executables.find(e => e.logicalModule === 'subsystems/boss-map.mjs').source;
  const expected = new Set();
  for (const scene of records.values()) {
    for (const node of scene.root.children) {
      const npc = node.children.find(child => child.tag === 'ms-npc');
      if (npc) expected.add(npc.data.planStamp);
    }
  }
  assert.equal(expected.size, 3);
  assert.deepEqual(new Set(Object.keys(NPC_RENDER_CATALOG.plans).filter(stamp => source.includes(stamp))), expected);
});

test('MSC6 publishes matching packaged avatar, effects, contact frames and attack plans in both directions',
  t => checkAvatarLoadout(t, field, content, viewport));
test('MSC6 keeps one player across maps and applies saved choices only after a successful market return',
  t => checkSessionTravel(t, field, content, viewport));

test('MSC3 swaps both packaged equipment sets independently of the scene, controls and skill set', async t => {
  const {value: brawler} = await content.record('adventure', 'struct.BossBattleLoadouts', 'brawler');
  const player = field.root.children.find(node => node.key === field.player.nodeKey);
  const sets = new Map();
  for (const [id, avatar, locomotionActions] of [
    ['dragon-knight', player.children[0], field.locomotionActions],
    ['brawler', brawler.avatar, brawler.locomotionActions],
  ]) {
    const revision = 'sha256:' + sha256(Buffer.from(JSON.stringify({avatar, locomotionActions})));
    sets.set(id, {id, revision, avatar, locomotionActions});
  }
  const loadEquipment = createAvatarEquipmentLoader({
    resolve: ({id}) => sets.get(id),
    readResource: ({namespace, key}) => content.resource('adventure', namespace, key),
  });
  const handler = new Handler({avatarId: 'equipment-test', loadEquipment,
    configuration: {attributes: {speed: 130, jump: 115}, skills: {id: 'untouched', revision: 'v1'}}});
  t.after(() => handler.close());
  const {attributes, skills} = handler.avatar.configuration;
  handler.movement = handler.createMovement({...field.player, segments: field.footholdCollisionPlan.segments});
  const movement = handler.movement;
  let serial = 0;
  for (const id of ['dragon-knight', 'brawler', 'dragon-knight']) {
    const {revision} = sets.get(id);
    const change = await handler.prepareAvatarConfiguration({equipment: {id, revision}});
    const {body} = handler.equipmentFor(change);
    const action = avatarActionFor(movement, body.locomotion);
    const suffix = id === 'brawler' ? '1' : '2';
    assert.equal(action, 'stand' + suffix);
    assert.equal(avatarActionFor({locomotion: 'walk'}, body.locomotion), 'walk' + suffix);
    const node = projectAvatarBody(body, 'equipment:' + (++serial), {action, facing: 'left'}, field.sceneEpoch);
    const root = {...field.root, children: field.root.children.map(n => n === player ? {...player, children: [node]} : n)};
    change.publish(() => assert.ok(validateFieldTree(root).ok));
    assert.equal(handler.equipment.body, body);
    assert.equal(handler.avatar.configuration.skills, skills);
    assert.equal(handler.avatar.configuration.attributes, attributes);
    assert.equal(handler.movement, movement);
    assert.equal(body.geometry[action].length, body.visual.expressions.default[action].length);
  }
});

function advancePlayer(host, input = {}) {
  return host.publish({viewport, ticks: 1, ...input}, () => {}).movement;
}

test('market speed and jump presets match the flat-ground reference without stacking', t => {
  const host = createMapHost(field);
  t.after(() => host.close());
  const base = structuredClone(field.movementConfig);
  // Reuse the same player for every jump, including a reset from the cap.
  for (const [jump, height, ms] of [[105, 84.825, 600], [110, 93.15, 620], [115, 101.84, 640],
    [120, 110.84, 680], [123, 116.501, 700], [100, 77, 560]]) {
    host.setMovementSettings({speed: 100, jump});
    const start = host.state.movement;
    let step = advancePlayer(host, {jumpPressed: true});
    let top = step.worldY;
    while (!step.grounded && step.simulationTimeMs - start.simulationTimeMs < 1000) {
      step = advancePlayer(host);
      top = Math.min(top, step.worldY);
    }
    assert.equal(step.worldY, start.worldY);
    assert.equal(step.simulationTimeMs - start.simulationTimeMs, ms);
    assert.ok(Math.abs(start.worldY - top - height) < 0.001, 'jump ' + jump);
  }
  for (const [speed, velocity] of [[100, 125], [110, 137.5], [120, 150], [130, 162.5], [140, 175]]) {
    host.setMovementSettings({speed, jump: 100});
    assert.equal(advancePlayer(host, {ticks: 8, held: ['right']}).velocityX, velocity);
  }
  assert.deepEqual(field.movementConfig, base);
});

test('editing movement leaves an existing jump and a skill in progress intact', t => {
  const host = createMapHost(field);
  t.after(() => host.close());
  const takeoff = advancePlayer(host, {jumpPressed: true});
  assert.equal(takeoff.velocityY, -515);
  const airborne = host.state;
  host.setMovementSettings({speed: 140, jump: 123});
  assert.equal(host.state, airborne);
  assert.equal(advancePlayer(host).velocityY, -475);
  for (let i = 0; i < 4; i++) advancePlayer(host, {ticks: 8});
  assert.equal(advancePlayer(host, {jumpPressed: true}).velocityY, -642.65);
  for (let i = 0; i < 5; i++) advancePlayer(host, {ticks: 8});
  advancePlayer(host, {presses: ['rightBumper']});
  const casting = host.state;
  assert.ok(casting.skills.activeCast);
  host.setMovementSettings({speed: 120, jump: 110});
  assert.equal(host.state, casting);
  advancePlayer(host);
  assert.equal(host.state.skills.activeCast.elapsedMs, casting.skills.activeCast.elapsedMs + 20);
});

test('both brawler forms keep selected speed and jump on entry, live edits and cancellation', async t => {
  const original = createMapHost(field);
  t.after(() => original.close());
  for (const form of ['transform', 'super']) {
    const settings = {...createSettings(field.settings).active, loadout: 'brawler', speed: 120};
    const {host} = await prepareMarketChange(content, field, original.state, signal, settings);
    t.after(() => host.close());
    if (form === 'super') advancePlayer(host,{presses:['north']});
    assert.equal(advancePlayer(host, {presses: ['north'], jumpPressed: true}).velocityY, -515);
    assert.equal(host.state.skills.form, form);
    for (let i = 0; i < 5; i++) advancePlayer(host, {ticks: 8});
    assert.equal(advancePlayer(host, {held: ['right'], ticks: 8}).velocityX, 150);
    const transformed = host.state;
    host.setMovementSettings({speed: 110, jump: 105});
    assert.equal(host.state, transformed);
    assert.equal(advancePlayer(host, {held: ['right'], ticks: 8}).velocityX, 137.5);
    assert.equal('remainingMs' in host.state.skills, false);
    assert.equal(advancePlayer(host, {jumpPressed: true}).velocityY, -542.75);
    for (let i = 0; i < 5; i++) advancePlayer(host, {ticks: 8});
    if (form === 'transform') advancePlayer(host,{presses:['north']});
    assert.equal(advancePlayer(host, {presses: ['north'], jumpPressed: true}).velocityY, -542.75);
    assert.equal(host.state.skills.form, 'normal');
    for (let i = 0; i < 5; i++) advancePlayer(host, {ticks: 8});
    assert.equal(advancePlayer(host, {held: ['right'], ticks: 8}).velocityX, 137.5);
  }
});

test('the ship keeps its movement settings through a failed return and the market uses the saved pair', async t => {
  const settings = createSettings(field.settings);
  settings.save(field.mapId, {...settings.active, speed: 140, jump: 123});
  const ship = await prepareTravel(content, field, field.portals[0], 'right', signal, null, settings.active);
  t.after(() => ship.host.close());
  settings.save(ship.field.mapId, {...settings.active, speed: 110, jump: 105});
  const back = source => prepareTravel(source, ship.field, ship.field.portals[0], 'left', signal,
    ship.host.state.incoming, settings.saved, ship.host.state.skills);
  const broken = {...content, resource: async () => ({contentVersion: 'changed'})};
  await assert.rejects(back(broken), /Changed scene resource/);
  advancePlayer(ship.host, {ticks: 8});
  assert.equal(advancePlayer(ship.host, {ticks: 8, held: ['right']}).velocityX, 175);
  assert.equal(advancePlayer(ship.host, {jumpPressed: true}).velocityY, -642.65);
  const market = await back(content);
  t.after(() => market.host.close());
  advancePlayer(market.host, {ticks: 8});
  assert.equal(advancePlayer(market.host, {ticks: 8, held: ['right']}).velocityX, 137.5);
  assert.equal(advancePlayer(market.host, {jumpPressed: true}).velocityY, -542.75);
});

for (const loadout of ['dragon-knight', 'brawler', 'striker']) {
  for (const [speed, jump] of [[100, 100], [140, 123]]) {
    test(`five-map movement routes with ${loadout} at ${speed}/${jump}`, async t => {
      const settings = {...createSettings(field.settings).active, loadout, speed, jump};
      const original = createMapHost(field);
      t.after(() => original.close());
      const market = await prepareMarketChange(content, field, original.state, signal, settings);
      await checkMovementRoutes(content, market, settings, viewport, signal);
    });
    test(`fixed skill displacement with ${loadout} at ${speed}/${jump}`, async t => {
      const original = createMapHost(field);
      t.after(() => original.close());
      const settings = {...createSettings(field.settings).active, loadout, speed, jump};
      const {host} = await prepareMarketChange(content, field, original.state, signal, settings);
      t.after(() => host.close());
      const brawler = loadout === 'brawler';
      const striker = loadout === 'striker';
      if (brawler) advancePlayer(host, {presses: ['north']});
      const combat = {receivers: [dummy('target', 55)], evaluate: () => 1};
      const start = host.state.movement.worldX;
      const cast = advancePlayer(host, {combat, presses: [brawler ? 'rightBumper' : 'east'], eastReleased:striker});
      assert.equal(host.state.skills.activeCast.skill.id, brawler ? '5121007' : striker ? '15101003' : '1321003');
      assert.equal(cast.worldX, start);
      // Fist steps once at 750 ms. Screw Punch and Rush take five and nine 30 ms steps.
      for (let i = 0; i < 6; i++) advancePlayer(host, {combat, ticks: 8});
      assert.equal(host.state.movement.worldX - start, brawler ? 14 : striker ? 130 : 179);
    });
  }
}

test('MSC4 Handler binds both packaged skill sets and rejects a missing attack clip before reset', async t => {
  const {field: market, host: startup} = await prepareStartup(content, field, {loadout: 'brawler'}, signal);
  t.after(() => startup.close());
  const fields = new Map([field, market].map(scene => [scene.skillSet.id, scene]));
  const handler = new Handler({
    avatarId: 'skills-test',
    loadSkills({id}) {
      const scene = fields.get(id);
      return bindBossSkills(scene.skillSet, playerBodies(scene));
    },
    resetSkillState(body, {next}) {
      return {...body, skills: initialSkills(fields.get(next.id).skillSet.forms), repeatButton: null};
    },
  });
  t.after(() => handler.close());
  const prepare = ({id, revision}) => handler.prepareAvatarConfiguration({skills: {id, revision}});
  (await prepare(field.skillSet)).commit();
  const old = handler.skills;
  assert.equal(old.command('normal', 'rightBumper').definition.id, '1311001');
  const host = createMapHost(field);
  t.after(() => host.close());
  const {skills, repeatButton} = host.publish({viewport, ticks: 1, held: ['rightBumper'], presses: ['rightBumper']}, () => {});
  handler.actor.install({skills, repeatButton});
  const broken = structuredClone(market.skillSet);
  broken.definitions['5121005'].action = 'missing';
  fields.set(broken.id, {...market, skillSet: broken});
  await assert.rejects(prepare(broken), {code: 'MISSING_SKILL_ACTION'});
  assert.equal(handler.skills, old);
  assert.deepEqual(handler.avatar.body, {skills, repeatButton});
  fields.set(market.skillSet.id, market);
  const change = await prepare(market.skillSet);
  assert.equal(handler.skillsFor(change).command('super', 'leftBumper').definition.id, '5121005');
  assert.equal(handler.skills, old);
  change.commit();
  assert.equal(handler.skills.command('normal', 'rightBumper').definition.id, '5101003');
  assert.deepEqual(handler.avatar.body, {skills: initialSkills(market.skillSet.forms), repeatButton: null});
});

test('MSC4 swaps packaged skills during an active repeat and needs a fresh press to use the new set', async t => {
  const original = createMapHost(field);
  t.after(() => original.close());
  const held = ['rightBumper'];
  const cast = original.publish({viewport, ticks: 1, held, presses: held}, () => {});
  assert.equal(field.skillSet.id, 'dragon-knight');
  assert.match(field.skillSet.revision, /^sha256:[a-f0-9]{64}$/);
  assert.equal(cast.skills.activeCast.skill.id, '1311001');
  assert.equal(cast.repeatButton, 'rightBumper');
  const settings = {...createSettings(field.settings).active, loadout: 'brawler'};
  const broken = {...content, resource: async () => ({contentVersion: 'changed'})};
  await assert.rejects(prepareMarketChange(broken, field, cast, signal, settings), /Changed scene resource/);
  assert.equal(original.state, cast);
  const market = await prepareMarketChange(content, field, cast, signal, settings);
  t.after(() => market.host.close());
  assert.equal(market.field.skillSet.id, 'brawler');
  assert.match(market.field.skillSet.revision, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual(market.host.state.skills, initialSkills(market.field.skillSet.forms));
  advancePlayer(market.host, {held});
  assert.equal(market.host.state.repeatButton, null);
  assert.equal(market.host.state.skills.activeCast, null);
  advancePlayer(market.host, {held, presses: held});
  assert.equal(market.host.state.skills.activeCast.skill.id, '5101003');
  assert.equal(market.host.state.repeatButton, 'rightBumper');
  const back = await prepareMarketChange(content, market.field, market.host.state, signal, createSettings(field.settings).active);
  t.after(() => back.host.close());
  assert.equal(back.field.skillSet.revision, field.skillSet.revision);
  assert.equal(back.host.state.repeatButton, null);
  assert.deepEqual(back.host.state.skills, initialSkills());
  advancePlayer(back.host, {presses: held});
  assert.equal(back.host.state.skills.activeCast.skill.id, '1311001');
});

test('MSC4 carries morph and cooldown only across the same skill set revision', async t => {
  const settings = {...createSettings(field.settings).active, loadout: 'brawler'};
  const {field: market, host} = await prepareStartup(content, field, settings, signal);
  t.after(() => host.close());
  advancePlayer(host, {presses: ['north']});
  advancePlayer(host, {presses: ['north']});
  advancePlayer(host, {presses: ['leftBumper'], held: ['leftBumper']});
  const {skills, repeatButton} = host.state;
  assert.equal(skills.activeCast.skill.id, '5121005');
  assert.equal(repeatButton, 'leftBumper');
  assert.ok(skills.reuse['5121005'] > 0);
  for (const revision of [market.skillSet.revision, 'older']) {
    const source = {...market, skillSet: {...market.skillSet, revision}};
    const next = await prepareTravel(content, source, market.portals[0], 'right', signal, null, settings, skills);
    t.after(() => next.host.close());
    const same = revision === next.field.skillSet.revision;
    assert.equal(next.host.state.skills.form, same ? 'super' : 'normal');
    assert.deepEqual(next.host.state.skills.reuse, same ? skills.reuse : {});
    assert.equal(next.host.state.skills.activeCast, null);
    assert.equal(next.host.state.repeatButton, null);
  }
});

test('market outfit changes retain the last published NPC sequences across a complete animation loop', async t => {
  const host = createMapHost(field);
  t.after(() => host.close());
  const npcs = root => root.children.flatMap(n => n.children.filter(child => child.tag === 'ms-npc'));
  const npc = npcs(field.root).find(n => n.data.bodyClip.frames.length > 1 && !n.data.screenPlan);
  const loop = npc.data.bodyClip.durationMs;
  for (let tick = 0; tick < Math.ceil(loop / 20); tick++) host.publish({viewport, ticks:1}, () => {});
  const before = npcs(host.state.root);
  const visual = n => JSON.parse(n.attrs['visual-state']);
  const current = visual(before.find(n => n.key === npc.key));
  assert.equal(current.bodyFrame, visual(npc).bodyFrame);
  assert.ok(current.sequence > visual(npc).sequence);
  const settings = {...createSettings(field.settings).active, loadout:'brawler'};
  const change = await prepareMarketChange(content, field, host.state, signal, settings);
  t.after(() => change.host.close());
  const after = change.host.publish({viewport}, () => {});
  assert.deepEqual(npcs(after.root).map(visual), before.map(visual));
});

test('brawler switches in place, keeps a live form across portals and resets it on a loadout change', async t => {
  const settings = {...createSettings(field.settings).active, loadout: 'brawler', speed: 130, jump: 110};
  const original = createMapHost(field);
  t.after(() => original.close());
  const start = original.publish({viewport, ticks: 8, held: ['left']}, () => {});
  const broken = {...content, resource: async () => ({contentVersion:'changed'})};
  await assert.rejects(prepareMarketChange(broken, field, start, signal, settings), /Changed scene resource/);
  assert.equal(original.state, start);
  const market = await prepareMarketChange(content, field, start, signal, settings);
  t.after(() => market.host.close());
  assert.deepEqual(market.host.state.movement, start.movement);
  const enter = publish => market.host.publish({viewport, ticks: 1, presses: ['north']}, publish);
  assert.throws(() => enter(() => { throw new Error('abort'); }), /abort/);
  assert.equal(market.host.state.skills.form, 'normal');
  assert.equal(enter(() => {}).skills.form, 'transform');
  const morphed = enter(() => {});
  assert.equal(morphed.skills.form, 'super');
  for (const portal of market.field.portals) {
    const next = await prepareTravel(content, market.field, portal, 'right', signal, null, settings, morphed.skills);
    t.after(() => next.host.close());
    const state = next.host.publish({viewport, ticks: 1}, () => {});
    assert.equal('remainingMs' in state.skills, false);
    assert.equal(state.root.children.find(n => n.key === field.player.nodeKey).children[0].tag, 'ms-morph');
    const valid = validateFieldTree(state.root);
    assert.ok(valid.ok, valid.detail);
    advancePlayer(next.host, {ticks: 8});
    assert.equal(advancePlayer(next.host, {jumpPressed: true}).velocityY, -570.5);
    assert.equal(next.host.state.skills.form, 'super');
    const back = await prepareTravel(content, next.field, next.field.portals[0], 'left', signal, next.host.state.incoming,
      {...settings, loadout: 'dragon-knight'}, next.host.state.skills);
    t.after(() => back.host.close());
    assert.equal(back.field.locomotionActions.stand, 'stand2');
    assert.equal(back.host.state.skills.form, undefined);
  }
});

test('a failed restore or return keeps the previous loadout playable until the market is ready', async t => {
  const choices = {loadout: 'brawler', speed: 140, jump: 123, zakumHpDivisor: 12, balrogCount: 8,
    clockHpPreset: 3, pianusHpDivisor: 36, pianusMode: 'left'};
  const settings = createSettings(field.settings, choices);
  const original = settings.active;
  const broken = {...content, resource: async () => ({contentVersion: 'changed'})};
  await assert.rejects(prepareStartup(broken, field, settings.saved, signal), /Changed scene resource/);
  assert.equal(settings.active, original);
  const {field: ship, host} = await prepareTravel(content, field, field.portals[0], 'right', signal, null, settings.active);
  t.after(() => host.close());
  const back = source => prepareTravel(source, ship, ship.portals[0], 'left', signal, host.state.incoming, settings.saved);
  await assert.rejects(back(broken), /Changed scene resource/);
  assert.deepEqual(settings.saved, choices);
  assert.equal(settings.active, original);
  const tick = host.publish({ticks: 1, viewport, presses: ['rightBumper']}, () => {});
  assert.equal(tick.skills.activeCast.skill.id, ship.skillSet.buttons.rightBumper);
  const market = await back(content);
  t.after(() => market.host.close());
  assert.equal(settings.active, original);
  market.host.publish({viewport}, () => {});
  settings.arrived(market.field.mapId);
  assert.deepEqual(settings.active, choices);
  assert.equal(market.field.locomotionActions.stand, 'stand1');
  const fresh = createSettings(field.settings, choices);
  const startup = await prepareStartup(content, field, fresh.saved, signal);
  t.after(() => startup.host.close());
  startup.host.publish({viewport}, () => {});
  fresh.arrived(startup.field.mapId);
  assert.equal(startup.field.locomotionActions.stand, 'stand1');
  assert.deepEqual(fresh.active, choices);
});

test('brawler attacks use authored deadlines, one damage line per strike and no replacement targets', async () => {
  const {value: {set}} = await content.record('adventure', 'struct.BossBattleLoadouts', 'brawler');
  const cases = {'5001001':[240], '5001002':[360], '5101003':[420,780], '5111006':[1380,1450,1520,1590,1660],
    '5121007':[450,720,990,1260,1620,2070], '5121005':[270], '5121004':[0,300,690,1080,1380,1590,1800,2010]};
  for (const facing of ['right', 'left']) for (const [id, times] of Object.entries(cases)) {
    const skill = set.definitions[id], direction = facing === 'right' ? 1 : -1;
    const movement = {simulationTimeMs: 0, worldX: 0, worldY: 0, facing, grounded: true};
    const pool = Array.from({length: 7}, (_, i) => {
      const worldX = direction * (55 + i);
      return {key: String(i), worldX, alive: true, active: true, spawnedAt: 1,
        body: {left:worldX-3, right:worldX+3, top:-40, bottom:0}};
    });
    const initial = {...initialSkills(set.forms), form:skill.form};
    const cast = () => admitSkill(initial, skill, movement, 0, pool, [{x1:-400, x2:400, y1:0, y2:0}]);
    const requests = [];
    let state = cast();
    assert.equal(state.activeCast.skill.id, id);
    while (state.activeCast) {
      state = stepSkills(state, movement, 1, 20, requests, {receivers:pool, evaluate:()=>3000});
      movement.simulationTimeMs += 20;
    }
    assert.deepEqual(requests.map(r => r.atMs), times);
    const targets = requests.flatMap(r => r.targets);
    assert.equal(targets.length, skill.level.mobCount === 6 ? 6 : times.length);
    assert.ok(targets.every(t => t.damage.length === 1));
    if (skill.targetsAt) assert.deepEqual(targets.map(t => t.targetIndex), [0,1,2,3,4,5]);
    if (times.length < 2 || skill.targetsAt) continue;
    const again = cast(), retry = [];
    const combat = {receivers:pool, evaluate:()=>3000};
    const first = stepSkills(again, movement, 1, times[0] + 20, retry, combat);
    pool[0].spawnedAt++;
    stepSkills(first, movement, 1, skill.body.durationMs, retry, combat);
    assert.equal(retry.flatMap(r => r.targets).length, 1);
    assert.equal(stepSkills(again, movement, 1, 120020, [], combat).form, again.form);
  }
});

test('North casts while hidden, ignores airborne money and only detonates on the new facing side', async t => {
  const {value:preset} = await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  const market = equipLoadout(field,preset);
  const {worldX:x,worldY:y,layer,zM:platform} = market.player;
  const batch = {mapId:market.mapId,source:{x,y},items:[
    {art:'09000000',mode:2,ground:{x:x-60,y,layer,platform}},
    {art:'09000001',ground:{x:x+60,y,layer,platform}},
  ]};
  const map = {...market,drops:{...market.drops,batches:[batch]}};
  for (const facing of ['left','right']) {
    const host = createMapHost(map,null,null,{serial:2,pickpocketMs:5000,darkSightMs:5000});
    t.after(()=>host.close());
    const cues = [];
    const step = (ticks,presses=[],held=[])=>host.publish({viewport,ticks,presses,held},()=>{},e=>cues.push(e.data.clip));
    const shot = step(1,['north'],[facing]);
    assert.equal(shot.skills.activeCast.skill.id,'4211006');
    assert.equal(shot.skills.activeCast.facing,facing);
    assert.equal(shot.skills.pickpocketMs,0);
    assert.equal(shot.skills.darkSightMs,4980);
    assert.equal(shot.drops.items[0].state,facing==='left'?'reserved':'grounded');
    for (let i=0;i<8;i++) step(8);
    assert.deepEqual(cues.filter(k=>k.includes('4211006')),facing==='left'?['4211006','hit4211006']:['4211006']);
    assert.deepEqual(host.state.drops.items.map(d=>d.center.x),facing==='left'?[x+60]:[x-60,x+60]);
    assert.ok(host.state.drops.items.every(d=>d.state==='grounded'));
  }
});

test('West cleanses or picks before North, with one blast per remaining item even with no target', async t => {
  const {value:preset} = await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  const altar = equipLoadout(configureEncounter(records.get('map280030000'),{loadout:'chief-bandit'}),preset);
  const arrival = buildArrivalMovementState(altar.portals[0],altar.footholdCollisionPlan,
    {mapEnvironment:altar.mapEnvironment,facing:'right'});
  const source = {x:arrival.worldX,y:arrival.worldY};
  const ground = {...source,layer:arrival.layer,platform:arrival.platform};
  const items = Array(20).fill({art:'09000003',mode:2,ground});
  altar.drops = {...altar.drops,batches:[{mapId:altar.mapId,source,items}]};
  for (const cleanse of [false,true]) {
    const host = createMapHost(altar,arrival,null,{pickpocketMs:5000,serial:5});
    t.after(()=>host.close());
    const cues = [];
    if (cleanse) host.state.boss.ailments = [{kind:'seal',binding:'120/3',since:0,removable:20,until:4000}];
    const send = (ticks,presses=[])=>host.publish({viewport,ticks,presses},()=>{},c=>cues.push(c.data.clip));
    const armed = send(1,['north','west']);
    const count = cleanse ? 20 : 19;
    assert.equal(armed.drops.items.filter(d=>d.state==='reserved').length,count);
    assert.equal(armed.skills.pickpocketMs,0);
    assert.deepEqual(armed.skills.activeCast.locked,[]);
    assert.equal(armed.boss.ailments.length,0);
    for (let i=0;i<3;i++) send(8);
    const prior = host.state;
    const slots = prior.root.children.filter(n=>n.key.startsWith('drop:e'));
    assert.equal(slots.length,20);
    const commit = (patches,root,boss,edits)=>{
      assert.ok(!edits.some(e=>(e.key ?? e.node?.key)?.startsWith('drop:e')));
      const rebound = patches.filter(p=>p.key.startsWith('drop:e') && p.data?.set?.clip);
      assert.equal(rebound.length,count);
      assert.ok(rebound.every(p=>p.data.set.presentation.effectKey===p.key+':hit'));
    };
    assert.throws(()=>host.publish({viewport,ticks:8},(...args)=>{
      commit(...args);
      throw Error('reject blast');
    },assert.fail),/reject blast/);
    assert.equal(host.state,prior);
    host.publish({viewport,ticks:8},commit,c=>cues.push(c.data.clip));
    const {root,boss} = host.state;
    const after = root.children.filter(n=>n.key.startsWith('drop:e'));
    assert.deepEqual(after.map(n=>n.key),slots.map(n=>n.key));
    const blasts = after.filter(n=>n.data.presentation.effectKey===n.key+':hit');
    assert.equal(blasts.length,count);
    assert.ok(blasts.every(n=>n.data.presentation.notifyReady===false &&
      n.data.clip.frames[0].resource.key.startsWith('skill/4211006/hit/')));
    assert.equal(boss.numbers.filter(Boolean).length,0);
    const valid = validateFieldTree(root);
    assert.ok(valid.ok,JSON.stringify(valid));
    assert.deepEqual(cues,[...(cleanse ? [] : ['PickUpItem']),'4211006','hit4211006']);
  }
});

test('Meso Explosion preserves 30 concurrent rows, mixed-size stacks, lethal audio and raw HP totals', async ()=>{
  const {value:preset} = await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  const ship = equipLoadout(configureEncounter(records.get('map200090010'),{loadout:'chief-bandit',balrogCount:8}),preset);
  const plan = ship.boss;
  for (const sizes of [[15,15,15,15,15,15],[1,2,3,4,9,15]]) {
    const mobs=plan.slots.slice(0,6).map(s=>createMonster(s,plan.templates[s.templateId],5000,plan.event));
    const state = {time:5000,mobs,numbers:[],seed:42};
    mobs[0].hp=1;
    const hp=mobs.map(m=>m.hp);
    const request = {serial:1,id:'4211006',targets:mobs.map((m,i)=>({key:m.key,hit:true,damage:Array(sizes[i]).fill(4000)}))};
    settle(state,request,ship);
    assert.deepEqual(mobs.map(m=>m.hp),hp.map((n,i)=>Math.max(0,n-4000*sizes[i])));
    assert.deepEqual(state.numbers.map(n=>n.at),sizes.flatMap(n=>Array.from({length:Math.min(n,5)},(_,i)=>5000+i*120)));
    const cues=[];
    damageSounds(cues,state,request,mobs[0],plan,ship);
    assert.deepEqual(cues.map(c=>c.data.clip),['Die',...Array(5).fill('Damage')]);
  }
});

test('Pickpocket earns on settlement and Meso Explosion keeps the original lock through a rejected tick', async t => {
  const {value:preset} = await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  const ship = structuredClone(equipLoadout(configureEncounter(records.get('map200090010'),
    {loadout:'chief-bandit',balrogCount:1}),preset));
  const plan = ship.boss;
  plan.event.spawnMs = 20;
  plan.event.attackIntervalMs = 60000;
  Object.assign(plan.slots[0],{x:310,y:166});
  plan.damage = {min:100,max:100};
  const start = buildArrivalMovementState({x:240,y:161},ship.footholdCollisionPlan,
    {mapEnvironment:ship.mapEnvironment,facing:'right'});
  // Both contact impulses must connect to put the player to the right of all three drops.
  const prior = createIncomingHitState({context:{playerId:ship.player.nodeKey,
    playerSessionToken:'boss-battle-player',sceneEpoch:0,contextRevision:0},
    resultRandom:createContactRandomSequence({id:'result',words:[100,100,100,100]}),
    jitterRandom:createContactRandom({id:'jitter',seed:1})});
  const host = createMapHost(ship,start,prior);
  t.after(()=>host.close());
  host.state.boss.seed = 42;
  const cues = [];
  const detonate = 136; // First tick with all three drops on the deck.
  for (let i=0;i<205;i++) {
    const presses = i===10 || i===detonate ? ['north'] : i===60 ? ['rightBumper'] : [];
    const tick = render=>host.publish({viewport, ticks:1, presses, held:i===detonate?['left']:[]},
      render,c=>cues.push([i,c.data.clip]));
    if ([75,detonate,detonate+30,detonate+32].includes(i)) {
      const before = host.state, count = cues.length;
      assert.throws(()=>tick(()=>{throw Error('reject');}),/reject/);
      assert.equal(host.state,before);
      assert.equal(cues.length,count);
    }
    const {skills,drops,boss,requests,root} = tick(()=>{});
    if (i===74) assert.equal(drops.items.length,0);
    if (i===75) {
      assert.equal(drops.items.length,3);
      assert.ok(drops.items.every((d,j)=>d.state==='waiting' && d.appear===drops.items[0].appear+j*100));
      assert.ok(drops.items.every(d=>d.ground.x>=d.from.x-50 && d.ground.x<d.from.x+50));
      assert.ok(new Set(drops.items.map(d=>d.ground.x)).size>1);
      assert.equal(boss.mobs[0].hp,99400);
    }
    if (i===detonate-1) {
      assert.equal(host.state.movement.facing,'right');
      assert.deepEqual(drops.items.map(d=>d.state),['grounded','grounded','launching']);
    }
    if (i===detonate) {
      assert.equal(skills.pickpocketMs,0);
      assert.equal(skills.activeCast.facing,'left');
      assert.equal(host.state.movement.facing,'left');
      assert.ok(drops.items.every(d=>d.center.x<host.state.movement.worldX));
      assert.equal(skills.activeCast.locked[0].mask,7);
      assert.ok(drops.items.every(d=>d.state==='reserved'));
    }
    if (i===detonate+30) {
      assert.deepEqual(requests[0].targets[0].damage,[100,100,100]);
      assert.equal(boss.mobs[0].hp,99100);
      assert.ok(drops.items.every(d=>d.state==='reserved'));
    }
    if (i===detonate+32) {
      assert.equal(root.children.filter(n=>n.key.startsWith('drop:e') && n.data.presentation.effectKey===n.key+':hit').length,3);
      assert.ok(drops.items.every(d=>d.state==='exploding'));
    }
  }
  assert.equal(host.state.drops.items.length,0);
  assert.deepEqual(cues.filter(([,id])=>id.includes('421100')||id==='Damage'||id==='PickUpItem'),
    [[10,'4211003'],[detonate,'4211006'],[detonate+30,'Damage'],[detonate+32,'hit4211006']]);
});

test('Savage Blow syncs each Hit cue to its number and effect, including after a rejected tick', async t => {
  const {value:preset} = await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  const ship = structuredClone(equipLoadout(configureEncounter(structuredClone(records.get('map200090010')),
    {loadout:'chief-bandit',balrogCount:1}),preset));
  const plan = ship.boss;
  plan.event.spawnMs = 20;
  plan.event.attackIntervalMs = 60000;
  Object.assign(plan.slots[0],{x:310,y:166});
  plan.damage = {min:100,max:100};
  const start = buildArrivalMovementState({x:240,y:161},ship.footholdCollisionPlan,
    {mapEnvironment:ship.mapEnvironment,facing:'right'});
  const host = createMapHost(ship,start);
  t.after(()=>host.close());
  const cues = [], heard = [], ids = new Set();
  const tick = (presses=[], render=()=>{}) => host.publish({viewport,ticks:1,presses},render,c=>cues.push(c.data));
  for (let i=0;i<10;i++) tick();
  cues.length=0;
  for (let i=1;i<=50;i++) {
    if (i===22) {
      const count = cues.length;
      assert.throws(()=>tick([],()=>{throw Error('reject line');}),/reject line/);
      assert.equal(cues.length,count);
    }
    const previous = cues.length;
    const {boss,skills} = tick(i===1 ? ['rightBumper'] : []);
    const hits = cues.slice(previous).filter(c=>c.clip==='hit4201005');
    assert.equal(hits.length,boss.numbers.filter(n=>n?.at===boss.time).length);
    assert.equal(hits.length,skills.effects.filter(e=>e.id==='hit4201005' && e.elapsedMs===0).length);
    for (const hit of hits) {
      ids.add(hit.eventId);
      heard.push(i*20);
    }
  }
  assert.deepEqual(heard,[320,440,560,680,800,920]);
  assert.equal(ids.size,6);
  assert.equal(cues.filter(c=>c.clip==='4201005').length,1);
  assert.ok(!cues.some(c=>c.clip==='Damage'));
});

test('Demolition damages one Balrog eight times, stacks digits and respects physical immunity mid-cast', async t => {
  const target = await prepareTravel(content, field, field.portals[0], 'right', signal, null,
    {loadout:'brawler', balrogCount:1});
  t.after(() => target.host.close());
  const ship = structuredClone(target.field);
  const plan = ship.boss;
  assert.equal(plan.numbers.length, 5);
  plan.event.spawnMs = 20;
  plan.event.attackIntervalMs = 60000;
  Object.assign(plan.slots[0], {x:180, y:166});
  plan.damage = {min:3000, max:3000};
  const host = createMapHost(ship, target.host.state.movement);
  t.after(() => host.close());
  const sounds = [], attacks = [], seen = new Set();
  const tick = (...presses) => host.publish({viewport, ticks:1, presses}, () => {}, sound => sounds.push(sound.data.clip));
  for (let i = 0; i < 10; i++) tick();
  tick('north');
  tick('north');
  const before = host.state.boss.mobs[0].hp;
  for (let i = 0; i < 110; i++) {
    if (i === 12) host.state.boss.mobs[0].immunity = {id:140, until:host.state.boss.time + 200};
    const state = i ? tick() : tick('rightBumper');
    for (const request of state.requests) {
      attacks.push(request.targets[0].damage[0]);
      for (const row of state.boss.numbers) if (row) seen.add(row.data.presentation.eventId);
      const rows = state.root.children.filter(n => plan.numbers.includes(n.key) && n.attrs.visible === 'true');
      const ys = rows.map(n => Number(n.attrs['world-y'])).sort((a,b) => a-b);
      assert.ok(ys.every((y,j) => !j || y-ys[j-1] >= 20));
    }
  }
  assert.deepEqual(attacks, [3000,0,3000,3000,3000,3000,3000,3000]);
  assert.equal(host.state.boss.mobs[0].hp, before - 21000);
  assert.equal(sounds.filter(s => s === 'hit5121004').length, 7);
  assert.equal(seen.size, 7);
});

test('seal, stun and cleanse use the same combat policy for the brawler', async t => {
  const {host} = await prepareTravel(content, field, field.portals[1], 'right', signal, null, {loadout:'brawler'});
  t.after(() => host.close());
  const tick = (...presses) => host.publish({viewport, ticks:1, presses}, () => {});
  for (let i = 0; i < 10; i++) tick();
  for (const kind of ['stun','seal']) {
    const apply = () => applyAilment([], kind, host.state.boss.time, 4000, 60)
      .map(row => ({...row, binding: kind === 'stun' ? '123/3' : '120/3'}));
    host.state.boss.ailments = apply();
    assert.equal(tick('north').skills.form, 'normal');
    assert.equal(tick('leftBumper').skills.activeCast, null);
    assert.equal(tick('west','north').skills.form, 'transform');
    assert.equal(tick('north').skills.form, 'super');
    host.state.boss.ailments = apply();
    assert.equal(tick('leftBumper').skills.activeCast, null);
    assert.equal(tick('north').skills.form, 'normal');
  }
});

test('every Zakum preset agrees with the 11 source templates, heal spells, phase unlocks and HUD', async () => {
  const original = records.get('map280030000').boss;
  const source = await Promise.all(altarIds.map(async id =>
    JSON.parse(await readFile(resolve(projectRoot, 'research/bosses/zakum', id + '.json'))).mob.info));
  const settings = createSettings(field.settings);
  assert.equal(settings.active.zakumHpDivisor, altarConfig.hpDivisor);
  assert.equal(settings.active.balrogCount, project.mapMonsters.find(m => m.kind === 'ship-invasion').count);
  const menu = panelFields(settings.panel(field.mapId)).find(f => f.key === 'zakumHpDivisor');
  assert.deepEqual(menu.options.map(o => o.value), [500, 250, 100, 40, 12, 3, 1]);
  for (const {value, stats} of menu.options) {
    settings.save(field.mapId, {...settings.active, zakumHpDivisor: value});
    const {host, field: arena} = await prepareTravel(content, field, field.portals[1], 'right', signal, null, settings.active);
    try {
      const plan = arena.boss;
      assert.equal(plan.event.hpDivisor, value);
      const hp = source.map(info => Math.ceil(info.maxHP / value));
      assert.deepEqual(stats.map(s => s.value), [hp.slice(0, 8).reduce((a, b) => a + b), ...hp.slice(8)]);
      for (const [i, id] of altarIds.entries()) {
        const info = plan.templates[id].info;
        assert.equal(info.maxHP, hp[i]);
        assert.equal(info.hpRecovery, Math.ceil(source[i].hpRecovery / value));
        assert.equal(info.pushed, threshold);
      }
      for (const {templateId} of plan.slots.filter(slot => slot.part === 'summon')) {
        assert.deepEqual(plan.templates[templateId].info, original.templates[templateId].info);
      }
      for (let i = 0; i < 20; i++) host.publish({ticks: 8, viewport}, () => {});
      const state = host.state.boss;
      assert.deepEqual(state.mobs.slice(0, 8).map(m => m.hp), hp.slice(0, 8));
      const arm = state.mobs[4], healer = state.mobs[5];
      arm.hp = 1;
      queueSpell(state, plan, healer, {key: '114/1', after: 0});
      finishSpells(state, arena, host.state.movement);
      assert.ok(arm.hp >= 1 + Math.ceil(50000 / value) && arm.hp <= 1 + Math.ceil(55000 / value));
      // A later selection must not change any future stage of this fight.
      settings.save(arena.mapId, {...settings.active, zakumHpDivisor: value === 1 ? 500 : 1});
      const controller = encounterFor(plan.event);
      for (const m of state.mobs.slice(0, 8)) m.hp = 0;
      for (let i = 0; i < 3; i++) {
        controller.afterDamage(state);
        controller.afterStep(plan, state);
        const status = altarStatus(plan, state);
        assert.deepEqual([status.stage, status.hp, status.maxHP], [i + 1, hp[8 + i], hp[8 + i]]);
        Object.assign(state.mobs[8 + i], {hp: 0, retired: true});
      }
    } finally { host.close(); }
  }
  assert.equal(original.event.hpDivisor, altarConfig.hpDivisor);
  assert.deepEqual(altarIds.map(id => original.templates[id].info.maxHP), stats.map(s => s.hp));
});

test('Explosion separates six overlapping damage labels at fractional Balrog positions', async t => {
  const {host, field: ship} = await prepareTravel(content, field, field.portals[0], 'right', signal, null,
    {loadout: 'fire-poison', balrogCount: 12});
  t.after(() => host.close());
  const {boss} = ship;
  const damage = [3000, 2002, 2002, 2010, 2022, 2110];
  // The first two labels have a half-width of 49. At x = 10.514 - 38,
  // reversing the padding arithmetic used to reject both touching edges.
  const mobs = damage.map((_, i) => {
    const slot = boss.slots[i];
    const mob = createMonster(slot, boss.templates[slot.templateId], 5000, boss.event);
    return {...mob, worldX: 10.514 + i, worldY: 166};
  });
  const state = {time: 5000, mobs, seed: 42, numbers: []};
  const targets = mobs.map(({key}, i) => ({key, hit: true, damage: [damage[i]]}));
  settle(state, {id: '2111002', serial: 1, targets}, ship);
  const nodes = new Map(ship.root.children.flatMap(n => [[n.key, n], ...n.children.map(c => [c.key, c])]));
  const labels = [];
  projectBoss(state, ship, nodes, ({key, attrs}) => {
    const index = boss.numbers.indexOf(key);
    if (index < 0 || attrs?.set.visible !== 'true') return;
    const x = Number(attrs.set['world-x']);
    assert.ok(Number.isSafeInteger(x), 'invalid damage number coordinate at slot ' + index);
    const {left, width} = state.numbers[index].data.bounds;
    labels.push({left: x + left, right: x + left + width});
  }, {mobs: [], numbers: []});
  assert.equal(labels.length, damage.length);
  labels.sort((a, b) => a.left - b.left);
  for (let i = 1; i < labels.length; i++) assert.ok(labels[i].left >= labels[i - 1].right + 4);
});

test('ship presets allocate only active bodies, effects and voices and spawn exactly at five seconds', async () => {
  for (const count of [1, 2, 4, 8, 12]) {
    const {host, field: ship} = await prepareTravel(content, field, field.portals[0], 'right', signal, null, {balrogCount: count});
    try {
      assert.equal(ship.boss.slots.length, count);
      assert.equal(ship.boss.event.count, count);
      for(const slot of ship.boss.slots) for(const kind of ['ball','hit']) {
        const key=slot.effects['attack1:'+kind];
        const clip=ship.root.children.find(n=>n.key===key).data.clip;
        assert.deepEqual(clip.frames.map(f=>f.durationMs),[120,120,120]);
        assert.ok(ship.boss.templates[slot.templateId].attacks.attack1[kind].every(f=>f.delay==null));
      }
      assert.equal(ship.root.children.filter(n => n.children[0]?.tag === 'ms-mob').length, count);
      assert.equal(ship.root.children.filter(n => n.tag === 'ms-effect' && n.key.startsWith('boss:')).length,
        count * Object.keys(ship.boss.slots[0].effects).length);
      assert.equal(sceneAudio(ship).children.filter(n => n.attrs.group === 'mob').length, count);
      const step = ticks => host.publish({ticks, viewport}, () => {});
      host.state.boss.seed = 42;
      for (let i = 0; i < 31; i++) step(8);
      assert.equal(step(1).boss.mobs.length, 0);
      const start = step(1);
      assert.equal(start.boss.time, 5000);
      assert.equal(start.boss.mobs.length, count);
      assert.equal(new Set(start.boss.mobs.map(m => m.key)).size, count);
      assert.ok(start.boss.mobs.every(m => m.hp === 100000));
      assert.ok(validateFieldTree(start.root).ok);
      for (let i = 0; i < 40; i++) step(8);
      assert.ok(host.state.boss.mobs.every(m => m.castSerial > 0));
      assert.ok(validateFieldTree(host.state.root).ok);
      const targets = host.state.boss.mobs.map(m => ({key: m.key, hit: true, damage: [2500]}));
      settle(host.state.boss, {serial: 1, targets}, ship);
      assert.ok(host.state.boss.mobs.every(m => m.hp === 97500));
      assert.ok(host.state.boss.numbers.length <= 7);
      let displayed = 0;
      for (let row of host.state.boss.numbers) {
        while (row) { displayed++; row = row.next; }
      }
      assert.equal(displayed, count);
    } finally { host.close(); }
  }
  assert.throws(() => configureEncounter(records.get('map200090010'), {balrogCount: 3}), /Balrog/);
  assert.throws(() => configureEncounter(records.get('map280030000'), {zakumHpDivisor: 0}), /Zakum/);
});

test('mage previews and field atlases use every configured part including supplements', async () => {
  const read = id => JSON.parse(Buffer.from(payload.content.find(e =>
    e.namespace === 'struct.BossBattleLoadouts' && e.key === id).body, 'base64'));
  const menu = read('preview');
  const specs = JSON.parse(await readFile(new URL('../../shared/avatar-presets/mages.json', import.meta.url)));
  for (const {id, parts} of specs) {
    const {avatar, equipment, set} = read(id);
    const {transparent = {}} = menu[id];
    assert.deepEqual(transparent, {'fire-poison':{cape:1102039}, bishop:{eyeAcc:1022079}}[id] ?? {});
    assert.deepEqual(menu[id].parts, parts);
    assert.deepEqual(menu[id].equipment, equipment);
    assert.deepEqual(menu[id].actor.data.appearance, avatar.data.appearance);
    const pages = Object.values(avatar.data.sprites.pages).map(p => p.resource.key);
    const equipped = Object.entries(parts).filter(([slot]) => !(slot in transparent));
    for (const [slot,item] of equipped) {
      assert.ok(pages.some(p => p.includes('/' + slot + '/' + String(item).padStart(8, '0') + '/')), id + '/' + slot);
    }
    assert.ok(!pages.some(p => /\/(coat|pants|earAcc)\//.test(p)));
    for (const name of ['stand1','walk1','jump','ladder','rope','fly',set.definitions[set.buttons.leftBumper].action]) {
      const {frames} = avatar.children.find(n => n.attrs.name === name).data.clip;
      for (const frame of frames) {
        const slots = new Set(frame.layers.map(l => l.id.split(':')[0]));
        assert.ok(slots.has('longcoat'), id + '/' + name);
        assert.ok(slots.has('cap'), id + '/' + name);
      }
    }
  }
});

test('thief previews and field poses keep their separate outfits, including shirt and pants', async () => {
  const load = async id => (await content.record(null,'struct.BossBattleLoadouts',id)).value;
  const menu = await load('preview');
  for (const id of ['night-lord','chief-bandit']) {
    const parts = JSON.parse(await readFile(resolve(projectRoot, '../shared/avatar-presets', id + '.json')));
    const {avatar, equipment} = await load(id);
    assert.deepEqual(menu[id].parts, parts);
    assert.deepEqual(menu[id].equipment, equipment);
    assert.deepEqual(menu[id].actor.clip, avatar.children.find(c => c.attrs.name === 'stand1').data.clip);
    const {pages, items} = avatar.data.sprites;
    const expected = Object.entries(parts).map(([slot, item]) =>
      [id, item < 1000000 ? 'part' : 'equip', slot, String(item).padStart(8, '0'), 0].join('/'));
    assert.deepEqual(Object.values(pages).map(p => p.resource.key).sort(), expected.sort());
    for (const {attrs: {name}, data: {clip}} of avatar.children) {
      // The face is animated separately. Climbing and sitting hide held equipment.
      const visible = Object.keys(parts).filter(slot => slot !== 'face' &&
        !(slot === 'eyeAcc' && ['rope','ladder'].includes(name)) &&
        !(['weapon','shield'].includes(slot) && ['rope','ladder','sit'].includes(name)));
      for (const frame of clip.frames) {
        const slots = new Set(frame.layers.map(l => pages[items[l.sprite].page].resource.key.split('/')[2]));
        assert.deepEqual(slots, new Set(visible), id + '/' + name);
      }
    }
  }
});

test('menu loadouts match both products and reference isolated idle poses and offline skill icons', async () => {
  const record = payload.content.find(e => e.namespace === 'struct.BossBattleLoadouts' && e.key === 'preview');
  const previews = JSON.parse(Buffer.from(record.body, 'base64'));
  const {'dragon-knight': dragon, brawler, striker} = previews;
  for (const id of ['dawn-warrior','paladin','hero','archer','marksman','captain']) {
    const parts = JSON.parse(await readFile(resolve(projectRoot, '../shared/avatar-presets', id + '.json')));
    const {value: {avatar, equipment, nameTag}} = await content.record(null, record.namespace, id);
    const menu = previews[id];
    assert.deepEqual(menu.parts, parts);
    assert.deepEqual(menu.equipment, equipment);
    assert.deepEqual(menu.actor.clip, avatar.children.find(n => n.attrs.name === menu.actor.action).data.clip);
    if (id === 'marksman') {
      assert.deepEqual(menu.transparent, {earAcc:1032024});
      assert.deepEqual(nameTag, {ring:1112116, style:17});
      assert.deepEqual(menu.nameTag, nameTag);
    }
    const expected = Object.entries(parts).filter(([slot]) => slot !== 'ring' && !menu.transparent?.[slot])
      .map(([slot, item]) => [id, item < 1000000 ? 'part' : 'equip', slot, String(item).padStart(8, '0'), 0].join('/'));
    assert.deepEqual(Object.values(avatar.data.sprites.pages).map(p => p.resource.key).sort(), expected.sort(), id);
  }
  const config = JSON.parse(await readFile(resolve(sourceRoot, 'content/skills.json')));
  const alternate = payload.content.find(e => e.namespace === record.namespace && e.key === 'brawler');
  const preset = JSON.parse(Buffer.from(alternate.body, 'base64'));
  const {value: fighter} = await content.record(null,record.namespace,'striker');
  const avatar = field.root.children.find(n => n.key === field.player.nodeKey).children[0];
  for (const [menu, equipment, set, actor] of [[dragon, field.equipment, field.skillSet, avatar],
    [brawler, preset.equipment, preset.set, preset.avatar],[striker,fighter.equipment,fighter.set,fighter.avatar]]) {
    assert.deepEqual(menu.equipment, equipment);
    assert.deepEqual(menu.skillSet, {id: set.id, revision: set.revision});
    assert.deepEqual(menu.actor.clip, actor.children.find(node => node.attrs.name === menu.actor.action).data.clip);
    assert.deepEqual(menu.actor.data.appearance, actor.data.appearance);
  }
  assert.deepEqual(dragon.forms.normal.bindings, field.skillSet.buttons);
  assert.deepEqual(brawler.forms, config.forms);
  assert.deepEqual(striker.forms.normal.bindings,fighter.set.buttons);
  assert.deepEqual(striker.forms.energy.bindings,fighter.set.energy.bindings);
  assert.deepEqual(Object.fromEntries(Object.entries(brawler.skills).map(([id, s]) => [id, s.level])), config.levels);
  for (const [loadout, root, action, count] of [[dragon, resolve(projectRoot, '../shared/avatar-presets/dragon-knight'), 'stand2', 4],
    [brawler, resolve(sourceRoot, 'content'), 'stand1', 11],[striker,resolve(sourceRoot,'content'),'stand1',7]]) {
    assert.deepEqual(loadout.parts, JSON.parse(await readFile(resolve(root, 'initial-avatar.json'))));
    assert.equal(loadout.actor.action, action);
    assert.equal(loadout.actor.clip.playback.mode, 'loop');
    assert.ok(loadout.actor.clip.frames.length > 1);
    assert.equal(Object.keys(loadout.skills).length, count);
    for (const {resource} of Object.values(loadout.actor.data.sprites.pages)) {
      assert.equal(resource.key.startsWith('brawler/'), loadout === brawler || loadout === striker);
      assert.equal(resource.contentVersion, resources.get('resource.Avatar/' + resource.key).contentVersion);
    }
    for (const [id, {icon, name}] of Object.entries(loadout.skills)) {
      assert.ok(name);
      assert.equal(icon.resource.key, 'skill/' + id + '/icon');
      assert.equal(icon.resource.contentVersion, resources.get('resource.Skill/' + icon.resource.key).contentVersion);
    }
  }
});

test('all five scenes use the selected Dragon Knight parts, equipment and locomotion', async () => {
  const parts = {head: 12003, body: 2003, hair: 64070, face: 21033, weapon: 1432010, cap: 1003265, cape: 1102186,
    coat: 1041130, glove: 1082249, pants: 1061138, shoes: 1072407, earAcc: 1032051};
  const report = JSON.parse(await readFile(resolve(projectRoot, 'dist/build-report.json')));
  assert.deepEqual(report.initialAvatar.parts, parts);
  const pages = Object.fromEntries(Object.entries(parts).map(([slot, id]) =>
    [slot, [id < 1000000 ? 'part' : 'equip', slot, String(id).padStart(8, '0'), 0].join('/')]));
  assert.deepEqual(payload.content.filter(e => e.namespace === 'resource.Avatar' && /^(part|equip)\//.test(e.key))
    .map(e => e.key).sort(), Object.values(pages).sort());
  const avatarOf = f => f.root.children.find(n => n.key === f.player.nodeKey).children[0];
  const avatar = avatarOf(field);
  assert.equal(avatar.attrs.action, 'stand2');
  assert.deepEqual(avatar.children.map(n => n.attrs.name), ['stand2', 'walk2', 'jump', 'fly', 'rope', 'ladder', 'prone', 'sit',
    'alert', 'alert3', 'burster1', 'burster2', 'rush', 'swingP1', 'swingP2']);
  assert.ok(avatar.data.expressions.hit);
  const {pages: atlas, items} = avatar.data.sprites;
  for (const action of avatar.children) {
    for (const frame of action.data.clip.frames) {
      const slots = new Set();
      for (const layer of frame.layers) {
        const slot = layer.id.split(':')[0];
        slots.add(slot);
        const {page, source} = items[layer.sprite];
        if (slot in pages) assert.equal(atlas[page].resource.key, pages[slot], slot + ' in ' + action.attrs.name);
        assert.ok(source.x + source.w <= atlas[page].width && source.y + source.h <= atlas[page].height);
      }
      for (const slot of ['body', 'head', 'hair', 'cape']) assert.ok(slots.has(slot), slot + ' in ' + action.attrs.name);
    }
  }
  for (const clip of avatar.children.slice(0, 2)) {
    for (const frame of clip.data.clip.frames) {
      const slots = new Set(frame.layers.map(l => l.id.split(':')[0]));
      for (const slot of Object.keys(parts)) if (slot !== 'face') assert.ok(slots.has(slot), slot);
      assert.ok(!slots.has('shield'));
    }
  }
  for (const scene of records.values()) {
    assert.deepEqual(avatarOf(scene), avatar);
    assert.deepEqual(scene.locomotionActions, {stand: 'stand2', walk: 'walk2', jump: 'jump',
      swim: 'fly', climb: 'rope', prone: 'prone', sit: 'sit'});
  }
});

test('bootstrap and four round trips align the field before the first simulation tick', async () => {
  function checkArrival(map, movement) {
    const {bounds} = map.root.data;
    const {left, right, top, bottom} = bounds.sourceBounds;
    const range = {...DEFAULT_VIEWPORT_RANGE, maxWidth: Math.min(DEFAULT_VIEWPORT_RANGE.maxWidth, right - left),
      maxHeight: Math.min(DEFAULT_VIEWPORT_RANGE.maxHeight, bottom - top)};
    const follow = stepCameraFollow(null, movement, movement.simulationTimeMs);
    const cameraAt = size => cameraForViewport({worldX: follow.x, worldY: follow.y}, size, bounds);
    function aligned(children, camera, size) {
      const label = map.mapId + ' at ' + size.width + 'x' + size.height;
      assert.deepEqual(projectBackCameraUpdates(children, camera), [], label + ' backgrounds');
      assert.deepEqual(projectObjFlowCameraUpdates(children, camera), [], label + ' flow');
    }
    // Each screen starts with a fresh host. In particular the altar clamps 1000x700 to 857x600.
    for (const [w, h] of [[720,480], [996,719], [1000,700], [640,371], [960,557], [1920,1080], [640,900]]) {
      const viewport = resolveViewportFrame(w, h, range);
      const host = createMapHost(map, movement);
      try {
        host.publish({viewport}, (_, root) => {
          const camera = cameraAt(viewport);
          assert.equal(Number(root.attrs['camera-x']), camera.cameraX);
          assert.equal(Number(root.attrs['camera-y']), camera.cameraY);
          aligned(root.children, camera, viewport);
        });
      } finally { host.close(); }
    }
    // Sweep each axis independently from the same authored layout, without advancing combat.
    const children = map.root.children.filter(n => n.tag === 'ms-map-back' || n.tag === 'ms-map-object');
    assert.ok(children.some(n => n.tag === 'ms-map-back'));
    const scene = createSceneProjection({...map.root, children});
    const view = createFieldView(scene);
    function resize(size) {
      const camera = cameraAt(size);
      const candidate = scene.prepare({updates: view(camera, size, true)});
      aligned(candidate.root.children, camera, size);
    }
    for (let height = range.minHeight; height <= range.maxHeight; height++) resize({width: 900, height});
    for (let width = range.minWidth; width <= range.maxWidth; width++) resize({width, height: 565});
  }
  const initial = createMapHost(field);
  try { checkArrival(field, initial.state.movement); } finally { initial.close(); }
  let current = field;
  for (const gate of field.portals) {
    for (const returning of [false, true]) {
      const start = returning ? current.portals[0] : gate;
      const next = await prepareTravel(content, current, start, 'right', signal);
      try {
        checkArrival(next.field, next.host.state.movement);
        current = next.field;
      } finally { next.host.close(); }
    }
  }
});

test('only the four reviewed pairs travel, repeated visits keep the correct floor and fresh identities', async () => {
  assert.deepEqual(field.portals.map(p => [p.name, p.sourceOrder, p.targetMap, p.targetName]), [
    ['in01', 3, '200090010', 'in00'], ['in02', 4, '280030000', 'st00'],
    ['in03', 5, '220080001', 'st00'], ['in04', 6, '230040420', 'out00'],
  ]);
  let current = field;
  const seen = new Set();
  for (let i = 0; i < 16; i++) {
    const index = Math.floor(i / 2) % 4;
    const start = current.portals[i % 2 ? 0 : index];
    const next = await prepareTravel(content, current, start, 'left', signal);
    const {host, field: dest} = next;
    try {
      assert.equal(dest.mapId, start.targetMap);
      assert.equal(Boolean(host.state.boss), ['200090010', '280030000', '220080001','230040420'].includes(dest.mapId));
      if (dest.boss) {
        assert.equal(host.state.boss.time, 0);
        assert.deepEqual(host.state.boss.mobs, []);
        for (const slot of dest.boss.slots) {
          assert.ok(!seen.has(slot.key));
          seen.add(slot.key);
          const body = dest.root.children.find(n => n.key === slot.key).children[0];
          assert.deepEqual(body.data.presentation, {sceneEpoch: dest.sceneEpoch, bodyKey: body.key});
        }
      }
      assert.equal(dest.sceneEpoch, current.sceneEpoch + 1);
      assert.equal(dest.portals.length, i % 2 ? 4 : 1);
      assert.equal(dest.mapEnvironment.swim, 0);
      assert.ok(!seen.has(dest.root.key));
      seen.add(dest.root.key);
      assert.equal(host.state.movement.facing, 'left');
      assert.equal(host.state.movement.velocityX, 0);
      assert.equal(host.state.movement.velocityY, 0);
      for (let j = 0; j < 7; j++) host.publish({viewport, ticks: 8}, () => {});
      const {movement, root} = host.state;
      const check = validateFieldTree(root);
      assert.ok(check.ok, dest.mapId + ': ' + check.detail);
      assert.ok(movement.grounded);
      assert.equal(movement.contact.footholdId, (i % 2 ? [57, 56, 59, 62] : [18, 36, 25, 20])[index]);
      const exit = entrance(dest, movement, up);
      assert.equal(exit.name, start.targetName);
      assert.equal(exit.targetName, start.name);
      assert.equal(entrance(dest, movement, {...up, repeat: true}), null);
      assert.equal(entrance(dest, {...movement, grounded: false}, up), null);
      assert.equal(entrance(dest, {...movement, mode: 'climb'}, up), null);
      assert.equal(entrance(dest, {...movement, worldX: exit.x + 21}, up), null);
      if (dest.mapId === '220080001') {
        const clock = root.children.find(n => n.tag === 'ms-reactor');
        assert.equal(clock.data.frames.length, 16);
        assert.equal(clock.data.frameIndex, Math.floor(56 * 20 / 120) % 7);
      }
      current = dest;
    } finally { host.close(); }
  }
});

test('deck drops reach lower platforms but never enter the enclosed hold', () => {
  const ship = configureEncounter(records.get('map200090010'));
  const {footholdCollisionPlan, mapEnvironment} = ship;
  assert.equal(mapEnvironment.fieldLimit, 0x6207a);
  for (const [x, y, floor, landing] of [[-2, 46, 16, 18], [162, 114, 12, 9],
    [249, 69, 14, 9], [-2, 166, 18, null], [50, 166, 18, null]]) {
    const arrival = buildArrivalMovementState({x, y}, footholdCollisionPlan, {mapEnvironment, facing: 'right'});
    const host = createMapHost(ship, arrival);
    const advance = (args = {}) => host.publish({viewport, ticks: 1, ...args}, () => {}).movement;
    try {
      for (let i = 0; i < 35; i++) advance();
      assert.equal(host.state.movement.contact.footholdId, floor);
      const down = advance({held: ['down', 'south'], jumpPressed: true});
      assert.equal(down.ignoredFootholdId, landing ? floor : null);
      for (let i = 0; i < 60; i++) assert.ok(advance().worldY <= 166);
      assert.equal(host.state.movement.contact.footholdId, landing ?? floor);
      assert.equal(advance({held: ['south'], jumpPressed: true}).mode, 'jump');
      assert.equal(mapEnvironment.fieldLimit, 0x6207a);
    } finally { host.close(); }
  }
});

test('ship admits grounded Rush, moving only after a real hit and never pushing the bosses', async () => {
  const {host} = await prepareTravel(content, field, field.portals[0], 'right', signal);
  const step = (ticks, presses = []) => host.publish({ticks, presses, viewport}, () => {});
  try {
    // Rush checks a narrow vertical band. Fix the flight paths so both targets cross it on this tick.
    host.state.boss.seed = 42;
    for (let n = 0; n < 5; n++) step(8);
    const start = host.state.movement.worldX;
    const empty = step(1, ['east']);
    assert.equal(empty.action, 'rush');
    assert.deepEqual(empty.requests[0].targets, []);
    assert.equal(empty.skills.rush, null);
    for (let i = 0; i < 28; i++) step(8);
    assert.equal(host.state.movement.worldX, start);
    const hit = step(1, ['east']);
    assert.equal(hit.requests[0].targets.length, 2);
    assert.ok(hit.requests[0].targets.every(t => t.hit && !t.pushX));
    assert.equal(hit.skills.rushReadyMs, hit.requests[0].atMs + 1770);
    assert.equal(step(1).movement.worldX, start + 31);
  } finally { host.close(); }
});

test('incoming feedback uses the shared protection, impulse, frozen violet anchor and MISS rules', async () => {
  const ship = configureEncounter(records.get('map200090010'));
  const arrival = buildArrivalMovementState(ship.portals[0], ship.footholdCollisionPlan,
    {mapEnvironment: ship.mapEnvironment, facing: 'right'});
  for (const amount of [123, 0]) {
    const prior = createIncomingHitState({context: {playerId: field.player.nodeKey,
      playerSessionToken: 'boss-battle-player', sceneEpoch: 0, contextRevision: 0},
      resultRandom: createContactRandomSequence({id: 'result', words: [amount, 130]}),
      jitterRandom: createContactRandomSequence({id: 'jitter', words: [1, 0, 1, 0, 1, 0]})});
    const host = createMapHost(ship, arrival, prior);
    const step = (args = {}, publish = () => {}) => host.publish({viewport, ticks: 1, ...args}, publish);
    const body = state => state.root.children.find(n => n.key === ship.player.nodeKey);
    const number = state => state.root.children.find(n => n.key === ship.boss.incomingKey);
    try {
      for (let tick = 0; tick < 500; tick++) {
        const before = host.state;
        let denied = false;
        try {
          step({}, (_, root) => {
            if (number({root}).attrs.visible === 'true') { denied = true; throw Error('reject hit'); }
          });
        } catch (e) { if (!denied) throw e; }
        if (!denied) continue;
        assert.equal(host.state, before);
        assert.equal(before.incoming.resultRandom.cursor, 0);
        break;
      }
      const hit = step(), node = number(hit), player = body(hit);
      assert.equal(hit.incoming.protectionRemainingMs, 1480);
      assert.equal(hit.incoming.numbers[0].outcome.amount, amount);
      assert.equal(hit.incoming.resultRandom.cursor, 1);
      assert.equal(hit.incoming.jitterRandom.cursor, amount ? 3 : 0);
      assert.equal(hit.incoming.alertRemainingMs, amount ? 4980 : 0);
      assert.equal(player.children[0].attrs.expression, amount ? 'hit' : 'default');
      assert.equal(player.attrs['body-tint'], amount ? '#808080' : '#ffffff');
      assert.equal(hit.movement.velocityY, amount ? -270 : 0);
      assert.equal(Math.abs(hit.movement.velocityX), amount ? 270 : 0);
      assert.equal(node.attrs.visible, 'true');
      assert.ok(node.data.glyphs.every(g => g.resource.key.startsWith('basic/NoViolet')));
      if (!amount) assert.equal(node.data.glyphs[0].resource.key, 'basic/NoViolet0/Miss');
      for (let n = 0; n < 48; n++) {
        const next = step();
        assert.equal(number(next).attrs['world-x'], node.attrs['world-x']);
        assert.equal(number(next).attrs['world-y'], node.attrs['world-y']);
        assert.equal(next.incoming.resultRandom.cursor, 1);
      }
      const settled = step();
      assert.equal(number(settled).attrs.visible, 'false');
      assert.equal(body(settled).children[0].attrs.action, amount ? 'alert' : 'stand2');
      for (let i = 0; i < 25; i++) step();
      assert.equal(host.state.incoming.protectionRemainingMs, 0);
      assert.equal(body(host.state).children[0].attrs.expression, 'default');
      assert.equal(body(host.state).attrs['body-tint'], '#ffffff');
      const back = await prepareTravel(content, ship, ship.portals[0], 'left', signal, host.state.incoming);
      try {
        assert.equal(back.host.state.incoming.numbers.length, 0);
        assert.equal(back.host.state.incoming.alertRemainingMs, amount ? 3500 : 0);
        for (let i = 0; i < 22; i++) back.host.publish({viewport, ticks: 8}, () => {});
        assert.equal(body(back.host.state).children[0].attrs.action, 'stand2');
      } finally { back.host.close(); }
    } finally { host.close(); }
  }
});

test('ordinary hits win over simultaneous contact and only positive outcomes attach an effect', () => {
  const ship = configureEncounter(records.get('map200090010'));
  const movement = buildArrivalMovementState(ship.portals[0], ship.footholdCollisionPlan,
    {mapEnvironment: ship.mapEnvironment, facing: 'right'});
  const {worldX, worldY} = movement, current = {worldX, worldY};
  const player = {targetId: ship.player.nodeKey, frame: {facing: 'right', contactRects: [],
    mainRect: {left: -22, top: -65, right: 22, bottom: 0}},
    motion: {previous: current, current, discontinuous: false}, numberAnchor: {worldX, worldY: worldY - 70}};
  for (const amount of [0, 55]) {
    const state = createIncomingHitState({context: {playerId: ship.player.nodeKey, playerSessionToken: 'test',
      sceneEpoch: ship.sceneEpoch, contextRevision: 1}, admission: 'ready',
      resultRandom: createContactRandomSequence({id: 'result', words: [amount]}),
      jitterRandom: createContactRandomSequence({id: 'jitter', words: [1, 0]})});
    const mobs = ship.boss.slots.map(({key, templateId}) => ({...current, key, templateId, hp: 100000,
      action: 'fly', frameIndex: 0, facing: 'left', castSerial: 0}));
    const previous = structuredClone({mobs});
    Object.assign(mobs[1], {action: 'attack2', castFacing: 'left', castSerial: 1,
      impact: {sourcePoint: current, action: 'attack2', castSerial: 1, sourceType: 0,
        intersection: {kind: 'ordinary-rectangle'}}});
    const hidden = receive(state,previous,structuredClone({mobs,time:720,hits:0}),ship,player,movement,true);
    assert.equal(hidden.outcome.sourceKind,'ordinary');
    const contactOnly = {mobs:structuredClone(previous.mobs),time:720,hits:0};
    const avoided = receive(state,previous,contactOnly,ship,player,movement,true);
    assert.equal(avoided.incoming.numbers.length,0);
    assert.equal(avoided.incoming.resultRandom.cursor,0);
    assert.equal(receive(state,previous,contactOnly,ship,player,movement).outcome.sourceKind,'contact');
    const result = receive(state, previous, {mobs, time: 720, hits: 0}, ship, player, movement);
    const [{outcome}] = result.incoming.numbers;
    assert.equal(outcome.sourceKind, 'ordinary');
    assert.equal(outcome.sourceInstanceId, mobs[1].key);
    assert.equal(outcome.amount, amount);
    const cue = incomingSound(ship, {mobs, time: 720}, result.outcome, movement);
    assert.equal(cue?.data.clip, amount ? 'CharDam2' : undefined);
    assert.equal(incomingSound(ship, {mobs}, {...outcome, sourceKind: 'contact'}, movement), undefined);
    if (amount) assert.equal(incomingSound(ship, {mobs, time: 720}, {...outcome, action: 'attack1'}, movement).data.clip, 'CharDam1');
    if (amount) assert.deepEqual(mobs[1].hit, {worldX, worldY: worldY - 32.5, name: 'attack2', facing: 'left', at: 720});
    else assert.equal(mobs[1].hit, undefined);
  }
});

test('ship flight uses the original frame clock and rolls back a failed publication', async () => {
  const {field: ship, host} = await prepareTravel(content, field, field.portals[0], 'right', signal);
  try {
    const body = () => host.state.root.children.find(n => n.key === ship.boss.slots[0].key).children[0];
    assert.equal(body().tag, 'ms-mob');
    assert.equal(body().data.auxiliaryResources.length, 25);
    assert.deepEqual(Object.keys(body().data.actions), ['fly','stand','attack1','attack2','hit1','die1']);
    assert.deepEqual(ship.boss.templates['8150000'].geometry.fly[0].lt, [-70, -140]);
    const before = host.state;
    assert.throws(() => host.publish({viewport, ticks: 8}, () => { throw Error('denied'); }), /denied/);
    assert.equal(host.state, before);
    function advance(ticks) {
      for (;ticks > 0; ticks -= 8) host.publish({viewport, ticks: Math.min(ticks, 8)}, () => {});
    }
    assert.deepEqual(host.state.boss.ship, {x:585, y:-321, opacity:0});
    advance(50);
    assert.deepEqual(host.state.boss.ship, {x:535, y:-271, opacity:128});
    advance(50);
    assert.deepEqual(host.state.boss.ship, {x:485, y:-221, opacity:255});
    advance(149);
    assert.equal(host.state.boss.mobs.length, 0);
    advance(1);
    assert.deepEqual(host.state.boss.mobs.map(m => [m.worldX, m.worldY, m.hp, m.mp]),
      [[339,155,100000,500], [339,155,100000,500]]);
    for (let i = 1; i <= 42; i++) {
      host.publish({viewport, ticks: 1}, () => {});
      const frame = [90, 190, 300, 420].findIndex(end => i * 20 % 420 < end);
      assert.equal(Number(body().attrs['frame-index']), frame);
      assert.equal(host.state.boss.mobs[0].frameIndex, frame);
    }
  } finally { host.close(); }
});

test('two live receivers take independent damage, counterattack, die and stay dead until re-entry', async () => {
  const {field: ship, host} = await prepareTravel(content, field, field.portals[0], 'right', signal);
  const seen = new Set(), cues = [];
  const keys = new Set(sceneAudio(ship).children.map(n => n.key));
  const emit = cue => {
    assert.ok(keys.has(cue.targetKey));
    cues.push(cue.data);
  };
  const advance = (ticks, presses = []) => {
    const strikes = [];
    while (ticks > 0) {
      const step = Math.min(8, ticks);
      const {boss, requests} = host.publish({ticks: step, viewport, presses}, () => {}, emit);
      presses = [];
      strikes.push(...requests);
      for (const m of boss.mobs) {
        seen.add(m.action);
        if (m.ball) seen.add('projectile');
      }
      ticks -= step;
    }
    return strikes;
  };
  try {
    advance(250);
    const original = host.state.boss;
    advance(30);
    assert.ok(host.state.boss.mobs.every(m => m.worldX < ship.boss.slots[0].x));
    advance(31, ['rightBumper']);
    const active = host.state;
    const reject = () => { throw Error('rollback'); };
    assert.throws(() => host.publish({ticks: 1, viewport}, reject, emit), /rollback/);
    assert.deepEqual(cues.map(c => c.clip), ['1311001']);
    assert.equal(host.state, active);
    const [strike] = advance(1);
    assert.deepEqual(cues.map(c => c.clip), ['1311001', 'Damage', 'Damage']);
    assert.equal(strike.targets.length, 2);
    for (const target of strike.targets) {
      assert.equal(target.damage.length, 3);
      assert.ok(target.damage.every(n => n >= 2000 && n <= 4000 && Number.isInteger(n)));
      assert.equal(target.pushX, 0);
      assert.equal(host.state.boss.mobs.find(m => m.key === target.key).hp,
        100000 - target.damage.reduce((sum, n) => sum + n, 0));
    }
    assert.equal(host.state.boss.numbers.length, 6);
    assert.ok(validateFieldTree(host.state.root).ok);
    assert.deepEqual(original.mobs.map(m => m.hp), [100000, 100000]);
    advance(500);
    assert.ok(host.state.boss.hits > 0);
    assert.ok(seen.has('attack1') && seen.has('projectile') && seen.has('attack2'));
    for (let i = 0; i < 55 && host.state.boss.mobs.some(m => m.hp); i++) {
      for (let wait=0; !host.state.movement.grounded && wait<150; wait++) advance(1);
      const [request] = advance(100, ['north']);
      assert.ok(request.targets.every(t => t.damage.length === 1));
    }
    assert.ok(seen.has('die1'));
    advance(600);
    for (const clip of ['Attack1', 'Attack2']) assert.ok(cues.some(c => c.clip === clip));
    assert.equal(cues.filter(c => c.clip === 'Die').length, 2);
    assert.equal(new Set(cues.map(c => c.eventId)).size, cues.length);
    assert.ok(host.state.boss.mobs.every(m => !m.hp && m.retired));
    assert.ok(host.state.root.children.filter(n => n.children[0]?.tag === 'ms-mob').every(n => n.attrs.visible === 'false'));
    assert.equal(advance(80, ['north'])[0].targets.length, 0);
    const back = await prepareTravel(content, ship, ship.portals[0], 'right', signal);
    const again = await prepareTravel(content, back.field, field.portals[0], 'right', signal);
    try {
      assert.equal(back.host.state.boss, null);
      assert.deepEqual(again.host.state.boss.mobs, []);
      assert.equal(again.host.state.boss.time, 0);
      assert.notEqual(again.field.boss.slots[0].key, ship.boss.slots[0].key);
    } finally { back.host.close(); again.host.close(); }
  } finally { host.close(); }
});

test('ship preparation verifies attack artwork even while the boss is idle', async () => {
  const bad = {...content, async resource(db, ns, key) {
    if (key === 'mob/8150000/attack1/ball/0') return {contentVersion: 'bad'};
    return content.resource(db, ns, key);
  }};
  await assert.rejects(prepareTravel(bad, field, field.portals[0], 'left', signal), /Changed scene resource mob/);
});

test('temporary size target warns without blocking more arenas or double counting a repeated boss', () => {
  const size = installationSize([{namespace: 'resource.Mob', key: 'mob/42/stand/0', body: 'AQID'}],
    32 * 1024 ** 2, [{mapId: 'new', bosses: ['42', '42']}], {nonAudioWarningMiB: 24});
  assert.equal(size.overWarning, true);
  assert.equal(size.mobImageBytesByMap.new, 3);
  const {temporaryBudget} = project;
  const thresholdBytes = temporaryBudget.nonAudioWarningMiB * 1024 ** 2;
  const audio = [{namespace:'resource.Sound', body:'AQID'}];
  assert.equal(installationSize(audio, thresholdBytes + 3, [], temporaryBudget).overWarning, false);
  assert.equal(installationSize(audio, thresholdBytes + 4, [], temporaryBudget).overWarning, true);
  assert.throws(() => installationSize([], 0, [], {nonAudioWarningMiB: -1}), /budget/);
});

test('altar HP scale and per-line reaction threshold are independent', () => {
  for (const hpDivisor of [250, 500]) {
    const balance = hitThreshold => altarBalance({hpDivisor, hitThreshold}, {min: 2100, max: 4000});
    assert.deepEqual(balance('minDamage'), {hpDivisor, pushed: 2100});
    assert.deepEqual(balance(50000), {hpDivisor, pushed: 50000});
    for (const invalid of [0, -1, 0.5, 'unknown']) assert.throws(() => balance(invalid), /hitThreshold/);
  }
  assert.throws(() => altarBalance({hpDivisor: 0, hitThreshold: 100}, project.playerDamage), /hpDivisor/);
  const arena = structuredClone(records.get('map280030000'));
  const slot = arena.boss.slots[0];
  arena.boss.templates[slot.templateId].info.pushed = 3000;
  const mob = {key: slot.key, templateId: slot.templateId, part: 'arm', action: 'stand',
    frameIndex: 0, hp: 20000, worldX: 0, worldY: 0, facing: 'left'};
  const state = {time: 0, seed: 1, mobs: [mob], numbers: [], phase: 'arms'};
  const hit = (serial, damage) => settle(state, {serial, targets: [{key: slot.key, hit: true, damage}]}, arena);
  hit(1, [2999, 2999, 2999]);
  assert.equal(mob.action, 'stand');
  hit(2, [3000]);
  assert.equal(mob.action, 'hit1');
});

test('HUD adapter publishes detached snapshots only for the altar and only when changed', () => {
  const arena = records.get('map280030000');
  const before = {phase: 'arms', stage: 0, mobs: []};
  const after = {phase: 'arms', stage: 0, mobs: [{part: 'arm', hp: 1}]};
  assert.equal(bossHudRoot(field, null), null);
  assert.equal(bossHudPatch(records.get('map200090010'), before, after), null);
  const root = bossHudRoot(arena, before);
  assert.equal(bossHudTransition(field, true), null);
  for (const departing of [true, false]) {
    assert.deepEqual(bossHudTransition(arena, departing), {key: root.key, attrs: {set: {departing: String(departing)}}});
  }
  assert.equal(root.data.status.count, 8);
  assert.equal(bossHudPatch(arena, before, before), null);
  const patch = bossHudPatch(arena, before, after);
  assert.equal(patch.key, root.key);
  assert.deepEqual(patch.data.set.status, {phase: 'arms', stage: 0, count: 1, total: 8});
  patch.data.set.status.count = 0;
  assert.equal(bossHudRoot(arena, after).data.status.count, 1);
});

test('altar keeps five depth bands, three distinct cores and reviewed arm clips', async () => {
  const altar = records.get('map280030000');
  const {numbers, event} = altar.boss;
  const slots = altar.boss.slots.slice(0, 11);
  assert.deepEqual(event, {kind: 'altar', hpDivisor: altarConfig.hpDivisor, spawnMs: 2000, cleanseDelayMs: 1000, attackIntervalMs: 2400, music: event.music, cores: altarIds.slice(8)});
  const templates = slots.map(slot => altar.boss.templates[slot.templateId]);
  assert.deepEqual(templates.map(t => ({hp: t.info.maxHP, heal: t.info.hpRecovery})), stats);
  assert.ok(templates.every(t => t.info.pushed === threshold));
  assert.deepEqual(templates.slice(8).map(t => t.info.revive), ['8800001', '8800002', undefined]);
  assert.deepEqual(templates.slice(8).map(t => t.fadeDeath), [false, false, true]);
  assert.equal(sceneAudio(altar).children.filter(n => n.attrs.group === 'mob').length, 46);
  assert.deepEqual(slots.map(s => s.templateId), altarIds);
  assert.equal(numbers.length, 7);
  const images = new Map();
  for (const [index, slot] of slots.entries()) {
    assert.deepEqual([slot.x, slot.y], [-10, -216]);
    assert.equal(slot.orderKey.primary, -1073741824 + 150000 + 29985 + Math.min(4, Math.floor(index / 2)));
    const node = altar.root.children.find(n => n.key === slot.key).children[0];
    assert.equal(node.data.mirroring, 'fixed');
    if (slot.part === 'arm') {
      const {hit1, die1} = node.data.actions;
      assert.equal(hit1.frames[0].durationMs, 600);
      assert.equal(die1.frames.length, 20);
      assert.equal(die1.frames.reduce((sum, frame) => sum + frame.durationMs, 0), 2390);
    } else {
      const {hit1, die1} = node.data.actions;
      assert.equal(hit1.frames[0].durationMs, 600);
      assert.equal(die1.frames.reduce((sum, f) => sum + f.durationMs, 0), index === 10 ? 2220 : 1200);
    }
    const {frames, playback} = node.data.actions.stand;
    assert.equal(playback.mode, 'loop');
    assert.equal(frames.length, 8);
    const path = resolve(projectRoot, 'research/bosses/zakum', slot.templateId + '.json');
    const {stand} = JSON.parse(await readFile(path)).mob;
    for (const [i, frame] of frames.entries()) {
      const {origin, delay, canvas} = stand[i];
      assert.deepEqual([frame.origin, frame.durationMs, frame.width, frame.height], [origin, delay, canvas.w, canvas.h]);
      const ref = frame.resource;
      assert.ok(ref.key.startsWith('mob/' + slot.templateId + '/stand/'));
      assert.equal(ref.contentVersion, resources.get('resource.Mob/' + ref.key).contentVersion);
      if (images.has(ref.key)) assert.equal(images.get(ref.key).rgba, canvas.rgba);
      if (index <= 8) images.set(ref.key, canvas);
    }
  }
  assert.equal(images.size, 51);
  assert.equal([...images.values()].reduce((bytes, c) => bytes + 4 * c.w * c.h, 0), 11190588);
  for (const id of [70, 139, 144]) {
    const floor = altar.footholdCollisionPlan.segments.find(s => s.id === id);
    const ranks = worldRanks(altar, floor);
    const parts = slots.map(s => Number(ranks[s.key]));
    assert.ok(parts.every((rank, i) => !i || rank > parts[i - 1]));
    const actor = Number(ranks[altar.player.nodeKey]);
    if (id === 70) {
      const reactor = altar.root.children.find(n => n.tag === 'ms-reactor');
      assert.ok(parts.at(-1) < Number(ranks[reactor.key]) && Number(ranks[reactor.key]) < actor);
    } else assert.ok(actor < parts[0]);
  }
});

test('altar opening uses the nine CMS079 regen poses once, with rollback and no early hit boxes', async () => {
  const bad = {...content, async resource(db, ns, key) {
    if (key === 'mob/8800003/die1/19') return {contentVersion: 'changed'};
    return content.resource(db, ns, key);
  }};
  const portal = field.portals[1];
  await assert.rejects(prepareTravel(bad, field, portal, 'right', signal), /Changed scene resource mob/);
  const {host, field: arena} = await prepareTravel(content, field, portal, 'right', signal);
  try {
    const advance = (ticks, presses = []) => host.publish({viewport, ticks, presses}, () => {});
    for (let i = 0; i < 12; i++) advance(8);
    const waiting = advance(3);
    assert.equal(waiting.boss.time, 1980);
    assert.equal(waiting.boss.phase, 'waiting');
    assert.equal(waiting.boss.mobs.length, 0);
    const initial = advance(1);
    assert.equal(initial.boss.time, 2000);
    assert.equal(initial.boss.mobs.length, 46);
    assert.equal(initial.boss.mobs.filter(m => !m.hidden).length, 9);
    assert.deepEqual(altarStatus(records.get('map280030000').boss, initial.boss),
      {phase: 'arms', stage: 0, count: 8, total: 8});
    assert.ok(initial.boss.mobs.every(m => m.frameIndex === 0));
    const plan = arena.boss;
    const opening = initial.boss.mobs.filter(m => !m.hidden);
    assert.equal(receivers(initial.boss, plan).receivers.length, 0);
    for (const mob of opening) {
      assert.equal(mob.action, 'regen');
      const poseKey = plan.slots.find(s => s.key === mob.key).effects['regen:pose'];
      const node = initial.root.children.find(n => n.key === poseKey);
      assert.equal(node.attrs.visible, 'true');
      assert.equal(initial.root.children.find(n => n.key === mob.key).attrs.visible, 'false');
      const frames = node.data.clip.frames;
      const {regen} = JSON.parse(await readFile(resolve(projectRoot, 'research/bosses/zakum', mob.templateId + '.json'))).mob;
      assert.deepEqual(frames.map(f => [f.durationMs, f.origin]), Object.values(regen).map(f => [f.delay, f.origin]));
    }
    assert.throws(() => host.publish({viewport, ticks: 5}, () => { throw Error('retry'); }), /retry/);
    assert.equal(host.state, initial);
    assert.deepEqual(advance(5).boss.mobs.filter(m => !m.hidden).map(m => m.frameIndex), [0, 0, 0, 0, 0, 0, 0, 0, 1]);
    assert.ok(advance(2).boss.mobs.every(m => m.hidden ? m.frameIndex === 0 : m.frameIndex === 1));
    for (let i = 0; i < 5; i++) advance(8);
    assert.equal(receivers(advance(6).boss, plan).receivers.length, 0);
    const arms = advance(1);
    assert.equal(arms.boss.time, 3080);
    assert.equal(receivers(arms.boss, plan).receivers.length, 8);
    assert.ok(arms.boss.mobs.slice(0, 8).every(m => m.action === 'stand'));
    assert.ok(arms.boss.mobs.slice(0, 8).every(m => m.readyAt === arms.boss.time + plan.event.attackIntervalMs));
    assert.equal(arms.boss.mobs[8].action, 'regen');
    for (let i = 0; i < 3; i++) advance(8);
    assert.equal(advance(7).boss.mobs[8].frameIndex, 18);
    const standing = advance(1);
    assert.equal(standing.boss.mobs[8].action, 'stand');
    assert.ok(standing.boss.mobs[8].locked);
    assert.ok(standing.boss.mobs.slice(0, 11).every(m => m.action === 'stand' && m.worldX === -10 && m.worldY === -216));
    for (const slot of plan.slots.slice(0, 9)) {
      assert.equal(standing.root.children.find(n => n.key === slot.effects['regen:pose']).attrs.visible, 'false');
    }
    assert.ok(validateFieldTree(standing.root).ok);
  } finally { host.close(); }
});

test('the first attack after the opening targets four arms and leaves the core protected', async () => {
  const {host} = await prepareTravel(content, field, field.portals[1], 'right', signal);
  try {
    const advance = (ticks, presses = []) => host.publish({viewport, ticks, presses}, () => {});
    for (let i = 0; i < 19; i++) advance(8);
    const requests = [];
    for (let i = 0; i < 8; i++) requests.push(...advance(8, i === 1 ? ['north'] : []).requests);
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].targets.map(t => t.key.split(':')[1]).sort(), ['8800003','8800005','8800007','8800009']);
    assert.equal(host.state.boss.mobs[8].hp, undefined);
    assert.equal(host.state.boss.hits, 0);
    assert.ok(validateFieldTree(host.state.root).ok);
  } finally { host.close(); }
});

// Start isolated combat tests at the first standing frame.
function combatAltar(source = records.get('map280030000')) {
  const altar = structuredClone(configureEncounter(source));
  altar.boss.event.spawnMs = 20;
  for (const t of Object.values(altar.boss.templates)) delete t.poseTiming.regen;
  return altar;
}

function ordinaryAltar(source) {
  const altar = combatAltar(source);
  for (const t of Object.values(altar.boss.templates)) t.info.skills = [];
  return altar;
}

test('arm hit boxes use the current frame, nearest intersecting region and one receipt per arm', () => {
  const altar = ordinaryAltar();
  const host = createMapHost(altar, buildArrivalMovementState(altar.portals[0], altar.footholdCollisionPlan,
    {mapEnvironment: altar.mapEnvironment, facing: 'right'}));
  try {
    const {boss} = host.publish({ticks: 1, viewport}, () => {});
    const {receivers: parts} = receivers(boss, altar.boss);
    assert.equal(parts.length, 8);
    const select = (rect, maxTargets = 3, pool = parts) => resolveTargets({id: '1311001',
      originX: 292, originY: -327, rect, maxTargets, lines: 3}, pool, () => 3000);
    const strike = {left: 142, right: 276, top: -397, bottom: -327};
    // At foothold 139, arm 4 is reachable only through its extra box.
    const hits = select(strike);
    assert.deepEqual(hits.map(h => h.key).sort(), [3, 5, 7].map(i => parts[i].key));
    assert.equal(select(strike, 1)[0].key, parts[7].key);
    assert.ok(hits.every(h => h.damage.length === 3 && h.pushX === 0));
    const all = {left: -500, right: 500, top: -700, bottom: 0};
    assert.equal(select(all, 15).length, 8);
    // Inside the enclosing hull but outside both rectangles, including a touching edge.
    assert.equal(select({left: -58, right: -30, top: -570, bottom: -530}, 1, [parts[0]]).length, 0);
    const next = structuredClone(boss);
    next.mobs[7].hp = 1;
    settle(next, {serial: 1, targets: hits}, altar);
    assert.equal(next.mobs[7].hp, 0);
    assert.equal(next.mobs[7].action, 'die1');
    assert.equal(next.mobs[5].hp, stats[5].hp - 9000);
    assert.equal(next.mobs[3].hp, stats[3].hp - 9000);
    assert.equal(next.mobs[8].hp, undefined);
    assert.equal(receivers(next, altar.boss).receivers.length, 7);
  } finally { host.close(); }
});

function armHost(altar, x = -399, prior) {
  return createMapHost(altar, buildArrivalMovementState({x, y: -211}, altar.footholdCollisionPlan,
    {mapEnvironment: altar.mapEnvironment, facing: 'right'}), prior);
}

test('eight rectangular arm attacks use reviewed frames, MP and release times with independent concurrent starts', () => {
  const altar = ordinaryAltar();
  const plan = altar.boss;
  assert.equal(plan.event.attackIntervalMs, 2400);
  const sources = altarIds.map(id => plan.templates[id]).map(t => ({...t, actions: t.geometry, audio: t.sounds}));
  configureAltarAttacks(sources, {radiusMode: 'off', areaMode: 'off'});
  const nodes = new Map(altar.root.children.flatMap(n => n.children.map(c => [c.key, c])));
  const host = armHost(altar);
  try {
    const player = {frame: {mainRect: {left: -10, right: 10, top: -50, bottom: 0}, facing: 'right'},
      motion: {current: {worldX: -10, worldY: -230}}};
    let state = structuredClone(host.publish({ticks: 1, viewport}, () => {}).boss);
    const advance = () => state = stepBoss(state, altar, nodes, host.state.movement, player);
    assert.deepEqual(plan.slots.slice(0,11).map(s => Object.keys(plan.templates[s.templateId].attacks)),
      [['attack1','attack2'], ['attack1','attack2'], ['attack1'], ['attack2'], [], [], ['attack1'], ['attack1'], ['attack1','attack2'], ['attack1','attack2'], ['attack1','attack2']]);
    const data = i => nodes.get(plan.slots[i].bodyKey).data.actions;
    assert.equal(data(2).attack1.frames.length, 45);
    assert.equal(data(2).attack1.frames.reduce((ms, f) => ms + f.durationMs, 0), 4710);
    assert.deepEqual(data(7).attack1.frames.map(f => f.durationMs), data(6).attack1.frames.map(f => f.durationMs));
    const releases = [[0,1,1160],[1,1,1160],[2,1,1840],[3,2,700],[6,1,1660],[7,1,800],[0,2,2020],[1,2,1160]];
    for (const [index, n] of releases.slice(0, 6)) state.mobs[index].planned = 'attack' + n;
    while (state.time < 2420) advance();
    assert.equal(state.mobs.filter(m => m.castSerial).length, 6);
    for (const [index,n,delay] of releases) {
      const m = structuredClone(state.mobs[index]);
      m.action = 'stand'; m.readyAt = 0; m.planned = 'attack' + n;
      const before = m.mp;
      const tick = () => stepMonster(state, m, altar, data(index), host.state.movement, player);
      tick();
      assert.equal(m.mp, before - (plan.templates[m.templateId].attacks[m.action].conMP ?? 0));
      for (let j = 20; j <= delay; j += 20) { assert.ok(!m.impact); tick(); }
      assert.equal(m.impact.action, 'attack' + n);
      assert.equal(m.impact.castSerial, m.castSerial);
    }
  } finally { host.close(); }
});

function altarTarget(worldX, worldY) {
  return {frame: {mainRect: {left: -10, right: 10, top: -50, bottom: 0}, facing: 'right'},
    motion: {current: {worldX, worldY}}};
}

test('signed arms select a directional strip, reject the upper platform and keep the target at release', {skip: !radiusEnabled}, () => {
  const altar = ordinaryAltar();
  for (const [i, x] of [[6,-430],[7,430]]) {
    const slot = altar.boss.slots[i], t = altar.boss.templates[slot.templateId];
    const actions = altar.root.children.find(n => n.key === slot.key).children[0].data.actions;
    const m = createMonster(slot,t,0,altar.boss.event);
    t.attacks = {attack2:t.attacks.attack2};
    const state = {time: 2400,seed: 0};
    const tick = (x,y) => stepMonster(state,m,altar,actions,{},altarTarget(x,y));
    tick(-x,-211); tick(x,-422);
    assert.equal(m.castSerial,0);
    tick(x,-211);
    assert.equal(m.action,'attack2');
    for(let j=0;j<40;j++) {assert.ok(!m.impact);tick(0,-220);}
    assert.equal(m.impact.sourceType,1);
    assert.ok(!m.ball);
  }
});

test('arm 4 and all three cores sample twelve columns before filtering and keep delayed strikes past pose end', {skip: !areaEnabled}, () => {
  const altar = ordinaryAltar();
  for (const i of [3,8,9,10]) {
    const slot = altar.boss.slots[i], t = altar.boss.templates[slot.templateId];
    const actions = altar.root.children.find(n => n.key === slot.key).children[0].data.actions;
    const name = i === 3 ? 'attack1' : 'attack3';
    const attack = t.attacks[name];
    assert.equal(attack.ground[0],null);
    assert.deepEqual(attack.ground.slice(1).map(a=>a.worldX),Array.from({length:11},(_,j)=>-550+120*j));
    const counts = new Set();
    for (const seed of [1,23456,876543,123456789,3141592,234]) {
      const m = createMonster(slot,t,0,altar.boss.event);
      Object.assign(m,{hidden:false,locked:false,hp:t.info.maxHP,mp:t.info.maxMP,planned:name});
      const state = {time: 2400,seed};
      const tick = (x,y,cast=false) => {
        state.time += 20;
        stepMonster(state,m,altar,actions,{},altarTarget(x,y),cast,name);
      };
      tick(-430,-422,true);
      assert.ok(!m.zone);
      m.planned = name;
      tick(0,-230,true);
      const chosen = m.zone.areas;
      counts.add(chosen.length);
      assert.equal(new Set(chosen.map(a=>a.worldX)).size,chosen.length);
      const {worldX:x,worldY:y} = chosen[0];
      for (let j=0;j<attack.attackAfter;j+=20) {assert.ok(!m.impact);tick(x,y);}
      assert.equal(m.impact.action,name);
      if (i >= 9) assert.equal(m.action,'stand');
      m.impact = null;
      for (let j=0;j<50;j++) tick(x,y);
      assert.ok(!m.zone && !m.impact);
    }
    assert.deepEqual(counts,new Set([5,6]));
  }
});

test('altar delayed columns cancel on death before and on release, but not after arbitration', {skip: !areaEnabled}, () => {
  const altar = ordinaryAltar(), plan = altar.boss;
  for (const index of [3,8,9,10]) for (const offset of [-20,0,20]) {
    const slot = plan.slots[index], t = plan.templates[slot.templateId];
    const actions = altar.root.children.find(n => n.key === slot.key).children[0].data.actions;
    const name = index === 3 ? 'attack1' : 'attack3';
    const m = createMonster(slot,t,0,plan.event);
    Object.assign(m,{hidden:false,locked:false,hp:t.info.maxHP,mp:t.info.maxMP,planned:name});
    const state = {time:2420,seed:1,phase:index===3?'arms':'core',stage:Math.max(index-7,0),
      mobs:[m],numbers:[],visuals:[],ailments:[]};
    stepMonster(state,m,altar,actions,{},altarTarget(0,-230),true,name);
    const {worldX,worldY} = m.zone.areas[0];
    const release = Math.ceil(t.attacks[name].attackAfter/20)*20;
    const submitted = [];
    for (let age=20;age<=release+40;age+=20) {
      state.time += 20;
      stepMonster(state,m,altar,actions,{},altarTarget(worldX,worldY),false);
      // Runtime settles player requests after pose update and before incoming arbitration.
      if (age===release+offset) {
        if (!offset) assert.equal(m.impact.action,name);
        settle(state,{id:'1311001',serial:1,targets:[{key:m.key,hit:true,damage:[m.hp]}]},altar);
        assert.ok(!m.zone && !m.impact);
      }
      if (m.impact) { submitted.push(age); m.impact=null; }
    }
    assert.deepEqual(submitted,offset>0?[release]:[]);
  }
});

test('zone selection is transactional, projects six markers, and submits one rectangle across a seam', {skip: !areaEnabled}, () => {
  const altar = ordinaryAltar();
  const slot = altar.boss.slots[3];
  for (const [id, template] of Object.entries(altar.boss.templates)) {
    template.info.bodyAttack = 0;
    if (id !== slot.templateId) template.attacks = {};
  }
  // Exactly six available columns guarantee both neighbors of -10 in every random draw.
  const attack = altar.boss.templates[slot.templateId].attacks.attack1;
  attack.ground = attack.ground.slice(3, 9);
  delete altar.boss.templates[slot.templateId].attacks.attack2;
  const host = armHost(altar, -10);
  const send = ticks => host.publish({ticks, viewport}, () => {});
  const warnings = s => s.root.children.filter(n => n.key.includes(':warning:') && n.attrs.visible === 'true');
  try {
    for (let i = 0; i < 15; i++) send(8);
    const before = host.state;
    assert.throws(() => host.publish({ticks: 1, viewport}, () => { throw Error('reject areas'); }), /reject areas/);
    assert.equal(host.state, before);
    assert.equal(before.boss.areaSeed, undefined);
    const start = send(1);
    assert.equal(before.boss.areaSeed, undefined);
    assert.ok(Number.isInteger(start.boss.areaSeed));
    const areas = start.boss.mobs[3].zone.areas;
    for (let i = 0; i < 12; i++) send(8);
    const markers = warnings(host.state);
    assert.deepEqual(markers.map(n => [+n.attrs['world-x'], +n.attrs['world-y']]), areas.map(a => [a.worldX, a.worldY]));
    assert.ok(markers.every(n => Number(n.attrs['frame-index']) > 0));
    assert.ok(validateFieldTree(host.state.root).ok);
    for (let i = 0; i < 8; i++) send(8);
    assert.equal(host.state.boss.hits, 0);
    assert.equal(warnings(host.state).length, 0);
    const released = send(4);
    assert.equal(released.boss.hits, 1);
    assert.equal(released.incoming.numbers[0].outcome.action, 'attack1');
    assert.equal(released.incoming.numbers[0].outcome.sourceInstanceId, slot.key);
    assert.equal(send(8).boss.hits, 1);
  } finally { host.close(); }
});

test('arm wind-up rolls back, releases once, rechecks the target and survives nonlethal hits and cancels on death', () => {
  const altar = bindScene(ordinaryAltar(), 42);
  for (const [id,t] of Object.entries(altar.boss.templates)) t.attacks = id === '8800003' ? {attack1:t.attacks.attack1} : {};
  altar.boss.templates['8800003'].info.pushed = 3000;
  const host = armHost(altar);
  const cues = [];
  const send = (ticks, reject = false) => host.publish({ticks, viewport}, () => {
    if (reject) throw Error('rejected');
  }, cue => cues.push(cue.data.clip));
  try {
    for (let i = 0; i < 15; i++) send(8);
    const before = host.state;
    assert.throws(() => send(1, true), /rejected/);
    assert.equal(host.state, before);
    assert.deepEqual(cues, ['Regen']);
    assert.equal(send(1).boss.mobs[0].action, 'attack1');
    assert.deepEqual(cues, ['Regen','Attack1']);
    for (let i = 0; i < 7; i++) send(8);
    const pending = send(1);
    assert.equal(pending.boss.mobs[0].elapsedMs, 1140);
    assert.equal(pending.boss.hits, 0);
    assert.throws(() => send(1, true), /rejected/);
    assert.equal(host.state, pending);
    assert.deepEqual(cues, ['Regen','Attack1']);
    const released = send(1);
    const result = released.incoming.numbers[0].outcome;
    assert.equal(result.sourceKind, 'ordinary');
    assert.equal(result.sourceInstanceId, altar.boss.slots[0].key);
    assert.equal(result.action, 'attack1');
    assert.ok(validateFieldTree(released.root).ok);
    if (result.kind === 'damage') {
      const key = altar.boss.slots[0].effects['attack1:hit'];
      assert.equal(released.root.children.find(n => n.key === key).attrs.visible, 'true');
    }
    assert.equal(send(8).boss.hits, 1);
    assert.equal(cues.filter(c => c === 'Attack1').length, 1);
    const nodes = new Map(altar.root.children.flatMap(n => n.children.map(c => [c.key, c])));
    const tick = (boss, worldX) => stepBoss(boss, altar, nodes, pending.movement,
      {frame: {mainRect: {left: -10, right: 10, top: -50, bottom: 0}, facing: 'left'},
        motion: {current: {worldX, worldY: -230}}});
    assert.ok(!tick(pending.boss, 1200).mobs[0].impact);
    const hit = (boss, amount) => settle(boss, {serial: 1, targets: [{key: boss.mobs[0].key, hit: true, damage: [amount]}]}, altar);
    const interrupted = structuredClone(pending.boss);
    hit(interrupted, 3000);
    assert.equal(interrupted.mobs[0].action, 'attack1');
    assert.ok(tick(interrupted, -399).mobs[0].impact);
    const killed = tick(pending.boss, -399);
    assert.ok(killed.mobs[0].impact);
    hit(killed, killed.mobs[0].hp);
    assert.equal(killed.mobs[0].action, 'die1');
    assert.equal(killed.mobs[0].impact, null);
  } finally { host.close(); }
});

test('arm 4 hit follows knockback while an ordinary unattached hit stays at the impact point', () => {
  for (const index of [0, 3]) {
    const altar = ordinaryAltar();
    const slot = altar.boss.slots[index];
    const action = index === 3 ? 'attack2' : 'attack1';
    for (const [id, template] of Object.entries(altar.boss.templates)) {
      template.info.bodyAttack = 0;
      if (id !== slot.templateId) template.attacks = {};
      else template.attacks = {[action]: template.attacks[action]};
    }
    const prior = createIncomingHitState({context: {playerId: altar.player.nodeKey,
      playerSessionToken: 'boss-battle-player', sceneEpoch: 0, contextRevision: 0},
      resultRandom: createContactRandomSequence({id: 'result', words: [55]}),
      jitterRandom: createContactRandomSequence({id: 'jitter', words: [1, 0]})});
    const host = createMapHost(altar, buildArrivalMovementState({x: -175, y: -211}, altar.footholdCollisionPlan,
      {mapEnvironment: altar.mapEnvironment, facing: 'right'}), prior);
    const send = ticks => host.publish({ticks, viewport}, () => {});
    const effect = state => state.root.children.find(n => n.key === slot.effects[action + ':hit']).attrs;
    try {
      let ticks = 121 + (index === 3 ? 35 : 58);
      while (ticks > 8) { send(8); ticks -= 8; }
      const first = send(ticks);
      assert.equal(first.incoming.numbers[0].outcome.action, action);
      assert.equal(effect(first).visible, 'true');
      const initialX = effect(first)['world-x'];
      const moved = send(8);
      assert.notEqual(moved.movement.worldX, first.movement.worldX);
      assert.equal(effect(moved)['world-x'] !== initialX, index === 3);
      assert.equal(effect(first)['world-x'], initialX);
      for (let i = 0; i < 4; i++) send(8);
      assert.equal(effect(host.state).visible, 'false');
    } finally { host.close(); }
  }
});

test('live arms deal contact damage until the lethal tick, and only living arms regenerate', () => {
  const altar = ordinaryAltar();
  // Isolate contact and passive recovery from the separate ordinary cast tests.
  for (const template of Object.values(altar.boss.templates)) template.attacks = {};
  const create = x => createMapHost(altar, buildArrivalMovementState({x, y: -211}, altar.footholdCollisionPlan,
    {mapEnvironment: altar.mapEnvironment, facing: 'right'}));
  const touched = create(-174);
  try {
    const state = touched.publish({viewport, ticks: 1}, () => {});
    assert.equal(state.boss.hits, 1);
    assert.equal(state.incoming.numbers[0].outcome.sourceInstanceId, altar.boss.slots[6].key);
  } finally { touched.close(); }

  // Arm contact only after spawn and landing, then release on the first eligible tick.
  altar.skillSet.definitions['1311006'].nodes[0].atMs = 20;
  altar.boss.templates['8800009'].info.maxHP = 1;
  const source = altar.boss.templates['8800009'].info;
  source.bodyAttack = 0;
  const host = create(-174);
  try {
    let elapsed = 0;
    do {
      host.publish({viewport,ticks:1},()=>{});
      elapsed++;
    } while (!host.state.movement.grounded && elapsed<50);
    source.bodyAttack = 1;
    const first = host.publish({viewport, ticks: 1, presses: ['north']}, () => {});
    assert.equal(first.boss.hits, 0);
    assert.equal(first.boss.mobs[6].hp, 0);
    assert.equal(first.boss.mobs[6].action, 'die1');
    assert.equal(first.boss.mobs[0].action, stats[0].hp - first.boss.mobs[0].hp >= threshold ? 'hit1' : 'stand');
    for (let i = 0; i < 248-elapsed; i++) host.publish({viewport,ticks:1},()=>{});
    const before = host.publish({viewport, ticks: 1}, () => {}).boss;
    assert.equal(before.mobs[0].hp, first.boss.mobs[0].hp);
    const after = host.publish({viewport, ticks: 1}, () => {}).boss;
    assert.equal(after.mobs[0].hp, before.mobs[0].hp + stats[0].heal);
    assert.equal(after.mobs[6].hp, 0);
    assert.ok(after.mobs[6].retired);
    assert.equal(after.mobs[0].action, 'stand');
    assert.equal(after.hits, 0);
  } finally { host.close(); }
});

test('core attack frames stay out of travel reads and require a scene-specific acknowledgement', async () => {
  const reads = new Set();
  const source = {...content, resource(db, ns, key, opts) {
    reads.add(key);
    return content.resource(db, ns, key, opts);
  }};
  const trip = await prepareTravel(source, field, field.portals[1], 'right', signal);
  const altar = ordinaryAltar(trip.field);
  trip.host.close();
  const plan = altar.boss;
  assert.equal(preloadRoot(field), undefined);
  assert.ok(preloadRoot(altar));
  for (const id of plan.event.cores) {
    const template = plan.templates[id];
    const home = altar.root.children.find(n => n.key === plan.slots.find(s => s.templateId === id).key).children[0];
    assert.deepEqual(Object.keys(home.data.actions), ['stand','hit1','die1']);
    assert.deepEqual(Object.keys(template.attacks), areaEnabled ? ['attack1','attack2','attack3'] : ['attack1','attack2']);
    assert.deepEqual(Object.keys(plan.onDemand[id]), ['skill1','skill2','skill3', ...Object.keys(template.attacks)]);
    for (const {body, effect} of Object.values(plan.onDemand[id])) {
      const bytes = collectRenderResources(body).reduce((n, f) => n + f.width * f.height * 4, 0);
      assert.ok(bytes > 0 && bytes < 16 * 1024 ** 2);
      assert.ok(body.frames.some(f => !reads.has(f.resource.key)));
      if (effect) assert.ok(effect.frames.some(f => !reads.has(f.resource.key)));
    }
  }
  for (const id of altarIds.slice(0, 8)) plan.templates[id].info.maxHP = 1;
  const host = armHost(altar, 0);
  const cues = [];
  const send = (ticks, readyAction, presses = [], reject = false) => host.publish({ticks, viewport, presses, readyAction},
    () => { if (reject) throw Error('reject action'); }, e => cues.push(e.data.clip));
  const advance = (ticks, token) => {
    while (ticks > 0) { send(Math.min(8, ticks), token); ticks -= 8; }
    return host.state;
  };
  try {
    advance(25);
    send(1, null, ['north']);
    const arms = advance(53).boss;
    const core = send(1).boss;
    const patch = preloadPatch(altar, arms, core);
    const {token, resources} = patch.data.set.request;
    assert.equal(resources.length, collectRenderResources(plan.onDemand['8800000'].attack1).length);
    const message = {channel: PRELOAD_CHANNEL, name: 'action.prepared', source: {targetKey: patch.key, domainId: 'battle'},
      data: {token, ready: true}};
    assert.ok(matchesPreload(message, altar, core, 'battle'));
    assert.ok(!matchesPreload(message, altar, core, 'other'));
    assert.ok(!matchesPreload(message, {...altar, sceneEpoch: altar.sceneEpoch + 1}, core, 'battle'));
    assert.ok(!matchesPreload(message, altar, arms, 'battle'));
    const blocked = advance(130, token + ':stale');
    assert.equal(blocked.boss.mobs[8].castSerial, 0);
    assert.throws(() => send(1, token, [], true), /reject action/);
    assert.equal(host.state, blocked);
    assert.ok(!cues.includes('Attack1'));
    const start = send(1, token);
    assert.equal(start.boss.mobs[8].action, 'attack1');
    assert.equal(preloadPatch(altar, core, start.boss), null);
    const body = s => s.root.children.find(n => n.key === plan.slots[8].key).children[0];
    const effect = s => s.root.children.find(n => n.key === plan.slots[8].effects['attack1:effect']);
    assert.deepEqual(Object.keys(body(start).data.actions), ['attack1']);
    assert.ok(validateFieldTree(start.root).ok);
    assert.equal(effect(advance(39, token)).attrs.visible, 'false');
    assert.equal(effect(advance(1, token)).attrs.visible, 'true');
    assert.ok(validateFieldTree(host.state.root).ok);
    const end = advance(170, token);
    assert.equal(end.boss.mobs[8].action, 'stand');
    assert.ok(validateFieldTree(end.root).ok);
    assert.equal(effect(end).data.clip.frames.length, 1);
    assert.equal(effect(end).attrs.visible, 'false');
    assert.equal(body(end).data.actions.stand.frames.length, 8);
    const next = requestedAction(plan, send(1).boss);
    assert.ok(plan.templates['8800000'].attacks[next.name]);
    assert.ok(!matchesPreload(message, altar, end.boss, 'battle'));
    assert.equal(send(1, token).boss.mobs[8].action, 'stand');
    const cast = send(1, next.token);
    assert.equal(cast.boss.mobs[8].action, next.name);
    assert.equal(cast.boss.mobs[8].elapsedMs, 0);
    assert.ok(validateFieldTree(cast.root).ok);
    assert.deepEqual(cues.filter(name => name.startsWith('Attack')), ['Attack1','Attack'+next.name.at(-1)]);
    assert.equal(send(1, next.token).boss.mobs[8].castSerial, 2);
  } finally { host.close(); }
});

test('all six rectangular core casts release once at the authored crossing, survive nonlethal reactions and respect MP', () => {
  const altar = ordinaryAltar();
  const plan = altar.boss;
  const nodes = new Map(altar.root.children.flatMap(n => n.children.map(c => [c.key, c])));
  const host = armHost(altar);
  try {
    const initial = host.publish({ticks: 1, viewport}, () => {}).boss;
    const player = {frame: {mainRect: {left: -10, right: 10, top: -50, bottom: 0}, facing: 'right'},
      motion: {current: {worldX: -395, worldY: -210}}};
    for (const [stage, id] of plan.event.cores.entries()) {
      for (const index of [0, 1]) {
        let state = structuredClone(initial);
        const slot = stage + 8;
        const template = plan.templates[id];
        state.phase = 'core';
        state.stage = stage + 1;
        for (const m of state.mobs) m.hidden = true;
        Object.assign(state.mobs[slot], {hidden: false, locked: false, hp: template.info.maxHP, mp: template.info.maxMP,
          planned: "attack" + (index+1), readyAt: 0});
        const {name, token} = requestedAction(plan, state);
        const step = () => state = stepBoss(state, altar, nodes, host.state.movement, player, token);
        step();
        assert.equal(state.mobs[slot].action, name);
        assert.equal(state.mobs[slot].mp, template.info.maxMP - (index ? 10 : 100));
        const releases = [];
        const interrupted = structuredClone(state);
        interrupted.mobs[slot].hp = Math.max(interrupted.mobs[slot].hp, threshold + 1);
        settle(interrupted, {serial: 1, targets: [{key: state.mobs[slot].key, hit: true, damage: [threshold]}]}, altar);
        assert.equal(interrupted.mobs[slot].action, name);
        let cancelled = interrupted;
        for (let i = 0; i < 215; i++) {
          step();
          const mob = state.mobs[slot];
          if (mob.impact) {
            releases.push([mob.impact.action, mob.elapsedMs]);
            const lethal = structuredClone(state);
            settle(lethal, {serial: 2, targets: [{key: mob.key, hit: true, damage: [mob.hp]}]}, altar);
            assert.equal(lethal.phase, 'core-dying');
            assert.equal(lethal.mobs[slot].impact, null);
            assert.equal(preloadPatch(altar, state, lethal).data.set.request, null);
            mob.impact = null;
          }
          cancelled = stepBoss(cancelled, altar, nodes, host.state.movement, player, token);
          assert.equal(!!cancelled.mobs[slot].impact, releases.length > 0);
        }
        assert.deepEqual(releases, [[name, index ? 1100 : stage ? 1320 : 2120]]);
        assert.equal(state.mobs[slot].castSerial, 1);
      }
    }
  } finally { host.close(); }
});

test('one Roar removes eight arms atomically and unlocks the same core on the next tick', () => {
  const altar = ordinaryAltar();
  for (const id of altarIds.slice(0, 8)) altar.boss.templates[id].info.maxHP = 1;
  const host = createMapHost(altar, buildArrivalMovementState({x: 0, y: -231}, altar.footholdCollisionPlan,
    {mapEnvironment: altar.mapEnvironment, facing: 'right'}));
  const cues = [];
  function advance(count, presses = []) {
    while (count > 0) {
      const ticks = Math.min(count, 8);
      host.publish({ticks, presses, viewport}, () => {}, e => cues.push(e));
      count -= ticks;
      presses = [];
    }
    return host.state;
  }
  try {
    advance(25);
    const before = advance(53, ['north']);
    assert.equal(before.boss.phase, 'arms');
    const frozen = structuredClone(before.boss);
    assert.throws(() => host.publish({ticks: 1, viewport}, () => { throw Error('reject'); },
      e => cues.push(e)), /reject/);
    assert.deepEqual(host.state.boss, frozen);
    assert.ok(!cues.some(e => e.data.clip === 'Die'));
    const {boss, requests} = advance(1);
    assert.equal(requests[0].targets.length, 8);
    assert.equal(boss.phase, 'arms-cleared');
    assert.equal(boss.clearedAt, boss.time);
    assert.equal(boss.mobs.filter(m => m.action === 'die1').length, 8);
    assert.equal(boss.mobs[8].action, 'stand');
    assert.equal(receivers(boss, altar.boss).receivers.length, 0);
    assert.equal(cues.filter(e => e.data.clip === 'Die').length, 8);
    assert.equal(boss.numbers.filter(Boolean).length, 7);
    assert.equal(boss.numbers.filter(row => row.next).length, 1);
    const unlocked = advance(1).boss;
    assert.equal(unlocked.phase, 'core');
    assert.equal(unlocked.mobs[8].key, boss.mobs[8].key);
    assert.equal(unlocked.mobs[8].hp, stats[8].hp);
    assert.deepEqual(receivers(unlocked, altar.boss).receivers.map(m => m.key), [boss.mobs[8].key]);
    const fading = advance(114);
    const dying = fading.root.children.filter(n => n.children[0]?.attrs.action === 'die1');
    assert.equal(dying.length, 8);
    assert.ok(dying.every(n => Number(n.children[0].attrs.opacity) < 255 && Number(n.children[0].attrs.opacity) > 0));
    assert.equal(advance(5).boss.mobs.filter(m => m.retired).length, 8);
    const again = advance(54, ['north']);
    assert.deepEqual(again.requests[0].targets.map(t => t.key), [boss.mobs[8].key]);
    assert.equal(again.boss.clearedAt, boss.time);
    assert.ok(again.boss.mobs[8].hp < stats[8].hp);
    assert.ok(again.boss.hits > boss.hits);
    assert.equal(cues.filter(e => e.data.clip === 'Die').length, 8);
    assert.ok(validateFieldTree(again.root).ok);
  } finally { host.close(); }
});

test('the first core heals on its own five-second clock and the bar reflects the net damage', () => {
  const altar = ordinaryAltar();
  const plan = altar.boss;
  const nodes = new Map(altar.root.children.flatMap(n => n.children.map(c => [c.key, c])));
  const host = createMapHost(altar, buildArrivalMovementState(altar.portals[0], altar.footholdCollisionPlan,
    {mapEnvironment: altar.mapEnvironment, facing: 'right'}));
  try {
    const player = {frame: {mainRect: {left: -10, right: 10, top: -50, bottom: 0}, facing: 'right'},
      motion: {current: {worldX: -399, worldY: -213}}};
    let state = structuredClone(host.publish({ticks: 8, viewport}, () => {}).boss);
    const tick = () => { state = stepBoss(state, altar, nodes, host.state.movement, player); };
    settle(state, {serial: 1, targets: receivers(state, plan).receivers.map(m =>
      ({key: m.key, hit: true, damage: [m.hp]}))}, altar);
    tick();
    const [core] = receivers(state, plan).receivers;
    settle(state, {serial: 2, targets: [{key: core.key, hit: true, damage: [3882, 2804, 3312]}]}, altar);
    assert.equal(altarStatus(plan, state).hp, stats[8].hp - 9998);
    for (let i = 0; i < 249; i++) tick();
    assert.equal(altarStatus(plan, state).hp, stats[8].hp - 9998);
    tick();
    assert.equal(altarStatus(plan, state).hp, stats[8].hp - 9998 + stats[8].heal);
  } finally { host.close(); }
});

test('100% final core sustained damage against natural regeneration for one simulated minute', async t => {
  for (const loadout of ['dragon-knight', 'brawler']) {
    const trip = await prepareTravel(content, field, field.portals[1], 'right', signal, null, {loadout, zakumHpDivisor: 1});
    trip.host.close();
    // Isolate regeneration. Keep the real hit box, skill timing, damage rolls and repeat rules.
    const altar = ordinaryAltar(trip.field), plan = altar.boss;
    plan.event.attackIntervalMs = 120000;
    for (const template of Object.values(plan.templates)) template.info.bodyAttack = 0;
    const host = createMapHost(altar, buildArrivalMovementState({x: -220, y: -211}, altar.footholdCollisionPlan,
      {mapEnvironment: altar.mapEnvironment, facing: 'right'}));
    t.after(() => host.close());
    if (loadout === 'brawler') host.publish({viewport,ticks:1,presses:['north']},()=>{});
    const {boss} = host.publish({viewport, ticks: 1, presses: loadout === 'brawler' ? ['north'] : []}, () => {});
    boss.seed = 55;
    const controller = encounterFor(plan.event);
    for (const mob of boss.mobs.slice(0, 10)) Object.assign(mob, {hp: 0, retired: true});
    boss.phase = 'core-dying';
    boss.stage = 2;
    controller.afterStep(plan, boss);
    const start = altarStatus(plan, boss);
    assert.equal(start.stage, 3);
    let damage = 0;
    const held = ['rightBumper'];
    for (let ticks = 0; ticks < 3000; ticks += 8) {
      const state = host.publish({viewport, ticks: 8, held, presses: ticks ? [] : held}, () => {});
      for (const request of state.requests) for (const target of request.targets) {
        damage += target.damage.reduce((sum, n) => sum + n, 0);
      }
    }
    const net = start.hp - altarStatus(plan, host.state.boss).hp;
    t.diagnostic(JSON.stringify({loadout, hp: start.hp, damage, recovered: damage - net, net}));
    assert.ok(net > 0);
    assert.equal(damage - net, plan.templates[plan.event.cores[2]].info.hpRecovery * 12);
  }
});

test('three health bars switch only after retirement and victory commits once, including retries', async () => {
  const altar = ordinaryAltar();
  const plan = altar.boss;
  for (const id of altarIds.slice(0, 8)) plan.templates[id].info.maxHP = 1;
  const hp = [6000, 8000, 10000];
  for (const [i, id] of plan.event.cores.entries()) plan.templates[id].info.maxHP = hp[i];
  plan.damage = {min: 4000, max: 4000};
  const host = createMapHost(altar, buildArrivalMovementState({x: -220, y: -211}, altar.footholdCollisionPlan,
    {mapEnvironment: altar.mapEnvironment, facing: 'right'}));
  const cues = [];
  function publish(ticks, presses = [], fail = false) {
    return host.publish({viewport, ticks, presses}, (_, root, candidate) => {
      assert.ok(validateFieldTree(root).ok);
      if (fail) throw Error('retry ' + candidate.phase);
    }, e => cues.push(e));
  }
  function advance(ticks, presses = []) {
    while (ticks > 0) {
      const batch = Math.min(ticks, 8);
      publish(batch, presses);
      ticks -= batch;
      presses = [];
    }
    return host.state.boss;
  }
  function rejected(phase) {
    const current = host.state, before = structuredClone(current.boss), count = cues.length;
    assert.throws(() => publish(1, [], true), new RegExp('retry ' + phase));
    assert.equal(host.state, current);
    assert.deepEqual(current.boss, before);
    assert.equal(cues.length, count);
  }
  try {
    advance(25);
    assert.equal(advance(54, ['north']).phase, 'arms-cleared');
    rejected('core');
    advance(46); // Roar unlocks at 2000 ms.
    for (let i = 0; i < 3; i++) {
      const current = host.state.boss;
      assert.deepEqual(altarStatus(plan, current), {phase: 'core', stage: i + 1, hp: hp[i], maxHP: hp[i]});
      const active = receivers(current, plan).receivers;
      assert.deepEqual(active.map(m => m.templateId), [plan.event.cores[i]]);
      assert.ok(current.mobs.filter(m => m.part === 'core' && !m.retired && !m.hidden).length === 1);
      advance(31, ['rightBumper']);
      rejected('core-dying');
      const {boss, requests} = publish(1);
      assert.equal(requests[0].targets.length, 1);
      assert.deepEqual(requests[0].targets[0].damage, [4000, 4000, 4000]);
      assert.equal(altarStatus(plan, boss).hp, 0);
      assert.equal(receivers(boss, plan).receivers.length, 0);
      const hits = boss.hits;
      const fading = advance(i === 2 ? 110 : 59);
      assert.equal(fading.phase, 'core-dying');
      assert.equal(fading.hits, hits);
      const body = host.state.root.children.find(n => n.key === active[0].key).children[0];
      if (i === 2) assert.ok(Number(body.attrs.opacity) < 255);
      else assert.equal(body.attrs.opacity, '255');
      rejected(i === 2 ? 'victory' : 'core');
      const next = advance(1);
      assert.equal(next.phase, i === 2 ? 'victory' : 'core');
      assert.ok(next.mobs.find(m => m.key === active[0].key).retired);
    }
    const victory = altarStatus(plan, host.state.boss);
    assert.equal(victory.phase, 'victory');
    assert.equal(victory.stage, 3);
    const clearTime = host.state.boss.victoryAt;
    const after = advance(54, ['north']);
    assert.deepEqual(host.state.requests[0].targets, []);
    assert.ok(after.mobs.every(m => m.retired || m.part === 'summon' && m.hidden && !m.hp));
    assert.equal(after.victoryAt, clearTime);
    assert.deepEqual(altarStatus(plan, after), victory);
    assert.equal(cues.filter(e => e.data.clip === 'Die').length, 11);
    const back = await prepareTravel(content, altar, altar.portals[0], 'left', signal, host.state.incoming);
    try {
      const again = await prepareTravel(content, back.field, back.field.portals[1], 'left', signal, back.host.state.incoming);
      try {
        for (let i=0;i<12;i++) again.host.publish({viewport,ticks:8},()=>{});
        again.host.publish({viewport,ticks:3},()=>{});
        const restarted = again.host.publish({viewport, ticks: 1}, () => {}).boss;
        assert.equal(restarted.phase, 'arms');
        assert.equal(restarted.victoryAt, undefined);
        assert.equal(receivers(restarted, again.field.boss).receivers.length, 0);
        for (const ticks of [8,8,8,8,8,8,6]) again.host.publish({viewport,ticks},()=>{});
        assert.equal(receivers(again.host.state.boss, again.field.boss).receivers.length, 8);
      } finally { again.host.close(); }
    } finally { back.host.close(); }
  } finally { host.close(); }
});

test('an absent resource, incorrect return door or cancelled read cannot complete travel', async () => {
  const p = field.portals[0];
  await assert.rejects(prepareTravel({...content, resource: async () => ({contentVersion: 'changed'})},
    field, p, 'right', signal), /Changed scene resource/);
  await assert.rejects(prepareTravel(content, field, {...p, targetName: 'under00'}, 'right', signal), /reciprocal/);
  await assert.rejects(prepareTravel(content, field, p, 'right', AbortSignal.abort()), {name: 'AbortError'});
  const retry = await prepareTravel(content, field, p, 'right', signal);
  retry.host.close();
});

test('Pianus rope climbs to the exit without consuming a held Up as a new press', () => {
  const cave = records.get('map230040420');
  const movement = createMovementStateForMap({worldX: 93, worldY: 168, layer: 4, platform: 0,
    segments: cave.footholdCollisionPlan.segments, mapEnvironment: cave.mapEnvironment});
  const host = createMapHost(cave, movement);
  try {
    assert.equal(entrance(cave, movement, up), null);
    for (let i = 0; i < 70; i++) {
      host.publish({viewport, ticks: 1, held: ['up']}, () => {});
      if (i === 1) assert.equal(host.state.movement.mode, 'climb');
      assert.equal(entrance(cave, host.state.movement, {...up, repeat: true}), null);
    }
    assert.equal(host.state.movement.worldY, 18);
    assert.equal(entrance(cave, host.state.movement, up).targetName, 'in04');
  } finally { host.close(); }
});

test('level 30 attacks commit a single request on the reference clock with no HP or MP gate', () => {
  const casts = [
    ['leftBumper', 'swingP1', 1311003, 477, 250, 6, 1],
    ['rightBumper', 'burster2', 1311001, 636, 170, 3, 3],
    ['north', 'alert3', 1311006, 1062, 240, 15, 1],
    ['east', 'rush', 1321003, 0, 130, 15, 1],
  ];
  for (const [button, action, id, atMs, percent, cap, lines] of casts) {
    const host = createMapHost(field);
    const cues = [];
    const emit = cue => cues.push(cue.data.clip);
    const send = (ticks, presses = []) => host.publish({viewport, ticks, presses}, () => {}, emit);
    const before = host.state;
    assert.throws(() => host.publish({viewport, ticks: 1, presses: [button]}, () => {
      throw Error('denied');
    }, emit), /denied/);
    assert.deepEqual(cues, []);
    assert.equal(host.state, before);
    assert.equal(send(0, [button]).action, 'stand2');
    const requests = [];
    let sourceTime = 0;
    for (let round = 1; round <= 4; round++) {
      const first = send(1, [button]);
      requests.push(...first.requests);
      assert.equal(first.action, action);
      assert.equal(first.skills.activeCast.skill.rank, 30);
      assert.equal(first.skills.serial, round);
      assert.ok(first.root.children.some(n => n.tag === 'ms-effect' && n.attrs.visible === 'true'));
      for (let step = 0; step < 11; step++) {
        const result = send(8, step === 0 ? ['north'] : []);
        requests.push(...result.requests);
        assert.ok(validateFieldTree(result.root).ok);
      }
      if (button === 'north') {
        assert.equal(host.state.skills.selfStunMs,220);
        assert.equal(send(8,['west','north']).skills.serial,round);
        assert.equal(send(3).skills.selfStunMs,0);
      }
      assert.deepEqual(cues, Array(round).fill(String(id)));
      assert.equal(requests.length, round);
      const hit = requests.at(-1);
      assert.deepEqual([hit.id, hit.serial, hit.atMs - sourceTime, hit.damagePercent, hit.maxTargets, hit.lines],
        [String(id), round, atMs, percent, cap, lines]);
      sourceTime = host.state.movement.simulationTimeMs;
      assert.equal(host.state.action, 'stand2');
      assert.equal(host.state.movement.worldX, field.player.worldX);
      assert.ok(host.state.root.children.every(n => n.tag !== 'ms-effect' || n.attrs.visible === 'false'));
    }
    host.close();
  }
});

test('attack range mirrors around the caster and airborne Rush is rejected', () => {
  const host = createMapHost(field);
  const step = args => host.publish({viewport, ticks: 1, ...args}, () => {});
  step({held: ['left']});
  for (let i = 0; i < 10; i++) step({});
  const {worldX, worldY} = host.state.movement;
  step({presses: ['rightBumper']});
  for (let i = 0; i < 3; i++) step({ticks: 8, held: ['right']});
  const attack = step({ticks: 7}).requests[0];
  assert.deepEqual(attack.rect, {left: worldX - 150, top: worldY - 70, right: worldX - 16, bottom: worldY});
  assert.equal(attack.facing, 'left');
  for (let i = 0; i < 4; i++) step({ticks: 8});
  step({jumpPressed: true, held: ['south']});
  assert.equal(step({presses: ['east']}).action, 'jump');
  host.close();
});

// Explicit test receivers. No ambient NPC, map reactor or real mob is enrolled.
function dummy(key, offset, extra = {}) {
  const worldX = field.player.worldX + offset;
  return {key, worldX, active: true, alive: true,
    body: {left: worldX - 8, right: worldX + 8, top: -30, bottom: 4}, ...extra};
}

test('Crusher selects three nearest unique receivers and requests three lines per receiver', () => {
  const host = createMapHost(field);
  const combat = {receivers: [dummy('far', 146), dummy('inactive', 22, {active: false}), dummy('a', 60),
    dummy('b', 100), dummy('a', 60), dummy('back', -50), dummy('immune', 40, {invincible: true}),
    dummy('moving', 200, {previousBody: dummy('prev', 130).body})],
    evaluate: (request, target, line) => request.damagePercent + line};
  const step = presses => host.publish({ticks: 8, viewport, presses, combat}, () => {});
  step(['rightBumper']); step(); step();
  const {targets} = step().requests[0];
  assert.deepEqual(targets.map(t => t.key), ['a', 'b', 'far']);
  for (const {damage} of targets) assert.deepEqual(damage, [170, 171, 172]);
  assert.equal(step().requests.length, 0);
  host.close();
});

test('holding Rush respects the positive-hit guard until the first eligible tick', () => {
  const host = createMapHost(field);
  const combat = {receivers: [dummy('boss', 80, {boss: true})], evaluate: () => 1};
  const step = (ticks, presses = []) =>
    host.publish({viewport, ticks, presses, held: ['east'], combat}, () => {});
  try {
    assert.equal(step(1, ['east']).skills.rushReadyMs, 1770);
    for (let i = 0; i < 11; i++) assert.equal(step(8).skills.serial, 1);
    assert.equal(step(1).requests[0].atMs, 1780);
  } finally { host.close(); }
});

test('Rush travels once after positive damage, preserves the guard, and never pushes a boss', () => {
  for (const damage of [0, 1]) {
    const host = createMapHost(field);
    const combat = {receivers: [dummy('boss', 80, {boss: true}), dummy('ordinary', 120)], evaluate: () => damage};
    const step = (ticks, presses = []) => host.publish({viewport, ticks, presses, combat}, () => {});
    assert.throws(() => host.publish({viewport, ticks: 1, presses: ['east'], combat}, () => {throw Error('rollback');}));
    assert.equal(host.state.skills.rushReadyMs, 0);
    const start = step(1, ['east']);
    assert.equal(start.requests[0].targets[0].pushX, 0);
    assert.equal(start.requests[0].targets[1].pushX, damage ? 130 : 0);
    assert.equal(start.movement.worldX, 455);
    assert.equal(step(1).movement.worldX, damage ? 486 : 455);
    step(8);
    const end = step(4);
    // Three 31px steps, then 24, 19, 15, 12, 9, 7.
    assert.equal(end.movement.worldX, damage ? 634 : 455);
    assert.equal(end.skills.rush, null);
    assert.equal(end.skills.rushReadyMs, damage ? 1770 : 0);
    for (let i = 0; i < 3; i++) step(8);
    assert.equal(step(1, ['east']).skills.serial, damage ? 1 : 2);
    for (let i = 0; i < 7; i++) step(8);
    assert.equal(step(1, ['east']).skills.serial, damage ? 2 : 3);
    host.close();
  }
});

test('Rush uses original 30ms phases, stops at unsupported ground and cannot cross a wall', () => {
  const host = createMapHost(field);
  const state = host.state.movement;
  const base = {...field.footholdCollisionPlan.segments.find(row => row.id === 69), x1: 100, x2: 900};
  const rush = startRush({range: 250, facing: 'right'});
  const wall = {...base, id: 100, x1: 490, x2: 490, y1: -80};
  assert.equal(stepRush(state, rush, 270, [base, wall]).movement.worldX, 486);
  assert.equal(stepRush(state, rush, 270, [{...base, x2: 500}, {...base, id: 101, x1: 680}]).movement.worldX, 486);
  const reverse = startRush({range: 250, facing: 'left'});
  assert.equal(stepRush(state, reverse, 270, [base]).movement.worldX, 276);
  const slope = {...base, y1: -31.5, y2: 48.5};
  assert.ok(Math.abs(stepRush(state, rush, 30, [slope]).movement.worldY - 7.1) < 1e-6);
  host.close();
});

test('mob sounds use the reference distance scalar without stereo panning', () => {
  const origin = {worldX: 0, worldY: 0};
  const volume = worldX => combatVolume({worldX, worldY: 0}, origin);
  assert.deepEqual([volume(100), volume(499), volume(-499), volume(1200)], [1, 0.8, 0.8, 0.4]);
});

// Synthetic templates isolate the engine contract without adding another production encounter.
function emptyTestArena() {
  const arena = structuredClone(records.get('map280030000'));
  // Remove all altar-owned nodes before installing a different encounter, including hidden spells.
  const ids = new Set([...arena.boss.slots.flatMap(s => [s.key, ...Object.values(s.effects)]),
    ...Object.values(arena.boss.tracks), ...arena.boss.numbers, arena.boss.incomingKey]);
  arena.root.children = arena.root.children.filter(n => !ids.has(n.key));
  delete arena.boss;
  return arena;
}

function fixedMonster(templateId, maxHP, width, delay, attacks = {}) {
  const frame = (action, i = 0) => ({key: 'mob/' + templateId + '/' + action + '/' + i,
    sha256: 'a'.repeat(64), width, height: 40, origin: [0, 40], lt: [0, -40], rb: [width, 0], head: [0, -40], delay});
  const actions = {stand: [frame('stand'), frame('stand', 1)], die1: [frame('die1')]};
  for (const name of Object.keys(attacks)) actions[name] = [frame(name)];
  return {idle: 'stand', source: {templateId, actions, attacks, audio: {}, info: {maxHP, maxMP: 10, bodyAttack: 0}}};
}

test('a mixed formation keeps independent clips, damage, attacks and slot identities across retries', async () => {
  const arena = emptyTestArena();
  const damage = {min: 2500, max: 2500};
  const passive = fixedMonster('9900001', 1, 12, 80);
  const caster = fixedMonster('9900002', 9000, 27, 40, {
    attack3: {type: 0, conMP: 3, attackAfter: 120, range: {lt: [-500, -400], rb: [500, 400]}},
  });
  const slots = [passive, caster, passive].map(({source}, i) => ({
    templateId: source.templateId, x: -300 + 50 * i, y: -213, depthAnchor: {layer: 5, platform: 0},
  }));
  await addEncounter(arena, {kind: 'formation'}, [passive, caster], slots, damage);
  // Only the caster has an attack cue. Reuse a known sound as the fixture.
  arena.boss.templates['9900002'].sounds.Attack3 = arena.skillSet.sounds['1311006'];
  const bound = bindScene(arena, 42);
  const plan = bound.boss;
  assert.equal(plan.numbers.length, 7);
  assert.equal(Object.keys(plan.templates).length, 2);
  assert.equal(new Set(plan.slots.map(s => s.key)).size, 3);
  assert.ok(plan.slots.every(s => s.key.endsWith(':e42')));
  const movement = buildArrivalMovementState(bound.portals[0], bound.footholdCollisionPlan,
    {mapEnvironment: bound.mapEnvironment, facing: 'right'});
  const host = createMapHost(bound, movement);
  const cues = [];
  function advance(ticks, presses = []) {
    while (ticks) {
      const step = Math.min(8, ticks);
      host.publish({ticks: step, viewport, presses}, () => {}, cue => cues.push(cue));
      presses = [];
      ticks -= step;
    }
    return host.state.boss;
  }
  try {
    const start = advance(3);
    assert.equal(start.ship, undefined);
    assert.deepEqual(start.mobs.map(m => [m.action, m.frameIndex, m.hp, m.body.right]), [
      ['stand', 0, 1, -288], ['stand', 1, 9000, -223], ['stand', 0, 1, -188],
    ]);
    assert.ok(validateFieldTree(host.state.root).ok);
    let landing = 0;
    while (!host.state.movement.grounded && landing < 40) { advance(1); landing++; }
    advance(53, ['north']);
    const snapshot = structuredClone(host.state.boss);
    assert.throws(() => host.publish({ticks: 1, viewport}, () => { throw new Error('retry'); }), /retry/);
    assert.deepEqual(host.state.boss, snapshot);
    const struck = advance(1);
    assert.deepEqual(struck.mobs.map(m => m.hp), [0, 6500, 0]);
    assert.deepEqual(struck.mobs.map(m => m.worldX), [-300, -250, -200]);
    const columns = struck.numbers.filter(Boolean);
    assert.equal(columns.length, 3);
    assert.equal(columns[0].x, -300);
    for (const [i, row] of columns.entries()) {
      assert.ok(row.data.presentation.eventId.startsWith(struck.mobs[i].key + ':'));
      if (i === 0) continue;
      const prior = columns[i - 1];
      const right = prior.x + prior.data.bounds.left + prior.data.bounds.width;
      assert.ok(right + 4 <= row.x + row.data.bounds.left);
    }
    const cast = advance(64-landing);
    assert.deepEqual(cast.mobs.map(m => !!m.retired), [true, false, true]);
    assert.equal(cast.mobs[1].action, 'attack3');
    assert.equal(cast.mobs[1].mp, 7);
    assert.equal(advance(5).hits, 0);
    assert.equal(advance(1).hits, 1);
    assert.equal(advance(8).hits, 1);
    assert.deepEqual(host.state.boss.mobs.map(m => m.key), plan.slots.map(s => s.key));
    assert.deepEqual(cues.map(cue => cue.data.clip), ['1311006', 'Attack3']);
    const [player] = sceneAudio(bound).children.filter(n => n.attrs.group === 'mob');
    assert.equal(cues[1].targetKey, player.key);
    assert.equal(player.key, 'audio:' + plan.slots[1].key);
    assert.ok(validateFieldTree(host.state.root).ok);
  } finally { host.close(); }
});

test('nine fixed slots settle in one tick and reuse at most seven outgoing number nodes', async () => {
  const arena = emptyTestArena();
  const template = fixedMonster('9900003', 12000, 10, 80);
  const slots = Array.from({length: 9}, (_, i) => ({templateId: template.source.templateId,
    x: -355 + i * 12, y: -213, depthAnchor: {layer: 5, platform: 0}}));
  await addEncounter(arena, {kind: 'formation'}, [template], slots, {min: 2000, max: 2000});
  for (const [button, tick, count, lines] of [['north', 54, 9, 1], ['rightBumper', 32, 3, 3]]) {
    const entry = buildArrivalMovementState(arena.portals[0], arena.footholdCollisionPlan,
      {mapEnvironment: arena.mapEnvironment, facing: 'right'});
    const host = createMapHost(arena, entry);
    function advance(total, presses = []) {
      while (total > 0) {
        const ticks = Math.min(8, total);
        host.publish({ticks, presses, viewport}, () => {});
        total -= ticks;
        presses = [];
      }
      return host.state.boss;
    }
    try {
      // Targets must already exist at admission, and Roar needs ground contact.
      advance(1);
      for (let n=0; n<40 && !host.state.movement.grounded; n++) advance(1);
      const struck = advance(tick, [button]);
      assert.deepEqual(struck.mobs.map(m => m.hp), slots.map((_, i) => i < count ? 12000 - 2000 * lines : 12000));
      assert.equal(struck.numbers.length, lines === 1 ? 7 : 6);
      const displayed = new Set(struck.numbers.map(r => r.data.presentation.eventId));
      const delay = lines === 1 ? 500 : 380;
      if (lines === 3) {
        assert.deepEqual(struck.numbers.map(row=>row.at-struck.time),[0,120,240,70,190,310]);
        assert.deepEqual(struck.numbers.slice(0,3).map(row=>row.next.at-struck.time),[140,260,380]);
      }
      const before = advance(delay/20-1);
      assert.throws(() => host.publish({ticks: 1, viewport}, () => { throw Error('retry'); }), /retry/);
      assert.equal(host.state.boss, before);
      const after = advance(1);
      for (const row of after.numbers) displayed.add(row.data.presentation.eventId);
      assert.equal(displayed.size, 9);
      assert.deepEqual(after.mobs.map(m => m.hp), struck.mobs.map(m => m.hp));
      const checked = validateFieldTree(host.state.root);
      assert.ok(checked.ok, checked.detail);
      assert.ok(advance(50).numbers.every(row => row === null));
    } finally { host.close(); }
  }
});

test('MSC ailments expire and cleanse individually with no early repeats or movement overrides', () => {
  const both = applyAilment(applyAilment([], 'weakness', 0, 30000, 1000), 'stun', 500, 5000, 1000);
  assert.equal(stepAilments(both, 999, true).length, 2);
  assert.deepEqual(stepAilments(both, 1000, true).map(r => r.kind), ['stun']);
  assert.equal(stepAilments(both, 1500, true).length, 0);
  const intent = movementIntentFromHeldForState(['left','south','up']);
  assert.deepEqual(ailmentIntent(ailmentPolicy(both, 1000), intent), movementIntentFromHeldForState([]));
  assert.deepEqual(ailmentIntent(ailmentPolicy(both, 5500), intent), {...intent,jump:false});
  assert.equal(stepAilments(both,30000).length,0);
  const cursed = ailmentPolicy(applyAilment([], 'curse', 0, 60000, 2000), 1000);
  assert.equal(cursed.canCleanse,false);
  assert.ok(cursed.canJump && cursed.canCast && !cursed.dark);
  assert.equal(ailmentIntent(cursed,intent),intent);
  const dark = ailmentPolicy(applyAilment([], 'darkness', 0, 30000, 0), 0);
  assert.equal(Array.from({length:100},(_,n)=>missesInDarkness(dark,()=>n,75)).filter(Boolean).length,75);
});

test('altar curse follows the feet through all seven frames while seal tracks the visible body top', () => {
  const altar = ordinaryAltar(), host = armHost(altar);
  const send = ticks => host.publish({ticks, viewport, held: ['right']}, () => {});
  try {
    const boss = send(1).boss;
    for (const [kind, binding] of [['curse','124/3'], ['seal','120/3']]) {
      boss.ailments.push({...applyAilment([], kind, boss.time, 5000, 1000)[0], binding});
    }
    const visual = playerBodies(altar)().visual;
    const track = binding => altar.boss.spells[binding].tracks.affected;
    for (let frame = 0; frame < 7; frame++) {
      const {root, movement} = send(frame ? 5 : 1);
      const attrs = key => root.children.find(n => n.key === key).attrs;
      const effect = binding => attrs(altar.boss.tracks[track(binding).tag]);
      const curse = effect('124/3'), seal = effect('120/3');
      assert.equal(curse.visible, 'true');
      const portal = root.children.find(n => n.tag === 'ms-portal-visual');
      assert.ok(Number(curse['stack-rank']) > Number(attrs(altar.player.nodeKey)['stack-rank']));
      assert.ok(Number(curse['stack-rank']) < Number(portal.attrs['stack-rank']));
      assert.equal(Number(curse['frame-index']), frame);
      assert.equal(Number(curse['world-x']), Math.round(movement.worldX));
      assert.equal(Number(curse['world-y']), Math.round(movement.worldY));
      const body = root.children.find(n => n.key === altar.player.nodeKey).children[0].attrs;
      const top = visual.expressions[body.expression ?? 'default'][body.action][body['frame-index']][0].top;
      assert.equal(Number(seal['world-y']), Math.round(movement.worldY + top));
    }
    assert.equal(track('120/3').pos, 1);
    assert.ok(!Object.hasOwn(track('124/3'), 'pos'));
  } finally { host.close(); }
});

test('five WZ ailments render together, block skills, and require a fresh west edge after 50 ticks', () => {
  const altar = ordinaryAltar();
  const host = armHost(altar);
  const send = (ticks, presses=[], held=[]) => host.publish({ticks,presses,held,viewport},()=>{});
  try {
    const boss = send(1).boss;
    for (const [i, kind] of ['seal','darkness','weakness','stun','curse'].entries()) {
      boss.ailments.push({...applyAilment([],kind,boss.time,5000,1000)[0],binding:(120+i)+'/3'});
    }
    const blocked = send(1,['west','north'],['west']);
    assert.equal(blocked.skills.serial,0);
    assert.equal(blocked.root.children.filter(n=>n.key.endsWith(':affected') && n.attrs.visible==='true').length,5);
    assert.ok(validateFieldTree(blocked.root).ok);
    for(let i=0;i<6;i++) send(8,[],['west']);
    assert.ok(!altarStatus(altar.boss,host.state.boss).cleanse);
    const unlocked = send(1,[],['west']);
    assert.ok(altarStatus(altar.boss,unlocked.boss).cleanse);
    assert.throws(()=>host.publish({ticks:1,presses:['west'],viewport},()=>{throw Error('retry')}),/retry/);
    assert.equal(host.state,unlocked);
    const clear = send(1,['west']);
    assert.equal(clear.boss.ailments.length,0);
    assert.ok(!bossHudPatch(altar,unlocked.boss,clear.boss).data.set.status.cleanse);
    assert.equal(send(1,['north']).skills.serial,1);
  } finally {host.close();}
});

test('a held skill waits through seal and stun without treating a held west button as a new cleanse', () => {
  const altar = ordinaryAltar(), host = armHost(altar);
  const held = ['west', 'rightBumper'];
  const send = (ticks, presses = []) => host.publish({ticks, presses, held, viewport}, () => {});
  try {
    const s = send(1).boss;
    s.ailments = [['seal', '120/3', 120], ['stun', '123/3', 200]].map(([kind, binding, duration]) =>
      ({...applyAilment([], kind, s.time, duration, 40)[0], binding}));
    send(1, held);
    const blocked = send(8);
    assert.equal(blocked.skills.serial, 0);
    assert.deepEqual(blocked.boss.ailments.map(a => a.kind), ['stun']);
    assert.equal(send(1).skills.serial, 1);
  } finally { host.close(); }
});

test('darkness rolls per line, displays outgoing MISS, and immunity blocks physical damage without hit reactions', () => {
  const altar = ordinaryAltar(), host = armHost(altar);
  try {
    const s = host.publish({ticks:1,viewport},()=>{}).boss;
    s.ailments = applyAilment([], 'darkness', s.time, 30000,1000);
    s.seed = 100;
    const combat = receivers(s,altar.boss), m = s.mobs[0];
    const physical = {id:'1311001'};
    const results = Array.from({length:10000},()=>combat.evaluate(physical,m));
    const misses = results.filter(n=>n===0).length;
    assert.ok(misses>7350 && misses<7650);
    const hp = m.hp;
    settle(s,{serial:1,targets:[{key:m.key,damage:[0,0,0],hit:false}]},altar);
    assert.equal(m.hp,hp);
    assert.equal(m.action,'stand');
    assert.ok(s.numbers[0].data.glyphs[0].resource.key.endsWith('Miss'));
    s.ailments = [];
    m.immunity = {id:140,until:1000};
    assert.equal(receivers(s,altar.boss).evaluate(physical,m),0);
    m.immunity = {id:141,until:1000};
    assert.ok(receivers(s,altar.boss).evaluate(physical,m)>0);
    assert.equal(receivers(s,altar.boss).evaluate({id:'2211003'},m),0);
  } finally {host.close();}
});

test('mob spells use level, HP, MP, cooldown, authored pose, healing, and five summons split into ten', () => {
  const altar = combatAltar();
  const host = armHost(altar);
  const tick = (ticks=1,readyAction) => host.publish({ticks,readyAction,viewport},()=>{});
  try {
    const s=tick().boss, plan=altar.boss, m=s.mobs[8], arm=s.mobs[4], healer=s.mobs[5];
    const player={worldX:-200,worldY:-200};
    assert.deepEqual(availableSpells(s,plan,arm,player).map(c=>c.key),['120/3','121/3','124/3','122/3']);
    s.seed=1;
    queueSpell(s,plan,arm,{key:'121/3',after:0});
    finishSpells(s,altar,player);
    assert.equal(s.ailments[0].kind,'darkness');
    assert.ok(!availableSpells(s,plan,arm,player).some(c=>c.key==='121/3'));
    arm.hp-=1000;
    const h=arm.hp;
    queueSpell(s,plan,healer,{key:'114/1',after:0});
    finishSpells(s,altar,player);
    assert.ok(arm.hp>=h+100 && arm.hp<=h+110);
    s.phase='core';s.stage=1;
    for (const v of s.mobs.slice(0,8)) {v.hp=0;v.retired=true;}
    Object.assign(m,{locked:false,hp:1000,mp:100,readyAt:0,planned:'skill1',plannedKey:'140/1'});
    const token=requestedAction(plan,s).token;
    const pose=tick(1,token);
    assert.equal(pose.boss.mobs[8].action,'skill1');
    assert.ok(validateFieldTree(pose.root).ok);
    assert.equal(pose.root.children.find(n=>n.key===plan.slots[8].effects['skill1:pose']).attrs.visible,'true');
    assert.ok(!tick(8).boss.mobs[8].immunity);
    const next=tick().boss;
    assert.equal(next.mobs[8].immunity.id,140);
    assert.equal(next.mobs[8].mp,95);
    assert.ok(!availableSpells(next,plan,next.mobs[8],player).some(c=>c.key==='141/1'));
    const core=next.mobs[8];
    queueSpell(next,plan,core,{key:'200/35',after:0});
    finishSpells(next,altar,player);
    const kings=next.mobs.filter(t=>t.hp && t.templateId==='6400004');
    assert.equal(kings.length,5);
    settle(next,{serial:4,targets:kings.map(t=>({hit:true,key:t.key,damage:[t.hp]}))},altar);
    for(let i=0;i<20;i++) tick(8);
    assert.equal(host.state.boss.mobs.filter(t=>t.hp && t.templateId==='6300004').length,10);
    const state = host.state.boss;
    const second = {...state.mobs[9], hp: 1000, mp: 100};
    assert.ok(!availableSpells(state, plan, second, player).some(c => c.key === '200/35'));
    assert.ok(validateFieldTree(host.state.root).ok);
  } finally {host.close();}
});

test('a real core hit applies its own seal level and mixed summon waves survive extended simulation', () => {
  const altar = combatAltar();
  const plan = altar.boss;
  // Seal requires damage. The boss seed alone does not prevent a random MISS.
  const prior = createIncomingHitState({context: {playerId: altar.player.nodeKey,
    playerSessionToken: 'boss-battle-player', sceneEpoch: 0, contextRevision: 0},
    resultRandom: createContactRandom({id: 'result', seed: 123}),
    jitterRandom: createContactRandom({id: 'jitter', seed: 123})});
  const host = armHost(altar, -399, prior);
  const tick = (ticks = 1, presses = []) => host.publish({ticks, presses, viewport,
    readyAction: requestedAction(plan, host.state.boss)?.token}, () => {});
  try {
    const s = tick().boss;
    s.seed = 123;
    s.stage = 1;
    s.phase = 'core';
    for (const arm of s.mobs.slice(0, 8)) Object.assign(arm, {hp: 0, retired: true});
    const core = s.mobs[8];
    Object.assign(core, {locked: false, hp: 1000, mp: 30000, readyAt: 0, planned: 'attack2'});
    assert.equal(tick().boss.mobs[8].action, 'attack2');
    for (let i = 0; i < 7; i++) tick(8);
    const hit = host.state.boss;
    assert.equal(hit.ailments[0]?.binding, '120/4');
    assert.equal(tick(1, ['north']).skills.serial, 0);
    const live = host.state.boss;
    for (const level of [4,5,6,7,35]) {
      queueSpell(live, plan, live.mobs[8], {key: '200/' + level, after: 0});
      finishSpells(live, altar, host.state.movement);
    }
    assert.equal(live.mobs.filter(m => m.hp && m.part === 'summon').length, 25);
    for (let i = 0; i < 420; i++) {
      const next = tick(8, i % 10 ? [] : ['west']);
      if (i % 40 === 0) assert.ok(validateFieldTree(next.root).ok);
    }
    assert.ok(host.state.boss.mobs[8].castSerial > 10);
    assert.ok(host.state.boss.mobs.some(m => m.part === 'summon' && m.castSerial > 0));
  } finally { host.close(); }
});

test('arm buffs share the locked forehead after travel, survive caster death and clear on expiry', () => {
  const altar = ordinaryAltar(bindScene(records.get('map280030000'), 9));
  const host = armHost(altar), plan = altar.boss;
  const tick = () => host.publish({ticks: 1, viewport}, () => {});
  const tracks = () => host.state.root.children.filter(n => /^altar:spell:11[0-3]\/3:mob:/.test(n.key));
  const icons = () => tracks().filter(n => n.attrs.visible === 'true');
  try {
    const s = tick().boss, caster = s.mobs[5];
    for (const id of [110, 111, 112, 113, 110]) {
      queueSpell(s, plan, caster, {key: id + '/3', after: 0});
      finishSpells(s, altar, caster);
    }
    const live = tick();
    assert.equal(tracks().length, 4);
    assert.equal(icons().length, 4);
    assert.ok(validateFieldTree(live.root).ok);
    const core = live.boss.mobs[8];
    assert.ok(core.locked && !core.buffs);
    assert.ok(live.boss.mobs.slice(0, 8).every(m => Object.keys(m.buffs).length === 4));
    const [x, y] = plan.templates[core.templateId].geometry[core.action][core.frameIndex].head;
    assert.deepEqual(icons().map(n => Number(n.attrs['world-x'])).sort((a,b) => a-b),
      [-36, -12, 12, 36].map(dx => core.worldX + x + 6 + dx));
    assert.ok(icons().every(n => Number(n.attrs['world-y']) === core.worldY + y + 10));
    settle(live.boss, {serial: 1, targets: [{key: caster.key, damage: [caster.hp], hit: true}]}, altar);
    const after = tick();
    assert.equal(icons().length, 4);
    after.boss.time = s.time + 30000;
    tick();
    assert.equal(icons().length, 0);
  } finally { host.close(); }
});

test('a single arm buff centers on the forehead and disappears as the first core unlocks', () => {
  const altar = ordinaryAltar(), plan = altar.boss, host = armHost(altar);
  const tick = () => host.publish({ticks: 1, viewport}, () => {});
  const icon = () => host.state.root.children.find(n => n.key === plan.tracks['113/3:mob:arms']);
  try {
    const s = tick().boss;
    queueSpell(s, plan, s.mobs[5], {key: '113/3', after: 0});
    finishSpells(s, altar, s.mobs[5]);
    const live = tick().boss, core = live.mobs[8];
    assert.equal(icon().attrs.visible, 'true');
    assert.equal(Number(icon().attrs['world-x']), core.worldX - 6);
    assert.equal(Number(icon().attrs['world-y']), core.worldY - 285);
    settle(live, {serial: 1, targets: live.mobs.slice(0, 8).map(m => ({key: m.key, damage: [m.hp], hit: true}))}, altar);
    assert.equal(tick().boss.phase, 'core');
    assert.equal(icon().attrs.visible, 'false');
  } finally { host.close(); }
});

test('ground summons turn toward the player and keep separate mirrored head anchors for one shared buff', () => {
  const altar = ordinaryAltar();
  const host = armHost(altar, -80), plan = altar.boss;
  const tick = () => host.publish({ticks: 1, viewport}, () => {});
  try {
    const {boss: s, movement} = tick();
    spawnBatch(s, altar, ['6130104', '6130104'], s.mobs[8]);
    const mobs = s.mobs.filter(m => m.part === 'summon' && m.hp);
    for (const [i, m] of mobs.entries()) m.worldX = movement.worldX + (i ? 100 : -100);
    queueSpell(s, plan, mobs[0], {key: '110/1', after: 0});
    finishSpells(s, altar, movement);
    for (let step = 0; step < 3; step++) {
      const {root, boss} = tick();
      for (const [i, original] of mobs.entries()) {
        const slot = plan.slots.findIndex(slot => slot.key === original.key);
        const m = boss.mobs[slot];
        const body = root.children.find(n => n.key === m.key).children[0];
        assert.equal(body.data.mirroring, 'directional');
        assert.equal(body.attrs.action, 'move');
        assert.equal(body.attrs.facing, i ? 'left' : 'right');
        const [x,y] = plan.templates[m.templateId].geometry.move[m.frameIndex].head;
        const icon = root.children.find(n => n.key === plan.tracks['110/1:mob:' + slot]);
        assert.equal(icon.attrs.visible, 'true');
        assert.equal(Number(icon.attrs['world-x']), Math.round(m.worldX + (i ? x : -x)));
        assert.equal(Number(icon.attrs['world-y']), m.worldY + y);
      }
    }
  } finally { host.close(); }
});

test('all altar spell levels have verified actions, timed buffs and mist expire, and refresh keeps cleanse eligibility', () => {
  const altar = combatAltar();
  const plan = altar.boss;
  plan.event.cleanseDelayMs = 440;
  const bindings = new Set();
  for (const t of Object.values(plan.templates)) {
    for (const {skill, level, action} of t.info.skills) {
      bindings.add(skill + '/' + level);
      assert.ok(t.poseTiming['skill' + action].frames.length);
    }
    for (const attack of Object.values(t.attacks)) {
      if (attack.disease) bindings.add(attack.disease + '/' + attack.level);
    }
  }
  for (const key of bindings) assert.ok(plan.spells[key], key);
  assert.equal(Object.keys(plan.spells).length, 29);
  const host = armHost(altar);
  try {
    const s = host.publish({ticks: 1, viewport}, () => {}).boss;
    const cast = (m, key) => {
      s.seed = 1;
      queueSpell(s, plan, m, {key, after: 0});
      finishSpells(s, altar, m);
    };
    const start = s.time;
    const arm = s.mobs[2];
    cast(arm, '131/1');
    assert.equal(s.mist.until, start + 10000);
    assert.ok(s.visuals.some(v => v.tag === '131/1:affected'));
    for (const id of [110,111,112,113]) cast(s.mobs[5], id + '/3');
    assert.deepEqual(Object.values(arm.buffs).map(v => v.value), [115,115,85,85]);
    assert.ok(!s.mobs[8].buffs);
    cast(s.mobs[4], '121/3');
    assert.equal(s.ailments[0].removable, start + 440);
    s.time += 10000;
    cast(s.mobs[4], '121/3');
    assert.equal(s.mist, undefined);
    assert.ok(!s.visuals.some(v => v.tag.startsWith('131/')));
    assert.equal(s.ailments.length, 1);
    assert.equal(s.ailments[0].until, start + 40000);
    assert.equal(stepAilments(s.ailments, s.time, true).length, 0);
    s.time += 20000;
    finishSpells(s, altar, arm);
    assert.equal(arm.buffs, undefined);
    assert.equal(s.visuals.length, 0);
  } finally { host.close(); }
});

test('victory clears active summons and ailments, with a playable route over the centre step from the right', () => {
  const altar = combatAltar();
  const host = armHost(altar, 130);
  const tick = (held = [], jumpPressed = false) => host.publish({ticks: 1, viewport, held, jumpPressed}, () => {});
  try {
    const s = tick().boss;
    s.phase = 'core';
    s.stage = 3;
    s.seed = 100;
    for (const m of s.mobs.slice(0, 10)) Object.assign(m, {hp: 0, retired: true});
    const last = s.mobs[10];
    Object.assign(last, {locked: false, hidden: false, hp: 1, mp: 100});
    queueSpell(s, altar.boss, last, {key: '200/38', after: 0});
    finishSpells(s, altar, last);
    assert.equal(s.mobs.filter(m => m.part === 'summon' && m.hp).length, 5);
    s.ailments = [{...applyAilment([], 'weakness', s.time, 30000, 1000)[0], binding: '122/3'}];
    settle(s, {serial: 1, targets: [{key: last.key, hit: true, damage: [1]}]}, altar);
    for (let i = 0; i < 111; i++) tick();
    const won = host.state.boss;
    assert.equal(won.phase, 'victory');
    assert.ok(won.mobs.every(m => !m.hp));
    assert.deepEqual(won.ailments, []);
    assert.deepEqual(won.visuals, []);
    assert.ok(host.state.movement.worldX > 0);
    for (let i = 0; i < 150 && host.state.movement.worldX > 120; i++) tick(['left']);
    for (let attempt = 0; attempt < 12 && host.state.movement.worldX > 3; attempt++) {
      tick(['left', 'south'], true);
      for (let i = 0; i < 32 && host.state.movement.worldX > 3; i++) tick(['left']);
    }
    for (let i = 0; i < 45; i++) tick();
    assert.ok(host.state.movement.worldX < 3, 'jump over the raised centre');
    for (let i = 0; i < 280 && host.state.movement.worldX > -386; i++) tick(['left']);
    for (let i = 0; i < 25; i++) tick();
    assert.equal(entrance(altar, host.state.movement, {action: 'down', button: 'up'})?.targetName, 'in02');
  } finally { host.close(); }
});

test('admission orders tied part boxes vertically, then refuses replacements on release',()=>{
  const skill = field.skillSet.definitions['1311001'];
  const actor = {worldX:0,worldY:50,simulationTimeMs:0,grounded:false,facing:'left'};
  const part = (key,y) => ({key,active:true,alive:true,spawnedAt:1,
    hitBoxes:[{left:-30,right:-20,top:y-5,bottom:y+5}]});
  const roster = [part('higher',10),part('lower',45),part('middle',30),part('last',0)];
  const state = admitSkill(initialSkills(),skill,actor,0,roster);
  assert.deepEqual(state.activeCast.locked.map(t=>t.key),['lower','middle','higher']);
  roster[0].alive=false;
  roster[1].spawnedAt=2;
  roster[2].hitBoxes[0].right=-800;
  roster[2].hitBoxes[0].left=-850;
  const requests=[];
  stepSkills(state,{...actor,worldY:0},1,640,requests,{receivers:roster,evaluate:()=>1});
  assert.equal(requests[0].originY,50);
  assert.deepEqual(requests[0].targets.map(t=>t.key),['middle']);
  for (const id of ['1311006','1321003']) {
    const current=initialSkills();
    assert.equal(admitSkill(current,field.skillSet.definitions[id],actor,0,roster),current);
  }
  const empty = admitSkill(initialSkills(),skill,actor,0,[]);
  stepSkills(empty,actor,1,640,requests,{receivers:roster,evaluate:()=>1});
  assert.equal(requests[1].targets.length,0);
});

test('Rush moves living summons only and stops on unsupported ground',()=>{
  const area={footholdCollisionPlan:{segments:[{id:1,layer:1,platform:0,x1:0,x2:130,y1:0,y2:0}]}};
  const mob={worldX:50,worldY:0,layer:1,push:{remaining:120,age:0}};
  for(let n=0;n<14 && mob.push;n++) advanceSummonPush(mob,area,'stand');
  assert.ok(mob.worldX>50 && mob.worldX<=130);
  assert.equal(mob.push,null);
  const body={left:5,right:15,top:0,bottom:10};
  const target={worldX:10,active:true,alive:true,body};
  const result=resolveTargets({id:'1321003',originX:0,facing:'right',rect:body,range:120,maxTargets:3,lines:1},
    [{...target,key:'a',boss:true},{...target,key:'b',stationary:true},{...target,key:'c'}],()=>1);
  assert.deepEqual(result.map(t=>t.pushX),[0,0,110]);
});

test('Dark Sight transfers only its remaining time and ends on a role change',
  t=>checkDarkSightTravel(t,field,content,viewport));

test('MG7 summon toggle crosses portals, survives rollback and clears on role change',
  t=>checkSummonTravel(t,field,content,viewport));

test('Bishop keeps the same summon across maps and clears it on a role change',
  t=>checkSummonTravel(t,field,content,viewport,'bishop'));

test('Marksman carries the Phoenix toggle to a fresh scene and clears it on a role change',
  t=>checkSummonTravel(t,field,content,viewport,'marksman'));

test('installed Bishop attacks use magic immunity in both damage policies and Heal only locks undead', () => {
  const entry = payload.content.find(e=>e.namespace==='struct.BossBattleLoadouts' && e.key==='bishop');
  const {set} = JSON.parse(Buffer.from(entry.body,'base64'));
  const movement = {worldX:0,worldY:0,facing:'right',grounded:true,simulationTimeMs:0};
  const attacks = [set.buttons.leftBumper,set.buttons.rightBumper,set.summonBindings.leftBumper,set.summonBindings.rightBumper];
  assert.deepEqual(attacks,['2301005','2301002','2321007','2311004']);
  for (const damagePolicy of [undefined,'pianus']) for (const skill of attacks) {
    for (const [id,expected] of [[140,3000],[141,0]]) {
      const state = {time:2600,seed:42,mobs:[{key:'sphere',templateId:'8500000',hp:16000,spawnedAt:20,part:'target',
        worldX:60,worldY:0,body:{left:52,right:68,top:-60,bottom:0},immunity:{id,until:4000}}]};
      if (skill==='2301002') state.mobs.push({...state.mobs[0],key:'clock',templateId:'8500001'});
      const combat = receivers(state,{damage:{min:3000,max:3000},event:{damagePolicy}});
      let skills = admitSkill(initialSkills(),set.definitions[skill],movement,0,combat.receivers);
      const requests = [];
      for (let t=0;t<1200;t+=20) {
        state.time += 20;
        skills = stepSkills(skills,{...movement,simulationTimeMs:t},1,20,requests,combat);
      }
      assert.equal(requests.length,1,skill);
      assert.deepEqual(requests[0].targets.map(t=>[t.key,t.damage,t.hit]),[['sphere',[expected],!!expected]],skill);
      assert.equal(state.seed,expected ? 1083814273 : 42);
    }
  }
});

test('legacy receiver treats the installed Thunder Spear as physical under 140 and 141', () => {
  const entry = payload.content.find(e => e.namespace === 'struct.BossBattleLoadouts' && e.key === 'ice-lightning');
  const {set} = JSON.parse(Buffer.from(entry.body, 'base64'));
  const spell = set.definitions[set.buttons.leftBumper];
  const movement = {worldX:0, worldY:0, facing:'right', grounded:true, simulationTimeMs:0};
  for (const [id, expected] of [[140, 0], [141, 3000]]) {
    const state = {time:2600, seed:42, mobs:[{key:'target', hp:16000, spawnedAt:20, part:'target',
      worldX:50, worldY:0, body:{left:42,right:58,top:-60,bottom:0}, immunity:{id,until:4000}}]};
    const combat = receivers(state, {damage:{min:3000,max:3000}});
    let skills = admitSkill(initialSkills(), spell, movement, 0, combat.receivers);
    const requests = [];
    for (let tick = 0; tick < 45; ++tick) {
      state.time += 20;
      skills = stepSkills(skills, {...movement,simulationTimeMs:tick*20}, 1, 20, requests, combat);
      if (tick < 44) assert.equal(requests.length, 0);
    }
    assert.equal(requests.length, 1);
    assert.equal(requests[0].id, '2211003');
    assert.equal(requests[0].atMs, 900);
    assert.deepEqual(requests[0].targets.map(t => [t.key, t.damage, t.hit]), [['target', [expected], !!expected]]);
    assert.equal(state.seed, expected ? 1083814273 : 42);
  }
});

test('fifteen loadouts on five installed maps validate the first published tree and a zero-tick resize', async t => {
  const rows = [];
  for (const loadout of ['dragon-knight','brawler','striker','ice-lightning','fire-poison','blaze-wizard','bishop','archer','marksman','night-lord','chief-bandit','captain','dawn-warrior','paladin','hero']) {
    const settings = {...createSettings(field.settings).active, loadout, balrogCount:12};
    for (const portal of [null, ...field.portals]) {
      for (const ticks of [0,8]) {
        const {host, field:scene} = portal
          ? await prepareTravel(content, field, portal, 'right', signal, null, settings)
          : await prepareStartup(content, field, settings, signal);
        try {
          assert.equal(scene.equipment.id, loadout);
          assert.equal(scene.drops?.batches, undefined);
          if (scene.boss && loadout === 'chief-bandit') assert.equal(scene.boss.numbers.length,42);
          if (scene.boss && loadout === 'captain') assert.equal(scene.boss.numbers.length,42);
          const publish = (count, size) => {
            let candidate;
            const state = host.publish({ticks:count, viewport:size}, (_, root) => {
              const valid = validateFieldTree(root);
              assert.ok(valid.ok, [scene.mapId,loadout,count,valid.detail].join(' '));
              candidate = root;
            });
            assert.equal(state.root, candidate);
            return state;
          };
          const start = host.state.movement.simulationTimeMs;
          const first = publish(ticks, viewport);
          assert.equal(first.movement.simulationTimeMs, start + ticks*20);
          const redraw = publish(0, {width:800,height:600});
          for (const key of ['movement','skills','boss','incoming','drops']) assert.deepEqual(redraw[key], first[key]);
          rows.push([scene.mapId,loadout,ticks,redraw.root.children.length]);
        } finally { host.close(); }
      }
    }
  }
  assert.equal(rows.length, 15 * 5 * 2);
  assert.equal(new Set(rows.map(([map,job,ticks]) => [map,job,ticks].join('/'))).size, rows.length);
  t.diagnostic(JSON.stringify({columns:['map','loadout','firstTicks','children'],rows}));
});

import {spawnDrops as replayDrops} from '../../../src/simulation/drops/field-drops.mjs';
import {replay, initialIncoming, areaProbe, fixtures, attackInput} from './shared-replay.mjs';
import {incomingHitContext} from '../../../src/simulation/contact/incoming-hit-state.mjs';
import {createContactState} from '../../../src/simulation/contact/contact-state.mjs';

async function replayArena() {
  const arena = emptyTestArena();
  const arrival = buildArrivalMovementState(arena.portals[0],arena.footholdCollisionPlan,
    {mapEnvironment:arena.mapEnvironment,facing:'right'});
  const dummy = fixedMonster('9900003',10000,160,1130);
  dummy.source.info.bodyAttack = 1;
  await addEncounter(arena,{kind:'formation'},[dummy],[{templateId:'9900003',
    x:arrival.worldX-70,y:arrival.worldY+5,depthAnchor:{layer:5,platform:0}}],{min:2000,max:2000});
  const bound = bindScene(arena,51);
  return () => {
    const host = createMapHost(bound,arrival,initialIncoming(bound.player.nodeKey));
    host.state.boss.seed = 42;
    return host;
  };
}

test('T02 owned rollback, offline replay, protected contact and illegal reconstructions', async t => {
  const make = await replayArena();
  const rows = [{ticks:1},{ticks:1},{ticks:0,size:{width:800,height:600}},{ticks:8}];
  const single = replay(make,rows,{limit:1});
  const denied = replay(make,rows,{limit:1,rejectAt:1});
  assert.deepEqual(denied,single);
  const batch = replay(make,rows);
  assert.deepEqual(batch.final,single.final);
  assert.deepEqual(batch.sounds,single.sounds);
  for (const [i,remaining] of [1480,1460].entries()) {
    const {incoming} = single.trace[i].state;
    assert.equal(incoming.protectionRemainingMs,remaining);
    assert.equal(incoming.numbers.length,1);
    assert.equal(incoming.numbers[0].outcome.amount,200);
    assert.equal(incoming.resultRandom.cursor,1);
  }
  const host = make();
  t.after(() => host.close());
  const step = () => host.publish({ticks:1,viewport},()=>{});
  const first = step().incoming;
  for (const copy of [structuredClone(first),createContactState(first)]) {
    assert.throws(()=>incomingHitContext(copy),/expected owned incoming state/);
  }
  const wrong = createIncomingHitState({...first,context:incomingHitContext(first)});
  assert.deepEqual([wrong.protectionRemainingMs,wrong.numbers.length],[0,0]);
  host.state.incoming = wrong;
  const second = step().incoming;
  assert.deepEqual([second.numbers[0].outcome.amount,second.resultRandom.cursor],[99,2]);
});

test('T02 key edges, replies, post-commit notification and four independent drop streams', async () => {
  const load = async id => equipLoadout(field,(await content.record(null,'struct.BossBattleLoadouts',id)).value);
  const brawler = await load('brawler');
  const make = () => createMapHost(brawler);
  const combat = {receivers:[dummy('target',55)], evaluate:()=>1};
  const first = {ticks:1,presses:['north']};
  const rows = [first,{ticks:3},{ticks:5,presses:['rightBumper']}];
  const early = replay(make,[first,{ticks:8,presses:['rightBumper']}],{combat});
  const ref = replay(make,rows,{limit:1,combat});
  const batch = replay(make,rows,{combat,rejectAt:4});
  assert.deepEqual(batch.final,ref.final);
  assert.deepEqual(batch.sounds,ref.sounds);
  assert.deepEqual([ref.final.cast.age,ref.final.reuse['5121007']],[100,3130]);
  assert.deepEqual([early.final.cast.age,early.final.reuse['5121007']],[160,3070]);
  const chief = await load('chief-bandit');
  const bandit = () => {
    const host = createMapHost(chief);
    host.state.drops = replayDrops(host.state.drops,chief.footholdCollisionPlan.segments,
      {source:{x:field.player.worldX,y:field.player.worldY},items:[{art:'09000000'}]});
    assert.equal(host.state.drops.serial,1);
    Object.assign(host.state.drops,{chanceSeed:11,artSeed:12,scatterSeed:13,blastSeed:14});
    return host;
  };
  const inputs = [{ticks:1,presses:['north']},{ticks:2,reply:'late'}, {ticks:0,reply:'wrong'}, {ticks:8}];
  const expected = replay(bandit,inputs);
  for (const fault of [{rejectAt:0},{notifyAt:0}]) {
    assert.deepEqual(replay(bandit,inputs,fault),expected);
  }
  assert.equal(expected.final.drops.timeMs,220);
  assert.equal(expected.final.pocket,179780);
});

test('T02 legacy keys collide at equal spawn time. T22 rejects the legacy malformed reply', () => {
  const target = {key:'slot',spawnedAt:20};
  const source = {id:'2111003',serial:1};
  assert.deepEqual(areaProbe(source,target,2500),areaProbe(source,{...target,generation:2},2500));
  assert.deepEqual(fixtures.requests[0].map(row=>attackInput('slot',20,...row).targets[0].damage),
    [[3000,3000],[4000]]);
  const state = {phase:'core',stage:1,mobs:[{key:'slot',templateId:'1',castSerial:0,planned:'attack1',hp:1}]};
  const arena = {sceneEpoch:1,boss:{event:{cores:['1']},onDemand:{1:{attack1:{}}}}};
  const data = {token:requestedAction(arena.boss,state).token,ready:'false'};
  const event = {channel:PRELOAD_CHANNEL,name:'action.prepared',source:{domainId:'battle',targetKey:'core-preload:e1'},data};
  for (const ready of [undefined,0,1,null,'true','false',[],{},true,false]) {
    const message = {...event,data:{...data,ready}};
    assert.equal(matchesPreload(message,arena,state,'battle'),typeof ready==='boolean');
    assert.equal(matchesPreload(message,arena,state,'other'),false);
  }
});

import {readReactorTemplate} from '../../../src/content/map/reactor.mjs';
import {createReactor,setReactorState,sampleReactor} from '../../../src/simulation/map/reactor.mjs';

test('T02 reactor samples the last moving frame and the exact transition boundary', async () => {
  const {clock,reactor} = JSON.parse(await readFile(resolve(projectRoot,'research/bosses/papulatus/field.json')));
  const framesOf = obj => Object.keys(obj).filter(k => /^\d+$/.test(k)).map(k => obj[k]);
  const idle=framesOf(clock[0]), hit=framesOf(clock[0].hit), final=framesOf(clock[1]);
  const rec=readReactorTemplate({formatVersion:1,templateId:'2201004',
    frames:[...idle,...hit,...final].map(({delay,canvas,origin},i)=>({key:'probe.'+i,
      width:canvas.w,height:canvas.h,sha256:canvas.rgba,origin,delay})),
    states:[{frame:0,transitions:[{to:1,frames:hit.map((_,i)=>idle.length+i)}]},
      {frame:idle.length+hit.length,transitions:[]}],
    placements:[{...reactor[0],mapId:'220080001',index:0}]});
  const instance=setReactorState(createReactor(rec.instances[0].key,rec.graph,0),1,2000);
  assert.deepEqual([1699,1700].map(ms => {
    const {state,frame,moving}=sampleReactor(instance,2000+ms);
    return [state,frame,moving];
  }),[[0,14,true],[1,15,false]]);
});

import {planEncounters} from '../scripts/encounters.mjs';

test('T03 registration resolves controller and slots before batching and before role capacity', async () => {
  const {mapMonsters} = JSON.parse(await readFile(resolve(projectRoot,'content/project.json')));
  const maps = Object.fromEntries(mapMonsters.map(p=>[p.mapId,{}]));
  assert.deepEqual([...planEncounters(mapMonsters,maps).values()].map(p=>[p.placement.kind,p.slots.length]),
    [['ship-invasion',12],['altar',46],['sequence',11]]);
  const arena = emptyTestArena();
  const {mapId} = arena;
  const unit = fixedMonster('9900004',100,20,60);
  const sample = {
    slots:()=> Array.from({length:8},(_,n)=>({templateId:unit.source.templateId,x:-290+n*50,y:-213,
      depthAnchor:{layer:5,platform:0}})),
    insertionKeys:slots=>slots.map(s=>s.depthAnchor),
    compile:({arena,slots})=>addEncounter(arena,{kind:'formation'},[unit],slots,{min:1,max:1}),
  };
  const registry = new Map([['formation',sample],['orphan',sample]]);
  const plan = (...kinds)=>planEncounters(kinds.map(kind=>({mapId,kind})),maps,registry);
  for (const [kinds,reason] of [[['formation','formation'],'duplicate'],[['orphan'],'controller'],[['unknown'],'unknown']]) {
    assert.throws(()=>plan(...kinds),new RegExp(mapId+'.*'+kinds.at(-1)+'.*'+reason));
  }
  assert.throws(()=>planEncounters([{mapId,kind:'formation'}],{},registry),/280030000.*formation.*missing/);
  const entry = plan('formation').get(mapId);
  assert.equal(entry.insertionKeys.length,8);
  await entry.compile([arena]);
  for (const f of [arena,records.get('map200090010')]) {
    const configured = configureEncounter(f,{balrogCount:8,loadout:'chief-bandit'});
    assert.equal(configured.boss.numbers.length,42);
    assert.ok(bindScene(configured,41).boss.numbers.every(key=>key.endsWith(':e41')));
  }
});

import {admitRoster} from '../scripts/admit-roster.mjs';

function sourceCatalog(entries) {
  const catalog = new Map();
  for (const {source} of entries) {
    for (const frames of [...Object.values(source.actions),...Object.values(source.attacks)
      .flatMap(a=>[a.effect,a.hit,a.ball,a.areaWarning]).filter(Boolean)]) {
      for (const frame of frames) catalog.set(frame.key,{...frame});
    }
  }
  return catalog;
}

test('T04 scoped frame defaults, closure, hit-only attacks and exact resource identity', async () => {
  const range = {lt:[-150,-100],rb:[150,100]};
  const first = fixedMonster('9900010',100,32,80,{attack1:{type:0,attackAfter:0,deadlyAttack:1,range}});
  const next = fixedMonster('9900011',200,34,80);
  const {actions,info,attacks} = first.source;
  info.revive = next.source.templateId;
  info.skills = [127,123].map((skill,i)=>({skill,level:i?4:1,action:1,effectAfter:0}));
  actions.skill1 = [{...actions.stand[0],key:'pose',delay:undefined}];
  actions.stand[1].lt = actions.stand[1].rb = undefined;
  first.allow = {delays:{'skill1/0':70},empty:['stand/1']};
  attacks.attack1.hit = [{...actions.stand[0],key:'impact'}];
  const entries = [first,next];
  const spec = {catalog:sourceCatalog(entries),first:'9900010',reactor:{first:'9900010'},
    sequence:['9900010','9900011'],levels:{'127/1':{interval:5},'123/4':{interval:5}}};
  const [compiled] = admitRoster(entries,spec);
  assert.equal(actions.skill1[0].delay,undefined);
  assert.equal(compiled.source.actions.skill1[0].delay,70);
  assert.equal(compiled.defaults.hpRecovery,0);
  const arena = emptyTestArena();
  await addEncounter(arena,{kind:'formation'},entries,entries.map(({source},i)=>({templateId:source.templateId,
    x:50*i,y:-213,depthAnchor:{layer:5,platform:0}})),{min:1,max:1},[],spec);
  assert.ok(arena.boss.slots[0].effects['attack1:hit']);
  assert.equal(arena.boss.slots[0].effects['attack1:effect'],undefined);
  assert.equal(arena.boss.templates['9900010'].attacks.attack1.attackAfter,0);
  assert.equal(arena.boss.templates['9900010'].attacks.attack1.deadlyAttack,1);
  for (const [change,path] of [
    [([a])=>delete a.source.info.revive,/revive/],
    [([a,b])=>b.source.info.revive=a.source.templateId,/revive/],
    [([a,b])=>b.source.templateId=a.source.templateId,/duplicate/],
    [(_,s)=>s.reactor.first='missing',/reactor/],
    [([a])=>delete a.source.actions.skill1,/skill1/],
    [([a])=>delete a.allow.delays,/skill1.0.delay/],
    [([a])=>delete a.allow.empty,/stand.1.rect/],
    [([a])=>a.source.actions.unknown=[],/unknown/],
    [(_,s)=>delete s.levels['127/1'],/127.1/],
    [(_,s)=>s.catalog.delete('pose'),/image/],
    [(_,s)=>s.catalog.get('pose').sha256='b'.repeat(64),/sha256/],
    [([a])=>a.source.attacks.attack1.attackAfter=-1,/attackAfter/],
    [([a])=>a.source.info.maxHP=NaN,/maxHP/],
    [([a],s)=>{a.source.info.skills.push({skill:200,level:1,action:1,effectAfter:0});
      s.levels['200/1']={interval:1,0:'missing'};},/children/],
  ]) {
    const args = structuredClone([entries,spec]);
    change(...args);
    assert.throws(()=>admitRoster(...args),path);
  }
});

import {activateSlot} from '../systems/boss-map/boss/roster.mjs';

function sequenceSlot(templateId,index,override={}) {
  return {templateId,x:-300+index*40,y:-213,depthAnchor:{layer:5,platform:0},
    capabilities:{initial:index===0,goal:true,motion:'fixed',damage:true,contact:false,cast:false,control:false,...override}};
}

test('T05 simultaneous identical templates have separate slots and equal-time replacements break all locks', async () => {
  const arena = emptyTestArena();
  const unit = fixedMonster('9900012',100,32,60);
  const slots = [0,1,2].map(i=>sequenceSlot(unit.source.templateId,i,{initial:i<2}));
  await addEncounter(arena,{kind:'formation'},[unit],slots,{min:1,max:1});
  const scene = bindScene(arena,53);
  const plan = scene.boss;
  const state = {time:5000,mobs:plan.slots.map(s=>createMonster(s,plan.templates[s.templateId],5000,plan.event))};
  const [a,b,c] = state.mobs;
  assert.notEqual(a.key,b.key);
  assert.equal(c.hidden,true);
  assert.equal(c.readyAt,undefined);
  assert.equal(c.spawnedAt,undefined);
  assert.equal(receivers(state,plan).receivers.length,2);
  const replacement = activateSlot(state,plan,0,a);
  assert.equal(replacement.slotKey,a.slotKey);
  assert.equal(replacement.spawnedAt,a.spawnedAt);
  assert.notEqual(replacement.key,a.key);
  const source = {id:'2111003',serial:1};
  assert.notDeepEqual(areaProbe(source,a,1).key,areaProbe(source,replacement,1).key);
  const live = receivers(state,plan).receivers;
  for (const id of ['4211002','4201005','4211006','5121007','2121005']) {
    const locked = [{key:a.key,spawnedAt:a.spawnedAt,distance:1,mask:1}];
    assert.deepEqual(resolveTargets({id,lines:1},live,()=>assert.fail('stale draw'),locked),[]);
  }
  assert.ok(replacement.key.startsWith(plan.slots[0].key+':'));
  assert.ok(plan.slots.every(s=>s.bodyKey.endsWith(':e53')));
});

async function sequenceArena({spawnMs=20,modify=()=>{},levels,settings={},extra=[],event={}}={}) {
  const arena = emptyTestArena();
  const units = [1200,1130,840].map((ms,i)=>fixedMonster(String(9900020+i),100,32,ms));
  const slots = units.map((unit,i)=>sequenceSlot(unit.source.templateId,i));
  const sequence = slots.map(s=>s.templateId);
  for (const [i,unit] of units.slice(0,-1).entries()) unit.source.info.revive=sequence[i+1];
  for (const {unit,slot} of extra) {
    if (!units.includes(unit)) units.push(unit);
    slots.push(slot);
  }
  modify(units,slots);
  const catalog=sourceCatalog(units);
  const visuals=[
    ...Object.values(levels ?? {}).flatMap(rule=>Object.values(rule.visuals ?? {})),
    ...slots.map(s=>s.capabilities.explosion?.marker).filter(Boolean),
    ...units.flatMap(unit=>Object.values(unit.additional ?? {}).flatMap(extra=>extra.tracks)),
  ];
  for (const frame of visuals.flat()) catalog.set(frame.key,{...frame});
  await addEncounter(arena,{kind:'sequence',sequence,spawnMs,attackIntervalMs:2400,cleanseDelayMs:1000,...event},
    units,slots,{min:2000,max:2000},[],{catalog,first:sequence[0],levels});
  return bindScene(configureEncounter(arena,settings),64);
}

function startArena(arena) {
  const arrival = buildArrivalMovementState(arena.portals[0],arena.footholdCollisionPlan,
    {mapEnvironment:arena.mapEnvironment,facing:'right'});
  const host = createMapHost(arena,arrival,initialIncoming(arena.player.nodeKey));
  host.state.boss.seed = 42;
  return host;
}

function runTicks(host,ticks,presses=[]) {
  while (ticks>0) {
    const n = Math.min(ticks,8);
    host.publish({viewport,ticks:n,presses},()=>{});
    presses=[];
    ticks -= n;
  }
  return host.state.boss;
}

test('T06 sequence activates once, inherits position only and commits victory after the last retirement', async t => {
  const arena = await sequenceArena({spawnMs:3700});
  const host = startArena(arena);
  t.after(()=>host.close());
  assert.equal(runTicks(host,184).phase,'waiting');
  let boss = runTicks(host,1);
  for (const [stage,duration] of [1200,1140,840].entries()) {
    assert.equal(boss.stage,stage+1);
    const [mob] = boss.mobs.filter(m=>m.hp);
    assert.equal(mob.spawnedAt,boss.time);
    assert.equal(mob.castSerial,0);
    assert.equal(mob.worldX,-300);
    assert.equal(mob.mp,10);
    mob.mp = 0;
    settle(boss,attackInput(mob.key,mob.spawnedAt,1000),arena);
    assert.equal(boss.phase,'dying');
    assert.equal(receivers(boss,arena.boss).receivers.length,0);
    boss = runTicks(host,duration/20-1);
    assert.equal(boss.phase,'dying');
    const prior = host.state;
    assert.throws(()=>host.publish({ticks:1,viewport},()=>{throw Error('reject retirement');}),/reject retirement/);
    assert.equal(host.state,prior);
    boss = runTicks(host,1);
  }
  assert.equal(boss.victoryAt,6880);
  assert.equal(runTicks(host,8).time,6880);
});

import {pursueGround,fly as flyTarget} from '../systems/boss-map/boss/motion.mjs';
test('T07 ground pursuit respects physical support, walls and endpoints, flight returns from a bound', () => {
  const segments = [{layer:1,platform:1,id:1,x1:-150,x2:150,y1:0,y2:0}];
  const arena = {footholdCollisionPlan:{segments}};
  const mob = {worldX:0,worldY:0,layer:1,vy:0,capabilities:{motion:'ground',speed:60}};
  const player = {worldX:200};
  assert.ok(pursueGround(mob,arena,player));
  assert.equal(mob.worldX,1.2);
  segments.push({layer:1,id:2,x1:2,x2:2,y1:-80,y2:0});
  assert.equal(pursueGround(mob,arena,player),false);
  assert.equal(mob.worldX,1.2);
  segments.pop();
  mob.worldX = 150;
  assert.equal(pursueGround(mob,arena,player),false);
  mob.worldX = 151;
  pursueGround(mob,arena,player);
  assert.ok(mob.airborne && mob.worldY>0);
  const airborne = {worldX:100,worldY:0,vx:0,vy:0,capabilities:{motion:'fly'},goal:{x:0,y:0}};
  flyTarget(airborne,{seed:1},{boss:{flySpeed:200,flyForce:120000},movementConfig:{floatDrag1:100},
    root:{data:{bounds:{sourceBounds:{left:-100,right:100,top:-80,bottom:80}}}}},{worldX:0,worldY:0},{});
  assert.ok(airborne.worldX < 100 && airborne.worldX > 0);
});

test('T07 only monster layer changes reorder the committed tree', async t => {
  const arena = await sequenceArena();
  const host = startArena(arena);
  t.after(()=>host.close());
  runTicks(host,2);
  const slot = arena.boss.slots[0];
  const position = root=>Number(root.children.find(n=>n.key===slot.key).attrs['stack-rank']);
  const old = position(host.state.root);
  const mob = host.state.boss.mobs[0];
  const x = mob.worldX;
  const ranks = worldRanks(arena,host.state.movement,null,[],[{...mob,layer:0,platform:0}]);
  assert.notEqual(Number(ranks[slot.key]),old);
  const segment = arena.footholdCollisionPlan.segments.find(s=>s.x1<=x && s.x2>=x && s.x1<s.x2);
  mob.capabilities = {...mob.capabilities,motion:'ground',speed:60};
  mob.worldY = segment.y1;
  arena.footholdCollisionPlan = {segments:[{...segment,x1:x-500,x2:x+500,y2:segment.y1,layer:0,platform:0}]};
  runTicks(host,1);
  assert.equal(position(host.state.root),Number(ranks[slot.key]));
  assert.equal(validateFieldTree(host.state.root).ok,true);
});

import {stepAreas as tickAreas} from '../../../src/simulation/skills/area-status.mjs';

test('T08 extra rectangles, empty frame, living lock and Q16 status clocks are independent', async t => {
  const arena = await sequenceArena({modify:([first])=>{
    const [open,closed] = first.source.actions.stand;
    open.delay = closed.delay = 20;
    open.rect = [{lt:[50,-90],rb:[70,-60]}];
    delete closed.lt;
    delete closed.rb;
    first.allow = {empty:['stand/1']};
  }});
  const host = startArena(arena);
  t.after(()=>host.close());
  const sample = ()=>receivers(runTicks(host,1),arena.boss);
  const start = sample();
  const target = start.receivers[0];
  const query = rect=>resolveTargets({id:'4211002',lines:1,maxTargets:6,originX:-300,originY:-213,rect},
    start.receivers,()=>10);
  assert.equal(query({left:-249,right:-242,top:-300,bottom:-280}).length,1);
  assert.equal(query({left:-301,right:-228,top:-304,bottom:-200}).length,1);
  assert.equal(query({left:-260,right:-252,top:-300,bottom:-280}).length,0);
  const shell = sample();
  assert.equal(shell.receivers.length,0);
  assert.equal(shell.live[0].key,target.key);
  assert.equal(shell.live[0].invincible,true);
  const hit = {id:'2111006',serial:1,key:target.key,spawnedAt:target.spawnedAt,spec:{chance:100,durationMs:20000}};
  const poison = tickAreas(null,{receivers:start.receivers,impacts:[hit]}).state;
  const next = tickAreas(poison,{receivers:shell.attachments,impacts:[hit]});
  assert.equal(next.state.statuses[0].remainingMs,19980);
  assert.equal(sample().receivers[0].key,target.key);
});

test('T08 old area keys, natural expiry and source handoff through a closed frame', () => {
  const body = {left:-12,right:12,top:-40,bottom:0};
  const zone = {id:'2111003',serial:1,origin:{worldX:0,worldY:0},facing:'left',
    spec:{chance:70,lt:[-150,-150],rb:[150,150],durationMs:40000}};
  for (const [key,value] of [['boss:8800003:0',82],['scene1:boss:8800003:0:1',52],['scene2:boss:8800003:0:1',99]]) {
    const target = {key,spawnedAt:0,body};
    assert.equal(areaProbe(zone,target,2500).result,value);
    let result = tickAreas(null,{receivers:[target],placement:zone});
    for (let ms=20;ms<=3500;ms+=20) result=tickAreas(result.state,{receivers:[target]});
    assert.equal(result.pulses.length,Number(value<70));
  }
  for (const id of ['2111003','12111005']) for (const overlap of [true,false]) {
    const placement = {...zone,id,spec:{...zone.spec,chance:100}};
    let result = tickAreas(null,{receivers:[],placement});
    for (let ms=20;ms<=40500;ms+=20) {
      const target = {key:'slot',spawnedAt:0,body,invincible:overlap && ms>=39000 && ms<40200};
      result=tickAreas(result.state,{receivers:[target],
        placement:overlap && ms===20000 ? {...placement,serial:2} : undefined});
      if (ms===39980) assert.equal(result.state.statuses[0].remainingMs,520);
      if (ms===40000) assert.equal(result.state?.statuses[0]?.remainingMs,overlap?500:undefined);
    }
    assert.equal(result.pulses.length,Number(overlap));
  }
});

test('T09 stale, closed, legal zero and overkill results do not share feedback or transfer damage',async t=>{
  const arena = await sequenceArena();
  const host = startArena(arena);
  t.after(()=>host.close());
  const boss = runTicks(host,1);
  const mob = boss.mobs[0];
  const strike = attackInput(mob.key,mob.spawnedAt,100);
  assert.equal(settle(boss,{...strike,epoch:1},arena).targets.length,0);
  const body = mob.body;
  mob.body=null;
  assert.equal(settle(boss,strike,arena).targets.length,0);
  mob.body=body;
  assert.equal(settle(boss,attackInput(mob.key,mob.spawnedAt,0),arena).targets[0].hit,false);
  assert.equal(settle(boss,strike,arena).targets.length,1);
  const seed = boss.seed;
  assert.equal(settle(boss,strike,arena).targets.length,0);
  assert.equal(boss.seed,seed);
  const replacement = activateSlot(boss,arena.boss,0,mob);
  assert.equal(settle(boss,strike,arena).targets.length,0);
  assert.equal(replacement.hp,100);
});

test('T09 nine plus one keeps all ten damage events including both queued tails',async t=>{
  const arena = emptyTestArena();
  const unit = fixedMonster('9900041',10000,12,60);
  const slots = Array.from({length:9},(_,n)=>sequenceSlot(unit.source.templateId,n,{initial:true}));
  await addEncounter(arena,{kind:'formation'},[unit],slots,{min:100,max:100});
  const host = startArena(bindScene(arena,9));
  t.after(()=>host.close());
  let state = runTicks(host,1);
  const ids = new Set();
  function hit(count,serial) {
    settle(state,{id:'1311006',serial,targets:state.mobs.slice(0,count)
      .map(m=>({key:m.key,spawnedAt:m.spawnedAt,damage:[100],hit:true}))},arena);
  }
  hit(9,1);
  for (let n=0;n<28;n++) {
    if (n===1) hit(1,2);
    for (const row of state.numbers) if (row && row.at<=state.time) ids.add(row.data.presentation.eventId);
    state=runTicks(host,1);
  }
  assert.equal(ids.size,10);
  assert.equal(state.mobs.reduce((sum,m)=>sum+10000-m.hp,0),1000);
});

test('T08 Brawler turns on birth, refuses an empty frame and locks on the reopening step',async t=>{
  const {value:preset} = await content.record(null,'struct.BossBattleLoadouts','brawler');
  for (const offset of [0,1,2]) {
    const source = await sequenceArena({spawnMs:1000,modify:([unit])=>{
      const [first,last] = unit.source.actions.stand;
      first.delay = last.delay = 20;
      delete last.lt;
      delete last.rb;
      unit.allow = {empty:['stand/1']};
    }});
    const arena = equipLoadout(source,preset);
    const host = startArena(arena);
    t.after(()=>host.close());
    runTicks(host,48);
    runTicks(host,1,['north']);
    const player = host.state.movement;
    assert.equal(player.grounded,true);
    Object.assign(arena.boss.slots[0],{x:player.worldX-55,y:player.worldY});
    runTicks(host,offset);
    const sounds = [];
    const serial = host.state.skills.serial;
    const out = host.publish({viewport,ticks:1,presses:['rightBumper'],held:['left','rightBumper']},
      ()=>{},cue=>sounds.push(cue));
    const {activeCast,reuse} = out.skills;
    if (offset===1) {
      assert.equal(activeCast,null);
      assert.equal(reuse['5121007'],undefined);
      assert.equal(out.skills.serial,serial);
      assert.equal(sounds.length,0);
      assert.ok(out.movement.worldX<player.worldX);
    } else {
      assert.equal(activeCast?.facing,'left');
      assert.equal(activeCast.locked[0].key,out.boss.mobs[0].key);
      assert.equal(reuse['5121007'],3210);
      assert.equal(sounds.length,1);
    }
    assert.equal(out.boss.time,1000+offset*20);
    assert.equal(out.boss.streams.damage,undefined);
  }
});

test('T10 committed damage and every retirement replay from original inputs',async()=>{
  const arena = await sequenceArena();
  const make = ()=>startArena(arena);
  const rows = [{ticks:40}];
  for (let stage=0;stage<3;stage++) rows.push({ticks:1,presses:['north']},{ticks:159});
  const reference = replay(make,rows,{limit:1});
  assert.equal(reference.final.boss.phase,'victory');
  const edges = reference.trace.filter(({state:{boss}},i)=>i && reference.trace[i-1].state.boss.phase!==boss.phase);
  assert.deepEqual(edges.map(row=>row.state.boss.phase),['dying','active','dying','active','dying','victory']);
  const batched = replay(make,rows);
  assert.deepEqual(batched.final,reference.final);
  assert.deepEqual(batched.sounds,reference.sounds);
  for (const {tick} of edges) {
    const recovered = replay(make,rows,{limit:1,rejectAt:tick-1});
    assert.deepEqual(recovered.final,reference.final);
    assert.deepEqual(recovered.sounds,reference.sounds);
    assert.deepEqual(recovered.requests,reference.requests);
  }
});

function casterInput({skills=[],actionAfter=0,first='attack1',mp=10,interval=2400}={}) {
  const range = {lt:[-1500,-900],rb:[1500,900]};
  return {event:{attackIntervalMs:interval},modify:([unit],[slot])=>{
    const {actions,attacks,info} = unit.source;
    info.maxMP = mp;
    info.skills = skills;
    for (const {action} of skills) actions['skill'+action] = [{...actions.stand[0],delay:100}];
    if (actionAfter!==null) {
      actions.attack1=[{...actions.stand[0],delay:1000}];
      attacks.attack1={range,type:0,conMP:5,attackAfter:actionAfter};
    }
    Object.assign(slot.capabilities,{first,cast:true,aim:true});
  }};
}

test('T11 first selection, post-start release edges, MP eligibility and shared pose bindings',async t=>{
  for (const after of [0,810]) {
    const arena = await sequenceArena(casterInput({actionAfter:after,interval:20}));
    const host = startArena(arena);
    t.after(()=>host.close());
    const cast = runTicks(host,2);
    const caster = cast.mobs[0];
    assert.equal(caster.triedFirst,true);
    assert.equal(caster.action,'attack1');
    assert.equal(caster.mp,5);
    assert.equal(cast.hits,0);
    runTicks(host,Math.max(0,Math.ceil(after/20)-1));
    assert.equal(host.state.boss.hits,0);
    assert.equal(runTicks(host,1).hits,1);
    assert.equal(runTicks(host,1).hits,1);
  }
  const skills = [{skill:127,level:1},{skill:123,level:4}].map(b=>({...b,action:1,effectAfter:0}));
  const levels = {'127/1':{interval:1,prop:100,mpCon:1},'123/4':{interval:3,time:3,prop:100,mpCon:2}};
  const arena = await sequenceArena({...casterInput({skills,mp:4,interval:20}),levels});
  const host = startArena(arena);
  t.after(()=>host.close());
  const mob = runTicks(host,2).mobs[0];
  assert.equal(mob.triedFirst,true);
  assert.equal(mob.action,'skill1');
  assert.equal(Object.keys(mob.cooldowns).length,1);
  const next = runTicks(host,5).mobs[0];
  assert.equal(next.mp,1);
  assert.equal(Object.keys(next.cooldowns).length,2);
  assert.equal(next.castSerial,2);
  assert.equal(host.state.boss.ailments[0].kind,'stun');
  assert.equal(host.state.boss.ailments[0].until-host.state.boss.ailments[0].since,3000);
  assert.ok(host.state.boss.dispelAt);
  const unknown = structuredClone(arena);
  unknown.boss.spells['127/1'].id = 999;
  assert.throws(()=>availableSpells(host.state.boss,unknown.boss,next,next),/Unknown/);
});

import {dispelPlayer} from '../systems/boss-map/skill/skill-runtime.mjs';
test('T13 slow uses authored scale, interval and fresh West edges without stopping North',async t=>{
  const skills=[{skill:126,level:1,action:1,effectAfter:0}];
  const arena = await sequenceArena({...casterInput({skills,actionAfter:null,interval:20}),
    levels:{'126/1':{prop:100,x:80,time:10,interval:5}}});
  const host = startArena(arena);
  t.after(()=>host.close());
  host.setMovementSettings({speed:140,jump:100});
  const mob = runTicks(host,2).mobs[0];
  assert.equal(mob.cooldowns['126/1'],5040);
  assert.equal(host.state.boss.ailments[0].until,10040);
  const right = ticks=>host.publish({viewport,ticks,held:['right']},()=>{});
  for (let i=0;i<5;i++) right(8);
  assert.equal(right(8).movement.velocityX,140);
  const west = presses=>host.publish({viewport,ticks:1,held:['west'],presses},()=>{});
  assert.equal(west(['west']).boss.ailments.length,1);
  assert.equal(west([]).boss.ailments.length,1);
  west([]);
  const clean = west(['west','north']);
  assert.equal(clean.boss.ailments.length,0);
  assert.equal(clean.skills.activeCast.skill.id,'1311006');
  assert.equal(clean.skills.selfStunMs,1980);
});

async function dispelArena(role) {
  const {value:preset}=await content.record(null,'struct.BossBattleLoadouts',role);
  const arena=await sequenceArena({levels:{'127/1':{prop:100,interval:1,lt:[-300,-120],rb:[300,120]}},
    modify:([unit])=>{unit.source.info.maxHP=500000;}});
  return equipLoadout(arena,preset);
}

function prepareDispel(host,delay=20,dx=55) {
  const {movement,boss} = host.state;
  const mob = boss.mobs[0];
  mob.worldX = movement.worldX + dx;
  mob.worldY = movement.worldY;
  mob.pendingSpell = {key:'127/1',due:boss.time+delay};
}

test('T14 dispel detaches the old pose, holds the attack for 2440 ms and rejects buffered presses',async t=>{
  const arena = await dispelArena('brawler');
  for (const at of [740,760]) for (const held of ['rightBumper','leftBumper']) {
    const host=startArena(arena);
    t.after(()=>host.close());
    runTicks(host,48);
    runTicks(host,1,['north']);
    prepareDispel(host,at+20);
    runTicks(host,1);
    const start = host.state.movement.worldX;
    const revision = host.state.incoming.geometryRevision;
    const nodes = [];
    for (let n=20;n<=2480;n+=20) {
      const key = n>at ? held : 'rightBumper';
      const presses = n===20 || (n===at+20 && key==='leftBumper') ? [key] : [];
      const args = {viewport,ticks:1,held:[key],presses};
      if (n===at) {
        const prior=host.state;
        assert.throws(()=>host.publish(args,()=>{throw Error('dispel refused');}),/dispel refused/);
        assert.equal(host.state,prior);
      }
      const state=host.publish(args,()=>{});
      nodes.push(...state.requests.map(r=>r.nodeIndex));
      if (n>=at) {
        assert.equal(state.skills.form,'normal');
        assert.equal(state.repeatButton,null);
        assert.equal(!!state.skills.activeCast,n<2440);
      }
      if (n===at) {
        assert.equal(state.incoming.geometryRevision,revision+1);
        assert.equal(validateFieldTree(state.root).ok,true);
      }
      assert.equal(state.movement.worldX-start,n<760?0:14);
    }
    assert.deepEqual(nodes,[0,1,2,3,4,5]);
    runTicks(host,1);
    runTicks(host,1,['rightBumper']);
    assert.equal(host.state.skills.activeCast?.skill.id,'5101003');
  }
  const untouched={pickpocketMs:500,darkSightMs:800};
  assert.equal(dispelPlayer(untouched),untouched);
});

test('T14 super form keeps zero-time and later strikes once, including an immediate dispel',async t=>{
  const arena = await dispelArena('brawler');
  for (const timing of [20,740]) {
    const host = startArena(arena);
    t.after(()=>host.close());
    runTicks(host,47);
    runTicks(host,1,['north']);
    runTicks(host,1,['north']);
    prepareDispel(host,timing+20);
    runTicks(host,1);
    const nodes=[];
    for (let n=0;n<110;n++) {
      runTicks(host,1,n?[]:['rightBumper']);
      nodes.push(...host.state.requests.map(r=>r.nodeIndex));
    }
    assert.deepEqual(nodes,[0,1,2,3,4,5,6,7]);
    assert.equal(host.state.skills.form,'normal');
  }
});

test('T15 Ice Beast selection does not guarantee a strike. Dispel ends only the current toggle',async t=>{
  const arena = await dispelArena('ice-lightning');
  for (const ms of [200,4100,4120,4140]) {
    const host = startArena(arena);
    t.after(()=>host.close());
    runTicks(host,48);
    prepareDispel(host,ms);
    const hits=[];
    for (let n=20;n<=4180;n+=20) {
      const args={viewport,ticks:1,presses:n===20?['north']:[]};
      if (n===ms) {
        const before = host.state;
        assert.throws(()=>host.publish(args,()=>{throw Error('reject summon');}),/reject summon/);
        assert.equal(host.state,before);
      }
      const state=host.publish(args,()=>{});
      if (n===ms) {
        assert.equal(state.skills.summon,null);
        assert.equal(state.skills.companion.action,'die');
        assert.equal(initialSkills(null,state.skills).summon,undefined);
      }
      hits.push(...state.requests.map(r=>r.id));
    }
    assert.deepEqual(hits,ms>=4120?['2121005']:[]);
    runTicks(host,1,['north']);
    assert.equal(host.state.skills.summon.serial,2);
  }
});

import {healAmount} from '../systems/boss-map/boss/spells.mjs';
test('T16 healing follows each recipient, passive recovery and MP use independent limits',async t=>{
  const arena = await sequenceArena({modify:(units,slots)=>{
    for (const [index,[maxHP,divisor,hpRecovery]] of [[16000,1,5000],[23000000,100,10000],[1590000,40,0]].entries()) {
      Object.assign(units[index].source.info,{maxHP,hpRecovery,maxMP:2000000,mpRecovery:50000,pushed:10000});
      slots[index].capabilities.hpDivisor=divisor;
    }
  }});
  const host=startArena(arena);
  t.after(()=>host.close());
  const boss=runTicks(host,1);
  const first=boss.mobs[0];
  first.hp=5000;
  first.mp=0;
  assert.equal(runTicks(host,249).mobs[0].hp,5000);
  const state=runTicks(host,1);
  assert.deepEqual([state.mobs[0].hp,state.mobs[0].mp],[10000,50000]);
  const ground = activateSlot(state,arena.boss,1,first);
  const flying = activateSlot(state,arena.boss,2,first);
  assert.deepEqual([ground.maxHP,ground.recovery,flying.maxHP,flying.recovery],[230000,100,39750,0]);
  assert.equal(first.maxHP+ground.maxHP+flying.maxHP,285750);
  const heal = {x:30000,y:10000};
  assert.deepEqual([0,10000].map(n=>healAmount(heal,ground,arena.boss,()=>n)),[300,400]);
});

test('T16 scaled health gates, capped recipients, pending explosions and caster-only buff',async t=>{
  const rule = {id:114,x:30000,y:10000,interval:1,mpCon:0,hp:99,tracks:{}};
  const arena = await sequenceArena({modify:([unit],[slot])=>{
    Object.assign(unit.source.info,{maxHP:23000000,hpRecovery:10000});
    slot.capabilities.hpDivisor=100;
  }});
  const host = startArena(arena);
  t.after(()=>host.close());
  const state=runTicks(host,1), m=state.mobs[0], plan=arena.boss;
  plan.spells={'114/1':rule,'100/2':{id:100,x:130,time:30,interval:40,mpCon:5,tracks:{}}};
  plan.templates[m.templateId].info.skills=[{action:1,skill:114,level:1,effectAfter:0}];
  m.hp=227701;
  assert.equal(availableSpells(state,plan,m,m).length,0);
  m.hp--;
  assert.equal(availableSpells(state,plan,m,m).length,1);
  const pending={...m,key:'pending',hp:5000,detonating:true};
  state.mobs.push(pending);
  m.hp=m.maxHP-1;
  queueSpell(state,plan,m,{key:'114/1',after:0});
  finishSpells(state,arena,m);
  assert.equal(m.hp,230000);
  assert.equal(pending.hp,5000);
  const cursor = state.streams.control.cursor;
  queueSpell(state,plan,m,{key:'114/1',after:0});
  finishSpells(state,arena,m);
  assert.equal(state.streams.control.cursor,cursor);
  queueSpell(state,plan,m,{key:'100/2',after:0});
  finishSpells(state,arena,m);
  assert.equal(m.mp,5);
  assert.equal(m.buffs[100].value,130);
  assert.equal(m.buffs[100].until-state.time,30000);
  assert.equal(m.cooldowns['100/2']-state.time,40000);
  assert.equal(pending.buffs,undefined);
});

async function summonArena(count=4,points=4,after=100,clearOnStage=true) {
  const unit=fixedMonster('9900060',10000,30,850);
  const extra=Array.from({length:count},(_,i)=>({unit,
    slot:{...sequenceSlot('9900060',i,{initial:false,goal:false}),part:'summon',pool:'first'}}));
  const floor=records.get('map280030000').footholdCollisionPlan.segments
    .find(s=>s.x2-s.x1>=200 && s.y1===s.y2);
  const places=Array.from({length:points},(_,i)=>({x:floor.x1+10+i*35,y:floor.y1}));
  const rule={interval:7,mpCon:5,pool:'first',points:places,0:9900060,1:9900060,2:9900060,3:9900060};
  const caster=casterInput({actionAfter:null,interval:20,skills:[{skill:200,level:39,action:1,effectAfter:after}]});
  return sequenceArena({...caster,extra,event:{...caster.event,clearOnStage},levels:{'200/39':rule}});
}

test('T17 complete slot and supported point reservations survive movement, rejection and death',async t=>{
  for (const [slots,points] of [[3,4],[4,3],[4,4]]) {
    const arena=await summonArena(slots,points);
    const host=startArena(arena);
    t.after(()=>host.close());
    const state=runTicks(host,2), parent=state.mobs[0];
    if (slots<4 || points<4) {
      assert.equal(parent.mp,10);
      assert.equal(parent.cooldowns,undefined);
      assert.equal(parent.pendingSpell,undefined);
      continue;
    }
    assert.equal(parent.mp,5);
    const batch=parent.pendingSpell.batch;
    assert.equal(new Set(batch.rows.map(r=>r.point.key)).size,4);
    parent.worldX+=100;
    runTicks(host,4);
    const before=host.state;
    assert.throws(()=>host.publish({ticks:1,viewport},()=>{throw Error('reject batch');}),/reject batch/);
    assert.equal(host.state,before);
    const ready=runTicks(host,1);
    assert.deepEqual(ready.mobs.slice(3).map(m=>m.worldX),batch.rows.map(r=>r.point.worldX));
    assert.ok(ready.mobs.slice(3).every(m=>m.spawnedAt===ready.time && !m.elapsedMs));
    const owner=ready.mobs[0];
    settle(ready,attackInput(owner.key,owner.spawnedAt,999),arena);
    assert.ok(ready.mobs.slice(3).every(m=>m.retired));
    settle(state,attackInput(parent.key,parent.spawnedAt,999),arena);
    assert.equal(parent.pendingSpell,undefined);
    assert.equal(parent.mp,5);
  }
});

import {checkProximity} from '../systems/boss-map/boss/detonation.mjs';
async function mineArena(proximity=true,delayMs=500) {
  const explosion={threshold:5000,delayMs,range:{lt:[-65,-100],rb:[65,0]},
    ...(proximity && {proximity:{x:28,y:24}})};
  const unit=fixedMonster('9900080',10000,28,proximity?850:800);
  return sequenceArena({event:{clearOnStage:true},extra:[{unit,
    slot:{...sequenceSlot('9900080',4,{initial:true,goal:false,explosion}),part:'summon'}}]});
}

test('T18 only complete requests trigger, positive HP exits are noncombat and have separate clocks',async t=>{
  for (const proximity of [true,false]) {
    const arena=await mineArena(proximity);
    for (const [damage,armed] of [[[4000,3000,3000],false],[[3000,3000,3000],true],[[4999],false],
      [[5000],true],[[5001],true],[[9999],true],[[10000],false],[[3000,3000],true]]) {
      const host=startArena(arena);
      t.after(()=>host.close());
      const state=runTicks(host,1), m=state.mobs[3];
      const hit = {...attackInput(m.key,m.spawnedAt,...damage),freezeMs:1000,punch:50,stun:{chance:100,durationMs:3000}};
      settle(state,hit,arena);
      assert.equal(!!m.detonating,armed);
      assert.ok(!m.push && !m.freezeMs && !m.stunnedUntil);
      assert.equal(state.streams.control,undefined);
      if (armed) {
        assert.equal(settle(state,attackInput(m.key,m.spawnedAt,4000),arena).targets.length,0);
        assert.equal(runTicks(host,24).pendingAreas.length,1);
        assert.equal(runTicks(host,1).releasedAreas.length,1);
        assert.equal(runTicks(host,1).releasedAreas.length,0);
        assert.ok(!host.state.boss.mobs[3].retired);
        assert.equal(runTicks(host,(proximity?43:40)-26).mobs[3].retired,true);
      }
    }
  }
});

test('T18 proximity starts after birth and respects both inclusive foot distances',async t=>{
  for (const enabled of [true,false]) {
    const arena=await mineArena(enabled);
    const host=startArena(arena);
    t.after(()=>host.close());
    const state=runTicks(host,1), m=state.mobs[3];
    const check=(x,y)=>checkProximity(state,arena,{worldX:m.worldX+x,worldY:m.worldY+y});
    check(0,0);
    state.time+=20;
    check(29,24);
    check(28,25);
    assert.equal(state.pendingAreas.length,0);
    check(28,24);
    check(0,0);
    assert.equal(state.pendingAreas.length,Number(enabled));
  }
});

test('T19 area hits survive source cleanup and rollback, only released events reach incoming',async t=>{
  for (const delay of [400,500,600]) for (const early of [true,false]) {
    const arena=await mineArena(true,delay);
    const host=startArena(arena);
    t.after(()=>host.close());
    const born=runTicks(host,30),mine=born.mobs[3];
    const {worldX,worldY}=host.state.movement;
    Object.assign(mine,{worldX:worldX+20,worldY});
    const pending=runTicks(host,1);
    assert.equal(pending.pendingAreas.length,1);
    const state=runTicks(host,delay/20-1);
    const parent=state.mobs[0];
    if (early) settle(state,attackInput(parent.key,parent.spawnedAt,999),arena);
    const before=host.state;
    assert.throws(()=>host.publish({ticks:1,viewport},()=>{throw Error('reject area');}),/reject area/);
    assert.equal(host.state,before);
    const released=runTicks(host,1);
    assert.equal(released.releasedAreas.length,early?0:1);
    if (!early) {
      assert.equal(host.state.incoming.numbers[0].outcome.sourceKind,'area');
      assert.equal(host.state.incoming.protectionRemainingMs,1480);
      assert.equal(host.state.movement.velocityX,-270);
    }
    runTicks(host,1);
    assert.equal(host.state.incoming.resultRandom.cursor,early?0:1);
  }
});

import {preflightField} from '../systems/boss-map/travel.mjs';

async function preparedArena({duplicate=false,ground=false,skills=[],levels,interval=20}={}) {
  const setup=casterInput({skills,interval});
  return sequenceArena({...setup,levels,modify:(units,slots)=>{
    setup.modify(units,slots);
    const unit=units[0];
    const {attacks,actions,templateId}=unit.source;
    const frame=(action,index)=>({...actions.stand[0],key:'mob/'+templateId+'/'+action+'/'+index,delay:100});
    for (const name of ['attack1','attack2']) {
      actions[name]=[frame(name,0),frame(name,1)];
      attacks[name]={...attacks.attack1,effect:[frame(name+'/effect',0),frame(name+'/effect',1)]};
    }
    unit.onDemand=['attack1','attack2'];
    if (ground) Object.assign(slots[0].capabilities,{motion:'ground',speed:60});
    if (duplicate) slots.push(sequenceSlot(templateId,3,{goal:false,initial:true,cast:false}));
  }});
}

test('T20 shared template slots cannot mutate deferred clips or leak private keys into entry',async()=>{
  for (const ground of [true,false]) {
    const arena=await preparedArena({duplicate:true,ground});
    const plan=arena.boss;
    const keys=value=>new Set(collectRenderResources(value).map(r=>r.resource.key));
    const preview=keys(preflightField(arena)), first=keys(arena.root);
    const group=plan.onDemand['9900020'].attack1;
    assert.equal(group.body.frames.length,2);
    assert.equal(group.effect.frames.length,2);
    for (const slot of [plan.slots[0],plan.slots[3]]) {
      const body=arena.root.children.find(n=>n.key===slot.key).children[0];
      assert.deepEqual(Object.keys(body.data.actions),['stand','die1']);
      assert.ok(slot.effects['attack1:effect']);
    }
    for (const key of keys(group)) {
      if (key.endsWith('effect/0')) continue; // the explicit hidden placeholder
      assert.equal(first.has(key),false,key);
      assert.equal(preview.has(key),false,key);
    }
  }
});

test('T21 plans consume one result, retry a different group and stop only after actual failures',async t=>{
  const arena = await preparedArena();
  for (const mode of ['reselect','fail','lost','stale','ready']) {
    const host=startArena(arena);
    t.after(()=>host.close());
    const plan=arena.boss;
    const first=runTicks(host,2);
    const a=requestedAction(plan,first);
    assert.equal(a.name,'attack1');
    assert.equal(first.mobs[0].mp,10);
    const answer=(token,ready,ticks=1,render=()=>{})=>host.publish({ticks,viewport,readyAction:{token,ready}},render).boss;
    assert.equal(requestedAction(plan,answer(a.token,true,0)).token,a.token);
    assert.equal(requestedAction(plan,answer(a.token,'false')).token,a.token);
    if (mode==='lost' || mode==='stale') host.state.boss.mobs[0].mp=0;
    if (mode==='ready') {
      const original=host.state;
      assert.throws(()=>answer(a.token,true,1,()=>{throw Error('reject plan');}),/reject plan/);
      assert.equal(host.state,original);
      const success=answer(a.token,true);
      assert.equal(success.mobs[0].mp,5);
      assert.equal(success.mobs[0].castSerial,1);
      assert.equal(requestedAction(plan,success).token,a.token);
      assert.equal(preloadPatch(arena,first,success),null);
      continue;
    }
    const next=answer(a.token,mode==='stale');
    assert.equal(next.mobs[0].castSerial,0);
    if (mode==='lost'||mode==='stale') {
      assert.equal(!!next.mobs[0].stopped,false);
      assert.equal(requestedAction(plan,next),null);
      next.mobs[0].mp=10;
      assert.equal(next.mobs[0].triedFirst,true);
      const renewed=requestedAction(plan,runTicks(host,1));
      assert.notEqual(renewed.token,a.token);
      assert.equal(answer(a.token,true).mobs[0].castSerial,0);
      continue;
    }
    const b=requestedAction(plan,next);
    assert.equal(b.name,'attack2');
    assert.notEqual(b.token,a.token);
    assert.equal(answer(a.token,true).mobs[0].castSerial,0);
    const done=answer(b.token,mode==='reselect');
    assert.equal(done.mobs[0].castSerial,Number(mode==='reselect'));
    if (mode==='fail') {
      assert.equal(done.mobs[0].stopped,true);
      assert.deepEqual(done.mobs[0].lastRound.failed,['attack1','attack2']);
      assert.equal(runTicks(host,130).mobs[0].mp,10);
      assert.equal(requestedAction(plan,host.state.boss),null);
    }
  }
});

function effectSample(key,delay=100) {
  return [{width:28,height:20,origin:[14,20],delay,key,sha256:'c'.repeat(64)}];
}
test('T23 one visible committed flash at either edge of an eight tick publication',async t=>{
  for (const due of [20,160]) {
    const level = {interval:1,prop:100,affectedPos:2,visuals:{affected:effectSample('mob/127001/affected/0')}};
    const arena=await sequenceArena({levels:{'127/1':level}});
    const host=startArena(arena);
    t.after(()=>host.close());
    runTicks(host,30);
    prepareDispel(host,due);
    const key = arena.boss.tracks['127/1:affected'];
    const node=()=>host.state.root.children.find(n=>n.key===key);
    const prior=host.state;
    assert.throws(()=>host.publish({ticks:8,viewport},()=>{throw Error('reject flash');}),/reject flash/);
    assert.equal(host.state,prior);
    runTicks(host,8);
    assert.equal(node().attrs.visible,'true');
    assert.equal(arena.boss.spells['127/1'].tracks.affected.pos,2);
    assert.ok(Number(node().attrs['world-y'])<host.state.movement.worldY);
    assert.equal(validateFieldTree(host.state.root).ok,true);
    runTicks(host,5);
    assert.equal(node().attrs.visible,'false');
  }
});

test('T23 eight points sharing one variant have independent positions and visual draws',async t=>{
  const setup=casterInput({interval:20});
  const arena=await sequenceArena({...setup,modify:(units,slots)=>{
    setup.modify(units,slots);
    units[0].additional={attack1:{after:20,tracks:[effectSample('mob/9900020/effect/0')],
      points:Array.from({length:8},(_,i)=>({x:-280+50*i,y:-213}))}};
  }});
  const host=startArena(arena);
  t.after(()=>host.close());
  const state=runTicks(host,3);
  const fx=host.state.root.children.filter(n=>Object.values(arena.boss.tracks).includes(n.key));
  assert.equal(new Set(fx.filter(n=>n.attrs.visible==='true').map(n=>n.attrs['world-x'])).size,8);
  assert.equal(state.streams.visual.cursor,8);
  assert.equal(state.streams.damage,undefined);
});

test('T24 sequence clock, transition cover, track intent and current life use committed ticks',async t=>{
  const arena=await sequenceArena({spawnMs:3700,event:{title:'挑战',music:field.music}});
  const host=startArena(arena);
  t.after(()=>host.close());
  const wait=runTicks(host,100);
  assert.equal(wait.musicIntent,undefined);
  assert.equal(altarStatus(arena.boss,wait).elapsed,2);
  assert.equal(bossHudTransition(arena,true).attrs.set.departing,'true');
  runTicks(host,84);
  assert.throws(()=>host.publish({viewport,ticks:8},()=>{throw Error('reject music');}),/reject music/);
  assert.equal(host.state.boss.musicIntent,undefined);
  const active=runTicks(host,8);
  assert.equal(active.musicIntent.at,3700);
  assert.equal(altarStatus(arena.boss,active).hp,100);
  assert.equal(runTicks(host,8).musicIntent.serial,1);
});

test('T25 eight slots plus Chief Bandit admit 42+1 damage numbers and reject 44',async()=>{
  const arena=emptyTestArena();
  const unit=fixedMonster('9900098',10000,24,60);
  const slots=Array.from({length:8},(_,n)=>sequenceSlot(unit.source.templateId,n,{initial:true}));
  await addEncounter(arena,{kind:'formation'},[unit],slots,{min:100,max:100});
  const configured=configureEncounter(arena,{loadout:'chief-bandit'});
  const bound=bindScene(configured,88);
  const host=startArena(bound);
  try {
    runTicks(host,1);
    const {root}=host.state;
    const numbers=root.children.filter(n=>n.tag==='ms-damage-number');
    assert.equal(numbers.length,43);
    assert.equal(validateFieldTree(root).ok,true);
    const extra={...numbers[0],key:'damage:above-capacity'};
    const invalid=validateFieldTree({...root,children:[...root.children,extra]});
    assert.equal(invalid.ok,false);
    assert.match(invalid.detail,/capacity/);
  } finally {host.close();}
});

test('T26 Chief Bandit can safely kill or trigger one mine, cannot retarget the exit or a closed frame',async t=>{
  const {value:preset}=await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  for (const lethal of [true,false]) {
    const source=await mineArena();
    const arena=equipLoadout(configureEncounter(source,{loadout:'chief-bandit'}),preset);
    const host=startArena(arena);
    t.after(()=>host.close());
    const state=runTicks(host,1);
    const mine=state.mobs[3];
    const amount=lethal?2000:1000;
    const hit={...attackInput(mine.key,mine.spawnedAt,...Array(6).fill(amount)),id:'4201005'};
    const result=settle(state,hit,arena);
    assert.equal(result.targets.length,1);
    assert.equal(!!mine.detonating,!lethal);
    assert.equal(settle(state,hit,arena).targets.length,0);
    const first=state.mobs[0];
    first.body=null;
    assert.deepEqual(receivers(state,arena.boss).receivers,[]);
  }
});

function comparePublications(make,rows,rejections) {
  const reference=replay(make,rows,{limit:1});
  for (const rejectAt of [undefined,...rejections]) {
    const actual=replay(make,rows,{rejectAt});
    for (const key of ['final','requests','sounds']) assert.deepEqual(actual[key],reference[key]);
  }
  return reference;
}

function emptyFrame(unit,openFor,closedFor) {
  const [open,closed]=unit.source.actions.stand;
  open.delay=openFor;
  closed.delay=closedFor;
  delete closed.lt;
  delete closed.rb;
  unit.allow={empty:['stand/1']};
}

test('T27 birth, West and North share one publication, a closing frame loses the lock but not the reserved blasts',async t=>{
  const {value:preset}=await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  for (const cleanse of [false,true]) {
    const source=await sequenceArena({spawnMs:1000,settings:{loadout:'chief-bandit'},
      modify:([unit])=>emptyFrame(unit,580,500)});
    const arena=equipLoadout(source,preset);
    const make=()=>{
      const host=startArena(arena);
      runTicks(host,49);
      const {movement,boss,skills,drops}=host.state;
      assert.ok(movement.grounded);
      const {worldX,worldY,layer,platform}=movement;
      const source={x:worldX-10,y:worldY};
      Object.assign(arena.boss.slots[0],{x:worldX-32,y:worldY});
      const item={art:'09000000',mode:2,ground:{...source,layer,platform}};
      host.state.drops=replayDrops(drops,[],{source,items:[...Array(22).fill(item),{...item,owner:'other'}]});
      Object.assign(host.state.drops.items[21],{state:'reserved',explodeAt:8000,variant:0});
      skills.pickpocketMs=5000;
      if (cleanse) boss.ailments=[{kind:'seal',since:0,removable:1000,until:2000,binding:'120/3'}];
      return host;
    };
    const rows=[{ticks:1,held:['left'],presses:['north','west']},{ticks:29},{ticks:1},{ticks:1},{ticks:1}];
    const {trace,requests,final,sounds}=comparePublications(make,rows,[0,30,32]);
    const first=trace[0].state;
    assert.equal(first.cast.locked.length,1);
    assert.equal(first.cast.locked[0].key,first.boss.mobs[0].key);
    assert.equal(first.boss.ailments.length,0);
    assert.equal(first.drops.items[0].state,cleanse?'reserved':'collecting');
    assert.equal(first.drops.items[20].state,cleanse?'grounded':'reserved');
    assert.equal(first.drops.items[22].state,'grounded');
    assert.equal(first.drops.items.filter(d=>d.state==='reserved').length,21);
    assert.deepEqual(requests.map(r=>[r.id,r.targets]),[['4211006',[]]]);
    assert.equal(final.boss.mobs[0].hp,100);
    assert.equal(final.boss.numbers.filter(Boolean).length,0);
    assert.equal(final.drops.items.filter(d=>d.state==='exploding').length,20);
    assert.deepEqual(sounds.map(s=>s.data.clip),[...(cleanse?[]:['PickUpItem']),'4211006','hit4211006']);
    t.diagnostic(JSON.stringify({cleanse,blastSeed:final.drops.blastSeed,key:first.cast.locked[0].key}));
  }
});

test('T27 Savage Blow counts original positive lines on lethal or armed targets only, with no second award',async t=>{
  const {value:preset}=await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  preset.set.pickpocket.prop=100;
  const source=await mineArena(false);
  const arena=equipLoadout(configureEncounter(source,{loadout:'chief-bandit'}),preset);
  for (const kind of ['lethal','armed','immune','stale']) {
    const make=()=>{
      const host=startArena(arena);
      const state=runTicks(host,49), mine=state.mobs[3];
      const {worldX,worldY}=host.state.movement;
      Object.assign(mine,{worldX:worldX-55,worldY,hp:kind==='lethal'?1:16000});
      if (kind==='immune') mine.immunity={id:140,until:5000};
      host.state.skills.pickpocketMs=5000;
      runTicks(host,1);
      host.publish({viewport,ticks:1,held:['left'],presses:['rightBumper']},()=>{});
      assert.equal(host.state.skills.activeCast.locked[0].key,mine.key);
      if (kind==='stale') {
        const m=host.state.boss.mobs[3];
        activateSlot(host.state.boss,arena.boss,3,m).spawnedAt=m.spawnedAt;
      }
      return host;
    };
    const {final,requests}=comparePublications(make,[{ticks:6},{ticks:8},{ticks:6}],[6]);
    const positive=['lethal','armed'].includes(kind);
    assert.equal(requests.length,1);
    assert.equal(final.drops.serial,positive?6:0);
    assert.equal(!!final.boss.mobs[3].detonating,kind==='armed');
    assert.equal(requests[0].targets.length,kind==='stale'?0:1);
    const {chanceSeed,artSeed,scatterSeed}=final.drops;
    assert.equal(chanceSeed!==undefined,positive);
    t.diagnostic(JSON.stringify({kind,chanceSeed,artSeed,scatterSeed}));
  }
});

test('T27 locked Fire Poison projectile crosses a shell, terminates on replacement and cannot refresh poison inside',async()=>{
  const {value:preset}=await content.record(null,'struct.BossBattleLoadouts','fire-poison');
  const spell=preset.set.definitions['2111006'];
  const player={worldX:0,worldY:0,facing:'right',grounded:true,simulationTimeMs:0,contact:{footholdId:1}};
  const arena=await sequenceArena();
  const plan=arena.boss, slot=plan.slots[0];
  for (const mode of ['closed','reopen','replaced','retired']) {
    const state={time:20,seed:42,streams:{},mobs:[createMonster({...slot,x:240,y:0},plan.templates[slot.templateId],20,plan.event)]};
    const first=state.mobs[0], body=first.body;
    const requests=[];
    let skills=admitSkill(initialSkills(),spell,player,0,receivers(state,plan).receivers);
    assert.ok(skills.activeCast.projectileLock);
    for (let at=20;at<=1200;at+=20) {
      if (at===680) first.body=null;
      if (at===700 && mode==='replaced') activateSlot(state,plan,0,first);
      if (at===700 && mode==='retired') first.retired=true;
      if (at===740 && mode==='reopen') first.body=body;
      skills=stepSkills(skills,{...player,simulationTimeMs:at-20},arena.sceneEpoch,20,requests,receivers(state,plan));
      if (at===680) assert.equal(skills.projectile.lock.key,first.key);
    }
    const success=mode==='reopen';
    assert.equal(requests.flatMap(r=>r.targets).length,Number(success));
    assert.equal(!!state.streams.damage,success);
    assert.ok(!skills.projectile);
  }
  const target={key:'life',spawnedAt:20,body:{left:0,right:32,top:-40,bottom:0}};
  const impact={id:'2111006',serial:1,key:target.key,spawnedAt:20,spec:{chance:100,durationMs:20000}};
  for (const closed of [5100,760,21000]) {
    let step=tickAreas(null,{receivers:[target],impacts:[impact]});
    for (let at=20;at<=closed;at+=20) {
      step=tickAreas(step.state,{receivers:[{...target,invincible:true}],impacts:[impact]});
      assert.equal(step.pulses.length,0);
    }
    assert.equal(step.state?.statuses[0]?.remainingMs,closed>20000?undefined:20000-closed);
    const due=Math.ceil(closed/1000)*1000;
    for (let at=closed+20;at<=due;at+=20) {
      step=tickAreas(step.state,{receivers:[target]});
      assert.equal(step.pulses.length,Number(at===due));
    }
  }
});

test('T27 additional effects survive a rejected cast exactly once and expire without any active spells',async()=>{
  const setup=casterInput({interval:20});
  const variant=async count=>sequenceArena({...setup,modify:(units,slots)=>{
    setup.modify(units,slots);
    if (count) units[0].additional={attack1:{after:20,
      tracks:Array.from({length:count},(_,i)=>effectSample('mob/9900020/effect/'+i)),
      points:Array.from({length:8},(_,i)=>({x:-280+50*i,y:-213}))}};
  }});
  const inputs=[{ticks:1},{ticks:1},{ticks:1},{ticks:7}];
  const traces=[];
  for (const count of [0,1,5]) {
    const arena=await variant(count);
    const trace=comparePublications(()=>startArena(arena),inputs,[1]);
    const {final,requests,sounds}=trace;
    assert.equal(trace.trace[1].state.boss.visuals.length,count?8:0);
    assert.equal(final.boss.visuals.length,0);
    const {visual,...streams}=final.boss.streams;
    traces.push({streams,requests,sounds,actors:final.boss.mobs,player:final.movement});
  }
  assert.deepEqual(traces[0],traces[1]);
  assert.deepEqual(traces[1],traces[2]);
});

test('T27 simultaneous goal and mine damage settles in either order before retiring the pool',async t=>{
  const arena=await mineArena(false);
  for (const reverse of [true,false]) {
    const host=startArena(arena);
    t.after(()=>host.close());
    const state=runTicks(host,1), parent=state.mobs[0],mine=state.mobs[3];
    const targets=[...attackInput(parent.key,parent.spawnedAt,100).targets,
      ...attackInput(mine.key,mine.spawnedAt,3000,3000).targets];
    parent.pendingSpell={key:'200/39',due:state.time};
    const result=settle(state,{id:'1311001',serial:1,targets:reverse?targets.reverse():targets},arena);
    assert.equal(result.targets.length,2);
    assert.equal(state.phase,'dying');
    assert.equal(parent.pendingSpell,undefined);
    assert.ok(mine.retired);
    assert.deepEqual(state.pendingAreas,[]);
    assert.equal(settle(state,attackInput(mine.key,mine.spawnedAt,4000),arena).targets.length,0);
    assert.equal(state.numbers.filter(Boolean).length,3);
  }
});

test('T27 the 480 ms clear cancels the marker, the 500 ms clear cannot retract the released hit',async()=>{
  const {value:preset}=await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  const explosion={threshold:5000,delayMs:500,range:{lt:[-65,-100],rb:[65,0]},
    marker:effectSample('mob/9900081/marker/0')};
  const unit=fixedMonster('9900081',10000,28,850);
  const source=await sequenceArena({event:{clearOnStage:true},extra:[{unit,
    slot:{...sequenceSlot('9900081',4,{initial:true,goal:false,explosion}),part:'summon'}}]});
  const arena=equipLoadout(configureEncounter(source,{loadout:'chief-bandit'}),preset);
  for (const age of [480,500]) for (const escape of [false,true]) {
    const make=()=>{
      const host=startArena(arena);
      const boss=runTicks(host,49);
      const {worldX,worldY}=host.state.movement;
      Object.assign(boss.mobs[0],{worldX:worldX+25,worldY});
      const mine=boss.mobs[3];
      Object.assign(mine,{worldX:worldX+(escape?160:20),worldY});
      host.state.skills.pickpocketMs=5000;
      host.state.skills.darkSightMs=3000;
      const ground={x:worldX+15,y:worldY,layer:5,platform:0};
      host.state.drops=replayDrops(host.state.drops,[],{source:ground,items:[{art:'09000000',mode:2,ground}]});
      runTicks(host,6+(500-age)/20,['north']);
      const state=host.state.boss;
      const first=attackInput(mine.key,mine.spawnedAt,3000,3000);
      assert.equal(settle(state,first,arena).targets.length,1);
      assert.equal(settle(state,attackInput(mine.key,mine.spawnedAt,4000),arena).targets.length,0);
      runTicks(host,age/20-1);
      const marker=host.state.root.children.find(n=>n.key===arena.boss.tracks['area:3']);
      assert.equal(marker.attrs.visible,'true');
      assert.equal(Number(marker.attrs['world-x']),Math.round(mine.worldX));
      return host;
    };
    const reference=comparePublications(make,[{ticks:0},{ticks:1},{ticks:1},{ticks:1}],[0,1]);
    const released=reference.trace[1].state;
    assert.equal(released.boss.phase,'dying');
    assert.equal(released.boss.pendingAreas.length,0);
    assert.equal(released.boss.releasedAreas.length,Number(age===500));
    const hit=age===500&&!escape;
    assert.equal(released.incoming.resultRandom.cursor,Number(hit));
    assert.equal(reference.final.incoming.resultRandom.cursor,Number(hit));
    if (hit) {
      assert.equal(released.incoming.protectionRemainingMs,1480);
      assert.equal(released.movement.velocityX,-270);
      assert.equal(released.incoming.numbers[0].outcome.sourceKind,'area');
    }
    assert.equal(reference.final.drops.items[0].state,'exploding');
    assert.equal(reference.sounds.filter(s=>s.data.clip==='hit4211006').length,1);
  }
});

test('T27 source catalog covers markers and extra spell visuals even without any cast bindings',async()=>{
  const a=emptyTestArena();
  const unit=fixedMonster('9900099',10000,28,850);
  const id=unit.source.templateId;
  const event={kind:'sequence',sequence:[id],spawnMs:20};
  const marker=effectSample('mob/9900099/unknown/0');
  const explosion={threshold:5000,delayMs:500,range:{lt:[-65,-100],rb:[65,0]},marker};
  const slot=sequenceSlot(id,0,{explosion});
  const args=[event,[unit],[slot],{min:1,max:1},[],{catalog:sourceCatalog([unit]),first:id}];
  await assert.rejects(addEncounter(a,...args),/area:0.*unknown or mismatched image/);
  const levels={'127/1':{prop:100,interval:1,visuals:{affected:marker}}};
  await assert.rejects(addEncounter(emptyTestArena(),event,[unit],[sequenceSlot(id,0)],{min:1,max:1},[],
    {catalog:sourceCatalog([unit]),first:id,levels}),/127\/1:affected.*unknown or mismatched image/);
});

test('T27 released area audio reflects the original placement and point even after reuse, missing cues are silent',()=>{
  const area={areaId:'slot:life2:area3',sourcePlacementId:'slot',sourcePoint:{worldX:0,worldY:0},
    templateId:'500',hitSound:'CharDam1'};
  const boss={releasedAreas:[area],mobs:[{key:'slot:life3',templateId:'501',worldX:1000,worldY:0}]};
  const outcome={kind:'damage',sourceKind:'area',amount:200,areaId:area.areaId};
  const field={boss:{templates:{500:{sounds:{}}}}};
  assert.equal(incomingSound(field,boss,outcome,area.sourcePoint),undefined);
  field.boss.templates[500].sounds.CharDam1={};
  const cue=incomingSound(field,boss,outcome,area.sourcePoint);
  assert.equal(cue.targetKey,'audio:player:slot');
  assert.ok(cue.data.eventId.endsWith(area.areaId));
  assert.equal(cue.data.volume,1);
  assert.equal(incomingSound(field,boss,{...outcome,kind:'miss',amount:0},area.sourcePoint),undefined);
});

import {stepDrops as advanceSharedDrops} from '../../../src/simulation/drops/field-drops.mjs';
test('T27 synthetic load keeps 30 bomb rows, two six-line blows, one incoming hit and 531 drops separate',async t=>{
  const {value:preset}=await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  const raw=emptyTestArena(), unit=fixedMonster('9900098',100000,24,60);
  const slots=Array.from({length:8},(_,n)=>sequenceSlot(unit.source.templateId,n,{initial:true,contact:n===7}));
  await addEncounter(raw,{kind:'formation'},[unit],slots,{min:100,max:100});
  const arena=bindScene(equipLoadout(configureEncounter(raw,{loadout:'chief-bandit'}),preset),88);
  const host=startArena(arena);
  t.after(()=>host.close());
  const boss=runTicks(host,49);
  const {worldX:x,worldY:y,layer,platform}=host.state.movement;
  const ground={x,y,layer,platform};
  let drops=host.state.drops;
  for (let i=0;i<9;i++) {
    drops=replayDrops(drops,[],{source:ground,items:Array.from({length:59},(_,j)=>({
      art:'0900000'+j%4,ground:{...ground,x:x+j%10},mode:2}))});
    if (i<8) drops=advanceSharedDrops(drops,20000).field;
  }
  assert.equal(drops.items.length,531);
  host.state.drops=drops;
  Object.assign(boss.mobs[7],{worldX:x-10,worldY:y});
  const strike=(id,serial,mobs,lines)=>settle(boss,{id,serial,targets:mobs.map(m=>({
    key:m.key,spawnedAt:m.spawnedAt,hit:true,damage:Array(lines).fill(100)}))},arena);
  strike('4211006',1,boss.mobs.slice(0,6),15);
  strike('4201005',2,[boss.mobs[6]],6);
  strike('4201005',3,[boss.mobs[7]],6);
  assert.equal(boss.mobs.reduce((sum,m)=>sum+100000-m.hp,0),10200);
  assert.equal(new Set(boss.numbers.map(row=>row.data.presentation.eventId)).size,42);
  const samples=[];
  const publish=(ticks,presses=[])=>{
    const start=performance.now();
    const state=host.publish({ticks,viewport,presses},(_,root)=>{
      const valid=validateFieldTree(root);
      assert.ok(valid.ok,valid.detail);
    });
    samples.push(performance.now()-start);
    return state;
  };
  // Pick before the contact impulse carries the player away from the pile.
  const first=publish(1,['west']);
  assert.equal(first.drops.items.filter(d=>d.state==='collecting').length,1);
  assert.equal(first.incoming.resultRandom.cursor,1);
  for (let i=0;i<5;i++) publish(6);
  const {root}=host.state;
  assert.equal(root.children.filter(n=>n.tag==='ms-damage-number' && n.attrs.visible==='true').length,43);
  assert.equal(root.children.filter(n=>n.key.startsWith('drop:e')).length,531);
  assert.equal(host.state.drops.items.filter(d=>d.state==='collecting').length,1);
  for (let i=0;i<5;i++) publish(8);
  assert.equal(host.state.drops.items.length,530);
  host.state.drops=advanceSharedDrops(host.state.drops,180000-host.state.drops.timeMs-20).field;
  assert.equal(publish(1).drops.items.length,472);
  // Skip only quiet time. Each expiry must run inside the host publication
  // so the candidate tree still has the previous batch to remove.
  for (let left=7;left>=0;left--) {
    host.state.drops=advanceSharedDrops(host.state.drops,19980).field;
    assert.equal(publish(1).drops.items.length,59*left);
  }
  const clean=publish(0);
  assert.equal(clean.drops.items.length,0);
  assert.equal(clean.root.children.filter(n=>n.key.startsWith('drop:e')).length,0);
  t.diagnostic(JSON.stringify({nodes:root.children.length,after:clean.root.children.length,
    peakMs:Math.max(...samples),meanMs:samples.reduce((sum,n)=>sum+n,0)/samples.length}));
});

test('T27 four caster-only icons coexist, disappear by life and expire independently of damage',async t=>{
  const unit=fixedMonster('9900097',10000,24,60);
  const extra=Array.from({length:4},(_,i)=>({unit,slot:{...sequenceSlot(unit.source.templateId,i+4,
    {initial:true,goal:false}),part:'summon'}}));
  const levels={'100/2':{x:130,time:30,mpCon:5,interval:40,visuals:{mob:effectSample('mob/100002/icon/0')}}};
  const arena=await sequenceArena({extra,levels});
  const host=startArena(arena);
  t.after(()=>host.close());
  const boss=runTicks(host,1);
  for (const m of boss.mobs.slice(3)) queueSpell(boss,arena.boss,m,{key:'100/2',after:0});
  const icons=()=>host.state.root.children.filter(n=>n.key.includes('100/2:mob:') && n.attrs.visible==='true');
  const state=runTicks(host,1);
  assert.equal(new Set(icons().map(n=>n.attrs['world-x'])).size,4);
  assert.equal(state.mobs[0].buffs,undefined);
  assert.ok(state.mobs.slice(3).every(m=>m.buffs[100].value===130 && m.mp===5));
  const first=state.mobs[3];
  settle(state,attackInput(first.key,first.spawnedAt,10000),arena);
  runTicks(host,1);
  assert.equal(icons().length,3);
  runTicks(host,1498);
  assert.equal(icons().length,3);
  runTicks(host,1);
  assert.equal(icons().length,0);
  assert.ok(validateFieldTree(host.state.root).ok);
});

test('T27 original 850 ms empty frame does not cancel a 900 ms attack, but arming on release does',async t=>{
  for (const armed of [false,true]) {
    const setup=casterInput({interval:20,actionAfter:900});
    const arena=await sequenceArena({...setup,modify:(units,slots)=>{
      setup.modify(units,slots);
      const unit=units[0];
      unit.source.info.maxHP=10000;
      const [frame]=unit.source.actions.attack1;
      const {lt,rb,...empty}=frame;
      unit.source.actions.attack1=[{...frame,delay:850},{...empty,delay:150}];
      unit.allow={empty:['attack1/1']};
      slots[0].capabilities.explosion={threshold:5000,delayMs:500,range:{lt:[-65,-100],rb:[65,0]},
        proximity:{x:28,y:24}};
    }});
    const host=startArena(arena);
    t.after(()=>host.close());
    assert.ok(runTicks(host,44).mobs[0].body);
    const noBox=runTicks(host,1);
    assert.equal(noBox.mobs[0].elapsedMs,860);
    assert.equal(noBox.mobs[0].body,null);
    const m=runTicks(host,1).mobs[0];
    if (armed) Object.assign(m,{worldX:host.state.movement.worldX,worldY:host.state.movement.worldY});
    const released=runTicks(host,1);
    assert.equal(!!released.mobs[0].detonating,armed);
    assert.equal(released.hits,Number(!armed));
  }
});

test('T27 two-item clock at 980 ms, exact cleanse, natural expiry and expiring Pickpocket uses the same west edge once',async()=>{
  const {value:preset}=await content.record(null,'struct.BossBattleLoadouts','chief-bandit');
  const arena=equipLoadout(await sequenceArena({spawnMs:3000}),preset);
  for (const [before,until,pocket,reserved,collected,skill] of [
    [48,2000,5000,0,1,null],[49,2000,5000,2,0,'4211006'],[49,1000,5000,1,1,'4211006'],
    [49,0,20,0,1,'4211003'],[49,0,40,1,1,'4211006'],
  ]) {
    const make=()=>{
      const host=startArena(arena);
      const boss=runTicks(host,before);
      const {worldX:x,worldY:y,layer,platform}=host.state.movement;
      const ground={x:x+4,y,layer,platform};
      host.state.drops=replayDrops(host.state.drops,[],{source:ground,items:Array(2).fill({art:'09000000',mode:2,ground})});
      host.state.skills.pickpocketMs=pocket;
      if (until) boss.ailments=[{kind:'seal',binding:'120/3',since:0,removable:1000,until}];
      return host;
    };
    const {final}=comparePublications(make,[{ticks:1,presses:['west','north']},{ticks:2,held:['west']}],[0]);
    assert.equal(final.drops.items.filter(d=>d.state==='reserved').length,reserved);
    assert.equal(final.drops.items.filter(d=>d.state==='collecting').length,collected);
    assert.equal(final.cast?.id??null,skill);
    assert.equal(final.boss.ailments.length,Number(before===48));
  }
});

test('T27 slow affects active air steering and climb but preserves gravity and the rope jump impulse',t=>{
  const {footholdCollisionPlan:floor,ropeCollisionPlan:ropes,movementConfig:base}=records.get('map230040420');
  const start=createMovementStateForMap({worldX:93,worldY:168,layer:4,platform:0,segments:floor.segments});
  const rope=ropes.segments[0];
  const climb={...start,mode:'climb',contact:null,grounded:false,worldX:rope.x,worldY:(rope.y1+rope.y2)/2,ropeContact:rope};
  const air={...climb,mode:'fall',worldY:climb.worldY-10,ropeContact:null,velocityY:-100,velocityX:0};
  const slow=applyAilment([], 'slow',0,10000,1000,0.8);
  const step=(m,buttons,jumpPressed=false)=>[0,10000].map(ms=>stepMovementForMap(m,
    movementIntentFromHeldForState(buttons),floor,ropes,base,null,{...ailmentPolicy(slow,ms),jumpPressed}));
  const [up,normal]=step(climb,['up']);
  assert.ok(Math.abs((climb.worldY-up.worldY)/(climb.worldY-normal.worldY)-0.8)<0.001);
  const [kick,free]=step(climb,['right','jump'],true);
  assert.equal(kick.velocityY,free.velocityY);
  assert.equal(kick.velocityX,free.velocityX);
  const [turn,fast]=step(air,['right']);
  assert.ok(turn.velocityX>0 && turn.velocityX<fast.velocityX);
  assert.equal(turn.velocityY,fast.velocityY);
  t.diagnostic(JSON.stringify({climb:[up.worldY-climb.worldY,normal.worldY-climb.worldY],
    jump:[kick.velocityX,kick.velocityY],air:[turn.velocityX,fast.velocityX]}));
});

test('T27 Brawler and Chief Bandit admit only the current frame and never replace an old lock',async t=>{
  for (const [role,button] of [['brawler','rightBumper'],['chief-bandit','rightBumper'],['chief-bandit','leftBumper']]) {
    const {value:preset}=await content.record(null,'struct.BossBattleLoadouts',role);
    const raw=await sequenceArena({spawnMs:1000,settings:{loadout:role},modify:([m])=>{
      m.source.info.maxHP=500000;
      emptyFrame(m,20,20);
    }});
    const arena=equipLoadout(raw,preset);
    // FH136 has a legal landing 200 px to the left on a different platform.
    if (button==='leftBumper') arena.portals=[{...arena.portals[0],x:462,y:-266}];
    for (const offset of [0,1,2]) {
      const host=startArena(arena);
      t.after(()=>host.close());
      runTicks(host,48);
      runTicks(host,1,role==='brawler'?['north']:[]);
      const {worldX,worldY}=host.state.movement;
      Object.assign(arena.boss.slots[0],{x:worldX-55,y:worldY});
      runTicks(host,offset);
      const state=host.publish({viewport,ticks:1,held:['left'],presses:[button]},()=>{});
      const cast=state.skills.activeCast;
      if (offset===1 && (role==='brawler'||button==='leftBumper')) {
        assert.equal(cast,null);
        continue;
      }
      assert.equal(cast?.facing,'left',[role,button,offset,worldX,worldY].join(' '));
      if (offset===1) {assert.deepEqual(cast.locked,[]);continue;}
      const target=state.boss.mobs[0];
      assert.equal(cast.locked[0].key,target.key);
      if (button==='leftBumper') {
        assert.ok(state.movement.worldX<worldX);
        runTicks(host,40);
        assert.equal(host.state.boss.mobs[0].stunnedUntil,undefined);
        assert.equal(host.state.boss.streams.control,undefined);
      } else {
        const hits=[];
        for (let n=0;n<(role==='brawler'?110:20);n++) {
          runTicks(host,1);
          for (const request of host.state.requests) {
            const current=host.state.boss.mobs[0];
            hits.push(request.targets.length);
            assert.equal(request.targets.length,Number(!!current.body));
          }
        }
        assert.equal(hits.length,role==='brawler'?6:1);
        if (role==='brawler') assert.ok(hits.includes(0)&&hits.includes(1));
      }
    }
  }
});

test('T27 post-dispel old skill ends across a batch, no held attack leaks through, foot limits are inclusive',async()=>{
  const arena=await dispelArena('brawler');
  for (const at of [740,760]) {
    const make=()=>{
      const host=startArena(arena);
      runTicks(host,48);
      runTicks(host,1,['north']);
      prepareDispel(host,at+20);
      runTicks(host,1);
      return host;
    };
    const rows=[{ticks:1,presses:['rightBumper']},{ticks:at/20-2,held:['rightBumper']},{ticks:1,held:['rightBumper']},
      {ticks:1,presses:['leftBumper']},{ticks:119-at/20,held:['leftBumper']},{ticks:8,held:['leftBumper']}];
    const result=comparePublications(make,rows,[at/20-1,120]);
    assert.equal(result.final.form,'normal');
    assert.equal(result.final.cast,null);
    assert.equal(result.final.repeatButton,null);
    assert.deepEqual(result.requests.map(r=>r.nodeIndex),[0,1,2,3,4,5]);
  }
  for (const [dx,dy] of [[300,120],[-300,-120],[301,120],[300,121]]) {
    const host=startArena(arena);
    try {
      runTicks(host,48);
      runTicks(host,1,['north']);
      prepareDispel(host,20,dx);
      host.state.boss.mobs[0].worldY+=dy;
      runTicks(host,1);
      assert.equal(host.state.skills.form==='normal',Math.abs(dx)<=300 && Math.abs(dy)<=120);
    } finally {host.close();}
  }
});

test('T27 HP recovery and hit reaction thresholds precede row grouping and remain independent of MP',async t=>{
  const arena=await sequenceArena({settings:{loadout:'chief-bandit'},modify:([unit],[slot])=>{
    Object.assign(unit.source.info,{maxHP:23000000,hpRecovery:10000,maxMP:2000000,mpRecovery:50000,pushed:10000});
    slot.capabilities.hpDivisor=100;
    unit.source.actions.hit1=[{...unit.source.actions.stand[0],delay:200}];
  }});
  for (const [damage,react] of [[[9999],false],[[10000],true],[Array(15).fill(4000),false],[[9999,10000],true]]) {
    const host=startArena(arena);
    t.after(()=>host.close());
    const m=runTicks(host,1).mobs[0];
    m.hp=229900;
    m.mp=1999999;
    const state=runTicks(host,250);
    assert.equal(state.mobs[0].hp,230000);
    assert.equal(state.mobs[0].mp,2000000);
    settle(state,{...attackInput(m.key,m.spawnedAt,...damage),id:'4211006'},arena);
    assert.equal(state.mobs[0].hp,230000-damage.reduce((sum,d)=>sum+d,0));
    assert.equal(state.mobs[0].action,react?'hit1':'stand');
  }
});

import {previewBatch} from '../systems/boss-map/boss/spells.mjs';
test('T27 pooled summon checks two groups sharing a pose, held slots, parent death and requalification',async t=>{
  const floor=records.get('map280030000').footholdCollisionPlan.segments.find(s=>s.x2-s.x1>=200 && s.y1===s.y2);
  const setup=casterInput({skills:[39,40].map(level=>({skill:200,level,action:1,effectAfter:0})),actionAfter:null,interval:20});
  const levels={},extra=[];
  for (const pool of [39,40]) {
    const id=String(9900100+pool);
    const unit=fixedMonster(id,10000,32,850);
    const points=Array.from({length:4},(_,i)=>({x:floor.x1+15+35*i,y:floor.y1}));
    levels['200/'+pool]={hp:95,interval:1,mpCon:5,pool:'pool'+pool,points,0:id,1:id,2:id,3:id};
    for (let i=0;i<4;i++) extra.push({unit,slot:{...sequenceSlot(id,i,{initial:false,goal:false}),
      part:'summon',pool:'pool'+pool}});
  }
  const arena=await sequenceArena({...setup,levels,extra,modify:(units,slots)=>{
    setup.modify(units,slots);
    units[0].source.info.maxHP=23000000;
    slots[0].capabilities.hpDivisor=100;
    units[0].onDemand=['skill1'];
  }});
  const plan=arena.boss;
  for (const mode of ['ready','failed','missing','killed']) {
    const host=startArena(arena);
    t.after(()=>host.close());
    const initial=runTicks(host,1),caster=initial.mobs[0];
    caster.hp=218501;
    assert.equal(availableSpells(initial,plan,caster,caster).length,0);
    caster.hp--;
    assert.equal(availableSpells(initial,plan,caster,caster).length,2);
    const waiting=runTicks(host,1);
    const a=requestedAction(plan,waiting);
    assert.equal(a.name,'skill1');
    assert.equal(waiting.mobs[0].pendingSpell,undefined);
    assert.equal(waiting.mobs[0].mp,10);
    const rule=plan.spells[a.key];
    const [saved]=rule.points;
    if (mode==='missing') rule.points.shift();
    const args={ticks:1,viewport,readyAction:{token:a.token,ready:mode!=='failed'}};
    try {
      assert.throws(()=>host.publish(args,()=>{throw Error('reject summon pose');}),/reject summon pose/);
      assert.equal(host.state.boss,waiting);
      const state=host.publish(args,()=>{}).boss;
      const owner=state.mobs[0];
      if (mode==='failed') {
        assert.equal(owner.stopped,true);
        assert.deepEqual(owner.lastRound.failed,['skill1']);
        assert.equal(owner.mp,10);
        continue;
      }
      if (mode==='missing') {
        assert.equal(owner.castSerial,0);
        assert.equal(owner.mp,10);
        assert.ok(!owner.stopped);
        const b=requestedAction(plan,state);
        assert.ok(owner.round.unavailable.some(row=>row.key===a.key && row.reason==='points'));
        assert.notEqual(b.key,a.key);
        assert.notEqual(b.token,a.token);
        continue;
      }
      assert.equal(state.mobs.filter(m=>m.parent===owner.key).length,4);
      assert.equal(owner.mp,5);
      assert.equal(previewBatch(state,plan,rule),null);
      const other=plan.spells[a.key==='200/39'?'200/40':'200/39'];
      assert.equal(previewBatch(state,plan,other).length,4);
      const first=state.mobs.find(m=>m.parent===owner.key);
      settle(state,attackInput(first.key,first.spawnedAt,10000),arena);
      assert.equal(previewBatch(state,plan,rule),null);
      if (mode==='killed') {
        settle(state,attackInput(owner.key,owner.spawnedAt,230000),arena);
        assert.equal(state.mobs.filter(m=>m.parent===owner.key && m.hp).length,3);
      } else {
        for (const child of state.mobs.filter(m=>m.parent===owner.key && m.hp)) {
          settle(state,attackInput(child.key,child.spawnedAt,10000),arena);
        }
        assert.equal(previewBatch(runTicks(host,42),plan,rule),null);
        assert.equal(previewBatch(runTicks(host,1),plan,rule).length,4);
      }
    } finally {if (mode==='missing') rule.points.unshift(saved);}
  }
  const initial=startArena(arena);
  t.after(()=>initial.close());
  const state=runTicks(initial,1),caster=state.mobs[0];
  caster.hp=218500;
  caster.castSerial=1;
  queueSpell(state,plan,caster,{key:'200/39',after:0});
  assert.equal(previewBatch(state,plan,plan.spells['200/39']),null);
  settle(state,attackInput(caster.key,caster.spawnedAt,218500),arena);
  finishSpells(state,arena,caster);
  assert.equal(caster.mp,5);
  assert.equal(state.mobs.filter(m=>m.parent).length,0);
  assert.equal(previewBatch(state,plan,plan.spells['200/39']).length,4);
});

test('T27 short and long shells skip the previous poison deadline and pay exactly one due on reopening',()=>{
  const target={key:'original',spawnedAt:20,body:{left:0,right:32,top:-40,bottom:0}};
  const hit={id:'2111006',serial:1,key:target.key,spawnedAt:20,spec:{chance:100,durationMs:20000}};
  for (const duration of [760,5100]) for (const ending of [false,true]) {
    const start=ending ? Math.ceil(duration/1000)*1000+1000-duration : 1000;
    const end=start+duration;
    let result=tickAreas(null,{receivers:[target],impacts:[hit]});
    for (let now=20;now<=end;now+=20) {
      const hidden=now>=start && now<end;
      result=tickAreas(result.state,{receivers:[{...target,invincible:hidden}]});
      assert.equal(result.pulses.length,Number(!hidden && now%1000===0));
      assert.equal(result.state.statuses[0].remainingMs,20000-now);
    }
  }
});

test('T27 out of range is separate from a failed asset, a stopped life and a cancellation',async t=>{
  for (const mode of ['range','partial','death','ground','sibling']) {
    const arena=await preparedArena({ground:mode==='ground',duplicate:mode==='sibling'});
    const host=startArena(arena);
    t.after(()=>host.close());
    const plan=arena.boss;
    if (mode==='sibling') {
      Object.assign(plan.slots[0].capabilities,{cast:false});
      Object.assign(plan.slots[3].capabilities,{cast:true,first:'attack1'});
    }
    const waiting=runTicks(host,2);
    const index=mode==='sibling'?3:0;
    const owner=waiting.mobs[index];
    const a=requestedAction(plan,waiting);
    assert.equal(a.name,'attack1');
    assert.ok(a.token.startsWith(owner.key+':'));
    if (mode==='death') {
      settle(waiting,attackInput(owner.key,owner.spawnedAt,100),arena);
      assert.deepEqual(owner.lastRound.cancelled,{token:a.token,reason:'death'});
      assert.equal(requestedAction(plan,waiting),null);
      assert.equal(owner.preparing,undefined);
      continue;
    }
    const moved=mode==='range'||mode==='partial';
    const origin=owner.worldX;
    if (moved) owner.worldX+=4000;
    const reply={viewport,ticks:1,readyAction:{token:a.token,ready:mode!=='partial'}};
    const original=host.state;
    assert.throws(()=>host.publish(reply,()=>{throw Error('reject reply');}),/reject reply/);
    assert.equal(host.state,original);
    const next=host.publish(reply,()=>{}).boss;
    const unit=next.mobs[index];
    if (!moved) {
      assert.equal(unit.castSerial,1);
      assert.equal(unit.mp,5);
      const body=host.state.root.children.find(n=>n.key===unit.slotKey).children[0];
      assert.deepEqual(Object.keys(body.data.actions),['attack1']);
      assert.equal(validateFieldTree(host.state.root).ok,true);
      continue;
    }
    assert.equal(unit.castSerial,0);
    assert.deepEqual(unit.lastRound.failed,mode==='partial'?['attack1']:[]);
    assert.deepEqual(unit.lastRound.invalid,mode==='partial'?['attack2']:['attack1','attack2']);
    assert.ok(unit.lastRound.unavailable.some(row=>row.key==='attack2' && row.reason==='range'));
    assert.equal(requestedAction(plan,next),null);
    assert.equal(!!unit.stopped,false);
    assert.equal(unit.mp,10);
    unit.worldX=origin;
    const resumed=requestedAction(plan,runTicks(host,1));
    assert.notEqual(resumed.token,a.token);
    assert.equal(host.publish(reply,()=>{}).boss.mobs[index].castSerial,0);
  }
});

test('T27 a moved zone, other spell or replacement life cannot take an attachment during a shell',()=>{
  for (const id of ['2111003','12111005']) {
    const first={id,serial:1,origin:{worldX:0,worldY:0},facing:'left',
      spec:{chance:100,lt:[-150,-150],rb:[150,150],durationMs:40000}};
    const body={left:-12,right:12,top:-40,bottom:0};
    const life={key:'boss:0:life1',spawnedAt:0,body};
    for (const mode of ['moved','other','replacement','same']) {
      const second={...first,serial:2};
      if (mode==='moved') second.origin={worldX:500,worldY:0};
      if (mode==='other') second.id=id==='2111003'?'12111005':'2111003';
      let result=tickAreas(null,{receivers:[life],placement:first});
      for (let ms=20;ms<=40500;ms+=20) {
        const target={...life,invincible:ms>=39000 && ms<40200};
        if (mode==='replacement' && ms>=40000) target.key='boss:0:life2';
        result=tickAreas(result.state,{receivers:[target],placement:ms===20000?second:undefined});
        const status=result.state.statuses.find(s=>s.id===id);
        if (ms===39980) assert.equal(status.remainingMs,520);
        if (ms===40000) assert.equal(status?.remainingMs,mode==='same'?500:undefined);
        if (ms===40500) {
          assert.equal(result.pulses.filter(p=>p.id===id).length,Number(mode==='same'));
          if (mode==='same') assert.equal(status.remainingMs,2000);
        }
      }
    }
  }
});

test('T27 overlapping casts of the same name keep the old anchors and release their clips independently',async t=>{
  const setup=casterInput({interval:20});
  const arena=await sequenceArena({...setup,modify:(units,slots)=>{
    setup.modify(units,slots);
    const u=units[0], {actions,attacks}=u.source;
    actions.attack1[0].delay=100;
    attacks.attack1.effect=[60,120,120].flatMap((ms,i)=>effectSample('mob/9900020/attack1/effect/'+i,ms));
    u.additional={attack1:{after:0,tracks:[effectSample('mob/9900020/extra/0',300)],points:[{x:-323,y:-254}]}};
  }});
  const host=startArena(arena);
  t.after(()=>host.close());
  const old=runTicks(host,6);
  const slot=arena.boss.slots[0];
  const key=slot.effects['attack1:effect'];
  const current=()=>host.state.root.children.find(n=>n.key===key);
  const tails=()=>host.state.root.children.filter(n=>n.key.startsWith('tail:'));
  assert.equal(old.mobs[0].castSerial,1);
  assert.equal(current().attrs.visible,'true');
  const prior=host.state;
  assert.throws(()=>host.publish({viewport,ticks:1},()=>{throw Error('reject tails');}),/reject tails/);
  assert.equal(host.state,prior);
  assert.deepEqual(tails(),[]);
  const second=runTicks(host,1);
  assert.equal(second.mobs[0].castSerial,2);
  assert.equal(current().attrs['frame-index'],'0');
  assert.equal(tails()[0].attrs['frame-index'],'1');
  assert.deepEqual(tails().map(n=>n.attrs['elapsed-ms']),['100','100']);
  assert.equal(validateFieldTree(host.state.root).ok,true);
  second.mobs[0].worldX+=80;
  runTicks(host,1);
  assert.equal(current().attrs['world-x'],'-220');
  assert.deepEqual(tails().map(n=>n.attrs['world-x']),['-300','-323']);
  const after=runTicks(host,4);
  assert.equal(after.mobs[0].mp,0);
  assert.equal(tails().length,3);
  const first=tails()[0].key;
  runTicks(host,5);
  assert.equal(tails().length,1);
  assert.notEqual(tails()[0].key,first);
  assert.equal(tails()[0].attrs['world-x'],'-220');
  assert.equal(tails()[0].attrs['frame-index'],'2');
  assert.equal(tails()[0].attrs['elapsed-ms'],'200');
  runTicks(host,5);
  assert.deepEqual(tails(),[]);
  assert.equal(validateFieldTree(host.state.root).ok,true);
});

test('T27 dispelled Fist neither crosses a wall nor steps onto missing support',async t=>{
  for (const wall of [true,false]) for (const at of [740,760]) {
    const arena=await dispelArena('brawler');
    const host=startArena(arena);
    t.after(()=>host.close());
    runTicks(host,48);
    runTicks(host,1,['north']);
    prepareDispel(host,at+20);
    runTicks(host,1);
    runTicks(host,37,['rightBumper']);
    const {movement,skills}=host.state;
    assert.equal(skills.activeCast.elapsedMs,740);
    const {worldX:x,worldY:y,layer}=movement;
    const plan=arena.footholdCollisionPlan;
    const segments=wall?[...plan.segments,{layer,x1:x+7,x2:x+7,y1:y-100,y2:y+30,id:9001}]
      :plan.segments.map(s=>s.x1<=x+14 && x+14<=s.x2 ? {...s,x2:x+7} : s);
    arena.footholdCollisionPlan={...plan,segments};
    const prior=host.state;
    assert.throws(()=>host.publish({viewport,ticks:1},()=>{throw Error('stride rejected');}),/stride rejected/);
    assert.equal(host.state,prior);
    runTicks(host,1);
    assert.equal(host.state.skills.form,'normal');
    assert.equal(host.state.movement.worldX,x);
    arena.footholdCollisionPlan=plan;
    runTicks(host,8);
    assert.equal(host.state.movement.worldX,x);
    assert.equal(host.state.skills.activeCast.elapsedMs,920);
  }
});

test('T27 seal or stun coexists with dispel, and cleansing does not restore form or Ice Beast',async t=>{
  for (const role of ['brawler','ice-lightning']) for (const [key,kind] of [['120/3','seal'],['123/4','stun']]) {
    const {value:preset}=await content.record(null,'struct.BossBattleLoadouts',role);
    const extra=fixedMonster('9900036',500000,32,840);
    const arena=equipLoadout(await sequenceArena({
      extra:[{unit:extra,slot:sequenceSlot('9900036',3,{initial:true,goal:false})}],
      levels:{'127/1':{prop:100,interval:1},[key]:{prop:100,interval:1,time:3}},
      modify:([unit])=>{unit.source.info.maxHP=500000;}
    }),preset);
    const host=startArena(arena);
    t.after(()=>host.close());
    runTicks(host,48);
    const ice=role==='ice-lightning';
    runTicks(host,1,['north']);
    runTicks(host,9);
    const prior=host.state;
    const deadline=prior.boss.time+20;
    prior.boss.mobs[0].pendingSpell={key:'127/1',due:deadline};
    prior.boss.mobs[3].pendingSpell={key,due:deadline};
    assert.ok(ice?prior.skills.summon:prior.skills.form!=='normal');
    assert.throws(()=>host.publish({viewport,ticks:1},()=>{throw Error('combined rejected');}),/combined rejected/);
    assert.equal(host.state,prior);
    const applied=runTicks(host,1);
    assert.equal(applied.dispelAt,deadline);
    assert.equal(applied.ailments[0].kind,kind);
    if (ice) assert.equal(host.state.skills.companion.action,'die');
    else assert.equal(host.state.skills.form,'normal');
    prepareDispel(host);
    runTicks(host,1);
    assert.equal(host.state.boss.ailments[0].since,deadline);
    runTicks(host,48);
    assert.equal(runTicks(host,1,['west']).ailments.length,0);
    assert.equal(!!host.state.skills.summon,false);
    if (!ice) assert.equal(host.state.skills.form,'normal');
    assert.equal(validateFieldTree(host.state.root).ok,true);
  }
});

test('Dawn Warrior uses the same four buttons for both sets, locks one charge per cast, and consumes Panic on release',async()=>{
  const {value:preset}=await content.record(null,'struct.BossBattleLoadouts','dawn-warrior');
  const {set}=preset;
  const arena=equipLoadout(configureEncounter(records.get('map200090010'),{loadout:set.id,balrogCount:8}),preset);
  const bindings=bindBossSkills(set,()=>({actions:Object.fromEntries(preset.avatar.children.map(n=>[n.attrs.name,true]))}));
  const movement={worldX:0,worldY:100,facing:'right',grounded:true,simulationTimeMs:0};
  const pool=Array.from({length:9},(_,i)=>{
    const worldX=40+12*i,body={left:worldX-5,right:worldX+5,top:35,bottom:100};
    return {key:'mob'+i,active:true,alive:true,worldX,worldY:100,body,hitBoxes:[body,body],spawnedAt:1};
  });
  const command=(state,key)=>bindings.command('normal',key,state.combo);
  const press=(state,key,receivers=pool)=>admitCommand(state,command(state,key),movement,
    {field:arena,receivers,canCast:true});
  function run(start,ms,receivers=pool,amount=100) {
    const requests=[];
    let state=start;
    for (let t=0;t<ms;t+=20) state=stepSkills(state,{...movement,simulationTimeMs:t},1,20,requests,
      {receivers,evaluate:()=>amount});
    return {state,requests};
  }
  const buttons=['leftBumper','rightBumper','east','north'];
  const keys=state=>buttons.map(k=>command(state,k).skillId);
  const idle=initialSkills();
  assert.deepEqual(keys(idle),['11001003','11001002','1111008','11111001']);
  const opening=press(idle,'north');
  assert.equal(press(opening,'north'),opening);
  const active=run(opening,900).state;
  assert.deepEqual(keys(active),['11101004','11111004','11111006','11111001']);
  assert.equal(active.combo.orbs,0);
  assert.equal(command(active,'north').kind,'endCombo');
  assert.equal(press(active,'north').combo,null);
  assert.equal(press(active,'north').activeCast,null);
  assert.deepEqual(initialSkills(null,active).combo,active.combo);
  for (const [state,key,count,lines,damage] of [[idle,'east',6,1,30],[idle,'leftBumper',6,1,130],[idle,'rightBumper',1,1,260],
    [active,'east',8,4,75],[active,'leftBumper',5,1,180],[active,'rightBumper',3,2,230]]) {
    const cast=press(state,key);
    const end=run(cast,1640);
    const targets=end.requests.flatMap(r=>r.targets);
    assert.equal(targets.length,count,key);
    assert.deepEqual(targets.map(t=>t.damage),Array.from({length:count},()=>Array(lines).fill(damage)));
    if (!state.combo) continue;
    assert.ok([1,2].includes(end.state.combo.orbs));
    assert.equal(run(cast,1640,[],0).state.combo.orbs,0);
    assert.equal(run(cast,1640,pool,0).state.combo.orbs,end.state.combo.orbs);
    assert.equal(command(end.state,'north').skillId,'11111002');
    const finish=press(end.state,'north');
    assert.equal(dispelPlayer(finish,set.definitions).activeCast,null);
    const before=run(finish,Math.floor(finish.activeCast.dawn.atMs/20)*20).state;
    assert.equal(before.combo.orbs,end.state.combo.orbs);
    const after=run(before,20,[]).state;
    assert.equal(after.combo,null);
    assert.equal(after.activeCast.skill.id,'11111002');
    assert.deepEqual(keys(after),keys(idle));
    assert.equal(run(finish,800,pool,0).state.combo,null);
    assert.equal(run(press(end.state,'north',[]),800).state.combo,null);
  }
  // The preallocated player hosts share the cast but must select just one
  // finisher and one sword pose, including after the committed buff is gone.
  const tracks=arena.skillSet.tracks;
  const hosts=arena.root.children.filter(n=>n.key.startsWith('use:'));
  assert.equal(hosts.length,tracks.length);
  const scene=new Map(hosts.map(n=>[n.key,n]));
  function projected(state) {
    const visible=[];
    projectTracks(tracks,hosts,state,movement,patch=>{
      if (patch.attrs.set.visible==='true')
        visible.push({...tracks[hosts.indexOf(scene.get(patch.key))],attrs:patch.attrs.set});
    },null,scene);
    return visible;
  }
  for (let orbs=1;orbs<=10;orbs++) {
    const ready=run({...active,combo:{...active.combo,orbs}},340).state;
    const view=projected(ready).filter(t=>t.id==='comboOrbit');
    assert.equal(view.length,1+Math.min(5,orbs));
    assert.equal(view[0].attrs['frame-index'],orbs<=5 ? '0' : '6');
    const start=press(ready,'north');
    const before=projected(start);
    assert.deepEqual(before.filter(t=>t.finish).map(t=>t.finish),[orbs]);
    const after=run(start,Math.ceil(start.activeCast.dawn.atMs/20)*20).state;
    assert.equal(after.combo,null);
    const visible=projected(after);
    assert.deepEqual(visible.filter(t=>t.pose).map(t=>t.pose),[start.activeCast.skill.action]);
    assert.deepEqual(visible.filter(t=>t.finish).map(t=>t.finish),[orbs]);
    assert.equal(projected(run(after,520).state).some(t=>t.id==='comboOrbit'),false);
  }
  const full={...active,combo:{...active.combo,orbs:10}};
  const panic=run(press(full,'north'),800);
  assert.deepEqual(panic.requests[0].targets[0].damage,[1472]);
  assert.equal(panic.state.combo,null);
  const driver=run(press(full,'east'),1600);
  assert.equal(driver.state.combo.orbs,10);
  assert.equal(driver.state.activeCast.elapsedMs,1600);
  const plan=arena.boss;
  const mobs=plan.slots.map(slot=>createMonster(slot,plan.templates[slot.templateId],5000,plan.event));
  const boss={time:5000,mobs,numbers:[],seed:42};
  const req=driver.requests[0];
  const hit=settle(boss,{...req,epoch:arena.sceneEpoch,targets:req.targets.map((t,i)=>({...t,
    key:mobs[i].key,spawnedAt:mobs[i].spawnedAt}))},arena);
  assert.equal(boss.numbers.length,32);
  assert.deepEqual(boss.numbers.slice(0,4).map(n=>n.at),[5000,5120,5240,5360]);
  assert.equal(hitEffects(idle,set,hit,boss).effects.length,8);
});

test('Dawn Warrior keeps V edge-only and takes the current turn before a sword attack',async t=>{
  const {host}=await prepareStartup(content,field,{loadout:'dawn-warrior'},new AbortController().signal);
  t.after(()=>host.close());
  const step=(ticks,held=[],presses=[])=>host.publish({viewport,ticks,held,presses},(_,root)=>{
    const result=validateFieldTree(root);
    assert.ok(result.ok,result.detail);
  });
  step(0);
  const activate=step(1,['north'],['north']);
  assert.equal(activate.skills.combo.orbs,0);
  for(let i=0;i<7;i++) assert.equal(step(8,['north']).skills.combo.orbs,0);
  assert.equal(step(1,[],['north']).skills.combo,null);
  assert.equal(step(1,['left'],['rightBumper']).skills.activeCast.facing,'left');
  const after=step(8);
  assert.equal(after.skills.activeCast.skill.id,'11001002');
});
