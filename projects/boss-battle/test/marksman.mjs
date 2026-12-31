import assert from 'node:assert/strict';
import test from 'node:test';
import {validateFieldTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {createMapInput} from '../systems/boss-map/map-input.mjs';
import {prepareStartup} from '../systems/boss-map/travel.mjs';
import {createSettings} from '../systems/game-settings/settings.mjs';
import {skillLimit} from '../systems/boss-map/deck.mjs';
import {admitSkill, initialSkills, releasePierce, stepSkills, dispelPlayer} from '../systems/boss-map/skill/skill-runtime.mjs';
import {hitEffects} from '../systems/boss-map/skill/skill-presentation.mjs';
import {createMonster, receivers, settle} from '../systems/boss-map/boss/combat.mjs';

const rise = '3211004', ice = '3211003', bird = '3221005', pierce = '3221001';
const move = {grounded:true,worldX:0,worldY:0,facing:'right',simulationTimeMs:0};
function row(key,x,y=0) {
  const body = {left:x-5,right:x+5,top:y-60,bottom:y};
  return {key,active:true,alive:true,worldX:x,worldY:y,body,hitBoxes:[body,body],spawnedAt:1};
}
function fire(set,id,targets,hold=0,moveTo=move) {
  const requests = [], cues = [];
  const combat = {receivers:targets,evaluate:()=>3000};
  let state = admitSkill(initialSkills(),set.definitions[id],move,0,targets);
  if (id===pierce) {
    for(let ms=0;ms<hold;ms+=20) state = stepSkills(state,{...move,simulationTimeMs:ms},1,20,requests,combat);
    assert.equal(state.activeCast.chargeMs,Math.min(2000,hold));
    assert.equal(requests.length,0);
    state = releasePierce(state,moveTo,targets);
  }
  for(let ms=0;ms<2400;ms+=20) {
    state = stepSkills(state,{...moveTo,simulationTimeMs:ms},1,20,requests,combat);
    for (const sound of state.volleys?.cues ?? []) cues.push(sound.clip);
  }
  assert.ok(!state.volleys && !state.activeCast);
  assert.ok(requests.every(r=>r.lines===1 && r.magic===false));
  return {cues,requests,hits:requests.flatMap(r=>r.targets)};
}

export function registerMarksmanTests({content,records,field,viewport,signal}) {
  const preset = async ()=>(await content.record(null,'struct.BossBattleLoadouts','marksman')).value;

  test('Marksman fixed-step release, ranges, stagger, cue names, melee and hit variants', async () => {
    const {set} = await preset();
    assert.deepEqual(set.buttons,{leftBumper:rise,rightBumper:ice,north:bird,east:pierce});
    assert.equal(set.sounds.cBowAttack.key,'weapon/cBow/Attack');
    assert.equal(set.sounds.cBowAttack2.key,'weapon/cBow/Attack2');
    const deck = records.get('map200090010');
    assert.equal(skillLimit(deck,ice)&2,0);
    const state = initialSkills();
    for(const def of Object.values(set.definitions)) assert.equal(admitSkill(state,def,{...move,grounded:false},0,[]),state);
    assert.equal(admitSkill(state,set.definitions[ice],move,2,[]),state);
    const mobs = Array.from({length:7},(_,i)=>row('mob'+i,90+i*18));
    const q = fire(set,rise,mobs);
    assert.equal(q.requests.length,1);
    assert.equal(q.requests[0].atMs,1080);
    assert.equal(q.hits.length,6);
    const e = fire(set,ice,mobs);
    assert.deepEqual(e.cues,['cBowAttack','cBowAttack2']);
    assert.deepEqual(e.requests.map(r=>r.atMs),[760,920,940,980,1000,1040]);
    assert.ok(e.requests.every(r=>r.freezeMs===3000 && r.targets.length===1));
    const near = fire(set,ice,[row('near',10)]);
    assert.ok(near.requests[0].melee && !near.requests[0].freezeMs);
    const reversed = mobs.toReversed();
    for(const [ms,count] of [[0,1],[380,1],[400,2],[1200,4],[1980,5],[2140,6]]) {
      const {hits,requests} = fire(set,pierce,reversed,ms);
      assert.deepEqual(hits.map(t=>[t.key,t.damage]),mobs.slice(0,count).map(t=>[t.key,[3000]]));
      assert.equal(requests[0].atMs,400);
      assert.deepEqual(hits.map(t=>t.targetIndex),Array.from({length:count},(_,i)=>i));
      const result = requests.reduce((s,r)=>hitEffects(s,set,r,{mobs}),initialSkills());
      assert.deepEqual(result.effects.map(e=>[e.variant,e.lane]),hits.map(h=>[h.targetIndex,0]));
    }
    assert.equal(fire(set,pierce,mobs,1000,{...move,worldX:80}).requests[0].melee,true);
  });

  test('Marksman ordinary arena immunity is physical and freeze respects Zakum boss flags',async()=>{
    const {set} = await preset();
    const plan = records.get('map280030000');
    for (const id of [rise,ice,pierce,bird]) for (const shield of [140,141]) {
      const combat = receivers({time:0,mobs:[]},plan.boss);
      const result = fire(set,id===bird ? ice : id,[row('one',90)]).requests[0];
      assert.equal(combat.canDamage({...result,id},{immunity:{id:shield,until:500}}),shield===141);
    }
    for (const [templateId,eligible] of [['6230101',true],['6300004',false],['6400004',false]]) {
      const slot = plan.boss.slots.find(s=>String(s.templateId)===templateId);
      const mob = createMonster(slot,plan.boss.templates[templateId],0,plan.boss.event);
      Object.assign(mob,{worldX:0,worldY:0,hidden:false,hp:30000});
      const state = {time:20,numbers:[],seed:42,mobs:[mob]};
      let serial=0;
      const hit = (id,damage)=>settle(state,{id,serial:++serial,lines:1,freezeMs:set.definitions[id].freezeMs,
        targets:[{key:mob.key,hit:damage>0,damage:[damage]}]},plan);
      hit(ice,0);
      assert.equal(mob.freezeMs,undefined);
      hit(bird,100);
      assert.equal(mob.freezeMs,eligible?2000:undefined);
      hit(ice,100);
      hit(bird,100);
      assert.equal(mob.freezeMs,eligible?3000:undefined);
      assert.equal(mob.hp,29700);
    }
  });

  test('Marksman explicit release, cancel and same-tick tap drive a single cast with transactional cues',async t=>{
    const {saved} = createSettings(field.settings,{...createSettings(field.settings).saved,loadout:'marksman'});
    const {host} = await prepareStartup(content,field,saved,signal);
    t.after(()=>host.close());
    const sounds = [];
    const publish = (opts,callback=()=>{}) => host.publish({viewport,ticks:1,...opts},callback,cue=>sounds.push(cue));
    publish({ticks:0});
    for(let i=0;i<8;i++) publish({ticks:8});
    const key = {held:['east'],presses:['east']};
    const holding = {held:['east'],ticks:8};
    const visible = prefix=>host.state.root.children.filter(n=>n.tag==='ms-effect' && n.attrs.visible==='true' &&
      n.data.clip.frames[0].resource.key.startsWith('skill/'+prefix+'/')).length;
    const started = publish(key);
    assert.equal(started.action,'alert');
    assert.equal(visible(pierce+'/prepare'),1);
    for(let i=0;i<14;i++) publish(holding);
    assert.equal(host.state.skills.activeCast.chargeMs,2000);
    assert.equal(visible(pierce+'/prepare'),0);
    assert.equal(visible(pierce+'/keydown'),1);
    assert.ok(publish({eastPending:true,ticks:2}).skills.activeCast);
    const loops = sounds.filter(s=>s.data.clip==='loop'+pierce);
    assert.equal(loops.length,4);
    const prior = host.state;
    assert.throws(()=>publish({eastReleased:true},()=>{throw Error('rejected')}),/rejected/);
    assert.equal(host.state,prior);
    assert.deepEqual(sounds,loops);
    const interrupted = publish({eastReleased:true,cancelCharge:true});
    assert.ok(!interrupted.skills.volleys && !interrupted.skills.activeCast);
    assert.equal(sounds.at(-1).name,'stop');
    assert.equal(sounds.at(-1).data.eventId,loops.at(-1).data.eventId);
    publish(key);
    assert.equal(publish({held:[]}).skills.activeCast,null);
    assert.ok(!host.state.skills.volleys);

    const input = createMapInput();
    input.state([],true);
    input.state(['east'],true);
    input.press({action:'down',button:'east'},true,true);
    input.state([],true);
    assert.equal(input.eastReleased,false);
    input.press({action:'up',button:'east'},true,true);
    assert.equal(input.eastReleased,true);
    const shot=publish({held:input.held,presses:input.presses,eastReleased:input.eastReleased});
    input.pause();
    assert.equal(input.eastReleased,false);
    assert.equal(shot.action,'shoot2');
    assert.equal(shot.skills.volleys.pending.length,1);
    assert.equal(shot.skills.serial,3);
    publish({ticks:8});
    publish({ticks:6});
    assert.equal(visible(pierce+'/ball'),1);
    assert.ok(validateFieldTree(host.state.root).ok);
    for(let i=0;i<6;i++) publish({ticks:8});
    assert.ok(!host.state.skills.volleys);
    assert.equal(sounds.filter(s=>s.data.clip===pierce).length,1);
    assert.equal(sounds.filter(s=>s.data.clip==='cBowAttack').length,1);
  });

  test('Marksman locks six distinct eruption patches and one primary ice shower in the installed scene',async t=>{
    const {saved} = createSettings(field.settings,{...createSettings(field.settings).saved,loadout:'marksman'});
    const {host} = await prepareStartup(content,field,saved,signal);
    t.after(()=>host.close());
    let combat;
    function advance(ticks,opts={}) {
      while(ticks>0) {
        host.publish({viewport,ticks:Math.min(8,ticks),combat,...opts},()=>{});
        ticks-=8;
      }
    }
    const visible = (id,branch='special')=>host.state.root.children.filter(n=>n.tag==='ms-effect' && n.attrs.visible==='true' &&
      n.data.clip.frames[0].resource.key.startsWith('skill/'+id+'/'+branch+'/'));
    host.publish({viewport},()=>{});
    advance(64);
    const {worldX:x,worldY:y,facing} = host.state.movement;
    const targets = Array.from({length:7},(_,i)=>row('mob'+i,x+(facing==='left'?-1:1)*(90+i*18),y));
    combat = {receivers:targets,evaluate:()=>2500};
    advance(1,{presses:['leftBumper']});
    advance(53);
    assert.equal(visible(rise).length,18);
    advance(5);
    assert.equal(visible(rise).length,36);
    assert.ok(validateFieldTree(host.state.root).ok);
    advance(1,{presses:['rightBumper']});
    // effect0 has an invisible lead-in. Its zoom and alpha share the same
    // frame clock while the primary effect keeps its own dimensions.
    const checkLayer=(age,index,opacity)=>{
      const [layer]=visible(ice,'effect0');
      assert.deepEqual(layer.data.clip.zoom,[null,{z0:100,z1:200}]);
      assert.deepEqual(layer.data.clip.frames[1].origin,[41,75]);
      const [main]=visible(ice,'effect');
      assert.equal(main.data.clip.zoom,undefined);
      assert.deepEqual(['elapsed-ms','frame-index','opacity'].map(k=>Number(layer.attrs[k])),[age,index,opacity]);
      for(const key of ['world-x','world-y','facing']) assert.equal(layer.attrs[key],main.attrs[key]);
    };
    checkLayer(20,0,0);
    advance(9);
    checkLayer(200,1,212);
    advance(1);
    checkLayer(220,1,198);
    advance(4);
    checkLayer(300,1,138);
    assert.ok(validateFieldTree(host.state.root).ok);
    advance(4);
    checkLayer(380,1,79);
    advance(1);
    assert.equal(visible(ice,'effect0').length,0);
    assert.equal(visible(ice,'effect').length,1);
    advance(38);
    assert.equal(visible(rise).length,0);
    const shower = visible(ice);
    assert.equal(shower.length,15);
    assert.equal(new Set(shower.map(n=>n.data.clip.frames[0].resource.key)).size,3);
    assert.ok(validateFieldTree(host.state.root).ok);

    // A far shot followed by a near shot can put both first waves on screen.
    advance(48);
    const dir = facing==='left'?-1:1;
    combat.receivers=[row('far',x+dir*415,y)];
    advance(1,{presses:['rightBumper']});
    advance(40);
    combat.receivers.push(row('near',x+dir*60,y));
    advance(1,{presses:['rightBumper']});
    advance(43);
    const overlapping=host.state.skills.volleys.shots.filter(s=>s.phase?.startsWith('special'));
    assert.equal(overlapping.length,25);
    assert.equal(visible(ice).length,overlapping.length);
    assert.ok(validateFieldTree(host.state.root).ok);
  });

  test('Marksman bird acquires around its owner, strikes separately, then lays ice during a continued hold',async t=>{
    const {saved} = createSettings(field.settings,{...createSettings(field.settings).saved,loadout:'marksman'});
    const {host,field:scene} = await prepareStartup(content,field,saved,signal);
    t.after(()=>host.close());
    const sounds = [],requests=[];
    let combat;
    function run(ticks,opts={}) {
      while(ticks>0) {
        const state=host.publish({viewport,ticks:Math.min(8,ticks),combat,...opts},()=>{},cue=>sounds.push(cue));
        requests.push(...state.requests);
        ticks-=8;
      }
    }
    host.publish({viewport},()=>{});
    run(64);
    const {worldX:x,worldY:y,facing} = host.state.movement;
    const targets = Array.from({length:5},(_,i)=>row('mob'+i,x+(facing==='left'?-1:1)*(100+i*20),y));
    combat = {receivers:targets,evaluate:()=>2500};
    run(1,{presses:['north']});
    assert.equal(host.state.skills.companion.action,'summoned');
    run(149);
    assert.equal(host.state.skills.companion.action,'stand');
    run(1,{presses:['east'],held:['east']});
    assert.equal(host.state.skills.companion.action,'stand');
    run(1,{held:['east']});
    assert.equal(host.state.skills.companion.action,'attack1');
    run(77,{held:['east']});
    assert.equal(requests.length,0);
    run(1,{held:['east']});
    assert.equal(requests.length,1);
    const [hit] = requests;
    assert.equal(hit.id,bird);
    assert.equal(hit.magic,false);
    assert.equal(hit.freezeMs,2000);
    assert.equal(hit.targets.length,4);
    assert.equal(host.state.skills.activeCast.chargeMs,1600);
    const impacts=hitEffects(initialSkills(),scene.skillSet,hit,{mobs:targets}).effects;
    assert.deepEqual(impacts.map(i=>[i.variant,i.lane]),[[0,0],[1,0],[1,1],[1,2]]);
    run(4,{held:['east']});
    const tile=()=>host.state.root.children.filter(n=>n.tag==='ms-effect' && n.attrs.visible==='true' &&
      n.data.clip.frames[0].resource.key.startsWith('skill/'+bird+'/tile/')).length;
    assert.equal(tile(),11);
    assert.deepEqual(sounds.map(c=>c.data.clip).filter(k=>k?.endsWith(bird)),['summon'+bird,bird]);
    const dispelled = dispelPlayer(host.state.skills,scene.skillSet.definitions);
    assert.equal(dispelled.companion.action,'die');
    assert.equal(dispelled.summon,null);
    run(1,{presses:['north'],held:['east']});
    assert.equal(host.state.skills.companion.action,'die');
    assert.equal(tile(),0);
    assert.equal(host.state.skills.activeCast.chargeMs,1700);
    run(23,{held:['east']});
    assert.equal(host.state.skills.companion,null);
    assert.equal(host.state.skills.activeCast.chargeMs,2000);
  });
}
