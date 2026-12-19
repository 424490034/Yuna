import type {
	IdeChatQueueEnqueuePayload,
	IdeChatQueueItem,
	IdeChatQueueRemovePayload,
	IdeChatQueueReorderPayload,
	IdeChatQueueTakePayload,
} from '../types/queueTypes';

/** queue:enqueue 回包形状 */
type QueueEnqueueResult = { ok?: boolean; queue?: IdeChatQueueItem[]; itemId?: string };

/** queue:list 回包形状 */
type QueueListResult = { ok?: boolean; queue?: IdeChatQueueItem[]; paused?: boolean };

/** 队列写操作回包形状（reorder/remove/clear/pause/resume/terminateAndSendHead 通用） */
type QueueWriteResult = { ok?: boolean; queue?: IdeChatQueueItem[]; paused?: boolean };

/** queue:take 回包形状（原子取出单条 + 最新队列） */
type QueueTakeResult = { ok?: boolean; queue?: IdeChatQueueItem[]; item?: IdeChatQueueItem };

/** 队列写操作成功态：最新全量队列 + 会话级暂停标记 */
export type QueueWriteState = { queue: IdeChatQueueItem[]; paused: boolean };

/** 追加一条消息到会话等待队列；成功返回最新队列，失败返回 null 交由调用方兜底 */
export async function enqueueChatQueueItemWithReceipt(
	shell: NonNullable<Window['yunaShell']>,
	payload: IdeChatQueueEnqueuePayload,
): Promise<{ queue: IdeChatQueueItem[]; itemId?: string } | null> {
	try {
		const result = (await shell.invoke('queue:enqueue', payload)) as QueueEnqueueResult | null;
		if (result && result.ok === true && Array.isArray(result.queue)) {
			return {
				queue: result.queue,
				...(typeof result.itemId === 'string' && result.itemId ? { itemId: result.itemId } : {}),
			};
		}
	} catch {
		// info 通道异常按失败处理，由调用方决定兜底路由
	}
	return null;
}

/** 追加一条消息到会话等待队列；兼容旧调用方只取最新队列。 */
export async function enqueueChatQueueItem(
	shell: NonNullable<Window['yunaShell']>,
	payload: IdeChatQueueEnqueuePayload,
): Promise<IdeChatQueueItem[] | null> {
	return (await enqueueChatQueueItemWithReceipt(shell, payload))?.queue ?? null;
}

/** 拉取会话等待队列全量快照；失败返回 null（保留本地现有队列） */
export async function listChatQueue(
	shell: NonNullable<Window['yunaShell']>,
	threadId: string,
): Promise<{ queue: IdeChatQueueItem[]; paused: boolean } | null> {
	try {
		const result = (await shell.invoke('queue:list', threadId)) as QueueListResult | null;
		if (result && result.ok === true && Array.isArray(result.queue)) {
			return { queue: result.queue, paused: result.paused === true };
		}
	} catch {
		// info 通道异常按失败处理，保留本地现有队列
	}
	return null;
}

/** 收敛队列写操作回包：成功返回 { queue, paused }，失败/异常返回 null */
async function invokeQueueWrite(
	shell: NonNullable<Window['yunaShell']>,
	action: string,
	arg0: unknown,
): Promise<QueueWriteState | null> {
	try {
		const result = (await shell.invoke(action, arg0)) as QueueWriteResult | null;
		if (result && result.ok === true && Array.isArray(result.queue)) {
			return { queue: result.queue, paused: result.paused === true };
		}
	} catch {
		// info 通道异常按失败处理，由调用方决定兜底
	}
	return null;
}

/** queue:reorder：按 orderedIds 重排；成功返回最新队列状态 */
export async function reorderChatQueue(
	shell: NonNullable<Window['yunaShell']>,
	payload: IdeChatQueueReorderPayload,
): Promise<QueueWriteState | null> {
	return invokeQueueWrite(shell, 'queue:reorder', payload);
}

/** queue:remove：删除单条；成功返回最新队列状态 */
export async function removeChatQueueItem(
	shell: NonNullable<Window['yunaShell']>,
	payload: IdeChatQueueRemovePayload,
): Promise<QueueWriteState | null> {
	return invokeQueueWrite(shell, 'queue:remove', payload);
}

/** queue:pause：会话级暂停自动派发；成功返回最新队列状态 */
export async function pauseChatQueue(
	shell: NonNullable<Window['yunaShell']>,
	threadId: string,
): Promise<QueueWriteState | null> {
	return invokeQueueWrite(shell, 'queue:pause', { threadId });
}

/** queue:resume：会话级恢复自动派发；成功返回最新队列状态 */
export async function resumeChatQueue(
	shell: NonNullable<Window['yunaShell']>,
	threadId: string,
): Promise<QueueWriteState | null> {
	return invokeQueueWrite(shell, 'queue:resume', { threadId });
}

/** queue:terminateAndSendHead 回包形状（失败时主进程回传 error 供上层提示） */
type QueueTerminateResult = QueueWriteResult & { error?: string };

/** 终止并发送队首的结果：成功带最新队列状态；失败带错误码（禁止静默吞掉） */
export type TerminateAndSendOutcome = { ok: true; state: QueueWriteState } | { ok: false; error?: string };

/** queue:terminateAndSendHead：终止当前回合并立即派发队首；失败回传错误码供调用方展示 */
export async function terminateAndSendQueueHead(
	shell: NonNullable<Window['yunaShell']>,
	threadId: string,
): Promise<TerminateAndSendOutcome> {
	try {
		const result = (await shell.invoke(
			'queue:terminateAndSendHead',
			{ threadId },
		)) as QueueTerminateResult | null;
		if (result && result.ok === true && Array.isArray(result.queue)) {
			return { ok: true, state: { queue: result.queue, paused: result.paused === true } };
		}
		return result?.error ? { ok: false, error: result.error } : { ok: false };
	} catch {
		// info 通道异常按失败处理（上层给可见反馈，不静默）
		return { ok: false };
	}
}

/** queue:take：原子取出单条并回传条目内容（编辑回填）；失败返回 null */
export async function takeChatQueueItem(
	shell: NonNullable<Window['yunaShell']>,
	payload: IdeChatQueueTakePayload,
): Promise<{ item: IdeChatQueueItem; queue: IdeChatQueueItem[] } | null> {
	try {
		const result = (await shell.invoke('queue:take', payload)) as QueueTakeResult | null;
		if (result && result.ok === true && result.item && Array.isArray(result.queue)) {
			return { item: result.item, queue: result.queue };
		}
	} catch {
		// info 通道异常按失败处理，保留本地现有队列
	}
	return null;
}
