/** 图表浮层内容：单个已测量步骤的完整诊断明细。 */
import type { TFunction } from '../../../i18n';
import type { SessionContextTimelinePoint } from '../../../utils/sessionContextTimeline';
import {
	formatExactTokens,
	formatRatioPercent,
	formatSessionTime,
	formatSignedTokens,
	formatTokenValue,
} from '../../../utils/sessionOverviewFormat';

/** 图表浮层入参 */
export interface SessionOverviewChartTooltipProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 当前数据点 */
	readonly point: SessionContextTimelinePoint;
	/** 当前窗口上限 */
	readonly windowTokens: number | null;
}

/** 格式化占用 token 文本（缩写 + 精确值） */
function formatTokenPair(value: number | null | undefined): string {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return '—';
	}
	return `${formatTokenValue(value)} (${formatExactTokens(value)})`;
}

/** 图表浮层：展示步骤时间、占用、增量、构成、命中率与压缩明细。 */
export function SessionOverviewChartTooltip({
	t,
	point,
	windowTokens,
}: SessionOverviewChartTooltipProps) {
	const promptTokens = point.promptTokens ?? 0;
	/** 占窗口百分比 */
	const occupancyPercent =
		windowTokens !== null && windowTokens > 0 ? (promptTokens / windowTokens) * 100 : null;
	/** 增量文案 */
	const deltaText =
		point.deltaTokens === null
			? t('agent.sessionOverview.tooltip.firstStep')
			: `${formatSignedTokens(point.deltaTokens)} tokens`;
	/** 缓存命中率 */
	const cacheHitRate = promptTokens > 0 ? point.usage.cacheReadTokens / promptTokens : null;
	/** 压缩释放量 */
	const freedTokens =
		point.compaction && point.compaction.beforeTokens !== null && point.compaction.afterTokens !== null
			? point.compaction.beforeTokens - point.compaction.afterTokens
			: null;
	return (
		<div className="ref-session-overview-tooltip">
			<div className="ref-session-overview-tooltip-head">
				<strong>{t('agent.sessionOverview.stepLabel', { turn: point.turn, step: point.step })}</strong>
				<span>{formatSessionTime(point.startedAt)}</span>
			</div>
			<div className="ref-session-overview-tooltip-grid">
				<div className="ref-session-overview-tooltip-row is-wide">
					<span className="ref-session-overview-tooltip-label">{t('agent.sessionOverview.tooltip.occupancy')}</span>
					<span className="ref-session-overview-tooltip-value">
						{`${formatTokenPair(promptTokens)} tokens`}
						{occupancyPercent !== null
							? ` · ${t('agent.sessionOverview.tooltip.percentOfWindow', {
									percent: occupancyPercent.toFixed(1),
								})}`
							: ''}
					</span>
				</div>
				<div className="ref-session-overview-tooltip-row is-wide">
					<span className="ref-session-overview-tooltip-label">{t('agent.sessionOverview.tooltip.delta')}</span>
					<span className="ref-session-overview-tooltip-value">{deltaText}</span>
				</div>
				<div className="ref-session-overview-tooltip-row">
					<span className="ref-session-overview-tooltip-label">{t('agent.sessionOverview.tooltip.inputTokens')}</span>
					<span className="ref-session-overview-tooltip-value">{formatTokenValue(point.usage.inputTokens)}</span>
				</div>
				<div className="ref-session-overview-tooltip-row">
					<span className="ref-session-overview-tooltip-label">{t('agent.sessionOverview.tooltip.cacheReadTokens')}</span>
					<span className="ref-session-overview-tooltip-value">{formatTokenValue(point.usage.cacheReadTokens)}</span>
				</div>
				<div className="ref-session-overview-tooltip-row">
					<span className="ref-session-overview-tooltip-label">{t('agent.sessionOverview.tooltip.cacheWriteTokens')}</span>
					<span className="ref-session-overview-tooltip-value">{formatTokenValue(point.usage.cacheWriteTokens)}</span>
				</div>
				<div className="ref-session-overview-tooltip-row">
					<span className="ref-session-overview-tooltip-label">{t('agent.sessionOverview.tooltip.outputTokens')}</span>
					<span className="ref-session-overview-tooltip-value">{formatTokenValue(point.usage.outputTokens)}</span>
				</div>
				{point.usage.reasoningTokens !== null ? (
					<div className="ref-session-overview-tooltip-row">
						<span className="ref-session-overview-tooltip-label">{t('agent.sessionOverview.tooltip.reasoningTokens')}</span>
						<span className="ref-session-overview-tooltip-value">{formatTokenValue(point.usage.reasoningTokens)}</span>
					</div>
				) : null}
				<div className="ref-session-overview-tooltip-row">
					<span className="ref-session-overview-tooltip-label">{t('agent.sessionOverview.tooltip.cacheHit')}</span>
					<span className="ref-session-overview-tooltip-value">{formatRatioPercent(cacheHitRate)}</span>
				</div>
			</div>
			{point.compaction ? (
				<div className="ref-session-overview-tooltip-compaction">
					<span className="ref-session-overview-tooltip-label">{t('agent.sessionOverview.tooltip.compaction')}</span>
					<span>
						{t('agent.sessionOverview.tooltip.compactionBeforeAfter', {
							before: formatTokenValue(point.compaction.beforeTokens),
							after: formatTokenValue(point.compaction.afterTokens),
						})}
						{freedTokens !== null
							? ` · ${t('agent.sessionOverview.tooltip.compactionFreed', { freed: formatTokenValue(freedTokens) })}`
							: ''}
					</span>
				</div>
			) : null}
		</div>
	);
}
