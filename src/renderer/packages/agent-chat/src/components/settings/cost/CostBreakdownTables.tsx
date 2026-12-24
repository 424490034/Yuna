/** 消耗统计按模块 / 按提供商 / 按用途汇总表 */
import { useMemo } from 'react';
import { useI18n } from '../../../i18n';
import type { CostDashboardData, CostDashboardPricingRow } from '../../../types/costDashboard';
import { formatCostMoney, formatCostTokens, formatUnitPrice } from './costDashboardFormat';

type Props = {
	/** 消耗统计数据 */
	data: CostDashboardData;
	/** 模型展示名映射 */
	modelLabel: (modelId: string, providerId: string) => string;
	/** 提供商展示名映射 */
	providerLabel: (providerId: string) => string;
};

/** 汇总表（模型 / 提供商 / 用途分组） */
export function CostBreakdownTables({ data, modelLabel, providerLabel }: Props) {
	const { t } = useI18n();
	/** 模型行（已按金额降序） */
	const modelRows = useMemo(() => data.byModel, [data.byModel]);
	/** 提供商行（已按金额降序） */
	const providerRows = useMemo(() => data.byProvider, [data.byProvider]);
	/** 用途行（已按金额降序） */
	const purposeRows = useMemo(() => data.byPurpose, [data.byPurpose]);
	/** 单价查找表（provider + 模型 → 单价行） */
	const priceRows = useMemo(() => {
		const map = new Map<string, CostDashboardPricingRow>();
		for (const row of data.pricing) {
			map.set(`${row.providerId}\u0000${row.modelId}`, row);
		}
		return map;
	}, [data.pricing]);

	if (modelRows.length === 0 && providerRows.length === 0 && purposeRows.length === 0) {
		return null;
	}

	/** 单模型单价展示（输入/输出） */
	const unitPriceLabel = (providerId: string, modelId: string): string => {
		const row = priceRows.get(`${providerId}\u0000${modelId}`);
		if (!row) {
			return '—';
		}
		return `${formatUnitPrice(row.inputPerMillion, data.currency)} / ${formatUnitPrice(
			row.outputPerMillion,
			data.currency
		)}`;
	};

	/** token 分项展示（输入/输出/缓存读/缓存写） */
	const tokenBreakdown = (tokens: {
		input: number;
		output: number;
		cacheRead: number;
		cacheWrite: number;
	}): string =>
		`${t('settings.costStats.tokenInput')} ${formatCostTokens(tokens.input)} · ${t(
			'settings.costStats.tokenOutput'
		)} ${formatCostTokens(tokens.output)} · ${t('settings.costStats.tokenCacheRead')} ${formatCostTokens(
			tokens.cacheRead
		)} · ${t('settings.costStats.tokenCacheWrite')} ${formatCostTokens(tokens.cacheWrite)}`;

	/** 用途展示名（本地网关用友好文案） */
	const purposeLabel = (purpose: string): string =>
		purpose === 'local-gateway'
			? t('settings.costStats.purposeLabel.local-gateway')
			: purpose;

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
								<th>{t('settings.costStats.unitPrice')}</th>
								<th>{t('settings.costStats.turns')}</th>
								<th>{t('settings.costStats.cost')}</th>
							</tr>
						</thead>
						<tbody>
							{modelRows.map((row) => (
								<tr key={`${row.providerId}:${row.modelId}`}>
									<td title={row.modelId}>{modelLabel(row.modelId, row.providerId)}</td>
									<td title={row.providerId}>{providerLabel(row.providerId)}</td>
									<td title={tokenBreakdown(row.tokens)}>
										<div title={row.tokens.total.toLocaleString()}>
											{formatCostTokens(row.tokens.total)}
										</div>
										<div className="ref-cost-token-breakdown">{tokenBreakdown(row.tokens)}</div>
									</td>
									<td title={t('settings.costStats.unitPriceHint')}>
										{unitPriceLabel(row.providerId, row.modelId)}
									</td>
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
									<td title={tokenBreakdown(row.tokens)}>
										<div title={row.tokens.total.toLocaleString()}>
											{formatCostTokens(row.tokens.total)}
										</div>
										<div className="ref-cost-token-breakdown">{tokenBreakdown(row.tokens)}</div>
									</td>
									<td>{row.turnCount}</td>
									<td className="ref-cost-table-money">{formatCostMoney(row.total, data.currency)}</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</section>
			<section className="ref-cost-table-section ref-cost-table-section--wide">
				<h3 className="ref-cost-table-title">{t('settings.costStats.byPurpose')}</h3>
				<div className="ref-cost-table-wrap">
					<table className="ref-cost-table">
						<thead>
							<tr>
								<th>{t('settings.costStats.kind')}</th>
								<th>{t('settings.costStats.purpose')}</th>
								<th>{t('settings.costStats.tokens')}</th>
								<th>{t('settings.costStats.turns')}</th>
								<th>{t('settings.costStats.cost')}</th>
							</tr>
						</thead>
						<tbody>
							{purposeRows.map((row) => (
								<tr key={`${row.kind}:${row.purpose}`}>
									<td>{t(`settings.costStats.kindLabel.${row.kind}`)}</td>
									<td title={row.purpose}>{purposeLabel(row.purpose)}</td>
									<td title={tokenBreakdown(row.tokens)}>
										<div title={row.tokens.total.toLocaleString()}>
											{formatCostTokens(row.tokens.total)}
										</div>
										<div className="ref-cost-token-breakdown">{tokenBreakdown(row.tokens)}</div>
									</td>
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
