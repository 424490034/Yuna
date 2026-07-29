import { motion, useAnimation, AnimatePresence } from 'framer-motion';
import { useContextMenu, useDesktop, useDockMetrics } from '../../providers';
import { useManageSettings } from '../../providers';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useResizeDetector } from 'react-resize-detector';
import styled from 'styled-components';
import {
  type DockItem,
  DockPosition,
  DockRunningState,
  IconSize,
  SystemDockType,
  isHorizontalDockPosition,
} from '../../consts/dock';
import {
  type MacMenuItem,
  MacContextMenuConfigs,
  MacContextMenuKeys,
} from '../../consts/contextMenu';
import { MacContextActionKeys } from '../../consts/contextMenuKeys';
import { AppIcon } from './AppIcon';

// info 顶部Dock最小留白
const DOCK_TOP_MARGIN = 10;

// info Dock双击打开防抖间隔
const DOCK_OPEN_DEBOUNCE_MS = 600;

// info 内置应用右键菜单项（仅"打开"）
const SYSTEM_DOCK_MENUS: MacMenuItem[] = [
  { label: '打开', action: MacContextActionKeys.SystemDockOpen },
];

// info Dock按钮属性
type DockButtonProps = {
  // info 快捷栏项数据
  item: DockItem;
  // info 打开回调
  onOpen: (rect?: DOMRect) => void;
  // info 右键菜单Key
  menuKey: string;
  // info 图标尺寸
  size: IconSize;
  // info 运行状态
  runningState?: DockRunningState;
};

// info 快捷栏按钮组件（简化版：移除文件拖放）
const DockButton: React.FC<DockButtonProps> = ({
  item,
  onOpen,
  menuKey,
  size,
  runningState = DockRunningState.NotRunning,
}) => {
  // info 弹跳动画控制器
  const controls = useAnimation();
  // info 上次打开时间引用（防抖）
  const lastOpenTimeRef = useRef(0);

  // info 双击处理（弹跳动画 + 启动应用）
  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      const now = Date.now();

      // info 防抖检查
      if (now - lastOpenTimeRef.current < DOCK_OPEN_DEBOUNCE_MS) {
        return;
      }

      lastOpenTimeRef.current = now;
      const rect = e.currentTarget.getBoundingClientRect();

      // info 执行弹跳动画
      controls.start({
        scale: [1, 1.3, 0.9, 1.1, 1],
        y: [0, -15, 0, -5, 0],
        transition: {
          duration: 0.6,
          times: [0, 0.2, 0.4, 0.8, 1],
          ease: 'easeOut',
        },
      });
      onOpen(rect);
    },
    [controls, onOpen],
  );

  return (
    <DockButtonWrapper
      id={item.app.id}
      whileHover={{ scale: 1.2, y: -8 }}
      animate={controls}
      onDoubleClick={handleDoubleClick}
      data-menu={menuKey}
      data-lnk-path={String(item.app.id)}
      data-icon-path={item.app.icon}
    >
      <AppIcon app={item.app} size={size} runningState={runningState} />
    </DockButtonWrapper>
  );
};

// info ManageDock属性
type ManageDockProps = {
  // info 快捷栏距离底部的距离
  bottom: number;
};

// info 简化版Dock组件（仅渲染乐享壁纸图标）
export const ManageDock = ({ bottom }: ManageDockProps) => {
  // info Dock尺寸检测
  const { width, height, ref } = useResizeDetector();
  // info Dock度量上下文：安全区域和度量设置
  const { safeArea, setDockMetrics } = useDockMetrics();
  // info 设置上下文：Dock停靠位置（来源真实值）
  const { dockPosition } = useManageSettings();
  // info 桌面上下文：Dock项列表、运行状态、打开内置应用
  const { dockItems, dockRunningState, openInternalApp } =
    useDesktop();
  // info 右键菜单上下文：图标尺寸、显示菜单
  const { iconSize, showAt } = useContextMenu();

  // info Dock底部偏移
  const dockBottom = bottom + 12;

  // info 生效的Dock位置（动画切换用：延迟更新到收缩完成后）
  const [effectiveDockPosition, setEffectiveDockPosition] =
    useState(dockPosition);
  // info 上一次Dock位置引用，用于检测变化
  const prevDockPositionRef = useRef(dockPosition);
  // info Dock内容缩放动画控制器
  const dockTransitionControls = useAnimation();
  // info 是否正在进行位置切换动画
  const [isDockPositionTransitioning, setIsDockPositionTransitioning] =
    useState(false);

  // info 顶部Dock位置：保留最小留白并避开菜单栏
  const dockTop = useMemo(() => {
    if (effectiveDockPosition !== DockPosition.Top) {
      return safeArea.top;
    }

    return Math.max(DOCK_TOP_MARGIN, safeArea.top - (height ?? 0));
  }, [effectiveDockPosition, height, safeArea.top]);

  // info 内置应用列表（乐享壁纸等）
  const yuanDockItems = useMemo(() => {
    return dockItems.filter((item) => item.type === SystemDockType.YuanApp);
  }, [dockItems]);

  // info 内置应用右键菜单处理
  const handleSystemDockContextMenu = useCallback(
    (e: React.MouseEvent, item: DockItem) => {
      e.preventDefault();
      e.stopPropagation();
      const menuKey = MacContextMenuKeys.SystemDock;
      const dataset = {
        lnkPath: String(item.app.id),
        iconPath: item.app.icon,
      };
      // info 将dataset合并到每个菜单项的params中
      const processedItems = SYSTEM_DOCK_MENUS.map((it) => ({
        ...it,
        params: { ...it.params, ...dataset },
      }));

      showAt(
        { x: e.clientX, y: e.clientY, button: 'right', dataset },
        processedItems,
        MacContextMenuConfigs[menuKey],
      );
    },
    [showAt],
  );

  // info Dock位置切换动画：检测dockPosition变化，执行收缩→切换→扩展序列
  useEffect(() => {
    if (prevDockPositionRef.current === dockPosition) return;

    const animatePositionTransition = async () => {
      setIsDockPositionTransitioning(true);

      // info 阶段1：从外到内收缩至中心点
      await dockTransitionControls.start({
        scale: 0,
        transition: { duration: 0.25, ease: [0.4, 0, 1, 1] as const },
      });

      // info 阶段2：收缩完成，切换到新位置
      setEffectiveDockPosition(dockPosition);
      prevDockPositionRef.current = dockPosition;

      // info 阶段3：从中心点向内到外扩展
      await dockTransitionControls.start({
        scale: 1,
        transition: { duration: 0.3, ease: [0, 0, 0.2, 1] as const },
      });

      setIsDockPositionTransitioning(false);
    };

    void animatePositionTransition();
  }, [dockPosition, dockTransitionControls]);

  // info 同步Dock度量信息（宽度、高度、底部偏移、位置）
  useEffect(() => {
    setDockMetrics({
      width,
      height,
      bottom: dockBottom,
      dockPosition,
    });
  }, [width, height, dockBottom, dockPosition, setDockMetrics]);

  return (
    <DockViewport>
      <DockContainer
        initial={{
          x:
            effectiveDockPosition === DockPosition.Left
              ? -100
              : effectiveDockPosition === DockPosition.Right
                ? 100
                : 0,
          y:
            effectiveDockPosition === DockPosition.Bottom
              ? 100
              : effectiveDockPosition === DockPosition.Top
                ? -100
                : 0,
          opacity: 0,
        }}
        animate={{ x: 0, y: 0, opacity: 1 }}
        transition={{ duration: 0.8, ease: 'easeOut' }}
        $bottom={dockBottom}
        $topInset={dockTop}
        $dockPosition={effectiveDockPosition}
        ref={ref}
      >
        {/* info Dock位置切换动画容器 */}
        <DockPositionTransition
          animate={dockTransitionControls}
          $overflow={isDockPositionTransitioning ? 'hidden' : 'visible'}
        >
          <DockBackgroundWrapper>
            {/* info 快捷栏玻璃态背景 */}
            <DockGlassBackground />
            {/* info 反射效果 */}
            <DockReflection />

            {/* info 快捷栏内容区域 */}
            <DockContent $dockPosition={effectiveDockPosition}>
              {/* info YuanApp内置应用（乐享壁纸） */}
              <AnimatePresence mode="popLayout">
                {yuanDockItems.map((item) => (
                  <motion.div
                    key={item.id}
                    layout
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    transition={{ duration: 0.3, ease: [0.32, 0.72, 0, 1] as const }}
                    onContextMenu={(e) =>
                      handleSystemDockContextMenu(e, item)
                    }
                  >
                    <DockButton
                      item={item}
                      onOpen={(rect) => {
                        openInternalApp(item, rect);
                      }}
                      menuKey={MacContextMenuKeys.SystemDock}
                      size={iconSize}
                      runningState={dockRunningState(item.id)}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </DockContent>
          </DockBackgroundWrapper>
        </DockPositionTransition>
      </DockContainer>
    </DockViewport>
  );
};

// info 快捷栏容器（绝对定位，根据停靠位置调整）
const DockContainer = styled(motion.div)<{
  $bottom: number;
  $topInset: number;
  $dockPosition: DockPosition;
}>`
  position: absolute;
  z-index: 50;
  display: flex;
  justify-content: center;
  pointer-events: auto;

  ${(p) => {
    if (p.$dockPosition === DockPosition.Left) {
      return `
        left: 12px;
        top: ${p.$topInset}px;
        bottom: 0;
        align-items: center;
      `;
    }

    if (p.$dockPosition === DockPosition.Right) {
      return `
        right: 12px;
        top: ${p.$topInset}px;
        bottom: 0;
        align-items: center;
      `;
    }

    if (p.$dockPosition === DockPosition.Top) {
      return `
        left: 0;
        right: 0;
        top: ${p.$topInset}px;
      `;
    }

    return `
      left: 0;
      right: 0;
      bottom: ${p.$bottom}px;
    `;
  }}

  @media (prefers-reduced-motion: reduce) {
    & > div {
      transition: none;
    }
  }
`;

// info 快捷栏背景包裹层
const DockBackgroundWrapper = styled.div`
  position: relative;
`;

// info Dock位置切换动画容器（收缩→切换→扩展）
const DockPositionTransition = styled(motion.div)<{
  $overflow: 'hidden' | 'visible';
}>`
  overflow: ${(p) => p.$overflow};
  border-radius: 24px;
  transform-origin: center center;
`;

// info 快捷栏玻璃态背景
const DockGlassBackground = styled.div`
  position: absolute;
  inset: 0;
  backdrop-filter: blur(40px);
  -webkit-backdrop-filter: blur(40px);
  border-radius: 24px;
  border: 1px solid var(--theme-glass-border);
  box-shadow: 0 20px 60px var(--theme-shadow);
  background-color: var(--theme-glass-bg);
`;

// info 快捷栏反射渐变效果
const DockReflection = styled.div`
  position: absolute;
  inset: 0;
  background: linear-gradient(
    to top,
    transparent,
    rgba(255, 255, 255, 0.05),
    rgba(255, 255, 255, 0.1)
  );
  border-radius: 24px;
  pointer-events: none;
`;

// info 快捷栏内容区域
const DockContent = styled.div<{ $dockPosition: DockPosition }>`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px 16px;
  gap: 8px;

  ${(p) =>
    !isHorizontalDockPosition(p.$dockPosition)
      ? `
    flex-direction: column;
    padding: 16px 12px;
  `
      : ''}
`;

// info 快捷栏按钮外层
const DockButtonWrapper = styled(motion.div)`
  position: relative;
  cursor: pointer;
`;

// info Dock视口容器
const DockViewport = styled.div`
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  top: 0;
  pointer-events: none;
`;
