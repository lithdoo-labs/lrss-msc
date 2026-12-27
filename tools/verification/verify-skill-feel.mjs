import {readInstallation} from '../pwa/offline-release.mjs';
/** S4 keyboard acceptance. Read only the installed game's public render output.
 * Run after building both products. The Travel combat probe uses the same
 * authored field and spawn as the M9 normal-combat browser test. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {createGameServer as battleServer} from '../../projects/boss-battle/scripts/serve.mjs';
import {createGameServer as travelServer} from '../../projects/world-travel/scripts/test-hub/serve.mjs';
import {buildAdventureIslandPwaStaging} from '../../projects/world-travel/scripts/pwa/build-staging.mjs';
import {decodeEntry,compressFields} from '../../projects/world-travel/scripts/test-hub/field-codec.mjs';

import {createHash} from 'node:crypto';
import {verifyCoverage, writeSummary} from './skill-feel-report.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const {chromium}=createRequire(resolve(root,'frameworks/loom-realm/apps/pwa/package.json'))('playwright');
const runs=resolve(root,'.work/skill-feel/runs');
await mkdir(runs,{recursive:true});
const out=await mkdtemp(resolve(runs,'run-'));
console.log('Skill evidence',out);
const mode=process.argv[2]??'all';
assert.ok(['all','travel','battle'].includes(mode));

async function combatServer() {
  const gameRoot=resolve(root,'projects/world-travel');
  const stagingDir=resolve(gameRoot,'dist/staging/skill-feel');
  await buildAdventureIslandPwaStaging({gameRoot,stagingDir,payloadOutputFile:resolve(gameRoot,'dist/skill-feel.json'),
    async runPayloadBuilder({outputFile}) {
      const payload=JSON.parse(await readFile(resolve(gameRoot,'dist/adventure-island-installation-bundle.json')));
      const fields=payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan');
      const start=decodeEntry(fields.find(e=>e.key==='map200030000'));
      Object.assign(start.fieldState.player,{worldX:-750,worldY:-265,layer:3,zM:15});
      const boot=fields.find(e=>e.key==='bootstrap');
      const {audio,skillStamp}=JSON.parse(Buffer.from(boot.body,'base64'));
      boot.body=Buffer.from(JSON.stringify(start)).toString('base64');
      compressFields([boot],audio,skillStamp);
      await writeFile(outputFile,JSON.stringify(payload));
      return {outputFile};
    }});
  return travelServer(stagingDir);
}

// One read per displayed frame. Deduplicate by event identity even when the renderer recycles a digit lane.
function observe() {
  const q=s=>document.querySelector(s);
  const all=s=>Array.from(document.querySelectorAll(s));
  const xy=node=>['world-x','world-y'].map(k=>Number(node?.getAttribute(k)));
  window.trace=[];
  // A cast and its first hit can both play before one animation frame. Keep the
  // actual public clip changes in order, including consecutive writes in one task.
  const played=[];
  new MutationObserver(records=>{
    const next=new Map(), batch=[];
    for (const {target,oldValue} of records.reverse()) {
      if (!target.matches('ms-audio[group=skill]')) continue;
      const value=next.has(target)?next.get(target):target.dataset.lastClip;
      if (value) batch.push(value);
      next.set(target,oldValue);
    }
    played.push(...batch.reverse());
  }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-last-clip'],attributeOldValue:true});
  const t0=performance.now();
  function sample(){
    const actor=q('ms-avatar,ms-morph'), sound=q('ms-audio[group=skill]');
    const numbers=all('ms-damage-number[visible=true]').filter(n=>n._data?.glyphs?.[0]?.resource.key.includes('NoRed'))
      .map(n=>[n._data.presentation.eventId,Number(n.getAttribute('elapsed-ms')),...xy(n),n._data.bounds.top,n._data.bounds.height]);
    const mobs=all('ms-mob').map(m=>[...xy(m.parentElement),m.getAttribute('action')])
      .filter(([,y])=>Math.abs(y-xy(actor?.parentElement)[1])<120);
    const waves=all('ms-effect').filter(e=>e._data?.clip?.frames?.[0]?.durationMs>=1380 &&
      e._data.clip.frames[0].resource.key==='travel/attacks').map(e=>[...xy(e),e.getAttribute('frame-index')]);
    window.trace.push({waves,t:Math.round(performance.now()-t0),a:actor?.getAttribute('action'),
      age:Number(actor?.getAttribute('elapsed-ms')),p:xy(actor?.parentElement),facing:actor?.getAttribute('facing'),
      plays:Number(sound?.dataset.plays??0),skill:sound?.dataset.lastClip,played:played.splice(0),numbers,mobs,
      effects:all('ms-effect').filter(e=>e.getAttribute('visible')!=='false'&&e.dataset.renderState==='ready').length});
    requestAnimationFrame(sample);
  }
  sample();
}

async function run(label,server,path,work) {
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1000,height:700}});
  const failures=[],report=[],traces=[];
  let passed=false;
  page.on('pageerror',e=>failures.push(e.message));
  page.on('console',e=>{if(e.type()==='error') failures.push(e.text().slice(0,200));});
  const wait=ms=>page.waitForTimeout(ms);
  const press=key=>page.keyboard.press(key,{delay:45});
  const ready=async id=>{
    await page.waitForFunction(id=>{
      const frame=document.querySelector('ms-viewport-frame')?.diagnostics();
      return document.querySelector('ms-scene-view')?._data.mapId===id &&
        frame?.presentation?.state==='ready' && frame.transition?.phase==='idle';
    },id,{timeout:120000});
    await wait(320);
  };
  const snap=async name=>page.screenshot({path:resolve(out,label+'-'+name+'.png')});
  const action=async a=>page.waitForFunction(a=>document.querySelector('ms-avatar,ms-morph')?.getAttribute('action')===a,a,{timeout:5000});
  const idle=async()=>page.waitForFunction(()=>['stand','stand1','stand2','alert'].includes(document.querySelector('ms-avatar,ms-morph')?.getAttribute('action')),null,{timeout:6500});
  const cast=async(key,pose,at=250)=>{
    const {start,air,plays,previous}=await page.evaluate(()=>{
      const before=window.trace.at(-1);
      return {start:window.trace.length,air:before.a==='jump',plays:before.plays,previous:before.numbers.map(n=>n[0])};
    });
    await press(key);
    await action(pose);
    await wait(at);
    await snap(pose+(air?'-air':''));
    await idle();
    const frames=await page.evaluate(start=>window.trace.slice(start),start);
    const active=frames.filter(f=>f.a===pose);
    assert.ok(active.length,pose);
    const first=active[0], seen=new Set(previous), hits=[];
    for(const f of active) for(const [id,age] of f.numbers) if(!seen.has(id)){
      seen.add(id);
      hits.push({clock:f.age-age,id});
    }
    const skill=active.find(f=>/^\d{7}$/.test(f.skill) && f.plays>plays)?.skill
      ?? active.find(f=>/^hit/.test(f.skill) && f.plays>plays)?.skill.slice(3);
    const row={pose,skill,air,wall:frames.at(-1).t-first.t,age:active.at(-1).age,
      from:first.p,to:active.at(-1).p,hits,peakEffects:Math.max(...active.map(f=>f.effects))};
    assert.ok(row.peakEffects>0,'missing skill visuals '+pose);
    report.push(row);
    console.log(label,JSON.stringify(row));
    return row;
  };
  async function load() {
    if (page.url()!=='about:blank') traces.push(await page.evaluate(()=>window.trace));
    await page.goto('http://127.0.0.1:'+server.address().port+'/pwa/v2/'+path+'/');
    await ready(label==='travel'?'200030000':'910000000');
    await press('KeyC');
    await page.evaluate(observe);
    await wait(100);
  }
  try {
    await load();
    await work({page,wait,press,action,idle,cast,snap,ready,load,report});
    const latest=await page.evaluate(()=>window.trace);
    if (label==='travel') checkTravel(report,[...traces,latest]);
    else checkBattle(report,latest);
    const skills=verifyCoverage(label,report,[...traces,latest]);
    assert.deepEqual(failures,[]);
    const bundle=label==='battle' ? 'boss-battle/dist/staging/boss-battle' : 'world-travel/dist/staging/skill-feel';
    const sha256=createHash('sha256').update(await readInstallation(resolve(root,'projects',bundle))).digest('hex');
    passed=true;
    return {label,sha256,skills};
  } finally {
    const frames=await page.evaluate(()=>window.trace).catch(()=>null);
    await writeFile(resolve(out,label+'.json'),JSON.stringify({passed,failures,report,traces:[...traces,frames]}));
    await snap('end').catch(()=>{});
    await browser.close();
    server.closeAllConnections();
    await new Promise(r=>server.close(r));
  }
}

async function travel({page,wait,press,action,idle,cast,snap,load}) {
  await press('KeyX');await action('stand');await wait(300);await snap('1100');
  await cast('KeyE','fist',900);
  await load();
  await press('KeyX');await action('stand');await wait(250);
  await cast('KeyQ','shockwave',1750);
  await wait(240);
  await snap('wave-tail');
  await press('KeyX');await idle();await wait(480);
  await load();
  await press('KeyV');await action('stand');await wait(160);await snap('1101');
  await cast('KeyQ','snatch',430);
  await cast('KeyE','demolition',1860);
  await press('KeyV');await idle();await wait(500);
  // Do not let a prior contact launch, interrupt or reposition the next jump.
  for (const jumping of [false,true]) {
    for (const [key,pose,delay] of [['KeyE','straight',265],['KeyQ','somersault',385]]) {
      await load();
      if (jumping) {
        await press('KeyZ');
        await page.waitForFunction(()=>{
          const f=window.trace.at(-1);
          return f.a==='jump' && f.p[1]<-265;
        },null,{timeout:5000});
      }
      const result=await cast(key,pose,delay);
      assert.equal(result.air,jumping,pose);
      if (jumping) assert.ok(result.from[1]<-265,'air '+pose);
      if (!jumping) assert.ok(result.hits.length,'missing grounded hit '+pose);
      if (pose==='straight') assert.ok(result.hits.length<=1,'punch selected multiple targets');
      for (const clock of clocks(result)) assert.equal(clock,pose==='straight'?240:360);
    }
  }

  // Check both bumpers in the same jump, with no held input remaining on landing.
  for(const [key,id] of [['KeyX','1100'],['KeyV','1101']]) {
    await load();
    await press(key);await action('stand');
    assert.equal(await page.locator('ms-morph').evaluate(el=>el._data.actions.stand.frames[0].resource.key),'travel/'+id);
    await press('KeyZ');await action('jump');
    for(const bumper of ['KeyQ','KeyE']) {
      assert.equal(await page.evaluate(()=>window.trace.at(-1).a),'jump');
      await press(bumper);
    }
    await idle();await wait(150);
    assert.ok(await page.evaluate(()=>window.trace.every(f=>!['shockwave','fist','snatch','demolition'].includes(f.a))));
  }
}

async function battle({page,press,wait,action,idle,cast,snap,ready}) {
  await press('KeyZ');await action('jump');
  await press('KeyV');await press('KeyX');
  await cast('KeyQ','swingP1',500);
  await press('KeyZ');await action('jump');
  await cast('KeyE','burster2',620);
  await page.keyboard.down('KeyV');await action('alert3');
  // Press cleanse during the self-stun tail, after the Roar body has released.
  await page.waitForFunction(()=>{
    const f=window.trace.at(-1);
    return f.a==='stand2' && f.skill==='1311006' && f.age>=40;
  },null,{timeout:6000});
  await press('KeyC');
  await page.waitForFunction(()=>window.trace.filter((f,i,t)=>f.a==='alert3'&&t[i-1]?.a!=='alert3').length===2,null,{timeout:3000});
  await page.keyboard.up('KeyV');await idle();await wait(520);
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(()=>Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x'))>=508);
  await page.keyboard.up('ArrowRight');await idle();await press('ArrowUp');
  await ready('200090010');
  await page.waitForFunction(()=>[...document.querySelectorAll('ms-world-item[visible=true] > ms-mob')]
    .some(m=>Number(m.parentElement.getAttribute('world-x'))<200));
  await cast('KeyX','rush',225);
  for (const [key,pose,delay] of [['KeyE','burster2',830],['KeyQ','swingP1',510]]) {
    // The two Balrogs can cross behind the player during recoil. Turn before the next cast.
    for (let attempt=0;attempt<3;attempt++) {
      const direction=await page.evaluate(()=>{
        const {p,mobs,facing}=window.trace.at(-1);
        const target=[...mobs].sort((a,b)=>Math.abs(a[0]-p[0])-Math.abs(b[0]-p[0]))[0];
        if (!target || (target[0]<p[0])===(facing==='left')) return null;
        return target[0]<p[0]?'ArrowLeft':'ArrowRight';
      });
      if(direction) await press(direction);
      const result=await cast(key,pose,delay);
      if(result.hits.length)break;
    }
  }
  await idle();await cast('KeyV','alert3',1120);
}

function clocks(row) { return row.hits.map(h=>h.clock); }

function checkBattle(rows,frames) {
  const landed=pose=>rows.find(r=>r.pose===pose && r.hits.length);
  for(const [pose,first] of [['swingP1',480],['burster2',640],['rush',20],['alert3',1080]]) {
    const row=landed(pose);
    assert.ok(row,'no live hit for '+pose);
    assert.equal(row.hits[0].clock,first,pose);
  }
  const combo=landed('burster2');
  const groups=new Map();
  for(const {clock,id} of combo.hits) {
    const target=id.slice(0,id.lastIndexOf(':'));
    if(!groups.has(target)) groups.set(target,[]);
    groups.get(target).push(clock);
  }
  assert.equal(groups.size,2,'both deck targets must show the full combo');
  for(const [i,times] of [...groups.values()].entries()) {
    assert.deepEqual(times,[640,760,880].map(t=>t+70*i));
  }
  assert.ok(rows.slice(0,2).every(r=>r.from[1]<4 && r.to[1]===4),'air attacks must land');
  const rush=frames.filter(f=>f.a==='rush');
  assert.ok(Math.max(...rush.map(f=>f.p[0]))>rush[0].p[0],'Rush must advance');
  const hub=frames.slice(0,frames.findIndex(f=>f.mobs.length));
  const roars=hub.filter((f,i)=>f.a==='alert3' && hub[i-1]?.a!=='alert3');
  assert.ok(roars.every(f=>f.p[1]===4),'rejected air Roar');
  assert.equal(roars.length,2,'hold must repeat exactly once');
  assert.equal(hub.some(f=>f.a==='rush'),false,'rejected air Rush');
  // The 1593 ms body hands its remainder to stand2. A sampled frame can
  // straddle the next start, so bracket the 2000 ms gate in simulation time.
  const last=hub[hub.indexOf(roars[1])-1];
  assert.equal(last.a,'stand2');
  const before=1593+last.age;
  assert.ok(before<=2000 && before+roars[1].age>=2000,'unexpected Roar gate '+before);
  console.log('Roar interval (browser ms)',roars[1].t-roars[0].t,'last idle (simulation ms)',before);
}

function checkTravel(rows,[fist,wave,snatch]) {
  const get=pose=>rows.find(r=>r.pose===pose);
  assert.deepEqual(clocks(get('fist')),[460,720,1000,1260,1620,2080]);
  assert.deepEqual(clocks(get('demolition')),[20,300,700,1080,1380,1600,1800,2020]);
  const waveTimes=clocks(get('shockwave'));
  assert.equal(waveTimes.length,3);
  assert.deepEqual(waveTimes,[1380,1460,1520]);
  assert.ok(wave.some(f=>f.waves.length===5 && f.waves.every(([x,y,frame])=>x===-750&&y===-265&&Number(frame)>0)));
  assert.ok(fist.some(f=>f.a==='fist' && f.age>=760 && f.p[0]===-736),'missing supported Fist step');
  for(const [trace,pose] of [[fist,'fist'],[snatch,'demolition']]){
    const stacked=trace.filter(f=>f.a===pose && f.numbers.length>1 && (pose==='fist'||f.age>400));
    assert.ok(stacked.length,'missing stacked numbers for '+pose);
    for(const f of stacked) {
      const boxes=f.numbers.map(([,age,,y,top,h])=>[y+top-age*0.03,h]).sort((a,b)=>a[0]-b[0]);
      for(let i=1;i<boxes.length;i++) assert.ok(boxes[i][0]-boxes[i-1][0]-boxes[i-1][1]>=2.99,'overlap '+pose);
    }
  }
  for(const [trace,id] of [[fist,'5111005'],[wave,'5111005'],[snatch,'5121003']]){
    assert.ok(trace.some(f=>f.skill===id&&f.a==='stand'),'missing form '+id);
  }
  for(const trace of [wave,snatch])assert.ok(['stand1','alert','jump'].includes(trace.at(-1).a),'exit form');
  const pull=clocks(get('snatch'));
  assert.ok(pull.length===3 && pull.every(t=>t===280));
  const first=snatch.find(f=>f.a==='snatch' && f.age>=280);
  const rest=snatch.find(f=>f.a==='snatch' && f.age>=800);
  const stunned=f=>f.mobs.filter(m=>m[2]==='hit1').length;
  assert.ok(stunned(rest)>=2,'stun expired during Snatch');
  for(const x of [-690,-540]) assert.ok(rest.mobs.some(m=>m[0]===x && m[2]==='hit1'),'fixed target moved');
  const recover=snatch.find(f=>f.t>rest.t && stunned(f)<2);
  assert.ok(recover && recover.t-first.t>=900,'short stun');
  assert.ok(rest.mobs.some(([x,y,pose])=>x===-678 && y===-265 && pose==='hit1'),'moving target did not stop at origin + 72');
  console.log('Snatch recovery (browser ms)',recover.t-first.t);
}

const products=[];
if(mode!=='travel') products.push(await run('battle',battleServer(),'boss-battle',battle));
if(mode!=='battle') products.push(await run('travel',await combatServer(),'world-travel',travel));
if(mode==='all') {
  await writeSummary(out,products);
  console.log('12/12 skills passed',resolve(out,'index.html'));
}
