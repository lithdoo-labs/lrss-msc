import assert from 'node:assert/strict';
import test from 'node:test';
import {createSceneProjection, publishSceneChanges} from '../../../../../src/presentation/projection/scene-projection.mjs';
import {replayRenderOps} from '../../../test/render-replay.mjs';

const node = (key, children = []) => ({key, children, tag: 'unit', attrs: {x: '0'}, data: {visible: true}});

test('mixed births, retirements and sibling moves publish atomically and retry from the last commit', () => {
  const background = node('back'), actor = node('actor', [node('body')]);
  const root = node('scene', [background, actor, node('old', [node('expired')]), node('front')]);
  const scene = createSceneProjection(root);
  const stage = () => scene.prepare({
    children: [root.children[3], background, node('hit'), node('damage'), actor],
    updates: [
      {key: 'body', attrs: {set: {x: '1', y: '3'}}, data: {remove: ['visible']}},
      {key: 'body', attrs: {set: {x: '2'}, remove: ['y']}},
      {key: 'hit', attrs: {set: {x: '4'}}},
    ],
  });
  const rejected = stage();
  assert.throws(() => publishSceneChanges({patch() { throw Error('reject'); }}, rejected), /reject/);
  assert.equal(scene.root, root);
  assert.equal(scene.get('body'), actor.children[0]);
  assert.equal(scene.get('hit'), undefined);
  const retry = stage();
  assert.deepEqual(retry.edits, rejected.edits);
  const calls = [];
  publishSceneChanges({patch: patch => calls.push(patch)}, retry);
  assert.equal(calls.length, 1);
  assert.deepEqual(replayRenderOps({roots: [root]}, calls[0].ops).roots, [retry.root]);
  retry.commit();
  assert.equal(scene.get('expired'), undefined);
  assert.equal(scene.get('back'), background);
  assert.deepEqual(scene.get('body').attrs, {x: '2'});
  assert.deepEqual(scene.get('body').data, {});
  assert.equal(scene.get('hit').attrs.x, '4');
  assert.throws(() => rejected.commit(), /stale/);
  assert.throws(() => scene.prepare({updates: [{key: 'expired'}]}), /missing/);
});

test('attribute-only frames share cached payloads and suppress no-ops across independent owners', () => {
  const root = node('scene', [node('a'), node('b')]);
  const scene = createSceneProjection(root), other = createSceneProjection(root);
  const updates = [{key: 'a', attrs: {set: {x: '1'}}, data: {set: {visible: true}}}];
  const frame = scene.prepare({updates});
  let delivered;
  publishSceneChanges({update: batch => { delivered = batch; }}, frame);
  assert.deepEqual(delivered, {nodes: [{key: 'a', attrs: {set: {x: '1'}}}]});
  frame.commit();
  assert.equal(scene.get('a').data, other.get('a').data);
  assert.equal(scene.get('b'), other.get('b'));
  assert.equal(other.get('a').attrs.x, '0');
  const idle = scene.prepare({updates});
  publishSceneChanges({}, idle);
  assert.equal(idle.root, scene.root);
});

test('new subtree reserves ancestor keys before visiting descendants, without poisoning retries', () => {
  const root = node('scene', [node('existing')]);
  const scene = createSceneProjection(root);
  const add = branch => scene.prepare({children: [...root.children, branch]});
  assert.throws(() => add(node('born', [node('middle', [node('born')])])), /duplicate scene key/);
  assert.equal(scene.root, root);
  assert.equal(scene.get('born'), undefined);
  const retry = add(node('born', [node('middle')]));
  retry.commit();
  assert.equal(scene.get('born').children[0], scene.get('middle'));
});

test('merged patches retain equal bindings and suppress sampled clocks only until a rebind', () => {
  const effect = {...node('flash'), tag: 'ms-effect',
    attrs: {x: '0', y: '1', visible: 'true', 'frame-index': '0', 'elapsed-ms': '0'},
    data: {clip: {frames: []}, presentation: {effectKey: 'first'}}};
  const scene = createSceneProjection(node('scene', [effect]));
  const frame = scene.prepare({updates: [
    {key: 'flash', attrs: {set: {x: '1', temp: '1', 'elapsed-ms': '20'}, remove: ['y']},
      data: {remove: ['presentation']}},
    {key: 'flash', attrs: {set: {x: '2'}, remove: ['temp', 'missing']},
      data: {set: {presentation: {effectKey: 'first'}}}},
  ]});
  assert.deepEqual(frame.nodes, [{key: 'flash', attrs: {set: {x: '2'}, remove: ['y']}}]);
  frame.commit();
  assert.equal(scene.get('flash').data, effect.data);
  assert.equal(scene.get('flash').attrs['elapsed-ms'], '0');

  const rebound = {key: 'flash', data: {set: {presentation: {effectKey: 'next'}}},
    attrs: {set: {'elapsed-ms': '40'}}};
  const next = scene.prepare({updates: [rebound]});
  assert.deepEqual(next.nodes, [rebound]);
  next.commit();
  assert.equal(scene.get('flash').data.clip, effect.data.clip);
  assert.equal(scene.get('flash').attrs['elapsed-ms'], '40');
});

test('patches preserve existing attribute delivery order across producers', () => {
  const unit = {...node('slot'),attrs:{x:'0',y:'1',visible:'false'}};
  const scene = createSceneProjection(node('scene',[unit]));
  const frame = scene.prepare({updates:[
    {key:'slot',attrs:{set:{y:'2',visible:'true'}}},
    {key:'slot',attrs:{set:{x:'3',visible:'false'}}},
  ]});
  assert.deepEqual(Object.keys(frame.nodes[0].attrs.set),['x','y']);
});

test('replacement objects include unpatched fields and removals alongside partial updates', () => {
  const original = node('slot');
  const scene = createSceneProjection(node('scene', [original]));
  const replacement = {...original, attrs: {y: '1'}, data: {label: 'new'}};
  const frame = scene.prepare({children: [replacement], updates: [
    {key: 'slot', attrs: {set: {rank: '5'}}, data: {set: {['__proto__']: 'own'}}},
  ]});
  assert.deepEqual(frame.nodes, [{key: 'slot',
    attrs: {set: {y: '1', rank: '5'}, remove: ['x']},
    data: {set: {label: 'new', ['__proto__']: 'own'}, remove: ['visible']},
  }]);
  frame.commit();
  assert.equal(scene.get('slot').data.__proto__, 'own');
});

test('consecutive tail inserts preserve nested changes, reject collisions and retry atomically', () => {
  const actor = node('actor', [node('body')]), root = node('scene', [node('back'), actor]);
  const scene = createSceneProjection(root);
  const append = (...tail) => scene.prepare({children: [...root.children, ...tail]});
  assert.throws(() => append(node('actor')), /duplicate scene sibling/);
  assert.throws(() => append(node('hit'), node('hit')), /duplicate scene sibling/);
  assert.throws(() => append(node('hit', [node('body')])), /duplicate scene key/);
  const stage = () => scene.prepare({
    children: [root.children[0], {...actor, children: [...actor.children, node('aura')]}, node('hit'), node('number')],
    updates: [{key: 'body', attrs: {set: {x: '2'}}}, {key: 'number', attrs: {set: {x: '3'}}}],
  });
  const rejected = stage();
  assert.throws(() => publishSceneChanges({patch() { throw Error('reject'); }}, rejected), /reject/);
  assert.equal(scene.root, root);
  assert.equal(scene.get('aura'), undefined);
  const retry = stage();
  assert.deepEqual(retry.edits, rejected.edits);
  assert.deepEqual(retry.edits.map(e => [e.op, e.parentKey, e.node.key, e.beforeKey]), [
    ['insert', 'actor', 'aura', null], ['insert', 'scene', 'number', null], ['insert', 'scene', 'hit', 'number'],
  ]);
  publishSceneChanges({patch({ops}) {
    assert.deepEqual(replayRenderOps({roots: [root]}, ops).roots, [retry.root]);
  }}, retry);
  retry.commit();
  assert.equal(scene.get('back'), root.children[0]);
  assert.equal(scene.get('number').attrs.x, '3');
  assert.equal(scene.get('body').attrs.x, '2');
  assert.throws(() => rejected.commit(), /stale/);
});
