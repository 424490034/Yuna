/**
 * SettingsModelsFrontierPanel — 模型中心前沿只读视图。
 *
 * 有双评分时绘制散点；未匹配评分的模型保留在列表里，不伪造分数。
 */

import { useMemo } from 'react';
import type { UserLlmProvider, UserModelEntry } from '../../utils/modelCatalog';
import { providerDisplayLabel } from '../../utils/modelCatalog';
import type { TFunction } from '../../i18n';
import { buildModelFrontier, type FrontierModelInput } from '../../utils/modelFrontier';
import { MODEL_SCORE_SNAPSHOT, resolveModelScore } from '../../../../ide/src/features/yuna/utils/modelScoreCatalog';
import { ModelsFrontierScatter } from '../../../../ide/src/features/yuna/components/settings/ModelsFrontierScatter';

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
	// info 从内置评分快照取分；每次条目变化时才重新计算，渲染路径不扫描目录
	const inputs = useMemo<FrontierModelInput[]>(
		() =>
			modelEntries.map((entry) => {
				const score = resolveModelScore({ requestName: entry.requestName, displayName: entry.displayName });
				return {
					id: entry.id,
					label: entry.displayName?.trim() || entry.requestName?.trim() || entry.id,
					providerLabel: providerDisplayLabel(entry.providerId, [...modelProviders]) || entry.providerId,
					...(score ? { intelligence: score.intelligence, speed: score.speed } : {}),
				};
			}),
		[modelEntries, modelProviders],
	);
	const view = useMemo(() => buildModelFrontier(inputs), [inputs]);

	return (
		<section className="ref-settings-agent-card ref-settings-models-frontier" aria-label={t('settings.frontier.title')}>
			<div className="ref-settings-agent-card-title">{t('settings.frontier.title')}</div>
			<p className="ref-settings-agent-card-desc">{t('settings.frontier.subtitle')}</p>
			<p className="ref-settings-frontier-source-note">
				{t('settings.frontier.sourceNote', { date: MODEL_SCORE_SNAPSHOT.generatedAt })}
			</p>
			{view.points.length > 0 ? <ModelsFrontierScatter view={view} t={t} /> : null}
			{view.unscored.length > 0 ? (
				<div className="ref-settings-frontier-unscored">
					<div className="ref-settings-frontier-section-title">{t('settings.frontier.unscoredTitle')}</div>
					<p className="ref-settings-frontier-unscored-hint">{t('settings.frontier.unscoredHint')}</p>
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
							{view.unscored.map((model) => (
								<tr key={model.id}>
									<td title={model.id}>{model.label}</td>
									<td>{model.providerLabel}</td>
									<td>{t('settings.frontier.pendingValue')}</td>
									<td>{t('settings.frontier.pendingValue')}</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			) : null}
			{view.points.length === 0 && view.unscored.length === 0 ? (
				<p className="ref-settings-agent-card-desc ref-settings-plan-meta">{t('settings.frontier.empty')}</p>
			) : null}
		</section>
	);
}
