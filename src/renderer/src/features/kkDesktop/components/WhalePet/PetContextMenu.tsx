import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { PetSubmenuLayer, type PetPackOption } from './components/PetSubmenuLayer';
import { PetRootMenuItems } from './components/PetRootMenuItems';
import { computeRootMenuPosition, type MenuAnchorRect } from './utils/menuPlacement';
import { MenuOverlay, MenuPanel } from './PetContextMenu.styles';

// info 菜单项类型自契约模型再导出（既有消费方从本文件导入不受影响）
export type { PetMenuItem, PetMenuItemId };
export type { PetPackOption };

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

/** 子菜单类型 */
type SubmenuKind = 'more' | 'pack';

/** 当前展开的子菜单 */
type SubmenuState = {
  /** 子菜单种类 */
  kind: SubmenuKind;
  /** 触发项实测矩形 */
  anchor: MenuAnchorRect;
};

/** 获取元素实测矩形（子菜单锚点） */
const readAnchor = (element: HTMLElement): MenuAnchorRect => {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
};

/** 桌宠右键菜单（主菜单有界 + 飞出子菜单避让；外部点击/Escape 关闭） */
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
  /** 主面板引用（实测尺寸后避让） */
  const panelRef = useRef<HTMLDivElement>(null);
  /** 子菜单延迟关闭定时器 */
  const closeTimerRef = useRef<number | null>(null);
  /** 当前展开的子菜单 */
  const [submenu, setSubmenu] = useState<SubmenuState | null>(null);
  /** 主菜单避让落点 */
  const [rootPosition, setRootPosition] = useState(() => ({
    left: x,
    top: y,
    maxHeight: window.innerHeight - 16,
  }));

  /** 菜单合并视图（占位天气/余额解除置灰 + 扩展区块注入 + 更多占位，纯函数输出） */
  const mergedItems = useMemo(
    () => mergePetMenuItems(items, sleeping, thirdPartyItems.length > 0),
    [items, sleeping, thirdPartyItems],
  );

  /** 主菜单实测后按视口避让（点击点越界向内翻转/限高） */
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) {
      return;
    }
    const rect = panel.getBoundingClientRect();
    setRootPosition(
      computeRootMenuPosition({
        x,
        y,
        width: rect.width,
        height: rect.height,
        viewport: { width: window.innerWidth, height: window.innerHeight },
      }),
    );
  }, [x, y, mergedItems]);

  /** 取消子菜单延迟关闭 */
  const cancelSubmenuClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  /** 安排子菜单延迟关闭（给鼠标移入飞出层留出时间） */
  const scheduleSubmenuClose = useCallback(() => {
    cancelSubmenuClose();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setSubmenu(null);
    }, 140);
  }, [cancelSubmenuClose]);

  /** 打开子菜单（记录触发项锚点） */
  const openSubmenu = useCallback(
    (kind: SubmenuKind, element: HTMLElement) => {
      cancelSubmenuClose();
      setSubmenu({ kind, anchor: readAnchor(element) });
    },
    [cancelSubmenuClose],
  );

  /** Escape 关闭（外部点击由遮罩接管） */
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      cancelSubmenuClose();
    };
  }, [onClose, cancelSubmenuClose]);

  /** 菜单项点击（扩展动作附带 pet-menu:action 事件供消费路由分发） */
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

  /** 第三方项点击上报（pet:menu-click 负载 owner/label/petId） */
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

  return (
    <MenuOverlay onPointerDown={onClose}>
      <MenuPanel
        ref={panelRef}
        $left={rootPosition.left}
        $top={rootPosition.top}
        $maxHeight={rootPosition.maxHeight}
        data-pet-hit
        onPointerDown={(event) => event.stopPropagation()}
        onMouseEnter={cancelSubmenuClose}
        onMouseLeave={scheduleSubmenuClose}
      >
        <PetRootMenuItems
          items={mergedItems}
          packOptions={packOptions}
          packSelectable={Boolean(onSelectPack)}
          onOpenSubmenu={openSubmenu}
          onSelectItem={handleClick}
        />
      </MenuPanel>
      {submenu && (
        <PetSubmenuLayer
          kind={submenu.kind}
          anchor={submenu.anchor}
          thirdPartyItems={thirdPartyItems}
          packOptions={packOptions}
          activePackRoot={activePackRoot}
          onThirdClick={handleThirdClick}
          onPackSelect={handlePackSelect}
          onMouseEnter={cancelSubmenuClose}
          onMouseLeave={scheduleSubmenuClose}
        />
      )}
    </MenuOverlay>
  );
};
