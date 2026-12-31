/** Legacy presentation fields forward to the sole logical carrier; sidecar fields stay here. */
const fields=['sceneEpoch','bodySerial','castSerial','activeBody','locomotionElapsedMs','morphRemainingMs','energy','energySerial',
  'combo','orbit','finalAttack','stanceMs','enchant','magnet','darkSightMs','partner','pickpocketMs','grenadeAt','morphSpeedBonus','morphJumpBonus','elapsedMs','activeCast','reuseDeadlineBySkill','revision'];
const carriers=new WeakMap();
export function bodyCarrier(presentation){
  let body=carriers.get(presentation);if(body)return body;
  body=Object.fromEntries(fields.map(key=>[key,presentation[key]]));
  for(const key of fields)Object.defineProperty(presentation,key,{enumerable:true,configurable:true,
    get:()=>body[key],set:value=>{body[key]=value;}});
  carriers.set(presentation,body);return body;
}
export function installBodyCarrier(handler,presentation){handler.actor.install(bodyCarrier(presentation));return presentation;}
