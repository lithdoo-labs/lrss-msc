import assert from 'node:assert/strict';
import {incomingHitContext, createIncomingHitState} from '../../../src/simulation/contact/incoming-hit-state.mjs';
import {createContactRandomSequence} from '../../../src/simulation/contact/contact-random.mjs';
import {areaRoll} from '../../../src/simulation/skills/area-status.mjs';

export function initialIncoming(playerId, amount = 200) {
  return createIncomingHitState({
    context: {playerId, playerSessionToken:'boss-battle-player', sceneEpoch:0, contextRevision:0},
    resultRandom: createContactRandomSequence({id:'result',words:[amount,99,50,0]}),
    jitterRandom: createContactRandomSequence({id:'jitter',words:[1,0,1,0,1,0,1,0,1,0,1,0]})
  });
}

// A diagnostic view only. Incoming state ownership, and hence rollback, depends on object identity.
export function snapshot({boss, movement, incoming, skills, drops, repeatButton}) {
  const cast = skills?.activeCast;
  return structuredClone({boss, movement, incoming, context: incoming && incomingHitContext(incoming),
    drops, repeatButton, form:skills?.form, reuse:skills?.reuse, pocket:skills?.pickpocketMs,
    hidden:skills?.darkSightMs, serial:skills?.serial, summon:skills?.summon, areas:skills?.areas,
    cast:cast && {id:cast.skill.id, serial:cast.serial, age:cast.elapsedMs, locked:cast.locked}});
}

export function areaProbe(source, target, check) {
  return {key:[source.id,source.serial,target.key,target.spawnedAt,check], result:areaRoll(source,target,check)};
}

// Every row starts a publication boundary. A press or reply is delivered once, held keys persist.
export function replay(makeHost, rows, {limit=8, rejectAt, notifyAt, combat, viewport={width:1000,height:700}}={}) {
  const host = makeHost();
  const initial = snapshot(host.state);
  const trace = [], sounds = [], requests = [];
  let tick = 0, rejected = false, notified = false;
  try {
    for (const {ticks, presses=[], held=presses, reply, size=viewport, ...input} of rows) {
      let left = ticks;
      do {
        const count = Math.min(limit,left);
        const args = {...input, ticks:count, viewport:size, combat, held,
          presses:left===ticks ? presses : [], readyAction:left===ticks ? reply : undefined};
        const before = host.state;
        const prior = snapshot(before);
        const publish = render => host.publish(args, render, sound => {
          sounds.push(sound);
          if (tick === notifyAt && !notified) {
            notified = true;
            throw Error('test notification');
          }
        });
        if (tick === rejectAt && !rejected) {
          const emitted = sounds.length;
          assert.throws(() => publish(() => { throw Error('test publication'); }), /test publication/);
          assert.equal(host.state, before);
          assert.equal(host.state.incoming, before.incoming);
          assert.deepEqual(snapshot(host.state), prior);
          assert.equal(sounds.length, emitted);
          rejected = true;
        }
        try { publish(() => {}); }
        catch (error) {
          if (!notified || error.message !== 'test notification') throw error;
          assert.notEqual(host.state, before);
        }
        assert.deepEqual(snapshot(before),prior);
        tick += count;
        left -= count;
        requests.push(...host.state.requests);
        const state = snapshot(host.state);
        if (!count) assert.deepEqual(state,prior);
        trace.push({tick,count,presses:args.presses,held,reply:args.readyAction,state,sounds:sounds.length});
      } while (left);
    }
    assert.equal(rejected, rejectAt !== undefined);
    assert.equal(notified, notifyAt !== undefined);
    return {initial, trace, final:trace.at(-1).state, sounds, requests};
  } finally { host.close(); }
}

export function poolInput(slots=4, points=4, motion='fixed', clear=true) {
  return ['first','second'].map((pool,index) => ({pool, motion, clear, count:4,
    slots:Array.from({length:slots},(_,n) => pool+n),
    points:Array.from({length:points},(_,n) => ({x: -300+index*250+50*n, y:-213}))}));
}

export function attackInput(key, spawnedAt, ...damage) {
  return {id:'1311001', serial:1, nodeIndex:0,
    targets:[{key,spawnedAt,hit:damage.some(n => n>0),damage}]};
}

export const fixtures = {
  sequence:[{motion:'fixed',first:'127/1',bindings:['127/1','123/4'],pose:'skill1',onDemand:true},
    {motion:'ground',bindings:['200/39','200/40'],pose:'skill1',emptyAt:850},
    {motion:'fly',bindings:[],deathMs:1130}],
  pools:[poolInput(3,4),poolInput(4,3),poolInput(),poolInput(4,4,'ground',false)],
  summon:[{effectAfter:0,conMP:0},{effectAfter:100,conMP:5}],
  exit:[{remaining:20,prepare:false},{remaining:20,prepare:true,render:false},{remaining:20,start:true}],
  resources:{common:['stand','hit'],exclusive:['attack1','attack2'],shared:['effect']},
  replies:[{tick:2,ready:true},{tick:2,ready:false},{tick:2,ready:'false'},{tick:3,domain:'other',ready:true}],
  explosion:{delayMs:500, hp:10000, threshold:5000, radius:{x:100,y:60}, range:{lt:[-150,-100],rb:[150,100]}},
  requests:[[[3000,3000],[4000]],[[3000,3000,4000]],[[2000],[2000]]],
  held:[{from:740,to:760,key:'rightBumper'},{from:760,to:820,key:'leftBumper'}],
  area:{placed:[0,20000],closed:39000,open:40200,period:40500},
};
