/**
 * 概览页：只做汇总与跳转（问题区 / 需要人行动 / 24h 漏斗 / 执行器负载）
 */
import React, { useCallback } from 'react';
import { HarnessSection } from '../components/HarnessSection';
import { TicketLine } from '../components/TicketLine';
import { useSuperAgentPoll } from '../hooks/useSuperAgentPoll';
import { useSuperAgentAction } from '../hooks/useSuperAgentAction';
import type { ProblemKind } from '../../../../../../../shared/ide/superagent/dto';

/** 概览页 Props */
export interface OverviewPageProps {
	/** 跳转到执行页 */
	onGoExecution?: () => void;
	/** 跳转到触发页 */
	onGoTrigger?: () => void;
	/** 跳转到来源页 */
	onGoSource?: () => void;
	/** 跳转到设置页 */
	onGoSettings?: () => void;
}

/** 问题种类 → 可读标题与跳转目标 */
const PROBLEM_META: Record<ProblemKind, { title: string; target: 'source' | 'settings' | 'trigger' | 'execution' }> = {
	setup: { title: '安装/配置未完成', target: 'settings' },
	'no-source': { title: '没有启用的来源', target: 'source' },
	'no-allowed': { title: '白名单为空，永远不会建单', target: 'settings' },
	'source-error': { title: '来源健康报错', target: 'source' },
	'executor-paused': { title: '处理已暂停', target: 'execution' },
	'runtime-error': { title: '运行时组件报错', target: 'settings' },
	'eval-overdue': { title: '评估已超期', target: 'trigger' },
	'eval-unavailable': { title: '评估未得到有效判定', target: 'trigger' },
	outgoing: { title: '外发消息连续失败', target: 'source' },
};

/**
 * 概览页组件（每块只有数字与链接，不做明细列表）。
 */
export const OverviewPage: React.FC<OverviewPageProps> = ({
	onGoExecution,
	onGoTrigger,
	onGoSource,
	onGoSettings,
}) => {
	/** 概览数据（5 秒轮询） */
	const { data, loading, error } = useSuperAgentPoll('GET overview');
	/** 恢复处理动作 */
	const [pauseState, setPaused] = useSuperAgentAction('POST executor/pause');
	/** 重试工单动作 */
	const [retryState, retryTicket] = useSuperAgentAction('POST tickets/:id/retry');
	/** 停止工单动作（loading 由 ConfirmButton 按 Promise 收敛） */
	const [, stopTicket] = useSuperAgentAction('POST tickets/:id/stop');

	/** 按问题目标分派跳转 */
	const goTarget = useCallback(
		(target: 'source' | 'settings' | 'trigger' | 'execution') => {
			if (target === 'source') return onGoSource;
			if (target === 'trigger') return onGoTrigger;
			if (target === 'execution') return onGoExecution;
			return onGoSettings;
		},
		[onGoSource, onGoTrigger, onGoExecution, onGoSettings],
	);

	/** 恢复处理（仅暂停态可点） */
	const handleResume = useCallback(() => {
		void setPaused({ body: { paused: false } });
	}, [setPaused]);

	/** 停止工单 */
	const handleStop = useCallback(
		async (ticketId: string): Promise<void> => {
			await stopTicket({ params: { id: ticketId }, body: { reason: 'stopped from overview' } });
		},
		[stopTicket],
	);

	/** 重试工单 */
	const handleRetry = useCallback(
		async (ticketId: string): Promise<void> => {
			await retryTicket({ params: { id: ticketId } });
		},
		[retryTicket],
	);

	/** 点击工单标题（跳到执行页） */
	const handleOpenTicket = useCallback(() => {
		onGoExecution?.();
	}, [onGoExecution]);

	/** 统一的加载与错误提示 */
	const statusLine = loading
		? '正在读取概览…'
		: error
			? error.kind === 'unreachable'
				? '后端服务不可达，请确认已启动'
				: `读取失败：${error.message}`
			: undefined;

	/** 各区块在无数据时的统一提示：错误态明确标注不可用，不伪装成「暂无数据」 */
	const emptyText = error ? '数据不可用（原因见上方提示）' : loading ? '读取中…' : '暂无数据';

	return (
		<>
			{statusLine ? (
				<HarnessSection
					title={error ? '读取异常' : '读取中'}
					desc={statusLine}
					source="GET /ai/superagent/overview"
				/>
			) : null}

			{/* ① 问题区：无问题整块不渲染 */}
			{data && data.problems.length > 0 ? (
				<HarnessSection
					title="问题区"
					desc="每项都可点击去修复它；健康状态不占位置。"
					source="GET /ai/superagent/overview → problems"
				>
					<div className="harness-list">
						{data.problems.map((problem, index) => {
							const meta = PROBLEM_META[problem.kind];
							const onGo = goTarget(meta.target);
							return (
								<div key={`${problem.kind}-${problem.refId ?? index}`} className="harness-problemrow">
									<button type="button" className="harness-problemrow-title" onClick={onGo}>
										{problem.title ?? meta.title}
									</button>
									{problem.detail ? <span className="harness-note is-error">{problem.detail}</span> : null}
									{problem.kind === 'executor-paused' ? (
										<button
											type="button"
											className="harness-textbtn"
											onClick={handleResume}
											disabled={pauseState.busy}
										>
											{pauseState.busy ? '恢复中…' : '恢复处理'}
										</button>
									) : null}
								</div>
							);
						})}
					</div>
				</HarnessSection>
			) : null}

			{/* ② 需要人行动的工单 */}
			<HarnessSection
				title="需要你行动"
				desc="只收需要人介入的工单，行内直接给动作。"
				source="GET /ai/superagent/overview → person"
			>
				{error ? (
					<div className="harness-empty">{emptyText}</div>
				) : data && data.person.length > 0 ? (
					<div className="harness-list">
						{data.person.map((ticket) => (
							<TicketLine
								key={ticket.id}
								ticket={ticket}
								onOpen={handleOpenTicket}
								onStop={handleStop}
								onRetry={handleRetry}
								onRetryBusy={retryState.busy}
							/>
						))}
					</div>
				) : (
					<div className="harness-empty">{emptyText}</div>
				)}
			</HarnessSection>

			{/* ③ 24 小时漏斗 */}
			<HarnessSection
				title="24 小时漏斗"
				desc="收到 → 被过滤 → 进入领域 → 已判定 → 接单；另列评估中与丢弃。"
				source="GET /ai/superagent/overview → flow"
			>
				{data ? (
					<div className="harness-funnel">
						{(
							[
								['收到', data.flow.received, onGoTrigger],
								['被过滤', data.flow.filtered, onGoTrigger],
								['进入领域', data.flow.triggers, onGoTrigger],
								['已判定', data.flow.judged, onGoTrigger],
								['接单', data.flow.accepted, onGoExecution],
							] as const
						).map(([label, value, onGo]) => (
							<button key={label} type="button" className="harness-funnel-item" onClick={onGo}>
								<span className="harness-funnel-value">{value}</span>
								<span className="harness-funnel-label">{label}</span>
							</button>
						))}
						<div className="harness-funnel-extra">
							<span>评估中 {data.flow.evaluating}</span>
							<span>丢弃 {data.flow.dropped}</span>
						</div>
					</div>
				) : (
					<div className="harness-empty">{emptyText}</div>
				)}
			</HarnessSection>

			{/* ④ 执行器负载（只展示，无交互） */}
			<HarnessSection
				title="执行器负载"
				desc="正在跑由执行器自报槽位，排队中按工单阶段派生。"
				source="GET /ai/superagent/overview → executor"
			>
				{data ? (
					<div className="harness-load">
						<span>
							<b>{data.executor.running}</b> / {data.executor.maxWorkers} 正在跑
						</span>
						<span>
							<b>{data.executor.queued}</b> 排队
						</span>
						<span>
							<b>{data.executor.idle}</b> 空闲槽
						</span>
					</div>
				) : (
					<div className="harness-empty">{emptyText}</div>
				)}
			</HarnessSection>
		</>
	);
};
