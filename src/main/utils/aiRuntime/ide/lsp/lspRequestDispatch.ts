/**
 * lspRequestDispatch — 按文档归属分发协议请求。
 *
 * 主语义请求只发主会话；诊断拉取等需要全归属结果时按路由逐个请求，
 * 单服务器失败不阻断其他服务器。
 */
import type { RequestParam, RequestType } from 'vscode-jsonrpc/node';
import type { RoutedLspServer } from './lspDocumentRouting';
import type { LspSessionHandle } from './lspSessionTypes';
import type { LspSessionPool } from './lspSessionPool';
import type { LspRetryPolicy } from './lspRetryRunner';
import { runWithRetry } from './lspRetryRunner';

/** 向文档全部归属会话分发请求的选项 */
export interface LspRequestEachOptions<P> {
	/** 请求类型 */
	type: RequestType<P, unknown, unknown>;
	/** 请求参数 */
	params: RequestParam<P>;
	/** 单请求超时（毫秒） */
	timeoutMs?: number;
	/** 会话过滤（如仅支持拉取诊断的服务器） */
	filter?: (session: LspSessionHandle) => boolean;
	/** 取消信号（触发后停止重试并标记未验证） */
	signal?: AbortSignal;
	/** 可重试策略（缺省只尝试一次） */
	retry?: LspRetryPolicy;
}

/** 单服务器请求结果（失败隔离） */
export interface LspSessionRequestOutcome {
	/** server 标识 */
	serverId: string;
	/** 成功结果 */
	result?: unknown;
	/** 失败原因 */
	error?: unknown;
	/** 会话未能启动（未发出请求，上层应计入未报告而非干净） */
	startupFailed?: boolean;
	/** 是否因被新请求取代而取消（结果不可信，计入未报告） */
	cancelled?: boolean;
}

/** 向主路由发送请求；无路由或会话不可用时返回 null */
export async function requestPrimaryForDocument<P, R, E>(input: {
	pool: LspSessionPool;
	route: RoutedLspServer | undefined;
	type: RequestType<P, R, E>;
	params: RequestParam<P>;
	timeoutMs?: number;
}): Promise<R | null> {
	const { pool, route, type, params, timeoutMs } = input;
	if (!route) {
		return null;
	}
	const session = await pool.ensureSession(route.serverId, route.config);
	if (!session) {
		return null;
	}
	// info 语义查询等首个 didOpen 后的项目加载窗口，避免冷启动索引未就绪时返回空结果
	await session.waitForProjectLoaded?.();
	return session.request(type, params, timeoutMs);
}

/** 向全部归属会话分发请求（失败隔离；可选会话过滤） */
export async function requestEachForDocument<P>(input: {
	pool: LspSessionPool;
	routes: readonly RoutedLspServer[];
	options: LspRequestEachOptions<P>;
}): Promise<LspSessionRequestOutcome[]> {
	const { pool, routes, options } = input;
	const outcomes: LspSessionRequestOutcome[] = [];
	await Promise.all(
		routes.map(async (route) => {
			const session = await pool.ensureSession(route.serverId, route.config);
			if (!session) {
				outcomes.push({ serverId: route.serverId, startupFailed: true });
				return;
			}
			if (options.filter && !options.filter(session)) {
				return;
			}
			const policy: LspRetryPolicy = options.retry ?? {
				retries: 0,
				delayMs: 0,
				shouldRetry: () => false,
				signal: options.signal,
			};
			// info 取消信号以本次分发为准，避免调用方遗漏同口径信号
			const retryPolicy: LspRetryPolicy = { ...policy, signal: options.signal ?? policy.signal };
			const outcome = await runWithRetry({
				attempt: async () => session.request(options.type, options.params, options.timeoutMs),
				policy: retryPolicy,
			});
			if (outcome.ok) {
				outcomes.push({ serverId: route.serverId, result: outcome.result });
				return;
			}
			outcomes.push({
				serverId: route.serverId,
				...(outcome.error !== undefined ? { error: outcome.error } : {}),
				...(outcome.cancelled === true ? { cancelled: true } : {}),
			});
		})
	);
	return outcomes;
}
