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
  // info 测量后的子菜单顶部位置
  const [measuredSubMenuTop, setMeasuredSubMenuTop] = useState<number | null>(
    null,
  );
  // info 主菜单引用
  const menuRef = useRef<HTMLDivElement | null>(null);
  // info 子菜单引用
  const subMenuRef = useRef<HTMLDivElement | null>(null);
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

  // info 子菜单定位坐标
  const subMenuPosition = useMemo(() => {
    if (!subMenuItem?.children?.length || !subMenuAnchor) return null;

    const width = config.secwid;
    const height =
      subMenuItem.maxHeight ?? getMenuHeight(subMenuItem.children);
    const canOpenRight =
      subMenuAnchor.right + width + MenuSafeMargin <= window.innerWidth;
    const x = canOpenRight
      ? subMenuAnchor.right + 4
      : subMenuAnchor.left - width - 4;
    const position = getBoundedMenuPosition({
      x,
      y: subMenuAnchor.top,
      width,
      height,
    });

    return {
      ...position,
      maxHeight: subMenuItem.maxHeight,
    };
  }, [config.secwid, subMenuAnchor, subMenuItem]);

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
      setMeasuredSubMenuTop(null);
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
    setMeasuredSubMenuTop(null);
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

  // info 根据实际渲染高度修正子菜单顶部
  useLayoutEffect(() => {
    if (!subMenuPosition || !subMenuRef.current) return;

    const rect = subMenuRef.current.getBoundingClientRect();
    const safeBottom = window.innerHeight - MenuBottomSafeGap;
    const nextTop = Math.max(
      MenuSafeMargin,
      Math.min(subMenuPosition.top, safeBottom - rect.height),
    );
    setMeasuredSubMenuTop((currentTop) =>
      currentTop === nextTop ? currentTop : nextTop,
    );
  }, [subMenuPosition, subMenuItem]);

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

      {/* info 子菜单内容 */}
      {subMenuItem?.children?.length && subMenuPosition ? (
        <MenuContent
          ref={subMenuRef}
          $left={subMenuPosition.left}
          $top={measuredSubMenuTop ?? subMenuPosition.top}
          $width={config.secwid}
          $maxHeight={subMenuPosition.maxHeight}
          $zIndex={10001}
          data-macos-context-menu
          onContextMenu={handleContentContextMenu}
          onMouseEnter={cancelSubMenuClose}
          onMouseLeave={scheduleSubMenuClose}
        >
          {subMenuItem.children.map((item, index) => {
            const key = item.key ?? `${item.action ?? item.label}-${index}`;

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
                onClick={(event) => handleClick(item, event.currentTarget)}
              >
                <span className="ckopt">{item.checked ? '✓' : ''}</span>
                <span className="nopt">{item.label}</span>
              </button>
            );
          })}
        </MenuContent>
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
