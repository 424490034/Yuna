import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { Dropdown, type MenuProps } from 'antd';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { NOTEPAD_MENUS, FILE_MENU_ITEMS, EDIT_MENU_ITEMS, FileMenuKey, EditMenuKey } from '../../consts/menu';
import { useNotepadTheme } from '../../context/NotepadThemeProvider';
import { THEME_LABEL_MAP, NotepadThemeName } from '../../consts/editorThemes';

/**
 * NotepadMenu 组件属性
 */
interface NotepadMenuProps {
  /** 文件菜单项点击回调 */
  onFileMenuClick: (key: FileMenuKey) => void;
  /** 编辑菜单项点击回调 */
  onEditMenuClick: (key: EditMenuKey) => void;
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
 * 文件菜单含完整功能（含新建子菜单），视窗菜单提供主题切换
 */
export const NotepadMenu = ({ onFileMenuClick, onEditMenuClick }: NotepadMenuProps) => {
  /** 主题上下文 */
  const { themeName, setThemeName } = useNotepadTheme();

  /** 构建文件菜单项（递归支持子菜单） */
  const fileMenuItems = useMemo<MenuProps['items']>(
    () => buildAntdMenuItems(FILE_MENU_ITEMS),
    [],
  );

  /** 构建编辑菜单项 */
  const editMenuItems = useMemo<MenuProps['items']>(
    () => buildAntdMenuItems(EDIT_MENU_ITEMS),
    [],
  );

  /** 处理文件菜单点击 */
  const handleFileMenuClick = useCallback(
    (info: { key: string }) => {
      onFileMenuClick(info.key as FileMenuKey);
    },
    [onFileMenuClick],
  );

  /** 处理视窗菜单点击（主题切换） */
  const handleViewMenuClick = useCallback(
    (info: { key: string }) => {
      const key = info.key as NotepadThemeName;
      if (key === 'dark' || key === 'warm' || key === 'light-card') {
        setThemeName(key);
      }
    },
    [setThemeName],
  );

  /** 处理编辑菜单点击 */
  const handleEditMenuClick = useCallback(
    (info: { key: string }) => {
      onEditMenuClick(info.key as EditMenuKey);
    },
    [onEditMenuClick],
  );

  /** 文件菜单配置 */
  const fileMenuConfig: MenuProps = {
    items: fileMenuItems,
    onClick: handleFileMenuClick,
  };

  /** 编辑菜单配置 */
  const editMenuConfig: MenuProps = {
    items: editMenuItems,
    onClick: handleEditMenuClick,
  };

  /** 主题列表 */
  const themeKeys: NotepadThemeName[] = ['light-card', 'dark', 'warm'];

  /** 视窗菜单配置（主题选择器） */
  const viewMenuConfig: MenuProps = {
    items: themeKeys.map((key) => ({
      key,
      label: THEME_LABEL_MAP[key],
      /** 当前主题前显示选中图标 */
      icon: themeName === key ? <span style={{ color: Color.Primary }}>✓</span> : undefined,
    })),
    onClick: handleViewMenuClick,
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
