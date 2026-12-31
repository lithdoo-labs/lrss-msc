import assert from "node:assert/strict";
import { prefix as travelScope } from "../scripts/test-hub/serve.mjs";
import { createRequire } from "node:module";
import test from "node:test";

const requireFromFramework = createRequire(new URL("../../../frameworks/loom-realm/apps/pwa/package.json", import.meta.url));
const { chromium } = requireFromFramework("playwright");

test("PWA transformation smoke follows movement, plays all seven frames and leaves the body fade independent", { timeout: 90_000 }, async () => {
  const url = process.env.LOOMREALM_PWA_URL;
  assert.ok(url?.endsWith(travelScope));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 650 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector("ms-avatar")?.getAttribute("data-render-state") === "ready", null, { timeout: 45_000 });
    await page.waitForFunction(() => document.querySelector("ms-avatar")?.getAttribute("action") === "stand1");

    async function toggle(expected, jump = false) {
      await page.evaluate(() => {
        window.bodyFadeSamples = [];
        window.smokeSamples = [];
        const sample = () => {
          const world = document.querySelector("ms-world-item");
          const body = world?.querySelector("ms-avatar, ms-morph");
          const canvas = body?.shadowRoot?.querySelector("canvas");
          if (!canvas) return;
          window.bodyFadeSamples.push({
            time: performance.now(), tag: body.localName,
            opacity: Number(body.getAttribute("opacity") ?? 255),
            cssOpacity: Number(getComputedStyle(canvas).opacity),
            x: Number(world.getAttribute("world-x")), y: Number(world.getAttribute("world-y")),
            action: body.getAttribute("action"), ready: body.getAttribute("data-render-state") === "ready",
            handoffHidden: world.shadowRoot.querySelector("canvas").hidden,
          });
          const effect = document.querySelector("ms-effect");
          const smokeCanvas = effect?.shadowRoot?.querySelector("canvas");
          if (effect?.getAttribute("visible") === "true" && effect.getAttribute("data-render-state") === "ready") {
            const style = getComputedStyle(effect);
            const bodyBox = world.getBoundingClientRect();
            const effectBox = effect.getBoundingClientRect();
            const pixels = smokeCanvas.getContext("2d").getImageData(0, 0, smokeCanvas.width, smokeCanvas.height).data;
            window.smokeSamples.push({ time: performance.now(),
              frame: Number(effect.getAttribute("frame-index")), elapsed: Number(effect.getAttribute("elapsed-ms")),
              x: Number(effect.getAttribute("world-x")), y: Number(effect.getAttribute("world-y")),
              playerX: Number(world.getAttribute("world-x")), playerY: Number(world.getAttribute("world-y")),
              left: parseFloat(style.left), top: parseFloat(style.top), rank: Number(style.zIndex),
              playerRank: Number(getComputedStyle(world).zIndex),
              screenDx: effectBox.x - bodyBox.x, screenDy: effectBox.y - bodyBox.y,
              facing: effect.getAttribute("facing"),
              painted: pixels.some((value, index) => index % 4 === 3 && value > 0),
            });
          }
        };
        // Sample once per paint. Observing every map mutation and synchronously
        // reading layout can starve resource decoding while the camera moves.
        const sampleFrame = () => {
          sample();
          window.bodyFadeSampler = requestAnimationFrame(sampleFrame);
        };
        window.bodyFadeSampler = requestAnimationFrame(sampleFrame);
        sample();
      });
      await page.keyboard.press("KeyC");
      await page.waitForFunction((tag) => {
        const body = document.querySelector(tag);
        return body && body.getAttribute("opacity") !== "255";
      }, expected);
      if (jump) await page.keyboard.press("KeyZ");
      await page.waitForFunction((tag) => {
        const body = document.querySelector(tag);
        return body?.getAttribute("opacity") === "255" && body.getAttribute("data-render-state") === "ready";
      }, expected, { timeout: 10_000 }).catch(async (error) => {
        console.log(JSON.stringify(await page.evaluate(() => ({
          product: document.documentElement.dataset.loomrealmProduct,
          body: document.querySelector("ms-morph,ms-avatar")?.outerHTML.slice(0, 700),
          effect: document.querySelector("ms-effect")?.outerHTML,
          bodyDiagnostics: document.querySelector("ms-morph,ms-avatar")?.diagnostics?.(),
          effectDiagnostics: document.querySelector("ms-effect")?.diagnostics?.(),
          samples: window.smokeSamples?.length,
        }))));
        console.log(JSON.stringify(errors));
        throw error;
      });
      await page.waitForFunction(() => !document.querySelector("ms-effect"), null, { timeout: 5_000 });
      const samples = await page.evaluate(() => {
        cancelAnimationFrame(window.bodyFadeSampler);
        return window.bodyFadeSamples;
      });
      const frames = samples.filter((sample) => sample.tag === expected);
      const smoke = await page.evaluate(() => window.smokeSamples);
      assert.deepEqual([...new Set(smoke.map((frame) => frame.frame))].sort(), [0, 1, 2, 3, 4, 5, 6]);
      assert.ok(smoke.every((frame) => frame.painted), "all smoke canvases contain visible pixels");
      assert.ok(smoke.every((frame) => frame.left === frame.x && frame.top === frame.y), "world coordinates reach actual CSS layout");
      assert.ok(smoke.every((frame) => frame.rank > frame.playerRank), "smoke is in front of the body");
      assert.ok(smoke.every((frame) => Math.abs(frame.x - frame.playerX) < 10 && Math.abs(frame.y - frame.playerY) < 15), "effect follows live player coordinates");
      assert.ok(smoke.every((frame) => Math.abs(frame.screenDx) < 20 && Math.abs(frame.screenDy) < 30), "camera transform is applied exactly once");
      assert.ok(smoke.at(-1).x > smoke[0].x + 10, "smoke travels with the moving character");
      assert.equal(new Set(smoke.map((frame) => frame.facing)).size, 1);
      assert.ok(smoke.at(-1).elapsed >= 600 && smoke.at(-1).elapsed < 700);
      assert.ok(frames.some((frame) => frame.opacity === 0), "new body starts transparent");
      assert.ok(frames.some((frame) => frame.ready && frame.opacity > 0 && frame.opacity < 255), "painted body visibly fades");
      assert.equal(frames.at(-1).opacity, 255);
      for (const frame of frames) {
        assert.ok(Math.abs(frame.cssOpacity - frame.opacity / 255) < 0.00001, "canvas applies body opacity");
        assert.equal(frame.handoffHidden, true, "old body is not left under the fading body");
      }
      for (let index = 1; index < frames.length; index += 1) {
        assert.ok(frames[index].opacity >= frames[index - 1].opacity, "fade never restarts on action/frame changes");
      }
      const duration = frames.find((frame) => frame.opacity === 255).time - frames.find((frame) => frame.ready).time;
      assert.ok(duration >= 400 && duration < 1500, `500ms fade projected in ${duration}ms`);
      assert.ok(frames.at(-1).x > frames[0].x + 10, "movement continues during the fade");
      const previous = samples.findLast((sample) => sample.tag !== expected);
      assert.ok(Math.abs(frames[0].x - previous.x) < 15, "body swap keeps the current world position");
      if (jump) assert.ok(frames.some((frame) => frame.action === "jump" && frame.y < frames[0].y - 5), "jump is admitted during the fade");
      return { body: expected, durationMs: Math.round(duration), samples: frames.length, smokeFrames: [...new Set(smoke.map((frame) => frame.frame))] };
    }

    await page.keyboard.down("ArrowRight");
    const entered = await toggle("ms-morph", true);
    const reverted = await toggle("ms-avatar");
    await page.keyboard.up("ArrowRight");
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ entered, reverted }));
  } finally {
    await browser.close();
  }
});
