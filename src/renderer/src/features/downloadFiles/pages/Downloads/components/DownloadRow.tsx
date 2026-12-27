import { t } from '../../../i18n';
import React, { useCallback } from 'react';
import styled from 'styled-components';
import {
  FileDown,
  Globe,
  Magnet,
  Package,
  Server,
  type LucideIcon,
} from 'lucide-react';
import type { MenuProps } from 'antd';
import { DownloaderDropdown } from '../../../components/ui/Menu';
import { DownloaderCheckbox } from '../../../components/ui/Form';
import {
  DownloaderProgress,
  StatusPill,
} from '../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../styles/tokens';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadColumn, DownloadTaskView } from '../types';
import { downloadTaskSourceGroup } from '../../../../../../../shared/download/taskSource';
import {
  buildGridTemplate,
  formatBytes,
  formatSpeed,
  formatTaskTime,
  getEtaText,
  getProgress,
} from '../utils';
import {
  buildPluginOperationMenuItems,
  parsePluginOperationKey,
} from '../utils/pluginOperations';

/** 任务类型图标 */
const TYPE_ICONS: Record<DownloadTaskView['type'], LucideIcon> = {
  http: Globe,
  ftp: Server,
  bt: FileDown,
  magnet: Magnet,
  metalink: Package,
};

/** 来源徽标文案 */
const SOURCE_LABEL_KEYS: Record<'local-model' | 'gptsovits' | 'filee' | 'pet-pack' | 'app-update', string> = {
  'local-model': 'Local models',
  gptsovits: 'GPT-SoVITS',
  filee: 'Conversion engine',
  'pet-pack': 'Pet packs',
  'app-update': 'App update',
};

/** 行操作 */
export type DownloadRowAction =
  | 'pause'
  | 'force-pause'
  | 'resume'
  | 'retry'
  | 'retry-with-params'
  | 'remove'
  | 'open-file'
  | 'copy-magnet'
  | 'open-folder'
  | 'copy-link'
  | 'copy-path'
  | 'copy-error'
  | 'details'
  | 'move-top'
  | 'move-up'
  | 'move-down'
  | 'move-bottom'
  | 'redownload'
  | 'reseed'
  | 'stop-seeding'
  | 'bt-move'
  | 'bt-locate'
  | 'bt-recheck';

/** 行属性 */
export interface DownloadRowProps {
  /** 任务 */
  task: DownloadTaskView;
  /** 可见列 */
  columns: DownloadColumn[];
  /** 是否选中 */
  selected: boolean;
  /** 是否焦点 */
  focused: boolean;
  /** 是否处理中 */
  pending: boolean;
  /** 行点击 */
  onClick: (event: React.MouseEvent) => void;
  /** 复选框切换 */
  onToggle: () => void;
  /** 行操作 */
  onAction: (action: DownloadRowAction, task: DownloadTaskView) => void;
  /** 可执行任务操作的插件 */
  pluginOperations?: DownloadPluginDescriptor[];
  /** 插件任务操作回调 */
  onPluginOperation?: (
    pluginId: string,
    operationId: string,
    task: DownloadTaskView,
  ) => void;
}

/** 行根元素 */
const Row = styled.div<{
  $template: string;
  $selected: boolean;
  $focused: boolean;
  $pending: boolean;
}>`
  display: grid;
  grid-template-columns: ${(props) => props.$template};
  align-items: center;
  height: ${DownloaderTheme.rowHeight};
  padding: 0 6px;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-foreground);
  cursor: default;
  user-select: none;
  outline: none;
  opacity: ${(props) => (props.$pending ? 0.6 : 1)};
  pointer-events: ${(props) => (props.$pending ? 'none' : 'auto')};
  background: ${(props) =>
    props.$selected ? 'var(--dl-selection)' : 'transparent'};
  box-shadow: ${(props) =>
    props.$focused ? 'inset 0 0 0 1px var(--dl-focus-ring)' : 'none'};

  &:nth-child(even) {
    background: ${(props) =>
      props.$selected
        ? 'var(--dl-selection)'
        : 'color-mix(in srgb, var(--dl-muted) 35%, transparent)'};
  }
`;

/** 单元格 */
const Cell = styled.div<{ $numeric?: boolean; $center?: boolean }>`
  min-width: 0;
  padding: 0 10px;
  overflow: hidden;
  font-variant-numeric: tabular-nums;
  text-align: ${(props) =>
    props.$center ? 'center' : props.$numeric ? 'right' : 'left'};
  white-space: nowrap;
`;

/** 名称单元格，横向滚动时固定在左侧 */
const NameCell = styled(Cell)`
  position: sticky;
  left: 36px;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 8px;
  background: inherit;
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 类型图标 */
const TypeIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  color: var(--dl-muted-foreground);

  & > svg {
    width: 14px;
    height: 14px;
  }
`;

/** 来源徽标 */
const SourceBadge = styled.span`
  flex: none;
  padding: 0 6px;
  border: 1px solid var(--dl-border);
  border-radius: 4px;
  font-size: 11px;
  line-height: 18px;
  color: var(--dl-muted-foreground);
  background: var(--dl-muted);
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
  min-width: 44px;
  text-align: right;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 复选框单元格，横向滚动时固定在左侧 */
const CheckCell = styled.div`
  position: sticky;
  left: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  background: inherit;
`;

/**
 * 生成行菜单
 * @param task 任务
 * @returns 菜单项
 */
export const buildMenuItems = (
  task: DownloadTaskView,
  pluginOperations: DownloadPluginDescriptor[] = [],
): MenuProps['items'] => {
  const items: MenuProps['items'] = [];

  if (task.status === 'active') {
    items.push({ key: 'pause', label: t("Pause") });
    items.push({ key: 'force-pause', label: t("Force pause") });
  }
  if (task.status === 'paused' || task.status === 'waiting') {
    items.push({ key: 'resume', label: t("Resume") });
  }
  if (task.status === 'error') {
    items.push({ key: 'retry', label: t("Retry") });
    // HTTP 类错误任务支持带原请求参数重试
    if (task.type === 'http' || task.type === 'ftp') {
      items.push({ key: 'retry-with-params', label: t("Retry with parameters") });
    }
  }
  if (task.status === 'complete' && task.isBitTorrent) {
    items.push({ key: 'reseed', label: t("Seed again") });
  }
  if (task.status === 'complete') {
    items.push({ key: 'redownload', label: t("Re-download") });
  }
  if (task.isSeeding) {
    items.push({ key: 'stop-seeding', label: t("Stop seeding") });
  }
  if (task.status === 'waiting' || task.status === 'paused') {
    items.push(
      { key: 'move-top', label: t("Move to start") },
      { key: 'move-up', label: t("Move up one") },
      { key: 'move-down', label: t("Move down one") },
      { key: 'move-bottom', label: t("Move to end") },
      { type: 'divider' },
    );
  }
  if (task.canManageStorage) {
    const lastItem = items[items.length - 1];
    const lastIsDivider =
      lastItem !== undefined &&
      lastItem !== null &&
      typeof lastItem === 'object' &&
      'type' in lastItem &&
      lastItem.type === 'divider';
    if (items.length > 0 && !lastIsDivider) {
      items.push({ type: 'divider' });
    }
    items.push(
      { key: 'bt-move', label: t("Move storage location") },
      { key: 'bt-locate', label: t("Locate file") },
      { key: 'bt-recheck', label: t("Verify again") },
      { type: 'divider' },
    );
  }
  // 已完成单文件任务可直接用系统默认程序打开
  if (
    task.status === 'complete' &&
    (task.type === 'http' || task.type === 'ftp')
  ) {
    items.push({ key: 'open-file', label: t("Open file") });
  }
  items.push(
    { key: 'open-folder', label: t("Open folder") },
    { key: 'copy-link', label: t("Copy link") },
    ...(task.isBitTorrent
      ? [{ key: 'copy-magnet', label: t("Copy magnet link") }]
      : []),
    { key: 'copy-path', label: t("Copy file path") },
    ...(task.errorMessage ||
    task.errorDiagnosis ||
    (task.errorCode && task.errorCode !== '0')
      ? [{ key: 'copy-error', label: t("Copy error report") }]
      : []),
    { key: 'details', label: t("View details") },
  );
  // 插件任务操作
  items.push(...(buildPluginOperationMenuItems(task, pluginOperations) ?? []));
  items.push(
    { type: 'divider' },
    { key: 'remove', label: t("Remove task"), danger: true },
  );

  return items;
};

/**
 * 下载任务行
 * @param props 行属性
 * @returns 行元素
 */
export const DownloadRow: React.FC<DownloadRowProps> = ({
  task,
  columns,
  selected,
  focused,
  pending,
  onClick,
  onToggle,
  onAction,
  pluginOperations = [],
  onPluginOperation,
}: DownloadRowProps) => {
  const TypeIconComponent = TYPE_ICONS[task.type];
  const progress = getProgress(task);

  // 菜单点击
  const handleMenuSelect = useCallback(
    (key: string) => {
      const parsed = parsePluginOperationKey(key);
      if (parsed) {
        onPluginOperation?.(parsed.pluginId, parsed.operationId, task);
        return;
      }
      onAction(key as DownloadRowAction, task);
    },
    [onAction, onPluginOperation, task],
  );

  // 复选框点击
  const handleToggle = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation();
      onToggle();
    },
    [onToggle],
  );

  return (
    <DownloaderDropdown
      triggerType="contextMenu"
      trigger={
        <Row
          $template={buildGridTemplate(columns)}
          $selected={selected}
          $focused={focused}
          $pending={pending}
          onClick={onClick}
          data-pending={pending}
          data-downloads-row
        >
          <CheckCell onClick={handleToggle} data-frozen="select">
            <DownloaderCheckbox
              checked={selected}
              ariaLabel={t("Select task {0}", { "0": task.name })}
              onChange={() => undefined}
            />
          </CheckCell>
          {columns.map((column) => {
            switch (column.id) {
              case 'name':
                return (
                  <NameCell key={column.id} data-frozen="name">
                    <TypeIcon>
                      <TypeIconComponent />
                    </TypeIcon>
                    {task.source ? (
                      <SourceBadge>{t(SOURCE_LABEL_KEYS[downloadTaskSourceGroup(task.source)])}</SourceBadge>
                    ) : null}
                    <NameText title={task.name}>{task.name}</NameText>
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
                  <Cell
                    key={column.id}
                    $numeric
                    className={
                      task.downloadSpeed > 0 ? 'dl-speed-value' : undefined
                    }
                  >
                    {formatSpeed(task.downloadSpeed)}
                  </Cell>
                );
              case 'up':
                return (
                  <Cell
                    key={column.id}
                    $numeric
                    className={
                      task.uploadSpeed > 0 ? 'dl-speed-value' : undefined
                    }
                  >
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
              case 'createdAt':
                return (
                  <Cell key={column.id}>{formatTaskTime(task.createdAt)}</Cell>
                );
              case 'finishedAt':
                return (
                  <Cell key={column.id}>{formatTaskTime(task.finishedAt)}</Cell>
                );
              default:
                return <Cell key={column.id} />;
            }
          })}
        </Row>
      }
      items={buildMenuItems(task, pluginOperations)}
      onSelect={handleMenuSelect}
      align="start"
    />
  );
};
