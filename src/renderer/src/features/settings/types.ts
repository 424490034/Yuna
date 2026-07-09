import { IIconProps } from '@icon-park/react/lib/runtime';
import { SettingsMenuKeys } from '../../consts/settingsData/SettingsMenuKeys';

export type SettingSubMenuType<T = string | Record<string, unknown>> = {
  type: string;
  name?: string;
  desc?: string;
  icon?: string | React.FunctionComponent<IIconProps>;
  menuKey?: SettingsMenuKeys;
  childMenu?: SettingSubMenuType[];
  params?: T;
};

export type SettingsMenu = {
  [name: string]: SettingSubMenuType[];
};

export type SettingSubChildMenu = {
  name: string[];
  menuKey: SettingsMenuKeys[];
  childMenu?: SettingSubMenuType[] | false;
};
