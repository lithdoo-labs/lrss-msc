import {heroFollowUp} from '../../../../src/simulation/skills/hero.mjs';
/** Exercise the installed content through the same decoders and attack transactions as the game. */
import assert from 'node:assert/strict';
import {createDropField,spawnDrops} from '../../../../src/simulation/drops/field-drops.mjs';
import {mapAttackTargetViews} from '../../systems/adventure-map/combat/map-attack-runtime.mjs';
import {contactWorldRect} from '../../systems/adventure-map/combat/contact/contact-geometry.mjs';
import {areaRoll} from '../../../../src/simulation/skills/area-status.mjs';
import {ERUPTION,ICE_ARROW,PHOENIX,phoenixTiles} from '../../../../src/simulation/skills/crossbow.mjs';
import {createHash} from 'node:crypto';
import {decodeEntry} from './field-codec.mjs';
import {createPresentationState,applyAdmission as showCast,advancePresentation,presentationPhase,loadSkillPresentationPlan,skillResourcesRenderNode,effectRenderNode,forkPresentation} from '../../systems/adventure-map/presentation/combat/skill-presentation.mjs';
import {loadFormPlan,loadTravelLoadouts} from '../../systems/adventure-map/presentation/combat/form-plan.mjs';
import {prepareSkillMap,loadSkillPlayer} from '../../systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {withFormAttacks} from '../../systems/adventure-map/combat/player/player-attack-content-plan.mjs';
import {areaTracks,createAttackFeedbackProjection,withAttackResources,projectileTrack} from '../../systems/adventure-map/presentation/combat/attack-feedback-projection.mjs';
import {createAttackRandomSequence} from '../../systems/adventure-map/combat/player/player-attack-random.mjs';
import {createAttackMapState,createPlayerAttackState,planPlayerAttack,beginPlayerAttack,stepPlayerAttackTick} from '../../systems/adventure-map/combat/player/player-attack-state.mjs';
import {prepareContactVisuals} from '../../systems/adventure-map/combat/contact/contact-runtime.mjs';
import {playerBodies} from '../../systems/adventure-map/hosts/logical-definitions.mjs';
import {createBodyActionState,admitSkill,applyAdmission,applyHeroRelease,prepareBodyArrival} from '../../systems/adventure-map/avatar/avatar-body-action.mjs';

import {createMapRuntime,createMapInstanceAllocator} from '../../systems/adventure-map/map/map-runtime-state.mjs';
import {createWorldTravelLogicalHost} from '../../systems/adventure-map/hosts/logical-host.mjs';
import {createMovementState} from '../../../../src/simulation/movement/movement-sim.mjs';
import {createContactRandom,createContactRandomSequence} from '../../systems/adventure-map/combat/contact/contact-random.mjs';

export async function verifyFormSkills(payload) {
  const entries = new Map(payload.content.map(e=>[e.namespace+'/'+e.key,e]));
  const read = (ns,key) => Buffer.from(entries.get(ns+'/'+key).body,'base64');
  const stamp = JSON.parse(read('struct.AdventureFieldPlan','bootstrap')).skillStamp;
  if (!stamp) {
    assert.ok(!entries.has('struct.AdventurePlayerSkillPlan/travel.v1'));
    return null;
  }
  const content = {
    async record(_,ns,key) {return {value:JSON.parse(read(ns,key))};},
    async group(_,ns,key) {return {rows:read(ns,key).toString().trim().split(/\r?\n/).map(JSON.parse)};},
    async resource(_,ns,key) {return {contentVersion:'sha256:'+createHash('sha256').update(read(ns,key)).digest('hex')};},
  };
  const field = decodeEntry(entries.get('struct.AdventureFieldPlan/map200010000'));
  const map = await prepareSkillMap(field.mobPlan);
  const avatar = field.root.children.find(c=>c.key==='player:adventure').children[0];
  const legacy = await loadSkillPresentationPlan(content,null,{includeDamageGlyphs:true});
  const base = await loadSkillPlayer(content,null,map);
  let roles;
  let plan = await loadFormPlan(content,null,stamp,avatar,legacy);
  if (entries.has('struct.AdventureLoadouts/dragon-knight')) {
    roles = await loadTravelLoadouts(content,null,avatar,plan);
    plan = roles.brawler.plan;
    for (const [id,role] of Object.entries(roles)) if (id !== 'brawler') verifyPreset(role, base, map, field);
  }
  const attacks = withFormAttacks(base,plan);
  const visuals = prepareContactVisuals(avatar,plan);
  verifyPunches(plan,avatar,visuals,attacks,map,field);
  const combatContext = {playerId:'player:adventure',playerSessionToken:'skills',sceneEpoch:1,contextRevision:0};
  const runtime = createMapRuntime(map,createMapInstanceAllocator(),{skillSeed:1,combatContext,
    attackRngState:createAttackRandomSequence(Array(64).fill(42))});
  const placement = map.placements[0];
  const movement = createMovementState({worldX:placement.worldX-50,worldY:placement.worldY+1,
    facing:'right',segments:field.footholdCollisionPlan.segments});
  const host = createWorldTravelLogicalHost({runtime,fieldPlan:{...field,mobPlan:map},movement,skillPlan:plan,
    avatar,visuals,contentPlan:attacks,resultRandom:createContactRandomSequence({id:'result',words:Array(1000).fill(200)}),
    jitterRandom:createContactRandom({id:'jitter',seed:7})});
  try {
    const key = (form,id) => Object.keys(plan.forms[form].bindings).find(k=>plan.forms[form].bindings[k]===id);
    assert.equal(host.admit({button:key('normal','5111005')}),true);
    assert.equal(host.admit({button:key('transform','5121007')}),true);
    const advance = count => {
      while (count>0) {
        const n=Math.min(count,8);
        host.prepareTicks(n).commit();
        count-=n;
      }
    };
    advance(23);
    const {attack} = host.inspect();
    assert.equal(attack.state.error,null);
    assert.equal(attack.feedback.hits.length,1);
    const projected = createAttackFeedbackProjection(attacks).project(attack.feedback,runtime);
    assert.equal(projected.nodes.filter(n=>n.tag==='ms-effect').length,3);
    advance(81);
    const finished = host.inspect().attack;
    assert.equal(finished.state.error,null);
    assert.equal(finished.state.cast,null);
    assert.equal(runtime.attackRngState.cursor,6);
  } finally { host.close(0); }
  playerBodies(plan,avatar,stamp);
  for (const [name,form] of Object.entries(plan.forms)) {
    const attackButtons = Object.keys(form.bindings).filter(key=>Object.hasOwn(attacks.skills,form.bindings[key]));
    assert.equal(attackButtons.length,3);
    for (const button of attackButtons) for (const facing of ['left','right']) {
      const body = createBodyActionState(1);
      function press(key,action='down') {
        const admission = admitSkill(body,{plan,button:key,action,locomotion:'stand',facing});
        assert.ok(admission.accepted,JSON.stringify(admission));
        applyAdmission(body,admission,plan,{locomotion:'stand',facing});
      }
      if (name !== 'normal') press('north');
      if (name === 'super') press('north');
      press(button);
      const skill = body.activeCast.skillId;
      assert.equal(skill,form.bindings[button]);
      if (skill === '5101004') {
        assert.equal(body.activeCast.chargeMs,0);
        assert.equal(body.activeCast.body.action,'alert');
        press(button,'up');
        assert.equal(body.activeCast.body.action,'screw');
      }
      let view = createAttackMapState({plan:map,instanceGeneration:1,attackRngState:createAttackRandomSequence(Array(64).fill(42))});
      const start = createPlayerAttackState({map:view,contentPlan:attacks,sceneEpoch:1});
      const targets = view.mobs.map((mob,i)=>({instanceId:mob.instanceId,
        worldX:(facing==='left'?-1:1)*(skill==='5121001' ? 60+140*Math.min(i,2) : 60),
        worldY:0,facing:'left',action:map.placements[i].kind==='free'?'fly':'stand',frameIndex:0}));
      const floor = map.footholdCollisionPlan.segments.find(s=>s.x1<s.x2);
      const player = {worldX:floor.x1,worldY:floor.y1};
      for (const row of targets) { row.worldX+=player.worldX; row.worldY+=player.worldY; }
      const selection = planPlayerAttack(start,view,body.activeCast,player,targets);
      assert.ok(selection?.targets.length,skill);
      for (const row of targets) row.worldX += 1000; // No re-query or backfill after birth.
      if (skill==='5121007') assert.equal(planPlayerAttack(start,view,body.activeCast,player,targets),null);
      let {state} = beginPlayerAttack(start,body.activeCast,{ready:true,crossMapPreparing:false,selection});
      const seen=[],stuns=[];
      let sequence = 0, nodes = new Set();
      while (state.cast && state.atMs < 4000) {
        const step = stepPlayerAttackTick(state,view,{sceneEpoch:1,mapGeneration:1,atMs:state.atMs+20,
          player,targets,cancel:null,eventSequence:sequence,numberSlots:0});
        assert.equal(step.kind,'stepped',JSON.stringify(step.state.error));
        state=step.state; view=step.map; sequence=step.eventSequence;
        assert.ok(step.outcomes.length<=attacks.skills[skill].maxTargets);
        for (const reaction of step.reactions) if (reaction.stunMs) stuns.push(reaction.stunMs);
        for (const hit of step.outcomes) {
          assert.ok(selection.targets.includes(hit.targetInstanceId));
          seen.push(hit.committedAtMs);
          assert.equal(hit.kind,'damage');
          nodes.add(hit.nodeIndex);
        }
      }
      assert.equal(state.cast,null);
      const expected = {
        '5101003':[420,780],
        '5101004':[20,20,20],
        '5121001':[840,960,1080,1080,1080,1080],
        '5111006':[1380,1460,1520,1600,1660,1660],
        '5121007':[460,720,1000,1260,1620,2080],
        '5121004':[20,300,700,1080,1380,1600,1800,2020],
      };
      if (expected[skill]) assert.deepEqual(seen,expected[skill],skill);
      const stunned = ['5121004','5121005'].includes(skill);
      assert.deepEqual(stuns,stunned ? selection.targets.map(()=>1000) : []);
      assert.equal(view.mobs.filter(m=>m.skillHitCount===1).length,selection.targets.length);
      assert.equal(nodes.size,attacks.policy.skills[skill].nodeTimesMs.length,skill+' '+facing);
    }
  }
  const manifest = (p,a) => withAttackResources(skillResourcesRenderNode(p),a,[],p).data.resources;
  const byRole = Object.fromEntries(Object.entries(roles ?? {brawler:{avatar, plan}}).map(([id, role]) =>
    [id, {avatar:role.avatar, frames:manifest(role.plan, attacks)}]));
  return {current:byRole.brawler.frames, previous:manifest(legacy,base), byRole};
}

// Verify the direct hits first. Persistent effects settle on a separate clock.
// Use stationary targets so reactions from the first cast cannot move later casts out of range.
function verifyMageHits(plan, attacks, map) {
  for (const button of ['leftBumper','rightBumper']) verifyMageButton(plan, attacks, map, button);
  const id = plan.forms.normal.bindings.north;
  if (attacks.skills[id]?.summon) verifySummon(attacks,map,id);
  if (plan.summonBindings) {
    for (const button of ['leftBumper','rightBumper']) verifyMageButton(plan,attacks,map,button,true);
  }
  if (plan.forms.normal.bindings.rightBumper === '2111006') verifyPoison(plan,attacks,map);
}

function verifySummon(attacks,map,id) {
  const firstStrike = id === '2321003' ? 4040 : 4120;
  let view = createAttackMapState({plan:map,instanceGeneration:1,attackRngState:createAttackRandomSequence(Array(64).fill(42))});
  let state = createPlayerAttackState({map:view,contentPlan:attacks,sceneEpoch:1});
  const floor = map.footholdCollisionPlan.segments.find(s=>s.x2-s.x1>64);
  const player = {worldX:floor.x1+64,worldY:floor.y1};
  const summon = {toggle:{id,serial:1},support:{layer:floor.layer,footholdId:floor.id,facing:'right'}};
  const targets = view.mobs.map((mob,i)=>({instanceId:mob.instanceId,worldX:floor.x1+60,worldY:floor.y1,
    facing:'left',action:map.placements[i].kind==='free'?'fly':'stand',frameIndex:0}));
  const pulses = [];
  while (state.atMs < 10160) {
    const input = {sceneEpoch:1,mapGeneration:1,atMs:state.atMs+20,player,targets,summon,cancel:null,
      eventSequence:state.eventSequenceFloor,numberSlots:0};
    if (input.atMs === firstStrike) {
      const dismiss = stepPlayerAttackTick(state,view,{...input,summon:null});
      assert.equal(dismiss.state.companion.action,'die');
      assert.equal(dismiss.outcomes.length,0);
      const departure = stepPlayerAttackTick(state,view,{...input,cancel:'scene-committed'});
      assert.ok(!departure.state.companion);
      assert.equal(departure.outcomes.length,0);
    }
    const next = stepPlayerAttackTick(state,view,input);
    assert.equal(next.kind,'stepped',JSON.stringify(next.state.error));
    if (next.outcomes.length) {
      assert.ok(next.outcomes.length<=3);
      pulses.push(input.atMs);
    }
    state = next.state;
    view = next.map;
  }
  assert.deepEqual(pulses,[firstStrike,firstStrike+3020,firstStrike+6040]);
  assert.ok(view.mobs.some(m=>m.skillHitCount===3 && m.life==='dying'));
}

function verifyIceEffect(plan) {
  const context={plan,locomotion:'stand',facing:'right'};
  const body=createPresentationState(1);
  showCast(body,admitSkill(body,{...context,button:'rightBumper'}),plan,context);
  const candidate=forkPresentation(body);
  for (const [age,frame,opacity] of [[0,0,0],[200,1,212],[220,1,198],[300,1,138]]) {
    advancePresentation(candidate,{deltaMs:age-candidate.elapsedMs});
    const effects=presentationPhase(candidate,context).effects;
    const overlay=effects.find(e=>e.clip.zoom);
    assert.equal(overlay.skillId,ICE_ARROW);
    const node=effectRenderNode({...overlay,worldX:0,worldY:0,rank:1});
    assert.deepEqual(node.data.clip.zoom,[null,{z0:100,z1:200}]);
    assert.equal(node.attrs['elapsed-ms'],String(age));
    assert.equal(node.attrs['frame-index'],String(frame));
    assert.equal(node.attrs.opacity,String(opacity));
  }
  advancePresentation(candidate,{deltaMs:100});
  assert.equal(candidate.effects.length,1);
  assert.equal(candidate.effects[0].clip.zoom,undefined);
  assert.equal(body.elapsedMs,0);
}

// Align the eruption's first damage tick with the bird's first independent hit.
// Both use the same committed targets and random sequence, in player-first order.
function verifyPhoenix(attacks,map) {
  let view = createAttackMapState({plan:map,instanceGeneration:1,attackRngState:createAttackRandomSequence(Array(64).fill(42))});
  let state = createPlayerAttackState({map:view,contentPlan:attacks,sceneEpoch:1});
  const floor = map.footholdCollisionPlan.segments.find(s=>s.x2-s.x1>64);
  const player = {worldX:floor.x1+64,worldY:floor.y1};
  const summon = {toggle:{id:PHOENIX,serial:1},support:{layer:floor.layer,platform:floor.platform,footholdId:floor.id,facing:'right'}};
  const targets = view.mobs.map((mob,i)=>({instanceId:mob.instanceId,worldX:player.worldX+110,worldY:player.worldY,
    facing:'left',action:map.placements[i].kind==='free'?'fly':'stand',frameIndex:0}));
  let peakShots=0,peakTiles=0;
  while (state.atMs<5300) {
    if (state.atMs===3520) {
      const cast={skillId:ERUPTION,sceneEpoch:1,serial:2,facing:'right',startedAtMs:state.atMs,attackSpeed:6,elapsedMs:0};
      const selection=planPlayerAttack(state,view,cast,player,targets);
      assert.equal(selection.targets.length,Math.min(6,targets.length));
      state=beginPlayerAttack(state,cast,{ready:true,crossMapPreparing:false,selection}).state;
    }
    const input={sceneEpoch:1,mapGeneration:1,atMs:state.atMs+20,player,targets,summon,cancel:null,
      eventSequence:state.eventSequenceFloor,numberSlots:0};
    const next=stepPlayerAttackTick(state,view,input);
    assert.equal(next.kind,'stepped',JSON.stringify(next.state.error));
    if (input.atMs===4600) {
      const dismissed=stepPlayerAttackTick(state,view,{...input,summon:null});
      assert.equal(dismissed.state.companion.action,'die');
      assert.ok(dismissed.outcomes.every(hit=>hit.skillId===ERUPTION));
      assert.deepEqual(next.batches.map(b=>b.outcomes[0].skillId),[ERUPTION,PHOENIX]);
      const bird=next.batches[1];
      assert.deepEqual(bird.outcomes.map(hit=>hit.variant),[0,1,1,1].slice(0,targets.length));
      assert.ok(bird.reactions.some(r=>r.freezeMs===2000));
      assert.equal(new Set(next.outcomes.map(hit=>hit.eventId)).size,next.outcomes.length);
    } else assert.equal(next.outcomes.length,0);
    state=next.state;
    view=next.map;
    const tiles=phoenixTiles(state.companion), shots=state.volleys?.shots ?? [];
    const projected=[...shots,...tiles].map(shot=>projectileTrack(shot,attacks,1));
    assert.equal(new Set(projected.map(t=>t.key)).size,projected.length);
    peakShots=Math.max(peakShots,shots.length);
    peakTiles=Math.max(peakTiles,tiles.length);
  }
  assert.equal(peakShots,6*Math.min(6,targets.length));
  assert.equal(peakTiles,11);
}

function verifyPoison(plan, attacks, map) {
  verifyPersistentHits(plan,attacks,map,'rightBumper','2111006');
  verifyPersistentHits(plan,attacks,map,'north','2111003');
}

function verifyPersistentHits(plan, attacks, map, button, id) {
  const fog = id === '2111003';
  let view = createAttackMapState({plan:map,instanceGeneration:1,attackRngState:createAttackRandomSequence(Array(64).fill(42))});
  let state = createPlayerAttackState({map:view,contentPlan:attacks,sceneEpoch:1});
  const player = {worldX:0,worldY:0};
  const targets = view.mobs.map((mob,i)=>({instanceId:mob.instanceId,worldX:60,worldY:0,
    facing:'left',action:map.placements[i].kind==='free'?'fly':'stand',frameIndex:0}));
  const body = createBodyActionState(1);
  const cast = button => {
    const admission = admitSkill(body,{plan,button,locomotion:'stand',facing:'right'});
    const selection = planPlayerAttack(state,view,{...admission,facing:'right'},player,targets);
    applyAdmission(body,admission,plan,{locomotion:'stand',facing:'right'});
    state = beginPlayerAttack(state,body.activeCast,{ready:true,crossMapPreparing:false,selection}).state;
  };
  const [key] = planPlayerAttack(state,view,{skillId:'2111006',facing:'right'},player,targets).targets;
  // Pick a reproducible successful roll without bypassing the runtime probability.
  while (body.castSerial < 100 && areaRoll({id,serial:body.castSerial+1},{key},fog ? 2500 : 0) >= 70) body.castSerial++;
  cast(button);
  const events = [];
  while (state.atMs < (fog ? 5600 : 3200)) {
    if (fog && state.atMs === 5500 - plan.specs['2111002'].nodes[0]) {
      // The release of Explosion coincides with the second fog tick.
      body.activeCast=null;
      body.elapsedMs=state.atMs;
      cast('leftBumper');
    }
    const input = {sceneEpoch:1,mapGeneration:1,atMs:state.atMs+20,player,targets,cancel:null,
      eventSequence:state.eventSequenceFloor,numberSlots:0};
    const next = stepPlayerAttackTick(state,view,input);
    assert.equal(next.kind,'stepped');
    if (next.outcomes.length && !events.length) {
      assert.equal(next.state.areas.statuses.find(s=>s.key===key).remainingMs,fog ? 1000 : 40000);
      const departure = stepPlayerAttackTick(next.state,next.map,{...input,atMs:input.atMs+20,
        eventSequence:next.eventSequence,cancel:'scene-committed'});
      assert.equal(departure.kind,'stepped');
      assert.ok(!departure.state.areas);
    }
    events.push(...next.outcomes.filter(o=>o.targetInstanceId === key));
    state = next.state;
    view = next.map;
  }
  assert.deepEqual(events.map(e=>e.committedAtMs-events[0].committedAtMs),fog ? [0,1000,1000] : [0,1000,2000]);
  assert.equal(new Set(events.map(e=>e.eventId)).size,3);
  assert.deepEqual(events.map(e=>e.skillId),[id,fog ? '2111002' : id,id]);
  assert.equal(view.mobs.find(m=>m.instanceId===key).life,'dying');
  assert.ok(!state.areas?.statuses.some(s=>s.key===key));
}

function verifyMageButton(plan, attacks, map, button, summoned=false) {
  const player = {worldX:0,worldY:0};
  for (const facing of ['left','right']) {
    let view = createAttackMapState({plan:map,instanceGeneration:1,attackRngState:createAttackRandomSequence(Array(64).fill(42))});
    let state = createPlayerAttackState({map:view,contentPlan:attacks,sceneEpoch:1});
    let sequence = 0;
    const body = createBodyActionState(1);
    if (summoned) body.summon = {id:plan.summonBindings.summonId,serial:++body.castSerial};
    for (let count=0; count<=3; count++) {
      const targets = view.mobs.map((mob,i)=>({instanceId:mob.instanceId,worldX:(facing==='left'?-1:1)*(count ? 60 : 600),
        worldY:0,facing:'left',action:map.placements[i].kind==='free'?'fly':'stand',frameIndex:0}));
      const admission = admitSkill(body,{plan,button,locomotion:'stand',facing});
      assert.equal(admission.accepted,true);
      applyAdmission(body,admission,plan,{locomotion:'stand',facing});
      let selection = planPlayerAttack(state,view,body.activeCast,player,targets);
      const preparation = body.activeCast.body.prepare;
      if (preparation) assert.equal(selection,undefined);
      else if (admission.skillId === '2301002') assert.deepEqual(selection.targets,[]); // No undead on this map.
      else assert.equal(selection.targets.length,count ? Math.min(view.mobs.length,attacks.skills[admission.skillId].maxTargets) : 0);
      const begin = beginPlayerAttack(state,body.activeCast,{ready:true,crossMapPreparing:false,selection});
      assert.equal(begin.accepted,true);
      state = begin.state;
      let outcomes = 0;
      const limit = state.atMs + body.activeCast.body.durationMs + 520;
      while ((state.cast || state.projectile) && state.atMs < limit) {
        const input = {sceneEpoch:1,mapGeneration:1,atMs:state.atMs+20,
          player,targets,cancel:null,eventSequence:sequence,numberSlots:0};
        if (preparation && state.cast?.elapsedMs === preparation.durationMs - 20) {
          assert.equal(state.cast.selection,null);
          const cancelled = stepPlayerAttackTick(state,view,{...input,cancel:'scene-committed'});
          assert.equal(cancelled.state.cast,null);
          assert.equal(cancelled.outcomes.length,0);
          const shifted = stepPlayerAttackTick(state,view,{...input,player:{worldX:1200,worldY:0},castFacing:'left'});
          assert.deepEqual(shifted.state.cast.selection,{originX:1200,originY:0,targets:[]});
          assert.equal(shifted.state.cast.facing,'left');
        }
        if (state.projectile?.elapsedMs === 0) {
          // Speculate a departure. Aborting it must leave this exact shot replayable.
          const departed = stepPlayerAttackTick(state,view,{...input,cancel:'scene-committed'});
          assert.equal(departed.kind,'stepped');
          assert.ok(!departed.state.projectile);
          assert.equal(departed.outcomes.length,0);
          assert.equal(stepPlayerAttackTick(state,view,{...input,sceneEpoch:2}).kind,'stale');
        }
        const step = stepPlayerAttackTick(state,view,input);
        if (preparation && step.state.cast?.elapsedMs === preparation.durationMs) {
          selection = step.state.cast.selection;
          assert.equal(selection.targets.length,count ? Math.min(view.mobs.length,attacks.skills[admission.skillId].maxTargets) : 0);
        }
        if (state.projectile && step.outcomes.length) {
          const replay = stepPlayerAttackTick(state,view,input);
          assert.deepEqual(replay.outcomes,step.outcomes);
          assert.deepEqual(replay.settlements,step.settlements);
          assert.equal(step.outcomes[0].castSerial,state.projectile.serial);
        }
        assert.equal(step.kind,'stepped',JSON.stringify(step.state.error));
        state=step.state; view=step.map; sequence=step.eventSequence;
        outcomes += step.outcomes.length;
      }
      assert.equal(state.cast,null);
      assert.ok(!state.projectile);
      assert.equal(outcomes,selection.targets.length);
      for (const mob of view.mobs) {
        const hits = selection.targets.includes(mob.instanceId) ? count : 0;
        assert.equal(mob.skillHitCount,hits);
        assert.equal(mob.life,hits===3 ? 'dying' : 'alive');
      }
      body.activeCast=null;
      body.elapsedMs=state.atMs;
      body.reuseDeadlineBySkill={};
    }
  }
}

// Exercise the real selection and settlement paths with deterministic positions.
// All six lines count as one cast per receiver, even when the final gate misses.
function verifyPartner(plan, attacks, map) {
  const player = {worldX:0,worldY:0};
  for (const [button,x,expected] of [
    ['leftBumper',230,[101,107,115,50,53,0]],
    ['rightBumper',230,[101,50]],
    ['leftBumper',48,[101,80]],
    ['rightBumper',48,[101,50]],
  ]) {
    const words = button==='leftBumper' && x===230 ? [101,107,115,19,25,0] : Array(32).fill(101);
    let view = createAttackMapState({plan:map,instanceGeneration:1,attackRngState:createAttackRandomSequence(words)});
    let state = createPlayerAttackState({map:view,contentPlan:attacks,sceneEpoch:1});
    const targets = view.mobs.map((mob,i)=>({instanceId:mob.instanceId,worldX:x,worldY:0,
      facing:'left',action:map.placements[i].kind==='free'?'fly':'stand',frameIndex:0}));
    const body = createBodyActionState(1);
    const context = {plan,locomotion:'stand',facing:'right'};
    applyAdmission(body,admitSkill(body,{...context,button:'north'}),plan,context);
    body.activeCast=null;
    assert.equal(body.partner.active,true);
    const request = admitSkill(body,{...context,button});
    const selection = planPlayerAttack(state,view,request,player,targets);
    assert.equal(selection.volley.count,expected.length);
    assert.equal(Boolean(selection.volley.melee),button==='leftBumper' && x===48);
    if (button==='rightBumper' && x===48) {
      assert.equal(selection.volley.action,'avenger');
      assert.equal(selection.volley.startX,65);
      assert.ok(selection.volley.locks.every(lock=>lock.dueMs===0));
    }
    assert.equal(selection.targets.length,button==='rightBumper' ? Math.min(6,targets.length) : 1);
    applyAdmission(body,{...request,volley:selection.volley},plan,context);
    state = beginPlayerAttack(state,body.activeCast,{ready:true,crossMapPreparing:false,selection}).state;
    let eventSequence=0;
    const rows=new Map();
    while (state.volleys && state.atMs<1800) {
      const input={sceneEpoch:1,mapGeneration:1,atMs:state.atMs+20,player,targets,cancel:null,eventSequence,numberSlots:0};
      const step=stepPlayerAttackTick(state,view,input);
      assert.equal(step.kind,'stepped',JSON.stringify(step.state.error));
      if (step.outcomes.length) {
        // Speed 3 claw releases at 283 ms (stab) or 583 ms (Avenger), rounded up to a 20 ms tick.
        if (x===48) assert.equal(input.atMs,button==='leftBumper' ? 300 : 600);
        assert.deepEqual(stepPlayerAttackTick(state,view,input).outcomes,step.outcomes);
        assert.ok(step.settlements.every(s=>s.countAfter===1));
        for (const outcome of step.outcomes) {
          const id=outcome.targetInstanceId;
          if (!rows.has(id)) rows.set(id,[]);
          rows.get(id).push(outcome.amount);
        }
      }
      state=step.state; view=step.map; eventSequence=step.eventSequence;
    }
    assert.equal(rows.size,selection.targets.length);
    for (const id of selection.targets) {
      assert.deepEqual(rows.get(id),expected);
      assert.equal(view.mobs.find(m=>m.instanceId===id).skillHitCount,1);
    }
  }
}

function verifyAssassinate(plan, attacks, map) {
  const player = {worldX:0,worldY:0};
  for (const [facing, prior, rolls, cancel, expected] of [
    ['left',0,[0,0,0,40],false,1],
    ['right',0,[0,0,0,0],false,0],
    ['left',1,[21,22,23],true,2],
    ['right',2,[21,22,23],false,3],
  ]) {
    const initial = {plan:map,instanceGeneration:1,attackRngState:createAttackRandomSequence(rolls)};
    const mobs = createAttackMapState(initial).mobs.map(m=>({...m,skillHitCount:prior}));
    let view = createAttackMapState({...initial,mobs});
    let state = createPlayerAttackState({map:view,contentPlan:attacks,sceneEpoch:1});
    const dx = facing==='left' ? -50 : 50;
    const targets = mobs.map((mob,i)=>({instanceId:mob.instanceId,worldX:-dx,worldY:0,
      facing:'left',action:map.placements[i].kind==='free'?'fly':'stand',frameIndex:0}));
    const body = createBodyActionState(1);
    body.darkSightMs=100;
    let checks=0;
    const press = ()=>admitSkill(body,{plan,button:'east',locomotion:'stand',facing,
      selectReveal:attack=>{checks++;return planPlayerAttack(state,view,attack,player,targets);}});
    assert.equal(press().kind,'reveal');
    targets[0].worldX=dx;
    const request=press();
    assert.equal(checks,2);
    assert.equal(request.facing,facing);
    const selection=request.revealSelection;
    assert.deepEqual(selection.targets,[mobs[0].instanceId]);
    applyAdmission(body,request,plan);
    assert.equal(body.darkSightMs,0);
    state=beginPlayerAttack(state,body.activeCast,{ready:true,crossMapPreparing:false,selection}).state;
    let eventSequence=0;
    const amounts=[];
    while (state.cast && state.atMs<1700) {
      const atMs=state.atMs+20;
      const step=stepPlayerAttackTick(state,view,{sceneEpoch:1,mapGeneration:1,atMs,player,targets,
        cancel:cancel && atMs===1600 ? 'no-finisher' : null,eventSequence,numberSlots:0});
      assert.equal(step.state.error,null);
      amounts.push(...step.outcomes.map(o=>o.amount));
      ({state,map:view,eventSequence}=step);
    }
    assert.equal(state.atMs,prior===2 ? 700 : cancel ? 1600 : 1680);
    assert.deepEqual(amounts,rolls);
    assert.equal(view.mobs[0].skillHitCount,expected);
    assert.equal(view.mobs[0].life,expected===3 ? 'dying' : 'alive');
  }
}

function verifyPreset({plan, avatar}, base, map, field) {
  const attacks = withFormAttacks(base,plan);
  playerBodies(plan,avatar,plan.stamp);
  const visuals = prepareContactVisuals(avatar,plan);
  if (plan.energy) return verifyPunches(plan,avatar,visuals,attacks,map,field);
  if (plan.hero) return verifyHero(plan,avatar,visuals,attacks,map,field);
  if (plan.enchant) return verifyPaladin(plan,avatar,visuals,attacks,map,field);
  if (plan.combo) return verifyDawn(plan,avatar,visuals,attacks,map,field);
  if (plan.teleport) verifyMageHits(plan, attacks, map);
  if (plan.forms.normal.bindings.rightBumper===ICE_ARROW) verifyIceEffect(plan);
  if (plan.forms.normal.bindings.north===PHOENIX) verifyPhoenix(attacks,map);
  if (plan.shadowPartner) verifyPartner(plan, attacks, map);
  if (plan.revealAttackId) verifyAssassinate(plan, attacks, map);
  const main = plan.specs[plan.forms.normal.bindings.leftBumper];
  if (main?.prepare) {
    const body = createPresentationState(1);
    const context = {plan,locomotion:'stand',facing:'right',player:{worldX:0,worldY:0}};
    showCast(body,admitSkill(body,{...context,button:'leftBumper'}),plan,context);
    advancePresentation(body,{deltaMs:880,player:context.player});
    const before = presentationPhase(body,context);
    assert.deepEqual([before.action,before.frameIndex,before.facing],['alert5',2,'right']);
    advancePresentation(body,{deltaMs:20,player:{worldX:45,worldY:-30,facing:'left'}});
    const attack = presentationPhase(body,context);
    assert.deepEqual([attack.action,attack.frameIndex,attack.elapsedMs,attack.facing],['magic3',0,0,'left']);
    advancePresentation(body,{deltaMs:160,player:{worldX:75,worldY:0,facing:'right'}});
    const sparks = presentationPhase(body,context);
    assert.equal(sparks.effects.length,2);
    for (const row of sparks.effects) assert.deepEqual(row.origin,{worldX:45,worldY:-30});
    assert.equal(sparks.facing,'left');
  }
  const buttons = Object.entries(plan.forms.normal.bindings);
  if (plan.forms.armed) buttons.push(...Object.entries(plan.forms.armed.bindings).filter(([,id])=>plan.specs[id]));
  for (const [button,id] of buttons) {
    if (!id || id === plan.teleport?.id) continue;
    if (plan.teleport) {
      for (const locomotion of ['jump','fall']) {
        const admission = admitSkill(createPresentationState(1),{plan,button,locomotion,facing:'right'});
        assert.equal(admission.accepted,['12101006','12111006','2301002'].includes(id),id);
      }
    }
    const runtime = createMapRuntime(map, createMapInstanceAllocator(), {skillSeed:1,
      combatContext:{playerId:'player:adventure',playerSessionToken:'skills',sceneEpoch:1,contextRevision:0},
      attackRngState:createAttackRandomSequence(Array(64).fill(id==='4211006' ? 200 : 42))});
    const placement = map.placements[0];
    const movement = createMovementState({worldX:placement.worldX-(['3111004','3211004'].includes(id) ? 120 : attacks.skills[id]?.throwing ? 260 : id === '4201005' ? 50 : id === '5201002' ? 20 : 100),worldY:placement.worldY+1,
      facing:'right',segments:field.footholdCollisionPlan.segments});
    const source={x:placement.worldX,y:placement.worldY};
    const initialDrops=id==='4211006' ? spawnDrops(createDropField(),[],{source,
      items:Array(15).fill({art:'09000001',mode:2,ground:{...source,layer:0,platform:0}})}) : undefined;
    const host = createWorldTravelLogicalHost({runtime,fieldPlan:{...field,mobPlan:map},movement,skillPlan:plan,initialDrops,
      avatar,visuals,contentPlan:attacks,resultRandom:createContactRandomSequence({id:'result',words:Array(1000).fill(200)}),
      jitterRandom:createContactRandom({id:'jitter',seed:7})});
    try {
      if (id==='4201005' && plan.pickpocket) {
        assert.equal(host.admit({button:'north'}),true);
        for (let i=0;i<9;i++) host.prepareTicks(5).commit();
      }
      if (plan.specs[id]?.form === 'armed') assert.ok(host.admit({button:'east'}));
      assert.equal(host.admit({button}),true,id);
      if (id === '5221006') {
        assert.equal(host.inspect().body.activeBody.morphId,'1932000');
        assert.equal(host.admit({button,repeat:true}),false);
        assert.ok(host.admit({button}));
        assert.equal(host.inspect().body.activeBody.kind,'avatar');
        continue;
      }
      if (id === '5201002') {
        assert.equal(host.inspect().body.grenadeAt,0);
        assert.ok(host.admit({button,action:'up'}));
        assert.equal(host.admit({button,action:'up'}),false);
        assert.equal(host.inspect().attack.state.grenades.length,1);
      }
      if (id === '3221001') {
        assert.equal(host.inspect().body.activeCast.chargeMs,0);
        const trial = host.prepareTicks(8,{heldButtons:[button]});
        assert.throws(()=>trial.publish(()=>{throw Error('reject charge');}),/reject charge/);
        assert.equal(host.inspect().body.activeCast.chargeMs,0);
        // Let go before this map's first incoming knockback removes support.
        for (let i=0;i<5;i++) host.prepareTicks(8,{heldButtons:[button]}).commit();
        const held = host.inspect();
        assert.equal(held.body.activeCast.chargeMs,800);
        assert.equal(held.body.activeCast.body.action,'dash');
        assert.ok(!held.attack.state.volleys);
        assert.equal(host.admit({button,action:'up'}),true);
        assert.equal(host.inspect().body.activeCast.serial,held.body.activeCast.serial);
        assert.equal(host.inspect().body.activeCast.body.action,'shoot2');
        assert.ok(host.inspect().attack.state.volleys.pending[0].locks.length <= 3);
        assert.equal(host.admit({button,action:'up'}),false);
      }
      if (id === '3121004') {
        const results = [];
        for (let i=0;i<10;i++) {
          const tick = host.prepareTicks(8,{heldButtons:i<6 ? [button] : []});
          tick.commit();
          for (const {outgoing} of tick.preparedBusiness) results.push(...outgoing.outcomes);
          if (i===5) {
            assert.ok(host.inspect().body.activeCast.channel);
            assert.equal(host.inspect().attack.state.volleys.channel.pulse,8);
          }
        }
        assert.equal(host.inspect().body.activeCast,null);
        assert.ok(!host.inspect().attack.state.volleys);
        assert.ok(results.length>=3);
        assert.equal(new Set(results.map(r=>r.eventId)).size,results.length);
        continue;
      }
      if (id === plan.shadowPartner?.id) {
        assert.equal(host.inspect().body.partner.active,true);
        assert.equal(host.inspect().attack.state.cast,null);
        assert.equal(host.admit({button}),false);
        const tick = host.prepareTicks(5);
        assert.throws(()=>tick.publish(()=>{throw Error('reject partner');}),/reject partner/);
        assert.equal(host.inspect().body.partner.active,true);
        for (let i=0;i<15;i++) host.prepareTicks(5).commit();
        const active = host.inspect().body.partner;
        assert.ok(active.active && !('remainingMs' in active));
        const arrival = () => prepareBodyArrival(host.inspect().body,createBodyActionState(2)).partner;
        assert.equal(arrival().active,true);
        assert.equal(arrival().worldX,undefined);
        assert.equal(host.admit({button,repeat:true}),false);
        assert.equal(host.admit({button}),true);
        assert.equal(host.inspect().body.partner.active,false);
        assert.equal(arrival(),undefined);
        assert.equal(host.inspect().body.activeCast,null);
        assert.equal(host.admit({button,repeat:true}),false);
        assert.equal(host.admit({button}),true);
        assert.ok(host.inspect().body.partner.serial>active.serial);
        assert.equal(host.inspect().body.partner.active,true);
        continue;
      }
      if (id === '4211006') {
        assert.equal(host.inspect().body.pickpocketMs,180000);
        assert.equal(host.inspect().attack.state.cast,null);
        assert.equal(host.admit({button}),false);
        for (let i=0;i<9;i++) host.prepareTicks(5).commit();
        assert.equal(host.inspect().body.pickpocketMs,179100);
        assert.equal(host.admit({button,repeat:true}),false);
        assert.equal(host.admit({button}),true);
        assert.equal(host.inspect().body.pickpocketMs,0);
        assert.ok(host.inspect().drops.items.every(d=>d.state==='reserved'));
        const advance = ticks => {
          while (ticks>0) {host.prepareTicks(Math.min(8,ticks)).commit(); ticks-=8;}
        };
        advance(30);
        assert.equal(host.inspect().attack.feedback.numbers.length,0);
        advance(1);
        const {feedback} = host.inspect().attack;
        assert.deepEqual(feedback.numbers.slice(0,5).map(row=>row.ageMs),[0,-120,-240,-360,-480]);
        assert.deepEqual(feedback.numbers.slice(0,5).map(row=>row.outcome.amount),[600,600,600,600,600]);
        assert.equal(feedback.numbers[0].outcome.raw.length,15);
        createAttackFeedbackProjection(attacks).project(feedback,runtime);
        advance(2);
        assert.ok(host.inspect().drops.items.every(d=>d.state==='exploding'));
        advance(26);
        assert.equal(host.inspect().drops.items.length,0);
        assert.equal(host.inspect().attack.state.cast,null);
        assert.equal(host.admit({button}),true);
        advance(45);
        assert.equal(host.admit({button}),true);
        const empty = host.inspect();
        assert.equal(empty.body.pickpocketMs,0);
        assert.equal(empty.body.activeCast.skillId,id);
        assert.deepEqual(empty.attack.state.cast.selection.locks,[]);
        advance(33);
        assert.equal(host.inspect().attack.state.error,null);
        assert.equal(host.inspect().attack.feedback.numbers.length,0);
        assert.equal(host.inspect().drops.items.length,0);
        continue;
      }
      if (id === '4211002') {
        assert.equal(host.inspect().movement.worldX,movement.worldX+200);
        assert.equal(host.inspect().attack.state.cast.selection.originX,movement.worldX);
      }
      if (id === plan.darkSight?.id) {
        assert.equal(host.inspect().body.darkSightMs,200000);
        assert.equal(host.inspect().attack.state.cast,null);
        const tick = host.prepareTicks(6);
        assert.throws(()=>tick.publish(()=>{throw Error('reject hidden tick');}),/reject hidden tick/);
        assert.equal(host.inspect().body.darkSightMs,200000);
        host.prepareTicks(6).commit();
        assert.equal(host.inspect().body.darkSightMs,199880);
        assert.equal(host.admit({button:'rightBumper'}),false);
        assert.equal(host.admit({button,repeat:true}),false);
        assert.equal(host.admit({button}),true);
        assert.equal(host.inspect().body.darkSightMs,0);
        if (plan.revealAttackId) {
          const {cast} = host.inspect().attack.state;
          assert.equal(cast.skillId,'4221001');
          assert.equal(cast.selection.targets.length,1);
          const [original] = cast.selection.targets;
          const advance = ticks => {
            while (ticks>0) {host.prepareTicks(Math.min(ticks,8)).commit();ticks-=8;}
            return host.inspect();
          };
          assert.equal(host.admit({button:'north'}),false);
          assert.equal(advance(34).attack.feedback.numbers.length,0);
          const opening = advance(1).attack.feedback.numbers;
          assert.deepEqual(opening.map(n=>n.ageMs),[0,-240,-320]);
          const before = advance(44);
          assert.throws(()=>host.prepareTicks(1).publish(()=>{throw Error('reject finish');}),/reject finish/);
          assert.deepEqual(host.inspect().movement,before.movement);
          assert.equal(host.inspect().body.activeCast.body.action,'assassination');
          const finish = advance(1);
          assert.equal(finish.body.activeCast.body.action,'assassinationS');
          assert.equal(finish.movement.worldX,before.movement.worldX+100);
          const {attack,runtime:after} = advance(4);
          assert.equal(attack.state.error,null);
          assert.equal(attack.state.cast,null);
          assert.deepEqual(attack.feedback.numbers.map(row=>row.outcome.nodeIndex),[0,0,0,1]);
          assert.ok(attack.feedback.numbers.every(row=>row.outcome.targetInstanceId===original &&
            row.outcome.castSerial===cast.castSerial));
          assert.equal(after.mobs.find(m=>m.instanceId===original).combat.skillHitCount,1);
          assert.equal(advance(14).body.activeCast,null);
        } else assert.equal(host.inspect().body.activeCast,null);
        assert.equal(host.admit({button:'north'}),Boolean(plan.forms.normal.bindings.north));
        continue;
      }
      if (attacks.skills[id].summon) {
        assert.equal(host.admit({button,repeat:true}),false);
        const birth = host.prepareTicks(1);
        assert.throws(()=>birth.publish(()=>{throw new Error('reject summon');}),/reject summon/);
        assert.ok(!host.inspect().attack.state.companion);
        host.prepareTicks(1).commit();
        const first = host.inspect().attack;
        assert.equal(first.state.error,null);
        assert.equal(first.feedback.companion.action,'summoned');
        const sameMap = {fieldState:field.fieldState, movementState:host.inspect().movement};
        assert.throws(()=>host.prepareTeleport(sameMap).publish(()=>{throw new Error('reject gate');}),/reject gate/);
        assert.deepEqual(host.inspect().attack,first);
        host.prepareTeleport(sameMap).publish(()=>{});
        const carried = host.inspect().attack;
        assert.deepEqual(carried.state.companion,first.state.companion);
        assert.deepEqual(carried.feedback.companion,first.feedback.companion);
        for (let i=0;i<12;i++) host.prepareTicks(8).commit();
        assert.ok(host.admit({button:'leftBumper'}));
        assert.ok(host.admit({button}));
        host.prepareTicks(1).commit();
        const cancelled = host.inspect();
        assert.equal(cancelled.attack.state.companion.action,'die');
        assert.equal(cancelled.body.activeCast.skillId,plan.summonBindings?.leftBumper ?? plan.forms.normal.bindings.leftBumper);
        for (let i=0;i<10;i++) host.prepareTicks(8).commit();
        assert.ok(!host.inspect().attack.state.companion);
        continue;
      }
      assert.equal(host.admit({button}),false);
      const outcomes = [];
      const zone = attacks.skills[id].zone;
      const aim = host.inspect().attack.state.cast?.selection?.projectileLock;
      for (let i=0;i<(zone ? 31 : 10);i++) {
        const tick=host.prepareTicks(8);
        tick.commit();
        if (id === '4121007' && i === 4) {
          const {feedback} = host.inspect().attack;
          assert.equal(feedback.numbers.length,3);
          const first = feedback.numbers[0];
          feedback.numbers.forEach(({outcome,ageMs},line) => {
            assert.equal(outcome.numberAnchor.worldY,first.outcome.numberAnchor.worldY-30*line);
            assert.equal(ageMs,first.ageMs-120*line);
          });
          assert.equal(feedback.hits.length,3);
          const {nodes,dynamics} = createAttackFeedbackProjection(attacks).project(feedback,runtime);
          const labels = nodes.filter(n=>n.tag==='ms-damage-number');
          assert.deepEqual(labels.map(n=>Number(n.attrs['world-y'])),[0,1,2].map(i=>first.outcome.numberAnchor.worldY-30*i));
          const flashes = dynamics.filter(d=>feedback.hits.some(h=>h.key===d.key));
          assert.deepEqual(flashes.map(d=>d.orderKey.effectOrder[2]),feedback.numbers.map(n=>Number(n.outcome.eventId.split(':')[1])));
        }
        if (id === '4201005' && i === 1) {
          const {feedback} = host.inspect().attack;
          if (plan.pickpocket) {
            const {items} = host.inspect().drops;
            assert.ok(items.length>1 && items.length<=6);
            assert.ok(items.every((d,j)=>d.state==='waiting' && d.appear===items[0].appear+j*100));
            assert.ok(items.every(d=>d.ground.x>=d.from.x-50 && d.ground.x<d.from.x+50));
            assert.ok(new Set(items.map(d=>d.ground.x)).size>1);
          }
          assert.deepEqual(feedback.numbers.map(row=>row.ageMs),[0,-120,-240,-360,-480,-600]);
          assert.deepEqual(feedback.hits.map(row=>row.variant),[0,1,2,0,1,2]);
          const {nodes} = createAttackFeedbackProjection(attacks).project(feedback,runtime);
          assert.equal(nodes.filter(n=>n.tag==='ms-damage-number').length,1);
          assert.equal(nodes.filter(n=>n.tag==='ms-effect').length,1);
        }
        if (id === '4201005' && i === 5) {
          const {feedback} = host.inspect().attack;
          const {nodes} = createAttackFeedbackProjection(attacks).project(feedback,runtime);
          const rows = nodes.filter(n=>n.tag==='ms-damage-number');
          const y = feedback.numbers[0].outcome.numberAnchor.worldY;
          assert.deepEqual(rows.map(n=>Number(n.attrs['world-y'])),[y,y-30,y-60,y-90,y-120,y-150]);
          assert.deepEqual(rows.map(n=>Number(n.attrs['elapsed-ms'])),[640,520,400,280,160,40]);
        }
        if (id === '4211002' && i === 3) {
          const target = runtime.mobs.find(m=>m.combat.stunMs);
          assert.equal(target?.combat.stunMs,3900);
          assert.equal(host.inspect().attack.feedback.markers.length,1);
        }
        if (aim && (i+1)*160 === plan.specs[id].nodes[0]) {
          const shot = host.inspect().attack.state.projectile;
          assert.deepEqual(shot.flight.trace.end,aim.aim.point);
          const row = mapAttackTargetViews(runtime).find(t=>t.instanceId === aim.key);
          const templateId = runtime.mobs.find(t=>t.instanceId === aim.key).templateId;
          const template = map.templates.find(t=>t.templateId === templateId);
          const main = template.contact.actions[row.action][row.frameIndex].mainRect;
          const box = contactWorldRect(main,template.mirroring === 'fixed' ? 'left' : row.facing,row);
          assert.ok(box.right < shot.flight.startX);
          assert.equal(shot.worldX,shot.flight.startX+(row.worldX-aim.parentX));
          assert.equal(shot.worldY,shot.flight.trace.start.y+(row.worldY-aim.parentY));
        }
        for (const {outgoing} of tick.preparedBusiness) outcomes.push(...outgoing.outcomes);
      }
      const {attack,body,movement:after} = host.inspect();
      assert.equal(attack.state.error,null);
      if (zone) {
        assert.equal(attack.state.areas.zones[0].id,id);
        assert.equal(attack.feedback.areas.zones[0].ageMs,attack.state.areas.zones[0].ageMs);
        assert.ok(outcomes.every(o=>o.committedAtMs === plan.specs[id].nodes[0]+3500));
        const tracks = areaTracks(attack.feedback,runtime,1);
        const tiles = tracks.filter(t=>!t.owner);
        assert.equal(tiles.length,1);
        if (id === '2111003') assert.ok(tiles[0].clip.particles.mist);
        else assert.ok(tiles[0].clip.fixedSurface);
        for (const hit of outcomes) {
          const marker = tracks.find(t=>t.owner?.instanceId === hit.targetInstanceId);
          assert.ok(marker?.clip.frames[0].resource.key.startsWith('skill/'+id+'/mob/'));
          assert.ok(Number.isFinite(marker.origin.worldX) && Number.isFinite(marker.origin.worldY));
        }
      }
      if (attacks.skills[id].projectile?.mode === 'locked') {
        // Crossing behind the muzzle during wind-up keeps the original incarnation.
        assert.ok(aim);
        assert.deepEqual(outcomes.map(o=>o.targetInstanceId),[aim.key]);
        assert.ok(aim.aim.point.x >= aim.aim.box.left && aim.aim.point.x <= aim.aim.box.right);
      }
      if (id === '2301002') assert.deepEqual(outcomes,[]);
      else assert.ok(outcomes.length, id);
      assert.equal(attack.state.cast, null);
      assert.ok(!attack.state.projectile);
      if (id === '2211002' || id === '3211003') assert.ok(runtime.mobs.some(m=>m.combat.freezeMs > 0));
      const targets = new Set(outcomes.map(o=>o.targetInstanceId));
      assert.equal(outcomes.length,targets.size * attacks.skills[id].lines);
      if (id === '5201004') assert.ok(runtime.mobs.some(m=>m.combat.stunMs > 0));
      if (plan.specs[id]?.form === 'armed') assert.equal(body.activeBody.morphId,'1932000');
      assert.equal(runtime.mobs.filter(m=>m.combat.skillHitCount===1).length,targets.size);
      if (zone) {
        assert.deepEqual(attack.state.areas.zones[0].origin,{worldX:movement.worldX,worldY:movement.worldY});
        assert.ok(Math.abs(after.worldY-attack.state.areas.zones[0].origin.worldY) > 250);
      }
      if (id === '1321003') {
        assert.equal(after.worldX-movement.worldX,179);
        assert.equal(body.reuseDeadlineBySkill[id],1770);
      }
      if (id === '1311006') {
        assert.equal(body.activeCast,null);
        assert.equal(host.admit({button:'leftBumper'}),false);
      }
    } finally { host.close(0); }
  }
}

function verifyDawn(plan,avatar,visuals,attacks,map,field) {
  const moves = {leftBumper:['11001003','11101004'],rightBumper:['11001002','11111004'],east:['1111008','11111006']};
  const placement = map.placements[0];
  for (const [button,ids] of Object.entries(moves)) for (const [on,id] of ids.entries()) {
    const runtime = createMapRuntime(map,createMapInstanceAllocator(),{skillSeed:1,
      combatContext:{playerId:'player:adventure',playerSessionToken:'skills',sceneEpoch:1,contextRevision:0},
      attackRngState:createAttackRandomSequence(Array(128).fill(200))});
    const movement = createMovementState({worldX:placement.worldX-(id==='11101004' ? 180 : 50),
      worldY:placement.worldY+1,facing:'right',segments:field.footholdCollisionPlan.segments});
    const host = createWorldTravelLogicalHost({runtime,fieldPlan:{...field,mobPlan:map},movement,skillPlan:plan,
      avatar,visuals,contentPlan:attacks,resultRandom:createContactRandomSequence({id:'result',words:Array(1000).fill(200)}),
      jitterRandom:createContactRandom({id:'jitter',seed:7})});
    const inspect=()=>host.inspect();
    const run=ticks=>{
      const rows=[];
      while (ticks>0) {
        const n=Math.min(ticks,5), step=host.prepareTicks(n);
        for (const {outgoing} of step.preparedBusiness) rows.push(...outgoing.outcomes);
        step.commit();
        assert.equal(inspect().attack.state.error,null,id);
        ticks-=n;
      }
      return rows;
    };
    const press=key=>assert.equal(host.admit({button:key}),true,id+' '+key);
    try {
      if (on) {
        press('north');
        assert.equal(inspect().body.combo.orbs,0);
        assert.equal(host.admit({button:'north'}),false);
        run(45);
        assert.equal(host.admit({button:'north',repeat:true}),false);
        if (button==='rightBumper') {
          press('north');
          assert.equal(inspect().body.combo,null);
          assert.equal(inspect().body.activeCast,null);
          press('north');
          run(45);
        }
      }
      press(button);
      const cast=inspect().body.activeCast;
      assert.equal(cast.skillId,id);
      const due=Math.ceil(cast.dawn.atMs/20);
      assert.equal(run(due-1).length,0);
      const attempt=host.prepareTicks(1);
      assert.throws(()=>attempt.publish(()=>{throw Error('reject release');}),/reject release/);
      assert.equal(inspect().body.combo?.orbs,on ? 0 : undefined);
      const rows=run(Math.ceil(cast.body.durationMs/20)-due+1);
      assert.ok(rows.length,id+' hit');
      const n=attacks.skills[id].lines;
      assert.equal(rows.length,new Set(rows.map(r=>r.targetInstanceId)).size*n,id+' lines');
      assert.equal(inspect().attack.state.cast,null);
      assert.ok(!inspect().attack.state.projectile);
      createAttackFeedbackProjection(attacks).project(inspect().attack.feedback,runtime);
      if (!on) {
        if (id==='1111008') assert.ok(inspect().attack.feedback.markers.length);
        continue;
      }
      const before=inspect().body.combo.orbs;
      assert.ok([1,2].includes(before),id+' once per cast');
      press('north');
      const panic=inspect().body.activeCast;
      assert.equal(panic.skillId,'11111002');
      run(Math.ceil(panic.dawn.atMs/20)-1);
      assert.equal(inspect().body.combo.orbs,before);
      run(1);
      assert.equal(inspect().body.combo,null);
      assert.equal(inspect().body.activeCast.skillId,'11111002');
      run(25);
      press('east');
      assert.equal(inspect().body.activeCast.skillId,'1111008');
    } finally {host.close();}
  }
}

function warriorHarness(plan,avatar,visuals,attacks,map,field) {
  const placement=map.placements[0];
  return (gap=50,word=42,incoming=200)=> {
    const runtime=createMapRuntime(map,createMapInstanceAllocator(),{skillSeed:1,
      combatContext:{playerId:'player:adventure',playerSessionToken:'skills',sceneEpoch:1,contextRevision:0},
      attackRngState:createAttackRandomSequence(Array(128).fill(word))});
    const movement=createMovementState({worldX:placement.worldX-gap,worldY:placement.worldY+1,
      facing:'right',segments:field.footholdCollisionPlan.segments});
    const host=createWorldTravelLogicalHost({runtime,fieldPlan:{...field,mobPlan:map},movement,skillPlan:plan,
      avatar,visuals,contentPlan:attacks,resultRandom:createContactRandomSequence({id:'result',words:Array(1000).fill(incoming)}),
      jitterRandom:createContactRandom({id:'jitter',seed:7})});
    const run=ticks=>{
      const outgoing=[];
      while (ticks>0) {
        const n=Math.min(ticks,5),step=host.prepareTicks(n);
        for (const row of step.preparedBusiness) outgoing.push(row.outgoing);
        step.commit();
        ticks-=n;
      }
      assert.equal(host.inspect().attack.state.error,null);
      return outgoing;
    };
    return {runtime,host,run};
  };
}

// Keep the real map, contact checks and player transactions. Incoming MISS
// isolates the two measured strides from unrelated knockback on this platform.
function verifyPunches(plan,avatar,visuals,attacks,map,field) {
  const start=warriorHarness(plan,avatar,visuals,attacks,map,field);
  const trials = plan.energy
    ? [['5101002','leftBumper'],['5101003','rightBumper'],['15101003','east'],
       ['15101005','leftBumper',1],['5121002','rightBumper',1],['15111007','east',1]]
    : [['5101003','rightBumper'],['5101004','east',1],['5121001','east',2]];
  for (const [id,button,toggles=0] of trials) {
    const {host,run,runtime}=start(100,42,0);
    const facing=id==='5101002' ? 'left' : 'right';
    const press=(button,action='down')=>host.admit({button,action,intent:{facing}});
    const advance=ticks=>run(ticks).flatMap(row=>row.outcomes);
    try {
      const before=host.inspect();
      for (let i=0;i<toggles;i++) {
        assert.ok(press('north'));
        assert.equal(host.admit({button:'north',repeat:true}),false);
      }
      if (plan.energy && toggles) {
        const {body}=host.inspect();
        assert.equal(body.energy,true);
        assert.deepEqual(body.activeBody,before.body.activeBody);
        assert.equal(prepareBodyArrival(body,createBodyActionState(2)).energy,true);
      }
      assert.ok(press(button),id+' admission');
      const cast=host.inspect().body.activeCast;
      assert.equal(cast.skillId,id);
      assert.equal(press('north'),false,id+' busy');
      if (cast.chargeMs!==undefined) {
        assert.equal(advance(55).length,0);
        assert.equal(host.inspect().body.activeCast.chargeMs,1000);
        assert.ok(press(button,'up'));
        const released=host.inspect().body.activeCast;
        assert.equal(released.serial,cast.serial);
        assert.equal(released.body.action,'screw');
        assert.equal(press(button,'up'),false);
      }
      const releasedAt=host.inspect().body.elapsedMs;
      const ticks=id==='5101003' ? 39 : id==='5101002' ? 24 : id==='5121001' ? 54 : 8;
      const hits=advance(ticks);
      const {body,attack}=host.inspect();
      if (id==='5101003') {
        assert.deepEqual(hits.map(h=>h.committedAtMs),[420,780]);
        assert.deepEqual(attack.feedback.hits.map(h=>h.variant),[0,1]);
        assert.equal(hits[0].targetInstanceId,hits[1].targetInstanceId);
        assert.equal(body.reuseDeadlineBySkill[id],1140);
        advance(18);
        assert.ok(press(button));
      } else if (id==='5101002') {
        assert.ok(runtime.mobs.some(m=>m.combat.stunMs===1000));
        assert.ok(attack.feedback.markers.length);
        assert.equal(body.reuseDeadlineBySkill['15101003'],1960);
        advance(24);
        assert.equal(host.inspect().movement.worldX-before.movement.worldX,129);
        assert.equal(press('east'),false);
        assert.ok(press('rightBumper'));
      } else if (cast.chargeMs!==undefined) {
        assert.equal(host.inspect().movement.worldX-before.movement.worldX,130);
        assert.equal(body.reuseDeadlineBySkill[id],releasedAt+1450);
        if (plan.energy) assert.equal(body.reuseDeadlineBySkill['5101002'],releasedAt+1450);
      } else if (plan.energy) {
        hits.push(...advance(80));
        assert.ok(!host.inspect().attack.state.projectile);
        assert.ok(press('north'));
        assert.equal(host.inspect().body.energy,false);
      }
      assert.ok(hits.length,id+' real receivers');
      const keys=new Set(hits.map(h=>h.targetInstanceId));
      assert.equal(hits.length,id==='5101003' ? 2 : keys.size);
      assert.ok(keys.size<=attacks.skills[id].maxTargets);
      assert.equal(runtime.mobs.filter(m=>m.combat.skillHitCount===1).length,keys.size);
      createAttackFeedbackProjection(attacks).project(host.inspect().attack.feedback,runtime);
    } finally {host.close();}
  }
}

function verifyHero(plan,avatar,visuals,attacks,map,field) {
  // Drive the actual visual adapter as well as the logical host. The toggle
  // and the automatic swing share an ID but must not play each other's clips.
  const visual=createPresentationState(1);
  const pressVisual=button=>{
    const admission=admitSkill(visual,{plan,button,facing:'right',locomotion:'stand'});
    assert.ok(admission.accepted,button);
    showCast(visual,admission,plan);
  };
  const tick=deltaMs=>advancePresentation(visual,{plan,deltaMs});
  pressVisual('east');
  assert.equal(visual.effects.length,1);
  assert.equal(visual.effects[0].pose,undefined);
  assert.equal(visual.activeCast.body.action,'alert2');
  tick(600);
  pressVisual('rightBumper');
  tick(visual.activeCast.body.durationMs);
  pressVisual('rightBumper');
  const {hero}=visual.activeCast;
  assert.ok(hero.proc);
  applyHeroRelease(visual,{hero,hit:true,follow:heroFollowUp(hero,plan.hero.final)});
  tick(visual.activeCast.body.durationMs);
  assert.deepEqual(visual.effects.map(e=>e.pose),['stabOF']);
  assert.equal(visual.activeCast.body.action,'stabOF');
  tick(visual.activeCast.body.durationMs);
  pressVisual('north');
  tick(900);
  assert.ok(!visual.finalAttack && !visual.combo.orbs);
  pressVisual('leftBumper');
  assert.deepEqual(visual.effects.map(e=>e.finish).filter(Boolean),[1]);
  applyHeroRelease(visual,{hero:visual.activeCast.hero,hit:true});
  tick(visual.activeCast.body.durationMs);
  const orbs=visual.combo.orbs;
  assert.ok([1,2].includes(orbs));
  pressVisual('east');
  tick(900);
  pressVisual('north');
  const arrival=prepareBodyArrival(visual,createPresentationState(2));
  assert.equal(arrival.stanceMs,orbs*5000-900);
  assert.ok(!arrival.combo && !arrival.activeCast);
  advancePresentation(arrival,{deltaMs:arrival.stanceMs});
  assert.equal(arrival.stanceMs,0);

  const start=warriorHarness(plan,avatar,visuals,attacks,map,field);
  for (const [button,skill,condition] of [['leftBumper','1111006','stunMs'],['rightBumper','1111004','blindMs']]) {
    const {host,run,runtime}=start();
    const press=button=>assert.ok(host.admit({button,intent:{facing:'right'}}),skill+' '+button);
    try {
      press('north');
      assert.equal(host.inspect().body.combo.orbs,0);
      assert.ok(!host.admit({button:'north'}));
      run(45);
      assert.ok(!host.admit({button:'east'}));
      press(button);
      const cast=host.inspect().body.activeCast;
      assert.equal(cast.skillId,skill);
      const due=Math.ceil(cast.hero.atMs/20);
      run(due-1);
      assert.equal(host.inspect().body.combo.orbs,0);
      const rejected=host.prepareTicks(1);
      assert.throws(()=>rejected.publish(()=>{throw Error('reject release');}),/reject release/);
      assert.equal(host.inspect().body.combo.orbs,0);
      const rows=run(1)[0].outcomes;
      assert.ok(rows.length && rows.every(r=>r.amount===42 && r.skillId===skill),skill+' hit');
      assert.ok(runtime.mobs.some(m=>m.combat[condition]>0),condition);
      const before=host.inspect().body.combo.orbs;
      assert.ok([1,2].includes(before));
      createAttackFeedbackProjection(attacks).project(host.inspect().attack.feedback,runtime);
      run(Math.ceil(cast.body.durationMs/20)-due);
      press('east');
      assert.equal(host.inspect().body.combo.orbs,0);
      assert.equal(host.inspect().body.stanceMs,5000*before);
      run(45);
      press('north');
      assert.equal(host.inspect().body.combo,null);
      assert.equal(host.inspect().body.stanceMs,5000*before-900);
      press('east');
      assert.ok(host.inspect().body.finalAttack);
      run(30);
      press('north');
      assert.equal(host.inspect().body.finalAttack,false);
      assert.ok(host.inspect().body.stanceMs>0);
    } finally {host.close();}
  }
  // A pre-rolled follow-up cannot start on a miss or acquire a new target.
  {
    const {host,run}=start(50,0);
    try {
      assert.ok(host.admit({button:'east'}));
      run(30);
      for (const button of ['leftBumper','rightBumper']) {
        assert.ok(host.admit({button,intent:{facing:'right'}}));
        const rows=run(Math.ceil(host.inspect().body.activeCast.body.durationMs/20)).flatMap(row=>row.outcomes);
        assert.ok(rows.length && rows.every(hit=>hit.kind==='miss'));
        assert.equal(host.inspect().body.activeCast,null);
        assert.equal(host.inspect().attack.state.cast,null);
      }
    } finally {host.close();}
  }
  for (const [button,id] of [['leftBumper','1001005'],['rightBumper','1001004']]) {
    const {host,run,runtime}=start();
    try {
      // Serial 2 misses the proc roll, serial 3 succeeds.
      assert.ok(host.admit({button:'east'}));
      run(30);
      for (let serial=2;serial<=3;serial++) {
        assert.ok(host.admit({button,intent:{facing:'right'}}));
        const cast=host.inspect().body.activeCast;
        assert.equal(cast.skillId,id);
        assert.equal(cast.hero.proc,serial===3);
        assert.equal(cast.hero.durationMs,cast.body.durationMs);
        const rows=run(Math.ceil(cast.body.durationMs/20)).flatMap(r=>r.outcomes);
        assert.ok(rows.length && rows.every(r=>r.amount===42 && r.skillId===id),id+' hit');
        if (serial===2) {
          assert.equal(host.inspect().body.activeCast,null);
          continue;
        }
        const follow=host.inspect().body.activeCast;
        assert.equal(follow.skillId,'1100003');
        assert.equal(follow.body.durationMs,742);
        assert.ok(!host.admit({button:'north'}));
        const hits=run(Math.ceil(follow.body.durationMs/20)).flatMap(r=>r.outcomes);
        assert.ok(hits.length && hits.every(r=>r.amount===42 && r.skillId==='1100003'));
        assert.deepEqual(hits.map(r=>r.targetInstanceId),rows.map(r=>r.targetInstanceId));
        assert.equal(host.inspect().attack.state.cast,null);
        assert.equal(host.inspect().body.activeCast,null);
        createAttackFeedbackProjection(attacks).project(host.inspect().attack.feedback,runtime);
      }
    } finally {host.close();}
  }
}

function verifyPaladin(plan,avatar,visuals,attacks,map,field) {
  const start=warriorHarness(plan,avatar,visuals,attacks,map,field);
  for (const [level,button,id] of [[0,'leftBumper','1001005'],[0,'rightBumper','1001004'],
    [1,'leftBumper','1211002'],[1,'rightBumper','1221009'],[2,'leftBumper','1211002'],[2,'rightBumper','1221009']]) {
    const {runtime,host,run}=start();
    try {
      for (let i=0;i<level;i++) {
        assert.ok(host.admit({button:'north'}));
        assert.ok(!host.admit({button:'north'}));
        run(45);
      }
      assert.ok(host.admit({button,intent:{facing:'right'}}));
      const cast=host.inspect().body.activeCast;
      assert.equal(cast.skillId,id);
      const rows=run(Math.ceil(cast.paladin.atMs/20)).flatMap(r=>r.outcomes);
      assert.ok(rows.length,id+' hit');
      assert.equal(rows.length,new Set(rows.map(r=>r.targetInstanceId)).size);
      assert.ok(rows.every(r=>r.amount===42 && r.skillId===id));
      const {body,attack}=host.inspect();
      assert.equal(body.enchant,[undefined,'1211004','1211006'][level]);
      if (level) assert.ok(rows.every(r=>r.variant===(level===1?2:1)));
      if (level===2) {
        assert.ok(runtime.mobs.some(m=>m.combat.freezeMs>0));
        assert.ok(runtime.mobs.every(m=>!m.combat.stunMs));
      }
      if (level===1 && button==='leftBumper') assert.ok(runtime.mobs.some(m=>m.combat.stunMs>0));
      assert.equal(attack.state.cast,null);
      createAttackFeedbackProjection(attacks).project(attack.feedback,runtime);
    } finally {host.close();}
  }
  const {runtime,host,run}=start(140);
  try {
    assert.ok(host.admit({button:'east'}));
    run(50);
    assert.equal(host.inspect().body.magnet.elapsedMs,1000);
    assert.ok(host.admit({button:'east',action:'up',intent:{facing:'right'}}));
    const attempt=host.prepareTicks(1);
    assert.throws(()=>attempt.publish(()=>{throw Error('reject magnet');}),/reject magnet/);
    assert.equal(runtime.attackRngState.cursor,0);
    const [released]=run(1);
    assert.ok(released.catches.some(c=>c.success));
    assert.equal(released.outcomes.length+released.settlements.length,0);
    assert.equal(runtime.attackRngState.cursor,released.catches.length);
    assert.ok(runtime.mobs.every(m=>m.combat.skillHitCount===0));
    assert.ok(runtime.mobs.some(m=>m.combat.recoil?.kind==='pull'));
    assert.ok(!host.admit({button:'east',action:'up'}));
    assert.ok(!host.admit({button:'east'}));
    const projection=createAttackFeedbackProjection(attacks).project(host.inspect().attack.feedback,runtime);
    assert.ok(projection.nodes.some(n=>n.key.endsWith(':catch')));
    const [{targetInstanceId}]=released.catches;
    const before=mapAttackTargetViews(runtime).find(m=>m.instanceId===targetInstanceId);
    run(2);
    const after=mapAttackTargetViews(runtime).find(m=>m.instanceId===targetInstanceId);
    assert.ok(after.worldX<before.worldX);
  } finally {host.close();}
  // A tap uses one chance draw. Resistance spends that slot without dealing damage or moving the target.
  const tap=start(140,99);
  try {
    assert.ok(tap.host.admit({button:'east'}));
    assert.ok(tap.host.admit({button:'east',action:'up',intent:{facing:'right'}}));
    const [release]=tap.run(1);
    assert.deepEqual(release.catches.map(c=>c.success),[false]);
    assert.equal(release.outcomes.length+release.settlements.length,0);
    assert.equal(tap.runtime.attackRngState.cursor,1);
    assert.ok(tap.runtime.mobs.every(m=>!m.combat.recoil && !m.combat.skillHitCount));
    const {feedback}=tap.host.inspect().attack;
    assert.equal(feedback.hits[0].catchTrack,'catchFail');
    assert.equal(feedback.numbers.length,0);
    createAttackFeedbackProjection(attacks).project(feedback,tap.runtime);
  } finally {tap.host.close();}
}
