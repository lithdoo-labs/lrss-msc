// GMS062 00861b8b inserts the footholds in archive order. 004cd508 walks
// children in slot order. Flatten once: filtering the leaves for an X/Y
// interval then gives the same order as pruning non-intersecting subtrees.
// Walls participate in insertion even though 00861498 cannot stand on them.
const orders = new WeakMap();
const union = (a,b) => [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])];
const bounds = entries => entries.map(e=>e.box).reduce(union);
const area = b => (b[2]-b[0])*(b[3]-b[1]);
const margin = b => b[2]-b[0]+b[3]-b[1];
const overlap = (a,b) => Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0])) *
  Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));
const center = (b,axis) => Math.trunc((b[axis]+b[axis+2])/2);

// The five-slot exchange loops are not stable for ties (00862562, 008628a4).
function ordered(entries,compare) {
  const items=entries.slice();
  for (let i=0;i<items.length-1;i++) for (let j=i+1;j<items.length;j++) {
    if (compare(items[i],items[j])>0) [items[i],items[j]]=[items[j],items[i]];
  }
  return items;
}

function choose(node,box) {
  // 00862118 minimises extra overlap immediately above the leaves. At a tie
  // 00862203..206 keeps the LARGER area increase. Higher levels use area.
  let best, first=Infinity, second=Infinity;
  for (const child of node.entries) {
    const enlarged=union(child.box,box);
    const increase=area(enlarged)-area(child.box);
    let a=increase, b=area(enlarged);
    if (node.level===1) {
      a=0;
      for (const other of node.entries) if (child!==other)
        a+=overlap(enlarged,other.box)-overlap(child.box,other.box);
      b=-increase;
    }
    if (a<first || (a===first && b<second)) {
      best=child;
      first=a;
      second=b;
    }
  }
  return best;
}

function partition(entries,axis) {
  const sorted=ordered(entries,({box:a},{box:b})=>a[axis]-b[axis] || a[axis+2]-b[axis+2]);
  let sum=0, cut, leastOverlap=Infinity, leastArea=Infinity;
  for (const i of [2,3]) {
    const left=bounds(sorted.slice(0,i)), right=bounds(sorted.slice(i));
    const common=overlap(left,right), total=area(left)+area(right);
    sum+=margin(left)+margin(right);
    if (common<leastOverlap || (common===leastOverlap && total<leastArea)) {
      cut=i;
      leastOverlap=common;
      leastArea=total;
    }
  }
  return {sum,sorted,cut};
}

function split(node) {
  // 008624da chooses Y if the margin sums match.
  const x=partition(node.entries,0), y=partition(node.entries,1);
  const {sorted,cut}=x.sum<y.sum?x:y;
  node.entries=sorted.slice(0,cut);
  node.box=bounds(node.entries);
  const entries=sorted.slice(cut);
  return {entries,level:node.level,box:bounds(entries)};
}

function takeOutliers(node) {
  const distance = ({box}) => (center(box,0)-center(node.box,0))**2 + (center(box,1)-center(node.box,1))**2;
  const pair=ordered(node.entries,(a,b)=>distance(b)-distance(a)).slice(0,2);
  for (const item of pair) {
    const i=node.entries.indexOf(item);
    const last=node.entries.pop();
    if (last!==item) node.entries[i]=last;
  }
  node.box=bounds(node.entries);
  return pair.reverse();
}

export function mobFootholdOrder(segments) {
  if (segments.length<=4) return segments;
  if (orders.has(segments)) return orders.get(segments);
  let root={entries:[],level:0};
  function insert(item,level,reinserted) {
    const parents=[];
    let node=root;
    while (node.level>level) {
      parents.push(node);
      node=choose(node,item.box);
    }
    node.entries.push(item);
    node.box=bounds(node.entries);
    for (;;) {
      if (node.entries.length<=4) {
        for (const ancestor of parents.reverse()) ancestor.box=bounds(ancestor.entries);
        return;
      }
      // 008622bb / 008628a4: reinsert twice, nearer of the two first,
      // only on the first non-root overflow at each level per insertion.
      if (node!==root && !reinserted.has(node.level)) {
        reinserted.add(node.level);
        const pair=takeOutliers(node);
        for (const ancestor of parents.reverse()) ancestor.box=bounds(ancestor.entries);
        for (const entry of pair) insert(entry,node.level,reinserted);
        return;
      }
      const sibling=split(node);
      if (node===root) {
        root={entries:[node,sibling],level:node.level+1,box:union(node.box,sibling.box)};
        return;
      }
      node=parents.pop();
      node.entries.push(sibling);
      node.box=bounds(node.entries);
    }
  }
  for (const s of segments) {
    const box=[Math.min(s.x1,s.x2),Math.min(s.y1,s.y2),Math.max(s.x1,s.x2),Math.max(s.y1,s.y2)];
    insert({box,segment:s},0,new Set());
  }
  const leaves=[];
  function visit(node) {
    if (node.level===0) for (const entry of node.entries) leaves.push(entry.segment);
    else for (const child of node.entries) visit(child);
  }
  visit(root);
  if (Object.isFrozen(segments)) orders.set(segments,Object.freeze(leaves));
  return leaves;
}
