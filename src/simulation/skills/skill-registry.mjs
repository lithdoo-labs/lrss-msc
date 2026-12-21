import {CONTRACT_VERSION,requireContract,immutableData,identity} from '../contracts/definitions.mjs';
import {bindPlayerSkillSet} from './player-skill-set.mjs';

/** Player and Mob definitions have separate schemas. Only storage/version rules are shared. */
class Registry {
  #versions=new Map();#current=new Map();#capabilities;#dependencies;#validate;
  constructor({capabilities=[],dependency=()=>false}={},validate) {
    this.#capabilities=new Set(capabilities);this.#dependencies=dependency;this.#validate=validate;
  }
  register(input) {
    requireContract(input?.version===CONTRACT_VERSION,'UNSUPPORTED_VERSION');
    identity(input.id);identity(input.revision);this.#validate(input);
    for(const cap of input.requires??[])requireContract(this.#capabilities.has(cap),'UNSUPPORTED_CAPABILITY');
    for(const dep of input.dependencies??[])requireContract(this.#dependencies(dep),'MISSING_DEPENDENCY');
    const key=JSON.stringify([input.id,input.revision]);
    requireContract(!this.#versions.has(key),'REGISTRATION_CONFLICT');
    const definition=immutableData(input);
    this.#versions.set(key,definition);this.#current.set(input.id,definition);return definition;
  }
  get(id,revision) {
    const value=revision===undefined?this.#current.get(id):this.#versions.get(JSON.stringify([id,revision]));
    requireContract(value,'UNKNOWN_DEFINITION');return value;
  }
  has(id,revision) {return revision===undefined?this.#current.has(id):this.#versions.has(JSON.stringify([id,revision]));}
}
const timeline=nodes=>{
  requireContract(Array.isArray(nodes),'INVALID_NODES');let previous=-1;
  for(const node of nodes){requireContract(Number.isSafeInteger(node.atMs)&&node.atMs>=0&&node.atMs>previous,'INVALID_NODE_TIME');identity(node.operation);previous=node.atMs;}
};
export class PlayerSkillRegistry extends Registry {
  constructor(options) {super(options,input=>{identity(input.action);timeline(input.nodes);requireContract(!('family' in input),'PLAYER_SCHEMA');});}
  bindSet(manifest, context) {return bindPlayerSkillSet(this,manifest,context);}
}
export class MobSkillRegistry extends Registry {
  constructor(options) {super(options,input=>{identity(input.family);timeline(input.events);requireContract(!('nodes' in input),'MOB_SCHEMA');});}
}
