import {validFieldValues} from './avatar-settings.mjs';

const navigation = new Set(['up', 'down', 'left', 'right', 'start']);

export function formPage(settings, {title, panelFields, loadPreview}) {
  return async ({params, content, signal}) => {
    const {market, values, active} = params;
    if (typeof market !== 'boolean' || !settings.validSettings(values) || !settings.validSettings(active)) {
      throw new TypeError('Invalid settings snapshot');
    }
    // Other pages can have saved changes that are not yet active outside the market.
    const saved = {...values};
    const fields = panelFields(params);
    const pick = source => Object.fromEntries(fields.map(({key}) => [key, source[key]]));
    const data = {title, market, fields, values: pick(saved), active: pick(active)};
    if (loadPreview) data.loadouts = await loadPreview(settings, content, signal);

    return {
      tag: settings.tag,
      data,
      onEvent({name, data}) {
        if (name === 'settings.cancel') return {key: 'cancel'};
        if (name !== 'settings.save' || !validFieldValues(fields, data?.values)) return;
        const merged = {...saved, ...data.values};
        if (settings.validSettings(merged)) return {key: 'save', values: merged};
      },
      onInput({button, action, repeat}, emit) {
        if (action === 'down' && !repeat && navigation.has(button)) emit('navigate', {button});
      },
    };
  };
}
