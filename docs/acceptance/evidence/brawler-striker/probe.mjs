// Research fixture only. Invoke through probe.py. Use actual admission and effect clocks
// with one temporary two-node skill and empty receivers, without installing a loadout.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildCanonicalAdventureAvatarContent, AVATAR_PLAN_DATA_BYTE_LIMIT}
  from '../../../../projects/world-travel/scripts/pwa/read-adventure-fsdb.mjs';
import {measureAvatarPlanDataBytes} from '../../../../src/presentation/components/cms-actor/src/avatar-model.mjs';
import {buildPlayerAvatarSubtree} from '../../../../src/presentation/components/ms-field/src/avatar-field-projection.mjs';
import {castTimeline} from '../../../../src/simulation/skills/cast-effects.mjs';
import {chargeBarTiming} from '../../../../src/presentation/projection/charge-bar.mjs';
import {canRepeatCommand} from '../../../../src/simulation/skills/cast-admission.mjs';
import {advanceOnGround} from '../../../../src/simulation/skills/ground-motion.mjs';
import {contactRectFromPoints} from '../../../../src/simulation/contact/contact-plan.mjs';
import {selectAttack} from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs';
import * as travel from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/skill-presentation.mjs';
import * as boss from '../../../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs';

const [dir, open] = process.argv.slice(2);
const inputs = JSON.parse(readFileSync(0, 'utf8'));
const {keys} = JSON.parse(readFileSync(join(dir, 'avatar.json'), 'utf8'));
const {plan, feedbackPlans} = await buildCanonicalAdventureAvatarContent({
  gameRoot:dir, parts:keys, additionalActions:inputs.poses,
});
const avatar = buildPlayerAvatarSubtree({},plan,feedbackPlans);
const clips = Object.fromEntries(avatar.children.filter(c => c.tag === 'ms-action')
  .map(c => [c.attrs.name, c.data.clip]));
const body = {limit:AVATAR_PLAN_DATA_BYTE_LIMIT, normalBytes:measureAvatarPlanDataBytes(plan),
  hitBytes:measureAvatarPlanDataBytes(feedbackPlans.hit), actions:{}};
for (const name of inputs.poses) {
  const rows = inputs.actions.filter(row => row.action === name).map(row=>({action:row.pose,delay:Number(row.delay)}));
  const delays = clips[name].frames.map(f => f.durationMs);
  assert.deepEqual(delays,rows.map(r=>Math.abs(r.delay)));
  assert.deepEqual(feedbackPlans.hit.actions[name].frames.map(f=>f.delay),delays);
  const durationMs = delays.reduce((a,b)=>a+b,0);
  body.actions[name] = {durationMs,signedLeadMs:castTimeline(rows,durationMs).atMs};
}

function uppercut(extraReuseMs) {
  const id = '5101003', action = 'doubleupper', form = 'normal';
  const {signedLeadMs, durationMs} = body.actions[action];
  const effectEndMs = inputs.effects[id];
  // Provisional second impact, aligned to the fourth non-blank effect frame.
  const nodes = [signedLeadMs,780];
  const {lt,rb} = inputs.upperBox;
  const spec = {action,form,nodes,extraReuseMs};
  const trial = {forms:{normal:{actions:{[action]:clips[action]},
    bindings:{leftBumper:null,rightBumper:id,north:null,east:null}}},
    specs:{[id]:spec},effects:{[id]:{durationMs:effectEndMs}}};
  const skill = {id,action,form,extraReuseMs,effectEndMs,body:{durationMs},level:{mobCount:1},
    area:{lt,rb},nodes:nodes.map(atMs=>({atMs,operation:'release'}))};
  const wt = travel.createPresentationState(1);
  let bb = boss.initialSkills(trial.forms);
  const actor = {worldX:0,worldY:0,grounded:true,facing:'left',simulationTimeMs:0};
  const requests = [], starts = [], overlaps = [];
  for (let now=0; now<=2*(durationMs+extraReuseMs); now+=20) {
    const prev = bb.serial;
    const request = travel.admitSkill(wt,{button:'rightBumper',locomotion:'stand',plan:trial});
    bb = boss.admitSkill(bb,skill,actor,0,[]);
    assert.equal(request.accepted,bb.serial > prev);
    if (request.accepted) {
      travel.applyAdmission(wt,request,trial,{player:actor});
      starts.push(now);
      overlaps.push(wt.effects.length);
      assert.equal(wt.activeCast.body.durationMs,durationMs);
    }
    assert.equal(wt.effects.length,bb.effects.length);
    assert.equal(wt.effects.length,starts.filter(start=>now-start<effectEndMs).length);
    travel.advancePresentation(wt,{deltaMs:20,plan:trial,player:actor});
    bb = boss.stepSkills(bb,actor,1,20,requests);
    actor.simulationTimeMs += 20;
  }
  assert.deepEqual(starts,[0,durationMs+extraReuseMs,2*(durationMs+extraReuseMs)]);
  assert.deepEqual(requests.map(r=>r.atMs),starts.slice(0,2).flatMap(start=>nodes.map(offset=>start+offset)));
  return {extraReuseMs,stepMs:20,trialNodesMs:nodes,bodyMs:durationMs,effectEndMs,
    bothHostsStartMs:starts,simultaneousEffectsAtStart:overlaps};
}

// Exercise actual selection with static, one-frame bodies. Positive distance is forward.
function rectangles() {
  const rows=[];
  const template={attack:{eligible:true},actions:{stand:{frames:[{}]}},
    contact:{actions:{stand:[{mainRect:contactRectFromPoints([-1,-20],[1,0])}]}}};
  const expected={
    '5101002':[-30,-65,-95], '5101003':[30], '5101004':[30,65,95],
    '15101003':[30,65,95], '15101005':[30,65,95], '5121001':[30,65,95,125,170,195],
  };
  for (const [id,level] of Object.entries(inputs.levels)) for (const facing of ['left','right']) {
    const {lt,rb} = level.lt ? level : inputs.upperBox;
    const limit=level.mobCount ?? 1;
    const origin={worldX:0,worldY:0,facing,grounded:true,simulationTimeMs:0};
    const xs=[-150,-125,-95,-65,-30,30,65,95,125,170,195,225,390,405];
    const views=xs.map(x=>({instanceId:String(x),worldX:facing==='right'?x:-x,worldY:0,
      action:'stand',frameIndex:0,facing:'left'}));
    const map={mobs:views.map(({instanceId})=>({instanceId,templateId:1,placementId:1,life:'alive'}))};
    const context={templates:new Map([[1,template]]),placements:new Map([[1,{kind:'ground'}]]),
      content:{skills:{[id]:{range:contactRectFromPoints(lt,rb),maxTargets:limit}}}};
    const wt=selectAttack(context,map,id,facing,origin,views).targets.map(Number);
    const receivers=views.map(({instanceId:key,worldX:x})=>({key,worldX:x,worldY:0,active:true,alive:true,spawnedAt:0,
      body:{left:x-1,right:x+1,top:-20,bottom:0}}));
    const skill={id,form:'normal',body:{durationMs:1000},area:{lt,rb},level:{mobCount:limit},
      effectEndMs:1000,extraReuseMs:0,nodes:[{atMs:0}]};
    const bb=boss.admitSkill(boss.initialSkills({}),skill,origin,0,receivers).activeCast.locked.map(t=>Number(t.key));
    assert.deepEqual(wt,expected[id]);
    assert.deepEqual(bb,wt);
    rows.push({id,facing,bothHosts:wt});
  }
  return rows;
}

// Geometry only. These candidate deltas come from 062. No movement policy is installed.
function ground() {
  const rows=[];
  for (const [id,deltas] of [['5101002',[-120,-6,-2,-1]],['5101004',[109,9,6,4,2]]]) {
    for (const dir of [-1,1]) for (const terrain of ['flat','wall','edge','air']) {
      const segments=[{id:1,layer:1,platform:1,x1:-500,x2:500,y1:0,y2:0}];
      const wallX=dir*Math.sign(deltas[0])*60;
      if (terrain==='wall') segments.push({id:2,layer:1,x1:wallX,x2:wallX,y1:-100,y2:0});
      if (terrain==='edge') {
        segments[0].x1=-60;
        segments[0].x2=60;
        segments.push({id:2,layer:1,x1:-500,x2:500,y1:200,y2:200});
      }
      let state={worldX:0,worldY:0,layer:1,grounded:terrain!=='air'};
      for (const dx of deltas) {
        const next=advanceOnGround(state,segments,dir*dx,30);
        if (!next) break;
        state=next;
      }
      assert.equal(state.worldX,terrain==='flat' ? dir*(id==='5101002'?-129:130) : 0);
      rows.push({id,dir,terrain,finalX:state.worldX});
    }
  }
  return rows;
}

async function compareOpenMS() {
  const load = name=>import(pathToFileURL(join(open,'client/src',name)));
  const {SkillBallistics} = await load('skills/skill-ballistics.js');
  const {BALLISTIC_SKILLS} = await load('skills/skill-ballistic-rules.js');
  const {createMobSkillStatus,applySkillStatus,MOB_STATUS} = await load('combat/mob-skill-status.js');
  const controls = [], releases = [];
  for (const id of [5101002,5101003]) for (const boss of [false,true]) {
    const info={boss};
    const mob={template:{info},alive:true,skillStatus:createMobSkillStatus(info)};
    const applied=applySkillStatus(mob,{id,properties:{}},inputs.levels[id],{generator:{next:()=>99}});
    const stunMs=mob.skillStatus.remaining[MOB_STATUS.stun];
    controls.push({id,boss,applied,stunMs});
    assert.equal(stunMs,boss ? 0 : 1000);
  }
  for (const id of [5101004,15101003]) for (const [held,targets,facing,edge] of [
    [0,1,1,500],[500,1,-1,500],[1500,1,1,500],[1000,0,-1,500],[1000,1,1,115],
  ]) {
    const segment = {id:1, x1:-500, x2:edge, y1:0, dx:500+edge, dy:0, length:500+edge, tx:1, ty:0};
    const sim = {x:0,y:0,facing,bounds:{left:-500,right:500},geometry:{segments:[segment]},foothold:segment};
    const hooks={gameplay:()=>({beginSkillPose:pose=>assert.equal(pose,'screw'),externalSkillImpact:()=>targets})};
    const handler=new SkillBallistics({scene:{simulation:sim},hooks,level:()=>20});
    const skill={id}, info={};
    handler.prepared.set(id,{skill,info,rank:20,spec:BALLISTIC_SKILLS.get(id)});
    handler.release(skill,info,20,held);
    const moved=[];
    for (let t=30;t<=1800;t+=30) {
      const x=sim.x;
      handler.stepCorkscrew(30);
      if (sim.x!==x) moved.push([t,sim.x-x]);
    }
    assert.equal(sim.x,targets ? facing*(edge===115?109:130) : 0);
    assert.equal(handler.recastMs,targets?1450:0);
    releases.push({id,held,targets,facing,edge,chargeMs:handler.motion.chargeMs,
      recastSetMs:handler.recastMs,finalX:sim.x,moved});
  }
  return {controls,releases};
}

// Control sample: show why borrowing the existing Pierce path unchanged would be incorrect.
const heldInput = {
  currentDefaultRepeat:['5101004','15101003'].map(skillId=>canRepeatCommand({kind:'attack',skillId})),
  atMs:[0,500,1000,1005,2000].map(ms=>({
    ms, pierceIndex:Number(chargeBarTiming({activeCast:{chargeMs:ms}},ms)['frame-index']),
    magnetIndex:Number(chargeBarTiming({magnet:{elapsedMs:Math.min(1000,ms),ageMs:ms}},ms)['frame-index']),
  })),
};
assert.deepEqual(heldInput.currentDefaultRepeat,[true,true]);
assert.deepEqual(heldInput.atMs.map(r=>[r.pierceIndex,r.magnetIndex]),[[0,0],[16,33],[33,66],[33,67],[66,67]]);
const result={body,uppercut:[uppercut(inputs.upperExtraMs),uppercut(1000)],rectangles:rectangles(),ground:ground(),
  heldInput,
  openms:await compareOpenMS()};
process.stdout.write(JSON.stringify(result));
