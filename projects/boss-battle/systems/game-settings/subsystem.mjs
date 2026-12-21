import {createSettingsSubsystem} from '../../../../src/presentation/settings/subsystem.mjs';
import {settings, panelFields} from './settings.mjs';

export default createSettingsSubsystem(settings, ({zakum}) => panelFields(zakum));
