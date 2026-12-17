import {
  useCallback,
  useEffect,
  useState,
  useMemo,
  useRef,
  createContext,
  useContext,
  ReactNode,
} from 'react';
import {
  MacOSWallpaperSettingsModel,
  MacOSQuickDockModel,
} from '../../../../../../../main/utils/nodeServer/types/wallpaper/macosSettings';
import { IpcMainKey } from '../../../../../../../main/consts';
import { DockPosition, IconSize } from '../consts/dock';
import { MenuBarPosition, MenuBarPositionValues } from '../consts/menuBar';
import {
  AudioFrequencySource,
  AudioFrequencySourceKeys,
} from '../../../components/AudioVisualization/types/audioFrequencyConsts';
import { AudioVisualizationVariantKeys } from '../../../components/AudioVisualization/consts/types';
import {
  useMacOSSettingsQuery,
  useMacOSSettingsUpdate,
  useMacOSSettingsReset,
  useMacOSSettingsSyncToggle,
  useMacOSQuickDockQuery,
  useMacOSQuickDockAdd,
  useMacOSQuickDockRemove,
  useMacOSQuickDockReorder,
} from '../../../../../apis/wallpaper/macosSettings';
import { App, SystemDockType, DockInitMenuNames } from '../consts/dock';

// info macOS壁纸设置Context数据类型
type MacOSSettingsState = {
  loading: boolean;
  settings: MacOSWallpaperSettingsModel | null;
  quickDockItems: MacOSQuickDockModel[];
  // info 设置相关操作
  updateSettings: (
    data: Partial<
      Omit<
        MacOSWallpaperSettingsModel,
        'id' | 'wallpaperId' | 'createTime' | 'updateTime'
      >
    >,
  ) => Promise<void>;
  resetSettings: () => Promise<void>;
  toggleSyncMode: (syncEnabled: boolean) => Promise<void>;
  // info 快捷方式相关操作
  addQuickDock: (app: App) => Promise<void>;
  removeQuickDock: (lnkPath: string) => Promise<void>;
  reorderQuickDock: (
    items: Array<{ lnkPath: string; sortOrder: number }>,
  ) => Promise<void>;
  // info 便捷属性
  iconSize: IconSize;
  showDesktopIcons: boolean;
  performanceMonitorEnabled: boolean;
  theme: string;
  brightness: number;
  pureWallpaperMode: boolean;
  audioVisualizationEnabled: boolean;
  audioVisualizationVariant: string;
  audioVisualizationAudioSource: AudioFrequencySource;
  kkOrbEnabled: boolean;
  kkOrbFixedPositionEnabled: boolean;
  kkOrbPosition: { x: number; y: number };
  kkOrbVoiceEnabled: boolean;
  kkOrbVoiceEngine: string;
  quickDockSyncEnabled: boolean;
  // info Dock停靠位置
  dockPosition: DockPosition;
  // info 菜单栏位置
  menuBarPosition: MenuBarPosition;
  // info 快捷方式DockItem格式
  quickDockApps: App[];
};

// info macOS壁纸设置Context
const MacOSSettingsContext = createContext<MacOSSettingsState | undefined>(
  undefined,
);

// info macOS壁纸设置Provider属性
interface MacOSSettingsProviderProps {
  children: ReactNode;
  wallpaperId: string;
}

// info macOS壁纸设置Provider 只在顶层调用一次
export const MacOSSettingsProvider: React.FC<MacOSSettingsProviderProps> = ({
  children,
  wallpaperId,
}) => {
  // info 状态
  const [settings, setSettings] = useState<MacOSWallpaperSettingsModel | null>(
    null,
  );
  const [quickDockItems, setQuickDockItems] = useState<MacOSQuickDockModel[]>(
    [],
  );
  const [loading, setLoading] = useState(true);

  // info API hooks
  const [, fetchSettings] = useMacOSSettingsQuery();
  const [, fetchUpdate] = useMacOSSettingsUpdate();
  const [, fetchReset] = useMacOSSettingsReset();
  const [, fetchSyncToggle] = useMacOSSettingsSyncToggle();
  const [, fetchDockQuery] = useMacOSQuickDockQuery();
  const [, fetchDockAdd] = useMacOSQuickDockAdd();
  const [, fetchDockRemove] = useMacOSQuickDockRemove();
  const [, fetchDockReorder] = useMacOSQuickDockReorder();

  // info 防止重复请求的标记
  const loadingRef = useRef(false);
  // info 使用ref存储最新settings 避免IPC回调中依赖settings状态
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // info 加载设置数据
  const loadSettings = useCallback(async () => {
    if (!wallpaperId || loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    try {
      // info 先加载设置
      const settingsRes = await fetchSettings({ data: { wallpaperId } });
      if (settingsRes?.data?.data) {
        setSettings(settingsRes.data.data);
        // info 根据设置中的同步模式加载快捷方式
        const dockResult = await fetchDockQuery({
          data: {
            wallpaperId,
            syncEnabled: !!settingsRes.data.data.quickDockSyncEnabled,
          },
        });
        if (dockResult?.data?.data) {
          setQuickDockItems(dockResult.data.data);
        }
      }
    } finally {
      setLoading(false);
      loadingRef.current = false;
    }
  }, [wallpaperId, fetchSettings, fetchDockQuery]);

  // info 初始加载
  useEffect(() => {
    if (wallpaperId) {
      loadSettings();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallpaperId]);

  // info 监听IPC通知 其他窗口变更时刷新数据 只依赖wallpaperId
  useEffect(() => {
    if (!wallpaperId) return;

    const handleSettingsChanged = () => {
      fetchSettings({ data: { wallpaperId } }).then((res) => {
        if (res?.data?.data) {
          setSettings(res.data.data);
        }
      });
    };

    const handleQuickDockChanged = () => {
      // info 先获取最新settings 避免使用过期的settingsRef导致竞态问题
      fetchSettings({ data: { wallpaperId } }).then((settingsRes) => {
        const latestSyncEnabled = !!settingsRes?.data?.data?.quickDockSyncEnabled;
        if (settingsRes?.data?.data) {
          setSettings(settingsRes.data.data);
        }
        // info 使用最新settings查询快捷方式
        fetchDockQuery({
          data: {
            wallpaperId,
            syncEnabled: latestSyncEnabled,
          },
        }).then((res) => {
          if (res?.data?.data) {
            setQuickDockItems(res.data.data);
          }
        });
      });
    };

    const unsubSettings = window.electron?.ipcRenderer.on(
      IpcMainKey.MacOSSettingsChanged,
      handleSettingsChanged,
    );
    const unsubDock = window.electron?.ipcRenderer.on(
      IpcMainKey.MacOSQuickDockChanged,
      handleQuickDockChanged,
    );

    return () => {
      unsubSettings?.();
      unsubDock?.();
    };
  }, [wallpaperId, fetchSettings, fetchDockQuery]);

  // info 更新设置
  const updateSettings = useCallback(
    async (
      data: Partial<
        Omit<
          MacOSWallpaperSettingsModel,
          'id' | 'wallpaperId' | 'createTime' | 'updateTime'
        >
      >,
    ) => {
      const res = await fetchUpdate({ data: { wallpaperId, data } });
      if (res?.data?.data) {
        setSettings(res.data.data);
      }
    },
    [wallpaperId, fetchUpdate],
  );

  // info 重置设置
  const resetSettings = useCallback(async () => {
    const res = await fetchReset({ data: { wallpaperId } });
    if (res?.data?.data) {
      setSettings(res.data.data);
    }
  }, [wallpaperId, fetchReset]);

  // info 切换同步模式
  const toggleSyncMode = useCallback(
    async (syncEnabled: boolean) => {
      const res = await fetchSyncToggle({ data: { wallpaperId, syncEnabled } });
      if (res?.data?.data) {
        setSettings(res.data.data);
      }
      // info 同步模式变更后重新加载快捷方式
      const dockRes = await fetchDockQuery({
        data: { wallpaperId, syncEnabled },
      });
      if (dockRes?.data?.data) {
        setQuickDockItems(dockRes.data.data);
      }
    },
    [wallpaperId, fetchSyncToggle, fetchDockQuery],
  );

  // info 添加快捷方式
  const addQuickDock = useCallback(
    async (app: App) => {
      const syncEnabled = !!settingsRef.current?.quickDockSyncEnabled;
      const res = await fetchDockAdd({
        data: {
          wallpaperId,
          lnkPath: app.id,
          name: app.name,
          iconPath: app.icon,
          syncEnabled,
        },
      });
      if (res?.data?.data) {
        setQuickDockItems(res.data.data);
      }
    },
    [wallpaperId, fetchDockAdd],
  );

  // info 移除快捷方式
  const removeQuickDock = useCallback(
    async (lnkPath: string) => {
      const syncEnabled = !!settingsRef.current?.quickDockSyncEnabled;
      const res = await fetchDockRemove({
        data: { wallpaperId, lnkPath, syncEnabled },
      });
      if (res?.data?.data) {
        setQuickDockItems(res.data.data);
      }
    },
    [wallpaperId, fetchDockRemove],
  );

  // info 排序快捷方式
  const reorderQuickDock = useCallback(
    async (items: Array<{ lnkPath: string; sortOrder: number }>) => {
      const syncEnabled = !!settingsRef.current?.quickDockSyncEnabled;
      const res = await fetchDockReorder({
        data: { wallpaperId, items, syncEnabled },
      });
      if (res?.data?.data) {
        setQuickDockItems(res.data.data);
      }
    },
    [wallpaperId, fetchDockReorder],
  );

  // info 便捷属性
  const iconSize = useMemo(
    () => (settings?.iconSize || 'medium') as IconSize,
    [settings?.iconSize],
  );
  const showDesktopIcons = useMemo(
    () => !!settings?.showDesktopIcons,
    [settings?.showDesktopIcons],
  );
  const performanceMonitorEnabled = useMemo(
    () => !!settings?.performanceMonitorEnabled,
    [settings?.performanceMonitorEnabled],
  );
  const theme = useMemo(() => settings?.theme || 'light', [settings?.theme]);
  const brightness = useMemo(
    () => settings?.brightness ?? 100,
    [settings?.brightness],
  );
  const pureWallpaperMode = useMemo(
    () => !!settings?.pureWallpaperMode,
    [settings?.pureWallpaperMode],
  );
  const audioVisualizationEnabled = useMemo(
    () => !!settings?.audioVisualizationEnabled,
    [settings?.audioVisualizationEnabled],
  );
  // info 仅接受当前可选变体，旧版本已移除的变体回退到环绕柱状图
  const audioVisualizationVariant = useMemo(() => {
    const raw = settings?.audioVisualizationVariant;
    const validValues = Object.values(AudioVisualizationVariantKeys) as string[];
    if (raw && validValues.includes(raw)) return raw;
    return AudioVisualizationVariantKeys.D2_2;
  }, [settings?.audioVisualizationVariant]);
  const audioVisualizationAudioSource = useMemo(
    () =>
      (settings?.audioVisualizationAudioSource ||
        AudioFrequencySourceKeys.SystemAudioAndMicrophone) as AudioFrequencySource,
    [settings?.audioVisualizationAudioSource],
  );
  const kkOrbEnabled = useMemo(
    () => !!settings?.kkOrbEnabled,
    [settings?.kkOrbEnabled],
  );
  const kkOrbFixedPositionEnabled = useMemo(
    () => !!settings?.kkOrbFixedPositionEnabled,
    [settings?.kkOrbFixedPositionEnabled],
  );
  const kkOrbPosition = useMemo(
    () => ({
      x: settings?.kkOrbPositionX ?? 200,
      y: settings?.kkOrbPositionY ?? 500,
    }),
    [settings?.kkOrbPositionX, settings?.kkOrbPositionY],
  );
  const kkOrbVoiceEnabled = useMemo(
    () => !!settings?.kkOrbVoiceEnabled,
    [settings?.kkOrbVoiceEnabled],
  );
  const kkOrbVoiceEngine = useMemo(
    () => settings?.kkOrbVoiceEngine || 'edge',
    [settings?.kkOrbVoiceEngine],
  );
  const quickDockSyncEnabled = useMemo(
    () => !!settings?.quickDockSyncEnabled,
    [settings?.quickDockSyncEnabled],
  );

  // info Dock停靠位置
  const dockPosition = useMemo(() => {
    const position = settings?.dockPosition as DockPosition | undefined;

    if (position && Object.values(DockPosition).includes(position)) {
      return position;
    }

    return DockPosition.Bottom;
  }, [settings?.dockPosition]);

  // info 菜单栏位置
  const menuBarPosition = useMemo(() => {
    const position = settings?.menuBarPosition as MenuBarPosition | undefined;

    if (position && MenuBarPositionValues.includes(position)) {
      return position;
    }

    return MenuBarPosition.Top;
  }, [settings?.menuBarPosition]);

  // info 快捷方式转换为App格式（区分系统应用和桌面应用）
  const quickDockApps = useMemo(() => {
    const systemAppIds = new Set<string>(Object.values(DockInitMenuNames));
    return quickDockItems.map((item) => ({
      id: item.lnkPath,
      name: item.name,
      icon: item.iconPath,
      isRunning: false,
      isMinimized: false,
      type: systemAppIds.has(item.lnkPath)
        ? SystemDockType.System
        : SystemDockType.CustomApp,
    }));
  }, [quickDockItems]);

  const value = useMemo(
    () => ({
      loading,
      settings,
      quickDockItems,
      updateSettings,
      resetSettings,
      toggleSyncMode,
      addQuickDock,
      removeQuickDock,
      reorderQuickDock,
      iconSize,
      showDesktopIcons,
      performanceMonitorEnabled,
      theme,
      brightness,
      pureWallpaperMode,
      audioVisualizationEnabled,
      audioVisualizationVariant,
      audioVisualizationAudioSource,
      kkOrbEnabled,
      kkOrbFixedPositionEnabled,
      kkOrbPosition,
      kkOrbVoiceEnabled,
      kkOrbVoiceEngine,
      quickDockSyncEnabled,
      dockPosition,
      menuBarPosition,
      quickDockApps,
    }),
    [
      loading,
      settings,
      quickDockItems,
      updateSettings,
      resetSettings,
      toggleSyncMode,
      addQuickDock,
      removeQuickDock,
      reorderQuickDock,
      iconSize,
      showDesktopIcons,
      performanceMonitorEnabled,
      theme,
      brightness,
      pureWallpaperMode,
      audioVisualizationEnabled,
      audioVisualizationVariant,
      audioVisualizationAudioSource,
      kkOrbEnabled,
      kkOrbFixedPositionEnabled,
      kkOrbPosition,
      kkOrbVoiceEnabled,
      kkOrbVoiceEngine,
      quickDockSyncEnabled,
      dockPosition,
      menuBarPosition,
      quickDockApps,
    ],
  );

  return (
    <MacOSSettingsContext.Provider value={value}>
      {children}
    </MacOSSettingsContext.Provider>
  );
};

// info 获取macOS壁纸设置Context
export const useMacOSSettings = (): MacOSSettingsState => {
  const context = useContext(MacOSSettingsContext);
  if (context === undefined) {
    throw new Error(
      'useMacOSSettings must be used within a MacOSSettingsProvider',
    );
  }
  return context;
};
