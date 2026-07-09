import React, { useMemo } from 'react';
import styled from 'styled-components';
import { OpenClawStatus } from './OpenClawStatus';
import { ThemeToggle } from './ThemeToggle';
import { WallpaperSwitchPopup } from './WallpaperSwitchPopup';
import {
  MenuBarPosition,
  isMenuBarVerticalPosition,
} from '../../consts/menuBar';

// info 右侧状态栏属性类型
type ManageRightStatusProps = {
  menuBarPosition: MenuBarPosition;
};

/**
 * 综合管理页右侧状态栏（裁剪版）
 * 仅保留 OpenClaw 状态 + 壁纸切换 + 主题切换
 * 移除电池、录音、执行审批、控制中心、日历、性能监控
 */
export const ManageRightStatus: React.FC<ManageRightStatusProps> = ({
  menuBarPosition,
}) => {
  // info 是否为垂直布局
  const isVertical = useMemo(
    () => isMenuBarVerticalPosition(menuBarPosition),
    [menuBarPosition],
  );

  return (
    <Container $vertical={isVertical}>
      <OpenClawStatus />
      <WallpaperSwitchPopup />
      <ThemeToggle />
    </Container>
  );
};

// info 右侧状态栏容器样式
const Container = styled.div<{ $vertical: boolean }>`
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
