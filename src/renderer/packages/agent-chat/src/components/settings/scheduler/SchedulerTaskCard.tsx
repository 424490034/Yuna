/**
 * SchedulerTaskCard — 单个自主任务卡片
 *
 * 展示名称/时刻/站点/状态/上次与下次运行/推送目标/最近结果，并提供操作按钮。
 */

import { useCallback } from 'react';
import { Button, Switch } from 'antd';
import { useI18n } from '../../../i18n';
import type {
  SchedulerPushTargetOption,
  SchedulerTaskView,
} from './schedulerClient';
import {
  formatDateTime,
  formatSites,
  formatTimes,
  pushStatusLabelKey,
  statusLabelKey,
  statusTone,
} from './schedulerViewModel';

/** 卡片属性 */
export interface SchedulerTaskCardProps {
  /** 任务 */
  task: SchedulerTaskView;
  /** 可选推送目标（用于展示文案） */
  targets: SchedulerPushTargetOption[];
  /** 当前操作中的任务 id */
  actionId: string | null;
  /** 启停 */
  onToggle: (task: SchedulerTaskView, enabled: boolean) => void;
  /** 立即执行 */
  onRunNow: (task: SchedulerTaskView) => void;
  /** 编辑 */
  onEdit: (task: SchedulerTaskView) => void;
  /** 删除 */
  onDelete: (task: SchedulerTaskView) => void;
}

/** 自主任务卡片 */
export function SchedulerTaskCard({
  task,
  targets,
  actionId,
  onToggle,
  onRunNow,
  onEdit,
  onDelete,
}: SchedulerTaskCardProps) {
  const { t } = useI18n();

  /** 解析推送目标展示文案 */
  const targetLabel = useCallback((): string => {
    if (!task.pushTarget) {
      return t('settings.scheduler.pushNone');
    }
    const found = targets.find(
      (item) =>
        item.channelType === task.pushTarget?.channelType &&
        item.accountId === task.pushTarget?.accountId &&
        item.externalChatId === task.pushTarget?.externalChatId,
    );
    return found?.label ?? task.pushTarget.externalChatId;
  }, [targets, task.pushTarget, t]);

  return (
    <div className="ref-settings-agent-card ref-scheduler-card">
      <div className="ref-settings-agent-card-row">
        <div>
          <div className="ref-settings-agent-card-title">{task.name}</div>
          <p className="ref-settings-agent-card-desc">
            {formatTimes(task.times)} · {formatSites(task.sites, t)}
          </p>
        </div>
        <div className="ref-scheduler-actions">
          <Switch
            checked={task.enabled}
            loading={actionId === task.id}
            onChange={(checked) => onToggle(task, checked)}
          />
          <Button
            size="small"
            autoInsertSpace={false}
            loading={task.running || actionId === task.id}
            disabled={task.running}
            onClick={() => onRunNow(task)}
          >
            {t('settings.scheduler.runNow')}
          </Button>
          <Button size="small" autoInsertSpace={false} onClick={() => onEdit(task)}>
            {t('settings.scheduler.edit')}
          </Button>
          <Button
            size="small"
            autoInsertSpace={false}
            danger
            disabled={task.running}
            onClick={() => onDelete(task)}
          >
            {t('settings.scheduler.delete')}
          </Button>
        </div>
      </div>

      <div className="ref-scheduler-meta">
        <span className={`ref-scheduler-chip is-${statusTone(task)}`}>
          {t(statusLabelKey(task))}
        </span>
        <span>
          {t('settings.scheduler.lastRun')}：
          {formatDateTime(task.lastRunAt, t('settings.scheduler.never'))}
        </span>
        <span>
          {t('settings.scheduler.nextRun')}：
          {formatDateTime(task.nextRunAt, t('settings.scheduler.never'))}
        </span>
        <span>
          {t('settings.scheduler.pushTarget')}：{targetLabel()}
        </span>
        {task.lastError ? (
          <span className="ref-scheduler-error-text">{task.lastError}</span>
        ) : null}
      </div>

      {task.recentRuns[0] ? (
        <div className="ref-scheduler-result">
          <span>{t('settings.scheduler.pushStatus')}：</span>
          <span>{t(pushStatusLabelKey(task.recentRuns[0].pushStatus))}</span>
          {task.lastResultText ? (
            <p className="ref-scheduler-result-text">{task.lastResultText}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
