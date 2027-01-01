/** Used by check-mine.py. This probe does not enter the BB encounter. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {traceMobJump} from '../../../../src/simulation/movement/mob-jump.mjs';
import {validateMobData,validateMobAttrs} from '../../../../src/presentation/components/ms-mob/src/validate.mjs';
import {deriveContactFrame} from '../../../../src/simulation/contact/contact-plan.mjs';
import {contactWorldRect,contactPairIntersection} from '../../../../src/simulation/contact/contact-geometry.mjs';

const {actions,body,params,bounds,segments} = JSON.parse(readFileSync(0,'utf8'));
assert.equal(segments.length,26);
assert.deepEqual(params,{walkSpeed:125,jumpSpeed:555,gravityAcc:2000,fallSpeed:670});
assert.deepEqual(body,{lt:[-23,-50],rb:[20,0],head:[0,-35]});
const data = validateMobData({presentation:{sceneEpoch:1,bodyKey:'mine:probe'},mirroring:'directional',actions,auxiliaryResources:[]});
const [jump] = actions.jump.frames;
assert.deepEqual([actions.jump.frames.length,jump.origin,jump.width,jump.height,jump.durationMs],[1,[23,52],47,58,null]);
const attrs = {action:'jump',facing:'left','frame-index':'0','elapsed-ms':'0'};
assert.throws(()=>validateMobAttrs({...attrs,'elapsed-ms':'20'},data), /frozen Mob/);
assert.throws(()=>validateMobData({...data,actions:{jump:actions.jump}}), /unsupported Mob action/);

const lower = segments.filter(s=>s.layer===5 && s.platform===0);
const run = (x,dir,surfaces=lower) =>
  traceMobJump({...params,x,y:-386,vx:params.walkSpeed*dir,segments:surfaces,bounds,stepMs:20});
for (const [x,dir,fh] of [[-410,0,20],[-410,-1,20],[-410,1,21],[-928,1,25],[262,-1,23],[60,1,23]]) {
  const arc = run(x,dir);
  assert.ok(arc,'expected safe departure at '+x);
  assert.equal(arc.supportId,fh);
  assert.equal(arc.path.length-1,28);
  assert.equal(arc.path.at(-1).y,-386);
  assert.equal(Math.min(...arc.path.map(p=>p.y)),-463);
  for (const foot of arc.path.slice(1,-1)) {
    assert.ok(foot.y < -386 && foot.x >= -928 && foot.x <= 262);
    assert.equal(validateMobAttrs({...attrs,facing:dir>0?'right':'left'},data).frameIndex,0);
  }
  console.log(x,dir,'landed',fh,arc.path.at(-1).x);
}
for (const [x,dir] of [[-928,-1],[-927,-1],[262,1],[261,1]]) assert.equal(run(x,dir),null);
const higher = run(60,1,segments);
assert.deepEqual([higher.supportId,higher.path.length-1,higher.path.at(-1).y],[14,20,-452]);
console.log('Including other layers landed at FH14',higher.path.at(-1));

const frame = deriveContactFrame({frame:'0',properties:body,bodyRectStatus:'source'},{mob:true});
const player = {mainRect:{left:-5,right:5,top:-20,bottom:0},facing:'left',contactRects:[]};
const still = p => ({previous:p,current:p,discontinuous:false});
const apex = run(-410,0).path[14], point={worldX:apex.x,worldY:apex.y};
for (const facing of ['left','right']) {
  const rect = contactWorldRect(frame.mainRect,facing,point);
  assert.deepEqual([rect.left-point.worldX,rect.right-point.worldX,rect.top-point.worldY,rect.bottom-point.worldY],
    facing==='left'?[-23,20,-50,0]:[-20,23,-50,0]);
  const contact = worldY => contactPairIntersection(player,still({...point,worldY}),{...frame,facing},still(point));
  assert.equal(contact(point.worldY).kind,'main');
  assert.equal(contact(-386),null);
}
console.log('Both mine templates, endpoint walls, single-frame hold and mirrored contacts checked');
