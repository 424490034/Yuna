import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { IpcMainKey } from '../../../consts/ipcRenderer';
import {
  EMPTY_DOWNLOAD_COMMAND_CONTEXT,
  type DownloadCommandContext,
} from '../../../../../shared/download/commands';
import { matchesAccelerator } from '../../../../../shared/download/accelerators';
import { useDownloadCenterNav } from '../providers/useDownloadCenterNav';
import { executeDownloadCommand, registerCommandHandler } from './registry';
import { useCommandBindings } from './bindings';
import { CommandPalette } from './CommandPalette';
import { ShortcutsHelpDialog } from './ShortcutsHelpDialog';

/** 任务命令上下文 */
export interface DownloadTaskCommandContext {
  /** 是否聚焦任务 */
  hasTask: boolean;
  /** 选中任务数 */
  selectedCount: number;
  /** 可见任务数 */
  visibleCount: number;
  /** 可暂停 */
  canPause: boolean;
  /** 可恢复 */
  canResume: boolean;
  /** 可重试 */
  canRetry: boolean;
  /** 可重新做种 */
  canReseed: boolean;
  /** 正在做种 */
  canStopSeeding: boolean;
}

/** 任务上下文默认值 */
export const EMPTY_TASK_COMMAND_CONTEXT: DownloadTaskCommandContext = {
  hasTask: false,
  selectedCount: 0,
  visibleCount: 0,
  canPause: false,
  canResume: false,
  canRetry: false,
  canReseed: false,
  canStopSeeding: false,
};

/** 命令界面上下文 */
interface DownloadCommandUiContextValue {
  /** 打开命令面板 */
  openPalette: () => void;
  /** 打开快捷键帮助 */
  openShortcuts: () => void;
  /** 更新任务命令上下文 */
  setTaskContext: (context: DownloadTaskCommandContext | null) => void;
}

/** 命令界面上下文 */
const DownloadCommandUiContext =
  createContext<DownloadCommandUiContextValue | null>(null);

/** 判断是否输入场景 */
const isEditableTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));

/** 提供者属性 */
interface DownloadCommandProviderProps {
  /** 子节点 */
  children: React.ReactNode;
}

/**
 * 下载中心命令提供者
 * 维护命令面板、快捷键帮助、任务上下文与主进程菜单同步
 * @param props 提供者属性
 * @returns 提供者元素
 */
export const DownloadCommandProvider: React.FC<
  DownloadCommandProviderProps
> = ({ children }: DownloadCommandProviderProps) => {
  const { navKey, navigate, openAddTask, openAddTaskTab, toggleCollapsed } =
    useDownloadCenterNav();
  const bindings = useCommandBindings();
  const [taskContext, setTaskState] =
    useState<DownloadTaskCommandContext>(EMPTY_TASK_COMMAND_CONTEXT);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // 更新任务上下文
  const setTaskContext = useCallback(
    (context: DownloadTaskCommandContext | null) => {
      setTaskState(context ?? EMPTY_TASK_COMMAND_CONTEXT);
    },
    [],
  );

  // 打开命令面板
  const openPalette = useCallback(() => setPaletteOpen(true), []);

  // 打开快捷键帮助
  const openShortcuts = useCallback(() => setShortcutsOpen(true), []);

  // 合并菜单与面板使用的启用上下文
  const context = useMemo<DownloadCommandContext>(
    () => ({
      ...EMPTY_DOWNLOAD_COMMAND_CONTEXT,
      ...taskContext,
      navKey,
    }),
    [navKey, taskContext],
  );

  // 注册应用级命令处理器
  useEffect(() => {
    const disposers = [
      registerCommandHandler('app.new-task', () => openAddTask()),
      registerCommandHandler('app.open-torrent', () =>
        openAddTaskTab('torrent'),
      ),
      registerCommandHandler('app.downloads', () =>
        navigate('downloads'),
      ),
      registerCommandHandler('app.settings', () => navigate('settings')),
      registerCommandHandler('app.toggle-sidebar', toggleCollapsed),
      registerCommandHandler('app.command-palette', openPalette),
      registerCommandHandler('app.keyboard-shortcuts', openShortcuts),
    ];
    return () => disposers.forEach((dispose) => dispose());
  }, [
    navigate,
    openAddTask,
    openAddTaskTab,
    openPalette,
    openShortcuts,
    toggleCollapsed,
  ]);

  // 同步快捷键与任务上下文到主进程菜单
  useEffect(() => {
    if (!window.electron?.ipcRenderer) {
      return;
    }
    window.electron.ipcRenderer.sendMessage(
      IpcMainKey.DownloadCenterCommandState,
      [{ bindings: bindings.effective, context }],
    );
  }, [bindings.effective, context]);

  // 全局快捷键
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (matchesAccelerator(event, bindings.effective['app.command-palette'])) {
        event.preventDefault();
        openPalette();
        return;
      }
      if (
        matchesAccelerator(event, bindings.effective['app.keyboard-shortcuts'])
      ) {
        event.preventDefault();
        openShortcuts();
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }
      if (matchesAccelerator(event, bindings.effective['app.downloads'])) {
        event.preventDefault();
        executeDownloadCommand('app.downloads');
        return;
      }
      if (matchesAccelerator(event, bindings.effective['app.open-torrent'])) {
        event.preventDefault();
        executeDownloadCommand('app.open-torrent');
        return;
      }
      if (matchesAccelerator(event, bindings.effective['app.toggle-sidebar'])) {
        event.preventDefault();
        executeDownloadCommand('app.toggle-sidebar');
        return;
      }
      if (
        navKey !== 'downloads' &&
        matchesAccelerator(event, bindings.effective['app.new-task'])
      ) {
        event.preventDefault();
        executeDownloadCommand('app.new-task');
        return;
      }
      if (
        navKey !== 'downloads' &&
        matchesAccelerator(event, bindings.effective['app.settings'])
      ) {
        event.preventDefault();
        executeDownloadCommand('app.settings');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [bindings.effective, navKey, openPalette, openShortcuts]);

  // 命令界面上下文值
  const uiValue = useMemo<DownloadCommandUiContextValue>(
    () => ({ openPalette, openShortcuts, setTaskContext }),
    [openPalette, openShortcuts, setTaskContext],
  );

  return (
    <DownloadCommandUiContext.Provider value={uiValue}>
      {children}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        context={context}
        bindings={bindings.effective}
      />
      <ShortcutsHelpDialog
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        bindings={bindings.effective}
        onOpenSettings={() => {
          setShortcutsOpen(false);
          navigate('settings');
        }}
      />
    </DownloadCommandUiContext.Provider>
  );
};

/**
 * 使用命令界面上下文
 * @returns 命令界面上下文
 */
export const useDownloadCommandUi = (): DownloadCommandUiContextValue => {
  const context = useContext(DownloadCommandUiContext);
  if (!context) {
    throw new Error(
      'useDownloadCommandUi must be used inside DownloadCommandProvider',
    );
  }
  return context;
};
