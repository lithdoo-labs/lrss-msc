// Positive WZ z0/z1, zero rotation. Gr2D 5040B72B computes two integer
// rectangles. Shape2D 51408125 interpolates each component independently.
// See docs/acceptance/evidence/crossbow/gr2d.md for the flip correction.
export function frameZoom(clip, index, mirror) {
  const span = clip.zoom?.[index];
  if (!span) return null;
  const {width:w,height:h,origin:[ox,oy],durationMs} = clip.frames[index];
  let start = 0;
  for (let i = 0; i < index; i++) start += clip.frames[i].durationMs;
  const endpoint = z => ({
    x: -ox - Math.trunc((z-100)*w/200) + (mirror ? Math.trunc((2*ox-w)*(100-z)/100) : 0),
    y: -oy - Math.trunc((z-100)*h/200),
    width: Math.trunc(w*z/100), height: Math.trunc(h*z/100),
  });
  const a = endpoint(span.z0), b = endpoint(span.z1);
  return elapsed => {
    const age = Math.max(0,Math.min(durationMs,elapsed-start));
    const mix = (from,to) => from + Math.trunc((to-from)*age/durationMs);
    const width = mix(a.width,b.width);
    const left = mix(a.x,b.x) + (mirror ? 2*Math.trunc(ox*width/w)-width : 0);
    return {left,top:mix(a.y,b.y),width,height:mix(a.height,b.height)};
  };
}
