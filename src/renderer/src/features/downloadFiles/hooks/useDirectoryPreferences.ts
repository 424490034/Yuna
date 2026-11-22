import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useLoadDirectoryPreferences,
  useSaveDirectoryPreferences,
} from '../../../apis/aria2/app';
import type {
  DirectoryPreferencesResponse,
  SaveDirectoryPreferencesRequest,
} from '../../../apis/aria2/app';
import {
  containsDirectory,
  normalizeDirectoryKey,
} from '../utils/directoryKey';

/** 目录偏好快照 */
interface DirectorySnapshot {
  /** 收藏目录 */
  favorites: string[];
  /** 历史目录 */
  history: string[];
}

/** 目录偏好 Hook 返回值 */
export interface UseDirectoryPreferencesResult {
  /** 收藏目录 */
  favorites: string[];
  /** 历史目录 */
  history: string[];
  /** 是否正在读取 */
  loading: boolean;
  /** 是否正在保存 */
  saving: boolean;
  /** 当前挂起的操作标识 */
  pending: string | null;
  /** 切换收藏 */
  toggleFavorite: (directory: string) => Promise<boolean>;
  /** 添加收藏 */
  addFavorite: (directory: string) => Promise<boolean>;
  /** 移除历史目录 */
  removeHistory: (directory: string) => Promise<boolean>;
  /** 清空历史目录 */
  clearHistory: () => Promise<boolean>;
  /** 重新读取目录偏好 */
  refresh: () => Promise<void>;
}

/** 收藏操作前缀 */
const FAVORITE_ACTION_PREFIX = 'favorite:';

/** 历史操作前缀 */
const HISTORY_ACTION_PREFIX = 'history:';

/**
 * 收藏与历史目录共享状态
 * 通过独立偏好接口读写，下载引擎不可用时仍可管理
 * @returns 目录偏好状态与操作
 */
export const useDirectoryPreferences = (): UseDirectoryPreferencesResult => {
  const [loadResult, refetch] = useLoadDirectoryPreferences();
  const [, saveRequest] = useSaveDirectoryPreferences();
  const [snapshot, setSnapshot] = useState<DirectorySnapshot>({
    favorites: [],
    history: [],
  });
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  // 保存期间阻止并发写入，避免覆盖配置
  const busyRef = useRef(false);
  // 始终保存最新快照，供回调读取
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  // 读取结果同步到本地快照
  useEffect(() => {
    const data = loadResult.data;
    if (!data) {
      return;
    }
    setSnapshot({ favorites: data.favorites, history: data.history });
  }, [loadResult.data]);

  /**
   * 应用后端返回的目录偏好
   * @param data 目录偏好
   */
  const applyData = useCallback((data?: DirectoryPreferencesResponse): void => {
    if (!data) {
      return;
    }
    setSnapshot({ favorites: data.favorites, history: data.history });
  }, []);

  /**
   * 提交目录偏好变更
   * @param action 操作标识
   * @param patch 变更内容
   * @returns 是否成功
   */
  const persist = useCallback(
    async (
      action: string,
      patch: SaveDirectoryPreferencesRequest,
    ): Promise<boolean> => {
      if (busyRef.current) {
        return false;
      }
      busyRef.current = true;
      setSaving(true);
      setPending(action);
      try {
        const response = await saveRequest({ data: patch });
        applyData(response?.data);
        return true;
      } catch {
        return false;
      } finally {
        busyRef.current = false;
        setSaving(false);
        setPending(null);
      }
    },
    [applyData, saveRequest],
  );

  // 切换收藏，历史保持原样
  const toggleFavorite = useCallback(
    async (directory: string): Promise<boolean> => {
      const key = normalizeDirectoryKey(directory);
      if (!key) {
        return false;
      }
      const current = snapshotRef.current.favorites;
      const next = containsDirectory(current, directory)
        ? current.filter((item) => normalizeDirectoryKey(item) !== key)
        : [...current, directory.trim()];
      return persist(`${FAVORITE_ACTION_PREFIX}${key}`, { favorites: next });
    },
    [persist],
  );

  // 添加收藏，已存在时不重复写入
  const addFavorite = useCallback(
    async (directory: string): Promise<boolean> => {
      const value = directory.trim();
      const key = normalizeDirectoryKey(value);
      if (!key) {
        return false;
      }
      const current = snapshotRef.current.favorites;
      if (containsDirectory(current, value)) {
        return true;
      }
      return persist(`${FAVORITE_ACTION_PREFIX}${key}`, {
        favorites: [...current, value],
      });
    },
    [persist],
  );

  // 移除单个历史目录
  const removeHistory = useCallback(
    async (directory: string): Promise<boolean> => {
      const key = normalizeDirectoryKey(directory);
      if (!key) {
        return false;
      }
      const next = snapshotRef.current.history.filter(
        (item) => normalizeDirectoryKey(item) !== key,
      );
      return persist(`${HISTORY_ACTION_PREFIX}${key}`, { history: next });
    },
    [persist],
  );

  // 清空历史目录
  const clearHistory = useCallback(async (): Promise<boolean> => {
    if (snapshotRef.current.history.length === 0) {
      return true;
    }
    return persist('history:clear', { history: [] });
  }, [persist]);

  // 重新读取目录偏好
  const refresh = useCallback(async (): Promise<void> => {
    try {
      const response = await refetch({ data: null });
      applyData(response?.data);
    } catch {
      // 读取失败时保持当前快照
    }
  }, [applyData, refetch]);

  return useMemo(
    () => ({
      favorites: snapshot.favorites,
      history: snapshot.history,
      loading: loadResult.loading,
      saving,
      pending,
      toggleFavorite,
      addFavorite,
      removeHistory,
      clearHistory,
      refresh,
    }),
    [
      snapshot,
      loadResult.loading,
      saving,
      pending,
      toggleFavorite,
      addFavorite,
      removeHistory,
      clearHistory,
      refresh,
    ],
  );
};
