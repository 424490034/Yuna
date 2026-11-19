/** 消耗统计趋势图（日/周/月，单一全局币种） */
import { useMemo } from 'react';
import {
	Area,
	AreaChart,
	CartesianGrid,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from 'recharts';
import { useI18n } from '../../../i18n';
import type { CostChartGranularity, CostDashboardData } from '../../../types/costDashboard';
import {
	fillCostBuckets,
	fillCostDays,
	formatCostMoney,
	formatCostTokens,
} from './costDashboardFormat';

type Props = {
	/** 消耗统计数据 */
	data: CostDashboardData;
	/** 区间起点 */
	fromMs: number;
	/** 区间终点 */
	toMs: number;
	/** 曲线粒度（日/周/月） */
	granularity: CostChartGranularity;
};

/** 趋势图行（日/周/月统一 label 键） */
type TrendRow = {
	label: string;
	total: number;
	tokens: { total: number };
};

/** 按粒度取补零后的趋势行 */
function buildTrendRows(
	data: CostDashboardData,
	fromMs: number,
	toMs: number,
	granularity: CostChartGranularity
): TrendRow[] {
	if (granularity === 'day') {
		return fillCostDays(data, fromMs, toMs).map((row) => ({
			label: row.dayLabel,
			total: row.total,
			tokens: row.tokens,
		}));
	}
	return fillCostBuckets(data, fromMs, toMs, granularity).map((row) => ({
		label: row.bucketLabel,
		total: row.total,
		tokens: row.tokens,
	}));
}

/** 趋势图 */
export function CostTrendChart({ data, fromMs, toMs, granularity }: Props) {
	const { t } = useI18n();
	/** 补零后的趋势序列 */
	const rows = useMemo(
		() => buildTrendRows(data, fromMs, toMs, granularity),
		[data, fromMs, toMs, granularity]
	);
	/** 金额轴格式化 */
	const axisMoney = useMemo(
		() => (value: number) => formatCostMoney(value, data.currency),
		[data.currency]
	);
	/** 当前粒度标签 */
	const granularityLabel = t(`settings.costStats.granularity.${granularity}`);

	if (rows.every((row) => row.total <= 0)) {
		return <div className="ref-cost-empty">{t('settings.costStats.empty')}</div>;
	}

	return (
		<div className="ref-cost-chart">
			<ResponsiveContainer width="100%" height={220}>
				<AreaChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
					<CartesianGrid stroke="var(--void-usage-chart-grid)" strokeDasharray="3 3" />
					<XAxis
						dataKey="label"
						tick={{ fill: 'var(--void-usage-chart-axis)', fontSize: 11 }}
						tickLine={false}
					/>
					<YAxis
						tick={{ fill: 'var(--void-usage-chart-axis)', fontSize: 11 }}
						tickLine={false}
						width={72}
						tickFormatter={axisMoney}
					/>
					<Tooltip
						content={({ active, payload, label }) => {
							if (!active || !payload?.length) {
								return null;
							}
							const row = payload[0]?.payload as TrendRow | undefined;
							if (!row) {
								return null;
							}
							return (
								<div className="ref-cost-chart-tooltip">
									<div className="ref-cost-chart-tooltip-title">{String(label)}</div>
									<div className="ref-cost-chart-tooltip-row">
										<span>{t('settings.costStats.cost')}</span>
										<span>{formatCostMoney(row.total, data.currency)}</span>
									</div>
									<div className="ref-cost-chart-tooltip-row">
										<span>{t('settings.costStats.tokens')}</span>
										<span>{formatCostTokens(row.tokens.total)}</span>
									</div>
								</div>
							);
						}}
					/>
					<Area
						type="monotone"
						dataKey="total"
						name={t('settings.costStats.cost')}
						stroke="var(--void-usage-chart-0)"
						fill="var(--void-usage-chart-0)"
						fillOpacity={0.3}
					/>
				</AreaChart>
			</ResponsiveContainer>
			<div className="ref-cost-chart-meta">
				<span>{granularityLabel}</span>
				<span>{t('settings.costStats.currencyNote', { currency: data.currency })}</span>
			</div>
		</div>
	);
}
