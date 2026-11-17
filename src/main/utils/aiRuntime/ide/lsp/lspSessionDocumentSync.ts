/**
 * lspSessionDocumentSync — 会话层文档生命周期编排。
 *
 * 一个文档可归属主服务器与 linter：打开/变更/关闭都要投递到全部归属会话；
 * 已打开文档在主服务器重建后按旧快照补发 didOpen，避免语义查询落在空文档上。
 */
import type { NotificationType, RequestParam } from 'vscode-jsonrpc/node';
import {
	DidChangeTextDocumentNotification,
	DidCloseTextDocumentNotification,
	DidOpenTextDocumentNotification,
} from 'vscode-languageserver-protocol';
import type { RoutedLspServer } from './lspDocumentRouting';
import type { LspDocumentState } from './lspDocumentState';
import { closeRemovedOwners } from './lspDocumentState';
import type { LspSessionHandle } from './lspSessionTypes';
import type { LspSessionPool } from './lspSessionPool';

/** 文档通知发送器（传输异常降级为 false） */
export type LspDocumentNotifier = <P>(
	session: LspSessionHandle,
	type: NotificationType<P>,
	params: RequestParam<P>
) => Promise<boolean>;

/** 文档同步宿主依赖 */
export interface LspDocumentSyncHost {
	/** 文档真值 */
	state: LspDocumentState;
	/** 会话池 */
	pool: LspSessionPool;
	/** 按 uri 路由 */
	routesFor: (uri: string) => RoutedLspServer[];
	/** 发送通知 */
	notify: LspDocumentNotifier;
}

/** 打开文档并同步到全部归属会话；无归属或会话均不可用时返回 false */
export async function openSessionDocument(
	host: LspDocumentSyncHost,
	uri: string,
	text: string
): Promise<boolean> {
	const routes = host.routesFor(uri);
	if (routes.length === 0) {
		return false;
	}
	const nextOwners = new Set(routes.map((route) => route.serverId));
	await closeRemovedOwners({
		uri,
		nextOwners,
		state: host.state,
		getSession: (serverId) => host.pool.getSession(serverId),
		notify: (session) => host.notify(session, DidCloseTextDocumentNotification.type, { textDocument: { uri } }),
	});
	host.state.setOwners(uri, nextOwners);
	const wasOpen = host.state.isOpen(uri);
	if (!wasOpen) {
		host.state.openOrUpdate(uri, routes[0]!.languageId, text);
	}
	const started: Array<{ route: RoutedLspServer; session: LspSessionHandle }> = [];
	for (const route of routes) {
		const session = await host.pool.ensureSession(route.serverId, route.config);
		if (session) {
			started.push({ route, session });
		}
	}
	// info 已打开文档先让新会话按旧快照补发 didOpen，再投递本次变更
	const changeParams = wasOpen ? host.state.update(uri, text) : null;
	let handled = false;
	for (const { route, session } of started) {
		if (host.state.hasOpened(uri, route.serverId)) {
			if (changeParams) {
				handled =
					(await host.notify(session, DidChangeTextDocumentNotification.type, changeParams)) || handled;
			} else {
				handled = true;
			}
			continue;
		}
		const params = {
			textDocument: {
				uri,
				languageId: route.languageId,
				version: host.state.getVersion(uri) ?? 1,
				text: host.state.getText(uri) ?? text,
			},
		};
		if (await host.notify(session, DidOpenTextDocumentNotification.type, params)) {
			handled = true;
			host.state.markOpened(uri, route.serverId);
		}
	}
	return handled;
}

/** 同步文档变更（发往全部归属会话） */
export async function changeSessionDocument(
	host: LspDocumentSyncHost,
	uri: string,
	text: string
): Promise<boolean> {
	const params = host.state.update(uri, text);
	if (!params) {
		return false;
	}
	let handled = false;
	for (const serverId of host.state.ownersOf(uri) ?? []) {
		const session = host.pool.getSession(serverId);
		if (!session?.isRunning()) {
			continue;
		}
		handled = (await host.notify(session, DidChangeTextDocumentNotification.type, params)) || handled;
	}
	return handled;
}

/** 关闭文档并通知全部归属会话 */
export async function closeSessionDocument(host: LspDocumentSyncHost, uri: string): Promise<boolean> {
	const owners = host.state.ownersOf(uri) ?? new Set<string>();
	const params = host.state.close(uri);
	if (!params) {
		return false;
	}
	let handled = false;
	for (const serverId of owners) {
		const session = host.pool.getSession(serverId);
		if (!session?.isRunning()) {
			continue;
		}
		handled = (await host.notify(session, DidCloseTextDocumentNotification.type, params)) || handled;
	}
	return handled;
}
