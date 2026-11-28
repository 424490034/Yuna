import React, { useMemo } from 'react';
import styled from 'styled-components';
import { groupThirdMenuItems, type PetThirdMenuItem } from '../petMenuModel';

/** 「更多」子菜单入参 */
export type PetThirdMenuGroupProps = {
  /** 第三方菜单项列表（pet:menu-items 推送负载） */
  items: PetThirdMenuItem[];
  /** 第三方项点击上报回调（pet:menu-click 负载构建由宿主完成） */
  onItemSelect: (event: React.MouseEvent<HTMLButtonElement>, item: PetThirdMenuItem) => void;
};

/** 菜单项行（与主菜单行视觉一致） */
const MenuItemRow = styled.button`
  display: flex;
  align-items: center;
  width: 100%;
  padding: 7px 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: #e8eaf0;
  font-size: 13px;
  text-align: left;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.08);
  }

  &:disabled {
    color: #7a7f8a;
    cursor: not-allowed;
  }
`;

/** 分组标题行（owner 分组标题，非交互标签；弱化前景走主题令牌） */
const MenuGroupLabel = styled.div`
  padding: 7px 10px 3px;
  color: var(--void-fg-3);
  font-size: 12px;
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
