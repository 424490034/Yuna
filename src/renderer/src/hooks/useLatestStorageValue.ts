import { useCallback, useEffect, useState } from 'react';
import { CustomEventName } from '../consts/event';
import { StorageKey } from '../consts/storage';
import { Storage, ValidValue } from '../utils/storage';

export const useLatestStorageValue = <T = ValidValue>(
  key: StorageKey | string,
  defaultValue?: T,
) => {
  const initialValue = Storage.get<T | undefined>(key) ?? defaultValue;
  const [value, setValue] = useState<T | undefined>(
    initialValue ?? defaultValue,
  );

  useEffect(() => {
    setValue(Storage.get<T | undefined>(key) ?? defaultValue);
  }, [defaultValue, key]);

  useEffect(() => {
    const listener = (({ key: eventKey }: StorageEvent) => {
      if (eventKey === key) {
        setValue(Storage.get<T>(eventKey));
      }
    }) as EventListener;

    window.addEventListener('storage', listener);
    return () => {
      window.removeEventListener('storage', listener);
    };
  }, [key]);

  useEffect(() => {
    const listener = (({
      detail: { key: eventKey, newValue },
    }: CustomEvent) => {
      if (eventKey === key) {
        setValue(newValue);
      }
    }) as EventListener;

    window.addEventListener(CustomEventName.Storage, listener);
    return () => {
      window.removeEventListener(CustomEventName.Storage, listener);
    };
  }, [key]);

  const remove = useCallback(() => {
    Storage.remove(key);
  }, [key]);

  const update = useCallback(
    (values?: T) => {
      if (values === undefined) {
        remove();
        return;
      }
      Storage.set(key, values);
    },
    [key, remove],
  );
  return [value, update] as const;
};
