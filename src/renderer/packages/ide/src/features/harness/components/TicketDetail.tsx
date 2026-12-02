/**
 * 工单详情：立即动作 → 发起 Trigger → Decision → 授权 → Input → 订阅 → 派工历史
 */
import React, { useCallback } from 'react';
import type { TicketDetailDto } from '../../../../../../../shared/ide/superagent/dto';
import { StageMark } from './StageMark';
import { DisclosureRow } from './DisclosureRow';
import { ConfirmButton } from './ConfirmButton';

/** 工单详情 Props */
export interface TicketDetailProps {
	/** 详情数据 */
	detail: TicketDetailDto;
	/** 关闭详情 */
	onClose: () => void;
	/** 重试 */
	onRetry?: (ticketId: string) => void;
	/** 停止 */
	onStop?: (ticketId: string) => void;
	/** 打开工单所属会话 */
	onOpenThread?: (threadId: string) => void;
}

/** 派工状态中文 */
const ASSIGNMENT_STATE: Record<string, string> = {
	pending: '待开始',
	running: '执行中',
	ended: '已结束',
};

/**
 * 工单详情组件。
 */
export const TicketDetail: React.FC<TicketDetailProps> = ({
	detail,
	onClose,
	onRetry,
	onStop,
	onOpenThread,
}) => {
	/** 重试 */
	const handleRetry = useCallback(() => {
		void onRetry?.(detail.id);
	}, [onRetry, detail.id]);

	/** 停止 */
	const handleStop = useCallback(async () => {
		await onStop?.(detail.id);
	}, [onStop, detail.id]);

	/** 打开会话：优先工单会话，其次首个订阅 Thread */
	const handleOpenThread = useCallback(() => {
		const threadId = detail.sessionId ?? detail.threads[0]?.key;
		if (threadId) {
			onOpenThread?.(threadId);
		}
	}, [onOpenThread, detail.sessionId, detail.threads]);

	/** 授权依据串（按后端给定顺序直接拼接） */
	const basisText = detail.mandate.basisFacts
		.map((fact) => (fact.value ? `${fact.name}: ${fact.value}` : fact.name))
		.join(' · ');

	/** 人工与自动 Input 分组 */
	const humanInputs = detail.inputs.filter((item) => item.human);
	const autoInputs = detail.inputs.filter((item) => !item.human);

	return (
		<div className="harness-ticketdetail">
			<div className="harness-ticketdetail-head">
				<StageMark stage={detail.stage} action={detail.action} />
				<h3 className="harness-ticketdetail-title">{detail.title}</h3>
				<div className="harness-ticketdetail-actions">
					{detail.actions.retry ? (
						<button type="button" className="harness-textbtn" onClick={handleRetry}>
							重试
						</button>
					) : null}
					{detail.sessionId || detail.threads.length > 0 ? (
						<button type="button" className="harness-textbtn" onClick={handleOpenThread}>
							打开会话
						</button>
					) : null}
					{detail.actions.stop ? (
						<ConfirmButton
							label="停止"
							confirmText="停止会撤回授权，确定？"
							tone="danger"
							onConfirm={handleStop}
						/>
					) : null}
					<button type="button" className="harness-textbtn" onClick={onClose}>
						收起
					</button>
				</div>
			</div>

			<div className="harness-ticketdetail-block">
				<span className="harness-muted">发起 Trigger</span>
				<div className="harness-kv">
					<span>{detail.origin.actor}</span>
					<span className="harness-kv-value">{detail.origin.preview}</span>
				</div>
			</div>

			<div className="harness-ticketdetail-block">
				<span className="harness-muted">Decision</span>
				<div className="harness-kv">
					<span>{detail.decision.kind}</span>
					<span className="harness-kv-value">{detail.decision.reason}</span>
				</div>
			</div>

			<DisclosureRow title="授权" summary={detail.mandate.strength === 'explicit' ? '显式' : '推断'}>
				<div className="harness-kv">
					<span className="harness-muted">范围</span>
					<span className="harness-kv-value">{detail.mandate.scope}</span>
				</div>
				<div className="harness-kv">
					<span className="harness-muted">依据</span>
					<span className="harness-kv-value">{basisText || '（无）'}</span>
				</div>
				<div className="harness-kv">
					<span className="harness-muted">策略版本</span>
					<span className="harness-kv-value">{detail.mandate.policyVersion}</span>
				</div>
			</DisclosureRow>

			<DisclosureRow
				title="输入"
				summary={`人工 ${humanInputs.length} · 自动 ${autoInputs.length}`}
			>
				{detail.inputs.length === 0 ? (
					<span className="harness-muted">暂无输入</span>
				) : (
					<>
						{humanInputs.map((input) => (
							<div key={input.id} className="harness-kv">
								<span className="harness-chip">人工</span>
								<span className="harness-kv-value">{input.preview}</span>
								<span className="harness-muted">{input.at}</span>
								{input.handedBack ? (
									<span className="harness-note is-error">已交回：{input.handedBack.reason}</span>
								) : null}
							</div>
						))}
						{autoInputs.length > 0 ? (
							<div className="harness-kv">
								<span className="harness-chip is-muted">{autoInputs.length} 条自动运行</span>
							</div>
						) : null}
					</>
				)}
			</DisclosureRow>

			<DisclosureRow title="订阅的 Thread" summary={`${detail.threads.length} 条`}>
				{detail.threads.length === 0 ? (
					<span className="harness-muted">未订阅任何 Thread</span>
				) : (
					detail.threads.map((thread) => (
						<div key={thread.key} className="harness-kv">
							<span className={thread.context ? 'harness-chip is-context' : 'harness-chip'}>
								{thread.context ? '仅上下文' : '自有'}
							</span>
							<span className="harness-kv-value">{thread.label}</span>
						</div>
					))
				)}
			</DisclosureRow>

			<DisclosureRow title="派工历史" summary={`${detail.assignments.length} 次`}>
				{detail.assignments.length === 0 ? (
					<span className="harness-muted">暂无派工记录</span>
				) : (
					detail.assignments.map((assignment) => (
						<div key={assignment.id} className="harness-kv">
							<span className="harness-chip">{ASSIGNMENT_STATE[assignment.state] ?? assignment.state}</span>
							<span className="harness-muted">{assignment.at}</span>
							{assignment.report ? (
								<span className="harness-kv-value">
									{assignment.report.state}
									{assignment.report.text ? `：${assignment.report.text}` : ''}
								</span>
							) : null}
						</div>
					))
				)}
			</DisclosureRow>

			{detail.ended ? (
				<div className="harness-ticketdetail-block">
					<span className="harness-muted">结束</span>
					<div className="harness-kv">
						<span>{detail.ended.outcome}</span>
						<span className="harness-kv-value">
							{detail.ended.by} · {detail.ended.reason}
						</span>
						<span className="harness-muted">{detail.ended.at}</span>
					</div>
				</div>
			) : null}
		</div>
	);
};
