import assert from "node:assert/strict";

export async function watchSceneMusic(page) {
  // Sample real player gain against the curtain, including first load and both directions.
  await page.addInitScript(() => {
    const result = window.musicSamples = { cover: 0, hold: 0, reveal: 0, mismatch: null };
    function sample() {
      const frame = document.querySelector("ms-viewport-frame");
      const player = document.querySelector("ms-audio[group=bgm]");
      if (frame?.diagnostics && player?.music && player.output) {
        const { phase, alpha } = frame.diagnostics().transition;
        const gain = player.output.gain.value;
        const paused = player.music.paused;
        if (alpha === 1) result.hold++;
        if (alpha > 0 && alpha < 1 && gain > 0 && gain < 1 &&
            (phase === "cover" || phase === "reveal")) result[phase]++;
        // The Web Audio clock smooths each target over 8 ms. Check the target exactly,
        // sample actual intermediate gains above, and require immediate pause at black.
        if (player.sceneGain !== 1 - alpha || (alpha === 1 && !paused))
          result.mismatch ??= { phase, alpha, gain, target: player.sceneGain, paused, track: player.dataset.track };
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
}

export async function assertSceneMusic(page, t) {
  const samples = await page.evaluate(() => window.musicSamples);
  t.diagnostic(JSON.stringify(samples));
  assert.equal(samples.mismatch, null);
  assert.ok(samples.cover && samples.hold && samples.reveal, "missing music transition samples");
}
