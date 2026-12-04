import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { MenuItemRow } from '../PetContextMenu.styles';
import { groupThirdMenuItems, type PetThirdMenuItem } from '../petMenuModel';

/** 「更多」子菜单入参 */
export type PetThirdMenuGroupProps = {
  /** 第三方菜单项列表（pet:menu-items 推送负载） */
  items: PetThirdMenuItem[];
  /** 第三方项点击上报回调（pet:menu-click 负载构建由宿主完成） */
  onItemSelect: (event: React.MouseEvent<HTMLButtonElement>, item: PetThirdMenuItem) => void;
};

/** 分组标题行（owner 分组标题，非交互标签） */
const MenuGroupLabel = styled.div`
  padding: 8px 10px 4px;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.SemiBold};
  cursor: default;
`;

/** 「更多」子菜单（第三方项渲染：label 唯一平铺 / 重名按 owner 分组；点击均上报） */
export const PetThirdMenuGroup: React.FC<PetThirdMenuGroupProps> = ({ items, onItemSelect }) => {
  /** 收纳视图（唯一 label 平铺 / 重名按 owner 分组，纯函数输出） */
  const thirdView = useMemo(() => groupThirdMenuItems(items), [items]);

  if (thirdView.mode === 'flat') {
    return (
      <>
        {thirdView.entries.map((entry) => (
          <MenuItemRow
            key={`${entry.owner}:${entry.label}`}
            type="button"
            onClick={(e) => onItemSelect(e, entry)}
          >
            {entry.label}
          </MenuItemRow>
        ))}
      </>
    );
  }
  return (
    <>
      {thirdView.groups.map((group) => (
        <React.Fragment key={group.owner}>
          <MenuGroupLabel>{group.owner}</MenuGroupLabel>
          {group.items.map((entry) => (
            <MenuItemRow
              key={`${entry.owner}:${entry.label}`}
              type="button"
              onClick={(e) => onItemSelect(e, entry)}
            >
              {entry.label}
            </MenuItemRow>
          ))}
        </React.Fragment>
      ))}
    </>
  );
};
