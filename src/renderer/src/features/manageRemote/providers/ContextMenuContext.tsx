import {
  createContext,
  useContext,
  useState,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import {
  MacContextMenuConfigs,
  MacContextMenuKeys,
  type MacMenuItem,
} from '../consts/contextMenu';
import { IconSize } from '../consts/dock';
import {
  AudioVisualizationVariantKeys,
  type AudioVisualizationVariant,
  type AudioFrequencySource,
} from '../consts/audioConsts';
import { useManageSettings } from './ManageSettingsContext';

// info 鼠标按键类型
type PointerButton = 'left' | 'middle' | 'right';

// info 右键菜单点击载荷
export type ContextClickPayload = {
  // info x坐标
  x: number;
  // info y坐标
  y: number;
  // info 鼠标按键
  button: PointerButton;
  // info 自定义数据集
  dataset?: Record<string, string>;
};

// info 右键菜单动作处理结果
export type MacMenuActionHandlerResult = 'handled' | 'close' | 'ignore';

// info 右键菜单动作处理函数
export type MacMenuActionHandler = (
  item: MacMenuItem,
) => MacMenuActionHandlerResult | Promise<MacMenuActionHandlerResult>;

// info 右键菜单上下文类型
interface ContextMenuContextType {
  // info 菜单是否可见
  visible: boolean;
  // info 最后一次点击信息
  lastClick: ContextClickPayload | null;
  // info 菜单项列表
  items: MacMenuItem[];
  // info 菜单配置
  config: {
    width: number;
    secwid: number;
    maxHeight?: number;
  };
  // info 动画键
  animKey: number;
  // info 图标大小
  iconSize: IconSize;
  // info 显示桌面图标
  showDesktopIcons: boolean;
  // info 显示菜单
  showAt: (
    payload: ContextClickPayload,
    items?: MacMenuItem[],
    config?: { width: number; secwid: number; maxHeight?: number },
    actionHandler?: MacMenuActionHandler,
  ) => void;
  // info 隐藏菜单
  hide: () => void;
  // info 设置菜单项
  setItems: (items: MacMenuItem[]) => void;
  // info 菜单动作处理函数
  actionHandler?: MacMenuActionHandler;
  // info 设置图标大小
  setIconSize: (size: IconSize) => void;
  // info 设置显示桌面图标
  setShowDesktopIcons: (show: boolean) => void;
  // info 性能监控开关
  macOSPerformanceMonitorEnabled: boolean;
  // info 设置性能监控开关
  setMacOSPerformanceMonitorEnabled: (enabled: boolean) => void;
  // info 音频可视化开关
  macOSAudioVisualizationEnabled: boolean;
  // info 设置音频可视化开关
  setMacOSAudioVisualizationEnabled: (enabled: boolean) => void;
  // info 音频可视化样式
  macOSAudioVisualizationVariant: AudioVisualizationVariant;
  // info 设置音频可视化样式
  setMacOSAudioVisualizationVariant: (
    variant: AudioVisualizationVariant,
  ) => void;
  // info 音频来源
  macOSAudioVisualizationAudioSource: AudioFrequencySource;
  // info 设置音频来源
  setMacOSAudioVisualizationAudioSource: (source: AudioFrequencySource) => void;
  // info 精灵球固定位置开关（浏览器环境始终禁用）
  macOSKKOrbFixedPositionEnabled: boolean;
  // info 设置精灵球固定位置开关
  setMacOSKKOrbFixedPositionEnabled: (enabled: boolean) => void;
  // info 精灵球位置
  macOSKKOrbPosition: { x: number; y: number };
  // info 设置精灵球位置
  setMacOSKKOrbPosition: (position: { x: number; y: number }) => void;
  // info 精灵球语音开关（浏览器环境始终禁用）
  macOSKKOrbVoiceEnabled: boolean;
  // info 设置精灵球语音开关
  setMacOSKKOrbVoiceEnabled: (enabled: boolean) => void;
  // info 精灵球语音引擎
  macOSKKOrbVoiceEngine: string;
  // info 设置精灵球语音引擎
  setMacOSKKOrbVoiceEngine: (engine: string) => void;
}

// info 右键菜单上下文
const ContextMenuContext = createContext<ContextMenuContextType | undefined>(
  undefined,
);

// info ContextMenuProvider属性
interface ContextMenuProviderProps {
  children: ReactNode;
}

// info 右键菜单Provider
export const ContextMenuProvider = ({
  children,
}: ContextMenuProviderProps) => {
  // info 从ManageSettingsContext获取设置数据
  const manageSettings = useManageSettings();
  // info 菜单可见状态
  const [visible, setVisible] = useState<boolean>(false);
  // info 最后一次点击信息
  const [lastClick, setLastClick] = useState<ContextClickPayload | null>(null);
  // info 菜单项列表
  const [items, setItemsState] = useState<MacMenuItem[]>([]);
  // info 菜单配置
  const [config, setConfig] = useState<{
    width: number;
    secwid: number;
    maxHeight?: number;
  }>(MacContextMenuConfigs[MacContextMenuKeys.Desktop]);
  // info 动画键
  const [animKey, setAnimKey] = useState<number>(0);
  // info 菜单动作处理函数
  const [actionHandler, setActionHandler] = useState<
    MacMenuActionHandler | undefined
  >();

  // info 图标大小
  const iconSize = manageSettings.iconSize;
  // info 显示桌面图标
  const showDesktopIcons = manageSettings.showDesktopIcons;
  // info 性能监控开关
  const macOSPerformanceMonitorEnabled =
    manageSettings.performanceMonitorEnabled;
  // info 音频可视化开关
  const macOSAudioVisualizationEnabled =
    manageSettings.audioVisualizationEnabled;
  // info 音频可视化样式
  // info 音频可视化样式，旧版本已移除的变体回退到环绕柱状图
  const macOSAudioVisualizationVariant = (
    Object.values(AudioVisualizationVariantKeys) as string[]
  ).includes(manageSettings.audioVisualizationVariant)
    ? (manageSettings.audioVisualizationVariant as AudioVisualizationVariant)
    : AudioVisualizationVariantKeys.D2_2;
  // info 音频来源
  const macOSAudioVisualizationAudioSource =
    manageSettings.audioVisualizationAudioSource;
  // info 精灵球固定位置开关
  const macOSKKOrbFixedPositionEnabled =
    manageSettings.kkOrbFixedPositionEnabled;
  // info 精灵球位置
  const macOSKKOrbPosition = manageSettings.kkOrbPosition;
  // info 精灵球语音开关
  const macOSKKOrbVoiceEnabled = manageSettings.kkOrbVoiceEnabled;
  // info 精灵球语音引擎
  const macOSKKOrbVoiceEngine = manageSettings.kkOrbVoiceEngine;

  // info 设置图标大小
  const setIconSize = useCallback(
    (size: IconSize) => {
      manageSettings.updateSettings({ iconSize: size });
    },
    [manageSettings],
  );

  // info 设置显示桌面图标
  const setShowDesktopIcons = useCallback(
    (show: boolean) => {
      manageSettings.updateSettings({ showDesktopIcons: show ? 1 : 0 });
    },
    [manageSettings],
  );

  // info 设置性能监控开关
  const setMacOSPerformanceMonitorEnabled = useCallback(
    (enabled: boolean) => {
      manageSettings.updateSettings({
        performanceMonitorEnabled: enabled ? 1 : 0,
      });
    },
    [manageSettings],
  );

  // info 设置音频可视化开关
  const setMacOSAudioVisualizationEnabled = useCallback(
    (enabled: boolean) => {
      manageSettings.updateSettings({
        audioVisualizationEnabled: enabled ? 1 : 0,
      });
    },
    [manageSettings],
  );

  // info 设置音频可视化样式
  const setMacOSAudioVisualizationVariant = useCallback(
    (variant: AudioVisualizationVariant) => {
      manageSettings.updateSettings({ audioVisualizationVariant: variant });
    },
    [manageSettings],
  );

  // info 设置音频来源
  const setMacOSAudioVisualizationAudioSource = useCallback(
    (source: AudioFrequencySource) => {
      manageSettings.updateSettings({ audioVisualizationAudioSource: source });
    },
    [manageSettings],
  );

  // info 设置精灵球固定位置开关
  const setMacOSKKOrbFixedPositionEnabled = useCallback(
    (enabled: boolean) => {
      manageSettings.updateSettings({
        kkOrbFixedPositionEnabled: enabled ? 1 : 0,
      });
    },
    [manageSettings],
  );

  // info 设置精灵球位置
  const setMacOSKKOrbPosition = useCallback(
    (position: { x: number; y: number }) => {
      manageSettings.updateSettings({
        kkOrbPositionX: position.x,
        kkOrbPositionY: position.y,
      });
    },
    [manageSettings],
  );

  // info 设置精灵球语音开关
  const setMacOSKKOrbVoiceEnabled = useCallback(
    (enabled: boolean) => {
      manageSettings.updateSettings({ kkOrbVoiceEnabled: enabled ? 1 : 0 });
    },
    [manageSettings],
  );

  // info 设置精灵球语音引擎
  const setMacOSKKOrbVoiceEngine = useCallback(
    (engine: string) => {
      manageSettings.updateSettings({ kkOrbVoiceEngine: engine });
    },
    [manageSettings],
  );

  // info 显示菜单
  const showAt = useCallback(
    (
      payload: ContextClickPayload,
      nextItems?: MacMenuItem[],
      nextConfig?: {
        width: number;
        secwid: number;
        maxHeight?: number;
      },
      nextActionHandler?: MacMenuActionHandler,
    ) => {
      setLastClick(payload);
      setActionHandler(() => nextActionHandler);
      if (nextItems) setItemsState(nextItems);
      if (nextConfig) setConfig(nextConfig);
      setVisible(true);
      setAnimKey((k) => k + 1);
    },
    [],
  );

  // info 隐藏菜单
  const hide = useCallback(() => {
    setVisible(false);
    setActionHandler(undefined);
  }, []);

  // info 设置菜单项
  const setItems = useCallback((nextItems: MacMenuItem[]) => {
    setItemsState(nextItems);
  }, []);

  // info 上下文值
  const value: ContextMenuContextType = useMemo(
    () => ({
      visible,
      lastClick,
      items,
      config,
      animKey,
      iconSize,
      showDesktopIcons,
      showAt,
      hide,
      setItems,
      setIconSize,
      setShowDesktopIcons,
      macOSPerformanceMonitorEnabled,
      setMacOSPerformanceMonitorEnabled,
      macOSAudioVisualizationEnabled,
      setMacOSAudioVisualizationEnabled,
      macOSAudioVisualizationVariant,
      setMacOSAudioVisualizationVariant,
      macOSAudioVisualizationAudioSource,
      setMacOSAudioVisualizationAudioSource,
      macOSKKOrbFixedPositionEnabled,
      setMacOSKKOrbFixedPositionEnabled,
      macOSKKOrbPosition,
      setMacOSKKOrbPosition,
      macOSKKOrbVoiceEnabled,
      setMacOSKKOrbVoiceEnabled,
      macOSKKOrbVoiceEngine,
      setMacOSKKOrbVoiceEngine,
      actionHandler,
    }),
    [
      visible,
      lastClick,
      items,
      config,
      animKey,
      iconSize,
      showDesktopIcons,
      showAt,
      hide,
      setItems,
      actionHandler,
      setIconSize,
      setShowDesktopIcons,
      macOSPerformanceMonitorEnabled,
      setMacOSPerformanceMonitorEnabled,
      macOSAudioVisualizationEnabled,
      setMacOSAudioVisualizationEnabled,
      macOSAudioVisualizationVariant,
      setMacOSAudioVisualizationVariant,
      macOSAudioVisualizationAudioSource,
      setMacOSAudioVisualizationAudioSource,
      macOSKKOrbFixedPositionEnabled,
      setMacOSKKOrbFixedPositionEnabled,
      macOSKKOrbPosition,
      setMacOSKKOrbPosition,
      macOSKKOrbVoiceEnabled,
      setMacOSKKOrbVoiceEnabled,
      macOSKKOrbVoiceEngine,
      setMacOSKKOrbVoiceEngine,
    ],
  );

  // info 隐藏菜单的ref，用于事件监听中获取最新函数
  const hideRef = useRef(hide);
  hideRef.current = hide;

  // info 菜单可见时注册全局点击和键盘事件
  useEffect(() => {
    if (!visible) return;
    // info 处理文档点击事件
    const handleDocPointerDown = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.closest('[data-macos-context-menu]') ||
          target.closest('.compPanel'))
      )
        return;
      hideRef.current();
    };
    // info 处理键盘事件
    const handleDocKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hideRef.current();
    };
    window.addEventListener('pointerdown', handleDocPointerDown as EventListener, {
      capture: true,
    });
    window.addEventListener('keydown', handleDocKeyDown);
    return () => {
      window.removeEventListener(
        'pointerdown',
        handleDocPointerDown as EventListener,
      );
      window.removeEventListener('keydown', handleDocKeyDown);
    };
  }, [visible]);

  return (
    <ContextMenuContext.Provider value={value}>
      {children}
    </ContextMenuContext.Provider>
  );
};

// info 获取右键菜单上下文
export const useContextMenu = (): ContextMenuContextType => {
  const context = useContext(ContextMenuContext);
  if (context === undefined) {
    throw new Error('useContextMenu must be used within a ContextMenuProvider');
  }
  return context;
};

