/** 消耗统计共享面板：总花费 / 趋势 / 按模型 / 按提供商 / CSV */
import { useCallback, useState } from 'react';
import { useI18n } from '../../../i18n';
import { useCostDashboard } from '../../../hooks/useCostDashboard';
import type {
	CostChartGranularity,
	CostDashboardData,
	CostDashboardDetailRow,
} from '../../../types/costDashboard';
import type { UserLlmProvider, UserModelEntry } from '../../../utils/modelCatalog';
import { providerDisplayLabel } from '../../../utils/modelCatalog';
import {
	normalizeModelKey,
	normalizeProviderKey,
} from '../../../../../../../../../shared/ide/petPricing';
import type { UsagePeriod } from '../../../../../../../../../shared/ide/usagePeriod';
import { CostTrendChart } from './CostTrendChart';
import { CostBreakdownTables } from './CostBreakdownTables';
import { LocalGatewayUsageSection } from './LocalGatewayUsageSection';
import {
	buildCostCsv,
	formatCostMoney,
	formatCostTokens,
	todayKey,
} from './costDashboardFormat';

type Props = {
	/** 当前区间 */
	period: UsagePeriod;
	/** 区间变更 */
	onPeriodChange: (period: UsagePeriod) => void;
	/** 可选区间（默认本月/7天/14天） */
	periods?: UsagePeriod[];
	/** 是否展示自带区间控件（复用页面统一控件时置 false） */
	showPeriodControl?: boolean;
	/** 是否可折叠 */
	collapsible?: boolean;
	/** 外部刷新信号（用量版本变化时递增） */
	refreshToken?: number;
	/** 模型条目（展示名映射） */
	modelEntries?: UserModelEntry[];
	/** 提供商目录（展示名映射） */
	modelProviders?: UserLlmProvider[];
};

/** 区间文案 */
function periodLabel(t: (key: string) => string, period: UsagePeriod): string {
	return t(`settings.costStats.period.${period}`);
}

/** 消耗统计面板 */
export function CostDashboardPanel({
	period,
	onPeriodChange,
	periods = ['month', '7d', '14d'],
	showPeriodControl = true,
	collapsible = false,
	refreshToken = 0,
	modelEntries = [],
	modelProviders = [],
}: Props) {
	const { t } = useI18n();
	const { data, loading, refresh } = useCostDashboard(period, refreshToken);
	const [collapsed, setCollapsed] = useState(false);
	/** 趋势曲线粒度（日/周/月） */
	const [granularity, setGranularity] = useState<CostChartGranularity>('day');

	/** 模型展示名 */
	const modelLabel = useCallback(
		(modelId: string, providerId: string): string => {
			const target = normalizeModelKey(modelId);
			const entry = modelEntries.find(
				(item) =>
					normalizeProviderKey(item.providerId) === normalizeProviderKey(providerId) &&
					normalizeModelKey(item.requestName) === target
			);
			return entry?.displayName?.trim() || entry?.requestName?.trim() || modelId;
		},
		[modelEntries]
	);

	/** 提供商展示名 */
	const providerLabel = useCallback(
		(providerId: string): string => {
			if (!providerId || providerId === '(unknown)') {
				return providerId || '—';
			}
			return providerDisplayLabel(providerId, modelProviders).trim() || providerId;
		},
		[modelProviders]
	);

	/** 导出 CSV（逐事件明细） */
	const exportCsv = useCallback((dashboard: CostDashboardData) => {
		const csv = buildCostCsv(
			dashboard,
			(row: CostDashboardDetailRow) => modelLabel(row.modelId, row.providerId),
			(row: CostDashboardDetailRow) => providerLabel(row.providerId)
		);
		const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = `usage-cost-${todayKey()}.csv`;
		anchor.click();
		URL.revokeObjectURL(url);
	}, [modelLabel, providerLabel]);

	// info 统计关闭/无目录/加载失败：整块隐藏（计划与用量页由自身启用区提示）
	if (!data || !data.ok) {
		return null;
	}

	return (
		<section className="ref-cost-panel" aria-label={t('settings.costStats.title')}>
			<header className="ref-cost-head">
				<div className="ref-cost-head-title-row">
					<h2 className="ref-cost-title">{t('settings.costStats.title')}</h2>
					{collapsible ? (
						<button
							type="button"
							className="ref-cost-collapse"
							onClick={() => setCollapsed((prev) => !prev)}
						>
							{collapsed ? '▸' : '▾'}
						</button>
					) : null}
				</div>
				<div className="ref-cost-head-actions">
					{showPeriodControl ? (
						<div className="ref-cost-periods">
							{periods.map((item) => (
								<button
									key={item}
									type="button"
									className={item === period ? 'is-active' : ''}
									onClick={() => onPeriodChange(item)}
								>
									{periodLabel(t, item)}
								</button>
							))}
						</div>
					) : null}
					<div className="ref-cost-periods" role="group" aria-label={t('settings.costStats.trend')}>
						{(['day', 'week', 'month'] as const).map((item) => (
							<button
								key={item}
								type="button"
								className={item === granularity ? 'is-active' : ''}
								onClick={() => setGranularity(item)}
							>
								{t(`settings.costStats.granularity.${item}`)}
							</button>
						))}
					</div>
					<button type="button" className="ref-cost-refresh" onClick={refresh} disabled={loading}>
						{t('settings.costStats.refresh')}
					</button>
					<button type="button" className="ref-cost-csv" onClick={() => exportCsv(data)}>
						{t('settings.costStats.exportCsv')}
					</button>
				</div>
			</header>
			{collapsed ? null : (
				<>
					<div className="ref-cost-summary">
						<div className="ref-cost-summary-item">
							<div className="ref-cost-summary-label">{t('settings.costStats.totalCost')}</div>
							<div className="ref-cost-summary-value">
								{formatCostMoney(data.totals.total, data.currency)}
							</div>
						</div>
						<div className="ref-cost-summary-item">
							<div className="ref-cost-summary-label">{t('settings.costStats.tokens')}</div>
							<div className="ref-cost-summary-value">
								{formatCostTokens(data.totals.tokens.total)}
							</div>
						</div>
						<div className="ref-cost-summary-item">
							<div className="ref-cost-summary-label">{t('settings.costStats.turns')}</div>
							<div className="ref-cost-summary-value">{data.totals.turnCount}</div>
						</div>
						<div className="ref-cost-summary-note">
							{t('settings.costStats.currencyNote', { currency: data.currency })}
						</div>
					</div>
					<section className="ref-cost-section" aria-label={t('settings.costStats.trend')}>
						<h3 className="ref-cost-section-title">{t('settings.costStats.trend')}</h3>
						<CostTrendChart
							data={data}
							fromMs={data.fromMs}
							toMs={data.toMs}
							granularity={granularity}
						/>
					</section>
					<CostBreakdownTables
						data={data}
						modelLabel={modelLabel}
						providerLabel={providerLabel}
					/>
					<LocalGatewayUsageSection
						data={data}
						modelLabel={modelLabel}
						providerLabel={providerLabel}
					/>
				</>
			)}
		</section>
	);
}
