import test from 'node:test';
import {measure} from './measure-leases.mjs';

test('Pianus overlaps both casters and both candidates and releases both tails',async t=>{
  await measure(t,'230040420','pair-leases');
});
