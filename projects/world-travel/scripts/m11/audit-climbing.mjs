/** Quick P08 probe. Exercise the released collision geometry with real
 * movement functions. The approach to each rope is synthetic, not a route. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {loadRelease} from '../../../../tools/pwa/offline-release.mjs';
import {productScope} from '../../../../tools/pwa/product-scope.mjs';
import {decodeEntry} from '../test-hub/field-codec.mjs';
import {victoriaMaps} from './scope.mjs';
import {createMovementState,stepMovement} from '../../../../src/simulation/movement/movement-sim.mjs';
import {stepClimbMovement,stepLandMovementWithRope} from '../../../../src/simulation/movement/movement-rope.mjs';
import {movementIntentFromHeld} from '../../../../src/simulation/movement/movement-intent.mjs';

const [dir,output]=process.argv.slice(2);
assert.ok(dir && output,'Expected M11.6 STAGING OUTPUT.json');
const {bundle,launch}=await loadRelease({read:path=>readFile(join(dir,path)),
  basePath:productScope('world-travel'),appId:'adventure-island',materialize:true});
const plans=new Map(bundle.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>[e.key,e]));
const up=movementIntentFromHeld(['up']),down=movementIntentFromHeld(['down']);
const fields=[],misses=[];
for(const id of victoriaMaps){
  const field=decodeEntry(plans.get('map'+id));
  const {footholdCollisionPlan:ground,ropeCollisionPlan:ropes,movementConfig:config}=field;
  assert.ok(ground?.segments && ropes?.segments && config,id);
  const result={id,terrain:ground.segments.length,ropes:ropes.segments.length,captured:0};
  for(const r of ropes.segments){
    // A one-tick downward crossing from the middle, upper or lower third.
    let held;
    for(const fraction of [.5,.33,.67]){
      const x=r.x,y=r.y1+(r.y2-r.y1)*fraction;
      const state={...createMovementState({worldX:x,worldY:y,segments:[]}),velocityY:40};
      const next=stepLandMovementWithRope(state,up,ground,ropes,config,{},stepMovement);
      if(next.ropeContact?.stableId===r.stableId){held=next;break}
    }
    if(!held){misses.push([id,r.id]);continue}
    assert.equal(held.worldX,r.x);
    const climb=(state,intent,edges={})=>stepClimbMovement(state,intent,ropes,ground,edges);
    const top=climb({...held,worldY:r.y1},up);
    assert.equal(top.mode,r.uf?'fall':'climb');
    assert.equal(top.worldY,r.uf?r.y1-5:r.y1);
    const bottom=climb({...held,worldY:r.y2},down);
    assert.equal(bottom.worldY,r.y2+1);
    assert.equal(bottom.ropeContact,null);
    const jump=climb(held,movementIntentFromHeld(['right']),{jumpPressed:true,movementConfig:config});
    assert.equal(jump.ropeContact,null);
    assert.ok(jump.velocityX>0 && jump.velocityY<0);
    result.captured++;
  }
  fields.push(result);
}
const dock=fields.find(r=>r.id==='120000000');
assert.deepEqual([fields.length,dock.terrain,dock.ropes],[victoriaMaps.length,980,74]);
const stats={maps:fields.length,large:fields.filter(f=>f.terrain>512).length,
  terrain:fields.reduce((n,f)=>n+f.terrain,0),ropes:fields.reduce((n,f)=>n+f.ropes,0),
  captured:fields.reduce((n,f)=>n+f.captured,0),dock};
await writeFile(output,JSON.stringify({bundleId:launch.bundleId,stats,misses,fields},null,2));
console.log(stats,misses.slice(0,8));
assert.deepEqual(misses,[]);
