import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import styled from 'styled-components';
import { useManageSettings } from '../../providers';
import { ManageLeftMenu } from './ManageLeftMenu';
import { ManageRightStatus } from './ManageRightStatus';
import { isMenuBarVerticalPosition } from '../../consts/menuBar';
import {
  MenuBarShell,
  MenuBarContent,
  MenuBarSection,
  type MenuBarInsets,
} from './MenuBarLayout';

// info 浏览器环境无任务栏，insets 全部为 0
const NO_TASKBAR_INSETS: MenuBarInsets = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
};

/**
 * 综合管理页面菜单栏主组件
 *
 * 左侧：保留常用文件 + 剪贴板（无启动台入口）
 * 右侧：仅保留 OpenClaw 状态 + 壁纸切换 + 主题切换
 * 完全独立于 wallpaper 目录，无 electron 依赖
 */
export const ManageMenuBar: React.FC = () => {
  // info 设置上下文：菜单栏位置
  const { menuBarPosition } = useManageSettings();

  // info 菜单栏入场动画
  const menuBarMotion = useMemo(
    () => ({
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      exit: { opacity: 0 },
      transition: { duration: 0.25, ease: 'easeOut' as const },
    }),
    [],
  );

  // info 是否为垂直布局
  const isVertical = useMemo(
    () => isMenuBarVerticalPosition(menuBarPosition),
    [menuBarPosition],
  );

  return (
    <motion.div
      initial={menuBarMotion.initial}
      animate={menuBarMotion.animate}
      exit={menuBarMotion.exit}
      transition={menuBarMotion.transition}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    >
      <MenuBarShell
        $position={menuBarPosition}
        $taskbarInsets={NO_TASKBAR_INSETS}
        data-menu-bar-popup-container="true"
      >
        <MenuBarContent
          $position={menuBarPosition}
          $taskbarInsets={NO_TASKBAR_INSETS}
        >
          {/* info 左侧：常用文件 + 剪贴板 */}
          <MenuBarSection $position={menuBarPosition}>
            <ManageLeftMenu menuBarPosition={menuBarPosition} />
          </MenuBarSection>

          {/* info 右侧：OpenClaw 状态 + 壁纸切换 + 主题切换 */}
          <MenuBarSection $position={menuBarPosition}>
            <RightSection $vertical={isVertical}>
              <ManageRightStatus menuBarPosition={menuBarPosition} />
            </RightSection>
          </MenuBarSection>
        </MenuBarContent>
      </MenuBarShell>
    </motion.div>
  );
};

// info 右侧区域容器
const RightSection = styled.div<{ $vertical: boolean }>`
  display: flex;
  align-items: center;
  gap: 12px;
  height: 100%;
  position: relative;
  z-index: 50;

  ${(p) =>
    p.$vertical
      ? `
    flex-direction: column;
    gap: 10px;
    width: 100%;
  `
      : ''}
`;
