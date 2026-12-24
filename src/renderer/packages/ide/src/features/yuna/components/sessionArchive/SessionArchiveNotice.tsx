/**
 * 归档结果提示：支持撤销、筛选已归档会话与关闭。
 */

import { useEffect, useRef } from 'react';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import type { SessionArchiveNoticeState } from '../../types/sessionArchiveTypes';

/** 单条提示自动关闭时长。 */
const NOTICE_DURATION_MS = 8000;

/** 提示组件属性。 */
interface Props {
  /** 当前提示；null 表示不显示。 */
  readonly notice: SessionArchiveNoticeState | null;
  /** 撤销请求进行中，禁用撤销入口并标记忙碌。 */
  readonly busy?: boolean;
  /** 撤销单条归档。 */
  readonly onUndo: (notice: SessionArchiveNoticeState) => void;
  /** 切到显示归档。 */
  readonly onShowArchived: () => void;
  /** 关闭提示。 */
  readonly onDismiss: () => void;
}

/**
 * 渲染归档结果轻提示，并在超时后自动关闭。
 * @param props 当前提示与动作
 * @returns 提示元素或 null
 */
export function SessionArchiveNotice({
  notice,
  busy = false,
  onUndo,
  onShowArchived,
  onDismiss,
}: Props) {
  const { t } = useI18n();
  /** 卸载或新提示到达后的超时清理 */
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const noticeKey = notice?.key;
  useEffect(() => {
    if (noticeKey === undefined) {
      return;
    }
    const timer = window.setTimeout(() => dismissRef.current(), NOTICE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [noticeKey]);

  if (!notice) {
    return null;
  }

  /** 该提示的正文。 */
  const message = (() => {
    switch (notice.kind) {
      case 'archived':
        return t('sessionArchive.notice.archived');
      case 'stoppedArchived':
        return t('sessionArchive.notice.stoppedArchived');
      case 'bulkArchived':
        return t('sessionArchive.notice.bulkArchived', { count: notice.count ?? 0 });
      case 'bulkActive':
        return t('sessionArchive.notice.bulkActive', { count: notice.count ?? 0 });
      case 'archivedNotOpenable':
        return t('sessionArchive.archivedNotOpenable');
      default:
        return t('sessionArchive.notice.failed');
    }
  })();

  /** 单条提示才提供撤销。 */
  const canUndo = notice.kind === 'archived' || notice.kind === 'stoppedArchived';
  /** 归档成功类提示都提供查看归档入口。 */
  const canShowArchived = canUndo || notice.kind === 'bulkArchived';

  return (
    <div
      key={notice.key}
      className={`ref-session-archive-notice is-${notice.kind}`}
      role={notice.kind === 'failed' || notice.kind === 'bulkActive' ? 'alert' : 'status'}
    >
      <span className="ref-session-archive-notice-text">{message}</span>
      {canUndo ? (
        <button
          type="button"
          className="ref-session-archive-notice-action"
          disabled={busy}
          aria-busy={busy}
          onClick={() => onUndo(notice)}
        >
          {t('sessionArchive.notice.undo')}
        </button>
      ) : null}
      {canUndo && canShowArchived ? (
        <span className="ref-session-archive-notice-separator" aria-hidden>
          {t('sessionArchive.notice.or')}
        </span>
      ) : null}
      {canShowArchived ? (
        <button
          type="button"
          className="ref-session-archive-notice-action"
          onClick={onShowArchived}
        >
          {t('sessionArchive.notice.showArchived')}
        </button>
      ) : null}
      <button
        type="button"
        className="ref-session-archive-notice-close"
        title={t('common.close')}
        aria-label={t('common.close')}
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  );
}
