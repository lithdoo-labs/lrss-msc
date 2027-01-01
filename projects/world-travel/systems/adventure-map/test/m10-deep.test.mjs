import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceControls } from '../combat/map-combat-phases.mjs';
import { createSkillRandom, drawAreaIndex, validateSkillRandom } from '../combat/mob/mob-skill-random.mjs';
import { projectControlFeedback } from '../presentation/combat/mob-skill-feedback.mjs';
import { renderActions } from '../presentation/mob-images.mjs';

test('deep render references share equal images without changing the source or frame geometry', () => {
  const frame = (key, origin, width=20) => ({
    resource:{namespace:'Mob',key,contentVersion:'same'}, width, height:10, origin,
  });
  const actions = {
    attack1:{frames:[frame('a',1)]},
    attack2:{frames:[frame('b',2),frame('c',3,21)]},
  };
  assert.equal(renderActions({actions}), actions);
  const output = renderActions({actions,shareBodies:true});
  const [shared, different] = output.attack2.frames;
  assert.equal(shared.resource,output.attack1.frames[0].resource);
  assert.equal(shared.origin,2);
  assert.equal(different.resource.key,'c');
  assert.equal(actions.attack2.frames[0].resource.key,'b');
});

test('area replay is independent of skill probability and mist draws', () => {
  const initial = {...createSkillRandom(42),tileCursor:27};
  const run = () => {
    const runtime = {skillRandom:initial};
    const choices = [9,8,7,6,5].map(count=>drawAreaIndex(runtime,count));
    validateSkillRandom(runtime.skillRandom);
    const {areaCursor,...other} = runtime.skillRandom;
    assert.ok(areaCursor>=5);
    assert.deepEqual(other,initial);
    return choices;
  };
  assert.deepEqual(run(),run());
});

test('poison, curse and darkness coexist, ignore duplicate releases and expire separately', () => {
  const skillRandom = createSkillRandom(17);
  const runtime = {plan:{mapId:'220070400'},instanceGeneration:1,skillRandom};
  const releases = ['poison','curse','darkness'].map((family,i)=>({
    instanceId:1, templateId:'8170000', serial:i+1,
    binding:{family, skillId:[125,124,121][i], level:1, probabilityPercent:100,
      durationMs:i===2?30000:60000, clips:{affected:{frames:[]}}},
  }));
  let prior={playerEffects:[],applicationSequence:0};
  for(let t=0;t<=60000;t+=20){
    prior=advanceControls(prior,t<=20?releases:[],runtime);
    assert.equal(prior.applicationSequence,3);
    assert.equal(prior.playerEffects.length,t<30000?3:t<60000?2:0);
    assert.equal(prior.playerEffects.some(slot=>slot.family==='darkness'),t<30000);
    assert.equal(prior.playerEffects[0]?.elapsedMs,t===60000?undefined:t);
    assert.equal(prior.dispelReleased,false);
    assert.equal(runtime.skillRandom,skillRandom);
  }
});

test('deep curse stays centered on the player while darkness follows the current head', () => {
  const visual = {kind: 'morph', actions: {stand: [{top: -76, height: 78}, {top: -65, height: 67}]}};
  const context = {sceneEpoch: 1, playerSessionToken: 'local'};
  const player = {worldX: 100, worldY: 250};
  const frames = [{width: 66, height: 68, origin: [34, 90], durationMs: 100,
    resource: {namespace: 'resource.Effect', key: 'fixture', contentVersion: 'sha256:' + 'a'.repeat(64)}}];
  const project = (family, frame, metadata) => {
    const slot = {family, affected: {frames, ...metadata}, elapsedMs: 0, applicationSequence: 1};
    const {node} = projectControlFeedback(slot, context, 'body', visual,
      {action: 'stand', 'frame-index': String(frame)}, player);
    return [Number(node.attrs['world-x']), Number(node.attrs['world-y'])];
  };
  assert.deepEqual(project('curse', 0, {repeat: 1}), [100, 250]);
  assert.deepEqual(project('darkness', 0, {pos: 1}), [148, 174]);
  assert.deepEqual(project('darkness', 1, {pos: 1}), [148, 185]);
});

test('curse levels share one live slot, preserving the accepted clip, duration and probability stream', () => {
  const runtime = {plan:{mapId:'222010201'}, instanceGeneration:1, skillRandom:createSkillRandom(1)};
  const release = (level, durationMs, probabilityPercent) => ({
    instanceId:'caster:' + level, templateId:level === 4 ? '5100004' : '8170000', serial:1,
    binding:{family:'curse', skillId:124, level, durationMs, probabilityPercent, clips:{affected:{repeat:1, frames:[]}}},
  });
  // Use distinct clip objects even when the installed PNGs are identical.
  const fox = release(4, 15000, 30), deep = release(1, 60000, 50);
  const first = advanceControls({playerEffects:[], applicationSequence:0}, [deep, fox], runtime);
  assert.equal(first.playerEffects.length, 1);
  assert.equal(first.playerEffects[0].affected, deep.binding.clips.affected);
  assert.equal(runtime.skillRandom.cursor, 1);
  const expiring = {...first, playerEffects:[{...first.playerEffects[0], elapsedMs:59980, remainingMs:20}]};
  const replaced = advanceControls(expiring, [fox, deep], runtime);
  assert.equal(runtime.skillRandom.cursor, 2);
  assert.equal(replaced.applicationSequence, 2);
  assert.equal(replaced.playerEffects.length, 1);
  assert.equal(replaced.playerEffects[0].affected, fox.binding.clips.affected);
  assert.equal(replaced.playerEffects[0].remainingMs, 15000);
  const duplicate = advanceControls(replaced, [fox], runtime);
  assert.equal(runtime.skillRandom.cursor, 2);
  assert.equal(duplicate.playerEffects[0].remainingMs, 14980);
  assert.equal(duplicate.playerEffects[0].applicationSequence, 2);
});
