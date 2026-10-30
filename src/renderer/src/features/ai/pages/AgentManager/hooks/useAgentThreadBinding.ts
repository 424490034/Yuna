// info AgentManager 线程绑定：每个 Agent 固定一个 yuna 线程，无会话时首次发送自动建会
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useThreads } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { resolveCurrentThreadModelId, writeCurrentThreadModelId } from '../../../yunaPanel/threadModel';
import {
  hasThreadId,
  readAgentThreadId,
  readCreatedThreadId,
  writeAgentThreadMapping,
} from '../utils/agentThreadBinding';

// info 平台 yuna 壳类型
type YunaShell = NonNullable<Window['yunaShell']>;
// info yuna 线程状态
type ThreadsState = ReturnType<typeof useThreads>;
// info 线程绑定阶段
export type AgentThreadPhase = 'loading' | 'ready' | 'error';

// info hook 输入
export interface UseAgentThreadBindingParams {
  // info 平台壳（未安装时为空）
  shell: YunaShell | undefined;
  // info 当前 Agent id（切换时重新解析线程）
  agentId: string;
  // info 切换线程时清理流式运行态
  resetStreamingSession: () => void;
  // info Agent 绑定工作区根（建会时作为线程工作区根；缺省不传）
  workspacePath?: string;
}

// info hook 输出
export interface AgentThreadBindingResult {
  // info yuna 线程状态
  threads: ThreadsState;
  // info 绑定阶段（加载 / 就绪 / 失败）
  phase: AgentThreadPhase;
  // info 重新解析绑定线程
  retry: () => void;
  // info 确保存在可发送线程（无则建会并绑定），失败返回 null
  ensureThread: () => Promise<string | null>;
  // info 当前线程模型覆盖（空=回落全局默认）
  currentThreadModelId: string;
  // info 写入当前线程模型覆盖并刷新列表
  setCurrentThreadModelId: (modelId: string) => Promise<void>;
}

// info 读取线程列表行（仅消费 id）
interface ThreadListRow {
  // info 线程 id
  id?: unknown;
}

// info Agent 与 yuna 线程的确定性绑定
export function useAgentThreadBinding(
  params: UseAgentThreadBindingParams,
): AgentThreadBindingResult {
  const { shell, agentId, resetStreamingSession, workspacePath } = params;
  // info yuna 线程/消息状态（与 IDE 共享存储）
  const threads = useThreads(shell);
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  // info 绑定阶段
  const [phase, setPhase] = useState<AgentThreadPhase>('loading');
  // info 重试计数（变化时重新解析绑定）
  const [reloadToken, setReloadToken] = useState(0);
  // info 建会并发锁（防重复点击产生多个线程）
  const ensureInflightRef = useRef<Promise<string | null> | null>(null);

  // info 选中线程：服务端登记焦点后加载消息
  const selectAgentThread = useCallback(
    async (threadId: string): Promise<void> => {
      if (!shell) {
        return;
      }
      await shell.invoke('threads:select', threadId);
      threadsRef.current.setCurrentId(threadId);
      resetStreamingSession();
      await threadsRef.current.loadMessages(threadId);
    },
    [resetStreamingSession, shell],
  );

  // info 建会并写入 Agent 绑定，随后选中加载
  const createAndBindThread = useCallback(async (): Promise<string | null> => {
    if (!shell) {
      return null;
    }
    // info 绑定工作区作为线程工作区根（缺省时由主进程回落窗口登记种子）
    const createArgs = workspacePath && workspacePath.trim() ? [workspacePath.trim()] : [];
    const created = await shell.invoke('threads:create', ...createArgs);
    const threadId = readCreatedThreadId(created);
    if (!threadId) {
      return null;
    }
    writeAgentThreadMapping(agentId, threadId);
    await selectAgentThread(threadId);
    return threadId;
  }, [agentId, selectAgentThread, shell, workspacePath]);

  // info 确保存在可发送线程：已有当前线程直接复用，否则建会（并发请求共享同一 Promise）
  const ensureThread = useCallback(async (): Promise<string | null> => {
    const existing = threadsRef.current.currentId;
    if (existing) {
      return existing;
    }
    if (ensureInflightRef.current) {
      return ensureInflightRef.current;
    }
    const pending = createAndBindThread().finally(() => {
      ensureInflightRef.current = null;
    });
    ensureInflightRef.current = pending;
    return pending;
  }, [createAndBindThread]);

  // info 重新解析绑定线程
  const retry = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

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
      await writeCurrentThreadModelId({
        shell,
        threadId: threadsRef.current.currentId,
        modelId,
        refreshThreads: () => threadsRef.current.refreshThreads(),
      });
    },
    [shell],
  );

  // info Agent 变化时解析绑定：存在则选中加载，缺失则等待首次发送建会
  useEffect(() => {
    let cancelled = false;
    setPhase('loading');
    void (async () => {
      if (!shell) {
        if (!cancelled) {
          setPhase('error');
        }
        return;
      }
      try {
        const response = (await shell.invoke('threads:listLight')) as {
          threads?: ThreadListRow[];
        } | null;
        // info 主进程返回的线程列表（缺失时按空列表处理）
        const rows = Array.isArray(response?.threads) ? response.threads : [];
        if (cancelled) {
          return;
        }
        // info 已绑定且线程仍存在：恢复该 Agent 的历史会话
        const boundThreadId = readAgentThreadId(agentId);
        if (boundThreadId && hasThreadId(rows, boundThreadId)) {
          await selectAgentThread(boundThreadId);
          if (!cancelled) {
            setPhase('ready');
          }
          return;
        }
        // info 无绑定或线程已删除：清空当前会话，等待首次发送时建会
        threadsRef.current.setCurrentId(null);
        threadsRef.current.setMessages([]);
        threadsRef.current.setMessagesThreadId(null);
        resetStreamingSession();
        if (!cancelled) {
          setPhase('ready');
        }
      } catch {
        if (!cancelled) {
          setPhase('error');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [agentId, reloadToken, resetStreamingSession, selectAgentThread, shell]);

  return { threads, phase, retry, ensureThread, currentThreadModelId, setCurrentThreadModelId };
}
