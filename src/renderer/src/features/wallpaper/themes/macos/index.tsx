import React, { Suspense, lazy, useCallback, useMemo } from 'react';
import { XProvider } from '@ant-design/x';
import { ConfigProvider, theme } from 'antd';
import './index.css';
import {
  DesktopProvider,
  ThemeProvider,
  useDesktop,
  ContextMenuProvider,
  useContextMenu,
  useTheme,
  DockMetricsProvider,
  useDockMetrics,
  WindowViewModeProvider,
  TickTimerProvider,
  MacOSOpenClawStatusProvider,
} from './providers';
import {
  MacOSSettingsProvider,
  useMacOSSettings,
} from './hooks/useMacOSSettings';
import { WallpaperMedia } from '../../components/WallpaperMedia';
import { AnimatePresence, motion } from 'framer-motion';
import { EnhancedWindow } from './components/EnhancedWindow';
import { MacContextMenu } from './components/MacContextMenu';
import {
  MacContextMenuData,
  MacContextMenuKeys,
  MacContextMenuConfigs,
} from './consts/contextMenu';
import { MacContextActionKeys } from './consts/contextMenu/contextMenuKeys';
import { InternalAppWindow } from './components/InternalAppWindow';
import { useRouteData } from '../../../../hooks/useRouteData';
import { useGetCodeCliConfigsLite } from '../../../../apis/aiRuntime/codeCli';
import { useProjectList } from '../../../../features/project/apis/project';
import type { MacMenuItem } from './providers';
import {
  buildCodeCliMenuItems,
  hasCodeCliMenuItem,
  resolveCodeCliMenuChildren,
  withCodeCliMenuChildren,
} from './utils/codeCliMenu';

function AppWindows() {
  const { apps } = useDesktop();
  const runningApps = apps.filter((app) => app.isRunning && !app.isMinimized);

  return (
    <>
      {runningApps.map((app) => (
        <EnhancedWindow key={app.id} appId={app.id} />
      ))}
    </>
  );
}

type MacOSThemeProps = {
  bottom: number;
};

const MACOS_DESKTOP_SHELL_DELAY_MS = 600;
const MACOS_DESKTOP_DOCK_DELAY_MS = 1200;
const MACOS_DESKTOP_VISUAL_DELAY_MS = 1800;

const MenuBar = lazy(() =>
  import('./components/MenuBar').then((mod) => ({ default: mod.MenuBar })),
);

const FileDropCard = lazy(() =>
  import('./components/FileDropCard').then((mod) => ({
    default: mod.FileDropCard,
  })),
);

const EnhancedDock = lazy(() =>
  import('./components/EnhancedDock').then((mod) => ({
    default: mod.EnhancedDock,
  })),
);

const AudioVisualization = lazy(() =>
  import('../../components/AudioVisualization').then((mod) => ({
    default: mod.AudioVisualization,
  })),
);

const MacOSComp = ({ bottom }: MacOSThemeProps) => {
  const [desktopShellReady, setDesktopShellReady] = React.useState(false);
  const [dockReady, setDockReady] = React.useState(false);
  const [visualReady, setVisualReady] = React.useState(false);
  const {
    showAt,
    setItems,
    items: currentMenuItems,
    showDesktopIcons,
    iconSize,
    macOSPerformanceMonitorEnabled,
    macOSAudioVisualizationEnabled,
    macOSAudioVisualizationVariant,
    macOSAudioVisualizationAudioSource,
    macOSKKOrbFixedPositionEnabled,
  } = useContextMenu();
  const [, fetchCodeCliConfigsLite] = useGetCodeCliConfigsLite();
  const [codeCliList, fetchProjectList] = useProjectList(500);
  // info null 表示编码 CLI 数据尚未就绪，空数组表示已加载但没有已安装工具
  const [installedCodeCliItems, setInstalledCodeCliItems] =
    React.useState<MacMenuItem[] | null>(null);
  // info 编码 CLI 请求序号：只接受最后一次请求结果，避免慢请求覆盖新数据
  const codeCliFetchSeqRef = React.useRef(0);
  // info 当前菜单项镜像：异步刷新完成后判断是否仍需同步编码 CLI 子菜单
  const currentMenuItemsRef = React.useRef(currentMenuItems);
  currentMenuItemsRef.current = currentMenuItems;
  // info 同步当前菜单的编码 CLI 子菜单：数据刷新后避免停留在占位内容
  const syncOpenCodeCliMenu = useCallback(
    (children: MacMenuItem[]) => {
      const menuItems = currentMenuItemsRef.current;
      if (!hasCodeCliMenuItem(menuItems)) return;
      setItems(withCodeCliMenuChildren(menuItems, children));
    },
    [setItems],
  );
  const { isPureWallpaperMode } = useDesktop();
  const { brightness } = useTheme();
  const { setDockVisible, setDockMetrics } = useDockMetrics();
  const {
    dockPosition,
    menuBarPosition,
    loading: settingsLoading,
  } = useMacOSSettings();

  React.useEffect(() => {
    // info 壁纸挂载时预加载编码 CLI，项目列表就绪后再次补全三级项目菜单
    const seq = ++codeCliFetchSeqRef.current;
    void fetchCodeCliConfigsLite()
      .then((res) => {
        if (seq !== codeCliFetchSeqRef.current) return;
        const configs = res.data?.data;
        if (!configs) return;

        const next = buildCodeCliMenuItems(
          configs,
          codeCliList.data?.list ?? [],
        );
        setInstalledCodeCliItems(next);
        syncOpenCodeCliMenu(next);
      })
      .catch(() => {
        // info 预加载失败保留已有缓存，下次右键刷新继续重试
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchCodeCliConfigsLite, codeCliList.data]);

  React.useEffect(() => {
    setDockVisible(
      desktopShellReady && !isPureWallpaperMode && showDesktopIcons,
    );
    setDockMetrics({
      dockPosition,
      bottom,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    desktopShellReady,
    isPureWallpaperMode,
    showDesktopIcons,
    dockPosition,
    bottom,
    setDockMetrics,
    setDockVisible,
  ]);

  /* info 设置重新加载时重置桌面元素状态，避免残留旧状态 */
  React.useEffect(() => {
    if (settingsLoading) {
      setDesktopShellReady(false);
      setDockReady(false);
      setVisualReady(false);
    }
  }, [settingsLoading]);

  /* info 延迟加载动画：等待设置接口返回后才启动，避免默认配置闪烁 */
  React.useEffect(() => {
    if (settingsLoading) return;

    const shellTimer = window.setTimeout(() => {
      setDesktopShellReady(true);
    }, MACOS_DESKTOP_SHELL_DELAY_MS);
    const dockTimer = window.setTimeout(() => {
      setDockReady(true);
    }, MACOS_DESKTOP_DOCK_DELAY_MS);
    const visualTimer = window.setTimeout(() => {
      setVisualReady(true);
    }, MACOS_DESKTOP_VISUAL_DELAY_MS);

    return () => {
      window.clearTimeout(shellTimer);
      window.clearTimeout(dockTimer);
      window.clearTimeout(visualTimer);
    };
  }, [settingsLoading]);

  const topFade = React.useMemo(
    () => ({
      initial: { opacity: 0, y: -6 },
      animate: { opacity: 1, y: 0 },
      exit: { opacity: 0, y: -6 },
      transition: { type: 'spring' as const, stiffness: 260, damping: 22 },
    }),
    [],
  );

  const winFade = React.useMemo(
    () => ({
      initial: { opacity: 0, scale: 0.98 },
      animate: { opacity: 1, scale: 1 },
      exit: { opacity: 0, scale: 0.98 },
      transition: { type: 'spring' as const, stiffness: 240, damping: 24 },
    }),
    [],
  );

  const dockFade = React.useMemo(
    () => ({
      initial: { opacity: 0, y: 6 },
      animate: { opacity: 1, y: 0 },
      exit: { opacity: 0, y: 6 },
      transition: { type: 'spring' as const, stiffness: 260, damping: 22 },
    }),
    [],
  );

  const onContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      const target = e.target as HTMLElement;
      const menuTarget = target.closest('[data-menu]') as HTMLElement;

      if (!menuTarget) return;

      const menuKey = menuTarget.dataset.menu as MacContextMenuKeys;
      if (!menuKey || !MacContextMenuData[menuKey]) return;

      const dataset = menuTarget.dataset
        ? (Object.assign({}, menuTarget.dataset) as Record<string, string>)
        : undefined;

      const rawItems = MacContextMenuData[menuKey];
      // info 桌面右键时注入编码 CLI 子菜单：缓存优先，未就绪时给加载占位
      const srcItems =
        menuKey === MacContextMenuKeys.Desktop
          ? withCodeCliMenuChildren(
              rawItems,
              resolveCodeCliMenuChildren(installedCodeCliItems),
            )
          : rawItems;
      const processItems = (data: typeof srcItems): typeof srcItems => {
        const mapItems = (list: typeof srcItems): typeof srcItems =>
          list.map((it) => {
            const children = it.children ? mapItems(it.children) : undefined;
            let checked = it.checked;
            const dot = it.dot;

            if (it.action === MacContextActionKeys.ControlOpen)
              checked = isPureWallpaperMode;
            else if (it.action === MacContextActionKeys.ControlHidden)
              checked = !isPureWallpaperMode;
            else if (it.action === MacContextActionKeys.DeskToggleIcons)
              checked = showDesktopIcons;
            else if (
              it.action === MacContextActionKeys.WindowSystemPerformanceOpen
            )
              checked = macOSPerformanceMonitorEnabled;
            else if (
              it.action === MacContextActionKeys.WindowSystemPerformanceClose
            )
              checked = !macOSPerformanceMonitorEnabled;
            else if (it.action === MacContextActionKeys.AudioVisualizationOpen)
              checked = macOSAudioVisualizationEnabled;
            else if (it.action === MacContextActionKeys.AudioVisualizationClose)
              checked = !macOSAudioVisualizationEnabled;

            if (it.action === MacContextActionKeys.ChangeIconSize) {
              checked = it.payload === iconSize;
            }
            if (
              it.action === MacContextActionKeys.AudioVisualizationVariantChange
            ) {
              checked = it.payload === macOSAudioVisualizationVariant;
            }
            if (
              it.action ===
              MacContextActionKeys.AudioVisualizationAudioSourceChange
            ) {
              checked = it.payload === macOSAudioVisualizationAudioSource;
            }
            if (it.action === MacContextActionKeys.KKOrbFixedPositionChange) {
              checked =
                String(it.payload) === String(macOSKKOrbFixedPositionEnabled);
            }
            if (it.action === MacContextActionKeys.DockPositionChange) {
              checked = it.payload === dockPosition;
            }
            if (it.action === MacContextActionKeys.MenuBarPositionChange) {
              checked = it.payload === menuBarPosition;
            }

            let params = it.params;
            if (dataset) {
              const { ...rest } = dataset;
              params = {
                ...params,
                ...rest,
              };
            }

            return { ...it, checked, dot, children, params };
          });
        return mapItems(data);
      };
      const menuItems = processItems(srcItems);
      showAt(
        { x: e.clientX, y: e.clientY, button: 'right', dataset },
        menuItems,
        MacContextMenuConfigs[menuKey],
      );

      // info 后台刷新编码 CLI 与项目列表：先更新缓存，只在同一菜单仍打开时同步当前菜单
      const refreshSeq = ++codeCliFetchSeqRef.current;
      void Promise.all([fetchCodeCliConfigsLite(), fetchProjectList()])
        .then(([cliRes, projRes]) => {
          if (refreshSeq !== codeCliFetchSeqRef.current) return;
          const configs = cliRes.data?.data;
          const list = projRes.data?.list;
          if (!configs || !Array.isArray(list)) return;

          const next = buildCodeCliMenuItems(configs, list);
          setInstalledCodeCliItems(next);
          syncOpenCodeCliMenu(next);
        })
        .catch(() => undefined);
    },
    [
      showAt,
      syncOpenCodeCliMenu,
      installedCodeCliItems,
      fetchCodeCliConfigsLite,
      fetchProjectList,
      isPureWallpaperMode,
      showDesktopIcons,
      iconSize,
      macOSPerformanceMonitorEnabled,
      macOSAudioVisualizationEnabled,
      macOSAudioVisualizationVariant,
      macOSAudioVisualizationAudioSource,
      macOSKKOrbFixedPositionEnabled,
      dockPosition,
      menuBarPosition,
    ],
  );

  return (
    <div
      style={{
        minHeight: '100%',
        height: '100%',
        position: 'relative',
        filter: settingsLoading ? undefined : `brightness(${brightness}%)`,
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: bottom,
          zIndex: -5,
          pointerEvents: 'none',
        }}
      >
        {visualReady && macOSAudioVisualizationEnabled && (
          <Suspense fallback={null}>
            <AudioVisualization
              variant={macOSAudioVisualizationVariant}
              audioSource={macOSAudioVisualizationAudioSource}
            />
          </Suspense>
        )}
      </div>
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: bottom,
          zIndex: -10,
          pointerEvents: 'none',
        }}
      >
        <WallpaperMedia />
      </div>
      {desktopShellReady && (
        <>
          <AnimatePresence>
            {!isPureWallpaperMode && (
              <motion.div
                key="menubar"
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 60,
                  pointerEvents: 'none',
                }}
                initial={topFade.initial}
                animate={topFade.animate}
                exit={topFade.exit}
                transition={topFade.transition}
              >
                <Suspense fallback={null}>
                  <MenuBar />
                </Suspense>
              </motion.div>
            )}
          </AnimatePresence>
          <div
            className="min-h-screen overflow-hidden relative"
            onContextMenu={onContextMenu}
            data-menu={MacContextMenuKeys.Desktop}
          >
            {!isPureWallpaperMode && (
              <Suspense fallback={null}>
                <FileDropCard bottom={bottom + 100} />
              </Suspense>
            )}

            <AnimatePresence>
              {!isPureWallpaperMode && (
                <motion.div
                  key="windows"
                  initial={winFade.initial}
                  animate={winFade.animate}
                  exit={winFade.exit}
                  transition={winFade.transition}
                >
                  <AppWindows />
                </motion.div>
              )}
            </AnimatePresence>
            <AnimatePresence>
              {dockReady && !isPureWallpaperMode && showDesktopIcons && (
                <motion.div
                  key="dock"
                  initial={dockFade.initial}
                  animate={dockFade.animate}
                  exit={dockFade.exit}
                  transition={dockFade.transition}
                >
                  <Suspense fallback={null}>
                    <EnhancedDock bottom={bottom} />
                  </Suspense>
                </motion.div>
              )}
            </AnimatePresence>

            {!isPureWallpaperMode && <InternalAppWindow />}
            <MacContextMenu />
          </div>
        </>
      )}
    </div>
  );
};

/* 主题桥接组件，在 ThemeProvider 内部获取主题状态并传递给 XProvider */
const MacOSThemeWrapper = ({ bottom }: MacOSThemeProps) => {
  const { theme: currentTheme } = useTheme();

  /* 根据主题选择 antd 算法 */
  const algorithm = useMemo(() => {
    const isDark = currentTheme === 'dark';
    return isDark ? theme.darkAlgorithm : theme.defaultAlgorithm;
  }, [currentTheme]);

  return (
    <ConfigProvider theme={{ algorithm }}>
      <XProvider theme={{ algorithm }}>
        <DesktopProvider>
          <ContextMenuProvider>
            <WindowViewModeProvider>
              <DockMetricsProvider>
                <TickTimerProvider>
                  <MacOSOpenClawStatusProvider>
                    <MacOSComp bottom={bottom} />
                  </MacOSOpenClawStatusProvider>
                </TickTimerProvider>
              </DockMetricsProvider>
            </WindowViewModeProvider>
          </ContextMenuProvider>
        </DesktopProvider>
      </XProvider>
    </ConfigProvider>
  );
};

export const MacOSTheme = ({ bottom }: MacOSThemeProps) => {
  const [, { getRouteData }] = useRouteData();
  const wallpaperId = getRouteData('wallpaperId') as string;

  return (
    <MacOSSettingsProvider wallpaperId={wallpaperId}>
      <ThemeProvider>
        <MacOSThemeWrapper bottom={bottom} />
      </ThemeProvider>
    </MacOSSettingsProvider>
  );
};
