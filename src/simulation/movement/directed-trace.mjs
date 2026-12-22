// 0086156F. Callers must supply already eligible segments. The original
// actor filter and final conversion to integral coordinates are unresolved.
function side(s,x,y) {
  return (s.x2-s.x1)*(y-s.y1) - (s.y2-s.y1)*(x-s.x1);
}

// 007F393E tests the outgoing point against the two incident edges.
function crossesVertex(a,b,end) {
  if (!a || !b || a.x2 !== b.x1 || a.y2 !== b.y1) return false;
  const first = side(a,end.x,end.y) > 0, second = side(b,end.x,end.y) > 0;
  return side(a,b.x2,b.y2) > 0 ? first && second : first || second;
}

export function directedTrace(start,end,segments) {
  const line = {x1:start.x,y1:start.y,x2:end.x,y2:end.y};
  let fraction = Infinity;
  for (const s of segments) {
    const a = side(s,start.x,start.y), b = side(s,end.x,end.y);
    if (a > 0 || b < 0 || a === b) continue;
    const u = side(line,s.x1,s.y1), v = side(line,s.x2,s.y2);
    if (u*v > 0) continue;
    if (!u && !crossesVertex(segments.find(t=>t.id===s.prev),s,end)) continue;
    if (!v && !crossesVertex(s,segments.find(t=>t.id===s.next),end)) continue;
    fraction = Math.min(fraction,a/(a-b));
  }
  const clipped = Number.isFinite(fraction);
  return {start, intended:end, clipped, end:clipped ? {
    x:start.x + fraction*(end.x-start.x), y:start.y + fraction*(end.y-start.y),
  } : end};
}
