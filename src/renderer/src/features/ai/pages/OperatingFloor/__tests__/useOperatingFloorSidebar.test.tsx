// info OperatingFloor 侧栏装配测试：项目分组、今日/归档、新建/切换/重命名/删除
import type { MouseEvent } from 'react';
import { act, renderHook } from '@testing-library/react';
import type { ThreadInfo, useWorkspaceManager } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { YunaEmbeddedThreadsApi } from '../../../yunaPanel/useYunaEmbeddedThreads';
import type { YunaPanelNativeRuntime } from '../../../yunaPanel/types';
import type { OperatingFloorThreadActionsApi } from '../types';
import { useOperatingFloorSidebar } from '../hooks/useOperatingFloorSidebar';

// info 面板入口含 worker/env 动态导入：仅保留侧栏组件占位
jest.mock('../../../../../../packages/ide/src/features/yuna/panelEntry', () => ({
  AgentLeftSidebar: () => null,
  AgentSidebarThreadItem: () => null,
}));

// info 工作区管理器字段
type WorkspaceManager = ReturnType<typeof useWorkspaceManager>;

// info 构造线程
function createThread(id: string, isToday: boolean, title = id): ThreadInfo {
  return { id, title, updatedAt: 1, previewCount: 0, isToday };
}

// info 构造工作区管理器桩
function createWorkspaceManager(): WorkspaceManager {
  return {
    workspace: 'D:/Current',
    folderRecents: ['D:/Current', 'D:/Old'],
    homeRecents: [],
    workspaceAliases: { 'D:/Old': '旧项目' },
    setWorkspaceAliases: jest.fn(),
    hiddenAgentWorkspacePaths: [],
    setHiddenAgentWorkspacePaths: jest.fn(),
    collapsedAgentWorkspacePaths: ['D:/Old'],
    setCollapsedAgentWorkspacePaths: jest.fn(),
    setFolderRecents: jest.fn(),
    setHomeRecents: jest.fn(),
    folders: [],
    refsByPath: {},
    refreshFolders: jest.fn(async () => []),
    refreshWorkspaceRecents: jest.fn(async () => undefined),
    addReferenceFolder: jest.fn(async () => ({ ok: true })),
    removeReferenceFolder: jest.fn(async () => ({ ok: true })),
    referenceActionBusy: false,
  } as unknown as WorkspaceManager;
}

// info 构造线程 API 桩
function createThreadsApi() {
  const refreshThreads = jest.fn(async () => 't1');
  const refreshAgentSidebarThreads = jest.fn(async () => undefined);
  const threads = {
    threads: [
      createThread('today', true, '今日会话'),
      createThread('archived', false, '归档会话'),
    ],
    currentId: 'today',
    sidebarThreadsByPathKey: {
      'd:/old': [createThread('old-thread', false, '旧项目会话')],
    },
    getCachedThreadsForWorkspace: jest.fn(() => null),
    refreshThreads,
    refreshAgentSidebarThreads,
  };
  const api = { threads } as unknown as YunaEmbeddedThreadsApi;
  return { api, refreshThreads, refreshAgentSidebarThreads };
}

// info 构造线程动作桩
function createThreadActions() {
  return {
    createThread: jest.fn(async () => 'new-thread'),
    selectThread: jest.fn(async () => undefined),
    renameThread: jest.fn(async () => true),
    deleteThread: jest.fn(async () => 'deleted' as const),
    pendingDeleteId: null,
    loading: false,
    error: null,
    clearError: jest.fn(),
  } as unknown as OperatingFloorThreadActionsApi;
}

// info 构造原生运行态
function createNative(): YunaPanelNativeRuntime {
  return {
    persistedMessages: [],
    messagesThreadId: 'today',
    currentId: 'today',
    awaitingReply: false,
    lastTurnUsage: null,
    thoughtSecondsByThread: {},
    streamStartedAtRef: { current: null },
    firstTokenAtRef: { current: null },
    toolApprovalRequest: null,
    respondToolApproval: jest.fn(),
    composerMode: 'agent',
  };
}

// info 渲染侧栏
function renderSidebar() {
  const workspaceManager = createWorkspaceManager();
  const threads = createThreadsApi();
  const actions = createThreadActions();
  const onSwitchWorkspace = jest.fn(async () => true);
  const view = renderHook(() =>
    useOperatingFloorSidebar({
      shell: { invoke: jest.fn() } as never,
      t: (key: string) => key,
      threadsApi: threads.api,
      threadActions: actions,
      workspaceManager,
      workspaceRoot: 'D:/Current',
      native: createNative(),
      onWorkspaceOpened: jest.fn(),
      onSwitchWorkspace,
    }),
  );
  return { ...view, workspaceManager, threads, actions, onSwitchWorkspace };
}

describe('useOperatingFloorSidebar', () => {
  it('当前/历史项目分组、折叠与线程今日/归档完整呈现', async () => {
    const { result } = renderSidebar();
    await act(async () => undefined);

    const groups = result.current.sidebarProps.agentSidebarWorkspaces;
    expect(groups.map((group) => group.path)).toEqual(['D:/Current', 'D:/Old']);

    expect(groups[0]).toMatchObject({
      name: 'Current',
      isCurrent: true,
      isCollapsed: false,
      threadCount: 2,
    });
    expect(groups[0].todayThreads.map((thread) => thread.id)).toEqual(['today']);
    expect(groups[0].archivedThreads.map((thread) => thread.id)).toEqual(['archived']);

    expect(groups[1]).toMatchObject({
      name: '旧项目',
      isCurrent: false,
      isCollapsed: true,
      threadCount: 1,
    });
  });

  it('新建线程使用当前工作区并刷新线程列表', async () => {
    const { result, threads, actions } = renderSidebar();
    await act(async () => undefined);

    await act(async () => {
      await result.current.sidebarProps.onNewThread();
    });

    expect(actions.createThread).toHaveBeenCalledWith('D:/Current');
    expect(threads.refreshThreads).toHaveBeenCalled();
    expect(threads.refreshAgentSidebarThreads).toHaveBeenCalledWith([
      'D:/Current',
      'D:/Old',
    ]);
  });

  it('指定项目新建线程先挂载目标工作区再透传项目路径', async () => {
    const { result, actions, onSwitchWorkspace } = renderSidebar();
    await act(async () => undefined);

    await act(async () => {
      await result.current.sidebarProps.onNewThreadForWorkspace('D:/Old');
    });

    expect(onSwitchWorkspace).toHaveBeenCalledWith('D:/Old');
    expect(actions.createThread).toHaveBeenCalledWith('D:/Old');
  });

  it('切换线程直达线程动作', async () => {
    const { result, actions } = renderSidebar();
    await act(async () => undefined);

    await act(async () => {
      await result.current.threadItemProps.onSelectThread('archived');
    });

    expect(actions.selectThread).toHaveBeenCalledWith('archived');
  });

  it('切换历史项目线程先挂载目标工作区', async () => {
    const { result, actions, onSwitchWorkspace } = renderSidebar();
    await act(async () => undefined);

    await act(async () => {
      await result.current.threadItemProps.onSelectThread('old-thread', 'D:/Old');
    });

    expect(onSwitchWorkspace).toHaveBeenCalledWith('D:/Old');
    expect(actions.selectThread).toHaveBeenCalledWith('old-thread');
  });

  it('重命名线程使用编辑标题与所属项目作用域', async () => {
    const { result, actions } = renderSidebar();
    await act(async () => undefined);

    act(() => {
      result.current.threadItemProps.beginThreadTitleEdit(
        createThread('today', true, '今日会话'),
        'D:/Current',
      );
    });
    act(() => result.current.threadItemProps.setEditingThreadTitleDraft(' 新标题 '));
    await act(async () => {
      await result.current.threadItemProps.commitThreadTitleEdit();
    });

    expect(actions.renameThread).toHaveBeenCalledWith('today', '新标题', 'D:/Current');
    expect(result.current.threadItemProps.editingThreadId).toBeNull();
  });

  it('空白标题不触发重命名', async () => {
    const { result, actions } = renderSidebar();
    await act(async () => undefined);
    act(() => {
      result.current.threadItemProps.beginThreadTitleEdit(
        createThread('today', true, '今日会话'),
        'D:/Current',
      );
      result.current.threadItemProps.setEditingThreadTitleDraft('   ');
    });
    await act(async () => {
      await result.current.threadItemProps.commitThreadTitleEdit();
    });
    expect(actions.renameThread).not.toHaveBeenCalled();
  });

  it('删除线程二次确认后刷新侧栏', async () => {
    const { result, actions, threads } = renderSidebar();
    await act(async () => undefined);
    threads.refreshAgentSidebarThreads.mockClear();

    const event = {
      preventDefault: jest.fn(),
      stopPropagation: jest.fn(),
    } as unknown as MouseEvent;

    await act(async () => {
      await result.current.threadItemProps.onDeleteThread(event, 'archived', 'D:/Old');
    });

    expect(actions.deleteThread).toHaveBeenCalledWith('archived', 'D:/Old');
    expect(threads.refreshAgentSidebarThreads).toHaveBeenCalled();
  });
});
