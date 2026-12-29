// Compare actual MSC and product modules with the frozen pre-integration study.
// All skill fixtures use the reviewed WZ summary. No installed game is required.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const here = import.meta.url;
const root = new URL('../../../../',here);
const read = url => readFileSync(url,'utf8').replaceAll('\r\n','\n');
const data = file => JSON.parse(read(new URL(file,here)));
const baseline = data('project.json');
const baselineHash = createHash('sha256').update(read(new URL('project.json',here))).digest('hex');
assert.equal(baselineHash,'d0216c9e12758e420de4a6733dd511ef94b4024390d8efe71fa386574261ae1d');
const {actions,skills,afterimage,controls,weapon} = data('cms079.json');
const {environments} = data('../archer/cms079.json');
const load = part => import(new URL(part+'.mjs',root));
const msc = file => load('src/simulation/skills/'+file);
const bb = file => load('projects/boss-battle/systems/boss-map/'+file);
const wt = file => load('projects/world-travel/systems/adventure-map/combat/'+file);
const {PlayerSkillRegistry} = await msc('skill-registry');
const {castTimeline} = await msc('cast-effects');
const {planThrow,enqueueThrow,stepThrows} = await msc('throwing');
const {rainShots,bowSpec,RAIN} = await msc('bow');
const {crossbowSpec,chargeLimit,chargeFrames,phoenixTiles} = await msc('crossbow');
const {stepSummon} = await msc('player-summon');
const {canRepeatCommand} = await msc('cast-admission');
const {canFreeze,advanceFreeze} = await msc('freeze');
const {iceAffinity} = await msc('ice-affinity');
const {createMapInput} = await bb('map-input');
const {initialSkills,dispelPlayer,admitSkill,stepSkills,advanceBossAreas,releasePierce} = await bb('skill/skill-runtime');
const {receivers} = await bb('boss/combat');
const {isBossSummon} = await bb('skill/attack-targets');
const {isMagicSource,classifyRequest} = await bb('boss/damage-source');
const {createMobAiState,applyMobCombatReaction,validateMobCombatState} = await wt('mob/mob-combat-state');
const {PLAYER_ATTACK_POLICY} = await wt('player/player-attack-policy');

const rise = '3211004', ice = '3211003', bird = '3221005', pierce = '3221001';
const bindings = {leftBumper:rise,rightBumper:ice,north:bird,east:pierce};
const ids = Object.values(bindings);
const tick = t => Math.ceil(t/20)*20;
const time = t => ({raw:t,step:tick(t)});
const duration = actions.shoot2.reduce((s,r)=>s+Math.abs(r.delay),0);
const release = castTimeline(actions.shoot2,duration).atMs;
assert.deepEqual([weapon.info.attackSpeed,duration,release],[6,820,670]);
assert.deepEqual(skills[rise].last,controls[RAIN].last);
const start = -afterimage[0].swingT1.lt[0];
const reach = 300+controls[3000002].last.range;
const clips = skills[bird].clips;
const info = clips['summon/attack1'].metadata.info;
const durations = Object.fromEntries(['summoned','stand','fly','attack1','die'].map(k=>[k,clips['summon/'+k].totalMs]));
const birdSpec = {...info,durations,phoenix:true,flight:{offset:60,height:60,speed:180}};
const melee = ['swingT1','stabT1','proneStab'].map(action=>{
  const frames=actions[action], durationMs=frames.reduce((s,r)=>s+Math.abs(r.delay),0);
  const {lt,rb}=afterimage[0][action];
  return {action,lt,rb,durationMs,atMs:castTimeline(frames,durationMs).atMs};
});
const registry = new PlayerSkillRegistry();
const revision = 'probe';
const defs = {};
for (const id of ids) {
  const {last:level,clips,specialParams} = skills[id], base={version:1,id,revision};
  defs[id]=registry.register(id===bird ?
    {...base,action:'alert2',summon:birdSpec,freezeMs:2000,area:info.range,level:{mobCount:info.mobCount},
      body:{durationMs:600},effectEndMs:0,nodes:[{atMs:0,operation:'summon'}]} :
    {...base,action:'shoot2',level,throwing:crossbowSpec(id,level,reach,melee,specialParams),
      body:{durationMs:duration},effectEndMs:clips.effect.totalMs,...(id===ice && {freezeMs:level.time*1000}),
      ...(id===pierce && {charge:{action:clips.prepare.metadata.action,prepareMs:clips.prepare.metadata.time,maxMs:2000}}),
      nodes:[{atMs:id===pierce?clips.ball.metadata.delay:release,operation:'release'}]});
}
const set = registry.bindSet({version:1,id:'marksman',revision,forms:{normal:{bindings}},
  attacks:ids.map(id=>({id,revision,form:'normal'}))},
  {buttons:Object.keys(bindings),actionsByForm:{normal:['shoot2','alert2']}});
const toggle = {id:bird,serial:1};
const commands = Object.entries(bindings).map(([key,id])=>{
  const cmd = set.command('normal',key);
  assert.equal(cmd.skillId,id);
  assert.equal(set.command('normal',key,toggle),cmd);
  return {key,id,kind:cmd.kind,repeat:canRepeatCommand(cmd)};
});
assert.deepEqual(commands.map(c=>c.repeat),[true,true,false,false]);
assert.deepEqual(commands.map(c=>c.kind),['attack','attack','summon','attack']);
const input = createMapInput();
const readInput = () => ({held:[...input.held],presses:[...input.presses],released:input.eastReleased});
input.state([],true);
input.state(['east'],true);
input.press({button:'east',action:'down'},true,true);
const down = readInput();
input.state([],true);
const noUp = readInput();
input.press({button:'east',action:'up'},true,true);
const tap = readInput();
input.pause();
const pause = readInput();
assert.deepEqual(down,{held:['east'],presses:['east'],released:false});
assert.deepEqual(noUp,{held:[],presses:['east'],released:false});
assert.deepEqual(tap,{held:[],presses:['east'],released:true});
assert.deepEqual(pause,{held:[],presses:[],released:false});

const player = {worldX:0,worldY:0,layer:1,platform:1,facing:'right',grounded:true};
function receiver(x,facing='right',spawnedAt=1) {
  const left = facing==='right'?x:-x-1;
  return {key:String(x),spawnedAt,worldX:left,worldY:0,body:{left,right:left+1,top:-30,bottom:-26},
    active:true,alive:true,templateId:100100};
}
// Repeat the old projectile-only input (including a 29 px target). The normal
// close-range fallback is tested separately with an unmodified definition below.
const spec = {...defs[pierce].throwing,melee:[]};
function shoot(id,live,facing='right',throwing=defs[id].throwing) {
  const plan = planThrow(id,throwing,player,facing,live);
  let queue = enqueueThrow(null,plan,1,defs[id].nodes[0].atMs);
  const events = [], cues = [], seen = new Set();
  let peak=0;
  for (let t=20;queue && t<=2400;t+=20) {
    const {next,impacts} = stepThrows(queue,20,live);
    for (const hit of impacts) for (const lock of hit.locks) events.push([t,lock.key]);
    for (const cue of next?.cues??[]) cues.push([t,cue.clip]);
    const particles = (next?.shots ?? []).filter(s=>s.emission!==undefined);
    peak=Math.max(peak,particles.length);
    const slots = new Set();
    for (const p of particles) {
      const key=p.phase+'/'+p.index;
      assert.ok(!slots.has(key));
      slots.add(key);
      seen.add(p.emission+'/'+key);
    }
    queue = next;
  }
  assert.equal(queue,null);
  return {action:plan.action,locks:plan.locks.map(l=>[l.key,l.x,l.dueMs]),events,cues,
    particles:{peak,total:seen.size}};
}
const xs = [380,100,60,60,29,30,419,420];
const right = shoot(pierce,xs.map(x=>receiver(x)),'right',spec);
const left = shoot(pierce,xs.map(x=>receiver(x,'left')),'left',spec);
const limited = shoot(pierce,xs.map(x=>receiver(x)),'right',{...spec,limit:chargeLimit(0)});
assert.equal(baseline.current.limited.locks[0][0],'380');
assert.deepEqual(limited.locks,[['30',30,0]]);
assert.deepEqual(right.events,[[300,'30'],[360,'60'],[420,'100'],[840,'380'],[900,'419']]);
assert.deepEqual(left.events,right.events);
assert.deepEqual(right.cues,[[300,'cBowAttack'],[300,'cBowAttack2']]);
assert.deepEqual(left.cues,right.cues);
const rain = bowSpec(RAIN,skills[rise].last,reach,[afterimage[0].swingT1],skills[rise].specialParams);
const oldRise = planThrow(RAIN,rain,player,'right',[receiver(60),receiver(100)]);
const shots = [];
rainShots(shots,{...oldRise,serial:1},0);
const oldEffect = {action:oldRise.action,locks:oldRise.locks.map(l=>l.key),count:shots.length,ys:shots.map(s=>s.worldY)};
assert.deepEqual(oldEffect.ys,[-250,-250,-250]);

const eruption = shoot(rise,[-210,-60,0,60,100,209,210].map(x=>receiver(x)));
assert.deepEqual(eruption.events,[-210,-60,0,60,100,209].map(x=>[1080,String(x)]));
assert.deepEqual(eruption.particles,{peak:36,total:108});
assert.equal(eruption.action,'shoot2');
const feet = [49,149,150,190].map((w,i)=>{
  const r=receiver(15);
  Object.assign(r.body,{right:15+w,bottom:5+i});
  const [l]=planThrow(rise,defs[rise].throwing,player,'right',[r]).locks;
  return [w,l.span,l.baseY];
});
assert.deepEqual(feet,[[49,151,0],[149,151,1],[150,150,2],[190,190,3]]);
const frost = shoot(ice,[300,260,260,290,310,400,401,409,410].map(x=>receiver(x)));
assert.deepEqual(frost.events,[[1020,'260'],[1180,'300'],[1200,'290'],[1240,'310'],[1260,'400'],[1300,'401']]);
assert.deepEqual(frost.particles,{peak:20,total:20});
assert.deepEqual(shoot(ice,[receiver(-20)]).events,[]);
assert.deepEqual(shoot(ice,[receiver(405),receiver(490)]).events.map(e=>e[1]),['405','490']);
assert.deepEqual(shoot(rise,[]).particles,{peak:0,total:0});

function summonTest(x,change,neighbours=[]) {
  let entity;
  const result = {starts:[],hits:[],tiles:[],targets:[]};
  for(let t=0;t<=7600;t+=20) {
    const receivers = [receiver(x,'right',change==='respawn' && t>=4580 ? 2:1),...neighbours.map(n=>receiver(n))];
    const previous = entity;
    const step = stepSummon(entity,{toggle:change==='cancel' && t>=4580?null:toggle,
      spec:birdSpec,player,segments:[],mapId:'probe',receivers});
    entity = step.entity;
    if (t===0) result.spawn = [entity.worldX,entity.worldY];
    if (entity?.action==='attack1' && previous.action!=='attack1') result.starts.push(t);
    if (step.strike) {
      result.hits.push(t);
      result.targets.push(step.strike.targets.map(r=>r.key));
    }
    const tiles = phoenixTiles(entity);
    if (tiles[0]?.elapsedMs===0) result.tiles.push([t,tiles.length]);
    if (entity?.action==='die' && previous.action!=='die') result.exit = t;
    if (!entity) { result.gone = t;break; }
  }
  return result;
}
const transfer = initialSkills(true,{summon:toggle,companion:{},serial:1});
const summon = {at10:summonTest(10),at110:summonTest(110),respawn:summonTest(10,'respawn',[30]),
  splash:summonTest(110,null,[110,140,205,220,170,190]),outOfReach:summonTest(210),
  cancel:summonTest(10,'cancel'),transfer:!!transfer.summon,keptEntity:!!transfer.companion,
  dispelled:!dispelPlayer(transfer,defs).summon};
assert.deepEqual(summon.at10.spawn,[-60,-60]);
assert.deepEqual(summon.at10.hits,[4580,7600]);
assert.deepEqual(summon.at110.starts,[3020,6040]);
assert.deepEqual(summon.at110.tiles,[[4660,11]]);
assert.deepEqual(summon.splash.targets[0],['110','140','205','170']);
assert.deepEqual(summon.outOfReach.starts,[]);
assert.deepEqual(summon.cancel.hits,[]);
assert.equal(summon.cancel.gone,5040);
assert.deepEqual(summon.respawn.hits,[7600]);
assert.deepEqual([summon.transfer,summon.keptEntity,summon.dispelled],[true,false,true]);

function checkFreeze(freezeMs,snapshot,probe) {
  const template = {templateId:probe?.id??100100,ordinaryAttacks:[],actions:{hit1:{playback:{mode:'once'},frames:[{durationMs:200}]}},
    diagnostics:probe?.boss ? ['boss-behavior-disabled'] : []};
  const plan = {formatVersion:4,templates:[template]};
  const mob = {instanceId:'m',templateId:template.templateId,combat:{life:'alive',pose:'patrol',
    skillHitCount:0,reactionFacing:null,recoil:null,reactionRemainingMs:0},ai:createMobAiState(),
    motion:{kind:'stationary'},ordinaryAttack:null,projectile:null,action:'stand',actionElapsedMs:0};
  const ctx = {playerId:'player:adventure',playerSessionToken:'test',sceneEpoch:1,contextRevision:1};
  const reaction = {eventId:'e',targetInstanceId:'m',action:'hit1',restart:true,direction:1,recoil:'preserve',
    terminal:false,clearTargetEffects:false,freezeMs:snapshot?2000:freezeMs};
  try {
    applyMobCombatReaction(plan,mob,reaction,1,ctx);
    if (probe) {
      const clock = ()=>mob.combat.freezeMs??0;
      const initial=clock();
      for(let i=0;i<10;i++) advanceFreeze(mob.combat,20);
      applyMobCombatReaction(plan,mob,{...reaction,eventId:'pulse',freezeMs:defs[bird].freezeMs},2,ctx);
      const afterPhoenix=clock();
      for(let i=0;i<140;i++) advanceFreeze(mob.combat,20);
      return {...probe,initial,afterPhoenix,expired:clock()};
    }
    assert.equal(mob.combat.freezeMs,reaction.freezeMs);
    if(snapshot) {
      mob.ai.targetSessionToken = ctx.playerSessionToken;
      delete mob.ai.target;
      mob.combat.freezeMs = freezeMs;
      validateMobCombatState(plan,mob,template,{},{snapshot:true});
    }
    return 'accepted';
  } catch (error) {
    if (freezeMs<=3000 || !/number outside contract range/.test(error.message)) throw error;
    return error.message;
  }
}
const freeze = [2000,2020,skills[ice].last.time*1000,3020].map(ms=>
  ({ms,live:checkFreeze(ms,false),snapshot:checkFreeze(ms,true)}));
for(const mode of ['live','snapshot']) assert.deepEqual(freeze.map(row=>row[mode]==='accepted'),[true,true,true,false]);
const statuses = [{id:100100},{id:100100,boss:true},{id:6230500},{id:3110100},{id:2230200}]
  .map(row=>checkFreeze(defs[ice].freezeMs,false,{...row,affinity:iceAffinity[row.id]??0}));
assert.deepEqual(statuses.map(s=>s.affinity),[0,0,1,2,3]);
assert.deepEqual(statuses.map(s=>s.initial),[3000,0,0,0,3000]);
assert.deepEqual(statuses.map(s=>s.afterPhoenix),[2800,0,0,0,2800]);
assert.ok(statuses.every(s=>s.expired===0));
const damage = JSON.parse(read(new URL('projects/boss-battle/content/project.json',root))).playerDamage;
const combat = event => receivers({time:0,mobs:[]},{damage,event});
const general = combat({}), pianus = combat({damagePolicy:'pianus'});
const immune = id => ({immunity:{id,until:100}});
const classification = ids.map(id=>{
  const req = {id};
  classifyRequest(req,general);
  assert.equal(req.magic,false);
  assert.equal(isMagicSource(id),false);
  const check = adapter=>[140,141].map(n=>adapter.canDamage(req,immune(n)));
  const normal = check(general), paired = check(pianus);
  assert.deepEqual(normal,[false,true]);
  assert.deepEqual(paired,normal);
  return {id,physical:true,pass140:normal[0],pass141:normal[1],pianus:paired};
});
const roster = read(new URL('../archer/mobs.csv',here)).trim().split('\n').slice(1).map(s=>{
  const [group,id,name,flag] = s.split(',');
  return {group,id,name,boss:flag==='1',eligibleWithFlag:canFreeze(id,flag==='1'),eligibleIfControlled:canFreeze(id,false)};
});
assert.equal(roster.length,26);
const bossSummons=roster.filter(r=>isBossSummon(r.id)).map(r=>r.id).sort();
assert.deepEqual(bossSummons,['6300004','6400004']);
assert.ok(roster.filter(r=>isBossSummon(r.id)).every(r=>r.boss && !r.eligibleWithFlag));

// Dispatch through the real BB skill and target adapters. A fixed evaluator
// checks the one-line contract and keeps outcomes independent of scope RNG.
const {skillLimit} = await bb('deck');
const field = {mapId:'200090010',mapEnvironment:environments.arenas['200090010'],footholdCollisionPlan:{segments:[]}};
const target = receiver(30);
const mockCombat = {receivers:[target],evaluate:()=>1};
const form = initialSkills(true);
const enter = (id,movement=player,limit=skillLimit(field,id),targets=[target]) =>
  admitSkill(form,defs[id],movement,limit,targets,[]);
const airborne = ids.filter(id=>enter(id,{...player,grounded:false})!==form);
assert.deepEqual(airborne,[]);
assert.equal(enter(ice,player,2),form);
assert.equal(enter(ice,{...player,grounded:false,medium:'water'})!==form,true);
const requests = [];
let local = enter(ice);
for(let t=0;t<700;t+=20) local = stepSkills(local,{...player,simulationTimeMs:t},1,20,requests,mockCombat);
let zone = transfer;
for(let t=0;t<=4600;t+=20) zone = advanceBossAreas(zone,defs,[],()=>mockCombat,1,t,
  (state,request)=>{requests.push(request);return state;},field,player);
const adapters = {deckBit2:!!(skillLimit(field,ice)&2),airborne,
  requests:requests.map(r=>({id:r.id,at:r.atMs,targets:r.targets.length,lines:r.lines,
    freeze:r.freezeMs??null,magic:r.magic??null}))};
assert.equal(adapters.deckBit2,false);
assert.deepEqual(adapters.requests,[
  {id:ice,at:680,targets:1,lines:1,freeze:3000,magic:false},
  {id:bird,at:4580,targets:1,lines:1,freeze:2000,magic:false},
]);
const close = enter(ice,player,0,[receiver(28)]);
assert.equal(close.activeCast.melee,true);
assert.equal(close.volleys.pending[0].freezeMs,undefined);
const multi = [380,190,80,160,120,70,50].map(x=>receiver(x));
function hold(ms,targets) {
  let state = enter(pierce,player,0,[]);
  const hits = [];
  const fixed = {receivers:targets,evaluate:()=>2345};
  const step = t=>stepSkills(state,{...player,simulationTimeMs:t},1,20,hits,fixed);
  for(let t=0;t<ms;t+=20) state=step(t);
  assert.equal(state.volleys,undefined);
  assert.deepEqual(hits,[]);
  const cast = state.activeCast, [frame]=chargeFrames(cast,player);
  assert.equal(cast.chargeMs,Math.min(2000,ms));
  assert.equal(frame.phase,ms<1200?'prepare':'keydown');
  state=releasePierce(state,player,targets);
  assert.equal(releasePierce(state,player,targets),state);
  assert.equal(state.serial,1);
  assert.equal(state.volleys.pending.length,1);
  const count = state.volleys.pending[0].locks.length;
  for(let t=ms;t<ms+1000;t+=20) state=step(t);
  const arrivals=hits.flatMap(h=>h.targets.map(t=>{
    assert.deepEqual(t.damage,[2345]);
    assert.equal(h.magic,false);
    assert.equal(h.lines,1);
    return [t.key,h.atMs-ms];
  }));
  assert.equal(arrivals.length,count);
  return {ms,chargeMs:cast.chargeMs,phase:frame.phase,count,arrivals};
}
const holds = baseline.candidateOnly.pierceCapacity.map(([ms,count])=>{
  const result=hold(ms,multi);
  assert.equal(result.count,count);
  assert.deepEqual(result.arrivals.map(a=>a[0]),['50','70','80','120','160','190'].slice(0,count));
  return result;
});
const single = [0,2000].map(ms=>hold(ms,[receiver(260)]));
for (const result of single) assert.deepEqual(result.arrivals,[['260',660]]);

// Contrast widening search with the straight beam. Use the 079 body boxes.
const {rayContact} = await msc('ray');
function boundaries(facing) {
  return [[29,-28],[30,-28],[64,-28],[65,-28],[200,-49],[200,-48],
    [200,-8],[200,-7],[419,-28],[420,-28]].map(([x,y])=>{
    const r = receiver(x,facing);
    Object.assign(r.body,{top:y,bottom:y+1});
    const ray = min=>rayContact(0,spec.y,facing,reach,[r.body],min)?.distance??null;
    return {x,y,firstStrip30:ray(start),firstStrip65:ray(65),
      straight:planThrow(pierce,spec,player,facing,[r]).locks.length>0};
  });
}
const edges = boundaries('right');
assert.deepEqual(edges,boundaries('left'));

// Preserve only line coordinates and normalized digests of historical CMS079 notes.
const atlas = file => read(new URL('projects/world-travel/research/result/atlas/'+file+'.txt',root)).split('\n');
function ranges(file,pairs) {
  const lines = atlas(file);
  return {file:file+'.txt',anchors:pairs.map(([from,to,marker])=>{
    const excerpt = lines.slice(from-1,to).join('\n');
    assert.ok(excerpt.includes(marker),file+' '+from);
    return {from,to,marker,sha256LF:createHash('sha256').update(excerpt).digest('hex')};
  })};
}
const historical = [
  ranges('WAVE14-COMBAT-DISPATCH-SRC',[[469,481,'0x30fefb'],[589,590,'FUN_009494e5'],
    [860,891,'0x30fefc'],[915,1011,'LAB_0095e51e'],[1063,1067,'0x30fefb']]),
  ranges('MASS-READING-30FNS',[[1320,1357,'0x312609']])
];
// Candidate arithmetic only. No damage input, RNG or game state.
function effects(id,targets) {
  const {start,interval,count,fall,duration} = skills[id].specialParams;
  const waves = [];
  for(let t=start;t<=duration;t+=interval)waves.push(t);
  const peak = Math.max(...waves.map(t=>waves.filter(w=>w<=t && w+fall>t).length));
  return {targets,waves,peak:peak*count*targets,total:waves.length*count*targets,lastEnd:waves.at(-1)+fall};
}
const iceFirst = release+Math.trunc(1.5*(260-start));
const candidateOnly = {
  rise:time(release+400),special:{rise:effects(rise,6),ice:effects(ice,1)},
  iceAt260:Array.from({length:6},(_,i)=>time(iceFirst+(i?120+i*30:0))),
  pierceCapacity:[0,380,400,780,800,1180,1200,1580,1600,1980,2000,3000].map(ms=>
    [ms,Math.min(spec.limit,1+Math.floor(ms/400))]),
  pierceOrigins:{action:time(release),substituteBall:time(skills[pierce].clips.ball.metadata.delay)}
};
// The historical evidence, fixture geometry, outcome policy and candidate
// calculations must still match the original offline run exactly.
assert.deepEqual(historical,baseline.historical);
assert.deepEqual(candidateOnly,baseline.candidateOnly);
for(const [key,value] of Object.entries({duration,release:time(release),start,reach,oldEffect,
  outcome:PLAYER_ATTACK_POLICY.outcome,damage,roster,environments,edges})) assert.deepEqual(value,baseline.current[key],key);
assert.deepEqual(holds.map(h=>[h.ms,h.count]),candidateOnly.pierceCapacity);
assert.deepEqual(frost.events.map(e=>e[0]),candidateOnly.iceAt260.map(v=>v.step));
const result = {baseline:{file:'project.json',sha256LF:baselineHash},
  controls:{bindingsStable:true,commands,down,noUp,tap,pause},
  msc:{duration,release:time(release),start,reach,right,left,limited,edges,eruption,feet,frost,summon},
  worldTravel:{freeze,statuses,outcome:PLAYER_ATTACK_POLICY.outcome},
  bossBattle:{damage,classification,bossSummons,adapters,holds,single}};
const file = new URL('implemented.json',here);
const output = JSON.stringify(result,null,2)+'\n';
if (process.argv.includes('--write')) writeFileSync(file,output);
else assert.equal(read(file),output,'project evidence has changed');
console.log('Crossbow MSC, World Travel and Boss Battle checks passed against the retained baseline.');
