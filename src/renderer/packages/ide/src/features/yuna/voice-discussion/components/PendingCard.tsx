/**
 * Pending 根问题变更确认卡：⚠ 待确认的根问题变更 / 旧→新对照 / ✓ ✗ 图标按钮（title tooltip）。
 * SubtitleFlow 内嵌完整模式与 RailBar 第五行紧凑模式（compact）复用本组件；确认请求期间双按钮禁用并显示 loading。
 */

import { useCallback, useState } from 'react';
import type { PendingFrameChange } from '../../../../../../../../shared/ide/discussionSettings';
import { useI18n } from '../../i18n';

/** 确认卡入参 */
interface PendingCardProps {
  /** 待确认变更 */
  pending: PendingFrameChange;
  /** 确认回调（accept true=接受 / false=拒绝；可返回请求 Promise 供 loading 收尾） */
  onConfirm: (changeId: string, accept: boolean) => void | Promise<void>;
  /** 紧凑模式（Rail 内嵌行） */
  compact?: boolean;
}

/** 确认卡组件 */
export function PendingCard({ pending, onConfirm, compact = false }: PendingCardProps) {
  const { t } = useI18n();
  /** 正在提交的确认方向（null 表示空闲） */
  const [confirming, setConfirming] = useState<'accept' | 'reject' | null>(null);

  /** 提交确认（请求期间禁用双按钮，防重复提交） */
  const handleConfirm = useCallback(
    (accept: boolean): void => {
      if (confirming) {
        return;
      }
      setConfirming(accept ? 'accept' : 'reject');
      void Promise.resolve(onConfirm(pending.id, accept))
        .catch(() => undefined)
        .finally(() => setConfirming(null));
    },
    [confirming, onConfirm, pending.id],
  );

  /** 当前是否请求中 */
  const busy = confirming !== null;

  return (
    <div className={`ref-vc-pending${compact ? ' ref-vc-pending--compact' : ''}`}>
      <div className="ref-vc-pending-head">
        <span className="ref-vc-pending-warn" aria-hidden="true">⚠</span>
        <span>{t('vc.pendingTitle')}</span>
      </div>
      <div className="ref-vc-pending-old">{t('vc.pendingOld', { question: pending.oldQuestion })}</div>
      <div className="ref-vc-pending-new">{t('vc.pendingNew', { question: pending.newQuestion })}</div>
      <div className="ref-vc-pending-actions">
        <button
          type="button"
          className="ref-vc-pending-btn ref-vc-pending-btn--ok"
          title={t('vc.accept')}
          aria-label={t('vc.accept')}
          aria-busy={confirming === 'accept'}
          disabled={busy}
          onClick={() => handleConfirm(true)}
        >
          {confirming === 'accept' ? <span className="ref-inline-spinner" aria-hidden="true" /> : '✓'}
        </button>
        <button
          type="button"
          className="ref-vc-pending-btn ref-vc-pending-btn--no"
          title={t('vc.reject')}
          aria-label={t('vc.reject')}
          aria-busy={confirming === 'reject'}
          disabled={busy}
          onClick={() => handleConfirm(false)}
        >
          {confirming === 'reject' ? <span className="ref-inline-spinner" aria-hidden="true" /> : '✗'}
        </button>
      </div>
    </div>
  );
}
