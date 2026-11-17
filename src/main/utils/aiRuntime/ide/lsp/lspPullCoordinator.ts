/**
 * lspPullCoordinator — 拉取诊断的并发编排。
 *
 * 同一文件的新拉取取代旧拉取：旧请求被取消后不再重试，其结果也不会回写缓存。
 * 超时、重试次数与重试间隔由服务构造参数决定，服务器发起的重试请求按协议分类。
 */
import { DocumentDiagnosticRequest } from 'vscode-languageserver-protocol';
import type { LspSessionManager } from './lspSessionManager';
import type { LspPullPolicy } from './lspLanguageServiceOptions';
import { collectPullOutcomes, shouldRetryPull } from './lspPullDiagnostics';
import type { LspPullCollection } from './lspPullDiagnostics';
import { fileUriOf } from './lspPathUtils';

/** 单次拉取结果 */
export interface LspPullRun {
	/** 分类汇总 */
	collection: LspPullCollection;
	/** 是否被更新的拉取取代（结果不可回写） */
	superseded: boolean;
}

/** 拉取诊断协调器 */
export class LspPullCoordinator {
	/** 超时与重试策略 */
	private readonly policy: Required<Pick<LspPullPolicy, 'timeoutMs' | 'retries' | 'delayMs'>> & LspPullPolicy;
	/** 各文件的拉取取消器 */
	private readonly controllers = new Map<string, AbortController>();

	constructor(policy: LspPullPolicy = {}) {
		this.policy = {
			timeoutMs: policy.timeoutMs ?? 3_000,
			retries: policy.retries ?? 1,
			delayMs: policy.delayMs ?? 50,
			sleep: policy.sleep,
		};
	}

	/** 拉取某文件的全部归属服务器诊断 */
	async pull(manager: LspSessionManager, workspaceRoot: string, filePath: string): Promise<LspPullRun> {
		const key = `${workspaceRoot}\u0000${filePath}`;
		this.controllers.get(key)?.abort();
		const controller = new AbortController();
		this.controllers.set(key, controller);
		const uri = fileUriOf(filePath);
		try {
			const outcomes = await manager.requestEachForDocument(uri, {
				type: DocumentDiagnosticRequest.type,
				params: { textDocument: { uri } },
				filter: (session) => session.supportsPullDiagnostics?.() === true,
				timeoutMs: this.policy.timeoutMs,
				signal: controller.signal,
				retry: {
					retries: this.policy.retries,
					delayMs: this.policy.delayMs,
					shouldRetry: shouldRetryPull,
					sleep: this.policy.sleep,
				},
			});
			const collection = collectPullOutcomes(
				outcomes.map(({ serverId, result, error, startupFailed, cancelled }) => ({
					serverId,
					report: result,
					error,
					startupFailed,
					cancelled,
				}))
			);
			return { collection, superseded: controller.signal.aborted };
		} finally {
			if (this.controllers.get(key) === controller) {
				this.controllers.delete(key);
			}
		}
	}

	/** 取消全部在途拉取并清空取消器 */
	abortAll(): void {
		for (const controller of this.controllers.values()) {
			controller.abort();
		}
		this.controllers.clear();
	}
}
