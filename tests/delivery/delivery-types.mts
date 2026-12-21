// Consumer resolves the package export, rather than bypassing it with a source path.
import {defineMap,defineAction,defineBody,defineMobTemplate,Population,PlayerSkillRegistry,MobSkillRegistry,createHost,businessResult} from 'lrss-msc';
import {Handler,TickDriver,MapLifecycle,createHost as createSimulationHost} from 'lrss-msc/simulation';
const action=defineAction({version:1,id:'stand',revision:'one',playback:'loop',frames:[{durationMs:20}]});
const body=defineBody({version:1,id:'body',revision:'one',actions:[action.id]});
const template=defineMobTemplate({version:1,id:'mob',revision:'one',body:body.id,skills:[]});
const map=defineMap({version:1,id:'map',revision:'one',slots:[{id:'slot',template:template.id,placement:{x:0,y:0}}]});
new Population(map,'instance').prepareSpawn('slot',()=>({})).commit();
new PlayerSkillRegistry({capabilities:['attack']}).register({version:1,id:'strike',revision:'one',action:action.id,nodes:[{atMs:20,operation:'attack'}],requires:['attack']});
new MobSkillRegistry({capabilities:['control']}).register({version:1,id:'control',revision:'one',family:'control',events:[{atMs:20,operation:'apply'}],requires:['control']});
const host=createHost({definition:map,adapter:{version:1,create:()=>({query:()=>({}),close:()=>{}})}});
host.query();host.close();businessResult({status:'noop'});
const trustedHandler = new Handler({avatarId:'type-check',configuration:{attributes:{jump:110}}});
const configHost = createSimulationHost({definition:map,adapter:{version:1,create:()=>trustedHandler}});
const configChange = await configHost.prepareAvatarConfiguration({
  equipment:{id:'set',revision:'r1'}, skills:null, attributes:{speed:120},
}, {signal:new AbortController().signal});
const config:import('lrss-msc').AvatarConfiguration = configChange.publish();
const speed:number = trustedHandler.avatar.configuration.attributes.speed;
const physics = trustedHandler.movementConfiguration({walkSpeed:125,jumpSpeed:555,gravityAcc:2000} as const);
const effectiveJump:number = physics.jumpSpeed;
const gravity:2000 = physics.gravityAcc;
// @ts-expect-error derived movement parameters are read-only
physics.walkSpeed = 100;
const jump:number|undefined = configHost.avatar.configuration?.attributes.jump;
trustedHandler.prepareAvatarConfiguration({skills:{id:'skills',revision:'r2'}}).cancel();
// @ts-expect-error configuration snapshots are immutable
config.attributes.jump = 100;
// @ts-expect-error references require a revision
trustedHandler.prepareAvatarConfiguration({equipment:{id:'set'}});
// @ts-expect-error attributes are numeric percentages
trustedHandler.prepareAvatarConfiguration({attributes:{speed:'120%'}});
void TickDriver; void MapLifecycle; void speed; void jump; configHost.close();
const equipped = new Handler({avatarId:'outfit',loadEquipment:async (reference, {assertCurrent})=>{
  assertCurrent();
  return Object.freeze({...reference,stand:'stand2'});
}});
const equip = await equipped.prepareAvatarConfiguration({equipment:{id:'set',revision:'r2'}});
const preparedStand:string|undefined = equipped.equipmentFor(equip)?.stand;
equip.commit();
const activeStand:string|undefined = equipped.equipment?.stand;
// @ts-expect-error private equipment projection is never exposed on the public Avatar
void equipped.avatar.equipment;
void preparedStand; void activeStand; equipped.close();
const playerSkills = new PlayerSkillRegistry();
const strike = playerSkills.register({version:1,id:'strike',revision:'a',action:'slash',nodes:[{atMs:20,operation:'attack'}]});
const bound = playerSkills.bindSet({version:1,id:'starter',revision:'v1',
  attacks:[{...strike,form:'normal'}],forms:{normal:{bindings:{east:'strike'}}}},
  {buttons:['east'],actionsByForm:{normal:['slash']}});
const skillHandler = new Handler({avatarId:'skills',loadSkills:async () => bound,
  resetSkillState:body=>({...body,activeCast:null,repeatButton:null})});
const change = await skillHandler.prepareAvatarConfiguration({skills:{id:bound.id,revision:bound.revision}});
const command = skillHandler.skillsFor(change)?.command('normal','east');
if(command?.kind==='attack'){
  const action:string = command.definition.action;
  // @ts-expect-error a bound definition is immutable
  command.definition.action = action;
}
change.commit();
// @ts-expect-error the query view exposes only the reference
void skillHandler.avatar.skills;
skillHandler.close();
const hero = new Handler({
  avatarId:'loadout',
  loadEquipment:ref=>Object.freeze({...ref,stand:'stand2'}),
  loadSkills:()=>bound,
  prepareLoadout:async ({equipment,skills,assertCurrent})=>{
    assertCurrent();
    const action = equipment?.stand ?? 'idle';
    return {body:{action},presentation:Object.freeze({action}),combat:Object.freeze({id:skills?.id ?? ''})};
  },
});
const swap = await hero.prepareAvatarConfiguration({equipment:{id:'hero',revision:'one'},skills:{id:'starter',revision:'v1'}});
const pose:string|undefined = hero.loadoutFor(swap)?.presentation.action;
swap.commit();
const skillSetId:string|undefined = hero.loadout?.combat.id;
// @ts-expect-error prepared presentation is private to the adapter
void hero.avatar.loadout;
// @ts-expect-error published combat plans are read-only
if(hero.loadout) hero.loadout.combat.id = 'other';
void pose; void skillSetId; hero.close();
// @ts-expect-error unsupported contract version
defineMap({version:2,id:'map',revision:'one',slots:[]});
// @ts-expect-error misspelled result state
businessResult({status:'success'});
