import React, { useCallback, useContext, useState } from 'react';
import { ReactNode } from 'react';

type DesktopGlobalQueryConfigProviderProps = {
  children: ReactNode;
};

type DesktopGlobalQueryConfig = {
  globalName: string;
  handleUpdateGlobalName: (data: string) => void;
};

const InitialUseDesktopGlobalQueryConfig: DesktopGlobalQueryConfig = {
  globalName: '',
  handleUpdateGlobalName: () => '',
};

const DesktopGlobalQueryConfigContext = React.createContext(
  InitialUseDesktopGlobalQueryConfig
);

export const DesktopGlobalQueryConfigProvider = ({
  children,
}: DesktopGlobalQueryConfigProviderProps) => {
  const [globalName, setGlobalName] = useState<string>('');

  const handleUpdateGlobalName = useCallback((data: string) => {
    setGlobalName(data);
  }, []);

  return (
    <DesktopGlobalQueryConfigContext.Provider
      value={{
        globalName,
        handleUpdateGlobalName,
      }}
    >
      {children}
    </DesktopGlobalQueryConfigContext.Provider>
  );
};

export const useDesktopGlobalQueryConfigContext = () =>
  useContext(DesktopGlobalQueryConfigContext);
