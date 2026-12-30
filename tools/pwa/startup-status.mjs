import { readFileSync } from 'node:fs';

export function observeStartupStatus({ id, name }) {
  const byId = (suffix) => document.getElementById(id + suffix);
  const panel = byId(''),
    title = byId('-title'),
    detail = byId('-detail'),
    retry = byId('-retry');
  const meter = byId('-meter'),
    percent = byId('-percent'),
    elapsed = byId('-elapsed');
  const root = document.documentElement;
  const zh = /^zh/i.test(navigator.language);
  const text = (en, cn) => (zh ? cn : en);
  const start = performance.now();
  const stages = [...panel.querySelectorAll('li')];
  const labels = zh ? ['准备资源', '安装资源', '进入游戏'] : ['Prepare', 'Install', 'Play'];
  panel.lang = zh ? 'zh-CN' : 'en';
  stages.forEach((item, index) => (item.textContent = labels[index]));
  retry.textContent = text('Retry', '重试');
  const summary = panel.querySelector('summary');
  if (summary) summary.textContent = text('Error details', '错误详情');
  let finished = false,
    lastChange = start,
    stage = -1,
    resources,
    sceneTimer;
  function show(index, heading, message, value = null) {
    if (finished || index < stage) return;
    stage = index;
    lastChange = performance.now();
    stages.forEach((item, i) => {
      item.dataset.step = i < index ? 'done' : i === index ? 'current' : 'pending';
      if (i === index) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
    if (title.textContent !== heading) title.textContent = heading;
    detail.textContent = message;
    if (value === null) meter.removeAttribute('value');
    else meter.value = value;
    percent.textContent = value === null ? '' : value + '%';
  }
  function tick() {
    const seconds = Math.floor((performance.now() - start) / 1000);
    elapsed.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    byId('-slow').hidden = performance.now() - lastChange < 30000;
  }
  const clock = setInterval(tick, 1000);
  const cleanup = () => {
    finished = true;
    clearInterval(clock);
    clearTimeout(sceneTimer);
    resources?.disconnect();
    observer.disconnect();
    window.removeEventListener('error', moduleError, true);
  };
  const failed = (runtime = false) => {
    if (finished && !runtime) return;
    cleanup();
    if (runtime && !panel.isConnected) document.body.append(panel);
    panel.dataset.state = 'failed';
    title.textContent = text(name + ' could not start', name + ' 启动失败');
    detail.textContent = text(
      'Check your connection and available storage, then retry.',
      '请检查网络和可用存储空间，然后重试。',
    );
    retry.hidden = false;
    const failure = window.__loomrealmPwa?.failure;
    // Framework recovery links are appended beneath this fullscreen panel.
    const local = document.querySelector('body > a[href$="?lr-local=1"]');
    if (local && local.href === new URL('./?lr-local=1', location.href).href) {
      local.textContent = text('Use the verified version', '使用已验证版本');
      local.style.cssText = 'display:block;margin-top:12px;color:var(--active)';
      retry.after(local);
    }
    if (failure?.includes('Close all windows') || failure?.includes('Reopen this product')) {
      detail.textContent = text('Close all game windows and reopen online to finish updating.',
        '请关闭此游戏的所有窗口，联网重开以完成更新。');
    }
    const details = panel.querySelector('details');
    if (runtime) {
      title.textContent = text('Game interrupted', '游戏已中断');
      detail.textContent = text('Re-enter the game to return to the market.', '重新进入游戏将返回市场。');
      retry.textContent = text('Re-enter game', '重新进入游戏');
      elapsed.hidden = true;
      panel.querySelector('ol').hidden = true;
    }
    if (details && failure) {
      details.hidden = false;
      details.dataset.controller = navigator.serviceWorker?.controller?.scriptURL ?? '';
      details.querySelector('p').textContent = failure;
    }
    byId('-slow').hidden = meter.hidden = percent.hidden = true;
  };
  const update = () => {
    const {
      loomrealmProduct: product,
      loomrealmPresentation: presentation,
      loomrealmRenderer: renderer,
    } = root.dataset;
    // A failed root outcome is reported as a settled session, even when
    // the worker and the transport closed cleanly. Keep the first cause.
    const pwa = window.__loomrealmPwa;
    if (product === 'settled') {
      const settled = pwa?.statuses?.findLast(s => s.status === 'settled' && s.sessionEpoch === pwa.sessionEpoch);
      const outcome = settled?.result?.outcome;
      if (outcome?.type === 'failed') {
        pwa.failure ??= outcome.error?.message || outcome.error?.code || 'Session failed';
        root.dataset.loomrealmProduct = 'failed';
        return failed(true);
      }
    }
    if (finished) {
      if (product === 'failed') failed(true);
      return;
    }
    if ([product, presentation, renderer].some(state => state === 'failed' || state === 'error')) return failed();
    // Since beta.4, "starting" also spans the SW handshake, download and OPFS
    // installation. The presentation is created only after installation selection.
    if (product !== 'ready' && !(product === 'starting' && presentation === 'ready')) return;
    resources?.disconnect();
    panel.dataset.state = 'starting';
    show(
      2,
      product === 'ready'
        ? text('Loading the map', '正在载入地图')
        : text('Starting ' + name, '正在启动游戏'),
      text('Preparing your character and the scene.', '正在准备角色和场景。'),
    );
    if (product !== 'ready' || presentation !== 'ready' || renderer !== 'installed' || sceneTimer) return;

    // A ready renderer may still be decoding the first map. Hand errors
    // straight to the in-game retry UI and never obscure it indefinitely.
    const deadline = performance.now() + 30000;
    function waitForScene() {
      if (finished) return;
      const frame = document.querySelector('ms-viewport-frame');
      const status = frame?.diagnostics?.();
      const state = status?.presentation?.state;
      if (!status?.transition && state !== 'ready' && state !== 'error' && performance.now() < deadline) {
        sceneTimer = setTimeout(waitForScene, 150);
        return;
      }
      cleanup();
      panel.remove();
      // Watch terminal product state only. Scene resource errors retain
      // their own local retry flow and do not restart the game.
      observer.observe(root, { attributes:true, attributeFilter:['data-loomrealm-product'] });
    }
    waitForScene();
  };
  const moduleError = (event) => {
    const runtimes = ['./window.js', './bootstrap.js'].map((path) => new URL(path, document.baseURI).href);
    if (runtimes.some((runtime) => event.target?.src === runtime || event.filename === runtime)) failed();
  };
  const observer = new MutationObserver(update);
  observer.observe(root, {
    attributes: true,
    attributeFilter: ['data-loomrealm-product', 'data-loomrealm-presentation', 'data-loomrealm-renderer'],
  });
  window.addEventListener('error', moduleError, true);
  retry.addEventListener('click', () => window.location.reload());
  byId('-slow').textContent = text(
    'This step is taking longer than usual. Keep this page open.',
    '当前步骤耗时较长，请保持页面打开。',
  );
  show(
    0,
    text('Checking game resources', '正在检查游戏资源'),
    text(
      'The first install may take several minutes. Keep this page open.',
      '首次安装需几分钟，请勿关闭页面。',
    ),
  );
  tick();
  if (typeof PerformanceObserver === 'function') {
    // Marks are cleared by the installer immediately. Subscribe before bootstrap.
    resources = new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        if (entry.name !== 'pwa-pack-ready') continue;
        const {completed, total, downloaded, resumed, copied} = entry.detail ?? {};
        if (!(total > 0 && completed > 0 && completed <= total)) continue;
        const mib = bytes => (bytes / 1048576).toFixed(1);
        show(1, completed === total ? text('Verifying installation', '正在确认安装') :
          text('Installing resources', '正在安装资源'),
          text('Verified ', '已校验 ') + completed + ' / ' + total +
          text(' packs · Downloaded ', ' 个资源包 · 下载 ') + mib(downloaded) +
          text(' MiB · Resumed ', ' MiB · 恢复 ') + mib(resumed) +
          text(' MiB · Copied ', ' MiB · 复用 ') + mib(copied) + ' MiB',
          Math.floor(100 * completed / total));
      }
    });
    try { resources.observe({type: 'mark'}); }
    catch { resources.disconnect(); }
  }
  update();
}

// The launch screen is self-contained so it can render before the first game request.
export function startupStatusHtml(bundle, product = 'world-travel') {
  if (!['world-travel', 'boss-battle'].includes(product)) throw new TypeError('Unknown startup product');
  const boss = product === 'boss-battle';
  const id = boss ? 'startup' : 'adventure-startup';
  const name = boss ? 'Boss Battle' : 'World Travel';
  const plan = { id, name };
  const file = boss ? 'hard-cave.webp' : 'orbis.webp';
  const screenshot = readFileSync(new URL('./screens/' + file, import.meta.url)).toString('base64');
  return `<aside id="${id}" data-map-startup data-product="${product}" data-state="preparing" aria-labelledby="${id}-title">
<style>
#${id}{--page:linear-gradient(155deg,#92d3f9,#d6f5fd 57%,#eefbff);--card:#fff;--ink:#14375b;--sub:#415f77;--muted:#566f85;--line:#dfebf4;--track:#e5f0f7;--shine:#80c9ee;--bar:#12aa83;--light:#51d99f;--percent:#08775d;--active:#1368af;--badge:#126fb8;--badge-ink:white;--done:#d1f6ea;--notice:#7c5313;--shade:#113773;--shadow:#215e8b28;--edge:#aacfe0}
#${id}[data-product=boss-battle]{--page:radial-gradient(ellipse at 50% 12%,#56273b,#291b31 54%,#15131f);--card:#2b202f;--ink:#fff7ec;--sub:#e6cddd;--muted:#c6acbc;--line:#52394b;--track:#4e3648;--shine:#c76a50;--bar:#ff733b;--light:#ffd06a;--percent:#ffbd65;--active:#ffc070;--badge:#ffb354;--badge-ink:#391b13;--done:#5d392c;--notice:#ffcc86;--shade:#200e22;--shadow:#0c041a88;--edge:#623c4b}
#${id}{position:fixed;inset:0;z-index:2147483647;box-sizing:border-box;overflow:auto;display:grid;grid-template-columns:minmax(0,1fr);place-items:center;padding:clamp(12px,4vmin,24px);background:var(--page);color:var(--ink);font:15px/1.5 system-ui,sans-serif}
#${id} .launch{width:min(100%,450px);border-radius:22px;background:var(--card);box-shadow:0 18px 55px var(--shadow),0 3px 0 var(--edge);overflow:hidden}
#${id} .landscape{display:flex;align-items:center;box-sizing:border-box;aspect-ratio:25/9;padding-left:7%;background:linear-gradient(90deg,var(--shade),transparent 61%),url(data:image/webp;base64,${screenshot}) center/cover var(--shade)}
#${id} .name{color:white;font:italic 900 clamp(25px,8vw,38px)/.93 system-ui,sans-serif;letter-spacing:-.04em;text-shadow:0 3px 1px var(--shade),0 1px 12px var(--shade)}
#${id} .body{padding:24px clamp(18px,5vw,32px) 26px}
#${id} header{display:flex;align-items:baseline;justify-content:space-between;gap:10px}
#${id} h1{margin:0;font-size:clamp(18px,4vw,22px);letter-spacing:-.02em;line-height:1.35}
#${id} strong{font-size:22px;color:var(--percent)}
#${id} progress{appearance:none;border:0;width:100%;height:14px;overflow:hidden;border-radius:7px;background:var(--track);margin:15px 0 8px}
#${id} progress::-webkit-progress-bar{background:transparent}
#${id} progress::-webkit-progress-value{background:linear-gradient(90deg,var(--bar),var(--light));border-radius:7px;transition:width .35s}
#${id} progress::-moz-progress-bar{background:var(--bar)}
#${id} progress:indeterminate{background:linear-gradient(90deg,var(--track) 30%,var(--shine) 50%,var(--track) 70%) 0 0/220% 100%;animation:adventure-wait 2.2s linear infinite}
@keyframes adventure-wait{to{background-position:-220% 0}}
@media(prefers-reduced-motion:reduce){#${id} progress:indeterminate{animation:none;background-position:50% 0}}
#${id} .meta{display:flex;gap:14px;justify-content:space-between;color:var(--sub);font-size:14px;text-wrap:pretty;font-variant-numeric:tabular-nums}
#${id} p{margin:0}
#${id} ol:not([hidden]){display:flex;justify-content:space-between;margin:22px 0 0;border-top:1px solid var(--line);padding:17px 0 0;list-style:none;counter-reset:stage;font-size:13px;font-weight:650}
#${id} li{display:flex;align-items:center;gap:5px;counter-increment:stage;color:var(--muted)}
#${id} li:before{content:counter(stage);display:grid;place-items:center;width:21px;height:21px;border-radius:50%;background:var(--track);font-size:12px}
#${id} li[data-step=current]{color:var(--active)}
#${id} li[data-step=current]:before{background:var(--badge);color:var(--badge-ink)}
#${id} li[data-step=done]:before{content:"✓";background:var(--done);color:var(--percent)}
#${id} #${id}-slow,#${id} details{margin-top:12px;color:var(--notice);font-size:13px;overflow-wrap:anywhere}
#${id} button{margin-top:16px;border:0;border-radius:10px;padding:10px 24px;color:var(--badge-ink);background:var(--badge);cursor:pointer;font:inherit}
#${id}[data-state=failed] .meta{margin-top:14px}
@media(max-height:455px){#${id}{padding-block:10px}#${id} .landscape{aspect-ratio:auto;height:clamp(80px,34vh,150px);background-position:center 62%}#${id} .name{font-size:30px}#${id} .body{padding-block:14px}#${id} ol{margin-top:12px;padding-top:12px}#${id} progress{margin:9px 0 5px}}
</style>
<div class="launch">
<div class="landscape"><div class="name">${name.replace(' ', '<br>')}</div></div>
<div class="body">
<header><h1 id="${id}-title" role="status" aria-live="polite">${name}</h1><strong id="${id}-percent"></strong></header>
<progress id="${id}-meter" max="100" aria-labelledby="${id}-title" aria-describedby="${id}-detail"></progress>
<div class="meta"><p id="${id}-detail"></p><time id="${id}-elapsed">0:00</time></div>
<ol><li></li><li></li><li></li></ol>
<p id="${id}-slow" hidden></p>
<button id="${id}-retry" type="button" hidden>Retry</button>
<details id="failure" hidden><summary>Error details</summary><p id="failure-detail"></p></details>
<noscript>JavaScript is required to start ${name}.</noscript>
</div></div></aside>
<script>(${observeStartupStatus.toString()})(${JSON.stringify(plan)});</script>`;
}
