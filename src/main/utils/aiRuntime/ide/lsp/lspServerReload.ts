/**
 * lspServerReload — 单个语言服务器的热重载执行。
 *
 * rust-analyzer 的 crate 集合未变化时原地 reloadWorkspace，变化时重启以重新发现项目；
 * 其他服务器（含 clangd）回退到 didChangeConfiguration 并重同步已打开文档。
 */
import { isMethodNotFoundError, planLspServerReload } from './lspServerReloadCore';

/** 重载执行结果 */
export interface LspServerReloadOutcome {
	/** 服务器标识 */
	serverId: string;
	/** 实际执行的动作 */
	action: 'restarted' | 'reloaded' | 'configured';
}

/** 重载执行入参 */
export interface ReloadLspServerInput {
	/** 服务器标识 */
	serverId: string;
	/** 服务器命令 */
	command: string;
	/** workspace/didChangeConfiguration 设置 */
	settings?: Record<string, unknown>;
	/** initialize 时记录的 Cargo.toml 集合 */
	initialCargoManifests: readonly string[];
	/** 当前磁盘上的 Cargo.toml 集合 */
	currentCargoManifests: readonly string[];
	/** 发送服务器请求 */
	request: (method: string) => Promise<unknown>;
	/** 发送通知 */
	notify: (method: string, params: unknown) => Promise<void>;
	/** 停止并按现有配置重建会话 */
	restart: () => Promise<void>;
	/** 重同步该服务器的已打开文档 */
	refreshOpenDocuments: () => Promise<void>;
}

/** 执行一次服务器热重载 */
export async function reloadLspServer(input: ReloadLspServerInput): Promise<LspServerReloadOutcome> {
	const plan = planLspServerReload({
		command: input.command,
		initialCargoManifests: input.initialCargoManifests,
		currentCargoManifests: input.currentCargoManifests,
	});
	if (plan.kind === 'restart') {
		await input.restart();
		return { serverId: input.serverId, action: 'restarted' };
	}
	if (plan.kind === 'request') {
		try {
			await input.request(plan.method);
			await input.refreshOpenDocuments();
			return { serverId: input.serverId, action: 'reloaded' };
		} catch (error: unknown) {
			// info 服务器不识别该扩展方法时回退到通用配置刷新
			if (!isMethodNotFoundError(error)) {
				throw error;
			}
		}
	}
	await input.notify('workspace/didChangeConfiguration', { settings: input.settings ?? {} });
	await input.refreshOpenDocuments();
	return { serverId: input.serverId, action: 'configured' };
}
