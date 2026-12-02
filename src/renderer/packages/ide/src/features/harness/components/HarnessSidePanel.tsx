/**
 * 首页态势栏：需要行动的工单 / 系统健康 / 执行器负载三块摘要
 * 与概览页同源（GET overview），只给数字与入口，不做明细
 */
import React, { useCallback, useMemo } from 'react';
import { useSuperAgentPoll } from '../hooks/useSuperAgentPoll';
import type { ProblemKind } from '../../../../../../../shared/ide/superagent/dto';

/** 态势栏 Props */
export interface HarnessSidePanelProps {
	/** 打开控制台概览（查看全部问题） */
	onOpenOverview?: () => void;
	/** 打开控制台执行页（查看需人处理的工单） */
	onOpenExecution?: () => void;
}

/** 十种问题种类 → 中文标题（态势栏只给计数，标题用于悬停说明） */
const PROBLEM_LABEL: Record<ProblemKind, string> = {
	setup: '安装/配置未完成',
	'no-source': '没有启用的来源',
	'no-allowed': '白名单为空',
	'source-error': '来源健康报错',
	'executor-paused': '处理已暂停',
	'runtime-error': '运行时组件报错',
	'eval-overdue': '评估已超期',
	'eval-unavailable': '评估未得到有效判定',
	outgoing: '外发消息连续失败',
};

/** 态势栏 */
export const HarnessSidePanel: React.FC<HarnessSidePanelProps> = ({
	onOpenOverview,
	onOpenExecution,
}) => {
	/** 概览数据（与概览页同源，5 秒轮询） */
	const { data, loading, error } = useSuperAgentPoll('GET overview');

	/** 统一的状态提示 */
	const statusText = loading
		? '读取中…'
		: error
			? error.kind === 'unreachable'
				? '后端服务不可达'
				: `读取失败：${error.message}`
			: undefined;

	/** 问题种类汇总（同 kind 合并计数，便于一行说明） */
	const problemSummary = useMemo(() => {
		const counts = new Map<ProblemKind, number>();
		for (const problem of data?.problems ?? []) {
			counts.set(problem.kind, (counts.get(problem.kind) ?? 0) + 1);
		}
		return [...counts.entries()].map(([kind, count]) => ({
			kind,
			count,
			label: PROBLEM_LABEL[kind],
		}));
	}, [data]);

	/** 点击问题块 → 概览页 */
	const handleOpenOverview = useCallback(() => {
		onOpenOverview?.();
	}, [onOpenOverview]);

	/** 点击工单块 → 执行页 */
	const handleOpenExecution = useCallback(() => {
		onOpenExecution?.();
	}, [onOpenExecution]);

	return (
		<aside className="harness-side" aria-label="态势栏">
			<section className="harness-card">
				<h2 className="harness-card-title">需要你处理</h2>
				<div className="harness-side-row">
					<span className="harness-side-value">{data ? data.person.length : '—'}</span>
					<span className="harness-muted">等待回答 / 审阅 / 受阻 / 未投递</span>
					<button type="button" className="harness-textbtn" onClick={handleOpenExecution}>
						去执行页
					</button>
				</div>
				{statusText ? <p className="harness-muted">{statusText}</p> : null}
			</section>

			<section className="harness-card">
				<h2 className="harness-card-title">系统健康</h2>
				{data && problemSummary.length > 0 ? (
					<div className="harness-side-list">
						{problemSummary.map((item) => (
							<button
								key={item.kind}
								type="button"
								className="harness-side-item"
								onClick={handleOpenOverview}
							>
								<span className="harness-note is-error">{item.label}</span>
								<span className="harness-muted">{item.count}</span>
							</button>
						))}
					</div>
				) : (
					<p className="harness-muted">{statusText ?? '没有异常'}</p>
				)}
			</section>

			<section className="harness-card">
				<h2 className="harness-card-title">执行器负载</h2>
				<div className="harness-side-row">
					<span className="harness-side-value">{data ? data.executor.running : '—'}</span>
					<span className="harness-muted">
						/ {data ? data.executor.maxWorkers : '—'} 正在跑 · {data ? data.executor.queued : '—'} 排队
					</span>
				</div>
				{statusText && !data ? <p className="harness-muted">{statusText}</p> : null}
			</section>
		</aside>
	);
};
