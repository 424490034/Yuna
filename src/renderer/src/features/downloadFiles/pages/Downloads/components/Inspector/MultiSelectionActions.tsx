import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Pause, Play, Trash2 } from 'lucide-react';
import { DownloaderButton } from '../../../../components/ui/Button';
import { DownloaderTheme } from '../../../../styles/tokens';
import { useMessage } from '../../../../../../hooks/useMessage';
import { useTaskActions } from '../../hooks/useTaskActions';
import type { DownloadTaskView } from '../../types';
import { ConfirmDialog } from '../ConfirmDialog';

/** 动作栏内容 */
const Root = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
`;

/** 选择计数 */
const CountText = styled.span`
  margin-right: auto;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 多选动作属性 */
export interface MultiSelectionActionsProps {
  /** 已选任务 */
  tasks: DownloadTaskView[];
}

/**
 * 多选任务批量动作栏
 * 提供批量暂停、继续与移除入口
 * @param props 多选动作属性
 * @returns 动作栏元素
 */
export const MultiSelectionActions: React.FC<MultiSelectionActionsProps> = ({
  tasks,
}: MultiSelectionActionsProps) => {
  const message = useMessage();
  const { pauseTasks, resumeTasks, removeTask } = useTaskActions();
  const [busy, setBusy] = useState<'pause' | 'resume' | 'remove' | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const gids = tasks.map((task) => task.id);

  // 批量暂停
  const handlePause = useCallback(async () => {
    if (gids.length === 0) {
      return;
    }
    setBusy('pause');
    try {
      await pauseTasks(gids);
      message.success(`已暂停 ${gids.length} 个任务`);
    } catch (error) {
      message.error((error as Error).message || '批量暂停失败');
    } finally {
      setBusy(null);
    }
  }, [gids, message, pauseTasks]);

  // 批量继续
  const handleResume = useCallback(async () => {
    if (gids.length === 0) {
      return;
    }
    setBusy('resume');
    try {
      await resumeTasks(gids);
      message.success(`已继续 ${gids.length} 个任务`);
    } catch (error) {
      message.error((error as Error).message || '批量继续失败');
    } finally {
      setBusy(null);
    }
  }, [gids, message, resumeTasks]);

  // 批量移除
  const handleRemove = useCallback(async () => {
    if (tasks.length === 0) {
      return;
    }
    setBusy('remove');
    try {
      const results = await Promise.allSettled(
        tasks.map((task) => removeTask(task.id, task.status)),
      );
      const failed = results.filter((item) => item.status === 'rejected');
      if (failed.length > 0) {
        const first = failed[0];
        const reason =
          first.status === 'rejected' && first.reason instanceof Error
            ? first.reason.message
            : '部分任务移除失败';
        message.error(reason);
      } else {
        message.success(`已移除 ${tasks.length} 个任务`);
      }
      setConfirmOpen(false);
    } catch (error) {
      message.error((error as Error).message || '批量移除失败');
    } finally {
      setBusy(null);
    }
  }, [message, removeTask, tasks]);

  return (
    <Root>
      <CountText>已选 {tasks.length} 项</CountText>
      <DownloaderButton
        size="xs"
        variant="outline"
        loading={busy === 'pause'}
        disabled={busy !== null}
        onClick={() => void handlePause()}
      >
        <Pause /> 暂停
      </DownloaderButton>
      <DownloaderButton
        size="xs"
        variant="outline"
        loading={busy === 'resume'}
        disabled={busy !== null}
        onClick={() => void handleResume()}
      >
        <Play /> 继续
      </DownloaderButton>
      <DownloaderButton
        size="xs"
        variant="outline"
        loading={busy === 'remove'}
        disabled={busy !== null}
        onClick={() => setConfirmOpen(true)}
      >
        <Trash2 /> 移除
      </DownloaderButton>
      <ConfirmDialog
        open={confirmOpen}
        title="移除所选任务"
        content={`确定移除 ${tasks.length} 个任务？已下载文件不会被删除。`}
        loading={busy === 'remove'}
        onConfirm={() => void handleRemove()}
        onCancel={() => {
          if (busy !== 'remove') {
            setConfirmOpen(false);
          }
        }}
      />
    </Root>
  );
};
