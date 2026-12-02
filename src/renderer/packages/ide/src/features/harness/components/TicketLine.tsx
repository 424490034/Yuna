/**
 * 工单行：统一三行高度（阶段 + 标题 / Thread chips + 时间 / 动作容器）
 * 即使没有动作按钮也渲染动作容器，保证列表可扫读
 */
import React, { useCallback, useMemo } from 'react';
import type { TicketRowDto } from '../../../../../../../shared/ide/superagent/dto';
import { StageMark } from './StageMark';
import { ConfirmButton } from './ConfirmButton';

/** 工单行 Props */
export interface TicketLineProps {
	/** 工单行数据 */
	ticket: TicketRowDto;
	/** 点击标题（打开详情） */
	onOpen?: (ticketId: string) => void;
	/** 重试（返回 Promise 时按钮保持 loading） */
	onRetry?: (ticketId: string) => void | Promise<void>;
	/** 停止（返回 Promise 时按钮保持 loading） */
	onStop?: (ticketId: string) => void | Promise<void>;
	/** 重试请求进行中 */
	onRetryBusy?: boolean;
	/** 打开会话 */
	onOpenSession?: (sessionId: string) => void;
}

/**
 * 工单行组件。
 */
export const TicketLine: React.FC<TicketLineProps> = ({
	ticket,
	onOpen,
	onRetry,
	onStop,
	onRetryBusy,
	onOpenSession,
}) => {
	/** 订阅的 Thread chips（最多显示三个，其余折叠计数） */
	const threadChips = useMemo(() => {
		const shown = ticket.threads.slice(0, 3);
		return { shown, overflow: Math.max(0, ticket.threads.length - shown.length) };
	}, [ticket.threads]);

	/** 点击标题 */
	const handleOpen = useCallback(() => {
		onOpen?.(ticket.id);
	}, [onOpen, ticket.id]);

	/** 点击重试 */
	const handleRetry = useCallback(() => {
		onRetry?.(ticket.id);
	}, [onRetry, ticket.id]);

	/** 点击停止（由 ConfirmButton 二次确认后调用） */
	const handleStop = useCallback(async (): Promise<void> => {
		await onStop?.(ticket.id);
	}, [onStop, ticket.id]);

	/** 点击打开会话 */
	const handleOpenSession = useCallback(() => {
		if (ticket.sessionId) {
			onOpenSession?.(ticket.sessionId);
		}
	}, [onOpenSession, ticket.sessionId]);

	return (
		<div className="harness-ticketline">
			<div className="harness-ticketline-main">
				<StageMark stage={ticket.stage} action={ticket.action} />
				<button type="button" className="harness-ticketline-title" onClick={handleOpen}>
					{ticket.title}
				</button>
				{ticket.undelivered > 0 ? (
					<span className="harness-badge" title="未投递的输入">
						{ticket.undelivered}
					</span>
				) : null}
			</div>
			<div className="harness-ticketline-meta">
				{threadChips.shown.map((thread) => (
					<span
						key={thread.key}
						className={thread.context ? 'harness-chip is-context' : 'harness-chip'}
						title={thread.context ? '仅上下文（不授予跟进）' : thread.label}
					>
						{thread.label}
					</span>
				))}
				{threadChips.overflow > 0 ? (
					<span className="harness-chip is-muted">+{threadChips.overflow}</span>
				) : null}
				<span className="harness-ticketline-time">{ticket.updatedAt}</span>
				{ticket.note ? (
					<span className={ticket.note.error ? 'harness-note is-error' : 'harness-note'}>
						{ticket.note.text}
					</span>
				) : null}
			</div>
			<div className="harness-ticketline-actions">
				{ticket.reply ? (
					<a className="harness-linkbtn" href={ticket.reply.url} target="_blank" rel="noreferrer">
						去 {ticket.reply.source} 回复
					</a>
				) : null}
				{ticket.actions.retry ? (
					<button
						type="button"
						className="harness-textbtn"
						onClick={handleRetry}
						disabled={onRetryBusy}
					>
						{onRetryBusy ? '重试中…' : '重试'}
					</button>
				) : null}
				{ticket.sessionId ? (
					<button type="button" className="harness-textbtn" onClick={handleOpenSession}>
						打开会话
					</button>
				) : null}
				{ticket.actions.stop ? (
					<ConfirmButton
						label="停止"
						confirmText="停止会撤回授权，确定？"
						tone="danger"
						onConfirm={handleStop}
					/>
				) : null}
			</div>
		</div>
	);
};

