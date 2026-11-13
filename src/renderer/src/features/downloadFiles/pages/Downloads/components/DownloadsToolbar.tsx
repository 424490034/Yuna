import { localized, t } from '../../../i18n';
import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import type { MenuProps } from 'antd';
import {
  ChevronDown,
  Columns3,
  Info,
  ListFilter,
  MoreHorizontal,
  Search,
} from 'lucide-react';
import { DownloaderDropdown } from '../../../components/ui/Menu';
import { useMessage } from '../../../../../hooks/useMessage';
import { useCompletionShutdown } from './StatusBar/useCompletionShutdown';
import { Toolbar, ToolbarButton, ToolbarGroup, ToolbarSearch } from '../../../components/Shell/Toolbar';
import { Badge } from '../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../styles/tokens';
import type {
  DownloadColumn,
  DownloadColumnId,
  DownloadFilterKey,
  DownloadSortColumn,
  DownloadTaskType,
  DownloadTypeFilter,
} from '../types';

/** 筛选计数 */
export interface DownloadCounts {
  /** 全部 */
  all: number;
  /** 进行中 */
  active: number;
  /** 已完成 */
  completed: number;
  /** 错误 */
  error: number;
}

/** 类型筛选计数 */
export type DownloadTypeCounts = Record<DownloadTaskType | 'all', number>;

/** 标题菜单属性 */
export interface DownloadsTitleProps {
  /** 当前筛选 */
  filter: DownloadFilterKey;
  /** 计数 */
  counts: DownloadCounts;
  /** 可见数量 */
  visibleCount: number;
  /** 筛选变化 */
  onChangeFilter: (filter: DownloadFilterKey) => void;
}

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

/** 筛选项文案 */
const FILTER_LABELS: Record<DownloadFilterKey, string> = localized({
  all: "All",
  active: "In progress",
  completed: "Completed",
  error: "Error",
});

/**
 * 下载页标题
 * @param props 标题属性
 * @returns 标题元素
 */
export const DownloadsTitle: React.FC<DownloadsTitleProps> = ({
  filter,
  counts,
  visibleCount,
  onChangeFilter,
}: DownloadsTitleProps) => {
  const items: MenuProps['items'] = (
    Object.keys(FILTER_LABELS) as DownloadFilterKey[]
  ).map((key) => ({
    key,
    label: `${FILTER_LABELS[key]}  ${counts[key]}`,
  }));

  return (
    <TitleRow>
      <DownloaderDropdown
        trigger={
          <TitleButton type="button">
            {FILTER_LABELS[filter]}
            <ChevronDown />
          </TitleButton>
        }
        items={items}
        onSelect={(key) => onChangeFilter(key as DownloadFilterKey)}
        align="start"
      />
      <Badge>
        {visibleCount}/{counts.all}
      </Badge>
    </TitleRow>
  );
};

/** 工具栏属性 */
export interface DownloadsToolbarProps {
  /** 搜索词 */
  search: string;
  /** 搜索变化 */
  onChangeSearch: (value: string) => void;
  /** 类型筛选 */
  typeFilter: DownloadTypeFilter;
  /** 类型计数 */
  typeCounts: DownloadTypeCounts;
  /** 类型筛选变化 */
  onChangeTypeFilter: (value: DownloadTypeFilter) => void;
  /** 全部暂停 */
  onPauseAll: () => void;
  /** 全部恢复 */
  onResumeAll: () => void;
  /** 清理已完成 */
  onPurge: () => void;
  /** 全部列 */
  columns: DownloadColumn[];
  /** 切换列 */
  onToggleColumn: (column: DownloadColumnId) => void;
  /** 恢复默认列 */
  onResetColumns: () => void;
  /** 排序列 */
  sortColumn: DownloadSortColumn;
  /** 排序 */
  onSort: (column: DownloadSortColumn) => void;
  /** 检查器是否可用 */
  inspectorEnabled: boolean;
  /** 检查器是否可见 */
  inspectorVisible: boolean;
  /** 切换检查器 */
  onToggleInspector: () => void;
  /** 批量操作是否进行中 */
  busy?: boolean;
}

/**
 * 下载页工具栏
 * @param props 工具栏属性
 * @returns 工具栏元素
 */
export const DownloadsToolbar: React.FC<DownloadsToolbarProps> = ({
  search,
  onChangeSearch,
  typeFilter,
  typeCounts,
  onChangeTypeFilter,
  onPauseAll,
  onResumeAll,
  onPurge,
  columns,
  onToggleColumn,
  onResetColumns,
  sortColumn,
  onSort,
  inspectorEnabled,
  inspectorVisible,
  onToggleInspector,
  busy = false,
}: DownloadsToolbarProps) => {
  const message = useMessage();
  const {
    active: shutdownActive,
    available: shutdownAvailable,
    description: shutdownDescription,
    pending: shutdownPending,
    state: shutdownState,
    toggle: toggleShutdown,
  } = useCompletionShutdown();

  // 完成后关机菜单文案
  const shutdownLabel = useMemo(() => {
    if (shutdownPending) {
      return t("Shutdown after completion: processing...");
    }
    return shutdownActive ? t("Cancel shutdown after completion") : t("Shut down after completion");
  }, [shutdownActive, shutdownPending]);

  // 更多菜单
  const moreItems: MenuProps['items'] = useMemo(
    () => [
      { key: 'pause-all', label: t("Pause all") },
      { key: 'resume-all', label: t("Resume all") },
      { type: 'divider' },
      { key: 'purge', label: t("Clear completed records") },
      { type: 'divider' },
      {
        key: 'completion-shutdown',
        label: shutdownLabel,
        disabled:
          !shutdownAvailable ||
          shutdownPending ||
          shutdownState?.phase === 'requested',
      },
      {
        key: 'completion-shutdown-status',
        label: shutdownDescription,
        disabled: true,
      },
    ],
    [
      shutdownAvailable,
      shutdownDescription,
      shutdownPending,
      shutdownState?.phase,
      shutdownLabel,
    ],
  );

  // 类型筛选菜单
  const typeLabels: Record<DownloadTaskType | 'all', string> = {
    all: t("All types"),
    http: 'HTTP',
    ftp: 'FTP',
    bt: 'BT',
    magnet: t("Magnet"),
    metalink: 'Metalink',
  };
  const typeItems: MenuProps['items'] = (
    Object.keys(typeLabels) as Array<DownloadTaskType | 'all'>
  ).map((key) => ({
    key,
    label: `${typeLabels[key]}  ${typeCounts[key]}`,
  }));

  // 列菜单
  const columnItems: MenuProps['items'] = [
    {
      key: 'sort',
      label: t("Sort by"),
      children: columns.map((column) => ({
        key: `sort-${column.id}`,
        label: `${column.label}${sortColumn === column.id ? ' ✓' : ''}`,
      })),
    },
    { type: 'divider' },
    ...columns.map((column) => ({
      key: column.id,
      label: `${column.visible ? '✓ ' : ''}${column.label}`,
      disabled: column.id === 'name',
    })),
    { type: 'divider' },
    { key: 'reset', label: t("Restore default column layout") },
  ];

  // 列菜单点击
  const handleColumnSelect = useCallback(
    (key: string) => {
      if (key === 'reset') {
        onResetColumns();
        return;
      }
      if (key.startsWith('sort-')) {
        onSort(key.replace('sort-', '') as DownloadSortColumn);
        return;
      }
      onToggleColumn(key as DownloadColumnId);
    },
    [onResetColumns, onSort, onToggleColumn],
  );

  // 更多菜单点击
  const handleMoreSelect = useCallback(
    (key: string) => {
      if (key === 'pause-all') {
        onPauseAll();
      } else if (key === 'resume-all') {
        onResumeAll();
      } else if (key === 'purge') {
        onPurge();
      } else if (key === 'completion-shutdown') {
        void (async () => {
          const wasActive = shutdownActive;
          const error = await toggleShutdown();
          if (error) {
            message.error(error);
            return;
          }
          message.success(
            wasActive ? t("Cancelled shutdown after completion") : t("Enabled shutdown after completion"),
          );
        })();
      }
    },
    [message, onPauseAll, onPurge, onResumeAll, shutdownActive, toggleShutdown],
  );

  return (
    <Toolbar>
      <ToolbarGroup>
        <DownloaderDropdown
          trigger={
            <ToolbarButton
              label={t("More")}
              icon={<MoreHorizontal />}
              disabled={busy || shutdownPending}
            />
          }
          items={moreItems}
          onSelect={handleMoreSelect}
        />
        <DownloaderDropdown
          trigger={
            <ToolbarButton
              label={typeLabels[typeFilter]}
              icon={<ListFilter />}
            />
          }
          items={typeItems}
          onSelect={(key) => onChangeTypeFilter(key as DownloadTypeFilter)}
        />
        <DownloaderDropdown
          trigger={
            <ToolbarButton label={t("List display")} icon={<Columns3 />} />
          }
          items={columnItems}
          onSelect={handleColumnSelect}
        />
        <ToolbarButton
          label={inspectorVisible ? t("Hide details") : t("Show details")}
          icon={<Info />}
          disabled={!inspectorEnabled}
          aria-pressed={inspectorVisible}
          onClick={onToggleInspector}
        />
      </ToolbarGroup>
      <ToolbarSearch
        value={search}
        onChange={onChangeSearch}
        placeholder={t("Search downloads")}
        icon={<Search />}
      />
    </Toolbar>
  );
};
