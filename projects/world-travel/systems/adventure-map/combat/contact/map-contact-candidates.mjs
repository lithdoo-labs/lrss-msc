import {sweptContactRect} from './contact-geometry.mjs';
import {selectMobContactFrame} from './contact-frame-selection.mjs';
import {mobPlacement} from '../mob/mob-placement.mjs';
import {combatMobPosition} from '../mob/mob-combat-state.mjs';
import {requireMob} from '../mob/mob-contract.mjs';

// selectMobContactFrame owns immutable frames, including facing. One union
// suffices to reject distant bodies. Exact tests still handle each extra box
// separately and apply the original shrink and tie-breaking rules.
const envelopes=new WeakMap();
function envelope(frame) {
  let bounds=envelopes.get(frame);
  if (bounds) return bounds;
  let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
  function include(rect,pad) {
    const mirror=frame.facing==='right';
    left=Math.min(left,(mirror ? -rect.right : rect.left)-pad);
    right=Math.max(right,(mirror ? -rect.left : rect.right)+pad);
    top=Math.min(top,rect.top-pad);
    bottom=Math.max(bottom,rect.bottom+pad);
  }
  // shrinkMobContactRect can extend a tiny box to trunc(center) +/- 1.
  if (frame.mainRect) include(frame.mainRect,2);
  for (const rect of frame.contactRects) include(rect,0);
  bounds={left,top,right,bottom};
  envelopes.set(frame,bounds);
  return bounds;
}

// Used only for the map owner's validated population. Obtain the final body
// after AI/ordinary changes, but sweep from the original pre-movement point.
export function mapContactCandidates(draft,rosterSize,previousMobs,player,sceneEpoch) {
  requireMob(rosterSize<=128,'collection exceeds contract limit');
  const target=sweptContactRect(player.frame.mainRect,player.frame.facing,player.motion);
  const contacts=[];
  if (!target) return contacts;
  const {plan,mobs}=draft;
  for (let i=0;i<rosterSize;i++) {
    const mob=mobs[i];
    if (mob.combat.life!=='alive') continue;
    const frame=selectMobContactFrame(plan,mob);
    if (!frame.eligible) continue;
    const box=envelope(frame);
    const {worldX,worldY}=combatMobPosition(plan,mob);
    const from=previousMobs.get(mob.instanceId);
    const x=from?.worldX ?? worldX, y=from?.worldY ?? worldY;
    if (Math.max(x,worldX)+box.right<=target.left || Math.min(x,worldX)+box.left>=target.right ||
        Math.max(y,worldY)+box.bottom<=target.top || Math.min(y,worldY)+box.top>=target.bottom) continue;
    const current={worldX,worldY};
    contacts.push({instanceId:mob.instanceId,sourcePlacementId:mob.placementId,
      sourceOrder:mobPlacement(plan,mob).sourceOrder,sceneEpoch,active:true,frame,
      motion:{previous:from??current,current,discontinuous:!from}});
  }
  return contacts;
}
