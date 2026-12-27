const navigation = new Set(['up', 'down', 'left', 'right', 'start']);

export function gameSettingPage(settings, panelFields = () => settings.fields) {
  const valid = values => values !== null && typeof values === 'object' && !Array.isArray(values)
    && settings.validSettings(values);

  return async ({params, content, signal}) => {
    const {market, values, active} = params;
    if (typeof market !== 'boolean' || !valid(values) || !valid(active)) {
      throw new TypeError('Invalid settings snapshot');
    }
    const fields = panelFields(params);
    let loadouts = null;
    try {
      const record = await content.record('adventure', settings.namespace, 'preview', {signal});
      loadouts = record.value;
    } catch (error) {
      if (!signal.aborted) console.warn('Loadout preview unavailable', error);
    }

    return {
      tag: settings.tag,
      data: {market, values, active, fields, loadouts},
      onEvent({name, data}) {
        if (name === 'settings.cancel') return {key: 'cancel'};
        if (name === 'settings.save' && valid(data?.values)) return {key: 'save', values: data.values};
      },
      onInput({button, action, repeat}, emit) {
        if (action === 'down' && !repeat && navigation.has(button)) emit('navigate', {button});
      },
    };
  };
}
