import test from 'node:test';
import {measure} from './measure-leases.mjs';

for (const [mapId,output] of [['280030000','shared-leases'],['220080001','clock-leases']]) {
  test(mapId+' installed actions, tails and a returning scene release all six sets of leases',t=>measure(t,mapId,output));
}
