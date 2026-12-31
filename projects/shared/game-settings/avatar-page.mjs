import {formPage} from './form-page.mjs';

async function loadAvatarPreview(settings, content, signal) {
  try {
    const record = await content.record('adventure', settings.namespace, 'preview', {signal});
    return record.value;
  } catch (error) {
    if (!signal?.aborted) console.warn('Loadout preview unavailable', error);
    return null;
  }
}

export function avatarPage(settings) {
  return formPage(settings, {
    title: '角色配置',
    panelFields: () => settings.avatarFields,
    loadPreview: loadAvatarPreview,
  });
}
