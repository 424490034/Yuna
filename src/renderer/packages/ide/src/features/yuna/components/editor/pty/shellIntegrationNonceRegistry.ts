/**
 * shellIntegrationNonceRegistry：会话 nonce 的渲染层暂存注册表。
 * 会话创建前生成 nonce 随 payload 下发（主进程注入环境变量），
 * 引擎装配时按 sessionId 取回用于 OSC 序列校验；进程内即弃，不持久化。
 */

/** 会话 id → nonce */
const nonceBySession = new Map<string, string>();

/** 生成 nonce：优先 crypto.randomUUID，异常环境回落随机串 */
export function createShellIntegrationNonce(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}
	return `si-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** 登记会话 nonce（同会话重复登记覆盖旧值） */
export function registerShellIntegrationNonce(sessionId: string, nonce: string): void {
	nonceBySession.set(sessionId, nonce);
}

/** 取回并移除会话 nonce；未登记返回 undefined */
export function takeShellIntegrationNonce(sessionId: string): string | undefined {
	const nonce = nonceBySession.get(sessionId);
	nonceBySession.delete(sessionId);
	return nonce;
}

/** 会话创建失败/关闭时清理残留 nonce */
export function discardShellIntegrationNonce(sessionId: string): void {
	nonceBySession.delete(sessionId);
}
