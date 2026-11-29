/**
 * 触发页：环境里有什么事件、去了哪里
 */
import React, { useCallback, useMemo, useState } from 'react';
import { HarnessSection } from '../components/HarnessSection';
import { FilterPills, type PillOption } from '../components/FilterPills';
import { ThreadLine } from '../components/ThreadLine';
import { DisclosureRow } from '../components/DisclosureRow';
import { ConfirmButton } from '../components/ConfirmButton';
import { useSuperAgentPoll } from '../hooks/useSuperAgentPoll';
import { useSuperAgentAction } from '../hooks/useSuperAgentAction';
import { THREAD_FILTERS, type ThreadFilter } from '../../../../../../../shared/ide/superagent/constants';

/** Thread 筛选中文标签 */
const FILTER_LABEL: Record<ThreadFilter, string> = {
	subscribed: '已订阅',
	evaluating: '评估中',
	recent: '24h 新触发',
	all: '全部',
};

/**
 * 触发页 Props
 */
export interface TriggerPageProps {
	/** 首帧预展开的 Thread 键（IDE → Harness 携带 threadId 时直接展开详情） */
	initialThreadKey?: string;
}

/**
 * 触发页组件。
 */
export const TriggerPage: React.FC<TriggerPageProps> = ({ initialThreadKey }) => {
	/** 当前筛选 */
	const [filter, setFilter] = useState<ThreadFilter>('subscribed');
	/** 当前展开的 Thread 键（跳转意图优先） */
	const [openKey, setOpenKey] = useState<string | undefined>(initialThreadKey);

	/** Thread 列表（按筛选轮询） */
	const { data, loading, error } = useSuperAgentPoll('GET threads', {
		call: { query: { filter, limit: 50 } },
	});
	/** Thread 详情（仅展开时拉取） */
	const { data: detail } = useSuperAgentPoll('GET threads/:key', {
		call: { params: { key: openKey ?? '' } },
		enabled: Boolean(openKey),
	});
	/** 重新评估 Trigger */
	const [requeueState, requeue] = useSuperAgentAction('POST triggers/:id/requeue');
	/** 取消整条 Thread 订阅 */
	const [, unsubscribe] = useSuperAgentAction('POST threads/:key/unsubscribe');

	/** 筛选选项 */
	const pillOptions = useMemo<PillOption<ThreadFilter>[]>(
		() => THREAD_FILTERS.map((value) => ({ value, label: FILTER_LABEL[value] })),
		[],
	);

	/** 切换筛选并清空展开 */
	const handleFilter = useCallback((next: ThreadFilter) => {
		setFilter(next);
		setOpenKey(undefined);
	}, []);

	/** 展开 / 收起 Thread */
	const handleOpen = useCallback((threadKey: string) => {
		setOpenKey((prev) => (prev === threadKey ? undefined : threadKey));
	}, []);

	/** 重新评估 */
	const handleRequeue = useCallback(
		(triggerId: string) => {
			void requeue({ params: { id: triggerId } });
		},
		[requeue],
	);

	/** 取消订阅（破坏性：解绑整条 Thread 上的全部订阅） */
	const handleUnsubscribe = useCallback(async (): Promise<void> => {
		if (openKey) {
			await unsubscribe({ params: { key: openKey } });
		}
	}, [openKey, unsubscribe]);

	/** 错误提示 */
	const errorText = error
		? error.kind === 'unreachable'
			? '后端服务不可达，请确认已启动'
			: `读取失败：${error.message}`
		: undefined;

	return (
		<>
			<FilterPills
				options={pillOptions}
				value={filter}
				onChange={handleFilter}
				ariaLabel="Thread 筛选"
			/>

			<HarnessSection
				title="Thread 列表"
				desc="每行给状态、标题、触达的工单、轮询错误与时间；点击展开详情。"
				source="GET /ai/superagent/threads"
			>
				{errorText ? (
					<div className="harness-empty">{errorText}</div>
				) : data && data.items.length > 0 ? (
					<div className="harness-list">
						{data.items.map((thread) => (
							<ThreadLine key={thread.key} thread={thread} onOpen={handleOpen} />
						))}
					</div>
				) : (
					<div className="harness-empty">{loading ? '读取中…' : '该筛选下暂无 Thread'}</div>
				)}
			</HarnessSection>

			{openKey ? (
				<HarnessSection
					title="Thread 详情"
					desc="Trigger 最新优先，标出去向；下方给关联 Decision。"
					source="GET /ai/superagent/threads/:key"
				>
					{detail ? (
						<>
							<div className="harness-threaddetail-meta">
								<span className="harness-chip">{detail.label}</span>
								<span className="harness-muted">最近 {detail.lastAt}</span>
								<ConfirmButton
									label="取消整条订阅"
									confirmText="解绑该 Thread 上的全部订阅，确定？"
									tone="danger"
									onConfirm={handleUnsubscribe}
								/>
							</div>
							{requeueState.error ? (
								<div className="harness-note is-error">{requeueState.error.message}</div>
							) : null}
							<div className="harness-list">
								{detail.triggers.map((trigger) => (
									<div key={trigger.id} className="harness-triggerrow">
										<div className="harness-triggerrow-main">
											<span className={trigger.human ? 'harness-chip' : 'harness-chip is-muted'}>
												{trigger.human ? '人' : '机器'}
											</span>
											<span className="harness-kv-value">{trigger.preview}</span>
											<span className="harness-ticketline-time">{trigger.at}</span>
										</div>
										<div className="harness-triggerrow-meta">
											{trigger.disposition.filtered ? (
												<span className="harness-note is-error">
													已过滤：{trigger.disposition.filtered.code}
												</span>
											) : null}
											{trigger.disposition.fanout.length > 0 ? (
												<span className="harness-muted">
													扇出 {trigger.disposition.fanout.length} 张工单
												</span>
											) : null}
											{trigger.disposition.context?.length ? (
												<span className="harness-muted">
													仅上下文 {trigger.disposition.context.length}
												</span>
											) : null}
											{trigger.handback ? (
												<span className="harness-note">已交回：{trigger.handback.reason}</span>
											) : null}
											<button
												type="button"
												className="harness-textbtn"
												onClick={() => handleRequeue(trigger.id)}
												disabled={requeueState.busy}
											>
												重新评估
											</button>
										</div>
									</div>
								))}
							</div>
							<DisclosureRow title="关联 Decision" summary={`${detail.decisions.length} 条`}>
								{detail.decisions.length === 0 ? (
									<span className="harness-muted">暂无关联决定</span>
								) : (
									detail.decisions.map((decision) => (
										<div key={decision.id} className="harness-kv">
											<span className="harness-chip">{decision.kind}</span>
											<span className="harness-kv-value">{decision.reason}</span>
											<span className="harness-muted">{decision.at}</span>
										</div>
									))
								)}
							</DisclosureRow>
						</>
					) : (
						<div className="harness-empty">读取中…</div>
					)}
				</HarnessSection>
			) : null}
		</>
	);
};
