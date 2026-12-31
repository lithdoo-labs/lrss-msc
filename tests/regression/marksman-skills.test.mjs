import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {castTimeline} from '../../src/simulation/skills/cast-effects.mjs';
import {canRepeatCommand} from '../../src/simulation/skills/cast-admission.mjs';
import {stepSummon} from '../../src/simulation/skills/player-summon.mjs';
import {advanceCharge,chargeFrames,chargeLimit,crossbowSpec,ERUPTION,ICE_ARROW,PHOENIX,PIERCE,phoenixTiles}
  from '../../src/simulation/skills/crossbow.mjs';
import {enqueueThrow,planThrow,stepThrows} from '../../src/simulation/skills/throwing.mjs';
import {pickpocketStatus} from '../../src/presentation/settings/pickpocket.mjs';
import {chargeBarTiming,chargeBarTrack} from '../../src/presentation/projection/charge-bar.mjs';
import {heldAction,mobileCast} from '../../src/simulation/skills/held-skill.mjs';
import {visualAttrs} from '../../src/presentation/projection/visual-delta.mjs';
import {frameZoom} from '../../src/presentation/components/ms-skill-visual/src/effect-zoom.mjs';
import {effectOpacity} from '../../src/presentation/components/ms-skill-visual/src/effect-opacity.mjs';
import {effectBounds,MsEffect} from '../../src/presentation/components/ms-skill-visual/src/ms-skill-visual.mjs';
import {projectileTrack} from '../../projects/world-travel/systems/adventure-map/presentation/combat/attack-feedback-projection.mjs';
import {isMagicSource} from '../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs';
import {receivers} from '../../projects/boss-battle/systems/boss-map/boss/combat.mjs';
import {skillLimit} from '../../projects/boss-battle/systems/boss-map/deck.mjs';
import {admitSkill,initialSkills,stepSkills,releasePierce,dispelPlayer} from '../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs';

const wz = JSON.parse(readFileSync(new URL('../../docs/acceptance/evidence/crossbow/cms079.json',import.meta.url)));
const origin = {worldX:0,worldY:0,facing:'right',grounded:true,layer:1,platform:1,simulationTimeMs:0};
const mob = (x,y=-28,key=String(x),width=1)=>({key,spawnedAt:1,active:true,alive:true,worldX:x,worldY:y+28,
  body:{left:x,right:x+width,top:y,bottom:y+1}});
const pose = action=>{
  const frames = wz.actions[action];
  const durationMs = frames.reduce((s,f)=>s+Math.abs(f.delay),0);
  return {action,durationMs,atMs:castTimeline(frames,durationMs).atMs};
};
const melee = ['swingT1','stabT1','proneStab'].map(name=>({...pose(name),...wz.afterimage[0][name]}));
function skill(id) {
  const {last,specialParams,clips} = wz.skills[id];
  const {action,durationMs,atMs} = pose('shoot2');
  const throwing = crossbowSpec(id,last,300+wz.controls['3000002'].last.range,melee,specialParams);
  return {id,action,throwing,body:{durationMs},level:last,effectEndMs:clips.effect.totalMs,
    nodes:[{atMs:clips.ball?.metadata.delay ?? atMs,operation:'release'}],
    ...(id===ICE_ARROW && {freezeMs:last.time*1000}),...(id===PIERCE && {charge:{action:'dash',maxMs:2000}})};
}
const plan = (id,targets,facing='right',prone=false) => planThrow(id,skill(id).throwing,origin,facing,targets,prone);
function fire(id,targets) {
  const row = plan(id,targets);
  const {atMs} = skill(id).nodes[0];
  let q = enqueueThrow(null,row,42,atMs);
  const hits=[], cues=[], emitted=new Set(),visible = new Set();
  let peak=0;
  for (let t=20;q && t<=3000;t+=20) {
    const {next,impacts} = stepThrows(q,20,targets);
    q=next;
    for (const group of impacts) for (const l of group.locks) hits.push([t,l.key,l.lane]);
    for (const cue of q?.cues??[]) cues.push(cue.clip);
    const slots = new Set();
    for (const shot of q?.shots??[]) {
      const slot = [shot.phase,shot.index].join('/');
      assert.ok(!slots.has(slot),'reused live slot '+slot);
      slots.add(slot);
      if (shot.emission!==undefined) emitted.add(slot+'/'+shot.emission);
      visible.add(shot.worldY);
    }
    peak = Math.max(peak,slots.size);
  }
  assert.equal(q,null);
  return {row,hits,cues,peak,emitted,visible};
}

test('Crossbow taps, repeat and physical damage follow the two products’ existing gates',()=>{
  const deck = {mapId:'200090010',mapEnvironment:{fieldLimit:258}};
  const field = receivers({time:0,mobs:[]},{damage:{min:2000,max:4000},event:{damagePolicy:'pianus'}});
  for(const id of [ERUPTION,ICE_ARROW,PHOENIX,PIERCE]) {
    assert.equal(isMagicSource(id),false);
    assert.equal(field.canDamage({id},{immunity:{id:140,until:20}}),false);
    assert.equal(field.canDamage({id},{immunity:{id:141,until:20}}),true);
    assert.equal(canRepeatCommand({kind:id===PHOENIX?'summon':'attack',skillId:id}),[ERUPTION,ICE_ARROW].includes(id));
    if (id===PHOENIX) continue;
    const state=initialSkills();
    assert.equal(admitSkill(state,skill(id),{...origin,grounded:false},0,[]),state);
    assert.equal(admitSkill(state,skill(id),origin,2,[])===state,id===ICE_ARROW);
    assert.equal(admitSkill(state,skill(id),origin,skillLimit(deck,id),[])===state,false);
  }
});

test('Eruption ignores point blank, strikes once at 1080 and rises under six separate footprints',()=>{
  assert.deepEqual(pose('shoot2'),{action:'shoot2',durationMs:820,atMs:670});
  const targets = [-211,-210,-150,-30,0,30,209,210].map(x=>mob(x));
  for (const facing of ['left','right']) {
    const row = plan(ERUPTION,targets,facing);
    assert.equal(row.action,'shoot2');
    assert.deepEqual(row.locks.map(l=>l.key),['-210','-150','-30','0','30','209']);
    assert.ok(row.locks.every(l=>l.dueMs===400));
  }
  const widths = [49,149,150,157].map((w,i)=>mob(0,-30,''+i,w));
  assert.deepEqual(plan(ERUPTION,widths).locks.map(l=>l.span),[151,151,150,157]);
  const {hits,peak,emitted,cues,visible} = fire(ERUPTION,targets);
  assert.equal(hits.length,6);
  assert.ok(hits.every(([ms])=>ms===1080));
  assert.deepEqual(cues,['cBowAttack']);
  assert.equal(peak,36);
  assert.equal(emitted.size,108);
  assert.ok(Math.max(...visible)<0 && Math.min(...visible)<-150);
  assert.equal(fire(ERUPTION,[]).peak,0);
});

test('Ice Arrow reserves the primary, fans out beyond it and keeps one line per incarnation',()=>{
  const first=mob(260);
  const targets=[mob(200,-90),first,first,mob(381),mob(407),mob(310),mob(400),mob(410),mob(430)];
  const {hits,cues,emitted} = fire(ICE_ARROW,targets);
  assert.deepEqual(hits,[[1020,'260',0],[1180,'200',1],[1200,'381',2],[1240,'407',3],[1260,'310',4],[1300,'400',5]]);
  assert.deepEqual(cues,['cBowAttack','cBowAttack2']);
  assert.equal(emitted.size,20);
  assert.equal(plan(ICE_ARROW,[mob(120),mob(-20)]).locks.length,2);
  assert.equal(plan(ICE_ARROW,[mob(400),mob(510)]).locks.length,2);
  assert.equal(plan(ICE_ARROW,[mob(-20)]).locks.length,0);
  assert.equal(plan(ICE_ARROW,[mob(410,-28)],'left').locks.length,0);
  assert.equal(fire(ICE_ARROW,[]).peak,1);
});

test('Two ice patches at maximum overlap keep separate visual slots through the last wave',()=>{
  const far=mob(419), near=mob(30);
  let q=enqueueThrow(null,plan(ICE_ARROW,[far]),41,670), peak=0;
  const emissions=new Set();
  for(let t=0;t<3000 && q;t+=20) {
    if(t===820) q=enqueueThrow(q,plan(ICE_ARROW,[near]),42,670);
    q=stepThrows(q,20,[far,near]).next;
    const slots=new Set();
    for(const s of q?.shots ?? []) if(s.phase?.startsWith('special')) {
      assert.ok(s.index>=0 && s.index<10);
      const lane=s.phase+'/'+s.index;
      assert.ok(!slots.has(lane),'reused '+lane+' at '+t);
      slots.add(lane);
      emissions.add(s.serial+'/'+s.emission);
    }
    peak=Math.max(peak,slots.size);
  }
  assert.equal(peak,30);
  assert.equal(emissions.size,40);
  assert.equal(q,null);
});

test('Crossbow melee and prone fallback execute at most once without special canvases',()=>{
  for (const id of [ICE_ARROW,PIERCE]) {
    const target=mob(15);
    const {row,hits,cues,peak}=fire(id,[target,mob(250)]);
    assert.equal(row.action,'swingT1');
    assert.deepEqual(hits,[[460,'15',0]]);
    assert.equal(peak,0);
    assert.deepEqual(cues,['cBowAttack']);
    assert.equal(plan(id,[mob(80,-9)],'right',true).action,'proneStab');
    assert.equal(plan(id,[mob(30)]).action,'shoot2');
  }
});

test('Piercing Arrow orders by forward contact before taking the cap and mirrors both edges',()=>{
  for(const facing of ['left','right']) {
    const body = (x,y,key=String(x))=>mob(facing==='left'?-x-1:x,y,key);
    const hits = [body(419,-8),body(30,-48),body(50,-49),body(60,-7),body(420,-20),body(180,-20)];
    const part = body(370,-20,'arm');
    part.hitBoxes=[part.body,body(100,-20).body];
    hits.push(part,part);
    const pierce = spec=>planThrow(PIERCE,spec,origin,facing,hits);
    const spec=skill(PIERCE).throwing;
    assert.deepEqual(pierce(spec).locks.map(l=>l.key),['30','arm','180','419']);
    assert.equal(pierce({...spec,limit:1}).locks[0].key,'30');
  }
  const {hits,cues,peak} = fire(PIERCE,[mob(400),mob(260)]);
  assert.deepEqual(hits,[[660,'260',0],[860,'400',1]]);
  assert.equal(peak,1);
  assert.deepEqual(cues,['cBowAttack','cBowAttack2']);
});

test('Charge clocks saturate while the animation loops. No automatic shots, extra damage or repeat releases',()=>{
  const charge = {body:{durationMs:1},facing:'right',serial:1,chargeMs:0};
  assert.equal(advanceCharge(charge,1180),true);
  assert.equal(chargeFrames(charge,origin)[0].phase,'prepare');
  advanceCharge(charge,20);
  assert.equal(chargeFrames(charge,origin)[0].phase,'keydown');
  advanceCharge(charge,2100);
  assert.equal(charge.chargeMs,2000);
  assert.equal(charge.elapsedMs,0);
  assert.equal(chargeFrames(charge,origin)[0].elapsedMs,180);
  assert.deepEqual(chargeFrames(null,origin),[]);
  for (const age of [0,380,400,780,800,1180,1200,1580,1600,1980,2000,60000]) {
    const targets=[340,280,220,160,100,40].map(x=>mob(x));
    const shots=[], combat={receivers:targets,evaluate:()=>3477};
    let state=admitSkill(initialSkills(),skill(PIERCE),origin,0,[]);
    const tick=()=>{ state=stepSkills(state,origin,1,20,shots,combat); };
    for(let t=0;t<age;t+=20) tick();
    assert.equal(shots.length,0);
    assert.equal(state.activeCast.chargeMs,Math.min(age,2000));
    assert.equal(state.serial,1);
    state=releasePierce(state,origin,targets);
    assert.equal(releasePierce(state,origin,targets),state);
    for(let i=0;i<50;i++) tick();
    const hits = shots.flatMap(s=>s.targets);
    assert.equal(hits.length,chargeLimit(age));
    assert.deepEqual(hits.map(t=>t.key),['40','100','160','220','280','340'].slice(0,Math.min(6,1+Math.floor(age/400))));
    for (const t of hits) assert.deepEqual(t.damage,[3477]);
    assert.ok(shots.every(s=>s.serial===1 && s.magic===false));
  }
});

const {clips} = wz.skills[PHOENIX];
const bird = {phoenix:true,...clips['summon/attack1'].metadata.info,flight:{offset:60,height:60,speed:180},
  durations:Object.fromEntries(['summoned','fly','stand','attack1','die'].map(k=>[k,clips['summon/'+k].totalMs]))};
const toggle = {id:PHOENIX,serial:7};
const advanceBird = (previous,targets,active=true,player=origin)=>stepSummon(previous,
  {toggle:active?toggle:null,spec:bird,player,receivers:targets,mapId:'market',segments:[]});
const begin = targets=>{
  let state = advanceBird(null,targets);
  assert.deepEqual([state.entity.worldX,state.entity.worldY],[-60,-60]);
  for(let i=0;i<150;i++) state=advanceBird(state.entity,targets);
  assert.equal(state.entity.action,'stand');
  return advanceBird(state.entity,targets).entity;
};

test('Phoenix picks from the first ten around the owner, checks visibility, then splashes around the primary',()=>{
  const targets = [mob(122),mob(110),mob(170),mob(180),mob(140),mob(260)];
  let entity = begin(targets);
  assert.equal(entity.action,'attack1');
  assert.deepEqual(entity.targets.map(t=>t.key),['110','122','170','180']);
  const blocked = [mob(220),mob(-280)]; // nearest is 280 away from the bird, the other is visible
  assert.equal(begin(blocked).round,0);
  assert.equal(begin([...Array.from({length:10},(_,i)=>mob(220+i)),mob(100)]).round,0);
  const rounds=[];
  for(let t=20;t<=4800;t+=20) {
    const step = advanceBird(entity,targets);
    entity = step.entity;
    if (step.strike) rounds.push([t,step.strike.round,step.strike.targets.map(r=>r.lane)]);
    if (t===1620) assert.equal(phoenixTiles(entity).length,0);
    if (t===1640) assert.equal(phoenixTiles(entity).length,11);
    if (t===2000) {
      assert.equal(entity.action,'stand');
      assert.equal(phoenixTiles(entity)[5].worldX,110);
    }
  }
  assert.deepEqual(rounds,[[1560,1,[0,1,2,3]],[4580,2,[0,1,2,3]]]);
});

test('Phoenix rejects stale targets, exits on dispel or dismissal, and survives its WZ 200s limit',()=>{
  const targets=[mob(90),mob(115)];
  let active=begin(targets);
  for(let t=20;t<1560;t+=20) active=advanceBird(active,targets).entity;
  const replace=i=>targets.map((r,j)=>i===j?{...r,spawnedAt:2}:r);
  assert.equal(advanceBird(active,replace(0)).strike,undefined);
  assert.deepEqual(advanceBird(active,replace(1)).strike.targets.map(t=>t.key),['90']);
  const dismissed=advanceBird(active,targets,false);
  assert.equal(dismissed.strike,undefined);
  assert.equal(dismissed.entity.action,'die');
  assert.deepEqual(phoenixTiles(dismissed.entity),[]);
  let exit=dismissed.entity;
  for(let i=0;i<23;i++) exit=advanceBird(exit,targets,false).entity;
  assert.equal(exit,null);
  const off=dispelPlayer({summon:toggle,companion:active},{[PHOENIX]:{summon:bird}});
  assert.equal(off.summon,null);
  assert.equal(off.companion.action,'die');
  let idle=advanceBird(null,[]).entity;
  for(let i=0;i<10001;i++) idle=advanceBird(idle,[]).entity;
  assert.equal(idle.action,'stand');
  assert.equal(advanceBird(idle,targets,true,{...origin,worldX:250}).entity.worldX,190);
});

test('World Travel projects distinct rising, ice and charge visuals through the current render keys',()=>{
  const track = {durationMs:100,clip:{frames:[{durationMs:100}]}};
  const effects = Object.fromEntries(['ball','special0','special1','special2','prepare','keydown'].map(k=>[k,track]));
  const targets=[mob(90),mob(120),mob(140),mob(180),mob(185),mob(200)];
  for (const id of [ERUPTION,ICE_ARROW]) {
    const content={skills:{[id]:{effects}}};
    let q=enqueueThrow(null,plan(id,targets),31,670), active=new Set();
    const retired=new Set();
    for(let i=0;q && i<150;i++) {
      q=stepThrows(q,20,targets).next;
      const visible=new Set();
      for (const shot of q?.shots??[]) {
        const {key}=projectileTrack(shot,content,2);
        assert.ok(!visible.has(key) && !retired.has(key),key);
        visible.add(key);
      }
      for(const key of active) if(!visible.has(key)) retired.add(key);
      active=visible;
    }
    assert.equal(retired.size,id===ERUPTION?108:21);
  }
  const project = age=>projectileTrack(chargeFrames({serial:1,chargeMs:age,facing:'right'},origin)[0],
    {skills:{[PIERCE]:{effects}}},1).key;
  assert.notEqual(project(100),project(1300));
});

test('CMS079 KeyDownBar uses the original columns, never mirrors, and goes away on release',()=>{
  const {clip}=chargeBarTrack({resource:{},width:72,height:816});
  assert.equal(clip.frames.length,68);
  assert.equal(clip.sourceFacing,'left');
  for(const [i,frame] of clip.frames.entries()){
    assert.deepEqual([frame.sourceX,frame.sourceY,frame.width,frame.height,frame.origin],[0,12*i,72,12,[36,100]]);
  }
  for (const age of [0,14,15,29,30,500,1000,1005,2000,2010,10000]) {
    const pierce={activeCast:{chargeAgeMs:age,chargeMs:Math.min(2000,age)}};
    const magnet={magnet:{ageMs:age,elapsedMs:Math.min(1000,age)}};
    const now=age+42;
    for (const [state,step] of [[pierce,30],[magnet,15],[{grenadeAt:42},15],[{chargeStartedAt:42},15]]) {
      const index = String(Math.min(67,Math.floor(age/step)));
      assert.deepEqual(chargeBarTiming(state,now),{'frame-index':index,'elapsed-ms':index});
    }
    assert.equal(heldAction(pierce,now,'stand','stand2',false),age===0?'dash':age<5000?'alert':'stand2');
    assert.equal(heldAction(pierce,now,'walk','walk2',false),'walk2');
    assert.equal(heldAction({grenadeAt:42},now,'stand','stand',true),'stand');
    assert.ok(mobileCast(pierce) && mobileCast(magnet));
  }
  for(const state of [{},{activeCast:{channel:true}},{activeCast:{skillId:PIERCE}}]) {
    assert.equal(chargeBarTiming(state,123),null);
    assert.equal(mobileCast(state),false);
  }
});

test('HUD publishes only the phoenix toggle, never a custom charge counter',()=>{
  const events=[];
  const update=pickpocketStatus({emit:msg=>events.push(msg)});
  for(const chargeMs of [0,20,380,400,420,2000,2000,undefined]) update(null,0,{phoenix:true,chargeMs});
  update(null,0);
  assert.deepEqual(events.map(e=>[e.name,e.data]),[
    ['settings.marksman',{phoenix:true}],['settings.marksman',{phoenix:false}]]);
});

test('changing between a charged Marksman and an empty warrior combo clears only the old HUD',()=>{
  const events=[];
  const update=pickpocketStatus({emit:message=>events.push(message)});
  const marksman={phoenix:true,chargeMs:400};
  update(null,0,marksman);
  update({icon:'combo'},0,{orbs:0});
  update({icon:'combo'},0,{orbs:0});
  update(null,0,marksman);
  assert.deepEqual(events.map(({name,data})=>[name,data]),[
    ['settings.marksman',{phoenix:true}],
    ['settings.marksman',{phoenix:false}],
    ['settings.pickpocket',{orbs:0,icon:'combo'}],
    ['settings.marksman',{phoenix:true}],
    ['settings.pickpocket',{seconds:0,step:0}],
  ]);
});

function iceGlow() {
  const table=readFileSync(new URL('../../docs/acceptance/evidence/crossbow/frames.csv',import.meta.url),'utf8');
  const keys=table.split(/\r?\n/,1)[0].split(',');
  const frames=[],alpha=[],zoom=[];
  for (const row of table.split(/\r?\n/).filter(r=>r.startsWith('3211003/effect0,'))) {
    const {delayMs,width,height,originX,originY,a0,a1,z0,z1} =
      Object.fromEntries(row.split(',').map((value,i)=>[keys[i],Number(value)]));
    frames.push({durationMs:delayMs,width,height,origin:[originX,originY]});
    alpha.push({a0,a1});
    zoom.push(z0 ? {z0,z1} : null);
  }
  return {clip:{sourceFacing:'left',playback:{mode:'hold'},frames,zoom},alpha};
}

test('Ice Arrow glow uses Gr2D integer endpoints, mirrored offset and an independent frame clock',()=>{
  const {clip,alpha}=iceGlow();
  assert.equal(frameZoom(clip,0,false),null);
  assert.equal(effectOpacity(clip,alpha,199),0);
  const left=frameZoom(clip,1,false),right=frameZoom(clip,1,true);
  for (const [ms,x,flip,top,width,height,opacity] of [
    [200,-41,-34,-75,75,81,212], [220,-44,-39,-79,82,89,198],
    [300,-59,-53,-95,112,121,138], [380,-74,-68,-111,142,153,79],
    [399,-77,-71,-114,149,161,65],
  ]) {
    assert.deepEqual(left(ms),{left:x,top,width,height});
    assert.deepEqual(right(ms),{left:flip,top,width,height});
    assert.equal(effectOpacity(clip,alpha,ms),opacity);
  }
  assert.deepEqual(left(400),{left:-78,top:-115,width:150,height:162});
  assert.deepEqual(right(400),{left:-71,top:-115,width:150,height:162});
  for (const facing of ['left','right']) {
    const box=effectBounds(clip,facing);
    for (let t=200;t<=400;t++) {
      const rect=(facing==='left'?left:right)(t);
      assert.ok(rect.left>=box.left && rect.left+rect.width<=box.left+box.width);
      assert.ok(rect.top>=box.top && rect.top+rect.height<=box.top+box.height);
    }
  }
  const attrs={'frame-index':'1','elapsed-ms':'200',opacity:'212'},data={clip};
  const old={tag:'ms-effect',attrs,data};
  const next={...attrs,'elapsed-ms':'201'};
  assert.equal(visualAttrs(old,next,data)['elapsed-ms'],'201');
  delete clip.zoom;
  assert.equal(visualAttrs(old,next,data)['elapsed-ms'],'200');
  assert.equal(effectOpacity(clip,alpha,220),197);
});

test('Ice Arrow scales the cropped sprite in place without painting neighbours or leaking into the next cast',()=>{
  const {clip}=iceGlow(),host=new MsEffect(),calls=[];
  const frame={...clip.frames[1],sourceX:80,sourceY:2};
  clip.frames[1]=frame;
  const context={drawImage:(...args)=>calls.push(args),setTransform:()=>{}};
  const surface={style:{},getContext:()=>context};
  Object.assign(host,{_canvas:surface,_data:{clip},_surface:{width:144,height:99},
    getAttribute:()=> '300',setAttribute:()=>{}});
  const bitmap={width:180,height:100};
  const selection={frame,facing:'right',sourceFacing:'left'};
  host._draw(selection,bitmap);
  assert.deepEqual(calls,[[bitmap,80,2,75,81,0,0,75,81]]);
  assert.deepEqual(surface.style,{left:'-53px',top:'-95px',width:'112px',height:'121px'});
  host.attributeChangedCallback('elapsed-ms','300','380');
  assert.deepEqual(surface.style,{left:'-68px',top:'-111px',width:'142px',height:'153px'});
  assert.deepEqual([surface.width,surface.height,calls.length],[75,81,1]);
  host._data={clip:{...clip,zoom:undefined}};
  host._surface=null;
  host._draw(selection,bitmap);
  host.attributeChangedCallback('elapsed-ms','380','320');
  assert.deepEqual(surface.style,{left:'-34px',top:'-75px',width:'75px',height:'81px'});
});
