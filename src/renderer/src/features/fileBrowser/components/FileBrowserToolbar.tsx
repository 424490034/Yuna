/**
 * 文件共享浏览器 — 顶部操作栏组件
 * 使用 antd Button 和 Input.Search 替代原生元素
 * 窄屏下次要操作收纳进“更多”菜单，并保持工具栏吸顶
 */
import React, { useCallback, useMemo } from 'react';
import { Button, Space, Input, Tooltip, Dropdown } from 'antd';
import {
  SunOutlined,
  MoonOutlined,
  MenuOutlined,
  MoreOutlined,
} from '@ant-design/icons';
import type { SearchProps } from 'antd/es/input';
import type { MenuProps } from 'antd';
import type { SharedFolderItem } from '../types';
import { SharedFolderMenu } from './SharedFolderMenu';
import {
  RightSection,
  SearchBox,
  ToolbarContainer,
} from './fileBrowserToolbar.styles';

type FileBrowserToolbarProps = {
  /** 搜索框的当前值 */
  searchValue: string;
  /** 搜索值变更回调 */
  onSearchChange: (value: string) => void;
  /** 是否显示上传按钮 */
  showUpload: boolean;
  /** 点击上传按钮回调 */
  onUpload: () => void;
  /** 是否显示新建文件夹按钮 */
  showNewFolder: boolean;
  /** 点击新建文件夹回调 */
  onNewFolder: () => void;
  /** 是否显示剪贴板按钮 */
  showClipboard: boolean;
  /** 点击获取粘贴板回调 */
  onReadClipboard: () => void;
  /** 点击写入粘贴板回调 */
  onWriteClipboard: () => void;
  /** 是否为深色模式 */
  isDark: boolean;
  /** 切换主题回调 */
  onToggleTheme: () => void;
  /** 运行中的共享文件夹列表 */
  sharedFolders: SharedFolderItem[];
  /** 当前文件夹的 routePrefix（用于高亮当前选中项） */
  activeRoutePrefix: string;
  /** 共享文件夹列表加载中 */
  sharedFoldersLoading: boolean;
  /** 共享文件夹列表加载错误 */
  sharedFoldersError: unknown;
  /** 切换共享文件夹回调 */
  onSwitchFolder: (folder: SharedFolderItem) => void;
  /** 刷新共享文件夹列表回调 */
  onRefreshFolders: () => void;
  /** 是否为移动端窄屏 */
  isMobile: boolean;
  /** 打开移动端分类抽屉回调 */
  onOpenSidebar: () => void;
  /** 移动端分类抽屉是否已展开（用于 aria-expanded） */
  sidebarOpen: boolean;
};

export const FileBrowserToolbar: React.FC<FileBrowserToolbarProps> = ({
  searchValue,
  onSearchChange,
  showUpload,
  onUpload,
  showNewFolder,
  onNewFolder,
  showClipboard,
  onReadClipboard,
  onWriteClipboard,
  isDark,
  onToggleTheme,
  sharedFolders,
  activeRoutePrefix,
  sharedFoldersLoading,
  sharedFoldersError,
  onSwitchFolder,
  onRefreshFolders,
  isMobile,
  onOpenSidebar,
  sidebarOpen,
}) => {
  /** 搜索变更处理 */
  const handleSearch: SearchProps['onSearch'] = useCallback(
    (value: string) => {
      onSearchChange(value);
    },
    [onSearchChange],
  );

  /** 搜索值实时变更（Input.Search 的 onChange） */
  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onSearchChange(e.target.value);
    },
    [onSearchChange],
  );

  /** 移动端“更多”菜单项：收纳次要操作，降低工具栏高度 */
  const moreMenuItems = useMemo<NonNullable<MenuProps['items']>>(() => {
    const items: NonNullable<MenuProps['items']> = [];

    if (showNewFolder) {
      items.push({
        key: 'newFolder',
        label: '新建文件夹',
        onClick: () => onNewFolder(),
      });
    }
    if (showClipboard) {
      items.push({
        key: 'readClipboard',
        label: '获取粘贴板',
        onClick: () => onReadClipboard(),
      });
      items.push({
        key: 'writeClipboard',
        label: '写入粘贴板',
        onClick: () => onWriteClipboard(),
      });
    }

    return items;
  }, [showNewFolder, showClipboard, onNewFolder, onReadClipboard, onWriteClipboard]);

  return (
    <ToolbarContainer $isMobile={isMobile} $isDark={isDark}>
      <Space size={12} wrap>
        {isMobile && (
          <Button
            icon={<MenuOutlined />}
            onClick={onOpenSidebar}
            aria-label="打开分类菜单"
            aria-haspopup="dialog"
            aria-expanded={sidebarOpen}
          />
        )}
        <SharedFolderMenu
          sharedFolders={sharedFolders}
          activeRoutePrefix={activeRoutePrefix}
          sharedFoldersLoading={sharedFoldersLoading}
          sharedFoldersError={sharedFoldersError}
          onSwitchFolder={onSwitchFolder}
          onRefreshFolders={onRefreshFolders}
        />
        {showUpload && (
          <Button type="primary" onClick={onUpload}>
            上传
          </Button>
        )}
        {isMobile
          ? moreMenuItems.length > 0 && (
              <Dropdown menu={{ items: moreMenuItems }} trigger={['click']}>
                <Button icon={<MoreOutlined />} aria-label="更多操作" />
              </Dropdown>
            )
          : (
              <>
                {showNewFolder && (
                  <Button onClick={onNewFolder}>新建文件夹</Button>
                )}
                {showClipboard && (
                  <>
                    <Button onClick={onReadClipboard}>获取粘贴板</Button>
                    <Button onClick={onWriteClipboard}>写入粘贴板</Button>
                  </>
                )}
              </>
            )}
      </Space>
      <RightSection $isMobile={isMobile}>
        <SearchBox $isMobile={isMobile}>
          <Input.Search
            placeholder="搜索文件..."
            value={searchValue}
            onChange={handleChange}
            onSearch={handleSearch}
            allowClear
          />
        </SearchBox>
        <Tooltip title={isDark ? '切换浅色模式' : '切换深色模式'}>
          <Button
            type="text"
            icon={isDark ? <SunOutlined /> : <MoonOutlined />}
            onClick={onToggleTheme}
            aria-label={isDark ? '切换到浅色模式' : '切换到深色模式'}
          />
        </Tooltip>
      </RightSection>
    </ToolbarContainer>
  );
};
