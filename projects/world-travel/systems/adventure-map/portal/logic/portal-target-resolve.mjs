/**
 * Resolve destination portal on target map by (tm, tn) → target index `pn` match.
 */

/**
 * @param {object} targetIndex validated portalLogicalIndex for destination map
 * @param {string} targetName tn from source portal (matches target pn)
 */
export function resolveTargetPortalByName(targetIndex, targetName) {
  if (typeof targetName !== "string" || targetName.length === 0) {
    return Object.freeze({ ok: false, code: "PORTAL_TARGET_NAME_EMPTY" });
  }
  const matches = targetIndex.entries.filter((entry) => entry.name === targetName);
  if (matches.length === 0) {
    return Object.freeze({ ok: false, code: "PORTAL_TARGET_MISSING" });
  }
  if (matches.length > 1) {
    return Object.freeze({ ok: false, code: "PORTAL_TARGET_DUPLICATE" });
  }
  return Object.freeze({ ok: true, portal: matches[0] });
}

/**
 * @param {object} sourcePortal entry from current map index
 * @param {object} targetIndex destination map portalLogicalIndex
 */
export function resolveTravelTarget(sourcePortal, targetIndex) {
  if (!sourcePortal?.enabled) {
    return Object.freeze({ ok: false, code: "PORTAL_SOURCE_DISABLED" });
  }
  if (String(sourcePortal.targetMap) !== targetIndex.mapId) {
    return Object.freeze({ ok: false, code: "PORTAL_TARGET_MAP_MISMATCH" });
  }
  return resolveTargetPortalByName(targetIndex, sourcePortal.targetName);
}
/** Original ordinary/banish destination resolution on an admitted target plan. */
import {heliosLanding} from '../../transport/helios-elevator.mjs';
import {worldMapLanding} from './world-map-travel.mjs';

export function resolvePortalDestination(targetPlan,sourcePortal,banish) {
  if (sourcePortal.kind === 'world-map' && !banish) {
    const portal = worldMapLanding(targetPlan, sourcePortal);
    return portal ? {ok: true, portal} : {ok: false, code: 'WORLD_MAP_LANDING_MISMATCH'};
  }
  if (sourcePortal.elevator && !banish) {
    const portal = String(sourcePortal.targetMap) === targetPlan.mapId &&
      targetPlan.mapId === targetPlan.portalLogicalIndex.mapId && heliosLanding(targetPlan.portalLogicalIndex);
    return {ok:Boolean(portal),portal,code:'HELIOS_LANDING_MISMATCH'};
  }
  if (banish) {
    const match=banish.matchingPortals.filter(p=>p.pt===0 && p.pn===banish.destination.portal)
      .sort((a,b)=>a.sourceIndex-b.sourceIndex)[0];
    const portal=targetPlan.portalLogicalIndex.entries.find(p=>p.type===0 && p.name===match?.pn
      && p.sourceOrder===match.sourceIndex && p.x===match.x && p.y===match.y);
    return {ok:Boolean(portal),portal,code:'BANISH_TARGET_SPAWN_MISMATCH'};
  }
  return resolveTravelTarget(sourcePortal,targetPlan.portalLogicalIndex);
}
