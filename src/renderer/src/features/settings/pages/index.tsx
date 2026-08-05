import React, { useMemo } from 'react';
import { SettingsMenuKeys } from '../../../consts/settingsData/SettingsMenuKeys';
import { SettingSubChildMenu, SettingSubMenuType } from '../types';
import { YuanPlatformShortcut } from './YuanPlatformShortcut';
import { DesktopAppShortcut } from './DesktopAppShortcut';
import { AIAgentAppConfig } from './AIAgentAppConfig';
import AIKKConfigPage from './AIKKConfig';
import { SecurityPage } from './Security';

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
      [SettingsMenuKeys.AIKKConfig]: <AIKKConfigPage />,
      [SettingsMenuKeys.Security]: <SecurityPage />,
    }[menuKey as SettingsMenuKeys.YuanPlatformShortcut];
  }, [menuKey, props]);

  if (Comp) {
    return Comp;
  }
  return <></>;
};
