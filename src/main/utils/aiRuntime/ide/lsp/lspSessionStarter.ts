/**
 * lspSessionStarter — 把配置与 JSON-RPC 客户端桥接为会话管理器可用的会话。
 *
 * 配置到启动参数的换算抽为纯函数（resolveLspServerSpec）便于单测；
 * 会话建立过程为：构造客户端 → initialize 握手 → 返回会话能力视图。
 */
import path from 'node:path';
import type { PublishDiagnosticsParams } from 'vscode-languageserver-protocol';
import { aiLogger } from '../../../logger';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { buildInitializeParams } from './lspInitialize';
import { LspJsonRpcClient } from './lspJsonRpcClient';
import { buildTypescriptInitializationOptions } from './lspTypescriptFallback';
import type { LspServerSpec } from './lspServerProcess';
import type { LspSessionHandle, LspSessionStarter } from './lspSessionManager';

/** 会话构造器附加回调 */
export interface LspSessionStarterOptions {
	/** 服务器推送的诊断 */
	onDiagnostics?: (serverId: string, params: PublishDiagnosticsParams) => void;
}

/** 展开字符串中的 `${VAR}` 环境变量占位符；未定义变量替换为空串 */
export function expandEnvPlaceholders(value: string): string {
	return value.replace(/\$\{(\w+)\}/g, (_match, name: string) => process.env[name] ?? '');
}

/** 解析子进程工作目录：workspaceFolder > cwdRelative（相对工作区根）> 工作区根 */
function resolveServerCwd(config: ScopedLspServerConfig, workspaceRoot: string): string | undefined {
	const folder = config.workspaceFolder?.trim();
	if (folder) {
		return expandEnvPlaceholders(folder);
	}
	const relative = config.cwdRelative?.trim();
	if (relative) {
		return path.resolve(workspaceRoot || process.cwd(), relative);
	}
	return workspaceRoot || undefined;
}

/** 会话启动参数换算入参 */
export interface ResolveSessionSpecInput {
	/** 服务器标识 */
	serverId: string;
	/** 生效配置 */
	config: ScopedLspServerConfig;
	/** 工作区根 */
	workspaceRoot: string;
	/** 守护器下发的子进程空闲回收阈值 */
	serverIdleTimeoutMs?: number;
}

/** 由合并配置换算语言服务器启动参数（纯函数） */
export function resolveLspServerSpec(
	serverId: string,
	config: ScopedLspServerConfig,
	workspaceRoot: string
): LspServerSpec {
	const cwd = resolveServerCwd(config, workspaceRoot);
	const env = config.env
		? Object.fromEntries(Object.entries(config.env).map(([k, v]) => [k, expandEnvPlaceholders(v)]))
		: undefined;
	return {
		serverId,
		command: config.command,
		args: config.args ?? [],
		...(cwd ? { cwd } : {}),
		...(env ? { env } : {}),
		...(config.settings ? { settings: config.settings } : {}),
		...(config.requestTimeoutMs ? { requestTimeoutMs: config.requestTimeoutMs } : {}),
	};
}

/**
 * 换算会话启动参数并应用守护器下发的空闲阈值。
 * @param input 换算入参
 * @returns 启动参数
 */
export function resolveSessionSpec(input: ResolveSessionSpecInput): LspServerSpec {
	const spec = resolveLspServerSpec(input.serverId, input.config, input.workspaceRoot);
	return input.serverIdleTimeoutMs !== undefined ? { ...spec, idleTimeoutMs: input.serverIdleTimeoutMs } : spec;
}

/** 创建真实会话构造器（供 LspSessionManager 注入） */
export function createLspSessionStarter(options: LspSessionStarterOptions = {}): LspSessionStarter {
	return async (serverId, config, workspaceRoot, context): Promise<LspSessionHandle> => {
		const client = new LspJsonRpcClient(
			resolveSessionSpec({
				serverId,
				config,
				workspaceRoot,
				...(context?.serverIdleTimeoutMs !== undefined
					? { serverIdleTimeoutMs: context.serverIdleTimeoutMs }
					: {}),
			}),
			{
				onDiagnostics: (params) => options.onDiagnostics?.(serverId, params),
				getOpenDocument: context?.getOpenDocument,
				onError: (error) => aiLogger.error(`[ide-lsp] ${serverId} 连接异常: ${error.message}`),
			}
		);
		const initializationOptions = buildTypescriptInitializationOptions({
			workspaceRoot,
			serverId,
			...(config.command ? { command: config.command } : {}),
			...(config.args ? { args: config.args } : {}),
		});
		try {
			await client.start(
				buildInitializeParams({
					workspaceRoot,
					...(initializationOptions ? { initializationOptions } : {}),
				})
			);
		} catch (error: unknown) {
			// info 握手失败时客户端已整杀进程树；此处兜底同步释放，避免调用方继续持有半开会话
			client.disposeSync();
			throw error;
		}
		return {
			isRunning: () => client.isRunning(),
			request: (type, params, timeoutMs) => client.request(type, params, timeoutMs),
			notify: (type, params) => client.notify(type, params),
			stop: () => client.stop(),
			keepAlive: () => client.keepAlive(),
			disposeSync: () => client.disposeSync(),
			supportsPullDiagnostics: () => client.supportsDocumentDiagnostics,
			failureReason: () => client.failureReason,
			onRegistration: (listener) => client.onRegistration(listener),
			onUnregistration: (listener) => client.onUnregistration(listener),
			notifyWatchedFiles: (changes) => client.notifyWatchedFiles(changes),
			waitForProjectLoaded: () => client.waitForProjectLoaded(),
			describeActiveProgress: () => client.activeProgress,
		};
	};
}
