import {Actor} from '../actor/actor.mjs';
import {AvatarConfiguration} from '../avatar/avatar-configuration.mjs';
import {AvatarBindings} from '../avatar/avatar-bindings.mjs';
import {requireContract} from '../contracts/definitions.mjs';
import {createMovementStateForMap,stepMovementForMap} from '../movement/movement-step.mjs';
import {createPlayerMovementConfig} from '../movement/player-movement-config.mjs';
import {resolveSimulationTiming} from '../timing/simulation-timing.mjs';
import {PreparationLifetime} from '../actor/preparation-lifetime.mjs';
import {AvatarResidency} from '../actor/avatar-residency.mjs';
import {createActorQueries} from '../actor/actor-queries.mjs';
import {createActorWrites} from '../actor/actor-writes.mjs';

const states=new WeakMap(),token=Symbol('LRSS Avatar');
function prepareMovement(value){
  if(!value||!['worldX','worldY','velocityX','velocityY'].every(k=>Number.isFinite(value[k])))throw new TypeError('Invalid Avatar movement');
  return Object.freeze(value);
}

/** Avatar owns logical configuration references, movement and identity across maps. */
export class Avatar {
  constructor(key,id){
    if(key!==token)throw new TypeError('Avatar is owned by a Handler');
    this.id=id;states.set(this,{movement:null});Object.freeze(this);
  }
  get movement(){return states.get(this).movement;}
  get body(){return states.get(this).actor.query();}
  get configuration(){return states.get(this).configuration.current;}
  get residency(){return states.get(this).residency.current;}
}

/**
 * Host-independent ownership boundary. Domain drivers are supplied by the product
 * adapter so the existing content admission, business candidates and publication
 * order remain intact. A prepared driver is installed only at the original host
 * commit boundary; this coordinator does not manufacture gameplay outcomes.
 */
export class Handler {
  #closed=false;#maps=null;#combat=null;
  #playerMovementConfig=createPlayerMovementConfig();
  #bindings;#timing;
  constructor({avatarId,timing,configuration,loadEquipment,loadSkills,resetSkillState,prepareLoadout,loadoutRevision}={}){
    if(typeof avatarId!=='string'||!avatarId)throw new TypeError('Avatar identity is required');
    this.#timing=resolveSimulationTiming(timing);
    this.avatar=new Avatar(token,avatarId);
    this.actor=new Actor();states.get(this.avatar).actor=this.actor;
    const state=states.get(this.avatar);
    state.residency=new AvatarResidency(avatarId,()=>this.avatar.movement);
    state.configuration=new AvatarConfiguration(configuration,state.residency);
    if(loadEquipment!==undefined||loadSkills!==undefined||prepareLoadout!==undefined||loadoutRevision!==undefined){
      this.#bindings=new AvatarBindings(state.configuration.current,
        {loadEquipment,loadSkills,resetSkillState,prepareLoadout,loadoutRevision});
    }
    this.transfers=new PreparationLifetime();Object.freeze(this);
  }
  #open(){if(this.#closed)throw new TypeError('Handler closed');}
  get closed(){return this.#closed;}
  get timing(){return this.#timing;}
  get movement(){return this.avatar.movement;}
  set movement(value){
    this.#open();
    // Retain the exact immutable state returned by the original movement/commit
    // functions. FieldState is only a projection, never another movement owner.
    states.get(this.avatar).movement=prepareMovement(value);
  }
  createMovement(input){this.#open();return createMovementStateForMap(input);}
  movementConfiguration(base){
    this.#open();
    return this.#playerMovementConfig(base,this.avatar.configuration.attributes);
  }
  stepMovement(state,intent,footholds,ropes,base,environment,edges){
    return stepMovementForMap(state,intent,footholds,ropes,this.movementConfiguration(base),environment,edges,this.#timing);
  }
  get equipment(){this.#open();return this.#bindings?.current.equipment??null;}
  get skills(){this.#open();return this.#bindings?.current.skills??null;}
  get loadout(){this.#open();return this.#bindings?.current.loadout??null;}
  loadoutFor(candidate){
    this.#open();
    requireContract(this.#bindings,'UNKNOWN_LOADOUT_CANDIDATE');
    return this.#bindings.forCandidate(candidate,'loadout');
  }
  equipmentFor(candidate){
    this.#open();
    requireContract(this.#bindings,'UNKNOWN_EQUIPMENT_CANDIDATE');
    return this.#bindings.forCandidate(candidate,'equipment');
  }
  skillsFor(candidate){
    this.#open();
    requireContract(this.#bindings,'UNKNOWN_SKILL_CANDIDATE');
    return this.#bindings.forCandidate(candidate,'skills');
  }
  prepareAvatarConfiguration(patch,options){
    this.#open();
    const configuration=states.get(this.avatar).configuration;
    const change=configuration.prepare(patch,options);
    return this.#bindings?.prepare(change,configuration.current,this,options?.signal)??change;
  }
  #avatarBinding(map,kind,unbound=false){
    this.#open();const residency=states.get(this.avatar).residency,access=residency.current,revision=residency.revision;
    const assertOwner=()=>{
      const valid=access ? access.active&&access.map===map : unbound&&map===null&&this.currentMap===null&&residency.revision===revision;
      if(this.#closed||!valid)throw new TypeError(`Inactive Avatar ${kind} binding`);
    };
    assertOwner();return assertOwner;
  }
  prepareAvatarQueries(map,providers){
    return createActorQueries(map,providers,this.#avatarBinding(map,'query'));
  }
  prepareAvatarWrites(map,providers){
    return createActorWrites(map,providers,this.#avatarBinding(map,'write',true));
  }
  withAvatarWrites(providers,work){
    const map=this.currentMap;
    return this.prepareAvatarWrites(map,providers).use(map,work);
  }
  prepareArrival(map,movement){
    this.#open();
    const value=prepareMovement(movement),state=states.get(this.avatar),ticket=state.residency.prepare(map);
    return Object.freeze({access:ticket.access,assertCurrent:ticket.assertCurrent,
      install(){state.movement=value;ticket.install();}});
  }
  get maps(){return this.#maps;}
  set maps(driver){
    this.#open();
    if(this.#maps!==null&&driver!==this.#maps)throw new TypeError('Map driver already owned');
    if(!driver||typeof driver.prepare!=='function'||typeof driver.close!=='function')throw new TypeError('Invalid map driver');
    this.#maps=driver;
  }
  get map(){return this.#maps?.active?.runtime??null;}
  get currentMap(){return this.#maps?.active?.map??null;}
  get combat(){return this.#combat;}
  set combat(driver){
    this.#open();
    if(driver!==null&&typeof driver.close!=='function')throw new TypeError('Invalid combat driver');
    this.#combat=driver;
  }
  close(now){
    if(this.#closed)return;this.#closed=true;
    states.get(this.avatar).configuration.close();
    this.#bindings=undefined;
    this.transfers.close();this.actor.close();
    try{this.#combat?.close();}finally{this.#combat=null;
      try{this.#maps?.close(now);this.#maps=null;}finally{states.get(this.avatar).residency.close();}}
  }
}
