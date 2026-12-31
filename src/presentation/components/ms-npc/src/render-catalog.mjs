import {NPC_RENDER_CATALOG as victoria} from './victoria-permissions.mjs';
import {NPC_RENDER_CATALOG as base} from './permissions.mjs';
import {NPC_RENDER_CATALOG as east} from './east-permissions.mjs';
import {NPC_RENDER_CATALOG as town} from './town-permissions.mjs';
import {NPC_RENDER_CATALOG as deep} from './deep-permissions.mjs';
import {NPC_RENDER_CATALOG as factory} from './factory-permissions.mjs';
import {NPC_RENDER_CATALOG as prairie} from './prairie-permissions.mjs';
import {NPC_RENDER_CATALOG as boss} from './boss-permissions.mjs';

function combine(original, extension) {
  for(const key of Object.keys(extension)) {
    if(Object.hasOwn(original,key))throw new TypeError('Duplicate NPC render permission '+key);
  }
  return Object.freeze({...original,...extension});
}

const regions = [base, east, town, prairie, factory, deep, boss, victoria];
const merge = key => regions.map(region => region[key]).reduce(combine);

export const NPC_RENDER_CATALOG = Object.freeze({
  templates:merge('templates'),
  plans:merge('plans'),
  markerClips:base.markerClips,
});
