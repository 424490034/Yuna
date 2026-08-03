import { useState, useCallback } from 'react';

/** useCache 适配 — 内存缓存替代 useElectronStoreValue，避免 StorageKey 类型约束 */
const memoryStore = new Map<string, unknown>();

export function useCache<T = unknown>(key: string): [T | undefined, (value: T) => void] {
  const [version, setVersion] = useState(0);

  const setValue = useCallback((value: T) => {
    memoryStore.set(key, value);
    setVersion((v) => v + 1);
  }, [key]);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  void version;
  return [memoryStore.get(key) as T | undefined, setValue];
}