import test from 'node:test';
import assert from 'node:assert/strict';
import {Handler, PlayerSkillRegistry, createHost} from 'lrss-msc/simulation';

import {assaultLanding} from '../../src/simulation/skills/ground-motion.mjs';

test('Assaulter mirrors the landing, checks same-layer walls and rejects unsupported or restricted landings', () => {
  const actor = {worldX:0,worldY:10,layer:1,platform:2,mode:'walk',facing:'right',velocityX:35,velocityY:0,grounded:true};
  const segment = (id,x1,x2,y1,y2=y1) => ({id,x1,x2,y1,y2,layer:1,platform:id});
  const start = segment(1,-100,100,10);
  const floor = segment(2,-260,260,10);
  const wall = segment(3,115,115,-20,30);
  const land = (segments,change={},mapEnvironment={}) =>
    assaultLanding({...actor,...change},{footholdCollisionPlan:{segments},mapEnvironment},200);
  assert.equal(land([floor]).worldX,200);
  assert.equal(land([floor],{facing:'left'}).worldX,-200);
  assert.equal(land([floor]).velocityX,0);
  assert.equal(land([start]),null);
  assert.equal(land([floor,wall]),null);
  assert.equal(land([floor,{...wall,layer:2}]).worldX,200);
  assert.equal(land([floor],{grounded:false}),null);
  assert.equal(land([floor],{},{fieldLimit:2}),null);
  assert.equal(land([floor],{},{swim:true}),null);
  const at = delta => segment(4,150,260,10+delta);
  for (const dir of [1,-1]) {
    assert.equal(land([start,at(80*dir)]),null);
    assert.equal(land([start,at(79*dir)]).worldY,10+79*dir);
  }
  assert.equal(land([start,at(-30),at(30)]).worldY,40);
  assert.equal(actor.velocityX,35);
});

test('Dark Sight binds a non-attack to East and rejects a wrong action, duration or button', () => {
  const registry = new PlayerSkillRegistry();
  const buttons = ['east','north'];
  const darkSight = {id:'4001003',action:'darksight',rank:20,durationMs:200000,body:{durationMs:100},effectEndMs:480};
  const bind = (patch={},bindings={east:'4001003',north:null}) => registry.bindSet({
    version:1,id:'chief-bandit',revision:'one',attacks:[],forms:{normal:{bindings}},darkSight:{...darkSight,...patch},
  },{buttons,actionsByForm:{normal:['darksight']}});
  assert.deepEqual(bind().command('normal','east'),{kind:'darkSight',skillId:'4001003'});
  assert.equal(bind().command('normal','north').kind,'blocked');
  for (const patch of [{action:'savage'},{durationMs:200},{body:{durationMs:0}},{rank:30}])
    assert.throws(()=>bind(patch),{code:'INVALID_DARK_SIGHT'});
  assert.throws(()=>bind({},{east:null,north:'4001003'}),{code:'INVALID_DARK_SIGHT'});
});

test('Only the Chief Bandit Dark Sight command can own Assassinate', () => {
  const registry = new PlayerSkillRegistry();
  const ref = {id:'4221001',revision:'dagger',form:'normal'};
  registry.register({...ref,version:1,action:'assassination',rank:30,
    nodes:[{atMs:692,operation:'release'},{atMs:1672,operation:'release'}]});
  const darkSight = {id:'4001003',action:'darksight',rank:20,durationMs:200000,body:{durationMs:100},effectEndMs:480};
  const actions = ['darksight','assassination','assassinationS'];
  const bind = (patch={},north=null,normal=actions) => registry.bindSet({
    version:1,id:'chief-bandit',revision:'one',attacks:[ref],darkSight,revealAttackId:ref.id,
    forms:{normal:{bindings:{east:darkSight.id,north}}},...patch
  },{buttons:['east','north'],actionsByForm:{normal}});
  const command = bind().command('normal','east');
  assert.equal(command.kind,'darkSight');
  assert.equal(command.revealAttack.id,ref.id);
  assert.equal(bind().command('normal','north').kind,'blocked');
  for (const patch of [{id:'night-lord'},{attacks:[]},{revealAttackId:'4201005'},{revealAttackId:undefined}])
    assert.throws(()=>bind(patch),{code:'INVALID_REVEAL_ATTACK'});
  assert.throws(()=>bind({},null,actions.slice(0,2)),{code:'INVALID_REVEAL_ATTACK'});
  assert.throws(()=>bind({},ref.id),{code:'INVALID_SKILL_BINDINGS'});
});

const reference = {id: 'martial', revision: 'one'};
const next = {...reference, revision: 'two'};
function fixture() {
  const registry = new PlayerSkillRegistry();
  const attacks = [
    {id: 'jab', revision: 'r1', form: 'normal'},
    {id: 'uppercut', revision: 'r2', form: 'powered'},
  ];
  for (const ref of attacks) registry.register({...ref, version: 1, action: ref.id, rank: 3,
    nodes: [{atMs: 100, operation: 'hit'}]});
  const manifest = {version: 1, ...reference, attacks, forms: {
    normal: {bindings: {east: 'boost', left: 'jab', right: null}},
    powered: {enterSkill: 'boost', morphId: 'body-2', bindings: {east: 'cancel', left: null, right: 'uppercut'}},
  }};
  const context = {buttons: ['east', 'left', 'right'], actionsByForm: {normal: ['jab'], powered: ['uppercut']}};
  const bind = (ref = reference) => registry.bindSet({...manifest, ...ref}, context);
  return {registry, manifest, context, bind};
}

test('skill commands pin the exact registry revision, button and form even after a later registration', () => {
  const {registry, manifest, context, bind} = fixture();
  const original = registry.get('jab', 'r1');
  registry.register({...original, revision: 'latest', rank: 4});
  const set = bind();
  manifest.forms.normal.bindings.left = null;
  context.buttons.length = 0;
  assert.equal(set.command('normal', 'left').definition, original);
  assert.equal(set.command('normal', 'left').definition.rank, 3);
  assert.throws(() => { set.command('normal', 'left').definition.nodes[0].atMs = 0; }, TypeError);
  assert.deepEqual(set.command('normal', 'east'), {kind: 'enter', skillId: 'boost', target: 'powered'});
  assert.equal(set.formForMorph('body-2'), 'powered');
  assert.deepEqual(set.command('powered', 'east'), {kind: 'cancel', skillId: 'boost'});
  assert.equal(set.command('powered', 'right').skillId, 'uppercut');
  assert.equal(set.command('powered', 'left').kind, 'blocked');
  assert.equal(set.command('unknown', 'right').kind, 'blocked');
  assert.equal(set.command('normal', 'start'), null);
});

test('missing revisions, mismatched forms, clips and slot assignments are rejected at bind time', () => {
  for (const edit of [
    m => { delete m.attacks[0].revision; },
    m => { m.attacks[1].revision = 'unknown'; },
    m => { m.attacks[1].form = 'normal'; },
    m => { m.attacks.push(m.attacks[1]); },
    m => { m.forms.normal.bindings.left = 'uppercut'; },
    m => { m.forms.normal.bindings.right = 'jab'; },
    m => { m.forms.normal.bindings.left = null; },
    m => { m.forms.powered.bindings.east = null; },
    m => { m.forms.powered.bindings.left = 'cancel'; },
    m => { m.forms.powered.bindings.start = 'uppercut'; },
    m => { m.forms.duplicate = structuredClone(m.forms.powered); },
    m => { m.forms.powered.enterSkill = 'jab'; },
    (_, c) => { c.actionsByForm.powered.length = 0; },
    (_, c) => { c.buttons.push('east'); },
  ]) {
    const {manifest, context, bind} = fixture();
    edit(manifest, context);
    assert.throws(() => bind(), TypeError, String(edit));
  }
  for (const [patch, code] of [[{nodes: []}, 'INVALID_NODES'], [{rank: 0}, 'INVALID_SKILL_RANK']]) {
    const {registry, manifest, bind} = fixture();
    registry.register({...registry.get('jab'), ...patch, revision: 'bad'});
    manifest.attacks[0].revision = 'bad';
    assert.throws(() => bind(), {code});
  }
});

function setup(t, options = {}) {
  const {bind} = fixture();
  const handler = new Handler({avatarId: 'hero', loadSkills: bind,
    resetSkillState: body => ({...body, form: 'normal', activeCast: null, repeatButton: null, effects: [], reuse: {}}),
    ...options});
  const host = createHost({definition: {version: 1}, adapter: {version: 1, create: () => handler}});
  t.after(() => host.close());
  const prepare = (skills, signal) => host.prepareAvatarConfiguration({skills}, {signal});
  return {handler, host, prepare};
}

test('switching resets old cast, morph, effects, reuse and repeat only after successful publication', async t => {
  const {handler, host, prepare} = setup(t);
  (await prepare(reference)).commit();
  const first = handler.skills;
  const body = {form: 'powered', activeCast: {id: 'uppercut', cursor: 1}, repeatButton: 'right',
    effects: ['uppercut'], reuse: {uppercut: 250}, serial: 19};
  handler.actor.install(body);
  (await host.prepareAvatarConfiguration({skills: {...reference}, attributes: {speed: 130}})).commit();
  assert.equal(handler.skills, first);
  assert.deepEqual(host.avatar.body, body);
  const change = await prepare(next);
  const staged = handler.skillsFor(change);
  assert.equal(staged.revision, 'two');
  assert.equal(host.avatar.skills, undefined);
  assert.throws(() => change.publish(() => { throw Error('scene rejected'); }), /scene rejected/);
  assert.deepEqual(host.avatar.body, body);
  assert.equal(handler.skills, first);
  assert.deepEqual(host.avatar.configuration.skills, reference);
  change.commit();
  assert.equal(handler.skills, staged);
  assert.deepEqual(host.avatar.configuration.skills, next);
  assert.deepEqual(host.avatar.body, {form: 'normal', activeCast: null, repeatButton: null, effects: [], reuse: {}, serial: 19});
  assert.equal(host.avatar.configuration.attributes.speed, 130);
  assert.throws(() => change.commit(), /STALE/);
  handler.actor.install(body);
  const clear = await prepare(null);
  assert.equal(handler.skillsFor(clear), null);
  assert.deepEqual(host.avatar.body, body);
  clear.commit();
  assert.equal(host.avatar.body.activeCast, null);
  assert.equal(host.avatar.body.repeatButton, null);
  assert.equal(handler.skills, null);
  assert.equal(host.avatar.configuration.skills, null);
});

test('a failed load or a body change during publication cannot replace the live skill set', async t => {
  const {bind} = fixture();
  const {handler, prepare, host} = setup(t, {
    loadSkills(ref) {
      if (ref.revision === 'missing') throw new Error('no skill package');
      return bind(ref);
    },
  });
  (await prepare(reference)).commit();
  const original = handler.skills;
  const body = {activeCast: {id: 'jab', elapsed: 40}};
  handler.actor.install(body);
  await assert.rejects(prepare({...reference, revision: 'missing'}), /no skill package/);
  assert.deepEqual(host.avatar.body, body);
  const change = await prepare(next);
  assert.throws(() => change.publish(() => { body.activeCast.elapsed += 20; }), /STALE_BODY/);
  assert.equal(host.avatar.body.activeCast.elapsed, 60);
  assert.equal(handler.skills, original);
  assert.deepEqual(host.avatar.configuration.skills, reference);
});

test('skill candidates reject forged plans, wrong revisions and unsafe actor changes', async t => {
  const {bind} = fixture();
  for (const loadSkills of [() => Object.freeze({...bind()}), () => bind(next)]) {
    const {prepare} = setup(t, {loadSkills});
    await assert.rejects(prepare(reference), {code: 'INVALID_AVATAR_SKILLS'});
  }
  assert.throws(() => new Handler({avatarId: 'skip', loadSkills: bind, configuration: {skills: reference}}),
    {code: 'UNPREPARED_AVATAR_SKILLS'});
  const {handler, prepare} = setup(t, {resetSkillState: undefined});
  handler.actor.install({activeCast: 'old'});
  await assert.rejects(prepare(reference), {code: 'MISSING_SKILL_RESET'});
  assert.equal(handler.avatar.body.activeCast, 'old');
  for (const resetSkillState of [async () => ({}), () => ({elapsed: NaN}), () => ({effects: new Set()})]) {
    const invalid = setup(t, {resetSkillState});
    invalid.handler.actor.install({activeCast: 'old'});
    await assert.rejects(invalid.prepare(reference), TypeError);
    assert.equal(invalid.handler.avatar.body.activeCast, 'old');
    assert.equal(invalid.handler.avatar.configuration.skills, null);
  }
});

test('abort, cancellation, concurrent publication, body writes, travel and close invalidate stale skill candidates', async t => {
  const {handler, prepare} = setup(t);
  const actor = {activeCast: {elapsed: 0}};
  handler.actor.install(actor);
  const controller = new AbortController();
  const late = prepare(reference, controller.signal);
  controller.abort();
  await assert.rejects(late, /CANCELLED/);
  const cancelled = await prepare(reference);
  cancelled.cancel();
  assert.throws(() => cancelled.commit(), /CANCELLED/);
  const competing = await prepare(reference);
  handler.prepareAvatarConfiguration({attributes: {jump: 120}}).commit();
  assert.throws(() => competing.commit(), /STALE/);
  const changed = await prepare(reference);
  actor.activeCast.elapsed++;
  assert.throws(() => changed.commit(), /STALE_BODY/);
  const transfer = await prepare(reference);
  handler.prepareArrival({installAvatarAccess() {}}, {worldX: 0, worldY: 0, velocityX: 0, velocityY: 0}).install();
  assert.throws(() => transfer.commit(), /STALE/);
  const closed = await prepare(reference);
  assert.equal(handler.skills, null);
  handler.close();
  assert.throws(() => closed.commit(), /CLOSED/);
});
