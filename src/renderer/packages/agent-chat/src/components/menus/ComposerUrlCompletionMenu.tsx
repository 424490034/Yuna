// info composer internal-URL 补全菜单（复用 @ 菜单布局/portal/键盘/空态）
import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import { computeClampedPopoverLayout, POPOVER_VIEW_MARGIN } from '../../utils/anchorPopoverLayout';
import type { CaretRectSnapshot } from '../../utils/caretRectSnapshot';
import type { UrlCompletionItem } from '../../utils/composerUrlToken';
import { estimateAtMenuContentHeightPx } from '../../utils/pretextLayout';

// info 菜单属性
type Props = {
  // info 是否打开
  open: boolean;
  // info 候选列表
  items: UrlCompletionItem[];
  // info 高亮索引
  highlightIndex: number;
  // info 光标矩形
  caretRect: CaretRectSnapshot | null;
  // info 高亮变更
  onHighlight: (index: number) => void;
  // info 选中
  onSelect: (item: UrlCompletionItem) => void;
  // info 关闭
  onClose: () => void;
  // info 弹层挂载容器；嵌入面板传 .yuna-scope，未传时保持挂载 body
  container?: HTMLElement | null;
};

/** internal-URL 补全菜单：候选行展示 `scheme://value` 与描述，键盘上下/回车/Esc 由宿主串联 */
export function ComposerUrlCompletionMenu({
  open,
  items,
  highlightIndex,
  caretRect,
  onHighlight,
  onSelect,
  onClose,
  container,
}: Props) {
  const menuRef = useRef<HTMLDivElement>(null);

  // info 点击外部关闭
  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const onDoc = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) {
        return;
      }
      onClose();
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open, onClose]);

  // info 高亮项滚入可视区
  useLayoutEffect(() => {
    if (!open || items.length === 0) {
      return;
    }
    const root = menuRef.current;
    if (!root) {
      return;
    }
    const safeHi = Math.min(Math.max(0, highlightIndex), items.length - 1);
    root.querySelector<HTMLElement>(`[data-url-menu-idx="${safeHi}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [open, items, highlightIndex]);

  if (!open || !caretRect) {
    return null;
  }

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const menuWidth = Math.min(340, vw - 2 * POPOVER_VIEW_MARGIN);
  // info 复用 @ 菜单高度估算（形状一致：label + 描述两行）
  const estBodyPx = estimateAtMenuContentHeightPx(
    items.map((item) => ({ id: item.value, label: item.label, insertText: item.value, subtitle: item.description })),
    menuWidth,
  );
  const estHeight = Math.min(Math.max(estBodyPx, items.length ? 48 : 44), vh * 0.45);
  const anchorRect = new DOMRect(caretRect.left, caretRect.top, caretRect.width, caretRect.height);
  const layout = computeClampedPopoverLayout(anchorRect, {
    viewportWidth: vw,
    viewportHeight: vh,
    menuWidth,
    contentHeight: estHeight,
  });

  const posStyle: React.CSSProperties = {
    position: 'fixed',
    left: layout.left,
    width: layout.width,
    maxHeight: layout.maxHeightPx,
    zIndex: 20000,
  };
  if (layout.top !== undefined) {
    posStyle.top = layout.top;
  }
  if (layout.bottom !== undefined) {
    posStyle.bottom = layout.bottom;
  }

  if (items.length === 0) {
    return createPortal(
      <div
        ref={menuRef}
        className="ref-at-menu ref-url-menu ref-at-menu--empty"
        style={posStyle}
        onMouseDown={(e) => e.preventDefault()}
        role="status"
      >
        <div className="ref-at-menu-empty-msg">无匹配项</div>
      </div>,
      container ?? document.body,
    );
  }

  const safeHi = Math.min(highlightIndex, items.length - 1);
  return createPortal(
    <div
      ref={menuRef}
      className="ref-at-menu ref-url-menu"
      role="listbox"
      aria-activedescendant={items[safeHi] ? `url-item-${safeHi}` : undefined}
      style={posStyle}
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.map((it, i) => (
        <button
          key={`${it.value}-${i}`}
          type="button"
          id={`url-item-${i}`}
          data-url-menu-idx={i}
          role="option"
          aria-selected={i === highlightIndex}
          className={`ref-at-menu-row ${i === safeHi ? 'is-active' : ''}`}
          onMouseEnter={() => onHighlight(i)}
          onClick={() => onSelect(it)}
        >
          <span className="ref-at-menu-row-text">
            <span className="ref-at-menu-row-label">{it.value}</span>
            {it.description ? <span className="ref-at-menu-row-sub">{it.description}</span> : null}
          </span>
          {i === safeHi ? (
            <kbd className="ref-at-menu-kbd" aria-hidden>
              ↵
            </kbd>
          ) : null}
        </button>
      ))}
    </div>,
    container ?? document.body,
  );
}
