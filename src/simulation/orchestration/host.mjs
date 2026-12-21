import {CONTRACT_VERSION,requireContract,immutableData} from '../contracts/definitions.mjs';

/** Public host assembly. Product ports bind content and rules; raw map state never crosses this interface. */
export function createHost({definition,adapter,initial}) {
  requireContract(definition?.version===CONTRACT_VERSION&&adapter?.version===CONTRACT_VERSION,'UNSUPPORTED_VERSION');
  const runtime=adapter.create(definition,initial);let closed=false;
  const open=()=>requireContract(!closed,'HOST_CLOSED');
  const call=(name,...args)=>{open();requireContract(typeof runtime[name]==='function','UNSUPPORTED_CAPABILITY');return runtime[name](...args);};
  const avatar=Object.freeze({
    get id(){return runtime.avatar?.id;},
    get movement(){open();return runtime.avatar?.movement;},
    get body(){open();return runtime.avatar?.body;},
    get configuration(){
      open();
      return typeof runtime.prepareAvatarConfiguration==='function' ? runtime.avatar.configuration : undefined;
    },
  });
  return Object.freeze({
    version:CONTRACT_VERSION,
    get avatar(){open();return avatar;},
    query:()=>immutableData(call('query')),
    input:request=>call('input',request),
    prepareTicks:(count,options)=>call('prepareTicks',count,options),
    prepareAvatarConfiguration:(patch,options)=>call('prepareAvatarConfiguration',patch,options),
    prepareTransfer:(request,options)=>call('prepareTransfer',request,options),
    cancel:()=>call('cancel'),
    close(){if(!closed){closed=true;runtime.close();}},
  });
}
