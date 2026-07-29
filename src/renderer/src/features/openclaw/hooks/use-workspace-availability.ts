import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { hostApi } from '../lib/host-api';
import { isDefaultWorkspacePath } from '../lib/workspace-context';

/** 工作空间路径可用性状态 */
export type WorkspaceAvailability = 'checking' | 'available' | 'unavailable';

/** 最大并发检查数 */
const MAX_CONCURRENT_CHECKS = 4;

/**
 * 检查多个工作空间路径的可用性
 *
 * - 去重、排序、跳过默认工作空间路径
 * - 并发检查（最多 4 个并发）
 * - 窗口 focus 时重新验证
 * - 路径变化时自动忽略旧结果
 *
 * @param paths - 待检查的工作空间路径列表
 * @returns 每个路径对应的可用性状态映射
 */
export function useWorkspaceAvailability(
  paths: readonly string[],
): Record<string, WorkspaceAvailability> {
  // 去重、排序、过滤空路径和默认工作空间路径
  const pathsKey = [...new Set(paths.map((p) => p.trim()).filter(Boolean))]
    .filter((path) => !isDefaultWorkspacePath(path))
    .sort()
    .join('\0');
  const uniquePaths = useMemo(
    () => (pathsKey ? pathsKey.split('\0') : []),
    [pathsKey],
  );

  const [availability, setAvailability] = useState<
    Record<string, WorkspaceAvailability>
  >({});

  // 自增 generation，用于丢弃过时的异步结果
  const generationRef = useRef(0);

  /** 执行并发检查 */
  const validate = useCallback(async () => {
    const generation = ++generationRef.current;

    // 确保所有路径初始状态为 checking
    setAvailability((current) => {
      const next: Record<string, WorkspaceAvailability> = {};
      for (const path of uniquePaths) {
        next[path] = current[path] ?? 'checking';
      }
      return next;
    });

    let nextIndex = 0;
    const workers = Array.from(
      { length: Math.min(MAX_CONCURRENT_CHECKS, uniquePaths.length) },
      async () => {
        while (nextIndex < uniquePaths.length) {
          const path = uniquePaths[nextIndex++];
          if (!path) continue;

          // 调用 hostApi 检查路径可用性
          const result = await hostApi.files
            .resolveWorkspaceContext({
              workspaceRoot: path,
              executionCwd: path,
            })
            .catch(() => ({ ok: false }));

          // 如果 generation 已变化，丢弃此结果
          if (generationRef.current !== generation) return;

          const status: WorkspaceAvailability = result.ok
            ? 'available'
            : 'unavailable';
          setAvailability((current) =>
            current[path] === status
              ? current
              : { ...current, [path]: status },
          );
        }
      },
    );

    await Promise.all(workers);
  }, [uniquePaths]);

  // 挂载时检查，窗口 focus 时重新验证
  useEffect(() => {
    void validate();
    const handleFocus = () => void validate();
    window.addEventListener('focus', handleFocus);
    return () => {
      // 标记当前 generation 失效，丢弃未完成的异步结果
      generationRef.current += 1;
      window.removeEventListener('focus', handleFocus);
    };
  }, [validate]);

  return availability;
}