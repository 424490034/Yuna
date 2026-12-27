/** 上下文构成条浮层内容：单类用量的精确值与占比。 */
import type { TFunction } from '../../../i18n';
import {
	formatExactTokens,
	formatRatioPercent,
	formatTokenValue,
} from '../../../utils/sessionOverviewFormat';

/** 上下文浮层入参 */
export interface SessionOverviewContextTooltipProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 类别标签 */
	readonly label: string;
	/** 当前分段 token */
	readonly tokens: number;
	/** 提示词构成总量 */
	readonly promptTotal: number;
	/** 窗口上限 */
	readonly maxTokens: number;
}

/** 上下文构成条浮层 */
export function SessionOverviewContextTooltip({
	t,
	label,
	tokens,
	promptTotal,
	maxTokens,
}: SessionOverviewContextTooltipProps) {
	return (
		<div className="ref-session-overview-tooltip">
			<div className="ref-session-overview-tooltip-head">
				<strong>{label}</strong>
				<span>{formatTokenValue(tokens)} tokens</span>
			</div>
			<div className="ref-session-overview-tooltip-grid">
				<div className="ref-session-overview-tooltip-row is-wide">
					<span className="ref-session-overview-tooltip-label">
						{t('agent.sessionOverview.tooltip.exactTokens')}
					</span>
					<span className="ref-session-overview-tooltip-value">{formatExactTokens(tokens)}</span>
				</div>
				<div className="ref-session-overview-tooltip-row is-wide">
					<span className="ref-session-overview-tooltip-label">
						{t('agent.sessionOverview.context.shareOfPrompt')}
					</span>
					<span className="ref-session-overview-tooltip-value">
						{formatRatioPercent(promptTotal > 0 ? tokens / promptTotal : null)}
					</span>
				</div>
				<div className="ref-session-overview-tooltip-row is-wide">
					<span className="ref-session-overview-tooltip-label">
						{t('agent.sessionOverview.context.shareOfWindow')}
					</span>
					<span className="ref-session-overview-tooltip-value">
						{formatRatioPercent(maxTokens > 0 ? tokens / maxTokens : null)}
					</span>
				</div>
			</div>
		</div>
	);
}
