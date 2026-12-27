import { t } from '../../../i18n';
import React, { useCallback } from 'react';
import styled from 'styled-components';
import { Layers } from 'lucide-react';
import type { MenuProps } from 'antd';
import { DownloaderCheckbox } from '../../../components/ui/Form';
import { DownloaderDropdown } from '../../../components/ui/Menu';
import { DownloaderProgress, StatusPill } from '../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../styles/tokens';
import { downloadTaskSourceGroup } from '../../../../../../../shared/download/taskSource';
import type { DownloadColumn, DownloadTaskView } from '../types';
import { buildGridTemplate, formatBytes, formatSpeed, getEtaText, getProgress } from '../utils';
import type { DownloadRowAction } from './DownloadRow';

/** 父行属性 */
export interface DownloadGroupRowProps {
  /** 批次父行 */
  task: DownloadTaskView;
  /** 可见列 */
  columns: DownloadColumn[];
  /** 是否全部子任务选中 */
  selected: boolean;
  /** 是否部分子任务选中 */
  partial: boolean;
  /** 是否处理中 */
  pending: boolean;
  /** 是否打开抽屉 */
  focused: boolean;
  /** 打开抽屉 */
  onOpen: () => void;
  /** 切换全部子任务 */
  onToggleAll: () => void;
  /** 父行操作 */
  onAction: (action: DownloadRowAction, task: DownloadTaskView) => void;
}

/** 父行根元素 */
const Row = styled.div<{
  $template: string;
  $selected: boolean;
  $pending: boolean;
  $focused: boolean;
}>`
  display: grid;
  grid-template-columns: ${(props) => props.$template};
  align-items: center;
  height: ${DownloaderTheme.rowHeight};
  padding: 0 6px;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-foreground);
  cursor: pointer;
  user-select: none;
  outline: none;
  opacity: ${(props) => (props.$pending ? 0.6 : 1)};
  pointer-events: ${(props) => (props.$pending ? 'none' : 'auto')};
  background: ${(props) =>
    props.$selected ? 'var(--dl-selection)' : 'transparent'};
  box-shadow: ${(props) =>
    props.$focused ? 'inset 0 0 0 1px var(--dl-focus-ring)' : 'none'};

  &:hover {
    background: ${(props) =>
      props.$selected ? 'var(--dl-selection)' : 'var(--dl-accent)'};
  }
`;

/** 选择单元格 */
const CheckCell = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
`;

/** 单元格 */
const Cell = styled.div<{ $numeric?: boolean }>`
  min-width: 0;
  padding: 0 10px;
  overflow: hidden;
  font-variant-numeric: tabular-nums;
  text-align: ${(props) => (props.$numeric ? 'right' : 'left')};
  white-space: nowrap;
`;

/** 名称单元格 */
const NameCell = styled(Cell)`
  position: sticky;
  left: 36px;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 8px;
  background: inherit;
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 批次图标 */
const GroupIcon = styled.span`
  display: inline-flex;
  color: var(--dl-focus-ring);
`;

/** 来源徽标 */
const SourceBadge = styled.span`
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--dl-secondary);
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.micro};
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 名称文本 */
const NameText = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 进度单元格 */
const ProgressCell = styled(Cell)`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/** 进度文本 */
const ProgressText = styled.span`
  flex-shrink: 0;
  color: var(--dl-muted-foreground);
  font-variant-numeric: tabular-nums;
`;

/** 来源分组文案 */
const SOURCE_LABEL_KEYS: Record<
  'local-model' | 'gptsovits' | 'filee' | 'pet-pack' | 'app-update',
  string
> = {
  'local-model': 'Local models',
  gptsovits: 'GPT-SoVITS',
  filee: 'Conversion engine',
  'pet-pack': 'Pet packs',
  'app-update': 'App update',
};

/**
 * 批次父行
 * @param props 父行属性
 * @returns 父行元素
 */
export const DownloadGroupRow: React.FC<DownloadGroupRowProps> = ({
  task,
  columns,
  selected,
  partial,
  pending,
  focused,
  onOpen,
  onToggleAll,
  onAction,
}: DownloadGroupRowProps) => {
  const progress = getProgress(task);

  // 复选框切换
  const handleToggle = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation();
      onToggleAll();
    },
    [onToggleAll],
  );

  // 菜单操作
  const handleMenuSelect = useCallback(
    (key: string) => {
      onAction(key as DownloadRowAction, task);
    },
    [onAction, task],
  );

  // 父行菜单
  const menuItems = React.useMemo<MenuProps['items']>(
    () => [
      { key: 'pause', label: t('Pause batch') },
      { key: 'resume', label: t('Resume batch') },
      { key: 'retry', label: t('Retry batch') },
      { key: 'open-folder', label: t('Open batch folder') },
      { type: 'divider' },
      { key: 'remove', label: t('Remove batch'), danger: true },
    ],
    [],
  );

  return (
    <DownloaderDropdown
      triggerType="contextMenu"
      trigger={
        <Row
          $template={buildGridTemplate(columns)}
          $selected={selected}
          $pending={pending}
          $focused={focused}
          onClick={onOpen}
          data-downloads-group-row
        >
          <CheckCell onClick={handleToggle}>
            <DownloaderCheckbox
              checked={selected}
              ariaLabel={t('Select all files in batch')}
              ref={(element) => {
                if (element) element.indeterminate = partial;
              }}
              onChange={() => undefined}
            />
          </CheckCell>
          {columns.map((column) => {
            switch (column.id) {
              case 'name':
                return (
                  <NameCell key={column.id}>
                    <GroupIcon>
                      <Layers size={14} />
                    </GroupIcon>
                    {task.group ? (
                      <SourceBadge>
                        {t(SOURCE_LABEL_KEYS[downloadTaskSourceGroup(task.group.source)])}
                      </SourceBadge>
                    ) : null}
                    <NameText title={task.name}>{task.name}</NameText>
                    <SourceBadge>
                      {t('{0} files', { '0': task.childCount ?? 0 })}
                    </SourceBadge>
                  </NameCell>
                );
              case 'size':
                return (
                  <Cell key={column.id} $numeric>
                    {formatBytes(task.totalBytes)}
                  </Cell>
                );
              case 'progress':
                return (
                  <ProgressCell key={column.id}>
                    <DownloaderProgress percent={progress} tone={task.tone} />
                    <ProgressText>{Math.round(progress)}%</ProgressText>
                  </ProgressCell>
                );
              case 'status':
                return (
                  <Cell key={column.id}>
                    <StatusPill $tone={task.tone} $compact>
                      {task.statusText}
                    </StatusPill>
                  </Cell>
                );
              case 'down':
                return (
                  <Cell key={column.id} $numeric>
                    {formatSpeed(task.downloadSpeed)}
                  </Cell>
                );
              case 'up':
                return (
                  <Cell key={column.id} $numeric>
                    {formatSpeed(task.uploadSpeed)}
                  </Cell>
                );
              case 'eta':
                return (
                  <Cell key={column.id} $numeric>
                    {getEtaText(task)}
                  </Cell>
                );
              case 'connections':
                return (
                  <Cell key={column.id} $numeric>
                    {task.connections}
                  </Cell>
                );
              default:
                return <Cell key={column.id} />;
            }
          })}
        </Row>
      }
      items={menuItems}
      onSelect={handleMenuSelect}
      align="start"
    />
  );
};
