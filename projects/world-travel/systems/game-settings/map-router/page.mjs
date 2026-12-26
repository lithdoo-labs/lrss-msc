import {mapTabs} from './map-tabs.mjs';

export function mapRouterPage({params}) {
  if (typeof params.mapId !== 'string' || !params.mapId) throw new TypeError('Missing map ID');
  let index = 0;
  function select(next, emit) {
    if (next < 0 || next === index) return;
    index = next;
    emit('map.selected', {selected: mapTabs[index].id});
  }

  return {
    tag: 'wt-map-router',
    data: {tabs: mapTabs, selected: mapTabs[index].id},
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
