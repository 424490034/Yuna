/**
 * ExplorerFilterInput — 资源管理器过滤输入框：
 * 有值进入过滤模式（宿主防抖 200ms），Esc 清空并还焦点到树容器；受控 value 由宿主持有。
 */

import { forwardRef, memo, useCallback, type ChangeEvent, type KeyboardEvent } from 'react';
import { useI18n } from '../../i18n';

/** 组件 props */
export type ExplorerFilterInputProps = {
  /** 当前过滤值（受控） */
  value: string;
  /** 输入回调（宿主防抖后生效） */
  onChange: (v: string) => void;
  /** Esc 清空回调（清空后宿主负责焦点回树） */
  onEscape: () => void;
};

/**
 * 过滤输入框（forwardRef 转发原生 input，宿主 Ctrl+F 聚焦用）。
 * @param p value/onChange/onEscape
 */
export const ExplorerFilterInput = memo(
  forwardRef<HTMLInputElement, ExplorerFilterInputProps>(function ExplorerFilterInput({ value, onChange, onEscape }, ref) {
    const { t } = useI18n();
    /** 输入转发（受控单源） */
    const handleChange = useCallback((e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value), [onChange]);
    /** 键盘分派：Esc 清空（stopPropagation 防树级键盘语义接管） */
    const handleKeyDown = useCallback(
      (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onEscape();
        }
      },
      [onEscape],
    );
    return (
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
        onKeyDown={handleKeyDown}
      />
    );
  }),
);
