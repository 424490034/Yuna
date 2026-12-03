/**
 * PetSubmenuLayer — 桌宠右键菜单的飞出子菜单内容（更多 / 切换皮肤）。
 */
import React from 'react';
import type { PetThirdMenuItem } from '../petMenuModel';
import { PetThirdMenuGroup } from './PetThirdMenuGroup';
import { PetMenuSubmenu } from './PetMenuSubmenu';
import { PackItemRow } from '../PetContextMenu.styles';
import type { MenuAnchorRect } from '../utils/menuPlacement';

/** 素材包选项 */
export interface PetPackOption {
  /** 包根目录名 */
  root: string;
  /** 展示名 */
  label: string;
}

/** 组件入参 */
export interface PetSubmenuLayerProps {
  /** 子菜单种类 */
  kind: 'more' | 'pack';
  /** 触发项锚点 */
  anchor: MenuAnchorRect;
  /** 第三方项 */
  thirdPartyItems: PetThirdMenuItem[];
  /** 素材包选项 */
  packOptions: PetPackOption[];
  /** 当前素材包 */
  activePackRoot: string;
  /** 第三方项点击 */
  onThirdClick: (event: React.MouseEvent<HTMLButtonElement>, item: PetThirdMenuItem) => void;
  /** 素材包选中 */
  onPackSelect: (event: React.MouseEvent<HTMLButtonElement>, packRoot: string) => void;
  /** 鼠标进入 */
  onMouseEnter: () => void;
  /** 鼠标离开 */
  onMouseLeave: () => void;
}

/** 飞出子菜单内容 */
export const PetSubmenuLayer: React.FC<PetSubmenuLayerProps> = ({
  kind,
  anchor,
  thirdPartyItems,
  packOptions,
  activePackRoot,
  onThirdClick,
  onPackSelect,
  onMouseEnter,
  onMouseLeave,
}) => {
  if (kind === 'more') {
    if (thirdPartyItems.length === 0) {
      return null;
    }
    return (
      <PetMenuSubmenu anchor={anchor} onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}>
        <PetThirdMenuGroup items={thirdPartyItems} onItemSelect={onThirdClick} />
      </PetMenuSubmenu>
    );
  }
  if (packOptions.length === 0) {
    return null;
  }
  return (
    <PetMenuSubmenu anchor={anchor} onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}>
      {packOptions.map((option) => (
        <PackItemRow
          key={option.root}
          type="button"
          $active={option.root === activePackRoot}
          onClick={(event) => onPackSelect(event, option.root)}
        >
          {option.root === activePackRoot ? `✓ ${option.label}` : option.label}
        </PackItemRow>
      ))}
    </PetMenuSubmenu>
  );
};
