import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import {
  groupThirdMenuItems,
  mergePetMenuItems,
  PET_MENU_ACTION_EVENT,
  PET_MENU_ACTION_IDS,
  PET_MENU_CLICK_CHANNEL,
  type PetMenuActionDetail,
  type PetMenuClickPayload,
  type PetMenuItemId,
  type PetMenuItem,
  type PetThirdMenuItem,
} from './petMenuModel';

// info 菜单项类型自契约模型再导出（既有消费方从本文件导入不受影响）
export type { PetMenuItem, PetMenuItemId };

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
  /** 第三方菜单项列表（pet:menu-items 推送负载；空则不渲染「更多」） */
  thirdPartyItems?: PetThirdMenuItem[];
  /** 触发实例 id（第三方点击上报与动作事件负载携带） */
  petId?: string;
  /** 宿主是否睡觉中（「睡觉/起来」文案切换；缺省醒着） */
  sleeping?: boolean;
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

/** 分组标题行（「更多」内 owner 分组标题，非交互标签） */
const MenuGroupLabel = styled.div`
  padding: 7px 10px 3px;
  color: #9aa0ad;
  font-size: 12px;
  cursor: default;
`;

/** 桌宠右键菜单（固定定位浮层；外部点击/Escape 关闭；第三方项收「更多」子菜单） */
export const PetContextMenu: React.FC<PetContextMenuProps> = ({
  x,
  y,
  items,
  onSelect,
  onClose,
  thirdPartyItems = [],
  petId = 'main',
  sleeping = false,
}) => {
  /** 面板引用（视口越界翻转） */
  const panelRef = useRef<HTMLDivElement>(null);
  /** 「更多」子菜单展开态（菜单关闭由父级卸载复位） */
  const [moreOpen, setMoreOpen] = useState(false);

  /** 菜单合并视图（占位天气/余额解除置灰 + 扩展区块注入 + 更多占位，纯函数输出） */
  const mergedItems = useMemo(
    () => mergePetMenuItems(items, sleeping, thirdPartyItems.length > 0),
    [items, sleeping, thirdPartyItems],
  );

  /** 第三方「更多」收纳视图（唯一 label 平铺/重名 owner 分组，纯函数输出） */
  const thirdView = useMemo(() => groupThirdMenuItems(thirdPartyItems), [thirdPartyItems]);

  /** 外部点击/Escape 关闭 */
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

  /** 菜单项点击（冒泡自 overlay；扩展动作附带 pet-menu:action 事件供消费路由分发） */
  const handleClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>, id: PetMenuItemId) => {
      event.preventDefault();
      event.stopPropagation();
      if (PET_MENU_ACTION_IDS.has(id)) {
        /** 动作事件负载 */
        const detail: PetMenuActionDetail = { action: id, petId };
        window.dispatchEvent(new CustomEvent<PetMenuActionDetail>(PET_MENU_ACTION_EVENT, { detail }));
      }
      onSelect(id);
      onClose();
    },
    [onSelect, onClose, petId],
  );

  /** 第三方项点击上报（pet:menu-click 负载 owner/label/petId；主进程 Task 17 消费） */
  const handleThirdClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>, item: PetThirdMenuItem) => {
      event.preventDefault();
      event.stopPropagation();
      /** 上报负载 */
      const payload: PetMenuClickPayload = { owner: item.owner, label: item.label, petId };
      window.electron?.ipcRenderer.sendMessage(PET_MENU_CLICK_CHANNEL, [payload]);
      onClose();
    },
    [onClose, petId],
  );

  /** 「更多」入口点击（展开子菜单；stopPropagation 防触发外部点击关闭） */
  const handleMoreClick = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setMoreOpen(true);
  }, []);

  /** 「更多」展开后的第三方子菜单节点（平铺或 owner 分组；点击均上报） */
  const thirdContent = useMemo(() => {
    if (thirdView.mode === 'flat') {
      return thirdView.entries.map((entry) => (
        <MenuItemRow
          key={`${entry.owner}:${entry.label}`}
          type="button"
          onClick={(e) => handleThirdClick(e, entry)}
        >
          {entry.label}
        </MenuItemRow>
      ));
    }
    return thirdView.groups.map((group) => (
      <React.Fragment key={group.owner}>
        <MenuGroupLabel>{group.owner}</MenuGroupLabel>
        {group.items.map((entry) => (
          <MenuItemRow
            key={`${entry.owner}:${entry.label}`}
            type="button"
            onClick={(e) => handleThirdClick(e, entry)}
          >
            {entry.label}
          </MenuItemRow>
        ))}
      </React.Fragment>
    ));
  }, [thirdView, handleThirdClick]);

  return (
    <MenuOverlay onPointerDown={onClose}>
      <MenuPanel
        ref={panelRef}
        $x={x}
        $y={y}
        onPointerDown={(e) => e.stopPropagation()}
        data-pet-hit
      >
        {mergedItems.map((item) => (
          <React.Fragment key={item.id}>
            {item.separatedBefore && <MenuDivider />}
            {item.id === 'more' ? (
              // 「更多」入口：默认收起，展开后原位渲染第三方子菜单
              moreOpen ? thirdContent : (
                <MenuItemRow type="button" onClick={handleMoreClick}>
                  更多
                </MenuItemRow>
              )
            ) : (
              <MenuItemRow
                type="button"
                disabled={item.disabled}
                $danger={item.id === 'quit'}
                onClick={(e) => handleClick(e, item.id)}
              >
                {item.label}
              </MenuItemRow>
            )}
          </React.Fragment>
        ))}
      </MenuPanel>
    </MenuOverlay>
  );
};
