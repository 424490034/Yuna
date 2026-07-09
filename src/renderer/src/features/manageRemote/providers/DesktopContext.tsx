import {
  createContext,
  useContext,
  useState,
  type ReactNode,
  useMemo,
  useCallback,
} from 'react';
import {
  type App,
  DockInitMenuNames,
  DockInitMenuOptions,
  type DockItem,
  SystemDockType,
  DockRunningState,
} from '../consts/dock';
import { useManageSettings } from './ManageSettingsContext';

// info 应用ID类型
type AppId = string | DockInitMenuNames;

// info 内置应用参数类型
export type InternalAppParams<T = unknown> = Record<
  string,
  string | string[] | T
>;

// info 桌面上下文类型
export interface DesktopContextType {
  // info 应用列表
  apps: App[];
  // info Dock项列表
  dockItems: DockItem[];
  // info 快捷方式列表
  quickDockItems: DockItem[];
  // info 当前活跃应用
  activeApp: string | null;
  // info 深色模式
  isDarkMode: boolean;
  // info 壁纸纯享模式
  isPureWallpaperMode: boolean;
  // info 精灵球开关
  kkOrbEnabled: boolean;
  // info 快捷应用同步开关
  quickDockSyncEnabled: boolean;
  // info 已打开的内置应用
  openedInternalApp: {
    app: DockItem;
    originRect: DOMRect | null;
    params?: InternalAppParams;
  } | null;
  // info 打开内置应用
  openInternalApp: (
    app: DockItem,
    originRect?: DOMRect,
    params?: InternalAppParams,
  ) => void;
  // info 关闭内置应用
  closeInternalApp: () => void;
  // info 添加应用到Dock
  addAppToDock: (appId: AppId) => void;
  // info 从Dock移除应用
  removeAppFromDock: (appId: AppId) => void;
  // info 切换快捷方式
  toggleQuickDockItem: (app: App) => void;
  // info 添加快捷方式
  addQuickDockItem: (app: App) => void;
  // info 移除快捷方式
  removeQuickDockItem: (appId: string) => void;
  // info 启动应用（浏览器环境仅支持内置应用）
  launchApp: (appId: AppId, filePath?: string) => void;
  // info 关闭应用
  closeApp: (appId: AppId) => void;
  // info 最小化应用
  minimizeApp: (appId: AppId) => void;
  // info 设置当前活跃应用
  setActiveApp: (appId: AppId | null) => void;
  // info 切换深色模式
  toggleDarkMode: () => void;
  // info 设置壁纸纯享模式
  setPureWallpaperMode: (enabled: boolean) => void;
  // info 设置精灵球开关
  setKkOrbEnabled: (enabled: boolean) => void;
  // info 设置快捷应用同步开关
  setQuickDockSyncEnabled: (enabled: boolean) => void;
  // info 重新排序快捷方式
  reorderQuickApps: (apps: App[]) => void;
  // info 合并后的快捷方式列表
  mergedQuickDockItems: DockItem[];
  // info 临时快捷方式列表
  temporaryDockItems: DockItem[];
  // info 获取Dock项运行状态
  dockRunningState: (itemId: string) => DockRunningState;
  // info 固定临时项
  pinTemporaryItem: (itemId: string) => void;
}

// info 桌面上下文
export const DesktopContext = createContext<DesktopContextType | undefined>(
  undefined,
);

// info DesktopProvider属性
interface DesktopProviderProps {
  children: ReactNode;
}

// info 初始Dock项列表
const initialDockItems: DockItem[] = DockInitMenuOptions.map(
  (app, index) => ({
    id: app.id,
    app,
    isPinned: true,
    order: index,
    type: app.type,
  }),
);

// info 桌面Provider
export const DesktopProvider = ({ children }: DesktopProviderProps) => {
  // info 应用列表状态
  const [apps, setApps] = useState<App[]>(DockInitMenuOptions);
  // info Dock项列表状态
  const [dockItems, setDockItems] = useState<DockItem[]>(initialDockItems);
  // info 当前活跃应用状态
  const [activeApp, setActiveApp] = useState<string | null>(null);
  // info 已打开的内置应用状态
  const [openedInternalApp, setOpenedInternalApp] = useState<{
    app: DockItem;
    originRect: DOMRect | null;
    params?: InternalAppParams;
  } | null>(null);
  // info 深色模式状态
  const [isDarkMode, setIsDarkMode] = useState(false);

  // info 从ManageSettingsContext获取设置数据
  const manageSettings = useManageSettings();

  // info 壁纸纯享模式
  const isPureWallpaperMode = manageSettings.pureWallpaperMode;
  // info 精灵球开关
  const kkOrbEnabled = manageSettings.kkOrbEnabled;
  // info 快捷应用同步开关
  const quickDockSyncEnabled = manageSettings.quickDockSyncEnabled;
  // info 快捷方式列表
  const quickDockApps = manageSettings.quickDockApps;

  // info 快捷方式列表（保留原始应用类型，系统应用保持System类型）
  const quickDockItems = useMemo(() => {
    return quickDockApps.map((app, index) => ({
      id: app.id,
      app,
      isPinned: false,
      order: 1000 + index,
      type: app.type,
    }));
  }, [quickDockApps]);

  // info 浏览器环境无任务栏，临时快捷方式和合并列表为空
  const temporaryDockItems: DockItem[] = useMemo(() => [], []);

  // info 合并快捷方式列表（固定快捷方式 + 临时快捷方式）
  const mergedQuickDockItems = useMemo(() => {
    return [...quickDockItems, ...temporaryDockItems];
  }, [quickDockItems, temporaryDockItems]);

  // info 获取指定项的运行状态（浏览器环境始终返回未运行）
  const dockRunningState = useCallback(
    (_itemId: string): DockRunningState => {
      return DockRunningState.NotRunning;
    },
    [],
  );

  // info 将临时项固定为永久快捷方式（浏览器环境无操作）
  const pinTemporaryItem = useCallback((_itemId: string) => {}, []);

  // info 添加应用到Dock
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

  // info 从Dock移除应用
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
        manageSettings.removeQuickDock(app.id);
      } else {
        manageSettings.addQuickDock(app);
      }
    },
    [manageSettings, quickDockApps],
  );

  // info 幂等添加快捷方式
  const addQuickDockItem = useCallback(
    (app: App) => {
      const quickExists = quickDockApps.find(
        (quickApp) => quickApp.id === app.id,
      );
      const dockExists = dockItems.find((dockItem) => dockItem.id === app.id);

      if (quickExists) return;
      if (dockExists && app.type !== SystemDockType.System) return;

      manageSettings.addQuickDock(app);
    },
    [dockItems, manageSettings, quickDockApps],
  );

  // info 移除快捷方式
  const removeQuickDockItem = useCallback(
    (appId: string) => {
      const exists = quickDockApps.find((quickApp) => quickApp.id === appId);

      if (!exists) return;

      manageSettings.removeQuickDock(appId);
    },
    [manageSettings, quickDockApps],
  );

  // info 启动应用（浏览器环境仅支持内置应用，移除桌面应用启动逻辑）
  const launchApp = useCallback(
    (appId: AppId, _filePath?: string) => {
      setApps((prevApps) =>
        prevApps.map((app) =>
          app.id === appId
            ? { ...app, isRunning: true, isMinimized: false }
            : app,
        ),
      );
      setActiveApp(appId);
    },
    [],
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
      manageSettings.updateSettings({ pureWallpaperMode: enabled ? 1 : 0 });
    },
    [manageSettings],
  );

  // info 设置精灵球开关
  const setKkOrbEnabledHandler = useCallback(
    (enabled: boolean) => {
      manageSettings.updateSettings({ kkOrbEnabled: enabled ? 1 : 0 });
    },
    [manageSettings],
  );

  // info 设置快捷应用同步开关
  const setQuickDockSyncEnabledHandler = useCallback(
    (enabled: boolean) => {
      manageSettings.toggleSyncMode(enabled);
    },
    [manageSettings],
  );

  // info 重新排序快捷方式
  const reorderQuickApps = useCallback(
    (newApps: App[]) => {
      const items = newApps.map((app, index) => ({
        lnkPath: app.id,
        sortOrder: index,
      }));
      manageSettings.reorderQuickDock(items);
    },
    [manageSettings],
  );

  // info 打开内置应用窗口
  const openInternalApp = useCallback(
    (app: DockItem, originRect?: DOMRect, params?: InternalAppParams) => {
      setOpenedInternalApp({ app, originRect: originRect || null, params });
    },
    [],
  );

  // info 关闭内置应用窗口
  const closeInternalApp = useCallback(() => {
    setOpenedInternalApp(null);
  }, []);

  // info 上下文值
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
      mergedQuickDockItems,
      temporaryDockItems,
      dockRunningState,
      pinTemporaryItem,
    ],
  );

  return (
    <DesktopContext.Provider value={value}>
      {children}
    </DesktopContext.Provider>
  );
};

// info 获取桌面上下文
export const useDesktop = (): DesktopContextType => {
  const context = useContext(DesktopContext);
  if (context === undefined) {
    throw new Error('useDesktop must be used within a DesktopProvider');
  }
  return context;
};

