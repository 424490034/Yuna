/**
 * Thread 行：阶段标记 + 标题 + 触达工单 + 轮询错误 + 计数
 */
import React, { useCallback, useMemo } from 'react';
import type { ThreadRowDto } from '../../../../../../../shared/ide/superagent/dto';

/** Thread 行 Props */
export interface ThreadLineProps {
	/** Thread 行数据 */
	thread: ThreadRowDto;
	/** 点击打开详情 */
	onOpen?: (threadKey: string) => void;
	/** 需要排除的工单 id（在工单详情页看订阅时排除自身） */
	excludeTicketId?: string;
}

/** Thread 状态文案 */
const STATE_TEXT: Record<ThreadRowDto['state'], string> = {
	active: '活跃',
	dormant: '休眠',
	error: '有错误',
};

/**
 * Thread 行组件。
 */
export const ThreadLine: React.FC<ThreadLineProps> = ({ thread, onOpen, excludeTicketId }) => {
	/** 触达的工单（排除当前工单，且只保留未结束的） */
	const touched = useMemo(() => {
		const live = thread.tickets.filter(
			(ticket) => ticket.state === 'open' && ticket.id !== excludeTicketId,
		);
		if (live.length === 0) {
			return undefined;
		}
		const [first, ...rest] = live;
		return { first, extra: rest.length };
	}, [thread.tickets, excludeTicketId]);

	/** 点击行 */
	const handleOpen = useCallback(() => {
		onOpen?.(thread.key);
	}, [onOpen, thread.key]);

	return (
		<div className={thread.state === 'error' ? 'harness-threadline is-error' : 'harness-threadline'}>
			<div className="harness-threadline-main">
				<span className={`harness-dot is-${thread.state}`} aria-hidden="true" />
				<button type="button" className="harness-threadline-title" onClick={handleOpen}>
					{thread.label}
				</button>
				<span className="harness-threadline-state">{STATE_TEXT[thread.state]}</span>
			</div>
			{touched || thread.pollError ? (
				<div className="harness-threadline-meta">
					{touched ? (
						<span className="harness-chip" title={touched.first.title}>
							「{touched.first.title}」{touched.extra > 0 ? ` +${touched.extra}` : ''}
						</span>
					) : null}
					{thread.pollError ? (
						<span className="harness-note is-error">{thread.pollError}</span>
					) : null}
					<span className="harness-threadline-time">{thread.lastAt}</span>
				</div>
			) : null}
		</div>
	);
};

