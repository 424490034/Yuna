import { SettingsMenu } from '../../features/settings/types';
import { Apps } from './Apps';
import { Personalisation } from './Personalisation';
import { System } from './System';
import { WindowsUpdate } from './WindowsUpdate';

const SettingsData: SettingsMenu = {
  System,
  Personalisation: Personalisation,
  Apps,
  'Windows Update': WindowsUpdate,
};

export default SettingsData;
