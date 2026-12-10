import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MacMenuItem, useContextMenu } from '../../providers';
import { useWacosReducedMotion } from '../../hooks/useWacosReducedMotion';
import { useMacContextAction } from '../../hooks/useMacContextAction';
import { ComponentPanel } from './ComponentPanel';
import { MacContextMenuRowHeight, MenuContent } from './styles';
import { MacMenuItemRect } from './types';
import { CaretRightOutlined } from '@ant-design/icons';

// info 获取元素矩形信息
const getElementRect = (element: HTMLElement): MacMenuItemRect => {
  const rect = element.getBoundingClientRect();

  return {
    left: rect.left,
    right: rect.right,
    top: rect.top,
    bottom: rect.bottom,
  };
};

// info 计算菜单内容高度（行高 24 + 分隔线 11 + pad_y 5×2，WacOS Tahoe 度量）
const getMenuHeight = (menuItems: MacMenuItem[]): number => {
  return menuItems.reduce(
    (total, item) => total + (item.type === 'hr' ? 11 : 26),
    10,
  );
};

// info 菜单项身份：优先稳定 key，其次动作/文案
const getMenuItemIdentity = (item: MacMenuItem): string =>
  item.key ?? item.action ?? item.label;

// info 菜单安全边距
const MenuSafeMargin = 8;

// info 菜单底部安全距离
const MenuBottomSafeGap = 100;

// info 将菜单坐标收敛在屏幕内
const getBoundedMenuPosition = (params: {
  x: number;
  y: number;
  width: number;
  height: number;
  bottomGap?: number;
}) => {
  const safeBottom = window.innerHeight - (params.bottomGap ?? MenuBottomSafeGap);
  const maxTop = Math.max(MenuSafeMargin, safeBottom - params.height);
  const left = Math.min(
    Math.max(params.x, MenuSafeMargin),
    Math.max(MenuSafeMargin, window.innerWidth - params.width - MenuSafeMargin),
  );
  const top = Math.min(Math.max(params.y, MenuSafeMargin), maxTop);
  const maxHeight = Math.max(MacContextMenuRowHeight, safeBottom - top);

  return { left, top, maxHeight };
};

// info 递归子菜单层级参数
type SubMenuLayerProps = {
  item: MacMenuItem;
  anchor: MacMenuItemRect;
  width: number;
  onItemClick: (item: MacMenuItem, element?: HTMLElement) => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onContextMenu: (event: React.MouseEvent<HTMLDivElement>) => void;
};

// info 递归子菜单层级组件：每层自管理定位与下一层展开状态，支持三级及以上
const SubMenuLayer = ({
  item,
  anchor,
  width,
  onItemClick,
  onMouseEnter,
  onMouseLeave,
  onContextMenu,
}: SubMenuLayerProps) => {
  const [activeItem, setActiveItem] = useState<MacMenuItem | null>(null);
  const [activeAnchor, setActiveAnchor] = useState<MacMenuItemRect | null>(null);
  const [measuredTop, setMeasuredTop] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // info 父级子项数据刷新后同步当前展开的三级菜单，避免停留在旧对象
  useEffect(() => {
    if (!activeItem) return;

    const next = item.children?.find(
      (child) =>
        getMenuItemIdentity(child) === getMenuItemIdentity(activeItem),
    );
    if (!next) {
      setActiveItem(null);
      setActiveAnchor(null);
      return;
    }
    if (next !== activeItem) {
      setActiveItem(next);
    }
  }, [activeItem, item.children]);

  // info 当前层定位：优先右侧展开，空间不足时左侧
  const position = useMemo(() => {
    if (!anchor) return null;

    const height = item.maxHeight ?? getMenuHeight(item.children ?? []);
    const canOpenRight =
      anchor.right + width + MenuSafeMargin <= window.innerWidth;
    const x = canOpenRight ? anchor.right + 4 : anchor.left - width - 4;
    const pos = getBoundedMenuPosition({ x, y: anchor.top, width, height });

    return { ...pos, maxHeight: item.maxHeight };
  }, [anchor, item.maxHeight, item.children, width]);

  // info 根据实际渲染高度修正顶部，避免溢出屏幕底部
  useLayoutEffect(() => {
    if (!position || !menuRef.current) return;

    const rect = menuRef.current.getBoundingClientRect();
    const safeBottom = window.innerHeight - MenuBottomSafeGap;
    const nextTop = Math.max(
      MenuSafeMargin,
      Math.min(position.top, safeBottom - rect.height),
    );
    setMeasuredTop((currentTop) => (currentTop === nextTop ? currentTop : nextTop));
  }, [position, item]);

  if (!position) return null;

  return (
    <>
      <MenuContent
        ref={menuRef}
        $left={position.left}
        $top={measuredTop ?? position.top}
        $width={width}
        $maxHeight={item.maxHeight}
        $zIndex={10001}
        data-macos-context-menu
        onContextMenu={onContextMenu}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
      >
        {item.children?.map((child, index) => {
          const key = child.key ?? `${child.action ?? child.label}-${index}`;

          if (child.type === 'hr') {
            return <div key={key} className="menuhr" />;
          }

          return (
            <button
              key={key}
              type="button"
              className={`menuopt${
                activeItem &&
                getMenuItemIdentity(child) === getMenuItemIdentity(activeItem)
                  ? ' menuopt-open'
                  : ''
              }`}
              disabled={child.disabled}
              data-macos-context-menu
              onMouseEnter={(event) => {
                if (child.children?.length) {
                  setActiveItem(child);
                  setActiveAnchor(getElementRect(event.currentTarget));
                } else {
                  setActiveItem(null);
                  setActiveAnchor(null);
                }
              }}
              onClick={(event) => onItemClick(child, event.currentTarget)}
            >
              <span className="ckopt">{child.checked ? '✓' : ''}</span>
              <span className="nopt">{child.label}</span>
              {child.children?.length ? (
                <CaretRightOutlined className="sub-arrow" />
              ) : null}
            </button>
          );
        })}
      </MenuContent>
      {activeItem && activeAnchor ? (
        <SubMenuLayer
          key={`${activeItem.key ?? activeItem.action ?? activeItem.label}-${activeAnchor.top}`}
          item={activeItem}
          anchor={activeAnchor}
          width={width}
          onItemClick={onItemClick}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
          onContextMenu={onContextMenu}
        />
      ) : null}
    </>
  );
};

// info 统一右键菜单组件
export const MacContextMenu = () => {
  const { visible, closing, lastClick, items, hide, config, animKey, actionHandler } =
    useContextMenu();
  // info reduce-motion：菜单关闭淡出跳过（menus.rs:567 fade skipped）
  const shouldReduceMotion = useWacosReducedMotion();
  const { handleAction } = useMacContextAction();
  const [componentItem, setComponentItem] = useState<MacMenuItem | null>(null);
  const [componentAnchor, setComponentAnchor] =
    useState<MacMenuItemRect | null>(null);
  const [subMenuItem, setSubMenuItem] = useState<MacMenuItem | null>(null);
  const [subMenuAnchor, setSubMenuAnchor] = useState<MacMenuItemRect | null>(
    null,
  );
  const [measuredMenuTop, setMeasuredMenuTop] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const closeSubMenuTimerRef = useRef<number | null>(null);
  // info WacOS 打开后 500ms 防误点（ctxmenu.rs:1707-1713）：
  // 打开时刻 + 打开位置；500ms 内、位移 ≤3px 的松开被忽略
  const openedAtRef = useRef<number>(0);
  const openedAtPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  useEffect(() => {
    if (!visible) return;
    openedAtRef.current = Date.now();
    openedAtPosRef.current = { x: lastClick?.x ?? 0, y: lastClick?.y ?? 0 };
  }, [visible, animKey, lastClick?.x, lastClick?.y]);

  // info WacOS 菜单项点击 blink（ctxmenu.rs:2034-2048）：
  // 选中行 50ms 灭 + 50ms 亮闪一次再执行；返回 blink Promise 供 handleClick 等待
  const blinkItem = useCallback((element?: HTMLElement) => {
    if (!element) return Promise.resolve();
    element.classList.add('menuopt-blink');
    return new Promise<void>((resolve) => {
      window.setTimeout(() => {
        element.classList.remove('menuopt-blink');
        resolve();
      }, 100);
    });
  }, []);

  // info 防误点判定：菜单打开 500ms 内、指针位移 ≤3px 的点击吞掉
  const shouldSuppressClick = useCallback((event: React.MouseEvent) => {
    if (Date.now() - openedAtRef.current > 500) return false;
    const dx = event.clientX - openedAtPosRef.current.x;
    const dy = event.clientY - openedAtPosRef.current.y;
    return Math.hypot(dx, dy) <= 3;
  }, []);

  // info 菜单数据异步刷新后同步当前二级菜单，避免编码 CLI 占位内容停留在旧对象
  useEffect(() => {
    if (!subMenuItem) return;

    const next = items.find(
      (item) => getMenuItemIdentity(item) === getMenuItemIdentity(subMenuItem),
    );
    if (!next) {
      setSubMenuItem(null);
      setSubMenuAnchor(null);
      return;
    }
    if (next !== subMenuItem) {
      setSubMenuItem(next);
    }
  }, [items, subMenuItem]);

  // info 菜单定位坐标
  const menuPosition = useMemo(() => {
    if (!lastClick) return { left: 8, top: 8, maxHeight: config.maxHeight };

    const height = config.maxHeight ?? getMenuHeight(items);
    const position = getBoundedMenuPosition({
      x: lastClick.x,
      y: lastClick.y,
      width: config.width,
      height,
    });

    return {
      ...position,
      maxHeight: config.maxHeight,
    };
  }, [config.maxHeight, config.width, items, lastClick]);

  // info 菜单项点击处理
  const handleClick = useCallback(
    async (item: MacMenuItem, element?: HTMLElement) => {
      if (item.disabled || item.type === 'hr' || item.children?.length) return;

      // info WacOS：选中行 blink 一次后再执行（ctxmenu.rs:2034-2048）
      await blinkItem(element);

      const localResult = actionHandler ? await actionHandler(item) : 'ignore';

      if (localResult === 'handled' || localResult === 'close') {
        hide();
        return;
      }

      const result = await handleAction(item);

      if (result.type === 'component' && result.componentItem) {
        setComponentItem(result.componentItem);
        setComponentAnchor(element ? getElementRect(element) : null);
        return;
      }

      if (result.type === 'handled' || result.type === 'close') {
        hide();
      }
    },
    [actionHandler, blinkItem, handleAction, hide],
  );

  // info 根菜单点击吞咽：打开 500ms 内且位移 ≤3px 的点击忽略（ctxmenu.rs:1707-1713）
  const handleRootClickCapture = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (shouldSuppressClick(event)) {
        event.stopPropagation();
        event.preventDefault();
      }
    },
    [shouldSuppressClick],
  );

  // info 取消子菜单延迟关闭
  const cancelSubMenuClose = useCallback(() => {
    if (!closeSubMenuTimerRef.current) return;

    window.clearTimeout(closeSubMenuTimerRef.current);
    closeSubMenuTimerRef.current = null;
  }, []);

  // info 子菜单打开处理：WacOS 悬停 140ms 才展开（ctxmenu.rs:1698）
  const openSubMenuTimerRef = useRef<number | null>(null);
  const cancelOpenSubMenu = useCallback(() => {
    if (!openSubMenuTimerRef.current) return;
    window.clearTimeout(openSubMenuTimerRef.current);
    openSubMenuTimerRef.current = null;
  }, []);
  const handleSubMenuOpen = useCallback(
    (item: MacMenuItem, element: HTMLElement) => {
      if (!item.children?.length || item.disabled) return;

      cancelOpenSubMenu();
      cancelSubMenuClose();
      setComponentItem(null);
      setComponentAnchor(null);
      openSubMenuTimerRef.current = window.setTimeout(() => {
        openSubMenuTimerRef.current = null;
        setSubMenuItem(item);
        setSubMenuAnchor(getElementRect(element));
      }, 140);
    },
    [cancelOpenSubMenu, cancelSubMenuClose],
  );

  // info 子菜单关闭处理
  const handleSubMenuClose = useCallback(() => {
    cancelOpenSubMenu();
    cancelSubMenuClose();
    setSubMenuItem(null);
    setSubMenuAnchor(null);
  }, [cancelOpenSubMenu, cancelSubMenuClose]);

  // info 子菜单延迟关闭处理：离开父项 260ms 后收层（ctxmenu.rs:1700）
  const scheduleSubMenuClose = useCallback(() => {
    cancelSubMenuClose();
    closeSubMenuTimerRef.current = window.setTimeout(() => {
      setSubMenuItem(null);
      setSubMenuAnchor(null);
      closeSubMenuTimerRef.current = null;
    }, 260);
  }, [cancelSubMenuClose]);

  // info 阻断菜单内部右键事件触发外层菜单
  const handleContentContextMenu = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
    },
    [],
  );

  // info 重新打开菜单时清理旧面板
  useEffect(() => {
    cancelOpenSubMenu();
    cancelSubMenuClose();
    setComponentItem(null);
    setComponentAnchor(null);
    setSubMenuItem(null);
    setSubMenuAnchor(null);
    setMeasuredMenuTop(null);
  }, [animKey, cancelOpenSubMenu, cancelSubMenuClose, visible]);

  // info 根据实际渲染高度修正菜单顶部
  useLayoutEffect(() => {
    if (!visible || !menuRef.current) return;

    const rect = menuRef.current.getBoundingClientRect();
    const safeBottom = window.innerHeight - MenuBottomSafeGap;
    const nextTop = Math.max(MenuSafeMargin, Math.min(menuPosition.top, safeBottom - rect.height));
    setMeasuredMenuTop((currentTop) => (currentTop === nextTop ? currentTop : nextTop));
    // info 键盘导航：打开即聚焦菜单容器（ctxmenu.rs:1750-1810）
    menuRef.current.focus({ preventScroll: true });
  }, [menuPosition.top, visible, items]);

  useEffect(() => {
    return () => {
      cancelSubMenuClose();
      cancelOpenSubMenu();
    };
  }, [cancelSubMenuClose, cancelOpenSubMenu]);

  // info WacOS 键盘导航（ctxmenu.rs:1750-1810）：
  // ↑/↓ 跳过不可选项并循环；→/Enter/Space 打开子菜单（选中首个可选）；←/Esc 关闭当前层
  const handleMenuKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const menu = menuRef.current;
      if (!menu) return;
      const opts = [
        ...menu.querySelectorAll<HTMLButtonElement>('button.menuopt:not(:disabled)'),
      ];
      if (opts.length === 0) return;

      const active = document.activeElement as HTMLButtonElement | null;
      const idx = active && opts.includes(active) ? opts.indexOf(active) : -1;

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const dir = event.key === 'ArrowDown' ? 1 : -1;
        // 无焦点时 ↓ 到第一项、↑ 到最后一项；否则循环跳过禁用项
        const next =
          idx < 0
            ? opts[dir === 1 ? 0 : opts.length - 1]
            : opts[(idx + dir + opts.length) % opts.length];
        next?.focus();
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        const current = idx >= 0 ? active : null;
        if (current) {
          current.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        }
        return;
      }

      if (event.key === 'ArrowLeft' || event.key === 'Escape') {
        // Esc 由 Provider 全局处理关闭；← 在根菜单不动作、子菜单内由浏览器焦点返回
        if (event.key === 'ArrowLeft') event.preventDefault();
        return;
      }
    },
    [],
  );

  if (!visible || !lastClick) return null;

  return createPortal(
    <>
      <MenuContent
        ref={menuRef}
        $left={menuPosition.left}
        $top={measuredMenuTop ?? menuPosition.top}
        $width={config.width}
        $maxHeight={menuPosition.maxHeight}
        /* info WacOS 关闭淡出 160ms bezier(.3,0,.6,1)（ctxmenu.rs:156,2059-2096）；reduce-motion 跳过 */
        style={{
          opacity: closing ? 0 : 1,
          transition:
            closing && !shouldReduceMotion
              ? 'opacity 160ms cubic-bezier(0.3, 0, 0.6, 1)'
              : 'none',
          pointerEvents: closing ? 'none' : undefined,
        }}
        data-macos-context-menu
        tabIndex={-1}
        onKeyDown={handleMenuKeyDown}
        onContextMenu={handleContentContextMenu}
        onMouseLeave={scheduleSubMenuClose}
        onClickCapture={handleRootClickCapture}
      >
        {items.map((item, index) => {
          const key = item.key ?? `${item.action ?? item.label}-${index}`;

          if (item.type === 'hr') {
            return <div key={key} className="menuhr" />;
          }

          return (
            <button
              key={key}
              type="button"
              className={`menuopt${
                subMenuItem &&
                getMenuItemIdentity(item) === getMenuItemIdentity(subMenuItem)
                  ? ' menuopt-open'
                  : ''
              }`}
              disabled={item.disabled}
              data-macos-context-menu
              onMouseEnter={(event) => {
                if (item.children?.length) {
                  handleSubMenuOpen(item, event.currentTarget);
                  return;
                }

                handleSubMenuClose();
              }}
              onClick={(event) => handleClick(item, event.currentTarget)}
            >
              <span className="ckopt">{item.checked ? '✓' : ''}</span>
              <span className="nopt">{item.label}</span>
              {item.children?.length ? (
                <CaretRightOutlined className="sub-arrow" />
              ) : null}
            </button>
          );
        })}
      </MenuContent>
      {subMenuItem?.children?.length && subMenuAnchor ? (
        <SubMenuLayer
          key={subMenuItem.key ?? subMenuItem.action ?? subMenuItem.label}
          item={subMenuItem}
          anchor={subMenuAnchor}
          width={config.secwid}
          onItemClick={handleClick}
          onMouseEnter={cancelSubMenuClose}
          onMouseLeave={scheduleSubMenuClose}
          onContextMenu={handleContentContextMenu}
        />
      ) : null}
      <ComponentPanel
        item={componentItem}
        anchorRect={componentAnchor}
        width={config.secwid}
      />
    </>,
    document.body,
  );
};
