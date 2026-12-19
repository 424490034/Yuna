// info 嵌入会话测试桩 hooks：线程/流式/发送/订阅按真实契约最小实现
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  applyUpdater,
  embeddedChatState,
  embeddedChatStreamingStore,
} from './embeddedChatStore';
import type { EmbeddedChatMessage, EmbeddedThreadRow } from './embeddedChatStore';
import { buildStubStructuredSendPayload } from './stubChatSendPayload';
import type { YunaPanelSendSegments } from '../../types';

// info 最小壳契约
interface StubShell {
  // info 通道调用
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  // info 事件订阅
  subscribeChat?: (listener: (payload: unknown) => void) => () => void;
}

// info 线程状态桩
export function useThreads(
  shell: StubShell | undefined,
  options?: { scopeRoot?: string },
) {
  // info 显式作用域（与真实 useThreads 同口径：抽屉列表按工作区隔离）
  const scoped = options !== undefined;
  const scopeRoot = options?.scopeRoot?.trim() ?? '';
  const [threads, setThreads] = useState<EmbeddedThreadRow[]>(embeddedChatState.threads);
  const [currentId, setCurrentId] = useState<string | null>(embeddedChatState.currentId);
  const [msgState, setMsgState] = useState({
    messages: embeddedChatState.messages,
    threadId: embeddedChatState.messagesThreadId,
  });
  const currentIdRef = useRef(currentId);
  currentIdRef.current = currentId;
  const messagesRef = useRef(msgState.messages);
  messagesRef.current = msgState.messages;
  // info 按线程拉取消息
  const loadMessages = useCallback(
    async (id: string) => {
      const raw = await shell?.invoke('threads:messages', id);
      const messages =
        raw && typeof raw === 'object' && Array.isArray((raw as { messages?: unknown[] }).messages)
          ? ((raw as { messages: EmbeddedChatMessage[] }).messages)
          : [];
      setMsgState({ messages, threadId: id });
      embeddedChatState.currentId = id;
    },
    [shell],
  );
  // info 刷新线程列表（显式作用域未就绪时跳过，避免串区）
  const refreshThreads = useCallback(async () => {
    if (scoped && !scopeRoot) {
      return embeddedChatState.currentId;
    }
    const raw = await (scoped
      ? shell?.invoke('threads:listLightScoped', scopeRoot)
      : shell?.invoke('threads:listLight'));
    const rows =
      raw && typeof raw === 'object'
        ? (raw as { threads?: EmbeddedThreadRow[] }).threads
        : undefined;
    if (Array.isArray(rows)) {
      embeddedChatState.threads = rows;
      setThreads(rows);
    }
    return embeddedChatState.currentId;
  }, [scopeRoot, scoped, shell]);
  // info 写入消息
  const setMessages = useCallback(
    (updater: EmbeddedChatMessage[] | ((prev: EmbeddedChatMessage[]) => EmbeddedChatMessage[])) => {
      setMsgState((prev) => ({ ...prev, messages: applyUpdater(prev.messages, updater) }));
    },
    [],
  );
  // info 写入消息所属线程
  const setMessagesThreadId = useCallback(
    (updater: string | null | ((prev: string | null) => string | null)) => {
      setMsgState((prev) => ({ ...prev, threadId: applyUpdater(prev.threadId, updater) }));
    },
    [],
  );
  // info 切换当前线程（同步共享状态）
  const setCurrentIdWithState = useCallback((id: string | null) => {
    embeddedChatState.currentId = id;
    setCurrentId(id);
  }, []);
  return {
    threads,
    currentId,
    messages: msgState.messages,
    messagesThreadId: msgState.threadId,
    messagesRef,
    currentIdRef,
    setCurrentId: setCurrentIdWithState,
    loadMessages,
    refreshThreads,
    setMessages,
    setMessagesThreadId,
  };
}

// info 流式运行态桩
export function useStreamingChat() {
  const [awaitingReply, setAwaitingReply] = useState(embeddedChatState.awaitingReply);
  const [streamingThreadId, setStreamingThreadId] = useState(embeddedChatState.streamingThreadId);
  const [thoughtSecondsByThread, setThoughtSecondsByThread] = useState(
    embeddedChatState.thoughtSeconds,
  );
  const ipcInFlightChatThreadIdRef = useRef(new Set<string>());
  const ipcStreamNonceRef = useRef(new Map<string, number>());
  const offThreadStreamDraftsRef = useRef<Record<string, unknown>>({});
  const streamThreadRef = useRef<string | null>(null);
  const streamStartedAtRef = useRef<number | null>(null);
  const firstTokenAtRef = useRef<number | null>(null);
  // info 写入流式正文
  const setStreaming = useCallback(
    (updater: string | ((prev: string) => string)) =>
      embeddedChatStreamingStore.setStreaming(updater),
    [],
  );
  // info 开轮：登记 in-flight 与等待态
  const beginStream = useCallback((threadId: string) => {
    streamThreadRef.current = threadId;
    ipcInFlightChatThreadIdRef.current.add(threadId);
    embeddedChatState.streaming = '';
    setAwaitingReply(true);
    setStreamingThreadId(threadId);
    return (ipcStreamNonceRef.current.get(threadId) ?? 0) + 1;
  }, []);
  // info 收敛流式态
  const resetStreamingSession = useCallback(() => {
    embeddedChatState.streaming = '';
    setAwaitingReply(false);
    setStreamingThreadId(null);
  }, []);
  // info 空实现：路由清理/首 token/后台标记
  const noop = useCallback(() => undefined, []);
  // info 记录思考耗时
  const recordThoughtSeconds = useCallback((threadId: string, seconds: number) => {
    setThoughtSecondsByThread((prev) => ({ ...prev, [threadId]: seconds }));
    return seconds;
  }, []);
  return {
    setStreaming,
    awaitingReply,
    setAwaitingReply,
    streamingThreadId,
    setStreamingThreadId,
    thoughtSecondsByThread,
    beginStream,
    resetStreamingSession,
    clearInFlightIpcRouting: noop,
    ipcInFlightChatThreadIdRef,
    ipcStreamNonceRef,
    offThreadStreamDraftsRef,
    streamThreadRef,
    streamStartedAtRef,
    firstTokenAtRef,
    markFirstToken: noop,
    markAwaitingAsyncWork: noop,
    recordThoughtSeconds,
  };
}

// info 发送控制桩：调用运行时壳的 chat:send
export function useStreamingChatControls(runtime: {
  shell?: StubShell;
  currentId: string | null;
  composerMode: string;
  currentThreadModelId?: string;
  // info 宿主常驻知识库选择
  selectedKnowledgeBaseIds?: number[];
  beginStream: (id: string) => number;
  // info 编辑重发锚点（null 表示普通发送）
  resendFromUserIndex?: number | null;
  // info 编辑重发锚点写入（发送完成或失败后复位）
  setResendFromUserIndex: (value: number | null | ((prev: number | null) => number | null)) => void;
  // info 发送失败可见化（与真实实现同形）
  flashComposerAttachErr?: (message: string) => void;
}) {
  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;
  // info 发送一条消息：结构化片段按真实契约编码成本地 parts 与知识库 id
  const sendMessage = useCallback(
    async (
      text: string,
      opts?: {
        threadId?: string;
        modeOverride?: string;
        modelIdOverride?: string;
        segments?: YunaPanelSendSegments;
        // info 按轮联网开关
        webSearch?: boolean;
      },
    ) => {
      const rt = runtimeRef.current;
      const threadId = opts?.threadId ?? rt.currentId;
      if (!rt.shell || !threadId) {
        return;
      }
      // info 结构化片段按真实序列化契约编码成 parts + 知识库 id
      const structured = buildStubStructuredSendPayload(opts?.segments);
      // info 宿主常驻选择与内联 chip 合并去重
      const baseIds = Array.from(
        new Set([
          ...(rt.selectedKnowledgeBaseIds ?? []),
          ...(structured.knowledgeBaseIds ?? []),
        ]),
      );
      const knowledgeBaseIds = baseIds.length > 0 ? baseIds : undefined;
      const webSearchOption =
        opts?.webSearch !== undefined ? { webSearch: opts.webSearch } : {};
      // info 发送模型解析顺序：显式模型 > 线程级模型（与真实发送契约同口径）
      const effectiveModelId = (opts?.modelIdOverride || rt.currentThreadModelId || '').trim();
      const resendIdx = rt.resendFromUserIndex;
      // info 编辑重发：锚点存在时改走 chat:editResend，并复位锚点
      if (typeof resendIdx === 'number') {
        rt.setResendFromUserIndex(null);
        const result = (await rt.shell.invoke('chat:editResend', {
          threadId,
          visibleIndex: resendIdx,
          text,
          mode: opts?.modeOverride ?? rt.composerMode,
          ...structured,
          ...(knowledgeBaseIds ? { knowledgeBaseIds } : {}),
          ...webSearchOption,
          ...(effectiveModelId ? { modelId: effectiveModelId } : {}),
          streamNonce: rt.beginStream(threadId),
        })) as { ok?: boolean; error?: string } | undefined;
        // info 失败可见：把错误追加为失败气泡（与真实 hook 同形）
        if (!result?.ok) {
          rt.flashComposerAttachErr?.(result?.error ?? 'editResendFailed');
        }
        return;
      }
      const streamNonce = rt.beginStream(threadId);
      await rt.shell.invoke('chat:send', {
        threadId,
        text,
        mode: opts?.modeOverride ?? rt.composerMode,
        ...structured,
        ...(knowledgeBaseIds ? { knowledgeBaseIds } : {}),
        ...webSearchOption,
        ...(effectiveModelId ? { modelId: effectiveModelId } : {}),
        streamNonce,
      });
    },
    [],
  );
  // info 中止当前轮
  const abortActiveStream = useCallback(async () => {
    await runtimeRef.current.shell?.invoke('chat:abort', runtimeRef.current.currentId);
  }, []);
  return { sendMessage, abortActiveStream };
}

// info 事件订阅桩：按 chat 事件契约写入运行时
export function useStreamingChatSubscription(runtime: { shell?: StubShell }) {
  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;
  useEffect(() => {
    const shell = runtime.shell;
    if (!shell?.subscribeChat) {
      return undefined;
    }
    return shell.subscribeChat((raw) => {
      const rt = runtimeRef.current as unknown as {
        setStreaming: (updater: (prev: string) => string) => void;
        setMessages: (updater: (prev: EmbeddedChatMessage[]) => EmbeddedChatMessage[]) => void;
        setMessagesThreadId: (id: string) => void;
        setAwaitingReply: (value: boolean) => void;
        resetStreamingSession: () => void;
        setToolApprovalRequest: (request: typeof embeddedChatState.toolApproval) => void;
        setLastTurnUsage: (usage: unknown) => void;
        setCfgApprovalRequest: (value: unknown) => void;
        setRootUserInputRequest: (threadId: string, request: unknown) => void;
        setMistakeLimitRequest: (value: unknown) => void;
        setFirstChunkGateRequest: (value: unknown) => void;
      };
      const event = raw as {
        type?: string;
        text?: string;
        threadId?: string;
        approvalId?: string;
        toolName?: string;
        usage?: unknown;
        request?: unknown;
      };
      if (event.type === 'delta' && typeof event.text === 'string') {
        rt.setStreaming((prev) => prev + event.text);
        return;
      }
      if (event.type === 'done') {
        rt.setMessages((prev) => [...prev, { role: 'assistant', content: event.text ?? '' }]);
        rt.setMessagesThreadId(event.threadId ?? '');
        if (event.usage) {
          rt.setLastTurnUsage(event.usage);
        }
        rt.resetStreamingSession();
        return;
      }
      if (event.type === 'tool_approval_request' && event.approvalId) {
        rt.setToolApprovalRequest({
          approvalId: event.approvalId,
          toolName: event.toolName ?? 'tool',
        });
        return;
      }
      // info 交互门：直接转交运行时（适配层负责降级）
      if (event.type === 'cfg_approval_request') {
        rt.setCfgApprovalRequest(event);
        return;
      }
      if (event.type === 'user_input_request') {
        rt.setRootUserInputRequest(event.threadId ?? '', event.request);
        return;
      }
      if (event.type === 'agent_mistake_limit') {
        rt.setMistakeLimitRequest(event);
        return;
      }
      if (event.type === 'agent_first_chunk_gate') {
        rt.setFirstChunkGateRequest(event);
      }
    });
  }, [runtime.shell]);
}
