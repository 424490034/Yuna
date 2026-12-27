import React, { useMemo } from 'react';
import { SettingsMenuKeys } from '../../../consts/settingsData/SettingsMenuKeys';
import { SettingSubChildMenu, SettingSubMenuType } from '../types';
import { YuanPlatformShortcut } from './YuanPlatformShortcut';
import { DesktopAppShortcut } from './DesktopAppShortcut';
import { AIAgentAppConfig } from './AIAgentAppConfig';
import { SecurityPage } from './Security';
import { ApplicationSettingsPage } from './ApplicationSettings';
import { SystemUpdatePage } from './SystemUpdate';

export type SettingsPagesCompProps<T = string | Record<string, unknown>> = {
  menuKey: SettingsMenuKeys;
  menu: SettingSubMenuType<T>;
  onToChildMenu: (
    childMenu: SettingSubChildMenu,
    menu: SettingSubMenuType,
  ) => void;
};

export const SettingsPagesComp = (props: SettingsPagesCompProps) => {
  const { menuKey } = props;

  const Comp = useMemo(() => {
    return {
      [SettingsMenuKeys.YuanPlatformShortcut]: (
        <YuanPlatformShortcut {...props} />
      ),
      [SettingsMenuKeys.DesktopAppShortcut]: <DesktopAppShortcut {...props} />,
      [SettingsMenuKeys.YuanPlatformAIAgentConfig]: <AIAgentAppConfig />,
      [SettingsMenuKeys.Security]: <SecurityPage />,
      [SettingsMenuKeys.ApplicationSettings]: <ApplicationSettingsPage />,
      [SettingsMenuKeys.SystemUpdate]: <SystemUpdatePage />,
    }[menuKey as SettingsMenuKeys.YuanPlatformShortcut];
  }, [menuKey, props]);

  if (Comp) {
    return Comp;
  }
  return <></>;
};
