import { SettingsMenu } from '../../features/settings/types';
import { Accessibility } from './Accessibility';
import { Accounts } from './Accounts';
import { Apps } from './Apps';
import { BluetoothAndDevices } from './BluetoothAndDevices';
import { NetworksAndInternet } from './NetworksAndInternet';
import { Personalisation } from './Personalisation';
import { PrivacyAndSecurity } from './PrivacyAndSecurity';
import { System } from './System';
import { TimeLanguage } from './TimeLanguage';
import { WindowsUpdate } from './WindowsUpdate';

const SettingsData: SettingsMenu = {
  System,
  'Bluetooth & devices': BluetoothAndDevices,
  'Network & internet': NetworksAndInternet,
  Personalisation: Personalisation,
  Apps,
  Accounts,
  'Time & language': TimeLanguage,
  Accessibility,
  'Privacy & security': PrivacyAndSecurity,
  'Windows Update': WindowsUpdate,
};

export default SettingsData;
