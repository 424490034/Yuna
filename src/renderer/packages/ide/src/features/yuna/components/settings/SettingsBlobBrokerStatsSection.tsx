/** SettingsBlobBrokerStatsSection — 图像外链托管的节省统计展示与刷新。 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { useBlobBrokerRpc, type BlobBrokerStatsPayload } from '../../apis/blobBroker';

/** 字节数格式化（支持负值：引用可能比原 base64 更长） */
function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes)) {
		return '0 B';
	}
	const sign = bytes < 0 ? '-' : '';
	const value = Math.abs(bytes);
	if (value >= 1024 * 1024) {
		return `${sign}${(value / (1024 * 1024)).toFixed(1)} MB`;
	}
	if (value >= 1024) {
		return `${sign}${(value / 1024).toFixed(1)} KB`;
	}
	return `${sign}${value} B`;
}

/** 节省统计区 */
export function SettingsBlobBrokerStatsSection() {
	const { t } = useI18n();
	const [, fetchRpc] = useBlobBrokerRpc();
	const [stats, setStats] = useState<BlobBrokerStatsPayload | null>(null);
	const [loading, setLoading] = useState(false);
	const [loadError, setLoadError] = useState<string | null>(null);
	const fetchRef = useRef(fetchRpc);
	fetchRef.current = fetchRpc;

	/** 加载统计 */
	const loadStats = useCallback(async () => {
		setLoading(true);
		setLoadError(null);
		try {
			const response = await fetchRef.current({ data: { action: 'stats' } });
			const payload = response?.data;
			if (payload?.ok && payload.stats) {
				setStats(payload.stats);
			} else {
				setLoadError(payload?.error ?? t('agentSettings.blobBrokerStatsError'));
			}
		} catch {
			setLoadError(t('agentSettings.blobBrokerStatsError'));
		} finally {
			setLoading(false);
		}
	}, [t]);

	const loadStatsRef = useRef(loadStats);
	loadStatsRef.current = loadStats;

	// 打开页面即加载一次统计（空依赖 + ref 调用，避免 effect 依赖函数导致重复请求）
	useEffect(() => {
		void loadStatsRef.current();
	}, []);

	return (
		<div className="ref-settings-field">
			<span>{t('agentSettings.blobBrokerStatsLabel')}</span>
			{stats ? (
				<p className="ref-settings-field-hint" data-testid="blob-broker-stats">
					{t('agentSettings.blobBrokerStatsSummary', {
						entries: stats.entries,
						uploads: stats.uploads,
						hits: stats.hits,
						saved: formatBytes(stats.savedBytes),
						failures: stats.failures,
					})}
				</p>
			) : null}
			{loadError ? <p className="ref-settings-field-hint">{loadError}</p> : null}
			<button
				type="button"
				className="ref-settings-agent-new-btn"
				disabled={loading}
				onClick={() => void loadStats()}
			>
				{loading ? t('agentSettings.blobBrokerStatsLoading') : t('agentSettings.blobBrokerStatsRefresh')}
			</button>
		</div>
	);
}
