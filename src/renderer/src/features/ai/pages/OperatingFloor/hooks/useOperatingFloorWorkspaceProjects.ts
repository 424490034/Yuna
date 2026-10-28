// info OperatingFloor 项目动作：系统选目录、挂载项目与参考项目增删
import { useCallback, useRef } from 'react';
import type { useWorkspaceManager } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { OperatingFloorYunaShell } from '../types';
import { normalizeWorkspaceKey } from '../utils/workspaceGroups';

// info 项目动作输入
export interface OperatingFloorWorkspaceProjectsParams {
  // info 平台壳
  shell: OperatingFloorYunaShell | undefined;
  // info 工作区状态与管理方法
  workspaceManager: ReturnType<typeof useWorkspaceManager>;
  // info 项目挂载成功回调
  onWorkspaceOpened: (path: string) => void | Promise<void>;
  // info 关闭工作区菜单
  onCloseMenu: () => void;
}

// info 项目动作输出
export interface OperatingFloorWorkspaceProjectsApi {
  // info 刷新项目数据
  refreshWorkspaces: () => Promise<void>;
  // info 系统选目录并挂载项目
  openWorkspacePicker: () => Promise<void>;
  // info 绑定参考项目
  bindReferenceForWorkspace: (mainPath: string) => Promise<void>;
  // info 移除参考项目
  removeReferenceForWorkspace: (rootKey: string) => Promise<void>;
  // info 在文件管理器中显示
  revealWorkspaceInOs: (path: string) => Promise<void>;
  // info 从侧栏移除
  removeWorkspaceFromSidebar: (path: string) => Promise<void>;
}

// info 项目动作实现
export function useOperatingFloorWorkspaceProjects(
  params: OperatingFloorWorkspaceProjectsParams,
): OperatingFloorWorkspaceProjectsApi {
  const { shell, workspaceManager, onWorkspaceOpened, onCloseMenu } = params;
  // info 打开项目并发锁
  const openingRef = useRef(false);

  // info 在文件管理器中显示工作区
  const revealWorkspaceInOs = useCallback(
    async (path: string) => {
      onCloseMenu();
      if (!shell) {
        return;
      }
      try {
        await shell.invoke('shell:revealAbsolutePath', path);
      } catch {
        // info 主进程失败不打断侧栏（下次操作可重试）
      }
    },
    [onCloseMenu, shell],
  );

  // info 从侧栏移除工作区
  const removeWorkspaceFromSidebar = useCallback(
    async (path: string) => {
      const key = normalizeWorkspaceKey(path);
      workspaceManager.setWorkspaceAliases((prev) => {
        if (!(path in prev)) {
          return prev;
        }
        const updated = { ...prev };
        delete updated[path];
        return updated;
      });
      workspaceManager.setCollapsedAgentWorkspacePaths((prev) =>
        prev.filter((item) => normalizeWorkspaceKey(item) !== key),
      );
      workspaceManager.setHiddenAgentWorkspacePaths((prev) =>
        prev.some((item) => normalizeWorkspaceKey(item) === key) ? prev : [...prev, path],
      );
      workspaceManager.setFolderRecents((prev) =>
        prev.filter((item) => normalizeWorkspaceKey(item) !== key),
      );
      workspaceManager.setHomeRecents((prev) =>
        prev.filter((item) => normalizeWorkspaceKey(item) !== key),
      );
      onCloseMenu();
      if (!shell) {
        return;
      }
      try {
        await shell.invoke('workspace:removeRecent', path);
      } catch {
        // info 移除失败时本地已隐藏，下次拉取以持久层为准
      }
    },
    [onCloseMenu, shell, workspaceManager],
  );

  // info 刷新项目数据
  const refreshWorkspaces = useCallback(async () => {
    await Promise.all([
      workspaceManager.refreshFolders(),
      workspaceManager.refreshWorkspaceRecents(),
    ]);
  }, [workspaceManager]);

  // info 系统选目录并挂载项目
  const openWorkspacePicker = useCallback(async () => {
    if (!shell || openingRef.current) {
      return;
    }
    openingRef.current = true;
    try {
      const picked = (await shell.invoke('workspace:pickFolder')) as {
        ok?: boolean;
        path?: string;
      };
      if (!picked?.ok || !picked.path) {
        return;
      }
      const opened = (await shell.invoke('workspace:openPath', picked.path)) as {
        ok?: boolean;
        path?: string;
      };
      if (!opened?.ok || !opened.path) {
        return;
      }
      const resolved = opened.path;
      workspaceManager.setHiddenAgentWorkspacePaths((prev) =>
        prev.filter((item) => normalizeWorkspaceKey(item) !== normalizeWorkspaceKey(resolved)),
      );
      await onWorkspaceOpened(resolved);
      await refreshWorkspaces();
    } catch {
      // info 打开失败保持现有项目列表，用户可重试
    } finally {
      openingRef.current = false;
    }
  }, [onWorkspaceOpened, refreshWorkspaces, shell, workspaceManager]);

  // info 绑定参考项目：系统选目录后写入主项目
  const bindReferenceForWorkspace = useCallback(
    async (mainPath: string) => {
      if (!shell || workspaceManager.referenceActionBusy) {
        return;
      }
      try {
        const picked = (await shell.invoke('workspace:pickDirectory')) as {
          ok?: boolean;
          path?: string;
        };
        if (!picked?.ok || !picked.path) {
          return;
        }
        await workspaceManager.addReferenceFolder(picked.path, mainPath);
      } catch {
        // info 绑定失败保留原参考项目列表
      }
    },
    [shell, workspaceManager],
  );

  // info 移除参考项目
  const removeReferenceForWorkspace = useCallback(
    async (rootKey: string) => {
      if (!shell || workspaceManager.referenceActionBusy) {
        return;
      }
      await workspaceManager.removeReferenceFolder(rootKey);
    },
    [shell, workspaceManager],
  );

  return {
    refreshWorkspaces,
    openWorkspacePicker,
    bindReferenceForWorkspace,
    removeReferenceForWorkspace,
    revealWorkspaceInOs,
    removeWorkspaceFromSidebar,
  };
}
