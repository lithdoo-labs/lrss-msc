// Focused comparison for #21, #23, #24 and #38. Inputs are read-only.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {createMapInstanceAllocator,createMapRuntime,mobPosition,validateMapRuntime} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {advanceCombatMotion} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {applyMobCombatReaction,beginMobOrdinaryOccupancy,mobOrdinaryGeometryReaches} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {projectCasterEffects} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs';
import {createMonster,stepMonster,settle} from '../../../../projects/boss-battle/systems/boss-map/boss/combat.mjs';
import {finishSpells} from '../../../../projects/boss-battle/systems/boss-map/boss/spells.mjs';
import {effectTails} from '../../../../projects/boss-battle/systems/boss-map/boss/effect-tails.mjs';
import {lockMobProjectile,mobAttackReaches,mobProjectileVector,mobProjectilePosition} from '../../../../src/simulation/contact/mob-aim.mjs';
import {mobMistTiles} from '../../../../src/presentation/projection/mist-layout.mjs';

const [wt,bb] = process.argv.slice(2);
const point = (worldX,worldY) => ({worldX,worldY});
const box = (x,y) => ({left:x-10,right:x+10,top:y-40,bottom:y});
const context = {playerId:'player:adventure',playerSessionToken:'aim',sceneEpoch:1,contextRevision:0};
const target = (current,previous=current) => ({targetId:context.playerId,numberAnchor:null,
  frame:{mainRect:box(0,0),facing:'right',contactRects:[]},motion:{previous,current,discontinuous:false}});
function compare(type,sp,r,probe) {
  const source=point(0,0);
  for (const facing of ['left','right']) {
    const mirror = facing === 'left' ? 1 : -1;
    const cx = mirror*sp[0], sign = -mirror*Math.sign(r), y=sp[1];
    const at = (d,dy=0) => box(cx+sign*d,y+20+dy);
    assert.ok(probe(source,facing,at(30)));
    assert.ok(!probe(source,facing,at(-30)));
    assert.ok(!probe(source,facing,at(Math.abs(r)+10)));
    assert.ok(!probe(source,facing,at(20,50)));
    if (type===2) {
      const launch = lockMobProjectile(source,facing,sp,at(80,12));
      assert.deepEqual(launch.origin,point(cx,y));
      assert.ok(Math.abs(launch.direction.y/Math.abs(launch.direction.x)-2/80)<1e-10);
      const distance=Math.sqrt(80**2+2**2);
      const end=point(Math.trunc(cx+sign*80*r/distance),Math.trunc(y+2*r/distance));
      const vector=mobProjectileVector(launch,r);
      assert.deepEqual(mobProjectilePosition(launch.origin,vector,1),end);
      assert.deepEqual(mobProjectilePosition(launch.origin,vector,.5),point((cx+end.worldX)/2,(y+end.worldY)/2));
      // 60px target. Starting toward it takes the nearer inset, turning takes the other one.
      const wide={...at(80,12),left:cx+sign*80-30,right:cx+sign*80+30};
      for(const [prior,distance] of [[facing,60],[facing==='left'?'right':'left',100]]) {
        const shot=lockMobProjectile(source,facing,sp,wide,prior);
        assert.deepEqual(shot.origin,point(cx,y));
        assert.ok(Math.abs(shot.direction.y/Math.abs(shot.direction.x)-2/distance)<1e-10);
      }
      assert.deepEqual(lockMobProjectile(source,facing,sp,at(-10)).direction,{x:sign,y:0});
      for (const dy of [-20,-18,18,20]) {
        const aim=lockMobProjectile(source,facing,sp,at(20,dy+Math.sign(dy)*10));
        const slope=aim.direction.y/Math.abs(aim.direction.x);
        assert.ok(Math.abs(slope-(Math.abs(dy)===20?Math.sign(dy)*.6:dy/20))<1e-10);
      }
    }
  }
}
function checkOpacity(project) {
  const first=project()[0];
  const ms=first.data.clip.frames[0].durationMs;
  assert.equal(first.data.clip.frames[1].durationMs,ms);
  for (const [age,expected] of [[0,128],[ms/2,191],[ms,255],[ms*1.5,192],[ms*2,128]]) {
    const node=project(age)[0];
    assert.equal(node.key,first.key);
    assert.equal(Number(node.attrs.opacity),expected);
    assert.equal(Number(node.attrs['frame-index']),age>=ms && age<ms*2?1:0);
  }
}

function checkTiles(tiles,area) {
  const xs = [...new Set(tiles.map(t=>t.x))].sort((a,b)=>a-b);
  assert.deepEqual([...new Set(tiles.map(t=>t.facing))].sort(),['left','right']);
  assert.ok(xs.length>=5 && tiles.length>xs.length);
  assert.ok(new Set(tiles.map(t=>t.y)).size>2);
  assert.ok(tiles.every(t=>t.x>=area.left && t.x<area.right && t.y>=area.top && t.y<area.bottom));
  for (let i=1;i<xs.length;i++) assert.ok(xs[i]-xs[i-1]>=35 && xs[i]-xs[i-1]<=54);
}

async function world() {
  const {content} = await readInstalledBundle(wt);
  const records = new Map(content.map(e=>[e.namespace+'/'+e.key,e]));
  const read = (ns,key) => decodeEntry(records.get(ns+'/'+key));
  const reader = {record:async (_,ns,key)=>({value:read(ns,key)})};
  const seen = new Set(), counts = {1:0,2:0};
  for (const e of content) {
    if (e.namespace!=='struct.AdventureFieldPlan' || !e.key.startsWith('map')) continue;
    const f=decodeEntry(e);
    for (const t of [...f.mobPlan.templates,...(f.mobSuccessors??[]).flatMap(b=>b.templates)]) {
      for (const a of t.ordinaryAttacks) {
        const key=t.templateId+'/'+a.action;
        if (![1,2].includes(a.sourceType) || seen.has(key)) continue;
        seen.add(key);
        counts[a.sourceType]++;
        compare(a.sourceType,a.geometry.sp,a.geometry.radius,(s,f,r)=>mobOrdinaryGeometryReaches(a,s,f,r,true));
      }
    }
  }
  assert.deepEqual(counts,{1:35,2:19});
  const step = (runtime,p,ordinaryPrepared=true) => stepMobOrdinaryAttacks(runtime,{context,
    tick:runtime.simulationTimeMs/20,geometryRevision:0,player:p.frame?p:target(p),ready:true,ordinaryPrepared,travelPending:false});
  const fresh = plan => createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:1});
  const {mobPlan:ice}=await prepareAdventureField(read('struct.AdventureFieldPlan','map211010000'),reader);
  for (const facing of ['left','right']) for (const retained of [true,false]) {
    const r=fresh(ice), m=r.mobs.find(m=>m.templateId==='5130104');
    const a=ice.templates.find(t=>t.templateId===m.templateId).ordinaryAttacks[0];
    const {worldX:x,worldY:y}=mobPosition(ice,m);
    Object.assign(m.ai,{target:{...context},aggroRemainingMs:12000});
    beginMobOrdinaryOccupancy(ice,m,0,facing);
    assert.deepEqual(m.ordinaryAttack.rectOrigin,point(x,y));
    const bad={...r,mobs:structuredClone(r.mobs)};
    delete bad.mobs.find(t=>t.instanceId===m.instanceId).ordinaryAttack.rectOrigin;
    assert.throws(()=>validateMapRuntime(bad));
    applyMobCombatReaction(ice,m,{eventId:'recoil',targetInstanceId:m.instanceId,action:'hit1',restart:true,
      direction:1,recoil:'replace',terminal:false,clearTargetEffects:false},1,context);
    const [left,right]=facing==='left' ? [a.geometry.lt[0],a.geometry.rb[0]] : [-a.geometry.rb[0],-a.geometry.lt[0]];
    // One pixel inside the original left side, or one outside the right.
    const p=point(x+(retained?left-9:right+11),y);
    let result;
    for (let age=20;age<=a.releaseAgeMs;age+=20) {
      advanceCombatMotion(r,[]);
      result=step(r,p);
      if (age<a.releaseAgeMs) assert.equal(result.candidates.length,0);
    }
    const live=mobPosition(ice,m);
    assert.ok(live.worldX>x+1);
    assert.equal(mobOrdinaryGeometryReaches(a,live,facing,box(p.worldX,p.worldY)),!retained);
    assert.equal(result.candidates.length,Number(retained));
    validateMapRuntime(r);
  }
  for (const [map,id,type] of [['100040000','9400505',1],['105090310','6230600',2],
    ['101030108','7130103',131],['211040101','8220001',131],['230040200','8141300',131]]) {
    const field=read('struct.AdventureFieldPlan','map'+map);
    assert.equal(field.mobPursuit,2,'requires a new installation with the cast-time aim policy');
    const {mobPlan:plan}=await prepareAdventureField(field,reader);
    assert.equal(plan.mobPursuit,2);
    const runtime=fresh(plan);
    const template=plan.templates.find(t=>t.templateId===id);
    const mob=runtime.mobs.find(m=>m.templateId===id);
    for (let i=0;i<120 && mob.action==='regen';i++) advanceCombatMotion(runtime,[]);
    Object.assign(mob.ai,{target:{...context},aggroRemainingMs:12000});
    const {worldX:x,worldY:y}=mobPosition(plan,mob);
    if (type===131) {
      const i=template.skillBindings.findIndex(b=>b.family==='mist');
      const b=template.skillBindings[i];
      if (template.skillBindings.length>1)
        Object.assign(mob.skill,{cursor:i,extraCooldowns:Array(template.skillBindings.length-1).fill(0)});
      const retry={...runtime,mobs:structuredClone(runtime.mobs)};
      for(let age=0;age<=b.releaseAgeMs;age+=20) {
        for (const draft of [runtime,retry]) {
          step(draft,point(x+10,y),false);
          if (age<b.releaseAgeMs) advanceCombatMotion(draft,[]);
        }
      }
      const area=mob.skill.mist;
      assert.ok(area,'missing mist '+id);
      assert.deepEqual(retry.mobs.find(m=>m.instanceId===mob.instanceId).skill.mist,area);
      assert.equal(area.box.left,x-b.sourceFields.rb[0]);
      assert.equal(area.box.right,x-b.sourceFields.lt[0]);
      checkTiles(area.tiles,area.box);
      const effects=projectCasterEffects(runtime).filter(e=>e.effect.key.startsWith('m86:tile:'));
      assert.equal(effects.length,area.tiles.length);
      assert.deepEqual(effects.map(e=>e.node.attrs.facing),area.tiles.map(t=>t.facing));
      checkOpacity((age=0)=>{
        const skill={...mob.skill,mist:{...area,remainingMs:b.sourceFields.time*1000-age}};
        return projectCasterEffects({...runtime,mobs:[{...mob,skill}]})
          .filter(e=>e.effect.key.startsWith('m86:tile:')).map(e=>e.node);
      });
      assert.ok(new Set(effects.map(e=>e.node.attrs['world-y'])).size>2);
      assert.equal(runtime.skillRandom.tileCursor,1);
      assert.equal(runtime.skillRandom.cursor,1);
      const frames=Array.from({length:11},(_,j)=>b.clips['tile/'+j].frames[0]);
      const known=mobMistTiles(frames,area.box,77);
      assert.deepEqual(mobMistTiles(frames,area.box,77),known);
      checkTiles(known,area.box);
      console.log('WT mist',id,area.tiles.length);
    } else {
      const a=template.ordinaryAttacks[0];
      const p=point(x-a.geometry.sp[0]+80,y+a.geometry.sp[1]+32);
      assert.equal(step(runtime,p).starts.length,1);
      const launch=structuredClone(mob.ordinaryAttack.launch);
      const moved=target(point(x-400,y));
      if (launch) {
        const draft={...runtime,mobs:structuredClone(runtime.mobs)};
        draft.mobs.find(m=>m.instanceId===mob.instanceId).ordinaryAttack.launch.direction.x *= -1;
        assert.throws(()=>validateMapRuntime(draft),/locked projectile/);
      }
      let result;
      for (let age=20;age<=a.releaseAgeMs;age+=20) {
        advanceCombatMotion(runtime,[]);
        if (launch && age===a.releaseAgeMs) moved.frame.mainRect=null;
        result=step(runtime,moved);
        if (age<a.releaseAgeMs) assert.equal(result.candidates.length,0);
      }
      if (type===1) assert.equal(result.candidates.length,1);
      else {
        assert.deepEqual(mob.projectile.direction,launch.direction);
        assert.deepEqual(mob.projectile.origin,launch.origin);
        assert.ok(mob.projectile.direction.x>0);
        const ball=mob.projectile;
        const r=a.geometry.radius;
        const end=point(Math.trunc(ball.origin.worldX+r*ball.direction.x),Math.trunc(ball.origin.worldY+r*ball.direction.y));
        for(let t=20;t<=100;t+=20) {
          advanceCombatMotion(runtime,[]);
          step(runtime,moved);
          for (const coord of ['worldX','worldY']) {
            const expected=ball.origin[coord]+(end[coord]-ball.origin[coord])*t*ball.speed/(1000*r);
            assert.ok(Math.abs(ball.position[coord]-expected)<1e-8);
          }
        }
        const stale={...runtime,mobs:structuredClone(runtime.mobs)};
        const old=stale.mobs.find(m=>m.instanceId===mob.instanceId).projectile;
        old.previousPosition.worldY+=.25;
        assert.throws(()=>validateMapRuntime(stale),/previous position/);
      }
    }
    validateMapRuntime(runtime);
    if (type!==1) continue;
    for (const punch of [false,true]) {
      const r=fresh(plan), m=r.mobs.find(m=>m.templateId===id);
      const hit=(n,extra={})=>applyMobCombatReaction(plan,m,{eventId:'test'+n,targetInstanceId:m.instanceId,
        action:n===3?'die1':'hit1',restart:true,direction:n===1?1:-1,recoil:n===2?'replace':'clear',
        terminal:n===3,clearTargetEffects:n===3,...extra},n,context);
      hit(1);
      advanceCombatMotion(r,[]);
      hit(2,punch?{motion:{kind:'punch',dx:6}}:{});
      assert.equal(m.actionElapsedMs,punch?0:20);
      assert.equal(m.combat.reactionFacing,punch?'right':'left');
      assert.equal(m.combat.skillHitCount,2);
      assert.ok(m.combat.recoil);
      validateMapRuntime(r);
      hit(3);
      assert.equal(m.action,'die1');
      validateMapRuntime(r);
    }
  }
  console.log('WT directed attacks',counts);
}

async function boss() {
  const {content} = JSON.parse(await readFile(bb,'utf8'));
  const counts={1:0,2:0};
  for (const id of ['200090010','280030000']) {
    const rec=content.find(r=>r.namespace==='struct.BossBattleField' && r.key==='map'+id);
    const field=JSON.parse(Buffer.from(rec.body,'base64')), plan=field.boss;
    const nodes=new Map(field.root.children.flatMap(n=>[n,...n.children??[]]).map(n=>[n.key,n]));
    for (const t of Object.values(plan.templates)) for (const a of Object.values(t.attacks)) {
      if (![1,2].includes(a.type)) continue;
      counts[a.type]++;
      const {r,sp}=a.range;
      compare(a.type,sp,r,(s,f,b)=>mobAttackReaches(a.type,s,f,sp,r,b));
    }
    const mobs=plan.slots.map(slot=>createMonster(slot,plan.templates[slot.templateId],0,plan.event));
    const state={time:5000,mobs,seed:123456,visuals:[],numbers:[],ailments:[]};
    if (id==='280030000') {
      const m=mobs.find(m=>plan.templates[m.templateId].info.skills?.some(s=>s.skill===131));
      state.phase='arms';
      m.pendingSpell={key:'131/1',due:state.time};
      finishSpells(state,field,point(2000,0));
      const tiles=state.visuals.filter(v=>v.instance?.startsWith('mist'));
      checkTiles(tiles,{left:m.worldX-50,right:m.worldX+300,top:m.worldY-160,bottom:m.worldY+40});
      const tails=effectTails(state,plan,nodes);
      assert.equal(tails.length,tiles.length);
      assert.deepEqual(tails.map(n=>n.attrs.facing),tiles.map(t=>t.facing));
      checkOpacity((age=0)=>effectTails({...state,time:state.time+age},plan,nodes));
      assert.equal(new Set(tails.map(v=>v.key)).size,tails.length);
      assert.equal(state.seed,(Math.imul(123456,1664525)+1013904223)>>>0);
      state.time=state.mist.until;
      finishSpells(state,field,point(2000,0));
      assert.equal(effectTails(state,plan,nodes).length,0);
      console.log('BB mist',tiles.length);
      continue;
    }
    const m=mobs[0], actions=nodes.get(plan.slots[0].bodyKey).data.actions;
    for (const retained of [true,false]) {
      const ship=structuredClone(m), test={...state,mobs:[ship]};
      ship.nextAttack=1;
      const center=point(ship.worldX,ship.worldY);
      stepMonster(test,ship,field,actions,center,target(center));
      assert.equal(ship.action,'attack2');
      const before=ship.castRect;
      const at=point(retained?before.left-9:before.right+11,before.bottom);
      ship.worldX+=24;
      for(let age=20;age<=720;age+=20) {
        test.time+=20;
        stepMonster(test,ship,field,actions,at,target(at),false);
        if(age<720) assert.ok(!ship.impact);
      }
      assert.equal(!!ship.impact,retained);
    }
    const p=point(m.worldX-150,m.worldY-76);
    stepMonster(state,m,field,actions,p,target(p));
    assert.equal(m.action,'attack1');
    const launch=structuredClone(m.launch);
    const moved=point(m.worldX+150,m.worldY-93);
    const tick=(at=moved)=>{
      state.time+=20;
      stepMonster(state,m,field,actions,at,target(at),false);
    };
    for(let age=0;age<400;age+=20) tick();
    assert.equal(m.ball.dx,launch.direction.x);
    assert.equal(m.ball.dy,launch.direction.y);
    assert.equal(m.ball.x,launch.origin.worldX);
    for(let age=0;age<1240;age+=20) tick();
    // 240 px/s for 1240 ms leaves 2.4 px. The next full step would
    // enter this target just beyond the 300 px limit.
    assert.ok(m.ball);
    const x=Math.trunc(launch.origin.worldX+launch.direction.x*300);
    const y=Math.trunc(launch.origin.worldY+launch.direction.y*300);
    assert.ok(Math.abs(m.ball.x-(launch.origin.worldX+(x-launch.origin.worldX)*1240/1250))<1e-8);
    assert.ok(Math.abs(m.ball.y-(launch.origin.worldY+(y-launch.origin.worldY)*1240/1250))<1e-8);
    const end=point(x-11,y+20);
    tick(end);
    assert.ok(!m.ball && !m.impact);
    const hit=(serial,id)=>settle(state,{serial,id,targets:[{key:m.key,hit:true,damage:[5000]}]},field);
    const hp=m.hp;
    hit(1,'5001001');
    tick();
    hit(2,'5001001');
    assert.equal(m.elapsedMs,20);
    m.hitTimes=[state.time+20];
    tick();
    assert.equal(m.elapsedMs,40);
    hit(3,'5121007');
    assert.equal(m.elapsedMs,0);
    assert.equal(m.hp,hp-15000);
  }
  assert.deepEqual(counts,{1:5,2:1});
  console.log('BB directed attacks',counts);
}

// A fixed five-tile layout includes the second column crossing the first in
// depth. Check that depth sorting never reassigns the per-tile flip or anchor.
assert.deepEqual(mobMistTiles(Array.from({length:11},()=>({height:70})),
  {left:-50,top:-40,right:50,bottom:40},77),[
  {variant:5,x:-9,y:-36,facing:'left'}, {variant:7,x:-50,y:-20,facing:'right'},
  {variant:10,x:-9,y:20,facing:'right'}, {variant:0,x:26,y:27,facing:'left'},
  {variant:2,x:26,y:-29,facing:'right'},
]);
// One column. Midpoint trunc((-10+3)/2)=-3, inset=7/13*.5*102,
// step=8.8. The integer loop advances 9 above y=0 and 8 below it.
function rows(top) {
  return mobMistTiles([{height:11}],{left:-10,right:3,top,bottom:top+102},77)
    .map(tile=>tile.y).sort((a,b)=>a-b);
}
assert.deepEqual(rows(-101),[-73,-64,-55,-46,-37,-28]);
assert.deepEqual(rows(100),[127,135,143,151,159,167]);
assert.deepEqual(rows(-55.5),[-27.5,-18.5,-9.5,-.5,7.5,15.5]);
if (bb) await boss();
if (wt && wt!=='-') await world();
