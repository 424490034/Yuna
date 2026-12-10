import React, {
  createContext,
  useContext,
  useState,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import {
  MacContextMenuConfigs,
  MacContextMenuKeys,
} from '../consts/contextMenu';
import { IconSize } from '../consts/dock';
import {
  AudioVisualizationVariant,
} from '../../../components/AudioVisualization/consts/types';
import {
  AudioFrequencySource,
} from '../../../components/AudioVisualization/hooks/useAudioFrequencyLoop';
import { useMacOSSettings } from '../hooks/useMacOSSettings';

type PointerButton = 'left' | 'middle' | 'right';

export type ContextClickPayload = {
  x: number;
  y: number;
  button: PointerButton;
  dataset?: Record<string, string>;
};

export type MacMenuItem = {
  key?: string;
  label: string;
  disabled?: boolean;
  checked?: boolean;
  dot?: boolean;
  action?: string;
  payload?: string;
  children?: MacMenuItem[];
  type?: 'hr';
  params?: Record<string, string | number | boolean>;
  maxHeight?: number;
};

export type MacMenuActionHandlerResult = 'handled' | 'close' | 'ignore';

export type MacMenuActionHandler = (
  item: MacMenuItem,
) => MacMenuActionHandlerResult | Promise<MacMenuActionHandlerResult>;

interface ContextMenuContextType {
  visible: boolean;
  /** info 关闭淡出进行中（160ms 内 true） */
  closing: boolean;
  lastClick: ContextClickPayload | null;
  items: MacMenuItem[];
  config: {
    width: number;
    secwid: number;
    maxHeight?: number;
  };
  animKey: number;
  iconSize: IconSize;
  showDesktopIcons: boolean;
  showAt: (
    payload: ContextClickPayload,
    items?: MacMenuItem[],
    config?: { width: number; secwid: number; maxHeight?: number },
    actionHandler?: MacMenuActionHandler,
  ) => void;
  hide: () => void;
  setItems: (items: MacMenuItem[]) => void;
  actionHandler?: MacMenuActionHandler;
  setIconSize: (size: IconSize) => void;
  setShowDesktopIcons: (show: boolean) => void;
  macOSPerformanceMonitorEnabled: boolean;
  setMacOSPerformanceMonitorEnabled: (enabled: boolean) => void;
  macOSAudioVisualizationEnabled: boolean;
  setMacOSAudioVisualizationEnabled: (enabled: boolean) => void;
  macOSAudioVisualizationVariant: AudioVisualizationVariant;
  setMacOSAudioVisualizationVariant: (
    variant: AudioVisualizationVariant,
  ) => void;
  macOSAudioVisualizationAudioSource: AudioFrequencySource;
  setMacOSAudioVisualizationAudioSource: (source: AudioFrequencySource) => void;
  macOSKKOrbFixedPositionEnabled: boolean;
  setMacOSKKOrbFixedPositionEnabled: (enabled: boolean) => void;
  macOSKKOrbPosition: { x: number; y: number };
  setMacOSKKOrbPosition: (position: { x: number; y: number }) => void;
  macOSKKOrbVoiceEnabled: boolean;
  setMacOSKKOrbVoiceEnabled: (enabled: boolean) => void;
  macOSKKOrbVoiceEngine: string;
  setMacOSKKOrbVoiceEngine: (engine: string) => void;
}

const ContextMenuContext = createContext<ContextMenuContextType | undefined>(
  undefined,
);

interface ContextMenuProviderProps {
  children: ReactNode;
}

export const ContextMenuProvider: React.FC<ContextMenuProviderProps> = ({
  children,
}) => {
  // info 从MacOSSettingsContext获取设置数据
  const macOSSettings = useMacOSSettings();
  const [visible, setVisible] = useState<boolean>(false);
  // info WacOS 关闭淡出：hide 先置 closing 播 160ms 淡出，再真正卸载（ctxmenu.rs:156,2059-2096）
  const [closing, setClosing] = useState<boolean>(false);
  const closeTimerRef = useRef<number | null>(null);
  const [lastClick, setLastClick] = useState<ContextClickPayload | null>(null);
  const [items, setItemsState] = useState<MacMenuItem[]>([]);
  const [config, setConfig] = useState<{
    width: number;
    secwid: number;
    maxHeight?: number;
  }>(MacContextMenuConfigs[MacContextMenuKeys.Desktop]);
  const [animKey, setAnimKey] = useState<number>(0);
  const [actionHandler, setActionHandler] = useState<MacMenuActionHandler | undefined>();

  // info 图标大小
  const iconSize = macOSSettings.iconSize;
  // info 显示桌面图标
  const showDesktopIcons = macOSSettings.showDesktopIcons;
  // info 性能监控开关
  const macOSPerformanceMonitorEnabled = macOSSettings.performanceMonitorEnabled;
  // info 音频可视化开关
  const macOSAudioVisualizationEnabled = macOSSettings.audioVisualizationEnabled;
  // info 音频可视化样式
  const macOSAudioVisualizationVariant = macOSSettings.audioVisualizationVariant as AudioVisualizationVariant;
  // info 音频来源
  const macOSAudioVisualizationAudioSource = macOSSettings.audioVisualizationAudioSource;
  // info 精灵球固定位置开关
  const macOSKKOrbFixedPositionEnabled = macOSSettings.kkOrbFixedPositionEnabled;
  // info 精灵球位置
  const macOSKKOrbPosition = macOSSettings.kkOrbPosition;
  // info 精灵球语音开关
  const macOSKKOrbVoiceEnabled = macOSSettings.kkOrbVoiceEnabled;
  // info 精灵球语音引擎
  const macOSKKOrbVoiceEngine = macOSSettings.kkOrbVoiceEngine;

  // info 设置图标大小
  const setIconSize = useCallback(
    (size: IconSize) => {
      macOSSettings.updateSettings({ iconSize: size });
    },
    [macOSSettings],
  );

  // info 设置显示桌面图标
  const setShowDesktopIcons = useCallback(
    (show: boolean) => {
      macOSSettings.updateSettings({ showDesktopIcons: show ? 1 : 0 });
    },
    [macOSSettings],
  );

  // info 设置性能监控开关
  const setMacOSPerformanceMonitorEnabled = useCallback(
    (enabled: boolean) => {
      macOSSettings.updateSettings({ performanceMonitorEnabled: enabled ? 1 : 0 });
    },
    [macOSSettings],
  );

  // info 设置音频可视化开关
  const setMacOSAudioVisualizationEnabled = useCallback(
    (enabled: boolean) => {
      macOSSettings.updateSettings({ audioVisualizationEnabled: enabled ? 1 : 0 });
    },
    [macOSSettings],
  );

  // info 设置音频可视化样式
  const setMacOSAudioVisualizationVariant = useCallback(
    (variant: AudioVisualizationVariant) => {
      macOSSettings.updateSettings({ audioVisualizationVariant: variant });
    },
    [macOSSettings],
  );

  // info 设置音频来源
  const setMacOSAudioVisualizationAudioSource = useCallback(
    (source: AudioFrequencySource) => {
      macOSSettings.updateSettings({ audioVisualizationAudioSource: source });
    },
    [macOSSettings],
  );

  // info 设置精灵球固定位置开关
  const setMacOSKKOrbFixedPositionEnabled = useCallback(
    (enabled: boolean) => {
      macOSSettings.updateSettings({ kkOrbFixedPositionEnabled: enabled ? 1 : 0 });
    },
    [macOSSettings],
  );

  // info 设置精灵球位置
  const setMacOSKKOrbPosition = useCallback(
    (position: { x: number; y: number }) => {
      macOSSettings.updateSettings({ kkOrbPositionX: position.x, kkOrbPositionY: position.y });
    },
    [macOSSettings],
  );

  // info 设置精灵球语音开关
  const setMacOSKKOrbVoiceEnabled = useCallback(
    (enabled: boolean) => {
      macOSSettings.updateSettings({ kkOrbVoiceEnabled: enabled ? 1 : 0 });
    },
    [macOSSettings],
  );

  // info 设置精灵球语音引擎
  const setMacOSKKOrbVoiceEngine = useCallback(
    (engine: string) => {
      macOSSettings.updateSettings({ kkOrbVoiceEngine: engine });
    },
    [macOSSettings],
  );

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
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setClosing(false);
      setLastClick(payload);
      setActionHandler(() => nextActionHandler);
      if (nextItems) setItemsState(nextItems);
      if (nextConfig) setConfig(nextConfig);
      setVisible(true);
      setAnimKey((k) => k + 1);
    },
    [],
  );

  const hide = useCallback(() => {
    // info 已在淡出中则不重复启动
    setClosing((current) => {
      if (current) return current;
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        setVisible(false);
        setActionHandler(undefined);
        setClosing(false);
      }, 160);
      return true;
    });
  }, []);

  const setItems = useCallback((nextItems: MacMenuItem[]) => {
    setItemsState(nextItems);
  }, []);

  const value: ContextMenuContextType = useMemo(
    () => ({
      visible,
      closing,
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
      closing,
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

  const hideRef = useRef(hide);
  hideRef.current = hide;

  // info 卸载时清理淡出定时器
  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    const handleDocPointerDown = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.closest('[data-macos-context-menu]') || target.closest('.compPanel'))
      )
        return;
      hideRef.current();
    };
    const handleDocKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hideRef.current();
    };
    window.addEventListener(
      'pointerdown',
      handleDocPointerDown as EventListener,
      { capture: true },
    );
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

export const useContextMenu = (): ContextMenuContextType => {
  const context = useContext(ContextMenuContext);
  if (context === undefined) {
    throw new Error('useContextMenu must be used within a ContextMenuProvider');
  }
  return context;
};
