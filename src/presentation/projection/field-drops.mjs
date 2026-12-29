import {dropPose} from '../../simulation/drops/field-drops.mjs';
import {dropWorldOrderKey} from '../../content/map/world-order.mjs';
import {bodyVisualBox} from './contact/body-visual-plan.mjs';
import {combatGain} from '../components/ms-audio/src/spatial-gain.mjs';

export const dropVolume = (event, listener) => event.clip === 'DropItem' ? combatGain(event,listener) : 1;

// A drop can be sampled for thousands of ticks. Its binding and depth are
// independent of the sampled pose. Never keep a scene or an expired item alive.
const bindings = new WeakMap();
const noChildren = Object.freeze([]);
function dropBinding(item, epoch, blast, clip) {
  const {layer, platform} = item.ground;
  const prior = bindings.get(item);
  if (prior && prior.epoch === epoch && prior.id === item.id && prior.blast === blast &&
      prior.layer === layer && prior.platform === platform && prior.data.clip === clip) return prior;
  // The slot lives until the item expires. An explosion gets a new binding
  // and depth, but no second DOM node or readiness handshake with gameplay.
  const key = 'drop:e' + epoch + ':' + item.id;
  const effectKey = blast ? key + ':hit' : key;
  const data = Object.freeze({clip, presentation:Object.freeze({sceneEpoch:epoch,effectKey,notifyReady:false})});
  const dynamic = Object.freeze({key,orderKey:dropWorldOrderKey(item.ground,item.id,effectKey,blast)});
  const binding = {epoch,id:item.id,blast,layer,platform,key,data,dynamic};
  bindings.set(item, binding);
  return binding;
}

// The normal sprite renderer owns textures. Ground depth and identity survive pickup.
export function projectDrops(field, clips, epoch, player, visual, attrs, blasts) {
  const nodes = [], dynamics = [];
  let target;
  for (const item of field.items) {
    if (item.state === 'collecting' && !target) {
      const {height} = bodyVisualBox(visual,{action:attrs.action, frameIndex:Number(attrs['frame-index']),
        expression:attrs.expression ?? 'default'});
      target = {worldX:player.worldX,worldY:player.worldY,height};
    }
    const pose = dropPose(item,field.timeMs,target);
    if (!pose) continue;
    const blast = item.state === 'exploding';
    const clip = blast ? blasts[item.variant] : clips[item.art];
    const {key,data,dynamic} = dropBinding(item, epoch, blast, clip);
    dynamics.push(dynamic);
    nodes.push({key,tag:'ms-effect',children:noChildren,data,attrs:{
      facing:'left',visible:'true','stack-rank':'1',
      'world-x':String(pose.x),'world-y':String(pose.y),opacity:String(pose.alpha),
      'frame-index':String(pose.frame),'elapsed-ms':String(pose.elapsed),
    }});
  }
  return {nodes,dynamics};
}
