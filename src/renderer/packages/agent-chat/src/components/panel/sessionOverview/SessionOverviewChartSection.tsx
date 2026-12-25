/** 会话总览图表分区：增量与时间线共用的纯 SVG 柱状图。 */
import type { TFunction } from '../../../i18n';
import type { SessionContextTimelinePoint } from '../../../utils/sessionContextTimeline';

/** 图表分区入参 */
export interface SessionOverviewChartSectionProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** delta 渲染每步增量（含负值）；total 渲染每步提示词总量 */
	readonly mode: 'delta' | 'total';
	/** 时间线数据点 */
	readonly points: readonly SessionContextTimelinePoint[];
}

/** 单根柱子的绘制参数 */
interface ChartBar {
	/** React key */
	readonly key: string;
	/** 横向起点（viewBox 0-100） */
	readonly x: number;
	/** 纵向起点（viewBox 0-36） */
	readonly y: number;
	/** 柱宽 */
	readonly width: number;
	/** 柱高 */
	readonly height: number;
	/** 样式类 */
	readonly className: string;
	/** 该柱是否带压缩标记 */
	readonly compaction: boolean;
}

/** 图表宽度与高度的归一化常量 */
const VIEW_WIDTH = 100;
/** 图表高度（viewBox 坐标） */
const VIEW_HEIGHT = 36;
/** 增量图零轴位置 */
const DELTA_BASELINE = VIEW_HEIGHT / 2;
/** 柱间距（viewBox 坐标） */
const BAR_GAP = 1;

/** 构造增量柱参数（正向上、负向下，零轴为中线） */
function buildDeltaBars(points: readonly SessionContextTimelinePoint[]): ChartBar[] {
	/** 参与绘制的增量点 */
	const measured = points.filter((point) => point.deltaTokens !== null);
	if (measured.length === 0) {
		return [];
	}
	/** 最大绝对增量（避免除以 0） */
	const maxAbs = Math.max(1, ...measured.map((point) => Math.abs(point.deltaTokens ?? 0)));
	/** 柱宽（限制最大值并留出间距） */
	const width = Math.max(0.6, Math.min(6, (VIEW_WIDTH - 4) / measured.length - BAR_GAP));
	/** 起始横坐标 */
	const startX = (VIEW_WIDTH - (width + BAR_GAP) * measured.length + BAR_GAP) / 2;
	return measured.map((point, index) => {
		/** 增量值 */
		const delta = point.deltaTokens ?? 0;
		/** 柱高（至少 0.6 可见） */
		const height = Math.max(0.6, (Math.abs(delta) / maxAbs) * (DELTA_BASELINE - 2));
		return {
			key: `${point.turn}:${point.step}`,
			x: startX + index * (width + BAR_GAP),
			y: delta < 0 ? DELTA_BASELINE : DELTA_BASELINE - height,
			width,
			height,
			className: delta < 0 ? 'ref-session-overview-bar is-negative' : 'ref-session-overview-bar is-positive',
			compaction: false,
		};
	});
}

/** 构造时间线总量柱参数（自底向上），并标记压缩点 */
function buildTotalBars(points: readonly SessionContextTimelinePoint[]): ChartBar[] {
	/** 参与绘制的总量点 */
	const measured = points.filter((point) => point.promptTokens !== null);
	if (measured.length === 0) {
		return [];
	}
	/** 最大提示词总量（避免除以 0） */
	const maxPrompt = Math.max(1, ...measured.map((point) => point.promptTokens ?? 0));
	/** 柱宽（限制最大值并留出间距） */
	const width = Math.max(0.6, Math.min(6, (VIEW_WIDTH - 4) / measured.length - BAR_GAP));
	/** 起始横坐标 */
	const startX = (VIEW_WIDTH - (width + BAR_GAP) * measured.length + BAR_GAP) / 2;
	return measured.map((point, index) => {
		/** 柱高（至少 0.6 可见） */
		const height = Math.max(0.6, ((point.promptTokens ?? 0) / maxPrompt) * (VIEW_HEIGHT - 4));
		return {
			key: `${point.turn}:${point.step}`,
			x: startX + index * (width + BAR_GAP),
			y: VIEW_HEIGHT - height,
			width,
			height,
			className: 'ref-session-overview-bar is-total',
			compaction: point.compaction !== undefined,
		};
	});
}

/** 图表分区：空数据显示空态，否则输出无障碍可读的 SVG 柱状图。 */
export function SessionOverviewChartSection({ t, mode, points }: SessionOverviewChartSectionProps) {
	/** 当前模式下的柱子列表 */
	const bars = mode === 'delta' ? buildDeltaBars(points) : buildTotalBars(points);
	if (bars.length === 0) {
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
	return (
		<div className="ref-session-overview-chart-wrap">
			<svg
				className="ref-session-overview-chart"
				viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
				preserveAspectRatio="none"
				role="img"
				aria-label={ariaLabel}
			>
				{bars.map((bar) => (
					<g key={bar.key}>
						<rect
							className={bar.className}
							x={bar.x}
							y={bar.y}
							width={bar.width}
							height={bar.height}
							rx={0.6}
						/>
						{bar.compaction ? (
							<circle
								className="ref-session-overview-compaction-dot"
								cx={bar.x + bar.width / 2}
								cy={Math.max(1.5, bar.y - 2.5)}
								r={1.4}
							/>
						) : null}
					</g>
				))}
			</svg>
		</div>
	);
}
