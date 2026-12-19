import type { UserMessagePart } from '../utils/messageParts';

/** 等待队列条目状态：queued=排队中 / dispatching=已取出待派发（崩溃对账）/ promoted=已升级发送 */
export type IdeChatQueueItemStatus = 'queued' | 'dispatching' | 'promoted';

/** 每会话独立的待发送消息条目（权威在主进程，渲染层只读预览） */
export interface IdeChatQueueItem {
	/** 稳定 ID，跨持久化 */
	id: string;
	/** 入队时间戳 */
	createdAt: number;
	/** 当前状态 */
	status: IdeChatQueueItemStatus;
	/** 发送文本（同 chat:send 载荷） */
	text: string;
	/** 结构化消息片段（text/file_ref/image_ref/command/skill_invoke），主进程持久化 */
	parts?: unknown[];
	/** 发送模式 */
	mode?: string;
	/** 模型 id */
	modelId?: string;
	/** 计划执行载荷 */
	planExecute?: unknown;
	/** 入队时选中的知识库 id（主进程出队派发时随轮透传） */
	knowledgeBaseIds?: number[];
	/** 本轮选中的知识库文档项 id（随轮透传主进程注入） */
	knowledgeItemIds?: string[];
	/** DSH 提交关联标识；只用于回执对账。 */
	dshRequestId?: string;
}

/** queue:enqueue 载荷（渲染层 → 主进程） */
export type IdeChatQueueEnqueuePayload = {
	/** 目标会话线程 id */
	threadId: string;
	/** 发送文本 */
	text: string;
	/** 结构化消息片段 */
	parts?: UserMessagePart[];
	/** 发送模式 */
	mode?: string;
	/** 模型 id */
	modelId?: string;
	/** 计划执行载荷 */
	planExecute?: unknown;
	/** 本轮选中的知识库 id */
	knowledgeBaseIds?: number[];
	/** 本轮选中的知识库文档项 id（随轮透传主进程注入） */
	knowledgeItemIds?: string[];
	/** DSH 提交关联标识；只用于排队与持久消息回执对账。 */
	dshRequestId?: string;
};

/** queue:reorder 载荷：按 orderedIds 重排同集合条目 */
export type IdeChatQueueReorderPayload = {
	/** 目标会话线程 id */
	threadId: string;
	/** 重排后的条目 id 顺序（必须与当前队列同集合） */
	orderedIds: string[];
};

/** queue:remove 载荷：删除单条（dispatching 项由主进程拒绝） */
export type IdeChatQueueRemovePayload = {
	/** 目标会话线程 id */
	threadId: string;
	/** 待删除条目 id */
	itemId: string;
};

/** queue:take 载荷：原子取出单条并回传 parts（编辑回填用） */
export type IdeChatQueueTakePayload = {
	/** 目标会话线程 id */
	threadId: string;
	/** 待取出条目 id */
	itemId: string;
};

/** queue:clear / queue:pause / queue:resume / queue:terminateAndSendHead 载荷 */
export type IdeChatQueueThreadPayload = {
	/** 目标会话线程 id */
	threadId: string;
};
