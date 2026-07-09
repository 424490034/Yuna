// info 本地服务全局共享参数
import React, { useContext, ReactNode } from 'react';
import { SettingSubChildMenu, SettingSubMenuType } from '../types';

type SettingConfigProviderProps = {
  childMenu: SettingSubChildMenu;
  children: ReactNode;
  updating: boolean;
  onSetPage: (data: string) => void;
  onWallAndTheme: (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => void;
  onSetUpdating: (data: boolean) => void;
  onSetupModalOpen: (data: boolean) => void;
  onToChildMenu: (
    childMenu: SettingSubChildMenu,
    menu: SettingSubMenuType
  ) => void;
};

type SettingConfig = {
  updating: boolean;
  childMenu: SettingSubChildMenu;
  onSetPage: (data: string) => void;
  onWallAndTheme: (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => void;
  onSetUpdating: (data: boolean) => void;
  onSetupModalOpen: (data: boolean) => void;
  onToChildMenu: (
    childMenu: SettingSubChildMenu,
    menu: SettingSubMenuType
  ) => void;
};

const InitialUseSettingConfig: SettingConfig = {
  updating: false,
  childMenu: {} as SettingSubChildMenu,
  onToChildMenu: () => undefined,
  onSetupModalOpen: () => undefined,
  onSetUpdating: () => undefined,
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
