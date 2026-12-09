import React, {
  createContext,
  useContext,
  useState,
  ReactNode,
  useMemo,
  useCallback,
} from 'react';
import {
  App,
  DockInitMenuNames,
  DockInitMenuOptions,
  DockItem,
  SystemDockType,
} from '../consts/dock';
import { useSystemStart } from '../hooks/useSystemStart';
import { useOpenDeskApp } from '../../../../../apis/contextMenu/desktopApp';
import { useMacOSSettings } from '../hooks/useMacOSSettings';
import { DockRunningState } from '../consts/dock';

type AppId = string | DockInitMenuNames;

export type InternalAppParams<T = unknown> = Record<
  string,
  string | string[] | T
>;

export type InternalWindowState = 'normal' | 'zoomed' | 'minimized';

export interface DesktopContextType {
  apps: App[];
  dockItems: DockItem[];
  quickDockItems: DockItem[];
  activeApp: string | null;
  isDarkMode: boolean;
  isPureWallpaperMode: boolean;
  kkOrbEnabled: boolean;
  quickDockSyncEnabled: boolean;

  openedInternalApp: {
    app: App;
    originRect: DOMRect | null;
    params?: InternalAppParams;
    /** 窗口状态：normal 常规 / zoomed 填满安全区 / minimized 已最小化到 Dock */
    windowState: InternalWindowState;
  } | null;
  openInternalApp: (
    app: DockItem,
    originRect?: DOMRect,
    params?: InternalAppParams,
  ) => void;
  closeInternalApp: () => void;
  /** 最小化内窗（缩回 Dock 图标，可从 Dock 再次打开） */
  minimizeInternalApp: () => void;
  /** 还原最小化的内窗 */
  restoreInternalApp: () => void;
  /** 在 normal / zoomed 之间切换（绿灯 / 缩放菜单） */
  zoomInternalApp: () => void;
  /** 查询内窗状态：未打开 null / normal / zoomed / minimized */
  internalWindowState: (appId: string) =>
    InternalWindowState | null;

  addAppToDock: (appId: AppId) => void;
  removeAppFromDock: (appId: AppId) => void;
  toggleQuickDockItem: (app: App) => void;
  addQuickDockItem: (app: App) => void;
  removeQuickDockItem: (appId: string) => void;
  launchApp: (appId: AppId, filePath?: string) => void;
  closeApp: (appId: AppId) => void;
  minimizeApp: (appId: AppId) => void;
  setActiveApp: (appId: AppId | null) => void;
  toggleDarkMode: () => void;
  setPureWallpaperMode: (enabled: boolean) => void;
  setKkOrbEnabled: (enabled: boolean) => void;
  setQuickDockSyncEnabled: (enabled: boolean) => void;
  reorderQuickApps: (apps: App[]) => void;

  // info 运行状态相关（已弃用任务栏监听，保留接口兼容）
  mergedQuickDockItems: DockItem[];
  temporaryDockItems: DockItem[];
  dockRunningState: (itemId: string) => DockRunningState;
  pinTemporaryItem: (itemId: string) => void;
}

export const DesktopContext = createContext<DesktopContextType | undefined>(undefined);

interface DesktopProviderProps {
  children: ReactNode;
}

const initialDockItems: DockItem[] = DockInitMenuOptions.map((app, index) => ({
  id: app.id,
  app,
  isPinned: true,
  order: index,
  type: app.type,
}));

export const DesktopProvider: React.FC<DesktopProviderProps> = ({
  children,
}) => {
  const [, { onDockInitAppStart }] = useSystemStart();
  const [, openDeskApp] = useOpenDeskApp();
  const [apps, setApps] = useState<App[]>(DockInitMenuOptions);
  const [dockItems, setDockItems] = useState<DockItem[]>(initialDockItems);
  const [activeApp, setActiveApp] = useState<string | null>(null);
  const [openedInternalApp, setOpenedInternalApp] = useState<{
    app: App;
    originRect: DOMRect | null;
    params?: InternalAppParams;
    windowState: InternalWindowState;
  } | null>(null);

  const [isDarkMode, setIsDarkMode] = useState(false);

  // info 从MacOSSettingsContext获取设置数据
  const macOSSettings = useMacOSSettings();

  // info 壁纸纯享模式
  const isPureWallpaperMode = macOSSettings.pureWallpaperMode;
  // info 精灵球开关
  const kkOrbEnabled = macOSSettings.kkOrbEnabled;
  // info 快捷应用同步开关
  const quickDockSyncEnabled = macOSSettings.quickDockSyncEnabled;
  // info 快捷方式列表
  const quickDockApps = macOSSettings.quickDockApps;

  // info 快捷方式列表（保留原始应用类型，系统应用保持System类型；过滤已下架的内置应用，清理旧持久化残留）
  const quickDockItems = useMemo(() => {
    const knownIds = new Set(DockInitMenuOptions.map((app) => app.id));
    return quickDockApps
      .filter((app) => knownIds.has(app.id as DockInitMenuNames) || app.type === SystemDockType.CustomApp)
      .map((app, index) => ({
        id: app.id,
        app,
        isPinned: false,
        order: 1000 + index,
        type: app.type,
      }));
  }, [quickDockApps]);

  // info 任务栏监听已弃用，临时快捷方式和合并列表为空
  const temporaryDockItems: DockItem[] = useMemo(() => [], []);

  // info 合并快捷方式列表（固定快捷方式 + 临时快捷方式）
  const mergedQuickDockItems = useMemo(() => {
    return [...quickDockItems, ...temporaryDockItems];
  }, [quickDockItems, temporaryDockItems]);

  // info 内置窗口运行状态：打开=Focused、最小化=Minimized，其余未运行
  const dockRunningState = useCallback(
    (itemId: string): DockRunningState => {
      if (!openedInternalApp || openedInternalApp.app.id !== itemId) {
        return DockRunningState.NotRunning;
      }
      return openedInternalApp.windowState === 'minimized'
        ? DockRunningState.Minimized
        : DockRunningState.Focused;
    },
    [openedInternalApp],
  );

  // info 将临时项固定为永久快捷方式（已弃用，无操作）
  const pinTemporaryItem = useCallback((_itemId: string) => {}, []);

  // info 添加应用到快捷栏
  const addAppToDock = useCallback(
    (appId: AppId) => {
      const app = apps.find((a) => a.id === appId);
      if (!app) return;

      const existingItem = dockItems.find((item) => item.app.id === appId);
      if (existingItem) return;

      const newDockItem: DockItem = {
        id: appId,
        app,
        isPinned: false,
        order: dockItems.length,
        type: SystemDockType.CustomApp,
      };

      setDockItems([...dockItems, newDockItem]);
    },
    [apps, dockItems],
  );

  // info 从快捷栏移除应用
  const removeAppFromDock = useCallback(
    (appId: AppId) => {
      const itemToRemove = dockItems.find((item) => item.app.id === appId);
      if (itemToRemove?.isPinned) return;

      setDockItems(dockItems.filter((item) => item.app.id !== appId));
    },
    [dockItems],
  );

  // info 切换快捷方式
  const toggleQuickDockItem = useCallback(
    (app: App) => {
      const exists = quickDockApps.find((a) => a.id === app.id);
      if (exists) {
        macOSSettings.removeQuickDock(app.id);
      } else {
        macOSSettings.addQuickDock(app);
      }
    },
    [macOSSettings, quickDockApps],
  );

  // info 幂等添加快捷方式
  const addQuickDockItem = useCallback(
    (app: App) => {
      const quickExists = quickDockApps.find((quickApp) => quickApp.id === app.id);
      const dockExists = dockItems.find((dockItem) => dockItem.id === app.id);

      if (quickExists) return;
      if (dockExists && app.type !== SystemDockType.System) return;

      macOSSettings.addQuickDock(app);
    },
    [dockItems, macOSSettings, quickDockApps],
  );

  // info 移除快捷方式
  const removeQuickDockItem = useCallback(
    (appId: string) => {
      const exists = quickDockApps.find((quickApp) => quickApp.id === appId);

      if (!exists) return;

      macOSSettings.removeQuickDock(appId);
    },
    [macOSSettings, quickDockApps],
  );

  // info 启动应用（优先系统内置映射 → 快捷方式 → 兜底）
  const launchApp = useCallback(
    (appId: AppId, filePath?: string) => {
      // info 优先尝试系统内置应用映射（如 USER/EXPLORER 等）
      const customFunc = onDockInitAppStart(appId);
      if (customFunc) {
        customFunc();
        return;
      }

      // info 查找用户快捷方式（仅桌面应用，系统应用已由上面处理）
      const quickApp = quickDockApps.find(
        (a) => a.id === appId && a.type !== SystemDockType.System,
      );
      if (quickApp) {
        openDeskApp({ data: { lnkPath: quickApp.id, args: filePath } });
        return;
      }

      setApps((prevApps) =>
        prevApps.map((app) =>
          app.id === appId
            ? { ...app, isRunning: true, isMinimized: false }
            : app,
        ),
      );
      setActiveApp(appId);
    },
    [onDockInitAppStart, quickDockApps, openDeskApp],
  );

  // info 关闭应用
  const closeApp = useCallback((appId: AppId) => {
    setApps((prevApps) =>
      prevApps.map((app) =>
        app.id === appId
          ? { ...app, isRunning: false, isMinimized: false }
          : app,
      ),
    );
    setActiveApp(null);
  }, []);

  // info 最小化应用
  const minimizeApp = useCallback((appId: AppId) => {
    setApps((prevApps) =>
      prevApps.map((app) =>
        app.id === appId ? { ...app, isMinimized: true } : app,
      ),
    );
  }, []);

  // info 设置当前活跃应用
  const setActiveAppHandler = useCallback((appId: AppId | null) => {
    setActiveApp(appId);
  }, []);

  // info 切换深色模式
  const toggleDarkModeHandler = useCallback(() => {
    setIsDarkMode((prev) => !prev);
  }, []);

  // info 设置壁纸纯享模式
  const setPureWallpaperModeHandler = useCallback(
    (enabled: boolean) => {
      macOSSettings.updateSettings({ pureWallpaperMode: enabled ? 1 : 0 });
    },
    [macOSSettings],
  );

  // info 设置精灵球开关
  const setKkOrbEnabledHandler = useCallback(
    (enabled: boolean) => {
      macOSSettings.updateSettings({ kkOrbEnabled: enabled ? 1 : 0 });
    },
    [macOSSettings],
  );

  // info 设置快捷应用同步开关
  const setQuickDockSyncEnabledHandler = useCallback(
    (enabled: boolean) => {
      macOSSettings.toggleSyncMode(enabled);
    },
    [macOSSettings],
  );

  // info 重新排序快捷方式
  const reorderQuickApps = useCallback(
    (newApps: App[]) => {
      const items = newApps.map((app, index) => ({
        lnkPath: app.id,
        sortOrder: index,
      }));
      macOSSettings.reorderQuickDock(items);
    },
    [macOSSettings],
  );

  // info 打开内置应用窗口（dockItem 是 DockItem；归一化存其 .app，保证 name/icon 可读）
  const openInternalApp = useCallback(
    (dockItem: DockItem, originRect?: DOMRect, params?: InternalAppParams) => {
      setOpenedInternalApp({
        app: dockItem.app,
        originRect: originRect || null,
        params,
        windowState: 'normal',
      });
    },
    [],
  );

  // info 关闭内置应用窗口
  const closeInternalApp = useCallback(() => {
    setOpenedInternalApp(null);
  }, []);

  // info 最小化内置应用窗口（保留状态，Dock 图标可还原）
  const minimizeInternalApp = useCallback(() => {
    setOpenedInternalApp((prev) =>
      prev ? { ...prev, windowState: 'minimized' } : prev,
    );
  }, []);

  // info 还原最小化的内置应用窗口
  const restoreInternalApp = useCallback(() => {
    setOpenedInternalApp((prev) =>
      prev && prev.windowState === 'minimized'
        ? { ...prev, windowState: 'normal' }
        : prev,
    );
  }, []);

  // info 缩放内置应用窗口（normal ↔ zoomed）
  const zoomInternalApp = useCallback(() => {
    setOpenedInternalApp((prev) => {
      if (!prev) return prev;
      // 最小化状态下先还原再缩放
      if (prev.windowState === 'minimized') {
        return { ...prev, windowState: 'zoomed' };
      }
      return {
        ...prev,
        windowState: prev.windowState === 'zoomed' ? 'normal' : 'zoomed',
      };
    });
  }, []);

  // info 查询内窗状态
  const internalWindowState = useCallback(
    (appId: string): InternalWindowState | null => {
      if (!openedInternalApp || openedInternalApp.app.id !== appId) return null;
      return openedInternalApp.windowState;
    },
    [openedInternalApp],
  );

  const value: DesktopContextType = useMemo(
    () => ({
      apps,
      dockItems,
      quickDockItems,
      activeApp,
      isDarkMode,
      isPureWallpaperMode,
      kkOrbEnabled,
      quickDockSyncEnabled,
      openedInternalApp,
      addAppToDock,
      removeAppFromDock,
      toggleQuickDockItem,
      addQuickDockItem,
      removeQuickDockItem,
      launchApp,
      closeApp,
      minimizeApp,
      setActiveApp: setActiveAppHandler,
      toggleDarkMode: toggleDarkModeHandler,
      setPureWallpaperMode: setPureWallpaperModeHandler,
      setKkOrbEnabled: setKkOrbEnabledHandler,
      setQuickDockSyncEnabled: setQuickDockSyncEnabledHandler,
      reorderQuickApps,
      openInternalApp,
      closeInternalApp,
      minimizeInternalApp,
      restoreInternalApp,
      zoomInternalApp,
      internalWindowState,
      mergedQuickDockItems,
      temporaryDockItems,
      dockRunningState,
      pinTemporaryItem,
    }),
    [
      apps,
      dockItems,
      quickDockItems,
      activeApp,
      isDarkMode,
      isPureWallpaperMode,
      kkOrbEnabled,
      quickDockSyncEnabled,
      openedInternalApp,
      addAppToDock,
      removeAppFromDock,
      toggleQuickDockItem,
      addQuickDockItem,
      removeQuickDockItem,
      launchApp,
      closeApp,
      minimizeApp,
      setActiveAppHandler,
      toggleDarkModeHandler,
      setPureWallpaperModeHandler,
      setKkOrbEnabledHandler,
      setQuickDockSyncEnabledHandler,
      reorderQuickApps,
      openInternalApp,
      closeInternalApp,
      minimizeInternalApp,
      restoreInternalApp,
      zoomInternalApp,
      internalWindowState,
      mergedQuickDockItems,
      temporaryDockItems,
      dockRunningState,
      pinTemporaryItem,
    ],
  );

  return (
    <DesktopContext.Provider value={value}>{children}</DesktopContext.Provider>
  );
};

export const useDesktop = (): DesktopContextType => {
  const context = useContext(DesktopContext);
  if (context === undefined) {
    throw new Error('useDesktop must be used within a DesktopProvider');
  }
  return context;
};
