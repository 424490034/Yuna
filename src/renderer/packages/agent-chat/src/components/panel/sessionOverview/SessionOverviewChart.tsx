/** 会话总览交互式柱状图：坐标、图例与明细浮层。 */
import { useId, useMemo } from 'react';
import { Tooltip } from 'antd';
import type { TFunction } from '../../../i18n';
import { useSessionOverviewChartInteraction } from '../../../hooks/useSessionOverviewChartInteraction';
import type { SessionContextTimelinePoint } from '../../../utils/sessionContextTimeline';
import { buildOverviewChartGeometry } from '../../../utils/sessionOverviewChart';
import {
	formatSessionTime,
	formatSignedTokens,
	formatTokenValue,
} from '../../../utils/sessionOverviewFormat';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { SessionOverviewChartTooltip } from './SessionOverviewChartTooltip';

/** 图表组件入参 */
export interface SessionOverviewChartProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** delta 显示每步增量；total 显示提示词总量 */
	readonly mode: 'delta' | 'total';
	/** 时间线数据 */
	readonly points: readonly SessionContextTimelinePoint[];
	/** 紧凑侧栏或完整抽屉变体 */
	readonly variant?: 'compact' | 'full';
	/** 当前窗口上限 */
	readonly windowTokens?: number | null;
	/** 受控激活键（抽屉图表与步骤表联动） */
	readonly activeKey?: string | null;
	/** 激活项变化回调 */
	readonly onActiveKeyChange?: (key: string | null) => void;
}

/** 图表浮层挂载容器：优先窗口根弹层容器，测试环境容错回退 body */
function resolveTooltipContainer(): HTMLElement {
	try {
		return getYunaRootPopupContainer();
	} catch {
		return document.body;
	}
}

/** 按模式格式化刻度值 */
function formatTickValue(value: number, mode: 'delta' | 'total'): string {
	return mode === 'delta' ? formatSignedTokens(value) : formatTokenValue(value);
}

/** 文本型步骤无障碍摘要 */
function buildPointDescription(
	t: TFunction,
	point: SessionContextTimelinePoint,
	windowTokens: number | null,
): string {
	const promptTokens = point.promptTokens ?? 0;
	const occupancyPercent =
		windowTokens !== null && windowTokens > 0 ? (promptTokens / windowTokens) * 100 : null;
	const deltaText =
		point.deltaTokens === null
			? t('agent.sessionOverview.tooltip.firstStep')
			: `${formatSignedTokens(point.deltaTokens)} tokens`;
	return [
		t('agent.sessionOverview.stepLabel', { turn: point.turn, step: point.step }),
		`${t('agent.sessionOverview.tooltip.occupancy')} ${formatTokenValue(promptTokens)} tokens`,
		occupancyPercent !== null
			? t('agent.sessionOverview.tooltip.percentOfWindow', { percent: occupancyPercent.toFixed(1) })
			: '',
		`${t('agent.sessionOverview.tooltip.delta')} ${deltaText}`,
		point.compaction ? t('agent.sessionOverview.tooltip.compaction') : '',
	]
		.filter(Boolean)
		.join('，');
}

/** 交互式柱状图组件 */
export function SessionOverviewChart({
	t,
	mode,
	points,
	variant = 'compact',
	windowTokens = null,
	activeKey,
	onActiveKeyChange,
}: SessionOverviewChartProps) {
	/** 图表几何 */
	const geometry = useMemo(() => buildOverviewChartGeometry({ mode, points }), [mode, points]);
	/** 无障碍描述 id */
	const descriptionId = useId();
	/** 指针/键盘/触屏交互 */
	const { plotRef, highlightedKey, highlightedBar, tooltipBar, pointerHandlers } =
		useSessionOverviewChartInteraction({
			geometry,
			controlled: activeKey !== undefined,
			externalActiveKey: activeKey ?? null,
			onActiveKeyChange,
		});
	/** 横轴首中尾标签 */
	const xLabels = useMemo(() => {
		const bars = geometry.bars;
		if (bars.length === 0) {
			return [];
		}
		const indexes = Array.from(new Set([0, Math.floor((bars.length - 1) / 2), bars.length - 1]));
		return indexes
			.map((index) => bars[index])
			.filter((bar): bar is NonNullable<typeof bar> => bar !== undefined);
	}, [geometry.bars]);
	/** 展示刻度：紧凑模式只保留上中下三档 */
	const displayTicks = useMemo(() => {
		if (variant === 'full' || geometry.tickValues.length <= 3) {
			return geometry.tickValues;
		}
		return [geometry.tickValues[0], geometry.tickValues[2], geometry.tickValues[4]].filter(
			(value): value is number => value !== undefined,
		);
	}, [geometry.tickValues, variant]);

	if (geometry.bars.length === 0) {
		return (
			<div className="ref-session-overview-empty">
				{mode === 'delta'
					? t('agent.sessionOverview.increments.empty')
					: t('agent.sessionOverview.timeline.empty')}
			</div>
		);
	}

	/** 图表无障碍名称 */
	const ariaLabel =
		mode === 'delta'
			? t('agent.sessionOverview.increments.aria')
			: t('agent.sessionOverview.timeline.aria');
	/** 当前浮层的无障碍摘要 */
	const selectedDescription = tooltipBar
		? buildPointDescription(t, tooltipBar.point, windowTokens)
		: '';
	return (
		<div className={`ref-session-overview-chart-shell is-${variant}`}>
			<div className="ref-session-overview-chart-main">
				<div className="ref-session-overview-chart-axis" aria-hidden="true">
					{displayTicks.map((tick, index) => (
						<span key={`${tick}:${index}`} className="ref-session-overview-chart-tick">
							{formatTickValue(tick, mode)}
						</span>
					))}
				</div>
				<Tooltip
					open={tooltipBar !== null}
					title={
						tooltipBar ? (
							<SessionOverviewChartTooltip t={t} point={tooltipBar.point} windowTokens={windowTokens} />
						) : null
					}
					placement="top"
					arrow={false}
					getPopupContainer={resolveTooltipContainer}
					rootClassName="ref-session-overview-tooltip-root"
					destroyOnHidden
				>
					<div
						ref={plotRef}
						className="ref-session-overview-chart-plot"
						tabIndex={0}
						role="img"
						aria-label={ariaLabel}
						aria-describedby={tooltipBar ? descriptionId : undefined}
						{...pointerHandlers}
					>
						<svg
							className="ref-session-overview-chart"
							viewBox={`0 0 ${geometry.viewWidth} ${geometry.viewHeight}`}
							preserveAspectRatio="none"
							aria-hidden="true"
						>
							{mode === 'delta' ? (
								<line
									className="ref-session-overview-chart-zero"
									x1={0}
									x2={geometry.viewWidth}
									y1={geometry.viewHeight / 2}
									y2={geometry.viewHeight / 2}
								/>
							) : null}
							{geometry.bars.map((bar) => (
								<g key={bar.key}>
									<rect
										className={`ref-session-overview-bar is-${bar.kind} ${
											bar.key === (highlightedBar?.key ?? highlightedKey) ? 'is-active' : ''
										}`}
										x={bar.x}
										y={bar.y}
										width={bar.width}
										height={bar.height}
										rx={0.5}
									/>
									{bar.compaction ? (
										<circle
											className="ref-session-overview-compaction-dot"
											cx={bar.centerX}
											cy={bar.compactionY}
											r={1.3}
										/>
									) : null}
								</g>
							))}
						</svg>
					</div>
				</Tooltip>
			</div>
			<div
				className={`ref-session-overview-chart-x-axis ${xLabels.length === 1 ? 'is-single' : ''}`}
				aria-hidden="true"
			>
				{xLabels.map((bar) => (
					<span
						key={bar.key}
						title={t('agent.sessionOverview.stepLabel', { turn: bar.point.turn, step: bar.point.step })}
					>
						{t('agent.sessionOverview.stepCompact', { turn: bar.point.turn, step: bar.point.step })}
					</span>
				))}
			</div>
			<div className="ref-session-overview-legend" aria-hidden="true">
				{mode === 'delta' ? (
					<>
						<span className="ref-session-overview-legend-item">
							<i className="ref-session-overview-legend-dot is-positive" />
							{t('agent.sessionOverview.increments.legendPositive')}
						</span>
						<span className="ref-session-overview-legend-item">
							<i className="ref-session-overview-legend-dot is-negative" />
							{t('agent.sessionOverview.increments.legendNegative')}
						</span>
					</>
				) : (
					<>
						<span className="ref-session-overview-legend-item">
							<i className="ref-session-overview-legend-dot is-total" />
							{t('agent.sessionOverview.timeline.legendPrompt')}
						</span>
						<span className="ref-session-overview-legend-item">
							<i className="ref-session-overview-legend-dot is-compaction" />
							{t('agent.sessionOverview.timeline.legendCompaction')}
						</span>
					</>
				)}
			</div>
			<span id={descriptionId} className="ref-session-overview-sr-only" aria-live="polite">
				{selectedDescription ? `${selectedDescription}，${formatSessionTime(tooltipBar?.point.startedAt)}` : ''}
			</span>
		</div>
	);
}
