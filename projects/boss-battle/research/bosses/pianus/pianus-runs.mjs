// Single-side validation. Only keys and preparation replies are supplied to the installed host.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {projectRoot} from '../../../scripts/content.mjs';
import {enterCave,sides,viewport,publicCave} from '../../../test/pianus-fixture.mjs';
import {hitTotals} from '../hit-totals.mjs';
import {requestedAction} from '../../../systems/boss-map/boss/core-action.mjs';
import {isMagicSource} from '../../../systems/boss-map/boss/damage-source.mjs';

const jobs=['dragon-knight','brawler','ice-lightning','fire-poison','blaze-wizard','chief-bandit'];
const seeds=[42,2025,79062,2201004,8500001];
const inc=(o,k,n=1)=>o[k]=(o[k]??0)+n;

function controls({boss,movement:p,skills:s},job,side) {
  const right=side==='right', dir=right?'right':'left';
  const advance=right ? p.worldX<420 : p.worldX> -340;
  const held=advance || p.facing!==dir ? [dir] : [];
  const presses=[];
  const jumpPressed=advance && p.grounded && p.worldY===168 && right && p.worldX>155 && p.worldX<245;
  if (boss.ailments.some(a=>boss.time>=a.removable)) presses.push('west');
  if (boss.phase==='active' && !advance && !s.activeCast) {
    let key='rightBumper';
    if (job==='brawler' && s.form==='normal') key='north';
    if (job==='ice-lightning' && !s.companion && !s.summon) key='north';
    if (job==='blaze-wizard' && !s.areas?.zones?.length && p.grounded) key='north';
    held.push(key);
    presses.push(key);
  }
  return {held,presses,jumpPressed};
}

async function fight(side,job,seed) {
  const started=performance.now();
  const {host,field}=await enterCave(side,job,seed);
  const begin=performance.now();
  const magic=['ice-lightning','fire-poison','blaze-wizard'].includes(job);
  const row={side,job,seed,loadMs:Math.round(begin-started),damage:0,healing:0,blocked:0,immuneMs:0,
    maxImmuneMs:0,sealMs:0,movingMs:0,requests:0,peakEyes:0,spells:{},moves:{},hits:0};
  let input,immune=0;
  try {
    while (host.state.boss.phase!=='victory') {
      const prev=host.state, old=prev.boss;
      if (old.time>=480000) throw Error(JSON.stringify({row,x:prev.movement.worldX,y:prev.movement.worldY,hp:old.mobs[0]?.hp}));
      if (!input || old.time%100===0) input=controls(prev,job,side);
      else input={held:input.held,presses:[],jumpPressed:false};
      const req=requestedAction(field.boss,old);
      const readyAction=req && !req.casting ? {token:req.token,ready:true} : null;
      if (readyAction) row.requests++;
      const {boss:b,requests,movement}=host.publish({ticks:1,...input,viewport,readyAction},()=>{});
      const m=b.mobs[0], prior=old.mobs[0];
      if (input.held.includes('left') || input.held.includes('right')) row.movingMs+=20;
      if (!m) {assert.ok(b.time<2000);continue;}
      assert.deepEqual([m.spawnedAt,m.worldX,m.worldY,m.facing],[2000,side==='right'?568:-459,138,'left']);
      if (!m.hp) {
        row.deadMs??=b.time;
        assert.ok(!b.pendingAreas.length && b.mobs.slice(1).every(t=>t.hidden));
      }
      if (!prior?.hp) continue;
      const stopped=prior.immunity?.until>b.time && prior.immunity.id===(magic?141:140);
      const immuneNow=m.immunity?.until>b.time && m.immunity.id===(magic?141:140);
      immune=immuneNow?immune+20:0;
      row.maxImmuneMs=Math.max(row.maxImmuneMs,immune);
      if (immuneNow) row.immuneMs+=20;
      if (old.ailments.some(a=>a.kind==='seal' && a.until>b.time)) row.sealMs+=20;
      if (m.hp && m.castSerial>prior.castSerial) inc(row.spells,m.activePlan?.key ?? m.action);
      row.peakEyes=Math.max(row.peakEyes,b.mobs.filter(t=>t.part==='summon' && !t.hidden && !t.retired).length);
      let dealt=0;
      for (const q of requests) for (const target of q.targets) {
        if (target.key!==m.key) continue;
        assert.equal(q.magic,isMagicSource(q.id));
        assert.equal(q.magic,magic);
        inc(row.moves,q.id);
        if (stopped) {assert.ok(!target.hit);row.blocked++;}
        if (!target.hit) continue;
        row.hits++;
        row.firstMs??=b.time;
        dealt+=target.damage.reduce((s,n)=>s+n,0);
      }
      const {damage,healing}=hitTotals(prior.hp,m,b.time,dealt);
      row.damage+=damage;
      row.healing+=healing;
    }
    row.ms=host.state.boss.victoryAt;
    row.incoming=host.state.boss.hits;
    assert.equal(row.ms-row.deadMs,1260);
    assert.equal(row.damage-row.healing,side==='right'?240000:192000);
    assert.ok(row.firstMs>=2000 && row.peakEyes<=10 && row.maxImmuneMs<=12000);
    assert.equal(host.publish({viewport,ticks:8},()=>{}).boss.time,row.ms);
    row.wallMs=Math.round(performance.now()-begin);
    return row;
  } finally {host.close();}
}

const trial=process.argv.includes('--trial');
for (const side of sides) {
  const rows=[];
  for (const job of jobs) for (const seed of trial?[42]:seeds) {
    const row=await fight(side,job,seed);
    rows.push(row);
    console.log(side,job,seed,row.ms,row.maxImmuneMs,row.sealMs,row.peakEyes);
  }
  const dir=resolve(projectRoot,'.work/pianus',side);
  await mkdir(dir,{recursive:true});
  const name=(publicCave?'public-':'')+(trial?'trial.json':'runs.json');
  await writeFile(resolve(dir,name),JSON.stringify(rows,null,2));
}
