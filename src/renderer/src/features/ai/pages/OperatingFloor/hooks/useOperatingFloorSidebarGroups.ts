// info OperatingFloor 侧栏分组：候选路径、跨工作区线程拉取与今日/归档切分
import { useEffect, useMemo } from 'react';
import type { ComponentProps } from 'react';
import { AgentLeftSidebar } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { useWorkspaceManager } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { YunaEmbeddedThreadsApi } from '../../../yunaPanel/useYunaEmbeddedThreads';
import type { OperatingFloorYunaShell } from '../types';
import {
  GLOBAL_WORKSPACE_PATH,
  isWorkspaceCollapsed,
  isWorkspaceFile,
  normalizeWorkspaceKey,
  readWorkspaceReferences,
  resolveWorkspaceThreads,
  selectWorkspacePaths,
  splitThreadsByToday,
  workspaceDisplayName,
  workspaceParent,
} from '../utils/workspaceGroups';

// info 侧栏工作区分组类型（与 IDE 侧同一契约）
export type OperatingFloorSidebarGroup =
  ComponentProps<typeof AgentLeftSidebar>['agentSidebarWorkspaces'][number];

// info 分组装配参数
export interface UseOperatingFloorSidebarGroupsParams {
  // info 平台壳
  shell: OperatingFloorYunaShell | undefined;
  // info 翻译函数
  t: ComponentProps<typeof AgentLeftSidebar>['t'];
  // info 线程状态与管理方法
  threadsApi: YunaEmbeddedThreadsApi;
  // info 工作区状态与管理方法
  workspaceManager: ReturnType<typeof useWorkspaceManager>;
  // info 当前工作区根
  workspaceRoot: string | null;
}

// info 分组装配结果
export interface OperatingFloorSidebarGroups {
  // info 左侧栏分组
  groups: OperatingFloorSidebarGroup[];
  // info 跨工作区线程拉取路径
  fetchPaths: string[];
  // info 跨工作区线程拉取路径键
  fetchPathsKey: string;
  // info 跨工作区线程刷新器
  refreshSidebarThreads: (paths: string[]) => Promise<void>;
}

// info 当前分组判定
function isCurrentGroup(path: string, workspaceRoot: string | null): boolean {
  if (path === GLOBAL_WORKSPACE_PATH) {
    return workspaceRoot == null;
  }
  return (
    Boolean(workspaceRoot) &&
    normalizeWorkspaceKey(workspaceRoot as string) === normalizeWorkspaceKey(path)
  );
}

// info 构建左侧栏分组
export function useOperatingFloorSidebarGroups(
  params: UseOperatingFloorSidebarGroupsParams,
): OperatingFloorSidebarGroups {
  const { shell, t, threadsApi, workspaceManager, workspaceRoot } = params;
  const threads = threadsApi.threads;

  // info 候选路径：当前工作区在前，其后为最近打开
  const workspacePaths = useMemo(() => {
    const ordered: string[] = [];
    if (workspaceRoot) {
      ordered.push(workspaceRoot);
    }
    for (const path of workspaceManager.folderRecents) {
      ordered.push(path);
    }
    const base = selectWorkspacePaths({
      orderedPaths: ordered,
      hiddenPaths: workspaceManager.hiddenAgentWorkspacePaths,
      currentWorkspace: workspaceRoot,
    });
    // info 无工作区但存在全局线程时补一个全局分组
    if (!workspaceRoot && threads.threads.length > 0 && !base.includes(GLOBAL_WORKSPACE_PATH)) {
      return [GLOBAL_WORKSPACE_PATH, ...base];
    }
    return base;
  }, [
    workspaceRoot,
    workspaceManager.folderRecents,
    workspaceManager.hiddenAgentWorkspacePaths,
    threads.threads.length,
  ]);

  // info 跨工作区线程拉取路径（全局分组不参与）
  const fetchPaths = useMemo(
    () => workspacePaths.filter((path) => path !== GLOBAL_WORKSPACE_PATH),
    [workspacePaths],
  );
  const fetchPathsKey = useMemo(() => fetchPaths.join('|'), [fetchPaths]);
  const refreshSidebarThreads = threads.refreshAgentSidebarThreads;

  // info 工作区变化时刷新跨工作区线程
  useEffect(() => {
    if (!shell) {
      return;
    }
    const paths = fetchPathsKey ? fetchPathsKey.split('|') : [];
    void refreshSidebarThreads(paths);
  }, [shell, fetchPathsKey, refreshSidebarThreads]);

  // info 分组数据
  const groups = useMemo<OperatingFloorSidebarGroup[]>(
    () =>
      workspacePaths.map((path) => {
        const isCurrent = isCurrentGroup(path, workspaceRoot);
        const rows = resolveWorkspaceThreads({
          path,
          currentWorkspace: workspaceRoot,
          currentThreads: threads.threads,
          sidebarThreadsByPathKey: threads.sidebarThreadsByPathKey,
          getCachedThreads: threads.getCachedThreadsForWorkspace,
        });
        const { todayThreads, archivedThreads } = splitThreadsByToday(rows);
        const alias = workspaceManager.workspaceAliases[path]?.trim();
        const isGlobal = path === GLOBAL_WORKSPACE_PATH;
        const refs = isCurrent
          ? workspaceManager.folders
              .filter((folder) => folder.kind === 'reference')
              .map((folder) => ({ rootKey: folder.rootKey, name: folder.name }))
          : readWorkspaceReferences(workspaceManager.refsByPath, path);
        return {
          path,
          name: alias || (isGlobal ? t('app.noWorkspace') : workspaceDisplayName(path)),
          parent: isGlobal ? '' : workspaceParent(path),
          isCurrent,
          isCollapsed:
            !isGlobal && isWorkspaceCollapsed(path, workspaceManager.collapsedAgentWorkspacePaths),
          isWorkspaceFile: !isGlobal && isWorkspaceFile(path),
          refs,
          threadCount: rows.length,
          todayThreads,
          archivedThreads,
        };
      }),
    [
      workspacePaths,
      workspaceRoot,
      threads.threads,
      threads.sidebarThreadsByPathKey,
      threads.getCachedThreadsForWorkspace,
      workspaceManager.workspaceAliases,
      workspaceManager.folders,
      workspaceManager.refsByPath,
      workspaceManager.collapsedAgentWorkspacePaths,
      t,
    ],
  );

  return { groups, fetchPaths, fetchPathsKey, refreshSidebarThreads };
}
