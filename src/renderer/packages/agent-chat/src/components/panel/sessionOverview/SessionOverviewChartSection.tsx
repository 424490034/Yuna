/** 会话总览图表分区：增量与时间线共用的交互式柱状图入口。 */
import type { TFunction } from '../../../i18n';
import type { SessionContextTimelinePoint } from '../../../utils/sessionContextTimeline';
import { SessionOverviewChart } from './SessionOverviewChart';

/** 图表分区入参 */
export interface SessionOverviewChartSectionProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** delta 渲染每步增量（含负值）；total 渲染每步提示词总量 */
	readonly mode: 'delta' | 'total';
	/** 时间线数据点 */
	readonly points: readonly SessionContextTimelinePoint[];
	/** 紧凑侧栏或完整抽屉变体 */
	readonly variant?: 'compact' | 'full';
	/** 当前窗口上限 */
	readonly windowTokens?: number | null;
	/** 受控激活键 */
	readonly activeKey?: string | null;
	/** 激活项变化回调 */
	readonly onActiveKeyChange?: (key: string | null) => void;
}

/** 图表分区：无数据空态，有数据时渲染交互式柱状图。 */
export function SessionOverviewChartSection({
	t,
	mode,
	points,
	variant = 'compact',
	windowTokens = null,
	activeKey,
	onActiveKeyChange,
}: SessionOverviewChartSectionProps) {
	return (
		<SessionOverviewChart
			t={t}
			mode={mode}
			points={points}
			variant={variant}
			windowTokens={windowTokens}
			activeKey={activeKey}
			onActiveKeyChange={onActiveKeyChange}
		/>
	);
}
