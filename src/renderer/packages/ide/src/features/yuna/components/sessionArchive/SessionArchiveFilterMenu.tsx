/**
 * 归档筛选入口：隐藏归档、显示归档、仅显示归档三态。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { TFunction } from '../../i18n';
import { useSessionArchiveUi } from '../../contexts/SessionArchiveUiContext';
import type { SessionArchiveFilter } from '../../utils/sessionArchiveFilter';
import { IconSliders } from '../common/icons';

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
}

/**
 * 渲染筛选图标与三态菜单；当前上下文缺失时不显示。
 * @param props 触发按钮类名
 * @returns 筛选菜单或 null
 */
export function SessionArchiveFilterMenu({ t, triggerClassName }: Props) {
  const archiveUi = useSessionArchiveUi();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    /** 点击菜单外部时关闭。 */
    const handlePointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    /** 按 Escape 关闭。 */
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const selectFilter = useCallback((filter: SessionArchiveFilter) => {
    archiveUi?.setArchiveFilter(filter);
    setOpen(false);
  }, [archiveUi]);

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
        onClick={() => setOpen((value) => !value)}
      >
        <IconSliders />
      </button>
      {open ? (
        <div className="ref-session-archive-filter-menu" role="menu">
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
        </div>
      ) : null}
    </div>
  );
}
