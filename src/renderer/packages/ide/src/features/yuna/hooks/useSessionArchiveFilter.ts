/**
 * 归档筛选状态：复用 IDE 偏好存储的持久化与跨窗口同步。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  hydrateLocalStore,
  readLocal,
  writeLocal,
} from '../../../../../agent-chat/src/utils/localStore';
import {
  SESSION_ARCHIVE_FILTER_STORAGE_KEY,
  parseSessionArchiveFilter,
  type SessionArchiveFilter,
} from '../utils/sessionArchiveFilter';

/**
 * 读取、水合并在偏好变化时更新归档三态筛选。
 * @returns 当前筛选与修改函数
 */
export function useSessionArchiveFilter(): readonly [
  SessionArchiveFilter,
  (filter: SessionArchiveFilter) => void,
] {
  /** 当前筛选；水合前以偏好缓存里的合法值为准，缺省隐藏归档。 */
  const [filter, setFilter] = useState<SessionArchiveFilter>(() =>
    parseSessionArchiveFilter(readLocal<unknown>(SESSION_ARCHIVE_FILTER_STORAGE_KEY)),
  );
  /** 用户是否已在本窗口主动修改，避免异步水合覆盖较新的本地选择。 */
  const touchedRef = useRef(false);

  useEffect(() => {
    let active = true;
    void hydrateLocalStore().then(() => {
      if (active && !touchedRef.current) {
        setFilter(parseSessionArchiveFilter(
          readLocal<unknown>(SESSION_ARCHIVE_FILTER_STORAGE_KEY),
        ));
      }
    });
    /** 偏好存储广播后重新读取缓存；兼容本地写入派发的 storage 事件。 */
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== SESSION_ARCHIVE_FILTER_STORAGE_KEY) {
        return;
      }
      setFilter(parseSessionArchiveFilter(
        readLocal<unknown>(SESSION_ARCHIVE_FILTER_STORAGE_KEY),
      ));
    };
    window.addEventListener('storage', handleStorage);
    return () => {
      active = false;
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  /** 写入偏好缓存与主进程，并标记用户已主动选择。 */
  const setArchiveFilter = useCallback((next: SessionArchiveFilter) => {
    touchedRef.current = true;
    setFilter(next);
    writeLocal(SESSION_ARCHIVE_FILTER_STORAGE_KEY, next);
  }, []);

  return [filter, setArchiveFilter] as const;
}
