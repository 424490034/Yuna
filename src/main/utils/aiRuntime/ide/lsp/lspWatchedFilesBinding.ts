/**
 * lspWatchedFilesBinding — 会话动态能力到文件监听转发器的绑定。
 *
 * 服务器注册 workspace/didChangeWatchedFiles 时交给转发器建立 watcher；
 * 注销或会话重载时解绑，避免旧注册残留。
 */
import { aiLogger } from '../../../logger';
import type { LspSessionManager } from './lspSessionManager';
import { LspWatchedFilesForwarder } from './lspWatchedFilesForwarder';
import { WATCHED_FILES_METHOD } from './lspWatchedFiles';

/** 绑定结果 */
export interface WatchedFilesBinding {
	/** 文件监听转发器 */
	forwarder: LspWatchedFilesForwarder;
	/** 动态能力订阅解绑函数 */
	disposers: Array<() => void>;
}

/** 绑定某工作区根的文件监听能力 */
export function bindWatchedFiles(manager: LspSessionManager, workspaceRoot: string): WatchedFilesBinding {
	const forwarder = new LspWatchedFilesForwarder({
		roots: () => [workspaceRoot],
		send: (serverId, changes) => {
			void manager.notifyWatchedFiles(serverId, changes);
		},
		log: (message, error) => {
			if (error === undefined) {
				aiLogger.debug(message);
				return;
			}
			aiLogger.warn(`${message}: ${String(error)}`);
		},
	});
	const disposers = [
		manager.onRegistration((serverId, registration) => {
			if (registration.method === WATCHED_FILES_METHOD) {
				forwarder.register({ serverId, registrationId: registration.id, options: registration.options });
			}
		}),
		manager.onUnregistration((serverId, registration) => {
			forwarder.unregister(serverId, registration.id);
		}),
	];
	return { forwarder, disposers };
}

/** 解绑并关闭文件监听 */
export function unbindWatchedFiles(binding: WatchedFilesBinding): void {
	for (const dispose of binding.disposers) {
		dispose();
	}
	binding.forwarder.close();
}
