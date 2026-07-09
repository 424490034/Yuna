/**
 * 文件共享浏览器 — 顶部操作栏组件
 * 使用 antd Button 和 Input.Search 替代原生元素
 */
import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { Button, Space, Input, Tooltip, Dropdown } from 'antd';
import { SunOutlined, MoonOutlined, SwapOutlined } from '@ant-design/icons';
import type { SearchProps } from 'antd/es/input';
import type { MenuProps } from 'antd';
import type { SharedFolderItem } from '../types';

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

  /** 选择共享文件夹 */
  const handleFolderClick: MenuProps['onClick'] = useCallback(
    (e: { key: string }) => {
      const folder = sharedFolders.find((f) => String(f.id) === e.key);
      if (folder) {
        onSwitchFolder(folder);
      }
    },
    [sharedFolders, onSwitchFolder],
  );

  /** 构建 Dropdown 菜单项 */
  const dropdownMenuItems = useMemo<MenuProps['items']>(() => {
    if (sharedFoldersLoading) {
      return [
        {
          key: 'loading',
          label: '加载中...',
          disabled: true,
        },
      ];
    }
    if (sharedFoldersError) {
      return [
        {
          key: 'error',
          label: '加载失败，点击刷新',
          danger: true,
          onClick: () => onRefreshFolders(),
        },
      ];
    }
    if (sharedFolders.length === 0) {
      return [
        {
          key: 'empty',
          label: '暂无运行中的共享文件夹',
          disabled: true,
        },
      ];
    }

    const items: MenuProps['items'] = sharedFolders.map((folder) => ({
      key: String(folder.id),
      label: folder.name,
      icon:
        folder.routePrefix === activeRoutePrefix ? <ActiveDot /> : undefined,
    }));

    items.push(
      { type: 'divider' },
      {
        key: 'refresh',
        label: '刷新列表',
        onClick: () => onRefreshFolders(),
      },
    );

    return items;
  }, [
    sharedFolders,
    activeRoutePrefix,
    sharedFoldersLoading,
    sharedFoldersError,
    onRefreshFolders,
  ]);

  return (
    <ToolbarContainer>
      <Space size={12} wrap>
        <Dropdown
          menu={{ items: dropdownMenuItems, onClick: handleFolderClick }}
          trigger={['click']}
        >
          <Button icon={<SwapOutlined />}>共享目录</Button>
        </Dropdown>
        {showUpload && (
          <Button type="primary" onClick={onUpload}>
            上传
          </Button>
        )}
        {showNewFolder && <Button onClick={onNewFolder}>新建文件夹</Button>}
        {showClipboard && (
          <>
            <Button onClick={onReadClipboard}>获取粘贴板</Button>
            <Button onClick={onWriteClipboard}>写入粘贴板</Button>
          </>
        )}
      </Space>
      <RightSection>
        <Input.Search
          placeholder="搜索文件..."
          value={searchValue}
          onChange={handleChange}
          onSearch={handleSearch}
          allowClear
          style={{ width: 240 }}
        />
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

/** 工具栏容器，保持原有的左右分布布局 */
const ToolbarContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 0;
  gap: 12px;
`;

/** 右侧区域：搜索框 + 主题切换按钮 */
const RightSection = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/** 当前激活文件夹的指示圆点 */
const ActiveDot = styled.span`
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #2c68ff;
  margin-right: 4px;
`;
