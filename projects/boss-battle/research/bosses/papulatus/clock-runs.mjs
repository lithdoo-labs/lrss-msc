// Reproduce with npm run test:clock:runs --workspace boss-battle after a local build.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {dropLanding} from '../../../../../src/simulation/drops/field-drops.mjs';
import {projectRoot} from '../../../scripts/content.mjs';
import {enterTower,climbToOrb,viewport} from '../../../test/clock-fixture.mjs';
import {hitTotals} from '../hit-totals.mjs';
import {requestedAction} from '../../../systems/boss-map/boss/core-action.mjs';
import {availableSpells} from '../../../systems/boss-map/boss/spells.mjs';

const jobs=['dragon-knight','brawler','ice-lightning','fire-poison','blaze-wizard','chief-bandit'];
const seeds=[42,2025,79062,2201004,8500001];
const override=process.argv.find(arg=>arg.startsWith('--fuse-ms='));
const fuseMs=override ? Number(override.slice('--fuse-ms='.length)) : undefined;
if (override) assert.ok([400,500,600].includes(fuseMs));
const rows=[];
const inc=(table,key)=>table[key]=(table[key]??0)+1;

// Use only the installed control bindings. Recheck facing and distance every 100 ms.
// Preparation replies are delivered on the next publication, without disk or network delay.
function drive({boss,movement:p,skills:s},job) {
  const m=boss.mobs[boss.stage-1], dx=m.worldX-p.worldX, d=Math.abs(dx);
  const dir=dx>0?'right':'left';
  const close=boss.stage===1 || d<({'chief-bandit':60,'dragon-knight':85,brawler:85}[job]??155);
  const held=close && (p.facing===dir || d<10) ? [] : [dir];
  const presses=[];
  if (boss.ailments.some(a=>boss.time>=a.removable)) presses.push('west');
  if (close && m.body && !s.activeCast) {
    let key='rightBumper';
    if (job==='brawler' && s.form==='normal') key='north';
    if (job==='ice-lightning' && !s.companion && !s.summon) key='north';
    if (job==='blaze-wizard' && boss.stage===2 && p.grounded && p.worldY> -500 &&
      !s.areas?.zones?.length) key='north';
    held.push(key);
    presses.push(key);
  }
  return {held,presses};
}

async function fight(job,seed) {
  const begin=performance.now();
  const {host,field}=await enterTower(job,seed,{fuseMs});
  const run={job,seed,fuseMs:field.boss.slots[3].capabilities.explosion.delayMs,loadMs:Math.round(performance.now()-begin),start:[],first:[],death:[],damage:[0,0,0],
    hits:[0,0,0],healed:[0,0,0],shell:{attack1:0,skill4:0},periodic:0,poisonClosedMs:0,
    spells:{},blocked:{},moves:{},assists:{},mines:{},effects:[],ailments:{},requests:0,flightGap:0,flightHits:0,noSupport:0,incoming:0};
  try {
    const started=performance.now();
    climbToOrb(host);
    run.fh6=host.state.boss.time;
    let input,gap=0;
    while (host.state.boss.phase!=='victory' && host.state.boss.time<720000) {
      const before=host.state, old=before.boss;
      if (!input || old.time%100===0) input=drive(before,job);
      else input={held:input.held,presses:[]};
      const req=requestedAction(field.boss,old);
      const readyAction=req && !req.casting ? {token:req.token,ready:true} : null;
      if (readyAction) run.requests++;
      const {boss:b,requests,skills,movement}=host.publish({ticks:1,...input,viewport,readyAction},()=>{});
      const i=b.stage-1, m=b.mobs[i], prev=old.mobs[i];
      run.start[i]??=m.spawnedAt;
      if (!m.hp) run.death[i]??=b.time;
      if (b.stage!==old.stage) {
        const parent=old.mobs[i-1];
        assert.deepEqual([m.worldX,m.worldY],[parent.worldX,parent.worldY]);
        assert.equal(b.time-run.death[i-1],[1200,1140][i-1]);
        if (i===2) assert.ok(!b.pendingAreas.length && b.mobs.slice(3).every(n=>n.hidden));
      }
      if (i===1 && m.hp) {
        assert.ok(m.worldX>=-720 && m.worldX<=120 && m.worldY===-387);
        if (!m.body) {
          assert.ok(['attack1','skill4'].includes(m.action));
          run.shell[m.action]+=20;
          if (skills.areas?.statuses.some(s=>s.key===m.key)) run.poisonClosedMs+=20;
        }
        if (m.castSerial>prev.castSerial) {
          inc(run.spells,m.activePlan.key ?? m.action);
          if (m.action==='attack3') run.effects.push(b.visuals.filter(v=>v.source===m.key && v.serial===m.castSerial).length);
        }
        if (m.preparing && !prev.preparing) {
          const reasons={};
          availableSpells(b,field.boss,m,movement,reasons);
          for (const key of ['200/39','200/40']) if (reasons[key]) inc(run.blocked,key+'/'+reasons[key]);
        }
      }
      if (i===2 && m.hp) {
        assert.ok(m.worldX>=-905 && m.worldX<=231 && m.worldY>=-650 && m.worldY<=-235);
        assert.equal(m.castSerial,0);
        if (b.stage===old.stage) {
          assert.ok(Math.abs(m.worldX-prev.worldX)<=4.00001);
          assert.ok(Math.abs(m.worldY-prev.worldY)<=4.00001);
        }
        gap+=20;
      }
      if (skills.serial>before.skills.serial) inc(run.moves,skills.activeCast?.skill.id ?? skills.form ?? 'special');
      for (const a of b.ailments) if (a.since===b.time) inc(run.ailments,a.kind);
      for (const area of b.pendingAreas) if (area.at===b.time) inc(run.mines,area.reason);
      for (const n of b.mobs.slice(3)) if (n.action==='skill1' && n.elapsedMs===0 && !n.hidden) inc(run.assists,n.templateId);
      let dealt=0;
      for (const q of requests) for (const target of q.targets) {
        if (target.key!==m.key || !target.hit) continue;
        assert.ok(m.body || !m.hp,'closed target took damage');
        const amount=target.damage.reduce((sum,n)=>sum+n,0);
        if (!amount) continue;
        dealt+=amount;
        run.first[i]??=b.time;
        run.hits[i]++;
        if (q.periodic) run.periodic++;
        if (i===2) {
          run.flightGap=Math.max(run.flightGap,gap);
          gap=0;
          if (job==='chief-bandit') {
            run.flightHits++;
            if (!dropLanding(field.footholdCollisionPlan.segments,
              {x:Math.trunc(m.worldX),y:Math.trunc(m.worldY)})) run.noSupport++;
          }
        }
      }
      const hp=b.stage===old.stage ? prev.hp : m.maxHP;
      const {damage,healing}=hitTotals(hp,m,b.time,dealt);
      run.damage[i]+=damage;
      run.healed[i]+=healing;
    }
    run.incoming=host.state.boss.hits;
    run.ms=host.state.boss.victoryAt;
    assert.ok(run.ms,JSON.stringify(run));
    assert.equal(run.ms-run.death[2],840);
    assert.deepEqual(run.damage.map((n,i)=>n-run.healed[i]),[16000,460000,79500]);
    assert.equal(host.publish({viewport,ticks:8},()=>{}).boss.time,run.ms);
    run.wallMs=Math.round(performance.now()-started);
    return run;
  } finally {host.close();}
}

const summary=[];
for (const job of jobs) {
  const times=[];
  for (const seed of seeds) {
    const run=await fight(job,seed);
    rows.push(run);
    times.push(run.ms);
    console.log(job,seed,run.ms,run.death[0],run.shell.attack1,run.flightGap);
  }
  const ordered=[...times].sort((a,b)=>a-b);
  summary.push({job,times,median:ordered[2],max:ordered[4]});
}
await mkdir(resolve(projectRoot,'.work'),{recursive:true});
await writeFile(resolve(projectRoot,'.work/clock-runs'+(fuseMs?'-'+fuseMs:'')+'.json'),JSON.stringify({seeds,summary,rows},null,2));
console.table(summary);
