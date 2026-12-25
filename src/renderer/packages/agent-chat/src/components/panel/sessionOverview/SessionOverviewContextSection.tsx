/** 会话总览上下文分区：展示已用/上限、口径来源与提示词构成条。 */
import type { TFunction } from '../../../i18n';
import { formatTokenCount } from '../../../utils/tokenFormat';
import type { SessionContextUsageView } from '../../../utils/sessionContextTimeline';

/** 上下文分区入参 */
export interface SessionOverviewContextSectionProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 上下文用量视图（null 表示暂无数据） */
	readonly usage: SessionContextUsageView | null;
}

/** 仅参与构成条的提示词分段（输出不计入窗口占用） */
const PROMPT_SEGMENT_KINDS = new Set(['input', 'cacheRead', 'cacheWrite']);

/** 上下文分区：无数据时显示空态，有数据时显示数值摘要与分段用量条。 */
export function SessionOverviewContextSection({ t, usage }: SessionOverviewContextSectionProps) {
	if (!usage) {
		return <div className="ref-session-overview-empty">{t('agent.sessionOverview.context.empty')}</div>;
	}
	/** 提示词构成条的片段位置（按 maxTokens 归一化，累计不超过 100） */
	const bars: { readonly kind: string; readonly x: number; readonly width: number }[] = [];
	/** 已占用的横向累计百分比 */
	let offset = 0;
	for (const segment of usage.segments) {
		if (!PROMPT_SEGMENT_KINDS.has(segment.kind)) {
			continue;
		}
		/** 本段宽度（不超过剩余空间） */
		const width = Math.min(Math.max(0, 100 - offset), (segment.tokens / usage.maxTokens) * 100);
		bars.push({ kind: segment.kind, x: offset, width });
		offset += width;
	}
	/** 口径来源文案 */
	const sourceLabel =
		usage.source === 'provider'
			? t('agent.sessionOverview.context.sourceProvider')
			: t('agent.sessionOverview.context.sourceEstimate');
	return (
		<>
			<div className="ref-session-overview-context-summary">
				<span className="ref-session-overview-context-used">
					{`${formatTokenCount(usage.usedTokens, { hideZeroDecimals: true })} / ${formatTokenCount(usage.maxTokens, { hideZeroDecimals: true })} tokens`}
				</span>
				<span>{t('agent.sessionOverview.context.percent', { percent: usage.percent.toFixed(1) })}</span>
				<span className="ref-session-overview-context-source">{sourceLabel}</span>
			</div>
			<svg
				className="ref-session-overview-context-bar"
				viewBox="0 0 100 6"
				preserveAspectRatio="none"
				role="img"
				aria-label={t('agent.sessionOverview.context.barAria')}
			>
				<rect className="track" x={0} y={0} width={100} height={6} />
				{bars.map((bar) => (
					<rect
						key={bar.kind}
						className={`segment segment--${bar.kind}`}
						x={bar.x}
						y={0}
						width={bar.width}
						height={6}
					/>
				))}
			</svg>
		</>
	);
}
