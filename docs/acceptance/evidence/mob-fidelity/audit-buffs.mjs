// #37. Compare two simultaneous casts against their visible Altar tracks.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createMonster} from '../../../../projects/boss-battle/systems/boss-map/boss/roster.mjs';
import {effectTails} from '../../../../projects/boss-battle/systems/boss-map/boss/effect-tails.mjs';
import {availableSpells,queueSpell,finishSpells,projectSpells} from '../../../../projects/boss-battle/systems/boss-map/boss/spells.mjs';

const {content} = JSON.parse(await readFile(process.argv[2],'utf8'));
const record = content.find(r=>r.namespace==='struct.BossBattleField' && r.key==='map280030000');
const field = JSON.parse(Buffer.from(record.body,'base64'));
const plan = field.boss, template = plan.templates['6130104'];
const nodes = new Map(field.root.children.flatMap(n=>[n,...n.children??[]]).map(n=>[n.key,n]));
const mobs = plan.slots.map(slot=>createMonster(slot,plan.templates[slot.templateId],0,plan.event));
const state = {time:5000,seed:123456,phase:'core',mobs,visuals:[],ailments:[]};
for (const m of mobs) m.hidden=true;
const casters = mobs.filter(m=>m.templateId==='6130104').slice(0,2);
assert.equal(casters.length,2);
casters.forEach((m,i)=>Object.assign(m,{hidden:false,hp:1,mp:template.info.maxMP,
  action:template.idle,worldX:100*i,worldY:0}));
for (const m of casters) {
  const spell = availableSpells(state,plan,m,{}).find(s=>s.key==='110/1');
  assert.ok(spell);
  queueSpell(state,plan,m,spell);
}
finishSpells(state,field,{worldX:0,worldY:0});
const tags = new Map(Object.entries(plan.tracks).map(([tag,key])=>[key,tag]));
const visible = [];
projectSpells(state,plan,nodes,({key,attrs:{set}})=>{
  if (set.visible==='true') visible.push([tags.get(key),Number(set['world-x'])]);
},{});
for (const node of effectTails(state,plan,nodes)) {
  const tag=[...tags].find(([key])=>node.key.startsWith('tail:'+key+':'))?.[1];
  visible.push([tag,Number(node.attrs['world-x'])]);
}
for (const kind of ['effect','mob0']) {
  assert.deepEqual(visible.filter(([tag])=>tag==='110/1:'+kind).map(([,x])=>x).sort((a,b)=>a-b),[0,100]);
}
assert.equal(visible.filter(([tag])=>tag.startsWith('110/1:mob:')).length,2);
console.log(JSON.stringify({queued:state.visuals.map(v=>[v.tag,v.x]),visible}));

// A third caster starts two frames later. Keep the two older clocks until
// their own end, even when a single variant is used by all three sources.
const third=mobs.find(m=>m.templateId==='6130104' && m.hidden);
Object.assign(third,{hidden:false,hp:1,mp:template.info.maxMP,action:template.idle,worldX:200,worldY:0});
state.time+=200;
const spell=availableSpells(state,plan,third,{}).find(s=>s.key==='110/1');
assert.ok(spell);
queueSpell(state,plan,third,spell);
for (const [time,ages] of [[5200,[200,200,0]],[5780,[780,780,580]],[5800,[600]],[6000,[]]]) {
  state.time=time;
  finishSpells(state,field,{worldX:0,worldY:0});
  const copies=effectTails(state,plan,nodes);
  assert.equal(new Set(copies.map(n=>n.key)).size,copies.length);
  assert.equal(copies.length,Math.max(0,ages.length-1)*2);
  for (const kind of ['effect','mob0']) {
    const key=plan.tracks['110/1:'+kind];
    const seen=copies.filter(n=>n.key.startsWith('tail:'+key+':')).map(n=>Number(n.attrs['elapsed-ms']));
    projectSpells(state,plan,nodes,row=>{
      if(row.key===key && row.attrs.set.visible==='true')seen.push(Number(row.attrs.set['elapsed-ms']));
    },{});
    assert.deepEqual(seen,ages);
  }
}
