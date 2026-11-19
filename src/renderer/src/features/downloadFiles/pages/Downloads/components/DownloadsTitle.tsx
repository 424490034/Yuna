import { localized, t } from '../../../i18n';
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { ChevronDown } from 'lucide-react';
import { DownloaderPopover } from '../../../components/ui/Menu';
import { Badge } from '../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../styles/tokens';
import { DOWNLOAD_STATUS_FILTERS } from '../utils/filter';
import type { DownloadStatusCounts, DownloadStatusFilter } from '../types';
import { FilterChecklist } from './FilterChecklist';
import type { FilterChecklistOption } from './FilterChecklist';

/** 状态筛选文案 */
const STATUS_LABELS: Record<DownloadStatusFilter, string> = localized({
  active: "In progress",
  completed: "Completed",
  error: "Error",
});

/** 标题容器 */
const TitleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
`;

/** 标题按钮 */
const TitleButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 36px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.panel};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  letter-spacing: -0.02em;
  cursor: pointer;
  outline: none;

  & > svg {
    width: 16px;
    height: 16px;
    color: var(--dl-muted-foreground);
  }
`;

/** 标题菜单属性 */
export interface DownloadsTitleProps {
  /** 已选状态筛选 */
  statusFilters: DownloadStatusFilter[];
  /** 状态计数 */
  counts: DownloadStatusCounts;
  /** 可见数量 */
  visibleCount: number;
  /** 切换状态筛选 */
  onToggleStatus: (status: DownloadStatusFilter) => void;
  /** 清空状态筛选 */
  onClearStatus: () => void;
}

/**
 * 下载页标题
 * @param props 标题属性
 * @returns 标题元素
 */
export const DownloadsTitle: React.FC<DownloadsTitleProps> = ({
  statusFilters,
  counts,
  visibleCount,
  onToggleStatus,
  onClearStatus,
}: DownloadsTitleProps) => {
  // 筛选项
  const options = useMemo<FilterChecklistOption[]>(
    () =>
      DOWNLOAD_STATUS_FILTERS.map((status) => ({
        key: status,
        label: STATUS_LABELS[status],
        count: counts[status],
      })),
    [counts],
  );

  // 标题文案
  const label = useMemo(() => {
    if (statusFilters.length === 0) {
      return t("All");
    }
    if (statusFilters.length === 1) {
      return STATUS_LABELS[statusFilters[0]];
    }
    return `${t("Status")} · ${statusFilters.length}`;
  }, [statusFilters]);

  return (
    <TitleRow>
      <DownloaderPopover
        align="start"
        trigger={
          <TitleButton type="button">
            {label}
            <ChevronDown />
          </TitleButton>
        }
        content={
          <FilterChecklist
            title={t("Filter by status")}
            options={options}
            selectedKeys={statusFilters}
            onToggle={(key) => onToggleStatus(key as DownloadStatusFilter)}
            onClear={onClearStatus}
          />
        }
      />
      <Badge>
        {visibleCount}/{counts.all}
      </Badge>
    </TitleRow>
  );
};
