// Both local and WZ-backed tests resolve patterns from this product's root.
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const gameTests = Object.freeze([
  'test/game-entry.test.mjs',
  'test/m10-town.test.mjs',
  'test/m11-scope.test.mjs',
  'test/m11-mob-frames.test.mjs',
  'test/payload-records.test.mjs',
  'test/pwa-from-payload.test.mjs',
  'test/m11-usb.test.mjs',
  'test/m11-victoria.test.mjs',
  'test/presentation.test.mjs',
  'test/adventure-runtime.test.mjs',
  'test/adventure-map-field-bridge.test.mjs',
  'test/adventure-map-movement.test.mjs',
  'test/adventure-map-portal.test.mjs',
  'test/pwa-bundle.test.mjs',
  'test/pwa-staging.test.mjs',
  'test/skill-pwa-content.test.mjs',
  'test/twa-shell.test.mjs',
  'test/release-soak-config.test.mjs',
  '../../src/presentation/components/ms-skill-visual/test/*.test.mjs',
  '../../src/presentation/components/ms-mob/test/*.test.mjs',
  '../../src/presentation/components/ms-avatar/test/plan-projection.test.mjs',
  '../../src/presentation/components/ms-avatar/test/composition.test.mjs',
  '../../src/presentation/components/ms-avatar/test/presentation-timing.test.mjs',
  '../../src/presentation/components/ms-avatar/test/validate.test.mjs',
  '../../src/presentation/components/ms-field/test/field-project.test.mjs',
  '../../src/presentation/components/ms-field/test/camera.test.mjs',
  '../../src/presentation/components/ms-field/test/batch-canvas-tiles.test.mjs',
  '../../src/presentation/components/ms-field/test/resource-read-pool.test.mjs',
  '../../src/presentation/components/ms-field/test/render-resource-service.test.mjs',
  '../../src/presentation/components/ms-viewport/test/layout.test.mjs',
  '../../src/presentation/components/ms-viewport/test/scene-preparation.test.mjs',
  'systems/adventure-map/test/*.test.mjs',
  'systems/loomrealm-smoke/test/smoke.test.mjs',
]);

export const milestoneTests = Object.freeze([
  'mob-skill-staging-fsdb', 'npc-staging-fsdb', 'm86-isolated-content', 'm86-complete-skills',
  'm86-skill-effects', 'm86-skill-render', 'm86-skill-session', 'm86-reference-skills',
  'm87-isolated-content', 'm87-npc-registration', 'test-hub-content',
].map(name => 'test/' + name + '.test.mjs'));

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const result = spawnSync(process.execPath, ['--test', ...process.argv.slice(2), ...gameTests], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
