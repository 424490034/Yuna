/**
 * SchedulerSettingsPanel — 设置页「自主任务」区块
 *
 * 任务列表/新建/编辑/启停/立即执行/删除与最近结果展示；
 * 运行中任务存在时每 5 秒刷新一次列表。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Modal } from 'antd';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { useI18n } from '../../../i18n';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { SchedulerTaskCard } from './SchedulerTaskCard';
import { SchedulerTaskEditorModal } from './SchedulerTaskEditorModal';
import {
  useSchedulerAction,
  useSchedulerTargets,
  useSchedulerTasks,
  type SchedulerTaskSaveInput,
  type SchedulerTaskView,
} from './schedulerClient';

/** 提取错误文案 */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 自主任务设置面板 */
export function SchedulerSettingsPanel() {
  const { t } = useI18n();
  const { tasks, loading, refresh } = useSchedulerTasks();
  const { targets, refresh: refreshTargets } = useSchedulerTargets();
  const { loading: saving, execute: runSave } = useSchedulerAction<
    Record<string, unknown>
  >(NodeIPCServerUrl.SchedulerTaskSave);
  const { execute: runToggle } = useSchedulerAction<Record<string, unknown>>(
    NodeIPCServerUrl.SchedulerTaskToggle,
  );
  const { execute: runNow } = useSchedulerAction<Record<string, unknown>>(
    NodeIPCServerUrl.SchedulerTaskRunNow,
  );
  const { execute: runDelete } = useSchedulerAction<Record<string, unknown>>(
    NodeIPCServerUrl.SchedulerTaskDelete,
  );
  const [errorMessage, setErrorMessage] = useState('');
  const [actionId, setActionId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<SchedulerTaskView | null>(null);
  const hasRunning = useMemo(() => tasks.some((task) => task.running), [tasks]);

  /** 拉取列表并处理失败 */
  const reload = useCallback(async () => {
    setErrorMessage('');
    try {
      const response = await refresh();
      if (response.success === false) {
        setErrorMessage(
          t('settings.scheduler.loadFailed', {
            message: response.error ?? '',
          }),
        );
      }
    } catch (error) {
      setErrorMessage(
        t('settings.scheduler.loadFailed', { message: errorText(error) }),
      );
    }
  }, [refresh, t]);

  useEffect(() => {
    void reload();
    void refreshTargets();
  }, [reload, refreshTargets]);

  useEffect(() => {
    if (!hasRunning) {
      return undefined;
    }
    const timer = setInterval(() => {
      void refresh();
    }, 5000);
    return () => clearInterval(timer);
  }, [hasRunning, refresh]);

  /** 启停任务 */
  const handleToggle = useCallback(
    async (task: SchedulerTaskView, enabled: boolean) => {
      setActionId(task.id);
      try {
        const response = await runToggle({ id: task.id, enabled });
        await reload();
        if (response.success === false) {
          setErrorMessage(
            t('settings.scheduler.actionFailed', {
              message: response.error ?? '',
            }),
          );
        }
      } catch (error) {
        setErrorMessage(
          t('settings.scheduler.actionFailed', { message: errorText(error) }),
        );
      } finally {
        setActionId(null);
      }
    },
    [runToggle, reload, t],
  );

  /** 立即执行 */
  const handleRunNow = useCallback(
    async (task: SchedulerTaskView) => {
      setActionId(task.id);
      try {
        const response = await runNow({ id: task.id });
        await reload();
        if (response.success === false) {
          setErrorMessage(
            t('settings.scheduler.actionFailed', {
              message: response.error ?? '',
            }),
          );
        }
      } catch (error) {
        setErrorMessage(
          t('settings.scheduler.actionFailed', { message: errorText(error) }),
        );
      } finally {
        setActionId(null);
      }
    },
    [runNow, reload, t],
  );

  /** 删除任务（二次确认） */
  const handleDelete = useCallback(
    (task: SchedulerTaskView) => {
      Modal.confirm({
        title: t('settings.scheduler.deleteTitle'),
        content: t('settings.scheduler.deleteBody'),
        okText: t('common.delete'),
        cancelText: t('common.cancel'),
        okButtonProps: { danger: true, autoInsertSpace: false },
        cancelButtonProps: { autoInsertSpace: false },
        getContainer: getYunaRootPopupContainer,
        onOk: async () => {
          const response = await runDelete({ id: task.id });
          await reload();
          if (response.success === false) {
            setErrorMessage(
              t('settings.scheduler.actionFailed', {
                message: response.error ?? '',
              }),
            );
          }
        },
      });
    },
    [runDelete, reload, t],
  );

  /** 保存任务 */
  const handleSubmit = useCallback(
    async (input: SchedulerTaskSaveInput) => {
      try {
        const response = await runSave({ ...input });
        if (response.success === false) {
          setErrorMessage(
            t('settings.scheduler.saveFailed', {
              message: response.error ?? '',
            }),
          );
          return;
        }
        setEditorOpen(false);
        setEditingTask(null);
        await reload();
      } catch (error) {
        setErrorMessage(
          t('settings.scheduler.saveFailed', { message: errorText(error) }),
        );
      }
    },
    [runSave, reload, t],
  );

  /** 打开新建弹窗 */
  const openCreate = useCallback(() => {
    setEditingTask(null);
    setEditorOpen(true);
  }, []);

  /** 打开编辑弹窗 */
  const openEdit = useCallback((task: SchedulerTaskView) => {
    setEditingTask(task);
    setEditorOpen(true);
  }, []);

  return (
    <div className="ref-scheduler-panel">
      <div className="ref-settings-agent-card">
        <div className="ref-settings-agent-card-row">
          <div>
            <div className="ref-settings-agent-card-title">
              {t('settings.title.scheduler')}
            </div>
            <p className="ref-settings-agent-card-desc">
              {t('settings.scheduler.desc')}
            </p>
          </div>
          <div className="ref-scheduler-actions">
            <Button
              autoInsertSpace={false}
              onClick={() => void reload()}
              loading={loading}
            >
              {t('settings.scheduler.refresh')}
            </Button>
            <Button type="primary" autoInsertSpace={false} onClick={openCreate}>
              {t('settings.scheduler.create')}
            </Button>
          </div>
        </div>
      </div>

      {errorMessage ? (
        <div className="ref-scheduler-error" role="alert">
          {errorMessage}
        </div>
      ) : null}

      {tasks.length === 0 ? (
        <div className="ref-scheduler-empty">{t('settings.scheduler.empty')}</div>
      ) : (
        <div className="ref-scheduler-list">
          {tasks.map((task) => (
            <SchedulerTaskCard
              key={task.id}
              task={task}
              targets={targets}
              actionId={actionId}
              onToggle={(item, enabled) => void handleToggle(item, enabled)}
              onRunNow={(item) => void handleRunNow(item)}
              onEdit={openEdit}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}

      <SchedulerTaskEditorModal
        open={editorOpen}
        task={editingTask}
        targets={targets}
        saving={saving}
        onCancel={() => setEditorOpen(false)}
        onSubmit={(input) => void handleSubmit(input)}
      />
    </div>
  );
}
