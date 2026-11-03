import React, { useCallback, useEffect, useRef } from 'react';
import styled from 'styled-components';

/** 菜单项动作 id */
export type PetMenuItemId =
  | 'board'
  | 'tasks'
  | 'voice'
  | 'voiceAnnounce'
  | 'feed'
  | 'settings'
  | 'skin'
  | 'hide'
  | 'quit'
  | 'weather'
  | 'balance';

/** 菜单项定义 */
export type PetMenuItem = {
  /** 动作 id */
  id: PetMenuItemId;
  /** 展示文案 */
  label: string;
  /** 置灰（不可点） */
  disabled?: boolean;
  /** 分组分隔线（该项之前插入） */
  separatedBefore?: boolean;
};

/** 组件入参 */
export type PetContextMenuProps = {
  /** 屏幕坐标（窗口内视口坐标） */
  x: number;
  y: number;
  /** 菜单项列表 */
  items: PetMenuItem[];
  /** 菜单项点击回调 */
  onSelect: (id: PetMenuItemId) => void;
  /** 关闭请求回调（点击外部/Escape/项选中） */
  onClose: () => void;
};

/** 菜单浮层（覆盖窗口接收外部点击关闭；no-drag 覆盖根容器 drag 继承） */
const MenuOverlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 900;
  -webkit-app-region: no-drag;
`;

/** 菜单面板 */
const MenuPanel = styled.div<{ $x: number; $y: number }>`
  position: fixed;
  left: ${({ $x }) => $x}px;
  top: ${({ $y }) => $y}px;
  min-width: 148px;
  padding: 6px;
  border-radius: 12px;
  background: rgba(24, 26, 32, 0.96);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.38);
  z-index: 901;
  -webkit-app-region: no-drag;
`;

/** 菜单项行 */
const MenuItemRow = styled.button<{ $danger?: boolean }>`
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

/** 分隔线 */
const MenuDivider = styled.div`
  height: 1px;
  margin: 5px 8px;
  background: rgba(255, 255, 255, 0.1);
`;

/** 桌宠右键菜单（固定定位浮层；外部点击/Escape 关闭） */
export const PetContextMenu: React.FC<PetContextMenuProps> = ({
  x,
  y,
  items,
  onSelect,
  onClose,
}) => {
  /** 面板引用（视口越界翻转） */
  const panelRef = useRef<HTMLDivElement>(null);

  /** 外部点击关闭 */
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent): void => {
      if (panelRef.current?.contains(event.target as Node)) {
        return;
      }
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [onClose]);

  /** 视口越界时向内翻转（菜单整体尺寸测量一次即可） */
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) {
      return;
    }
    const rect = panel.getBoundingClientRect();
    const overflowX = x + rect.width - window.innerWidth;
    const overflowY = y + rect.height - window.innerHeight;
    if (overflowX > 0) {
      panel.style.left = `${Math.max(0, x - rect.width)}px`;
    }
    if (overflowY > 0) {
      panel.style.top = `${Math.max(0, y - rect.height)}px`;
    }
  }, [x, y]);

  /** 菜单项点击（冒泡自 overlay，无需 stopPropagation） */
  const handleClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>, id: PetMenuItemId) => {
      event.preventDefault();
      event.stopPropagation();
      onSelect(id);
      onClose();
    },
    [onSelect, onClose],
  );

  return (
    <MenuOverlay onPointerDown={onClose}>
      <MenuPanel
        ref={panelRef}
        $x={x}
        $y={y}
        onPointerDown={(e) => e.stopPropagation()}
        data-pet-hit
      >
        {items.map((item) => (
          <React.Fragment key={item.id}>
            {item.separatedBefore && <MenuDivider />}
            <MenuItemRow
              type="button"
              disabled={item.disabled}
              $danger={item.id === 'quit'}
              onClick={(e) => handleClick(e, item.id)}
            >
              {item.label}
            </MenuItemRow>
          </React.Fragment>
        ))}
      </MenuPanel>
    </MenuOverlay>
  );
};
