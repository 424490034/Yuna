/** DSH 上下文菜单的递归面板；复用 IDE 资源管理器菜单的视觉与定位。 */
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

import type { DshMenuActionView } from '../../extensions/dshRuntime/dshContextMenuService';
import { computePopoverLayout, computeSubmenuLayout, type PopoverLayout } from '../../../../../../agent-chat/src/components/sidebar/scm/popoverLayout';

/** 菜单动作的宿主展示投影。 */
export interface DshContextMenuItem {
  readonly key: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly danger?: boolean;
  readonly separatorBefore?: boolean;
  readonly shortcut?: ReactNode;
  readonly shortcutAria?: string;
  readonly customIcon?: ReactNode;
  readonly onClick?: () => void;
  readonly children?: readonly DshContextMenuItem[];
}

interface PanelProps {
  readonly items: readonly DshContextMenuItem[];
  readonly footerItems?: readonly DshContextMenuItem[];
  readonly content?: ReactNode;
  readonly level: number;
  readonly zIndex: number;
  readonly anchor?: DOMRect;
  readonly anchorPoint?: { readonly x: number; readonly y: number };
  readonly exiting?: 'replace' | 'dismiss' | null;
  readonly menuId?: string;
  readonly focusOnMount?: boolean;
  readonly preserveLeadingSeparator?: boolean;
  readonly onClose: () => void;
  readonly onBack?: () => void;
}

/** 将动作视图转换为递归的宿主菜单项。 */
export function toDshContextMenuItems(
  actions: readonly DshMenuActionView[],
  decorate: (action: DshMenuActionView) => Pick<DshContextMenuItem, 'customIcon' | 'shortcut' | 'shortcutAria'>,
  select: (id: string) => void,
): DshContextMenuItem[] {
  return actions.map((action) => ({
    key: action.id,
    label: action.label,
    disabled: action.disabled,
    danger: action.danger,
    separatorBefore: action.separatorBefore,
    ...decorate(action),
    ...(action.children === undefined
      ? { onClick: () => select(action.id) }
      : { children: toDshContextMenuItems(action.children, decorate, select) }),
  }));
}

/** 读取面板内可聚焦菜单项。 */
function menuButtons(panel: HTMLElement | null): HTMLButtonElement[] {
  // 与官方基础菜单一致，插件槽里的原生按钮也加入方向键遍历；嵌套面板仍由各自处理。
  return Array.from(panel?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])
    .filter((button) => button.closest('[role="menu"]') === panel);
}

/** 递归渲染一个菜单面板及其子菜单。 */
function ContextMenuPanel({
  items,
  footerItems = [],
  content,
  level,
  zIndex,
  anchor,
  anchorPoint,
  exiting,
  menuId,
  focusOnMount = false,
  preserveLeadingSeparator = false,
  onClose,
  onBack,
}: PanelProps): ReactNode {
  const panelRef = useRef<HTMLDivElement>(null);
  const ownerRefs = useRef(new Map<string, HTMLButtonElement>());
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [layout, setLayout] = useState<PopoverLayout | null>(null);
  const [openSub, setOpenSub] = useState<{ key: string; rect: DOMRect; focus: boolean } | null>(null);

  const measure = useCallback((): void => {
    const panel = panelRef.current;
    if (!panel || typeof window === 'undefined') return;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    setLayout(anchor
      ? computeSubmenuLayout({ anchor, width: 220, contentHeight: panel.scrollHeight, viewport })
      : computePopoverLayout({ x: anchorPoint?.x ?? 0, y: anchorPoint?.y ?? 0, width: panel.offsetWidth, contentHeight: panel.scrollHeight, viewport }));
  }, [anchor, anchorPoint]);

  useLayoutEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  useEffect(() => {
    if (focusOnMount && !exiting) menuButtons(panelRef.current)[0]?.focus({ preventScroll: true });
    return () => {
      if (closeTimer.current !== null) clearTimeout(closeTimer.current);
    };
  }, [exiting, focusOnMount]);

  const cancelSubClose = useCallback((): void => {
    if (closeTimer.current !== null) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  const scheduleSubClose = useCallback((): void => {
    if (exiting) return;
    cancelSubClose();
    closeTimer.current = setTimeout(() => setOpenSub(null), 120);
  }, [cancelSubClose, exiting]);

  useEffect(() => {
    // 退场帧整层 inert；已经打开的子菜单也必须立即消失，不能再截获指针。
    if (!exiting) return;
    cancelSubClose();
    setOpenSub(null);
  }, [cancelSubClose, exiting]);

  const openSubmenu = useCallback((key: string, button: HTMLButtonElement, focus: boolean): void => {
    if (exiting) return;
    cancelSubClose();
    setOpenSub({ key, rect: button.getBoundingClientRect(), focus });
  }, [cancelSubClose, exiting]);

  const moveFocus = useCallback((direction: 1 | -1): void => {
    const buttons = menuButtons(panelRef.current);
    if (buttons.length === 0) return;
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = current < 0 ? (direction === 1 ? 0 : buttons.length - 1) : (current + direction + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }, []);

  const handleKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); event.stopPropagation(); moveFocus(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault(); event.stopPropagation();
      const buttons = menuButtons(panelRef.current); buttons[event.key === 'Home' ? 0 : buttons.length - 1]?.focus();
    } else if (event.key === 'Tab') {
      const focused = document.activeElement;
      const ownsFocus = focused instanceof Node && panelRef.current?.contains(focused) === true;
      if (!ownsFocus) return;
      if (event.shiftKey) {
        event.preventDefault(); event.stopPropagation(); cancelSubClose(); setOpenSub(null); onClose();
        return;
      }
      if (focused instanceof HTMLButtonElement && focused.getAttribute('role') === 'menuitem') {
        // Tab 与官方菜单一致：确认当前动作；插件内容区里的原生控件继续走浏览器遍历。
        event.preventDefault(); event.stopPropagation(); focused.click();
      }
    } else if (event.key === 'ArrowLeft') {
      if (onBack === undefined) return;
      event.preventDefault(); event.stopPropagation(); cancelSubClose(); setOpenSub(null); onBack();
    } else if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); cancelSubClose();
      if (onBack === undefined) onClose(); else { setOpenSub(null); onBack(); }
    }
  }, [cancelSubClose, moveFocus, onBack, onClose]);

  const renderItem = useCallback((item: DshContextMenuItem): ReactNode => {
    const hasSubmenu = item.children !== undefined && item.children.length > 0;
    const contentNode = (
      <>
        {item.customIcon !== undefined ? <span className="ref-explorer-ctx-item-icon">{item.customIcon}</span>
          : <span className="ref-explorer-ctx-check" />}
        <span className="ref-explorer-ctx-item-label">{item.label}</span>
        {item.shortcut !== undefined ? <span className="ref-dsh-ctx-shortcut">{item.shortcut}</span> : null}
        {hasSubmenu ? <span className="ref-explorer-ctx-item-arrow">▸</span> : null}
      </>
    );
    if (hasSubmenu) {
      return (
        <button ref={(node) => { if (node) ownerRefs.current.set(item.key, node); else ownerRefs.current.delete(item.key); }}
          type="button" role="menuitem" aria-haspopup="menu" aria-expanded={openSub?.key === item.key}
          aria-keyshortcuts={item.shortcutAria}
          disabled={item.disabled} className={`ref-explorer-ctx-item ref-explorer-ctx-item--submenu ${item.danger ? 'ref-explorer-ctx-item--danger' : ''} ${item.disabled ? 'is-disabled' : ''}`}
          onMouseEnter={(event) => { if (!item.disabled) openSubmenu(item.key, event.currentTarget, false); }}
          onClick={(event) => { if (!item.disabled) openSubmenu(item.key, event.currentTarget, true); }}
          onKeyDown={(event) => { if (event.key === 'ArrowRight' && !item.disabled) { event.preventDefault(); event.stopPropagation(); openSubmenu(item.key, event.currentTarget, true); } }}
        >{contentNode}</button>
      );
    }
    return (
      <button type="button" role="menuitem" disabled={item.disabled}
        aria-keyshortcuts={item.shortcutAria}
        className={`ref-explorer-ctx-item ${item.danger ? 'ref-explorer-ctx-item--danger' : ''} ${item.disabled ? 'is-disabled' : ''}`}
        onMouseEnter={() => { cancelSubClose(); setOpenSub(null); }}
        onClick={() => item.onClick?.()}>{contentNode}</button>
    );
  }, [cancelSubClose, openSub?.key, openSubmenu]);

  const renderList = useCallback((list: readonly DshContextMenuItem[], separateFirst = false): ReactNode => (
    list.map((item, index) => (
      <Fragment key={item.key}>
        {item.separatorBefore && (index > 0 || separateFirst || preserveLeadingSeparator || level === 0) ? <div className="ref-explorer-ctx-divider" role="separator" /> : null}
        {renderItem(item)}
      </Fragment>
    ))
  ), [level, preserveLeadingSeparator, renderItem]);

  const allItems = useMemo(() => [...items, ...footerItems], [footerItems, items]);
  const submenuOwner = openSub === null ? undefined : allItems.find((item) => item.key === openSub.key);
  const style = {
    left: layout?.left ?? 0,
    top: layout?.top ?? 0,
    maxHeight: layout?.maxHeight,
    visibility: layout ? 'visible' as const : 'hidden' as const,
    zIndex: zIndex + level * 100,
  };

  return createPortal(
    <div ref={panelRef} id={menuId} className={`ref-explorer-ctx-menu ${level === 0 ? 'ref-scm-ctx' : 'ref-explorer-ctx-menu--sub'} ${exiting ? `is-exiting is-exiting--${exiting}` : ''}`}
      role="menu" data-context-menu="" data-dsh-menu-phase={exiting ?? 'enter'} style={style}
      onMouseDown={(event) => event.stopPropagation()} onKeyDown={handleKeyDown}
      onMouseEnter={cancelSubClose} onMouseLeave={scheduleSubClose}
    >
      {renderList(items, level > 0 && preserveLeadingSeparator)}
      {content}
      {footerItems.length > 0 ? <div className="ref-dsh-ctx-footer">{renderList(footerItems, true)}</div> : null}
      {!exiting && submenuOwner?.children !== undefined && openSub !== null ? (
        <ContextMenuPanel items={submenuOwner.children} level={level + 1} zIndex={zIndex} anchor={openSub.rect}
          focusOnMount={openSub.focus}
          preserveLeadingSeparator onClose={onClose} onBack={() => { cancelSubClose(); setOpenSub(null); ownerRefs.current.get(openSub.key)?.focus(); }} />
      ) : null}
    </div>, document.body);
}

interface DshContextMenuSurfaceProps {
  readonly x: number;
  readonly y: number;
  readonly items: readonly DshContextMenuItem[];
  readonly footerItems?: readonly DshContextMenuItem[];
  readonly content?: ReactNode;
  readonly exiting?: 'replace' | 'dismiss' | null;
  readonly zIndex?: number;
  readonly menuId?: string;
  readonly onClose: () => void;
}

/** DSH 全局上下文菜单出口。 */
export function DshContextMenuSurface(props: DshContextMenuSurfaceProps): ReactNode {
  return <ContextMenuPanel {...props} level={0} zIndex={props.zIndex ?? 14000} anchorPoint={{ x: props.x, y: props.y }} focusOnMount preserveLeadingSeparator />;
}
