/**
 * lspSessionSyncSupport — 会话通知与路由的小工具。
 *
 * 把「传输异常降级为 false」和「按扩展名路由」从会话管理器拆出，
 * 供管理器构造函数、文档门面与重载编排共用。
 */
import type { NotificationType, RequestParam } from 'vscode-jsonrpc/node';
import { aiLogger } from '../../../logger';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { routeLspServers } from './lspDocumentRouting';
import type { RoutedLspServer } from './lspDocumentRouting';
import type { LspSessionHandle } from './lspSessionTypes';

/**
 * 发送通知并把传输层异常降级为 false。
 * @param session 目标会话
 * @param type 通知类型
 * @param params 通知参数
 * @returns 是否发送成功
 */
export async function safeNotifySession<P>(
	session: LspSessionHandle,
	type: NotificationType<P>,
	params: RequestParam<P>
): Promise<boolean> {
	try {
		await session.notify(type, params);
		return true;
	} catch (err: unknown) {
		aiLogger.error(`[ide-lsp] 文档同步失败（${type.method}）: ${String(err)}`);
		return false;
	}
}

/**
 * 按扩展名路由出全部归属服务器（主服务器在前）。
 * @param servers 生效配置
 * @param uri 文档 uri
 * @returns 归属服务器
 */
export function routesForUri(servers: Record<string, ScopedLspServerConfig>, uri: string): RoutedLspServer[] {
	return routeLspServers(servers, uri);
}
