import test from 'node:test';
import assert from 'node:assert/strict';
import {glyphPlan,numberOutcome} from '../../../test/m83-number-fixture.mjs';
import {freezeDeep} from '../combat/mob/mob-contract.mjs';
import {layoutDamageNumber,createDamageNumberProjection} from '../presentation/combat/damage-number-projection.mjs';
import {bodyNumberAnchor,buildBodyVisualPlan} from '../presentation/combat/body-visual-plan.mjs';
import {validateDamageNumberAttrs,validateDamageNumberData,damageNumberMotion} from '../../../../../src/presentation/components/ms-skill-visual/src/damage-number-contract.mjs';
import {validateFieldTree} from '../../../../../src/presentation/components/ms-field/src/validate.mjs';
import {planWorldRanks,applyWorldRankPlan} from '../presentation/field/world-rank-plan.mjs';
import {staticWorldOrderKey,playerWorldOrderKey,attachedEffectOrderKey,validateWorldOrderKey} from '../../../../../src/content/map/world-order.mjs';
import {buildCanonicalAdventureAvatarContent} from '../../../scripts/pwa/read-adventure-fsdb.mjs';
import {projectAvatarFromPlan} from '../../../../../src/presentation/components/ms-avatar/src/plan-projection.mjs';
import {avatarVisualItems,avatarVisualRects} from '../../../../../src/presentation/components/ms-avatar/src/visual-geometry.mjs';
import {SkillResourceCache} from '../../../../../src/presentation/components/ms-skill-visual/src/skill-resource-cache.mjs';

test('all 1186 positive layouts and MISS use actual PNG identities and bounded exact layout',()=>{
  let count=0,maxWidth=0,maxHeight=0;
  for(let amount=1;amount<=200;amount++) for(let mask=0;mask<2**String(amount).length;mask++) {
    const jitter=Array.from(String(amount),(_,i)=>(mask>>i)&1),d=layoutDamageNumber(numberOutcome(amount,1,jitter),glyphPlan);
    let x=0,overlap=0;
    d.glyphs.forEach((g,i)=>{
      const src=glyphPlan.find(g=>g.variant===(i===0?1:0)&&g.symbol===String(amount)[i]);
      assert.equal(g.resource,src.resource); assert.equal(g.top,57-(i%2===0?4:1)-jitter[i]-src.height-47);
      assert.equal(g.left-d.glyphs[0].left,x-overlap); x=x-overlap+src.width;overlap=Math.trunc((src.width-src.originX)*3/5);
    });
    assert.equal(d.glyphs[0].left,-Math.trunc(x/2)); maxWidth=Math.max(maxWidth,d.bounds.width);maxHeight=Math.max(maxHeight,d.bounds.height);count++;
  }
  assert.deepEqual([count,maxWidth,maxHeight],[1186,77,43]);
  assert.deepEqual(layoutDamageNumber(numberOutcome(0),glyphPlan).bounds,{left:-49,top:-38,width:98,height:38});
  for(const amount of [-1,201,1.5,NaN]) assert.throws(()=>layoutDamageNumber(numberOutcome(amount),glyphPlan));
  assert.throws(()=>layoutDamageNumber({...numberOutcome(10),jitter:[2,0]},glyphPlan));
});
test('frozen outcome and glyph plan share a validated layout on first projection and retry',()=>{
  const outcome=freezeDeep(structuredClone(numberOutcome(150)));
  const plan=freezeDeep(structuredClone(glyphPlan));
  const checked=layoutDamageNumber(outcome,plan), projection=createDamageNumberProjection(plan);
  const records=[{outcome,ageMs:0}];
  assert.equal(projection.prepare(records).output.nodes[0].data,checked);
  assert.equal(projection.project(records).nodes[0].data,checked);
  assert.notEqual(layoutDamageNumber(freezeDeep(structuredClone(outcome)),plan),checked);
  const other=freezeDeep(structuredClone(plan));
  assert.notEqual(layoutDamageNumber(outcome,other),checked);
  assert.equal(layoutDamageNumber(outcome,plan),checked);

  const mutable=numberOutcome(150), editable=structuredClone(plan);
  layoutDamageNumber(mutable,plan);
  mutable.jitter[0]=2;
  assert.throws(()=>layoutDamageNumber(mutable,plan),/jitter/);
  layoutDamageNumber(outcome,editable);
  editable.length=0;
  assert.throws(()=>layoutDamageNumber(outcome,editable),/missing damage glyph/);
});
test('lifetime 0/400/420/980/1000; retained layout, frozen birth, retirement and capacity',()=>{
  assert.deepEqual([0,400,420,980,1000].map(age=>damageNumberMotion(age)),[
    {offsetY:-0,alpha:1,expired:false},{offsetY:-12,alpha:1,expired:false},{offsetY:-12.6,alpha:580/600,expired:false},
    {offsetY:-29.4,alpha:20/600,expired:false},{offsetY:-30,alpha:0,expired:true}]);
  const p=createDamageNumberProjection(glyphPlan),outcome=numberOutcome(200),first=p.project([{outcome,ageMs:20}]).nodes[0];
  const next=p.project([{outcome,ageMs:980}]).nodes[0];assert.equal(first.data,next.data);assert.equal(next.attrs['world-y'],'180');
  assert.throws(()=>p.project([{outcome:{...outcome},ageMs:980}]),/reused/);
  assert.deepEqual(p.project([{outcome,ageMs:1000}]).nodes,[]);
  assert.throws(()=>p.project(Array(9).fill({outcome,ageMs:20})),/capacity/);
});
test('closed ABI rejects unknown fields, resources, sizes, children, duplicate ranks/keys and expired trees',()=>{
  const node=createDamageNumberProjection(glyphPlan).project([{outcome:numberOutcome(10),ageMs:20}]).nodes[0];
  const root={key:'scene',tag:'ms-scene-view',attrs:{'camera-x':'0','camera-y':'0',visible:'true'},data:{mapId:'1',pixelSnap:'round'},children:[node]};
  assert.equal(validateFieldTree(root).ok,true);
  for(const mutate of [d=>d.extra=0,d=>d.glyphs=Array(7).fill(d.glyphs[0]),d=>d.bounds.width=129,d=>d.glyphs[0].left--,
    d=>d.glyphs[0].resource.namespace='resource.Skill',d=>d.glyphs[0].resource.key='basic/other',d=>d.glyphs[0].resource.key=new String(d.glyphs[0].resource.key),d=>d.glyphs[0].resource.contentVersion='sha256:invalid']) {
    const d=structuredClone(node.data);mutate(d);assert.throws(()=>validateDamageNumberData(d));
  }
  for(const attrs of [{...node.attrs,facing:'left'},{...node.attrs,'elapsed-ms':'1.5'},{...node.attrs,'world-x':'NaN'}]) assert.throws(()=>validateDamageNumberAttrs(attrs));
  for(const children of [[{...node,children:[node]}],[node,node],[node,{...node,key:'other'}],[{...node,attrs:{...node.attrs,'elapsed-ms':'1000'}}]]) assert.equal(validateFieldTree({...root,children}).ok,false);
});
test('foreground partition follows arbitrary fore objects and owner effects, stable insertion and removal',()=>{
  const p=createDamageNumberProjection(glyphPlan),nums=p.project([10,2,1].map(seq=>({outcome:numberOutcome(100,seq),ageMs:20})));
  const far=staticWorldOrderKey({sortKey:Number.MAX_SAFE_INTEGER,sourceOrder:1,tieKey:1,stableId:'fore'});
  const player=playerWorldOrderKey({layer:0,zM:0});
  assert.throws(()=>validateWorldOrderKey({...player,partition:null}),/lane/);
  assert.equal(validateWorldOrderKey(player),player);
  const staticUnits=[{key:'fore',firstOrderKey:far,lastOrderKey:far}],dynamics=[{key:'player',orderKey:player},{key:'tail',orderKey:attachedEffectOrderKey(player,{relation:'after',castSerial:1})},...nums.dynamics];
  const rank=planWorldRanks({staticUnits,dynamics});assert.deepEqual(rank.orderedKeys,['player','tail','fore','damage:0:0:1','damage:0:0:2','damage:0:0:10']);
  const old=['fore','player','tail'].map(key=>({key,attrs:{}}));
  const added=applyWorldRankPlan([...old,...nums.nodes],rank,old);assert.deepEqual(added.map(n=>n.key),[...old.map(n=>n.key),...nums.nodes.map(n=>n.key)]);
  const removed=planWorldRanks({staticUnits,dynamics:dynamics.slice(0,2),previous:rank});assert.equal(removed.capacity,rank.capacity);
  assert.deepEqual(applyWorldRankPlan(old,removed,added).map(n=>n.key),old.map(n=>n.key));
  assert.throws(()=>applyWorldRankPlan(old,rank),/mismatch/);
});
test('canonical complete Avatar bounds include face/hair/equipment and prone, invalid visual selection fails closed',async()=>{
  const built=await buildCanonicalAdventureAvatarContent(),node=projectAvatarFromPlan(built.plan,{expressionPlans:built.feedbackPlans});
  const plan=buildBodyVisualPlan(node),standing=bodyNumberAnchor(plan,{action:'stand1',frameIndex:0,worldX:10,worldY:200});
  const prone=bodyNumberAnchor(plan,{action:'prone',frameIndex:0,worldX:10,worldY:200});
  assert.ok(standing.worldY<prone.worldY);assert.equal(standing.worldX,10);
  assert.throws(()=>bodyNumberAnchor(plan,{action:'missing',frameIndex:0,worldX:10,worldY:200}),/missing/);
  assert.throws(()=>bodyNumberAnchor(null,{action:'stand1',frameIndex:0,worldX:10,worldY:200}),/missing/);
});
test('shared visual geometry applies anchors, frame move/rotation, face, equipment and flip before bounds',()=>{
  const layer=(id,w,h,origin,anchors)=>({id,z:id,width:w,height:h,origin,anchors});
  const frame={move:[3,4],rotate:90,flip:true,layers:[layer('body',10,20,[5,20],{neck:[0,-15]}),layer('hat',30,8,[15,8],{neck:[0,0]})]};
  const face=layer('face',8,9,[4,9],{neck:[0,0]}),z=['face','hat','body'];
  const placed=avatarVisualItems(frame,z,[face]);assert.equal(placed.skipped.length,0);assert.equal(placed.positioned.length,3);
  const left=avatarVisualRects(frame,placed.layout,placed.positioned,'left'),right=avatarVisualRects(frame,placed.layout,placed.positioned,'right');
  assert.equal(Math.floor(Math.min(...left.map(r=>r.top))),-11); // hat extends 15 left of the body rotation pivot y=4
  assert.deepEqual(left.map(r=>[r.top,r.bottom]),right.map(r=>[r.top,r.bottom]));
  const ordinary={...frame,rotate:undefined};const q=avatarVisualItems(ordinary,z,[face]);
  assert.equal(Math.min(...avatarVisualRects(ordinary,q.layout,q.positioned,'left').map(r=>r.top)),-20); // face extends above hat
});
test('number leases cannot self-authorize; manifest checks exact version and dimensions and retires authorization',()=>{
  const cache=new SkillResourceCache({resource:async()=>{throw Error('must not read');}}),number=cache.createLease();
  number.retain(glyphPlan);assert.throws(()=>number.assertDamageManifest(glyphPlan),/21/);
  const manifest=cache.createLease({manifest:true});manifest.retain(glyphPlan);number.assertDamageManifest(glyphPlan);
  assert.throws(()=>number.assertDamageManifest([{...glyphPlan[0],width:glyphPlan[0].width+1}]),/outside/);
  assert.throws(()=>number.assertDamageManifest([{...glyphPlan[0],resource:{...glyphPlan[0].resource,contentVersion:`sha256:${'f'.repeat(64)}`}}]),/outside/);
  manifest.close();assert.throws(()=>number.assertDamageManifest(glyphPlan),/21/);number.close();assert.equal(cache.leases.size,0);
});

test('rapid hits clear the rising glyphs without shifting another target or modifying hit anchors',()=>{
  const records=[174,0,2,99,85].map((amount,i)=>({
    outcome:{...numberOutcome(amount,i+1),targetInstanceId:i===2?'other':'first'},ageMs:800-i*200,
  }));
  const project=createDamageNumberProjection(glyphPlan,{stackTargets:true});
  const {nodes}=project.project(records);
  assert.deepEqual(nodes.map(n=>n.key),records.map(r=>'damage:0:'+r.outcome.eventId));
  const boxes=nodes.map((n,i)=>{
    const top=Number(n.attrs['world-y'])+n.data.bounds.top+damageNumberMotion(records[i].ageMs).offsetY;
    return {top,bottom:top+n.data.bounds.height};
  });
  assert.equal(nodes[2].attrs['world-y'],'180');
  assert.equal(nodes[4].attrs['world-y'],'180');
  for (const [a,b] of [[0,1],[1,3],[3,4]]) assert.ok(boxes[b].top-boxes[a].bottom>=2.99);
  assert.ok(records.every(r=>r.outcome.numberAnchor.worldY===180));
  assert.deepEqual(project.project(records).nodes,nodes);
});
