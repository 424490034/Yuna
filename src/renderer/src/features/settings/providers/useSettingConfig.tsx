// info 本地服务全局共享参数
import React, { useContext, ReactNode } from 'react';
import { SettingSubChildMenu, SettingSubMenuType } from '../types';

type SettingConfigProviderProps = {
  childMenu: SettingSubChildMenu;
  children: ReactNode;
  onSetPage: (data: string) => void;
  onWallAndTheme: (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => void;
  onToChildMenu: (
    childMenu: SettingSubChildMenu,
    menu: SettingSubMenuType,
  ) => void;
};

type SettingConfig = {
  childMenu: SettingSubChildMenu;
  onSetPage: (data: string) => void;
  onWallAndTheme: (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => void;
  onToChildMenu: (
    childMenu: SettingSubChildMenu,
    menu: SettingSubMenuType,
  ) => void;
};

const InitialUseSettingConfig: SettingConfig = {
  childMenu: {} as SettingSubChildMenu,
  onToChildMenu: () => undefined,
  onWallAndTheme: () => undefined,
  onSetPage: () => undefined,
};

const SettingConfigContext = React.createContext(InitialUseSettingConfig);

export const SettingConfigProvider = ({
  children,
  ...rest
}: SettingConfigProviderProps) => {
  return (
    <SettingConfigContext.Provider
      value={{
        ...rest,
      }}
    >
      {children}
    </SettingConfigContext.Provider>
  );
};

export const useSettingConfigContext = () => useContext(SettingConfigContext);
