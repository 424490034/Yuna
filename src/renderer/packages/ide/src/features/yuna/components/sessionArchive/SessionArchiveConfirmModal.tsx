/**
 * 运行中会话归档确认：列出将被停止的工作，确认后停止并归档。
 */

import { Button } from 'antd';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import type {
  SessionArchiveActivity,
  SessionArchiveConfirmRequest,
} from '../../types/sessionArchiveTypes';
import { EditorThemeModal } from '../../../../../../agent-chat/src/components/common/editorThemeModal.styles';

/** 确认框属性。 */
interface Props {
  /** 待确认请求；null 表示未打开。 */
  readonly request: SessionArchiveConfirmRequest | null;
  /** 是否正在提交。 */
  readonly busy: boolean;
  /** 提交失败文案。 */
  readonly error: string | null;
  /** 确认回调。 */
  readonly onConfirm: () => void | Promise<void>;
  /** 取消回调。 */
  readonly onCancel: () => void;
}

/**
 * 把一类活动渲染为 DSH 风格的一行说明。
 * @param activity 活动族与明细
 * @param t 翻译函数
 * @returns 确认框内的一行文案
 */
export function formatArchiveActivityLine(activity: SessionArchiveActivity, t: TFunction): string {
  /** 活动项名称；没有名称时回落 id。 */
  const names = (activity.items ?? []).map((item) => item.label ?? item.id).join(
    t('sessionArchive.confirm.listSeparator'),
  );
  /** 该族活动项数。 */
  const count = activity.items?.length ?? 0;
  switch (activity.kind) {
    case 'turn':
      return t('sessionArchive.confirm.turn');
    case 'subagent':
      return t('sessionArchive.confirm.subagents', { count, names });
    case 'job':
      return t('sessionArchive.confirm.jobs', { count, names });
    case 'schedule':
      return t('sessionArchive.confirm.schedules', { count, names });
    default:
      return t('sessionArchive.confirm.other', { count, kind: activity.kind });
  }
}

/**
 * 渲染运行中归档确认框；挂载到当前窗口根容器并复用主题弹窗外壳。
 * @param props 请求、进行中状态、错误与回调
 * @returns 确认框
 */
export function SessionArchiveConfirmModal({
  request,
  busy,
  error,
  onConfirm,
  onCancel,
}: Props) {
  const { t } = useI18n();
  return (
    <EditorThemeModal
      open={request !== null}
      centered
      width={460}
      title={t('sessionArchive.confirm.title')}
      onCancel={onCancel}
      maskClosable={!busy}
      closable={!busy}
      keyboard={!busy}
      footer={(
        <>
          <Button autoInsertSpace={false} disabled={busy} onClick={onCancel}>{t('common.cancel')}</Button>
          <Button
            autoInsertSpace={false}
            danger
            loading={busy}
            disabled={busy}
            aria-label={busy ? t('sessionArchive.confirm.pending') : t('sessionArchive.confirm.action')}
            onClick={() => void onConfirm()}
          >
            {busy ? t('sessionArchive.confirm.pending') : t('sessionArchive.confirm.action')}
          </Button>
        </>
      )}
    >
      {request ? (
        <div className="ref-session-archive-confirm">
          <p className="ref-session-archive-confirm-desc">
            {t('sessionArchive.confirm.desc', { title: request.title })}
          </p>
          <ul
            className="ref-session-archive-confirm-activity"
            aria-label={t('sessionArchive.confirm.activity')}
          >
            {request.activity.map((activity, index) => (
              <li key={`${activity.kind}-${index}`}>{formatArchiveActivityLine(activity, t)}</li>
            ))}
          </ul>
          {busy ? (
            <div className="ref-session-archive-confirm-status" role="status">
              {t('sessionArchive.confirm.pending')}
            </div>
          ) : null}
          {error ? (
            <div className="ref-session-archive-confirm-error" role="alert">{error}</div>
          ) : null}
        </div>
      ) : null}
    </EditorThemeModal>
  );
}
