// Optional diagnostic run, separate from sampleCombatFrames. One browser clock
// for input and presentation. elapsed-ms on the composite mist is simulation age.
export function sampleAreaFrames(durationMs = 60000) {
  if (!Number.isFinite(durationMs) || durationMs < 1000 || durationMs > 120000) throw Error('invalid area window');
  const scene = document.querySelector('ms-scene-view'), map = scene?._data?.mapId;
  if (!map || !document.hasFocus()) throw Error('no foreground field');
  const start = performance.now(), frames = [], effects = [];
  let next = 0;
  return new Promise((resolve,reject)=>{
    function tick() {
      if (document.visibilityState !== 'visible' || !document.hasFocus() ||
          scene._data.mapId !== map || !scene.isConnected) return reject(Error('area sample interrupted'));
      const t = performance.now()-start;
      const actor = document.querySelector('ms-world-item > ms-avatar')?.parentElement;
      if (!actor) return reject(Error('missing avatar'));
      const x = Number(actor.getAttribute('world-x')), y = Number(actor.getAttribute('world-y'));
      const east = [...navigator.getGamepads()].some(p=>p?.buttons[1]?.pressed);
      let flash = 0, age = null, misplaced = 0;
      const totals = {};
      for (const node of document.querySelectorAll('ms-effect[visible=true]')) {
        const key = node._data?.clip.frames[0].resource.key;
        if (!key?.startsWith('skill/')) continue;
        if (key.startsWith('skill/Teleport/')) {
          flash++;
          if (+node.getAttribute('world-x')!==x || +node.getAttribute('world-y')!==y) misplaced++;
        }
        if (node._data.clip.particles?.mist) age = +node.getAttribute('elapsed-ms');
        if (t < next) continue;
        const group = key.split('/').slice(1,3).join('/');
        const row = totals[group] ??= {visible:0,draws:0,resizes:0,requests:0,opacityChanges:0,
          sprites:0,canvasPixels:0};
        const diag = node.diagnostics();
        row.visible++;
        row.draws += diag.draws;
        row.resizes += diag.resizes;
        row.requests += diag.paintRequests;
        row.opacityChanges += diag.opacityChanges;
        row.sprites += node._data.clip.particles?.sprites.length ??
          (JSON.parse(node.getAttribute('instances') || '[]').length || 1);
        row.canvasPixels += node._canvas.width * node._canvas.height;
      }
      frames.push({t,x,y,east,flash,misplaced,age});
      if (t >= next) {
        effects.push({t,totals});
        next = t + 200;
      }
      if (t < durationMs) requestAnimationFrame(tick);
      else resolve({map,frames,effects});
    }
    requestAnimationFrame(tick);
  });
}

// Only report delay when the complete sequence matches, in order. A missing
// input or a jump with no matching button must not shift subsequent samples.
export function summarizeAreaFrames({frames}) {
  const presses = [], jumps = [], flashes = [];
  let first, last;
  for (let i=0; i<frames.length; i++) {
    const row = frames[i], prev = frames[i-1];
    if (row.east && !prev?.east) presses.push(row.t);
    if (prev && Math.abs(row.x-prev.x)>120) jumps.push({t:row.t,dx:row.x-prev.x});
    if (row.flash && !prev?.flash) flashes.push(row.t);
    if (row.age !== null) {
      first ??= row;
      last = row;
    }
  }
  const aligns = (t,i)=>t>=presses[i] && t<(presses[i+1] ?? Infinity);
  const matched = presses.length>0 && jumps.length===presses.length && jumps.every(({t},i)=>aligns(t,i));
  const matchedFlashes = matched && flashes.length===presses.length && flashes.every(aligns);
  const delays = matched ? jumps.map(({t},i)=>t-presses[i]) : [];
  const ordered = delays.slice().sort((a,b)=>a-b);
  return {presses,jumps,flashes,matched,matchedFlashes,delays,p95:ordered[Math.floor(.95*ordered.length)] ?? null,
    badFlash:frames.filter(f=>f.misplaced || f.flash>1).length,
    mist:first && {wallMs:last.t-first.t, simulationMs:last.age-first.age}};
}
