import { t } from '../../../../i18n';
import React from 'react';
import type { DownloadColumn, DownloadTaskView } from '../../types';
import { buildGridTemplate } from '../../utils';
import { DownloadRow, type DownloadRowAction } from '../DownloadRow';
import {
  ChildHeader,
  ChildHeaderCell,
  ChildRows,
  ChildTableRoot,
} from './styles';

/** 子任务精简列 */
const CHILD_COLUMNS: DownloadColumn[] = [
  { id: 'name', label: t('Name'), width: 260, minWidth: 180, visible: true, numeric: false },
  { id: 'size', label: t('Size'), width: 90, minWidth: 72, visible: true, numeric: true },
  { id: 'progress', label: t('Progress'), width: 120, minWidth: 100, visible: true, numeric: true },
  { id: 'status', label: t('Status'), width: 100, minWidth: 80, visible: true, numeric: false },
  { id: 'down', label: t('Download'), width: 120, minWidth: 100, visible: true, numeric: true },
  { id: 'eta', label: t('Remaining'), width: 110, minWidth: 100, visible: true, numeric: true },
];

/** 子表属性 */
export interface GroupChildTableProps {
  /** 批次父行 */
  group: DownloadTaskView;
  /** 已选子任务 */
  selectedIds: string[];
  /** 焦点子任务 */
  focusedId: string | null;
  /** 处理中的子任务 */
  pendingIds: string[];
  /** 子任务选择 */
  onToggleChild: (gid: string) => void;
  /** 子任务点击 */
  onChildClick: (task: DownloadTaskView, event: React.MouseEvent) => void;
  /** 子任务操作 */
  onAction: (action: DownloadRowAction, task: DownloadTaskView) => void;
}

/**
 * 批次子任务表格
 * @param props 子表属性
 * @returns 子表元素
 */
export const GroupChildTable: React.FC<GroupChildTableProps> = ({
  group,
  selectedIds,
  focusedId,
  pendingIds,
  onToggleChild,
  onChildClick,
  onAction,
}: GroupChildTableProps) => {
  const template = buildGridTemplate(CHILD_COLUMNS);
  return (
    <ChildTableRoot>
      <ChildHeader $template={template}>
        <ChildHeaderCell />
        {CHILD_COLUMNS.map((column) => (
          <ChildHeaderCell key={column.id} $numeric={column.numeric}>
            {column.label}
          </ChildHeaderCell>
        ))}
      </ChildHeader>
      <ChildRows>
        {(group.children ?? []).map((task) => (
          <DownloadRow
            key={task.id}
            task={task}
            columns={CHILD_COLUMNS}
            selected={selectedIds.includes(task.id)}
            focused={focusedId === task.id}
            pending={pendingIds.includes(task.id)}
            onClick={(event) => onChildClick(task, event)}
            onToggle={() => onToggleChild(task.id)}
            onAction={onAction}
          />
        ))}
      </ChildRows>
    </ChildTableRoot>
  );
};
