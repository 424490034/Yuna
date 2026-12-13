/**
 * 回退会话编排：定位目标消息、调用主进程回退通道、回退后提示与撤销。
 * 组件只负责渲染面板与接线，落库时序与撤销幂等集中在 hook 内。
 */
import { useCallback, useRef, useState } from 'react';
import type { TFunction } from '../i18n';
import type { ChatMessage } from '../types/threadTypes';
import type { SessionGraphPayload } from '../types/sessionGraphTypes';
import type { ComposerSegment } from '../utils/composerSegments';
import {
  cloneComposerSegments,
  countTurnsAfter,
  createRewindUndoRegistry,
  createTurnActionLock,
  findPersistedMessageIndex,
  type RewindUndoRecord,
} from '../utils/turnActionsCore';
import { showStatusToast } from '../utils/statusToastStore';

/** 回退面板状态 */
export interface RewindPanelState {
  /** 初始定位消息下标 */
  startIndex: number;
}

/** 主进程回退结果最小形状 */
type RewindRpcResult = {
  ok?: boolean;
  error?: string;
  leafEntryId?: string;
  droppedCount?: number;
};

/** 主进程分叉结果最小形状 */
type ForkRpcResult = {
  ok?: boolean;
  error?: string;
  id?: string;
  title?: string;
};

/** hook 参数 */
export interface UseRewindSessionParams {
  /** 当前会话 id */
  threadId: string | null;
  /** 当前展示消息 */
  messages: readonly ChatMessage[];
  /** 回退前草稿片段按需读取（文本与附件 chip；避免根组件随打字重渲染） */
  getDraftSegments: () => readonly ComposerSegment[];
  /** 恢复草稿片段 */
  restoreDraft: (segments: ComposerSegment[]) => void;
  /** 回退或撤销后刷新消息 */
  onReloadMessages?: (threadId: string) => Promise<void> | void;
  /** 分叉成功后切换到新会话 */
  onOpenThread?: (threadId: string) => Promise<void> | void;
  /** 翻译函数 */
  t: TFunction;
  /** 平台 shell */
  shell: Window['yunaShell'] | undefined;
}

/** hook 返回值 */
export interface UseRewindSessionResult {
  /** 面板状态；null 表示关闭 */
  panel: RewindPanelState | null;
  /** 落库中 */
  busy: boolean;
  /** 线程分支图投影（读取中或失败时为 null） */
  graph: SessionGraphPayload | null;
  /** 分支图读取中 */
  graphLoading: boolean;
  /** 在指定消息上打开面板 */
  open: (messageId: string) => void;
  /** 关闭面板 */
  close: () => void;
  /** 确认回退到指定下标或指定消息（保留该消息） */
  confirm: (targetIndex: number, messageId?: string) => Promise<void>;
  /** 从指定消息分叉为新会话 */
  forkFrom: (messageId: string) => Promise<void>;
}

/** 回退动作编排 */
export function useRewindSession({
  threadId,
  messages,
  getDraftSegments,
  restoreDraft,
  onReloadMessages,
  onOpenThread,
  t,
  shell,
}: UseRewindSessionParams): UseRewindSessionResult {
  // info 面板定位状态；关闭时 null
  const [panel, setPanel] = useState<RewindPanelState | null>(null);
  // info 落库中标记：驱动面板按钮 loading 与重复点击拦截
  const [busy, setBusy] = useState(false);
  // info 线程分支图：打开面板时按需读取，关闭后释放
  const [graph, setGraph] = useState<SessionGraphPayload | null>(null);
  // info 分支图读取中标记
  const [graphLoading, setGraphLoading] = useState(false);
  // info 并发锁：同一时刻只允许一个回退/撤销/分叉落库
  const lockRef = useRef(createTurnActionLock());
  // info 撤销登记表：令牌取出即消费，保证重复点击撤销只执行一次
  const undoRegistryRef = useRef(createRewindUndoRegistry());
  // info 分支图请求序号：关闭或重新打开后丢弃迟到响应
  const graphRequestRef = useRef(0);

  /** 打开回退面板并定位到目标消息 */
  const open = useCallback(
    (messageId: string) => {
      const index = findPersistedMessageIndex(messages, messageId);
      if (index < 0) {
        return;
      }
      setPanel({ startIndex: index });
      setGraph(null);
      const requestId = graphRequestRef.current + 1;
      graphRequestRef.current = requestId;
      if (!threadId || !shell) {
        setGraphLoading(false);
        return;
      }
      setGraphLoading(true);
      void shell
        .invoke('threads:sessionGraph', threadId)
        .then((result) => {
          if (graphRequestRef.current !== requestId) {
            return;
          }
          const payload = (result as { graph?: SessionGraphPayload | null } | null)?.graph;
          setGraph(payload && Array.isArray(payload.nodes) ? payload : null);
        })
        .catch(() => {
          if (graphRequestRef.current === requestId) {
            setGraph(null);
          }
        })
        .finally(() => {
          if (graphRequestRef.current === requestId) {
            setGraphLoading(false);
          }
        });
    },
    [messages, shell, threadId]
  );

  /** 关闭回退面板 */
  const close = useCallback(() => {
    graphRequestRef.current += 1;
    setPanel(null);
    setGraph(null);
    setGraphLoading(false);
  }, []);

  /** 执行撤销：恢复被截断的 leaf 与回退前草稿 */
  const undo = useCallback(
    async (token: string) => {
      const record: RewindUndoRecord | null = undoRegistryRef.current.take(token);
      if (!record) {
        return;
      }
      if (!shell || !record.leafEntryId) {
        showStatusToast({ message: t('agent.rewind.undoFailed', { reason: '' }), tone: 'error' });
        return;
      }
      try {
        const result = (await shell.invoke('thread:restoreLeaf', {
          threadId: record.threadId,
          leafEntryId: record.leafEntryId,
        })) as RewindRpcResult | null;
        if (!result?.ok) {
          showStatusToast({ message: t('agent.rewind.undoFailed', { reason: result?.error ?? '' }), tone: 'error' });
          return;
        }
        restoreDraft(cloneComposerSegments(record.draftSegments));
        await onReloadMessages?.(record.threadId);
        showStatusToast({ message: t('agent.rewind.undoDone'), tone: 'success' });
      } catch {
        showStatusToast({ message: t('agent.rewind.undoFailed', { reason: '' }), tone: 'error' });
      }
    },
    [onReloadMessages, restoreDraft, shell, t]
  );

  /** 确认回退：截断目标消息之后的轮次并展示可撤销提示 */
  const confirm = useCallback(
    async (targetIndex: number, messageId?: string) => {
      // info 侧分支条目不在当前展示列表：直接使用节点 id 作为回退目标
      const targetMessageId = messageId ?? messages[targetIndex]?.id;
      if (!threadId || !shell || !targetMessageId) {
        return;
      }
      if (!lockRef.current.tryAcquire()) {
        return;
      }
      setBusy(true);
      try {
        const draft = cloneComposerSegments(getDraftSegments());
        const turns = targetIndex >= 0 ? countTurnsAfter(messages, targetIndex) : 0;
        const result = (await shell.invoke('thread:rewind', {
          threadId,
          targetMessageId,
        })) as RewindRpcResult | null;
        if (!result?.ok) {
          showStatusToast({ message: t('agent.rewind.failed', { reason: result?.error ?? '' }), tone: 'error' });
          return;
        }
        setPanel(null);
        const token = undoRegistryRef.current.put({
          threadId,
          leafEntryId: result.leafEntryId ?? '',
          draftSegments: draft,
        });
        // info 回退提示停留约 6 秒，撤销按钮消费一次性令牌
        showStatusToast({
          message: t('agent.rewind.done', { count: turns }),
          tone: 'success',
          action: { label: t('agent.rewind.undo'), run: () => void undo(token) },
          ttlMs: 6000,
        });
        await onReloadMessages?.(threadId);
      } catch {
        showStatusToast({ message: t('agent.rewind.failed', { reason: '' }), tone: 'error' });
      } finally {
        lockRef.current.release();
        setBusy(false);
      }
    },
    [getDraftSegments, messages, onReloadMessages, shell, t, threadId, undo]
  );

  /** 从指定消息分叉为新会话并切换过去 */
  const forkFrom = useCallback(
    async (messageId: string) => {
      if (!threadId || !shell || !messageId) {
        return;
      }
      if (!lockRef.current.tryAcquire()) {
        return;
      }
      setBusy(true);
      try {
        const result = (await shell.invoke('thread:forkFrom', {
          threadId,
          targetMessageId: messageId,
        })) as ForkRpcResult | null;
        if (!result?.ok || !result.id) {
          showStatusToast({ message: t('agent.fork.failed', { reason: result?.error ?? '' }), tone: 'error' });
          return;
        }
        await onOpenThread?.(result.id);
      } catch {
        showStatusToast({ message: t('agent.fork.failed', { reason: '' }), tone: 'error' });
      } finally {
        lockRef.current.release();
        setBusy(false);
      }
    },
    [onOpenThread, shell, t, threadId]
  );

  return { panel, busy, graph, graphLoading, open, close, confirm, forkFrom };
}
