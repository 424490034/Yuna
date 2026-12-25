/**
 * 下载管理弹窗：展示全部模型下载任务，支持暂停、断点继续、重试与取消。
 */
import { useCallback, useEffect, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Button, Modal } from 'antd';
import {
  CaretRightOutlined,
  CloseOutlined,
  LoadingOutlined,
  PauseOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import type { LocalLlmModelDownloadStatus } from '../../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../../apis/localLlmApi';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { formatBytes } from '../../utils/modelFormat';
import { formatDownloadEta } from '../../utils/downloadFormat';
import { ChipPill } from '../../theme/plinthShell.styles';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import {
  EmptyNote,
  ProgressFill,
  ProgressTrack,
  TaskActions,
  TaskCard,
  TaskHead,
  TaskList,
  TaskMeta,
} from './downloadCenterStyled';

// 状态标签映射
// 状态标签翻译键（渲染时按当前语言翻译）
const STATE_LABEL_KEY: Record<LocalLlmModelDownloadStatus['state'], string> = {
  queued: 'llm.排队中',
  downloading: 'llm.下载中',
  paused: 'llm.已暂停',
  verifying: 'llm.校验中',
  done: 'llm.已完成',
  failed: 'llm.失败',
  cancelled: 'llm.已取消',
};

// 任务属性
interface DownloadManagerDialogProps {
  // 是否打开
  open: boolean;
  // 关闭回调
  onClose: () => void;
}

// 下载管理弹窗
export function DownloadManagerDialog({ open, onClose }: DownloadManagerDialogProps): ReactElement {
  // 界面文案翻译函数
  const t = useLocalLlmT();
  // 任务列表
  const [tasks, setTasks] = useState<LocalLlmModelDownloadStatus[]>([]);
  // 正在执行控制动作的任务 ID
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  // 列表拉取在途锁（防止定时轮询与控制动作后的立即刷新并发覆盖）
  const listLockRef = useRef(false);
  // 拉取下载列表
  const loadList = useCallback(async () => {
    if (listLockRef.current) return;
    listLockRef.current = true;
    try {
      const list = await localLlmApi.listDownloads();
      setTasks(list);
    } catch {
      // 轮询失败保持上次列表
    } finally {
      listLockRef.current = false;
    }
  }, []);

  // 打开时每 1.5 秒轮询一次；关闭即停止
  useEffect(() => {
    if (!open) {
      return;
    }
    void loadList();
    const timer = setInterval(() => {
      void loadList();
    }, 1500);
    return () => clearInterval(timer);
  }, [loadList, open]);

  // 执行指定动作（带任务级 loading 防重复）
  const runAction = useCallback(
    async (taskId: string, action: 'pause' | 'resume' | 'cancel') => {
      if (busyTaskId) {
        return;
      }
      setBusyTaskId(taskId);
      try {
        if (action === 'pause') {
          await localLlmApi.pauseDownload(taskId);
        } else if (action === 'resume') {
          await localLlmApi.resumeDownload(taskId);
        } else {
          await localLlmApi.cancelDiscoverDownload(taskId);
        }
        await loadList();
      } catch {
        // 错误由下一轮轮询状态反映
      } finally {
        setBusyTaskId(null);
      }
    },
    [busyTaskId, loadList],
  );

  // 渲染单个任务控制按钮（图标 + title + aria-label）
  function renderActions(task: LocalLlmModelDownloadStatus): ReactElement {
    const busy = busyTaskId === task.taskId;
    const disableAll = busyTaskId !== null;
    return (
      <TaskActions>
        {(task.state === 'downloading' || task.state === 'queued') && (
          <Button
            type="text"
            size="small"
            icon={<PauseOutlined />}
            title={t('llm.暂停下载（保留断点）')}
            aria-label={t('llm.暂停下载 {{p0}}', { p0: task.fileName })}
            loading={busy}
            disabled={disableAll}
            onClick={() => void runAction(task.taskId, 'pause')}
          />
        )}
        {(task.state === 'paused' || task.state === 'failed' || task.state === 'cancelled') && (
          <Button
            type="text"
            size="small"
            icon={task.state === 'paused' ? <CaretRightOutlined /> : <ReloadOutlined />}
            title={
              task.state === 'paused'
                ? t('llm.继续下载（断点续传）')
                : t('llm.重试下载（优先断点续传）')
            }
            aria-label={t('llm.继续下载 {{p0}}', { p0: task.fileName })}
            loading={busy}
            disabled={disableAll}
            onClick={() => void runAction(task.taskId, 'resume')}
          />
        )}
        {task.state !== 'done' && task.state !== 'failed' && task.state !== 'cancelled' && (
          <Button
            type="text"
            size="small"
            danger
            icon={<CloseOutlined />}
            title={t('llm.取消下载（保留已下载部分，可稍后断点续传）')}
            aria-label={t('llm.取消下载 {{p0}}', { p0: task.fileName })}
            loading={busy}
            disabled={disableAll}
            onClick={() => void runAction(task.taskId, 'cancel')}
          />
        )}
        {busy ? <LoadingOutlined /> : null}
      </TaskActions>
    );
  }

  return (
    <Modal
      title={t('llm.下载管理')}
      open={open}
      onCancel={onClose}
      footer={null}
      width={720}
      rootClassName="local-llm-modal"
      getContainer={getYunaRootPopupContainer}
    >
      <TaskList>
        {tasks.length === 0 ? (
          <EmptyNote>{t('llm.暂无下载任务；到「模型库 › 找模型」挑选模型文件下载后会出现在这里。')}</EmptyNote>
        ) : (
          tasks.map((task) => {
            const percent =
              task.totalBytes && task.totalBytes > 0
                ? Math.min(100, Math.round((task.loadedBytes / task.totalBytes) * 100))
                : 0;
            const stateTone =
              task.state === 'done'
                ? 'success'
                : task.state === 'failed'
                  ? 'danger'
                  : task.state === 'paused'
                    ? 'warning'
                    : 'accent';
            return (
              <TaskCard key={task.taskId}>
                <TaskHead>
                  <strong>{task.fileName}</strong>
                  <ChipPill $tone={stateTone}>{t(STATE_LABEL_KEY[task.state])}</ChipPill>
                </TaskHead>
                <ProgressTrack>
                  <ProgressFill $percent={percent} />
                </ProgressTrack>
                <TaskMeta>
                  <span>{task.repoId}</span>
                  <span>
                    {formatBytes(task.loadedBytes)} /{' '}
                    {task.totalBytes ? formatBytes(task.totalBytes) : t('llm.未知')}
                  </span>
                  {task.state === 'downloading' ? (
                    <>
                      <span>{t('llm.速度 {{p0}}/s', { p0: formatBytes(task.bytesPerSecond ?? 0) })}</span>
                      <span>{t('llm.剩余 {{p0}}', { p0: formatDownloadEta(task.etaSeconds, t) })}</span>
                    </>
                  ) : null}
                  {task.error ? <span>{t('llm.原因：{{p0}}', { p0: task.error })}</span> : null}
                </TaskMeta>
                {renderActions(task)}
              </TaskCard>
            );
          })
        )}
      </TaskList>
    </Modal>
  );
}
