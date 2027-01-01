export type Data = null | boolean | number | string | readonly Data[] | {readonly [key:string]:Data};
export interface Definition {readonly version:1; readonly id:string; readonly revision:string}
export interface Geometry {readonly purpose:string; readonly rect:{left:number;right:number;top:number;bottom:number}}
export interface ActionDefinition extends Definition {readonly kind:'action';readonly playback:'once'|'loop'|'hold'|'freeze-first';readonly frames:readonly {durationMs:number|null;geometry:readonly Geometry[]}[]}
export interface BodyDefinition extends Definition {readonly kind:'body';readonly actions:readonly string[];readonly movement:Data;readonly geometry:readonly Geometry[]}
export interface MobTemplateDefinition extends Definition {readonly kind:'mob-template';readonly body:string;readonly skills:readonly string[];readonly bindings:readonly {slot:string;skill:string;revision:string;action:string}[]}
export interface SlotDefinition {readonly id:string;readonly template:string;readonly placement:Data}
export interface MapDefinition extends Definition {readonly kind:'map';readonly slots:readonly SlotDefinition[];readonly geometry:Data;readonly movement:Data;readonly dynamicSlots:boolean}
export declare const CONTRACT_VERSION:1;
export declare class ContractError extends TypeError {readonly code:string}
export declare function defineAction(input:Omit<ActionDefinition,'kind'|'frames'> & {frames:readonly {durationMs:number|null;geometry?:readonly Geometry[]}[]}):ActionDefinition;
export declare function defineBody(input:Omit<BodyDefinition,'kind'|'movement'|'geometry'> & {movement?:Data;geometry?:readonly Geometry[]}):BodyDefinition;
export declare function defineMap(input:Omit<MapDefinition,'kind'|'geometry'|'movement'|'dynamicSlots'> & {geometry?:Data;movement?:Data;dynamicSlots?:boolean}):MapDefinition;
export declare function defineMobTemplate(input:Omit<MobTemplateDefinition,'kind'|'bindings'> & {bindings?:MobTemplateDefinition['bindings']}):MobTemplateDefinition;
export declare function defineGeometry(input:Geometry):Geometry;
export interface RegistryOptions {capabilities?:readonly string[];dependency?:(id:string)=>boolean}
export interface PlayerSkill extends Definition {readonly action:string;readonly form?:string;readonly rank?:number;readonly nodes:readonly {atMs:number;operation:string}[];readonly requires?:readonly string[];readonly dependencies?:readonly string[]}
export interface PlayerSkillSetDefinition extends Definition {
  readonly revealAttackId?:string;
  readonly hero?:{
    readonly combo:NonNullable<PlayerSkillSetDefinition['combo']>;
    readonly final:{readonly id:string;readonly action:string;readonly rank:number;readonly body:{readonly durationMs:number};
      readonly level:{readonly prop:number};readonly variants:readonly {readonly action:string;readonly durationMs:number}[]};
    readonly stance:{readonly id:string;readonly action:string;readonly rank:number;readonly body:{readonly durationMs:number};
      readonly level:{readonly prop:number}};
  };
  readonly enchant?:{
    readonly charges:Readonly<Record<string,{readonly id:string;readonly action:string;readonly rank:number;readonly body:{readonly durationMs:number}}>>;
    readonly advanced:{readonly id:string;readonly rank:number;readonly level:{readonly x:number}};
    readonly magnet:{readonly id:string;readonly action:string;readonly rank:number;readonly level:{readonly range:number;readonly mobCount:number;readonly prop:number}};
  };
  readonly combo?:{readonly id:string;readonly action:string;readonly rank:number;readonly body:{readonly durationMs:number};
    readonly advanced:{readonly id:string;readonly rank:number;readonly level:{readonly x:number;readonly prop:number}}};
  readonly teleport?:{readonly id:string;readonly range:number;readonly rank:number};
  readonly summonBindings?:{readonly summonId:string;readonly leftBumper:string;readonly rightBumper:string};
  readonly darkSight?:{readonly id:string;readonly action:string;readonly rank:number;readonly durationMs:number;readonly body:{readonly durationMs:number};readonly effectEndMs:number};
  readonly attacks:readonly (AvatarSetReference & {readonly form:string})[];
  readonly forms:Readonly<Record<string,{
    readonly bindings:Readonly<Record<string,string|null>>;
    readonly enterSkill?:string;
    readonly morphId?:string;
  }>>;
}
export interface PlayerSkillSetContext {
  readonly buttons:readonly string[];
  readonly actionsByForm:Readonly<Record<string,readonly string[]>>;
}
export type PlayerSkillCommand =
  | {readonly kind:'summon';readonly skillId:string;readonly definition:PlayerSkill}
  | {readonly kind:'teleport';readonly skillId:string;readonly range:number}
  | {readonly kind:'attack';readonly skillId:string;readonly definition:PlayerSkill;readonly repeatable?:boolean}
  | {readonly kind:'combo'|'endCombo'|'heroCombo'|'heroStance'|'heroFinal'|'enchant'|'endEnchant'|'magnet';readonly skillId:string;readonly repeatable:false}
  | {readonly kind:'enter';readonly skillId:string;readonly target:string}
  | {readonly kind:'cancel';readonly skillId:string}
  | {readonly kind:'darkSight';readonly skillId:string;readonly revealAttack?:PlayerSkill}
  | {readonly kind:'blocked'};
export interface BoundPlayerSkillSet extends Definition {
  formForMorph(morphId:string):string|undefined;
  command(form:string,button:string,status?:{readonly orbs:number}|{readonly id:string}|string|null):PlayerSkillCommand|null;
}
export interface MobSkill extends Definition {readonly family:string;readonly events:readonly {atMs:number;operation:string}[];readonly requires?:readonly string[];readonly dependencies?:readonly string[]}
export declare class PlayerSkillRegistry {
  constructor(options?:RegistryOptions);
  register(input:PlayerSkill):PlayerSkill;
  get(id:string,revision?:string):PlayerSkill;
  has(id:string,revision?:string):boolean;
  bindSet(manifest:PlayerSkillSetDefinition,context:PlayerSkillSetContext):BoundPlayerSkillSet;
}
export declare class MobSkillRegistry {constructor(options?:RegistryOptions);register(input:MobSkill):MobSkill;get(id:string,revision?:string):MobSkill;has(id:string,revision?:string):boolean}
export interface Candidate<R=unknown> {readonly result?:R;assertCurrent():void;publish(callback?:()=>void):unknown;commit():unknown}
export interface LifeTarget {readonly map:string;readonly slot:string;readonly life:string}
export declare class Population {
  constructor(definition:MapDefinition,instance:string);readonly definition:MapDefinition;
  inspect():Data;resolve(target:LifeTarget):Data;
  prepareSpawn(slot:string,create:(definition:SlotDefinition,target:LifeTarget)=>Data):Candidate<LifeTarget>;
  prepareLife(target:LifeTarget,life:'dying'|'retired'):Candidate<LifeTarget>;
  prepareSlot(definition:SlotDefinition|{id:string},remove?:boolean):Candidate<string>;
  snapshot():Data;static restore(definition:MapDefinition,snapshot:Data):Population;close():void;
}
export declare class Actor {readonly revision:number;query():Data;install(state:object):void;guard():()=>void;prepare(state:object):{assertCurrent():void;install():void};close():void}
export interface BusinessResult {readonly status:'applied'|'noop'|'miss'|'rejected'|'cancelled'|'error';readonly facts:readonly {id:string;[key:string]:Data}[];readonly reactions:readonly Data[];readonly reason:Data}
export declare function businessResult(input:Partial<BusinessResult>&Pick<BusinessResult,'status'>):BusinessResult;
export declare function prepareBusiness(map:{prepare(work:(draft:any)=>BusinessResult):Candidate<BusinessResult>},occurrence:{id:string;[key:string]:Data},resolve:(draft:any,input:Data)=>BusinessResult):Candidate<BusinessResult>;
export interface AvatarSetReference {readonly id:string;readonly revision:string}
export interface AvatarAttributes {readonly speed:number;readonly jump:number}
export interface AvatarConfiguration {
  readonly equipment:AvatarSetReference|null;
  readonly skills:AvatarSetReference|null;
  readonly attributes:AvatarAttributes;
}
export interface AvatarConfigurationPatch {
  readonly equipment?:AvatarSetReference|null;
  readonly skills?:AvatarSetReference|null;
  readonly attributes?:Partial<AvatarAttributes>;
}
export interface AvatarConfigurationCandidate extends Candidate<AvatarConfiguration> {
  readonly result:AvatarConfiguration;
  publish(callback?:()=>void):AvatarConfiguration;
  commit():AvatarConfiguration;
  cancel():void;
}
export interface PublicAvatar {readonly id:string;readonly movement:Data;readonly body:Data;readonly configuration?:AvatarConfiguration}
export interface TransferCandidate {readonly cacheResult?:Data;publish(callback:()=>void):unknown;cancel?():void}
export interface PublicHost {
  readonly version:1;readonly avatar:PublicAvatar;query():Data;input(request:Data):unknown;
  prepareTicks(count:number,options?:object):Candidate<BusinessResult> & {readonly executed:number;readonly portalDecision:Data};
  prepareAvatarConfiguration(patch:AvatarConfigurationPatch,options?:{signal?:AbortSignal}):AvatarConfigurationCandidate|Promise<AvatarConfigurationCandidate>;
  prepareTransfer(request:Data,options?:{now?:number;signal?:AbortSignal}):TransferCandidate|Promise<TransferCandidate>;cancel():void;close():void;
}
export declare function createHost(options:{definition:{version:1};adapter:{version:1;create(definition:any,initial:any):object};initial?:unknown}):PublicHost;
/** Trusted integration coordinator. Raw Map driver adapters are not application query handles. */
export type AvatarEquipmentLoader<T extends AvatarSetReference> = (
  reference:AvatarSetReference, options:{signal?:AbortSignal;assertCurrent():void}
) => T|Promise<T>;
export type AvatarSkillLoader<T extends AvatarSetReference, S extends BoundPlayerSkillSet> = (
  reference:AvatarSetReference, options:{signal?:AbortSignal;assertCurrent():void;equipment:T|null}
) => S|Promise<S>;
export interface AvatarLoadout<P extends object, C extends object> {
  readonly presentation:Readonly<P>;
  readonly combat:Readonly<C>;
}
export interface PreparedAvatarLoadout<P extends object, C extends object> {
  body:Readonly<Record<string,Data>>;presentation:P;combat:C;
}
export type AvatarLoadoutPreparer<T extends AvatarSetReference,S extends BoundPlayerSkillSet,P extends object,C extends object> =
  (input:{
    configuration:AvatarConfiguration;equipment:T|null;skills:S|null;
    body:Readonly<Record<string,Data>>|null;movement:Data;
    signal?:AbortSignal;assertCurrent():void;
  }) => PreparedAvatarLoadout<P,C>|Promise<PreparedAvatarLoadout<P,C>>;
export declare class Handler<T extends AvatarSetReference = never, S extends BoundPlayerSkillSet = never,
  P extends object = never, C extends object = never> {
  constructor(options:{
    avatarId:string;configuration?:AvatarConfigurationPatch;loadEquipment?:AvatarEquipmentLoader<T>;
    timing?:Readonly<{fixedStepMs:20}>;
    loadSkills?:AvatarSkillLoader<T,S>;
    prepareLoadout?:AvatarLoadoutPreparer<T,S,P,C>;
    loadoutRevision?:()=>unknown;
    resetSkillState?:(body:Readonly<Record<string,Data>>,skills:{previous:S|null;next:S|null})=>Readonly<Record<string,Data>>;
  });
  readonly avatar:Avatar;readonly actor:Actor;readonly closed:boolean;
  readonly timing:Readonly<{fixedStepMs:20;fixedStepSeconds:0.02}>;
  readonly equipment:T|null;
  equipmentFor(candidate:AvatarConfigurationCandidate):T|null;
  readonly skills:S|null;
  skillsFor(candidate:AvatarConfigurationCandidate):S|null;
  readonly loadout:AvatarLoadout<P,C>|null;
  loadoutFor(candidate:AvatarConfigurationCandidate):AvatarLoadout<P,C>|null;
  prepareAvatarConfiguration(patch:AvatarConfigurationPatch,options?:{signal?:AbortSignal}):[T|S] extends [never]
    ? AvatarConfigurationCandidate : AvatarConfigurationCandidate|Promise<AvatarConfigurationCandidate>;
  movement:any;maps:any;combat:any;readonly map:any;readonly currentMap:any;readonly transfers:any;
  /** Both methods take the original map parameters. The returned view is for queries. */
  movementConfiguration<T extends {walkSpeed:number;jumpSpeed:number}>(base:T):Readonly<Omit<T,'walkSpeed'|'jumpSpeed'> & {walkSpeed:number;jumpSpeed:number}>;
  createMovement(input:any):any;stepMovement(...args:any[]):any;
  prepareAvatarQueries(map:any,providers:object):any;prepareAvatarWrites(map:any,providers:object):any;
  withAvatarWrites(providers:object,work:(writes:any)=>any):any;prepareArrival(map:any,movement:any):any;close(now?:number):void;
}

export declare class Avatar implements PublicAvatar {private constructor();readonly id:string;readonly movement:Data;readonly body:Data;readonly configuration:AvatarConfiguration;readonly residency:unknown;}
export declare function createMovementStateForMap(input:any):any;
export declare function stepMovementForMap(...args:any[]):any;
export declare const BUSINESS_TICK_MS:number;
export declare function createMapRuntimeRegistry(adapter:any):(runtime:any)=>any;
export declare function createPhaseDriver(adapter:any):(...args:any[])=>any;
export declare function prepareHandoff(adapter:{assertCurrent():void;publish():void;install:(()=>void)[]}):{commit():void};
export declare function createActorQueries(...args:any[]):any;
export declare function createActorWrites(...args:any[]):any;
export declare function advanceActionState(...args:any[]):any;
export declare function actionDuration(action:{frames:readonly {durationMs:number}[]}):number;
export declare function executionNodeDue(...args:any[]):boolean;
export declare function prepareExecutionResult(...args:any[]):any;
export declare function advanceExecution(state:any,map:any,input:any,ports:{stale():boolean;validate(update:(time:number,sequence:number)=>void):void;resolve(frame:any):any;finish(state:any,reason?:string):any;own(state:any,context:any):any;result(...args:any[]):any;context:any;definition:any;errorCode:string}):any;
export declare const TickDriver:any, MapLifecycle:any, CommittedState:any, PreparationLifetime:any, AvatarResidency:any;
