import {defineSubsystem} from '@loomrealm/subsystem';
import {runGameFlow} from '../../../shared/game-flow/base.mjs';
import {routes} from './routes.mjs';

export default defineSubsystem(scope => ({
  frame: frame => runGameFlow(scope, frame, routes),
}));
