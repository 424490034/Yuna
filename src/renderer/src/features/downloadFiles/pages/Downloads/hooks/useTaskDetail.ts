import { useCallback, useEffect, useRef } from 'react';
import {
  useGetTaskFiles,
  useGetTaskOptions,
  useGetTaskPeers,
  useGetTaskStatus,
} from '../../../../../apis/aria2/query';

/**
 * 任务详情数据
 * 打开检查器时按 gid 拉取状态、文件、节点、链接与选项
 * @param gid 任务标识
 * @param active 是否启用
 * @returns 详情数据与刷新方法
 */
export const useTaskDetail = (gid: string, active: boolean) => {
  const [statusResult, fetchStatus] = useGetTaskStatus({ gid });
  const [filesResult, fetchFiles] = useGetTaskFiles({ gid });
  const [peersResult, fetchPeers] = useGetTaskPeers({ gid });
  const [optionsResult, fetchOptions] = useGetTaskOptions({ gid });

  // 保存最新 fetcher，避免定时器依赖变化
  const fetchersRef = useRef({
    fetchStatus,
    fetchFiles,
    fetchPeers,
    fetchOptions,
  });
  fetchersRef.current = {
    fetchStatus,
    fetchFiles,
    fetchPeers,
    fetchOptions,
  };

  // 手动刷新
  const refresh = useCallback(async () => {
    if (!gid) {
      return;
    }
    const fetchers = fetchersRef.current;
    await Promise.allSettled([
      fetchers.fetchStatus({ data: { gid } }),
      fetchers.fetchFiles({ data: { gid } }),
      fetchers.fetchPeers({ data: { gid } }),
      fetchers.fetchOptions({ data: { gid } }),
    ]);
  }, [gid]);

  // 打开时拉取并按秒刷新
  useEffect(() => {
    if (!active || !gid) {
      return;
    }
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 2000);
    return () => clearInterval(timer);
  }, [active, gid, refresh]);

  return {
    status: statusResult.data,
    files: filesResult.data ?? [],
    peers: peersResult.data ?? [],
    options: optionsResult.data,
    loading:
      Boolean(statusResult.loading) ||
      Boolean(filesResult.loading) ||
      Boolean(peersResult.loading) ||
      Boolean(optionsResult.loading),
    error: readResultError(statusResult) || readResultError(filesResult),
    empty:
      !statusResult.data &&
      (filesResult.data ?? []).length === 0 &&
      (peersResult.data ?? []).length === 0,
    refresh,
  };
};

/**
 * 读取请求错误文案
 * @param result 请求结果
 * @returns 错误文案
 */
const readResultError = (result: {
  error?: unknown;
}): string => {
  if (!result.error) {
    return '';
  }
  return result.error instanceof Error
    ? result.error.message
    : String(result.error);
};
