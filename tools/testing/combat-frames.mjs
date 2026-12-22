// Pass this self-contained function to page.evaluate on an installed foreground PWA.
// The caller drives input. Do not intercept the render loop or replace any draws.
export function sampleCombatFrames(durationMs = 12000) {
  if (!Number.isFinite(durationMs) || durationMs < 1000 || durationMs > 60000) throw Error('invalid sampling duration');
  const scene = document.querySelector('ms-scene-view');
  const map = scene?._data?.mapId;
  if (!map) throw Error('no active field');
  const frames = [], samples = [];
  const all = selector => [...document.querySelectorAll(selector)];
  const start = performance.now();
  let last = -Infinity;
  return new Promise((resolve, reject) => {
    function tick(now) {
      if (document.hidden || !document.hasFocus() || !scene.isConnected || map !== scene._data?.mapId) {
        reject(Error('field or focus changed while sampling'));
        return;
      }
      const t = now - start;
      frames.push(t);
      if (t - last >= 150) {
        last = t;
        const mobs = all('ms-world-item[visible=true] > ms-mob[data-render-state=ready]');
        const effects = all('ms-effect[visible=true]');
        samples.push({
          t, mobs: mobs.length,
          attacking: mobs.filter(m => /^(attack|skill)/.test(m.getAttribute('action'))).length,
          hits: mobs.filter(m => /^hit/.test(m.getAttribute('action'))).length,
          numbers: all('ms-damage-number[visible=true]').length,
          enemyEffects: effects.filter(e => e._data?.clip?.frames[0]?.resource.key.startsWith('mob/')).length,
          casts: effects.flatMap(e => e._data?.clip?.particles?.serial ?? []),
          errors: all('[data-resource-state=error],[data-render-state=invalid],[data-render-state=error]').length,
        });
      }
      if (t < durationMs) requestAnimationFrame(tick);
      else resolve({ map, viewport:[innerWidth, innerHeight, devicePixelRatio], frames, samples });
    }
    requestAnimationFrame(tick);
  });
}

// Match each interval midpoint to the nearest population/effects sample.
// Combine intervals, never per-run FPS values or disjoint wall-clock spans.
export function summarizeCombatFrames(runs, { from = 300, to = Infinity, minMobs = 0, minEnemyEffects = 0 } = {}) {
  const intervals = [];
  for (const { frames, samples } of runs) {
    if (!samples.length || samples.some(s => s.errors)) throw Error('missing or invalid combat samples');
    let j = 0;
    for (let i = 1; i < frames.length; i++) {
      const left = frames[i-1], right = frames[i];
      if (left <= from || right >= to) continue;
      while (j+1 < samples.length && samples[j].t + samples[j+1].t <= left + right) j++;
      if (samples[j].mobs >= minMobs && samples[j].enemyEffects >= minEnemyEffects) intervals.push(right - left);
    }
  }
  if (!intervals.length) return null;
  intervals.sort((a,b) => a-b);
  const ms = intervals.reduce((sum, dt) => sum+dt, 0);
  const slow = intervals.filter(dt => dt > 40).length;
  return { ms, fps: 1000*intervals.length/ms, p95: intervals[Math.floor(intervals.length*0.95)],
    max: intervals.at(-1), slow, slowPerSecond: 1000*slow/ms };
}
