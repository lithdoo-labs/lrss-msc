// Deployment policy belongs to the products. The V3 installer reports sizes.
const MiB = 1024 ** 2;
export const MAX_OBJECT_BYTES = 64 * MiB;
export const CONTENT_WARNING = 32768;
export const MAX_EXECUTABLE_MODULES = 1024;
const limits = new Map([['adventure-island', 768 * MiB], ['boss-battle', 512 * MiB]]);

export function installationLimit(appId) {
  const limit = limits.get(appId);
  if (!limit) throw new TypeError('Unknown product budget: ' + appId);
  return limit;
}

export function assertProductStatistics(stats, appId) {
  const limit = installationLimit(appId);
  const {contentCount, executableCount, logicalBytes, packBytes, largestObjectBytes} = stats;
  for (const value of [contentCount, executableCount, logicalBytes, packBytes, largestObjectBytes]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new TypeError('Invalid PWA budget statistic');
  }
  if (executableCount > MAX_EXECUTABLE_MODULES) throw new TypeError('PWA executable entry limit exceeded');
  if (largestObjectBytes > MAX_OBJECT_BYTES) throw new TypeError('PWA object exceeds deployment limit');
  if (logicalBytes > limit || packBytes > limit) throw new TypeError('PWA installation exceeds deployment limit');
  if (contentCount > CONTENT_WARNING) console.warn(`${appId}: ${contentCount} PWA entries exceeds advisory budget ${CONTENT_WARNING}`);
}

// Preflight materialized game payloads. Check actual Pack bytes after building.
export function assertInstallationBudget(payload, appId = 'adventure-island') {
  if (!Array.isArray(payload.content) || !Array.isArray(payload.executables)) throw new TypeError('Expected PWA input arrays');
  let logicalBytes = 0, largestObjectBytes = 0;
  const add = n => {
    largestObjectBytes = Math.max(largestObjectBytes, n);
    logicalBytes += n;
  };
  add(Buffer.byteLength(payload.gameEntryText));
  add(Buffer.byteLength(payload.launchManifestText));
  for (const e of payload.executables) add(Buffer.byteLength(e.source));
  for (const e of payload.content) add(Buffer.byteLength(e.body, 'base64'));
  const contentCount = payload.content.length, executableCount = payload.executables.length;
  assertProductStatistics({logicalBytes, largestObjectBytes, packBytes:0, contentCount, executableCount}, appId);
  return {contentCount, executableCount, conservativeInstallationBytes:logicalBytes};
}
