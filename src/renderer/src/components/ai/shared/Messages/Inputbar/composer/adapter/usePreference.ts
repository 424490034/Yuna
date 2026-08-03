import { useState, useCallback } from 'react';

/** usePreference 适配 — 返回 [value, setter] 元组，匹配 ChatComposer 期望的签名 */
const preferenceStore = new Map<string, unknown>();

export function usePreference<T = unknown>(key: string): [T | undefined, (value: T) => void] {
  const [version, setVersion] = useState(0);

  const setValue = useCallback((value: T) => {
    preferenceStore.set(key, value);
    setVersion((v) => v + 1);
  }, [key]);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  void version;
  return [preferenceStore.get(key) as T | undefined, setValue];
}