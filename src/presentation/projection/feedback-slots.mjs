import { damageNumberMotion } from '../components/ms-skill-visual/src/damage-number-contract.mjs';

// Both hosts visit rows newest first. Compute clearance using the actual painted
// height. Only BB snaps the shifted anchor to integer world coordinates.
export function stackedNumberY(tops, target, y, bounds, age, snap = false) {
  if (!target) return y;
  const rise = damageNumberMotion(age).offsetY, below = tops.get(target);
  if (below !== undefined) {
    const limit = below - 3 - bounds.top - bounds.height - rise;
    y = Math.min(y, snap ? Math.floor(limit) : limit);
  }
  tops.set(target, y + bounds.top + rise);
  return y;
}

// A scene owns its render hosts. Slots are grown only to the observed peak,
// never reserved for every possible target. Keep logical event identities in
// data.presentation, not in the reusable element keys.
export function createFeedbackSlots(epoch) {
  let live = [], revision = 0;
  return function prepare(nodes, dynamics) {
    if (nodes.length !== dynamics.length) throw new Error('feedback/order count mismatch');
    const stamp = revision, occupied = new Set(nodes.map(n => n.key));
    if (occupied.size !== nodes.length) throw new Error('duplicate feedback identity');
    const index = new Map(live.map((slot, i) => [slot.identity, i]));
    const spare = new Map();
    for (let i = live.length - 1; i >= 0; i--) {
      const slot = live[i];
      if (occupied.has(slot.identity)) continue;
      if (!spare.has(slot.node.tag)) spare.set(slot.node.tag, []);
      spare.get(slot.node.tag).push(i);
    }
    const next = new Array(live.length);
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i], identity = node.key;
      if (identity !== dynamics[i].key) throw new Error('feedback/order identity mismatch');
      const at = index.get(identity) ?? spare.get(node.tag)?.pop() ?? next.length;
      const previous = live[at];
      if (previous && previous.node.tag !== node.tag) throw new Error('feedback slot changed type');
      const key = previous?.node.key ?? 'msc:feedback:' + epoch + ':' + at;
      next[at] = {identity, node:{...node,key}, dynamic:{...dynamics[i],key}};
    }
    for (let i = 0; i < live.length; i++) {
      if (next[i]) continue;
      const old = live[i], node = old.node;
      // Dormant hosts have a unique rank outside all active world intervals.
      // Their hidden clip cannot affect the order of a live target.
      next[i] = old.identity === null ? old : {
        identity:null,
        node:{...node,attrs:{...node.attrs,visible:'false'}},
        dynamic:{key:node.key, orderKey:{partition:1,primary:Number.MAX_SAFE_INTEGER,lane:1,
          sourceOrder:i,kindOrder:1,stableOwnerId:node.key,attachmentOrder:0,effectOrder:[0,0]}}
      };
    }
    return {nodes:next.map(s=>s.node), dynamics:next.map(s=>s.dynamic), commit() {
      if (stamp !== revision) throw new Error('stale feedback slots');
      live = next;
      revision++;
    }};
  };
}
