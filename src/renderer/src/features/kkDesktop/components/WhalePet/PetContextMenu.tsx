import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import {
  isPetMenuActionId,
  mergePetMenuItems,
  PET_MENU_ACTION_EVENT,
  PET_MENU_CLICK_CHANNEL,
  type PetMenuActionDetail,
  type PetMenuClickPayload,
  type PetMenuItemId,
  type PetMenuItem,
  type PetThirdMenuItem,
} from './petMenuModel';
import { PetThirdMenuGroup } from './components/PetThirdMenuGroup';

// info 菜单项类型自契约模型再导出（既有消费方从本文件导入不受影响）
export type { PetMenuItem, PetMenuItemId };

/** 素材包切换选项（「切换皮肤」子菜单数据源） */
export type PetPackOption = {
  /** 包根目录名（实例 packRoot 写入值） */
  root: string;
  /** 展示名 */
  label: string;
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
  /** 第三方菜单项列表（pet:menu-items 推送负载；空则不渲染「更多」） */
  thirdPartyItems?: PetThirdMenuItem[];
  /** 触发实例 id（第三方点击上报与动作事件负载携带） */
  petId?: string;
  /** 宿主是否睡觉中（「睡觉/起来」文案切换；缺省醒着） */
  sleeping?: boolean;
  /** 可选素材包列表（非空时渲染「切换皮肤」子菜单；选中回调 onSelectPack） */
  packOptions?: PetPackOption[];
  /** 当前实例已选素材包 root（子菜单选中态标记） */
  activePackRoot?: string;
  /** 素材包选中回调（root；内置 main 亦经此回调） */
  onSelectPack?: (packRoot: string) => void;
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
  packOptions = [],
  activePackRoot = '',
  onSelectPack,
}) => {
  /** 面板引用（视口越界翻转） */
  const panelRef = useRef<HTMLDivElement>(null);
  /** 「更多」子菜单展开态（菜单关闭由父级卸载复位） */
  const [moreOpen, setMoreOpen] = useState(false);
  /** 「切换皮肤」子菜单展开态 */
  const [packOpen, setPackOpen] = useState(false);

  /** 菜单合并视图（占位天气/余额解除置灰 + 扩展区块注入 + 更多占位，纯函数输出） */
  const mergedItems = useMemo(
    () => mergePetMenuItems(items, sleeping, thirdPartyItems.length > 0),
    [items, sleeping, thirdPartyItems],
  );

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
      if (isPetMenuActionId(id)) {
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

  /** 「切换皮肤」入口点击（展开素材包子菜单；互斥收起「更多」） */
  const handlePackClick = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setPackOpen((prev) => !prev);
    setMoreOpen(false);
  }, []);

  /** 素材包选项点击（写入实例 packRoot 后关闭菜单） */
  const handlePackSelect = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>, packRoot: string) => {
      event.preventDefault();
      event.stopPropagation();
      onSelectPack?.(packRoot);
      onClose();
    },
    [onSelectPack, onClose],
  );

  /** 素材包子菜单视图（非空才渲染入口；主菜单行内插入） */
  const packBlock = packOptions.length > 0 && onSelectPack ? (
    <>
      <MenuItemRow type="button" onClick={handlePackClick}>
        切换皮肤{packOpen ? ' ▾' : ' ▸'}
      </MenuItemRow>
      {packOpen && (
        <>
          {packOptions.map((option) => (
            <MenuItemRow
              key={option.root}
              type="button"
              onClick={(e) => handlePackSelect(e, option.root)}
              style={{ paddingLeft: 22, opacity: option.root === activePackRoot ? 1 : 0.72 }}
            >
              {option.root === activePackRoot ? `✓ ${option.label}` : option.label}
            </MenuItemRow>
          ))}
        </>
      )}
    </>
  ) : null;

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
              moreOpen ? (
                <PetThirdMenuGroup items={thirdPartyItems} onItemSelect={handleThirdClick} />
              ) : (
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
            {/* 「切换皮肤」子菜单：紧跟形态切换项之后原位插入 */}
            {item.id === 'skin' && packBlock}
          </React.Fragment>
        ))}
      </MenuPanel>
    </MenuOverlay>
  );
};
