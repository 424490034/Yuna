/** AsyncJobRow — 后台任务行：树导轨、状态、日志来源、文件变更、步骤与操作。 */

import { useMemo, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import type { TFunction } from '../../i18n';
import type {
  AsyncJobFileChangeSummary,
  AsyncJobLogSource,
  AsyncJobSnapshot,
  AsyncJobStatus,
} from '../../types/asyncJobTypes';
import { asyncJobTypeLabelKey } from '../../utils/asyncJobTypeLabels';
import { asyncJobTreeGuide, type AsyncJobTreeRow } from '../../utils/asyncJobTree';
import { AsyncJobCommandTape } from './AsyncJobCommandTape';
import { AsyncJobWidgetList } from './AsyncJobWidgetList';

/** 任务行属性 */
export interface AsyncJobRowProps {
  /** 任务快照 */
  job: AsyncJobSnapshot;
  /** 任务树行（层级与导轨） */
  treeRow: AsyncJobTreeRow;
  /** 是否展开输出尾 */
  expanded: boolean;
  /** 是否取消中 */
  busy: boolean;
  /** 是否定位目标行 */
  focused: boolean;
  /** 是否实时跟随运行中任务 */
  followLive: boolean;
  /** 右键菜单是否打开 */
  ctxMenuOpen: boolean;
  /** 行节点回调（定位滚动用） */
  rowRef: (node: HTMLDivElement | null) => void;
  /** 切换展开 */
  onToggle: (jobId: string) => void;
  /** 取消任务 */
  onCancel: (jobId: string) => void;
  /** 打开右键菜单 */
  onOpenContextMenu: (jobId: string, event: ReactMouseEvent) => void;
  /** 关闭右键菜单 */
  onCloseContextMenu: () => void;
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

/** 投递状态文案（仅已结算任务展示） */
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
  return value === undefined ? '' : new Date(value).toLocaleTimeString();
}

/** 日志来源文案（重定向文件 / 管道） */
function logSourceText(t: TFunction, source: AsyncJobLogSource): string {
  if (source.kind === 'file') {
    return `${t('agent.asyncJobs.logSourceFile')} · ${source.path ?? ''}`;
  }
  const pipe = [source.producer, source.consumer].filter(Boolean).join(' → ');
  return `${t('agent.asyncJobs.logSourcePipe')}${pipe ? ` · ${pipe}` : ''}`;
}

/** 取路径末段展示 */
function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/** 文件变更摘要行 */
function FileChangeLine({
  summary,
  t,
}: {
  summary: AsyncJobFileChangeSummary;
  t: TFunction;
}) {
  const names = summary.files.map(baseName).join('、');
  return (
    <div
      className="ref-async-job-file-changes"
      title={summary.files.join('\n')}
    >
      <span className="ref-async-job-file-changes-label">
        {t('agent.asyncJobs.fileChanges')} · {summary.count}
      </span>
      {names ? <span className="ref-async-job-file-changes-names">{names}</span> : null}
    </div>
  );
}

/** 任务行 */
export function AsyncJobRow(props: AsyncJobRowProps) {
  const { t } = useI18n();
  const { job, treeRow } = props;
  const delivery = deliveryLabel(t, job);
  const guide = asyncJobTreeGuide(treeRow);
  const settledParent = treeRow.hasChildren && job.status !== 'running';
  const className = [
    'ref-async-job-row',
    props.focused ? 'is-focused' : '',
    treeRow.depth > 0 ? 'is-child' : '',
    settledParent ? 'is-dim' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const logSource = job.logSource;

  /** 日志来源节点（复用同一渲染） */
  const logSourceNode = useMemo(() => {
    if (!logSource) {
      return null;
    }
    return (
      <span className="ref-async-job-log-source" title={logSource.path}>
        {logSourceText(t, logSource)}
      </span>
    );
  }, [logSource, t]);

  return (
    <div
      ref={props.rowRef}
      className={className}
      data-job-id={job.id}
      data-status={job.status}
      data-placeholder={settledParent ? 'true' : undefined}
      onContextMenu={(event) => props.onOpenContextMenu(job.id, event)}
    >
      <div className="ref-async-job-row-head">
        <span className="ref-async-job-head-main">
          {guide ? (
            <span className="ref-async-job-tree-guide" aria-hidden="true">
              {guide}
            </span>
          ) : null}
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
        {logSourceNode}
      </div>
      {job.fileChanges ? <FileChangeLine summary={job.fileChanges} t={t} /> : null}
      {job.commands?.length ? (
        <AsyncJobCommandTape commands={job.commands} step={job.step} stepKind={job.stepKind} />
      ) : null}
      <AsyncJobWidgetList inputs={job.widgetInputs} follow={props.followLive} />
      <div className="ref-async-job-actions">
        <button
          type="button"
          className="ref-async-job-action"
          aria-expanded={props.expanded}
          onClick={() => props.onToggle(job.id)}
        >
          {props.expanded ? t('agent.asyncJobs.collapse') : t('agent.asyncJobs.expand')}
        </button>
        {job.status === 'running' ? (
          <button
            type="button"
            className="ref-async-job-action ref-async-job-action--danger"
            disabled={props.busy}
            onClick={() => props.onCancel(job.id)}
          >
            {props.busy ? t('agent.asyncJobs.cancelling') : t('agent.asyncJobs.cancel')}
          </button>
        ) : null}
      </div>
      {props.expanded && job.truncated ? (
        <div className="ref-async-job-truncated">{t('agent.asyncJobs.truncated')}</div>
      ) : null}
      {props.ctxMenuOpen ? (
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
              props.onCloseContextMenu();
              if (!props.expanded) {
                props.onToggle(job.id);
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
              disabled={props.busy}
              onClick={() => {
                props.onCloseContextMenu();
                props.onCancel(job.id);
              }}
            >
              {t('agent.asyncJobs.menuCancel')}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default AsyncJobRow;
