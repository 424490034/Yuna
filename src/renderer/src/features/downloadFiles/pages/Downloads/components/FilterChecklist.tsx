import { t } from '../../../i18n';
import React, { useCallback } from 'react';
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
}: FilterChecklistProps) => {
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
      {options.map((option) => (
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
    </Checklist>
  );
};
