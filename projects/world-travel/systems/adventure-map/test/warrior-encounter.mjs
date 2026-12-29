import {createAttackRandomSequence} from '../combat/player/player-attack-random.mjs';

export function encounter(positions, words, {kinds=[],bosses=[]}={}) {
  const mainRect={left:-5,top:-35,right:5,bottom:0};
  const mobs=positions.map((x,i)=>({instanceId:'mob'+i,placementId:i,templateId:i,life:'alive',skillHitCount:0}));
  const targets=mobs.map(({instanceId},i)=>({instanceId,worldX:positions[i],worldY:0,facing:'left',
    action:kinds[i]==='free'?'fly':'stand',frameIndex:0}));
  const context={
    placements:new Map(mobs.map((_,i)=>[i,{sourceOrder:i,kind:kinds[i] ?? 'ground'}])),
    templates:new Map(targets.map(({action},i)=>[i,{diagnostics:bosses.includes(i)?['boss-behavior-disabled']:[],
      contact:{actions:{[action]:[{mainRect}]}},actions:{[action]:{frames:[{}]}},attack:{eligible:true}}])),
  };
  const map={mobs,revision:0,attackRngState:createAttackRandomSequence(words)};
  return {map,context,targets};
}
