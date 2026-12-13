/** SettingsUsageModelShares — 用量页按模型汇总的份额只读视图。 */

import { useMemo } from 'react';
import type { UsageStatsTokenEvent } from '../../types/ipcTypes';
import type { TFunction } from '../../i18n';
import { uncachedInputTokens } from '../../../../../../../../shared/ide/tokenUsage';

/** 单个模型份额行 */
export interface ModelShareRow {
	/** 原始模型 id。 */
	modelId: string;
	/** 该模型累计 token 总数。 */
	tokens: number;
	/** 占总量的百分比（0-100）。 */
	percent: number;
}

/** 单条用量事件的 token 总数（未缓存输入 + 输出 + 缓存读写）。 */
function eventTokens(event: UsageStatsTokenEvent): number {
	return (
		uncachedInputTokens(event.input, event.cacheRead, event.cacheWrite) +
		(event.output ?? 0) +
		(event.cacheRead ?? 0) +
		(event.cacheWrite ?? 0)
	);
}

/** 按模型聚合 token 并计算份额，按总量降序返回。 */
export function computeModelShares(events: readonly UsageStatsTokenEvent[]): ModelShareRow[] {
	const totals = new Map<string, number>();
	let grandTotal = 0;
	for (const event of events) {
		const tokens = eventTokens(event);
		if (tokens <= 0) {
			continue;
		}
		const key = event.modelId || 'unknown';
		totals.set(key, (totals.get(key) ?? 0) + tokens);
		grandTotal += tokens;
	}
	if (grandTotal <= 0) {
		return [];
	}
	return [...totals.entries()]
		.sort((a, b) => b[1] - a[1])
		.map(([modelId, tokens]) => ({
			modelId,
			tokens,
			percent: (tokens / grandTotal) * 100,
		}));
}

/** 组件参数 */
interface Props {
	/** 当前周期内过滤后的用量事件。 */
	events: readonly UsageStatsTokenEvent[];
	/** 模型 id 到展示名的映射。 */
	displayModel: (rawId: string) => string;
	/** 翻译函数。 */
	t: TFunction;
	/** 区域设置，用于数字格式化。 */
	locale: string;
}

/** 按模型份额表格（只读展示，无编辑入口）。 */
export function SettingsUsageModelShares({ events, displayModel, t, locale }: Props) {
	const rows = useMemo(() => computeModelShares(events), [events]);
	const localeTag = locale === 'zh-CN' ? 'zh-CN' : 'en-US';
	const formatNumber = useMemo(
		() => new Intl.NumberFormat(localeTag, { maximumFractionDigits: 0 }),
		[localeTag]
	);

	return (
		<section className="ref-settings-usage-section" aria-label={t('settings.usage.modelSharesTitle')}>
			<h2 className="ref-settings-usage-h2">{t('settings.usage.modelSharesTitle')}</h2>
			<p className="ref-settings-usage-muted">{t('settings.usage.modelSharesSubtitle')}</p>
			{rows.length === 0 ? (
				<div className="ref-settings-usage-empty-chart">{t('settings.usage.none')}</div>
			) : (
				<table className="ref-settings-usage-table">
					<thead>
						<tr>
							<th>{t('settings.usage.modelSharesModel')}</th>
							<th>{t('settings.usage.modelSharesTokens')}</th>
							<th>{t('settings.usage.modelSharesShare')}</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<tr key={row.modelId}>
								<td className="ref-settings-usage-mono" title={row.modelId}>
									{displayModel(row.modelId)}
								</td>
								<td title={row.tokens.toLocaleString()}>{formatNumber.format(row.tokens)}</td>
								<td>
									<span className="ref-settings-usage-share">
										<progress
											className="ref-settings-usage-share-bar"
											value={Math.round(row.percent)}
											max={100}
											aria-hidden
										/>
										<span className="ref-settings-usage-share-text">{row.percent.toFixed(1)}%</span>
									</span>
								</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
		</section>
	);
}
