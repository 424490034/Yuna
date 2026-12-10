import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useWacosReducedMotion } from '../../hooks/useWacosReducedMotion';
import { useDesktop, useDockMetrics } from '../../providers';
import { InternalAppParams } from '../../providers/DesktopContext';
import { useMacOSSettings } from '../../hooks/useMacOSSettings';
import { MenuBarPosition } from '../../consts/menuBar';
import {
  DockPosition,
  isHorizontalDockPosition,
} from '../../consts/dock';
import { CommonFilesWindowPageProps } from '../../pages/InternalWindowPages/CommonFilesWindow/page';
import { InternalWindowPagesComp } from '../../pages/InternalWindowPages';
import { DockInitMenuNames } from '../../consts/dock';
import { MacContextMenuKeys } from '../../consts/contextMenu';
import { TrafficLights } from '../../wacos/TrafficLights';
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

/** Tahoe 统一工具栏高度（panels.md：tool_h = 52） */
const TITLEBAR_HEIGHT = 52;
/** 窗口最小尺寸（mj1.rs 自绘栏条件 w≥300 h≥200；这里取可用下限） */
const MIN_WINDOW_W = 320;
const MIN_WINDOW_H = 200;
/** Zoom 动效：240ms ease_out_zoom（ampliar.rs:34,624-655） */
const ZOOM_TRANSITION = { duration: 0.24, ease: [0.33, 1, 0.68, 1] as const };

export const InternalAppWindow = () => {
  const {
    openedInternalApp,
    closeInternalApp,
    minimizeInternalApp,
    zoomInternalApp,
    isPureWallpaperMode,
  } = useDesktop();

  const { menuBarPosition } = useMacOSSettings();
  // info reduce-motion：genie/打开动画降级（genio.rs:1207-1209 / abrir.rs:207-210）
  const shouldReduceMotion = useWacosReducedMotion();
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

    if (openedInternalApp.windowState === 'minimized') {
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

  // info 常规模式下的拖动偏移（px，相对 safeArea 布局位）
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  // info 拖动进行中标志：让 top/left 走零时长补间（跟手，无惯性）
  const [isDragging, setIsDragging] = useState(false);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
  } | null>(null);
  // info 供 resize 读取最新拖动偏移（避免闭包过期）
  const dragOffsetRef = useRef(dragOffset);
  dragOffsetRef.current = dragOffset;

  // info 打开应用时重置拖动偏移
  useEffect(() => {
    setDragOffset({ x: 0, y: 0 });
  }, [displayAppId]);

  // info ─── WacOS 窗口自由 resize（mj5.rs:341-343）：边 6pt / 角 14pt 热区 ──
  // 用户拖拽后的窗口尺寸（normal 模式）；zoomed 不可 resize（与 macOS 一致）
  const [userSize, setUserSize] = useState<{ w: number; h: number } | null>(
    null,
  );
  const [isResizing, setIsResizing] = useState(false);
  const resizeStateRef = useRef<{
    pointerId: number;
    dir: string; // n / s / e / w / ne / nw / se / sw
    startX: number;
    startY: number;
    base: { top: number; left: number; width: number; height: number };
  } | null>(null);
  useEffect(() => {
    setUserSize(null);
  }, [displayAppId]);

  const handleResizePointerDown = useCallback(
    (dir: string) => (e: React.PointerEvent<HTMLDivElement>) => {
      if (!openedInternalApp || openedInternalApp.windowState !== 'normal') {
        return;
      }
      if (e.button !== 0) return;
      const layout = windowMotionLayoutRef.current;
      if (!layout) return;
      resizeStateRef.current = {
        pointerId: e.pointerId,
        dir,
        startX: e.clientX,
        startY: e.clientY,
        base: { ...layout },
      };
      setIsResizing(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      e.stopPropagation();
    },
    [openedInternalApp],
  );

  const handleResizePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const st = resizeStateRef.current;
      if (!st || st.pointerId !== e.pointerId) return;
      const full = {
        top: Math.max(0, effectiveSafeArea.top),
        left: Math.max(0, effectiveSafeArea.left),
        right: viewportSize.width - Math.max(0, effectiveSafeArea.right),
        bottom: viewportSize.height - Math.max(0, effectiveSafeArea.bottom),
      };
      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;
      let { top, left, width, height } = st.base;

      if (st.dir.includes('e')) {
        width = Math.min(
          Math.max(MIN_WINDOW_W, st.base.width + dx),
          full.right - st.base.left,
        );
      }
      if (st.dir.includes('s')) {
        height = Math.min(
          Math.max(MIN_WINDOW_H, st.base.height + dy),
          full.bottom - st.base.top,
        );
      }
      if (st.dir.includes('w')) {
        const right = st.base.left + st.base.width;
        left = Math.min(
          Math.max(full.left, st.base.left + dx),
          right - MIN_WINDOW_W,
        );
        width = right - left;
      }
      if (st.dir.includes('n')) {
        const bottom = st.base.top + st.base.height;
        top = Math.min(
          Math.max(full.top, st.base.top + dy),
          bottom - MIN_WINDOW_H,
        );
        height = bottom - top;
      }

      // info 同步窗口几何：尺寸入 userSize（后续 layout 用），位移并入 dragOffset
      setUserSize({ w: Math.round(width), h: Math.round(height) });
      if (st.dir.includes('w') || st.dir.includes('n')) {
        setDragOffset({
          x: left - st.base.left + dragOffsetRef.current.x,
          y: top - st.base.top + dragOffsetRef.current.y,
        });
      }
    },
    [dragOffsetRef, effectiveSafeArea, viewportSize],
  );

  const handleResizePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (resizeStateRef.current?.pointerId !== e.pointerId) return;
      resizeStateRef.current = null;
      setIsResizing(false);
    },
    [],
  );

  const handleTitlebarPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // 仅主键；缩放状态窗口不可拖动（与 macOS 一致）
      if (!openedInternalApp || openedInternalApp.windowState !== 'normal') {
        return;
      }
      if (e.button !== 0) return;
      const target = e.target as HTMLElement;
      // 交通灯上按下不启动拖动
      if (target.closest('[data-traffic-light-group]')) return;

      dragStateRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        baseX: dragOffset.x,
        baseY: dragOffset.y,
      };
      setIsDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [dragOffset.x, dragOffset.y, openedInternalApp],
  );

  const handleTitlebarPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const st = dragStateRef.current;
      if (!st || st.pointerId !== e.pointerId) return;

      const nextX = st.baseX + (e.clientX - st.startX);
      const nextY = st.baseY + (e.clientY - st.startY);

      // 钳制在视口内（保留 64px 标题栏可见即可拖回）
      const layout = windowMotionLayoutRef.current;
      const maxX = viewportSize.width - 64 - (layout?.left ?? 0);
      const maxY =
        viewportSize.height - (TITLEBAR_HEIGHT + 8) - (layout?.top ?? 0);

      setDragOffset({
        x: Math.min(Math.max(nextX, -(layout?.left ?? 0)), Math.max(maxX, 0)),
        y: Math.min(Math.max(nextY, -(layout?.top ?? 0)), Math.max(maxY, 0)),
      });
    },
    [viewportSize.height, viewportSize.width],
  );

  const handleTitlebarPointerUp = useCallback((e: React.PointerEvent) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      dragStateRef.current = null;
      setIsDragging(false);
    }
  }, []);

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

  // info WacOS genie 最小化（genio.rs:34-35,200-218,1116）：
  // 580ms「scale 效果」——窗口矩形均匀收缩到 Dock 图标槽（scaleRect），尾部淡出
  const [genieState, setGenieState] = useState<{
    key: number;
    from: { top: number; left: number; width: number; height: number };
    to: { top: number; left: number; width: number; height: number };
  } | null>(null);

  const handleMinimizeInternalApp = useCallback(() => {
    if (!openedInternalApp) return;
    // info reduce-motion：genie 禁用直接最小化（genio.rs:1207-1209）
    if (shouldReduceMotion) {
      minimizeInternalApp();
      return;
    }
    // from：当前窗口实际几何（animate 目标 + 拖动偏移已在 layout 内）
    const layout = windowMotionLayoutRef.current;
    if (!layout) {
      minimizeInternalApp();
      return;
    }
    // to：Dock 图标槽（取图标 rect；找不到则缩到窗口中心点）
    const el = document.getElementById(openedInternalApp.app.id);
    const dock = el?.getBoundingClientRect();
    const to = dock
      ? {
          top: dock.top,
          left: dock.left,
          width: dock.width,
          height: dock.height,
        }
      : {
          top: layout.top + layout.height / 2 - 8,
          left: layout.left + layout.width / 2 - 8,
          width: 16,
          height: 16,
        };
    setGenieState({ key: Date.now(), from: { ...layout }, to });
    // 先切最小化（本体卸载），overlay 在同帧接管动画
    minimizeInternalApp();
  }, [minimizeInternalApp, openedInternalApp, shouldReduceMotion]);

  useEffect(() => {
    if (!genieState) return undefined;
    const timer = window.setTimeout(() => setGenieState(null), 620);
    return () => window.clearTimeout(timer);
  }, [genieState]);

  const handleZoomInternalApp = useCallback(() => {
    zoomInternalApp();
  }, [zoomInternalApp]);

  // info 布局（normal / zoomed 两种几何）与合成层动画参数
  const windowMotion = useMemo(() => {
    // info 安全区全幅几何（zoomed 与打开动画目标）
    const fullTop = Math.max(0, effectiveSafeArea.top);
    const fullLeft = Math.max(0, effectiveSafeArea.left);
    const fullWidth = Math.max(
      MIN_WINDOW_W,
      viewportSize.width - effectiveSafeArea.left - effectiveSafeArea.right,
    );
    const fullHeight = Math.max(
      MIN_WINDOW_H,
      viewportSize.height - effectiveSafeArea.top - effectiveSafeArea.bottom,
    );

    const windowState = openedInternalApp?.windowState ?? 'normal';
    const isMinimized = windowState === 'minimized';
    const isZoomed = windowState === 'zoomed';
    // info 常规模式：用户 resize 过用 userSize，否则 safeArea 内 88% 居中
    const normalWidth = Math.min(
      fullWidth,
      Math.max(MIN_WINDOW_W, userSize?.w ?? Math.round(fullWidth * 0.88)),
    );
    const normalHeight = Math.min(
      fullHeight,
      Math.max(MIN_WINDOW_H, userSize?.h ?? Math.round(fullHeight * 0.88)),
    );
    const normalTop = fullTop + Math.round((fullHeight - normalHeight) / 2);
    const normalLeft = fullLeft + Math.round((fullWidth - normalWidth) / 2);

    const layout = isZoomed
      ? { top: fullTop, left: fullLeft, width: fullWidth, height: fullHeight }
      : {
          top: normalTop + dragOffset.y,
          left: normalLeft + dragOffset.x,
          width: normalWidth,
          height: normalHeight,
        };

    // info 是否启动台窗口
    const isLaunchpadWindow =
      openedInternalApp?.app.id === DockInitMenuNames.Launchpad;

    // info 动画来源：优先 Dock 图标（最小化还原），否则 originRect
    let rect: DOMRect | undefined | null = openedInternalApp?.originRect;
    if (!rect && openedInternalApp?.app?.id) {
      const element = document.getElementById(openedInternalApp.app.id);
      if (element) {
        rect = element.getBoundingClientRect();
      }
    }

    const targetCenterX = layout.left + layout.width / 2;
    const targetCenterY = layout.top + layout.height / 2;
    const originCenterX = rect
      ? rect.left + rect.width / 2
      : viewportSize.width / 2;
    const originCenterY = rect
      ? rect.top + rect.height / 2
      : viewportSize.height - (effectiveSafeArea.bottom || 60) / 2;
    const originX = isLaunchpadWindow ? 0 : originCenterX - targetCenterX;
    const originY = isLaunchpadWindow ? 12 : originCenterY - targetCenterY;
    const originScale = isLaunchpadWindow
      ? 0.94
      : Math.max(0.08, Math.min((rect?.width ?? 72) / layout.width, 0.18));

    return {
      layout,
      fullLayout: { top: fullTop, left: fullLeft, width: fullWidth, height: fullHeight },
      variants: {
        initial: {
          opacity: 0,
          x: originX,
          y: originY,
          scale: originScale,
        },
        animate: {
          opacity: 1,
          x: 0,
          y: 0,
          scale: 1,
          /* info 几何（top/left/width/height）进入 animate 目标：
             打开从 style 初值 / 缩放从上态几何，均走 240ms ease_out_zoom（ampliar.rs:34,624-655）；
             拖动进行中 top/left 零时长补间（跟手） */
          top: layout.top,
          left: layout.left,
          width: layout.width,
          height: layout.height,
          transition: {
            /* info Tahoe 窗口打开：170ms，scale 0.985→1 spring(0.20,0.54)，opacity u/0.5（abrir.rs:44,52-57） */
            duration: 0.17,
            opacity: { duration: 0.085 },
            scale: { type: 'spring' as const, stiffness: 987, damping: 34 },
            top: isDragging ? { duration: 0 } : ZOOM_TRANSITION,
            left: isDragging ? { duration: 0 } : ZOOM_TRANSITION,
            width: isResizing ? { duration: 0 } : ZOOM_TRANSITION,
            height: isResizing ? { duration: 0 } : ZOOM_TRANSITION,
          },
        },
        exit: {
          opacity: 0,
          x: originX,
          y: originY,
          scale: originScale,
          transition: {
            /* info Tahoe 窗口关闭：210ms，scale→0.98，bezier(.25,1,.5,1)（ampliar.rs:795-809） */
            duration: 0.21,
            ease: [0.25, 1, 0.5, 1] as const,
          },
        },
      },
    };
  }, [openedInternalApp, effectiveSafeArea, viewportSize, dragOffset, isDragging, userSize]);

  // info 供拖动钳制读取最新布局
  const windowMotionLayoutRef = useRef(windowMotion.layout);
  windowMotionLayoutRef.current = windowMotion.layout;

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

  // info 显示条件：最小化时不渲染窗口本体（Dock 图标负责还原入口）
  const isMinimized = openedInternalApp?.windowState === 'minimized';
  const isZoomed = openedInternalApp?.windowState === 'zoomed';

  // info 窗口激活态：窗口内 pointerdown 激活，桌面/Dock 点击转非激活
  // （WacOS：激活/非激活只切换阴影参数与标题字色，tahoe.rs:754-763）
  const [isWindowActive, setIsWindowActive] = useState(true);
  const winHostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openedInternalApp || isMinimized) return undefined;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      const inWindow = !!(target && winHostRef.current?.contains(target));
      setIsWindowActive(inWindow);
    };

    window.addEventListener('pointerdown', handlePointerDown, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
    };
  }, [openedInternalApp, isMinimized]);

  // info 打开新窗口时重置为激活
  useEffect(() => {
    setIsWindowActive(true);
  }, [displayAppId]);

  if (isPureWallpaperMode) return null;

  return (
    <>
      {/* info WacOS genie 最小化动画层：与窗口本体分离，最小化卸载后继续播收缩 */}
      {genieState ? (
        <motion.div
          key={genieState.key}
          className="fixed z-[64] pointer-events-none overflow-hidden"
          style={{
            backgroundColor: 'var(--wacos-window-bg)',
            borderRadius: 26,
            border: '1px solid var(--wacos-window-rim)',
            boxShadow: 'var(--wacos-shadow-window-inactive)',
            willChange: 'transform, opacity',
          }}
          initial={{
            top: genieState.from.top,
            left: genieState.from.left,
            width: genieState.from.width,
            height: genieState.from.height,
            opacity: 1,
          }}
          animate={{
            /* info scaleRect 均匀收缩到 Dock 槽（genio.rs:200-218）：
               framer 对显式数值补间；时长 580ms、ease smoothstep（genio.rs:134-137,1116） */
            top: genieState.to.top,
            left: genieState.to.left,
            width: genieState.to.width,
            height: genieState.to.height,
            /* info 整窗透明度：1-smooth(0.55,1,p)（genio.rs:191-197 escala） */
            opacity: 0,
          }}
          transition={{
            duration: 0.58,
            ease: [0.45, 0, 0.55, 1] as const,
            opacity: { duration: 0.58, ease: [0.45, 0, 0.55, 1] as const, times: [0, 0.55, 1] },
          }}
        />
      ) : null}

      <AnimatePresence>
      {openedInternalApp && !isMinimized && (
        <div className="fixed inset-0 z-[65] pointer-events-none">
          <motion.div
            ref={winHostRef}
            /* info pointer-events-auto：父覆盖层为 none（可继承），
               窗体必须恢复命中，否则标题栏交通灯/拖动/resize 热区收不到真实鼠标事件 */
            className="absolute overflow-hidden shadow-2xl pointer-events-auto"
            data-menu={MacContextMenuKeys.Window}
            data-lnk-path={openedInternalApp.app.id}
            style={{
              backgroundColor: 'var(--wacos-window-bg)',
              borderRadius: 26,
              border: '1px solid var(--wacos-window-rim)',
              boxShadow: isClosing || !isWindowActive
                ? 'var(--wacos-shadow-window-inactive)'
                : 'var(--wacos-shadow-window)',
              /* info 几何初值：打开动画的 from 基准；后续由 animate 目标接管 */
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
            {/* info WacOS 统一工具栏标题栏（mj1.rs/panels.md：Tahoe tool_h 52、交通灯 16/23/7、标题 13pt semibold 居中） */}
            <div
              data-macos-titlebar
              onPointerDown={handleTitlebarPointerDown}
              onPointerMove={handleTitlebarPointerMove}
              onPointerUp={handleTitlebarPointerUp}
              onPointerCancel={handleTitlebarPointerUp}
              onDoubleClick={handleZoomInternalApp}
              className="absolute top-0 left-0 right-0 z-10 flex items-center justify-between select-none"
              style={{
                height: TITLEBAR_HEIGHT,
                paddingLeft: 12,
                paddingRight: 12,
                cursor: isZoomed ? 'default' : 'grab',
                touchAction: 'none',
              }}
            >
              <TrafficLights
                onClose={handleCloseInternalApp}
                onMinimize={handleMinimizeInternalApp}
                onZoom={handleZoomInternalApp}
                active={isWindowActive}
              />
              <div
                className="absolute left-1/2 -translate-x-1/2 overflow-hidden"
                style={{
                  maxWidth: 'calc(100% - 180px)',
                  fontSize: 13,
                  fontWeight: 600,
                  /* info 非激活标题变灰：暗 白0.42 / 亮 黑0.40（mj1.rs:1594） */
                  color: isWindowActive
                    ? 'var(--wacos-text-primary)'
                    : 'var(--wacos-title-inactive)',
                  transition: 'color 150ms ease',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis',
                  pointerEvents: 'none',
                }}
              >
                {openedInternalApp.app.name}
              </div>
              <div style={{ width: 72 }} />
            </div>

            {/* Content */}
            <AnimatePresence mode="wait">
              {isContentReady && !isClosing ? (
                <motion.div
                  key={displayAppId}
                  className="w-full flex items-center justify-center pointer-events-auto"
                  style={{
                    position: 'absolute',
                    top: TITLEBAR_HEIGHT,
                    bottom: 0,
                    left: 0,
                    right: 0,
                    color: 'var(--wacos-text-primary)',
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

            {/* info WacOS resize 热区：边 6pt / 角 14pt（mj5.rs:341-343），仅 normal 模式 */}
            {!isZoomed
              ? (
                  [
                    { dir: 'n', style: { top: -3, left: 14, right: 14, height: 6, cursor: 'ns-resize' } },
                    { dir: 's', style: { bottom: -3, left: 14, right: 14, height: 6, cursor: 'ns-resize' } },
                    { dir: 'w', style: { left: -3, top: 14, bottom: 14, width: 6, cursor: 'ew-resize' } },
                    { dir: 'e', style: { right: -3, top: 14, bottom: 14, width: 6, cursor: 'ew-resize' } },
                    { dir: 'nw', style: { top: -4, left: -4, width: 14, height: 14, cursor: 'nwse-resize' } },
                    { dir: 'ne', style: { top: -4, right: -4, width: 14, height: 14, cursor: 'nesw-resize' } },
                    { dir: 'sw', style: { bottom: -4, left: -4, width: 14, height: 14, cursor: 'nesw-resize' } },
                    { dir: 'se', style: { bottom: -4, right: -4, width: 14, height: 14, cursor: 'nwse-resize' } },
                  ] as const
                ).map(({ dir, style }) => (
                  <div
                    key={dir}
                    onPointerDown={handleResizePointerDown(dir)}
                    onPointerMove={handleResizePointerMove}
                    onPointerUp={handleResizePointerUp}
                    onPointerCancel={handleResizePointerUp}
                    style={{
                      position: 'absolute',
                      zIndex: 30,
                      touchAction: 'none',
                      ...style,
                    }}
                    data-resize-handle={dir}
                  />
                ))
            : null}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
    </>
  );
};
