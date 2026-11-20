import { t } from '../../../i18n';
import React, { useMemo } from 'react';
import { Command, Info, Keyboard, ListFilter, Search } from 'lucide-react';
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarSearch,
} from '../../../components/Shell/Toolbar';
import { DownloaderPopover } from '../../../components/ui/Menu';
import { DOWNLOAD_TYPE_FILTERS } from '../utils/filter';
import type {
  DownloadColumn,
  DownloadColumnId,
  DownloadSortColumn,
  DownloadTaskType,
  DownloadTypeCounts,
} from '../types';
import { FilterChecklist } from './FilterChecklist';
import type { FilterChecklistOption } from './FilterChecklist';
import { ToolbarColumnMenu } from './ToolbarColumnMenu';
import { ToolbarMoreMenu } from './ToolbarMoreMenu';

/** 类型筛选文案 */
const TYPE_LABELS: Record<DownloadTaskType, string> = {
  http: 'HTTP',
  ftp: 'FTP',
  bt: 'BT',
  magnet: t("Magnet"),
  metalink: 'Metalink',
};

/** 工具栏属性 */
export interface DownloadsToolbarProps {
  /** 搜索词 */
  search: string;
  /** 搜索变化 */
  onChangeSearch: (value: string) => void;
  /** 类型筛选（空表示全部） */
  typeFilters: DownloadTaskType[];
  /** 类型计数 */
  typeCounts: DownloadTypeCounts;
  /** 切换类型筛选 */
  onToggleType: (type: DownloadTaskType) => void;
  /** 清空类型筛选 */
  onClearTypes: () => void;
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
  /** 恢复默认排序 */
  onResetSort: () => void;
  /** 检查器是否可用 */
  inspectorEnabled: boolean;
  /** 检查器是否可见 */
  inspectorVisible: boolean;
  /** 切换检查器 */
  onToggleInspector: () => void;
  /** 批量操作是否进行中 */
  busy?: boolean;
  /** 打开命令面板 */
  onOpenCommandPalette?: () => void;
  /** 打开快捷键帮助 */
  onOpenShortcuts?: () => void;
}

/**
 * 下载页工具栏
 * @param props 工具栏属性
 * @returns 工具栏元素
 */
export const DownloadsToolbar: React.FC<DownloadsToolbarProps> = ({
  search,
  onChangeSearch,
  typeFilters,
  typeCounts,
  onToggleType,
  onClearTypes,
  onPauseAll,
  onResumeAll,
  onPurge,
  columns,
  onToggleColumn,
  onResetColumns,
  sortColumn,
  onSort,
  onResetSort,
  inspectorEnabled,
  inspectorVisible,
  onToggleInspector,
  busy = false,
  onOpenCommandPalette,
  onOpenShortcuts,
}: DownloadsToolbarProps) => {
  // 类型筛选项
  const typeOptions = useMemo<FilterChecklistOption[]>(
    () =>
      DOWNLOAD_TYPE_FILTERS.map((type) => ({
        key: type,
        label: TYPE_LABELS[type],
        count: typeCounts[type],
      })),
    [typeCounts],
  );

  // 类型筛选按钮文案
  const typeLabel = useMemo(() => {
    if (typeFilters.length === 0) {
      return t("All types");
    }
    if (typeFilters.length === 1) {
      return TYPE_LABELS[typeFilters[0]];
    }
    return `${t("Type")} · ${typeFilters.length}`;
  }, [typeFilters]);

  return (
    <Toolbar>
      <ToolbarGroup>
        <ToolbarMoreMenu
          onPauseAll={onPauseAll}
          onResumeAll={onResumeAll}
          onPurge={onPurge}
          busy={busy}
        />
        <DownloaderPopover
          trigger={
            <ToolbarButton label={typeLabel} icon={<ListFilter />} />
          }
          content={
            <FilterChecklist
              title={t("Filter by type")}
              options={typeOptions}
              selectedKeys={typeFilters}
              onToggle={(key) => onToggleType(key as DownloadTaskType)}
              onClear={onClearTypes}
              searchable
            />
          }
        />
        <ToolbarColumnMenu
          columns={columns}
          sortColumn={sortColumn}
          onToggleColumn={onToggleColumn}
          onResetColumns={onResetColumns}
          onSort={onSort}
          onResetSort={onResetSort}
        />
        <ToolbarButton
          label={inspectorVisible ? t("Hide details") : t("Show details")}
          icon={<Info />}
          disabled={!inspectorEnabled}
          aria-pressed={inspectorVisible}
          onClick={onToggleInspector}
        />
        {onOpenCommandPalette ? (
          <ToolbarButton
            label={t("Command palette")}
            icon={<Command />}
            onClick={onOpenCommandPalette}
          />
        ) : null}
        {onOpenShortcuts ? (
          <ToolbarButton
            label={t("Keyboard shortcuts")}
            icon={<Keyboard />}
            onClick={onOpenShortcuts}
          />
        ) : null}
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
