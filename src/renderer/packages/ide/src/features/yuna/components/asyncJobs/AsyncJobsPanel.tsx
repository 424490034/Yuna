/** AsyncJobsPanel — 后台任务面板：运行中/最近结算、输出尾、小组件与取消。 */

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { IconCloseSmall } from '../common/icons';
import { useI18n } from '../../i18n/I18nContext';
import type { TFunction } from '../../i18n';
import { useAsyncJobs } from '../../hooks/useAsyncJobs';
import type { AsyncJobSnapshot, AsyncJobStatus } from '../../types/asyncJobTypes';
import { asyncJobTypeLabelKey } from '../../utils/asyncJobTypeLabels';
import { AsyncJobCommandTape } from './AsyncJobCommandTape';
import { AsyncJobWidgetList } from './AsyncJobWidgetList';

/** 面板属性 */
export interface AsyncJobsPanelProps {
  /** 关闭面板（提供时在操作区渲染关闭按钮） */
  onClose?: () => void;
  /** 会话归属：提供时仅展示该会话任务 */
  threadId?: string;
  /** 打开后定位的任务 id（滚动并高亮对应任务行） */
  focusJobId?: string | null;
}

/** 状态文案 */
function statusLabel(t: TFunction, status: AsyncJobStatus): string {
  switch (status) {
    case 'running':
      return t('agent.asyncJobs.statusRunning');
    case 'completed':
      return t('agent.asyncJobs.statusCompleted');
    case 'failed':
      return t('agent.asyncJobs.statusFailed');
    case 'cancelled':
      return t('agent.asyncJobs.statusCancelled');
    default:
      return status;
  }
}

/** 任务类型文案（未知类型原样展示） */
function typeLabel(t: TFunction, type: string): string {
  const key = asyncJobTypeLabelKey(type);
  return key ? t(key) : type;
}

/** 投递状态文案（仅已结算任务展示；与主进程投递事件同源） */
function deliveryLabel(t: TFunction, job: AsyncJobSnapshot): string | null {
  if (job.status === 'running') {
    return null;
  }
  if (job.deliveryPending) {
    return t('agent.asyncJobs.deliveryPending');
  }
  if (job.delivered) {
    return t('agent.asyncJobs.delivered');
  }
  return null;
}

/** 时间文案 */
function formatClock(value: number | undefined): string {
  if (value === undefined) {
    return '';
  }
  return new Date(value).toLocaleTimeString();
}

/** 后台任务面板 */
export function AsyncJobsPanel({ onClose, threadId, focusJobId }: AsyncJobsPanelProps) {
  const { t } = useI18n();
  /** 是否实时跟随运行中任务（缩短轮询并让终端滚到底部） */
  const [followLive, setFollowLive] = useState(true);
  const { jobs, loading, error, notice, busyJobId, refresh, cancel } = useAsyncJobs(
    true,
    threadId,
    followLive,
  );
  /** 展开输出尾的任务 id 集合 */
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set());
  /** 右键菜单打开的任务 id（空表示关闭） */
  const [ctxMenuJobId, setCtxMenuJobId] = useState<string | null>(null);
  /** 任务行节点索引：定位指定任务时滚动到对应行 */
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  /** 任务列表容器（定位时只在当前列表内查找） */
  const listRef = useRef<HTMLDivElement | null>(null);
  /** 已定位任务 id：避免轮询刷新后反复把用户滚回目标行 */
  const scrolledFocusRef = useRef<string | null>(null);

  // info 定位请求：自动展开目标任务并滚动到可视区域
  useEffect(() => {
    if (!focusJobId) {
      return;
    }
    setExpandedIds((prev) => {
      if (prev.has(focusJobId)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(focusJobId);
      return next;
    });
  }, [focusJobId]);

  useEffect(() => {
    if (!focusJobId || scrolledFocusRef.current === focusJobId) {
      return;
    }
    const row = rowRefs.current.get(focusJobId);
    if (!row || !listRef.current?.contains(row)) {
      return;
    }
    scrolledFocusRef.current = focusJobId;
    row.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, [focusJobId, jobs]);

  /** 切换输出尾展开 */
  const toggleExpanded = useCallback((jobId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(jobId)) {
        next.delete(jobId);
      } else {
        next.add(jobId);
      }
      return next;
    });
  }, []);

  /** 切换实时跟随 */
  const toggleFollowLive = useCallback(() => {
    setFollowLive((prev) => !prev);
  }, []);

  /** 打开任务行右键菜单 */
  const openContextMenu = useCallback((jobId: string, event: ReactMouseEvent) => {
    event.preventDefault();
    setCtxMenuJobId(jobId);
  }, []);

  /** 关闭任务行右键菜单 */
  const closeContextMenu = useCallback(() => {
    setCtxMenuJobId(null);
  }, []);

  // info 右键菜单打开时：点击别处或按 Esc 关闭
  useEffect(() => {
    if (!ctxMenuJobId) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeContextMenu();
      }
    };
    window.addEventListener('mousedown', closeContextMenu);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', closeContextMenu);
      window.removeEventListener('keydown', onKey);
    };
  }, [ctxMenuJobId, closeContextMenu]);

  /** 刷新按钮 */
  const handleRefresh = useCallback(() => {
    void refresh(true);
  }, [refresh]);

  /** 任务行 */
  const rows = useMemo(
    () =>
      jobs.map((job: AsyncJobSnapshot) => {
        const expanded = expandedIds.has(job.id);
        const busy = busyJobId === job.id;
        const delivery = deliveryLabel(t, job);
        return (
          <div
            key={job.id}
            ref={(node) => {
              if (node) {
                rowRefs.current.set(job.id, node);
              } else {
                rowRefs.current.delete(job.id);
              }
            }}
            className={`ref-async-job-row${job.id === focusJobId ? ' is-focused' : ''}`}
            data-job-id={job.id}
            data-status={job.status}
            onContextMenu={(event) => openContextMenu(job.id, event)}
          >
            <div className="ref-async-job-row-head">
              <span className="ref-async-job-head-main">
                <span className="ref-async-job-type">{typeLabel(t, job.type)}</span>
                <span className="ref-async-job-title" title={job.label}>
                  {job.label}
                </span>
              </span>
              <span className="ref-async-job-status">
                {statusLabel(t, job.status)}
                {delivery ? ` · ${delivery}` : ''}
              </span>
            </div>
            {job.intent ? <div className="ref-async-job-intent">{job.intent}</div> : null}
            <div className="ref-async-job-meta">
              <span>{formatClock(job.startTime)}</span>
              {job.endTime !== undefined ? <span>{formatClock(job.endTime)}</span> : null}
              <span>{job.progressText}</span>
            </div>
            {job.commands?.length ? (
              <AsyncJobCommandTape
                commands={job.commands}
                step={job.step}
                stepKind={job.stepKind}
              />
            ) : null}
            <AsyncJobWidgetList inputs={job.widgetInputs} follow={followLive} />
            <div className="ref-async-job-actions">
              <button
                type="button"
                className="ref-async-job-action"
                aria-expanded={expanded}
                onClick={() => toggleExpanded(job.id)}
              >
                {expanded ? t('agent.asyncJobs.collapse') : t('agent.asyncJobs.expand')}
              </button>
              {job.status === 'running' ? (
                <button
                  type="button"
                  className="ref-async-job-action ref-async-job-action--danger"
                  disabled={busy}
                  onClick={() => void cancel(job.id)}
                >
                  {busy ? t('agent.asyncJobs.cancelling') : t('agent.asyncJobs.cancel')}
                </button>
              ) : null}
            </div>
            {expanded && job.truncated ? (
              <div className="ref-async-job-truncated">{t('agent.asyncJobs.truncated')}</div>
            ) : null}
            {ctxMenuJobId === job.id ? (
              <div
                className="ref-async-job-ctxmenu"
                role="menu"
                aria-label={t('agent.asyncJobs.ctxMenuAria')}
                onMouseDown={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  role="menuitem"
                  className="ref-async-job-ctxmenu-item"
                  onClick={() => {
                    closeContextMenu();
                    if (!expanded) {
                      toggleExpanded(job.id);
                    }
                  }}
                >
                  {t('agent.asyncJobs.menuDetails')}
                </button>
                {job.status === 'running' ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="ref-async-job-ctxmenu-item ref-async-job-ctxmenu-item--danger"
                    disabled={busy}
                    onClick={() => {
                      closeContextMenu();
                      void cancel(job.id);
                    }}
                  >
                    {t('agent.asyncJobs.menuCancel')}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      }),
    [
      jobs,
      expandedIds,
      busyJobId,
      t,
      toggleExpanded,
      cancel,
      focusJobId,
      ctxMenuJobId,
      closeContextMenu,
      openContextMenu,
      followLive,
    ],
  );

  return (
    <div className="ref-async-jobs-panel" data-testid="async-jobs-panel">
      <div className="ref-async-jobs-head">
        <span className="ref-async-jobs-title">{t('agent.asyncJobs.title')}</span>
        <div className="ref-async-jobs-head-actions">
          <button
            type="button"
            className="ref-async-job-action"
            disabled={loading}
            onClick={handleRefresh}
          >
            {loading ? t('agent.asyncJobs.loading') : t('agent.asyncJobs.refresh')}
          </button>
          {onClose ? (
            <button
              type="button"
              className="ref-async-job-action ref-async-jobs-close"
              aria-label={t('common.close')}
              title={t('common.close')}
              onClick={onClose}
            >
              <IconCloseSmall />
            </button>
          ) : null}
        </div>
      </div>
      <div className="ref-async-jobs-followbar">
        <button
          type="button"
          className={`ref-async-job-follow${followLive ? ' is-active' : ''}`}
          aria-pressed={followLive}
          title={t('agent.asyncJobs.followLiveHint')}
          onClick={toggleFollowLive}
        >
          {followLive ? t('agent.asyncJobs.followLiveOn') : t('agent.asyncJobs.followLiveOff')}
        </button>
      </div>
      {notice ? (
        <div className="ref-async-jobs-notice" role="status">
          {notice}
        </div>
      ) : null}
      {error ? <div className="ref-async-jobs-error">{error}</div> : null}
      {loading && jobs.length === 0 ? (
        <div className="ref-async-jobs-empty">{t('agent.asyncJobs.loading')}</div>
      ) : null}
      {!loading && jobs.length === 0 && !error ? (
        <div className="ref-async-jobs-empty">{t('agent.asyncJobs.empty')}</div>
      ) : null}
      <div ref={listRef} className="ref-async-jobs-list">{rows}</div>
    </div>
  );
}

export default AsyncJobsPanel;
