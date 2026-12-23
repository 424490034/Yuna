/**
 * SettingsModelsFrontierPanel — 模型中心前沿只读视图。
 *
 * 具备 intelligence / speed 双评分时可作为散点数据源；当前评分缺失时显式
 * 降级为列表，只展示真实模型与供应商，不伪造散点或评分。
 */

import { useMemo } from 'react';
import type { UserLlmProvider, UserModelEntry } from '../../utils/modelCatalog';
import { providerDisplayLabel } from '../../utils/modelCatalog';
import type { TFunction } from '../../i18n';
import { buildModelFrontier, type FrontierModelInput } from '../../utils/modelFrontier';

/** 组件入参 */
export interface SettingsModelsFrontierPanelProps {
	/** 模型条目列表 */
	readonly modelEntries: readonly UserModelEntry[];
	/** provider 列表（供应商展示名解析） */
	readonly modelProviders: readonly UserLlmProvider[];
	/** 翻译函数 */
	readonly t: TFunction;
}

/** 模型中心前沿只读面板 */
export function SettingsModelsFrontierPanel({ modelEntries, modelProviders, t }: SettingsModelsFrontierPanelProps) {
	// info 当前无 intelligence / speed 评分来源，仅带入真实模型与供应商用于列表降级
	const inputs = useMemo<FrontierModelInput[]>(
		() =>
			modelEntries.map((entry) => ({
				id: entry.id,
				label: entry.displayName?.trim() || entry.requestName?.trim() || entry.id,
				providerLabel: providerDisplayLabel(entry.providerId, [...modelProviders]) || entry.providerId,
			})),
		[modelEntries, modelProviders]
	);
	const view = useMemo(() => buildModelFrontier(inputs), [inputs]);

	return (
		<section className="ref-settings-agent-card" aria-label={t('settings.frontier.title')}>
			<div className="ref-settings-agent-card-title">{t('settings.frontier.title')}</div>
			<p className="ref-settings-agent-card-desc">{t('settings.frontier.subtitle')}</p>
			{view.chartable ? null : (
				<p className="ref-settings-frontier-notice" role="status">
					{t('settings.frontier.degraded')}
				</p>
			)}
			{view.models.length === 0 ? (
				<p className="ref-settings-agent-card-desc ref-settings-plan-meta">{t('settings.frontier.empty')}</p>
			) : (
				<table className="ref-settings-usage-table ref-settings-plan-table">
					<thead>
						<tr>
							<th>{t('settings.frontier.model')}</th>
							<th>{t('settings.frontier.provider')}</th>
							<th>{t('settings.frontier.intelligence')}</th>
							<th>{t('settings.frontier.speed')}</th>
						</tr>
					</thead>
					<tbody>
						{view.models.map((model) => (
							<tr key={model.id}>
								<td title={model.id}>{model.label}</td>
								<td>{model.providerLabel}</td>
								<td>{model.intelligence === undefined ? t('settings.frontier.pendingValue') : model.intelligence}</td>
								<td>{model.speed === undefined ? t('settings.frontier.pendingValue') : model.speed}</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
		</section>
	);
}
