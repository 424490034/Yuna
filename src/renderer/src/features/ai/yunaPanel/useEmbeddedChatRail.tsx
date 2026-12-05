// info 嵌入抽屉的对话 Tab 栏：把 yuna 线程数据装配成 EditorChatRail 所需属性（与 IDE editor 右抽屉同一套 UI）
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AgentSidebarThreadItem } from '../../../../packages/ide/src/features/yuna/panelEntry';
import type {
  EditorChatRailProps,
  ThreadInfo,
} from '../../../../packages/ide/src/features/yuna/panelEntry';
import type { YunaPanelProps } from './types';

// info 删除二次确认窗口（毫秒，与 IDE 侧一致）
const DELETE_CONFIRM_MS = 2500;

// info 平台壳类型
type YunaShell = NonNullable<Window['yunaShell']>;

// info hook 入参
export interface UseEmbeddedChatRailParams {
  // info 翻译函数（yuna I18n 作用域内）
  t: YunaPanelProps['t'];
  // info 平台壳
  shell: YunaShell | undefined;
  // info 线程列表（useThreads）
  threads: ThreadInfo[];
  // info 当前线程 id
  currentId: string | null;
  // info 当前工作区根（线程归属）
  workspaceRoot?: string;
  // info 切换线程
  selectThread: (threadId: string) => Promise<void>;
  // info 新建线程
  createThread: () => Promise<void>;
  // info 刷新线程列表
  refreshThreads: () => Promise<unknown>;
  // info 当前线程是否在等待回复（线程行状态）
  awaitingReply: boolean;
  // info 抽屉关闭回调（存在时渲染关闭按钮）
  onClose?: () => void;
}

// info 判断主进程是否明确返回失败
function isFailedResult(value: unknown): boolean {
  if (!value || typeof value !== 'object') {
    return false;
  }
  return (value as { ok?: unknown }).ok === false;
}

// info 归一化工作区根（空白视为未绑定）
function normalizeRoot(value: string | undefined): string | null {
  const text = (value ?? '').trim();
  return text.length > 0 ? text : null;
}

// info 装配对话 Tab 栏属性
export function useEmbeddedChatRail(params: UseEmbeddedChatRailParams): EditorChatRailProps {
  const {
    t,
    shell,
    threads,
    currentId,
    workspaceRoot,
    selectThread,
    createThread,
    refreshThreads,
    awaitingReply,
    onClose,
  } = params;

  // info 历史搜索词
  const [threadSearch, setThreadSearch] = useState('');
  // info 历史下拉开合
  const [historyOpen, setHistoryOpen] = useState(false);
  // info 更多菜单开合
  const [moreOpen, setMoreOpen] = useState(false);
  // info 历史下拉外层引用
  const historyMenuRef = useRef<HTMLDivElement | null>(null);
  // info 更多菜单外层引用
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  // info 全文命中（后端 threads:searchHistory）
  const [historyHits, setHistoryHits] = useState<Array<{ threadId: string; snippet: string }>>([]);
  // info 标题编辑中的线程 id
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  // info 标题编辑草稿
  const [editingThreadTitleDraft, setEditingThreadTitleDraft] = useState('');
  // info 标题草稿同步真相（回车/失焦竞态）
  const threadTitleDraftRef = useRef('');
  // info 标题输入框引用
  const threadTitleInputRef = useRef<HTMLInputElement | null>(null);
  // info 删除二次确认中的线程 id
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // info 删除确认同步真相
  const confirmDeleteRef = useRef<string | null>(null);
  // info 删除确认计时器
  const confirmDeleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // info 仅展示有用户消息的线程（与 IDE 侧栏口径一致）
  const visibleThreads = useMemo(
    () => threads.filter((thread) => thread.hasUserMessages),
    [threads],
  );

  // info 搜索词变化后防抖查询后端全文索引（<2 字符不查询）
  useEffect(() => {
    const q = threadSearch.trim();
    if (q.length < 2 || !shell) {
      setHistoryHits([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const r = (await shell.invoke('threads:searchHistory', q)) as {
            ok?: boolean;
            hits?: Array<{ threadId?: unknown; snippet?: unknown }>;
          };
          if (cancelled) {
            return;
          }
          const hits = (r.hits ?? []).flatMap((hit) =>
            typeof hit.threadId === 'string'
              ? [{ threadId: hit.threadId, snippet: typeof hit.snippet === 'string' ? hit.snippet : '' }]
              : [],
          );
          setHistoryHits(hits);
        } catch {
          if (!cancelled) {
            setHistoryHits([]);
          }
        }
      })();
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [threadSearch, shell]);

  // info 按搜索词拆分今日/归档线程（本地标题过滤 + 后端正文命中补充）
  const { todayThreads, archivedThreads } = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    const local = q
      ? visibleThreads.filter(
          (thread) =>
            thread.title.toLowerCase().includes(q) ||
            (thread.subtitleFallback ?? '').toLowerCase().includes(q),
        )
      : visibleThreads;
    const extra: ThreadInfo[] = [];
    if (q && historyHits.length > 0) {
      const localIds = new Set(local.map((thread) => thread.id));
      const snippetById = new Map<string, string>();
      for (const hit of historyHits) {
        if (!localIds.has(hit.threadId) && !snippetById.has(hit.threadId)) {
          snippetById.set(hit.threadId, hit.snippet);
        }
      }
      for (const thread of visibleThreads) {
        const snippet = snippetById.get(thread.id);
        if (snippet) {
          extra.push({ ...thread, searchSnippet: snippet });
        }
      }
    }
    const today: ThreadInfo[] = [];
    const archived: ThreadInfo[] = [];
    for (const thread of [...local, ...extra]) {
      if (thread.isToday) {
        today.push(thread);
      } else {
        archived.push(thread);
      }
    }
    return { todayThreads: today, archivedThreads: archived };
  }, [visibleThreads, threadSearch, historyHits]);

  // info 线程按更新时间倒序（Tab 栏顺序）
  const threadsChrono = useMemo(
    () =>
      [...visibleThreads].sort(
        (a, b) =>
          b.updatedAt - a.updatedAt ||
          (b.createdAt ?? 0) - (a.createdAt ?? 0) ||
          a.title.localeCompare(b.title),
      ),
    [visibleThreads],
  );

  // info 点击外部或按 Escape 收起两个下拉
  useEffect(() => {
    if (!historyOpen && !moreOpen) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) {
        return;
      }
      if (historyOpen && !historyMenuRef.current?.contains(target)) {
        setHistoryOpen(false);
      }
      if (moreOpen && !moreMenuRef.current?.contains(target)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setHistoryOpen(false);
        setMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [historyOpen, moreOpen]);

  // info 开始重命名线程
  const beginThreadTitleEdit = useCallback((thread: ThreadInfo) => {
    setEditingThreadId(thread.id);
    setEditingThreadTitleDraft(thread.title);
    threadTitleDraftRef.current = thread.title;
    window.setTimeout(() => threadTitleInputRef.current?.focus(), 0);
  }, []);

  // info 取消重命名
  const cancelThreadTitleEdit = useCallback(() => {
    setEditingThreadId(null);
    setEditingThreadTitleDraft('');
    threadTitleDraftRef.current = '';
  }, []);

  // info 提交重命名（空标题或未变化直接收尾）
  const commitThreadTitleEdit = useCallback(async () => {
    const threadId = editingThreadId;
    const next = threadTitleDraftRef.current.trim();
    if (!threadId) {
      return;
    }
    const original = threads.find((thread) => thread.id === threadId)?.title ?? '';
    cancelThreadTitleEdit();
    if (!shell || !next || next === original) {
      return;
    }
    const scope = normalizeRoot(workspaceRoot);
    try {
      const result = await shell.invoke('threads:rename', threadId, next, ...(scope ? [scope] : []));
      if (!isFailedResult(result)) {
        await refreshThreads();
      }
    } catch {
      // info 重命名失败保持原状，列表刷新后回到真实标题
      await refreshThreads().catch(() => undefined);
    }
  }, [cancelThreadTitleEdit, editingThreadId, refreshThreads, shell, threads, workspaceRoot]);

  // info 清理删除确认窗口
  const clearConfirmDelete = useCallback(() => {
    if (confirmDeleteTimerRef.current) {
      clearTimeout(confirmDeleteTimerRef.current);
      confirmDeleteTimerRef.current = null;
    }
    confirmDeleteRef.current = null;
    setConfirmDeleteId(null);
  }, []);

  // info 卸载时清理计时器
  useEffect(() => () => {
    if (confirmDeleteTimerRef.current) {
      clearTimeout(confirmDeleteTimerRef.current);
      confirmDeleteTimerRef.current = null;
    }
  }, []);

  // info 删除线程：首次点击进入确认，二次点击真正删除
  const handleDeleteThread = useCallback(
    async (event: React.MouseEvent, threadId: string) => {
      event.stopPropagation();
      if (!shell || !threadId) {
        return;
      }
      if (confirmDeleteRef.current !== threadId) {
        clearConfirmDelete();
        confirmDeleteRef.current = threadId;
        setConfirmDeleteId(threadId);
        confirmDeleteTimerRef.current = setTimeout(() => {
          confirmDeleteTimerRef.current = null;
          if (confirmDeleteRef.current === threadId) {
            confirmDeleteRef.current = null;
            setConfirmDeleteId(null);
          }
        }, DELETE_CONFIRM_MS);
        return;
      }
      clearConfirmDelete();
      const scope = normalizeRoot(workspaceRoot);
      try {
        const result = await shell.invoke('threads:delete', threadId, ...(scope ? [scope] : []));
        if (isFailedResult(result)) {
          return;
        }
        await refreshThreads();
        // info 删除的是当前线程：切换到刷新后的首个线程，保持面板有内容
        if (threadId === currentId) {
          const next = visibleThreads.find((thread) => thread.id !== threadId);
          if (next) {
            await selectThread(next.id);
          }
        }
      } catch {
        await refreshThreads().catch(() => undefined);
      }
    },
    [clearConfirmDelete, currentId, refreshThreads, selectThread, shell, visibleThreads, workspaceRoot],
  );

  // info 切换会话置顶：成功刷新后按置顶优先重排历史下拉
  const handleToggleThreadPin = useCallback(
    async (event: React.MouseEvent, thread: ThreadInfo) => {
      event.stopPropagation();
      if (!shell) {
        return;
      }
      try {
        const result = await shell.invoke('threads:setPinned', thread.id, !thread.pinned);
        if (isFailedResult(result)) {
          return;
        }
        await refreshThreads();
      } catch {
        await refreshThreads().catch(() => undefined);
      }
    },
    [refreshThreads, shell],
  );

  // info 隐藏历史下拉后切换线程
  const handleSelectThread = useCallback(
    async (threadId: string) => {
      setHistoryOpen(false);
      await selectThread(threadId);
    },
    [selectThread],
  );

  // info 新建线程
  const handleNewThread = useCallback(async () => {
    setHistoryOpen(false);
    setMoreOpen(false);
    await createThread();
  }, [createThread]);

  // info 历史下拉中的线程行
  const renderThreadItem = useCallback(
    (thread: ThreadInfo) => (
      <AgentSidebarThreadItem
        key={thread.id}
        th={thread}
        workspace={normalizeRoot(workspaceRoot)}
        currentId={currentId}
        streamingThreadId={awaitingReply ? currentId : null}
        awaitingReply={awaitingReply}
        editingThreadId={editingThreadId}
        editingThreadTitleDraft={editingThreadTitleDraft}
        setEditingThreadTitleDraft={(value) => {
          setEditingThreadTitleDraft(value);
          threadTitleDraftRef.current = value;
        }}
        threadTitleDraftRef={threadTitleDraftRef}
        threadTitleInputRef={threadTitleInputRef}
        commitThreadTitleEdit={commitThreadTitleEdit}
        cancelThreadTitleEdit={cancelThreadTitleEdit}
        beginThreadTitleEdit={beginThreadTitleEdit}
        onSelectThread={handleSelectThread}
        confirmDeleteId={confirmDeleteId}
        onDeleteThread={handleDeleteThread}
        onToggleThreadPin={handleToggleThreadPin}
        t={t}
        searchQuery={threadSearch}
      />
    ),
    [
      awaitingReply,
      beginThreadTitleEdit,
      cancelThreadTitleEdit,
      commitThreadTitleEdit,
      confirmDeleteId,
      currentId,
      editingThreadId,
      editingThreadTitleDraft,
      handleDeleteThread,
      handleSelectThread,
      handleToggleThreadPin,
      t,
      threadSearch,
      workspaceRoot,
    ],
  );

  // info 关闭按钮（抽屉场景）
  const extraActions = useMemo(
    () =>
      onClose ? (
        <button
          type="button"
          className="ref-editor-chat-icon-btn"
          title={t('common.close')}
          aria-label={t('common.close')}
          onClick={onClose}
        >
          <CloseGlyph />
        </button>
      ) : null,
    [onClose, t],
  );

  return {
    t,
    threadsChrono,
    currentId,
    confirmDeleteId,
    onSelectThread: handleSelectThread,
    onDeleteThread: handleDeleteThread,
    onNewThread: handleNewThread,
    historyOpen,
    setHistoryOpen,
    moreOpen,
    setMoreOpen,
    historyMenuRef,
    moreMenuRef,
    threadSearch,
    onThreadSearchChange: setThreadSearch,
    todayThreads,
    archivedThreads,
    renderThreadItem,
    moreMenuItems: [],
    extraActions,
  };
}

// info 关闭图标：与编辑器 Tab 栏按钮同一尺寸口径
function CloseGlyph() {
  return (
    <svg
      className="ref-editor-chat-icon-btn-svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}
