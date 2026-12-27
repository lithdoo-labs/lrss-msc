import {defineSubsystem} from '@loomrealm/subsystem';
import {createMapSession} from '../../../shared/game-flow/map-session.mjs';
import {createBossWorld} from './game-session.mjs';

export default defineSubsystem(scope => createMapSession(scope, session => createBossWorld(scope, session), {
  invalidState: 'BOSS_BATTLE_MAP_INVALID_STATE',
  failureCode: 'BOSS_BATTLE_MAP_FAILED',
}));
