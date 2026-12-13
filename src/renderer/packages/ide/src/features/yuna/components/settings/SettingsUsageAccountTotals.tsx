/**
 * SettingsUsageAccountTotals — 用量页账户总量只读汇总。
 *
 * 聚合当前周期内过滤后的用量事件，展示 token 总量、请求数、模型数与活跃天数；
 * 无数据时显示 0，不臆造数值。
 */

import { useMemo } from 'react';
import type { UsageStatsTokenEvent } from '../../types/ipcTypes';
import type { TFunction } from '../../i18n';
import { computeUsageAccountTotals } from '../../utils/usageAccountTotals';

/** 组件入参 */
export interface SettingsUsageAccountTotalsProps {
	/** 当前周期内过滤后的用量事件 */
	readonly events: readonly UsageStatsTokenEvent[];
	/** 翻译函数 */
	readonly t: TFunction;
	/** 区域设置，用于数字格式化 */
	readonly locale: string;
}

/** 账户总量汇总卡片 */
export function SettingsUsageAccountTotals({ events, t, locale }: SettingsUsageAccountTotalsProps) {
	const totals = useMemo(() => computeUsageAccountTotals(events), [events]);
	const formatNumber = useMemo(
		() => new Intl.NumberFormat(locale === 'zh-CN' ? 'zh-CN' : 'en-US', { maximumFractionDigits: 0 }),
		[locale]
	);
	const tiles = useMemo(
		() => [
			{ key: 'tokens', label: t('settings.usage.accountTotalTokens'), value: totals.tokens },
			{ key: 'requests', label: t('settings.usage.accountTotalRequests'), value: totals.requests },
			{ key: 'models', label: t('settings.usage.accountTotalModels'), value: totals.models },
			{ key: 'days', label: t('settings.usage.accountTotalActiveDays'), value: totals.activeDays },
		],
		[t, totals]
	);

	return (
		<section className="ref-settings-usage-section" aria-label={t('settings.usage.accountTotalsTitle')}>
			<h2 className="ref-settings-usage-h2">{t('settings.usage.accountTotalsTitle')}</h2>
			<p className="ref-settings-usage-muted">{t('settings.usage.accountTotalsSubtitle')}</p>
			<div className="ref-settings-usage-kpis">
				{tiles.map((tile) => (
					<div key={tile.key}>
						<div className="ref-settings-usage-kpi-label">{tile.label}</div>
						<div className="ref-settings-usage-kpi-val" title={tile.value.toLocaleString()}>
							{formatNumber.format(tile.value)}
						</div>
					</div>
				))}
			</div>
		</section>
	);
}
