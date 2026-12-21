import {immutableData,requireContract} from '../contracts/definitions.mjs';

/** One logical Body/Action carrier. Product adapters own fields and write policies. */
export class Actor {
  #state=null;#revision=0;#closed=false;
  get revision(){return this.#revision;}
  query(){requireContract(!this.#closed,'ACTOR_CLOSED');return this.#state===null?null:immutableData(this.#state);}
  /** Trusted adapter installation; callers receive query copies, never this carrier. */
  install(state){requireContract(!this.#closed&&state&&typeof state==='object','INVALID_ACTOR_STATE');this.#state=state;this.#revision++;}
  guard(){
    requireContract(!this.#closed,'ACTOR_CLOSED');
    const revision=this.#revision,previous=this.#state,base=JSON.stringify(previous);
    return ()=>requireContract(!this.#closed&&revision===this.#revision&&this.#state===previous&&JSON.stringify(previous)===base,'STALE_BODY');
  }
  prepare(state){
    const check=this.guard();let consumed=false;
    const candidate=structuredClone(state);
    const assertCurrent=()=>{requireContract(!consumed,'STALE_BODY');check();};
    return Object.freeze({assertCurrent,install:()=>{assertCurrent();this.install(candidate);consumed=true;}});
  }
  close(){this.#closed=true;this.#state=null;this.#revision++;}
}
