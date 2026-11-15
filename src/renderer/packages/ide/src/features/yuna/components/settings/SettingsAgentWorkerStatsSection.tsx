/** SettingsAgentWorkerStatsSection — worker 池运行时统计展示与刷新。 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { useAgentWorkerStatsRpc, type AgentRuntimeWorkerStats } from '../../apis/agentRuntime';
import {
	Hint,
	SaveButton,
	SectionTitle,
	StatsCell,
	StatsGrid,
	StatsLabel,
	StatsValue,
} from './SettingsAgentRuntimeCards.styles';

/** worker 池统计区 */
export function SettingsAgentWorkerStatsSection() {
	const { t } = useI18n();
	const [, fetchRpc] = useAgentWorkerStatsRpc();
	const [stats, setStats] = useState<AgentRuntimeWorkerStats | null>(null);
	const [loading, setLoading] = useState(false);
	const [loadError, setLoadError] = useState<string | null>(null);
	const fetchRef = useRef(fetchRpc);
	fetchRef.current = fetchRpc;

	/** 加载 worker 统计 */
	const loadStats = useCallback(async () => {
		setLoading(true);
		setLoadError(null);
		try {
			const response = await fetchRef.current({ data: { action: 'worker' } });
			const payload = response?.data;
			if (payload?.ok && payload.worker) {
				setStats(payload.worker);
			} else {
				setLoadError(payload?.error ?? t('agentSettings.runtimeStatsError'));
			}
		} catch {
			setLoadError(t('agentSettings.runtimeStatsError'));
		} finally {
			setLoading(false);
		}
	}, [t]);

	const loadStatsRef = useRef(loadStats);
	loadStatsRef.current = loadStats;

	// 挂载时加载一次（ref 调用避免 effect 依赖函数导致重复请求）
	useEffect(() => {
		void loadStatsRef.current();
	}, []);

	return (
		<div className="ref-settings-field" data-testid="agent-worker-stats">
			<SectionTitle>{t('agentSettings.workerStatsTitle')}</SectionTitle>
			{stats ? (
				<StatsGrid>
					<StatsCell>
						<StatsLabel>{t('agentSettings.workerStatsEnabled')}</StatsLabel>
						<StatsValue>{stats.enabled ? t('settings.enabled') : t('settings.disabled')}</StatsValue>
					</StatsCell>
					<StatsCell>
						<StatsLabel>{t('agentSettings.workerStatsWorkers')}</StatsLabel>
						<StatsValue>{stats.workers}</StatsValue>
					</StatsCell>
					<StatsCell>
						<StatsLabel>{t('agentSettings.workerStatsBusy')}</StatsLabel>
						<StatsValue>{stats.busy}</StatsValue>
					</StatsCell>
					<StatsCell>
						<StatsLabel>{t('agentSettings.workerStatsIdle')}</StatsLabel>
						<StatsValue>{stats.idle}</StatsValue>
					</StatsCell>
					<StatsCell>
						<StatsLabel>{t('agentSettings.workerStatsQueued')}</StatsLabel>
						<StatsValue>{stats.queued}</StatsValue>
					</StatsCell>
					<StatsCell>
						<StatsLabel>{t('agentSettings.workerStatsCreated')}</StatsLabel>
						<StatsValue>{stats.created}</StatsValue>
					</StatsCell>
					<StatsCell>
						<StatsLabel>{t('agentSettings.workerStatsCrashed')}</StatsLabel>
						<StatsValue>{stats.crashed}</StatsValue>
					</StatsCell>
				</StatsGrid>
			) : null}
			{loadError ? <Hint>{loadError}</Hint> : null}
			<div>
				<SaveButton type="button" disabled={loading} onClick={() => void loadStats()}>
					{loading ? t('agentSettings.runtimeStatsLoading') : t('agentSettings.runtimeStatsRefresh')}
				</SaveButton>
			</div>
		</div>
	);
}
