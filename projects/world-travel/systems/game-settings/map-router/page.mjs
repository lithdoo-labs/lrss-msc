import {mapTabs} from './map-tabs.mjs';

export async function mapRouterPage({params, content, signal}) {
  if (typeof params.mapId !== 'string' || !params.mapId) throw new TypeError('Missing map ID');
  let plan = null;
  try {
    const record = await content.record('adventure', 'struct.AdventureWorldMapPlan', 'default', {signal});
    if (record.value?.version === 1) plan = record.value;
  } catch (error) {
    if (!signal.aborted) console.warn('World map plan unavailable', error);
  }

  let index = 0;
  function select(next, emit) {
    if (next < 0 || next === index) return;
    index = next;
    emit('map.selected', {selected: mapTabs[index].id});
  }

  return {
    tag: 'wt-map-router',
    data: {tabs: mapTabs, selected: mapTabs[index].id, mapId: params.mapId, plan},
    onInput({action, button, repeat}, emit) {
      if (action !== 'down' || repeat) return;
      if (button === 'east') return {key: 'cancel'};
      if (button === 'leftBumper') select((index + mapTabs.length - 1) % mapTabs.length, emit);
      if (button === 'rightBumper') select((index + 1) % mapTabs.length, emit);
    },
    onEvent({name, data}, emit) {
      if (name === 'settings.cancel') return {key: 'cancel'};
      if (name === 'map.select') select(mapTabs.findIndex(tab => tab.id === data?.id), emit);
    },
  };
}
