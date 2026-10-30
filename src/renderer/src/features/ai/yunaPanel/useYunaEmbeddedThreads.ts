// info 嵌入会话线程管理：复用 yuna threads 新建/切换/加载，供终端入口共享 IDE 会话
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useThreads } from '../../../../packages/ide/src/features/yuna/panelEntry';
import { resolveCurrentThreadModelId, writeCurrentThreadModelId } from './threadModel';

// info 平台 yuna 壳类型
type YunaShell = NonNullable<Window['yunaShell']>;

// info hook 输入
export interface UseYunaEmbeddedThreadsParams {
  // info 平台壳（未安装时为空）
  shell: YunaShell | undefined;
  // info 切线程时清理流式运行态
  resetStreamingSession: () => void;
  // info 终端当前工作目录（无固定工作区时的建会根）
  cwd?: string;
  // info 抽屉固定工作区（线程归属与列表隔离根；优先于 cwd）
  threadWorkspaceRoot?: string;
}

// info hook 输出
export interface YunaEmbeddedThreadsApi {
  // info yuna 线程状态与管理方法
  threads: ReturnType<typeof useThreads>;
  // info 线程列表/切换加载中
  loading: boolean;
  // info 新建线程并切换
  createThread: () => Promise<void>;
  // info 确保存在可发送线程（无则自动建会），失败返回 null
  ensureThread: () => Promise<string | null>;
  // info 切换线程并加载消息
  selectThread: (threadId: string) => Promise<void>;
  // info 当前线程模型覆盖（空=回落全局默认）
  currentThreadModelId: string;
  // info 写入当前线程模型覆盖并刷新列表
  setCurrentThreadModelId: (modelId: string) => Promise<void>;
}

// info 读取 threads:create 返回的线程 id
function readCreatedThreadId(value: unknown): string | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const id = (value as { id?: unknown }).id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

// info 终端嵌入会话的线程域
export function useYunaEmbeddedThreads(
  params: UseYunaEmbeddedThreadsParams,
): YunaEmbeddedThreadsApi {
  const { shell, resetStreamingSession, cwd, threadWorkspaceRoot } = params;
  // info 抽屉线程作用域：固定工作区优先，无固定工作区时回落当前 cwd
  const scopeRoot = (threadWorkspaceRoot ?? cwd ?? '').trim();
  // info yuna 线程/消息状态（存储共享，列表按作用域隔离）
  const threads = useThreads(shell, { scopeRoot });
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  // info 线程加载中
  const [loading, setLoading] = useState(false);

  // info 创建线程：固定工作区作为线程归属根（无固定工作区时回落 cwd / 窗口登记种子）
  const createThreadInternal = useCallback(async (): Promise<string | null> => {
    // info 作用域未就绪时不建会（防止落到窗口根造成跨区会话）
    if (!shell || !scopeRoot) {
      return null;
    }
    setLoading(true);
    try {
      const created = await shell.invoke('threads:createScoped', scopeRoot);
      const threadId = readCreatedThreadId(created);
      if (!threadId) {
        return null;
      }
      await threadsRef.current.refreshThreads();
      threadsRef.current.setCurrentId(threadId);
      resetStreamingSession();
      await threadsRef.current.loadMessages(threadId);
      return threadId;
    } finally {
      setLoading(false);
    }
  }, [scopeRoot, shell, resetStreamingSession]);

  // info 新建线程（显式新建按钮）
  const createThread = useCallback(async (): Promise<void> => {
    await createThreadInternal();
  }, [createThreadInternal]);

  // info 确保存在可发送线程：已有当前线程直接复用，否则自动建会
  const ensureThread = useCallback(async (): Promise<string | null> => {
    const existing = threadsRef.current.currentId;
    if (existing) {
      return existing;
    }
    return createThreadInternal();
  }, [createThreadInternal]);

  // info 切换线程：服务端登记焦点后加载消息
  const selectThread = useCallback(
    async (threadId: string): Promise<void> => {
      if (!shell || threadId.length === 0) {
        return;
      }
      setLoading(true);
      try {
        // info 显式作用域不写窗口焦点（四入口共享窗口，焦点由本地维护）
        if (!scopeRoot) {
          await shell.invoke('threads:select', threadId);
        }
        threadsRef.current.setCurrentId(threadId);
        resetStreamingSession();
        await threadsRef.current.loadMessages(threadId);
      } finally {
        setLoading(false);
      }
    },
    [scopeRoot, shell, resetStreamingSession],
  );

  // info 挂载或作用域解析完成时刷新本作用域线程列表
  useEffect(() => {
    void threadsRef.current.refreshThreads();
  }, [scopeRoot, shell]);

  // info 当前线程模型覆盖（线程列表或当前线程变化时同步）
  const currentThreadModelId = useMemo(
    () =>
      resolveCurrentThreadModelId({
        threads: threads.threads,
        currentId: threads.currentId,
      }),
    [threads.currentId, threads.threads],
  );

  // info 写入当前线程模型覆盖：主进程受理后刷新列表，供面板即时回读
  const setCurrentThreadModelId = useCallback(
    async (modelId: string): Promise<void> => {
      try {
        await writeCurrentThreadModelId({
          shell,
          threadId: threadsRef.current.currentId,
          modelId,
          refreshThreads: () => threadsRef.current.refreshThreads(),
        });
      } catch (error) {
        // info 写入失败后刷新真实线程列表（回滚 UI 的乐观展示），再向上抛出供提示
        await threadsRef.current.refreshThreads().catch(() => undefined);
        throw error;
      }
    },
    [shell],
  );

  // info 当前线程变化时补齐消息加载（setCurrentId 后回合渲染再拉取）
  useEffect(() => {
    const current = threadsRef.current;
    if (current.currentId && current.messagesThreadId !== current.currentId) {
      void current.loadMessages(current.currentId);
    }
  }, [threads.currentId, threads.messagesThreadId]);

  return {
    threads,
    loading,
    createThread,
    ensureThread,
    selectThread,
    currentThreadModelId,
    setCurrentThreadModelId,
  };
}
