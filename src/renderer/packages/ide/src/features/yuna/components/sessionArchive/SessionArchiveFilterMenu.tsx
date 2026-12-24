/**
 * 归档筛选入口：隐藏归档、显示归档、仅显示归档三态。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import { useSessionArchiveUi } from '../../contexts/SessionArchiveUiContext';
import type { SessionArchiveFilter } from '../../utils/sessionArchiveFilter';
import { IconSliders } from '../../../../../../agent-chat/src/components/common/icons';

/** 菜单项定义。 */
const FILTER_OPTIONS: readonly {
  readonly filter: SessionArchiveFilter;
  readonly labelKey: 'sessionArchive.filter.hide' | 'sessionArchive.filter.show' | 'sessionArchive.filter.only';
}[] = [
  { filter: 'default', labelKey: 'sessionArchive.filter.hide' },
  { filter: 'show', labelKey: 'sessionArchive.filter.show' },
  { filter: 'only', labelKey: 'sessionArchive.filter.only' },
];

/** 筛选菜单属性。 */
interface Props {
  /** 翻译函数。 */
  readonly t: TFunction;
  /** 触发按钮的样式类，用于适配两个入口的图标行。 */
  readonly triggerClassName: string;
  /** 菜单展开方向；左侧栏向右展开，编辑器右栏向左展开。 */
  readonly align?: 'start' | 'end';
}

/**
 * 渲染筛选图标与三态菜单；当前上下文缺失时不显示。
 * @param props 触发按钮类名
 * @returns 筛选菜单或 null
 */
export function SessionArchiveFilterMenu({ t, triggerClassName, align = 'end' }: Props) {
  const archiveUi = useSessionArchiveUi();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** 菜单挂载到页面浮层时的视口坐标；避免被侧栏的滚动裁切。 */
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null);

  /** 关闭菜单并清空定位。 */
  const closeMenu = useCallback(() => {
    setOpen(false);
    setMenuPosition(null);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    /** 点击菜单外部时关闭。 */
    const handlePointerDown = (event: PointerEvent) => {
      /** 当前点击目标 */
      const target = event.target as Node;
      if (!wrapRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        closeMenu();
      }
    };
    /** 按 Escape 关闭。 */
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMenu();
      }
    };
    /** 视口尺寸变化时关闭，避免沿用失效坐标。 */
    const handleResize = () => closeMenu();
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [closeMenu, open]);

  const selectFilter = useCallback((filter: SessionArchiveFilter) => {
    archiveUi?.setArchiveFilter(filter);
    closeMenu();
  }, [archiveUi, closeMenu]);

  /** 根据触发按钮位置打开浮层菜单，并向视口内收拢。 */
  const toggleMenu = useCallback(() => {
    if (open) {
      closeMenu();
      return;
    }
    /** 触发按钮的位置。 */
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) {
      return;
    }
    /** 与菜单样式保持一致的宽度。 */
    const width = 230;
    /** 期望的菜单左边缘。 */
    const desiredLeft = align === 'start' ? rect.left : rect.right - width;
    setMenuPosition({
      top: Math.min(rect.bottom + 4, Math.max(8, window.innerHeight - 190)),
      left: Math.max(8, Math.min(desiredLeft, window.innerWidth - width - 8)),
    });
    setOpen(true);
  }, [align, closeMenu, open]);

  if (!archiveUi) {
    return null;
  }

  return (
    <div className="ref-session-archive-filter-wrap" ref={wrapRef}>
      <button
        type="button"
        className={triggerClassName}
        title={t('sessionArchive.filter.label')}
        aria-label={t('sessionArchive.filter.label')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggleMenu}
      >
        <IconSliders />
      </button>
      {open && menuPosition ? createPortal(
        <div
          ref={menuRef}
          className="ref-session-archive-filter-menu"
          role="menu"
          style={{ top: menuPosition.top, left: menuPosition.left, width: 230 }}
        >
          <div className="ref-session-archive-filter-heading">{t('sessionArchive.filter.label')}</div>
          {FILTER_OPTIONS.map((option) => {
            const selected = archiveUi.archiveFilter === option.filter;
            return (
              <button
                key={option.filter}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                className={`ref-session-archive-filter-item${selected ? ' is-selected' : ''}`}
                onClick={() => selectFilter(option.filter)}
              >
                <span className="ref-session-archive-filter-check" aria-hidden>{selected ? '✓' : ''}</span>
                <span>{t(option.labelKey)}</span>
              </button>
            );
          })}
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
