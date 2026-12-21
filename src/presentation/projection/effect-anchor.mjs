import {bodyNumberAnchor} from './contact/body-visual-plan.mjs';

// CMS079 MobSkill 124/1 and 124/3 omit pos. Their frame origins already place
// the artwork above the feet. Other admitted controls keep their overhead layout.
export function affectedAnchor(family, track, visual, attrs, player) {
  const pos = track.pos ?? track.sourceProperties?.pos;
  if (pos === undefined && family === 'curse') {
    return {worldX: player.worldX, worldY: player.worldY};
  }
  return bodyNumberAnchor(visual, {
    worldX: player.worldX, worldY: player.worldY, action: attrs.action,
    frameIndex: Number(attrs['frame-index']), expression: attrs.expression,
  });
}
