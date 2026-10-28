// info OperatingFloor 工作区动作测试：折叠、别名、打开项目、参考项目与从侧栏移除
import type { SetStateAction } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { useWorkspaceManager } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import { useOperatingFloorWorkspaceActions } from '../hooks/useOperatingFloorWorkspaceActions';
import type { OperatingFloorYunaShell } from '../types';

// info 工作区管理器桩字段
type WorkspaceManager = ReturnType<typeof useWorkspaceManager>;

// info 可写工作区状态
interface WorkspaceState {
  // info 当前工作区
  workspace: string | null;
  // info 别名
  aliases: Record<string, string>;
  // info 折叠路径
  collapsed: string[];
  // info 隐藏路径
  hidden: string[];
  // info 最近目录
  folderRecents: string[];
  // info 首页最近目录
  homeRecents: string[];
}

// info 功能更新写入器
function applyUpdate<T>(current: T, action: SetStateAction<T>): T {
  return typeof action === 'function'
    ? (action as (prev: T) => T)(current)
    : action;
}

// info 组装工作区管理器桩
function createWorkspaceManager(state: WorkspaceState) {
  const setter = <K extends keyof WorkspaceState>(key: K) =>
    jest.fn((action: SetStateAction<WorkspaceState[K]>) => {
      state[key] = applyUpdate(state[key], action);
    });

  const refreshFolders = jest.fn(async () => []);
  const refreshWorkspaceRecents = jest.fn(async () => undefined);
  const addReferenceFolder = jest.fn(async () => ({ ok: true }));
  const removeReferenceFolder = jest.fn(async () => ({ ok: true }));
  const manager = {
    workspace: state.workspace,
    workspaceAliases: state.aliases,
    setWorkspaceAliases: setter('aliases'),
    collapsedAgentWorkspacePaths: state.collapsed,
    setCollapsedAgentWorkspacePaths: setter('collapsed'),
    hiddenAgentWorkspacePaths: state.hidden,
    setHiddenAgentWorkspacePaths: setter('hidden'),
    folderRecents: state.folderRecents,
    setFolderRecents: setter('folderRecents'),
    homeRecents: state.homeRecents,
    setHomeRecents: setter('homeRecents'),
    refreshFolders,
    refreshWorkspaceRecents,
    addReferenceFolder,
    removeReferenceFolder,
    referenceActionBusy: false,
  } as unknown as WorkspaceManager;
  return {
    manager,
    refreshFolders,
    refreshWorkspaceRecents,
    addReferenceFolder,
    removeReferenceFolder,
  };
}

// info 平台壳桩
let invoke: jest.Mock<Promise<unknown>, [string, ...unknown[]]>;

// info 安装返回固定结果的壳
function installShell(routes: Record<string, unknown>): OperatingFloorYunaShell {
  invoke = jest.fn(async (channel: string) => routes[channel] ?? { ok: true });
  return { invoke } as unknown as OperatingFloorYunaShell;
}

// info 初始状态
const INITIAL_STATE: WorkspaceState = {
  workspace: 'D:/A',
  aliases: { 'D:/Old': '旧项目' },
  collapsed: [],
  hidden: [],
  folderRecents: ['D:/A', 'D:/Old'],
  homeRecents: ['D:/A', 'D:/Old'],
};

describe('useOperatingFloorWorkspaceActions', () => {
  it('主操作切换折叠状态，别名编辑写入并回写草稿', () => {
    const state: WorkspaceState = { ...INITIAL_STATE, aliases: { 'D:/Old': '旧项目' } };
    const ws = createWorkspaceManager(state);
    const { result } = renderHook(() =>
      useOperatingFloorWorkspaceActions({
        shell: installShell({}),
        workspaceManager: ws.manager,
        onWorkspaceOpened: jest.fn(),
      }),
    );

    act(() => result.current.handleWorkspacePrimaryAction('D:/A'));
    expect(state.collapsed).toEqual(['D:/A']);

    act(() => result.current.handleWorkspacePrimaryAction('D:/A'));
    expect(state.collapsed).toEqual([]);

    act(() => result.current.beginWorkspaceAliasEdit('D:/Old'));
    expect(result.current.editingWorkspacePath).toBe('D:/Old');
    expect(result.current.editingWorkspaceNameDraft).toBe('旧项目');

    act(() => result.current.onWorkspaceNameDraftChange('历史项目'));
    act(() => result.current.commitWorkspaceAliasEdit());
    expect(state.aliases['D:/Old']).toBe('历史项目');
    expect(result.current.editingWorkspacePath).toBeNull();
  });

  it('工作区菜单记录路径并提供定位坐标', () => {
    const ws = createWorkspaceManager({ ...INITIAL_STATE });
    const { result } = renderHook(() =>
      useOperatingFloorWorkspaceActions({
        shell: installShell({}),
        workspaceManager: ws.manager,
        onWorkspaceOpened: jest.fn(),
      }),
    );

    const anchor = document.createElement('button');
    anchor.getBoundingClientRect = () =>
      ({ top: 10, bottom: 30, left: 20, right: 120, width: 100, height: 20 }) as DOMRect;

    act(() => result.current.openWorkspaceMenu('D:/Old', anchor));
    expect(result.current.workspaceMenu.path).toBe('D:/Old');
    expect(result.current.workspaceMenu.top).toBeGreaterThan(0);
  });

  it('从侧栏移除工作区：隐藏路径、清理最近并通知主进程', async () => {
    const state: WorkspaceState = { ...INITIAL_STATE };
    const ws = createWorkspaceManager(state);
    const shell = installShell({ 'workspace:removeRecent': { ok: true } });
    const { result } = renderHook(() =>
      useOperatingFloorWorkspaceActions({
        shell,
        workspaceManager: ws.manager,
        onWorkspaceOpened: jest.fn(),
      }),
    );

    await act(async () => {
      await result.current.removeWorkspaceFromSidebar('D:/Old');
    });

    expect(state.hidden).toContain('D:/Old');
    expect(state.folderRecents).not.toContain('D:/Old');
    expect(state.aliases['D:/Old']).toBeUndefined();
    expect(invoke).toHaveBeenCalledWith('workspace:removeRecent', 'D:/Old');
  });

  it('打开工作区：系统选目录 → 挂载项目 → 通知宿主', async () => {
    const state: WorkspaceState = { ...INITIAL_STATE };
    const ws = createWorkspaceManager(state);
    const onWorkspaceOpened = jest.fn();
    const shell = installShell({
      'workspace:pickFolder': { ok: true, path: 'D:/New' },
      'workspace:openPath': { ok: true, path: 'D:/New' },
    });
    const { result } = renderHook(() =>
      useOperatingFloorWorkspaceActions({
        shell,
        workspaceManager: ws.manager,
        onWorkspaceOpened,
      }),
    );

    await act(async () => {
      await result.current.openWorkspacePicker();
    });

    expect(invoke).toHaveBeenCalledWith('workspace:pickFolder');
    expect(invoke).toHaveBeenCalledWith('workspace:openPath', 'D:/New');
    expect(onWorkspaceOpened).toHaveBeenCalledWith('D:/New');
    expect(ws.refreshFolders).toHaveBeenCalled();
    expect(ws.refreshWorkspaceRecents).toHaveBeenCalled();
  });

  it('参考项目绑定与移除复用工作区管理器真实通道', async () => {
    const ws = createWorkspaceManager({ ...INITIAL_STATE });
    const shell = installShell({
      'workspace:pickDirectory': { ok: true, path: 'D:/Ref' },
    });
    const { result } = renderHook(() =>
      useOperatingFloorWorkspaceActions({
        shell,
        workspaceManager: ws.manager,
        onWorkspaceOpened: jest.fn(),
      }),
    );

    await act(async () => {
      await result.current.bindReferenceForWorkspace('D:/A');
    });
    expect(ws.addReferenceFolder).toHaveBeenCalledWith('D:/Ref', 'D:/A');

    await act(async () => {
      await result.current.removeReferenceForWorkspace('d:/ref');
    });
    expect(ws.removeReferenceFolder).toHaveBeenCalledWith('d:/ref');
  });

  it('在文件管理器中显示工作区并关闭菜单', async () => {
    const ws = createWorkspaceManager({ ...INITIAL_STATE });
    const shell = installShell({ 'shell:revealAbsolutePath': { ok: true } });
    const { result } = renderHook(() =>
      useOperatingFloorWorkspaceActions({
        shell,
        workspaceManager: ws.manager,
        onWorkspaceOpened: jest.fn(),
      }),
    );

    act(() => result.current.openWorkspaceMenu('D:/A', document.createElement('button')));
    await act(async () => {
      await result.current.revealWorkspaceInOs('D:/A');
    });

    expect(invoke).toHaveBeenCalledWith('shell:revealAbsolutePath', 'D:/A');
    await waitFor(() => expect(result.current.workspaceMenu.path).toBeNull());
  });
});
