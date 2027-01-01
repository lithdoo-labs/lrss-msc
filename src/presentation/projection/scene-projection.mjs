import {visualAttrs} from './visual-delta.mjs';
// Scene nodes and their JSON payloads are immutable inputs. Compare by reference
// first, including clip tables. Small regenerated records (e.g. presentation
// bindings) can also match by their immediate members without walking assets.
function sameValue(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && Object.is(a[k], b[k]));
}

const deleted = Symbol('removed member');
function difference(before, after, delta) {
  if (before === after) return;
  // A patch applied to the committed object already kept equal members by
  // reference. Compare the final values after visual clock suppression.
  let set, mayRemove = !delta;
  if (delta) {
    let first, multiple = false;
    for (const key in delta) {
      if (delta[key] === deleted) {
        mayRemove = true;
      } else if (!Object.is(before[key], after[key])) {
        if (first === undefined) first = key;
        else multiple = true;
      }
    }
    // Preserve the element's attribute delivery order even if two producers
    // supplied their patches in the opposite order.
    if (multiple) {
      set = Object.fromEntries(Object.keys(after)
        .filter(k => Object.hasOwn(delta,k) && !Object.is(before[k],after[k])).map(k => [k,after[k]]));
    } else if (first !== undefined) set = {[first]:after[first]};
  } else {
    const entries = Object.entries(after).filter(([k, v]) => !sameValue(before[k], v));
    if (entries.length) set = Object.fromEntries(entries);
  }
  const remove = mayRemove ? Object.keys(before).filter(k => !Object.hasOwn(after, k)) : undefined;
  if (set || remove?.length) return {
    ...(set && {set}), ...(remove?.length && {remove}),
  };
}

function mergeDelta(target, delta) {
  Object.assign(target, delta.set);
  for (const key of delta.remove ?? []) target[key] = deleted;
}

function applyDelta(before, delta) {
  if (!delta) return before;
  let result = before;
  for (const key of Object.keys(delta)) {
    const value = delta[key];
    if (value === deleted ? !Object.hasOwn(before, key) : sameValue(before[key], value)) continue;
    if (result === before) result = {...before};
    if (value === deleted) delete result[key];
    else Object.defineProperty(result, key, {value, enumerable: true, writable: true, configurable: true});
  }
  return result;
}

// The two products generate partial sets from several independent projections.
// Merge in producer order before comparing with the last successful frame.
function mergeSets(updates) {
  const changes = new Map();
  for (const {key, attrs, data} of updates) {
    let entry = changes.get(key);
    if (!entry) changes.set(key, entry = {});
    if (attrs) mergeDelta(entry.attrs ??= Object.create(null), attrs);
    if (data) mergeDelta(entry.data ??= Object.create(null), data);
  }
  return changes;
}

/**
 * One cache per scene owner. A failed publication must leave the previous
 * tree, key index and all data references available for a deterministic retry.
 * Reordering is local to a sibling list. New branches use fresh domain keys.
 */
export function createSceneProjection(initial, {probe = null} = {}) {
  const index = new Map();
  let root = initial, revision = 0;
  function register(node, parent) {
    if (index.has(node.key)) throw new Error('duplicate scene key ' + node.key);
    index.set(node.key, {node, parent});
    for (const child of node.children) register(child, node.key);
  }
  register(root, null);

  function prepare({children = root.children, updates = []}) {
    const stamp = revision, changes = mergeSets(updates);
    const dirty = new Set(), writes = new Map(), removed = new Set();
    const edits = [], nodes = [];
    for (const key of changes.keys()) {
      let cursor = key;
      while (cursor != null && !dirty.has(cursor)) {
        dirty.add(cursor);
        cursor = index.get(cursor)?.parent;
      }
    }

    function retire(node) {
      removed.add(node.key);
      for (const child of node.children) retire(child);
    }

    function reconcile(parent, before, after) {
      if (before === after && !dirty.has(parent)) return before;
      const reordered = before !== after && (before.length > after.length ||
        before.some((node, i) => node.key !== after[i].key));
      if (!reordered) {
        let result = before;
        for (let i = 0; i < before.length; i++) {
          const child = visit(after[i], parent, before[i]);
          if (child === before[i]) continue;
          if (result === before) result = before.slice();
          result[i] = child;
        }
        // Both products append new nodes after retained siblings.
        // Only the suffix needs key checks and right-to-left insert anchors.
        if (after.length > before.length) {
          if (result === before) result = before.slice();
          for (let i = before.length; i < after.length; i++) {
            const node = after[i];
            if ((index.get(node.key) ?? writes.get(node.key))?.parent === parent) throw new Error('duplicate scene sibling');
            result.push(visit(node, parent, undefined));
          }
          for (let i = result.length - 1; i >= before.length; i--) {
            edits.push({op: 'insert', parentKey: parent, beforeKey: result[i + 1]?.key ?? null, node: result[i]});
          }
        }
        return result;
      }
      const desired = new Set(after.map(node => node.key));
      if (desired.size !== after.length) throw new Error('duplicate scene sibling');
      const retained = [];
      for (const node of before) {
        if (desired.has(node.key)) retained.push(node.key);
        else {
          retire(node);
          edits.push({op: 'remove', key: node.key});
        }
      }
      const result = after.map(node => visit(node, parent, index.get(node.key)?.node));
      // Right-to-left makes each anchor live even for consecutive births.
      let beforeKey = null;
      for (let i = result.length - 1; i >= 0; i--) {
        const node = result[i];
        if (!index.has(node.key)) edits.push({op: 'insert', parentKey: parent, beforeKey, node});
        else if (retained.at(-1) === node.key) retained.pop();
        else {
          retained.splice(retained.lastIndexOf(node.key), 1);
          edits.push({op: 'move', parentKey: parent, beforeKey, key: node.key});
        }
        beforeKey = node.key;
      }
      return result;
    }

    function visit(node, parent, old) {
      const key = node.key;
      if (old === node && !dirty.has(key)) return old;
      if (old && (old.tag !== node.tag || index.get(key).parent !== parent)) {
        throw new Error('scene identity changed for ' + key);
      }
      const change = changes.get(key);
      changes.delete(key);
      let attrs = applyDelta(node.attrs, change?.attrs);
      const data = applyDelta(node.data, change?.data);
      let next;
      if (!old) {
        if (index.has(key) || writes.has(key)) throw new Error('duplicate scene key ' + key);
        // Reserve before descending. Children must not reuse a new ancestor's key.
        // This map belongs to the candidate and is discarded on any failure.
        writes.set(key, null);
        const nested = node.children.map(child => visit(child, key, undefined));
        next = {...node, attrs, data, children: nested};
      } else {
        const nested = reconcile(key, old.children, node.children);
        const dataDelta = difference(old.data, data, old.data === node.data ? change?.data : undefined);
        if (!dataDelta) attrs = visualAttrs(old, attrs, old.data);
        const attrDelta = difference(old.attrs, attrs, old.attrs === node.attrs ? change?.attrs : undefined);
        if (!attrDelta && !dataDelta && nested === old.children) return old;
        if (attrDelta || dataDelta) nodes.push({key, ...(attrDelta && {attrs: attrDelta}), ...(dataDelta && {data: dataDelta})});
        next = {...old, attrs: attrDelta ? attrs : old.attrs, data: dataDelta ? data : old.data, children: nested};
      }
      writes.set(key, {node: next, parent});
      return next;
    }

    const next = visit(children === root.children ? root : {...root, children}, null, root);
    if (changes.size) throw new Error('missing scene target ' + changes.keys().next().value);
    return {root: next, edits, nodes, commit() {
      if (revision !== stamp) throw new Error('stale scene projection');
      for (const key of removed) index.delete(key);
      for (const [key, entry] of writes) index.set(key, entry);
      root = next;
      revision++;
      // Report only committed transactions. A probe must never break publication.
      if (probe) probe.record(root, revision, edits, nodes);
    }};
  }
  return {prepare, get root() { return root; }, get: key => index.get(key)?.node};
}

export function publishSceneChanges(domain, {edits, nodes}) {
  if (edits.length) domain.patch({ops: [...edits, ...nodes.map(node => ({op: 'update', ...node}))]});
  else if (nodes.length) domain.update({nodes});
}
