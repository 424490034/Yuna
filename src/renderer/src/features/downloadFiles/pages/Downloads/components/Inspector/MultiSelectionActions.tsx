import { t } from '../../../../i18n';
import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Pause, Play, Trash2 } from 'lucide-react';
import { DownloaderButton } from '../../../../components/ui/Button';
import { DownloaderTheme } from '../../../../styles/tokens';
import { useMessage } from '../../../../../../hooks/useMessage';
import { useTaskActions } from '../../hooks/useTaskActions';
import type { DownloadTaskView } from '../../types';
import { ConfirmDialog } from '../../../../components/ConfirmDialog';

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
      message.success(t("Paused {0} tasks", { "0": gids.length }));
    } catch (error) {
      message.error((error as Error).message || t("Batch pause failed"));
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
      message.success(t("Resumed {0} tasks", { "0": gids.length }));
    } catch (error) {
      message.error((error as Error).message || t("Batch resume failed"));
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
            : t("Some tasks failed to be removed");
        message.error(reason);
      } else {
        message.success(t("Removed {0} tasks", { "0": tasks.length }));
      }
      setConfirmOpen(false);
    } catch (error) {
      message.error((error as Error).message || t("Batch removal failed"));
    } finally {
      setBusy(null);
    }
  }, [message, removeTask, tasks]);

  return (
    <Root>
      <CountText>{t("Selected")} {tasks.length} {t("items")}</CountText>
      <DownloaderButton
        size="xs"
        variant="outline"
        loading={busy === 'pause'}
        disabled={busy !== null}
        onClick={() => void handlePause()}
      >
        <Pause /> {t("Pause")}
      </DownloaderButton>
      <DownloaderButton
        size="xs"
        variant="outline"
        loading={busy === 'resume'}
        disabled={busy !== null}
        onClick={() => void handleResume()}
      >
        <Play /> {t("Resume")}
      </DownloaderButton>
      <DownloaderButton
        size="xs"
        variant="outline"
        loading={busy === 'remove'}
        disabled={busy !== null}
        onClick={() => setConfirmOpen(true)}
      >
        <Trash2 /> {t("Remove")}
      </DownloaderButton>
      <ConfirmDialog
        open={confirmOpen}
        title={t("Remove selected tasks")}
        content={t("Remove {0} tasks? Downloaded files will not be deleted.", { "0": tasks.length })}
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
