import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  usePetTaskAbort,
  usePetTaskMessages,
  usePetTasksList,
} from '../../../../../apis/ai/petDesktop';
import type {
  PetTaskListResponse,
  PetTaskMessagesResponse,
  PetTaskThreadRow,
  PetTaskWorkspaceGroup,
} from '../../../../../apis/ai/petDesktop';
import type { ChatMessage } from '../../../../../../packages/ide/src/features/yuna/types/threadTypes';

/** 列表轮询间隔（毫秒；运行态变化由轮询感知） */
const LIST_POLL_MS = 5000;

/** 当前选中会话（跨分组查找结果） */
export type PetTaskSelectedThread = {
  /** 会话行 */
  row: PetTaskThreadRow;
  /** 归属工作区展示名 */
  workspaceName: string;
};

/** 任务面板数据控制器 */
export type PetTasksController = {
  /** 工作区分组 */
  groups: PetTaskWorkspaceGroup[];
  /** 运行中会话总数 */
  runningCount: number;
  /** 列表加载中 */
  listLoading: boolean;
  /** 列表错误 */
  listError: string | null;
  /** 手动刷新列表 */
  refresh: (showLoading?: boolean) => Promise<void>;
  /** 当前选中会话 id */
  selectedThreadId: string | null;
  /** 当前选中会话（含工作区名） */
  selectedThread: PetTaskSelectedThread | null;
  /** 选中会话并拉取历史 */
  selectThread: (threadId: string) => void;
  /** 选中会话的历史消息 */
  messages: ChatMessage[];
  /** 详情加载中 */
  messagesLoading: boolean;
  /** 详情错误 */
  messagesError: string | null;
  /** 终止指定会话（成功后自动刷新列表与详情） */
  abortThread: (threadId: string) => Promise<boolean>;
  /** 正在终止的会话 id */
  abortingThreadId: string | null;
  /** 终止错误 */
  abortError: string | null;
  /** 清除终止错误 */
  clearAbortError: () => void;
};

/** 任务面板数据控制器（列表轮询 + 详情按需拉取 + 终止刷新） */
export const usePetTasks = (open: boolean): PetTasksController => {
  /** ide 对话 RPC（列表/详情/终止复用同一 nodeServer 路由） */
  const [, fetchList] = usePetTasksList();
  const [, fetchMessages] = usePetTaskMessages();
  const [, fetchAbort] = usePetTaskAbort();

  /** 列表状态 */
  const [groups, setGroups] = useState<PetTaskWorkspaceGroup[]>([]);
  const [runningCount, setRunningCount] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  /** 选中与详情状态 */
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);

  /** 终止状态 */
  const [abortingThreadId, setAbortingThreadId] = useState<string | null>(null);
  const [abortError, setAbortError] = useState<string | null>(null);

  /** 请求序号（丢弃过期响应） */
  const listSeqRef = useRef(0);
  const messagesSeqRef = useRef(0);
  /** 当前选中会话引用（回调读取最新值，避免闭包陈旧） */
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedThreadId;
  /** 终止进行中标记（防重复提交） */
  const abortingRef = useRef(false);

  /** 拉取跨工作区会话列表（showLoading=false 用于轮询静默刷新） */
  const refresh = useCallback(
    async (showLoading = true): Promise<void> => {
      const seq = ++listSeqRef.current;
      if (showLoading) {
        setListLoading(true);
      }
      try {
        const response = await fetchList({
          data: { action: 'threads:listAllGrouped', args: [], yunaWinId: '' },
        });
        const payload = response?.data as PetTaskListResponse | undefined;
        if (seq !== listSeqRef.current) {
          return;
        }
        if (!payload?.ok) {
          setListError(payload?.error ?? '任务列表加载失败');
          return;
        }
        const nextGroups = payload.groups ?? [];
        setGroups(nextGroups);
        setRunningCount(payload.runningCount ?? 0);
        setListError(null);
        // info 选中会话已不存在（被删除/归档）时清空详情
        const current = selectedRef.current;
        if (current && !nextGroups.some((group) => group.threads.some((t) => t.id === current))) {
          setSelectedThreadId(null);
          setMessages([]);
        }
      } catch {
        if (seq === listSeqRef.current) {
          setListError('任务列表加载失败');
        }
      } finally {
        if (showLoading) {
          setListLoading(false);
        }
      }
    },
    [fetchList],
  );

  /** 拉取指定会话历史消息 */
  const loadMessages = useCallback(
    async (threadId: string): Promise<void> => {
      const seq = ++messagesSeqRef.current;
      setMessagesLoading(true);
      setMessagesError(null);
      try {
        const response = await fetchMessages({
          data: { action: 'threads:messages', args: [threadId], yunaWinId: '' },
        });
        const payload = response?.data as PetTaskMessagesResponse | undefined;
        if (seq !== messagesSeqRef.current) {
          return;
        }
        if (!payload?.ok) {
          setMessages([]);
          setMessagesError(payload?.error ?? '会话详情加载失败');
          return;
        }
        setMessages(payload.messages ?? []);
      } catch {
        if (seq === messagesSeqRef.current) {
          setMessages([]);
          setMessagesError('会话详情加载失败');
        }
      } finally {
        if (seq === messagesSeqRef.current) {
          setMessagesLoading(false);
        }
      }
    },
    [fetchMessages],
  );

  /** 选中会话并加载详情 */
  const selectThread = useCallback(
    (threadId: string): void => {
      setSelectedThreadId(threadId);
      setAbortError(null);
      void loadMessages(threadId);
    },
    [loadMessages],
  );

  /** 面板打开期间轮询列表（运行态/新会话实时感知；静默刷新不触发加载态闪烁） */
  useEffect(() => {
    if (!open) {
      return;
    }
    void refresh(true);
    const timer = window.setInterval(() => {
      void refresh(false);
    }, LIST_POLL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [open, refresh]);

  /** 卸载时作废在途响应，避免卸载后 setState */
  useEffect(
    () => () => {
      listSeqRef.current += 1;
      messagesSeqRef.current += 1;
    },
    [],
  );

  /** 终止会话（复用 ide 中止语义，成功后刷新列表与当前详情） */
  const abortThread = useCallback(
    async (threadId: string): Promise<boolean> => {
      if (abortingRef.current) {
        return false;
      }
      abortingRef.current = true;
      setAbortingThreadId(threadId);
      setAbortError(null);
      try {
        const response = await fetchAbort({
          data: { action: 'chat:abort', args: [threadId], yunaWinId: '' },
        });
        const payload = response?.data as { ok?: boolean; error?: string } | undefined;
        if (!payload?.ok) {
          setAbortError(payload?.error ?? '终止会话失败');
          return false;
        }
        await refresh();
        if (selectedRef.current === threadId) {
          await loadMessages(threadId);
        }
        return true;
      } catch {
        setAbortError('终止会话失败');
        return false;
      } finally {
        abortingRef.current = false;
        setAbortingThreadId(null);
      }
    },
    [fetchAbort, refresh, loadMessages],
  );

  /** 当前选中会话（跨分组查找） */
  const selectedThread = useMemo<PetTaskSelectedThread | null>(() => {
    if (!selectedThreadId) {
      return null;
    }
    for (const group of groups) {
      const row = group.threads.find((t) => t.id === selectedThreadId);
      if (row) {
        return { row, workspaceName: group.name };
      }
    }
    return null;
  }, [groups, selectedThreadId]);

  /** 选中会话运行中时同步刷新详情（只读详情随轮次产出更新） */
  const selectedRunning = selectedThread?.row.running ?? false;
  const selectedId = selectedThread?.row.id ?? null;
  useEffect(() => {
    if (!open || !selectedRunning || !selectedId) {
      return;
    }
    const timer = window.setInterval(() => {
      void loadMessages(selectedId);
    }, LIST_POLL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [open, selectedRunning, selectedId, loadMessages]);

  /** 清除终止错误 */
  const clearAbortError = useCallback(() => {
    setAbortError(null);
  }, []);

  return useMemo(
    () => ({
      groups,
      runningCount,
      listLoading,
      listError,
      refresh,
      selectedThreadId,
      selectedThread,
      selectThread,
      messages,
      messagesLoading,
      messagesError,
      abortThread,
      abortingThreadId,
      abortError,
      clearAbortError,
    }),
    [
      groups,
      runningCount,
      listLoading,
      listError,
      refresh,
      selectedThreadId,
      selectedThread,
      selectThread,
      messages,
      messagesLoading,
      messagesError,
      abortThread,
      abortingThreadId,
      abortError,
      clearAbortError,
    ],
  );
};
