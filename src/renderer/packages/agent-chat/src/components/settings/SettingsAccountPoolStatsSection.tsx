/** SettingsAccountPoolStatsSection — 账户池运行时统计展示与刷新。 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { useAgentAccountPoolStatsRpc, type AgentRuntimePoolStats } from '../../apis/agentRuntime';
import {
	Hint,
	SaveButton,
	SectionTitle,
	StatsCell,
	StatsGrid,
	StatsLabel,
	StatsValue,
} from './SettingsAgentRuntimeCards.styles';

type Props = {
	/** 当前配置池 id（用于展示未产生用量的池） */
	poolIds: readonly string[];
};

/** 账户池统计快照 */
interface Snapshot {
	/** 各池统计 */
	pools: AgentRuntimePoolStats[];
	/** 在途租约数 */
	leases: number;
}

/** 账户池运行时统计区 */
export function SettingsAccountPoolStatsSection({ poolIds }: Props) {
	const { t } = useI18n();
	const [, fetchRpc] = useAgentAccountPoolStatsRpc();
	const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
	const [loading, setLoading] = useState(false);
	const [loadError, setLoadError] = useState<string | null>(null);
	const fetchRef = useRef(fetchRpc);
	fetchRef.current = fetchRpc;

	/** 加载账户池统计 */
	const loadStats = useCallback(async () => {
		setLoading(true);
		setLoadError(null);
		try {
			const response = await fetchRef.current({ data: { action: 'accountPools' } });
			const payload = response?.data;
			if (payload?.ok && payload.accountPools) {
				setSnapshot(payload.accountPools);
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

	/** 按当前配置池顺序展示（运行时缺失的池填零） */
	const rows = poolIds.map((poolId) => {
		const stats = snapshot?.pools.find((item) => item.poolId === poolId);
		return {
			poolId,
			active: stats?.active ?? 0,
			usedThisMinute: stats?.usedThisMinute ?? 0,
			sessions: stats?.sessions ?? 0,
		};
	});

	return (
		<div className="ref-settings-field" data-testid="account-pool-stats">
			<SectionTitle>{t('agentSettings.accountPoolStatsTitle')}</SectionTitle>
			<StatsGrid>
				{rows.map((row) => (
					<StatsCell key={row.poolId} data-testid={`account-pool-stats-${row.poolId}`}>
						<StatsLabel>{row.poolId}</StatsLabel>
						<StatsValue>
							{t('agentSettings.accountPoolStatsSummary', {
								active: row.active,
								minute: row.usedThisMinute,
								sessions: row.sessions,
							})}
						</StatsValue>
					</StatsCell>
				))}
				<StatsCell>
					<StatsLabel>{t('agentSettings.accountPoolStatsLeases')}</StatsLabel>
					<StatsValue>{snapshot?.leases ?? 0}</StatsValue>
				</StatsCell>
			</StatsGrid>
			{loadError ? <Hint>{loadError}</Hint> : null}
			<div>
				<SaveButton type="button" disabled={loading} onClick={() => void loadStats()}>
					{loading ? t('agentSettings.runtimeStatsLoading') : t('agentSettings.runtimeStatsRefresh')}
				</SaveButton>
			</div>
		</div>
	);
}
