// info OperatingFloor 侧栏装配：分组数据 + 线程行 + 工作区动作
import { useCallback, useMemo } from 'react';
import type { ComponentProps } from 'react';
import {
  AgentLeftSidebar,
  AgentSidebarThreadItem,
} from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { ThreadInfo, useWorkspaceManager } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { YunaEmbeddedThreadsApi } from '../../../yunaPanel/useYunaEmbeddedThreads';
import type { YunaPanelNativeRuntime } from '../../../yunaPanel/types';
import type {
  OperatingFloorThreadActionsApi,
  OperatingFloorYunaShell,
} from '../types';
import { useOperatingFloorSidebarGroups } from './useOperatingFloorSidebarGroups';
import { useOperatingFloorThreadItems } from './useOperatingFloorThreadItems';
import type { OperatingFloorThreadItemProps } from './useOperatingFloorThreadItems';
import { useOperatingFloorWorkspaceActions } from './useOperatingFloorWorkspaceActions';
import type { OperatingFloorWorkspaceActionsApi } from './useOperatingFloorWorkspaceActions';

// info 左侧栏属性类型（与 IDE 侧同一契约）
export type OperatingFloorSidebarProps = ComponentProps<typeof AgentLeftSidebar>;

// info 侧栏装配输入
export interface UseOperatingFloorSidebarParams {
  // info 平台壳
  shell: OperatingFloorYunaShell | undefined;
  // info 面板翻译函数
  t: OperatingFloorSidebarProps['t'];
  // info 线程状态与管理方法
  threadsApi: YunaEmbeddedThreadsApi;
  // info 线程动作
  threadActions: OperatingFloorThreadActionsApi;
  // info 工作区状态与管理方法
  workspaceManager: ReturnType<typeof useWorkspaceManager>;
  // info 当前工作区根
  workspaceRoot: string | null;
  // info 原生运行态
  native: YunaPanelNativeRuntime;
  // info 项目挂载成功回调
  onWorkspaceOpened: (path: string) => void | Promise<void>;
  // info 切换到目标工作区（返回是否成功）
  onSwitchWorkspace: (path: string) => Promise<boolean>;
}

// info 侧栏装配输出
export interface OperatingFloorSidebarApi {
  // info 左侧栏属性
  sidebarProps: OperatingFloorSidebarProps;
  // info 线程行属性（不含单条线程字段）
  threadItemProps: OperatingFloorThreadItemProps;
  // info 工作区动作
  workspaceActions: OperatingFloorWorkspaceActionsApi;
}

// info 侧栏装配实现
export function useOperatingFloorSidebar(
  params: UseOperatingFloorSidebarParams,
): OperatingFloorSidebarApi {
  const {
    shell,
    t,
    threadsApi,
    threadActions,
    workspaceManager,
    workspaceRoot,
    native,
    onWorkspaceOpened,
    onSwitchWorkspace,
  } = params;

  // info 工作区分组与跨工作区线程
  const { groups, fetchPaths, refreshSidebarThreads } = useOperatingFloorSidebarGroups({
    shell,
    t,
    threadsApi,
    workspaceManager,
    workspaceRoot,
  });

  // info 线程行与新建/切换/重命名/删除
  const { threadItemProps, onNewThread, onNewThreadForWorkspace } = useOperatingFloorThreadItems({
    t,
    threadsApi,
    threadActions,
    workspaceRoot,
    native,
    fetchPaths,
    refreshSidebarThreads,
    onSwitchWorkspace,
  });

  // info 工作区折叠、别名、打开项目与参考项目
  const workspaceActions = useOperatingFloorWorkspaceActions({
    shell,
    workspaceManager,
    onWorkspaceOpened,
  });

  // info 线程行渲染器：key 保证列表复用稳定
  const renderThreadItem = useCallback(
    (thread: ThreadInfo, threadListWorkspace: string) => (
      <AgentSidebarThreadItem
        key={thread.id}
        th={thread}
        threadListWorkspace={threadListWorkspace}
        {...threadItemProps}
      />
    ),
    [threadItemProps],
  );

  // info 左侧栏属性
  const sidebarProps = useMemo<OperatingFloorSidebarProps>(
    () => ({
      t,
      agentSidebarWorkspaces: groups,
      renderThreadItem,
      editingWorkspacePath: workspaceActions.editingWorkspacePath,
      editingWorkspaceNameDraft: workspaceActions.editingWorkspaceNameDraft,
      workspaceNameInputRef: workspaceActions.workspaceNameInputRef,
      onWorkspaceNameDraftChange: workspaceActions.onWorkspaceNameDraftChange,
      commitWorkspaceAliasEdit: workspaceActions.commitWorkspaceAliasEdit,
      cancelWorkspaceAliasEdit: workspaceActions.cancelWorkspaceAliasEdit,
      handleWorkspacePrimaryAction: workspaceActions.handleWorkspacePrimaryAction,
      workspaceMenuPath: workspaceActions.workspaceMenu.path,
      closeWorkspaceMenu: workspaceActions.closeWorkspaceMenu,
      openWorkspaceMenu: workspaceActions.openWorkspaceMenu,
      onNewThread: () => {
        void onNewThread();
      },
      onNewThreadForWorkspace: (path) => {
        void onNewThreadForWorkspace(path);
      },
      onBindReferenceForWorkspace: (mainPath) => {
        void workspaceActions.bindReferenceForWorkspace(mainPath);
      },
      onRemoveReferenceForWorkspace: (rootKey) => {
        void workspaceActions.removeReferenceForWorkspace(rootKey);
      },
      referenceActionBusy: workspaceActions.referenceActionBusy,
      onRefreshWorkspaces: workspaceActions.refreshWorkspaces,
      openWorkspacePicker: () => {
        void workspaceActions.openWorkspacePicker();
      },
      // info 宿主未承载 IDE 搜索/插件/设置/终端入口
      openQuickOpen: () => undefined,
      openPluginSettings: () => undefined,
      openGeneralSettings: () => undefined,
    }),
    [groups, onNewThread, onNewThreadForWorkspace, renderThreadItem, t, workspaceActions],
  );

  return { sidebarProps, threadItemProps, workspaceActions };
}
