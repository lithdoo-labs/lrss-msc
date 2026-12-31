import assert from 'node:assert/strict';
import {RENDER_RESOURCE_DEFAULTS} from '../../../src/presentation/resources/render-resource-service.mjs';
import {MOB_RENDER_LIMITS} from '../../../src/presentation/components/ms-mob/src/limits.mjs';
import {validateMobData} from '../../../src/presentation/components/ms-mob/src/validate.mjs';
import {validateEffectData} from '../../../src/presentation/components/ms-skill-visual/src/validate.mjs';
import {SKILL_PRELOAD_LIMITS} from '../../../src/presentation/components/ms-skill-visual/src/skill-preload-policy.mjs';
import {imageAccounting, marketCosts, recordPeaks, union} from '../../shared/avatar-presets/resource-audit.mjs';
import {BALROG_COUNTS, configureEncounter} from '../systems/game-settings/encounters.mjs';

// The skill preload minimum can grow. The render service has an independent ceiling.
export function sceneCosts(base,actions,measure,limit=RENDER_RESOURCE_DEFAULTS.maxDecodedBytes) {
  const singles=[],pairs=[];
  function account(...group) {
    const cost=measure(union(base,...group.map(a=>a.keys)));
    const names=group.map(a=>a.name);
    assert.ok(cost.rgba<=limit,'scene decoded limit exceeded '+names.join(' + '));
    return {actions:names,...cost};
  }
  actions.forEach((a,i)=>{
    singles.push(account(a));
    for (const b of actions.slice(i)) pairs.push(account(a,b));
  });
  return {base:account(),singles,pairs};
}

// A playing group (including its effect) and one candidate per caster. Keep
// witnesses for all three maxima without serializing 784 rows per loadout.
function concurrentCosts(base,groups,measure,onGroup) {
  const pairs=groups.map(group=>group.flatMap((a,i)=>group.slice(i).map(b=>({
    actions:[a.name,b.name],keys:union(a.keys,b.keys)}))));
  const result={combinations:0};
  for (const a of pairs[0]) for (const b of pairs[1]) {
    const keys=union(a.keys,b.keys), actions=[...a.actions,...b.actions];
    const cost=measure(union(base,keys));
    assert.ok(cost.rgba<=RENDER_RESOURCE_DEFAULTS.maxDecodedBytes,'parallel scene limit '+actions);
    for (const metric of ['rgba','raw','images']) {
      if (!result[metric] || result[metric][metric]<cost[metric]) result[metric]={actions,...cost};
    }
    result.combinations++;
    onGroup(keys,actions);
  }
  return result;
}

export function auditComponents(field) {
  const counts={bodies:0,effects:0,actions:0};
  const validate=(key,check)=>{
    try {check();} catch(cause) {throw new Error(field.mapId+' '+key+' '+cause.message,{cause});}
  };
  for (const node of field.root.children) {
    if (node.tag==='ms-effect') {
      validate(node.key,()=>validateEffectData(node.data));
      counts.effects++;
    }
    const body=node.children?.find(child=>child.tag==='ms-mob');
    if (body) {
      validate(body.key,()=>validateMobData(body.data));
      counts.bodies++;
    }
  }
  for (const [template,groups] of Object.entries(field.boss?.onDemand ?? {})) {
    for (const [name,{body,effect}] of Object.entries(groups)) {
      const key=template+'/'+name;
      if (name.startsWith('skill')) validate(key,()=>validateEffectData({clip:body}));
      else validate(key,()=>validateMobData({presentation:{sceneEpoch:field.sceneEpoch,bodyKey:key},
        mirroring:'fixed',actions:{[name]:body},auxiliaryResources:[]}));
      if (effect) validate(key+'/effect',()=>validateEffectData({clip:effect}));
      counts.actions++;
    }
  }
  return counts;
}

const decode = entry => JSON.parse(Buffer.from(entry.body, 'base64'));

function* encounterVariants(content) {
  for (const entry of content) {
    if (entry.namespace !== 'struct.BossBattleField') continue;
    const field = decode(entry);
    yield field;
    if (field.boss?.event.parallel) {
      for (const pianusMode of ['left', 'right']) yield configureEncounter(field, {pianusMode});
    }
  }
}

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
  const components=[],residency=[];
  let market;
  for (const field of encounterVariants(content)) {
    const side = field.boss?.event.side;
    components.push({map:field.mapId,...(side && {side}),...auditComponents(field)});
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
        const witness = {map:f.mapId, role, count, ...(side && {side})};
        if (ship) {
          const actual = f.boss.numbers.length;
          const expected = role==='bishop' || role==='striker' ? 2*Math.min(6,count)+Math.min(3,count)
            : role==='brawler' ? Math.max(5,2*Math.min(6,count),Math.min(field.boss.numbers.length,count*f.boss.linesPerSlot))
            : role==='marksman' ? Math.max(Math.min(field.boss.numbers.length,count*f.boss.linesPerSlot), 3*Math.min(6,count)+Math.min(4,count))
            : role==='captain' ? Math.min(42,8+8*Math.min(6,count))
            : role==='hero' ? 18 : role==='paladin' ? 12 : role==='dawn-warrior' ? 42
            : role==='chief-bandit' ? 12+5*Math.min(6,count)
            : Math.max(role==='night-lord' ? 36 : role==='archer' ? 24 : 0, Math.min(field.boss.numbers.length, count*f.boss.linesPerSlot));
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
        const world = f.root.children.filter(n=>n.key!==f.player.nodeKey && n.tag!=='ms-effect');
        const body = preset?.avatar ?? f.root.children.find(n=>n.key===f.player.nodeKey);
        const complete = union(resident,render([world,body]));
        const scene={...witness,...sceneCosts(complete,deferred.filter(a=>a.name),measure)};
        residency.push(scene);
        if (f.boss?.event.parallel) {
          const groups=f.boss.event.sequence.map(id=>deferred.filter(a=>a.name.startsWith(id+'/')));
          assert.equal(groups.length,2);
          scene.parallel=concurrentCosts(complete,groups,measure,(keys,actions)=>{
            const cost=measure(union(resident,keys));
            recordPeaks(peaks,cost,{...witness,actions});
            limits.maxBytes=Math.max(limits.maxBytes,cost.rgba);
            limits.maxResources=Math.max(limits.maxResources,cost.images);
          });
        }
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
  return {limits,peaks,scenes,shipSlots,market,components,residency,
    service:RENDER_RESOURCE_DEFAULTS,mobLimits:MOB_RENDER_LIMITS};
}

export const skillBudget = content => auditSkills(content).limits;
