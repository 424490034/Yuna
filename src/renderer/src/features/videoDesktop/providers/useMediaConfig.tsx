// info 本地服务全局共享参数
import React, { useContext, ReactNode, useState, useCallback } from 'react';
import { ResourcesType } from '../pages/MediaConfig/consts/resourcesType';
import { useDesktopMenuConfigContext } from './useMenuConfig';
import { DesktopMenuKey } from '../consts/desktopMenu';

type UseDesktopMediaConfigProviderProps = {
  children: ReactNode;
};

type ParamsType = Record<string, unknown>;

type DesktopMediaConfig = {
  mediaConfigTab: ResourcesType;
  params: ParamsType;
  handleUpdateResources: (
    data: ResourcesType,
    config?: RestChildTabProps
  ) => void;
};

type RestChildTabProps = {
  params?: ParamsType;
};

const InitialUseDesktopMediaConfig: DesktopMediaConfig = {
  mediaConfigTab: ResourcesType.All,
  handleUpdateResources: () => undefined,
  params: {} as ParamsType,
};

const DesktopMediaConfigContext = React.createContext(
  InitialUseDesktopMediaConfig
);

export const DesktopMediaConfigProvider = ({
  children,
}: UseDesktopMediaConfigProviderProps) => {
  const { desktopMenuKey, handleEditDesktopMenu } =
    useDesktopMenuConfigContext();

  const [mediaConfigTab, setResources] = useState<ResourcesType>(
    ResourcesType.All
  );

  const [params, setParams] = useState<ParamsType>({});

  const handleUpdateResources = useCallback(
    (data: ResourcesType, { params }: RestChildTabProps = {}) => {
      if (desktopMenuKey !== DesktopMenuKey.MediaConfig) {
        handleEditDesktopMenu(DesktopMenuKey.MediaConfig);
        setTimeout(() => {
          if (params) setParams(params);
          setResources(data);
        }, 500);
      } else {
        if (params) setParams(params);
        setResources(data);
      }
    },
    [desktopMenuKey, handleEditDesktopMenu]
  );

  return (
    <DesktopMediaConfigContext.Provider
      value={{
        mediaConfigTab,
        handleUpdateResources,
        params,
      }}
    >
      {children}
    </DesktopMediaConfigContext.Provider>
  );
};

export const useDesktopMediaConfigContext = () =>
  useContext(DesktopMediaConfigContext);
