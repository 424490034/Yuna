/** AsyncJobsPanel — 后台任务面板：父代理任务树、日志来源、文件变更与取消。 */

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { IconCloseSmall } from '../common/icons';
import { useI18n } from '../../i18n/I18nContext';
import { useAsyncJobs } from '../../hooks/useAsyncJobs';
import { buildAsyncJobTree } from '../../utils/asyncJobTree';
import { AsyncJobPlaceholderRow } from './AsyncJobPlaceholderRow';
import { AsyncJobRow } from './AsyncJobRow';

/** 面板属性 */
export interface AsyncJobsPanelProps {
  /** 关闭面板（提供时在操作区渲染关闭按钮） */
  onClose?: () => void;
  /** 会话归属：提供时仅展示该会话任务 */
  threadId?: string;
  /** 打开后定位的任务 id（滚动并高亮对应任务行） */
  focusJobId?: string | null;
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

  /** 任务树行（按父代理嵌套） */
  const treeRows = useMemo(() => buildAsyncJobTree(jobs), [jobs]);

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

  /** 取消任务（进行中禁用见行内 busy） */
  const handleCancel = useCallback(
    (jobId: string) => {
      void cancel(jobId);
    },
    [cancel],
  );

  /** 行节点注册（定位滚动用） */
  const assignRowRef = useCallback((jobId: string, node: HTMLDivElement | null) => {
    if (node) {
      rowRefs.current.set(jobId, node);
    } else {
      rowRefs.current.delete(jobId);
    }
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

  /** 任务树行渲染 */
  const rows = useMemo(
    () =>
      treeRows.map((treeRow) => {
        const job = treeRow.job;
        if (!job) {
          return <AsyncJobPlaceholderRow key={treeRow.key} treeRow={treeRow} />;
        }
        const jobId = job.id;
        return (
          <AsyncJobRow
            key={treeRow.key}
            job={job}
            treeRow={treeRow}
            expanded={expandedIds.has(jobId)}
            busy={busyJobId === jobId}
            focused={jobId === focusJobId}
            followLive={followLive}
            ctxMenuOpen={ctxMenuJobId === jobId}
            rowRef={(node) => assignRowRef(jobId, node)}
            onToggle={toggleExpanded}
            onCancel={handleCancel}
            onOpenContextMenu={openContextMenu}
            onCloseContextMenu={closeContextMenu}
          />
        );
      }),
    [
      treeRows,
      expandedIds,
      busyJobId,
      focusJobId,
      followLive,
      ctxMenuJobId,
      assignRowRef,
      toggleExpanded,
      handleCancel,
      openContextMenu,
      closeContextMenu,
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
      <div ref={listRef} className="ref-async-jobs-list">
        {rows}
      </div>
    </div>
  );
}

export default AsyncJobsPanel;
