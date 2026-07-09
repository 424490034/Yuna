import * as React from 'react';
import { useContext, ReactNode } from 'react';

type WindowWrapperConfigProviderProps = {
  children: ReactNode;
  id: string;
  width?: number;
  height?: number;
};

type WindowWrapperConfig = {
  containerId: string;
  contentWidth?: number;
  contentHeight?: number;
};

const InitialWindowWrapperConfig: WindowWrapperConfig = {
  containerId: '',
};

const WindowWrapperConfigContext = React.createContext(
  InitialWindowWrapperConfig
);

export const WindowWrapperConfigProvider = ({
  children,
  id,
  width,
  height,
}: WindowWrapperConfigProviderProps) => {
  return (
    <WindowWrapperConfigContext.Provider
      value={{
        containerId: id,
        contentWidth: width,
        contentHeight: height,
      }}
    >
      {children}
    </WindowWrapperConfigContext.Provider>
  );
};

export const useWindowWrapperConfigContext = () =>
  useContext(WindowWrapperConfigContext);
