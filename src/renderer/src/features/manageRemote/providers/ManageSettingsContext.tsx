import {
  useCallback,
  useEffect,
  useState,
  useMemo,
  useRef,
  createContext,
  useContext,
  type ReactNode,
} from 'react';
import {
  type MacOSQuickDockModel,
  type MacOSWallpaperSettingsModel,
} from '../apis/settings';
import {
  DockPosition,
  IconSize,
  type App,
  SystemDockType,
  DockInitMenuNames,
} from '../consts/dock';
import { MenuBarPosition, MenuBarPositionValues } from '../consts/menuBar';
import {
  AudioFrequencySource,
  AudioFrequencySourceKeys,
  AudioVisualizationVariantKeys,
} from '../consts/audioConsts';
import {
  useMacOSSettingsQuery,
  useMacOSSettingsUpdate,
  useMacOSSettingsReset,
  useMacOSSettingsSyncToggle,
  useMacOSQuickDockQuery,
  useMacOSQuickDockAdd,
  useMacOSQuickDockRemove,
  useMacOSQuickDockReorder,
} from '../apis/settings';

// info 综合管理设置数据类型
type ManageSettingsState = {
  // info 加载状态
  loading: boolean;
  // info 原始设置数据
  settings: MacOSWallpaperSettingsModel | null;
  // info 快捷方式列表
  quickDockItems: MacOSQuickDockModel[];
  // info 更新设置
  updateSettings: (
    data: Partial<
      Omit<
        MacOSWallpaperSettingsModel,
        'id' | 'wallpaperId' | 'createTime' | 'updateTime'
      >
    >,
  ) => Promise<void>;
  // info 重置设置
  resetSettings: () => Promise<void>;
  // info 切换同步模式
  toggleSyncMode: (syncEnabled: boolean) => Promise<void>;
  // info 添加快捷方式
  addQuickDock: (app: App) => Promise<void>;
  // info 移除快捷方式
  removeQuickDock: (lnkPath: string) => Promise<void>;
  // info 排序快捷方式
  reorderQuickDock: (
    items: Array<{ lnkPath: string; sortOrder: number }>,
  ) => Promise<void>;
  // info 图标大小
  iconSize: IconSize;
  // info 显示桌面图标
  showDesktopIcons: boolean;
  // info 性能监控开关
  performanceMonitorEnabled: boolean;
  // info 主题
  theme: string;
  // info 亮度
  brightness: number;
  // info 壁纸纯享模式
  pureWallpaperMode: boolean;
  // info 音频可视化开关
  audioVisualizationEnabled: boolean;
  // info 音频可视化样式
  audioVisualizationVariant: string;
  // info 音频来源
  audioVisualizationAudioSource: AudioFrequencySource;
  // info 精灵球开关
  kkOrbEnabled: boolean;
  // info 精灵球固定位置开关
  kkOrbFixedPositionEnabled: boolean;
  // info 精灵球位置
  kkOrbPosition: { x: number; y: number };
  // info 精灵球语音开关
  kkOrbVoiceEnabled: boolean;
  // info 精灵球语音引擎
  kkOrbVoiceEngine: string;
  // info 快捷应用同步开关
  quickDockSyncEnabled: boolean;
  // info Dock停靠位置
  dockPosition: DockPosition;
  // info 菜单栏位置
  menuBarPosition: MenuBarPosition;
  // info 快捷方式转换为App格式
  quickDockApps: App[];
};

// info 综合管理设置Context
const ManageSettingsContext = createContext<
  ManageSettingsState | undefined
>(undefined);

// info 综合管理设置Provider属性
interface ManageSettingsProviderProps {
  children: ReactNode;
  // info 壁纸标识
  wallpaperId: string;
}

// info 综合管理设置Provider
export const ManageSettingsProvider = ({
  children,
  wallpaperId,
}: ManageSettingsProviderProps) => {
  // info 设置数据状态
  const [settings, setSettings] = useState<MacOSWallpaperSettingsModel | null>(
    null,
  );
  // info 快捷方式列表状态
  const [quickDockItems, setQuickDockItems] = useState<MacOSQuickDockModel[]>(
    [],
  );
  // info 加载状态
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
  // info 使用ref存储最新settings，避免回调中依赖settings状态
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // info 加载设置数据（使用ref存储最新函数引用，避免useEffect死循环）
  const loadSettingsRef = useRef<() => Promise<void>>(async () => {});
  loadSettingsRef.current = useCallback(async () => {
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

  // info 初始加载（仅依赖wallpaperId，避免fetch函数引用变化导致死循环）
  useEffect(() => {
    if (wallpaperId) {
      loadSettingsRef.current();
    }
  }, [wallpaperId]);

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

  // info 图标大小
  const iconSize = useMemo(
    () => (settings?.iconSize || 'medium') as IconSize,
    [settings?.iconSize],
  );
  // info 显示桌面图标
  const showDesktopIcons = useMemo(
    () => !!settings?.showDesktopIcons,
    [settings?.showDesktopIcons],
  );
  // info 性能监控开关
  const performanceMonitorEnabled = useMemo(
    () => !!settings?.performanceMonitorEnabled,
    [settings?.performanceMonitorEnabled],
  );
  // info 主题
  const theme = useMemo(() => settings?.theme || 'light', [settings?.theme]);
  // info 亮度
  const brightness = useMemo(
    () => settings?.brightness ?? 100,
    [settings?.brightness],
  );
  // info 壁纸纯享模式
  const pureWallpaperMode = useMemo(
    () => !!settings?.pureWallpaperMode,
    [settings?.pureWallpaperMode],
  );
  // info 音频可视化开关
  const audioVisualizationEnabled = useMemo(
    () => !!settings?.audioVisualizationEnabled,
    [settings?.audioVisualizationEnabled],
  );
  // info 音频可视化样式
  const audioVisualizationVariant = useMemo(
    () => settings?.audioVisualizationVariant || AudioVisualizationVariantKeys.D2_2,
    [settings?.audioVisualizationVariant],
  );
  // info 音频来源
  const audioVisualizationAudioSource = useMemo(
    () =>
      (settings?.audioVisualizationAudioSource ||
        AudioFrequencySourceKeys.SystemAudioAndMicrophone) as AudioFrequencySource,
    [settings?.audioVisualizationAudioSource],
  );
  // info 精灵球开关
  const kkOrbEnabled = useMemo(
    () => !!settings?.kkOrbEnabled,
    [settings?.kkOrbEnabled],
  );
  // info 精灵球固定位置开关
  const kkOrbFixedPositionEnabled = useMemo(
    () => !!settings?.kkOrbFixedPositionEnabled,
    [settings?.kkOrbFixedPositionEnabled],
  );
  // info 精灵球位置
  const kkOrbPosition = useMemo(
    () => ({
      x: settings?.kkOrbPositionX ?? 200,
      y: settings?.kkOrbPositionY ?? 500,
    }),
    [settings?.kkOrbPositionX, settings?.kkOrbPositionY],
  );
  // info 精灵球语音开关
  const kkOrbVoiceEnabled = useMemo(
    () => !!settings?.kkOrbVoiceEnabled,
    [settings?.kkOrbVoiceEnabled],
  );
  // info 精灵球语音引擎
  const kkOrbVoiceEngine = useMemo(
    () => settings?.kkOrbVoiceEngine || 'edge',
    [settings?.kkOrbVoiceEngine],
  );
  // info 快捷应用同步开关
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

  // info 上下文值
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
    <ManageSettingsContext.Provider value={value}>
      {children}
    </ManageSettingsContext.Provider>
  );
};

// info 获取综合管理设置Context
export const useManageSettings = (): ManageSettingsState => {
  const context = useContext(ManageSettingsContext);
  if (context === undefined) {
    throw new Error(
      'useManageSettings must be used within a ManageSettingsProvider',
    );
  }
  return context;
};

