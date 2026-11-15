/** SettingsBlobBrokerStatsSection — 图像外链托管的节省统计展示、缓存清理与刷新。 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from 'antd';
import { useI18n } from '../../i18n';
import {
	useBlobBrokerRpc,
	type BlobBrokerConfigPayload,
	type BlobBrokerStatsPayload,
} from '../../apis/blobBroker';
import { getYunaRootPopupContainer } from '../../utils/yunaPopupContainer';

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
	const [config, setConfig] = useState<BlobBrokerConfigPayload | null>(null);
	const [unsupportedCount, setUnsupportedCount] = useState(0);
	const [loading, setLoading] = useState(false);
	const [clearing, setClearing] = useState(false);
	const [clearingCache, setClearingCache] = useState(false);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [cacheFeedback, setCacheFeedback] = useState<string | null>(null);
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
				setConfig(payload.config ?? null);
				setUnsupportedCount(payload.remoteReferenceUnsupported?.length ?? 0);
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

	/** 清除 provider 不支持远端引用标记（成功后刷新统计） */
	const clearUnsupported = useCallback(async () => {
		setClearing(true);
		try {
			const response = await fetchRef.current({
				data: { action: 'clear-unsupported' },
			});
			const payload = response?.data;
			if (payload?.ok) {
				setUnsupportedCount(payload.remoteReferenceUnsupported?.length ?? 0);
			} else {
				setLoadError(payload?.error ?? t('agentSettings.blobBrokerStatsError'));
			}
		} catch {
			setLoadError(t('agentSettings.blobBrokerStatsError'));
		} finally {
			setClearing(false);
		}
	}, [t]);

	/** 清空内容寻址缓存（累计统计保留；成功后刷新统计快照） */
	const clearCache = useCallback(async () => {
		if (clearingCache) {
			return;
		}
		setClearingCache(true);
		setCacheFeedback(null);
		setLoadError(null);
		try {
			const response = await fetchRef.current({ data: { action: 'clear' } });
			const payload = response?.data;
			if (payload?.ok) {
				if (payload.stats) {
					setStats(payload.stats);
				}
				setConfig(payload.config ?? null);
				setUnsupportedCount(payload.remoteReferenceUnsupported?.length ?? 0);
				setCacheFeedback(
					t('agentSettings.blobBrokerCacheCleared', { count: payload.cleared ?? 0 }),
				);
			} else {
				setLoadError(payload?.error ?? t('agentSettings.blobBrokerCacheClearError'));
			}
		} catch {
			setLoadError(t('agentSettings.blobBrokerCacheClearError'));
		} finally {
			setClearingCache(false);
		}
	}, [clearingCache, t]);

	/** 确认后清理缓存（对话框挂载到当前 yuna 根容器） */
	const confirmClearCache = useCallback(() => {
		Modal.confirm({
			title: t('agentSettings.blobBrokerCacheClearTitle'),
			content: t('agentSettings.blobBrokerCacheClearConfirm'),
			okText: t('common.confirm'),
			cancelText: t('common.cancel'),
			getContainer: getYunaRootPopupContainer,
			onOk: async () => {
				await clearCache();
			},
		});
	}, [clearCache, t]);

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
			{config && !config.tokenEncryptionAvailable ? (
				<p className="ref-settings-field-hint" data-testid="blob-broker-token-encryption-warning">
					{t('agentSettings.blobBrokerTokenEncryptionUnavailable')}
				</p>
			) : null}
			{cacheFeedback ? (
				<p className="ref-settings-field-hint" data-testid="blob-broker-cache-feedback">
					{cacheFeedback}
				</p>
			) : null}
			{unsupportedCount > 0 ? (
				<p className="ref-settings-field-hint" data-testid="blob-broker-unsupported-hint">
					{t('agentSettings.blobBrokerUnsupportedHint', { count: unsupportedCount })}
				</p>
			) : null}
			<div className="ref-settings-agent-card-row">
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={loading}
					onClick={() => void loadStats()}
				>
					{loading
						? t('agentSettings.blobBrokerStatsLoading')
						: t('agentSettings.blobBrokerStatsRefresh')}
				</button>
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={clearing || unsupportedCount === 0}
					onClick={() => void clearUnsupported()}
				>
					{clearing
						? t('agentSettings.blobBrokerClearingUnsupported')
						: t('agentSettings.blobBrokerClearUnsupported')}
				</button>
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={clearingCache || (stats?.entries ?? 0) === 0}
					onClick={confirmClearCache}
				>
					{clearingCache
						? t('agentSettings.blobBrokerCacheClearing')
						: t('agentSettings.blobBrokerCacheClear')}
				</button>
			</div>
		</div>
	);
}
