/**
 * 执行页（核心页）：状态头 + 阶段筛选 + 工单列表 + 工单详情
 */
import React, { useCallback, useMemo, useState } from 'react';
import { HarnessSection } from '../components/HarnessSection';
import { FilterPills, type PillOption } from '../components/FilterPills';
import { TicketLine } from '../components/TicketLine';
import { TicketDetail } from '../components/TicketDetail';
import { ConfirmButton } from '../components/ConfirmButton';
import { useSuperAgentPoll } from '../hooks/useSuperAgentPoll';
import { useSuperAgentAction } from '../hooks/useSuperAgentAction';
import { TICKET_FILTERS, type TicketFilter } from '../../../../../../../shared/ide/superagent/constants';

/** 阶段筛选中文标签 */
const FILTER_LABEL: Record<TicketFilter, string> = {
	open: '全部打开的',
	person: '需要人行动',
	working: '进行中',
	idle: '等触发',
	ended: '已结束',
};

/** 执行页 Props */
export interface ExecutionPageProps {
	/** 打开工单所属会话（Harness → IDE 互跳） */
	onOpenThread?: (threadId: string) => void;
	/** 首帧预选工单（IDE → Harness 携带 taskId 时直接展开详情） */
	initialTicketId?: string;
}

/**
 * 执行页组件。
 */
export const ExecutionPage: React.FC<ExecutionPageProps> = ({ onOpenThread, initialTicketId }) => {
	/** 当前阶段筛选 */
	const [filter, setFilter] = useState<TicketFilter>('open');
	/** 当前选中的工单 id（跳转意图优先） */
	const [selectedId, setSelectedId] = useState<string | undefined>(initialTicketId);

	/** 全局状态（含暂停与负载） */
	const { data: state, error: stateError } = useSuperAgentPoll('GET state');
	/** 工单列表（按筛选轮询） */
	const { data: list, loading, error } = useSuperAgentPoll('GET tickets', {
		call: { query: { stage: filter, limit: 50 } },
	});
	/** 工单详情（仅选中时拉取） */
	const { data: detail } = useSuperAgentPoll('GET tickets/:id', {
		call: { params: { id: selectedId ?? '' } },
		enabled: Boolean(selectedId),
	});

	/** 暂停 / 恢复处理 */
	const [pauseState, setPaused] = useSuperAgentAction('POST executor/pause');
	/** 重试工单 */
	const [retryState, retryTicket] = useSuperAgentAction('POST tickets/:id/retry');
	/** 停止工单 */
	const [stopState, stopTicket] = useSuperAgentAction('POST tickets/:id/stop');

	/** 筛选 Pills 选项 */
	const pillOptions = useMemo<PillOption<TicketFilter>[]>(
		() => TICKET_FILTERS.map((value) => ({ value, label: FILTER_LABEL[value] })),
		[],
	);

	/** 切换筛选时清空选中 */
	const handleFilter = useCallback((next: TicketFilter) => {
		setFilter(next);
		setSelectedId(undefined);
	}, []);

	/** 打开详情 */
	const handleOpen = useCallback((ticketId: string) => {
		setSelectedId(ticketId);
	}, []);

	/** 关闭详情 */
	const handleCloseDetail = useCallback(() => {
		setSelectedId(undefined);
	}, []);

	/** 暂停处理（破坏性：需二次确认） */
	const handlePause = useCallback(async (): Promise<void> => {
		await setPaused({ body: { paused: true } });
	}, [setPaused]);

	/** 恢复处理 */
	const handleResume = useCallback(async (): Promise<void> => {
		await setPaused({ body: { paused: false } });
	}, [setPaused]);

	/** 重试 */
	const handleRetry = useCallback(
		async (ticketId: string): Promise<void> => {
			await retryTicket({ params: { id: ticketId } });
		},
		[retryTicket],
	);

	/** 停止 */
	const handleStop = useCallback(
		async (ticketId: string): Promise<void> => {
			await stopTicket({ params: { id: ticketId }, body: { reason: 'stopped from execution' } });
		},
		[stopTicket],
	);

	/** 状态头文案 */
	const statusText = stateError
		? '状态不可读'
		: state
			? state.paused
				? '处理已暂停'
				: '运行中'
			: '读取中…';

	return (
		<>
			{/* ① 状态头 */}
			<HarnessSection
				title="执行器"
				desc={`状态：${statusText}。破坏性动作需二次确认，按钮在执行期间保持 loading。`}
				source="GET /ai/superagent/state、POST /ai/superagent/executor/pause"
			>
				<div className="harness-stathead">
					{state ? (
						<span className="harness-load">
							<span>
								<b>{state.executor.running}</b> / {state.executor.maxWorkers} 正在跑
							</span>
							<span>
								<b>{state.executor.queued}</b> 排队
							</span>
							<span>
								<b>{state.personCount}</b> 需你处理
							</span>
						</span>
					) : (
						<span className="harness-muted">{statusText}</span>
					)}
					{!state ? null : state.paused ? (
						<button
							type="button"
							className="harness-send"
							onClick={handleResume}
							disabled={pauseState.busy}
						>
							{pauseState.busy ? '执行中…' : '恢复处理'}
						</button>
					) : (
						<ConfirmButton
							label="暂停处理"
							confirmText="暂停后不再派发与发送，确定？"
							tone="danger"
							onConfirm={handlePause}
						/>
					)}
				</div>
				{pauseState.error ? <div className="harness-note is-error">{pauseState.error.message}</div> : null}
			</HarnessSection>

			{/* ② 阶段筛选 */}
			<FilterPills
				options={pillOptions}
				value={filter}
				onChange={handleFilter}
				ariaLabel="工单阶段筛选"
			/>

			{/* ③ 工单列表 */}
			<HarnessSection
				title={`工单列表 · ${FILTER_LABEL[filter]}`}
				desc="每行统一三行高度，动作容器恒在，保证可扫读。"
				source="GET /ai/superagent/tickets?stage="
			>
				{error ? (
					<div className="harness-empty">
						{error.kind === 'unreachable' ? '后端服务不可达，请确认已启动' : `读取失败：${error.message}`}
					</div>
				) : list && list.items.length > 0 ? (
					<div className="harness-list">
						{list.items.map((ticket) => (
							<TicketLine
								key={ticket.id}
								ticket={ticket}
								onOpen={handleOpen}
								onRetry={handleRetry}
								onStop={handleStop}
								onRetryBusy={retryState.busy}
								onOpenSession={onOpenThread}
							/>
						))}
					</div>
				) : (
					<div className="harness-empty">{loading ? '读取中…' : '该阶段暂无工单'}</div>
				)}
				{retryState.error ? <div className="harness-note is-error">{retryState.error.message}</div> : null}
				{stopState.error ? <div className="harness-note is-error">{stopState.error.message}</div> : null}
			</HarnessSection>

			{/* ④ 工单详情 */}
			{selectedId ? (
				<HarnessSection
					title="工单详情"
					desc="顺序固定：立即动作 → 发起 Trigger → Decision → 授权 → Input → 订阅 → 派工历史。"
					source="GET /ai/superagent/tickets/:id"
				>
					{detail ? (
						<TicketDetail
							detail={detail}
							onClose={handleCloseDetail}
							onRetry={handleRetry}
							onStop={handleStop}
							onOpenThread={onOpenThread}
						/>
					) : (
						<div className="harness-empty">读取中…</div>
					)}
				</HarnessSection>
			) : null}
		</>
	);
};
