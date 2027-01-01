// Reproduce the timing dependence in 42. Change only the order of matched
// slots and actors. Each run starts from a freshly decoded local Altar plan.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createMonster} from '../../../../projects/boss-battle/systems/boss-map/boss/combat.mjs';
import {stepBoss} from '../../../../projects/boss-battle/systems/boss-map/boss/boss-runtime.mjs';

const {content} = JSON.parse(await readFile(process.argv[2],'utf8'));
const record = content.find(r=>r.namespace==='struct.BossBattleField' && r.key==='map280030000');
function observe(reverse) {
  const field = JSON.parse(Buffer.from(record.body,'base64'));
  const {slots,templates,event} = field.boss;
  const nodes = new Map(field.root.children.flatMap(n=>[n,...n.children??[]]).map(n=>[n.key,n]));
  const mobs = slots.map(slot=>createMonster(slot,templates[slot.templateId],0,event));
  for (const m of mobs) m.hidden=true;
  const state = {time:5000,seed:123456,phase:'core',stage:2,mobs,visuals:[],ailments:[],numbers:[]};
  const king = mobs.find(m=>m.templateId==='6400004');
  const die = nodes.get(slots[mobs.indexOf(king)].bodyKey).data.actions.die1;
  const point = {worldX:400,worldY:-220};
  const target = {frame:{facing:'right',mainRect:{left:-5,right:5,top:-20,bottom:0},contactRects:[]},
    motion:{previous:point,current:point,discontinuous:false}};
  Object.assign(king,{action:'die1',hp:0,hidden:false,retired:false,
    elapsedMs:die.frames.reduce((t,f)=>t+f.durationMs,0)-20,worldX:0,worldY:-300});
  if (reverse) {
    slots.reverse();
    mobs.reverse();
  }
  const after=stepBoss(state,field,nodes,point,target);
  const children=after.mobs.filter(m=>m.templateId==='6300004' && !m.hidden)
    .map(({action,spawnedAt,elapsedMs,worldX,worldY,frameIndex})=>
      ({action,spawnedAt,elapsedMs,worldX,worldY,frameIndex}));
  assert.equal(children.length,2);
  return {now:after.time,seed:after.seed,children};
}
const original=observe(false), reversed=observe(true);
assert.deepEqual(original,reversed);
assert.equal(original.seed,123456);
for (const child of original.children) {
  assert.equal(child.spawnedAt,original.now);
  assert.deepEqual([child.frameIndex,child.elapsedMs,child.worldX,child.worldY],[0,0,0,-300]);
}
console.log(JSON.stringify({original,reversed,orderIndependent:JSON.stringify(original)===JSON.stringify(reversed)}));
