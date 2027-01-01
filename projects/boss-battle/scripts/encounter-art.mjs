import assert from 'node:assert/strict';
import {footholdYAtX} from '../../../src/simulation/movement/foothold-collision-plan.mjs';

export function catalogOf(data) {
  const catalog = new Map();
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (value.key && value.sha256) {
      const prior = catalog.get(value.key);
      if (prior) assert.equal(value.sha256,prior.sha256);
      catalog.set(value.key,value);
    } else Object.values(value).forEach(visit);
  }
  visit(data);
  return catalog;
}

export function effectColumns(segments,patrol,lt,rb,step,bySegment=false) {
  // Count independent jitter choices for every possible (rounded) cast X.
  // Dynamic altar rows reserve both segments at a seam. Static pools count heights.
  const jitter = Math.floor(step/3), heights = new Map();
  for (let column=patrol.left+lt[0];column<patrol.right+rb[0]+jitter;column++) {
    const levels = segments.map(s=>footholdYAtX(s,column)).filter(v=>v!==null);
    heights.set(column,bySegment ? levels.length : new Set(levels).size);
  }
  let capacity = 0;
  for (let origin=patrol.left;origin<=patrol.right;origin++) {
    let count = 0;
    for (let dx=lt[0];dx<rb[0];dx+=step) {
      let maximum = 0;
      for (let j=0;j<jitter;j++) maximum = Math.max(maximum,heights.get(origin+dx+j));
      count+=maximum;
    }
    capacity = Math.max(capacity,count);
  }
  return {lt,rb,step,jitter,capacity,...(bySegment && {bySegment:true})};
}
