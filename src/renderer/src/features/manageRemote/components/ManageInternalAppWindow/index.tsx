import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CloseOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { useDesktop, useDockMetrics, useManageSettings } from '../../providers';
import { MenuBarPosition } from '../../consts/menuBar';
import {
  DockPosition,
  DockInitMenuNames,
  isHorizontalDockPosition,
} from '../../consts/dock';
import { MacContextMenuKeys } from '../../consts/contextMenu';
import { ManageCommonFiles } from './ManageCommonFiles';
import { ManageWallpaperGallery } from './ManageWallpaperGallery';
import { RemoteTerminalPage } from '../../pages/RemoteTerminal';
import { RemoteTerminalAccessPage } from '../../pages/RemoteTerminalAccess';

// info MenuBar水平方向高度
const MENU_BAR_HORIZONTAL_HEIGHT = 32;
// info MenuBar垂直方向宽度
const MENU_BAR_VERTICAL_WIDTH = 72;
// info Dock与屏幕边缘间距
const DOCK_EDGE_GAP = 12;

// info 组件属性类型
interface ManageInternalAppWindowProps {
  // info 窗口内容（可选，如果不传则根据app ID自动渲染）
  children?: React.ReactNode;
}

// info 全屏覆盖层（不拦截点击事件）
const OverlayContainer = styled.div`
  position: fixed;
  inset: 0;
  z-index: 65;
  pointer-events: none;
`;

// info 窗口容器（带动画效果）
const WindowContainer = styled(motion.div)`
  position: absolute;
  overflow: hidden;
  background-color: var(--theme-window-surface, #ffffff);
  border: 1px solid var(--theme-window-border, rgba(0, 0, 0, 0.1));
  transform-origin: center center;
`;

// info 标题栏控制区
const HeaderContainer = styled(motion.div)`
  position: absolute;
  top: 0;
  right: 0;
  padding: 16px;
  z-index: 10;
  pointer-events: auto;
`;

// info 关闭按钮
const CloseButton = styled.button`
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  transition: all 0.2s;
  color: var(--theme-window-text-primary, #333333);
  background-color: var(--theme-window-control-bg, rgba(255, 255, 255, 0.8));
  backdrop-filter: blur(8px) saturate(1.2);
  -webkit-backdrop-filter: blur(8px) saturate(1.2);
  border: 1px solid var(--theme-window-border, rgba(0, 0, 0, 0.1));
  box-shadow: 0 8px 20px var(--theme-window-shadow, rgba(0, 0, 0, 0.2));

  &:hover {
    background-color: rgba(255, 255, 255, 0.2);
  }

  &:active {
    transform: scale(0.95);
  }
`;

// info 内容容器
const ContentContainer = styled(motion.div)`
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
  color: var(--theme-text-primary, #333333);
`;

// info 内容包装器（恢复文本选择功能）
const ContentWrapper = styled.div`
  width: 100%;
  height: 100%;
  position: relative;

  &,
  & * {
    user-select: text;
    -webkit-user-select: text;
  }

  & *::selection {
    background: #007aff;
    color: white;
  }
`;

export const ManageInternalAppWindow = ({
  children,
}: ManageInternalAppWindowProps) => {
  // info 桌面上下文
  const { openedInternalApp, closeInternalApp, isPureWallpaperMode } =
    useDesktop();
  // info 综合管理设置
  const { menuBarPosition } = useManageSettings();
  // info Dock度量信息
  const {
    safeArea,
    dockPosition,
    height: dockMeasuredHeight,
    width: dockMeasuredWidth,
    bottom: dockBottomOffset,
    visible: dockVisible,
  } = useDockMetrics();

  // info 当前显示的应用ID
  const [displayAppId, setDisplayAppId] = useState<string | undefined>(
    undefined,
  );
  // info 显示应用ID引用
  const displayAppIdRef = useRef<string | undefined>(undefined);
  // info 内容是否就绪
  const [isContentReady, setIsContentReady] = useState(false);
  // info 是否正在关闭
  const [isClosing, setIsClosing] = useState(false);
  // info 视口尺寸
  const [viewportSize, setViewportSize] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  // info 空闲帧引用
  const idleFrameRef = useRef<number | null>(null);

  // info 监听窗口大小变化
  useEffect(() => {
    const handleViewportResize = () => {
      setViewportSize({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };
    window.addEventListener('resize', handleViewportResize);
    return () => window.removeEventListener('resize', handleViewportResize);
  }, []);

  // info 清理空闲帧
  useEffect(() => {
    return () => {
      if (idleFrameRef.current !== null) {
        window.cancelAnimationFrame(idleFrameRef.current);
      }
    };
  }, []);

  // info 监听内置应用打开状态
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

  // info 关闭内置应用窗口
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
      // info 包含 dock 本身高度 + dock 距离屏幕边缘的偏移量
      const dockH = (dockMeasuredHeight ?? 0) + (dockBottomOffset ?? 0) + DOCK_EDGE_GAP;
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
  }, [
    safeArea,
    menuBarPosition,
    dockVisible,
    dockPosition,
    dockMeasuredHeight,
    dockMeasuredWidth,
    dockBottomOffset,
  ]);

  // info 计算窗口布局和动画参数
  const windowMotion = useMemo(() => {
    // info 窗口最终位置和大小
    const finalTop = Math.max(0, effectiveSafeArea.top);
    const finalLeft = Math.max(0, effectiveSafeArea.left);
    const finalWidth = Math.max(
      320,
      viewportSize.width - effectiveSafeArea.left - effectiveSafeArea.right,
    );
    const finalHeight = Math.max(
      320,
      viewportSize.height - effectiveSafeArea.top - effectiveSafeArea.bottom,
    );

    // info 来源位置矩形
    let rect = openedInternalApp?.originRect;
    if (!rect && openedInternalApp?.app?.id) {
      const element = document.getElementById(openedInternalApp.app.id);
      if (element) {
        rect = element.getBoundingClientRect();
      }
    }

    // info 来源中心点坐标
    const originCenterX = rect
      ? rect.left + rect.width / 2
      : viewportSize.width / 2;
    const originCenterY = rect
      ? rect.top + rect.height / 2
      : viewportSize.height - (effectiveSafeArea.bottom || 60) / 2;
    // info 最终窗口中心点坐标
    const finalCenterX = finalLeft + finalWidth / 2;
    const finalCenterY = finalTop + finalHeight / 2;
    // info 来源偏移量
    const originX = originCenterX - finalCenterX;
    const originY = originCenterY - finalCenterY;
    // info 来源缩放比例
    const originScale = Math.max(
      0.08,
      Math.min((rect?.width ?? 72) / finalWidth, 0.18),
    );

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
          borderRadius: 36,
        },
        animate: {
          opacity: 1,
          x: 0,
          y: 0,
          scale: 1,
          borderRadius: 0,
          borderBottomLeftRadius: 32,
          borderBottomRightRadius: 32,
          transition: {
            type: 'spring' as const,
            damping: 28,
            stiffness: 320,
            mass: 0.72,
          },
        },
        exit: {
          opacity: 0,
          x: originX,
          y: originY,
          scale: originScale,
          borderRadius: 36,
          transition: { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const },
        },
      },
    };
  }, [openedInternalApp, effectiveSafeArea, viewportSize]);

  // info 内容动画参数
  const contentVariants = useMemo(
    () => ({
      initial: { opacity: 0 },
      animate: {
        opacity: 1,
        transition: { delay: 0.12, duration: 0.16 },
      },
      exit: { opacity: 0, transition: { duration: 0.05 } },
    }),
    [],
  );

  // info 根据应用ID渲染内置应用内容
  const renderInternalAppContent = useCallback(
    (appId: string | undefined): React.ReactNode => {
      if (!appId) return null;
      // 透传打开时的参数（供远程终端等应用消费）
      const appParams = openedInternalApp?.params ?? {};
      switch (appId) {
        case DockInitMenuNames.CommonFiles:
          return <ManageCommonFiles />;
        case DockInitMenuNames.WallpaperApp:
          return <ManageWallpaperGallery />;
        case DockInitMenuNames.RemoteTerminal:
          return <RemoteTerminalPage params={appParams} />;
        case DockInitMenuNames.Settings:
          return <RemoteTerminalAccessPage />;
        default:
          return children ?? null;
      }
    },
    [children, openedInternalApp],
  );

  // info 壁纸纯享模式不显示窗口
  if (isPureWallpaperMode) return null;

  return (
    <AnimatePresence>
      {openedInternalApp && (
        <OverlayContainer>
          <WindowContainer
            data-menu={MacContextMenuKeys.Window}
            data-lnk-path={openedInternalApp.app.id}
            style={{
              boxShadow: isClosing
                ? '0 12px 36px var(--theme-window-shadow, rgba(0, 0, 0, 0.3))'
                : '0 26px 80px var(--theme-window-shadow, rgba(0, 0, 0, 0.3))',
              top: windowMotion.layout.top,
              left: windowMotion.layout.left,
              width: windowMotion.layout.width,
              height: windowMotion.layout.height,
              willChange: 'transform, opacity',
            }}
            initial={windowMotion.variants.initial}
            animate={windowMotion.variants.animate}
            exit={windowMotion.variants.exit}
            onAnimationComplete={() => {
              setIsContentReady(true);
            }}
          >
            <HeaderContainer
              variants={contentVariants}
              initial="initial"
              animate="animate"
              exit="exit"
            >
              <CloseButton onClick={handleCloseInternalApp}>
                <CloseOutlined style={{ fontSize: 18 }} />
              </CloseButton>
            </HeaderContainer>
            <AnimatePresence mode="wait">
              {isContentReady && !isClosing ? (
                <ContentContainer
                  key={displayAppId}
                  variants={contentVariants}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                >
                  <ContentWrapper>
                    {renderInternalAppContent(displayAppId)}
                  </ContentWrapper>
                </ContentContainer>
              ) : null}
            </AnimatePresence>
          </WindowContainer>
        </OverlayContainer>
      )}
    </AnimatePresence>
  );
};
