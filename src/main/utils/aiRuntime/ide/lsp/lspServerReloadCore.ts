/**
 * lspServerReloadCore — 服务器热重载策略的纯函数部分。
 *
 * rust-analyzer 支持原地 reloadWorkspace，但只在 crate 集合未变化时有效；
 * clangd 等服务器通过 didChangeConfiguration 与文档重同步应用新设置。
 */
import { sameManifestSet } from './lspProjectMarkers';

/** 服务器家族 */
export type LspServerFamily = 'rust' | 'clang' | 'typescript' | 'generic';

/** 重载计划 */
export type LspServerReloadPlan =
	| { kind: 'restart'; reason: 'crates-changed' | 'language-server-exit' }
	| { kind: 'request'; method: 'rust-analyzer/reloadWorkspace' }
	| { kind: 'configure' };

/** 取命令的可执行文件基名（兼容 Windows 路径分隔符） */
export function commandBasename(command: string): string {
	const separator = Math.max(command.lastIndexOf('/'), command.lastIndexOf('\\'));
	return (separator === -1 ? command : command.slice(separator + 1)).toLowerCase();
}

/** 按命令基名判定服务器家族 */
export function lspServerFamilyOf(command: string): LspServerFamily {
	const basename = commandBasename(command);
	if (/^rust-analyzer(?:\.exe)?$/.test(basename)) {
		return 'rust';
	}
	if (/^clangd(?:-\d+)?(?:\.exe)?$/.test(basename)) {
		return 'clang';
	}
	// info TypeScript 服务器的 tsserver 子进程可能先于 wrapper 退出，重载只能靠重启恢复
	if (/^typescript-language-server(?:\.(?:exe|cmd|bat))?$/.test(basename)) {
		return 'typescript';
	}
	return 'generic';
}

/** JSON-RPC 未实现方法错误 */
export function isMethodNotFoundError(error: unknown): boolean {
	if (!(error instanceof Error)) {
		return false;
	}
	const message = error.message.toLowerCase();
	return (
		message.includes('method not found') ||
		message.includes('unhandled method') ||
		message.includes('not supported') ||
		message.includes('-32601') ||
		(error as { code?: unknown }).code === -32601
	);
}

/** 生成重载计划：crate 集合变化或 TypeScript 服务器失效时重启，否则原地重载 */
export function planLspServerReload(input: {
	/** 服务器命令 */
	command: string;
	/** initialize 时记录的 Cargo.toml 集合 */
	initialCargoManifests: readonly string[];
	/** 当前磁盘上的 Cargo.toml 集合 */
	currentCargoManifests: readonly string[];
}): LspServerReloadPlan {
	const family = lspServerFamilyOf(input.command);
	if (family === 'typescript') {
		return { kind: 'restart', reason: 'language-server-exit' };
	}
	if (family !== 'rust') {
		return { kind: 'configure' };
	}
	if (!sameManifestSet(input.initialCargoManifests, input.currentCargoManifests)) {
		return { kind: 'restart', reason: 'crates-changed' };
	}
	return { kind: 'request', method: 'rust-analyzer/reloadWorkspace' };
}
