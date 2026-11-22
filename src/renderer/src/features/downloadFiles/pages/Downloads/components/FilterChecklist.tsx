import { t } from '../../../i18n';
import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { DownloaderCheckbox } from '../../../components/ui/Form';
import { DownloaderTheme } from '../../../styles/tokens';

/** 筛选项 */
export interface FilterChecklistOption {
  /** 选项标识 */
  key: string;
  /** 选项文案 */
  label: string;
  /** 计数 */
  count: number;
}

/** 筛选清单属性 */
export interface FilterChecklistProps {
  /** 清单标题 */
  title: string;
  /** 可选项 */
  options: FilterChecklistOption[];
  /** 已选项 */
  selectedKeys: readonly string[];
  /** 切换选项 */
  onToggle: (key: string) => void;
  /** 清空选项 */
  onClear: () => void;
  /** 是否显示搜索框 */
  searchable?: boolean;
}

/** 清单容器 */
const Checklist = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 190px;
  padding: 8px;
`;

/** 清单头部 */
const ChecklistHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 4px 4px;
`;

/** 清单标题 */
const ChecklistTitle = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  color: var(--dl-foreground);
`;

/** 清空按钮 */
const ClearButton = styled.button`
  padding: 0;
  border: none;
  background: transparent;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  cursor: pointer;
  outline: none;

  &:hover:not(:disabled) {
    color: var(--dl-foreground);
  }

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
`;

/** 选项行 */
const OptionRow = styled.label`
  display: flex;
  align-items: center;
  gap: 8px;
  height: 28px;
  padding: 0 6px;
  border-radius: 6px;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-foreground);
  cursor: pointer;

  &:hover {
    background: var(--dl-accent);
  }
`;

/** 选项文案 */
const OptionLabel = styled.span`
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/** 选项计数 */
const OptionCount = styled.span`
  color: var(--dl-muted-foreground);
  font-variant-numeric: tabular-nums;
`;

/** 搜索输入框 */
const SearchInput = styled.input`
  height: 28px;
  margin-bottom: 2px;
  padding: 0 8px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  background: transparent;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  outline: none;

  &::placeholder {
    color: var(--dl-muted-foreground);
  }

  &:focus {
    border-color: var(--dl-focus-ring);
  }
`;

/** 空结果 */
const EmptyResult = styled.span`
  padding: 4px 6px;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
`;

/**
 * 多选筛选清单
 * @param props 清单属性
 * @returns 清单元素
 */
export const FilterChecklist: React.FC<FilterChecklistProps> = ({
  title,
  options,
  selectedKeys,
  onToggle,
  onClear,
  searchable = false,
}: FilterChecklistProps) => {
  // 搜索词
  const [query, setQuery] = useState('');

  // 按搜索词过滤后的选项
  const visibleOptions = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) {
      return options;
    }
    return options.filter((option) =>
      option.label.toLowerCase().includes(keyword),
    );
  }, [options, query]);

  // 切换选项
  const handleToggle = useCallback(
    (key: string) => {
      onToggle(key);
    },
    [onToggle],
  );

  return (
    <Checklist>
      <ChecklistHeader>
        <ChecklistTitle>{title}</ChecklistTitle>
        <ClearButton
          type="button"
          disabled={selectedKeys.length === 0}
          onClick={onClear}
        >
          {t("Clear filters")}
        </ClearButton>
      </ChecklistHeader>
      {searchable ? (
        <SearchInput
          type="search"
          value={query}
          placeholder={t("Search options")}
          aria-label={t("Search options")}
          onChange={(event) => setQuery(event.target.value)}
        />
      ) : null}
      {visibleOptions.map((option) => (
        <OptionRow key={option.key}>
          <DownloaderCheckbox
            checked={selectedKeys.includes(option.key)}
            ariaLabel={option.label}
            onChange={() => handleToggle(option.key)}
          />
          <OptionLabel>{option.label}</OptionLabel>
          <OptionCount>{option.count}</OptionCount>
        </OptionRow>
      ))}
      {visibleOptions.length === 0 ? (
        <EmptyResult>{t("No matching options")}</EmptyResult>
      ) : null}
    </Checklist>
  );
};
