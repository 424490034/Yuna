/** 会话总览上下文分区：展示已用/上限、口径来源、构成条与明细指标。 */
import type { TFunction } from '../../../i18n';
import { formatTokenCount } from '../../../utils/tokenFormat';
import type {
	SessionContextSegmentKind,
	SessionContextUsageView,
} from '../../../utils/sessionContextTimeline';
import type {
	SessionOverviewContextSummary,
	SessionOverviewTokenTotals,
} from '../../../utils/sessionOverviewDiagnostics';
import {
	formatRatioPercent,
	formatTokenValue,
} from '../../../utils/sessionOverviewFormat';
import { SessionOverviewContextBar } from './SessionOverviewContextBar';

/** 上下文分区入参 */
export interface SessionOverviewContextSectionProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 上下文用量视图（null 表示暂无数据） */
	readonly usage: SessionContextUsageView | null;
	/** 派生上下文摘要 */
	readonly context?: SessionOverviewContextSummary | null;
	/** 全步骤累计 token */
	readonly totals?: SessionOverviewTokenTotals | null;
	/** 紧凑/完整变体 */
	readonly variant?: 'compact' | 'full';
}

/** 明细展示顺序（四类用量） */
const USAGE_KINDS: readonly SessionContextSegmentKind[] = ['input', 'cacheRead', 'cacheWrite', 'output'];

/** 类别 → 本地化标签 */
function kindLabel(t: TFunction, kind: SessionContextSegmentKind): string {
	return t(`agent.sessionOverview.context.kind.${kind}`);
}

/** 上下文分区：无数据时显示空态，有数据时显示数值摘要与分段用量条。 */
export function SessionOverviewContextSection({
	t,
	usage,
	context = null,
	totals = null,
	variant = 'compact',
}: SessionOverviewContextSectionProps) {
	if (!usage) {
		return <div className="ref-session-overview-empty">{t('agent.sessionOverview.context.empty')}</div>;
	}
	/** 口径来源文案 */
	const sourceLabel =
		usage.source === 'provider'
			? t('agent.sessionOverview.context.sourceProvider')
			: t('agent.sessionOverview.context.sourceEstimate');
	/** 提示词构成量 */
	const promptTotal = usage.segments
		.filter((segment) => segment.kind !== 'output')
		.reduce((sum, segment) => sum + segment.tokens, 0);
	/** 缓存命中率（缺失时按分段回算） */
	const cacheReadTokens = usage.segments.find((segment) => segment.kind === 'cacheRead')?.tokens ?? 0;
	const cacheHitRate =
		context?.cacheHitRate ??
		(usage.source === 'provider' && promptTotal > 0 ? cacheReadTokens / promptTotal : null);
	/** 剩余窗口 */
	const remainingTokens = context?.remainingTokens ?? Math.max(0, usage.maxTokens - usage.usedTokens);
	/** 累计消耗（输入+缓存读+缓存写+输出，不重复叠加推理） */
	const cumulativeTokens = totals
		? totals.inputTokens + totals.cacheReadTokens + totals.cacheWriteTokens + totals.outputTokens
		: null;
	/** 是否有可展示的累计明细 */
	const hasCumulative = totals !== null && (cumulativeTokens !== null && cumulativeTokens > 0 || totals.reasoningTokens !== null);
	return (
		<div className={`ref-session-overview-context is-${variant}`}>
			<div className="ref-session-overview-context-summary">
				<span className="ref-session-overview-context-used">
					{`${formatTokenCount(usage.usedTokens, { hideZeroDecimals: true })} / ${formatTokenCount(usage.maxTokens, { hideZeroDecimals: true })} tokens`}
				</span>
				<span>{t('agent.sessionOverview.context.percent', { percent: usage.percent.toFixed(1) })}</span>
				<span className="ref-session-overview-context-source">{sourceLabel}</span>
			</div>
			<SessionOverviewContextBar t={t} usage={usage} summary={context} variant={variant} />
			<div className="ref-session-overview-context-metrics">
				<span>
					{t('agent.sessionOverview.context.cacheHit')}{' '}
					<strong>{formatRatioPercent(cacheHitRate)}</strong>
				</span>
				<span>
					{t('agent.sessionOverview.context.remaining')}{' '}
					<strong>{formatTokenValue(remainingTokens)}</strong>
				</span>
				{context?.thresholdTokens !== null && context?.thresholdTokens !== undefined ? (
					<span title={t('agent.sessionOverview.context.thresholdTitle')}>
						{t('agent.sessionOverview.context.threshold')}{' '}
						<strong>{formatTokenValue(context.thresholdTokens)}</strong>
					</span>
				) : null}
				{hasCumulative && cumulativeTokens !== null && variant !== 'full' ? (
					<span title={t('agent.sessionOverview.context.cumulative')}>
						{t('agent.sessionOverview.context.cumulative')}{' '}
						<strong>{formatTokenValue(cumulativeTokens)}</strong>
					</span>
				) : null}
			</div>
			<div className="ref-session-overview-context-breakdown">
				{USAGE_KINDS.map((kind) => {
					const tokens = usage.segments.find((segment) => segment.kind === kind)?.tokens ?? 0;
					return (
						<div key={kind} className={`ref-session-overview-context-kind is-${kind}`}>
							<i className={`ref-session-overview-legend-dot is-${kind}`} />
							<span className="ref-session-overview-context-kind-label">{kindLabel(t, kind)}</span>
							<span
								className="ref-session-overview-context-kind-value"
								title={`${formatTokenValue(tokens)} tokens`}
							>
								{formatTokenValue(tokens)}
							</span>
						</div>
					);
				})}
			</div>
			{variant === 'full' && hasCumulative && totals ? (
				<div className="ref-session-overview-context-cumulative">
					<div className="ref-session-overview-context-cumulative-head">
						<span>{t('agent.sessionOverview.context.cumulative')}</span>
						<strong>{formatTokenValue(cumulativeTokens)}</strong>
					</div>
					<div className="ref-session-overview-context-breakdown">
						{USAGE_KINDS.map((kind) => {
							const tokens = totals[`${kind}Tokens` as 'inputTokens' | 'cacheReadTokens' | 'cacheWriteTokens' | 'outputTokens'];
							return (
								<div key={kind} className={`ref-session-overview-context-kind is-${kind}`}>
									<i className={`ref-session-overview-legend-dot is-${kind}`} />
									<span className="ref-session-overview-context-kind-label">{kindLabel(t, kind)}</span>
									<span
										className="ref-session-overview-context-kind-value"
										title={`${formatTokenValue(tokens)} tokens`}
									>
										{formatTokenValue(tokens)}
									</span>
								</div>
							);
						})}
						{totals.reasoningTokens !== null ? (
							<div className="ref-session-overview-context-kind is-reasoning">
								<i className="ref-session-overview-legend-dot is-reasoning" />
								<span className="ref-session-overview-context-kind-label">
									{t('agent.sessionOverview.tooltip.reasoningTokens')}
								</span>
								<span className="ref-session-overview-context-kind-value" title={`${formatTokenValue(totals.reasoningTokens)} tokens`}>
									{formatTokenValue(totals.reasoningTokens)}
								</span>
							</div>
						) : null}
					</div>
				</div>
			) : null}
		</div>
	);
}
