import test from 'node:test';
import {measure} from './measure-leases.mjs';
for (const side of ['right','left']) {
  test(side+' Pianus peak pair and market handoff, six loadouts',t=>
    measure(t,'230040420','pianus/'+side+'/leases','../.work/pianus/'+side+'/'));
}
