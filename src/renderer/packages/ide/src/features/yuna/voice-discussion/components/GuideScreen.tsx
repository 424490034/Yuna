/**
 * 语音讨论引导页（首启）：按引导图还原——标题 / 粒子球 + 波形麦装饰 / 讨论总结示意卡 /
 * 两行说明文案 / 黑色「开始讨论」按钮 / 右上 × 关闭。
 */

import type { ReactElement } from 'react';
import { useI18n } from '../../i18n';
import { ParticleSphere } from './ParticleSphere';

/** 引导页入参 */
interface GuideScreenProps {
  /** 关闭（未开始会话，直接通知父级关窗） */
  onClose: () => void;
  /** 开始讨论（写引导标记 + 启动会话） */
  onStart: () => void;
  /** 开始进行中（按钮 loading + 防重复点击） */
  starting: boolean;
}

/** 关闭图标 */
function CloseIcon(): ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
    </svg>
  );
}

/** 麦克风图标（引导装饰） */
function MicIcon(): ReactElement {
  return (
    <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <rect x="7.5" y="2.5" width="5" height="9" rx="2.5" />
      <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" />
    </svg>
  );
}

/** 引导页组件 */
export function GuideScreen({ onClose, onStart, starting }: GuideScreenProps) {
  const { t } = useI18n();
  /** 波形条序号（固定 12 根，几何由 CSS nth-child 驱动） */
  const bars = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  return (
    <div className="ref-vc-guide">
      <button type="button" className="ref-vc-guide-close" title={t('vc.close')} aria-label={t('vc.close')} onClick={onClose}>
        <CloseIcon />
      </button>
      <div className="ref-vc-guide-title">{t('vc.guideTitle')}</div>
      <div className="ref-vc-guide-deco">
        <ParticleSphere variantClass="ref-vc-sphere--guide" />
        <div className="ref-vc-guide-pill" aria-hidden="true">
          {bars.map((i) => (
            <span key={i} className="ref-vc-guide-bar" />
          ))}
          <span className="ref-vc-guide-mic">
            <MicIcon />
          </span>
        </div>
      </div>
      <div className="ref-vc-guide-card" aria-hidden="true">
        <div className="ref-vc-guide-card-title">{t('vc.guideSummaryTitle')}</div>
        <div className="ref-vc-guide-card-line" />
        <div className="ref-vc-guide-card-line" />
        <div className="ref-vc-guide-card-line" />
      </div>
      <div className="ref-vc-guide-desc">{t('vc.guideDesc1')}</div>
      <div className="ref-vc-guide-desc">{t('vc.guideDesc2')}</div>
      <button
        type="button"
        className={`ref-vc-guide-start${starting ? ' is-loading' : ''}`}
        onClick={onStart}
        disabled={starting}
        aria-busy={starting}
      >
        {starting && <span className="ref-vc-end-spinner" aria-hidden="true" />}
        <span>{t('vc.guideStart')}</span>
      </button>
    </div>
  );
}
