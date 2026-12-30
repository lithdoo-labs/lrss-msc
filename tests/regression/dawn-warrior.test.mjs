import assert from 'node:assert/strict';
import test from 'node:test';
import {DAWN,advanceOrbit,dawnCast,dawnDamage,dawnHit,dawnLimits,dawnMaxDamage,dawnOffset,dawnTrack,
  openCombo,orbitFrame,releaseCombo} from '../../src/simulation/skills/dawn-warrior.mjs';
import {lockBlade,launchBlade,advanceProjectile} from '../../src/simulation/skills/projectile.mjs';
import {validateEffectAttrs} from '../../src/presentation/components/ms-skill-visual/src/validate.mjs';
import {canRepeatCommand} from '../../src/simulation/skills/cast-admission.mjs';
import {HERO,heroToggle,releaseHero} from '../../src/simulation/skills/hero.mjs';
import {comboOrbitTracks} from '../../projects/world-travel/systems/adventure-map/presentation/combat/skill-presentation.mjs';
import {prepareBodyArrival,createBodyActionState,advanceBodyAction} from '../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs';

const spec={advanced:{level:{x:10,prop:30}}};
const active=()=>openCombo(1,spec);
test('Dawn Warrior keeps active zero separate from off, including long waits and arrival',()=>{
  const state=createBodyActionState(1);
  state.castSerial=1;
  state.combo=active();
  advanceBodyAction(state,{deltaMs:360000});
  assert.deepEqual(state.combo,active());
  const destination=createBodyActionState(2);
  prepareBodyArrival(state,destination);
  assert.deepEqual(destination.combo,active());
  assert.notEqual(destination.combo,state.combo);
  assert.equal(destination.castSerial,1);
  assert.equal(dawnCast({id:DAWN.panic},state.combo,2),null);
  assert.equal(dawnCast({id:DAWN.shout},state.combo,2),null);
  assert.equal(dawnCast({id:DAWN.driver},null,2),null);
  assert.equal(canRepeatCommand({kind:'attack',skillId:DAWN.panic,repeatable:false}),false);
  for (const id of [DAWN.driver,DAWN.blade,DAWN.brandish]) {
    const cast=dawnCast({id,damage:100},state.combo,2);
    assert.equal(dawnDamage(100,cast),100);
    assert.equal(releaseCombo(state.combo,cast,0),state.combo);
    const next=releaseCombo(state.combo,cast,dawnLimits[id]);
    assert.deepEqual(next,releaseCombo(state.combo,cast,1));
    assert.equal(releaseCombo(next,cast,1),next);
    const reopened=openCombo(3,spec);
    assert.equal(releaseCombo(reopened,cast,1),reopened);
    assert.equal(releaseCombo(null,cast,1),null);
    assert.equal(dawnDamage(100,cast),100);
  }
});
test('Dawn Warrior has ten independent finishers, clamps the extra charge, preserves MISS and scales once',()=>{
  const normal=[100,140,145,150,155,160,164,168,172,176,180];
  const finish=[0,140,170,220,290,370,390,410,430,445,460];
  for (const [orbs,factor] of normal.entries()) {
    const combo={...active(),orbs};
    const cast=dawnCast({id:DAWN.brandish,damage:230},combo,2);
    assert.equal(dawnDamage(100,cast),Math.floor(230*factor/100));
    assert.equal(dawnDamage(0,cast),0);
    assert.equal(releaseCombo({...combo,chance:100},cast,3).orbs,Math.min(10,orbs+2));
    assert.equal(releaseCombo({...combo,chance:0},cast,3).orbs,Math.min(10,orbs+1));
    if (!orbs) continue;
    const panic=dawnCast({id:DAWN.panic,damage:320},combo,2);
    assert.equal(dawnDamage(200,panic),Math.floor(640*finish[orbs]/100));
    assert.equal(releaseCombo(combo,panic,0),null);
    assert.deepEqual(normal.map((_,finish)=>finish).slice(1).filter(finish=>dawnTrack({finish},panic)),[orbs]);
  }
  assert.equal(dawnMaxDamage[DAWN.panic],2944);
  assert.deepEqual([0,1,2,3].map(i=>dawnOffset(DAWN.driver,7,i)),[280,400,520,640]);
  assert.deepEqual([0,1].map(i=>dawnOffset(DAWN.brandish,0,i)),[80,440]);
  assert.equal(new Set(Array.from({length:100},(_,i)=>dawnHit(DAWN.group,i,1))).size,3);
});
test('Soul Blade uses a single moving shot, stable incarnations, near contact and far deadline in either direction',()=>{
  const spec={mode:'blade',top:-28,range:300,start:70,speed:1000/1.5,limit:5};
  const origin={worldX:0,worldY:0};
  for (const sign of [-1,1]) {
    const facing=sign===1?'right':'left';
    const targets=[301,300,200,130,90,50].map(x=>({key:String(x),spawnedAt:1,
      body:{left:x*sign-1,right:x*sign+1,top:-50,bottom:0}}));
    const locks=lockBlade(spec,origin,facing,targets);
    assert.deepEqual(locks.map(l=>l.atMs),[0,30,90,195,345]);
    const shot=launchBlade(spec,{id:DAWN.blade,serial:5},origin,facing,locks,targets);
    assert.equal(shot.worldX,70*sign);
    const first=advanceProjectile(shot,10,targets);
    assert.deepEqual(first.impacts.map(t=>t.key),['50']);
    const next=advanceProjectile(first.next,100,targets.map(t=>t.key==='90'?{...t,spawnedAt:2}:t));
    assert.deepEqual(next.impacts.map(t=>t.key),['130']);
    const last=advanceProjectile(next.next,240,targets);
    assert.equal(last.next,null);
    assert.deepEqual(last.impacts.map(t=>t.key),['200','300']);
    assert.equal(launchBlade(spec,shot.dawn,origin,facing,locks,[]).locks.length,0);
  }
});

const orbKeys = orbit => comboOrbitTracks(orbit,{worldX:-1045,worldY:400},{},1).map(t=>t.key);
for (const [name,id] of Object.entries({Blade:DAWN.blade,Brandish:DAWN.brandish,Driver:DAWN.driver})) {
  test(`Travel keeps live orb keys through growth and fade, then allocates fresh keys for ${name} after Panic`,()=>{
    const blade = (combo,serial) => releaseCombo(combo,dawnCast({id:DAWN.blade},combo,serial),1);
    const first = blade(active(),2);
    const orbit = advanceOrbit(null,first,0);
    const more = blade(first,3);
    const grown = advanceOrbit(orbit,more,300);
    const firstKeys = orbKeys(orbit), grownKeys = orbKeys(grown);
    assert.deepEqual(grownKeys.slice(0,firstKeys.length),firstKeys);
    const spent = releaseCombo(more,dawnCast({id:DAWN.panic},more,4),0);
    const fading = advanceOrbit(grown,spent,100);
    assert.deepEqual(orbKeys(fading),grownKeys);
    const retired = advanceOrbit(fading,spent,520);
    assert.equal(retired,undefined);
    const reopened = openCombo(5,spec);
    const next = releaseCombo(reopened,dawnCast({id},reopened,6),1);
    const retry = () => orbKeys(advanceOrbit(retired,next,0));
    const fresh = retry();
    assert.ok(fresh.length >= 2);
    assert.deepEqual(retry(),fresh);
    assert.ok(fresh.every(key=>!grownKeys.includes(key)));
  });
}

for (const [name,id] of Object.entries({Coma:HERO.coma,Panic:HERO.panic})) {
  test(`Travel Hero can replenish spent orbs with ${name} without replacing the active Combo`,()=>{
    const hit = (combo,serial) => releaseHero(combo,{id,comboSerial:combo.serial,serial},true);
    const first = hit(active(),2);
    const spent = heroToggle('heroStance',{combo:first},{},3).patch.combo;
    assert.equal(spent.serial,first.serial);
    const orbit = advanceOrbit(null,first,0);
    const next = advanceOrbit(advanceOrbit(orbit,spent,520),hit(spent,4),0);
    const old = orbKeys(orbit), fresh = orbKeys(next);
    assert.ok(fresh.length >= 2);
    assert.ok(fresh.every(key=>!old.includes(key)));
  });
}

test('Five rotating positions upgrade in place, enter at 300% and fade independently of the buff',()=>{
  const player={worldX:20,worldY:100};
  assert.equal(advanceOrbit(null,active(),0),undefined);
  let orbit=advanceOrbit(null,{orbs:5},0);
  assert.equal(orbitFrame(orbit,1,player).scale,3);
  assert.equal(orbitFrame(orbit,1,player).opacity,64);
  orbit=advanceOrbit(orbit,{orbs:5},300);
  const settled=orbitFrame(orbit,1,player);
  assert.equal(settled.scale,1);
  assert.deepEqual(orbitFrame(advanceOrbit(orbit,{orbs:5},2000),1,player),settled);
  orbit=advanceOrbit(orbit,{orbs:6},0);
  assert.equal(orbitFrame(orbit,0,player).book,1);
  orbit=advanceOrbit(orbit,{orbs:6},540);
  assert.equal(orbitFrame(orbit,1,player),undefined);
  assert.equal(orbitFrame(orbit,6,player).book,1);
  assert.equal(orbitFrame(orbit,2,player).book,0);
  assert.equal(advanceOrbit(orbit,null,520),undefined);
  const attrs={'world-x':'0','world-y':'0','elapsed-ms':'0','frame-index':'0','stack-rank':'1',visible:'true',facing:'left'};
  const check=scale=>validateEffectAttrs({...attrs,'scale-percent':scale},{clip:{frames:[{}]}});
  check('300');
  assert.throws(()=>check('301'),/scale/);
});
