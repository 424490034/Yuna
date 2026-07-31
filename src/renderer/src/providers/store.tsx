import React, { useContext, ReactNode } from 'react';
import { DarkColor, WhiteColor } from '../styles/Color';
import { StoreStorageKey } from '../consts/storage';

type ElectronStoreProviderProps = {
  children: ReactNode;
};

export type ThemeColor = typeof DarkColor | typeof WhiteColor;

type ElectronStoreConfig = {
  getStore: <T>(storeKey: StoreStorageKey | string) => T;
  setStore: <T>(storeKey: StoreStorageKey | string, data: T) => void;
  deleteStore: (storeKey: StoreStorageKey | string) => undefined;
  hasStore: (storeKey: StoreStorageKey | string) => boolean;
};

function InitGet<T>(): T {
  return false as T;
}

const InitialElectronStoreConfig: ElectronStoreConfig = {
  setStore: () => undefined,
  deleteStore: () => undefined,
  getStore: InitGet,
  hasStore: () => false,
};

const ElectronStoreConfigContext = React.createContext(
  InitialElectronStoreConfig
);

export const ElectronStoreProvider = ({
  children,
}: ElectronStoreProviderProps) => {
  const { set, get, has, delete: deleteStore } = window?.electron?.store ?? {};

  return (
    <ElectronStoreConfigContext.Provider
      value={{
        setStore: set ?? (() => undefined),
        getStore: get ?? InitGet,
        hasStore: has ?? (() => false),
        deleteStore: deleteStore ?? (() => undefined),
      }}
    >
      {children}
    </ElectronStoreConfigContext.Provider>
  );
};

export const useElectronStoreContext = () =>
  useContext(ElectronStoreConfigContext);
