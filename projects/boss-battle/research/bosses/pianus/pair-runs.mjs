// Full public market and cave records. The driver supplies controls and async replies only.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {pair,viewport,replies} from '../../../test/pair-fixture.mjs';
import {hitTotals} from '../hit-totals.mjs';
const extended=process.argv.includes('--extended');
const seeds=extended ? Array.from({length:20},(_,i)=>i+1) : [42,2025,79062,2201004,8500001];
const jobs=['dragon-knight','brawler','ice-lightning','fire-poison','blaze-wizard','chief-bandit'];
const trial=process.argv.includes('--trial'), reverse=process.argv.includes('--left');
const rows=[];
const sum=(a,b)=>a+b;

function decide({movement:p,boss:b,skills:s},job,side) {
  const right=side==='right';
  const walk=(right?p.worldX<420:p.worldX> -340) || p.facing!==side;
  const held=walk?[side]:[], presses=[];
  const jumpPressed=walk && p.grounded && p.worldY===168 &&
    (right?p.worldX>150&&p.worldX<245:p.worldX>295&&p.worldX<390);
  if (b.ailments.some(a=>b.time>=a.removable)) presses.push('west');
  if (b.phase==='active' && !walk && !s.activeCast) {
    const open=job==='brawler' && s.form==='normal' ||
      job==='ice-lightning' && !s.companion && !s.summon ||
      job==='blaze-wizard' && p.grounded && !s.areas?.zones?.some(z=>Math.abs(z.origin.worldX-p.worldX)<300);
    const key=open?'north':'rightBumper';
    held.push(key);
    presses.push(key);
  }
  return {held,presses,jumpPressed};
}

async function run(job,seed) {
  const start=performance.now();
  const {host}=await pair(job,seed);
  const begin=performance.now();
  const magic=['ice-lightning','fire-poison','blaze-wizard'].includes(job);
  const row={job,seed,loadMs:Math.round(begin-start),firstMs:0,dead:[0,0],damage:[0,0],healing:[0,0],
    requests:[0,0],casts:[0,0],blocked:[0,0],immuneMs:0,maxImmuneMs:0,sealMs:0,movingMs:0,peakEyes:0,contests:0};
  let input,immune=0;
  try {
    while(host.state.boss.phase!=='victory') {
      const prev=host.state,old=prev.boss,p=prev.movement;
      if (old.time>=720000) throw Error(JSON.stringify({row,x:p.worldX,y:p.worldY,hp:old.mobs.slice(0,2).map(m=>m.hp)}));
      const side=reverse ? (row.dead[1]?'right':'left') : (row.dead[0]?'left':'right');
      if (old.time%100===0) input=decide(prev,job,side);
      else input={held:input.held,presses:[],jumpPressed:false};
      if (input.held.includes(side)) row.movingMs+=20;
      const readyAction=replies(old);
      const {boss:b,requests}=host.publish({ticks:1,...input,viewport,readyAction},()=>{});
      const goals=b.mobs.slice(0,2);
      if (!goals.length) {assert.ok(b.time<2000);continue;}
      const live=goals.filter(m=>m.hp);
      const protectedFromJob=m=>m.immunity?.id===(magic?141:140)&&m.immunity.until>b.time;
      immune=live.length && live.every(protectedFromJob)?immune+20:0;
      row.maxImmuneMs=Math.max(immune,row.maxImmuneMs);
      if (immune) row.immuneMs+=20;
      if (old.ailments.some(a=>a.kind==='seal' && a.until>b.time)) row.sealMs+=20;
      if (b.lastContest?.at===b.time) row.contests++;
      row.peakEyes=Math.max(row.peakEyes,b.mobs.slice(2).filter(m=>!m.hidden&&!m.retired).length);
      for (const [i,m] of goals.entries()) {
        const prior=old.mobs[i];
        assert.equal(m.worldX,i===0?568:-459);
        if (!m.hp && !row.dead[i]) row.dead[i]=b.time;
        if (!prior?.hp) continue;
        if (prior.preparing) row.requests[i]++;
        if (m.castSerial>prior.castSerial) row.casts[i]++;
        let dealt=0;
        for (const q of requests) for (const target of q.targets) {
          if (target.key!==m.key) continue;
          assert.equal(q.magic,magic);
          if (protectedFromJob(prior)) {assert.ok(!target.hit);row.blocked[i]++;}
          if (!target.hit) continue;
          if (!row.firstMs) row.firstMs=b.time;
          dealt+=target.damage.reduce(sum,0);
        }
        const {damage,healing}=hitTotals(prior.hp,m,b.time,dealt);
        row.damage[i]+=damage;
        row.healing[i]+=healing;
      }
      if (!live.length) assert.ok(b.mobs.slice(2).every(m=>m.hidden) && !b.pendingAreas.length);
    }
    const boss=host.state.boss;
    row.ms=boss.victoryAt;
    row.incoming=boss.hits;
    assert.equal(row.ms,Math.max(...row.dead)+1260);
    assert.deepEqual(row.damage.map((n,i)=>n-row.healing[i]),[240000,192000]);
    assert.ok(row.firstMs>=2000 && row.peakEyes<=10 && row.maxImmuneMs<=12000);
    assert.equal(host.publish({viewport,ticks:8},()=>{}).boss.time,row.ms);
    row.wallMs=Math.round(performance.now()-begin);
    return row;
  } finally {host.close();}
}

for(const job of jobs) for(const seed of trial?[42]:seeds) {
  const row=await run(job,seed);
  rows.push(row);
  console.log(job,seed,row.ms,row.dead.join('/'),row.immuneMs,row.sealMs,row.peakEyes);
}
const name='pair'+(reverse?'-left':'')+(trial?'-trial':extended?'-extended':'-runs');
await writeFile(new URL('../../../.work/'+name+'.json',import.meta.url),JSON.stringify(rows,null,2));
