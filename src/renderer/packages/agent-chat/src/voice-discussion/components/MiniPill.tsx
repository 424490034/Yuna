/**
 * 最小化胶囊：底部渐变固定条 [波形] 语音讨论中 mm:ss [↗]，pending 时左侧呼吸徽标。
 * 点击还原窗口（存在 pending 时由父级触发字幕流滚动定位）。
 */

import { useI18n } from '../../i18n';
import { formatDuration } from '../utils/formatDuration';

/** 胶囊入参 */
interface MiniPillProps {
  /** 已过秒数 */
  elapsedSec: number;
  /** 是否存在待确认变更（呼吸徽标） */
  hasPending: boolean;
  /** 点击还原 */
  onClick: () => void;
}

/** 胶囊组件 */
export function MiniPill({ elapsedSec, hasPending, onClick }: MiniPillProps) {
  const { t } = useI18n();
  /** 波形条序号（固定 5 根，几何由 CSS nth-child 驱动） */
  const bars = [0, 1, 2, 3, 4];
  return (
    <button type="button" className="ref-vc-pill" onClick={onClick}>
      {hasPending && <span className="ref-vc-pill-badge">1</span>}
      <span className="ref-vc-pill-wave" aria-hidden="true">
        {bars.map((i) => (
          <span key={i} className="ref-vc-pill-bar" />
        ))}
      </span>
      <span className="ref-vc-pill-text">{t('vc.discussing')}</span>
      <span className="ref-vc-pill-time">{formatDuration(elapsedSec)}</span>
      <span className="ref-vc-pill-restore" aria-hidden="true">↗</span>
    </button>
  );
}
