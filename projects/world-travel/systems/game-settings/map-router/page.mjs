import {mapTabs as defaults, allMapTabs} from './map-tabs.mjs';
import {createWorldMapNavigation, initialTabIndex} from './world-map-navigation.mjs';
import {createMapHold} from './world-map-hold.mjs';

export async function mapRouterPage({params, content, signal, complete}) {
  if (typeof params.mapId !== 'string' || !params.mapId) throw new TypeError('Missing map ID');
  let plan = null;
  try {
    const record = await content.record('adventure', 'struct.AdventureWorldMapPlan', 'default', {signal});
    if ([1, 2].includes(record.value?.version)) plan = record.value;
  } catch (error) {
    if (!signal.aborted) console.warn('World map plan unavailable', error);
  }

  const mapTabs = plan?.regions ? allMapTabs.filter((tab, i) =>
    i < defaults.length || plan.regions[tab.id]?.spots.length) : defaults;
  let index = initialTabIndex(plan, params.mapId, mapTabs), revision = 0, ready = false;
  const navigation = createWorldMapNavigation(plan, params.mapId);
  const hold = createMapHold({signal});
  function region() {
    const selected = mapTabs[index].id;
    return {selected, revision, cursor: navigation.enter(selected)};
  }
  function select(next, emit) {
    if (next < 0 || next === index) return;
    hold.cancel();
    ready = false;
    index = next;
    revision++;
    emit('map.selected', region());
  }

  function begin(emit) {
    const point = navigation.selection();
    const kind = point?.action?.kind;
    const enabled = ready && !point?.here && (kind === 'region' || kind === 'field');
    const current = revision;
    hold.start(duration => emit('map.hold', {duration}), enabled ? () => {
      if (!ready || revision !== current || point.spotId !== navigation.selection()?.spotId) return;
      if (kind === 'region') select(mapTabs.findIndex(tab => tab.id === point.action.targetRegionId), emit);
      else complete({key: 'travel', regionId: mapTabs[index].id, spotId: point.spotId});
    } : null);
  }

  return {
    tag: 'wt-map-router',
    data: {tabs: mapTabs, ...region(), mapId: params.mapId, plan},
    onState({down}) { hold.state(down.includes('south')); },
    onInput({action, button, repeat}, emit) {
      if (action === 'up' && button === 'south') hold.state(false);
      if (action !== 'down' || repeat) return;
      if (button === 'east') return {key: 'cancel'};
      if (button === 'south') begin(emit);
      if (button === 'leftBumper') select((index + mapTabs.length - 1) % mapTabs.length, emit);
      if (button === 'rightBumper') select((index + 1) % mapTabs.length, emit);
      if (ready && navigation.move(button)) {
        hold.cancel();
        emit('map.cursor', navigation.selection());
      }
    },
    onEvent({name, data}, emit) {
      if (name === 'settings.cancel') return {key: 'cancel'};
      if (name === 'map.visibility' && data?.revision === revision && data.id === mapTabs[index].id) {
        ready = data.ready === true;
        if (!ready) hold.cancel();
        else if (Number.isSafeInteger(data.request)) emit('map.ready', {request: data.request});
      }
      if (name === 'map.select') select(mapTabs.findIndex(tab => tab.id === data?.id), emit);
    },
  };
}
