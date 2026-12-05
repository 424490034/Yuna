/**
 * PluginFeatureBadges — 已装插件能力计数与遮蔽来源徽标
 *
 * 无能力数据时整体不渲染，避免出现假 0 或空徽标；
 * 遮蔽来源去重后只渲染一枚警示徽标。
 */
import { useMemo } from 'react';
import { useI18n } from '../../../i18n';
import type { PluginFeatureSummary } from './pluginFeatureSummary';

/** 组件入参 */
export interface PluginFeatureBadgesProps {
	/** 能力汇总（null 表示无数据） */
	summary: PluginFeatureSummary | null;
}

/** 能力计数 + 遮蔽来源徽标 */
export function PluginFeatureBadges({ summary }: PluginFeatureBadgesProps) {
	const { t } = useI18n();
	// info 汇总为空时不产出任何文案，避免出现假 0 或空徽标
	const labels = useMemo(() => {
		if (!summary) {
			return null;
		}
		return {
			count: t('settings.plugins.featureCount', {
				available: String(summary.available),
				total: String(summary.total),
			}),
			shadowed:
				summary.shadowedBy.length > 0
					? t('settings.plugins.featureShadowedBy', {
							sources: summary.shadowedBy.join(' / '),
						})
					: null,
		};
	}, [summary, t]);
	if (!labels) {
		return null;
	}
	return (
		<>
			<span className="ref-market-badge">{labels.count}</span>
			{labels.shadowed ? <span className="ref-market-badge ref-market-badge--warn">{labels.shadowed}</span> : null}
		</>
	);
}
