/**
 * languageSupportBootstrap — 语言支持的启动加载。
 *
 * 启动时读取总开关：关闭则**完全不初始化**（不解析配置、不起任何语言服务器进程，零开销）；
 * 开启则校验「已安装」条目与磁盘的一致性（目录被清理时标记为 failed 并提示重新下载），
 * 会话本身仍按首次编辑请求懒启动。
 */
import { existsSync } from 'node:fs';
import { app } from 'electron';
import { aiLogger } from '../../../logger';
import { readInstallState, serverStateOf, upsertServerState, writeInstallState } from './lspInstallState';
import { serverInstallDirUnder, stateFileUnder } from './lspInstallPaths';
import { LSP_SERVER_REGISTRY } from './lspServerRegistry';

/** 在给定 userData 目录上执行启动加载（可测入口） */
export async function bootstrapLanguageSupportAt(userDataDir: string): Promise<void> {
	const statePath = stateFileUnder(userDataDir);
	const state = await readInstallState(statePath);
	if (!state.enabled) {
		return;
	}
	let next = state;
	let changed = false;
	for (const entry of LSP_SERVER_REGISTRY) {
		const current = serverStateOf(state, entry.id);
		if (current.status !== 'installed') {
			continue;
		}
		const installDir = serverInstallDirUnder(userDataDir, entry.id, current.version);
		if (!existsSync(installDir)) {
			next = upsertServerState(next, {
				...current,
				status: 'failed',
				enabled: false,
				error: '安装目录缺失，请重新下载',
			});
			changed = true;
		}
	}
	if (changed) {
		await writeInstallState(statePath, next);
	}
	aiLogger.info('[ide-lsp] 语言支持已开启，语言服务器按需懒启动');
}

/** 应用启动加载入口（记录日志，失败不影响主流程） */
export async function bootstrapLanguageSupport(): Promise<void> {
	try {
		await bootstrapLanguageSupportAt(app.getPath('userData'));
	} catch (error: unknown) {
		aiLogger.error(`[ide-lsp] 语言支持启动加载失败：${error instanceof Error ? error.message : String(error)}`);
	}
}
