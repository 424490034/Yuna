import { t } from '../../../i18n';
import React, { useCallback, useMemo } from 'react';
import type { MenuProps } from 'antd';
import { Columns3 } from 'lucide-react';
import { DownloaderDropdown } from '../../../components/ui/Menu';
import { ToolbarButton } from '../../../components/Shell/Toolbar';
import type {
  DownloadColumn,
  DownloadColumnId,
  DownloadSortColumn,
} from '../types';

/** 列表显示菜单属性 */
export interface ToolbarColumnMenuProps {
  /** 全部列 */
  columns: DownloadColumn[];
  /** 排序列 */
  sortColumn: DownloadSortColumn;
  /** 切换列 */
  onToggleColumn: (column: DownloadColumnId) => void;
  /** 恢复默认列 */
  onResetColumns: () => void;
  /** 排序 */
  onSort: (column: DownloadSortColumn) => void;
  /** 恢复默认排序 */
  onResetSort: () => void;
}

/**
 * 下载页列表显示菜单
 * @param props 菜单属性
 * @returns 菜单元素
 */
export const ToolbarColumnMenu: React.FC<ToolbarColumnMenuProps> = ({
  columns,
  sortColumn,
  onToggleColumn,
  onResetColumns,
  onSort,
  onResetSort,
}: ToolbarColumnMenuProps) => {
  // 列菜单
  const columnItems: MenuProps['items'] = useMemo(
    () => [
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
      { key: 'reset-sort', label: t("Restore default sort") },
      { key: 'reset', label: t("Restore default column layout") },
    ],
    [columns, sortColumn],
  );

  // 列菜单点击
  const handleColumnSelect = useCallback(
    (key: string) => {
      if (key === 'reset-sort') {
        onResetSort();
        return;
      }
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
    [onResetColumns, onResetSort, onSort, onToggleColumn],
  );

  return (
    <DownloaderDropdown
      trigger={
        <ToolbarButton label={t("List display")} icon={<Columns3 />} />
      }
      items={columnItems}
      onSelect={handleColumnSelect}
    />
  );
};
