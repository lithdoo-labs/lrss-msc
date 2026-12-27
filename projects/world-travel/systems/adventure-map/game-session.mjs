import {createMapSession} from '../../../shared/game-flow/map-session.mjs';
import {validTravel} from '../base/routes.mjs';

export function createGameSession(scope, initialize) {
  return createMapSession(scope, initialize, {
    validTravel,
    legacyInitial: true, // Historical two-subsystem installations forward unkeyed launch options.
    invalidState: 'ADVENTURE_MAP_INVALID_STATE',
    failureCode: 'ADVENTURE_MAP_INIT_FAILED',
  });
}
