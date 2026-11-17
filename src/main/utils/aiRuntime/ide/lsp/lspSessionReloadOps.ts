/**
 * lspSessionReloadOps — 热重载与按新配置重启的会话编排。
 *
 * 从会话管理器拆出：单服务器重载（含重启与文档重同步）、
 * 按新配置重启并为已打开文档预热会话。
 */
import type { NotificationType, RequestParam, RequestType } from 'vscode-jsonrpc/node';
import { DidChangeTextDocumentNotification } from 'vscode-languageserver-protocol';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import type { LspDocumentState } from './lspDocumentState';
import type { LspSessionPool } from './lspSessionPool';
import type { LspSessionHandle } from './lspSessionTypes';
import { reloadLspServer } from './lspServerReload';
import type { LspServerReloadOutcome } from './lspServerReload';
import { listCargoManifests } from './lspProjectMarkers';

/** 通知发送器（传输异常降级为 false） */
export type LspReloadNotifier = <P>(
	session: LspSessionHandle,
	type: NotificationType<P>,
	params: RequestParam<P>
) => Promise<boolean>;

/** 单服务器重载入参 */
export interface ReloadManagedServerInput {
	/** 服务器 id */
	serverId: string;
	/** 会话池 */
	pool: LspSessionPool;
	/** 工作区根 */
	workspaceRoot: string;
	/** initialize 时 rust-analyzer 看到的 Cargo.toml 集合 */
	initialCargoManifests: readonly string[];
	/** 文档状态 */
	state: LspDocumentState;
	/** 通知发送器 */
	notify: LspReloadNotifier;
}

/**
 * 重启单个服务器并按已打开文档补发 didOpen。
 * @param pool 会话池
 * @param state 文档状态
 * @param serverId 服务器 id
 * @param config 服务器配置
 */
async function restartSingleServer(
	pool: LspSessionPool,
	state: LspDocumentState,
	serverId: string,
	config: ScopedLspServerConfig
): Promise<void> {
	state.clearOpenedFor(serverId);
	await pool.restartServer(serverId, config);
	await pool.ensureSession(serverId, config);
}

/**
 * 向单个服务器重同步全部已打开文档。
 * @param pool 会话池
 * @param state 文档状态
 * @param serverId 服务器 id
 * @param notify 通知发送器
 */
async function refreshOpenDocuments(
	pool: LspSessionPool,
	state: LspDocumentState,
	serverId: string,
	notify: LspReloadNotifier
): Promise<void> {
	const session = pool.getSession(serverId);
	if (!session?.isRunning()) {
		return;
	}
	for (const document of state.snapshot()) {
		if (state.ownersOf(document.uri)?.has(serverId) !== true) {
			continue;
		}
		const params = state.update(document.uri, document.text);
		if (params) {
			await notify(session, DidChangeTextDocumentNotification.type, params);
		}
	}
}

/**
 * 热重载单个服务器；服务器不存在或无法启动时返回 null。
 * @param input 重载入参
 * @returns 重载结果
 */
export async function reloadManagedServer(input: ReloadManagedServerInput): Promise<LspServerReloadOutcome | null> {
	const { serverId, pool, state, notify } = input;
	const config = pool.getServers()[serverId];
	if (!config) {
		return null;
	}
	const session = await pool.ensureSession(serverId, config);
	if (!session) {
		return null;
	}
	return reloadLspServer({
		serverId,
		command: config.command,
		settings: config.settings,
		initialCargoManifests: input.initialCargoManifests,
		currentCargoManifests: await listCargoManifests(input.workspaceRoot),
		request: (method) => {
			const type = { method } as RequestType<null, unknown, unknown>;
			return session.request(type, undefined);
		},
		notify: (method, params) => {
			const type = { method } as NotificationType<unknown>;
			return session.notify(type, params);
		},
		restart: () => restartSingleServer(pool, state, serverId, config),
		refreshOpenDocuments: () => refreshOpenDocuments(pool, state, serverId, notify),
	});
}

/**
 * 按新配置重启会话：保留文档与归属，返回启动失败的服务器。
 * @param pool 会话池
 * @param state 文档状态
 * @param servers 新配置
 * @returns 启动失败的服务器 id
 */
export async function restartServersWithDocuments(params: {
	pool: LspSessionPool;
	state: LspDocumentState;
	servers: Record<string, ScopedLspServerConfig>;
}): Promise<{ failed: string[] }> {
	const { pool, state, servers } = params;
	await pool.restart(servers);
	state.clearOpened();
	const needed = new Set<string>();
	for (const owners of state.ownerSets()) {
		for (const serverId of owners) {
			if (servers[serverId]) {
				needed.add(serverId);
			}
		}
	}
	const failed: string[] = [];
	await Promise.all(
		[...needed].map(async (serverId) => {
			if (!(await pool.ensureSession(serverId, servers[serverId]!))) {
				failed.push(serverId);
			}
		})
	);
	return { failed };
}
