import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evadesGroundAttack,groundAttackIds,targetFooting,withGroundAttacks} from '../combat/mob/ground-attack.mjs';

const wolf = {templateId:'5130104',artworkId:'5130104',ordinaryAttacks:[
  {action:'attack1',sourceType:0,attackAfterMs:900,geometry:{kind:'rectangle',lt:[-161,-58],rb:[50,0]}},
]};
const child = {templateId:'6300002',artworkId:'6300000',ordinaryAttacks:[
  {action:'attack1',sourceType:0,attackAfterMs:690,geometry:{kind:'rectangle',lt:[-190,-97],rb:[50,0]}},
]};
const original = {templates:[child,wolf,{templateId:'3000002'}]};
const point = {worldX:11,worldY:5};
const air = {...point,mode:'jump',grounded:false,contact:null,medium:'land'};

test('the ground attack list includes admitted linked children and requires source geometry', () => {
  const field = {mobGroundAttacks:groundAttackIds(original.templates)};
  const plan = withGroundAttacks(original,field);
  assert.deepEqual(plan.mobGroundAttacks,['5130104','6300002']);
  field.mobGroundAttacks.pop();
  assert.equal(plan.mobGroundAttacks.length,2);
  assert.throws(() => withGroundAttacks(original,field),/ground attack selection/);
  assert.throws(() => withGroundAttacks(original,{mobGroundAttacks:['5130104','5130104']}),/ground attack selection/);
  const edited = structuredClone(original);
  edited.templates[0].ordinaryAttacks[0].geometry.lt[1]++;
  assert.throws(() => withGroundAttacks(edited,plan),/differs from source/);
  assert.equal(withGroundAttacks(original,{}),original);
});

test('ground-only type-0 attacks sample the foothold separately from climbing and swimming', () => {
  const plan = withGroundAttacks(original,{mobGroundAttacks:groundAttackIds(original.templates)});
  const a = wolf.ordinaryAttacks[0];
  const check = (motion,attack=a,id=wolf.templateId) => evadesGroundAttack(plan,id,attack,motion,point);
  const stand = {...air,mode:'stand',grounded:true,contact:{footholdId:41}};
  assert.equal(targetFooting(stand,point),true);
  assert.equal(check(stand),false);
  const ropeContact={ropeId:1,x:point.worldX,y1:point.worldY-10,y2:point.worldY+10};
  assert.equal(check({...air,mode:'climb',ropeContact}),true);
  assert.equal(check({...air,mode:'climb',ropeContact:{...ropeContact,l:1}}),true);
  assert.equal(check({...air,mode:'swim',medium:'water'}),true);
  assert.equal(targetFooting({...stand,medium:'water'},point),true);
  assert.equal(targetFooting({...air,mode:'climb',ropeContact:{...ropeContact,x:point.worldX+1}},point),null);
  assert.equal(targetFooting({...stand,mode:'climb',ropeContact},point),null);
  for (const mode of ['jump','fall']) {
    const motion={...air,mode};
    assert.equal(targetFooting(motion,point),false);
    assert.equal(check(motion),true);
  }
  for (const motion of [null,{}, {...air,medium:'water'},{...air,ropeContact:{}},{...air,mode:'ladder'},
    {...air,contact:stand.contact},{...air,worldY:6},{...air,grounded:true}]) {
    assert.equal(targetFooting(motion,point),null);
    assert.equal(check(motion),false);
  }
  assert.equal(check(air,a,'3000002'),false);
  assert.equal(check(air,{...a,action:'attack2'}),false);
  for (const sourceType of [1,2,3]) assert.equal(check(air,{...a,sourceType}),false);
  assert.equal(evadesGroundAttack(original,wolf.templateId,a,air,point),false);
});
