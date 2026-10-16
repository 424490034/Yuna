/**
 * 文件共享浏览器 — 共享目录下拉菜单
 * 展示运行中的共享文件夹，当前文件夹高亮，支持刷新
 */
import React, { useCallback, useMemo } from 'react';
import { Button, Dropdown } from 'antd';
import { SwapOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import type { MenuProps } from 'antd';
import type { SharedFolderItem } from '../types';

type SharedFolderMenuProps = {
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

export const SharedFolderMenu: React.FC<SharedFolderMenuProps> = ({
  sharedFolders,
  activeRoutePrefix,
  sharedFoldersLoading,
  sharedFoldersError,
  onSwitchFolder,
  onRefreshFolders,
}) => {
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
  const menuItems = useMemo<MenuProps['items']>(() => {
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
    <Dropdown
      menu={{ items: menuItems, onClick: handleFolderClick }}
      trigger={['click']}
    >
      <Button icon={<SwapOutlined />}>共享目录</Button>
    </Dropdown>
  );
};

/** 当前激活文件夹的指示圆点 */
const ActiveDot = styled.span`
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #2c68ff;
  margin-right: 4px;
`;
