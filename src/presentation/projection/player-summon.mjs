import {playerWorldOrderKey,attachedEffectOrderKey} from '../../content/map/world-order.mjs';

// Both products place the independent actor just behind a local avatar on
// the summon's own support. Changing player layers does not move its depth.
export function summonOrderKey(entity,componentIndex=0) {
  const owner = playerWorldOrderKey({layer:entity.layer,zM:entity.platform,controllerFlag:1});
  return attachedEffectOrderKey(owner,{relation:'before',effectClass:'summon',castSerial:entity.serial,componentIndex});
}

export function summonFrame(entity) {
  return {track:'summon/'+entity.action, facing:entity.facing, elapsedMs:entity.elapsedMs,
    origin:{worldX:entity.worldX,worldY:entity.worldY}};
}
