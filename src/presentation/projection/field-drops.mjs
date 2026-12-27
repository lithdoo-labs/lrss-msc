import {dropPose} from '../../simulation/drops/field-drops.mjs';
import {dropWorldOrderKey} from '../../content/map/world-order.mjs';
import {bodyVisualBox} from './contact/body-visual-plan.mjs';
import {combatGain} from '../components/ms-audio/src/spatial-gain.mjs';

export const dropVolume = (event, listener) => event.clip === 'DropItem' ? combatGain(event,listener) : 1;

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
    const key = 'drop:e' + epoch + ':' + item.id + (blast ? ':hit' : '');
    const clip = blast ? blasts[item.variant] : clips[item.art];
    dynamics.push({key,orderKey:dropWorldOrderKey(item.ground,item.id,key,blast)});
    nodes.push({key,tag:'ms-effect',children:[],data:{clip,presentation:{sceneEpoch:epoch,effectKey:key}},attrs:{
      facing:'left',visible:'true','stack-rank':'1',
      'world-x':String(pose.x),'world-y':String(pose.y),opacity:String(pose.alpha),
      'frame-index':String(pose.frame),'elapsed-ms':String(pose.elapsed),
    }});
  }
  return {nodes,dynamics};
}
