// info OperatingFloor 线程动作：新建（全局/指定项目）、切换、重命名、删除（2.5s 二次确认）
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  OperatingFloorDeleteOutcome,
  OperatingFloorThreadActionsApi,
  OperatingFloorThreadActionsParams,
  OperatingFloorThreadError,
} from '../types';

// info 删除二次确认窗口（毫秒）
export const OPERATING_FLOOR_DELETE_CONFIRM_MS = 2500;

// info 读取 threads:create 返回的线程 id
function readCreatedThreadId(value: unknown): string | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const id = (value as { id?: unknown }).id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

// info 判断主进程是否明确返回失败（缺省按成功处理，兼容旧返回）
function isFailedResult(value: unknown): boolean {
  if (!value || typeof value !== 'object') {
    return false;
  }
  return (value as { ok?: unknown }).ok === false;
}

// info 归一化项目路径：空白返回 null（走全局建会）
function normalizeProjectPath(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  return text.length > 0 ? text : null;
}

// info 线程动作实现
export function useOperatingFloorThreadActions(
  params: OperatingFloorThreadActionsParams,
): OperatingFloorThreadActionsApi {
  const { shell, threadsApi, workspaceRoot } = params;
  const [pendingCount, setPendingCount] = useState(0);
  const [error, setError] = useState<OperatingFloorThreadError | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  // info 删除确认的同步真相：同一帧内连续点击也能正确进入删除
  const pendingDeleteIdRef = useRef<string | null>(null);
  // info 删除确认计时器
  const pendingDeleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // info 建会并发锁（防重复点击产生多个线程）
  const createInflightRef = useRef<Promise<string | null> | null>(null);
  // info 同一线程切换并发锁（防重复 threads:select）
  const selectInflightRef = useRef<Map<string, Promise<void>>>(new Map());

  // info 开始一次动作（计数支持并发动作叠加）
  const beginOp = useCallback(() => setPendingCount((count) => count + 1), []);

  // info 结束一次动作
  const endOp = useCallback(() => setPendingCount((count) => Math.max(0, count - 1)), []);

  // info 清空失败原因
  const clearError = useCallback(() => setError(null), []);

  // info 清理删除确认窗口
  const clearPendingDelete = useCallback(() => {
    if (pendingDeleteTimerRef.current) {
      clearTimeout(pendingDeleteTimerRef.current);
      pendingDeleteTimerRef.current = null;
    }
    pendingDeleteIdRef.current = null;
    setPendingDeleteId(null);
  }, []);

  // info 卸载时清理计时器，避免卸载后回调写状态
  useEffect(
    () => () => {
      if (pendingDeleteTimerRef.current) {
        clearTimeout(pendingDeleteTimerRef.current);
        pendingDeleteTimerRef.current = null;
      }
    },
    [],
  );

  // info 新建线程：projectPath 为空走全局，指定则作为线程工作区根
  const createThread = useCallback(
    async (projectPath?: string | null): Promise<string | null> => {
      if (!shell) {
        setError('create-failed');
        return null;
      }
      // info 并发调用共享同一 Promise，只发一次 threads:create
      const existing = createInflightRef.current;
      if (existing) {
        return existing;
      }
      const pending = (async (): Promise<string | null> => {
        beginOp();
        setError(null);
        try {
          const root = normalizeProjectPath(projectPath);
          const created = await shell.invoke('threads:create', ...(root ? [root] : []));
          const threadId = readCreatedThreadId(created);
          if (!threadId) {
            setError('create-failed');
            return null;
          }
          // info 切换并加载新线程（同时清理上一线程流式运行态）
          await threadsApi.selectThread(threadId);
          return threadId;
        } catch {
          setError('create-failed');
          return null;
        } finally {
          endOp();
        }
      })();
      createInflightRef.current = pending;
      try {
        return await pending;
      } finally {
        createInflightRef.current = null;
      }
    },
    [beginOp, endOp, shell, threadsApi],
  );

  // info 切换线程：同一线程并发切换复用同一 Promise
  const selectThread = useCallback(
    async (threadId: string): Promise<void> => {
      if (!shell || !threadId) {
        return;
      }
      const inflight = selectInflightRef.current.get(threadId);
      if (inflight) {
        return inflight;
      }
      const pending = (async (): Promise<void> => {
        beginOp();
        setError(null);
        try {
          await threadsApi.selectThread(threadId);
        } catch {
          setError('select-failed');
        } finally {
          endOp();
        }
      })();
      selectInflightRef.current.set(threadId, pending);
      try {
        await pending;
      } finally {
        selectInflightRef.current.delete(threadId);
      }
    },
    [beginOp, endOp, shell, threadsApi],
  );

  // info 重命名线程：标题取首尾空白，空标题直接拒绝
  const renameThread = useCallback(
    async (threadId: string, title: string, threadWorkspaceRoot?: string | null): Promise<boolean> => {
      if (!shell || !threadId) {
        setError('rename-failed');
        return false;
      }
      const nextTitle = title.trim();
      if (!nextTitle) {
        setError('invalid-title');
        return false;
      }
      const scopePath =
        normalizeProjectPath(threadWorkspaceRoot) ?? normalizeProjectPath(workspaceRoot);
      beginOp();
      setError(null);
      try {
        const result = await shell.invoke('threads:rename', threadId, nextTitle, ...(scopePath ? [scopePath] : []));
        if (isFailedResult(result)) {
          setError('rename-failed');
          return false;
        }
        await threadsApi.threads.refreshThreads();
        return true;
      } catch {
        setError('rename-failed');
        return false;
      } finally {
        endOp();
      }
    },
    [beginOp, endOp, shell, threadsApi, workspaceRoot],
  );

  // info 删除线程：首次调用进入 2.5s 确认，再次调用才真正删除
  const deleteThread = useCallback(
    async (threadId: string, threadWorkspaceRoot?: string | null): Promise<OperatingFloorDeleteOutcome> => {
      if (!shell || !threadId) {
        setError('delete-failed');
        return 'failed';
      }
      // info 首次点击：登记待确认线程并启动超时清理
      if (pendingDeleteIdRef.current !== threadId) {
        clearPendingDelete();
        pendingDeleteIdRef.current = threadId;
        setPendingDeleteId(threadId);
        pendingDeleteTimerRef.current = setTimeout(() => {
          pendingDeleteTimerRef.current = null;
          if (pendingDeleteIdRef.current === threadId) {
            pendingDeleteIdRef.current = null;
            setPendingDeleteId(null);
          }
        }, OPERATING_FLOOR_DELETE_CONFIRM_MS);
        setError(null);
        return 'armed';
      }
      // info 二次点击：清理确认窗口后执行删除
      clearPendingDelete();
      const scopePath =
        normalizeProjectPath(threadWorkspaceRoot) ?? normalizeProjectPath(workspaceRoot);
      beginOp();
      setError(null);
      try {
        const result = await shell.invoke('threads:delete', threadId, ...(scopePath ? [scopePath] : []));
        if (isFailedResult(result)) {
          setError('delete-failed');
          return 'failed';
        }
        await threadsApi.threads.refreshThreads();
        return 'deleted';
      } catch {
        setError('delete-failed');
        return 'failed';
      } finally {
        endOp();
      }
    },
    [beginOp, clearPendingDelete, endOp, shell, threadsApi, workspaceRoot],
  );

  return {
    createThread,
    selectThread,
    renameThread,
    deleteThread,
    pendingDeleteId,
    loading: pendingCount > 0,
    error,
    clearError,
  };
}
