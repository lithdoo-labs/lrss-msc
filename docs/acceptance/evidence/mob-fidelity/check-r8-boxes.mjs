// One point strictly in the extra box and another in the main body, both facings.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resetContactMotion,contactPairIntersection} from '../../../../src/simulation/contact/contact-geometry.mjs';
import {contactRectFromPoints} from '../../../../src/simulation/contact/contact-plan.mjs';
import {createMonster,box} from '../../../../projects/boss-battle/systems/boss-map/boss/roster.mjs';
import {receivers} from '../../../../projects/boss-battle/systems/boss-map/boss/combat.mjs';
import {lockTargets} from '../../../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs';

const {content}=JSON.parse(await readFile(process.argv[2]));
const record=content.find(e=>e.namespace==='struct.BossBattleField'&&e.key==='map200090010');
const plan=JSON.parse(Buffer.from(record.body,'base64')).boss;
const slot=plan.slots.find(s=>s.templateId==='8150000'),template=plan.templates[slot.templateId];
const player={facing:'left',mainRect:{left:0,right:1,top:0,bottom:1},contactRects:[]};
const motion=resetContactMotion({worldX:slot.x,worldY:slot.y});
let count=0;
for(const [action,frames] of Object.entries(template.geometry)) {
  if(action==='die1') continue;
  for(const [frameIndex,data] of frames.entries()) for(const facing of ['left','right']) {
    const m={...createMonster(slot,template,0,plan.event),action,frameIndex,facing};
    m.body=box(m,data);
    const target=receivers({time:0,mobs:[m]},plan).receivers;
    assert.equal(target.length,1);
    const shape={facing,mainRect:contactRectFromPoints(data.lt,data.rb),
      contactRects:(data.rect??[]).map(({lt,rb},index)=>({index,...contactRectFromPoints(lt,rb)}))};
    for(const [index,local] of [data,...data.rect??[]].entries()) {
      const kind=index?'extra':'main',b=box(m,local);
      const x=Math.trunc((b.left+b.right)/2),y=Math.trunc((b.top+b.bottom)/2);
      if(index) assert.ok(y+1<m.body.top || x+1<m.body.left || x>m.body.right);
      const p=resetContactMotion({worldX:x,worldY:y});
      const result=contactPairIntersection(player,p,shape,motion);
      assert.equal(result?.kind,kind);
      if(index) assert.equal(result.index,index-1);
      const rect={left:x,right:x+1,top:y,bottom:y+1};
      const locks=lockTargets({id:'1311001',rect,originX:0,originY:0,maxTargets:1},target);
      assert.deepEqual(locks.map(l=>l.key),kind==='extra'?[]:[m.key]);
      count++;
    }
  }
}
assert.equal(count,106);
console.log('8150000',count,'point samples, contact and target lock');
