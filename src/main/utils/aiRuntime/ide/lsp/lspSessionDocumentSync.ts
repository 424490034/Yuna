/**
 * lspSessionDocumentSync — 会话层文档生命周期编排。
 *
 * 一个文档可归属主服务器与 linter：打开/变更/关闭都要投递到全部归属会话。
 * 打开沿用「就绪后立即 didOpen」语义；变更按 uri 串行投递，避免 didChange 乱序，
 * 并在 didOpen 尚未落地时自动补发打开，保证打开/变更并发时不违反 LSP 状态机。
 */
import type { NotificationType, RequestParam } from 'vscode-jsonrpc/node';
import {
	DidChangeTextDocumentNotification,
	DidCloseTextDocumentNotification,
	DidOpenTextDocumentNotification,
	type DidChangeTextDocumentParams,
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

/** 各宿主的变更投递串行链（uri → 链尾） */
const changeChains = new WeakMap<LspDocumentSyncHost, Map<string, Promise<void>>>();

/** 取宿主对应的变更链 */
function chainsFor(host: LspDocumentSyncHost): Map<string, Promise<void>> {
	let chains = changeChains.get(host);
	if (!chains) {
		chains = new Map();
		changeChains.set(host, chains);
	}
	return chains;
}

/** 把任务追加到指定文档的串行链尾（前序失败不阻断后续） */
function enqueueDocumentTask(host: LspDocumentSyncHost, uri: string, task: () => Promise<void>): Promise<void> {
	const chains = chainsFor(host);
	const previous = chains.get(uri) ?? Promise.resolve();
	const next = previous.catch(() => undefined).then(task);
	chains.set(uri, next);
	void next
		.catch(() => undefined)
		.then(() => {
			// info 仅清理仍是链尾的项，避免误删后来追加的任务
			if (chains.get(uri) === next) {
				chains.delete(uri);
			}
		});
	return next;
}

/** 向单个会话投递最新正文：未 didOpen 时按打开补发，避免 didChange 先于 didOpen */
async function deliverChange(
	host: LspDocumentSyncHost,
	uri: string,
	route: RoutedLspServer,
	session: LspSessionHandle,
	params: DidChangeTextDocumentParams
): Promise<boolean> {
	if (host.state.hasOpened(uri, route.serverId)) {
		return host.notify(session, DidChangeTextDocumentNotification.type, params);
	}
	const text = host.state.getText(uri);
	if (text === null) {
		return false;
	}
	const openParams = {
		textDocument: {
			uri,
			languageId: route.languageId,
			version: host.state.getVersion(uri) ?? 1,
			text,
		},
	};
	if (!(await host.notify(session, DidOpenTextDocumentNotification.type, openParams))) {
		return false;
	}
	host.state.markOpened(uri, route.serverId);
	return true;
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
	// info 先同步落地真值（旧归属下同时启动移除通知），保证初始化期间的变更不被丢弃
	const closeTask = closeRemovedOwners({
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
	await closeTask;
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

/** 同步文档变更（真值先落地，投递按 uri 串行；未打开会话先补 didOpen） */
export async function changeSessionDocument(
	host: LspDocumentSyncHost,
	uri: string,
	text: string
): Promise<boolean> {
	const params = host.state.update(uri, text);
	if (!params) {
		return false;
	}
	const routes = host.routesFor(uri);
	let handled = false;
	await enqueueDocumentTask(host, uri, async () => {
		for (const serverId of host.state.ownersOf(uri) ?? []) {
			const session = host.pool.getSession(serverId);
			if (!session?.isRunning()) {
				continue;
			}
			const route = routes.find((item) => item.serverId === serverId);
			if (!route) {
				continue;
			}
			handled = (await deliverChange(host, uri, route, session, params)) || handled;
		}
	});
	return handled;
}

/** 关闭文档并通知全部归属会话（等待在途变更投递完成，保证 didClose 最后到达） */
export async function closeSessionDocument(host: LspDocumentSyncHost, uri: string): Promise<boolean> {
	const owners = host.state.ownersOf(uri) ?? new Set<string>();
	const params = host.state.close(uri);
	if (!params) {
		return false;
	}
	const chains = chainsFor(host);
	const tail = chains.get(uri);
	if (tail) {
		await tail.catch(() => undefined);
		chains.delete(uri);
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
