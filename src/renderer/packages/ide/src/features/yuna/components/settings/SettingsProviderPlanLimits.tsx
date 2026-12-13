/**
 * SettingsProviderPlanLimits — provider 计划并发上限只读卡片。
 *
 * 展示已配置 provider 的计划上限（来自共享登记）与全局并发收敛后的生效值；
 * 无登记数据的 provider 明确显示「未知 / 未提供」，不臆造数值。
 */

import { useMemo } from 'react';
import type { UserLlmProvider } from '../../utils/modelCatalog';
import { providerDisplayLabel } from '../../utils/modelCatalog';
import type { TFunction } from '../../i18n';
import {
	isPlanMaxInFlightExceeded,
	lookupProviderPlanMaxInFlight,
	resolveEffectivePlanMaxInFlight,
} from '../../../../../../../../shared/ide/providerPlanLimit';

/** 单行计划上限视图 */
interface PlanRowView {
	/** provider id */
	readonly providerId: string;
	/** provider 展示名 */
	readonly label: string;
	/** 计划上限 */
	readonly plan: number | undefined;
	/** 收敛后生效值 */
	readonly effective: number | undefined;
	/** 全局并发是否超过计划上限 */
	readonly over: boolean;
}

/** 组件入参 */
export interface SettingsProviderPlanLimitsProps {
	/** 已配置 provider 列表 */
	readonly providers: readonly UserLlmProvider[];
	/** 全局 provider 并发设置（0/未设置表示不限） */
	readonly configuredConcurrency?: number;
	/** 翻译函数 */
	readonly t: TFunction;
}

/** provider 计划并发上限只读卡片 */
export function SettingsProviderPlanLimits({ providers, configuredConcurrency, t }: SettingsProviderPlanLimitsProps) {
	// info 拆分已登记与未登记：未登记统一收敛为「未知 / 未提供」计数
	const { knownRows, unknownCount } = useMemo(() => {
		const rows: PlanRowView[] = [];
		let unknown = 0;
		for (const provider of providers) {
			const plan = lookupProviderPlanMaxInFlight(provider.id);
			if (plan === undefined) {
				unknown += 1;
				continue;
			}
			rows.push({
				providerId: provider.id,
				label: providerDisplayLabel(provider.id, [...providers]) || provider.id,
				plan,
				effective: resolveEffectivePlanMaxInFlight(plan, configuredConcurrency),
				over: isPlanMaxInFlightExceeded(plan, configuredConcurrency),
			});
		}
		return { knownRows: rows, unknownCount: unknown };
	}, [providers, configuredConcurrency]);

	// info 超限行用于顶部告警，避免用户误以为全局并发能突破计划上限
	const overRows = useMemo(() => knownRows.filter((row) => row.over), [knownRows]);

	return (
		<section className="ref-settings-plan-limits" aria-label={t('settings.planLimits.title')}>
			<div className="ref-settings-agent-card-title">{t('settings.planLimits.title')}</div>
			<p className="ref-settings-agent-card-desc">{t('settings.planLimits.subtitle')}</p>
			{overRows.length > 0 ? (
				<p className="ref-settings-plan-alert" role="alert">
					{overRows
						.map((row) =>
							t('settings.planLimits.overAlert', {
								provider: row.label,
								configured: String(configuredConcurrency ?? 0),
								plan: String(row.plan ?? 0),
							})
						)
						.join(' ')}
				</p>
			) : null}
			{knownRows.length === 0 ? (
				<p className="ref-settings-agent-card-desc ref-settings-plan-meta">{t('settings.planLimits.unknown')}</p>
			) : (
				<table className="ref-settings-usage-table ref-settings-plan-table">
					<thead>
						<tr>
							<th>{t('settings.planLimits.provider')}</th>
							<th>{t('settings.planLimits.plan')}</th>
							<th>{t('settings.planLimits.effective')}</th>
						</tr>
					</thead>
					<tbody>
						{knownRows.map((row) => (
							<tr key={row.providerId}>
								<td title={row.providerId}>{row.label}</td>
								<td>{row.plan}</td>
								<td>
									{row.effective === undefined ? t('settings.planLimits.unlimited') : row.effective}
									{row.over ? (
										<span className="ref-settings-plan-badge is-over">{t('settings.planLimits.over')}</span>
									) : null}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
			{unknownCount > 0 ? (
				<p className="ref-settings-plan-meta">
					{t('settings.planLimits.restUnknown', { n: String(unknownCount) })}
				</p>
			) : null}
		</section>
	);
}
