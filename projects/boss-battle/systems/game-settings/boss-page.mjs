import {formPage} from '../../../shared/game-settings/form-page.mjs';
import {panelFields, settings} from './settings.mjs';

export const bossPage = formPage(settings, {
  title: 'BOSS 配置',
  panelFields: ({zakum}) => panelFields(zakum),
});
