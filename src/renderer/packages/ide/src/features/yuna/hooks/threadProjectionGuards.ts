// info 线程消息投影保留守卫：纯函数集，供 loadMessages 决定是否保留本地状态
import type { ChatMessage } from '../types/threadTypes';

/**
 * 判定 incoming 是否恰好缺失 prev 尾部的未落库失败轮（用户消息 + 失败气泡）：
 * 长度恰差 2、前缀全等、尾部为 user + status=failed 的 assistant。
 * 发送前置失败时用户消息未持久化，投影刷新据此保留本地失败轮（切换线程后自然清理）。
 */
export function incomingMissesUnsentFailedRound(prev: ChatMessage[], incoming: ChatMessage[]): boolean {
	if (prev.length !== incoming.length + 2 || prev.length < 2) {
		return false;
	}
	const userTail = prev[prev.length - 2];
	const failTail = prev[prev.length - 1];
	if (!userTail || userTail.role !== 'user') {
		return false;
	}
	if (!failTail || failTail.role !== 'assistant' || failTail.status !== 'failed') {
		return false;
	}
	for (let i = 0; i < incoming.length; i++) {
		const a = prev[i];
		const b = incoming[i];
		if (!a || !b || a.role !== b.role || a.content !== b.content) {
			return false;
		}
	}
	return true;
}
