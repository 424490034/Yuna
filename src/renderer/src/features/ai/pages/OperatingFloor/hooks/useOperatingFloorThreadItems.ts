// info OperatingFloor 线程行：标题编辑、删除确认、新建与切换
import { useCallback, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { AgentSidebarThreadItemProps, ThreadInfo } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { YunaEmbeddedThreadsApi } from '../../../yunaPanel/useYunaEmbeddedThreads';
import type { YunaPanelNativeRuntime } from '../../../yunaPanel/types';
import type { OperatingFloorThreadActionsApi } from '../types';

// info 线程行公共属性
export type OperatingFloorThreadItemProps = Omit<
  AgentSidebarThreadItemProps,
  'th' | 'threadListWorkspace'
>;

// info 线程行装配参数
export interface UseOperatingFloorThreadItemsParams {
  // info 面板翻译函数
  t: AgentSidebarThreadItemProps['t'];
  // info 线程状态与管理方法
  threadsApi: YunaEmbeddedThreadsApi;
  // info 线程动作
  threadActions: OperatingFloorThreadActionsApi;
  // info 当前工作区根
  workspaceRoot: string | null;
  // info 原生运行态
  native: YunaPanelNativeRuntime;
  // info 跨工作区线程拉取路径
  fetchPaths: string[];
  // info 跨工作区线程刷新器
  refreshSidebarThreads: (paths: string[]) => Promise<void>;
  // info 切换到目标工作区（返回是否成功）
  onSwitchWorkspace: (path: string) => Promise<boolean>;
}

// info 线程行装配结果
export interface OperatingFloorThreadItems {
  // info 线程行属性
  threadItemProps: OperatingFloorThreadItemProps;
  // info 新建当前工作区线程
  onNewThread: () => Promise<void>;
  // info 指定工作区新建线程
  onNewThreadForWorkspace: (path: string) => Promise<void>;
}

// info 线程行装配实现
export function useOperatingFloorThreadItems(
  params: UseOperatingFloorThreadItemsParams,
): OperatingFloorThreadItems {
  const {
    t,
    threadsApi,
    threadActions,
    workspaceRoot,
    native,
    fetchPaths,
    refreshSidebarThreads,
    onSwitchWorkspace,
  } = params;
  const threads = threadsApi.threads;
  // info 线程列表刷新器（useThreads 内为稳定引用）
  const refreshThreads = threads.refreshThreads;

  // info 编辑态
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingThreadTitleDraft, setEditingThreadTitleDraftState] = useState('');
  const threadTitleDraftRef = useRef('');
  const threadTitleInputRef = useRef<HTMLInputElement | null>(null);
  const editingWorkspaceRef = useRef<string | null>(null);
  const editingOriginalTitleRef = useRef('');
  const committingRef = useRef(false);

  // info 写入标题草稿
  const setEditingThreadTitleDraft = useCallback((value: string) => {
    setEditingThreadTitleDraftState(value);
    threadTitleDraftRef.current = value;
  }, []);

  // info 结束标题编辑
  const cancelThreadTitleEdit = useCallback(() => {
    setEditingThreadId(null);
    setEditingThreadTitleDraftState('');
    threadTitleDraftRef.current = '';
    editingWorkspaceRef.current = null;
    editingOriginalTitleRef.current = '';
  }, []);

  // info 进入标题编辑
  const beginThreadTitleEdit = useCallback(
    (thread: ThreadInfo, threadListWorkspace?: string | null) => {
      editingWorkspaceRef.current = threadListWorkspace ?? null;
      editingOriginalTitleRef.current = thread.title;
      setEditingThreadId(thread.id);
      setEditingThreadTitleDraftState(thread.title);
      threadTitleDraftRef.current = thread.title;
    },
    [],
  );

  // info 提交标题：空标题或未变化直接退出
  const commitThreadTitleEdit = useCallback(async () => {
    if (!editingThreadId || committingRef.current) {
      return;
    }
    const title = threadTitleDraftRef.current.trim();
    const threadId = editingThreadId;
    const threadWorkspaceRoot = editingWorkspaceRef.current;
    if (!title || title === editingOriginalTitleRef.current) {
      cancelThreadTitleEdit();
      return;
    }
    committingRef.current = true;
    try {
      const ok = await threadActions.renameThread(threadId, title, threadWorkspaceRoot);
      if (ok) {
        await refreshSidebarThreads(fetchPaths);
      }
    } finally {
      committingRef.current = false;
      cancelThreadTitleEdit();
    }
  }, [
    cancelThreadTitleEdit,
    editingThreadId,
    fetchPaths,
    refreshSidebarThreads,
    threadActions,
  ]);

  // info 切换线程：跨项目时先挂载目标工作区
  const onSelectThread = useCallback(
    async (threadId: string, threadListWorkspace?: string | null) => {
      const targetWorkspace = (threadListWorkspace ?? '').trim();
      if (targetWorkspace) {
        const switched = await onSwitchWorkspace(targetWorkspace);
        if (!switched) {
          return;
        }
      }
      await threadActions.selectThread(threadId);
    },
    [onSwitchWorkspace, threadActions],
  );

  // info 删除线程：首次进入确认窗口，确认后刷新侧栏
  const onDeleteThread = useCallback(
    async (event: MouseEvent, threadId: string, threadWorkspaceRoot?: string | null) => {
      event.preventDefault();
      event.stopPropagation();
      const outcome = await threadActions.deleteThread(
        threadId,
        threadWorkspaceRoot ?? workspaceRoot,
      );
      if (outcome === 'deleted') {
        await refreshSidebarThreads(fetchPaths);
      }
    },
    [fetchPaths, refreshSidebarThreads, threadActions, workspaceRoot],
  );

  // info 新建线程并刷新列表
  const createThreadFor = useCallback(
    async (projectPath: string | null) => {
      const created = await threadActions.createThread(projectPath);
      if (created) {
        await refreshThreads();
        await refreshSidebarThreads(fetchPaths);
      }
    },
    [fetchPaths, refreshSidebarThreads, refreshThreads, threadActions],
  );

  // info 新建当前工作区线程
  const onNewThread = useCallback(async () => {
    await createThreadFor(workspaceRoot);
  }, [createThreadFor, workspaceRoot]);

  // info 指定工作区新建线程：跨项目时先挂载目标工作区
  const onNewThreadForWorkspace = useCallback(
    async (path: string) => {
      if (path) {
        const switched = await onSwitchWorkspace(path);
        if (!switched) {
          return;
        }
      }
      await createThreadFor(path || null);
    },
    [createThreadFor, onSwitchWorkspace],
  );

  // info 线程行属性
  const threadItemProps = useMemo<OperatingFloorThreadItemProps>(
    () => ({
      workspace: workspaceRoot,
      currentId: threads.currentId,
      streamingThreadId: native.awaitingReply ? native.currentId : null,
      awaitingReply: native.awaitingReply,
      editingThreadId,
      editingThreadTitleDraft,
      setEditingThreadTitleDraft,
      threadTitleDraftRef,
      threadTitleInputRef,
      commitThreadTitleEdit,
      cancelThreadTitleEdit,
      beginThreadTitleEdit,
      onSelectThread,
      confirmDeleteId: threadActions.pendingDeleteId,
      onDeleteThread,
      t,
    }),
    [
      workspaceRoot,
      threads.currentId,
      native.awaitingReply,
      native.currentId,
      editingThreadId,
      editingThreadTitleDraft,
      setEditingThreadTitleDraft,
      commitThreadTitleEdit,
      cancelThreadTitleEdit,
      beginThreadTitleEdit,
      onSelectThread,
      threadActions.pendingDeleteId,
      onDeleteThread,
      t,
    ],
  );

  return { threadItemProps, onNewThread, onNewThreadForWorkspace };
}
