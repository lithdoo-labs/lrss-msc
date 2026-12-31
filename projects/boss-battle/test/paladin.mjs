import assert from 'node:assert/strict';
import test from 'node:test';
import {validateFieldTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {PALADIN as P, chargeIds, chargeBranch} from '../../../src/simulation/skills/paladin.mjs';
import {equipLoadout} from '../systems/boss-map/skill/loadout.mjs';
import {bindBossSkills, admitCommand, initialSkills, stepSkills, dispelPlayer} from '../systems/boss-map/skill/skill-runtime.mjs';
import {releaseMagnet} from '../systems/boss-map/skill/magnet.mjs';
import {hitEffects, projectTracks} from '../systems/boss-map/skill/skill-presentation.mjs';
import {receivers,settle} from '../systems/boss-map/boss/combat.mjs';
import {isMagicSource} from '../systems/boss-map/boss/damage-source.mjs';
import {advanceSummonPush} from '../systems/boss-map/boss/motion.mjs';
import {configureEncounter} from '../systems/game-settings/encounters.mjs';
import {prepareStartup,prepareTravel} from '../systems/boss-map/travel.mjs';

const movement = {worldX:0,worldY:100,facing:'right',grounded:true,simulationTimeMs:0};
const targets = Array.from({length:8},(_,i)=>{
  const worldX = 50 + 12*i;
  const body = {left:worldX-6,right:worldX+6,top:38,bottom:100};
  return {key:'mob'+i,active:true,alive:true,worldX,worldY:100,body,hitBoxes:[body,body],spawnedAt:1};
});
const tick = (state,ms,pool=targets) => {
  const requests = [];
  for (let t=0;t<ms;t+=20) state=stepSkills(state,{...movement,simulationTimeMs:t},1,20,requests,
    {receivers:pool,evaluate:()=>2222});
  return {state,requests};
};

export function registerPaladin({content,records,field,viewport,signal}) {
  const settings = {loadout:'paladin'};
  async function fixture() {
    const {value:preset} = await content.record('adventure','struct.BossBattleLoadouts','paladin');
    const arena = equipLoadout(configureEncounter(records.get('map280030000'),settings),preset);
    const {set} = preset;
    const bindings = bindBossSkills(set,()=>({actions:Object.fromEntries(preset.avatar.children.map(n=>[n.attrs.name,true]))}));
    const press = (state,key,pool=targets) => admitCommand(state,bindings.command('normal',key,state.enchant),
      movement,{field:arena,receivers:pool,canCast:true});
    return {arena,set,press};
  }
  test('Paladin cycles permanent charges, captures one branch per hit and retains ordinary physical damage', async()=>{
    const {arena,set,press} = await fixture();
    const {tracks} = arena.skillSet;
    const hosts = arena.root.children.filter(n=>n.key.startsWith('use:'));
    const scene = new Map(hosts.map(n=>[n.key,n]));
    function visible(state) {
      const list = [];
      projectTracks(tracks,hosts,state,movement,p=>{
        if (p.attrs.set.visible === 'true') list.push(tracks[hosts.indexOf(scene.get(p.key))]);
      },null,scene);
      return list;
    }
    let state = initialSkills();
    for (const element of [null,...chargeIds]) {
      if (element) {
        const opened = press(state,'north');
        assert.equal(opened.enchant,element);
        assert.equal(press(opened,'north'),opened);
        assert.equal(opened.activeCast.skill.action,'alert4');
        state = tick(opened,900).state;
        assert.equal(initialSkills(null,state).enchant,element);
        assert.equal(tick(state,600000).state.enchant,element);
      }
      for (const [key,id,count] of [['leftBumper',element?P.blow:P.group,6],['rightBumper',element?P.blast:P.strong,1]]) {
        assert.equal(isMagicSource(id),false);
        const start = press(state,key);
        const shot = start.activeCast.paladin;
        assert.equal(shot.id,id);
        assert.equal(start.activeCast.body.durationMs,id===P.blast ? 734 : 699);
        assert.equal(shot.atMs,id===P.blast ? 471 : shot.action.startsWith('stab') ? 306 : 393);
        assert.equal(shot.element,element);
        const tracks = visible(start).filter(t=>t.branch==='effect' && t.id===id);
        assert.equal(tracks.length,1);
        assert.equal(tracks[0].element ?? null,element);
        const {requests,state:end} = tick(start,900);
        assert.equal(requests.length,1);
        assert.deepEqual(requests[0].targets.map(t=>t.damage),Array.from({length:count},()=>[2222]));
        assert.equal(requests[0].freezeMs,element===P.ice?2000:undefined);
        assert.equal(requests[0].stun?.chance,id===P.blow && element!==P.ice ? 90 : undefined);
        assert.equal(end.enchant ?? null,element);
        assert.equal(tick(start,900,[]).requests[0].targets.length,0);
        const lost = tick(dispelPlayer(start,set.definitions),900).requests[0];
        assert.equal(lost.paladin.element,element);
        const far = [{...targets[7],worldX:130,body:{left:124,right:136,top:38,bottom:100},hitBoxes:null}];
        assert.equal(tick(press(state,key,far),900,far).requests[0].targets.length,id===P.blast ? 1 : 0);
      }
    }
    const cleared = press(state,'north');
    assert.equal(cleared.activeCast,null);
    assert.equal(cleared.enchant,null);
    assert.equal(cleared.serial,state.serial);
  });

  test('Paladin queues delayed presentation separately from HP, controls only mobile non-Boss summons',async()=>{
    const {arena,press} = await fixture();
    const {boss:plan,skillSet} = arena;
    const mobs = targets.map((t,i)=>({...t,part:'summon',templateId:i===2?'6400004':'6230101',
      action:'fly',frameIndex:0,facing:'left',hp:100000}));
    const state = {time:2000,mobs,numbers:[],seed:42};
    for (const id of [P.group,P.strong,P.blow,P.blast]) {
      const {evaluate} = receivers({...state,seed:42},{...plan,event:{damagePolicy:'pianus'}});
      assert.equal(evaluate({id},{immunity:{id:140,until:3000}}),0);
      assert.equal(evaluate({id},{immunity:{id:141,until:3000}}),2504);
    }
    const hit = element => {
      const shot = press({...initialSkills(),enchant:element},'leftBumper');
      const [request] = tick(shot,900).requests;
      return settle(state,{...request,epoch:arena.sceneEpoch},arena);
    };
    const result = hit(P.holy);
    assert.deepEqual(state.numbers.map(n=>n.at),[2000,2080,2140,2220,2280,2280]);
    assert.deepEqual(mobs.map(m=>m.hp),[97778,97778,97778,97778,97778,97778,100000,100000]);
    assert.equal(mobs[0].stunSource,P.blow);
    assert.equal(mobs[2].stunnedUntil,undefined);
    const impacts = hitEffects(initialSkills(),skillSet,result,state);
    assert.deepEqual(impacts.effects.map(e=>e.variant),Array(6).fill(5));
    state.time += 700;
    const overlap = hitEffects(tick(impacts,700).state,skillSet,hit(P.holy),state);
    assert.equal(overlap.effects.length,12);
    // A later impact can reuse a lane only after its previous flash has ended.
    for (let age=0;age<=1080;age+=20) {
      const active = overlap.effects.filter(e=>e.elapsedMs+age>=0 && e.elapsedMs+age<e.endMs);
      assert.ok(active.every(e=>e.lane<12));
      assert.equal(new Set(active.map(e=>e.lane)).size,active.length);
    }
    state.time += 1500;
    state.numbers=[];
    hit(P.ice);
    assert.equal(mobs[0].freezeMs,2000);
    assert.equal(mobs[2].freezeMs,undefined);
  });

  test('Paladin Magnet pulls eligible targets once on release, without stagger, HP or damage requests', async()=>{
    const {arena,press} = await fixture();
    for (const sign of [1,-1]) for (const [ms,limit] of [[0,1],[180,1],[200,2],[980,5],[1000,6],[2000,6]]) {
      const source = {...movement,facing:sign===1?'right':'left'};
      const mobs = targets.map((t,i)=>{
        const worldX=sign*(80+i*34);
        return {...t,part:i===0?'arm':'summon',templateId:i===1?'6400004':'6230101',hp:9876,
          body:{...t.body,left:worldX-6,right:worldX+6},worldX};
      });
      const boss = {mobs,time:20,numbers:[],seed:42};
      const start = press({...initialSkills(),enchant:P.fire},'east');
      const held = tick(start,ms);
      assert.equal(held.requests.length,0);
      assert.equal(held.state.magnet.elapsedMs,Math.min(1000,ms));
      const released = releaseMagnet(held.state,source,boss,arena);
      assert.equal(released.enchant,P.fire);
      assert.equal(released.magnet,null);
      assert.equal(released.activeCast,null);
      assert.equal(released.effects.filter(e=>e.id.startsWith('catch')).length,limit);
      assert.ok(mobs.every(m=>m.hp===9876 && !m.stunnedUntil && !m.freezeMs));
      assert.ok(!mobs[0].push && !mobs[1].push && mobs[2].push);
      assert.equal(!!mobs[3].push,limit>=2);
      for (let i=0;i<15 && mobs[2].push;i++) advanceSummonPush(mobs[2],
        {root:{data:{bounds:{sourceBounds:{left:-500,right:500}}}}},'fly');
      assert.equal(mobs[2].worldX,50*sign);
    }
  });

  test('Paladin Magnet consumes resisted slots and never crosses unsupported ground or walls', async()=>{
    const {arena,press} = await fixture();
    for (const [seed,success] of [[1817,true],[1843,false]]) { // rolls 94 and 95
      const mobs = targets.slice(1,3).map(t=>({...t,part:'summon',templateId:'6230101',hp:9876}));
      const state = releaseMagnet(press(initialSkills(),'east'),movement,{mobs,seed},arena);
      assert.equal(!!mobs[0].push,success);
      assert.equal(mobs[1].push,undefined);
      assert.equal(state.effects.at(-1).id,success?'catchSuccess':'catchFail');
      assert.equal(state.effects.at(-1).target,mobs[0].key);
    }
    const ground = (x1,x2) => ({x1,x2,y1:100,y2:100,layer:1,platform:1});
    for (const [segments,stop] of [[[ground(-500,113),ground(116,500)],116],
      [[ground(-500,500),{...ground(119,119),y1:50}],120]]) {
      const mob = {worldX:120,worldY:100,push:{remaining:-100,age:0,magnet:true}};
      advanceSummonPush(mob,{footholdCollisionPlan:{segments}},'stand');
      assert.equal(mob.worldX,stop);
      assert.equal(mob.push,null);
    }
  });

  test('Paladin host handles real release, cancellation, rollback, same-tick taps and portal transfer',async t=>{
    const {host,field:market}=await prepareStartup(content,field,settings,signal);
    t.after(()=>host.close());
    const sounds=[];
    const step=(ticks,held=[],presses=[],releases=[])=>host.publish({viewport,ticks,held,presses,releases},(_,root)=>{
      const result = validateFieldTree(root);
      assert.ok(result.ok,result.detail);
    },cue=>sounds.push(cue.data.clip));
    step(0);
    const first = step(1,['leftBumper'],['leftBumper']);
    assert.equal(first.skills.activeCast.paladin.id,P.group);
    for (let i=0;i<4;i++) step(8,['leftBumper']);
    const repeat = step(8,['leftBumper']);
    assert.equal(repeat.skills.serial,first.skills.serial+1);
    // Press North on the first free tick, before holding LB starts a third swing.
    const {body,elapsedMs} = repeat.skills.activeCast;
    const remaining = Math.ceil((body.durationMs - elapsedMs) / 20);
    for (let i=0;i<remaining;i+=8) step(Math.min(8,remaining-i),['leftBumper']);
    assert.equal(host.state.skills.activeCast,null);
    assert.equal(host.state.skills.serial,repeat.skills.serial);
    const start = step(1,['north','leftBumper'],['north']);
    assert.equal(start.skills.enchant,P.fire);
    assert.equal(start.repeatButton,null);
    for(let n=0;n<6;n++) step(8,['north','leftBumper']);
    assert.equal(host.state.skills.serial,start.skills.serial);
    assert.equal(host.state.skills.activeCast,null);
    const strike = step(1,['left'],['rightBumper']);
    assert.equal(strike.skills.activeCast.facing,'left');
    assert.equal(sounds.at(-1),P.blast+'_'+chargeBranch(P.fire));
    for(let n=0;n<6;n++) step(8);
    const down = step(1,['east'],['east']);
    assert.equal(down.action,'alert');
    const startX = host.state.movement.worldX;
    assert.equal(sounds.includes(P.magnet),false);
    for(let n=0;n<7;n++) step(8,['east','right']);
    // The new held snapshot can be visible several drains before its Up.
    for(let n=0;n<3;n++) host.publish({viewport,ticks:2,held:[],eastPending:true},()=>{});
    const prior = host.state;
    assert.equal(prior.skills.magnet.elapsedMs,1000);
    assert.equal(prior.skills.activeCast.facing,'right');
    assert.ok(prior.movement.worldX > startX);
    assert.throws(()=>host.publish({viewport,ticks:1,releases:['east']},()=>{throw Error('reject');}),/reject/);
    assert.equal(host.state,prior);
    const end = step(1,[],[],['east']);
    assert.equal(end.skills.magnet,null);
    assert.equal(end.requests.length,0);
    assert.equal(sounds.filter(x=>x===P.magnet).length,1);
    assert.ok(end.skills.effects.some(e=>e.id==='catchFail'));
    assert.ok(!step(1,['east'],['east']).skills.magnet);
    for(let n=0;n<6;n++) step(8);
    step(1,[],['east'],['east']);
    assert.equal(sounds.filter(x=>x===P.magnet).length,2);
    for(let n=0;n<13;n++) step(8);
    step(1,['east'],['east']);
    const lost = host.publish({viewport,ticks:1,eastPending:true,cancelCharge:true},()=>{});
    assert.equal(lost.skills.magnet,null);
    assert.equal(step(1,[],[],['east']).skills.magnet,null);
    assert.equal(sounds.filter(x=>x===P.magnet).length,2);
    for(let n=0;n<13;n++) step(8);
    const held = step(1,['east'],['east']);
    const away = await prepareTravel(content,market,market.portals[0],'right',signal,held.incoming,settings,held.skills);
    t.after(()=>away.host.close());
    const arrival = away.host.publish({viewport,ticks:1,releases:['east']},()=>{});
    assert.equal(arrival.skills.enchant,P.fire);
    assert.ok(!arrival.skills.magnet && !arrival.skills.activeCast && !arrival.skills.effects.length);
  });
}
