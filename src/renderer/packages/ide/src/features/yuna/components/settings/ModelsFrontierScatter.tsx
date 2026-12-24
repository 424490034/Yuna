/**
 * 模型前沿散点图：SVG 绘制，配一份仅读屏可见的等价列表。
 */

import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import { DEFAULT_FRONTIER_LAYOUT, type ModelFrontierPoint, type ModelFrontierView } from '../../../../../../agent-chat/src/utils/modelFrontier';

/** 散点图入参 */
export interface ModelsFrontierScatterProps {
	view: ModelFrontierView;
	t: TFunction;
}

/** 格式化 intelligence 评分 */
function formatIntelligence(value: number): string {
	return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** 格式化 speed 评分 */
function formatSpeed(value: number): string {
	return value >= 10 ? String(Math.round(value)) : value.toFixed(1);
}

/** 格式化坐标轴刻度 */
function formatTick(value: number): string {
	if (Math.abs(value) >= 100) {
		return String(Math.round(value));
	}
	return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** 截断过长的标签，完整名称由 title 与读屏文案承载 */
function shortLabel(label: string): string {
	return label.length > 18 ? `${label.slice(0, 17)}…` : label;
}

/** 模型前沿散点图 */
export function ModelsFrontierScatter({ view, t }: ModelsFrontierScatterProps) {
	const { plot, xTicks, yTicks, points } = view;
	const xLow = xTicks[0] ?? 0;
	const xHigh = xTicks[xTicks.length - 1] ?? 1;
	const yLow = yTicks[0] ?? 0;
	const yHigh = yTicks[yTicks.length - 1] ?? 1;
	const xSpan = xHigh - xLow || 1;
	const ySpan = yHigh - yLow || 1;
	const xAt = (value: number): number => plot.left + ((value - xLow) / xSpan) * plot.width;
	const yAt = (value: number): number => plot.top + plot.height - ((value - yLow) / ySpan) * plot.height;
	const titleOf = (point: ModelFrontierPoint): string =>
		t('settings.frontier.pointLabel', {
			name: point.label,
			provider: point.providerLabel,
			intelligence: formatIntelligence(point.intelligence),
			speed: formatSpeed(point.speed),
		});

	return (
		<div className="ref-settings-frontier-chart">
			<svg
				className="ref-settings-frontier-svg"
				viewBox={`0 0 ${DEFAULT_FRONTIER_LAYOUT.width} ${DEFAULT_FRONTIER_LAYOUT.height}`}
				role="img"
				aria-label={t('settings.frontier.chartAria')}
			>
				<g aria-hidden="true">
					{yTicks.map((tick) => (
						<g key={`y-${tick}`}>
							<line
								className="ref-settings-frontier-grid"
								x1={plot.left}
								x2={plot.left + plot.width}
								y1={yAt(tick)}
								y2={yAt(tick)}
							/>
							<text
								className="ref-settings-frontier-tick"
								x={plot.left - 10}
								y={yAt(tick)}
								textAnchor="end"
								dominantBaseline="middle"
							>
								{formatTick(tick)}
							</text>
						</g>
					))}
					{xTicks.map((tick) => (
						<g key={`x-${tick}`}>
							<line
								className="ref-settings-frontier-grid"
								x1={xAt(tick)}
								x2={xAt(tick)}
								y1={plot.top}
								y2={plot.top + plot.height}
							/>
							<text
								className="ref-settings-frontier-tick"
								x={xAt(tick)}
								y={plot.top + plot.height + 20}
								textAnchor="middle"
							>
								{formatTick(tick)}
							</text>
						</g>
					))}
					<line
						className="ref-settings-frontier-axis"
						x1={plot.left}
						x2={plot.left + plot.width}
						y1={plot.top + plot.height}
						y2={plot.top + plot.height}
					/>
					<line
						className="ref-settings-frontier-axis"
						x1={plot.left}
						x2={plot.left}
						y1={plot.top}
						y2={plot.top + plot.height}
					/>
					<text
						className="ref-settings-frontier-axis-title"
						x={plot.left + plot.width / 2}
						y={DEFAULT_FRONTIER_LAYOUT.height - 6}
						textAnchor="middle"
					>
						{t('settings.frontier.xAxis')}
					</text>
					<text
						className="ref-settings-frontier-axis-title"
						x={16}
						y={plot.top + plot.height / 2}
						textAnchor="middle"
						transform={`rotate(-90 16 ${plot.top + plot.height / 2})`}
					>
						{t('settings.frontier.yAxis')}
					</text>
				</g>
				{points.map((point) => {
					const title = titleOf(point);
					return (
						<g key={point.id} className="ref-settings-frontier-point-group" tabIndex={0} aria-label={title}>
							<title>{title}</title>
							<circle className="ref-settings-frontier-point" cx={point.x} cy={point.y} r={5} />
							<text
								className="ref-settings-frontier-point-label"
								x={point.labelX}
								y={point.labelY}
								textAnchor={point.labelAnchor}
							>
								{shortLabel(point.label)}
							</text>
						</g>
					);
				})}
			</svg>
			<ul className="ref-settings-frontier-sr">
				{points.map((point) => (
					<li key={point.id}>{titleOf(point)}</li>
				))}
			</ul>
		</div>
	);
}
