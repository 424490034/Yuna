import { useCallback, useState } from 'react';
import { StorageKey } from '../consts/storage';
import { ValidValue } from '../utils/storage';
import { useElectronStoreContext } from '../providers/store';

export const useElectronStoreValue = <T = ValidValue>(key: StorageKey) => {
  const { getStore, setStore, hasStore, deleteStore } =
    useElectronStoreContext();

  const initialValue = getStore(key) as T | undefined;
  const [value, setValue] = useState<T | undefined>(initialValue);

  const has = useCallback(() => hasStore(key), [hasStore, key]);

  const update = useCallback(
    (data: T) => {
      setValue(data);
      setStore(key, data);
    },
    [key, setStore]
  );

  const del = useCallback(() => {
    setValue(undefined);
    deleteStore(key);
  }, [deleteStore, key]);

  return [value, { has, update, del }] as const;
};
