import { memo, useCallback } from 'react';
import { Menu } from 'antd';
import type { MenuProps } from 'antd';
import styled from 'styled-components';
import { Color } from '../../../../../../styles/Color';
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 右键菜单组件参数
export type CommonFilesContextMenuProps = {
  // info 菜单项配置
  items: MenuProps['items'];
  // info 菜单点击回调
  onClick: MenuProps['onClick'];
  // info 菜单显示位置（屏幕坐标）
  position: { x: number; y: number } | null;
  // info 关闭菜单回调
  onClose: () => void;
};

// info 常用文件右键菜单（定位到点击坐标，点击外部或菜单项后自动关闭）
export const CommonFilesContextMenu = memo(function CommonFilesContextMenu({
  items,
  onClick,
  position,
  onClose,
}: CommonFilesContextMenuProps) {
  // info 菜单项点击后关闭菜单
  const handleMenuClick = useCallback<NonNullable<MenuProps['onClick']>>(
    (info) => {
      onClick?.(info);
      onClose();
    },
    [onClick, onClose],
  );

  // info 点击遮罩或右键遮罩时关闭菜单
  const handleBackdropClick = useCallback(() => {
    onClose();
  }, [onClose]);

  // info 阻止菜单容器上的右键事件冒泡，避免再次触发外部右键逻辑
  const handleMenuContainerContextMenu = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
    },
    [],
  );

  // info 无位置或无菜单项时不渲染
  if (!position || !items?.length) return null;

  return (
    <Backdrop onClick={handleBackdropClick} onContextMenu={handleBackdropClick}>
      <MenuContainer
        style={{ left: position.x, top: position.y }}
        onClick={(event) => event.stopPropagation()}
        onContextMenu={handleMenuContainerContextMenu}
      >
        <Menu items={items} onClick={handleMenuClick} />
      </MenuContainer>
    </Backdrop>
  );
});

// info 全屏透明遮罩（捕获外部点击以关闭菜单）
const Backdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 9998;
`;

// info 菜单定位容器
const MenuContainer = styled.div`
  position: fixed;
  z-index: 9999;
  min-width: 160px;
  border-radius: 10px;
  overflow: hidden;
  background: ${Color.White};
  box-shadow:
    0 8px 24px rgba(0, 0, 0, 0.16),
    0 2px 8px rgba(0, 0, 0, 0.08);
  font-weight: ${FontWeight.Regular};

  .ant-menu {
    border-inline-end: none !important;
  }
`;
