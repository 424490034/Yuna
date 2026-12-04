// info 设置来源卡片：展示指定分组的来源徽标与已改计数
import { useMemo } from 'react';
import { useI18n } from '../../i18n';
import { useSettingsProvenance } from '../../hooks/useSettingsProvenance';
import { formatSettingsProvenanceLabel } from '../../utils/settingsProvenance';
import type { AgentBehaviorProvenanceKey } from './agentBehaviorProvenanceKeys';

// info 卡片入参
interface Props {
  // info 待展示的设置键清单
  readonly keys: readonly AgentBehaviorProvenanceKey[];
  // info 设置值变更信号（变化后防抖刷新来源）
  readonly revision?: unknown;
}

// info 刷新图标
function IconRefresh({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path d="M20 11a8 8 0 1 0-2.3 5.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20 4v7h-7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 设置来源卡片 */
export function SettingsProvenanceCard({ keys, revision }: Props) {
  const { t } = useI18n();
  // info 只传点分键给 Hook，避免其依赖展示文案
  const keyIds = useMemo(() => keys.map((item) => item.id), [keys]);
  const { entries, modifiedCount, loading, error, reload } = useSettingsProvenance({
    keys: keyIds,
    revision,
  });
  // info 首次加载且无缓存时展示加载态
  const showLoading = loading && Object.keys(entries).length === 0;

  return (
    <div className="ref-settings-agent-card ref-settings-provenance-card">
      <div className="ref-settings-provenance-head">
        <div>
          <div className="ref-settings-agent-card-title">{t('settingsProvenance.title')}</div>
          <p className="ref-settings-agent-card-desc">{t('settingsProvenance.desc')}</p>
        </div>
        <div className="ref-settings-provenance-head-actions">
          <span className="ref-settings-provenance-count">
            {t('settingsProvenance.modifiedCount', { count: String(modifiedCount) })}
          </span>
          <button
            type="button"
            className="ref-settings-icon-btn ref-settings-provenance-refresh"
            title={t('settingsProvenance.refresh')}
            aria-label={t('settingsProvenance.refresh')}
            onClick={reload}
            disabled={loading}
          >
            <IconRefresh className={loading ? 'is-spinning' : undefined} />
          </button>
        </div>
      </div>
      {error ? (
        <p className="ref-settings-provenance-error" role="alert">
          {t('settingsProvenance.loadFailed')}
        </p>
      ) : null}
      {showLoading ? (
        <p className="ref-settings-agent-empty">{t('settingsProvenance.loading')}</p>
      ) : (
        <ul className="ref-settings-provenance-list">
          {keys.map((item) => {
            const source = entries[item.id]?.provenance ?? 'default';
            return (
              <li key={item.id} className="ref-settings-provenance-row">
                <span className="ref-settings-provenance-label" title={t(item.labelKey)}>
                  {t(item.labelKey)}
                </span>
                <span
                  className={`ref-settings-provenance-badge ref-settings-provenance-badge--${source}`}
                >
                  {formatSettingsProvenanceLabel(source, t)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
