/** 消耗统计按模型 / 按提供商汇总表 */
import { useMemo } from 'react';
import { useI18n } from '../../../i18n';
import type { CostDashboardData } from '../../../types/costDashboard';
import { formatCostMoney, formatCostTokens } from './costDashboardFormat';

type Props = {
	/** 消耗统计数据 */
	data: CostDashboardData;
	/** 模型展示名映射 */
	modelLabel: (modelId: string, providerId: string) => string;
	/** 提供商展示名映射 */
	providerLabel: (providerId: string) => string;
};

/** 汇总表（模型 / 提供商两个区块） */
export function CostBreakdownTables({ data, modelLabel, providerLabel }: Props) {
	const { t } = useI18n();
	/** 模型行（已按金额降序） */
	const modelRows = useMemo(() => data.byModel, [data.byModel]);
	/** 提供商行（已按金额降序） */
	const providerRows = useMemo(() => data.byProvider, [data.byProvider]);

	if (modelRows.length === 0 && providerRows.length === 0) {
		return null;
	}

	return (
		<div className="ref-cost-tables">
			<section className="ref-cost-table-section">
				<h3 className="ref-cost-table-title">{t('settings.costStats.byModel')}</h3>
				<div className="ref-cost-table-wrap">
					<table className="ref-cost-table">
						<thead>
							<tr>
								<th>{t('settings.costStats.model')}</th>
								<th>{t('settings.costStats.provider')}</th>
								<th>{t('settings.costStats.tokens')}</th>
								<th>{t('settings.costStats.turns')}</th>
								<th>{t('settings.costStats.cost')}</th>
							</tr>
						</thead>
						<tbody>
							{modelRows.map((row) => (
								<tr key={`${row.providerId}:${row.modelId}`}>
									<td title={row.modelId}>{modelLabel(row.modelId, row.providerId)}</td>
									<td title={row.providerId}>{providerLabel(row.providerId)}</td>
									<td title={row.tokens.total.toLocaleString()}>{formatCostTokens(row.tokens.total)}</td>
									<td>{row.turnCount}</td>
									<td className="ref-cost-table-money">{formatCostMoney(row.total, data.currency)}</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</section>
			<section className="ref-cost-table-section">
				<h3 className="ref-cost-table-title">{t('settings.costStats.byProvider')}</h3>
				<div className="ref-cost-table-wrap">
					<table className="ref-cost-table">
						<thead>
							<tr>
								<th>{t('settings.costStats.provider')}</th>
								<th>{t('settings.costStats.tokens')}</th>
								<th>{t('settings.costStats.turns')}</th>
								<th>{t('settings.costStats.cost')}</th>
							</tr>
						</thead>
						<tbody>
							{providerRows.map((row) => (
								<tr key={row.providerId}>
									<td title={row.providerId}>{providerLabel(row.providerId)}</td>
									<td title={row.tokens.total.toLocaleString()}>{formatCostTokens(row.tokens.total)}</td>
									<td>{row.turnCount}</td>
									<td className="ref-cost-table-money">{formatCostMoney(row.total, data.currency)}</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</section>
		</div>
	);
}
