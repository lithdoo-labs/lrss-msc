// Read the rendered UI page and its crop, independently of the skill's own
// prepare / keydown tracks. Both products must show just one bar on the actor.
export function chargeBar(page,name,phase='visible') {
  return page.waitForFunction(({name,phase})=>{
    const bars = [...document.querySelectorAll('ms-effect[visible=true]')].filter(e=>
      e._data?.clip?.frames[0].resource.key.startsWith('skill/ui/KeyDownBar'));
    if (phase==='hidden') return !bars.length;
    if (bars.length!==1) return false;
    const bar = bars[0], index = Number(bar.getAttribute('frame-index'));
    const frame = bar._data.clip.frames[index];
    const player = document.querySelector('ms-world-item > ms-avatar,ms-world-item > ms-morph')?.parentElement;
    return bar.dataset.renderState==='ready' && frame?.resource.key==='skill/ui/'+name &&
      frame.sourceY===index*12 && (phase!=='full' || index===67) && bar.getAttribute('facing')==='left' &&
      ['world-x','world-y'].every(key=>bar.getAttribute(key)===player?.getAttribute(key));
  },{name,phase},{timeout:5500});
}
