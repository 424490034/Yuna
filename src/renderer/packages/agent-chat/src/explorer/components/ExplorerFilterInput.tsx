/**
 * ExplorerFilterInput — 资源管理器过滤输入框：
 * 有值进入过滤模式（宿主防抖 200ms），Esc 清空并还焦点到树容器；受控 value 由宿主持有。
 * 聚焦/ArrowDown 展示最近搜索历史，Enter 或点击回填并触发过滤。
 */

import { forwardRef, memo, useCallback, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react';
import styled from 'styled-components';
import { useI18n } from '../../i18n';
import { readFindHistory, recordFindHistory } from '../explorerFindHistory';

/** 组件 props */
export type ExplorerFilterInputProps = {
  /** 当前过滤值（受控） */
  value: string;
  /** 输入回调（宿主防抖后生效） */
  onChange: (v: string) => void;
  /** Esc 清空回调（清空后宿主负责焦点回树） */
  onEscape: () => void;
};

/** 输入框与历史下拉定位宿主 */
const FilterWrap = styled.div`
  position: relative;
  width: 100%;

  & > .yuna-explorer-filter-input {
    padding-right: 22px;
  }
`;

/** 清空输入按钮 */
const ClearButton = styled.button`
  position: absolute;
  top: 50%;
  right: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  transform: translateY(-50%);
  border: none;
  background: transparent;
  color: var(--void-fg-3);
  font-size: var(--void-font-size-sm);
  line-height: 1;
  cursor: pointer;

  &:hover {
    color: var(--void-fg-0);
  }
`;

/** 最近搜索历史下拉列表 */
const HistoryList = styled.ul`
  position: absolute;
  top: calc(100% + 2px);
  right: 0;
  left: 0;
  z-index: 40;
  max-height: 200px;
  margin: 0;
  padding: 4px 0;
  overflow-y: auto;
  list-style: none;
  background: var(--void-bg-2);
  border: 1px solid var(--void-border-soft);
  border-radius: 6px;
`;

/** 历史条目（$active 为键盘高亮） */
const HistoryItem = styled.li<{ $active: boolean }>`
  padding: 4px 8px;
  overflow: hidden;
  color: var(--void-fg-1);
  font-size: var(--void-font-size-sm);
  white-space: nowrap;
  text-overflow: ellipsis;
  background: ${({ $active }) => ($active ? 'var(--void-bg-3)' : 'transparent')};
  cursor: pointer;

  &:hover {
    background: var(--void-bg-3);
  }
`;

/**
 * 过滤输入框（forwardRef 转发原生 input，宿主 Ctrl+F 聚焦用）。
 * @param p value/onChange/onEscape
 */
export const ExplorerFilterInput = memo(
  forwardRef<HTMLInputElement, ExplorerFilterInputProps>(function ExplorerFilterInput({ value, onChange, onEscape }, ref) {
    const { t } = useI18n();
    /** 历史列表 */
    const [history, setHistory] = useState<string[]>([]);
    /** 下拉是否展开 */
    const [open, setOpen] = useState(false);
    /** 键盘高亮下标（-1 表示无高亮） */
    const [activeIndex, setActiveIndex] = useState(-1);
    /** 外层容器引用（失焦判定） */
    const wrapRef = useRef<HTMLDivElement>(null);

    /** 展示历史下拉（读取持久化并重置高亮） */
    const showHistory = useCallback(() => {
      const items = readFindHistory();
      setHistory(items);
      setActiveIndex(items.length > 0 ? 0 : -1);
      setOpen(items.length > 0);
    }, []);

    /** 收起历史下拉 */
    const closeHistory = useCallback(() => {
      setOpen(false);
      setActiveIndex(-1);
    }, []);

    /** 选中历史词：记录并回填触发过滤 */
    const applyHistory = useCallback(
      (term: string) => {
        setHistory(recordFindHistory(term));
        closeHistory();
        onChange(term);
      },
      [closeHistory, onChange],
    );

    /** 提交当前输入词到历史（不改变过滤结果） */
    const commitTyped = useCallback(() => {
      if (value.trim()) {
        setHistory(recordFindHistory(value));
      }
      closeHistory();
    }, [value, closeHistory]);

    /** 输入转发（受控单源；输入后取消键盘高亮，Enter 提交当前词而非历史项） */
    const handleChange = useCallback(
      (e: ChangeEvent<HTMLInputElement>) => {
        setActiveIndex(-1);
        onChange(e.target.value);
      },
      [onChange],
    );

    /** 聚焦展示历史 */
    const handleFocus = useCallback(() => showHistory(), [showHistory]);

    /** 失焦且焦点离开容器时收起历史 */
    const handleBlur = useCallback(
      (e: FocusEvent<HTMLDivElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          closeHistory();
        }
      },
      [closeHistory],
    );

    /** 清空过滤（清空按钮与宿主 Esc 语义一致） */
    const handleClear = useCallback(() => {
      closeHistory();
      onEscape();
    }, [closeHistory, onEscape]);

    /** 键盘分派：Esc 收起/清空、上下移动高亮、Enter 选中 */
    const handleKeyDown = useCallback(
      (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          if (open) {
            closeHistory();
          } else {
            onEscape();
          }
          return;
        }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          if (!open) {
            showHistory();
          } else {
            setActiveIndex((prev) => Math.min(prev + 1, history.length - 1));
          }
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          if (open) {
            setActiveIndex((prev) => Math.max(prev - 1, 0));
          }
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          if (open && activeIndex >= 0 && history[activeIndex]) {
            applyHistory(history[activeIndex]);
          } else {
            commitTyped();
          }
        }
      },
      [open, history, activeIndex, closeHistory, showHistory, onEscape, applyHistory, commitTyped],
    );

    /** 历史项按下时阻止默认行为（避免输入框先失焦导致点击丢失） */
    const handleItemMouseDown = useCallback((e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
    }, []);

    return (
      <FilterWrap ref={wrapRef} onBlur={handleBlur}>
        <input
          ref={ref}
          type="text"
          className="yuna-explorer-filter-input"
          data-testid="explorer-filter-input"
          role="searchbox"
          aria-label={t('explorer.filterPlaceholder')}
          placeholder={t('explorer.filterPlaceholder')}
          spellCheck={false}
          value={value}
          onChange={handleChange}
          onFocus={handleFocus}
          onKeyDown={handleKeyDown}
        />
        {value ? (
          <ClearButton type="button" aria-label={t('explorer.filterClear')} onClick={handleClear}>
            ×
          </ClearButton>
        ) : null}
        {open && history.length > 0 ? (
          <HistoryList role="listbox" aria-label={t('explorer.findHistoryLabel')}>
            {history.map((term, index) => (
              <HistoryItem
                key={term}
                role="option"
                aria-selected={index === activeIndex}
                $active={index === activeIndex}
                onMouseDown={handleItemMouseDown}
                onClick={() => applyHistory(term)}
              >
                {term}
              </HistoryItem>
            ))}
          </HistoryList>
        ) : null}
      </FilterWrap>
    );
  }),
);
