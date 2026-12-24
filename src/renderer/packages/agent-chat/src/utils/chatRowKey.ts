import type { ChatMessage } from '../types/threadTypes';

/**
 * 消息行稳定 key：优先落库消息 id，缺失时回退下标。
 * 用 id 作 key 可在历史追加/切片变化时保持行实例不重挂载。
 */
export function buildChatRowId(
	conversationRenderKey: string,
	message: Pick<ChatMessage, 'id'>,
	index: number
): string {
	const identity = message.id ? `msg-${message.id}` : `idx-${index}`;
	return `row-${conversationRenderKey}-${identity}`;
}
