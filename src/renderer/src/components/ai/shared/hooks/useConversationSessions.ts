// info useConversationSessions — 通用会话管理器（合并 edge/terminal 实现）
// info 按 featureType 分发到对应 Feature Agent，统一 edge/terminal/desktop/wallpaper/app 的会话管理
// info options.defaultTitle 控制新建会话的默认标题（terminal 用 "新会话"，其他 feature 不传依赖后端）
// info options.refreshAfterStream 控制流结束后自动刷新列表（terminal 特有，同步 title/messageCount 变更）

import { useState, useCallback, useEffect, useRef } from 'react';
import {
  useAISessions,
  useAISession,
  useAICreateSession,
  useAIClearSession,
  useAIRenameSession,
  useAIClearAllSessions,
} from '../../../../apis/ai/sessions';
import type { UseAiChatResult } from './useAiChat';
import type { AiChatMessage } from './useAiChat';
import { removeSessionStore, removeSessionStoresByFeature } from './useAiChat';
import { useUnifiedStreamSendingStore } from '../stores/unifiedStreamSending';
import type { UnifiedStreamSendingState } from '../stores/unifiedStreamSending';
import type { FeatureType } from '../types';

// info 历史消息响应项（来自 sessions.ts getSession，含完整 id/parts/createdAt）
interface SessionMessageResponse {
  // info 消息 ID（数据库真实 ID）
  id: string;
  // info 角色
  role: string;
  // info 文本内容
  content: string;
  // info 结构化 parts
  parts?: unknown;
  // info 创建时间戳
  createdAt: number;
  // info 消息状态
  status: string;
  // info Token 用量
  tokenUsage?: unknown;
}

// info 会话列表项（轻量元数据）
export interface ConversationSessionItem {
  id: string;
  title: string;
  lastActiveAt: number;
  messageCount: number;
}

// info 会话管理者接口
export interface UseConversationSessions {
  list: ConversationSessionItem[];
  loading: boolean;
  activeSessionId: string | null;
  activeTitle: string;
  select: (id: string) => Promise<void>;
  createNew: () => Promise<void>;
  ensureActiveSession: (initialTitle?: string) => Promise<string>;
  remove: (id: string) => Promise<void>;
  rename: (id: string, title: string) => Promise<void>;
  clearAll: () => Promise<void>;
}

// info 可选配置
export interface UseConversationSessionsOptions {
  // info 新建会话的默认标题（terminal 传 "新会话"，其他 feature 不传依赖后端）
  defaultTitle?: string;
  // info 流结束后自动刷新会话列表（terminal 特有）
  refreshAfterStream?: boolean;
  // info 会话切换回调（当 activeSessionId 变化时通知父组件同步 sessionKey，解决 storeKey 隔离问题）
  onSessionChange?: (id: string) => void;
}

// info IPC 自动命名事件通道（与主进程 sessionNamingService.SESSION_AUTO_RENAMED_CHANNEL 对齐）
const SESSION_AUTO_RENAMED_CHANNEL = 'ai:session-auto-renamed';

export function useConversationSessions(
  featureType: FeatureType,
  chat?: UseAiChatResult | null,
  options?: UseConversationSessionsOptions,
): UseConversationSessions {
  // info 通用会话 API（按 featureType 分发到对应 Feature Agent）
  const [sessionsData, fetchSessions] = useAISessions(featureType);
  const [listLoading, setListLoading] = useState(true);

  // info 用 ref 持有 fetchSessions 最新引用，避免 useEffect 因函数引用变化而死循环
  const fetchSessionsRef = useRef(fetchSessions);
  fetchSessionsRef.current = fetchSessions;

  // info 自动拉取会话列表（仅首次挂载时执行）
  useEffect(() => {
    let cancelled = false;
    setListLoading(true);
    fetchSessionsRef
      .current({ data: { featureType } })
      .then(() => {
        if (!cancelled) setListLoading(false);
      })
      .catch(() => {
        if (!cancelled) setListLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // info featureType 在此 hook 生命周期内固定，不加入依赖避免 effect 重建
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { getSession } = useAISession();
  const { createSession: apiCreateSession } = useAICreateSession();
  const { clearSession: apiClearSession } = useAIClearSession();
  const { renameSession: apiRenameSession } = useAIRenameSession();
  const { clearAllSessions: apiClearAllSessions } = useAIClearAllSessions();

  // info 本地会话列表（与远程同步，手动操作时乐观更新）
  const [localList, setLocalList] = useState<ConversationSessionItem[]>([]);
  // info 当前活跃会话 ID（空字符串时 useAiChat sessionKey 回退 'default'）
  const [activeSessionId, setActiveSessionId] = useState<string>('');

  // info 用 ref 持有 chat 最新引用（可选 — 独立模式无 chat 实例，历史由 useTopicMessages 拉取）
  const chatRef = useRef<UseAiChatResult | undefined>(chat);
  chatRef.current = chat;

  // info 追踪是否已完成首次初始化（避免首次加载时重复 effect）
  const initializedRef = useRef(false);

  // info 用 ref 持有 getSession 最新引用，避免 effect 因函数引用变化而频繁触发
  const getSessionRef = useRef(getSession);
  getSessionRef.current = getSession;

  // info 同步远程会话列表到本地，首次加载时选中第一个会话并预加载历史
  // info 重构：移除"空历史自动创建首个会话"，改为首问时懒创建（ensureActiveSession）
  useEffect(() => {
    let cancelled = false;
    // info sessionsData.data = Axios response.data（HTTP 响应体）
    // info 服务端 listSessions 返回 { data: { sessions: [...] } }
    // info 因此正确提取路径为 .data.data.sessions
    const remote: ConversationSessionItem[] =
      (
        sessionsData?.data as
          | { data?: { sessions?: ConversationSessionItem[] } }
          | undefined
      )?.data?.sessions ?? [];
    setLocalList(remote);

    // info 首次加载：有历史会话则选中第一个并预加载历史，无会话则保持空（首问时懒创建）
    if (!initializedRef.current) {
      initializedRef.current = true;
      if (remote.length > 0) {
        const firstId = remote[0].id;
        getSessionRef
          .current(featureType, firstId)
          .then((result) => {
            if (cancelled) return;
            const rawMessages = (result?.data?.data?.messages ?? []) as SessionMessageResponse[];
            // info 使用数据库真实 ID，废弃 hist-${id}-${i} 模板生成
            const aiMessages: AiChatMessage[] = rawMessages.map((m) => ({
              id: m.id,
              role: m.role as 'user' | 'assistant',
              content: m.content,
              timestamp: m.createdAt ?? 0,
            }));
            // info 预加载历史到目标会话内存槽位，再切换 activeSessionId
            // info 独立模式（无 chat）跳过内存预加载 — 历史由 useTopicMessages 按 topicId 拉取
            if (chatRef.current) {
              chatRef.current.loadMessagesForSession(firstId, aiMessages);
            }
            options?.onSessionChange?.(firstId);
            setActiveSessionId(firstId);
          })
          .catch(() => {
            // info 拉取失败仍切换会话，展示空消息列表
            if (!cancelled) {
              options?.onSessionChange?.(firstId);
              setActiveSessionId(firstId);
            }
          });
      }
      // info 历史为空时不再自动创建会话，首问发送时由 ensureActiveSession 懒创建
    }
    return () => {
      cancelled = true;
    };
    // info sessionsData 是通知源；getSessionRef 持有最新引用，featureType/defaultTitle 在 hook 生命周期内固定
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionsData]);

  // info 监听主进程 AI 自动命名事件，本地乐观更新标题
  useEffect(() => {
    const handler = (...args: unknown[]): void => {
      // info 事件 payload 为第二个参数（preload 剥离 event 后首个业务参数）
      const eventPayload = args[0] as
        | { conversationId?: string; title?: string }
        | undefined;
      if (eventPayload?.conversationId && eventPayload.title) {
        const newTitle = eventPayload.title;
        setLocalList((prev) =>
          prev.map((s) =>
            s.id === eventPayload!.conversationId
              ? { ...s, title: newTitle }
              : s,
          ),
        );
      }
    };
    const unsub =
      window.electron?.ipcRenderer.on(SESSION_AUTO_RENAMED_CHANNEL, handler) ??
      (() => {});
    return unsub;
  }, []);

  // info 保持 activeSessionId 的最新引用（供 select 闭包使用）
  const activeSessionIdRef = useRef(activeSessionId);
  activeSessionIdRef.current = activeSessionId;

  // info 会话切换竞态防护：递增 ID 跟踪最新请求，响应到达后校验是否过期
  const selectRequestIdRef = useRef(0);

  // info 保持 localList 的最新引用（供 remove 闭包使用，避免 localList 变化导致 remove 重建）
  const localListRef = useRef(localList);
  localListRef.current = localList;

  // info 保持 options 的最新引用，避免 useCallback 因 options 引用变化而重建
  const optionsRef = useRef(options);
  optionsRef.current = options;

  // info 调整后的默认标题
  const defaultTitle = options?.defaultTitle;

  // info 切换会话：拉主进程历史消息 → loadMessagesForSession 预加载到目标会话内存槽位 → 切换 activeSessionId
  // info 重构后：每个会话拥有独立 storeKey（featureType:conversationId），切换即切换内存槽位，不残留旧会话状态
  // info 竞态防护：每次 select 递增 requestId，响应到达后校验是否为最新请求
  const select = useCallback(
    async (id: string) => {
      if (id === activeSessionIdRef.current) return;

      // info 流式进行中则停止（独立模式流由统一流体系管理，切走后后台继续，无需中止）
      const c = chatRef.current;
      if (c?.isStreaming) {
        c.stopGeneration();
      }

      // info 分配请求 ID，用于竞态防护
      const requestId = ++selectRequestIdRef.current;

      // info 从主进程拉历史消息
      const result = await getSession(featureType, id);

      // info 竞态校验：如果这不是最新的请求，丢弃响应
      if (requestId !== selectRequestIdRef.current) return;

      const rawMessages = (result?.data?.data?.messages ?? []) as SessionMessageResponse[];

      // info 转换为 AiChatMessage 格式，使用数据库真实 ID（废弃 hist-${id}-${i} 模板）
      const aiMessages: AiChatMessage[] = rawMessages.map((m) => ({
        id: m.id,
        role: m.role as 'user' | 'assistant',
        content: m.content,
        timestamp: m.createdAt ?? 0,
      }));

      // info 预加载历史到目标会话内存槽位，再切换 activeSessionId
      // info 独立模式（无 chat）跳过内存预加载 — 历史由 useTopicMessages 按 topicId 拉取
      if (c) {
        c.loadMessagesForSession(id, aiMessages);
      }
      optionsRef.current?.onSessionChange?.(id);
      setActiveSessionId(id);
    },
    [getSession, featureType],
  );

  // info 新建会话
  // info 先清空当前 UI 展示的消息避免残留，再切换到新会话的内存槽位
  const createNew = useCallback(async () => {
    const result = await apiCreateSession(featureType, defaultTitle);
    const session = result?.data?.data?.session;
    if (!session) return;

    // info 清空当前会话的消息（sessionKey 未切换前，clearMessages 作用于当前 storeKey）
    // info 独立模式（无 chat）跳过 — chatId 切换后新 Chat 实例消息为空，历史由 useTopicMessages 重拉
    chatRef.current?.clearMessages();

    // info 通知父组件同步 sessionKey，使 useAiChat 切换到新会话的 storeKey
    optionsRef.current?.onSessionChange?.(session.id);
    setActiveSessionId(session.id);

    // info 乐观更新列表（新会话置顶）
    setLocalList((prev) => [
      {
        id: session.id,
        title: session.title,
        lastActiveAt: Date.now(),
        messageCount: 0,
      },
      ...prev,
    ]);
  }, [apiCreateSession, featureType, defaultTitle]);

  // info 懒创建当前会话（不清空消息），返回活跃会话 id
  // info 与 createNew 区别：createNew 是显式"新建空白会话"会清空消息；本方法用于首问自动建会，保留待发送输入态
  const ensureActiveSession = useCallback(async (initialTitle?: string): Promise<string> => {
    // info 已有活跃会话直接返回其 id，避免重复创建
    if (activeSessionIdRef.current) return activeSessionIdRef.current;

    // info 创建新会话并选中（乐观置顶列表，不清空消息，不调用 clearMessages）
    // info initialTitle 由首问发送方传入（消息前 20 字），无则走 defaultTitle
    const title = initialTitle ?? defaultTitle;
    const result = await apiCreateSession(featureType, title);
    const session = result?.data?.data?.session;
    if (!session) throw new Error('创建会话失败');

    optionsRef.current?.onSessionChange?.(session.id);
    setActiveSessionId(session.id);
    setLocalList((prev) => [
      {
        id: session.id,
        title: session.title,
        lastActiveAt: Date.now(),
        messageCount: 0,
      },
      ...prev,
    ]);
    return session.id;
  }, [apiCreateSession, featureType, defaultTitle]);

  // info 删除会话
  const remove = useCallback(
    async (id: string) => {
      await apiClearSession(featureType, id);
      setLocalList((prev) => prev.filter((s) => s.id !== id));

      // info 清理被删除会话的内存槽位，防止内存泄漏
      const deletedStoreKey = `${featureType}:${id}`;
      removeSessionStore(deletedStoreKey);
      // info 同步回收统一流发送状态键（防键无限累积）
      useUnifiedStreamSendingStore.getState().clearTopic(deletedStoreKey);

      if (id === activeSessionIdRef.current) {
        const remaining = localListRef.current.filter((s) => s.id !== id);
        if (remaining.length > 0) {
          await select(remaining[0].id);
        } else {
          // info 无剩余会话时清空 activeSessionId，首问时由 ensureActiveSession 懒创建
          setActiveSessionId('');
        }
      }
    },
    [apiClearSession, featureType, select],
  );

  // info 重命名会话
  const rename = useCallback(
    async (id: string, title: string) => {
      await apiRenameSession(featureType, id, title);
      setLocalList((prev) =>
        prev.map((s) => (s.id === id ? { ...s, title } : s)),
      );
    },
    [apiRenameSession, featureType],
  );

  // info 清除当前 featureType 的所有会话
  // info 清空后端所有会话记录、前端所有内存槽位，并重置活跃会话为无
  const clearAll = useCallback(async () => {
    // info 清空后端所有会话
    await apiClearAllSessions(featureType);

    // info 清空前端当前 featureType 所有内存槽位（触发对应 slot 的 UI 重渲染）
    removeSessionStoresByFeature(featureType);
    // info 同步回收统一流发送状态键（防键无限累积）
    useUnifiedStreamSendingStore.getState().clearByPrefix(`${featureType}:`);

    // info 重置本地状态
    setLocalList([]);
    setActiveSessionId('');
  }, [apiClearAllSessions, featureType]);

  // info 流结束后自动刷新会话列表（同步 title/messageCount 变更）
  // info 通知源双轨：桥接模式（chat 注入）用 chat.isStreaming；独立模式用 unifiedStreamSending store
  // info （topic 形态 = <featureType>:<conversationId>，与 IpcChatTransport buildEdgeTopicId 对齐）
  const unifiedTopicId = activeSessionId ? `${featureType}:${activeSessionId}` : '';
  const unifiedSending = useUnifiedStreamSendingStore((s: UnifiedStreamSendingState) =>
    unifiedTopicId ? (s.sendingByTopic[unifiedTopicId] ?? false) : false,
  );

  // info 桥接模式通知源：chat.isStreaming 从 true → false 触发刷新
  const prevStreamingRef = useRef(chat?.isStreaming);
  useEffect(() => {
    if (
      options?.refreshAfterStream &&
      prevStreamingRef.current &&
      !chat?.isStreaming
    ) {
      fetchSessionsRef.current({ data: { featureType } }).catch(() => {});
    }
    prevStreamingRef.current = chat?.isStreaming;
    // info chat.isStreaming 是通知源，featureType 在 hook 生命周期内固定
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat?.isStreaming, options?.refreshAfterStream]);

  // info 独立模式通知源：unifiedStreamSending 从 true → false 触发刷新
  const prevUnifiedRef = useRef(unifiedSending);
  useEffect(() => {
    if (
      options?.refreshAfterStream &&
      prevUnifiedRef.current &&
      !unifiedSending
    ) {
      fetchSessionsRef.current({ data: { featureType } }).catch(() => {});
    }
    prevUnifiedRef.current = unifiedSending;
    // info unifiedSending 是通知源，featureType 在 hook 生命周期内固定
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unifiedSending, options?.refreshAfterStream]);

  // info 当前会话标题
  const activeTitle =
    localList.find((s) => s.id === activeSessionId)?.title ?? '';

  return {
    list: localList,
    loading: listLoading,
    activeSessionId,
    activeTitle,
    select,
    createNew,
    ensureActiveSession,
    remove,
    rename,
    clearAll,
  };
}
