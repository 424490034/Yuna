/**
 * 文件列表数据 Hook
 * 通过单一 useRequest 实例管理目录数据，统一初始加载与手动导航的状态源
 */
import { useCallback, useMemo } from 'react';
import { useRequest } from '../../../hooks/useRequest';
import { CATEGORY_TYPE_MAP } from '../consts';
import {
  CategoryKey,
  FileItem,
  FileListRequest,
  FileListResponse,
} from '../types';

/**
 * useFileList 返回类型
 */
interface UseFileListResult {
  /** 是否加载中 */
  loading: boolean;
  /** 错误信息 */
  error: unknown;
  /** 原始响应数据 */
  response: FileListResponse | null;
  /** 按当前分类过滤后的文件列表 */
  filteredFiles: FileItem[];
  /** 各分类的文件计数 */
  categoryCounts: Partial<Record<CategoryKey, number>>;
  /** 触发数据获取 */
  fetch: (baseUrl: string) => void;
}

/**
 * 文件列表数据管理 Hook
 * @param baseUrl 初始目录 URL 路径
 * @param activeCategory 当前选中的分类
 */
export const useFileList = (
  baseUrl: string,
  activeCategory: CategoryKey,
): UseFileListResult => {
  // 单一 useRequest 实例：挂载时自动请求，手动 fetch 共享同一状态源
  const [{ data, loading, error }, fetchData] = useRequest<
    FileListResponse,
    FileListRequest
  >({
    url: `${baseUrl.replace(/\/$/, '')}/list`,
    method: 'post',
    data: { baseUrl },
  });

  /**
   * 扁平化所有文件项
   */
  const allFiles = useMemo<FileItem[]>(() => {
    if (!data) return [];

    return [
      ...(data.directories ?? []),
      ...(data.mediaFiles ?? []),
      ...(data.regularFiles ?? []),
    ];
  }, [data]);

  /**
   * 按当前分类过滤文件
   */
  const filteredFiles = useMemo<FileItem[]>(() => {
    const allowedTypes = CATEGORY_TYPE_MAP[activeCategory];

    return allFiles.filter((item) => allowedTypes.includes(item.type));
  }, [allFiles, activeCategory]);

  /**
   * 各分类文件计数
   */
  const categoryCounts = useMemo<Partial<Record<CategoryKey, number>>>(() => {
    const counts: Partial<Record<CategoryKey, number>> = {
      all: allFiles.length,
    };

    for (const item of allFiles) {
      counts[item.type] = (counts[item.type] ?? 0) + 1;
    }

    return counts;
  }, [allFiles]);

  /**
   * 根据 baseUrl 重新获取数据（与初始加载共享同一状态源）
   */
  const fetchByBaseUrl = useCallback(
    (newBaseUrl: string) => {
      fetchData({
        url: `${newBaseUrl.replace(/\/$/, '')}/list`,
        data: { baseUrl: newBaseUrl },
      });
    },
    [fetchData],
  );

  return {
    loading,
    error,
    response: data ?? null,
    filteredFiles,
    categoryCounts,
    fetch: fetchByBaseUrl,
  };
};
