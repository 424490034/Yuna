/**
 * mcpConnectLifecycleCore — MCP 连接尝试归属与空闲判定（纯函数，无 IO）。
 *
 * 用途：
 * - 每次 connect 分配一个尝试令牌，断开或新连接使旧令牌失效，
 *   旧尝试的迟到失败不得覆盖新状态（避免用户中止后仍显示 error）。
 * - 提供统一的「空闲」判定：无进行中的连接尝试占用该 server。
 */

/** 连接尝试追踪器（按 serverId 记录当前尝试令牌） */
export interface McpConnectAttempts {
	/** serverId → 当前尝试令牌 */
	readonly tokens: Map<string, symbol>;
}

/** 新建空追踪器 */
export function createMcpConnectAttempts(): McpConnectAttempts {
	return { tokens: new Map<string, symbol>() };
}

/** 开始一次连接尝试，返回本次令牌并登记为当前尝试 */
export function beginMcpConnectAttempt(
	state: McpConnectAttempts,
	serverId: string,
): symbol {
	const token = Symbol(serverId);
	state.tokens.set(serverId, token);
	return token;
}

/** 结束一次连接尝试（仅当令牌仍是当前尝试时移除，防误删新尝试） */
export function endMcpConnectAttempt(
	state: McpConnectAttempts,
	serverId: string,
	token: symbol,
): void {
	if (state.tokens.get(serverId) === token) {
		state.tokens.delete(serverId);
	}
}

/** 使当前尝试失效（主动断开/重连时调用），不登记新尝试 */
export function invalidateMcpConnectAttempt(
	state: McpConnectAttempts,
	serverId: string,
): void {
	state.tokens.delete(serverId);
}

/** 本次尝试是否仍为当前尝试 */
export function isMcpConnectAttemptCurrent(
	state: McpConnectAttempts,
	serverId: string,
	token: symbol,
): boolean {
	return state.tokens.get(serverId) === token;
}

/** server 是否空闲（无进行中的连接尝试占用） */
export function isMcpServerIdle(
	state: McpConnectAttempts,
	serverId: string,
): boolean {
	return !state.tokens.has(serverId);
}
