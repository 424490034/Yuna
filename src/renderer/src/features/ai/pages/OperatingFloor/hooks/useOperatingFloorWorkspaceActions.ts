// info OperatingFloor 工作区动作：折叠、别名、打开项目、参考项目与菜单定位
import { useCallback, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { useWorkspaceManager } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { OperatingFloorWorkspaceMenu, OperatingFloorYunaShell } from '../types';
import {
  normalizeWorkspaceKey,
  workspaceDisplayName,
} from '../utils/workspaceGroups';
import { useOperatingFloorWorkspaceProjects } from './useOperatingFloorWorkspaceProjects';

// info 工作区动作输入
export interface OperatingFloorWorkspaceActionsParams {
  // info 平台壳
  shell: OperatingFloorYunaShell | undefined;
  // info 工作区状态与管理方法
  workspaceManager: ReturnType<typeof useWorkspaceManager>;
  // info 项目挂载成功回调（宿主切换线程域）
  onWorkspaceOpened: (path: string) => void | Promise<void>;
}

// info 工作区动作输出
export interface OperatingFloorWorkspaceActionsApi {
  // info 右键菜单定位状态
  workspaceMenu: OperatingFloorWorkspaceMenu;
  // info 打开右键菜单
  openWorkspaceMenu: (path: string, anchor: HTMLButtonElement) => void;
  // info 关闭右键菜单
  closeWorkspaceMenu: () => void;
  // info 正在编辑别名的工作区
  editingWorkspacePath: string | null;
  // info 别名草稿
  editingWorkspaceNameDraft: string;
  // info 别名输入框引用
  workspaceNameInputRef: RefObject<HTMLInputElement | null>;
  // info 写入别名草稿
  onWorkspaceNameDraftChange: (value: string) => void;
  // info 进入别名编辑
  beginWorkspaceAliasEdit: (path: string) => void;
  // info 提交别名编辑
  commitWorkspaceAliasEdit: () => void;
  // info 取消别名编辑
  cancelWorkspaceAliasEdit: () => void;
  // info 主操作：关闭菜单并切换折叠
  handleWorkspacePrimaryAction: (path: string) => void;
  // info 在文件管理器中显示
  revealWorkspaceInOs: (path: string) => Promise<void>;
  // info 从侧栏移除
  removeWorkspaceFromSidebar: (path: string) => Promise<void>;
  // info 刷新项目数据
  refreshWorkspaces: () => Promise<void>;
  // info 系统选目录并挂载项目
  openWorkspacePicker: () => Promise<void>;
  // info 绑定参考项目
  bindReferenceForWorkspace: (mainPath: string) => Promise<void>;
  // info 移除参考项目
  removeReferenceForWorkspace: (rootKey: string) => Promise<void>;
  // info 参考项目增删进行中
  referenceActionBusy: boolean;
}

// info 菜单宽度与高度估算（用于避开窗口边缘）
const MENU_WIDTH = 168;
const MENU_HEIGHT = 132;

// info 工作区动作实现
export function useOperatingFloorWorkspaceActions(
  params: OperatingFloorWorkspaceActionsParams,
): OperatingFloorWorkspaceActionsApi {
  const { shell, workspaceManager, onWorkspaceOpened } = params;
  const [workspaceMenu, setWorkspaceMenu] = useState<OperatingFloorWorkspaceMenu>({
    path: null,
    top: 0,
    left: 0,
  });
  const [editingWorkspacePath, setEditingWorkspacePath] = useState<string | null>(null);
  const [editingWorkspaceNameDraft, setEditingWorkspaceNameDraft] = useState('');
  const workspaceNameDraftRef = useRef('');
  const workspaceNameInputRef = useRef<HTMLInputElement | null>(null);

  // info 关闭菜单
  const closeWorkspaceMenu = useCallback(() => {
    setWorkspaceMenu({ path: null, top: 0, left: 0 });
  }, []);

  // info 项目打开与参考项目动作
  const projects = useOperatingFloorWorkspaceProjects({
    shell,
    workspaceManager,
    onWorkspaceOpened,
    onCloseMenu: closeWorkspaceMenu,
  });

  // info 打开菜单并按锚点计算坐标
  const openWorkspaceMenu = useCallback((path: string, anchor: HTMLButtonElement) => {
    const rect = anchor.getBoundingClientRect();
    const rawLeft = rect.right - MENU_WIDTH;
    const maxLeft = Math.max(8, window.innerWidth - MENU_WIDTH - 8);
    const top = Math.min(rect.bottom + 6, Math.max(8, window.innerHeight - MENU_HEIGHT - 8));
    setWorkspaceMenu({
      path,
      top,
      left: Math.max(8, Math.min(rawLeft, maxLeft)),
    });
  }, []);

  // info 切换折叠状态
  const toggleWorkspaceCollapsed = useCallback(
    (path: string) => {
      const key = normalizeWorkspaceKey(path);
      workspaceManager.setCollapsedAgentWorkspacePaths((prev) => {
        const exists = prev.some((item) => normalizeWorkspaceKey(item) === key);
        return exists
          ? prev.filter((item) => normalizeWorkspaceKey(item) !== key)
          : [...prev, path];
      });
    },
    [workspaceManager],
  );

  // info 别名写入：空名或恢复默认名时删除别名
  const writeWorkspaceAlias = useCallback(
    (path: string, nextName: string) => {
      const display = workspaceDisplayName(path);
      const trimmed = nextName.trim();
      workspaceManager.setWorkspaceAliases((prev) => {
        const updated = { ...prev };
        if (!trimmed || trimmed === display) {
          delete updated[path];
        } else {
          updated[path] = trimmed;
        }
        return updated;
      });
    },
    [workspaceManager],
  );

  // info 进入别名编辑
  const beginWorkspaceAliasEdit = useCallback(
    (path: string) => {
      const currentName =
        workspaceManager.workspaceAliases[path]?.trim() || workspaceDisplayName(path);
      closeWorkspaceMenu();
      setEditingWorkspacePath(path);
      setEditingWorkspaceNameDraft(currentName);
      workspaceNameDraftRef.current = currentName;
    },
    [closeWorkspaceMenu, workspaceManager],
  );

  // info 取消别名编辑
  const cancelWorkspaceAliasEdit = useCallback(() => {
    setEditingWorkspacePath(null);
    setEditingWorkspaceNameDraft('');
    workspaceNameDraftRef.current = '';
  }, []);

  // info 写入别名草稿
  const onWorkspaceNameDraftChange = useCallback((value: string) => {
    setEditingWorkspaceNameDraft(value);
    workspaceNameDraftRef.current = value;
  }, []);

  // info 提交别名编辑
  const commitWorkspaceAliasEdit = useCallback(() => {
    if (!editingWorkspacePath) {
      return;
    }
    const path = editingWorkspacePath;
    const currentName =
      workspaceManager.workspaceAliases[path]?.trim() || workspaceDisplayName(path);
    const draft = workspaceNameDraftRef.current.trim();
    cancelWorkspaceAliasEdit();
    if (draft === currentName) {
      return;
    }
    writeWorkspaceAlias(path, draft);
  }, [cancelWorkspaceAliasEdit, editingWorkspacePath, workspaceManager, writeWorkspaceAlias]);

  // info 主操作：折叠/展开并关闭菜单
  const handleWorkspacePrimaryAction = useCallback(
    (path: string) => {
      closeWorkspaceMenu();
      toggleWorkspaceCollapsed(path);
    },
    [closeWorkspaceMenu, toggleWorkspaceCollapsed],
  );

  return {
    workspaceMenu,
    openWorkspaceMenu,
    closeWorkspaceMenu,
    editingWorkspacePath,
    editingWorkspaceNameDraft,
    workspaceNameInputRef,
    onWorkspaceNameDraftChange,
    beginWorkspaceAliasEdit,
    commitWorkspaceAliasEdit,
    cancelWorkspaceAliasEdit,
    handleWorkspacePrimaryAction,
    ...projects,
    referenceActionBusy: workspaceManager.referenceActionBusy,
  };
}
