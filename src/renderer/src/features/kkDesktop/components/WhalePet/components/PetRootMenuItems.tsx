/**
 * PetRootMenuItems — 桌宠右键主菜单的行渲染（更多/切换皮肤为子菜单入口）。
 */
import React from 'react';
import type { PetMenuItem, PetMenuItemId } from '../petMenuModel';
import { MenuDivider, MenuItemRow, SubmenuArrow } from '../PetContextMenu.styles';
import type { PetPackOption } from './PetSubmenuLayer';

/** 组件入参 */
export interface PetRootMenuItemsProps {
  /** 合并后的菜单项 */
  items: PetMenuItem[];
  /** 素材包选项 */
  packOptions: PetPackOption[];
  /** 是否提供素材包选择回调 */
  packSelectable: boolean;
  /** 打开子菜单 */
  onOpenSubmenu: (kind: 'more' | 'pack', element: HTMLElement) => void;
  /** 普通项点击 */
  onSelectItem: (event: React.MouseEvent<HTMLButtonElement>, id: PetMenuItemId) => void;
}

/** 主菜单行列表 */
export const PetRootMenuItems: React.FC<PetRootMenuItemsProps> = ({
  items,
  packOptions,
  packSelectable,
  onOpenSubmenu,
  onSelectItem,
}) => (
  <>
    {items.map((item) => {
      /** 子菜单入口（更多/切换皮肤） */
      const submenuKind =
        item.id === 'more'
          ? 'more'
          : item.id === 'pack' && packOptions.length > 0 && packSelectable
            ? 'pack'
            : null;
      return (
        <React.Fragment key={item.id}>
          {item.separatedBefore && <MenuDivider />}
          {submenuKind ? (
            <MenuItemRow
              type="button"
              onMouseEnter={(event) => onOpenSubmenu(submenuKind, event.currentTarget)}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onOpenSubmenu(submenuKind, event.currentTarget);
              }}
            >
              <span>{item.id === 'more' ? '更多' : item.label}</span>
              <SubmenuArrow>▸</SubmenuArrow>
            </MenuItemRow>
          ) : (
            <MenuItemRow
              type="button"
              disabled={item.disabled}
              onClick={(event) => onSelectItem(event, item.id)}
            >
              <span>{item.label}</span>
            </MenuItemRow>
          )}
        </React.Fragment>
      );
    })}
  </>
);
