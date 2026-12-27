/** 上下文用量构成条：分段、压缩阈值刻度与悬浮/键盘/触屏明细。 */
import { useId, useMemo } from 'react';
import { Tooltip } from 'antd';
import type { TFunction } from '../../../i18n';
import {
	useSessionOverviewContextBarInteraction,
	type ContextBarSegment,
} from '../../../hooks/useSessionOverviewContextBarInteraction';
import type {
	SessionContextSegmentKind,
	SessionContextUsageView,
} from '../../../utils/sessionContextTimeline';
import type { SessionOverviewContextSummary } from '../../../utils/sessionOverviewDiagnostics';
import { formatTokenValue } from '../../../utils/sessionOverviewFormat';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { SessionOverviewContextTooltip } from './SessionOverviewContextTooltip';

/** 提示词构成分段顺序 */
const PROMPT_KINDS: readonly SessionContextSegmentKind[] = ['input', 'cacheRead', 'cacheWrite'];

/** 上下文构成条入参 */
export interface SessionOverviewContextBarProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 用量视图 */
	readonly usage: SessionContextUsageView;
	/** 派生上下文摘要 */
	readonly summary: SessionOverviewContextSummary | null;
	/** 紧凑/完整变体 */
	readonly variant?: 'compact' | 'full';
}

/** 浮层挂载容器 */
function resolveTooltipContainer(): HTMLElement {
	try {
		return getYunaRootPopupContainer();
	} catch {
		return document.body;
	}
}

/** 类别 → 本地化标签 */
function segmentLabel(t: TFunction, kind: SessionContextSegmentKind): string {
	return t(`agent.sessionOverview.context.kind.${kind}`);
}

/** 上下文构成条组件 */
export function SessionOverviewContextBar({
	t,
	usage,
	summary,
	variant = 'compact',
}: SessionOverviewContextBarProps) {
	/** 分段与阈值几何 */
	const segments = useMemo<ContextBarSegment[]>(() => {
		let offset = 0;
		const result: ContextBarSegment[] = [];
		for (const kind of PROMPT_KINDS) {
			const tokens = usage.segments.find((segment) => segment.kind === kind)?.tokens ?? 0;
			const width = Math.min(
				Math.max(0, 100 - offset),
				usage.maxTokens > 0 ? (tokens / usage.maxTokens) * 100 : 0,
			);
			result.push({ kind, tokens, x: offset, width });
			offset += width;
		}
		return result;
	}, [usage]);
	/** 指针/键盘/触屏交互 */
	const { barRef, activeKind, activeSegment, handlers } = useSessionOverviewContextBarInteraction({
		segments,
	});
	/** 工具提示无障碍 id */
	const tooltipId = useId();
	/** 提示词构成合计（用于相对占比） */
	const promptTotal = useMemo(
		() => segments.reduce((sum, segment) => sum + segment.tokens, 0),
		[segments],
	);
	/** 压缩阈值位置 */
	const thresholdPercent = summary?.thresholdPercent;
	return (
		<div className={`ref-session-overview-context-bar-shell is-${variant}`}>
			<Tooltip
				open={activeSegment !== null}
				title={
					activeSegment ? (
						<SessionOverviewContextTooltip
							t={t}
							label={segmentLabel(t, activeSegment.kind)}
							tokens={activeSegment.tokens}
							promptTotal={promptTotal}
							maxTokens={usage.maxTokens}
						/>
					) : null
				}
				placement="top"
				arrow={false}
				getPopupContainer={resolveTooltipContainer}
				rootClassName="ref-session-overview-tooltip-root"
				destroyOnHidden
			>
				<div
					ref={barRef}
					className="ref-session-overview-context-bar-plot"
					tabIndex={0}
					role="img"
					aria-label={t('agent.sessionOverview.context.barAria')}
					aria-describedby={activeSegment ? tooltipId : undefined}
					{...handlers}
				>
					<svg
						className="ref-session-overview-context-bar"
						viewBox="0 0 100 6"
						preserveAspectRatio="none"
						aria-hidden="true"
					>
						<rect className="track" x={0} y={0} width={100} height={6} />
						{segments.map((segment) =>
							segment.width > 0 ? (
								<rect
									key={segment.kind}
									className={`segment segment--${segment.kind} ${
										segment.kind === activeKind ? 'is-active' : ''
									}`}
									x={segment.x}
									y={0}
									width={segment.width}
									height={6}
								/>
							) : null,
						)}
						{thresholdPercent !== null &&
						thresholdPercent !== undefined &&
						thresholdPercent > 0 &&
						thresholdPercent <= 100 ? (
							<line
								className="ref-session-overview-context-threshold"
								x1={Math.min(99.4, thresholdPercent)}
								x2={Math.min(99.4, thresholdPercent)}
								y1={0}
								y2={6}
							/>
						) : null}
					</svg>
				</div>
			</Tooltip>
			<span id={tooltipId} className="ref-session-overview-sr-only" aria-live="polite">
				{activeSegment
					? `${segmentLabel(t, activeSegment.kind)} ${formatTokenValue(activeSegment.tokens)} tokens`
					: ''}
			</span>
		</div>
	);
}
