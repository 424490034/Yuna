import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useDesktop, useDockMetrics } from '../../providers';
import { InternalAppParams } from '../../providers/DesktopContext';
import { useMacOSSettings } from '../../hooks/useMacOSSettings';
import { MenuBarPosition } from '../../consts/menuBar';
import {
  DockPosition,
  isHorizontalDockPosition,
} from '../../consts/dock';
import { CommonFilesWindowPageProps } from '../../pages/InternalWindowPages/CommonFilesWindow/page';
import { CloseOutlined } from '@ant-design/icons';
import { InternalWindowPagesComp } from '../../pages/InternalWindowPages';
import { DockInitMenuNames } from '../../consts/dock';
import { MacContextMenuKeys } from '../../consts/contextMenu';
import styled from 'styled-components';

const ContentWrapper = styled.div`
  width: 100%;
  height: 100%;
  position: relative;

  /* Restore text selection */
  &,
  & * {
    user-select: text;
    -webkit-user-select: text;
  }

  /* Ensure selection color is visible */
  & *::selection {
    background: #007aff;
    color: white;
  }
`;

// info 桌面布局常量收口（菜单栏 30pt / 竖排 72 / Dock 边距 12）
import {
  MENU_BAR_HORIZONTAL_HEIGHT,
  MENU_BAR_VERTICAL_WIDTH,
  DOCK_EDGE_GAP,
} from '../../consts/layout';

export const InternalAppWindow = () => {
  const { openedInternalApp, closeInternalApp, isPureWallpaperMode } =
    useDesktop();

  const { menuBarPosition } = useMacOSSettings();
  const {
    safeArea,
    dockPosition,
    height: dockMeasuredHeight,
    width: dockMeasuredWidth,
    visible: dockVisible,
  } = useDockMetrics();

  // info 计算包含MenuBar和Dock的有效安全区域
  const effectiveSafeArea = useMemo(() => {
    const result = { ...safeArea };

    switch (menuBarPosition) {
      case MenuBarPosition.Top:
        result.top += MENU_BAR_HORIZONTAL_HEIGHT;
        break;
      case MenuBarPosition.Bottom:
        result.bottom += MENU_BAR_HORIZONTAL_HEIGHT;
        break;
      case MenuBarPosition.Left:
        result.left += MENU_BAR_VERTICAL_WIDTH;
        break;
      case MenuBarPosition.Right:
        result.right += MENU_BAR_VERTICAL_WIDTH;
        break;
    }

    if (dockVisible) {
      const dockH = (dockMeasuredHeight ?? 0) + DOCK_EDGE_GAP;
      const dockW = (dockMeasuredWidth ?? 0) + DOCK_EDGE_GAP;

      if (isHorizontalDockPosition(dockPosition)) {
        if (dockPosition === DockPosition.Top) {
          result.top += dockH;
        } else {
          result.bottom += dockH;
        }
      } else {
        if (dockPosition === DockPosition.Left) {
          result.left += dockW;
        } else {
          result.right += dockW;
        }
      }
    }

    return result;
  }, [safeArea, menuBarPosition, dockVisible, dockPosition, dockMeasuredHeight, dockMeasuredWidth]);

  const [displayAppId, setDisplayAppId] = useState<string | undefined>(
    undefined,
  );
  const displayAppIdRef = useRef<string | undefined>(undefined);
  const [isContentReady, setIsContentReady] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [viewportSize, setViewportSize] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const idleFrameRef = useRef<number | null>(null);

  useEffect(() => {
    const handleViewportResize = () => {
      setViewportSize({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };

    window.addEventListener('resize', handleViewportResize);

    return () => {
      window.removeEventListener('resize', handleViewportResize);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (idleFrameRef.current !== null) {
        window.cancelAnimationFrame(idleFrameRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!openedInternalApp) {
      displayAppIdRef.current = undefined;
      return;
    }

    setIsClosing(false);

    if (displayAppIdRef.current === openedInternalApp.app.id) {
      setIsContentReady(true);
      return;
    }

    displayAppIdRef.current = openedInternalApp.app.id;
    setDisplayAppId(openedInternalApp.app.id);
    setIsContentReady(false);
  }, [openedInternalApp]);

  const handleCloseInternalApp = useCallback(() => {
    setIsClosing(true);
    setIsContentReady(false);

    if (idleFrameRef.current !== null) {
      window.cancelAnimationFrame(idleFrameRef.current);
    }

    idleFrameRef.current = window.requestAnimationFrame(() => {
      closeInternalApp();
      idleFrameRef.current = null;
    });
  }, [closeInternalApp]);

  // info 计算内部应用窗口最终布局和合成层动画参数
  const windowMotion = useMemo(() => {
    // info 最终窗口顶部位置
    const finalTop = Math.max(0, effectiveSafeArea.top);
    // info 最终窗口左侧位置
    const finalLeft = Math.max(0, effectiveSafeArea.left);
    // info 最终窗口宽度
    const finalWidth = Math.max(
      320,
      viewportSize.width - effectiveSafeArea.left - effectiveSafeArea.right,
    );
    // info 最终窗口高度
    const finalHeight = Math.max(
      320,
      viewportSize.height - effectiveSafeArea.top - effectiveSafeArea.bottom,
    );
    // info 是否启动台窗口
    const isLaunchpadWindow =
      openedInternalApp?.app.id === DockInitMenuNames.Launchpad;
    // info 来源位置矩形
    let rect = openedInternalApp?.originRect;

    if (!rect && openedInternalApp?.app?.id) {
      // info 兜底从应用图标元素读取来源位置
      const element = document.getElementById(openedInternalApp.app.id);
      if (element) {
        rect = element.getBoundingClientRect();
      }
    }

    // info 来源中心点 X 坐标
    const originCenterX = rect
      ? rect.left + rect.width / 2
      : viewportSize.width / 2;
    // info 来源中心点 Y 坐标
    const originCenterY = rect
      ? rect.top + rect.height / 2
      : viewportSize.height - (effectiveSafeArea.bottom || 60) / 2;
    // info 最终窗口中心点 X 坐标
    const finalCenterX = finalLeft + finalWidth / 2;
    // info 最终窗口中心点 Y 坐标
    const finalCenterY = finalTop + finalHeight / 2;
    // info 来源相对最终窗口中心的 X 偏移
    const originX = isLaunchpadWindow ? 0 : originCenterX - finalCenterX;
    // info 来源相对最终窗口中心的 Y 偏移
    const originY = isLaunchpadWindow ? 12 : originCenterY - finalCenterY;
    // info 来源缩放比例
    const originScale = isLaunchpadWindow
      ? 0.94
      : Math.max(0.08, Math.min((rect?.width ?? 72) / finalWidth, 0.18));

    return {
      layout: {
        top: finalTop,
        left: finalLeft,
        width: finalWidth,
        height: finalHeight,
      },
      variants: {
        initial: {
          opacity: 0,
          x: originX,
          y: originY,
          scale: originScale,
          borderRadius: 26,
        },
        animate: {
          opacity: 1,
          x: 0,
          y: 0,
          scale: 1,
          borderRadius: 26,
          transition: {
            /* info Tahoe 窗口打开：170ms，scale 0.985→1 spring(0.20,0.54)，opacity u/0.5（abrir.rs:44,52-57） */
            duration: 0.17,
            opacity: { duration: 0.085 },
            scale: { type: 'spring' as const, stiffness: 987, damping: 34 },
          },
        },
        exit: {
          opacity: 0,
          x: originX,
          y: originY,
          scale: originScale,
          borderRadius: 26,
          transition: {
            /* info Tahoe 窗口关闭：210ms，scale→0.98，bezier(.25,1,.5,1)（ampliar.rs:795-809） */
            duration: 0.21,
            ease: [0.25, 1, 0.5, 1] as const,
          },
        },
      },
    };
  }, [openedInternalApp, effectiveSafeArea, viewportSize]);

  const contentVariants = {
    initial: { opacity: 0 },
    animate: {
      opacity: 1,
      transition: { delay: 0.12, duration: 0.16 },
    },
    exit: {
      opacity: 0,
      transition: { duration: 0.05 },
    },
  };

  const Comp = useMemo(() => {
    if (!openedInternalApp) {
      return null;
    }

    switch (openedInternalApp.app.id) {
      case DockInitMenuNames.Launchpad: {
        const Func = InternalWindowPagesComp[DockInitMenuNames.Launchpad];
        return <Func />;
      }
      case DockInitMenuNames.CommonFiles: {
        const Func = InternalWindowPagesComp[DockInitMenuNames.CommonFiles];
        return (
          <Func
            params={
              openedInternalApp.params as CommonFilesWindowPageProps['params']
            }
          />
        );
      }
      case DockInitMenuNames.WallpaperApp: {
        const Func = InternalWindowPagesComp[DockInitMenuNames.WallpaperApp];
        return <Func params={openedInternalApp.params} />;
      }
      case DockInitMenuNames.ImagePrewApp: {
        const Func = InternalWindowPagesComp[DockInitMenuNames.ImagePrewApp];
        return (
          <Func
            params={
              openedInternalApp.params as
                | InternalAppParams<{ urls: string[] }>
                | undefined
            }
          />
        );
      }
      default:
        return <></>;
    }
  }, [openedInternalApp]);

  if (isPureWallpaperMode) return null;

  return (
    <AnimatePresence>
      {openedInternalApp && (
        <div className="fixed inset-0 z-[65] pointer-events-none">
          <motion.div
            className="absolute overflow-hidden shadow-2xl"
            data-menu={MacContextMenuKeys.Window}
            data-lnk-path={openedInternalApp.app.id}
            style={{
              backgroundColor: 'var(--wacos-window-bg)',
              borderRadius: 26,
              border: '1px solid var(--wacos-window-rim)',
              boxShadow: isClosing
                ? 'var(--wacos-shadow-window-inactive)'
                : 'var(--wacos-shadow-window)',
              top: windowMotion.layout.top,
              left: windowMotion.layout.left,
              width: windowMotion.layout.width,
              height: windowMotion.layout.height,
              transformOrigin: 'center center',
              willChange: 'transform, opacity',
            }}
            initial={windowMotion.variants.initial}
            animate={windowMotion.variants.animate}
            exit={windowMotion.variants.exit}
            onAnimationComplete={() => {
              setIsContentReady(true);
            }}
          >
            {/* Header / Controls */}
            <motion.div
              className="absolute top-0 right-0 p-4 z-10 pointer-events-auto"
              variants={contentVariants}
              initial="initial"
              animate="animate"
              exit="exit"
            >
              <button
                onClick={handleCloseInternalApp}
                className="w-10 h-10 flex items-center justify-center rounded-full transition-all active:scale-95 hover:bg-white/10"
                style={{
                  color: 'var(--theme-window-text-primary)',
                  backgroundColor: 'var(--theme-window-control-bg)',
                  backdropFilter: 'blur(8px) saturate(1.2)',
                  WebkitBackdropFilter: 'blur(8px) saturate(1.2)',
                  border: '1px solid var(--theme-window-border)',
                  boxShadow: '0 8px 20px var(--theme-window-shadow)',
                }}
              >
                <CloseOutlined style={{ fontSize: 18 }} />
              </button>
            </motion.div>

            {/* Content */}
            <AnimatePresence mode="wait">
              {isContentReady && !isClosing ? (
                <motion.div
                  key={displayAppId}
                  className="w-full h-full flex items-center justify-center pointer-events-auto"
                  style={{
                    color: 'var(--theme-text-primary)',
                  }}
                  variants={contentVariants}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                >
                  <ContentWrapper>
                    <div className="w-full h-full absolute inset-0 flex items-center justify-center text-2xl font-bold">
                      {Comp}
                    </div>
                  </ContentWrapper>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
