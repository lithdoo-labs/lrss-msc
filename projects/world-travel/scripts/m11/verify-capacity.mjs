/** Inspect one M11 build input, without publishing or generating oversized probes. */
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {CONTENT_WARNING, installationLimit, MAX_OBJECT_BYTES} from '../../../../tools/pwa/product-budget.mjs';
import {validatePwaBundlePayload} from '../../../../frameworks/loom-realm/apps/pwa/scripts/build-bundle.mjs';
import {readPayload} from '../../../../tools/pwa/payload-records.mjs';
import {installedBundleDigest} from '../../../../tools/pwa/offline-release.mjs';
import {assertInstallationBudget} from '../pwa/assert-installation-budget.mjs';
import {expandMobFrames} from './mob-frames.mjs';
import {installedBatch, verifyFieldKeys} from './scope.mjs';

const file = resolve(process.argv[2] ?? '.work/source-build/out/m11-payload.json');
const payload = await readPayload(file);
validatePwaBundlePayload(payload);
const budget = assertInstallationBudget(payload);
const keys = payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>e.key);
const stage = installedBatch(keys);
const scope = verifyFieldKeys(keys, stage);
const logical = expandMobFrames(payload);
if (stage) assert.notEqual(logical, payload, 'M11 Mob directory missing');
const largestObjectBytes = Math.max(
  Buffer.byteLength(payload.gameEntryText), Buffer.byteLength(payload.launchManifestText),
  ...payload.executables.map(e=>Buffer.byteLength(e.source)),
  ...payload.content.map(e=>Buffer.byteLength(e.body,'base64')));
console.log(JSON.stringify({...scope, ...budget, logicalCount:logical.content.length,
  contentWarningThreshold:CONTENT_WARNING, overWarning:budget.contentCount>CONTENT_WARNING,
  remainingBytes:installationLimit('adventure-island')-budget.conservativeInstallationBytes,
  largestObjectBytes, objectLimit:MAX_OBJECT_BYTES, canonical:installedBundleDigest(payload)}));
