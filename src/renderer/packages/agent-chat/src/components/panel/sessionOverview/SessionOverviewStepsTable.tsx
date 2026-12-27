/** 会话总览步骤明细表：图表选中的步骤与表行双向高亮。 */
import { useCallback } from 'react';
import type { TFunction } from '../../../i18n';
import type { SessionOverviewStepView } from '../../../utils/sessionOverviewDiagnostics';
import {
	formatRatioPercent,
	formatSessionTime,
	formatSignedTokens,
	formatTokenValue,
} from '../../../utils/sessionOverviewFormat';

/** 步骤明细表入参 */
export interface SessionOverviewStepsTableProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 步骤行 */
	readonly steps: readonly SessionOverviewStepView[];
	/** 当前激活步骤 key */
	readonly activeKey?: string | null;
	/** 激活步骤变化回调 */
	readonly onActiveKeyChange?: (key: string | null) => void;
}

/** 单行入参 */
interface StepRowProps {
	/** 翻译函数 */
	readonly t: TFunction;
	/** 步骤 */
	readonly step: SessionOverviewStepView;
	/** 是否激活 */
	readonly active: boolean;
	/** 激活回调 */
	readonly onActivate: (key: string) => void;
	/** 清除回调 */
	readonly onClear: (key: string) => void;
}

/** 单行组件：隔离鼠标与焦点事件 */
function SessionOverviewStepRow({ t, step, active, onActivate, onClear }: StepRowProps) {
	/** 鼠标进入 */
	const handleMouseEnter = useCallback(() => {
		onActivate(step.key);
	}, [onActivate, step.key]);
	/** 鼠标离开 */
	const handleMouseLeave = useCallback(() => {
		onClear(step.key);
	}, [onClear, step.key]);
	/** 获得焦点 */
	const handleFocus = useCallback(() => {
		onActivate(step.key);
	}, [onActivate, step.key]);
	/** 失去焦点 */
	const handleBlur = useCallback(() => {
		onClear(step.key);
	}, [onClear, step.key]);
	const compaction = step.compaction;
	return (
		<tr
			className={`ref-session-overview-step-row ${active ? 'is-active' : ''}`}
			tabIndex={0}
			data-step-key={step.key}
			onMouseEnter={handleMouseEnter}
			onMouseLeave={handleMouseLeave}
			onFocus={handleFocus}
			onBlur={handleBlur}
		>
			<td className="ref-session-overview-step-cell is-step">
				{t('agent.sessionOverview.stepLabel', { turn: step.turn, step: step.step })}
			</td>
			<td>{formatSessionTime(step.startedAt ?? step.measuredAt)}</td>
			<td>
				<span title={`${formatTokenValue(step.promptTokens)} tokens`}>
					{formatTokenValue(step.promptTokens)}
				</span>
				<span className="ref-session-overview-step-sub">
					{formatRatioPercent(step.occupancyPercent !== null ? step.occupancyPercent / 100 : null)}
				</span>
			</td>
			<td className={step.deltaTokens !== null && step.deltaTokens < 0 ? 'is-negative' : ''}>
				{step.deltaTokens === null
					? t('agent.sessionOverview.tooltip.firstStep')
					: `${formatSignedTokens(step.deltaTokens)} tokens`}
			</td>
			<td>
				<div className="ref-session-overview-step-composition">
					<span>
						{t('agent.sessionOverview.tooltip.inputTokens')} {formatTokenValue(step.usage.inputTokens)}
					</span>
					<span>
						{t('agent.sessionOverview.tooltip.cacheReadTokens')} {formatTokenValue(step.usage.cacheReadTokens)}
					</span>
					<span>
						{t('agent.sessionOverview.tooltip.cacheWriteTokens')} {formatTokenValue(step.usage.cacheWriteTokens)}
					</span>
				</div>
			</td>
			<td>
				<span>{`${t('agent.sessionOverview.tooltip.outputTokens')} ${formatTokenValue(step.usage.outputTokens)}`}</span>
				{step.usage.reasoningTokens !== null ? (
					<span className="ref-session-overview-step-sub">
						{`${t('agent.sessionOverview.tooltip.reasoningTokens')} ${formatTokenValue(step.usage.reasoningTokens)}`}
					</span>
				) : null}
			</td>
			<td>
				{compaction
					? t('agent.sessionOverview.steps.compactionPair', {
							before: formatTokenValue(compaction.beforeTokens),
							after: formatTokenValue(compaction.afterTokens),
						})
					: '—'}
			</td>
		</tr>
	);
}

/** 步骤明细表组件 */
export function SessionOverviewStepsTable({
	t,
	steps,
	activeKey = null,
	onActiveKeyChange,
}: SessionOverviewStepsTableProps) {
	/** 激活行 */
	const handleActivate = useCallback(
		(key: string) => {
			onActiveKeyChange?.(key);
		},
		[onActiveKeyChange],
	);
	/** 清除激活（仅当离开的是当前激活行） */
	const handleClear = useCallback(
		(key: string) => {
			if (activeKey === key) {
				onActiveKeyChange?.(null);
			}
		},
		[activeKey, onActiveKeyChange],
	);
	if (steps.length === 0) {
		return <div className="ref-session-overview-empty">{t('agent.sessionOverview.steps.empty')}</div>;
	}
	return (
		<div className="ref-session-overview-steps-scroll">
			<table className="ref-session-overview-steps-table">
				<caption className="ref-session-overview-sr-only">
					{t('agent.sessionOverview.steps.title')}
				</caption>
				<thead>
					<tr>
						<th scope="col">{t('agent.sessionOverview.steps.col.step')}</th>
						<th scope="col">{t('agent.sessionOverview.steps.col.time')}</th>
						<th scope="col">{t('agent.sessionOverview.steps.col.prompt')}</th>
						<th scope="col">{t('agent.sessionOverview.steps.col.delta')}</th>
						<th scope="col">{t('agent.sessionOverview.steps.col.composition')}</th>
						<th scope="col">{t('agent.sessionOverview.steps.col.output')}</th>
						<th scope="col">{t('agent.sessionOverview.steps.col.compaction')}</th>
					</tr>
				</thead>
				<tbody>
					{steps.map((step) => (
						<SessionOverviewStepRow
							key={step.key}
							t={t}
							step={step}
							active={activeKey === step.key}
							onActivate={handleActivate}
							onClear={handleClear}
						/>
					))}
				</tbody>
			</table>
		</div>
	);
}
