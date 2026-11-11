/** 消耗统计按天趋势图（单一全局币种） */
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
import type { CostDashboardData } from '../../../types/costDashboard';
import { fillCostDays, formatCostMoney, formatCostTokens } from './costDashboardFormat';

type Props = {
	/** 消耗统计数据 */
	data: CostDashboardData;
	/** 区间起点 */
	fromMs: number;
	/** 区间终点 */
	toMs: number;
};

/** 按天趋势图 */
export function CostTrendChart({ data, fromMs, toMs }: Props) {
	const { t, locale } = useI18n();
	/** 补零后的日序列 */
	const rows = useMemo(() => fillCostDays(data, fromMs, toMs), [data, fromMs, toMs]);
	/** 金额轴格式化（本地化） */
	const axisMoney = useMemo(
		() => (value: number) => formatCostMoney(value, data.currency),
		[data.currency]
	);

	if (rows.every((row) => row.total <= 0)) {
		return <div className="ref-cost-empty">{t('settings.costStats.empty')}</div>;
	}

	return (
		<div className="ref-cost-chart">
			<ResponsiveContainer width="100%" height={220}>
				<AreaChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
					<CartesianGrid stroke="var(--void-usage-chart-grid)" strokeDasharray="3 3" />
					<XAxis
						dataKey="dayLabel"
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
							const row = payload[0]?.payload as (typeof rows)[number] | undefined;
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
				<span>{locale === 'zh-CN' ? '按天汇总' : 'Daily total'}</span>
				<span>{t('settings.costStats.currencyNote', { currency: data.currency })}</span>
			</div>
		</div>
	);
}
