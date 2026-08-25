import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useContextMenu } from '../../providers';
import { useManageContextAction } from '../../hooks/useManageContextAction';
import { type MacMenuItem } from '../../consts/contextMenu';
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

// info 计算菜单内容高度
const getMenuHeight = (menuItems: MacMenuItem[]): number => {
  return menuItems.reduce(
    (total, item) => total + (item.type === 'hr' ? 9 : 40),
    8,
  );
};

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
  const safeBottom =
    window.innerHeight - (params.bottomGap ?? MenuBottomSafeGap);
  const maxTop = Math.max(MenuSafeMargin, safeBottom - params.height);
  const left = Math.min(
    Math.max(params.x, MenuSafeMargin),
    Math.max(
      MenuSafeMargin,
      window.innerWidth - params.width - MenuSafeMargin,
    ),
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
              className="menuopt"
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
export const ManageContextMenu = () => {
  // info 右键菜单上下文
  const { visible, lastClick, items, hide, config, animKey, actionHandler } =
    useContextMenu();
  // info 右键菜单动作处理
  const { handleAction } = useManageContextAction();
  // info 组件型菜单项
  const [componentItem, setComponentItem] = useState<MacMenuItem | null>(null);
  // info 组件面板锚点
  const [componentAnchor, setComponentAnchor] =
    useState<MacMenuItemRect | null>(null);
  // info 子菜单项
  const [subMenuItem, setSubMenuItem] = useState<MacMenuItem | null>(null);
  // info 子菜单锚点
  const [subMenuAnchor, setSubMenuAnchor] = useState<MacMenuItemRect | null>(
    null,
  );
  // info 测量后的菜单顶部位置
  const [measuredMenuTop, setMeasuredMenuTop] = useState<number | null>(null);
  // info 主菜单引用
  const menuRef = useRef<HTMLDivElement | null>(null);
  // info 子菜单延迟关闭定时器引用
  const closeSubMenuTimerRef = useRef<number | null>(null);

  // info 菜单定位坐标
  const menuPosition = useMemo(() => {
    if (!lastClick)
      return { left: 8, top: 8, maxHeight: config.maxHeight };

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

      // info 优先使用外部动作处理器
      const localResult = actionHandler
        ? await actionHandler(item)
        : 'ignore';

      if (localResult === 'handled' || localResult === 'close') {
        hide();
        return;
      }

      // info 调用内部动作处理器
      const result = await handleAction(item);

      // info 组件型结果：打开组件面板
      if (result.type === 'component' && result.componentItem) {
        setComponentItem(result.componentItem);
        setComponentAnchor(element ? getElementRect(element) : null);
        return;
      }

      // info 已处理或需关闭：隐藏菜单
      if (result.type === 'handled' || result.type === 'close') {
        hide();
      }
    },
    [actionHandler, handleAction, hide],
  );

  // info 取消子菜单延迟关闭
  const cancelSubMenuClose = useCallback(() => {
    if (!closeSubMenuTimerRef.current) return;

    window.clearTimeout(closeSubMenuTimerRef.current);
    closeSubMenuTimerRef.current = null;
  }, []);

  // info 子菜单打开处理
  const handleSubMenuOpen = useCallback(
    (item: MacMenuItem, element: HTMLElement) => {
      if (!item.children?.length || item.disabled) return;

      cancelSubMenuClose();
      setComponentItem(null);
      setComponentAnchor(null);
      setSubMenuItem(item);
      setSubMenuAnchor(getElementRect(element));
    },
    [cancelSubMenuClose],
  );

  // info 子菜单关闭处理
  const handleSubMenuClose = useCallback(() => {
    cancelSubMenuClose();
    setSubMenuItem(null);
    setSubMenuAnchor(null);
  }, [cancelSubMenuClose]);

  // info 子菜单延迟关闭处理
  const scheduleSubMenuClose = useCallback(() => {
    cancelSubMenuClose();
    closeSubMenuTimerRef.current = window.setTimeout(() => {
      setSubMenuItem(null);
      setSubMenuAnchor(null);
      closeSubMenuTimerRef.current = null;
    }, 120);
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
    cancelSubMenuClose();
    setComponentItem(null);
    setComponentAnchor(null);
    setSubMenuItem(null);
    setSubMenuAnchor(null);
    setMeasuredMenuTop(null);
  }, [animKey, cancelSubMenuClose, visible]);

  // info 根据实际渲染高度修正菜单顶部
  useLayoutEffect(() => {
    if (!visible || !menuRef.current) return;

    const rect = menuRef.current.getBoundingClientRect();
    const safeBottom = window.innerHeight - MenuBottomSafeGap;
    const nextTop = Math.max(
      MenuSafeMargin,
      Math.min(menuPosition.top, safeBottom - rect.height),
    );
    setMeasuredMenuTop((currentTop) =>
      currentTop === nextTop ? currentTop : nextTop,
    );
  }, [menuPosition.top, visible, items]);

  // info 组件卸载时清理定时器
  useEffect(() => {
    return () => cancelSubMenuClose();
  }, [cancelSubMenuClose]);

  // info 菜单不可见时不渲染
  if (!visible || !lastClick) return null;

  return createPortal(
    <>
      {/* info 主菜单内容 */}
      <MenuContent
        ref={menuRef}
        $left={menuPosition.left}
        $top={measuredMenuTop ?? menuPosition.top}
        $width={config.width}
        $maxHeight={menuPosition.maxHeight}
        data-macos-context-menu
        onContextMenu={handleContentContextMenu}
        onMouseLeave={scheduleSubMenuClose}
      >
        {items.map((item, index) => {
          const key = item.key ?? `${item.action ?? item.label}-${index}`;

          // info 分割线
          if (item.type === 'hr') {
            return <div key={key} className="menuhr" />;
          }

          return (
            <button
              key={key}
              type="button"
              className="menuopt"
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

      {/* info 递归子菜单内容（支持三级及以上） */}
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

      {/* info 组件面板 */}
      <ComponentPanel
        item={componentItem}
        anchorRect={componentAnchor}
        width={config.secwid}
      />
    </>,
    document.body,
  );
};
