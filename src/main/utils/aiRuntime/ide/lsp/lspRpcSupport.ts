/**
 * lspRpcSupport — JSON-RPC 连接层的超时与日志工具。
 */
// info 显式取 node:timers：jsdom 环境下全局 setTimeout 返回数字而非 Node Timeout
import { setTimeout as nodeSetTimeout } from 'node:timers';
import type { Disposable, Logger } from 'vscode-jsonrpc/node';
import type { PublishDiagnosticsParams } from 'vscode-languageserver-protocol';
import { aiLogger } from '../../../logger';
import type { OpenDocumentSnapshot } from './lspWorkspaceEditApply';

/** 连接层回调 */
export interface LspClientHandlers {
	/** 服务器推送的诊断（textDocument/publishDiagnostics） */
	onDiagnostics?: (params: PublishDiagnosticsParams) => void;
	/** 连接层错误（进程异常退出等） */
	onError?: (error: Error) => void;
	/** 打开缓冲快照查询（applyEdit 版本比对与未保存内容保护） */
	getOpenDocument?: (uri: string) => OpenDocumentSnapshot | null;
}

/** 单请求默认超时（毫秒；超时视为 server 卡死） */
export const LSP_REQUEST_TIMEOUT_MS = 30_000;

/** 关闭握手超时（毫秒；server 无响应时不阻塞退出流程） */
export const LSP_SHUTDOWN_TIMEOUT_MS = 3_000;

/** initialize 握手硬 deadline（毫秒；未回复即视为启动失败并终止进程树） */
export const LSP_STARTUP_MAX_MS = 15_000;

/** 构造转发到主进程日志器的协议日志器 */
export function createProtocolLogger(label: string): Logger {
	const info = (message: string): void => aiLogger.info(`[ide-lsp] ${label} ${message}`);
	return {
		error: (message: string) => aiLogger.error(`[ide-lsp] ${label} ${message}`),
		warn: (message: string) => aiLogger.warn(`[ide-lsp] ${label} ${message}`),
		info,
		log: info,
	};
}

/** 释放全部订阅（连接已销毁时 dispose 可能抛错，静默跳过） */
export function disposeAll(subscriptions: Disposable[]): void {
	while (subscriptions.length > 0) {
		const disposable = subscriptions.pop();
		try {
			disposable?.dispose();
		} catch {
			// info 连接已销毁，忽略释放异常
		}
	}
}

/** 为 Promise 附加超时，超时后抛出带标签的错误（超时后原响应被忽略） */
export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = nodeSetTimeout(() => {
			reject(new Error(`${label} 超时（${timeoutMs}ms）`));
		}, timeoutMs);
		if (typeof timer.unref === 'function') timer.unref();
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(error: unknown) => {
				clearTimeout(timer);
				reject(error instanceof Error ? error : new Error(String(error)));
			}
		);
	});
}
