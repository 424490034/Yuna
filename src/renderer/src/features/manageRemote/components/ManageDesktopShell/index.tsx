import React, { Suspense, lazy, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  useDesktop,
  useContextMenu,
  useTheme,
  useDockMetrics,
  useManageSettings,
} from '../../providers';
import { ManageWallpaperMedia } from '../ManageWallpaperMedia';
import { ManageContextMenu } from '../ManageContextMenu';
import { ManageInternalAppWindow } from '../ManageInternalAppWindow';
import { MacContextMenuKeys } from '../../consts';
import { useManageContextMenu } from './hooks/useManageContextMenu';
import { useDesktopAnimations } from './utils/desktopAnimation';
import { useAudioDegradationNotice } from './hooks/useAudioDegradationNotice';
import { AppWindows } from './AppWindows';
import { useDeviceDetect } from '../../hooks/useDeviceDetect';
import { useLongPress } from '../../hooks/useLongPress';

// info 任务栏高度常量（浏览器无任务栏，dock距底部总间距=此值+12=20px）
const MANAGE_DESKTOP_BOTTOM = 8;

// info 三阶段延迟加载时间常量（毫秒）
const MANAGE_DESKTOP_SHELL_DELAY_MS = 600;
const MANAGE_DESKTOP_DOCK_DELAY_MS = 1200;
const MANAGE_DESKTOP_VISUAL_DELAY_MS = 1800;

// info 懒加载菜单栏组件（裁剪版，减少初始 bundle 体积）
const ManageMenuBar = lazy(() =>
  import('../ManageMenuBar').then((mod) => ({ default: mod.ManageMenuBar })),
);

// info 懒加载 Dock 栏组件（已过滤仅展示乐享壁纸）
const ManageDock = lazy(() =>
  import('../ManageDock').then((mod) => ({ default: mod.ManageDock })),
);

// info 懒加载音频可视化组件
const ManageAudioVisualization = lazy(() =>
  import('../ManageAudioVisualization').then((mod) => ({
    default: mod.ManageAudioVisualization,
  })),
);

/**
 * 综合管理页面桌面外壳组件
 * 独立实现，不复用 wallpaper 主题代码，适配浏览器环境
 */
export const ManageDesktopShell = () => {
  // info 桌面外壳就绪状态
  const [desktopShellReady, setDesktopShellReady] = React.useState(false);
  // info Dock 就绪状态
  const [dockReady, setDockReady] = React.useState(false);
  // info 可视化元素就绪状态
  const [visualReady, setVisualReady] = React.useState(false);

  // info 右键菜单上下文：桌面图标显隐与音频可视化配置
  const {
    showDesktopIcons,
    macOSAudioVisualizationEnabled,
    macOSAudioVisualizationVariant,
    macOSAudioVisualizationAudioSource,
  } = useContextMenu();

  // info 音频可视化系统音频降级提示（浏览器环境下系统音频不可用）
  useAudioDegradationNotice(
    macOSAudioVisualizationAudioSource,
    macOSAudioVisualizationEnabled,
  );

  // info 桌面上下文：壁纸纯享模式
  const { isPureWallpaperMode } = useDesktop();

  // info 主题上下文：亮度
  const { brightness } = useTheme();

  // info Dock 度量上下文：Dock 显隐与位置度量
  const { setDockVisible, setDockMetrics } = useDockMetrics();

  // info 设置上下文：Dock 位置与加载状态
  const { dockPosition, loading: settingsLoading } = useManageSettings();

  // info 桌面动画配置
  const { topFade, winFade, dockFade } = useDesktopAnimations();

  // info 右键菜单事件处理
  const { onContextMenu, triggerMenuAtPoint } = useManageContextMenu();

  // info 设备检测：移动端使用长按触发右键菜单
  const { isMobile } = useDeviceDetect();

  // info 移动端长按触发右键菜单
  const longPressHandlers = useLongPress(triggerMenuAtPoint);

  // info 同步 Dock 显隐与度量信息
  useEffect(() => {
    setDockVisible(
      desktopShellReady && !isPureWallpaperMode && showDesktopIcons,
    );
    setDockMetrics({
      dockPosition,
      bottom: MANAGE_DESKTOP_BOTTOM,
    });
  }, [
    desktopShellReady,
    isPureWallpaperMode,
    showDesktopIcons,
    dockPosition,
    setDockMetrics,
    setDockVisible,
  ]);

  // info 设置重新加载时重置桌面元素状态，避免残留旧状态
  useEffect(() => {
    if (settingsLoading) {
      setDesktopShellReady(false);
      setDockReady(false);
      setVisualReady(false);
    }
  }, [settingsLoading]);

  // info 延迟加载动画：等待设置接口返回后才启动，避免默认配置闪烁
  useEffect(() => {
    if (settingsLoading) return;

    const shellTimer = window.setTimeout(() => {
      setDesktopShellReady(true);
    }, MANAGE_DESKTOP_SHELL_DELAY_MS);
    const dockTimer = window.setTimeout(() => {
      setDockReady(true);
    }, MANAGE_DESKTOP_DOCK_DELAY_MS);
    const visualTimer = window.setTimeout(() => {
      setVisualReady(true);
    }, MANAGE_DESKTOP_VISUAL_DELAY_MS);

    return () => {
      window.clearTimeout(shellTimer);
      window.clearTimeout(dockTimer);
      window.clearTimeout(visualTimer);
    };
  }, [settingsLoading]);

  return (
    <div
      style={{
        minHeight: '100%',
        height: '100%',
        position: 'relative',
        filter: settingsLoading ? undefined : `brightness(${brightness}%)`,
      }}
    >
      {/* 音频可视化层 */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: -5,
          pointerEvents: 'none',
        }}
      >
        {visualReady && macOSAudioVisualizationEnabled && (
          <Suspense fallback={null}>
            <ManageAudioVisualization
              variant={macOSAudioVisualizationVariant}
              audioSource={macOSAudioVisualizationAudioSource}
            />
          </Suspense>
        )}
      </div>

      {/* 壁纸媒体层 */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: -10,
          pointerEvents: 'none',
        }}
      >
        <ManageWallpaperMedia />
      </div>

      {/* 桌面外壳就绪后渲染交互层 */}
      {desktopShellReady && (
        <>
          {/* 菜单栏 */}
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
                  <ManageMenuBar />
                </Suspense>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 桌面交互容器 */}
          <div
            className="min-h-screen overflow-hidden relative"
            onContextMenu={onContextMenu}
            onTouchStart={isMobile ? longPressHandlers.onTouchStart : undefined}
            onTouchMove={isMobile ? longPressHandlers.onTouchMove : undefined}
            onTouchEnd={isMobile ? longPressHandlers.onTouchEnd : undefined}
            style={
              isMobile
                ? {
                    WebkitUserSelect: 'none',
                    WebkitTouchCallout: 'none',
                    userSelect: 'none',
                  }
                : undefined
            }
            data-menu={MacContextMenuKeys.Desktop}
          >
            {/* 运行中的应用窗口 */}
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

            {/* Dock 栏 */}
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
                    <ManageDock bottom={MANAGE_DESKTOP_BOTTOM} />
                  </Suspense>
                </motion.div>
              )}
            </AnimatePresence>

            {/* 内置应用窗口 */}
            {!isPureWallpaperMode && <ManageInternalAppWindow />}

            {/* 右键菜单 */}
            <ManageContextMenu />
          </div>
        </>
      )}
    </div>
  );
};
