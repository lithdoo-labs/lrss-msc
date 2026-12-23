// Explicit opt-in. No per-frame JSON encoding or tree references retained.
export function createProjectionProbe(capacity = 256) {
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 4096) throw new RangeError('probe capacity');
  const rows = Array.from({length:capacity}, () => new Float64Array(16));
  // One probe per scene. A harness can add wire/consumer observations by
  // revision without copying patches or mixing the two clocks. -1 means unknown.
  let count = 0;
  function annotate(revision, offset, values) {
    if (!Number.isSafeInteger(revision) || revision <= Math.max(0, count - capacity) || revision > count) return false;
    const row = rows[(revision - 1) % capacity];
    if (row[1] !== revision || !values.every(Number.isFinite)) return false;
    row.set(values, offset);
    return true;
  }
  return {
    record(root, revision, edits, nodes) {
      const row = rows[count++ % capacity];
      row.fill(0, 0, 8);
      row.fill(-1, 8);
      row[0] = Number(root.data?.mapId) || 0;
      row[1] = revision;
      row[2] = edits.length + nodes.length;
      for (const edit of edits) {
        if (edit.op === 'insert') row[3]++;
        if (edit.op === 'remove') row[4]++;
      }
      for (const patch of nodes) {
        if (patch.data) row[5]++;
        for (const key in patch.attrs?.set) {
          row[6]++;
          if (key === 'stack-rank') row[7]++;
        }
      }
    },
    published(revision, {step, bytes, workerTime}) {
      return annotate(revision, 8, [step, bytes, workerTime]);
    },
    presented(revision, {received, applied, visible, retained, released}) {
      return annotate(revision, 11, [received, applied, visible, retained, released]);
    },
    snapshot() {
      const n = Math.min(count, capacity);
      return Array.from({length:n}, (_, i) => Array.from(rows[(count - n + i) % capacity]));
    }
  };
}
