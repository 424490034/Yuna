/**
 * 评估页：系统是怎么判的、为什么
 */
import React, { useCallback, useMemo, useState } from 'react';
import { HarnessSection } from '../components/HarnessSection';
import { FilterPills, type PillOption } from '../components/FilterPills';
import { DecisionLine } from '../components/DecisionLine';
import { useSuperAgentPoll } from '../hooks/useSuperAgentPoll';
import { useSuperAgentAction } from '../hooks/useSuperAgentAction';
import { DECISION_KINDS } from '../../../../../../../shared/ide/superagent/constants';
import type { DecisionKind } from '../../../../../../../shared/ide/superagent/dto';

/** 决策筛选键（'all' 表示全部） */
type DecisionFilter = DecisionKind | 'all';

/** 决策筛选中文标签 */
const FILTER_LABEL: Record<DecisionFilter, string> = {
	all: '全部',
	accept: '工作',
	ignore: '忽略',
	stop: '停止',
	unavailable: '不可用',
};

/**
 * 评估页组件。
 */
export const EvalPage: React.FC = () => {
	/** 当前筛选 */
	const [filter, setFilter] = useState<DecisionFilter>('all');
	/** 是否只显示最近一天 */
	const [recentOnly, setRecentOnly] = useState(true);

	/** 全局状态（判断是否暂停） */
	const { data: state } = useSuperAgentPoll('GET state');
	/** 决策列表（按筛选轮询） */
	const { data, loading, error } = useSuperAgentPoll('GET decisions', {
		call: {
			query: {
				limit: 50,
				...(filter === 'all' ? {} : { kind: filter }),
				...(recentOnly ? { window: '24h' as const } : {}),
			},
		},
	});
	/** 概览（取「评估未判定」问题，携带触发 id） */
	const { data: overview } = useSuperAgentPoll('GET overview');
	/** 重新评估 */
	const [requeueState, requeue] = useSuperAgentAction('POST triggers/:id/requeue');
	/** 忽略不可用决定 */
	const [dismissState, dismiss] = useSuperAgentAction('POST decisions/:id/dismiss');
	/** 恢复处理 */
	const [pauseState, setPaused] = useSuperAgentAction('POST executor/pause');

	/** 筛选选项 */
	const pillOptions = useMemo<PillOption<DecisionFilter>[]>(
		() => [
			{ value: 'all', label: FILTER_LABEL.all },
			...DECISION_KINDS.map((value) => ({ value, label: FILTER_LABEL[value] })),
		],
		[],
	);

	/** 无有效判定的触发项（来自概览问题清单） */
	const unavailableTriggers = useMemo(
		() => (overview?.problems ?? []).filter((problem) => problem.kind === 'eval-unavailable'),
		[overview],
	);

	/** 切换筛选 */
	const handleFilter = useCallback((next: DecisionFilter) => {
		setFilter(next);
	}, []);

	/** 切换时间窗 */
	const handleToggleRecent = useCallback(() => {
		setRecentOnly((prev) => !prev);
	}, []);

	/** 重新评估（用问题项携带的触发 id） */
	const handleRequeue = useCallback(
		(triggerId: string) => {
			void requeue({ params: { id: triggerId } });
		},
		[requeue],
	);

	/** 忽略 */
	const handleDismiss = useCallback(
		(decisionId: string) => {
			void dismiss({ params: { id: decisionId } });
		},
		[dismiss],
	);

	/** 恢复处理 */
	const handleResume = useCallback(() => {
		void setPaused({ body: { paused: false } });
	}, [setPaused]);

	/** 错误提示 */
	const errorText = error
		? error.kind === 'unreachable'
			? '后端服务不可达，请确认已启动'
			: `读取失败：${error.message}`
		: undefined;

	return (
		<>
			{/* ① 暂停横幅（仅暂停时出现） */}
			{state?.paused ? (
				<HarnessSection
					title="处理已暂停"
					desc="暂停期间评估不会推进，恢复后继续。"
					source="GET /ai/superagent/state → paused"
				>
					<button
						type="button"
						className="harness-textbtn"
						onClick={handleResume}
						disabled={pauseState.busy}
					>
						{pauseState.busy ? '恢复中…' : '恢复处理'}
					</button>
				</HarnessSection>
			) : null}

			{/* ② 筛选 */}
			<div className="harness-filterbar">
				<FilterPills
					options={pillOptions}
					value={filter}
					onChange={handleFilter}
					ariaLabel="决定筛选"
				/>
				<button
					type="button"
					className={recentOnly ? 'harness-pill is-active' : 'harness-pill'}
					onClick={handleToggleRecent}
					aria-pressed={recentOnly}
				>
					仅最近一天
				</button>
			</div>

			{/* ③ 决定列表 */}
			<HarnessSection
				title="Decision 列表"
				desc="每条给决策标记、理由、命中规则；逐规则审计默认折叠。unavailable 可忽略。"
				source="GET /ai/superagent/decisions"
			>
				{errorText ? (
					<div className="harness-empty">{errorText}</div>
				) : data && data.items.length > 0 ? (
					<div className="harness-list">
						{data.items.map((decision) => (
							<DecisionLine key={decision.id} decision={decision} onDismiss={handleDismiss} />
						))}
					</div>
				) : (
					<div className="harness-empty">{loading ? '读取中…' : '该筛选下暂无决定'}</div>
				)}
				{dismissState.error ? (
					<div className="harness-note is-error">{dismissState.error.message}</div>
				) : null}
			</HarnessSection>

			{/* ④ 无有效判定的触发（可重新评估 / 忽略） */}
			<HarnessSection
				title="无有效判定的 Trigger"
				desc="unavailable 是「没判成」，需要人决定重新评估还是忽略；ignore 是正常结论，不在此列。"
				source="GET /ai/superagent/overview → problems(eval-unavailable)"
			>
				{unavailableTriggers.length > 0 ? (
					<div className="harness-list">
						{unavailableTriggers.map((problem, index) => (
							<div key={problem.refId ?? `unavailable-${index}`} className="harness-problemrow">
								<span className="harness-kv-value">{problem.title ?? problem.threadKey ?? '未判定'}</span>
								{problem.detail ? <span className="harness-note">{problem.detail}</span> : null}
								{problem.refId ? (
									<button
										type="button"
										className="harness-textbtn"
										onClick={() => handleRequeue(problem.refId ?? '')}
										disabled={requeueState.busy}
									>
										重新评估
									</button>
								) : null}
							</div>
						))}
					</div>
				) : (
					<div className="harness-empty">没有悬而未决的判定</div>
				)}
				{requeueState.error ? (
					<div className="harness-note is-error">{requeueState.error.message}</div>
				) : null}
			</HarnessSection>
		</>
	);
};
