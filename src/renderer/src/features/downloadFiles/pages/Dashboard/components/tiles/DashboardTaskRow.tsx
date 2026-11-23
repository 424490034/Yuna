import { t } from '../../../../i18n';
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Pause, Play, RotateCcw, type LucideIcon } from 'lucide-react';
import { DownloaderTheme } from '../../../../styles/tokens';
import { Spinner, StatusPill } from '../../../../components/ui/Feedback';
import type { DownloadTaskView } from '../../../Downloads/types';
import type { DashboardTaskAction } from '../../utils/taskOrder';
import { getProgress } from '../../../Downloads/utils';

/** 操作图标映射 */
const ACTION_ICONS: Record<DashboardTaskAction, LucideIcon> = {
  pause: Pause,
  resume: Play,
  retry: RotateCcw,
};

/** 操作文案映射 */
const ACTION_LABELS: Record<DashboardTaskAction, string> = {
  pause: 'Pause',
  resume: 'Resume',
  retry: 'Retry',
};

/** 任务行根元素 */
const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  border-radius: 4px;

  &:hover {
    background: var(--dl-accent);
  }
`;

/** 任务打开按钮 */
const OpenButton = styled.button<{ $compact?: boolean }>`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  padding: ${(props) => (props.$compact ? '2px 0' : '4px 0')};
  border: none;
  background: transparent;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  text-align: left;
  cursor: pointer;
`;

/** 任务文本区 */
const TextBlock = styled.span`
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
`;

/** 任务名称 */
const TaskName = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 任务副文本 */
const TaskMeta = styled.span`
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-muted-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 行内操作按钮 */
const ActionButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--dl-muted-foreground);
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--dl-secondary);
    color: var(--dl-foreground);
  }

  &:disabled {
    opacity: 0.55;
    cursor: progress;
  }

  & > svg {
    width: 13px;
    height: 13px;
  }
`;

/** 操作区 */
const Actions = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 1px;
  flex-shrink: 0;
`;

/** 任务行属性 */
export interface DashboardTaskRowProps {
  /** 任务 */
  task: DownloadTaskView;
  /** 是否处理中 */
  pending: boolean;
  /** 是否紧凑 */
  compact?: boolean;
  /** 是否允许重试 */
  allowRetry?: boolean;
  /** 打开任务详情 */
  onOpen: (taskId: string) => void;
  /** 执行任务操作 */
  onAction: (action: DashboardTaskAction, taskId: string) => void;
}

/**
 * 解析任务可用操作
 * @param task 任务
 * @param allowRetry 是否允许重试
 * @returns 可用操作
 */
const resolveAction = (
  task: DownloadTaskView,
  allowRetry: boolean,
): DashboardTaskAction | null => {
  if (task.status === 'active') {
    return 'pause';
  }
  if (task.status === 'waiting' || task.status === 'paused') {
    return 'resume';
  }
  if (task.status === 'error' && allowRetry) {
    return 'retry';
  }
  return null;
};

/**
 * 仪表盘任务行
 * @param props 行属性
 * @returns 任务行
 */
export const DashboardTaskRow: React.FC<DashboardTaskRowProps> = ({
  task,
  pending,
  compact = false,
  allowRetry = false,
  onOpen,
  onAction,
}: DashboardTaskRowProps) => {
  const action = useMemo(
    () => resolveAction(task, allowRetry),
    [allowRetry, task],
  );
  const ActionIcon = action ? ACTION_ICONS[action] : null;
  const progress = Math.round(getProgress(task));

  return (
    <Row>
      <OpenButton
        type="button"
        $compact={compact}
        data-testid={`task-open-${task.id}`}
        title={`${t('View details')} ${task.name}`}
        onClick={() => onOpen(task.id)}
      >
        <TextBlock>
          <TaskName>{task.name}</TaskName>
          {compact ? null : <TaskMeta>{task.statusText}</TaskMeta>}
        </TextBlock>
        <StatusPill $tone={task.tone} $compact>
          {progress}%
        </StatusPill>
      </OpenButton>
      {action ? (
        <Actions>
          <ActionButton
            type="button"
            data-testid={`task-action-${action}-${task.id}`}
            title={`${t(ACTION_LABELS[action])} ${task.name}`}
            aria-label={`${t(ACTION_LABELS[action])} ${task.name}`}
            aria-busy={pending}
            disabled={pending}
            onClick={() => onAction(action, task.id)}
          >
            {pending || !ActionIcon ? <Spinner $size={12} /> : <ActionIcon />}
          </ActionButton>
        </Actions>
      ) : null}
    </Row>
  );
};
