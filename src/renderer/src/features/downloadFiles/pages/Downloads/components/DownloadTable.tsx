import { t } from '../../../i18n';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { MenuProps } from 'antd';
import { VirtualList } from '../../../components/ui/VirtualList';
import { DownloaderCheckbox } from '../../../components/ui/Form';
import { DownloaderDropdown } from '../../../components/ui/Menu';
import { Spinner } from '../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../styles/tokens';
import type {
  DownloadColumn,
  DownloadColumnId,
  DownloadSortColumn,
  DownloadSortDirection,
  DownloadTaskView,
} from '../types';
import { buildGridTemplate } from '../utils';
import { useDownloadsMarquee } from '../hooks/useDownloadsMarquee';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import { DownloadRow, type DownloadRowAction } from './DownloadRow';
import { DownloadGroupRow } from './DownloadGroupRow';

/** 表格行高（像素） */
const ROW_HEIGHT = Number.parseInt(DownloaderTheme.rowHeight, 10);

/** 表头高度（像素） */
const HEADER_HEIGHT = Number.parseInt(DownloaderTheme.tableHeaderHeight, 10);

/** 表格属性 */
export interface DownloadTableProps {
  /** 任务 */
  tasks: DownloadTaskView[];
  /** 可见列 */
  columns: DownloadColumn[];
  /** 全部列 */
  allColumns: DownloadColumn[];
  /** 排序列 */
  sortColumn: DownloadSortColumn;
  /** 排序方向 */
  sortDirection: DownloadSortDirection;
  /** 排序列切换 */
  onSort: (column: DownloadSortColumn) => void;
  /** 调整列宽 */
  onResizeColumn: (column: DownloadColumnId, width: number) => void;
  /** 切换列可见性 */
  onToggleColumn: (column: DownloadColumnId) => void;
  /** 移动列顺序 */
  onMoveColumn: (source: DownloadColumnId, target: DownloadColumnId) => void;
  /** 已选任务 */
  selectedIds: string[];
  /** 焦点任务 */
  focusedId: string | null;
  /** 是否全选 */
  allSelected: boolean;
  /** 是否部分选中 */
  partiallySelected: boolean;
  /** 全选切换 */
  onSelectAll: () => void;
  /** 行点击 */
  onRowClick: (task: DownloadTaskView, event: React.MouseEvent) => void;
  /** 行选中切换 */
  onToggleRow: (taskId: string) => void;
  /** 行操作 */
  onAction: (action: DownloadRowAction, task: DownloadTaskView) => void;
  /** 打开批次抽屉 */
  onOpenGroup?: (group: DownloadTaskView) => void;
  /** 切换批次全部子任务 */
  onToggleGroup?: (group: DownloadTaskView) => void;
  /** 批次父行操作 */
  onGroupAction?: (action: DownloadRowAction, group: DownloadTaskView) => void;
  /** 框选后的任务集合 */
  onMarqueeSelect?: (taskIds: string[]) => void;
  /** 可执行任务操作的插件 */
  pluginOperations?: DownloadPluginDescriptor[];
  /** 插件任务操作回调 */
  onPluginOperation?: (
    pluginId: string,
    operationId: string,
    task: DownloadTaskView,
  ) => void;
  /** 处理中的任务 */
  pendingIds: string[];
  /** 表格高度 */
  height: number;
  /** 是否加载中 */
  loading: boolean;
  /** 空态 */
  empty: React.ReactNode;
}

/** 表格容器 */
const TableRoot = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  outline: none;
`;

/** 表头行 */
const HeaderRow = styled.div<{ $template: string }>`
  display: grid;
  grid-template-columns: ${(props) => props.$template};
  align-items: center;
  height: ${DownloaderTheme.tableHeaderHeight};
  padding: 0 6px;
  flex-shrink: 0;
  border-bottom: 1px solid var(--dl-border);
  background: var(--dl-background);
  font-size: ${DownloaderTheme.fontSize.tiny};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  color: var(--dl-muted-foreground);
`;

/** 表头单元格 */
const HeaderCell = styled.div<{
  $numeric?: boolean;
  $dragging?: boolean;
  $dragOver?: boolean;
  $frozen?: boolean;
}>`
  position: ${(props) => (props.$frozen ? 'sticky' : 'relative')};
  left: ${(props) => (props.$frozen ? '36px' : 'auto')};
  z-index: ${(props) => (props.$frozen ? 4 : 'auto')};
  min-width: 0;
  padding: 0 10px;
  background: ${(props) =>
    props.$frozen ? 'var(--dl-background)' : 'transparent'};
  text-align: ${(props) => (props.$numeric ? 'right' : 'left')};
  opacity: ${(props) => (props.$dragging ? 0.45 : 1)};
  box-shadow: ${(props) =>
    props.$dragOver ? 'inset 2px 0 0 var(--dl-focus-ring)' : 'none'};
`;

/** 排序按钮 */
const SortButton = styled.button<{ $active: boolean; $numeric?: boolean }>`
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: ${(props) =>
    props.$active
      ? DownloaderTheme.fontWeight.semibold
      : DownloaderTheme.fontWeight.medium};
  cursor: pointer;
  outline: none;
  justify-content: ${(props) => (props.$numeric ? 'flex-end' : 'flex-start')};

  &:hover {
    color: var(--dl-foreground);
  }

  & > svg {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
  }
`;

/** 列宽拖拽手柄 */
const ResizeHandle = styled.div`
  position: absolute;
  top: 9px;
  right: -2px;
  z-index: 5;
  width: 4px;
  height: 24px;
  cursor: col-resize;
  border-right: 1px solid var(--dl-border);

  &:hover {
    border-right-color: var(--dl-focus-ring);
  }
`;

/** 全选单元格，横向滚动时固定在左侧 */
const SelectCell = styled.div`
  position: sticky;
  left: 0;
  z-index: 4;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--dl-background);
`;

/** 加载容器 */
const LoadingRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 32px;
  color: var(--dl-muted-foreground);
`;

/** 框选矩形 */
const MarqueeBox = styled.div<{
  $left: number;
  $top: number;
  $width: number;
  $height: number;
}>`
  position: fixed;
  left: ${(props) => `${props.$left}px`};
  top: ${(props) => `${props.$top}px`};
  width: ${(props) => `${props.$width}px`};
  height: ${(props) => `${props.$height}px`};
  z-index: 8;
  border: 1px solid var(--dl-focus-ring);
  border-radius: 2px;
  background: color-mix(in srgb, var(--dl-selection) 60%, transparent);
  pointer-events: none;
`;

/**
 * 下载任务表格
 * @param props 表格属性
 * @returns 表格元素
 */
export const DownloadTable: React.FC<DownloadTableProps> = ({
  tasks,
  columns,
  allColumns,
  sortColumn,
  sortDirection,
  onSort,
  onResizeColumn,
  onToggleColumn,
  onMoveColumn,
  selectedIds,
  focusedId,
  allSelected,
  partiallySelected,
  onSelectAll,
  onRowClick,
  onToggleRow,
  onAction,
  onOpenGroup,
  onToggleGroup,
  onGroupAction,
  onMarqueeSelect,
  pluginOperations,
  onPluginOperation,
  pendingIds,
  height,
  loading,
  empty,
}: DownloadTableProps) => {
  const template = buildGridTemplate(columns);
  // 虚拟列表滚动容器引用
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  // 框选交互
  const marquee = useDownloadsMarquee({
    tasks,
    selectedIds,
    rowHeight: ROW_HEIGHT,
    headerHeight: HEADER_HEIGHT,
    scrollerRef,
    onSelectionChange: onMarqueeSelect,
  });
  // 焦点任务索引，批次子任务聚焦时定位到所属父行
  const focusedIndex = useMemo(
    () =>
      tasks.findIndex(
        (task) =>
          task.id === focusedId ||
          task.children?.some((child) => child.id === focusedId),
      ),
    [focusedId, tasks],
  );
  const [draggingColumn, setDraggingColumn] =
    useState<DownloadColumnId | null>(null);
  const [dragOverColumn, setDragOverColumn] =
    useState<DownloadColumnId | null>(null);

  // 开始拖动列
  const handleDragStart = useCallback(
    (event: React.DragEvent, column: DownloadColumn) => {
      if (column.id === 'name') {
        event.preventDefault();
        return;
      }
      setDraggingColumn(column.id);
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', column.id);
    },
    [],
  );

  // 放置列
  const handleDrop = useCallback(
    (event: React.DragEvent, column: DownloadColumn) => {
      event.preventDefault();
      const source = event.dataTransfer.getData('text/plain');
      setDraggingColumn(null);
      setDragOverColumn(null);
      if (source) {
        onMoveColumn(source as DownloadColumnId, column.id);
      }
    },
    [onMoveColumn],
  );

  // 列宽拖拽
  const handleResizeStart = useCallback(
    (event: React.MouseEvent, column: DownloadColumn) => {
      event.preventDefault();
      event.stopPropagation();
      const startX = event.clientX;
      const startWidth = column.width;

      const handleMove = (moveEvent: MouseEvent) => {
        onResizeColumn(column.id, startWidth + moveEvent.clientX - startX);
      };
      const handleUp = () => {
        document.removeEventListener('mousemove', handleMove);
        document.removeEventListener('mouseup', handleUp);
      };

      document.addEventListener('mousemove', handleMove);
      document.addEventListener('mouseup', handleUp);
    },
    [onResizeColumn],
  );

  // 列可见性菜单
  const columnMenuItems: MenuProps['items'] = allColumns.map((column) => ({
    key: column.id,
    label: `${column.visible ? '✓ ' : ''}${column.label}`,
    disabled: column.id === 'name',
  }));

  // 表头
  const header = (
    <HeaderRow $template={template} role="row">
      <SelectCell data-frozen="select">
        <DownloaderCheckbox
          checked={allSelected}
          ariaLabel={t("Select all tasks")}
          ref={(element) => {
            if (element) {
              element.indeterminate = partiallySelected;
            }
          }}
          onChange={onSelectAll}
        />
      </SelectCell>
      {columns.map((column) => (
        <HeaderCell
          key={column.id}
          $numeric={column.numeric}
          $dragging={draggingColumn === column.id}
          $dragOver={dragOverColumn === column.id}
          $frozen={column.id === 'name'}
          data-frozen={column.id === 'name' ? 'name' : undefined}
          draggable={column.id !== 'name'}
          onDragStart={(event) => handleDragStart(event, column)}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            setDragOverColumn(column.id);
          }}
          onDragLeave={() => setDragOverColumn(null)}
          onDrop={(event) => handleDrop(event, column)}
          onDragEnd={() => {
            setDraggingColumn(null);
            setDragOverColumn(null);
          }}
        >
          <SortButton
            type="button"
            $active={sortColumn === column.id}
            $numeric={column.numeric}
            onClick={() => onSort(column.id)}
          >
            {column.label}
            {sortColumn === column.id ? (
              sortDirection === 'asc' ? (
                <ChevronUp />
              ) : (
                <ChevronDown />
              )
            ) : null}
          </SortButton>
          <ResizeHandle
            role="separator"
            aria-label={t("Resize {0} column", { "0": column.label })}
            onMouseDown={(event) => handleResizeStart(event, column)}
          />
        </HeaderCell>
      ))}
    </HeaderRow>
  );

  // 表头右键列设置
  const menuHeader = (
    <DownloaderDropdown
      triggerType="contextMenu"
      trigger={header}
      items={columnMenuItems}
      onSelect={(key) => onToggleColumn(key as DownloadColumnId)}
      align="start"
    />
  );

  // 内容
  const content = (
    <VirtualList
      items={tasks}
      rowHeight={ROW_HEIGHT}
      height={Math.max(80, height)}
      headerHeight={HEADER_HEIGHT}
      getKey={(task) => task.id}
      header={menuHeader}
      empty={empty}
      scrollToIndex={focusedIndex}
      scrollerRef={scrollerRef}
      renderRow={(task) => {
        if (task.isGroup) {
          const childIds = (task.children ?? []).map((child) => child.id);
          const selectedCount = childIds.filter((id) =>
            selectedIds.includes(id),
          ).length;
          return (
            <DownloadGroupRow
              task={task}
              columns={columns}
              selected={childIds.length > 0 && selectedCount === childIds.length}
              partial={selectedCount > 0 && selectedCount < childIds.length}
              focused={focusedId === task.id || Boolean(
                task.children?.some((child) => child.id === focusedId),
              )}
              pending={childIds.some((id) => pendingIds.includes(id))}
              onOpen={() => onOpenGroup?.(task)}
              onToggleAll={() => onToggleGroup?.(task)}
              onAction={(action, group) =>
                onGroupAction?.(action, group)
              }
            />
          );
        }
        return (
          <DownloadRow
            task={task}
            columns={columns}
            selected={selectedIds.includes(task.id)}
            focused={focusedId === task.id}
            pending={pendingIds.includes(task.id)}
            onClick={(event) => onRowClick(task, event)}
            onToggle={() => onToggleRow(task.id)}
            onAction={onAction}
            pluginOperations={pluginOperations}
            onPluginOperation={onPluginOperation}
          />
        );
      }}
    />
  );

  return (
    <TableRoot data-downloads-grid onMouseDown={marquee.handleMouseDown}>
      {loading ? (
        <LoadingRow role="status">
          <Spinner $size={14} />
          {t("Loading downloads...")}
        </LoadingRow>
      ) : (
        content
      )}
      {marquee.rect ? (
        <MarqueeBox
          aria-hidden="true"
          data-downloads-marquee
          $left={marquee.rect.left}
          $top={marquee.rect.top}
          $width={Math.max(0, marquee.rect.right - marquee.rect.left)}
          $height={Math.max(0, marquee.rect.bottom - marquee.rect.top)}
        />
      ) : null}
    </TableRoot>
  );
};
