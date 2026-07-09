import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { Dropdown, type MenuProps } from 'antd';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { NOTEPAD_MENUS, FILE_MENU_ITEMS, FileMenuKey } from '../../consts/menu';

/**
 * NotepadMenu 组件属性
 */
interface NotepadMenuProps {
  /** 文件菜单项点击回调 */
  onFileMenuClick: (key: FileMenuKey) => void;
}

/**
 * 菜单栏容器
 */
const MenuBarWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 0;
  height: 100%;
  -webkit-app-region: no-drag;
`;

/**
 * 菜单项按钮
 */
const MenuButton = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.White};
  padding: 2px 8px;
  border-radius: 4px;
  cursor: pointer;
  transition: background-color 0.15s ease;
  white-space: nowrap;
  font-weight: ${FontWeight.Regular};

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha10};
  }
`;

/**
 * 占位菜单内容
 */
const PLACEHOLDER_ITEMS: MenuProps['items'] = [
  { key: 'placeholder', label: '暂未实现', disabled: true },
];

/**
 * 将 FileMenuItemConfig 递归转换为 antd MenuProps['items']
 */
const buildAntdMenuItems = (
  items: typeof FILE_MENU_ITEMS,
): NonNullable<MenuProps['items']> =>
  items.map((item) => {
    /** 分隔符 */
    if (item.isSeparator) {
      return { type: 'divider' as const };
    }

    /** 子菜单 */
    if (item.children) {
      return {
        key: item.key,
        label: item.label,
        children: buildAntdMenuItems(item.children),
      };
    }

    return {
      key: item.key,
      label: item.label,
      disabled: item.disabled,
    };
  });

/**
 * 记事本顶部菜单栏组件
 * 文件菜单含完整功能（含新建子菜单），编辑/视窗暂为占位
 */
export const NotepadMenu = ({ onFileMenuClick }: NotepadMenuProps) => {
  /** 构建文件菜单项（递归支持子菜单） */
  const fileMenuItems = useMemo<MenuProps['items']>(
    () => buildAntdMenuItems(FILE_MENU_ITEMS),
    [],
  );

  /** 处理文件菜单点击 */
  const handleFileMenuClick = useCallback(
    (info: { key: string }) => {
      onFileMenuClick(info.key as FileMenuKey);
    },
    [onFileMenuClick],
  );

  /** 文件菜单配置 */
  const fileMenuConfig: MenuProps = {
    items: fileMenuItems,
    onClick: handleFileMenuClick,
  };

  /** 编辑菜单配置 */
  const editMenuConfig: MenuProps = {
    items: PLACEHOLDER_ITEMS,
  };

  /** 视窗菜单配置 */
  const viewMenuConfig: MenuProps = {
    items: PLACEHOLDER_ITEMS,
  };

  /** 菜单配置映射 */
  const menuConfigMap: Record<string, MenuProps> = {
    file: fileMenuConfig,
    edit: editMenuConfig,
    view: viewMenuConfig,
  };

  return (
    <MenuBarWrapper>
      {NOTEPAD_MENUS.map((menu) => (
        <Dropdown
          key={menu.key}
          menu={menuConfigMap[menu.key]}
          trigger={['click']}
          placement="bottomLeft"
        >
          <MenuButton>{menu.label}</MenuButton>
        </Dropdown>
      ))}
    </MenuBarWrapper>
  );
};
