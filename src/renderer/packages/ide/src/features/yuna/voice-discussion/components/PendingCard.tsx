/**
 * Pending 根问题变更确认卡：⚠ 待确认的根问题变更 / 旧→新对照 / ✓ ✗ 图标按钮（title tooltip）。
 * SubtitleFlow 内嵌完整模式与 RailBar 第五行紧凑模式（compact）复用本组件。
 */

import type { PendingFrameChange } from '../../../../../../../../shared/ide/discussionSettings';
import { useI18n } from '../../i18n';

/** 确认卡入参 */
interface PendingCardProps {
  /** 待确认变更 */
  pending: PendingFrameChange;
  /** 确认回调（accept true=接受 / false=拒绝） */
  onConfirm: (changeId: string, accept: boolean) => void;
  /** 紧凑模式（Rail 内嵌行） */
  compact?: boolean;
}

/** PendingCard 组件 */
export function PendingCard({ pending, onConfirm, compact = false }: PendingCardProps) {
  const { t } = useI18n();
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
          onClick={() => onConfirm(pending.id, true)}
        >
          ✓
        </button>
        <button
          type="button"
          className="ref-vc-pending-btn ref-vc-pending-btn--no"
          title={t('vc.reject')}
          aria-label={t('vc.reject')}
          onClick={() => onConfirm(pending.id, false)}
        >
          ✗
        </button>
      </div>
    </div>
  );
}
