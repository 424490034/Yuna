/**
 * 文件共享浏览器 — 左侧分类导航组件
 * 使用 antd Menu 组件提供垂直分类筛选
 * 支持深色/浅色主题切换，自定义样式美化的侧边栏
 */
import React, { useCallback, useMemo } from 'react';
import { Menu, Badge } from 'antd';
import type { MenuProps } from 'antd';
import {
  FolderOutlined,
  FileImageOutlined,
  VideoCameraOutlined,
  AudioOutlined,
  FileOutlined,
  AppstoreOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { CATEGORY_CONFIG } from '../consts';
import { CategoryKey } from '../types';

type FileBrowserSidebarProps = {
  /** 当前选中的分类 */
  activeCategory: CategoryKey;
  /** 切换分类回调 */
  onCategoryChange: (category: CategoryKey) => void;
  /** 各分类文件计数 */
  categoryCounts: Partial<Record<CategoryKey, number>>;
  /** 是否为深色模式 */
  isDark: boolean;
  /** 是否隐藏内置标题（抽屉模式由 Drawer 头部承载标题） */
  hideTitle?: boolean;
};

/** 分类键到 antd icon 的映射 */
const CATEGORY_ICON_MAP: Record<CategoryKey, React.ReactNode> = {
  all: <AppstoreOutlined />,
  directory: <FolderOutlined />,
  image: <FileImageOutlined />,
  video: <VideoCameraOutlined />,
  audio: <AudioOutlined />,
  other: <FileOutlined />,
};

export const FileBrowserSidebar: React.FC<FileBrowserSidebarProps> = ({
  activeCategory,
  onCategoryChange,
  categoryCounts,
  isDark,
  hideTitle = false,
}) => {
  /** 点击菜单项处理器 */
  const handleClick: MenuProps['onClick'] = useCallback(
    (e: { key: string }) => {
      onCategoryChange(e.key as CategoryKey);
    },
    [onCategoryChange],
  );

  /** 构建 antd Menu items */
  const menuItems = useMemo<MenuProps['items']>(() => {
    return CATEGORY_CONFIG.map((item) => {
      const count = categoryCounts[item.key] ?? 0;

      return {
        key: item.key,
        icon: CATEGORY_ICON_MAP[item.key],
        label: (
          <MenuItemLabel>
            <span>{item.label}</span>
            <Badge
              count={count}
              size="small"
              overflowCount={999}
              style={{
                backgroundColor: isDark
                  ? 'rgba(255,255,255,0.12)'
                  : 'rgba(0,0,0,0.06)',
                color: isDark ? '#cdcdcd' : '#666',
                fontWeight: 500,
                fontSize: 11,
              }}
            />
          </MenuItemLabel>
        ),
      };
    });
  }, [categoryCounts, isDark]);

  return (
    <SidebarContainer isDark={isDark}>
      {!hideTitle && <SidebarTitle isDark={isDark}>文件管理器</SidebarTitle>}
      <StyledMenu
        mode="inline"
        selectedKeys={[activeCategory]}
        onClick={handleClick}
        items={menuItems}
        isDark={isDark}
      />
    </SidebarContainer>
  );
};

/** 侧边栏整体容器 */
const SidebarContainer = styled.div<{ isDark: boolean }>`
  height: 100%;
  display: flex;
  flex-direction: column;
  background: ${({ isDark }) => (isDark ? '#1a1a2e' : '#f8f9fc')};
  overflow: hidden;
`;

/** 侧边栏顶部标题 */
const SidebarTitle = styled.div<{ isDark: boolean }>`
  padding: 20px 16px 12px;
  font-size: 16px;
  font-weight: 600;
  color: ${({ isDark }) => (isDark ? '#e0e0e0' : '#333')};
  letter-spacing: 0.5px;
  user-select: none;
  flex-shrink: 0;
`;

/** antd Menu 包装样式 */
const StyledMenu = styled(Menu)<{ isDark: boolean }>`
  border-right: none !important;
  height: 100%;
  background: transparent !important;
  flex: 1;
  overflow-y: auto;

  /* 菜单项样式 */
  .ant-menu-item {
    height: 44px;
    line-height: 44px;
    margin: 0;
    padding-left: 16px !important;
    border-radius: 0;
    transition: all 0.2s ease;
    color: ${({ isDark }) => (isDark ? '#cdcdcd' : '#333')};

    &:hover {
      background: ${({ isDark }) =>
        isDark ? 'rgba(44,104,255,0.08)' : 'rgba(44,104,255,0.06)'} !important;
      color: ${({ isDark }) => (isDark ? '#e0e0e0' : '#333')};
    }
  }

  /* 选中项样式：左侧蓝色边框 + 背景高亮 */
  .ant-menu-item-selected {
    background: ${({ isDark }) =>
      isDark
        ? 'rgba(44,104,255,0.15)'
        : 'rgba(44,104,255,0.08)'} !important;
    border-left: 3px solid #2c68ff;
    padding-left: 13px !important;
    color: ${({ isDark }) => (isDark ? '#ffffff' : '#2c68ff')} !important;
    font-weight: 500;
  }

  /* antd 默认选中背景覆盖 */
  .ant-menu-item-selected::after {
    display: none;
  }

  /* 图标颜色跟随文字 */
  .ant-menu-item .anticon {
    font-size: 16px;
    transition: color 0.2s ease;
  }

  .ant-menu-item-selected .anticon {
    color: #2c68ff;
  }
`;

/** 菜单项标签布局：文字 + badge */
const MenuItemLabel = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding-right: 12px;
`;
