import { memo, useCallback } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import type { SettingsNavItem, SettingsSectionKey } from './types';

// info 设置侧边栏属性
interface SettingsSidebarProps {
  // info 导航项列表
  items: SettingsNavItem[];
  // info 当前激活分区
  activeKey: SettingsSectionKey;
  // info 分区变更
  onActiveKeyChange: (key: SettingsSectionKey) => void;
}

// info 设置侧边栏组件
export const SettingsSidebar = memo<SettingsSidebarProps>(({
  items,
  activeKey,
  onActiveKeyChange,
}) => {
  // info 点击导航项
  const handleItemClick = useCallback(
    (item: SettingsNavItem) => () => {
      onActiveKeyChange(item.key);
    },
    [onActiveKeyChange],
  );

  return (
    <SidebarWrapper>
      <SidebarTitle>设置</SidebarTitle>
      <NavList>
        {items.map((item) => (
          <NavButton
            $active={item.key === activeKey}
            key={item.label}
            onClick={handleItemClick(item)}
            type="button"
          >
            {item.label}
          </NavButton>
        ))}
      </NavList>
    </SidebarWrapper>
  );
});

SettingsSidebar.displayName = 'SettingsSidebar';

// info 侧边栏容器
const SidebarWrapper = styled.aside`
  width: 280px;
  flex-shrink: 0;
  padding: 28px 12px 24px 24px;
  background: ${Color.BackgroundSecondary};
  border-right: 1px solid ${Color.BorderColor};
`;

// info 侧边栏标题
const SidebarTitle = styled.div`
  margin: 0 12px 18px;
  color: ${Color.BookmarkDrawerTextPrimary};
  font-size: ${FontSize.XLarge};
`;

// info 导航列表
const NavList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

// info 导航按钮
const NavButton = styled.button<{ $active: boolean }>`
  height: 40px;
  border: none;
  border-radius: 20px;
  padding: 0 16px;
  text-align: left;
  color: ${Color.BookmarkDrawerTextPrimary};
  background: ${(props) => (props.$active ? '#dbe8ff' : 'transparent')};
  font-size: ${FontSize.Medium};
  cursor: pointer;

  &:hover {
    background: ${Color.BookmarkDrawerHoverBackground};
  }
`;
