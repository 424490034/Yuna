/**
 * 文件共享浏览器 — 共享文件夹列表 Hook
 * 拉取运行中的共享文件夹，运行时校验响应并支持刷新与切换
 */
import React, { useCallback, useMemo } from 'react';
import { SharedFolderItem } from '../types';
import { useShareFolderRunningList } from '../apis/fileShare';
import { isValidRoutePrefix } from '../utils/validateRoutePrefix';

/**
 * useSharedFolders 返回类型
 */
interface UseSharedFoldersResult {
  /** 校验后的共享文件夹列表 */
  sharedFolders: SharedFolderItem[];
  /** 是否加载中 */
  sharedFoldersLoading: boolean;
  /** 加载错误 */
  sharedFoldersError: unknown;
  /** 手动刷新共享文件夹列表 */
  refreshSharedFolders: () => void;
  /** 切换共享文件夹（全页跳转） */
  handleSwitchFolder: (folder: SharedFolderItem) => void;
}

/**
 * 运行中的共享文件夹列表管理 Hook
 */
export const useSharedFolders = (): UseSharedFoldersResult => {
  /**
   * 共享文件夹列表 API（非 manual 模式，挂载时自动获取）
   * 使用 useRequest 原生 loading / error / data 状态，消除手动状态管理
   */
  const [
    {
      data: folderData,
      loading: sharedFoldersLoading,
      error: sharedFoldersError,
    },
    fetchRunningFolders,
  ] = useShareFolderRunningList();

  /** 经过运行时校验的共享文件夹列表 */
  const sharedFolders = useMemo<SharedFolderItem[]>(() => {
    console.log('[fileBrowser] API 响应 folderData:', folderData);

    // 兼容两种响应格式：数组 或 { list: [] }
    const rawList: unknown[] = Array.isArray(folderData)
      ? folderData
      : ((folderData as Record<string, unknown>)?.list as unknown[]);

    if (!Array.isArray(rawList)) {
      console.warn('[fileBrowser] 无法解析 folderData:', folderData);
      return [];
    }

    console.log('[fileBrowser] 原始列表数量:', rawList.length);

    return rawList.filter((item): item is SharedFolderItem => {
      const isValid =
        typeof item === 'object' &&
        item !== null &&
        typeof (item as Record<string, unknown>).id === 'number' &&
        typeof (item as Record<string, unknown>).name === 'string' &&
        typeof (item as Record<string, unknown>).routePrefix === 'string' &&
        isValidRoutePrefix((item as Record<string, unknown>).routePrefix);

      if (!isValid) {
        console.warn('[fileBrowser] 过滤掉无效项:', item);
      }

      return isValid;
    });
  }, [folderData]);

  /** 手动触发刷新共享文件夹列表 */
  const refreshSharedFolders = useCallback(() => {
    fetchRunningFolders();
  }, [fetchRunningFolders]);

  /** 切换共享文件夹（全页跳转，走 Express 目录重定向标准流程） */
  const handleSwitchFolder = useCallback((folder: SharedFolderItem) => {
    if (!isValidRoutePrefix(folder.routePrefix)) {
      console.error('[fileBrowser] 非法的 routePrefix:', folder.routePrefix);
      return;
    }
    // routePrefix 可能不带前导 /，需要补全
    const basePath = folder.routePrefix.startsWith('/')
      ? folder.routePrefix
      : `/${folder.routePrefix}`;
    // 跨共享文件夹切换需要全页跳转，使用 file-browser.html + baseUrl 标准格式
    // 不能使用 SPA 导航（pushState + fetch），因为不同文件夹对应不同的 Express router
    window.location.href = `/file-browser.html?baseUrl=${encodeURIComponent(basePath)}`;
  }, []);

  /** 调试日志：API 错误状态 */
  React.useEffect(() => {
    if (sharedFoldersError) {
      console.error(
        '[fileBrowser] 共享文件夹列表 API 出错:',
        sharedFoldersError,
      );
    }
  }, [sharedFoldersError]);

  /** 调试日志：最终渲染的 sharedFolders */
  React.useEffect(() => {
    console.log(
      '[fileBrowser] 最终 sharedFolders:',
      sharedFolders.length,
      sharedFolders,
    );
  }, [sharedFolders]);

  return {
    sharedFolders,
    sharedFoldersLoading,
    sharedFoldersError,
    refreshSharedFolders,
    handleSwitchFolder,
  };
};
