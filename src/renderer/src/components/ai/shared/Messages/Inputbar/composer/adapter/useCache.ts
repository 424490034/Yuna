import { useState, useCallback } from 'react';

// info useCache 适配 — 进程内内存缓存（跨组件共享 UI 临时状态，如搜索面板、多选模式）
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
